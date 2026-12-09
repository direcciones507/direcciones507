import { expect, test } from 'bun:test';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sign } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { isPublicCertificateAddress, pagaditoCertificateUrl } from '../pagadito-webhook-certificate';
import { handlePagaditoWebhook } from '../pagadito-webhook-route';

const trustedUrl='https://api.pagadito.com/certificates/signing.pem';
const webhook='https://direcciones.lat/v1/payments/pagadito/webhook';

test('certificate routing only allows approved HTTPS hosts and public IPv4',()=>{
  expect(pagaditoCertificateUrl(trustedUrl)?.hostname).toBe('api.pagadito.com');
  for(const value of [
    'http://api.pagadito.com/cert','https://api.pagadito.com:444/cert',
    'https://api.pagadito.com.example.invalid/cert','https://127.0.0.1/cert',
    'https://api.pagadito.com@outside.example.invalid/cert','https://api.pagadito.com/cert#ignored',
    'https://sandbox-api.pagadito.com/cert',
  ]) expect(pagaditoCertificateUrl(value)).toBeNull();
  for(const value of ['127.0.0.1','10.0.0.1','100.64.0.1','169.254.169.254','172.31.0.1','192.168.1.1','198.18.0.1','::ffff:127.0.0.1','224.0.0.1'])
    expect(isPublicCertificateAddress(value)).toBe(false);
  expect(isPublicCertificateAddress('93.184.215.14')).toBe(true);
});

test('signed webhook verifies X509 and production WSK before reconciliation',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'pagadito-x509-'));
  try{
    const key=join(dir,'key.pem'),cert=join(dir,'cert.pem');
    const openssl=Bun.spawnSync(['openssl','req','-x509','-newkey','rsa:2048','-nodes',
      '-subj','/CN=pagadito-webhook-test','-days','1','-keyout',key,'-out',cert]);
    expect(openssl.exitCode).toBe(0);
    const wsk='synthetic-webhook-credential';
    const event={id:'event-1',event_type:'TRANSACTION.STATUS.CHANGE',
      resource:{ern:'order-1',status:'COMPLETED',reference:'auth-1',amount:{total:'12.99',currency:'USD'}}};
    const body=JSON.stringify(event);
    const signature=sign('RSA-SHA256',Buffer.from(['delivery-1','2026-12-09',event.id,crc32(Buffer.from(body)),wsk].join('|')),readFileSync(key)).toString('base64');
    const headers={
      'pagadito-notification-id':'delivery-1','pagadito-notification-timestamp':'2026-12-09',
      'pagadito-auth-algo':'sha256WithRSAEncryption','pagadito-cert-url':trustedUrl,'pagadito-signature':signature,
    };
    let downloads=0,settled=0;
    const load=async(url:string)=>{expect(url).toBe(trustedUrl);downloads++;return readFileSync(cert);};
    const settle=async()=>{settled++;};
    const run=(overrides:Record<string,string>={},payload=body,merchantWsk=wsk)=>
      handlePagaditoWebhook(new Request(webhook,{method:'POST',headers:{...headers,...overrides},body:payload}),{wsk:merchantWsk},settle,load);
    expect((await run({'pagadito-auth-algo':'sha1'}))?.status).toBe(403);
    expect((await run({'pagadito-cert-url':'https://bad.example.invalid/cert'}))?.status).toBe(403);
    expect(downloads).toBe(0);
    expect((await run({},body+' '))?.status).toBe(403);
    expect((await run({},body,'other-merchant-wsk'))?.status).toBe(403);
    expect(settled).toBe(0);
    expect((await run())?.status).toBe(204);
    expect(settled).toBe(1);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
