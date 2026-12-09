import { Resolver } from 'node:dns/promises';
import { request } from 'node:https';
import { isIPv4 } from 'node:net';
import { checkServerIdentity } from 'node:tls';

const pagaditoCertificateHosts = new Set([
  'api.pagadito.com', 'dev.pagadito.com', 'www.pagadito.com', 'pagadito.com',
]);
const maxBytes = 16 * 1024;
const timeoutMs = 5000;
const maxActiveRequests = 4;
let activeRequests = 0;

export function pagaditoCertificateUrl(raw: string | null): URL | null {
  if (!raw || raw.length > 1024 || !/^https:\/\//i.test(raw) || /[\s\\]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || !pagaditoCertificateHosts.has(url.hostname) ||
        url.username || url.password || url.port || url.hash) return null;
    return url;
  } catch {
    return null;
  }
}

/** Restrict requests to globally routable IPv4; no IPv6 or mapped addresses. */
export function isPublicCertificateAddress(address: string): boolean {
  if (!isIPv4(address)) return false;
  const [a,b,c] = address.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

export async function downloadPagaditoCertificate(raw: string): Promise<Buffer> {
  const url = pagaditoCertificateUrl(raw);
  if (!url || activeRequests >= maxActiveRequests) throw Error('PAGADITO_CERTIFICATE_UNAVAILABLE');

  activeRequests++;
  try {
    const signal = AbortSignal.timeout(timeoutMs);
    const resolver = new Resolver({timeout:2000,tries:1});
    const cancel = () => resolver.cancel();
    signal.addEventListener('abort',cancel,{once:true});
    let addresses: string[];
    try { addresses = await resolver.resolve4(url.hostname); }
    finally { signal.removeEventListener('abort',cancel); }
    if (!addresses.length || addresses.some(address=>!isPublicCertificateAddress(address)))
      throw Error('PAGADITO_CERTIFICATE_ADDRESS_DENIED');
    signal.throwIfAborted();

    // Connect directly to the vetted address. Keep the original name for SNI,
    // certificate hostname verification and HTTP routing. No second DNS lookup.
    return await new Promise<Buffer>((resolve,reject)=>{
      const req = request({
        protocol:'https:',hostname:addresses[0],port:443,method:'GET',agent:false,
        path:url.pathname+url.search,servername:url.hostname,minVersion:'TLSv1.2',
        rejectUnauthorized:true,signal,headers:{host:url.hostname,'accept-encoding':'identity'},
        checkServerIdentity:(_hostname,certificate)=>checkServerIdentity(url.hostname,certificate),
      },res=>{
        const length = Number(res.headers['content-length']);
        if (res.statusCode !== 200 || (Number.isFinite(length) && length>maxBytes) ||
            (res.headers['content-encoding'] && res.headers['content-encoding']!=='identity')) {
          res.destroy();
          reject(Error('PAGADITO_CERTIFICATE_RESPONSE_DENIED'));
          return;
        }
        const chunks: Buffer[] = [];
        let received=0;
        res.on('data',(chunk:Buffer)=>{
          received+=chunk.length;
          if(received>maxBytes){res.destroy(Error('PAGADITO_CERTIFICATE_TOO_LARGE'));return;}
          chunks.push(chunk);
        });
        res.on('error',reject);
        res.on('aborted',()=>reject(Error('PAGADITO_CERTIFICATE_INTERRUPTED')));
        res.on('end',()=>resolve(Buffer.concat(chunks,received)));
      });
      req.on('error',reject);
      req.end();
    });
  } finally {
    activeRequests--;
  }
}
