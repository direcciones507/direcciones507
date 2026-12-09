import { commercialQuote } from './commercial-policy';
import { isPayableClientRequest } from './paid-activation-policy';
import { createPaymentRepository } from './payment-repository';
import { createPagaditoProductionOrderLedger } from './pagadito-production-order-ledger';
import { createPagaditoCommercialSettlement } from './pagadito-commercial-settlement';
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
const commercialPath = /^\/panel\/pagadito\/comercial\/([a-f0-9-]{36})$/;
const path = /^\/panel\/pagadito\/temporal\/([a-f0-9-]{36})$/;
type Env = Record<string, string | undefined>;

export function pagaditoCommercialEnabled(env: Env) {
  return env.AD507_PAGADITO_ENABLED === 'true' && env.AD507_PAGADITO_ENVIRONMENT === 'production' &&
    env.AD507_PAGADITO_PRODUCTION_APPROVED === 'true' && env.AD507_PAGADITO_PRODUCTION_RELEASE_ENABLED === 'true' &&
    !!env.AD507_PAGADITO_PRODUCTION_UID?.trim() && !!env.AD507_PAGADITO_PRODUCTION_WSK?.trim();
}

export async function handlePagaditoTemporaryCheckout(req: Request, ctx: {
  sql: Sql;
  activate(addressId: string): Promise<unknown>;
  env: Env;
  auth: { currentUser(req: Request): Promise<{ id: string; email?: string; roles: unknown[] } | null> };
}): Promise<Response | null> {
  const url = new URL(req.url);
  const commercialMatch = commercialPath.exec(url.pathname);
  const match = commercialMatch ?? path.exec(url.pathname);
  if (!match) return null;
  const headers = {'cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex','x-content-type-options':'nosniff'};
  const reply = (status: number, error: string) => Response.json({error}, {status, headers});
  const env = ctx.env;

  if (url.hostname !== 'direcciones.lat' || !pagaditoCommercialEnabled(env) ||
      (!commercialMatch && env.AD507_TEMPORARY_EVENTS_ENABLED !== 'true'))
    return reply(404,'CHECKOUT_NOT_AVAILABLE');

  try {
    const client = createConfiguredPagaditoClient(env);
    if (!client || client.environment !== 'production') return reply(404,'CHECKOUT_NOT_AVAILABLE');
    const user = await ctx.auth.currentUser(req);
    if (!user || !user.roles.some(role => role === 'CLIENT' || role === 'ADMIN'))
      return reply(403,'ACCESS_REQUIRED');

    if (req.method !== 'GET' && req.method !== 'POST') return reply(405,'METHOD_NOT_ALLOWED');
    if (req.method === 'POST' && (req.headers.get('origin') !== origin ||
        req.headers.get('content-type')?.split(';')[0] !== 'application/json'))
      return reply(403,'ORIGIN_DENIED');

    const id = match[1];
    const mode = url.searchParams.get('mode') ?? 'ANNUAL';
    const advertising = mode === 'PLACE_AD_30' || mode === 'PLACE_AD_365';
    const commercial = createPaymentRepository(ctx.sql, {provider:'PAGADITO',environment:'production'}, {
      commercialEnabled:true, placeAdvertisingEnabled:true,
    });
    let amount: number;
    let images: string[] = [];
    if (commercialMatch) {
      if (mode === 'RECOVER' && req.method === 'POST') {
        const payment = (await ctx.sql.unsafe(`
          SELECT o.id,o.amount_cents,o.provider_reference
          FROM ad507.orders o JOIN ad507.addresses a ON a.id=o.address_id
          WHERE o.id=$1::uuid AND o.user_id=$2::uuid AND o.provider='PAGADITO'
            AND o.payment_environment='production' AND o.status='PAID' AND o.confirmed_at IS NOT NULL
            AND a.source='USER_REQUEST' AND a.request_data->'migration' IS NULL
        `,[id,user.id]))[0];
        if (!payment || !payment.provider_reference) return reply(404,'PAYMENT_NOT_FOUND');
        await createPagaditoCommercialSettlement(ctx.sql,ctx.activate).confirm({
          merchantTransactionId:payment.id, authorization:payment.provider_reference, amountCents:payment.amount_cents,
          currency:'USD', environment:'production', approved:true,
        });
        return Response.json({status:'PAID'},{headers});
      }
      if (mode === 'RENEWAL') amount = (await commercial.quoteRenewal(user.id,id)).amountCents;
      else if (mode === 'SECOND_INSTALLMENT') amount = (await commercial.quoteSecond(user.id,id)).amountCents;
      else if (advertising) {
        const quote = await commercial.quoteAdvertising(user.id,id,mode);
        amount = quote.amountCents;
        images = quote.images.map((item:{id:string})=>item.id).filter((item:string)=>/^[a-f0-9-]{36}$/.test(item));
        if (!images.length) return reply(409,'AD_PHOTO_REQUIRED');
      } else if (mode === 'ANNUAL' || mode === 'INSTALLMENTS') {
        const address = (await ctx.sql.unsafe(`
          SELECT a.* FROM ad507.addresses a JOIN ad507.address_ownership o ON o.address_id=a.id
          WHERE a.id=$1::uuid AND a.source='USER_REQUEST' AND o.user_id=$2::uuid AND o.ownership_role='OWNER'
        `,[id,user.id]))[0];
        if (!address || !isPayableClientRequest(address) || address.request_data?.plan !== 'BUSINESS_PREMIUM_PRO')
          return reply(404,'PAYMENT_NOT_FOUND');
        amount = commercialQuote(address.request_data.plan,mode).amountCents;
      } else return reply(400,'INVALID_PAYMENT_MODE');
    } else {
      const event = (await ctx.sql.unsafe(
        'SELECT starts_on,ends_on,event_timezone,status,country_code FROM ad507.temporary_events WHERE id=$1::uuid AND owner_user_id=$2::uuid',
        [match[1], user.id],
      ))[0];
      if (!event || event.country_code !== 'PA') return reply(404,'EVENT_NOT_FOUND');
      if (event.status !== 'DRAFT' || eventIsExpired(dbDate(event.ends_on),event.event_timezone,new Date()))
        return reply(409,'EVENT_NOT_PAYABLE');

      amount = temporaryEventQuote(dbDate(event.starts_on),dbDate(event.ends_on)).amountCents;
    }
    if (req.method === 'GET') {
      const nonce = crypto.randomUUID().replaceAll('-','');
      return new Response(renderCheckout(amount,nonce,commercialMatch ? 'Pagar con Pagadito' : 'Pagar Dirección Temporal',images), {headers:{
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
    const settlement = createPagaditoCommercialSettlement(ctx.sql,ctx.activate);
    const order = {userId:user.id,addressId:id,expectedAmountCents:amount,key:crypto.randomUUID()};
    const ledger = commercialMatch
      ? createPagaditoProductionOrderLedger(ctx.sql, advertising && (mode === 'PLACE_AD_30' || mode === 'PLACE_AD_365')
        ? {...order,mode,advertising:{title:String(value.title??''),text:String(value.text??''),mediaId:String(value.mediaId??''),link:String(value.link??'')}}
        : {...order,mode:mode as 'ANNUAL'|'INSTALLMENTS'|'SECOND_INSTALLMENT'|'RENEWAL'}, settlement.confirm)
      : createTemporaryPagaditoLedger(ctx.sql,user.id,id,amount);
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

function renderCheckout(amount: number, nonce: string, title: string, images: string[]) {
  const profiler = '<script nonce="'+nonce+'">'+pagaditoDeviceFingerprintScript+`
    const session=String(cybs_dfprofiler('pagadito','LIVE'));
    const script=Array.from(document.scripts).find(item=>item.src.includes('h.online-metrix.net/fp/check.js')&&item.src.includes(session));
    script?.addEventListener('load',()=>parent.postMessage({pagaditoFingerprint:session},'https://direcciones.lat'));
    </script>`;
  const escapedProfiler = JSON.stringify(profiler).replaceAll('<','\\u003c');
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title><main><h1>${title}</h1><p>USD ${(amount/100).toFixed(2)}</p>
  <form><label>Número de tarjeta <input name="number" autocomplete="cc-number" inputmode="numeric" required></label>
  <label>Vencimiento MM/AAAA <input name="expirationDate" autocomplete="cc-exp" required></label>
  <label>CVV <input name="cvv" type="password" inputmode="numeric" required></label>
  <label>Nombre del titular <input name="cardHolderName" autocomplete="cc-name" required></label>
  <label>Nombre <input name="firstName" required></label><label>Apellido <input name="lastName" required></label>
  <label>Correo <input name="email" type="email" required></label><label>Ciudad <input name="city" required></label>
  <label>Provincia o estado <input name="state" required></label><label>Código postal <input name="zip"></label>
  <label>Código numérico del país <input name="countryId" value="591" required></label>
  <label>Dirección de facturación <input name="line1" required></label><label>Teléfono <input name="phone" type="tel" required></label>
  ${images.length ? '<fieldset><legend>Publicidad</legend><label>Título <input name="title" maxlength="100" required></label><label>Texto <textarea name="text" maxlength="500" required></textarea></label><label>Enlace <input name="link" type="url" required></label><label>Imagen <select name="mediaId" required>'+images.map((id,index)=>'<option value="'+id+'">Imagen '+(index+1)+'</option>').join('')+'</select></label></fieldset>' : ''}
  <p><label><input name="consent" type="checkbox" required>Autorizo el cargo indicado mediante Pagadito.</label></p>
  <button disabled>Pagar</button></form><button id="recover" type="button" hidden>Verificar activación</button><p role="status" aria-live="polite"></p></main>
  <script nonce="${nonce}">
  const form=document.querySelector('form'),button=form.querySelector('button'),status=document.querySelector('[role=status]');
  let fingerprint='',busy=false,orderId='';
  const recovery=document.getElementById('recover');
  recovery.addEventListener('click',async()=>{
    recovery.disabled=true;
    try{
      const response=await fetch('/panel/pagadito/comercial/'+encodeURIComponent(orderId)+'?mode=RECOVER',{method:'POST',headers:{'Content-Type':'application/json'}});
      status.textContent=response.ok?'Pago confirmado.':'La activación sigue pendiente.';
      if(response.ok)recovery.hidden=true;
    }catch{status.textContent='No se pudo verificar la activación.';}
    finally{recovery.disabled=false;}
  });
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
      const response=await fetch(location.pathname+location.search,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...fields,consent:fields.consent==='on',fingerprint,amountCents:${amount}})});
      const result=await response.json();
      if(location.pathname.includes('/comercial/')&&result.status==='PENDING'&&typeof result.orderId==='string'){
        orderId=result.orderId;recovery.hidden=false;
      }
      status.textContent=result.status==='PAID'?'Pago confirmado.':result.status==='REJECTED'?'Pago rechazado.':'Verifica el estado de la orden antes de intentar otro pago.';
    }catch{status.textContent='El resultado está pendiente de verificación.';}
  });
  </script></html>`;
}
