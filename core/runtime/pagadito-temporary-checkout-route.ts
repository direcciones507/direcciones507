import type { Sql } from 'postgres';
import { isIP } from 'node:net';
import { createConfiguredPagaditoClient } from './pagadito-configuration';
import { pagaditoDeviceFingerprintScript } from './pagadito-device-fingerprint';
import { executePagaditoProductionPayment } from './pagadito-production-payment';
import { createTemporaryPagaditoLedger } from './pagadito-temporary-event-ledger';
import { readRequestBody } from './request-body';
import { dbDate } from './temporary-event-repository';
import { eventIsExpired, temporaryEventQuote } from './temporary-event-lifecycle';

const origin = 'https://direcciones.lat';
const path = /^\/panel\/pagadito\/temporal\/([a-f0-9-]{36})$/;
type Env = Record<string, string | undefined>;

export async function handlePagaditoTemporaryCheckout(req: Request, ctx: {
  sql: Sql;
  env: Env;
  auth: { currentUser(req: Request): Promise<{ id: string; email?: string; roles: unknown[] } | null> };
}): Promise<Response | null> {
  const url = new URL(req.url);
  const match = path.exec(url.pathname);
  if (!match) return null;
  const headers = {'cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex','x-content-type-options':'nosniff'};
  const reply = (status: number, error: string) => Response.json({error}, {status, headers});
  const env = ctx.env;

  if (url.hostname !== 'direcciones.lat' || env.AD507_PAGADITO_TEMPORARY_PILOT_ENABLED !== 'true' ||
      env.AD507_TEMPORARY_EVENTS_ENABLED !== 'true' || env.AD507_PAGADITO_ENVIRONMENT !== 'production' ||
      !env.AD507_PAGADITO_PILOT_EMAIL?.trim() || match[1] !== env.AD507_PAGADITO_PILOT_EVENT_ID)
    return reply(404,'CHECKOUT_NOT_AVAILABLE');

  try {
    const client = createConfiguredPagaditoClient(env);
    if (!client || client.environment !== 'production') return reply(404,'CHECKOUT_NOT_AVAILABLE');
    const user = await ctx.auth.currentUser(req);
    if (!user || user.email?.toLowerCase() !== env.AD507_PAGADITO_PILOT_EMAIL.trim().toLowerCase() ||
        !user.roles.some(role => role === 'CLIENT' || role === 'ADMIN'))
      return reply(403,'ACCESS_REQUIRED');

    if (req.method !== 'GET' && req.method !== 'POST') return reply(405,'METHOD_NOT_ALLOWED');
    if (req.method === 'POST' && (req.headers.get('origin') !== origin ||
        req.headers.get('content-type')?.split(';')[0] !== 'application/json'))
      return reply(403,'ORIGIN_DENIED');

    const event = (await ctx.sql.unsafe(
      'SELECT starts_on,ends_on,event_timezone,status,country_code FROM ad507.temporary_events WHERE id=$1::uuid AND owner_user_id=$2::uuid',
      [match[1], user.id],
    ))[0];
    if (!event || event.country_code !== 'PA') return reply(404,'EVENT_NOT_FOUND');
    if (event.status !== 'DRAFT' || eventIsExpired(dbDate(event.ends_on),event.event_timezone,new Date()))
      return reply(409,'EVENT_NOT_PAYABLE');

    const amount = temporaryEventQuote(dbDate(event.starts_on),dbDate(event.ends_on)).amountCents;
    if (req.method === 'GET') {
      const nonce = crypto.randomUUID().replaceAll('-','');
      return new Response(renderCheckout(amount,nonce), {headers:{
        ...headers, 'content-type':'text/html; charset=utf-8',
        'content-security-policy':"default-src 'none'; script-src 'nonce-"+nonce+"' https://h.online-metrix.net; img-src https://h.online-metrix.net; connect-src 'self' https://h.online-metrix.net; frame-ancestors 'none'; frame-src about:; base-uri 'none'; form-action 'none'; object-src 'none'",
      }});
    }

    const ip = req.headers.get('x-real-ip') ?? '';
    if (!isIP(ip)) return reply(400,'CLIENT_IP_UNAVAILABLE');
    let value;
    try { value = JSON.parse((await readRequestBody(req,8192)).toString('utf8')); }
    catch { return reply(400,'INVALID_PAYMENT_REQUEST'); }
    const parsed = parseCheckout(value,amount);
    if (!parsed) return reply(400,'INVALID_PAYMENT_REQUEST');
    const ledger = createTemporaryPagaditoLedger(ctx.sql,user.id,match[1],amount);
    return Response.json(await executePagaditoProductionPayment(
      client,ledger,parsed.card,{deviceFingerprintID:parsed.deviceFingerprintID,customerIp:ip},
    ),{headers});
  } catch {
    return reply(503,'PAYMENT_UNAVAILABLE');
  }
}

function parseCheckout(value: Record<string,unknown> | null, amount: number) {
  if (!value || value.consent !== true || value.amountCents !== amount ||
      typeof value.fingerprint !== 'string' || !/^\d{10,16}$/.test(value.fingerprint)) return null;
  const names = ['number','expirationDate','cvv','cardHolderName','firstName','lastName','email','city','state','zip','countryId','line1','phone'] as const;
  const fields = Object.fromEntries(names.map(name => [name,typeof value[name] === 'string' ? value[name].trim() : ''])) as Record<typeof names[number],string>;
  if (names.some(name => fields[name].length > 100 || (!fields[name] && name !== 'zip')) ||
      !/^\d{13,19}$/.test(fields.number) || !/^(0[1-9]|1[0-2])\/\d{4}$/.test(fields.expirationDate) ||
      !/^\d{3,4}$/.test(fields.cvv) || !/^\d{3}$/.test(fields.countryId)) return null;
  const {number,expirationDate,cvv,cardHolderName,firstName,lastName,email,...billingAddress} = fields;
  return {deviceFingerprintID:value.fingerprint,card:{number,expirationDate,cvv,cardHolderName,firstName,lastName,email,billingAddress}};
}

function renderCheckout(amount: number, nonce: string) {
  const profiler = '<script nonce="'+nonce+'">'+pagaditoDeviceFingerprintScript+`
    const session=String(cybs_dfprofiler('pagadito','LIVE'));
    const script=Array.from(document.scripts).find(item=>item.src.includes('h.online-metrix.net/fp/check.js')&&item.src.includes(session));
    script?.addEventListener('load',()=>parent.postMessage({pagaditoFingerprint:session},'https://direcciones.lat'));
    </script>`;
  const escapedProfiler = JSON.stringify(profiler).replaceAll('<','\\u003c');
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Pagar Dirección Temporal</title><main><h1>Pagar Dirección Temporal</h1><p>USD ${(amount/100).toFixed(2)}</p>
  <form><label>Número de tarjeta <input name="number" autocomplete="cc-number" inputmode="numeric" required></label>
  <label>Vencimiento MM/AAAA <input name="expirationDate" autocomplete="cc-exp" required></label>
  <label>CVV <input name="cvv" type="password" inputmode="numeric" required></label>
  <label>Nombre del titular <input name="cardHolderName" autocomplete="cc-name" required></label>
  <label>Nombre <input name="firstName" required></label><label>Apellido <input name="lastName" required></label>
  <label>Correo <input name="email" type="email" required></label><label>Ciudad <input name="city" required></label>
  <label>Provincia o estado <input name="state" required></label><label>Código postal <input name="zip"></label>
  <label>Código numérico del país <input name="countryId" value="591" required></label>
  <label>Dirección de facturación <input name="line1" required></label><label>Teléfono <input name="phone" type="tel" required></label>
  <p><label><input name="consent" type="checkbox" required>Autorizo el cargo indicado mediante Pagadito.</label></p>
  <button disabled>Pagar</button></form><p role="status" aria-live="polite"></p></main>
  <script nonce="${nonce}">
  const form=document.querySelector('form'),button=form.querySelector('button'),status=document.querySelector('[role=status]');
  let fingerprint='',busy=false;
  const frame=document.createElement('iframe');
  frame.sandbox='allow-scripts';frame.hidden=true;frame.title='Verificación de Pagadito';
  window.addEventListener('message',event=>{
    if(event.source!==frame.contentWindow||event.origin!=='null'||!/^\\d{10,16}$/.test(event.data?.pagaditoFingerprint??''))return;
    fingerprint=event.data.pagaditoFingerprint;if(!busy)button.disabled=false;
  });
  frame.srcdoc=${escapedProfiler};
  document.body.append(frame);
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(!fingerprint||busy)return;
    busy=true;button.disabled=true;status.textContent='Procesando…';
    try{
      const fields=Object.fromEntries(new FormData(form));form.reset();
      const response=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...fields,consent:fields.consent==='on',fingerprint,amountCents:${amount}})});
      const result=await response.json();
      status.textContent=result.status==='PAID'?'Pago confirmado.':result.status==='REJECTED'?'Pago rechazado.':'Verifica el estado de la orden antes de intentar otro pago.';
    }catch{status.textContent='El resultado está pendiente de verificación.';}
  });
  </script></html>`;
}
