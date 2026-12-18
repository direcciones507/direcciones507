import { createHash } from 'node:crypto';
import { beforeAll, afterAll, test, expect } from 'bun:test';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import postgres from 'postgres';
import { createGeneralAuth } from '../general-auth';
import {archiveUnprocessedRequest} from '../request-archive';
import {applyReviewedNatalieCorrections} from '../legacy-corrections';
import { userPanelHtml } from '../user-panel';
import { prepareMigration0005 } from '../scripts/prepare-0005';

const root = new URL('../../../', import.meta.url);
const dir = mkdtempSync(join(tmpdir(), 'ad507-auth-test-'));
const password = crypto.randomUUID();
const pg = new EmbeddedPostgres({ databaseDir: join(dir, 'db'), user: 'postgres', password, port: 55439, persistent: false, createPostgresUser: true, onLog: () => {}, onError: () => {} });
let isolatedDatabase: string;
let runtimePort: number;
let sql: ReturnType<typeof postgres>, runtime: ReturnType<typeof Bun.spawn>;
const origin = 'https://ad507-core-production.up.railway.app';
const env = { AD507_GOOGLE_CLIENT_ID: 'test-client', AD507_GOOGLE_CLIENT_SECRET: crypto.randomUUID(), AD507_SESSION_SECRET: crypto.randomUUID() + crypto.randomUUID(), AD507_GOOGLE_REDIRECT_URI: origin + '/auth/google/callback', AD507_AUTH_SUCCESS_URL: '/', AD507_PUBLIC_BASE_URL: origin };
const clientId = '11111111-1111-4111-8111-111111111111', adminId = '22222222-2222-4222-8222-222222222222';

beforeAll(async () => {
  const external = process.env.AD507_TEST_DATABASE_URL;
  if (external && !['127.0.0.1', 'localhost'].includes(new URL(external).hostname)) throw new Error('TEST_DATABASE_MUST_BE_LOCAL');
  if (!external) { await pg.initialise(); await pg.start(); }
  const database = external ?? `postgres://postgres:${password}@127.0.0.1:55439/postgres`;
  isolatedDatabase = database;
  sql = postgres(database, { max: 1 });
  for (const file of ['0000_migration_ledger.sql', '0001_core_foundation.sql', '0002_plan_catalog.sql', '0003_plan_capabilities.sql', '0005_general_google_auth.sql']) await sql.unsafe(readFileSync(new URL('db/migrations/' + file, root), 'utf8'));
  await sql.unsafe(readFileSync(new URL('db/migrations/0005_general_google_auth.sql', root), 'utf8'));
  await sql.unsafe(readFileSync(new URL('../schema-proposals/landline.sql', import.meta.url), 'utf8'));
  await sql.unsafe(readFileSync(new URL('../schema-proposals/requests.sql', import.meta.url), 'utf8'));
  await sql.unsafe(readFileSync(new URL('../schema-proposals/countries.sql', import.meta.url), 'utf8'));
  await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,'client@gmail.com'),($2::uuid,'admin@example.test')", [clientId, adminId]);
  await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT'),($2::uuid,'ADMIN')", [clientId, adminId]);
  runtimePort = await new Promise<number>((resolve, reject) => {
    const listener = createServer();
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const port = (listener.address() as { port: number }).port;
      listener.close(error => error ? reject(error) : resolve(port));
    });
  });
  runtime = Bun.spawn([process.execPath, 'server.ts'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, ...env, PORT: String(runtimePort), DATABASE_URL: database, AD507_INTERNATIONAL_DOMAIN_VERIFIED:'true', AD507_RESIDENTIAL_PROVISIONING_SECRET: crypto.randomUUID() }, stdout: 'ignore', stderr: 'pipe' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch('http://127.0.0.1:'+runtimePort+'/health')).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('RUNTIME_FAILED: ' + await new Response(runtime.stderr).text());
}, 30000);
afterAll(async () => { runtime?.kill(); if (runtime) await runtime.exited; await sql?.end(); if (!process.env.AD507_TEST_DATABASE_URL) await pg.stop(); rmSync(dir, { recursive: true, force: true }); });

function google(profile: Record<string, unknown>, tokenFailure = false) {
  return (async (url: any, init: any) => {
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      expect(new URLSearchParams(init.body).get('code_verifier')).toHaveLength(43);
      return Response.json(tokenFailure ? {} : { access_token: 'external-test-token' }, { status: tokenFailure ? 401 : 200 });
    }
    expect(String(url)).toBe('https://openidconnect.googleapis.com/v1/userinfo');
    return Response.json(profile);
  }) as typeof fetch;
}
function request(path: string, headers: Record<string, string> = {}, method = 'GET') { return new Request(origin + path, { method, headers }); }
function binding(res: Response) { return res.headers.getSetCookie().find(x => x.startsWith('ad507_oauth_state='))!.split(';')[0]; }

function session(res: Response) { return res.headers.getSetCookie().find(x => x.startsWith('ad507_session='))!.split(';')[0]; }
async function login(auth: ReturnType<typeof createGeneralAuth>) {
  const res = (await auth.handle(request('/auth/google/login')))!;
  expect(res.status).toBe(302);
  const url = new URL(res.headers.get('location')!);
  expect(url.searchParams.get('scope')).toBe('openid email profile');
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(res.headers.get('set-cookie')).toContain('HttpOnly; Secure; SameSite=Lax');
  return { path: '/auth/google/callback?state=' + url.searchParams.get('state') + '&code=test', cookie: binding(res) };
}
test('exact extraction and all 12 Residential routes/handlers survive', () => {
  const snapshot = readFileSync(new URL('../legacy.snapshot.txt', import.meta.url), 'utf8').trimEnd();
  const legacy = readFileSync(new URL('../legacy.ts', import.meta.url), 'utf8').trimEnd();
  const expected = applyReviewedNatalieCorrections(snapshot).replace('Bun.serve({ hostname:', 'export function startLegacyCore(extension: (req: Request) => Promise<Response | null>) { if (process.env.AD507_INTERNATIONAL_DOMAIN_VERIFIED === "true") NATALIE_ALLOWED_ORIGINS.add("https://direcciones.lat"); return Bun.serve({ hostname:').replace('async fetch(req) { const startedAt', 'async fetch(req) { const added = await extension(req); if (added) return added; const startedAt').replace('}); audit("controlled_private_listener_ready"', '}); } audit("controlled_private_listener_ready"');
  expect(legacy).toBe(expected);
  const routes = [...snapshot.matchAll(/const (RESIDENTIAL_\w*ROUTE)\s*=\s*"([^"]+)"/g)];
  expect(routes.length).toBe(12);
  for (const [, name, path] of routes) { expect(legacy).toContain(path); expect(legacy).toContain('url.pathname === ' + name); }
  for (const route of ['SESSION_ROUTE', 'CONVERSATION_ROUTE', 'ROUTE', 'ANALYTICS_TRACK_ROUTE', 'ANALYTICS_EXCHANGE_ROUTE', 'ANALYTICS_SUMMARY_ROUTE']) expect(legacy).toContain('url.pathname ' + (route === 'ROUTE' ? '!==' : '===') + ' ' + route);
  expect(legacy).toContain('handlePublicAD507Page(req, url)');
  expect(legacy).toContain('req.method === "HEAD"');
});
test('real Bun entrypoint: health/readiness and real PostgreSQL', async () => {
  expect((await fetch('http://127.0.0.1:'+runtimePort+'/health')).status).toBe(200);
  const ready = await fetch('http://127.0.0.1:'+runtimePort+'/ready'); expect(ready.status).toBe(200);
  expect((await ready.json()).database).toBe(true);
  expect((await sql.unsafe('SELECT 1 AS connected'))[0].connected).toBe(1);
});
test('legacy POST routes remain dispatched with invalid credentials', async () => {
  const snapshot = readFileSync(new URL('../legacy.snapshot.txt', import.meta.url), 'utf8');
  const paths = [...snapshot.matchAll(/const RESIDENTIAL_\w*ROUTE\s*=\s*"([^"]+)"/g)].map(x => x[1]);
  paths.push('/internal/v1/natalie/controlled-session', '/internal/v1/natalie/controlled-query', '/internal/v1/analytics/track', '/internal/v1/analytics/access/exchange');
  for (const path of paths) {
    const res = await fetch('http://127.0.0.1:'+runtimePort + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(res.status).not.toBe(404); expect(res.status).toBeLessThan(500);
  }
  expect((await fetch('http://127.0.0.1:'+runtimePort+'/internal/v1/analytics/private/summary')).status).not.toBe(404);
});
test('general routes are registered in the sole entrypoint', async () => {
  for (const path of ['/auth/google/login', '/auth/google/callback', '/v1/auth/me', '/v1/admin/session-check']) expect((await fetch('http://127.0.0.1:'+runtimePort + path)).status).toBe(400);
  expect((await fetch('http://127.0.0.1:'+runtimePort+'/auth/logout', { method: 'POST' })).status).toBe(400);
});
test('canonical identity and roles; OAuth does not grant ADMIN; logout revokes copied cookie', async () => {
  const auth = createGeneralAuth(sql, env, google({ sub: 'client-sub', email: 'client@gmail.com', email_verified: true }));
  const flow = await login(auth), done = (await auth.handle(request(flow.path, { cookie: flow.cookie })))!;
  expect(done.status).toBe(302); expect(done.headers.get('location')).toBe(origin + '/');
  const cookie = session(done), me = (await auth.handle(request('/v1/auth/me', { cookie })))!;
  expect((await me.json()).user).toEqual({ id: clientId, email: 'client@gmail.com', displayName: null, roles: ['CLIENT'] });
  expect((await auth.handle(request('/v1/admin/session-check', { cookie })))!.status).toBe(403);
  expect((await sql.unsafe('SELECT role FROM ad507.user_roles WHERE user_id=$1::uuid', [clientId])).map(x => x.role)).toEqual(['CLIENT']);
  expect((await auth.handle(request('/auth/logout', { cookie, origin: 'https://evil.test' }, 'POST')))!.status).toBe(403);
  expect((await auth.handle(request('/auth/logout', { cookie, origin }, 'POST')))!.status).toBe(204);
  expect((await auth.handle(request('/v1/auth/me', { cookie })))!.status).toBe(401);
  expect(await sql.unsafe("SELECT google_sub FROM ad507.google_identities WHERE user_id=$1::uuid", [clientId])).toHaveLength(1);
});
test('existing canonical ADMIN role is read from PostgreSQL', async () => {
  const auth = createGeneralAuth(sql, env, google({ sub: 'admin-sub', email: 'admin@example.test', email_verified: true, hd: 'example.test' }));
  const flow = await login(auth), done = (await auth.handle(request(flow.path, { cookie: flow.cookie })))!;
  expect(done.status).toBe(302);
  const cookie = session(done);
  expect((await (await auth.handle(request('/v1/auth/me', { cookie })))!.json()).user.roles).toEqual(['ADMIN']);
  const admin = (await auth.handle(request('/v1/admin/session-check', { cookie })))!;
  expect(admin.status).toBe(200);
  expect(await admin.json()).toEqual({ ok: true, authorized: true, user: { id: adminId, email: 'admin@example.test', roles: ['ADMIN'] } });
  await sql.unsafe("UPDATE ad507.users SET status='DISABLED' WHERE id=$1::uuid", [adminId]);
  expect((await auth.handle(request('/v1/auth/me', { cookie })))!.status).toBe(401);
});
test('verified Google users self-provision as CLIENT; unsafe or rebound identities still fail', async () => {
  const before = (await sql.unsafe('SELECT count(*)::int AS n FROM ad507.users'))[0].n;
  const newcomer = createGeneralAuth(sql, env, google({ sub: 'unknown-sub', email: 'missing@gmail.com', email_verified: true }));
  const newFlow = await login(newcomer), newDone = (await newcomer.handle(request(newFlow.path, { cookie: newFlow.cookie })))!;
  expect(newDone.status).toBe(302);
  const created = await sql.unsafe("SELECT u.id::text AS id,u.status,ur.role FROM ad507.users u JOIN ad507.user_roles ur ON ur.user_id=u.id WHERE lower(u.email)='missing@gmail.com'");
  expect(created).toHaveLength(1); expect(created[0].status).toBe('ACTIVE'); expect(created[0].role).toBe('CLIENT');
  expect(await sql.unsafe("SELECT google_sub FROM ad507.google_identities WHERE user_id=$1::uuid", [created[0].id])).toHaveLength(1);
  for (const profile of [
    { sub: 'bad-sub', email: 'client@gmail.com', email_verified: false },
    { sub: 'replacement-sub', email: 'client@gmail.com', email_verified: true },
    { sub: 'third-party-sub', email: 'admin@example.test', email_verified: true },
    { email: 'client@gmail.com', email_verified: true },
  ]) {
    const auth = createGeneralAuth(sql, env, google(profile)), flow = await login(auth);
    expect((await auth.handle(request(flow.path, { cookie: flow.cookie })))!.status).toBe(403);
  }
  expect((await sql.unsafe('SELECT count(*)::int AS n FROM ad507.users'))[0].n).toBe(before + 1);
});
test('invalid, missing, expired, mismatched and replayed state fail; failures consume state', async () => {
  const auth = createGeneralAuth(sql, env, google({ sub: 'client-sub', email: 'client@gmail.com', email_verified: true }));
  expect((await auth.handle(request('/auth/google/callback?state=bad&code=test')))!.status).toBe(400);
  const flow = await login(auth);
  expect((await auth.handle(request(flow.path)))!.status).toBe(400);
  expect((await auth.handle(request(flow.path, { cookie: 'ad507_oauth_state=' + 'x'.repeat(43) })))!.status).toBe(400);
  expect((await auth.handle(request(flow.path, { cookie: flow.cookie })))!.status).toBe(302);
  expect((await auth.handle(request(flow.path, { cookie: flow.cookie })))!.status).toBe(400);
  const expired = await login(auth); await sql.unsafe("UPDATE ad507.oauth_transactions SET expires_at=now()-interval '1 second' WHERE consumed_at IS NULL");
  expect((await auth.handle(request(expired.path, { cookie: expired.cookie })))!.status).toBe(400);
  const failing = createGeneralAuth(sql, env, google({}, true)), failed = await login(failing);
  const error = (await failing.handle(request(failed.path, { cookie: failed.cookie })))!;
  expect(error.status).toBe(401); expect(error.headers.get('set-cookie')).toContain('Max-Age=0');
  expect((await failing.handle(request(failed.path, { cookie: failed.cookie })))!.status).toBe(400);
});
test('redirect override, invalid configured redirect, tampered session and CSRF rejected', async () => {
  const auth = createGeneralAuth(sql, env, google({}));
  expect((await auth.handle(request('/auth/google/login?redirect=https://evil.test')))?.status).toBe(400);
  for (const patch of [{ AD507_AUTH_SUCCESS_URL: 'https://evil.test/' }, { AD507_AUTH_SUCCESS_URL: '//evil.test' }, { AD507_GOOGLE_REDIRECT_URI: origin + '/wrong' }, { AD507_GOOGLE_REDIRECT_URI: 'http://insecure.test/auth/google/callback' }, { AD507_SESSION_SECRET: 'short' }]) expect(createGeneralAuth(sql, { ...env, ...patch }).configured).toBe(false);
  expect((await auth.handle(request('/v1/auth/me', { cookie: 'ad507_session=bad' })))!.status).toBe(401);
  expect((await auth.handle(request('/v1/auth/me', { cookie: 'ad507_session=%zz' })))!.status).toBe(401);
});
test('Railway TLS termination accepts the configured host and denies arbitrary hosts', async () => {
  const auth = createGeneralAuth(sql, env, google({}));
  expect((await auth.handle(new Request('http://ad507-core-production.up.railway.app/v1/auth/me', { headers: { 'x-forwarded-proto': 'https' } })))!.status).toBe(401);
  expect((await auth.handle(new Request('http://ad507-core-production.up.railway.app/v1/auth/me')))!.status).toBe(400);
  expect((await auth.handle(new Request('https://evil.test/v1/auth/me', { headers: { 'x-forwarded-proto': 'https' } })))!.status).toBe(400);
});
test.skipIf(process.env.AD507_TEST_PGLITE === '1')('atomic migration runner creates schema and ledger together, rejects repeat', async () => {
  const migrationDb='migration_runner_'+crypto.randomUUID().replaceAll('-','');
  await sql.unsafe('CREATE DATABASE '+migrationDb);
  const database = new URL(process.env.AD507_TEST_DATABASE_URL ?? `postgres://postgres:${password}@127.0.0.1:55439/postgres`);
  database.pathname = '/'+migrationDb;
  const isolated = postgres(database.toString(), { max: 1, connect_timeout: 5, connection: { statement_timeout: '10000' } });
  try {
    for (const file of ['0000_migration_ledger.sql', '0001_core_foundation.sql']) await isolated.unsafe(readFileSync(new URL('db/migrations/' + file, root), 'utf8'));
    await isolated.unsafe("INSERT INTO ad507.schema_migrations(version,checksum_sha256,description,applied_by) SELECT v,repeat('0',64),'isolated test fixture',current_user FROM unnest(ARRAY['0000','0001','0002','0003','0004']) v");
    const script = prepareMigration0005('a'.repeat(40)).split('\n').filter(line => !line.startsWith('\\')).join('\n');
    await isolated.unsafe(script);
    expect((await isolated.unsafe("SELECT version FROM ad507.schema_migrations WHERE version='0005'"))).toHaveLength(1);
    expect((await isolated.unsafe("SELECT to_regclass('ad507.auth_sessions') IS NOT NULL AS present"))[0].present).toBe(true);
    let repeatedError = '';
    try { await isolated.unsafe(script); } catch (error) { repeatedError = String(error); }
    expect(repeatedError).toContain('0005_ALREADY_APPLIED');
    await isolated.unsafe('ROLLBACK');
    expect((await isolated.unsafe("SELECT count(*)::int AS n FROM ad507.schema_migrations WHERE version='0005'"))[0].n).toBe(1);
  } finally { await isolated.end({ timeout: 1 });await sql.unsafe('DROP DATABASE '+migrationDb); }
}, 30000);

async function runtimeGet(path: string, cookie?: string) {
  return fetch('http://127.0.0.1:'+runtimePort + path, { headers: { host: 'ad507-core-production.up.railway.app', 'x-forwarded-proto': 'https', ...(cookie ? { cookie } : {}) } });
}
async function fixtureSession(id: string, email: string, sub: string) {
  await sql.unsafe("UPDATE ad507.users SET status='ACTIVE' WHERE id=$1::uuid", [id]);
  const auth = createGeneralAuth(sql, env, google({ sub, email, email_verified: true }));
  const flow = await login(auth);
  return session((await auth.handle(request(flow.path, { cookie: flow.cookie })))!);
}
test('all six ADMIN views use real PostgreSQL and deny anonymous and CLIENT sessions', async () => {
  const admin = await fixtureSession(adminId, 'admin@example.test', 'admin-sub');
  const client = await fixtureSession(clientId, 'client@gmail.com', 'client-sub');
  await sql.unsafe("INSERT INTO ad507.addresses(code,address_type,status,name) VALUES('AD507-TESTPLACE','PLACE','PENDING_REVIEW','Place fixture'),('AD507-TESTBUSINESS','BUSINESS','DRAFT','Business fixture')");
  for (const key of ['addresses','requests','users','places','plans','stats']) {
    const path = '/v1/admin/' + key;
    expect((await runtimeGet(path)).status).toBe(401);
    expect((await runtimeGet(path, client)).status).toBe(403);
    const res = await runtimeGet(path, admin);
    expect(res.status).toBe(200); expect(res.headers.get('cache-control')).toBe('no-store');
    const data = await res.json(); expect(data.ok).toBe(true);
    if (key === 'requests') expect(data.requests.map((a: any) => a.code)).toEqual(['AD507-TESTPLACE']);
    if (key === 'places') expect(data.places.map((a: any) => a.addressType)).toEqual(['PLACE']);
    if (key === 'users') expect(data.users.find((u: any) => u.id === adminId).roles).toEqual(['ADMIN']);
    if (key === 'plans') { expect(data.plans).toHaveLength(5); expect(data.plans.find((p: any) => p.code === 'BUSINESS_FREE').capabilities.maps).toBe(true); }
    if (key === 'stats') { expect(data.totals.addresses).toBe(2); expect(data.totals.requests).toBe(1); expect(data.totals.places).toBe(1); expect(data.totals.plans).toBe(5); expect(data.totals.paidOrders).toBe(0); }
  }
  const html = await (await runtimeGet('/admin')).text();
  for (const key of ['addresses','requests','users','places','plans','stats']) expect(html).toContain('id="' + key + 'Tile"');
});

test('user panel isolates canonical ownership and orders without internal capabilities; logout/reentry uses real sessions', async () => {
  const otherId = '33333333-3333-4333-8333-333333333333';
  await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,'other@example.test')", [otherId]);
  await sql.unsafe("INSERT INTO ad507.address_ownership(address_id,user_id) SELECT id,$1::uuid FROM ad507.addresses WHERE code='AD507-TESTPLACE'", [clientId]);
  await sql.unsafe("INSERT INTO ad507.address_ownership(address_id,user_id) SELECT id,$1::uuid FROM ad507.addresses WHERE code='AD507-TESTBUSINESS'", [otherId]);
  await sql.unsafe("UPDATE ad507.addresses SET plan_id=(SELECT id FROM ad507.plans WHERE code='BUSINESS_FREE') WHERE code='AD507-TESTPLACE'");
  await sql.unsafe("INSERT INTO ad507.orders(user_id,amount_cents) VALUES($1::uuid,100),($2::uuid,900)", [clientId, otherId]);
  const client = await fixtureSession(clientId, 'client@gmail.com', 'client-sub');
  expect((await runtimeGet('/v1/user/panel')).status).toBe(401);
  const res = await runtimeGet('/v1/user/panel?user_id=' + otherId, client);
  expect(res.status).toBe(200); expect(res.headers.get('cache-control')).toBe('no-store');
  const data = await res.json();
  expect(data.user.email).toBe('client@gmail.com');
  expect(data.user).not.toHaveProperty('id');
  expect(data.user).not.toHaveProperty('roles');
  expect(data.addresses.map((a: any) => a.code)).toEqual(['AD507-TESTPLACE']);
  expect(data.addresses[0]).not.toHaveProperty('capabilities');
  expect(data.addresses[0]).not.toHaveProperty('ownershipRole');
  expect(data.orders.map((o: any) => o.amountCents)).toEqual([100]);
  expect(data.actions).toEqual({ prepareRequest: true, submitRequest: false, checkout: false });
  const admin = await fixtureSession(adminId, 'admin@example.test', 'admin-sub');
  expect((await (await runtimeGet('/v1/user/panel', admin)).json()).addresses).toHaveLength(0);
  const panel = await runtimeGet('/panel'); expect(panel.status).toBe(200);
  expect(panel.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  expect(await panel.text()).toContain('id="send" type="button" disabled>Guardar dirección');
  const redirect = await fetch('http://127.0.0.1:'+runtimePort+'/', { redirect: 'manual', headers: { host: 'ad507-core-production.up.railway.app', 'x-forwarded-proto': 'https', cookie: client } });
  expect(redirect.status).toBe(302); expect(redirect.headers.get('location')).toBe('/panel');
  const logout = await fetch('http://127.0.0.1:'+runtimePort+'/auth/logout', { method: 'POST', headers: { host: 'ad507-core-production.up.railway.app', 'x-forwarded-proto': 'https', origin, cookie: client } });
  expect(logout.status).toBe(204);
  expect((await runtimeGet('/v1/user/panel', client)).status).toBe(401);
  const renewed = await fixtureSession(clientId, 'client@gmail.com', 'client-sub');
  expect((await runtimeGet('/v1/user/panel', renewed)).status).toBe(200);
  expect((await runtimeGet('/v1/user/panel', client)).status).toBe(401);
});

test('ADMIN and user panel client scripts parse; request submission and payment remain disabled', async () => {
  const adminResponse = await runtimeGet('/admin');
  const adminHtml = await adminResponse.text();
  const policy = adminResponse.headers.get('content-security-policy')!;
  const nonce = policy.match(/script-src 'nonce-([a-f0-9]+)'/)?.[1];
  expect(nonce).toBeTruthy();
  expect(policy).not.toContain("script-src 'unsafe-inline'");
  expect(policy).toContain("object-src 'none'");
  let scripts = 0;
  await new HTMLRewriter().on('script',{element(e){scripts++;expect(e.getAttribute('nonce')).toBe(nonce!);}}).transform(new Response(adminHtml)).text();
  expect(scripts).toBeGreaterThan(0);
  const nextPolicy = (await runtimeGet('/admin')).headers.get('content-security-policy')!;
  expect(nextPolicy).not.toContain("'nonce-"+nonce+"'");
  for (const html of [adminHtml, userPanelHtml]) {
    const script = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)![1];
    expect(() => new Function(script)).not.toThrow();
  }
  expect(userPanelHtml).toContain('id="send" type="button" disabled>Guardar dirección');
  expect(userPanelHtml).toContain('El envío y el pago aún no están habilitados.');
  expect(userPanelHtml).toContain('id="orderSection"');
});


test('pre-migration panel rejects every write method and preserves database counts', async () => {
  const client = await fixtureSession(clientId, 'client@gmail.com', 'client-sub');
  const count = async () => (await sql.unsafe('SELECT (SELECT count(*) FROM ad507.addresses)::int AS addresses,(SELECT count(*) FROM ad507.address_ownership)::int AS ownership,(SELECT count(*) FROM ad507.orders)::int AS orders,(SELECT count(*) FROM ad507.audit_log)::int AS audit'))[0];
  const before = await count();
  for (const method of ['POST','PUT','PATCH','DELETE']) {
    const res = await fetch('http://127.0.0.1:'+runtimePort+'/v1/user/requests', { method, headers: { cookie: client, origin, 'content-type': 'application/json' }, body: JSON.stringify({ addressType: 'RESIDENTIAL', planCode: 'RESIDENTIAL', name: 'Must never exist', checkout: true, owner: true }) });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('USER_PANEL_SUBMISSION_NOT_ENABLED');
    expect((await fetch('http://127.0.0.1:'+runtimePort+'/v1/user/panel', {method, headers:{cookie:client}})).status).toBe(405);
  }
  expect(await count()).toEqual(before);
  const panel = await runtimeGet('/panel');
  const csp = panel.headers.get('content-security-policy')!;
  expect(csp).toContain("form-action 'none'");
  expect(csp).toMatch(/script-src 'nonce-[a-f0-9]+'/);
  expect(csp).not.toContain("script-src 'unsafe-inline'");
  const html = await panel.text();
  expect(html).toMatch(/<script nonce="[a-f0-9]+">/);
  expect(html).not.toContain('Administración');
});

test('panel sessions reject a wrong host, duplicate cookie and cross-site read', async () => {
  const client = await fixtureSession(clientId, 'client@gmail.com', 'client-sub');
  const auth = createGeneralAuth(sql, env, google({}));
  expect(await auth.currentUser(new Request('https://evil.test/v1/user/panel',{headers:{cookie:client}}))).toBeNull();
  expect((await runtimeGet('/v1/user/panel',client+'; '+client)).status).toBe(401);
  const res = await fetch('http://127.0.0.1:'+runtimePort+'/v1/user/panel',{headers:{host:'ad507-core-production.up.railway.app','x-forwarded-proto':'https',cookie:client,origin:'https://evil.test','sec-fetch-site':'cross-site'}});
  expect(res.status).toBe(403);
});

test('landline schema proposal persists both contacts without backfill in the isolated fixture only', async () => {
  await sql.unsafe(readFileSync(new URL('../schema-proposals/landline.sql', import.meta.url), 'utf8'));
  expect((await sql.unsafe('SELECT count(*)::int AS n FROM ad507.addresses WHERE landline_phone IS NOT NULL'))[0].n).toBe(0);
  await sql.unsafe("UPDATE ad507.addresses SET phone=$1,landline_phone=$2 WHERE code='AD507-TESTBUSINESS'", ['+50769991234','+5079981234']);
  const row = (await sql.unsafe("SELECT phone,landline_phone FROM ad507.addresses WHERE code='AD507-TESTBUSINESS'"))[0];
  expect(row).toEqual({ phone:'+50769991234',landline_phone:'+5079981234' });
  // Existing Place drafts preserve formatted local numbers; the proposal must accept that contract.
  await sql.unsafe("UPDATE ad507.addresses SET landline_phone=$1 WHERE code='AD507-TESTBUSINESS'", ['998-1234']);
  expect((await sql.unsafe("SELECT phone,landline_phone FROM ad507.addresses WHERE code='AD507-TESTBUSINESS'"))[0]).toEqual({phone:'+50769991234',landline_phone:'998-1234'});
  await sql.unsafe("UPDATE ad507.addresses SET landline_phone=$1 WHERE code='AD507-TESTBUSINESS'", ['+5079981234']);
  let rejected = false;
  try { await sql.unsafe("UPDATE ad507.addresses SET landline_phone='javascript:evil' WHERE code='AD507-TESTBUSINESS'"); } catch { rejected = true; }
  expect(rejected).toBe(true);
  expect((await sql.unsafe("SELECT landline_phone FROM ad507.addresses WHERE code='AD507-TESTBUSINESS'"))[0].landline_phone).toBe('+5079981234');
});

test('authenticated panel reads are rate limited without enabling writes', async () => {
  const client = await fixtureSession(clientId, 'client@gmail.com', 'client-sub');
  let limited: Response | null = null;
  for(let i=0;i<61;i++) { const res = await runtimeGet('/v1/user/panel',client); if(res.status===429) {limited=res;break;} expect(res.status).toBe(200); }
  expect(limited?.status).toBe(429);
  expect(limited?.headers.get('retry-after')).toBe('60');
});

test('R2 scope reuses canonical roles, ownership and linked media with no legacy access', async () => {
  const { createMediaAuthorizer } = await import('../r2-media-authorization');
  const owner = crypto.randomUUID(), stranger = crypto.randomUUID(), reviewer = crypto.randomUUID(), addressId = crypto.randomUUID();
  await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,'media-owner@example.test'),($2::uuid,'media-stranger@example.test'),($3::uuid,'media-reviewer@example.test')",[owner,stranger,reviewer]);
  await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT'),($2::uuid,'CLIENT'),($3::uuid,'ADMIN')",[owner,stranger,reviewer]);
  await sql.unsafe("INSERT INTO ad507.addresses(id,code,address_type,status,name,source) VALUES($1::uuid,'AD507-MEDIATEST','BUSINESS','DRAFT','Isolated fixture','USER_REQUEST')",[addressId]);
  await sql.unsafe("INSERT INTO ad507.address_ownership(address_id,user_id) VALUES($1::uuid,$2::uuid)",[addressId,owner]);
  const key=`addresses/${addressId}/logo/${'a'.repeat(64)}.webp`;
  await sql.unsafe("INSERT INTO ad507.address_media(address_id,media_type,storage_key) VALUES($1::uuid,'LOGO',$2)",[addressId,key]);
  const ownerAuth = createMediaAuthorizer(sql,owner), strangerAuth=createMediaAuthorizer(sql,stranger), adminAuth=createMediaAuthorizer(sql,reviewer);
  const scope={ownerId:owner,addressId,role:'logo' as const,storageKey:key};
  expect(await ownerAuth({...scope,action:'upload'})).toBe(true);
  expect(await ownerAuth({...scope,action:'read'})).toBe(true);
  expect(await ownerAuth({...scope,action:'delete'})).toBe(true);
  expect(await strangerAuth({...scope,ownerId:stranger,action:'read'})).toBe(false);
  expect(await strangerAuth({...scope,action:'upload'})).toBe(false);
  expect(await adminAuth({...scope,ownerId:reviewer,action:'read'})).toBe(true);
  expect(await adminAuth({...scope,ownerId:reviewer,action:'delete'})).toBe(false);
  expect(await ownerAuth({...scope,storageKey:key.replace('/logo/','/photo/'),action:'read'})).toBe(false);
  await sql.unsafe("UPDATE ad507.addresses SET status='PENDING_REVIEW' WHERE id=$1::uuid",[addressId]);
  expect(await ownerAuth({...scope,action:'upload'})).toBe(false);
  expect(await ownerAuth({...scope,action:'delete'})).toBe(false);
  expect(await adminAuth({...scope,ownerId:reviewer,action:'read'})).toBe(true);
  await sql.unsafe("UPDATE ad507.users SET status='BLOCKED' WHERE id=$1::uuid",[owner]);
  expect(await ownerAuth({...scope,action:'read'})).toBe(false);
  await sql.unsafe("UPDATE ad507.addresses SET source='LEGACY' WHERE id=$1::uuid",[addressId]);
  expect(await adminAuth({...scope,ownerId:reviewer,action:'read'})).toBe(false);
  await sql.unsafe("UPDATE ad507.addresses SET source='USER_REQUEST',address_type='RESIDENTIAL' WHERE id=$1::uuid",[addressId]);
  expect(await adminAuth({...scope,ownerId:reviewer,action:'read'})).toBe(false);
});

test('media associations commit before PUT; concurrent retries, quotas and timeout recovery', async () => {
  const { createRequestMediaStorage } = await import('../request-media');
  const sharp = (await import('sharp')).default;
  const owner=crypto.randomUUID(), addressId=crypto.randomUUID();
  await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,'media-recovery@example.test')",[owner]);
  await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT')",[owner]);
  await sql.unsafe("INSERT INTO ad507.addresses(id,code,address_type,status,name,source,plan_id) SELECT $1::uuid,'AD507-MEDIARECOVERY','BUSINESS','DRAFT','Isolated fixture','USER_REQUEST',id FROM ad507.plans WHERE code='BUSINESS_FREE'",[addressId]);
  await sql.unsafe("INSERT INTO ad507.address_ownership(address_id,user_id) VALUES($1::uuid,$2::uuid)",[addressId,owner]);
  const db=postgres(isolatedDatabase,{max:4});
  let calls=0, fail=true;
  const settings={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
  const storage=createRequestMediaStorage(db,owner,settings,(async (url,init)=>{
    calls++;
    const key=new URL(String(url)).pathname.replace('/direcciones507-media/','');
    expect((await sql.unsafe('SELECT storage_key FROM ad507.address_media WHERE address_id=$1::uuid AND storage_key=$2',[addressId,key])).length).toBe(1);
    expect(init!.method).toBe('PUT');
    if(fail) throw new Error('ambiguous timeout with secret upstream details');
    return new Response(null,{status:200});
  }) as typeof fetch);
  const bytes=await sharp({create:{width:8,height:8,channels:3,background:'red'}}).png().toBuffer();
  const input={ownerId:owner,addressId,role:'logo' as const,bytes,mime:'image/png'};
  try {
    await expect(storage.storeOptimized(input)).rejects.toThrow('R2_REQUEST_FAILED');
    expect((await sql.unsafe('SELECT storage_key FROM ad507.address_media WHERE address_id=$1::uuid',[addressId])).length).toBe(1);
    fail=false;
    const repeated=await Promise.all(Array.from({length:6},()=>storage.storeOptimized(input)));
    expect(new Set(repeated.map(r=>r.storageKey)).size).toBe(1);
    expect((await sql.unsafe('SELECT count(*)::int AS n FROM ad507.address_media WHERE address_id=$1::uuid',[addressId]))[0].n).toBe(1);
    expect((await sql.unsafe("SELECT count(*)::int AS n FROM ad507.audit_log WHERE actor_user_id=$1::uuid AND action='MEDIA_UPLOAD_INTENT'",[owner]))[0].n).toBe(1);
    const different=await sharp({create:{width:8,height:8,channels:3,background:'blue'}}).png().toBuffer();
    await expect(storage.storeOptimized({...input,bytes:different})).rejects.toThrow('MEDIA_LIMIT_EXCEEDED');
    expect(calls).toBe(7);
    await sql.unsafe("UPDATE ad507.addresses SET status='PENDING_REVIEW' WHERE id=$1::uuid",[addressId]);
    await expect(storage.storeOptimized(input)).rejects.toThrow('MEDIA_FORBIDDEN');
    expect(calls).toBe(7);
  } finally { await db.end(); }
});

test('request lifecycle persists all five products, deduplicates and separates moderation from publication', async () => {
  const {createRequestRepository}=await import('../request-repository');
  const sharp=(await import('sharp')).default;
  const owner=crypto.randomUUID(), reviewer=crypto.randomUUID(), outsider=crypto.randomUUID();
  for(const [id,email,role]of [[owner,'request-owner@example.test','CLIENT'],[reviewer,'request-admin@example.test','ADMIN'],[outsider,'request-outsider@example.test','CLIENT']]){await sql.unsafe('INSERT INTO ad507.users(id,email) VALUES($1::uuid,$2)',[id,email]);await sql.unsafe('INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,$2)',[id,role]);}
  const settings={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
  let failUploads=false;
  const repo=createRequestRepository(sql,{r2:settings,fetch:(async()=>{if(failUploads)throw Error('private upstream detail');return new Response(null,{status:200});}) as typeof fetch});
  const png=await sharp({create:{width:12,height:12,channels:3,background:'red'}}).png().toBuffer();
  const logo={role:'logo' as const,bytes:png,mime:'image/png'},photo={...logo,role:'photo' as const};
  const base={type:'BUSINESS',plan:'BUSINESS_FREE',name:'Full request',reference:'Near park',description:'',latitude:8.1,longitude:-80.9,phone:'61234567',landlinePhone:'9981234',email:'customer@example.test',hours:'8 a 5'};
  const products=[{type:'RESIDENTIAL',plan:'RESIDENTIAL',files:[]},{type:'PLACE',plan:'PLACE',files:[photo]},{type:'BUSINESS',plan:'BUSINESS_FREE',files:[logo]},{type:'BUSINESS',plan:'BUSINESS_PREMIUM',files:[logo]},{type:'BUSINESS',plan:'BUSINESS_PREMIUM_PRO',files:[logo,photo]}];
  for(const [i,p]of products.entries()){
    const raw={...base,type:p.type,plan:p.plan,name:base.name+i,...(p.plan==='BUSINESS_PREMIUM_PRO'?{commercialDescription:'Commercial text',namedCode:'Test-name',postalCode:'0901',instagram:'https://www.instagram.com/test/'}:{})};
    const key='request-key-'+String(i).padStart(20,'0'),created=await repo.submit(owner,key,raw,p.files);
    expect(created.status).toBe('PENDING_REVIEW');expect(created.code).toBeNull();
    expect((await repo.submit(owner,key,raw,p.files)).id).toBe(created.id);
    expect((await repo.submit(owner,'different-'+key,raw,p.files)).id).toBe(created.id);
    await expect(repo.submit(owner,key,{...raw,name:'different'},p.files)).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    const read=await repo.read(owner,created.id);expect(read.name).toBe(raw.name);expect(read.phone).toBe('+50761234567');expect(read.landlinePhone).toBe('+5079981234');expect(read.extras.email).toBe('customer@example.test');expect(read.media.every(m=>m.status==='READY')).toBe(true);
    expect(read.socials).toEqual(p.plan==='BUSINESS_PREMIUM_PRO'?[{platform:'instagram',url:'https://www.instagram.com/test/'}]:[]);
    expect(JSON.stringify(read)).not.toContain('request_key_hash');
    await expect(repo.read(outsider,created.id)).rejects.toThrow('REQUEST_NOT_FOUND');
    await expect(repo.review(owner,created.id,'APPROVED')).rejects.toThrow('FORBIDDEN');
    expect((await repo.review(reviewer,created.id,'APPROVED')).decision).toBe('APPROVED');
    expect((await repo.review(reviewer,created.id,'APPROVED')).decision).toBe('APPROVED');
    await expect(repo.review(reviewer,created.id,'REJECTED')).rejects.toThrow('INVALID_STATE_TRANSITION');
    await expect(repo.publish(reviewer,created.id)).rejects.toThrow('CANONICAL_PUBLICATION_NOT_READY');
    expect((await repo.read(reviewer,created.id)).status).toBe('PENDING_REVIEW');
  }
  expect((await sql.unsafe("SELECT count(*)::int AS n FROM ad507.audit_log WHERE actor_user_id=$1::uuid AND action='REQUEST_CREATED'",[owner]))[0].n).toBe(5);
  const rejected=await repo.submit(owner,'reject-000000000000000000',{...base,name:'Rejected'},[logo]);
  expect((await repo.review(reviewer,rejected.id,'REJECTED')).status).toBe('ARCHIVED');
  expect((await repo.review(reviewer,rejected.id,'REJECTED')).status).toBe('ARCHIVED');
  await expect(repo.review(reviewer,rejected.id,'APPROVED')).rejects.toThrow('INVALID_STATE_TRANSITION');
  failUploads=true;
  const recovering=await repo.submit(owner,'recover-00000000000000000',{...base,name:'Recover'},[logo]);
  expect(recovering.status).toBe('DRAFT');expect(recovering.error).toBe('MEDIA_UPLOAD_RETRY_REQUIRED');
  expect((await repo.read(owner,recovering.id)).media[0].status).toBe('PENDING');
  await expect(repo.review(reviewer,recovering.id,'APPROVED')).rejects.toThrow('INVALID_STATE_TRANSITION');
  failUploads=false;
  expect((await repo.submit(owner,'recover-00000000000000000',{...base,name:'Recover'},[logo])).status).toBe('PENDING_REVIEW');
  expect((await repo.read(owner,recovering.id)).media).toHaveLength(1);
  const before=(await sql.unsafe("SELECT count(*)::int AS n FROM ad507.addresses WHERE source='USER_REQUEST'"))[0].n;
  await expect(repo.submit(owner,'invalid-00000000000000000',base,[{...logo,bytes:png.subarray(0,12)}])).rejects.toThrow('INVALID_IMAGE');
  expect((await sql.unsafe("SELECT count(*)::int AS n FROM ad507.addresses WHERE source='USER_REQUEST'"))[0].n).toBe(before);
  await expect(repo.review(reviewer,(await sql.unsafe("SELECT id::text FROM ad507.addresses WHERE code='AD507-TESTBUSINESS'"))[0].id,'APPROVED')).rejects.toThrow('REQUEST_NOT_FOUND');
});

test('native request concurrency and canonical-provider recovery never allocate independently', async () => {
  const {createRequestRepository}=await import('../request-repository');
  const owner=(await sql.unsafe("SELECT id::text FROM ad507.users WHERE email='request-owner@example.test'"))[0].id,reviewer=(await sql.unsafe("SELECT id::text FROM ad507.users WHERE email='request-admin@example.test'"))[0].id;
  const db=postgres(isolatedDatabase,{max:8});
  const reserved=new Map<string,string>(),published=new Map<string,string>();let reserveCalls=0,publishCalls=0,fail=true;
  const canonical={historicalRegistryVerified:true as const,reserve:async({id}:{id:string})=>{reserveCalls++;if(!reserved.has(id))reserved.set(id,'AD507-ISOLATED'+String(reserved.size+1));return reserved.get(id)!;},publish:async({id}:{id:string})=>{publishCalls++;if(fail)throw Error('upstream failure');if(!published.has(id))published.set(id,'isolated-receipt-'+id);return {confirmed:true as const,receipt:published.get(id)!};}};
  const repo=createRequestRepository(db,{r2:null,canonical}),raw={type:'RESIDENTIAL',name:'Concurrent fixture',reference:'Park',latitude:8,longitude:-80};
  try{
    const attempts=await Promise.all(Array.from({length:8},(_,i)=>repo.submit(owner,'parallel-key-'+String(i).padStart(16,'0'),raw,[])));
    expect(new Set(attempts.map(r=>r.id)).size).toBe(1);expect(attempts.every(r=>r.status==='PENDING_REVIEW')).toBe(true);
    const id=attempts[0].id;await expect(repo.publish(reviewer,id)).rejects.toThrow('APPROVAL_REQUIRED');expect(reserveCalls).toBe(0);
    await repo.review(reviewer,id,'APPROVED');await expect(repo.publish(reviewer,id)).rejects.toThrow('upstream failure');
    expect((await repo.read(owner,id)).status).toBe('PENDING_REVIEW');expect((await repo.read(owner,id)).code).toBe('AD507-ISOLATED1');
    fail=false;const results=await Promise.all(Array.from({length:5},()=>repo.publish(reviewer,id)));
    expect(results.every(r=>r.status==='ACTIVE')).toBe(true);expect(reserveCalls).toBe(1);expect(publishCalls).toBe(2);expect(published.size).toBe(1);
    expect((await sql.unsafe("SELECT count(*)::int AS n FROM ad507.audit_log WHERE entity_id=$1 AND action='REQUEST_PUBLISHED'",[id]))[0].n).toBe(1);
    const collision=await repo.submit(owner,'collision-0000000000000000',{...raw,name:'Collision'},[]);await repo.review(reviewer,collision.id,'APPROVED');
    const bad=createRequestRepository(db,{r2:null,canonical:{...canonical,reserve:async()=> 'AD507-TESTBUSINESS'}});
    await expect(bad.publish(reviewer,collision.id)).rejects.toThrow();expect((await repo.read(owner,collision.id)).code).toBeNull();expect(publishCalls).toBe(2);
    await expect(createRequestRepository(db,{r2:null}).publish(reviewer,collision.id)).rejects.toThrow('CANONICAL_PUBLICATION_NOT_READY');
  }finally{await db.end();}
});

test('request routes default closed and development context validates authentication, CSRF and multipart', async () => {
  const {requireLegalAcceptance,LEGAL_REVIEW_VERSION}=await import('../legal');
  const {handleRequestRoutes}=await import('../request-routes');const {createRequestRepository}=await import('../request-repository');
  const owner=(await sql.unsafe("SELECT id::text FROM ad507.users WHERE email='request-owner@example.test'"))[0].id;
  const repository=createRequestRepository(sql,{r2:null});let user:any={id:owner,roles:['CLIENT']};
  const context={enabled:true,sql,auth:{currentUser:async()=>user},repository,r2:null};
  const req=(originHeader:string=origin)=>{const body=new FormData();body.append('payload',JSON.stringify({legalAcceptance:{accepted:true,version:LEGAL_REVIEW_VERSION},type:'RESIDENTIAL',name:'Multipart fixture',reference:'Park',latitude:8,longitude:-80}));return new Request(origin+'/v1/user/requests',{method:'POST',headers:{origin:originHeader,'idempotency-key':'multipart-0000000000000000'},body});};
  expect((await handleRequestRoutes(req(),{...context,enabled:false}))!.status).toBe(503);
  expect((await handleRequestRoutes(req('https://evil.test'),context))!.status).toBe(403);
  user=null;expect((await handleRequestRoutes(req(),context))!.status).toBe(401);
  user={id:owner,roles:['OPERATOR']};expect((await handleRequestRoutes(req(),context))!.status).toBe(403);
  user={id:owner,roles:['CLIENT']};const response=(await handleRequestRoutes(req(),context))!;expect(response.status).toBe(200);expect((await response.json()).request.status).toBe('PENDING_REVIEW');
  const forbidden=new Request(origin+'/v1/admin/requests/'+crypto.randomUUID()+'/approve',{method:'POST',headers:{origin}});expect((await handleRequestRoutes(forbidden,context))!.status).toBe(403);
  expect((await runtimeGet('/v1/user/requests')).status).toBe(503);
});

test('runtime privilege proposal grants application access without ownership, DDL or migration writes',async()=>{
  const db=postgres(isolatedDatabase,{max:1,connect_timeout:3});
  const rollback=new Error('ROLLBACK_RUNTIME_ROLE_FIXTURE');
  try{
    try{
      await db.begin(async connection=>{
    await connection.unsafe("SET LOCAL lock_timeout='2000ms'");
    await connection.unsafe("SET LOCAL statement_timeout='3000ms'");
    await connection.unsafe('CREATE SCHEMA IF NOT EXISTS radar');
    await connection.unsafe(readFileSync(new URL('../schema-proposals/postgres-runtime-role.sql',import.meta.url),'utf8'));
    await connection.unsafe('SET LOCAL ROLE ad507_runtime');
    const [role]=await connection.unsafe("SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname=current_user");
    expect(role).toEqual({rolsuper:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false,rolbypassrls:false,rolcanlogin:false});
    const [permissions]=await connection.unsafe("SELECT has_schema_privilege(current_user,'ad507','CREATE') AS ddl,has_table_privilege(current_user,'ad507.users','SELECT') AS read_users,has_table_privilege(current_user,'ad507.users','INSERT') AS insert_users,has_table_privilege(current_user,'ad507.users','TRUNCATE') AS truncate_users,has_table_privilege(current_user,'ad507.schema_migrations','INSERT,UPDATE,DELETE') AS write_ledger");
    expect(permissions).toEqual({ddl:false,read_users:true,insert_users:true,truncate_users:false,write_ledger:false});
    expect((await connection.unsafe('SELECT count(*)::int AS n FROM ad507.users'))[0].n).toBeGreaterThan(0);
    let denied=false;
    try{await connection.unsafe('CREATE TABLE ad507.forbidden_runtime_ddl(id int)');}
    catch(error){expect((error as {code?:string}).code).toBe('42501');denied=true;}
    expect(denied).toBe(true);
    throw rollback;
      });
    }catch(error){if(error!==rollback)throw error;}
    expect((await db.unsafe("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ad507_runtime') AS present"))[0].present).toBe(false);
  }finally{await db.end({timeout:1});}
},15000);

test('database security audit is read only and reports actual role and connection without identities',async()=>{
  const {inspectDatabaseSecurity}=await import('../scripts/postgres-security-audit');
  const report=await inspectDatabaseSecurity(sql);
  expect(report.readOnly).toBe(true);
  expect(report.role.superuser).toBe(true);
  expect(report.role.ownedOrEffectivelyOwnedTables).toBeGreaterThan(0);
  expect(typeof report.connection.encrypted).toBe('boolean');
  expect(report.networkIsolationVerified).toBe(false);
  expect(report.backupVerified).toBe(false);
  expect(JSON.stringify(report)).not.toContain(password);
  const refused={begin:async(_mode:string,fn:any)=>fn({unsafe:async(q:string)=>q.includes('transaction_read_only')?[{read_only:false}]:[]})} as any;
  await expect(inspectDatabaseSecurity(refused)).rejects.toThrow('READ_ONLY_REQUIRED');
});

test('opt-in database audit has no default side effects or secret logging',async()=>{
  const {runOptInDatabaseSecurityAudit}=await import('../scripts/postgres-security-audit');
  const logs:string[]=[];const write=(v:string)=>logs.push(v);
  await runOptInDatabaseSecurityAudit({} as any,{},write);
  await runOptInDatabaseSecurityAudit({} as any,{AD507_DATABASE_SECURITY_AUDIT_ENABLED:'false'},write);
  expect(logs).toEqual([]);
  const env={AD507_DATABASE_SECURITY_AUDIT_ENABLED:'true',DATABASE_URL:'postgres://hidden-user:secret-fixture@postgres.railway.internal:5432/private-db'};
  await runOptInDatabaseSecurityAudit(sql,env,write);
  expect(logs).toHaveLength(1);
  const report=JSON.parse(logs[0].replace('AD507_DATABASE_SECURITY_AUDIT ',''));
  expect(report.ok).toBe(true);expect(report.readOnly).toBe(true);expect(report.endpoint).toBe('PRIVATE_RAILWAY');
  expect(logs[0]).not.toContain('secret-fixture');expect(logs[0]).not.toContain('hidden-user');expect(logs[0]).not.toContain('private-db');
  await runOptInDatabaseSecurityAudit({begin:async()=>{throw Error('private-error');}} as any,env,write);
  expect(logs[1]).toBe('AD507_DATABASE_SECURITY_AUDIT {"ok":false,"error":"DATABASE_SECURITY_NOT_VERIFIED"}');
});

test('read-only preflight inventories canonical schema and repeated proposals preserve existing codes',async()=>{
  const {inspectCanonicalSchema}=await import('../scripts/integration-preflight');
  const before=await sql.unsafe("SELECT id::text,code,source FROM ad507.addresses WHERE source<>'USER_REQUEST' ORDER BY id");
  const report=await inspectCanonicalSchema(sql);
  expect(report.readOnly).toBe(true);expect(report.missingTables).toEqual([]);expect(report.missingRequestColumns).toEqual([]);
  expect(report.schemaFingerprint).toMatch(/^[a-f0-9]{64}$/);expect(report.allocationVerified).toBe(false);expect(report.publicationVerified).toBe(false);
  expect(report.constraints.some(c=>c.name==='addresses_code_key'&&c.type==='u')).toBe(true);
  expect(JSON.stringify(report)).not.toContain('request-owner@example.test');
  await sql.unsafe(readFileSync(new URL('../schema-proposals/landline.sql',import.meta.url),'utf8'));
  await sql.unsafe(readFileSync(new URL('../schema-proposals/requests.sql',import.meta.url),'utf8'));
  expect(await sql.unsafe("SELECT id::text,code,source FROM ad507.addresses WHERE source<>'USER_REQUEST' ORDER BY id")).toEqual(before);
  const connection=await sql.reserve();
  try{
    await connection.unsafe('BEGIN');
    await connection.unsafe('ALTER TABLE ad507.address_media ALTER COLUMN upload_status TYPE varchar(20)');
    const collision=async()=>{await connection.unsafe(readFileSync(new URL('../schema-proposals/requests.sql',import.meta.url),'utf8'));};
    await expect(collision()).rejects.toThrow('REQUEST_COLUMN_COLLISION');
  }finally{await connection.unsafe('ROLLBACK');connection.release();}
  expect((await sql.unsafe("SELECT data_type FROM information_schema.columns WHERE table_schema='ad507' AND table_name='address_media' AND column_name='upload_status'"))[0].data_type).toBe('text');
  // Explicit reserved connection keeps the intentionally aborted test transaction
  // separate from the shared pool and releases it before subsequent fixture reads.
  const readOnly=await sql.reserve();
  try{
    await readOnly.unsafe('BEGIN READ ONLY');
    const forbidden=async()=>{await readOnly.unsafe("UPDATE ad507.addresses SET name='forbidden' WHERE false");};
    await expect(forbidden()).rejects.toThrow();
  }finally{await readOnly.unsafe('ROLLBACK');readOnly.release();}
});

test('ADMIN creates without client identity; transfer and reversal only change ownership and audit',async()=>{
  const {createRequestRepository}=await import('../request-repository');
  const {createNewAddressPublication,newPublicAddress,renderNewPublicAddress}=await import('../new-address-publication');
  const sharp=(await import('sharp')).default;
  const db=postgres(isolatedDatabase,{max:8});
  const settings={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
  const http=(async(url:any)=>String(url).includes('action=list')?Response.json({ok:true,codes:[{codigo:'AD507-0038'}]}):new Response(null,{status:200})) as typeof fetch;
  const repo=createRequestRepository(db,{r2:settings,fetch:http,canonical:createNewAddressPublication(db,{namespaceExclusive:true,fetch:http})});
  const file={role:'logo' as const,mime:'image/png',bytes:await sharp({create:{width:12,height:12,channels:3,background:'green'}}).png().toBuffer()};
  const raw={type:'BUSINESS',plan:'BUSINESS_FREE',name:'ADMIN temporary address',reference:'Near park',latitude:8.1,longitude:-80.9};
  try{
    const created=await repo.createAdmin(adminId,'admin-create-0000000000001',raw,[file]);
    expect(created.status).toBe('PENDING_REVIEW');
    expect((await repo.read(adminId,created.id)).ownerId).toBe(adminId);
    expect((await repo.createAdmin(adminId,'admin-create-0000000000001',raw,[file])).id).toBe(created.id);
    await expect(repo.createAdmin(clientId,'admin-create-0000000000002',raw,[file])).rejects.toThrow('FORBIDDEN');
    await expect(repo.publish(adminId,created.id)).rejects.toThrow('APPROVAL_REQUIRED');
    await repo.review(adminId,created.id,'APPROVED');
    const results=await Promise.all(Array.from({length:4},()=>repo.publish(adminId,created.id)));
    expect(new Set(results.map(r=>r.code)).size).toBe(1);
    expect(results.every(r=>r.status==='ACTIVE')).toBe(true);
    expect(results[0].code).toBe('AD507-N'+(BigInt('0x'+createHash('sha256').update(created.id).digest('hex'))%100000000n).toString().padStart(8,'0'));
    const pub=await newPublicAddress(db,results[0].code,origin);expect(pub?.name).toBe(raw.name);
    expect(JSON.stringify(pub)).not.toContain('storageKey');expect(JSON.stringify(pub)).not.toContain('createdByAdmin');
    const html=renderNewPublicAddress(pub!);expect(html).toContain(raw.name);expect(html).toContain('const data = {');
    for(const script of html.matchAll(/<script(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/g))expect(()=>new Function(script[1])).not.toThrow();
    const before=await db.unsafe('SELECT to_jsonb(a) AS row FROM ad507.addresses a WHERE id=$1::uuid',[created.id]);
    const media=await db.unsafe('SELECT to_jsonb(m) AS row FROM ad507.address_media m WHERE address_id=$1::uuid',[created.id]);
    await expect(repo.transfer(clientId,created.id,adminId,clientId)).rejects.toThrow('FORBIDDEN');
    await expect(repo.transfer(adminId,created.id,adminId,crypto.randomUUID())).rejects.toThrow('FORBIDDEN');
    const transfers=await Promise.all(Array.from({length:4},()=>repo.transfer(adminId,created.id,adminId,clientId)));
    expect(transfers.filter(t=>!t.unchanged)).toHaveLength(1);
    expect((await repo.read(clientId,created.id)).ownerId).toBe(clientId);
    const events=await db.unsafe("SELECT before_json,after_json FROM ad507.audit_log WHERE entity_id=$1 AND action='ADDRESS_OWNERSHIP_TRANSFERRED'",[created.id]);
    expect(events).toHaveLength(1);expect(events[0].before_json.ownerId).toBe(adminId);expect(events[0].after_json.ownerId).toBe(clientId);
    await expect(repo.transfer(adminId,created.id,adminId,adminId)).rejects.toThrow('OWNERSHIP_CONFLICT');
    await repo.transfer(adminId,created.id,clientId,adminId);
    await expect(repo.read(clientId,created.id)).rejects.toThrow('REQUEST_NOT_FOUND');
    expect(await db.unsafe('SELECT to_jsonb(a) AS row FROM ad507.addresses a WHERE id=$1::uuid',[created.id])).toEqual(before);
    expect(await db.unsafe('SELECT to_jsonb(m) AS row FROM ad507.address_media m WHERE address_id=$1::uuid',[created.id])).toEqual(media);
    const disabled=createNewAddressPublication(db,{namespaceExclusive:false,fetch:http});
    await expect(disabled.reserve({id:created.id,type:'BUSINESS',plan:'BUSINESS_FREE',name:'test',requestedName:''})).rejects.toThrow('HISTORICAL_NAMESPACE_NOT_VERIFIED');
    const collision=createNewAddressPublication(db,{namespaceExclusive:true,fetch:(async()=>Response.json({ok:true,codes:[{codigo:results[0].code}]})) as typeof fetch});
    await expect(collision.reserve({id:created.id,type:'BUSINESS',plan:'BUSINESS_FREE',name:'test',requestedName:''})).rejects.toThrow('CANONICAL_CODE_COLLISION');
    const residential=await repo.createAdmin(adminId,'admin-residential-00000001',{type:'RESIDENTIAL',name:'New residential',reference:'Park',latitude:8,longitude:-80},[]);
    await repo.review(adminId,residential.id,'APPROVED');expect((await repo.publish(adminId,residential.id)).status).toBe('ACTIVE');
    expect(await newPublicAddress(db,(await repo.read(adminId,residential.id)).code,origin)).toBeNull();
    await expect(repo.transfer(adminId,(await db.unsafe("SELECT id::text FROM ad507.addresses WHERE code='AD507-TESTBUSINESS'"))[0].id,adminId,clientId)).rejects.toThrow('REQUEST_NOT_FOUND');
  }finally{await db.end();}
});

test('ADMIN creation reuses the multipart route; transfer protects CSRF and expected owner',async()=>{
  const {handleRequestRoutes}=await import('../request-routes');const {createRequestRepository}=await import('../request-repository');
  const {adminCreationHtml}=await import('../user-panel');
  let user:any={id:adminId,roles:['ADMIN']};const context={enabled:true,sql,auth:{currentUser:async()=>user},repository:createRequestRepository(sql,{r2:null}),r2:null};
  const form=()=>{const body=new FormData();body.append('payload',JSON.stringify({type:'RESIDENTIAL',name:'Route admin address',reference:'Park',latitude:8,longitude:-80}));return new Request(origin+'/v1/admin/requests',{method:'POST',headers:{origin,'idempotency-key':'admin-route-0000000000001'},body});};
  const response=(await handleRequestRoutes(form(),context))!;expect(response.status).toBe(200);const id=(await response.json()).request.id;
  user={id:clientId,roles:['CLIENT']};expect((await handleRequestRoutes(form(),context))!.status).toBe(403);
  user={id:adminId,roles:['ADMIN']};
  const transfer=new Request(origin+'/v1/admin/requests/'+id+'/transfer',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({expectedOwner:adminId,targetId:clientId})});
  expect((await handleRequestRoutes(transfer,context))!.status).toBe(200);
  const denied=new Request(origin+'/v1/admin/requests/'+id+'/transfer',{method:'POST',headers:{origin:'https://evil.test','content-type':'application/json'},body:'{}'});
  expect((await handleRequestRoutes(denied,context))!.status).toBe(403);
  const html=adminCreationHtml();expect(html).toContain("fetch('/v1/admin/requests'");expect(html).toContain('/v1/user/panel?adminCreate=1');
  for(const script of html.matchAll(/<script(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/g))expect(()=>new Function(script[1])).not.toThrow();
});

test('commercial and country rollback preserves historical rows and rejects new data',async()=>{
  const name='ad507_rollback_'+crypto.randomUUID().replaceAll('-','');
  await sql.unsafe('CREATE DATABASE '+name);
  const url=new URL(isolatedDatabase);url.pathname='/'+name;const db=postgres(url.href,{max:1});const connection=await db.reserve();
  try{
    for(const file of ['0000_migration_ledger.sql','0001_core_foundation.sql','0002_plan_catalog.sql']){await connection.unsafe(readFileSync(new URL('db/migrations/'+file,root),'utf8'));console.info('rollback proof: applied '+file);}
    await connection.unsafe("INSERT INTO ad507.addresses(code,address_type,status,name,source) VALUES('AD507-OLD','BUSINESS','ACTIVE','Untouched historical','LEGACY')");
    const before=await connection.unsafe('SELECT code,name,source,status FROM ad507.addresses');
    for(const file of ['landline.sql','requests.sql','countries.sql']){await connection.unsafe(readFileSync(new URL('../schema-proposals/'+file,import.meta.url),'utf8'));console.info('rollback proof: applied '+file);}
    const columns=await connection.unsafe("SELECT column_name FROM information_schema.columns WHERE table_schema='ad507' AND table_name='addresses' AND column_name IN ('landline_phone','request_key_hash','request_payload_hash','request_data','review_decision','reviewed_by','publication_receipt')");expect(columns).toHaveLength(7);
    await connection.unsafe(readFileSync(new URL('../schema-proposals/rollback-countries.sql',import.meta.url),'utf8'));
    await connection.unsafe(readFileSync(new URL('../schema-proposals/rollback-requests.sql',import.meta.url),'utf8'));console.info('rollback proof: restored original schema');
    expect(await connection.unsafe('SELECT code,name,source,status FROM ad507.addresses')).toEqual(before);
    expect((await connection.unsafe("SELECT is_nullable FROM information_schema.columns WHERE table_schema='ad507' AND table_name='addresses' AND column_name='code'"))[0].is_nullable).toBe('NO');
    for(const file of ['landline.sql','requests.sql','countries.sql']){await connection.unsafe(readFileSync(new URL('../schema-proposals/'+file,import.meta.url),'utf8'));console.info('rollback proof: applied '+file);}
    await connection.unsafe("UPDATE ad507.addresses SET request_data='{}'::jsonb,source='USER_REQUEST' WHERE code='AD507-OLD'");
    let countryRollbackError='';
    try{await connection.unsafe(readFileSync(new URL('../schema-proposals/rollback-countries.sql',import.meta.url),'utf8'));}catch(error){countryRollbackError=String(error);}finally{await connection.unsafe('ROLLBACK');}
    expect(countryRollbackError).toContain('COUNTRY_ROLLBACK_REQUIRES_DATA_PRESERVATION');
    expect((await connection.unsafe("SELECT country_code FROM ad507.addresses WHERE code='AD507-OLD'"))[0].country_code).toBe('PA');
    let rollbackError='';
    try{await connection.unsafe(readFileSync(new URL('../schema-proposals/rollback-requests.sql',import.meta.url),'utf8'));}catch(error){rollbackError=String(error);}finally{await connection.unsafe('ROLLBACK');}
    expect(rollbackError).toContain('ROLLBACK_REQUIRES_DATA_PRESERVATION');
    expect((await connection.unsafe("SELECT request_data FROM ad507.addresses WHERE code='AD507-OLD'"))[0].request_data).toEqual({});
  }finally{await connection.unsafe('ROLLBACK').catch(()=>{});connection.release();await db.end({timeout:1});await sql.unsafe('DROP DATABASE '+name);}
},15000);

test('new publication HTTP serves the existing template and PostgreSQL API; historical routes remain separate',async()=>{
  const {handleNewPublicRoutes}=await import('../new-address-publication');
  const code=(await sql.unsafe("SELECT code FROM ad507.addresses WHERE name='ADMIN temporary address'"))[0].code;
  const server=Bun.serve({port:0,hostname:'127.0.0.1',fetch:async req=>(await handleNewPublicRoutes(req,{enabled:true,sql,r2:null}))??new Response(null,{status:404})});
  try{
    const base='http://127.0.0.1:'+server.port;
    const html=await fetch(base+'/'+code+'/');expect(html.status).toBe(200);const text=await html.text();expect(text).toContain('ADMIN temporary address');expect(text).not.toContain('{{CANONICAL}}');
    expect(text).toContain('https://direcciones.lat/'+code+'/');
    const api=await fetch(base+'/v1/addresses/'+code);expect(api.status).toBe(200);expect((await api.json()).address.code).toBe(code);
    expect((await fetch(base+'/AD507-TESTBUSINESS/')).status).toBe(404);
    const privatePhoto=(await sql.unsafe("SELECT m.id::text FROM ad507.address_media m JOIN ad507.addresses a ON a.id=m.address_id WHERE a.code=$1",[code]))[0].id;
    expect((await fetch(base+'/v1/addresses/'+code+'/media/'+privatePhoto)).status).toBe(503);
    expect(await handleNewPublicRoutes(new Request(base+'/'+code+'/'),{enabled:false,sql,r2:null})).toBeNull();
  }finally{server.stop(true);}
});

test('ADMIN five products reuse quotas and concurrent distinct reservations have unique codes',async()=>{
  const {createRequestRepository}=await import('../request-repository');const {createNewAddressPublication}=await import('../new-address-publication');
  const sharp=(await import('sharp')).default;const db=postgres(isolatedDatabase,{max:8});
  const settings={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
  const http=(async(url:any)=>String(url).includes('action=list')?Response.json({ok:true,codes:[{codigo:'AD507-0038'}]}):new Response(null,{status:200})) as typeof fetch;
  const repo=createRequestRepository(db,{r2:settings,fetch:http,canonical:createNewAddressPublication(db,{namespaceExclusive:true,fetch:http})});
  const png=await sharp({create:{width:8,height:8,channels:3,background:'yellow'}}).png().toBuffer();const logo={role:'logo' as const,bytes:png,mime:'image/png'},photo={...logo,role:'photo' as const};
  const products=[{type:'RESIDENTIAL',plan:'RESIDENTIAL',files:[]},{type:'PLACE',plan:'PLACE',files:[photo]},{type:'BUSINESS',plan:'BUSINESS_FREE',files:[logo]},{type:'BUSINESS',plan:'BUSINESS_PREMIUM',files:[logo]},{type:'BUSINESS',plan:'BUSINESS_PREMIUM_PRO',files:[logo,photo]}];
  try{
    const created=[];
    for(const [i,p]of products.entries()){
      const r=await repo.createAdmin(adminId,'admin-products-00000000000'+i,{type:p.type,plan:p.plan,name:'ADMIN product '+i,reference:'Park',latitude:8,longitude:-80},p.files);
      expect(r.status).toBe('PENDING_REVIEW');expect((await repo.read(adminId,r.id)).media).toHaveLength(p.files.length);await repo.review(adminId,r.id,'APPROVED');created.push(r);
    }
    const published=await Promise.all(created.slice(1).map(r=>repo.publish(adminId,r.id)));
    expect(new Set(published.map(r=>r.code)).size).toBe(4);expect(published.every(r=>r.status==='ACTIVE'&&r.code!=='AD507-0038')).toBe(true);
    for(const r of created){await repo.transfer(adminId,r.id,adminId,clientId);expect((await repo.read(clientId,r.id)).ownerId).toBe(clientId);await repo.transfer(adminId,r.id,clientId,adminId);}
  }finally{await db.end();}
});

test('individual commercial staging, verified cutover and rollback preserve original codes and legacy snapshots',async()=>{
  const {createRequestRepository}=await import('../request-repository');const {createNewAddressPublication,newPublicAddress,handleNewPublicRoutes}=await import('../new-address-publication');
  const {renderCommercialBridge,snapshotHash}=await import('../commercial-migration');const {historicalHoursSource}=await import('../historical-card');const {runInNewContext}=await import('node:vm');
  const state=(hours:string,day:number,minute:number)=>runInNewContext('('+historicalHoursSource+')(hours,day,minute)',{hours,day,minute});
  expect(state('Martes-Domingo 3:00 pm-2:00 am',1,22*60)).toEqual({open:true,close:120});
  expect(state('Martes-Domingo 3:00 pm-2:00 am',0,60)).toEqual({open:true,close:120});
  expect(state('Martes-Domingo 3:00 pm-2:00 am',0,120)).toEqual({open:false,next:null});
  expect(state('Martes-Domingo 3:00 pm-12:00 am',1,22*60)).toEqual({open:true,close:0});
  expect(state('Lunes-Sábado 9:00 am-7:00 pm, Domingos 10:00 am a 4:00 pm',6,17*60)).toEqual({open:false,next:null});
  expect(state('7:00-4:30',0,600)).toBeNull();
  const sharp=(await import('sharp')).default;
  const {createAddressEditing}=await import('../address-editing');
  const png=await sharp({create:{width:5,height:5,channels:3,background:'blue'}}).png().toBuffer();
  const db=postgres(isolatedDatabase,{max:8});const snapshots:any[]=[];const bridges=new Map<string,string>();let listed=true,changed=false;
  const http=(async(url:any)=>{const target=String(url);if(target.includes('action=list'))return Response.json({ok:true,codes:listed?snapshots.map(s=>({codigo:s.code})):[]});if(target.endsWith('.png'))return new Response(changed?await sharp(png).negate().png().toBuffer():png,{headers:{'content-type':'image/png'}});return new Response(bridges.get(target)??'old page',{headers:{'content-type':'text/html'}});}) as typeof fetch;
  const repo=createRequestRepository(db,{r2:null,fetch:http,canonical:{...createNewAddressPublication(db,{namespaceExclusive:false,fetch:http}),historicalRegistryVerified:true}});
  try{
    for(const [i,plan]of ['BUSINESS_FREE','BUSINESS_PREMIUM','BUSINESS_PREMIUM_PRO','PLACE'].entries()){
      const code='AD507-HISTORICAL'+i,s={version:44,code,publicUrl:'https://direcciones507.com/'+code.toLowerCase()+'/',coreOrigin:origin,type:plan==='PLACE'?'PLACE':'BUSINESS',plan,name:'Original commercial '+i,reference:'Original reference',latitude:8.123456,longitude:-80.123456,phone:'+507 6000-0000',media:plan==='PLACE'?[{type:'IMAGE',url:'https://direcciones507.com/assets/place.png'}]:[{type:'LOGO',url:'https://direcciones507.com/assets/logo.png'},{type:'IMAGE',url:'https://direcciones507.com/assets/photo.png'}],socials:plan==='PLACE'?{}:{instagram:'https://instagram.com/original'},OWNER:'private-original-owner',PIN:'private-original-pin'};
      snapshots.push(s);await expect(repo.stageHistorical(clientId,'historical-client-000000'+i,s)).rejects.toThrow('FORBIDDEN');
      const key='historical-admin-0000000'+i,created=(await Promise.all([repo.stageHistorical(adminId,key,s),repo.stageHistorical(adminId,key,s)]))[0];
      expect((await repo.stageHistorical(adminId,key,s)).id).toBe(created.id);expect(created.code).toBe(code);await expect(repo.stageHistorical(adminId,key,{...s,name:'Changed'})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
      await expect(repo.publish(adminId,created.id)).rejects.toThrow('APPROVAL_REQUIRED');await repo.review(adminId,created.id,'APPROVED');
      await expect(repo.publish(adminId,created.id)).rejects.toThrow('MIGRATION_BRIDGE_NOT_VERIFIED');expect(await newPublicAddress(db,code,origin)).toBeNull();
      const modernBridge=renderCommercialBridge(s,created.id,origin),ogUrl=origin+'/v1/addresses/'+code+'/og-image';
      expect(modernBridge).toContain('property="og:image" content="'+ogUrl+'"');expect(modernBridge).toContain('name="twitter:image" content="'+ogUrl+'"');expect(modernBridge).not.toContain('{{OG_IMAGE}}');expect(modernBridge).toContain('id="historical-card-fix"');expect(modernBridge).toContain('id="codigoPostalContainer" hidden');expect(modernBridge).toContain('historicalHoursState');expect(modernBridge).toContain('btnStats');expect(modernBridge).toContain('id="addressQrPoster"');expect(modernBridge).toContain('id="continuousGallery"');expect(modernBridge).toContain('Foto anterior');expect(modernBridge).toContain('Foto siguiente');expect(modernBridge).toContain('Imprimir cartel QR');expect(modernBridge).toContain('@page{size:letter;margin:0}');expect(modernBridge).toContain("'#btnHorario', '#btnRef', '#codigoPostalContainer', '.double-row-buttons'");expect(modernBridge).not.toContain("const mobile=matchMedia('(min-width:0px)');");
      const ogContext={enabled:true,sql:db,r2:null,fetch:http};
      const frameUrl=origin+'/v1/historical-card/'+created.id+'/'+snapshotHash(s)+'/'+code;
      const frame=()=>handleNewPublicRoutes(new Request(frameUrl),ogContext);
      expect((await frame())?.status).toBe(404);
      expect((await handleNewPublicRoutes(new Request(ogUrl),ogContext))?.status).toBe(404);
      bridges.set(s.publicUrl,i===0?renderCommercialBridge(s,created.id,origin,false,false,false,false,false):modernBridge);const published=await Promise.all([repo.publish(adminId,created.id),repo.publish(adminId,created.id)]);expect(published.every(p=>p.code===code&&p.status==='ACTIVE')).toBe(true);expect((await repo.read(adminId,created.id)).publicUrl).toBe(s.publicUrl);
      const rendered=await frame();
      expect(rendered?.status).toBe(200);
      expect(rendered?.headers.get('content-security-policy')).toContain('frame-ancestors https://direcciones507.com;');
      const frameHtml=await rendered!.text();
      expect(frameHtml).toContain('data-concept="cinematic"');
      expect(frameHtml).toContain('ad507-historical-card-ready:'+code);
      const contactUrl=origin+'/v1/addresses/'+code+'/contact.vcf';
      const vcard=await handleNewPublicRoutes(new Request(contactUrl),ogContext);
      expect(vcard?.status).toBe(plan==='PLACE'?404:200);
      if(plan!=='PLACE'){
        expect(frameHtml).toContain('id="btnSaveContact"');
        expect(vcard?.headers.get('content-disposition')).toBe('inline; filename="'+code+'.vcf"');
        expect(await vcard?.text()).toContain('URL:'+s.publicUrl);
      }
      expect(frameHtml).toContain('encodeURIComponent("'+s.publicUrl+'")');
      expect((await handleNewPublicRoutes(new Request(frameUrl.replace(snapshotHash(s),'0'.repeat(64))),ogContext))?.status).toBe(404);
      const og=await handleNewPublicRoutes(new Request(ogUrl),ogContext);expect(og?.status).toBe(200);expect(og?.headers.get('content-type')).toBe('image/jpeg');expect((await sharp(Buffer.from(await og!.arrayBuffer())).metadata()).format).toBe('jpeg');
      const pub=await newPublicAddress(db,code,origin);expect(pub?.url).toBe(s.publicUrl);expect(pub?.media.map(m=>m.url)).toEqual(s.media.map(m=>m.url));expect(JSON.stringify(pub)).not.toContain('private-original');
      if(plan!=='PLACE')expect(pub?.socials).toEqual([{platform:'instagram',url:'https://instagram.com/original'}]);
      const response=await handleNewPublicRoutes(new Request(origin+'/v1/addresses/'+code),{enabled:true,sql:db,r2:null});expect(response?.headers.get('access-control-allow-origin')).toBe('https://direcciones507.com');
      const before=(await db.unsafe('SELECT to_jsonb(a) AS row FROM ad507.addresses a WHERE id=$1::uuid',[created.id]))[0].row;
      await repo.transfer(adminId,created.id,adminId,clientId);expect((await db.unsafe('SELECT to_jsonb(a) AS row FROM ad507.addresses a WHERE id=$1::uuid',[created.id]))[0].row).toEqual(before);
      const editor=createAddressEditing(db,{r2:null,fetch:http});
      const detail=await repo.read(adminId,created.id);
      expect(detail.canEdit).toBe(true);expect((await repo.read(clientId,created.id)).canEdit).toBe(false);
      await expect(editor.edit(clientId,created.id,{version:detail.version,name:'Unauthorized edit'},[],false)).rejects.toThrow('FORBIDDEN');
      await expect(editor.edit(adminId,created.id,{version:detail.version,namedCode:'new-code'},[],true)).rejects.toThrow('CAPABILITY_VIOLATION');
      const updated=await editor.edit(adminId,created.id,{version:detail.version,name:'Edited commercial '+i,hours:'8:00 AM - 6:00 PM',...(plan==='PLACE'||plan==='BUSINESS_FREE'?{}:{landlinePhone:''})},[],true);
      expect(updated.code).toBe(code);expect(updated.publicUrl).toBe(s.publicUrl);
      const edited=await newPublicAddress(db,code,origin);expect(edited?.name).toBe('Edited commercial '+i);expect(edited?.media.map(m=>m.url)).toEqual(s.media.map(m=>m.url));
      expect((await editor.history(adminId,created.id,true)).some((item:any)=>item.action==='ADDRESS_EDITED')).toBe(true);
      await expect(editor.edit(adminId,created.id,{version:detail.version,name:'Stale'},[],true)).rejects.toThrow('EDIT_CONFLICT');
      await expect(repo.rollbackHistorical(clientId,created.id)).rejects.toThrow('FORBIDDEN');listed=false;await expect(repo.rollbackHistorical(adminId,created.id)).rejects.toThrow('HISTORICAL_RESTORE_REQUIRED');expect((await repo.read(adminId,created.id)).status).toBe('ACTIVE');listed=true;
      expect((await repo.rollbackHistorical(adminId,created.id)).status).toBe('SUSPENDED');expect(await newPublicAddress(db,code,origin)).toBeNull();expect((await repo.read(adminId,created.id)).publicUrl).toBeNull();expect((await repo.rollbackHistorical(adminId,created.id)).status).toBe('SUSPENDED');
      expect((await frame())?.status).toBe(404);
      changed=true;await expect(repo.publish(adminId,created.id)).rejects.toThrow('HISTORICAL_MEDIA_UNVERIFIED');changed=false;expect((await repo.publish(adminId,created.id)).code).toBe(code);expect((await newPublicAddress(db,code,origin))?.name).toBe('Edited commercial '+i);
      const final=(await db.unsafe('SELECT legacy_payload,code FROM ad507.addresses WHERE id=$1::uuid',[created.id]))[0];expect(final.legacy_payload).toEqual(s);expect(final.code).toBe(code);
      expect((await db.unsafe("SELECT id FROM ad507.audit_log WHERE entity_id=$1 AND action='HISTORICAL_PUBLICATION_ROLLED_BACK'",[created.id])).length).toBe(1);
      if(plan==='BUSINESS_PREMIUM_PRO'){
        const current=await repo.read(adminId,created.id);
        const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
        let puts=0;
        const uploadHttp=(async(url:any,init:any={})=>{if(init.method==='PUT'){puts++;return new Response(null,{status:200});}return http(url,init);}) as typeof fetch;
        const uploader=createAddressEditing(db,{r2,fetch:uploadHttp});
        const retained=current.media.filter(m=>m.type==='IMAGE').map(m=>m.id);
        await uploader.edit(adminId,created.id,{version:current.version,name:current.name,reference:current.reference,phone:current.phone,landlinePhone:'',hours:current.hours,latitude:Number(current.latitude),longitude:Number(current.longitude),retainMedia:retained,newCover:false},[{role:'logo',mime:'image/png',bytes:png}],true);
        expect(puts).toBe(1);
        const saved=await repo.read(adminId,created.id);
        expect(saved.landlinePhone).toBeNull();
        expect(saved.code).toBe(code);expect(saved.publicUrl).toBe(s.publicUrl);
        expect(saved.media.filter(m=>m.type==='IMAGE').map(m=>m.id)).toEqual(retained);
        expect(saved.media.filter(m=>m.type==='LOGO')).toHaveLength(1);
        expect(saved.media.find(m=>m.type==='LOGO')?.id).not.toBe(current.media.find(m=>m.type==='LOGO')?.id);
        expect((await db.unsafe('SELECT legacy_payload FROM ad507.addresses WHERE id=$1::uuid',[created.id]))[0].legacy_payload).toEqual(s);
      }
      await db.unsafe("UPDATE ad507.addresses SET name='Unreviewed change' WHERE id=$1::uuid",[created.id]);await expect(repo.rollbackHistorical(adminId,created.id)).rejects.toThrow('HISTORICAL_DATA_CHANGED');
    }
  }finally{await db.end({timeout:1});}
},30000);


test('payment preparation reuses orders: immutable amount, ownership, late IPN and idempotent audit',async()=>{
  const {createPaymentRepository,requireConfirmedPayment}=await import('../payment-repository');
  const {createHmac}=await import('node:crypto');
  await sql.unsafe(readFileSync(new URL('../schema-proposals/payments.sql',import.meta.url),'utf8'));
  const config={environment:'test' as const,merchantId:'isolated',domain:'https://example.test',ipnUrl:'https://example.test/ipn',secret:Buffer.from('isolated-key.metadata').toString('base64')};
  const db=postgres(isolatedDatabase,{max:4}),repo=createPaymentRepository(db,config);
  const make=async(plan:string)=>{
    const rows=await db.unsafe("INSERT INTO ad507.addresses(code,address_type,status,name,source,request_key_hash,request_data) VALUES(NULL,'BUSINESS','PENDING_REVIEW','Private payment test','USER_REQUEST',$1,$2::jsonb) RETURNING id",[crypto.randomUUID(),db.json({plan})]);
    await db.unsafe('INSERT INTO ad507.address_ownership(address_id,user_id) VALUES($1::uuid,$2::uuid)',[rows[0].id,clientId]);return rows[0].id;
  };
  const signed=(orderId:string,status:string)=>new URLSearchParams({orderId,status,domain:config.domain,hash:createHmac('sha256','isolated-key').update(orderId+status+config.domain).digest('hex')});
  try{
    const address=await make('BUSINESS_PREMIUM');
    expect(await repo.quote(clientId,address)).toMatchObject({plan:'BUSINESS_PREMIUM',amountCents:2999,orderId:null,currency:'USD'});
    await expect(repo.quote(adminId,address)).rejects.toThrow('PAYMENT_NOT_FOUND');
    // All three paid plans must quote correctly for real saved, unpublished drafts.
    for(const [plan,amount] of [['RESIDENTIAL',1499],['BUSINESS_PREMIUM',2999],['BUSINESS_PREMIUM_PRO',2499]] as const){
      const type=plan==='RESIDENTIAL'?'RESIDENTIAL':'BUSINESS';
      const draft=await db.unsafe("INSERT INTO ad507.addresses(code,address_type,status,name,source,request_key_hash,request_data) VALUES(NULL,$1,'DRAFT','Unpaid Yappy quote fixture','USER_REQUEST',$2,$3::jsonb) RETURNING id",[type,crypto.randomUUID(),db.json({plan,workflow:'PAYMENT_PENDING'})]);
      await db.unsafe('INSERT INTO ad507.address_ownership(address_id,user_id) VALUES($1::uuid,$2::uuid)',[draft[0].id,clientId]);
      expect(await repo.quote(clientId,draft[0].id)).toMatchObject({plan,amountCents:amount,orderId:null});
      if(plan==='RESIDENTIAL'){expect((await repo.quote(clientId,draft[0].id)).paymentAvailable).toBe(false);await expect(repo.prepare(clientId,draft[0].id,'residential-disabled-001')).rejects.toThrow('PAYMENT_PRODUCT_NOT_AVAILABLE');expect((await db.unsafe('SELECT id FROM ad507.orders WHERE address_id=$1::uuid',[draft[0].id])).length).toBe(0);}
    }
    const [a,b]=await Promise.all([repo.prepare(clientId,address,'payment-test-key-0001'),repo.prepare(clientId,address,'payment-test-key-0001')]);
    expect(a.order.id).toBe(b.order.id);expect(a.order.amount_cents).toBe(2999);
    await expect(repo.prepare(clientId,address,'payment-test-key-0002')).rejects.toThrow('PAYMENT_ALREADY_EXISTS');
    expect((await repo.read(clientId,a.order.id)).resumeAllowed).toBe(true);
    await expect(repo.prepare(clientId,address,'payment-resume-wrong-id', 'ANNUAL',crypto.randomUUID())).rejects.toThrow('PAYMENT_ALREADY_EXISTS');
    expect((await repo.prepare(clientId,address,'payment-resume-key-0001','ANNUAL',a.order.id)).order.id).toBe(a.order.id);
    await expect(repo.read(adminId,a.order.id)).rejects.toThrow('PAYMENT_NOT_FOUND');
    await expect(repo.confirm(signed(a.order.provider_order_id,'E'))).rejects.toThrow('PAYMENT_PROVIDER_REFERENCE_REQUIRED');
    await repo.registerProviderOrder(a.order.id,'isolated-provider-transaction');
    await repo.confirm(signed(a.order.provider_order_id,'R'));
    const paid=await Promise.all([repo.confirm(signed(a.order.provider_order_id,'E')),repo.confirm(signed(a.order.provider_order_id,'E'))]);
    expect(paid.filter(p=>!p.unchanged)).toHaveLength(1);
    expect((await repo.read(clientId,a.order.id)).status).toBe('PAID');
    expect((await repo.read(clientId,a.order.id)).country_code).toBe('PA');
    const requestRow=(await db.unsafe('SELECT * FROM ad507.addresses WHERE id=$1::uuid',[address]))[0];
    await requireConfirmedPayment(db,requestRow,'test');await expect(requireConfirmedPayment(db,requestRow,'production')).rejects.toThrow('PAYMENT_CONFIRMATION_REQUIRED');
    expect((await repo.confirm(signed(a.order.provider_order_id,'C'))).status).toBe('PAID');
    expect((await db.unsafe('SELECT status FROM ad507.addresses WHERE id=$1::uuid',[address]))[0].status).toBe('PENDING_REVIEW');
    const {createRequestRepository}=await import('../request-repository');
    const activation=createRequestRepository(db,{r2:null,paidWorkflow:true,paymentEnvironment:'test'});
    await expect(activation.activatePaid(address)).rejects.toThrow('CANONICAL_PUBLICATION_NOT_READY');
    await expect(activation.activatePaid(address)).rejects.toThrow('CANONICAL_PUBLICATION_NOT_READY');
    expect((await db.unsafe("SELECT count(*)::int AS n FROM ad507.audit_log WHERE entity_id=$1 AND action='PAID_REQUEST_READY_FOR_REVIEW'",[address]))[0].n).toBe(0);
    expect((await repo.quote(clientId,address)).orderId).toBe(a.order.id);
    expect((await db.unsafe("SELECT count(*)::int AS n FROM ad507.audit_log WHERE entity_id=$1 AND action='YAPPY_PAYMENT_CONFIRMED'",[a.order.id]))[0].n).toBe(2);
    const legacyAddress=await make('BUSINESS_PREMIUM');
    const legacyOrder=await repo.prepare(clientId,legacyAddress,'previous-price-key-0001');
    await db.unsafe('UPDATE ad507.orders SET amount_cents=1999 WHERE id=$1',[legacyOrder.order.id]);
    expect((await repo.quote(clientId,legacyAddress)).amountCents).toBe(1999);
    expect((await repo.prepare(clientId,legacyAddress,'previous-price-key-0001')).order.amount_cents).toBe(1999);
    await repo.registerProviderOrder(legacyOrder.order.id,'legacy-price-reference');
    await repo.confirm(signed(legacyOrder.order.provider_order_id,'E'));
    expect((await repo.read(clientId,legacyOrder.order.id)).amount_cents).toBe(1999);
    await requireConfirmedPayment(db,(await db.unsafe('SELECT * FROM ad507.addresses WHERE id=$1',[legacyAddress]))[0],'test');
    const free=await make('BUSINESS_FREE');
    await expect(repo.prepare(clientId,free,'payment-free-key-0001')).rejects.toThrow('INVALID_PAYMENT_REQUEST');
    await expect(repo.quote(clientId,free)).rejects.toThrow('INVALID_PAYMENT_REQUEST');
    expect((await db.unsafe('SELECT id FROM ad507.orders WHERE address_id=$1::uuid',[free])).length).toBe(0);
    await expect(createPaymentRepository(db,{...config,environment:'production'}).read(clientId,a.order.id)).rejects.toThrow('PAYMENT_NOT_FOUND');
  }finally{await db.end();}
});

test('LATAM shares ADMIN, R2 and PG for eight-country free publication and foreign paid blocks',async()=>{
  const {createRequestRepository}=await import('../request-repository');
  const {createNewAddressPublication,newPublicAddress,renderNewPublicAddress}=await import('../new-address-publication');
  const {createPaymentRepository}=await import('../payment-repository');
  const {proposedInternationalCode,INITIAL_COUNTRIES,assertCountryCommerce}=await import('../country-configuration');
  const sharp=(await import('sharp')).default,db=postgres(isolatedDatabase,{max:8,connection:{statement_timeout:5000,lock_timeout:3000}});
  const files=[{role:'logo' as const,mime:'image/png',bytes:await sharp({create:{width:6,height:6,channels:3,background:'blue'}}).png().toBuffer()}];
  const calls:string[]=[];
  const http=(async(url:any,init:any)=>{if(String(url).includes('action=list'))return Response.json({ok:true,codes:[{codigo:'AD507-0038'}]});calls.push(init.method);return new Response(null,{status:200});}) as typeof fetch;
  const repo=createRequestRepository(db,{r2:{accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'fixture',secretAccessKey:'fixture',configurationVerified:true},fetch:http,canonical:createNewAddressPublication(db,{namespaceExclusive:true,fetch:http})});
  const raw={type:'BUSINESS',plan:'BUSINESS_FREE',name:'LATAM isolated',reference:'Park',latitude:8.2,longitude:-80.1,region:'Región',municipality:'Municipio',locality:'Localidad',city:'Ciudad',sector:'Sector'};
  try{
    for(const countryCode of INITIAL_COUNTRIES){
      console.info('LATAM isolated country '+countryCode);
      const phone=countryCode==='CO'?'3001234567':'88888888';
      const data={...raw,name:'LATAM '+countryCode,countryCode,phone};
      const results=await Promise.all([repo.createAdmin(adminId,'latam-create-key-'+countryCode,data,files),repo.createAdmin(adminId,'latam-create-key-'+countryCode,data,files)]);
      console.info('LATAM created '+countryCode);
      expect(results[0].id).toBe(results[1].id);expect(results[0].status).toBe('PENDING_REVIEW');
      const read=await repo.read(adminId,results[0].id);expect(read.countryCode).toBe(countryCode);expect(read.extras.countryCode).toBe(countryCode);expect(read.extras.territory.city).toBe('Ciudad');
      expect(read.media).toHaveLength(1);expect(read.media[0].status).toBe('READY');expect(read.media[0].url).toBeNull();
      await expect(repo.read(clientId,results[0].id)).rejects.toThrow('REQUEST_NOT_FOUND');
      await expect(repo.createAdmin(clientId,'latam-forbidden-'+countryCode,data,files)).rejects.toThrow('FORBIDDEN');
      console.info('LATAM validated '+countryCode);
      await repo.review(adminId,results[0].id,'APPROVED');
      console.info('LATAM reviewed '+countryCode);
      console.info('LATAM begin publish '+countryCode);
      const published=await repo.publish(adminId,results[0].id);
      console.info('LATAM published '+countryCode+' '+published.code);
      const pub=await newPublicAddress(db,published.code,origin);
      console.info('LATAM public reader '+countryCode);
      expect(published.code).toMatch(new RegExp('^AD'+({PA:'507',CR:'506',CO:'57',GT:'502',SV:'503',HN:'504',NI:'505',MX:'52'} as any)[countryCode]+'-N[0-9]{8}$'));
      expect(pub?.url).toBe('https://direcciones.lat/'+published.code+'/');
      expect(renderNewPublicAddress(pub!)).toContain(countryCode==='PA'?'DIRECCIONES<span>507</span>':'Direcciones LATAM');
      if(countryCode!=='PA'){
        console.info('LATAM begin client submit '+countryCode);
        const foreignClient=await repo.submit(clientId,'latam-client-key-'+countryCode,data,files);
        console.info('LATAM client submitted '+countryCode);
        expect(foreignClient.status).toBe('PENDING_REVIEW');
        // Foreign paid methods stay blocked at country policy and request boundary;
        // do not open a sandbox payment transaction against an ACTIVE free address.
        expect(()=>assertCountryCommerce(countryCode)).toThrow('COUNTRY_NOT_ENABLED');
        await expect(repo.createAdmin(adminId,'latam-paid-key-'+countryCode,{...data,plan:'BUSINESS_PREMIUM'},files)).rejects.toThrow('COUNTRY_NOT_ENABLED');
        // Database collision constraints are exercised in their isolated
        // schema suite; never mutate a just-published fixture within this
        // eight-country end-to-end route test.
      }
    }
    console.info('LATAM requests complete');
    expect(calls.every(method=>method==='PUT')).toBe(true);
    const connection=await db.reserve();try{
      await expect((async()=>await connection.unsafe(readFileSync(new URL('../schema-proposals/countries.sql',import.meta.url),'utf8')))()).rejects.toThrow('COUNTRY_PROPOSAL_ALREADY_PRESENT_REVIEW_LEDGER');
    }finally{await connection.unsafe('ROLLBACK');connection.release();}
  }finally{await db.end({timeout:2});}
},30000);

test('PayPal sandbox shares orders/audit: concurrent intent, private ownership, safe uncertainty, refund and no auto-publication',async()=>{
  const {createPaymentRepository,requireConfirmedPayment}=await import('../payment-repository');
  await sql.unsafe(readFileSync(new URL('../schema-proposals/paypal.sql',import.meta.url),'utf8'));
  const db=postgres(isolatedDatabase,{max:4}),repo=createPaymentRepository(db,{provider:'PAYPAL',environment:'test'});
  const make=async()=>{
    const rows=await db.unsafe("INSERT INTO ad507.addresses(code,address_type,status,name,source,request_key_hash,request_data) VALUES(NULL,'BUSINESS','PENDING_REVIEW','PayPal isolated','USER_REQUEST',$1,$2::jsonb) RETURNING id",[crypto.randomUUID(),db.json({countryCode:'PA',plan:'BUSINESS_PREMIUM'})]);
    await db.unsafe('INSERT INTO ad507.address_ownership(address_id,user_id) VALUES($1::uuid,$2::uuid)',[rows[0].id,clientId]);return rows[0].id;
  };
  try{
    const address=await make();const [a,b]=await Promise.all([repo.preparePayPal(clientId,address,'paypal-shared-key-001'),repo.preparePayPal(clientId,address,'paypal-shared-key-001')]);
    expect(a.order.id).toBe(b.order.id);expect(a.order.amount_cents).toBe(2999);
    await expect(repo.preparePayPal(clientId,address,'paypal-another-key-001')).rejects.toThrow('PAYMENT_ALREADY_EXISTS');
    await expect(repo.preparePayPal(adminId,address,'paypal-foreign-owner-001')).rejects.toThrow('PAYMENT_NOT_FOUND');
    const yappy=createPaymentRepository(db,{environment:'test',merchantId:'fixture',domain:'https://example.test',ipnUrl:'https://example.test/ipn',secret:Buffer.from('fixture.key').toString('base64')});
    await expect(yappy.prepare(clientId,address,'yappy-second-method-001')).rejects.toThrow('PAYMENT_ALREADY_EXISTS');
    let calls=0,refunded=false;
    const provider={createOrder:async()=>{calls++;return {providerOrderId:'PAYPALISOLATED123'};},confirmedCapture:async()=>({status:refunded?'REFUNDED':'PAID',captureId:'CAPTUREISOLATED123'})} as any;
    await repo.initializePayPal(clientId,a.order.id,provider);
    await expect(repo.initializePayPal(clientId,a.order.id,provider)).rejects.toThrow('PAYMENT_ALREADY_INITIALIZED');expect(calls).toBe(1);
    const confirmed=await Promise.all([repo.confirmPayPal(clientId,a.order.id,provider),repo.confirmPayPal(clientId,a.order.id,provider)]);
    expect(confirmed.filter(p=>!p.unchanged)).toHaveLength(1);
    const row=(await db.unsafe('SELECT * FROM ad507.addresses WHERE id=$1::uuid',[address]))[0];expect(row.status).toBe('PENDING_REVIEW');expect(row.review_decision).toBeNull();expect(row.code).toBeNull();
    await requireConfirmedPayment(db,row,'test');await expect(requireConfirmedPayment(db,row,'production')).rejects.toThrow('PAYMENT_CONFIRMATION_REQUIRED');
    refunded=true;expect((await repo.confirmPayPal(clientId,a.order.id,provider)).status).toBe('REFUNDED');
    expect((await repo.confirmPayPal(clientId,a.order.id,provider)).unchanged).toBe(true);
    await expect(requireConfirmedPayment(db,row,'test')).rejects.toThrow('PAYMENT_CONFIRMATION_REQUIRED');
    expect((await db.unsafe("SELECT count(*)::int AS n FROM ad507.audit_log WHERE entity_id=$1 AND action='PAYPAL_PAYMENT_CONFIRMED'",[a.order.id]))[0].n).toBe(2);
    const pending=await repo.preparePayPal(clientId,await make(),'paypal-timeout-key-001');
    const failing={createOrder:async()=>{throw Error('PAYPAL_PROVIDER_UNCONFIRMED');}} as any;
    await expect(repo.initializePayPal(clientId,pending.order.id,failing)).rejects.toThrow('PAYPAL_PROVIDER_UNCONFIRMED');
    await expect(repo.initializePayPal(clientId,pending.order.id,provider)).rejects.toThrow('PAYMENT_ALREADY_INITIALIZED');
    expect((await db.unsafe('SELECT status,provider_reference FROM ad507.orders WHERE id=$1::uuid',[pending.order.id]))[0]).toMatchObject({status:'PENDING',provider_reference:'INITIALIZING:'+pending.order.id});
  }finally{await db.end();}
},30000);

test('one OAuth authenticates the same identity on both explicit domains with origin-bound state and cookies',async()=>{
 const pa='https://direcciones507.com',lat='https://direcciones.lat';
 const auth=createGeneralAuth(sql,{...env,AD507_GOOGLE_REDIRECT_URI:pa+'/auth/google/callback',AD507_PUBLIC_BASE_URL:pa,AD507_AUTH_SUCCESS_URL:'/panel',AD507_INTERNATIONAL_DOMAIN_VERIFIED:'true',AD507_GOOGLE_REDIRECT_URI_LATAM:lat+'/auth/google/callback',AD507_AUTH_SUCCESS_URL_LATAM:'/panel'},google({sub:'dual-origin-sub',email:'dual-origin-client@gmail.com',email_verified:true}));
 const begin=async(host:string)=>{
  const r=(await auth.handle(new Request(host+'/auth/google/login')))!;expect(r.status).toBe(302);
  const u=new URL(r.headers.get('location')!);expect(u.searchParams.get('redirect_uri')).toBe(host+'/auth/google/callback');
  expect(r.headers.get('set-cookie')).not.toContain('Domain=');
  return {state:u.searchParams.get('state')!,binding:binding(r)};
 };
 const flow=await begin(pa);
 const mismatched=(await auth.handle(new Request(lat+'/auth/google/callback?state='+flow.state+'&code=test',{headers:{cookie:flow.binding}})))!;
 expect(mismatched.status).toBe(400);
 const complete=async(host:string,f:any)=> (await auth.handle(new Request(host+'/auth/google/callback?state='+f.state+'&code=test',{headers:{cookie:f.binding}})))!;
 const panama=await complete(pa,flow),international=await complete(lat,await begin(lat));
 expect(panama.status).toBe(302);expect(international.status).toBe(302);
 expect(international.headers.get('location')).toBe(lat+'/panel');
 const get=async(host:string,cookie:string)=> (await auth.handle(new Request(host+'/v1/auth/me',{headers:{cookie}})))!;
 const a=await (await get(pa,session(panama))).json(),b=await(await get(lat,session(international))).json();
 expect(a.user.id).toBe(b.user.id);expect(a.user.roles).toEqual(['CLIENT']);
 // Existing primary sessions had no origin claim: retain them only on the primary host.
 const {createHash,createHmac,randomBytes}=await import('node:crypto');
 const oldSid=randomBytes(32).toString('base64url'),oldExp=Math.floor(Date.now()/1000)+600;
 await sql.unsafe('INSERT INTO ad507.auth_sessions(session_hash,user_id,expires_at) VALUES($1,$2::uuid,to_timestamp($3))',[createHash('sha256').update(oldSid).digest('hex'),a.user.id,oldExp]);
 const oldBody=Buffer.from(JSON.stringify({uid:a.user.id,email:a.user.email,sid:oldSid,exp:oldExp})).toString('base64url');
 const oldCookie='ad507_session='+oldBody+'.'+createHmac('sha256',env.AD507_SESSION_SECRET).update(oldBody).digest('base64url');
 expect((await get(pa,oldCookie)).status).toBe(200);expect((await get(lat,oldCookie)).status).toBe(401);

 expect((await get(lat,session(panama))).status).toBe(401);expect((await get(pa,session(international))).status).toBe(401);
 expect((await sql.unsafe("SELECT count(*)::int AS n FROM ad507.google_identities WHERE google_sub='dual-origin-sub'"))[0].n).toBe(1);
 const csrf=(await auth.handle(new Request(lat+'/auth/logout',{method:'POST',headers:{cookie:session(international),origin:pa}})))!;expect(csrf.status).toBe(403);
 const logout=(await auth.handle(new Request(lat+'/auth/logout',{method:'POST',headers:{cookie:session(international),origin:lat}})))!;expect(logout.status).toBe(204);
 expect((await get(lat,session(international))).status).toBe(401);expect((await get(pa,session(panama))).status).toBe(200);
});


test('PR43 Mi cuenta isolates users, country contexts, cursors and ADMIN permissions',async()=>{
 const {handleUserPanel}=await import('../user-panel');
 const {handleRequestRoutes}=await import('../request-routes');
 const {createRequestRepository}=await import('../request-repository');
 const users=[0,1,2].map(i=>({id:crypto.randomUUID(),email:'panel-'+crypto.randomUUID()+'@example.test',displayName:'Fixture '+i,roles:i===2?['ADMIN']:['CLIENT']}));
 for(const user of users){
  await sql.unsafe('INSERT INTO ad507.users(id,email) VALUES($1::uuid,$2)',[user.id,user.email]);
  await sql.unsafe('INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,$2)',[user.id,user.roles[0]]);
  for(const country of ['PA','CO'])for(let i=0;i<2;i++){
   const rows=await sql.unsafe("INSERT INTO ad507.addresses(address_type,status,name,source,country_code,request_key_hash,request_data) VALUES('BUSINESS','PENDING_REVIEW',$1,'USER_REQUEST',$2,$4,$3::jsonb) RETURNING id",['private-'+user.id+'-'+country+'-'+i,country,sql.json({countryCode:country,type:'BUSINESS',plan:'BUSINESS_FREE',media:[]}),crypto.randomUUID()]);
   await sql.unsafe('INSERT INTO ad507.address_ownership(address_id,user_id) VALUES($1::uuid,$2::uuid)',[rows[0].id,user.id]);
  }
 }
 const panel=(user:any,host:string,query='')=>handleUserPanel(new Request(host+'/v1/user/panel'+query,{headers:{origin:host}}),sql,{currentUser:async()=>user} as any);
 for(const user of users){
  for(const host of ['https://direcciones507.com','https://direcciones.lat'])for(const country of ['PA','CO','PA']){
   const r=await panel(user,host,'?country='+country);expect(r!.status).toBe(200);const d=await r!.json();expect(d.addresses).toHaveLength(2);
   expect(d.addresses.every((a:any)=>a.countryCode===country&&a.name.startsWith('private-'+user.id))).toBe(true);
   for(const other of users.filter(x=>x.id!==user.id))expect(JSON.stringify(d)).not.toContain('private-'+other.id);
  }
  const first=await(await panel(user,'https://direcciones507.com','?country=PA&limit=1'))!.json();expect(first.nextAddressCursor).toBeTruthy();
  const next=await(await panel(user,'https://direcciones507.com','?country=PA&limit=1&cursor='+first.nextAddressCursor))!.json();expect(next.addresses).toHaveLength(1);expect(next.addresses[0].id).not.toBe(first.addresses[0].id);
  expect((await panel(user,'https://direcciones.lat','?country=CO&cursor='+first.nextAddressCursor))!.status).not.toBe(200);
  expect((await panel(user,'https://direcciones507.com','?adminCreate=1'))!.status).toBe(user.roles.includes('ADMIN')?200:403);
 }
 const target=(await(await panel(users[0],'https://direcciones507.com','?country=PA'))!.json()).addresses[0].id;
 const repository=createRequestRepository(sql,{r2:null});
 for(const user of users){
  const r=await handleRequestRoutes(new Request('https://direcciones507.com/v1/admin/requests/'+target),{enabled:true,sql,auth:{currentUser:async()=>user} as any,repository,r2:null});
  expect(r!.status).toBe(user.roles.includes('ADMIN')?200:403);
 }
 expect((await panel(null,'https://direcciones507.com'))!.status).toBe(401);
 const denied=await handleUserPanel(new Request('https://direcciones507.com/v1/user/panel',{headers:{origin:'https://direcciones.lat'}}),sql,{currentUser:async()=>users[0]} as any);expect(denied!.status).toBe(403);
 console.info('PR43 panel PASS: separate owners on PA/CO, context switches, cursor mismatch, CLIENT admin403, ADMIN review200, anonymous401, cross-origin403');
});

test('existing Natalie backend allows only exact verified LATAM origin in isolated CORS preflight, without session/provider calls',async()=>{
 for(const route of ['controlled-session','controlled-conversation']){
  const url='http://127.0.0.1:'+runtimePort+'/internal/v1/natalie/'+route;
  const allowed=await fetch(url,{method:'OPTIONS',headers:{origin:'https://direcciones.lat'}});
  expect(allowed.status).toBe(204);expect(allowed.headers.get('access-control-allow-origin')).toBe('https://direcciones.lat');
  const denied=await fetch(url,{method:'OPTIONS',headers:{origin:'https://direcciones.lat.evil.test'}});
  expect(denied.status).toBe(403);expect(denied.headers.get('access-control-allow-origin')).toBeNull();
 }
});

test('isolated HTTP commercial journey connects OAuth, client request, ADMIN review, publication, canonical delivery and existing QR',async()=>{
 const {requireLegalAcceptance,LEGAL_REVIEW_VERSION,LEGAL_ACCEPTANCE_TEXT}=await import('../legal');
 const {handleRequestRoutes}=await import('../request-routes');
 const {createRequestRepository}=await import('../request-repository');
 const {createNewAddressPublication,handleNewPublicRoutes}=await import('../new-address-publication');
 const {handleUserPanel}=await import('../user-panel');
 const {requestAdminScript}=await import('../request-admin-ui');
 const sharp=(await import('sharp')).default,db=postgres(isolatedDatabase,{max:4});
 const before=await db.unsafe("SELECT to_jsonb(a) AS row FROM ad507.addresses a WHERE source<>'USER_REQUEST' ORDER BY id");
 const objects=new Map<string,Uint8Array>();
 const providers=(async(input:any,init:any={})=>{
  const url=String(input);if(url.includes('script.google.com')&&url.includes('action=list'))return Response.json({ok:true,codes:[{codigo:'AD507-0038'}]});
  if(!url.includes('.r2.cloudflarestorage.com/'))throw Error('UNEXPECTED_EXTERNAL_NETWORK');
  if(init.method==='PUT'){objects.set(url,new Uint8Array(init.body));return new Response(null,{status:200});}
  if(init.method==='DELETE'){objects.delete(url);return new Response(null,{status:204});}
  const bytes=objects.get(url);return bytes?new Response(bytes,{headers:{'content-type':'image/webp','content-length':String(bytes.length)}}):new Response(null,{status:404});
 }) as typeof fetch;
 const unique=crypto.randomUUID(),profiles:any={client:{sub:'flow-client-'+unique,email:'flow-client-'+unique+'@gmail.com',email_verified:true},admin:{sub:'flow-admin-'+unique,email:'flow-admin-'+unique+'@gmail.com',email_verified:true}};
 const googleHttp=(async(input:any,init:any)=>{
  if(String(input)==='https://oauth2.googleapis.com/token')return Response.json({access_token:new URLSearchParams(init.body).get('code')});
  if(String(input)!=='https://openidconnect.googleapis.com/v1/userinfo')throw Error('UNEXPECTED_GOOGLE_NETWORK');
  return Response.json(profiles[String(init.headers.authorization).slice(7)]);
 }) as typeof fetch;
 const auth=createGeneralAuth(db,env,googleHttp);
 const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'isolated',secretAccessKey:'isolated',configurationVerified:true as const};
 const repo=createRequestRepository(db,{r2,fetch:providers,canonical:createNewAddressPublication(db,{namespaceExclusive:true,fetch:providers}),paymentEnvironment:'production'});
 const blocked=createRequestRepository(db,{r2,fetch:providers,canonical:createNewAddressPublication(db,{namespaceExclusive:false,fetch:providers}),paymentEnvironment:'production'});
 let fixtureEvidenceVerified=false;
 const server=Bun.serve({hostname:'127.0.0.1',port:0,fetch:async incoming=>{
  // Test-only HTTPS edge simulation; actual transport is local HTTP, no production ingress.
  const path=new URL(incoming.url);const req=new Request(origin+path.pathname+path.search,incoming);
  return await auth.handle(req)??await handleRequestRoutes(req,{enabled:true,sql:db,auth,repository:fixtureEvidenceVerified?repo:blocked,r2,fetch:providers})??await handleNewPublicRoutes(req,{enabled:true,sql:db,r2,fetch:providers})??await handleUserPanel(req,db,auth)??new Response(null,{status:404});
 }});
 const base='http://127.0.0.1:'+server.port;
 const call=(path:string,cookie='',init:any={})=>fetch(base+path,{...init,redirect:'manual',headers:{...init.headers,...(cookie?{cookie}:{}),origin}});
 const loginHttp=async(role:string)=>{
  const begin=await call('/auth/google/login');expect(begin.status).toBe(302);
  const state=new URL(begin.headers.get('location')!).searchParams.get('state');
  const done=await call('/auth/google/callback?state='+state+'&code='+role,binding(begin));expect(done.status).toBe(302);
  const c=session(done),me=await(await call('/v1/auth/me',c)).json();return {cookie:c,user:me.user};
 };
 const png=await sharp({create:{width:12,height:12,channels:3,background:'blue'}}).png().toBuffer();
 const raw={legalAcceptance:{accepted:true,version:LEGAL_REVIEW_VERSION},type:'BUSINESS',plan:'BUSINESS_FREE',countryCode:'PA',name:'Iglesia Catedral — fixture aislado '+unique,reference:'Synthetic reference',description:'',latitude:8.1,longitude:-80.9,phone:'+50760000000',hours:'08:00–17:00'};
 const form=(data:any)=>{const body=new FormData();body.append('payload',JSON.stringify(data));body.append('logo',new Blob([png],{type:'image/png'}),'synthetic.png');return body;};
 try{
  const client=await loginHttp('client'),admin=await loginHttp('admin');
  await db.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'ADMIN')",[admin.user.id]); // Isolated fixture role only.
  const submit=()=>call('/v1/user/requests',client.cookie,{method:'POST',headers:{'idempotency-key':'http-journey-'+unique},body:form(raw)});
  const sent=await submit();expect(sent.status).toBe(200);const initial=(await sent.json()).request;expect(initial.status).toBe('PENDING_REVIEW');expect(initial.code).toBeNull();
  const retry=await submit();expect((await retry.json()).request.id).toBe(initial.id);expect(objects.size).toBe(1);
  const accepted=(await db.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[initial.id]))[0].request_data.legalAcceptance;expect(accepted.userId).toBe(client.user.id);expect(accepted.countryCode).toBe('PA');expect(accepted.version).toBe(LEGAL_REVIEW_VERSION);expect(accepted.text).toBe(LEGAL_ACCEPTANCE_TEXT);expect(Number.isFinite(Date.parse(accepted.acceptedAt))).toBe(true);
  const evidence=await db.unsafe("SELECT actor_user_id::text,metadata FROM ad507.audit_log WHERE action='LEGAL_ACCEPTED' AND entity_id=$1",[initial.id]);expect(evidence.length).toBe(1);expect(evidence[0].actor_user_id).toBe(client.user.id);expect(evidence[0].metadata).toEqual(accepted);
  const deniedAcceptance=await call('/v1/user/requests',client.cookie,{method:'POST',headers:{'idempotency-key':'http-no-consent-'+unique},body:form({...raw,legalAcceptance:{accepted:false,version:LEGAL_REVIEW_VERSION}})});expect(deniedAcceptance.status).toBe(400);expect((await deniedAcceptance.json()).error).toBe('INVALID_LEGAL_ACCEPTANCE');
  expect((await call('/v1/admin/requests/'+initial.id,client.cookie)).status).toBe(403);
  const actions:any={children:[],append(x:any){this.children.push(x)}},message:any={textContent:''},rows:any={};
  Object.defineProperty(rows,'innerHTML',{set(){actions.children=[];}});
  const doc={getElementById:(id:string)=>id==='requestsRows'?rows:id==='reviewActions'?actions:message,createElement:(tag:string)=>({tag})};
  const adminHttp=(path:string,init:any={})=>call(path,admin.cookie,init);
  const open=new Function('document','fetch','esc',requestAdminScript+';return openRequestReview;')(doc,adminHttp,(x:any)=>String(x??'').replaceAll('<','&lt;'));
  await open(initial.id);expect(actions.children.some((x:any)=>x.textContent==='Abrir ficha, enlace y QR')).toBe(false);
  await actions.children.find((x:any)=>x.textContent==='Aprobar').onclick();
  let publish=actions.children.find((x:any)=>x.textContent==='Publicar');expect(publish).toBeDefined();
  await publish.onclick();expect(message.textContent).toContain('Publicación bloqueada');
  const unchanged=(await(await call('/v1/admin/requests/'+initial.id,admin.cookie)).json()).request;expect(unchanged.code).toBeNull();expect(unchanged.publicUrl).toBeNull();expect(unchanged.status).toBe('PENDING_REVIEW');
  fixtureEvidenceVerified=true; // Synthetic historical registry only; never sets a production gate.
  await publish.onclick();const link=actions.children.find((x:any)=>x.textContent==='Abrir dirección digital');expect(link).toBeDefined();
  const canonical='https://direcciones.lat/AD507-N'+(BigInt('0x'+createHash('sha256').update(initial.id).digest('hex'))%100000000n).toString().padStart(8,'0')+'/';expect(link.href).toBe(canonical);
  const delivered=await(await call('/v1/user/panel',client.cookie)).json();const card=delivered.addresses.find((a:any)=>a.id===initial.id);expect(card.status).toBe('ACTIVE');expect(card.publicUrl).toBe(canonical);
  const page=await call(new URL(card.publicUrl).pathname);expect(page.status).toBe(200);const html=await page.text();expect(html).toContain(raw.name);expect(html).toContain('DIRECCIONES<span>507</span>');
  const qr=new Function(html.match(/const qrUrl = [^\n]+/)![0]+';return qrUrl;')();expect(new URL(qr).searchParams.get('data')).toBe(canonical);expect(html).toContain('navigator.clipboard.writeText('+JSON.stringify(canonical)+')');
  const published=(await(await call('/v1/admin/requests/'+initial.id,admin.cookie)).json()).request;
  const publicPhoto=await call('/v1/addresses/'+published.code+'/media/'+published.media[0].id);expect(publicPhoto.status).toBe(200);expect(publicPhoto.headers.get('content-type')).toBe('image/webp');
  const again=await call('/v1/admin/requests/'+initial.id+'/publish',admin.cookie,{method:'POST'});expect(again.status).toBe(200);expect((await again.json()).request.code).toBe(published.code);
  expect((await db.unsafe('SELECT count(*)::int AS n FROM ad507.addresses WHERE id=$1::uuid',[initial.id]))[0].n).toBe(1);
  const co=await call('/v1/admin/requests',admin.cookie,{method:'POST',headers:{'idempotency-key':'http-journey-co-'+unique},body:form({...raw,countryCode:'CO',name:'Synthetic Colombia '+unique,phone:'+573001234567'})});expect(co.status).toBe(200);const foreign=(await co.json()).request;
  expect((await call('/v1/admin/requests/'+foreign.id+'/approve',admin.cookie,{method:'POST'})).status).toBe(200);
  const foreignPublish=await call('/v1/admin/requests/'+foreign.id+'/publish',admin.cookie,{method:'POST'});expect(foreignPublish.status).toBe(200);
   const foreignRead=(await(await call('/v1/admin/requests/'+foreign.id,admin.cookie)).json()).request;
   expect(foreignRead.countryCode).toBe('CO');expect(foreignRead.publicUrl).toMatch(/^https:\/\/direcciones\.lat\/AD57-N[0-9]{8}\/$/);
   const foreignPage=await call(new URL(foreignRead.publicUrl).pathname);expect(foreignPage.status).toBe(200);
   expect(await foreignPage.text()).toContain('Direcciones LATAM');
   const paidCo=await call('/v1/admin/requests',admin.cookie,{method:'POST',headers:{'idempotency-key':'http-journey-co-paid-'+unique},body:form({...raw,countryCode:'CO',plan:'BUSINESS_PREMIUM',name:'Paid CO '+unique})});
   expect(paidCo.status).toBe(503);expect((await paidCo.json()).error).toBe('COUNTRY_NOT_ENABLED');
   expect(await db.unsafe("SELECT to_jsonb(a) AS row FROM ad507.addresses a WHERE source<>'USER_REQUEST' ORDER BY id")).toEqual(before);
  console.info('HTTP journey PASS: OAuth → ADMIN approval → PA/CO free publication → canonical URLs + QR + WebP; Colombia paid plans remain closed');
 }finally{server.stop(true);await db.end({timeout:2});}
},20000);

// Only a disposable local database: production foundation may not yet have commercial proposals.
test('Mi cuenta works on foundation-only PostgreSQL for cuenta507 and LATAM with persistent isolated OAuth sessions',async()=>{
 const name='panel_foundation_'+crypto.randomUUID().replaceAll('-','');
 await sql.unsafe('CREATE DATABASE '+name);
 const dbUrl=new URL(isolatedDatabase);dbUrl.pathname='/'+name;
 const db=postgres(dbUrl.toString(),{max:1,connect_timeout:5,connection:{statement_timeout:'5000',lock_timeout:'2000'},onnotice:()=>{}});
 try{
  for(const file of ['0000_migration_ledger.sql','0001_core_foundation.sql','0002_plan_catalog.sql','0003_plan_capabilities.sql','0005_general_google_auth.sql'])await db.unsafe(readFileSync(new URL('db/migrations/'+file,root),'utf8'));
  console.info('Foundation panel: migrations complete');
  const cols=await db.unsafe("SELECT column_name FROM information_schema.columns WHERE table_schema='ad507' AND table_name='addresses'");
  for(const column of ['country_code','request_data','publication_receipt'])expect(cols.some(c=>c.column_name===column)).toBe(false);
  await expect(Promise.resolve(db.unsafe('SELECT a.country_code FROM ad507.addresses a'))).rejects.toMatchObject({code:'42703'});
  console.info('Foundation panel: missing-column reproduction complete');
  const {handleUserPanel}=await import('../user-panel');
  const pa='https://cuenta.direcciones507.com',lat='https://direcciones.lat';
  const auth=createGeneralAuth(db,{...env,AD507_GOOGLE_REDIRECT_URI:pa+'/auth/google/callback',AD507_AUTH_SUCCESS_URL:'/panel',AD507_PUBLIC_BASE_URL:pa,AD507_INTERNATIONAL_DOMAIN_VERIFIED:'true',AD507_GOOGLE_REDIRECT_URI_LATAM:lat+'/auth/google/callback',AD507_AUTH_SUCCESS_URL_LATAM:'/panel'},google({sub:'foundation-panel-user',email:'foundation-panel@gmail.com',email_verified:true}));
  const cookies:Record<string,string>={},users:Record<string,any>={};
  for(const host of [pa,lat]){
   console.info('Foundation panel: OAuth '+host);
   const entry=(await auth.handle(new Request(host+'/auth/google/login')))!;
   expect(entry.status).toBe(302);const target=new URL(entry.headers.get('location')!);
   expect(target.searchParams.get('redirect_uri')).toBe(host+'/auth/google/callback');
   const done=(await auth.handle(new Request(host+'/auth/google/callback?state='+target.searchParams.get('state')+'&code=test',{headers:{cookie:binding(entry)}})))!;
   expect(done.status).toBe(302);expect(done.headers.get('location')).toBe(host+'/panel');
   expect(done.headers.getSetCookie().some(c=>c.startsWith('ad507_session=')&&c.includes('HttpOnly; Secure; SameSite=Lax'))).toBe(true);
   cookies[host]=session(done);
   for(let reload=0;reload<2;reload++){
    const me=(await auth.handle(new Request(host+'/v1/auth/me',{headers:{cookie:cookies[host]}})))!;
    expect(me.status).toBe(200);users[host]=(await me.json()).user;
    const panel=(await handleUserPanel(new Request(host+'/v1/user/panel',{headers:{cookie:cookies[host]}}),db,auth))!;
    expect(panel.status).toBe(200);const data=await panel.json();expect(data.user.email).toBe('foundation-panel@gmail.com');expect(data.addresses).toEqual([]);expect(data.plans.length).toBeGreaterThan(0);
   }
  }
  console.info('Foundation panel: session reloads complete');
  expect(users[pa].id).toBe(users[lat].id);expect(users[pa].roles).toEqual(['CLIENT']);
  const addressId=crypto.randomUUID();await db.unsafe("INSERT INTO ad507.addresses(id,code,address_type,status,name,source) VALUES($1::uuid,'AD507-ISOLATED_FOUNDATION','BUSINESS','ACTIVE','Owned historical fixture','SYSTEM')",[addressId]);
  await db.unsafe('INSERT INTO ad507.address_ownership(address_id,user_id) VALUES($1::uuid,$2::uuid)',[addressId,users[pa].id]);
  for(const host of [pa,lat]){
   const panel=(await handleUserPanel(new Request(host+'/v1/user/panel?country=PA',{headers:{cookie:cookies[host]}}),db,auth))!;expect(panel.status).toBe(200);
   const item=(await panel.json()).addresses[0];expect(item.code).toBe('AD507-ISOLATED_FOUNDATION');expect(item.countryCode).toBe('PA');expect(item.publicUrl).toBeNull();
   const foreign=(await handleUserPanel(new Request(host+'/v1/user/panel?country=CO',{headers:{cookie:cookies[host]}}),db,auth))!;expect(foreign.status).toBe(200);expect((await foreign.json()).addresses).toEqual([]);
  }
  expect((await auth.handle(new Request(lat+'/v1/auth/me',{headers:{cookie:cookies[pa]}})))!.status).toBe(401);
  expect((await auth.handle(new Request(pa+'/v1/auth/me',{headers:{cookie:cookies[lat]}})))!.status).toBe(401);
  expect((await auth.handle(new Request(lat+'/auth/logout',{method:'POST',headers:{cookie:cookies[lat],origin:pa}})))!.status).toBe(403);
  expect((await auth.handle(new Request(lat+'/auth/logout',{method:'POST',headers:{cookie:cookies[lat],origin:lat}})))!.status).toBe(204);
  expect((await auth.handle(new Request(lat+'/v1/auth/me',{headers:{cookie:cookies[lat]}})))!.status).toBe(401);
  expect((await auth.handle(new Request(pa+'/v1/auth/me',{headers:{cookie:cookies[pa]}})))!.status).toBe(200);
  await db.unsafe('UPDATE ad507.auth_sessions SET expires_at=now()-interval \'1 second\' WHERE user_id=$1::uuid',[users[pa].id]);
  expect((await handleUserPanel(new Request(pa+'/v1/user/panel',{headers:{cookie:cookies[pa]}}),db,auth))!.status).toBe(401);
  console.info('Foundation panel: ownership/logout/expiry complete');
 }finally{await db.end({timeout:2});await sql.unsafe('DROP DATABASE '+name);}
},20000);

test('email registration, verification, login and reset reuse canonical identity and revoke old sessions',async()=>{
 await sql.unsafe(readFileSync(new URL('../schema-proposals/email-auth.sql',import.meta.url),'utf8'));
 const email='pr63-'+crypto.randomUUID()+'@example.test',password='Initial-password-123',nextPassword='Recovered-password-456';
 const messages:any[]=[];
 const mailFetch=(async(_url:any,options:any)=>{messages.push(JSON.parse(options.body));return Response.json({id:'isolated-mail'});}) as typeof fetch;
 const auth=createGeneralAuth(sql,{...env,RESEND_API_KEY:'isolated-test-key',EMAIL_FROM:'Direcciones <no-reply@example.test>'},fetch,mailFetch);
 const post=(route:string,data:any)=>auth.handle(new Request(origin+'/v1/auth/email/'+route,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(data)})) as Promise<Response>;
 try{
  expect((await post('register',{email,password})).status).toBe(200);
  expect(messages.length).toBe(1);expect(messages[0].to).toEqual([email]);
  expect((await post('login',{email,password})).status).toBe(401);
  const verification=new URL(messages[0].text).searchParams.get('token');
  expect((await post('verify',{email,token:verification})).status).toBe(200);
  expect((await post('verify',{email,token:verification})).status).toBe(400);
  const login=await post('login',{email,password});expect(login.status).toBe(200);
  const cookie=login.headers.get('set-cookie')!.split(';')[0];
  const user=await auth.currentUser(new Request(origin+'/v1/auth/me',{headers:{cookie}}));expect(user?.email).toBe(email);expect(user?.roles).toContain('CLIENT');
  expect((await post('register',{email,password})).status).toBe(200);expect(messages.length).toBe(1);
  expect((await post('forgot',{email})).status).toBe(200);
  const reset=new URL(messages[1].text).searchParams.get('token');
  expect((await post('reset',{email,token:reset,password:nextPassword})).status).toBe(200);
  expect(await auth.currentUser(new Request(origin+'/v1/auth/me',{headers:{cookie}}))).toBeNull();
  expect((await post('reset',{email,token:reset,password:nextPassword})).status).toBe(400);
  expect((await post('login',{email,password})).status).toBe(401);
  expect((await post('login',{email,password:nextPassword})).status).toBe(200);
  expect((await sql.unsafe('SELECT count(*)::int AS n FROM ad507.users WHERE email=$1',[email]))[0].n).toBe(1);
  expect((await post('login',null)).status).toBe(400);
  const denied=await auth.handle(new Request(origin+'/v1/auth/email/register',{method:'POST',headers:{origin:'https://evil.test','content-type':'application/json'},body:JSON.stringify({email,password})}));expect(denied!.status).toBe(403);
 }finally{await sql.unsafe('DELETE FROM ad507.users WHERE email=$1',[email]);}
},15000);

test('panel correction: OAuth admin intent is state-bound and requires the canonical ADMIN role',async()=>{
  const adminId=crypto.randomUUID(),clientId=crypto.randomUUID();
  await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,'panel-admin@example.test'),($2::uuid,'panel-client@gmail.com')",[adminId,clientId]);
  await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'ADMIN'),($2::uuid,'CLIENT')",[adminId,clientId]);
  const flow=async(auth:ReturnType<typeof createGeneralAuth>,admin:boolean)=>{
    const begin=(await auth.handle(request('/auth/google/login'+(admin?'?returnTo=%2Fadmin':''))))!;
    expect(begin.status).toBe(302);
    return {path:'/auth/google/callback?state='+new URL(begin.headers.get('location')!).searchParams.get('state')+'&code=test',cookie:begin.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')};
  };
  const admin=createGeneralAuth(sql,env,google({sub:'panel-return-admin',email:'panel-admin@example.test',email_verified:true,hd:'example.test'}));
  const begin=await flow(admin,true),done=(await admin.handle(request(begin.path,{cookie:begin.cookie})))!;
  expect(done.status).toBe(302);expect(done.headers.get('location')).toBe(origin+'/admin');
  expect((await admin.handle(request('/v1/admin/session-check',{cookie:session(done)})))?.status).toBe(200);
  const client=createGeneralAuth(sql,env,google({sub:'panel-return-client',email:'panel-client@gmail.com',email_verified:true}));
  const clientBegin=await flow(client,true),denied=(await client.handle(request(clientBegin.path,{cookie:clientBegin.cookie})))!;
  expect(denied.status).toBe(403);expect(denied.headers.getSetCookie().some(v=>v.startsWith('ad507_session='))).toBe(false);
  const normal=await flow(client,false),normalDone=(await client.handle(request(normal.path,{cookie:normal.cookie})))!;
  expect(normalDone.headers.get('location')).toBe(origin+'/');
  const tampered=await flow(admin,true);
  expect((await admin.handle(request(tampered.path,{cookie:tampered.cookie.split('; ').filter(v=>!v.startsWith('ad507_oauth_admin=')).join('; ')})))?.status).toBe(400);
  for(const suffix of ['?returnTo=https://evil.test','?returnTo=%2Fadmin&returnTo=%2Fadmin','?returnTo=%2Fadmin&other=1'])expect((await admin.handle(request('/auth/google/login'+suffix)))?.status).toBe(400);
});

test('panel correction: owner detail and photograph are private; ADMIN reuses place review actions',async()=>{
  const {createRequestRepository}=await import('../request-repository');
  const {handleRequestRoutes}=await import('../request-routes');
  const sharp=(await import('sharp')).default;
  const clientId=crypto.randomUUID(),adminId=crypto.randomUUID();
  await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,'panel-photo-owner@gmail.com'),($2::uuid,'panel-photo-admin@gmail.com')",[clientId,adminId]);
  await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT'),($2::uuid,'ADMIN')",[clientId,adminId]);
  const objects=new Map<string,Uint8Array>();
  const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
  const http=(async(url:any,init:any)=>{if(init.method==='PUT'){objects.set(String(url),new Uint8Array(init.body));return new Response(null,{status:200})}const bytes=objects.get(String(url));return bytes?new Response(bytes,{headers:{'content-type':'image/webp'}}):new Response(null,{status:404});}) as typeof fetch;
  const repo=createRequestRepository(sql,{r2,fetch:http});
  const photo={role:'photo' as const,mime:'image/png',bytes:await sharp({create:{width:10,height:10,channels:3,background:'blue'}}).png().toBuffer()};
  const item=await repo.submit(clientId,'panel-detail-isolated-0000001',{countryCode:'PA',type:'PLACE',plan:'PLACE',name:'Panel fixture',reference:'Fixture reference',description:'Fixture description',latitude:8.1,longitude:-80.9},[photo]);
  const call=(path:string,user:any,method='GET')=>handleRequestRoutes(new Request(origin+path,{method,headers:{origin}}),{enabled:true,sql,auth:{currentUser:async()=>user},repository:repo,r2,fetch:http});
  const client={id:clientId,roles:['CLIENT']},admin={id:adminId,roles:['ADMIN']};
  const detail=await call('/v1/user/requests/'+item.id,client);expect(detail?.status).toBe(200);const data=(await detail!.json()).request;
  expect(data.name).toBe('Panel fixture');expect(data.status).toBe('PENDING_REVIEW');expect(data.media).toHaveLength(1);
  const outsider=crypto.randomUUID();await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,'panel-outsider@gmail.com')",[outsider]);
  const denied=await call('/v1/user/requests/'+item.id,{id:outsider,roles:['CLIENT']});expect(denied?.status).toBe(404);
  const mediaPath='/v1/user/requests/'+item.id+'/media/'+data.media[0].id;
  expect((await call(mediaPath,client))?.headers.get('content-type')).toBe('image/webp');
  expect((await call(mediaPath,{id:outsider,roles:['CLIENT']}))?.status).toBe(404);
  expect((await call('/v1/user/requests/'+item.id,null))?.status).toBe(401);
  expect((await call('/v1/admin/requests/'+item.id,client))?.status).toBe(403);
  expect((await call('/v1/admin/requests/'+item.id,admin))?.status).toBe(200);
  expect((await call('/v1/admin/requests/'+item.id+'/approve',client,'POST'))?.status).toBe(403);
  expect((await call('/v1/admin/requests/'+item.id+'/approve',admin,'POST'))?.status).toBe(200);
  expect((await repo.read(clientId,item.id)).review).toBe('APPROVED');
  const rejected=await repo.submit(clientId,'panel-detail-isolated-0000002',{countryCode:'PA',type:'PLACE',plan:'PLACE',name:'Panel rejected fixture',reference:'Fixture reference',description:'Fixture description',latitude:8.2,longitude:-80.9},[photo]);
  expect((await call('/v1/admin/requests/'+rejected.id+'/reject',admin,'POST'))?.status).toBe(200);
  expect((await repo.read(clientId,rejected.id)).status).toBe('ARCHIVED');
});

test('client82: four ordered place photos persist privately, survive retry and reach ADMIN and public delivery',async()=>{
  const {createRequestRepository}=await import('../request-repository');
  const {createRequestMediaStorage}=await import('../request-media');
  const {newPublicAddress,renderNewPublicAddress}=await import('../new-address-publication');
  const sharp=(await import('sharp')).default;
  const owner=crypto.randomUUID(),admin=crypto.randomUUID();
  await sql.unsafe('INSERT INTO ad507.users(id,email) VALUES($1::uuid,$2),($3::uuid,$4)',[owner,owner+'@example.test',admin,admin+'@example.test']);
  await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT'),($2::uuid,'ADMIN')",[owner,admin]);
  const objects=new Map<string,Uint8Array>();
  const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'fixture',secretAccessKey:'fixture',configurationVerified:true as const};
  const http=(async(url:any,init:any={})=>{if(init.method==='PUT'){objects.set(String(url),new Uint8Array(init.body));return new Response(null,{status:200})}const bytes=objects.get(String(url));return bytes?new Response(bytes,{headers:{'content-type':'image/webp'}}):new Response(null,{status:404})}) as typeof fetch;
  const canonical={historicalRegistryVerified:true as const,reserve:async({id}:{id:string})=>'AD507-N'+id.replaceAll('-','').toUpperCase(),publish:async({id}:{id:string})=>({confirmed:true as const,receipt:'fixture:'+id})};
  const repo=createRequestRepository(sql,{r2,fetch:http,canonical,paymentEnvironment:'production'});
  const photos=await Promise.all(['red','blue','yellow','purple'].map(async background=>({role:'photo' as const,mime:'image/png',bytes:await sharp({create:{width:12,height:12,channels:3,background}}).png().toBuffer()})));
  const raw={countryCode:'PA',type:'PLACE',name:'Four photo fixture',reference:'Fixture',description:'Controlled test',latitude:8,longitude:-80};
  const item=await repo.submit(owner,'four-photo-fixture-0001',raw,photos);expect(item.status).toBe('PENDING_REVIEW');expect(objects.size).toBe(4);
  const detail=await repo.read(owner,item.id),review=await repo.read(admin,item.id);
  expect(review.media).toHaveLength(4);expect(detail.media.map((m:any)=>m.position)).toEqual([0,1,2,3]);
  expect(detail.media.every((m:any)=>m.status==='READY')).toBe(true);
  const storage=createRequestMediaStorage(sql,owner,r2,http);
  const stored=await sql.unsafe('SELECT storage_key,is_primary FROM ad507.address_media WHERE address_id=$1::uuid ORDER BY position',[item.id]);
  expect(stored.map((m:any)=>m.is_primary)).toEqual([true,false,false,false]);
  const cover=await storage.readPrivate({ownerId:owner,addressId:item.id,role:'photo',storageKey:stored[0].storage_key});
  const pixel=await sharp(cover.bytes).raw().toBuffer();expect(pixel[0]).toBeGreaterThan(200);expect(pixel[1]).toBeLessThan(30);
  // Only this isolated fixture returns to DRAFT to exercise the storage quota directly.
  await sql.unsafe("UPDATE ad507.addresses SET status='DRAFT' WHERE id=$1::uuid",[item.id]);
  const fifth=await sharp({create:{width:12,height:12,channels:3,background:'green'}}).webp().toBuffer();
  await expect(storage.storeOptimized({bytes:fifth,mime:'image/webp',ownerId:owner,addressId:item.id,role:'photo',countryCode:'PA'})).rejects.toThrow('MEDIA_LIMIT_EXCEEDED');
  await sql.unsafe("UPDATE ad507.addresses SET status='PENDING_REVIEW' WHERE id=$1::uuid",[item.id]);
  expect((await repo.submit(owner,'four-photo-fixture-0001',raw,photos)).id).toBe(item.id);expect(objects.size).toBe(4);
  await expect(repo.submit(owner,'four-photo-fixture-0002',raw,[...photos,photos[0]])).rejects.toThrow('INVALID_MEDIA');
  await repo.review(admin,item.id,'APPROVED');await repo.publish(admin,item.id);
  const record=await newPublicAddress(sql,'AD507-N'+item.id.replaceAll('-','').toUpperCase(),origin);
  expect(record!.media).toHaveLength(4);const html=renderNewPublicAddress(record!);
  const data=JSON.parse(html.match(/const data = (\{"ok":true,[^\n]+\});/)![1]);
  expect(data.fotos).toHaveLength(4);expect(data.logo).toBeUndefined();
  expect(html).toContain('src='+JSON.stringify(data.fotos[0])+' alt="" fetchpriority="high"');
  for(let i=0;i<4;i++)expect(data.fotos[i]).toContain('/media/'+detail.media[i].id);
});

test('account closeout: country-bound OAuth returns to client panel and cannot switch to ADMIN or another country',async()=>{
 const host='https://direcciones.lat',id=crypto.randomUUID(),email=id+'@gmail.com';
 await sql.unsafe('INSERT INTO ad507.users(id,email) VALUES($1::uuid,$2)',[id,email]);
 await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'ADMIN')",[id]);
 const cfg={...env,AD507_PUBLIC_BASE_URL:host,AD507_GOOGLE_REDIRECT_URI:host+'/auth/google/callback',AD507_AUTH_SUCCESS_URL:'/panel'};
 const auth=createGeneralAuth(sql,cfg,google({sub:'country-context-'+id,email,email_verified:true}));
 const begin=async(country:string)=>{
   const res=(await auth.handle(new Request(host+'/auth/google/login?country='+country)))!;
   expect(res.status).toBe(302);
   return {path:host+'/auth/google/callback?state='+new URL(res.headers.get('location')!).searchParams.get('state')+'&code=test',cookies:res.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};
 };
 for(const country of ['PA','CR','CO','GT','SV','HN','NI','MX']){
   const flow=await begin(country),done=(await auth.handle(new Request(flow.path,{headers:{cookie:flow.cookies}})))!;
   expect(done.status).toBe(302);expect(done.headers.get('location')).toBe(host+'/panel?country='+country);
   expect(done.headers.getSetCookie().some(c=>c.startsWith('ad507_oauth_country=;'))).toBe(true);
   const signed=session(done);
   expect((await auth.handle(new Request(host+'/v1/auth/me',{headers:{cookie:signed}})))?.status).toBe(200);
   expect((await auth.handle(new Request(host+'/auth/logout',{method:'POST',headers:{origin:host,cookie:signed}})))?.status).toBe(204);
   expect((await auth.handle(new Request(host+'/v1/auth/me',{headers:{cookie:signed}})))?.status).toBe(401);
 }
 const tamper=await begin('CR');
 const changed=tamper.cookies.replace('%7CCR','%7CCO');
 expect((await auth.handle(new Request(tamper.path,{headers:{cookie:changed}})))?.status).toBe(400);
 const stripped=tamper.cookies.split('; ').filter(v=>!v.startsWith('ad507_oauth_country=')).join('; ');
 expect((await auth.handle(new Request(tamper.path,{headers:{cookie:stripped}})))?.status).toBe(400);
 const adminCookie=tamper.cookies.split('; ').find(v=>v.startsWith('ad507_oauth_state='))!.replace('ad507_oauth_state=','ad507_oauth_admin=');
 const forgedAdmin=tamper.cookies.split('; ').filter(v=>!v.startsWith('ad507_oauth_admin=')).concat(adminCookie).join('; ');
 expect((await auth.handle(new Request(tamper.path,{headers:{cookie:forgedAdmin}})))?.status).toBe(400);
 for(const suffix of ['?country=XX','?country=CR&returnTo=%2Fadmin','?country=CR&country=PA','?country=https://evil.test'])expect((await auth.handle(new Request(host+'/auth/google/login'+suffix)))?.status).toBe(400);
 const again=await begin('CR');
 expect((await auth.handle(new Request(again.path,{headers:{cookie:again.cookies}})))?.headers.get('location')).toBe(host+'/panel?country=CR');
});

test('owner and ADMIN edit for free, preserve code/URL, audit, review locations and safely replace media',async()=>{
 const {createRequestRepository}=await import('../request-repository'),{createAddressEditing}=await import('../address-editing'),{newPublicAddress}=await import('../new-address-publication'),{handleRequestRoutes}=await import('../request-routes');
 const sharp=(await import('sharp')).default,db=postgres(isolatedDatabase,{max:8}),other=crypto.randomUUID();
 await db.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,$2)",[other,other+'@test.invalid']);await db.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT')",[other]);
 const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
 let failPut=false;const http=(async(_url:any,init:any={})=>new Response(null,{status:init.method==='PUT'&&failPut?503:200})) as typeof fetch;
 const repo=createRequestRepository(db,{r2,fetch:http,canonical:{historicalRegistryVerified:true,reserve:async({id})=>'AD507-EDIT'+id.replaceAll('-','').toUpperCase(),publish:async({id})=>({confirmed:true,receipt:'test:'+id})}}),editor=createAddressEditing(db,{r2,fetch:http});
 const image=async(color:string,role:'logo'|'photo')=>({role,mime:'image/png',bytes:await sharp({create:{width:14,height:14,channels:3,background:color}}).png().toBuffer()});
 try{for(const [type,plan]of [['BUSINESS','BUSINESS_FREE'],['PLACE','PLACE'],['BUSINESS','BUSINESS_PREMIUM_PRO']]){
  const role=type==='PLACE'?'photo':'logo';
  const item=await repo.createAdmin(adminId,'edit-'+crypto.randomUUID(),{type,plan,name:'Edit fixture '+plan,reference:'Fixture only',latitude:8.1,longitude:-80.9},[await image('blue',role)]);
  await repo.review(adminId,item.id,'APPROVED');await repo.publish(adminId,item.id);await repo.transfer(adminId,item.id,adminId,clientId);
  let r=await repo.read(clientId,item.id);const id=r.id,code=r.code,url=r.publicUrl,version=r.version;
  await expect(editor.edit(other,id,{version,name:'Intruder'},[],false)).rejects.toThrow('REQUEST_NOT_FOUND');
  await expect(editor.edit(clientId,id,{version,name:'Fake admin'},[],true)).rejects.toThrow('REQUEST_NOT_FOUND');
  await expect(editor.history(other,id,false)).rejects.toThrow('REQUEST_NOT_FOUND');
  await expect(editor.edit(clientId,id,{version,code:'AD507-CHANGED'},[],false)).rejects.toThrow('INVALID_REQUEST');
  await expect(editor.edit(clientId,id,{version,latitude:91,longitude:0},[],false)).rejects.toThrow('INVALID_COORDINATES');
  if(plan==='BUSINESS_FREE')await expect(editor.edit(clientId,id,{version,description:'Blocked'},[],false)).rejects.toThrow('CAPABILITY_VIOLATION');
  await editor.edit(clientId,id,{version,name:'Edited '+plan,hours:'9–5',latitude:9.2,longitude:-79.5,...(plan!=='BUSINESS_FREE'?{description:'Brief updated'}:{})},[],false);
  await expect(editor.edit(clientId,id,{version,name:'Stale'},[],false)).rejects.toThrow('EDIT_CONFLICT');
  r=await repo.read(clientId,id);expect(r.code).toBe(code);expect(r.publicUrl).toBe(url);expect(Number(r.latitude)).toBe(8.1);expect(r.extras.pendingLocation.latitude).toBe(9.2);
  await expect(editor.reviewLocation(other,id,{version:r.version,requestId:r.extras.pendingLocation.requestId},true)).rejects.toThrow('REQUEST_NOT_FOUND');
  await editor.reviewLocation(adminId,id,{version:r.version,requestId:r.extras.pendingLocation.requestId},false);r=await repo.read(clientId,id);expect(Number(r.latitude)).toBe(8.1);expect(r.extras.pendingLocation).toBeUndefined();
  await editor.edit(clientId,id,{version:r.version,latitude:9.2,longitude:-79.5},[],false);r=await repo.read(clientId,id);
  await editor.reviewLocation(adminId,id,{version:r.version,requestId:r.extras.pendingLocation.requestId},true);r=await repo.read(clientId,id);expect(Number(r.latitude)).toBe(9.2);
  const oldMedia=r.media;failPut=true;await expect(editor.edit(clientId,id,{version:r.version,retainMedia:[],name:'Must not save'},[await image('red',role)],false)).rejects.toThrow('R2_UPLOAD_FAILED');
  r=await repo.read(clientId,id);expect(r.media).toEqual(oldMedia);expect(r.name).not.toBe('Must not save');failPut=false;
  await editor.edit(adminId,id,{version:r.version,retainMedia:[],name:'Final '+plan,latitude:7.9,longitude:-80.1},[await image('red',role)],true);
  r=await repo.read(clientId,id);expect(r.code).toBe(code);expect(r.media).toHaveLength(1);expect(r.media[0].id).not.toBe(oldMedia[0].id);expect(Number(r.latitude)).toBe(7.9);
  const pub=await newPublicAddress(db,code,origin);expect(pub?.name).toBe(r.name);expect(pub?.hours).toBe('9–5');expect(pub?.coordinates.latitude).toBe(7.9);expect(pub?.description).toBe(plan==='BUSINESS_FREE'?null:'Brief updated');
  const history=await editor.history(clientId,id,false);expect(history.some(h=>h.action==='ADDRESS_EDITED'&&h.before.name!==h.after.name)).toBe(true);expect(history.some(h=>h.action==='LOCATION_APPROVED')).toBe(true);expect(history.some(h=>h.action==='LOCATION_REJECTED')).toBe(true);
  const context={enabled:true,sql:db,repository:repo,r2,fetch:http,auth:{currentUser:async()=>({id:clientId,roles:['CLIENT']})} as any};
  const path='/v1/user/requests/'+id+'/edit',body=new FormData();body.append('payload',JSON.stringify({version:r.version,name:'Route edit'}));
  expect((await handleRequestRoutes(new Request(origin+path,{method:'POST',headers:{origin:'https://evil.test'},body}),context))?.status).toBe(403);
  expect((await handleRequestRoutes(new Request(origin+path,{method:'POST',headers:{origin},body}),context))?.status).toBe(200);
  expect((await handleRequestRoutes(new Request(origin+'/v1/admin/requests/'+id+'/history'),context))?.status).toBe(403);
  expect((await db.unsafe('SELECT count(*)::int AS n FROM ad507.orders WHERE address_id=$1::uuid',[id]))[0].n).toBe(0);
 }}finally{await db.end();}
},30000);

test('legal account acceptance is authenticated, durable and idempotent in the existing audit ledger',async()=>{
 const {handleAccountLegal}=await import('../legal-account');const {LEGAL_VERSION,LEGAL_CONTENT_HASH}=await import('../legal');
 const req=()=>new Request(origin+'/v1/legal/account-acceptance',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({legalAcceptance:{accepted:true,version:LEGAL_VERSION,userId:adminId,acceptedAt:'forged'}})});
 const auth={handle:async()=>null,currentUser:async()=>({id:clientId,roles:['CLIENT']})} as any;
 for(let i=0;i<2;i++)expect((await handleAccountLegal(req(),sql,auth))?.status).toBe(200);
 const rows=await sql.unsafe("SELECT actor_user_id::text,entity_id,metadata FROM ad507.audit_log WHERE action='ACCOUNT_LEGAL_ACCEPTED' AND actor_user_id=$1::uuid",[clientId]);
 expect(rows).toHaveLength(1);expect(rows[0].entity_id).toBe(clientId);expect(rows[0].metadata.userId).toBe(clientId);expect(rows[0].metadata.contentHash).toBe(LEGAL_CONTENT_HASH);expect(rows[0].metadata.acceptedAt).not.toBe('forged');
});

test('isolated paid confirmation: idempotent IPN, private unpaid drafts, automatic paid publication and ADMIN approval for security holds',async()=>{
 const {createRequestRepository}=await import('../request-repository');const {createPaymentRepository}=await import('../payment-repository');const {paymentAmount}=await import('../payment-policy');
 const {requireLegalAcceptance,LEGAL_VERSION}=await import('../legal');const {createHmac}=await import('node:crypto');
 if(!(await sql.unsafe("SELECT 1 FROM information_schema.columns WHERE table_schema='ad507' AND table_name='orders' AND column_name='payment_plan'")).length)await sql.unsafe(readFileSync(new URL('../schema-proposals/payments.sql',import.meta.url),'utf8'));
 const owner=crypto.randomUUID(),stamp=crypto.randomUUID();await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,$2)",[owner,'auto-'+stamp+'@example.test']);await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT')",[owner]);
 const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
 const png=await(await import('sharp')).default({create:{width:12,height:12,channels:3,background:'purple'}}).png().toBuffer();
 const file={role:'logo' as const,mime:'image/png',bytes:png};let reservations=0,publications=0;
 const canonical={historicalRegistryVerified:true as const,reserve:async()=>{reservations++;return 'AD507-N'+String(80000000+Math.floor(Math.random()*10000000)).padStart(8,'0');},publish:async({type}:any)=>{if(type==='RESIDENTIAL')throw Error('RESIDENTIAL_PUBLICATION_NOT_READY');publications++;return {confirmed:true as const,receipt:'synthetic-'+stamp+'-'+publications};}};
 const repository=createRequestRepository(sql,{r2,fetch:async()=>new Response(null,{status:200}),canonical,paymentEnvironment:'test',paidWorkflow:true});
 const base={type:'BUSINESS',plan:'BUSINESS_PREMIUM',name:'Automatic '+stamp,reference:'Synthetic only',latitude:8.3,longitude:-80.3,legalAcceptance:requireLegalAcceptance({legalAcceptance:{accepted:true,version:LEGAL_VERSION}})};
 const first=await repository.submit(owner,'auto-paid-'+stamp,base,[file]);expect(first.status).toBe('DRAFT');expect((first as any).workflow).toBe('PAYMENT_PENDING');
 expect((await repository.submit(owner,'auto-paid-'+stamp,base,[file])).id).toBe(first.id);
 await expect(repository.activatePaid(first.id)).rejects.toThrow('PAYMENT_CONFIRMATION_REQUIRED');expect(reservations).toBe(0);expect(publications).toBe(0);
 await expect(repository.review(adminId,first.id,'APPROVED')).rejects.toThrow('MANUAL_REVIEW_NOT_REQUIRED');
 const {adminAddressPage}=await import('../admin-address-pagination');expect((await adminAddressPage(sql,new URLSearchParams(),'requests')).items.some(r=>r.id===first.id)).toBe(false);
 await expect(repository.read(adminId,first.id)).rejects.toThrow('REQUEST_NOT_FOUND');expect((await adminAddressPage(sql,new URLSearchParams(),'addresses')).items.some(r=>r.id===first.id)).toBe(false);expect((await adminAddressPage(sql,new URLSearchParams(),'addresses',owner)).items.some(r=>r.id===first.id)).toBe(true);
 const config={environment:'test' as const,merchantId:'isolated',domain:origin,secret:Buffer.from('isolated-proof.secret').toString('base64'),ipnUrl:origin+'/isolated-ipn'};
 const orderId='A'+stamp.replaceAll('-','').slice(0,12);
 await sql.unsafe("INSERT INTO ad507.orders(user_id,address_id,amount_cents,provider,payment_plan,payment_environment,provider_order_id,provider_reference,operation_key) VALUES($1::uuid,$2::uuid,$3,'YAPPY',$4,'test',$5,'isolated-reference',gen_random_uuid()::text)",[owner,first.id,paymentAmount(base.plan),base.plan,orderId]);
 const payments=createPaymentRepository(sql,config,{onVerifiedPayment:id=>repository.activatePaid(id)});
 const proof=new URLSearchParams({orderId,status:'E',domain:origin,hash:createHmac('sha256','isolated-proof').update(orderId+'E'+origin).digest('hex')});
 const fake=new URLSearchParams(proof);fake.set('hash','0'.repeat(64));await expect(payments.confirm(fake)).rejects.toThrow('INVALID_PAYMENT_SIGNATURE');expect(publications).toBe(0);
 expect((await payments.confirm(proof)).status).toBe('PAID');expect((await payments.confirm(proof)).status).toBe('PAID');expect(reservations).toBe(1);expect(publications).toBe(1);
 expect((await repository.read(owner,first.id)).status).toBe('ACTIVE');
 const audit=await sql.unsafe("SELECT count(*)::int AS n FROM ad507.audit_log WHERE action='PAID_REQUEST_READY_FOR_REVIEW' AND entity_id=$1",[first.id]);expect(audit[0].n).toBe(0);
 expect((await repository.publish(adminId,first.id)).status).toBe('ACTIVE');
 expect(reservations).toBe(1);expect(publications).toBe(1);expect((await repository.read(owner,first.id)).status).toBe('ACTIVE');
 // Signed delivery retries after ADMIN publication remain no-ops.
 expect((await payments.confirm(proof)).status).toBe('PAID');expect(publications).toBe(1);expect(reservations).toBe(1);
 await sql.unsafe("UPDATE ad507.addresses SET status='SUSPENDED' WHERE id=$1::uuid",[first.id]);
 expect((await payments.confirm(proof)).status).toBe('PAID');expect((await repository.read(owner,first.id)).status).toBe('SUSPENDED');expect(publications).toBe(1);
 await sql.unsafe("UPDATE ad507.addresses SET status='ACTIVE' WHERE id=$1::uuid",[first.id]);
 const afterReplay=await sql.unsafe("SELECT count(*)::int AS n FROM ad507.audit_log WHERE action='PAID_REQUEST_READY_FOR_REVIEW' AND entity_id=$1",[first.id]);expect(afterReplay[0].n).toBe(0);
 const free=await repository.submit(owner,'auto-free-'+stamp,{...base,plan:'BUSINESS_FREE',name:'Free '+stamp},[file]);expect(free.status).toBe('PENDING_REVIEW');await expect(repository.activatePaid(free.id)).rejects.toThrow('INVALID_PAID_ACTIVATION_STATE');
 await expect(repository.publish(adminId,free.id)).rejects.toThrow('APPROVAL_REQUIRED');
 const risky=await repository.submit(owner,'auto-risk-'+stamp,{...base,reference:'Different reference, same location'},[file]);
 await sql.unsafe("INSERT INTO ad507.orders(user_id,address_id,amount_cents,provider,payment_plan,payment_environment,provider_order_id,status,confirmed_at,operation_key) VALUES($1::uuid,$2::uuid,$3,'YAPPY',$4,'test',$5,'PAID',now(),gen_random_uuid()::text)",[owner,risky.id,paymentAmount(base.plan),base.plan,'R'+stamp.replaceAll('-','').slice(0,12)]);
 expect((await repository.activatePaid(risky.id) as any).workflow).toBe('SECURITY_REVIEW');expect(publications).toBe(1);
 await expect(repository.publish(adminId,risky.id)).rejects.toThrow('APPROVAL_REQUIRED');
 await repository.review(adminId,risky.id,'APPROVED');expect((await repository.publish(adminId,risky.id)).status).toBe('ACTIVE');expect(publications).toBe(2);
 const residential=await repository.submit(owner,'auto-home-'+stamp,{...base,type:'RESIDENTIAL',plan:'RESIDENTIAL',name:'Private '+stamp},[]);
 await sql.unsafe("INSERT INTO ad507.orders(user_id,address_id,amount_cents,provider,payment_plan,payment_environment,provider_order_id,status,confirmed_at,operation_key) VALUES($1::uuid,$2::uuid,1499,'YAPPY','RESIDENTIAL','test',$3,'PAID',now(),gen_random_uuid()::text)",[owner,residential.id,'H'+stamp.replaceAll('-','').slice(0,12)]);
 await expect(repository.activatePaid(residential.id)).rejects.toThrow('RESIDENTIAL_PUBLICATION_NOT_READY');const home=await repository.read(owner,residential.id);expect(home.status).toBe('DRAFT');expect(home.publicUrl).toBeNull();expect(publications).toBe(2);
});

test('real PostgreSQL: OWNER can retire an uncoded payment-pending request without violating core_requests_uncoded_check',async()=>{
  const owner=clientId,id=crypto.randomUUID(),key=createHash('sha256').update('test-delete:'+id).digest('hex'),payload=createHash('sha256').update('test-payload:'+id).digest('hex');
  const data=sql.json({plan:'BUSINESS_PREMIUM',workflow:'PAYMENT_PENDING',media:{logos:0,placePhotos:0,galleryPhotos:0}});
  try {
    await sql.unsafe(`INSERT INTO ad507.addresses(id,code,address_type,status,name,source,request_key_hash,request_payload_hash,request_data,country_code)
      VALUES($1::uuid,NULL,'BUSINESS','DRAFT','Payment pending cleanup test','USER_REQUEST',$2,$3,$4::jsonb,'PA')`,[id,key,payload,data]);
    await sql.unsafe("INSERT INTO ad507.address_ownership(address_id,user_id) VALUES($1::uuid,$2::uuid)",[id,owner]);
    expect(await archiveUnprocessedRequest(sql,owner,id)).toEqual({id,status:'ARCHIVED',wasPublished:false});
    const [record]=await sql.unsafe("SELECT status,code,request_key_hash,request_payload_hash FROM ad507.addresses WHERE id=$1::uuid",[id]);
    expect(record.status).toBe('ARCHIVED');
    expect(record.code).toBeNull();
    expect(record.request_key_hash).toBe(key);
    expect(record.request_payload_hash).toBeNull();
    expect((await sql.unsafe("SELECT count(*)::int AS n FROM ad507.audit_log WHERE entity_id=$1 AND action='OWNER_ADDRESS_RETIRED'",[id]))[0].n).toBe(1);
  } finally {
    await sql.unsafe("DELETE FROM ad507.addresses WHERE id=$1::uuid",[id]);
  }
});

test('new annual contracts: signed initial payment, explicit renewal, expiry and duplicate notification without touching prior contracts',async()=>{
 const {createRequestRepository}=await import('../request-repository');const {createPaymentRepository}=await import('../payment-repository');
 const {ANNUAL_POLICY,annualEnd,serviceExpired}=await import('../annual-service');const {createHmac}=await import('node:crypto');
 const {getPublicAddressByCode}=await import('../../postgres/public-address-repository');
 const migration=readFileSync(new URL('../schema-proposals/commercial-service-terms.sql',import.meta.url),'utf8');
 // Validate the old test/sandbox schema and roll back, then reproduce the
 // inspected production schema where the one-order-ever index is absent.
 await sql.unsafe(migration.replace(/COMMIT;\s*$/,'ROLLBACK;'));
 expect((await sql.unsafe("SELECT to_regclass('ad507.commercial_payment_terms')::text AS terms"))[0].terms).toBeNull();
 await sql.unsafe('DROP INDEX ad507.core_payment_address_environment_uidx');
 await sql.unsafe(migration);
 const stamp=crypto.randomUUID(),owner=crypto.randomUUID();await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,$2)",[owner,'annual-'+stamp+'@example.test']);await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT')",[owner]);
 const code='AD507-N'+String(80000000+Math.floor(Math.random()*10000000));
 const canonical={historicalRegistryVerified:true as const,reserve:async()=>code,publish:async()=>({confirmed:true as const,receipt:'annual-'+stamp})};
 const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
 const repository=createRequestRepository(sql,{canonical,r2,fetch:async()=>new Response(null,{status:200}),paymentEnvironment:'test',paidWorkflow:true});
 const png=await(await import('sharp')).default({create:{width:12,height:12,channels:3,background:'blue'}}).png().toBuffer();
 const first=await repository.submit(owner,'annual-'+stamp,{type:'BUSINESS',plan:'BUSINESS_PREMIUM',name:'Annual '+stamp,reference:'Synthetic',latitude:8.123,longitude:-80.123},[{role:'logo',mime:'image/png',bytes:png}]);
 const id=first.id;
 const config={environment:'test' as const,merchantId:'annual',domain:origin,ipnUrl:origin+'/ipn',secret:Buffer.from('annual-fixture.secret').toString('base64')};
 const repo=createPaymentRepository(sql,config,{commercialEnabled:true,onVerifiedPayment:id=>repository.activatePaid(id)});
 const initial=await repo.prepare(owner,id,'annual-initial-'+stamp);expect(initial.order.amount_cents).toBe(2999);
 await repo.registerProviderOrder(initial.order.id,'initial-'+stamp);
 const proof=(order:any,status='E')=>new URLSearchParams({orderId:order.provider_order_id,status,domain:origin,hash:createHmac('sha256','annual-fixture').update(order.provider_order_id+status+origin).digest('hex')});
 // Invalid browser/forged confirmation cannot activate a term.
 const forged=proof(initial.order);forged.set('hash','0'.repeat(64));await expect(repo.confirm(forged)).rejects.toThrow('INVALID_PAYMENT_SIGNATURE');
 let row=(await sql.unsafe('SELECT * FROM ad507.addresses WHERE id=$1::uuid',[id]))[0];expect(row.request_data.annualService.startsAt).toBeNull();
 await repo.confirm(proof(initial.order));
 row=(await sql.unsafe('SELECT * FROM ad507.addresses WHERE id=$1::uuid',[id]))[0];expect(row.status).toBe('ACTIVE');const service=row.request_data.annualService;
 expect(service.policy).toBe(ANNUAL_POLICY);expect(service.endsAt).toBe(annualEnd(service.startsAt));
 await repo.confirm(proof(initial.order));expect((await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data.annualService).toEqual(service);
 const renewal=await repo.prepareRenewal(owner,id,'annual-renew-'+stamp);expect(renewal.order.amount_cents).toBe(2999);
 expect((await repo.prepareRenewal(owner,id,'annual-renew-'+stamp)).order.id).toBe(renewal.order.id);
 await expect(repo.prepareRenewal(owner,id,'different-renew-'+stamp)).rejects.toThrow('PAYMENT_ALREADY_EXISTS');
 await repo.registerProviderOrder(renewal.order.id,'renewal-'+stamp);await repo.confirm(proof(renewal.order,'C'));
 expect((await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data.annualService.endsAt).toBe(service.endsAt);
 // A late authentic execution settles the SAME intent; never generate a replacement.
 await repo.confirm(proof(renewal.order));const renewed=(await sql.unsafe('SELECT * FROM ad507.addresses WHERE id=$1::uuid',[id]))[0];
 expect(renewed.code).toBe(code);expect(renewed.request_data.annualService.endsAt).toBe(annualEnd(service.endsAt));
 await repo.confirm(proof(renewal.order));expect((await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data.annualService).toEqual(renewed.request_data.annualService);
 await sql.unsafe("UPDATE ad507.addresses SET request_data=jsonb_set(request_data,'{annualService,endsAt}','\"2020-01-01T00:00:00.000Z\"') WHERE id=$1::uuid",[id]);
 expect(serviceExpired((await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data)).toBe(true);
 expect(await getPublicAddressByCode(sql as any,code)).toBeNull();
 const {handleNewPublicRoutes}=await import('../new-address-publication');
 const disconnected=await handleNewPublicRoutes(new Request(origin+'/'+code+'/'),{enabled:true,sql,r2:null});
 expect(disconnected?.status).toBe(410);
 expect(await disconnected?.text()).toContain('Dirección desconectada');
 const api=await handleNewPublicRoutes(new Request(origin+'/v1/addresses/'+code),{enabled:true,sql,r2:null});
 expect(api?.status).toBe(410);
 expect(await api?.json()).toEqual({ok:false,error:'ADDRESS_DISCONNECTED'});
 const late=await repo.prepareRenewal(owner,id,'annual-late-'+stamp);
 await repo.registerProviderOrder(late.order.id,'late-'+stamp);
 await repo.confirm(proof(late.order));
 const active=await handleNewPublicRoutes(new Request(origin+'/'+code+'/'),{enabled:true,sql,r2:null});
 expect(active?.status).toBe(200);
 expect((await getPublicAddressByCode(sql as any,code))?.plan?.code).toBe('BUSINESS_PREMIUM');
 await sql.unsafe("UPDATE ad507.addresses SET request_data=request_data-'annualService' WHERE id=$1::uuid",[id]);
 expect(await getPublicAddressByCode(sql as any,code)).not.toBeNull();
 const audit=await sql.unsafe("SELECT action FROM ad507.audit_log WHERE entity_id=$1 AND action IN ('ANNUAL_SERVICE_ACTIVATED','ANNUAL_SERVICE_RENEWED')",[id]);expect(audit).toHaveLength(3);
});

test('installments: authentic partial activation, due date, second-order deduplication and immutable anniversary',async()=>{
 const {createRequestRepository}=await import('../request-repository'),{createPaymentRepository}=await import('../payment-repository'),{createHmac}=await import('node:crypto');
 const stamp=crypto.randomUUID(),owner=crypto.randomUUID();await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,$2)",[owner,'installments-'+stamp+'@example.test']);await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT')",[owner]);
 const canonical={historicalRegistryVerified:true as const,reserve:async()=> 'AD507-N'+String(80000000+Math.floor(Math.random()*10000000)),publish:async()=>({confirmed:true as const,receipt:'installments-'+stamp})};
 const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
 const requests=createRequestRepository(sql,{canonical,r2,fetch:async()=>new Response(null,{status:200}),paymentEnvironment:'test',paidWorkflow:true});
 const png=await(await import('sharp')).default({create:{width:12,height:12,channels:3,background:'blue'}}).png().toBuffer();
 const config={environment:'test' as const,merchantId:'installments',domain:origin,ipnUrl:origin+'/ipn',secret:Buffer.from('installment-fixture.secret').toString('base64')};
 const repo=createPaymentRepository(sql,config,{commercialEnabled:true,onVerifiedPayment:id=>requests.activatePaid(id)});
 const {commercialQuote}=await import('../commercial-policy');
 for(const [plan,legacy] of [['BUSINESS_PREMIUM',false],['BUSINESS_PREMIUM_PRO',false],['BUSINESS_PREMIUM_PRO',true]] as const){
  const request=await requests.submit(owner,'installment-'+plan+legacy+stamp,{type:'BUSINESS',plan,name:plan+legacy+stamp,reference:'Synthetic only',latitude:8.41+(plan==='BUSINESS_PREMIUM'?0:.01),longitude:-80.1},[{role:'logo',mime:'image/png',bytes:png}]);
  if(plan==='BUSINESS_PREMIUM_PRO'&&!legacy){
    await sql.unsafe("UPDATE ad507.addresses SET request_data=request_data||'{\"securityHold\":true}'::jsonb WHERE id=$1::uuid",[request.id]);
    await expect(repo.prepare(owner,request.id,'review-before-payment-'+stamp,'INSTALLMENTS')).rejects.toThrow('PAYMENT_SECURITY_REVIEW_REQUIRED');
    expect((await sql.unsafe('SELECT id FROM ad507.orders WHERE address_id=$1::uuid',[request.id]))).toHaveLength(0);
    await expect(repo.quote(owner,request.id)).rejects.toThrow('PAYMENT_SECURITY_REVIEW_REQUIRED');
    await requests.review(adminId,request.id,'APPROVED');
  }
  const initial=await repo.prepare(owner,request.id,'installment-first-'+stamp,'INSTALLMENTS');
  const amount=plan==='BUSINESS_PREMIUM'?1650:legacy?2750:1500;
  if(legacy){
    await sql.unsafe('UPDATE ad507.orders SET amount_cents=$2 WHERE id=$1::uuid',[initial.order.id,amount]);
    await sql.unsafe('UPDATE ad507.commercial_payment_terms SET quote=$2::jsonb WHERE order_id=$1::uuid',[initial.order.id,sql.json(commercialQuote(plan,'INSTALLMENTS',true))]);
    await sql.unsafe("UPDATE ad507.addresses SET request_data=request_data#-'{annualService,offer}' WHERE id=$1::uuid",[request.id]);
    initial.order.amount_cents=amount;
  }
  expect(initial.order.amount_cents).toBe(amount);
  expect((await repo.quote(owner,request.id,'ANNUAL')).amountCents).toBe(amount);
  const proof=(order:any,status='E')=>new URLSearchParams({orderId:order.provider_order_id,status,domain:origin,hash:createHmac('sha256','installment-fixture').update(order.provider_order_id+status+origin).digest('hex')});
  await repo.registerProviderOrder(initial.order.id,'installment-first-'+plan+legacy+stamp);
  await sql.unsafe('UPDATE ad507.orders SET amount_cents=$2 WHERE id=$1::uuid',[initial.order.id,initial.order.amount_cents+1]);
  await expect(repo.confirm(proof(initial.order))).rejects.toThrow('PAYMENT_AMOUNT_CHANGED');
  await sql.unsafe('UPDATE ad507.orders SET amount_cents=$2 WHERE id=$1::uuid',[initial.order.id,initial.order.amount_cents]);
  await repo.confirm(proof(initial.order));
  const first=await requests.read(owner,request.id);expect(first.status).toBe('ACTIVE');const service=(first as any).extras.annualService;expect(service.fullyPaid).toBe(false);expect(Date.parse(service.secondDueAt)-Date.parse(service.startsAt)).toBe((plan==='BUSINESS_PREMIUM'||legacy?30:15)*86400000);
  expect((await repo.quoteSecond(owner,request.id)).amountCents).toBe(amount);
  const second=await repo.prepareSecond(owner,request.id,'installment-second-'+stamp);expect(second.order.amount_cents).toBe(initial.order.amount_cents);
  const other=await repo.prepareSecond(owner,request.id,'another-second-'+stamp);expect(other.order.id).toBe(second.order.id);
  await repo.registerProviderOrder(second.order.id,'installment-second-'+plan+legacy+stamp);await repo.confirm(proof(second.order));await repo.confirm(proof(second.order));
  const after=(await requests.read(owner,request.id) as any).extras.annualService;expect(after.fullyPaid).toBe(true);expect(after.endsAt).toBe(service.endsAt);
  expect((await sql.unsafe("SELECT count(*)::int AS n FROM ad507.orders WHERE address_id=$1::uuid",[request.id]))[0].n).toBe(2);
 }
});

test('place advertising: approved durations, disabled gateway, authentic payment, ADMIN review, expiry and preserved public Place',async()=>{
 const {createRequestRepository}=await import('../request-repository'),{createPaymentRepository}=await import('../payment-repository'),{createAdvertisingRepository}=await import('../place-advertising'),{newPublicAddress,renderNewPublicAddress}=await import('../new-address-publication'),{createHmac}=await import('node:crypto');
 const stamp=crypto.randomUUID(),owner=crypto.randomUUID();await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,$2)",[owner,'advertising-'+stamp+'@example.test']);await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT')",[owner]);
 const canonical={historicalRegistryVerified:true as const,reserve:async()=> 'AD507-N'+String(80000000+Math.floor(Math.random()*10000000)),publish:async()=>({confirmed:true as const,receipt:'advertising-'+stamp})};
 const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const},png=await(await import('sharp')).default({create:{width:12,height:12,channels:3,background:'blue'}}).png().toBuffer();
 const requests=createRequestRepository(sql,{canonical,r2,fetch:async()=>new Response(null,{status:200}),paymentEnvironment:'test',paidWorkflow:true});
 const request=await requests.submit(owner,'advertising-'+stamp,{type:'PLACE',plan:'PLACE',name:'Place '+stamp,description:'Synthetic public Place',reference:'Synthetic',latitude:8.7,longitude:-80.7},[{role:'photo',mime:'image/png',bytes:png}]);await requests.review(adminId,request.id,'APPROVED');await requests.publish(adminId,request.id);
 const record=await requests.read(owner,request.id) as any,mediaId=record.media[0].id,content={title:'Business <safe>',text:'Synthetic advertisement',link:'https://example.test/',mediaId};
 const disabled=createAdvertisingRepository(sql,'test');expect((await disabled.quote(owner,request.id,'PLACE_AD_365')).amountCents).toBe(16189);await expect(disabled.prepare(owner,request.id,'disabled-ads-'+stamp,'PLACE_AD_30',content)).rejects.toThrow('PAYMENT_MODALITY_NOT_ENABLED');
 const ads=createAdvertisingRepository(sql,'test',true),config={environment:'test' as const,merchantId:'ads',domain:origin,ipnUrl:origin+'/ipn',secret:Buffer.from('ads-fixture.secret').toString('base64')},payments=createPaymentRepository(sql,config,{commercialEnabled:true,placeAdvertisingEnabled:true});
 for(const [mode,amount,days]of [['PLACE_AD_30',1499,30],['PLACE_AD_365',16189,365]] as const){
  const intent=await ads.prepare(owner,request.id,'ads-'+mode+stamp,mode,content);expect(intent.order.amount_cents).toBe(amount);expect((await ads.prepare(owner,request.id,'ads-'+mode+stamp,mode,content)).order.id).toBe(intent.order.id);
  await expect(ads.review(adminId,request.id,'APPROVED')).rejects.toThrow('INVALID_PAYMENT_STATE');
  await payments.registerProviderOrder(intent.order.id,'ads-reference-'+mode+stamp);
  const proof=new URLSearchParams({orderId:intent.order.provider_order_id,status:'E',domain:origin,hash:createHmac('sha256','ads-fixture').update(intent.order.provider_order_id+'E'+origin).digest('hex')});
  await payments.confirm(proof);await payments.confirm(proof);expect((await ads.pending(adminId)).some((r:any)=>r.id===request.id)).toBe(true);
  await expect(ads.review(owner,request.id,'APPROVED')).rejects.toThrow('FORBIDDEN');await ads.review(adminId,request.id,'APPROVED');await ads.review(adminId,request.id,'APPROVED');
  const ad=(await requests.read(owner,request.id) as any).extras.adService;expect(Date.parse(ad.endsAt)-Date.parse(ad.startsAt)).toBe(days*86400000);
  const publicCard=await newPublicAddress(sql,record.code,origin);expect(publicCard?.advertising?.title).toBe(content.title);expect(renderNewPublicAddress(publicCard!)).toContain('Business &lt;safe&gt;');
  await sql.unsafe("UPDATE ad507.addresses SET request_data=jsonb_set(request_data,'{adService,endsAt}','\"2020-01-01T00:00:00Z\"') WHERE id=$1::uuid",[request.id]);
  const expired=await newPublicAddress(sql,record.code,origin);expect(expired).not.toBeNull();expect(expired?.advertising).toBeNull();
 }
});

test('PayPal remains sandbox-only and can consume the same installment and renewal terms without enabling public checkout',async()=>{
 const {createPaymentRepository}=await import('../payment-repository'),{activateAnnualService}=await import('../annual-service');
 const stamp=crypto.randomUUID(),id=crypto.randomUUID();const plan=(await sql.unsafe("SELECT id FROM ad507.plans WHERE code='BUSINESS_PREMIUM_PRO'"))[0].id;
 await sql.unsafe("INSERT INTO ad507.addresses(id,address_type,status,name,source,request_key_hash,request_data,country_code,plan_id) VALUES($1::uuid,'BUSINESS','PENDING_REVIEW','PayPal commercial fixture','USER_REQUEST',$2,$3::jsonb,'PA',$4::uuid)",[id,stamp,sql.json({countryCode:'PA',plan:'BUSINESS_PREMIUM_PRO'}),plan]);
 await sql.unsafe('INSERT INTO ad507.address_ownership(address_id,user_id) VALUES($1::uuid,$2::uuid)',[id,clientId]);
 const repo=createPaymentRepository(sql,{provider:'PAYPAL',environment:'test'},{commercialEnabled:true});let count=0,refunded=false;const provider={createOrder:async()=>({providerOrderId:'PAYPALCOMMERCIAL'+(++count)}),confirmedCapture:async()=>({status:refunded?'REFUNDED':'PAID',captureId:'CAPTURECOMMERCIAL'+count})} as any;
 const initial=await repo.preparePayPal(clientId,id,'paypal-commercial-'+stamp,'INSTALLMENTS');expect(initial.order.amount_cents).toBe(1500);expect(initial.order.provider).toBe('PAYPAL');
 await repo.initializePayPal(clientId,initial.order.id,provider);await repo.confirmPayPal(clientId,initial.order.id,provider);
 await sql.unsafe("UPDATE ad507.addresses SET status='ACTIVE',publication_receipt='synthetic',code=$2 WHERE id=$1::uuid",[id,'AD507-N'+String(80000000+Math.floor(Math.random()*10000000))]);
 await sql.begin(tx=>activateAnnualService(tx,id,'test'));
 const original=(await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data.annualService;
 const second=await repo.prepareSecond(clientId,id,'paypal-second-'+stamp);expect(second.order.provider).toBe('PAYPAL');expect(second.order.amount_cents).toBe(1500);
 await repo.initializePayPal(clientId,second.order.id,provider);await repo.confirmPayPal(clientId,second.order.id,provider);
 expect((await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data.annualService.fullyPaid).toBe(true);
 const renew=await repo.prepareRenewal(clientId,id,'paypal-renewal-'+stamp);expect(renew.order.provider).toBe('PAYPAL');expect(renew.order.amount_cents).toBe(2499);
 await repo.initializePayPal(clientId,renew.order.id,provider);await repo.confirmPayPal(clientId,renew.order.id,provider);await repo.confirmPayPal(clientId,renew.order.id,provider);
 const updated=(await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data.annualService;expect(Date.parse(updated.endsAt)).toBeGreaterThan(Date.parse(original.endsAt));expect(count).toBe(3);
 refunded=true;await repo.confirmPayPal(clientId,renew.order.id,provider);
 expect((await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data.annualService.endsAt).toBe(original.endsAt);
 await repo.confirmPayPal(clientId,second.order.id,provider);
 const partial=(await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data.annualService;expect(partial.fullyPaid).toBe(false);expect(partial.endsAt).toBe(original.endsAt);
 await expect(repo.prepareRenewal(clientId,id,'unpaid-renew-'+stamp)).rejects.toThrow('PAYMENT_INSTALLMENT_PENDING');

});

test('real Core publisher activates a confirmed Premium Pro without ADMIN and leaves unpaid drafts private',async()=>{
 const {createNewAddressPublication,newPublicAddress}=await import('../new-address-publication'),{createRequestRepository}=await import('../request-repository'),{createPaymentRepository}=await import('../payment-repository'),{createHmac}=await import('node:crypto');
 const stamp=crypto.randomUUID(),owner=crypto.randomUUID();await sql.unsafe("INSERT INTO ad507.users(id,email) VALUES($1::uuid,$2)",[owner,'real-pro-'+stamp+'@example.test']);await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1::uuid,'CLIENT')",[owner]);
 const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const},png=await(await import('sharp')).default({create:{width:12,height:12,channels:3,background:'blue'}}).png().toBuffer();
 const requests=createRequestRepository(sql,{canonical:createNewAddressPublication(sql,{namespaceExclusive:true}),r2,fetch:async()=>new Response(null,{status:200}),paymentEnvironment:'test',paidWorkflow:true});
 const request=await requests.submit(owner,'real-pro-'+stamp,{type:'BUSINESS',plan:'BUSINESS_PREMIUM_PRO',name:'Real Pro '+stamp,reference:'Synthetic only',latitude:8.49,longitude:-80.49},[{role:'logo',mime:'image/png',bytes:png}]);
 // Reserve a synthetic code inside the isolated fixture; the actual publication
 // adapter and payment/activation transactions below are not mocked.
 const code='AD507-N'+String(80000000+Math.floor(Math.random()*10000000));await sql.unsafe('UPDATE ad507.addresses SET code=$2 WHERE id=$1::uuid',[request.id,code]);
 expect(await newPublicAddress(sql,code,origin)).toBeNull();await expect(requests.activatePaid(request.id)).rejects.toThrow('PAYMENT_CONFIRMATION_REQUIRED');
 const config={environment:'test' as const,merchantId:'real-pro',domain:origin,ipnUrl:origin+'/ipn',secret:Buffer.from('real-pro-fixture.secret').toString('base64')},payments=createPaymentRepository(sql,config,{commercialEnabled:true,onVerifiedPayment:id=>requests.activatePaid(id)});
 const intent=await payments.prepare(owner,request.id,'real-pro-payment-'+stamp);expect(intent.order.amount_cents).toBe(2499);await payments.registerProviderOrder(intent.order.id,'real-pro-reference-'+stamp);
 const proof=new URLSearchParams({orderId:intent.order.provider_order_id,status:'E',domain:origin,hash:createHmac('sha256','real-pro-fixture').update(intent.order.provider_order_id+'E'+origin).digest('hex')});
 await payments.confirm(proof);await payments.confirm(proof);const active=await requests.read(owner,request.id) as any;expect(active.status).toBe('ACTIVE');expect(active.review).toBeNull();expect(active.extras.annualService.startsAt).toBeTruthy();expect((await newPublicAddress(sql,code,origin))?.plan?.code).toBe('BUSINESS_PREMIUM_PRO');
 const {handleNewPublicRoutes,renderNewPublicAddress}=await import('../new-address-publication');
 const publicAddress=(await newPublicAddress(sql,code,origin))!;
 const html=renderNewPublicAddress(publicAddress);
 expect(html.indexOf('id="btnSaveContact"')).toBeGreaterThan(html.indexOf('class="actions-triple-row"'));
 for(const host of ['https://direcciones507.com','https://direcciones.lat']){
  const response=await handleNewPublicRoutes(new Request(host+'/v1/addresses/'+code+'/contact.vcf'),{enabled:true,sql,r2:null});
  expect(response?.headers.get('content-type')).toBe('text/vcard; charset=utf-8');
  expect(response?.headers.get('content-disposition')).toBe('inline; filename="'+code+'.vcf"');
  const card=await response?.text();
  expect(card).toContain('BEGIN:VCARD\r\nVERSION:3.0\r\n');
  const fallback=await handleNewPublicRoutes(new Request(host+'/v1/addresses/'+code+'/contact.vcf?download=1'),{enabled:true,sql,r2:null});
  expect(fallback?.status).toBe(200);
  expect(fallback?.headers.get('content-disposition')).toBe('attachment; filename="'+code+'.vcf"');
  expect(await fallback?.text()).toBe(card);
  const androidHeaders={'user-agent':'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'};
  const android=await handleNewPublicRoutes(new Request(host+'/v1/addresses/'+code+'/contact.vcf',{headers:androidHeaders}),{enabled:true,sql,r2:null});
  expect(android?.status).toBe(200);
  expect(android?.headers.get('content-type')).toBe('text/x-vcard; charset=utf-8');
  expect(android?.headers.get('vary')).toBe('User-Agent');
  expect(android?.headers.get('content-disposition')).toBe('inline; filename="TOCA AQUI PARA GUARDAR - '+code+'.vcf"');
  const androidFallback=await handleNewPublicRoutes(new Request(host+'/v1/addresses/'+code+'/contact.vcf?download=1',{headers:androidHeaders}),{enabled:true,sql,r2:null});
  expect(androidFallback?.headers.get('content-disposition')).toBe('attachment; filename="TOCA AQUI PARA GUARDAR - '+code+'.vcf"');
  expect(await androidFallback?.text()).toBe(card);
  expect(await android?.text()).toBe(card);
  const ios=await handleNewPublicRoutes(new Request(host+'/v1/addresses/'+code+'/contact.vcf',{headers:{'user-agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1'}}),{enabled:true,sql,r2:null});
  expect(ios?.headers.get('content-type')).toBe('text/vcard; charset=utf-8');
  expect(await ios?.text()).toBe(card);
 }

});


test('Yappy signed terminal attempts retry atomically without changing purchase terms or request data',async()=>{
 const {createPaymentRepository}=await import('../payment-repository'),{createHmac}=await import('node:crypto');
 const config={environment:'test' as const,merchantId:'retry-fixture',domain:origin,ipnUrl:origin+'/ipn',secret:Buffer.from('retry-fixture.secret').toString('base64')};
 const repo=createPaymentRepository(sql,config,{commercialEnabled:true});
 const signed=(orderId:string,status:string)=>new URLSearchParams({orderId,status,domain:origin,hash:createHmac('sha256','retry-fixture').update(orderId+status+origin).digest('hex')});
 for(const status of ['R','X','C']){
  const rows=await sql.unsafe("INSERT INTO ad507.addresses(address_type,status,name,source,request_key_hash,request_data) VALUES('BUSINESS','DRAFT','Yappy retry isolated','USER_REQUEST',$1,$2::jsonb) RETURNING id",[crypto.randomUUID(),sql.json({plan:'BUSINESS_PREMIUM',workflow:'PAYMENT_PENDING',reference:'Keep all saved data'})]);
  const id=rows[0].id;await sql.unsafe('INSERT INTO ad507.address_ownership(address_id,user_id) VALUES($1::uuid,$2::uuid)',[id,clientId]);
  const first=await repo.prepare(clientId,id,'first-'+crypto.randomUUID(),'INSTALLMENTS');
  const before=(await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data;
  await expect(repo.prepare(clientId,id,'pending-'+crypto.randomUUID())).rejects.toThrow('PAYMENT_ALREADY_EXISTS');
  expect((await repo.read(clientId,first.order.id)).retryAllowed).toBe(false);
  await expect(repo.prepare(clientId,id,'wrong-mode-'+crypto.randomUUID(),'ANNUAL',first.order.id)).rejects.toThrow('PAYMENT_AMOUNT_CHANGED');
  expect((await repo.prepare(clientId,id,'resume-'+crypto.randomUUID(),'INSTALLMENTS',first.order.id)).order.id).toBe(first.order.id);
  await repo.registerProviderOrder(first.order.id,'retry-reference-'+crypto.randomUUID());
  const forged=signed(first.order.provider_order_id,status);forged.set('hash','0'.repeat(64));await expect(repo.confirm(forged)).rejects.toThrow('INVALID_PAYMENT_SIGNATURE');
  await repo.confirm(signed(first.order.provider_order_id,status));
  expect((await repo.read(clientId,first.order.id)).retryAllowed).toBe(true);
  await expect(repo.prepare(adminId,id,'wrong-owner-'+crypto.randomUUID())).rejects.toThrow('PAYMENT_NOT_FOUND');
  const attempts=await Promise.allSettled([repo.prepare(clientId,id,'retry-a-'+crypto.randomUUID()),repo.prepare(clientId,id,'retry-b-'+crypto.randomUUID())]);
  expect(attempts.filter(a=>a.status==='fulfilled')).toHaveLength(1);
  const next=(attempts.find(a=>a.status==='fulfilled') as PromiseFulfilledResult<any>).value;
  expect(next.order.id).toBe(first.order.id);expect(next.order.provider_order_id).not.toBe(first.order.provider_order_id);expect(next.order.amount_cents).toBe(1650);
  const claims=await Promise.allSettled([repo.claimProviderOrder(next.order.id),repo.claimProviderOrder(next.order.id)]);expect(claims.filter(a=>a.status==='fulfilled')).toHaveLength(1);
  await repo.completeProviderOrder(next.order.id,'new-reference-'+crypto.randomUUID());
  await expect(repo.confirm(signed(first.order.provider_order_id,'E'))).rejects.toThrow('PAYMENT_NOT_FOUND');
  expect((await repo.read(clientId,next.order.id)).status).toBe('PENDING');
  await repo.confirm(signed(next.order.provider_order_id,'E'));
  expect((await repo.read(clientId,next.order.id)).retryAllowed).toBe(false);
  await expect(repo.prepare(clientId,id,'paid-'+crypto.randomUUID())).rejects.toThrow('PAYMENT_ALREADY_EXISTS');
  expect((await sql.unsafe('SELECT request_data FROM ad507.addresses WHERE id=$1::uuid',[id]))[0].request_data).toEqual(before);
  expect((await sql.unsafe('SELECT quote FROM ad507.commercial_payment_terms WHERE order_id=$1::uuid',[next.order.id]))[0].quote.mode).toBe('INSTALLMENTS');
  expect((await sql.unsafe("SELECT before_json FROM ad507.audit_log WHERE entity_id=$1 AND action='YAPPY_PAYMENT_RETRY_PREPARED'",[next.order.id]))[0].before_json.providerOrderId).toBe(first.order.provider_order_id);
 }
});


test('ADMIN-owned paid products publish without orders; clients cannot claim the exemption',async()=>{
 const {createRequestRepository}=await import('../request-repository'),{createNewAddressPublication,newPublicAddress}=await import('../new-address-publication'),{adminBillingExempt,handleAdminBillingGuard}=await import('../admin-billing-policy');
 const stamp=crypto.randomUUID(),r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'test',secretAccessKey:'test',configurationVerified:true as const};
 const png=await(await import('sharp')).default({create:{width:12,height:12,channels:3,background:'blue'}}).png().toBuffer();
 const repo=createRequestRepository(sql,{canonical:createNewAddressPublication(sql,{namespaceExclusive:true,fetch:async()=>Response.json({ok:true,codes:[{codigo:'AD507-HISTORICALFIXTURE'}]})}),r2,fetch:async()=>new Response(null,{status:200}),paymentEnvironment:'test',paidWorkflow:true});
 let originalResidentialQr:Uint8Array|undefined;
 const before=(await sql.unsafe('SELECT count(*)::int AS n FROM ad507.orders'))[0].n;
 for(const plan of ['BUSINESS_PREMIUM','BUSINESS_PREMIUM_PRO','RESIDENTIAL']){
  const request=await repo.createAdmin(adminId,'admin-exempt-'+plan+'-'+stamp,{type:plan==='RESIDENTIAL'?'RESIDENTIAL':'BUSINESS',plan,name:'Courtesy '+plan+' '+stamp,reference:'Synthetic only',latitude:8.49,longitude:-80.49},plan==='RESIDENTIAL'?[]:[{role:'logo',mime:'image/png',bytes:png}]);
  expect(request.status).toBe('PENDING_REVIEW');expect(request.workflow).toBeUndefined();
  const detail=await repo.read(adminId,request.id);expect(detail.billingExempt).toBe(true);expect(detail.canPublish).toBe(true);
  expect([Number(detail.latitude),Number(detail.longitude)]).toEqual([8.49,-80.49]);
  const active=await repo.publish(adminId,request.id);expect(active.status).toBe('ACTIVE');expect((await repo.publish(adminId,request.id)).code).toBe(active.code);
  const after=await repo.read(adminId,request.id);expect(after.extras.annualService.mode).toBe('ADMIN_EXEMPT');expect(after.extras.annualService.orderId).toBeUndefined();expect(after.canEdit).toBe(true);
  if(plan==='RESIDENTIAL'){
   expect(after.publicUrl).toBeNull();expect(await newPublicAddress(sql,active.code,origin)).toBeNull();
   await expect(repo.read(clientId,request.id)).rejects.toThrow();
   const {handleRequestRoutes}=await import('../request-routes');
   const path=origin+'/v1/user/requests/'+request.id+'/residential';
   const privateRead=(user:any,suffix='')=>handleRequestRoutes(new Request(path+suffix),{enabled:true,sql,repository:repo,r2:null,auth:{currentUser:async()=>user}});
   const qr=await privateRead({id:adminId,roles:['ADMIN']},'/qr.png');
   expect(qr?.status).toBe(200);originalResidentialQr=new Uint8Array(await qr!.arrayBuffer());
   await sql.unsafe("UPDATE ad507.addresses SET request_data=jsonb_set(request_data,'{annualService,endsAt}',to_jsonb($2::text)) WHERE id=$1",[request.id,'2020-01-01T00:00:00.000Z']);
   const expired=await repo.read(adminId,request.id);expect(expired.commercialService?.expired).toBe(true);expect(expired.publicUrl).toBeNull();
   expect(await newPublicAddress(sql,active.code,origin)).toBeNull();
   expect((await privateRead(null))?.status).toBe(401);
   expect((await privateRead({id:clientId,roles:['CLIENT']}))?.status).toBe(404);
   expect((await privateRead({id:adminId,roles:['ADMIN']}))?.status).toBe(410);

  }
 }
 expect((await sql.unsafe('SELECT count(*)::int AS n FROM ad507.orders'))[0].n).toBe(before);
 const [home]=await sql.unsafe("SELECT id::text,code FROM ad507.addresses WHERE name=$1",['Courtesy RESIDENTIAL '+stamp]);
 await repo.transfer(adminId,home.id,adminId,clientId);
 const {handleRequestRoutes}=await import('../request-routes');
 const {createPaymentRepository}=await import('../payment-repository');
 const {createHmac}=await import('node:crypto');
 const payment=createPaymentRepository(sql,{environment:'test',merchantId:'residential',domain:origin,ipnUrl:origin+'/ipn',secret:Buffer.from('residential-fixture.secret').toString('base64')},{commercialEnabled:true});
 const {order}=await payment.prepareRenewal(clientId,home.id,'residential-renewal-'+stamp);
 expect(order.amount_cents).toBe(1499);
 await payment.registerProviderOrder(order.id,'residential-'+stamp);
 const proof=new URLSearchParams({orderId:order.provider_order_id,status:'E',domain:origin,hash:createHmac('sha256','residential-fixture').update(order.provider_order_id+'E'+origin).digest('hex')});
 await payment.confirm(proof);const activeHome=await repo.read(clientId,home.id);
 await payment.confirm(proof);expect((await repo.read(clientId,home.id)).extras.annualService).toEqual(activeHome.extras.annualService);
 expect(activeHome.code).toBe(home.code);expect(activeHome.publicUrl).toBeNull();expect(activeHome.commercialService?.expired).toBe(false);
 const privateQr=await handleRequestRoutes(new Request(origin+'/v1/user/requests/'+home.id+'/residential/qr.png'),{enabled:true,sql,repository:repo,r2:null,auth:{currentUser:async()=>({id:clientId,roles:['CLIENT']})} as any});
 expect(privateQr?.status).toBe(200);expect(privateQr?.headers.get('content-type')).toBe('image/png');expect(new Uint8Array(await privateQr!.arrayBuffer())).toEqual(originalResidentialQr);

 expect(await adminBillingExempt(sql,clientId)).toBe(false);
 const client=await repo.submit(clientId,'normal-billing-'+stamp,{type:'BUSINESS',plan:'BUSINESS_PREMIUM',name:'Client '+stamp,reference:'Synthetic',latitude:8,longitude:-80},[{role:'logo',mime:'image/png',bytes:png}]);
 expect(client.workflow).toBe('PAYMENT_PENDING');expect((await repo.read(clientId,client.id)).billingExempt).toBe(false);
 await expect(repo.publish(adminId,client.id)).rejects.toThrow('AUTOMATIC_PAID_ACTIVATION_REQUIRED');
 const target=new Request('https://direcciones.lat/v1/user/requests/'+client.id+'/payment',{method:'POST'});
 expect((await handleAdminBillingGuard(target,sql,{currentUser:async()=>({id:adminId,roles:['ADMIN']})}))?.status).toBe(409);
 expect(await handleAdminBillingGuard(target,sql,{currentUser:async()=>({id:clientId,roles:['ADMIN']})})).toBeNull();
});

test('courtesy Temporal has separate ADMIN authorization, preserves expiry and never records a payment',async()=>{
 const {createTemporaryEventRepository}=await import('../temporary-event-repository'),{applyAdminBillingExemption}=await import('../scripts/apply-admin-billing-exemption');
 await sql.unsafe(readFileSync(new URL('../schema-proposals/temporary-events.sql',import.meta.url),'utf8'));await applyAdminBillingExemption(sql);await applyAdminBillingExemption(sql);
 const repo=createTemporaryEventRepository(sql),input={title:'Courtesy isolated '+crypto.randomUUID(),description:'Synthetic',responsibleName:'Private admin',responsibleEmail:'private@example.test',responsiblePhone:'60000000',countryCode:'PA',province:'Veraguas',district:'Santiago',corregimiento:'Santiago',reference:'Synthetic only',latitude:8.1,longitude:-80.9,startsOn:'2030-01-01',endsOn:'2030-01-02',timezone:'America/Panama',hours:'10–12',publicContactConsent:false,publicContactName:'',publicContactPhone:''};
 const event=await repo.createDraft(adminId,input);await expect(repo.publishAdmin(clientId,event.id)).rejects.toThrow('FORBIDDEN');
 await expect(repo.publishAdmin(adminId,event.id)).rejects.toThrow('PRIMARY_PHOTO_REQUIRED');
 await repo.savePhoto(adminId,event.id,1,'temporary-events/isolated/1.webp',100);
 expect((await repo.publishAdmin(adminId,event.id)).status).toBe('ACTIVE');expect((await repo.publishAdmin(adminId,event.id)).status).toBe('ACTIVE');
 const stored=await repo.getOwned(adminId,event.id);expect([Number(stored.latitude),Number(stored.longitude)]).toEqual([input.latitude,input.longitude]);expect(stored.payment_order_id).toBeNull();expect(stored.payment_confirmed_at).toBeNull();expect(stored.admin_published_by).toBe(adminId);
 expect((await sql.unsafe('SELECT count(*)::int AS n FROM ad507.temporary_event_orders WHERE event_id=$1',[event.id]))[0].n).toBe(0);
 const publicEvent=await repo.getPublic(event.slug,new Date('2030-01-01T16:00:00Z'));expect(publicEvent?.status).toBe('ACTIVE');expect(JSON.stringify(publicEvent)).not.toContain('private@example.test');
 expect((await repo.getPublic(event.slug,new Date('2030-01-04T06:00:00Z')))?.status).toBe('EXPIRED');
 await repo.updateDraft(adminId,event.id,{...input,title:input.title+' edited'});await expect(repo.updateDraft(adminId,event.id,{...input,endsOn:'2030-01-03'})).rejects.toThrow('EVENT_NOT_EDITABLE');
 const extension={startsOn:'2030-01-04',endsOn:'2030-01-06',previousStartsOn:'2030-01-01',previousEndsOn:'2030-01-02'};
 await expect(repo.rescheduleAdmin(clientId,event.id,extension)).rejects.toThrow('FORBIDDEN');
 await sql.unsafe("UPDATE ad507.temporary_events SET status='EXPIRED' WHERE id=$1",[event.id]);
 const clock=new Date('2030-01-04T07:00:00Z');
 expect(await repo.rescheduleAdmin(adminId,event.id,extension,clock)).toMatchObject({slug:event.slug,status:'ACTIVE'});
 expect(await repo.rescheduleAdmin(adminId,event.id,extension,clock)).toMatchObject({slug:event.slug,status:'ACTIVE'});
 expect((await repo.getPublic(event.slug,clock))?.endsOn).toBe('2030-01-06');
 expect((await repo.getPublic(event.slug,new Date('2030-01-08T05:00:00Z')))?.status).toBe('EXPIRED');
 expect((await sql.unsafe("SELECT id FROM ad507.audit_log WHERE action='ADMIN_TEMPORARY_RESCHEDULED' AND entity_id=$1",[event.id]))).toHaveLength(1);
 const ordinary=await repo.createDraft(clientId,{...input,title:'Ordinary '+crypto.randomUUID(),admin_published_by:clientId,admin_published_at:new Date().toISOString()});
 expect(await repo.getPublic(ordinary.slug)).toBeNull();await expect(repo.publishAdmin(clientId,ordinary.id)).rejects.toThrow('FORBIDDEN');
 const pending=await repo.createDraft(adminId,{...input,title:'Existing pending admin '+crypto.randomUUID()});await repo.savePhoto(adminId,pending.id,1,'temporary-events/isolated/old.webp',100);
 const oldOrder=(await sql.unsafe("INSERT INTO ad507.temporary_event_orders(event_id,provider_order_id,environment) VALUES($1,$2,'test') RETURNING id",[pending.id,'OLD'+crypto.randomUUID().replaceAll('-','').slice(0,10)]))[0];
 await sql.unsafe("UPDATE ad507.temporary_events SET status='AWAITING_PAYMENT',payment_order_id=$2 WHERE id=$1",[pending.id,oldOrder.id]);
 await repo.publishAdmin(adminId,pending.id);const recovered=await repo.getOwned(adminId,pending.id);expect(recovered.status).toBe('ACTIVE');expect(recovered.payment_confirmed_at).toBeNull();expect(recovered.payment_order_id).toBe(oldOrder.id);
 expect((await sql.unsafe('SELECT count(*)::int AS n FROM ad507.temporary_event_orders WHERE event_id=$1',[pending.id]))[0].n).toBe(1);
 const {renderTemporaryEventDraftForm,temporaryEventDraftClientScript}=await import('../temporary-event-form');const form=renderTemporaryEventDraftForm('/v1/user/temporary-events',true,true);
 expect(form).toContain('id="event-publish"');expect(form).not.toContain('<btn-yappy');expect(form).not.toContain('Celular Yappy');expect(form).not.toContain('US$12.99');expect(()=>new Function(temporaryEventDraftClientScript)).not.toThrow();
});

test('business content is owned, publishes only active offers and revokes replaced media', async () => {
  const { handleBusinessContent, publicBusinessContent } = await import('../business-content');
  const { createRequestRepository } = await import('../request-repository');
  const { createNewAddressPublication, handleNewPublicRoutes, newPublicAddress, renderNewPublicAddress } = await import('../new-address-publication');
  const sharp = (await import('sharp')).default;
  const objects = new Map<string, { body: Uint8Array; mime: string }>();
  const r2 = { accountId: 'a'.repeat(32), bucket: 'direcciones507-media', accessKeyId: 'test', secretAccessKey: 'test', configurationVerified: true as const };
  const http = (async (url: string, init: RequestInit) => {
    if (url.includes('action=list')) return Response.json({ ok: true, codes: [{ codigo: 'AD507-0038' }] });
    if (init.method === 'PUT') objects.set(url, { body: new Uint8Array(init.body as Buffer), mime: new Headers(init.headers).get('content-type')! });
    if (init.method === 'DELETE') objects.delete(url);
    if (init.method === 'GET') {
      const object = objects.get(url);
      return object ? new Response(Buffer.from(object.body), { headers: { 'content-type': object.mime } }) : new Response(null, { status: 404 });
    }
    return new Response(null, { status: 200 });
  }) as typeof fetch;
  const repo = createRequestRepository(sql, { r2, fetch: http, canonical: createNewAddressPublication(sql, { namespaceExclusive: true, fetch: http }) });
  const bytes = await sharp({ create: { width: 16, height: 16, channels: 3, background: 'green' } }).png().toBuffer();
  const created = await repo.createAdmin(adminId, 'business-content-regression', {
    type: 'BUSINESS', plan: 'BUSINESS_FREE', name: 'Contenido comercial', reference: 'Cerca del parque', latitude: 8.1, longitude: -80.9,
  }, [{ role: 'logo', mime: 'image/png', bytes }]);
  await repo.review(adminId, created.id, 'APPROVED');
  const { code } = await repo.publish(adminId, created.id);
  const path = '/v1/user/business-content/' + created.id;
  const send = (route: string, init?: RequestInit, user = adminId) => handleBusinessContent(new Request(origin + route, init), {
    sql, enabled: true, r2, fetch: http, auth: { currentUser: async () => ({ id: user, roles: ['ADMIN'] } as any) },
  });
  let revision = '';
  const save = async (fields: Record<string, string>, file?: File) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ revision, ...fields })) form.set(key, value);
    if (file) form.set('file', file);
    const response = (await send(path, { method: 'POST', headers: { origin }, body: form }))!;
    const value = await response.json();
    if (response.ok) revision = value.content.revision;
    return { response, value };
  };
  const image = new File([new Uint8Array(bytes)], 'offer.png', { type: 'image/png' });
  expect((await send(path, undefined, clientId))?.status).toBe(404);
  expect((await send(path, { method: 'POST', headers: { origin: 'https://other.example' } }))?.status).toBe(403);
  expect((await save({ action: 'menu', kind: 'menu', link: 'javascript:alert(1)' })).response.status).toBe(400);
  expect((await save({ action: 'menu', kind: 'menu' }, new File(['not a PDF'], 'menu.pdf', { type: 'application/pdf' }))).response.status).toBe(400);
  const pdf = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n';
  const document = pdf + 'xref\n0 2\n0000000000 65535 f \n0000000009 00000 n \ntrailer\n<< /Size 2 /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF\n';
  const uploaded = await save({ action: 'menu', kind: 'catalog', mode: 'pdf' },
    new File([document], 'catálogo.pdf', { type: 'application/octet-stream' }));
  expect(uploaded.response.status).toBe(200);
  const pdfUrl = publicBusinessContent({ businessContent: uploaded.value.content }, code!)!.menu!.url;
  const pdfResponse = await send(pdfUrl);
  expect(pdfResponse?.headers.get('content-type')).toBe('application/pdf');
  expect(await pdfResponse?.text()).toBe(document);
  const publicPage = async () => (await handleNewPublicRoutes(new Request(origin + '/' + code + '/'),
    { enabled: true, sql, r2 }))!;
  const pdfPage = await publicPage();
  expect(pdfPage.headers.get('cache-control')).toBe('no-store');
  expect(await pdfPage.text()).toContain('href="' + pdfUrl + '"');
  expect((await save({ action: 'menu', kind: 'catalog', mode: 'pdf' })).response.status).toBe(200);
  const imageUpload = await save({ action: 'menu', kind: 'menu', mode: 'image' }, image);
  expect(imageUpload.response.status).toBe(200);
  const imageUrl = publicBusinessContent({ businessContent: imageUpload.value.content }, code!)!.menu!.url;
  expect((await send(imageUrl))?.headers.get('content-type')).toBe('image/webp');
  expect(await (await publicPage()).text()).toContain('href="' + imageUrl + '" target="_blank" rel="noopener noreferrer" data-business-image>Menú');
  expect((await save({ action: 'menu', kind: 'catalog', mode: 'link', link: 'https://example.com/a' })).response.status).toBe(200);
  expect((await send(pdfUrl))?.status).toBe(404);
  expect((await send(imageUrl))?.status).toBe(404);
  expect(await (await publicPage()).text()).toContain('href="https://example.com/a"');
  expect((await save({ action: 'menu', kind: 'none', revision: '' })).response.status).toBe(409);
  const fields = { action: 'offer', title: '<Oferta>', description: 'Disponible hoy', active: 'true' };
  const expired = await save({ ...fields, expires: '2000-01-01' }, image);
  expect(publicBusinessContent({ businessContent: expired.value.content }, code!)?.offers).toEqual([]);
  const live = await save({ ...fields, id: expired.value.content.offers[0].id }, image);
  const offer = live.value.content.offers[0];
  const pub = (await newPublicAddress(sql, code!, origin))!;
  expect(pub.businessContent?.menu?.kind).toBe('catalog');
  expect(renderNewPublicAddress(pub)).toContain('&lt;Oferta&gt;');
  const mediaUrl = pub.businessContent!.offers[0].image;
  expect((await send(mediaUrl))?.headers.get('content-type')).toBe('image/webp');
  expect((await save({ ...fields, id: offer.id, active: 'false' })).response.status).toBe(200);
  expect((await send(mediaUrl))?.status).toBe(404);
  expect((await save({ action: 'delete', id: offer.id })).response.status).toBe(200);
  expect([...objects.keys()].some(key => key.includes('/business-content/'))).toBe(false);
  expect((await save({ action: 'menu', kind: 'none' })).response.status).toBe(200);
  const final = (await newPublicAddress(sql, code!, origin))!;
  expect(renderNewPublicAddress(final)).not.toContain('business-content-actions');
});


test('Premium Pro USD in eight markets: verified Yappy, Pagadito retry, publication and canonical QR URL',async()=>{
 const {createRequestRepository}=await import('../request-repository');
 const {createNewAddressPublication,handleNewPublicRoutes}=await import('../new-address-publication');
 const {createPaymentRepository}=await import('../payment-repository');
 const {createPagaditoCommercialSettlement}=await import('../pagadito-commercial-settlement');
 const {createPagaditoProductionOrderLedger}=await import('../pagadito-production-order-ledger');
 const {executePagaditoProductionPayment}=await import('../pagadito-production-payment');
 const {PagaditoApiError,createPagaditoRestClient}=await import('../pagadito-rest-client');
 const {INITIAL_COUNTRIES}=await import('../country-configuration');
 const {createHmac}=await import('node:crypto');
 const run=crypto.randomUUID(),owner=crypto.randomUUID();
 await sql.unsafe('INSERT INTO ad507.users(id,email) VALUES($1,$2)',[owner,'pro-'+run+'@example.test']);
 await sql.unsafe("INSERT INTO ad507.user_roles(user_id,role) VALUES($1,'CLIENT')",[owner]);
 const http=(async(url:any)=>String(url).includes('action=list')?Response.json({ok:true,codes:[{codigo:'AD507-0038'}]}):new Response(null,{status:200})) as typeof fetch;
 const r2={accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'fixture',secretAccessKey:'fixture',configurationVerified:true as const};
 const requests=createRequestRepository(sql,{canonical:createNewAddressPublication(sql,{namespaceExclusive:true,fetch:http}),r2,fetch:http,paymentEnvironment:'production',paidWorkflow:true});
 const activate=(id:string)=>requests.activatePaid(id);
 const config={environment:'production' as const,merchantId:'fixture',domain:'https://direcciones.lat',ipnUrl:'https://direcciones.lat/v1/payments/yappy/ipn',secret:Buffer.from('premium-fixture.key').toString('base64')};
 const yappy=createPaymentRepository(sql,config,{commercialEnabled:true,onVerifiedPayment:activate});
 const settle=createPagaditoCommercialSettlement(sql,activate);
 const png=await(await import('sharp')).default({create:{width:12,height:12,channels:3,background:'blue'}}).png().toBuffer();
 for(const [index,countryCode] of INITIAL_COUNTRIES.entries()){
  const slug='pro-'+countryCode.toLowerCase()+'-'+run;
  const mode=index%2?'INSTALLMENTS':'ANNUAL',amount=mode==='ANNUAL'?2499:1500;
  const request=await requests.submit(owner,slug,{type:'BUSINESS',plan:'BUSINESS_PREMIUM_PRO',countryCode,name:'Pro '+slug,namedCode:slug,reference:'Synthetic',latitude:8.13,longitude:-80.13},[{role:'logo',mime:'image/png',bytes:png}]);
  expect(request.workflow).toBe('PAYMENT_PENDING');
  const {order}=await yappy.prepare(owner,request.id,slug,mode);
  expect(order.amount_cents).toBe(amount);
  await yappy.registerProviderOrder(order.id,'fixture-'+slug);
  const proof=(status:string)=>new URLSearchParams({orderId:order.provider_order_id,status,domain:config.domain,hash:createHmac('sha256','premium-fixture').update(order.provider_order_id+status+config.domain).digest('hex')});
  if(index%2){
   const card=createPagaditoProductionOrderLedger(sql,{userId:owner,addressId:request.id,key:slug+'-card',mode,expectedAmountCents:amount},settle.confirm);
   await expect(card.reserve()).rejects.toThrow('PAYMENT_ALREADY_EXISTS');
   await yappy.confirm(proof('C'));
   if(index===1){
    const rejectedClient=createPagaditoRestClient({environment:'production',uid:'fixture',wsk:'fixture'},
      (async()=>Response.json({response_code:'PG400-02'},{status:400})) as typeof fetch);
    const invalid=await executePagaditoProductionPayment(rejectedClient,card,{} as any,{deviceFingerprintID:'fixture',customerIp:'192.0.2.1'});
    expect(invalid.status).toBe('REJECTED');
    const [stored]=await sql.unsafe('SELECT status,provider_reference,confirmed_at FROM ad507.orders WHERE id=$1',[order.id]);
    expect(stored.status).toBe('FAILED');
    expect(stored.provider_reference).toBe('PAGADITO:REJECTED:PG400-02');
    expect(stored.confirmed_at).toBeNull();
   }
   const declined=await executePagaditoProductionPayment({environment:'production',createCustomer:async()=>{throw new PagaditoApiError(402,'PG402-02');}} as any,card,{} as any,{deviceFingerprintID:'fixture',customerIp:'192.0.2.1'});
   expect(declined.status).toBe('REJECTED');
   const retry=await card.reserve();
   expect(retry.id).toBe(order.id);
   await settle.confirm({merchantTransactionId:retry.merchantTransactionId!,approved:true,environment:'production',authorization:'fixture-card',amountCents:amount,currency:'USD'});
  }else await yappy.confirm(proof('E'));
  const detail=await requests.read(owner,request.id);
  expect(detail.status).toBe('ACTIVE');
  expect(detail.publicUrl).toBe('https://direcciones.lat/'+slug+'/');
  const publicPage=await handleNewPublicRoutes(new Request(detail.publicUrl!),{enabled:true,sql,r2:null});
  expect(publicPage?.status).toBe(200);
  const html=await publicPage!.text();
  expect(html).toContain(detail.publicUrl!);
  expect(html).toContain('btnQR');
  expect(await sql.unsafe('SELECT id FROM ad507.orders WHERE address_id=$1',[request.id])).toHaveLength(1);
  if(mode==='INSTALLMENTS'){
   const second=createPagaditoProductionOrderLedger(sql,{userId:owner,addressId:request.id,key:slug+'-second',mode:'SECOND_INSTALLMENT',expectedAmountCents:1500},settle.confirm);
   const installment=await second.reserve();
   expect(installment.amountCents).toBe(1500);
   await settle.confirm({merchantTransactionId:installment.merchantTransactionId!,approved:true,environment:'production',authorization:'fixture-second',amountCents:1500,currency:'USD'});
   const renewed=await requests.read(owner,request.id);
   expect(renewed.extras.annualService.fullyPaid).toBe(true);
   expect(renewed.publicUrl).toBe(detail.publicUrl);
  }
 }
},45000);
