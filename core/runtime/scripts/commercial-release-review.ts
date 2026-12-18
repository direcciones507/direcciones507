import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';

type LedgerRow={version:string;checksum_sha256:string};
const optionalMigrations=new Set(['0028_rank_rent.sql','0029_rank_rent_generation.sql']);
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');

/** Offline review only. Does not connect, execute SQL, assign ledger versions or enable gates. */
export function commercialMigrationManifest(root=new URL('../../../',import.meta.url)) {
  const migrations=readdirSync(new URL('db/migrations/',root)).filter(f=>/^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort().map(file=>({
    version:file.slice(0,4),file,checksum_sha256:sha(readFileSync(new URL('db/migrations/'+file,root),'utf8')),
  }));
  const foundation=migrations.filter(migration=>!optionalMigrations.has(migration.file));
  const optional=migrations.filter(migration=>optionalMigrations.has(migration.file));
  const proposals=['landline.sql','requests.sql','payments.sql'].map((file,i)=>({
    file,checksum_sha256:sha(readFileSync(new URL('core/runtime/schema-proposals/'+file,root),'utf8')),
    requires:i===0?'verified foundation ledger':i===1?'landline.sql':'requests.sql',
    version:null,applied:false,
  }));
  return {foundation,optional,proposals,dependentProposals:['countries.sql (PR52, after requests.sql)','paypal.sql (PR52, after payments.sql)'],productionAuthorized:false};
}

/** Missing, duplicate, unexpected or changed ledger evidence never confirms readiness. */
export function reviewFoundationLedger(rows:readonly LedgerRow[],manifest=commercialMigrationManifest()) {
  const missing=manifest.foundation.filter(f=>!rows.some(r=>r.version===f.version)).map(f=>f.version);
  const known=[...manifest.foundation,...manifest.optional];
  const mismatched=known.filter(f=>rows.some(r=>r.version===f.version&&r.checksum_sha256!==f.checksum_sha256)).map(f=>f.version);
  const unexpected=rows.filter(r=>!known.some(f=>f.version===r.version)).map(r=>r.version);
  const duplicates=[...new Set(rows.filter((r,i)=>rows.findIndex(v=>v.version===r.version)!==i).map(r=>r.version))];
  return {ledgerMatches:!missing.length&&!mismatched.length&&!unexpected.length&&!duplicates.length,
    missing,mismatched,unexpected,duplicates,productionAuthorized:false,publicationVerified:false};
}

if(import.meta.main)console.log(JSON.stringify(commercialMigrationManifest(),null,2));
