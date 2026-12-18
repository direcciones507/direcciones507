import {assertCountryCommerce} from './country-configuration';
import {temporaryPaymentCountryAllowed} from './country-configuration';
import {pagaditoDeclined,pagaditoUnsent,pagaditoDeclineMessage} from './pagadito-decline';
import {pagaditoCertifiedBadge,pagaditoCertifiedBadgeResponse} from './pagadito-certified-badge';
import {pagaditoCardBrands,pagaditoOptionStyles} from './pagadito-card-branding';
import { commercialQuote } from './commercial-policy';
import { isPayableClientRequest } from './paid-activation-policy';
import { createPaymentRepository, verifiedYappyDecline } from './payment-repository';
import { createPagaditoProductionOrderLedger } from './pagadito-production-order-ledger';
import { createPagaditoCommercialSettlement } from './pagadito-commercial-settlement';
import type { Sql } from 'postgres';
import { isIP } from 'node:net';
import { createConfiguredPagaditoClient } from './pagadito-configuration';
import { pagaditoDeviceFingerprintScript } from './pagadito-device-fingerprint';
import { executePagaditoProductionPayment } from './pagadito-production-payment';
import { createTemporaryPagaditoLedger } from './pagadito-temporary-event-ledger';
import { readRequestBody } from './request-body';
import { temporaryYappyRetryAllowed } from './temporary-event-payment';
import { dbDate } from './temporary-event-repository';
import { eventIsExpired, temporaryEventQuote } from './temporary-event-lifecycle';

const checkoutHosts = new Set(['direcciones.lat','direcciones507.com','www.direcciones.lat','www.direcciones507.com']);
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
  const badge = pagaditoCertifiedBadgeResponse(req);
  if (badge) return badge;
  const url = new URL(req.url);
  const commercialMatch = commercialPath.exec(url.pathname);
  const match = commercialMatch ?? path.exec(url.pathname);
  if (!match) return null;
  const headers = {'cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex','x-content-type-options':'nosniff'};
  const reply = (status: number, error: string) => Response.json({error}, {status, headers});
  const env = ctx.env;

  if (!checkoutHosts.has(url.hostname) || !pagaditoCommercialEnabled(env) ||
      (!commercialMatch && env.AD507_TEMPORARY_EVENTS_ENABLED !== 'true'))
    return reply(404,'CHECKOUT_NOT_AVAILABLE');

  try {
    const client = createConfiguredPagaditoClient(env);
    if (!client || client.environment !== 'production') return reply(404,'CHECKOUT_NOT_AVAILABLE');
    const user = await ctx.auth.currentUser(req);
    if (!user || !user.roles.some(role => role === 'CLIENT' || role === 'ADMIN'))
      return reply(403,'ACCESS_REQUIRED');

    if (req.method !== 'GET' && req.method !== 'POST') return reply(405,'METHOD_NOT_ALLOWED');
    if (req.method === 'POST' && (req.headers.get('origin') !== 'https://' + url.host ||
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
    let existingOrderId: string | undefined;
    if (commercialMatch) {
      if (!['STATUS','RECOVER'].includes(mode)) {
        const [address] = await ctx.sql.unsafe(
          "SELECT a.country_code,a.request_data->>'plan' AS plan FROM ad507.addresses a JOIN ad507.address_ownership o ON o.address_id=a.id WHERE a.id=$1::uuid AND o.user_id=$2::uuid AND o.ownership_role='OWNER'",
          [id,user.id],
        );
        if(!address)return reply(404,'PAYMENT_NOT_FOUND');
        try{assertCountryCommerce(address.country_code??'PA',address.plan);}catch{return reply(404,'PAYMENT_NOT_FOUND');}
      }
      if (mode === 'STATUS' && req.method === 'GET') {
        const read = async () => (await ctx.sql.unsafe(`
          SELECT o.provider,o.status,o.confirmed_at,o.provider_reference,a.id AS address_id,a.status AS address_status,a.address_type
          FROM ad507.orders o JOIN ad507.addresses a ON a.id=o.address_id
          WHERE o.id=$1::uuid AND o.user_id=$2::uuid AND o.provider='PAGADITO'
            AND o.payment_environment='production' AND a.source='USER_REQUEST'
            AND a.request_data->'migration' IS NULL
        `,[id,user.id]))[0];
        let order = await read();
        if (!order) return reply(404,'PAYMENT_NOT_FOUND');
        if (order.status === 'PAID' && order.confirmed_at && order.address_type === 'BUSINESS' && order.address_status === 'DRAFT') {
          try { await ctx.activate(order.address_id); order = await read() ?? order; }
          catch { /* Keep the verified receipt and let the next status check retry publication. */ }
        }
        return Response.json({
          status:order.status,cardDeclined:pagaditoDeclined(order),cardUnsent:pagaditoUnsent(order),
          activationPending:order.status==='PAID'&&order.address_type==='BUSINESS'&&order.address_status==='DRAFT',
        },{headers});
      }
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
      if (mode === 'RENEWAL' || mode === 'SECOND_INSTALLMENT') {
        const quote = await (mode === 'RENEWAL' ? commercial.quoteRenewal(user.id,id) : commercial.quoteSecond(user.id,id));
        amount = quote.amountCents;
        existingOrderId = quote.orderId ?? undefined;
      }
      else if (advertising) {
        const quote = await commercial.quoteAdvertising(user.id,id,mode);
        amount = quote.amountCents;
        existingOrderId = quote.orderId ?? undefined;
        images = quote.images.map(item=>String(item.id)).filter((item:string)=>/^[a-f0-9-]{36}$/.test(item));
        if (!images.length) return reply(409,'AD_PHOTO_REQUIRED');
      } else if (mode === 'ANNUAL' || mode === 'INSTALLMENTS') {
        const address = (await ctx.sql.unsafe(`
          SELECT a.* FROM ad507.addresses a JOIN ad507.address_ownership o ON o.address_id=a.id
          WHERE a.id=$1::uuid AND a.source='USER_REQUEST' AND o.user_id=$2::uuid AND o.ownership_role='OWNER'
        `,[id,user.id]))[0];
        if (!address || !isPayableClientRequest(address) || address.request_data?.plan !== 'BUSINESS_PREMIUM_PRO')
          return reply(404,'PAYMENT_NOT_FOUND');
        amount = commercialQuote(address.request_data.plan,mode).amountCents;
        {
          const [prior] = await ctx.sql.unsafe(`SELECT id,provider,status,confirmed_at,provider_reference,provider_order_id,amount_cents FROM ad507.orders
            WHERE address_id=$1::uuid AND user_id=$2::uuid AND payment_environment='production'
            ORDER BY created_at DESC LIMIT 1`,[id,user.id]);
          if(prior&&(prior.provider==='PAGADITO'&&(pagaditoDeclined(prior)||pagaditoUnsent(prior))||await verifiedYappyDecline(ctx.sql,prior)))amount=prior.amount_cents;
          else existingOrderId = prior?.id;
        }
      } else return reply(400,'INVALID_PAYMENT_MODE');
    } else {
      const event = (await ctx.sql.unsafe(
        'SELECT starts_on,ends_on,event_timezone,status,country_code,payment_order_id FROM ad507.temporary_events WHERE id=$1::uuid AND owner_user_id=$2::uuid',
        [match[1], user.id],
      ))[0];
      if (!event || !temporaryPaymentCountryAllowed(event.country_code)) return reply(404,'EVENT_NOT_FOUND');
      const [prior] = event.payment_order_id ? await ctx.sql.unsafe('SELECT * FROM ad507.temporary_event_orders WHERE id=$1 AND event_id=$2',[event.payment_order_id,id]) : [];
      const retry = event.status === 'AWAITING_PAYMENT' && (pagaditoDeclined(prior)||await temporaryYappyRetryAllowed(ctx.sql,prior));
      if(req.method==='GET'&&!retry&&['AWAITING_PAYMENT','ACTIVE'].includes(event.status))
        return new Response(null,{status:303,headers:{...headers,location:'/panel/evento/nuevo?draft='+id}});
      if ((event.status !== 'DRAFT' && !retry) || eventIsExpired(dbDate(event.ends_on),event.event_timezone,new Date()))
        return reply(409,'EVENT_NOT_PAYABLE');

      amount = temporaryEventQuote(dbDate(event.starts_on),dbDate(event.ends_on)).amountCents;
    }
    if (req.method === 'GET') {
      if (existingOrderId) {
        const query = new URLSearchParams({order:existingOrderId});
        if (mode === 'RENEWAL') query.set('renewal','1');
        if (mode === 'SECOND_INSTALLMENT') query.set('installment','2');
        if (advertising) { query.set('advertising','1'); query.set('mode',mode); }
        return new Response(null,{status:303,headers:{...headers,location:'/panel/payments/'+id+'?'+query}});
      }
      const nonce = crypto.randomUUID().replaceAll('-','');
      return new Response(renderCheckout(amount,nonce,commercialMatch ? 'Pagar con Pagadito' : 'Pagar Dirección Temporal',images,'https://'+url.hostname), {headers:{
        ...headers, 'content-type':'text/html; charset=utf-8',
        'content-security-policy':"default-src 'none'; script-src 'nonce-"+nonce+"' https://h.online-metrix.net; img-src https://h.online-metrix.net; connect-src 'self' https://h.online-metrix.net; style-src 'nonce-"+nonce+"'; frame-ancestors 'none'; frame-src 'self' about:; base-uri 'none'; form-action 'none'; object-src 'none'",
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
  } catch (error) {
    const reason=error instanceof Error?error.message:'';
    if (['PAYMENT_ALREADY_EXISTS','PAGADITO_ORDER_ALREADY_RESERVED_OR_UNSUPPORTED','PAGADITO_ORDER_NOT_AVAILABLE','EVENT_NOT_PAYABLE','PAYMENT_AMOUNT_CHANGED'].includes(reason))
      return reply(409,'PAYMENT_REVIEW_REQUIRED');
    if (reason==='PRIMARY_PHOTO_REQUIRED') return reply(400,reason);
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

function renderCheckout(amount: number, nonce: string, title: string, images: string[], origin: string) {
  const profiler = '<!doctype html><html><body><script nonce="'+nonce+'">'+pagaditoDeviceFingerprintScript+`
    const session=String(cybs_dfprofiler('pagadito','LIVE'));
    const script=Array.from(document.scripts).find(item=>item.src.includes('h.online-metrix.net/fp/check.js')&&item.src.includes(session));
    script?.addEventListener('load',()=>parent.postMessage({pagaditoFingerprint:session},'${origin}'));
    </script></body></html>`;
  const escapedProfiler = JSON.stringify(profiler).replaceAll('<','\\u003c');
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title} · Direcciones LATAM</title>
  <style nonce="${nonce}">
  :root{color-scheme:light;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#142b3f;background:#edf4f9;line-height:1.45}
  *{box-sizing:border-box}body{margin:0;padding:36px 16px}main{width:min(100%,620px);margin:auto}
  .shell{overflow:hidden;border:1px solid #d9e5ee;border-radius:22px;background:#fff;box-shadow:0 18px 48px #14334f15}
  header{padding:24px 30px;background:#f7fafc;border-bottom:1px solid #dce7ef}
  .brand{margin:0 0 10px;color:#265b7c;font-weight:750;font-size:.86rem}
  .summary{display:flex;justify-content:space-between;align-items:end;gap:12px;flex-wrap:wrap}
  h1{margin:0;font-size:clamp(1.35rem,4vw,1.8rem);letter-spacing:-.035em}
  .amount{margin:0;font-size:clamp(1.15rem,4vw,1.65rem);font-weight:750;font-variant-numeric:tabular-nums}
  .trust{display:flex;align-items:center;gap:10px;margin-top:16px;color:#446177;font-size:.86rem}
  form[hidden]{display:none}form{padding:24px 30px 16px;display:grid;gap:22px}fieldset{margin:0;padding:0;border:0;min-width:0}
  legend{padding:0;margin-bottom:11px;font-size:.95rem;font-weight:750}
  .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
  label{display:grid;gap:5px;min-width:0;font-size:.85rem;font-weight:620}
  .wide{grid-column:1/-1}
  input:not([type=checkbox]),textarea,select{width:100%;min-height:44px;border:1px solid #bbcddd;border-radius:9px;padding:9px 11px;background:#fff;color:#142b3f;font:inherit;font-size:1rem;font-weight:450}
  :is(input,textarea,select,button):focus-visible{outline:3px solid #2678ad;outline-offset:2px}
  input:user-invalid{border-color:#b84237}
  .consent{display:flex;align-items:flex-start;gap:9px;padding:12px;border-radius:10px;background:#f1f6fa;color:#29475e}
  .consent input{margin:2px 0 0;width:17px;height:17px;flex:none;accent-color:#165b89}
  button{min-height:48px;border-radius:10px;border:0;background:#125280;color:#fff;font:inherit;font-weight:750;cursor:pointer}
  button:hover:not(:disabled){background:#073f66}button:disabled{background:#e7edf2;color:#536776;cursor:not-allowed}
  .feedback{padding:0 30px 20px}.feedback p{margin:0;color:#315469;font-size:.9rem}.feedback p:empty{display:none}
  .back{display:inline-block;margin:0 0 10px;color:#1c547a;font-size:.9rem}
  @media(max-width:460px){body{padding:16px 10px}.shell{border-radius:16px}header,form{padding:18px 15px}.feedback{padding:0 15px 16px}.grid{gap:9px}}
  ${pagaditoOptionStyles}
  </style>
  <main><a class="back" href="/panel">Volver a Mi Panel</a><section class="shell">
  <header><p class="brand">Direcciones LATAM</p><div class="summary"><h1>${title}</h1><p class="amount">USD ${(amount/100).toFixed(2)}</p></div>
  <div class="trust">${pagaditoCardBrands}<span>Pago procesado por Pagadito</span></div>${pagaditoCertifiedBadge('l')}</header>
  <form><fieldset><legend>Datos de la tarjeta</legend><div class="grid">
  <label class="wide">Número de tarjeta <input name="number" autocomplete="cc-number" inputmode="numeric" required></label>
  <label>Vencimiento <input name="expirationDate" autocomplete="cc-exp" placeholder="MM/AAAA" required></label>
  <label>CVV <input name="cvv" type="password" autocomplete="cc-csc" inputmode="numeric" required></label>
  <label class="wide">Nombre del titular <input name="cardHolderName" autocomplete="cc-name" required></label>
  </div></fieldset>
  <fieldset><legend>Contacto y facturación</legend><div class="grid">
  <label>Nombre <input name="firstName" autocomplete="given-name" required></label>
  <label>Apellido <input name="lastName" autocomplete="family-name" required></label>
  <label class="wide">Correo <input name="email" type="email" autocomplete="email" required></label>
  <label class="wide">Teléfono <input name="phone" type="tel" autocomplete="tel" required></label>
  <label class="wide">Dirección de facturación <input name="line1" autocomplete="address-line1" required></label>
  <label>Ciudad <input name="city" autocomplete="address-level2" required></label>
  <label>Provincia o estado <input name="state" autocomplete="address-level1" required></label>
  <label>Código postal <input name="zip" autocomplete="postal-code"></label>
  <label>Código numérico del país <input name="countryId" value="591" inputmode="numeric" autocomplete="country" required></label>
  </div></fieldset>
  ${images.length ? '<fieldset><legend>Publicidad</legend><label>Título <input name="title" maxlength="100" required></label><label>Texto <textarea name="text" maxlength="500" required></textarea></label><label>Enlace <input name="link" type="url" required></label><label>Imagen <select name="mediaId" required>'+images.map((id,index)=>'<option value="'+id+'">Imagen '+(index+1)+'</option>').join('')+'</select></label></fieldset>' : ''}
  <label class="consent"><input name="consent" type="checkbox" required><span>Autorizo el cargo de <strong>USD ${(amount/100).toFixed(2)}</strong> mediante Pagadito.</span></label>
  <button disabled>Pagar USD ${(amount/100).toFixed(2)}</button></form>
  <div class="feedback"><p role="status" aria-live="polite"></p></div></section></main>
  <script nonce="${nonce}">
  const form=document.querySelector('form'),button=form.querySelector('button'),status=document.querySelector('[role=status]');
  let fingerprint='',busy=false,locked=false,polls=0;
  const updatePayButton=()=>{button.disabled=locked||busy||!fingerprint||!form.checkValidity();};
  form.addEventListener('input',updatePayButton);
  form.addEventListener('change',updatePayButton);
  const temporal=location.pathname.includes('/temporal/');
  const finish=(url,active=false)=>{
    status.textContent='Pago confirmado.';
    const link=document.createElement('a');link.href=url||'/panel';
    link.textContent=active||url?' Abrir dirección':' Volver a Mi cuenta';status.append(link);
  };
  const showDecline=()=>{
    status.textContent=${JSON.stringify(pagaditoDeclineMessage)};
    const link=document.createElement('a');
    const id=location.pathname.split('/').pop();
    link.href=temporal?'/panel/evento/nuevo?draft='+encodeURIComponent(id):'/panel/payments/'+encodeURIComponent(id);
    link.textContent=' Volver al pago';
    status.append(link);
  };
  const checkPayment=async orderId=>{
    try{
      const url=temporal?'/v1/user/temporary-events/'+location.pathname.split('/').pop():'/panel/pagadito/comercial/'+encodeURIComponent(orderId)+'?mode=STATUS';
      const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(response.ok){
        const payment=await response.json();
        if(temporal?payment.paymentDeclined:payment.cardDeclined){showDecline();return;}
        if(temporal&&payment.paymentStatus==='PAID'){
          const active=payment.event?.status==='ACTIVE';
          finish(active?'/evento/'+encodeURIComponent(payment.event.slug):null,active);return;
        }
        if(!temporal&&payment.status==='PAID'){
          finish(payment.publicUrl);
          if(!payment.activationPending)return;
        }
      }
    }catch{}
    if(polls++<12)setTimeout(()=>checkPayment(orderId),5000);
  };
  const frame=document.createElement('iframe');
  frame.sandbox='allow-scripts';frame.hidden=true;frame.title='Verificación de Pagadito';
  window.addEventListener('message',event=>{
    if(event.source!==frame.contentWindow||event.origin!=='null'||!/^\\d{10,16}$/.test(event.data?.pagaditoFingerprint??''))return;
    fingerprint=event.data.pagaditoFingerprint;if(!locked&&!busy)status.textContent='';updatePayButton();
  });
  setTimeout(()=>{if(!fingerprint&&!locked)status.textContent='No se pudo preparar el pago con tarjeta. Regresa al panel e intenta nuevamente.';},20000);
  frame.srcdoc=${escapedProfiler};
  document.body.append(frame);
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(!fingerprint||busy||locked||!form.reportValidity())return;
    busy=true;updatePayButton();status.textContent='Procesando…';
    try{
      const fields=Object.fromEntries(new FormData(form));
      const response=await fetch(location.pathname+location.search,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(30000),
        body:JSON.stringify({...fields,consent:fields.consent==='on',fingerprint,amountCents:${amount}})});
      const result=await response.json();
      if(response.status===400&&result.error==='INVALID_PAYMENT_REQUEST'){
        status.textContent='Revisa los datos de la tarjeta y de facturación.';return;
      }
      locked=true;
      form.reset();form.hidden=true;
      if(result.status==='REJECTED'){showDecline();return;}
      status.textContent='Estamos verificando tu pago. Espera antes de volver a pagar.';
      if(temporal||typeof result.orderId==='string')void checkPayment(result.orderId);
      if(result.status==='PAID')finish(null);
      if(result.error==='CLIENT_IP_UNAVAILABLE'||result.error==='PRIMARY_PHOTO_REQUIRED')status.textContent='No se inició el pago. Regresa a Mi panel para revisar la dirección e intentar nuevamente.';
    }catch{
      locked=true;form.reset();form.hidden=true;status.textContent='El resultado está pendiente de verificación. Consulta Mi panel antes de volver a pagar.';
      if(temporal)void checkPayment();
    }finally{busy=false;updatePayButton();}
  });
  </script></html>`;
}
