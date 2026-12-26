import {isRankRentAccountHost} from './rank-rent/hosts';
import {createRankRentRoutes,isRankRentAccountReturn,rankRentPublicEnabled} from './rank-rent/routes';
import {reconcileTemporaryPagaditoEvent} from './pagadito-temporary-event-ledger';
import {handlePagaditoTemporaryCheckout,pagaditoCommercialEnabled} from './pagadito-temporary-checkout-route';
import {handlePagaditoWebhook} from './pagadito-webhook-route';
import {createPagaditoCommercialSettlement} from './pagadito-commercial-settlement';
import {handleLocationPickerAsset} from './location-picker';
import {runOptInDatabaseSecurityAudit} from './scripts/postgres-security-audit';
import {withCoreSecurityHeaders} from './security-headers';
import {sendRadarAnnualReminders} from './radar/annual-reminders';
import {verifiedRadarOrdersEnabled} from './radar/verified-orders';
import {accountEmailEntry} from './account-email';
import {handleAdminBillingGuard} from './admin-billing-policy';
import {handlePagaditoSandboxPage} from './pagadito-sandbox-page-route';
import {handleTikTokSandbox} from './tiktok-sandbox-route';
import {pagaditoRelayEnabled,createPagaditoCertificationRelay,handlePagaditoCertificationRelay,lookupPagaditoCertification} from './pagadito-certification-relay';
import {createAccountMailer} from './account-email';
import {sendAnnualReminders} from './annual-reminders';
import {expireTemporaryEvents} from './temporary-event-ledger';
import {createAdvertisingRepository} from './place-advertising';
import {temporaryYappyConfiguration} from './temporary-event-configuration';
import {createTemporaryEventMedia} from './temporary-event-media';
import {createTemporaryEventPayment} from './temporary-event-payment';
import {handleLatamOpenGraphImage} from './latam-open-graph';
import {handleAnalyticsRoutes} from './analytics-repository';
import {handleAutomaticSitemap} from '../postgres/sitemap-handler';
import {handleAccountLegal} from './legal-account';
import {handleLegalRoutes} from './legal';
import {sharedVisualStyle} from './shared-visual-style';
import {adminAddressPage} from './admin-address-pagination';
import {sharedCommercialRoot} from './commercial-entry';
import { adminCreationHtml } from './user-panel';
import { createNewAddressPublication, handleNewPublicRoutes } from './new-address-publication';
import { handleBusinessContent } from './business-content';
import postgres from 'postgres';
import { createGeneralAuth } from './general-auth';
import { createRadarIntegration, normalizeRadarRequest } from './radar/integration';
import {createCoreRadarAdmin,withCoreRadarAdmin} from './radar/core-admin';
import { startLegacyCore } from './legacy';
import { commercialEntryHtml, handleUserPanel } from './user-panel';
import { createRequestRepository } from './request-repository';
import { handleRequestRoutes, REQUEST_WORKFLOW_ENABLED } from './request-routes';
import { r2Settings } from './r2-storage';
import { requestAdminScript } from './request-admin-ui';
import { yappyPaymentsEnabled, yappyConfiguration } from './payment-policy';
import { createPaymentRepository } from './payment-repository';
import { createYappyProvider } from './yappy-provider';
import { handlePaymentRoutes } from './payment-routes';
import { paymentPage } from './payment-ui';
import {handleTemporaryEventRoutes} from './temporary-event-routes';
import {handleSandboxCheckout} from './pagadito-sandbox-checkout-route';
import {createSandboxCheckout} from './pagadito-sandbox-checkout';
import {createPagaditoSandboxClient} from './pagadito-sandbox-configuration';
import {handlePagaditoSandboxQuote} from './pagadito-sandbox-routes';
import {createPagaditoSandboxOrderBridge} from './pagadito-sandbox-order-bridge';

const sql = postgres(process.env.DATABASE_URL!, { max: 2, connect_timeout: 5, idle_timeout: 30, max_lifetime: 1800, connection:{statement_timeout:'15000',lock_timeout:'5000'}, application_name: 'ad507-core-general-auth' });
void runOptInDatabaseSecurityAudit(sql,process.env);
const auth = createGeneralAuth(sql, process.env);
const rankRent = createRankRentRoutes(sql, auth, process.env);
const rankRentPublic = rankRentPublicEnabled(process.env);
const radarHandler = createRadarIntegration(sql, auth, process.env);
const coreRadarAdmin=createCoreRadarAdmin(sql,auth,process.env);
if(process.env.AD507_TEMPORARY_EVENTS_ENABLED==='true'){
 let expiring=false;
 const expire=async()=>{if(expiring)return;expiring=true;try{await expireTemporaryEvents(sql);}catch{console.error('TEMPORARY_EVENT_EXPIRATION_RETRY_PENDING');}finally{expiring=false}};
 setInterval(expire,60000).unref();void expire();
}
const requestR2 = r2Settings(process.env);
const temporaryMedia=requestR2?createTemporaryEventMedia(requestR2):null;
const commercialWorkflowEnabled = REQUEST_WORKFLOW_ENABLED && process.env.AD507_COMMERCIAL_WORKFLOW_ENABLED === 'true';
const annualMailer=createAccountMailer(process.env);
const addressRemindersEnabled=commercialWorkflowEnabled&&process.env.AD507_ANNUAL_REMINDERS_ENABLED!=='false';
const radarRemindersEnabled=verifiedRadarOrdersEnabled(process.env)&&process.env.RADAR_ANNUAL_REMINDERS_ENABLED==='true';
if(annualMailer.configured&&(addressRemindersEnabled||radarRemindersEnabled)){
 let running=false;
 const remind=async()=>{
  if(running)return;
  running=true;
  try{
   if(addressRemindersEnabled)await sendAnnualReminders(sql,annualMailer).catch(()=>console.error('ANNUAL_REMINDER_SCAN_FAILED'));
   if(radarRemindersEnabled)await sendRadarAnnualReminders(sql,annualMailer).catch(()=>console.error('RADAR_ANNUAL_REMINDER_SCAN_FAILED'));
  }finally{running=false;}
 };
 setInterval(remind,3_600_000).unref();
 void remind();
}
const namespaceExclusive = process.env.AD507_HISTORICAL_NAMESPACE_VERIFIED === 'true';
const paymentConfig = yappyConfiguration(process.env);
const yappyEnabled = yappyPaymentsEnabled(process.env) && commercialWorkflowEnabled;
const paymentProvider = yappyEnabled && paymentConfig ? createYappyProvider(paymentConfig) : null;
const eventPaymentConfig=temporaryYappyConfiguration(process.env);
const temporaryPayment=eventPaymentConfig?createTemporaryEventPayment(sql,eventPaymentConfig,createYappyProvider(eventPaymentConfig)):null;
const requestRepository = createRequestRepository(sql, { r2: requestR2, canonical: commercialWorkflowEnabled ? createNewAddressPublication(sql,{namespaceExclusive}) : null,
  // Publication eligibility is independent of provider activation. Free requests
  // need no order; paid plans must remain pending until a real payment exists.
  paidWorkflow:true,paymentEnvironment:'production' });
const paymentRepository = yappyEnabled && paymentConfig ? createPaymentRepository(sql,paymentConfig,{commercialEnabled:process.env.AD507_COMMERCIAL_TERMS_ENABLED==='true',placeAdvertisingEnabled:process.env.AD507_PLACE_AD_YAPPY_ENABLED==='true',onVerifiedPayment:id=>requestRepository.activatePaid(id)}) : null;
const adminHtml = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Direcciones507 | Administración</title><style>*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#f4f6f9;color:#12213a}.top{background:#0b1e4a;color:#fff;padding:18px 22px;display:flex;justify-content:space-between;align-items:center}.brand{font-weight:800;font-size:21px}.brand span{color:#f4c542}.wrap{max-width:1100px;margin:34px auto;padding:0 18px}.card{background:#fff;border-radius:18px;padding:26px;box-shadow:0 8px 28px #10244a18}.login{text-align:center;max-width:520px;margin:70px auto}.muted{color:#64748b}.btn{border:0;border-radius:12px;padding:13px 18px;font-weight:700;cursor:pointer;font-size:15px}.google{background:#0b57d0;color:#fff;margin-top:16px}.logout{background:#fff;color:#0b1e4a}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px;margin-top:22px}.tile{background:#fff;border-radius:16px;padding:20px;box-shadow:0 5px 18px #10244a12}.tile.action{cursor:pointer;border:0;text-align:left;color:inherit;font:inherit;text-decoration:none}.tile.action:hover{box-shadow:0 8px 24px #10244a22}.list{margin-top:22px}.listhead{display:flex;justify-content:space-between;gap:12px;align-items:center}.rows{margin-top:14px;display:grid;gap:10px}.row{border:1px solid #e6eaf0;border-radius:12px;padding:13px 15px;display:grid;grid-template-columns:minmax(0,140px) minmax(0,1fr) minmax(0,130px);gap:12px;align-items:center;min-width:0}.row>*{min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word}.row a{overflow-wrap:anywhere}.rows,.tile,.card{min-width:0}.tile b,.tile span,.code{overflow-wrap:anywhere}.pill{max-width:100%;white-space:normal;overflow-wrap:anywhere}.listhead{flex-wrap:wrap}.listhead>div{min-width:0;overflow-wrap:anywhere}.listhead .btn{flex:0 0 auto}.top{gap:10px;flex-wrap:wrap}.top .brand{min-width:0;overflow-wrap:anywhere}.top .btn{display:inline-flex;align-items:center;justify-content:center;text-align:center;min-height:42px}.tile.action{min-width:0;overflow-wrap:anywhere;line-height:1.4}.row{line-height:1.45}.row .pill{justify-self:start}@media(min-width:601px) and (max-width:850px){.row{grid-template-columns:minmax(0,115px) minmax(0,1fr);gap:8px}.row>*:last-child{grid-column:1/-1}}@media(max-width:600px){.top{justify-content:center}.top .brand{flex-basis:100%;text-align:center}.listhead{align-items:flex-start}.wrap{padding:0 12px}.card{padding:16px}.row{padding:12px}.grid{grid-template-columns:minmax(0,1fr)}}.rows>.tile{min-width:0;overflow-wrap:anywhere}.rows>.tile img{display:block;max-width:100%;height:auto;object-fit:contain;border-radius:12px;margin:10px 0;background:#f8fafc}.rows>.tile p{overflow-wrap:anywhere;line-height:1.5;margin:10px 0}.rows>.tile #reviewActions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:18px;padding-top:14px;border-top:1px solid #e6eaf0}.rows>.tile #reviewActions .btn{max-width:100%;min-height:42px;overflow-wrap:anywhere;white-space:normal}.rows>.tile #reviewActions select{max-width:100%;min-height:42px;border:1px solid #cbd5e1;border-radius:10px;padding:8px;font:inherit}.rows>.tile #reviewMessage{font-weight:650}.rows>.tile #reviewActions button:focus-visible,.rows>.tile #reviewActions a:focus-visible{outline:3px solid #93c5fd;outline-offset:2px}@media(max-width:600px){.rows>.tile #reviewActions .btn,.rows>.tile #reviewActions select{width:100%}}.rows>.row>button[data-place-request],.rows>.row>.btn{grid-column:1/-1;justify-self:start;max-width:100%;min-height:42px;white-space:normal;overflow-wrap:anywhere}.rows>.row>button[data-place-request]:focus-visible,.rows>.row>.btn:focus-visible{outline:3px solid #93c5fd;outline-offset:2px}@media(max-width:600px){.rows>.row>button[data-place-request],.rows>.row>.btn{width:100%;justify-self:stretch}}.code{font-weight:800}.pill{font-size:12px;font-weight:700;background:#eef3fb;padding:5px 8px;border-radius:999px;width:max-content}.err{color:#b42318}.tile b{display:block;margin-bottom:6px}.hidden{display:none}.status{display:inline-block;background:#e9f8ef;color:#18743b;padding:6px 10px;border-radius:999px;font-size:13px;font-weight:700}@media(max-width:600px){.row{grid-template-columns:1fr;gap:5px}.top{padding:15px}.wrap{margin-top:22px}.card{padding:20px}}${sharedVisualStyle}</style></head><body><header class="top"><div class="brand">Direcciones<span>507</span></div><a class="btn logout" href="/panel">Mi panel</a><button id="logout" class="btn logout hidden">Cerrar sesión</button></header><main class="wrap"><section id="loading" class="card login"><h2>Verificando acceso…</h2></section><section id="login" class="card login hidden"><h1>Administración</h1><p class="muted">Acceso exclusivo para administradores autorizados de Direcciones507.</p><button id="google" class="btn google">Continuar con Google</button></section><section id="panel" class="hidden"><div class="card"><span class="status">ADMIN autorizado</span><h1>Panel administrativo</h1><a class="btn google" href="/admin/create">Crear dirección</a><p id="identity" class="muted"></p><p>La nueva administración ya está conectada al Core de Direcciones507.</p></div><div class="grid"><button id="addressesTile" class="tile action"><b>Direcciones</b><span class="muted">Gestión central</span></button><button id="requestsTile" class="tile action"><b>Solicitudes</b><span class="muted">Altas y seguimiento</span></button><button id="usersTile" class="tile action"><b>Usuarios</b><span class="muted">Identidad y acceso</span></button><button id="placesTile" class="tile action"><b>Lugares</b><span class="muted">Directorio de lugares</span></button><button id="plansTile" class="tile action"><b>Planes</b><span class="muted">Planes y capacidades</span></button><button id="statsTile" class="tile action"><b>Estadísticas</b><span class="muted">Actividad del sistema</span></button></div><section id="addressesView" class="card list hidden"><div class="listhead"><div><h2 style="margin:0">Direcciones</h2><span id="addressesCount" class="muted"></span></div><button id="addressesClose" class="btn">Cerrar</button></div><div id="addressesRows" class="rows"></div></section><section id="requestsView" class="card list hidden"><div class="listhead"><div><h2 style="margin:0">Solicitudes</h2><span id="requestsCount" class="muted"></span></div><button id="requestsClose" class="btn">Cerrar</button></div><div id="requestsRows" class="rows"></div></section><section id="placesView" class="card list hidden"><div class="listhead"><div><h2 style="margin:0">Lugares</h2><span id="placesCount" class="muted"></span></div><button id="placesClose" class="btn">Cerrar</button></div><div id="placesRows" class="rows"></div></section><section id="usersView" class="card list hidden"><div class="listhead"><h2>Usuarios</h2><button id="usersClose" class="btn">Cerrar</button></div><div id="usersRows" class="rows" aria-live="polite"></div></section><section id="plansView" class="card list hidden"><div class="listhead"><h2>Planes</h2><button id="plansClose" class="btn">Cerrar</button></div><div id="plansRows" class="rows" aria-live="polite"></div></section><section id="statsView" class="card list hidden"><div class="listhead"><h2>Estadísticas</h2><button id="statsClose" class="btn">Cerrar</button></div><div id="statsRows" class="rows" aria-live="polite"></div></section></section></main><script>const loading=document.getElementById('loading'),login=document.getElementById('login'),panel=document.getElementById('panel'),logout=document.getElementById('logout');async function init(){try{const r=await fetch('/v1/admin/session-check',{credentials:'same-origin',cache:'no-store'});if(r.ok){const d=await r.json();loading.classList.add('hidden');panel.classList.remove('hidden');logout.classList.remove('hidden');document.getElementById('identity').textContent=d.user.email;return}}catch{}loading.classList.add('hidden');login.classList.remove('hidden')}document.getElementById('google').onclick=()=>location.assign('/auth/google/login?returnTo=%2Fadmin');const av=document.getElementById('addressesView'),ar=document.getElementById('addressesRows'),ac=document.getElementById('addressesCount');document.getElementById('addressesTile').onclick=async()=>{av.classList.remove('hidden');ar.innerHTML='<span class="muted">Cargando direcciones…</span>';ac.textContent='';try{const r=await fetch('/v1/admin/addresses'+pageQuery('addresses'),{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw new Error();const d=await r.json();rememberPage('addresses',d.nextCursor);ac.textContent=d.count+' registros en esta página';ar.innerHTML=d.addresses.length?d.addresses.map(a=>'<div class="row"><span class="code">'+esc(a.code)+'</span><span>'+esc(a.name||'Sin nombre')+'<br><small class="muted">'+esc(a.addressType)+' · '+esc(a.planName||a.planCode||'Sin plan')+'</small></span><span class="pill">'+esc(statusLabel(a.status))+'</span><button class="btn" data-address="'+esc(a.id)+'">Administrar</button></div>').join(''):'<span class="muted">No hay direcciones registradas.</span>';ar.querySelectorAll('[data-address]').forEach(b=>b.onclick=()=>{rv.classList.remove('hidden');openRequestReview(b.dataset.address)})}catch{ar.innerHTML='<span class="err">No se pudieron cargar las direcciones.</span>'}};document.getElementById('addressesClose').onclick=()=>av.classList.add('hidden');const rv=document.getElementById('requestsView'),rr=document.getElementById('requestsRows'),rc=document.getElementById('requestsCount');document.getElementById('requestsTile').onclick=async()=>{rv.classList.remove('hidden');rr.innerHTML='<span class="muted">Cargando solicitudes…</span>';rc.textContent='';try{const r=await fetch('/v1/admin/requests'+pageQuery('requests'),{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw new Error();const d=await r.json();rememberPage('requests',d.nextCursor);rc.textContent=d.count+' registros en esta página';rr.innerHTML=d.requests.length?d.requests.map(a=>'<div class="row"><span class="code">'+esc(a.code)+'</span><span>'+esc(a.name||'Sin nombre')+'<br><small class="muted">'+esc(a.addressType)+' · '+esc(a.planName||a.planCode||'Sin plan')+' · '+esc(a.source||'SYSTEM')+'</small></span><span class="pill">'+esc(a.workflow==='PAYMENT_PENDING'?'Pendiente de pago':statusLabel(a.status))+'</span></div>').join(''):'<span class="muted">No hay solicitudes pendientes.</span>';if(d.actions?.reviewRequests&&d.requests.length){rr.querySelectorAll('.row').forEach((node,i)=>{if(d.requests[i].source!=='USER_REQUEST')return;const b=document.createElement('button');b.className='btn google';b.textContent='Revisar';b.onclick=()=>openRequestReview(d.requests[i].id);node.append(b)})}}catch{rr.innerHTML='<span class="err">No se pudieron cargar las solicitudes.</span>'}};document.getElementById('requestsClose').onclick=()=>rv.classList.add('hidden');const pv=document.getElementById('placesView'),pr=document.getElementById('placesRows'),pc=document.getElementById('placesCount');document.getElementById('placesTile').onclick=async()=>{pv.classList.remove('hidden');pr.innerHTML='<span class="muted">Cargando lugares…</span>';pc.textContent='';try{const r=await fetch('/v1/admin/places'+pageQuery('places'),{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw new Error();const d=await r.json();rememberPage('places',d.nextCursor);pc.textContent=d.count+' registros en esta página';pr.innerHTML=d.places.length?d.places.map(a=>'<div class="row"><span class="code">'+esc(a.code)+'</span><span>'+esc(a.name||'Sin nombre')+'<br><small class="muted">'+esc(a.reference||'Sin referencia')+'</small></span><span class="pill">'+esc(statusLabel(a.status))+'</span>'+(a.source==='USER_REQUEST'?'<button class="btn google" data-place-request="'+esc(a.id)+'">Revisar lugar</button>':'')+'</div>').join(''):'<span class="muted">No hay lugares registrados.</span>';pr.querySelectorAll('[data-place-request]').forEach(b=>b.onclick=()=>{rv.classList.remove('hidden');openRequestReview(b.dataset.placeRequest);rv.scrollIntoView({block:'start'})})}catch{pr.innerHTML='<span class="err">No se pudieron cargar los lugares.</span>'}};document.getElementById('placesClose').onclick=()=>pv.classList.add('hidden');for(const key of ['users','plans','stats']){const view=document.getElementById(key+'View'),rows=document.getElementById(key+'Rows');document.getElementById(key+'Close').onclick=()=>view.classList.add('hidden');document.getElementById(key+'Tile').onclick=async()=>{view.classList.remove('hidden');rows.textContent='Cargando…';try{const r=await fetch('/v1/admin/'+key,{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();if(key==='users'){rows.innerHTML=d.users.length?d.users.map(u=>'<div class="row"><span>'+esc(u.displayName||u.email)+'</span><span>'+esc(u.email)+'<br><small>'+esc(u.roles.join(', ')||'Sin roles')+'</small></span><span class="pill">'+esc(statusLabel(u.status))+'</span></div>').join(''):'No hay usuarios.'}else if(key==='plans'){rows.innerHTML=d.plans.map(p=>'<article class="tile"><b>'+esc(p.name)+'</b><span>'+esc(p.code)+' · '+esc(statusLabel(p.status))+'</span><details><summary>'+Object.keys(p.capabilities).length+' capacidades</summary>'+Object.entries(p.capabilities).map(([k,v])=>'<p>'+esc(k)+': '+esc(JSON.stringify(v))+'</p>').join('')+'</details></article>').join('')||'No hay planes.'}else{rows.innerHTML=Object.entries(d.totals).map(([k,v])=>'<div class="row"><span>'+esc({users:'Usuarios',addresses:'Direcciones',requests:'Solicitudes pendientes',places:'Lugares',plans:'Planes',auditEvents:'Eventos de auditoría',orders:'Pedidos',paidOrders:'Pedidos pagados'}[k]||k)+'</span><b>'+esc(v)+'</b></div>').join('')+'<small class="muted">Conteos reales de PostgreSQL. Los lugares también están incluidos en Direcciones.</small>'}}catch{rows.textContent='No se pudieron cargar los datos. Intenta nuevamente.'}}} function statusLabel(v){return ({ACTIVE:'Activa',PENDING_REVIEW:'En revisión',DRAFT:'Borrador',APPROVED:'Aprobada',REJECTED:'Rechazada',SUSPENDED:'Suspendida',DISABLED:'Desactivada',ARCHIVED:'Archivada',PUBLISHED:'Publicada'})[v]||v} function esc(v){return String(v??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]))}logout.onclick=async()=>{logout.disabled=true;try{const r=await fetch('/auth/logout',{method:'POST',credentials:'same-origin',headers:{'Accept':'application/json'}});if(!r.ok)throw Error();location.replace('/admin')}catch{logout.disabled=false;alert('No se pudo cerrar la sesión. Intenta nuevamente.')}};const pages={};function pageQuery(kind){return pages[kind]?.current?'?cursor='+encodeURIComponent(pages[kind].current):''}function rememberPage(kind,next){const state=pages[kind]||(pages[kind]={});state.next=next;let b=document.getElementById(kind+'More');if(!b){b=document.createElement('button');b.id=kind+'More';b.className='btn';document.getElementById(kind+'View').append(b)}b.textContent='Cargar más';b.hidden=!next;b.onclick=async()=>{if(!state.next||state.loading)return;state.loading=true;b.disabled=true;const rows=document.getElementById(kind+'Rows'),old=Array.from(rows.childNodes);state.current=state.next;await document.getElementById(kind+'Tile').onclick();rows.prepend(...old);state.loading=false;b.disabled=false;};}function preparePageButtons(){for(const kind of ['addresses','requests','places']){const tile=document.getElementById(kind+'Tile'),load=tile.onclick;tile.onclick=async()=>{const state=pages[kind]||(pages[kind]={});if(!state.loading)state.current=null;await load();};}};${requestAdminScript}preparePageButtons();init();</script></body></html>`;

startLegacyCore(withCoreSecurityHeaders(async req => {
  req=normalizeRadarRequest(req,process.env);
  const locationPickerAsset=handleLocationPickerAsset(req);if(locationPickerAsset)return locationPickerAsset;
  const radarResponse = await radarHandler(req); if (radarResponse) return radarResponse;
  const radarAdminResponse=await coreRadarAdmin(req);if(radarAdminResponse)return radarAdminResponse;
  const openGraphImage=handleLatamOpenGraphImage(req);if(openGraphImage)return openGraphImage;
  const analyticsResponse=await handleAnalyticsRoutes(req,{sql,auth});if(analyticsResponse)return analyticsResponse;
  const legalResponse=handleLegalRoutes(req);if(legalResponse)return legalResponse;
  const accountLegal=await handleAccountLegal(req,sql,auth);if(accountLegal)return accountLegal;
  const url = new URL(req.url);
  if (rankRentPublic && url.hostname === 'direcciones.lat' && isRankRentAccountReturn(req)) {
    const resumeRental = await rankRent(req);
    if (resumeRental) return resumeRental;
  }
  const tiktokSandboxResponse = await handleTikTokSandbox(req, {auth, env: process.env, sql});
  if (tiktokSandboxResponse) return tiktokSandboxResponse;
  const adminBillingResponse=await handleAdminBillingGuard(req,sql,auth,process.env);if(adminBillingResponse)return adminBillingResponse;
  // Panamá uses the LATAM account panel, not a second session or identity.
  // Only redirect account entry paths; preserve historical AD507 pages and assets.
  if(req.method==='GET' && ['direcciones507.com','cuenta.direcciones507.com'].includes(url.hostname) && ['/panel','/panel/','/mi-cuenta','/crear-cuenta'].includes(url.pathname)){
    const destination=new URL('/panel','https://direcciones.lat');
    const country=url.searchParams.get('country')||'PA';
    destination.searchParams.set('country',/^(PA|CO|CR|GT|SV|HN|NI|MX)$/.test(country)?country:'PA');
    // Panama account entry opens the shared centered dialog, not a second login page.
    if(url.pathname==='/crear-cuenta'||url.pathname==='/mi-cuenta'||url.searchParams.get('access')==='1')destination.searchParams.set('access','1');
    return new Response(null,{status:302,headers:{location:destination.toString(),'cache-control':'no-store','referrer-policy':'no-referrer'}});
  }
  const emailEntry=accountEmailEntry(req);if(emailEntry)return emailEntry;
  if(req.method==='GET' && url.hostname==='direcciones.lat' && url.pathname==='/robots.txt')return new Response('User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /mi-cuenta\nDisallow: /crear-cuenta\n\nSitemap: https://direcciones.lat/sitemap.xml\n'+(rankRentPublic?'Sitemap: https://direcciones.lat/sitemap-rank-rent.xml\n':''),{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'public, max-age=3600'}});
  if(req.method==='GET' && ['direcciones.lat','direcciones507.com'].includes(url.hostname) && (url.pathname==='/sitemap-comercios.xml'||(url.hostname==='direcciones.lat'&&url.pathname==='/sitemap.xml'))){
    const result=await handleAutomaticSitemap({sql,env:{...process.env,AD507_PUBLIC_BASE_URL:'https://'+url.hostname}});
    return new Response(result.body,{status:result.status,headers:result.headers});
  }
  if(sharedCommercialRoot(req,process.env)){const nonce=crypto.randomUUID().replaceAll('-','');return new Response(commercialEntryHtml(url.hostname==='direcciones.lat',url,rankRentPublic).replaceAll('<script>','<script nonce="'+nonce+'">'),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':url.hostname==='direcciones.lat'&&url.pathname==='/'?'index, follow':'noindex, nofollow','content-security-policy':"default-src 'self'; img-src 'self' https: blob:; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'; base-uri 'none'; frame-ancestors 'none'; connect-src 'self' https://ad507-core-production.up.railway.app https://*.google-analytics.com https://*.analytics.google.com; object-src 'none'"}});}
  const pagaditoTemporary=await handlePagaditoTemporaryCheckout(req,{sql,auth,env:process.env,activate:id=>requestRepository.activatePaid(id)});
  if(pagaditoTemporary)return pagaditoTemporary;
  const pagaditoWebhook=await handlePagaditoWebhook(req,(() => {
    const env=process.env;
    const wsk=env.AD507_PAGADITO_PRODUCTION_WSK?.trim();
    return env.AD507_PAGADITO_ENVIRONMENT==='production'&&wsk
      ? {wsk}
      : null;
  })(),async event=>{
    if(process.env.AD507_TEMPORARY_EVENTS_ENABLED==='true'&&await reconcileTemporaryPagaditoEvent(sql,event))return;
    await createPagaditoCommercialSettlement(sql,id=>requestRepository.activatePaid(id)).recordStatus(event);
  });
  if(pagaditoWebhook)return pagaditoWebhook;
  const certificationRelay=await handlePagaditoCertificationRelay(req,sql,process.env);if(certificationRelay)return certificationRelay;
  const relayEnabled=pagaditoRelayEnabled(process.env)&&['direcciones.lat','direcciones507.com','www.direcciones.lat','www.direcciones507.com'].includes(url.hostname);
  const certificationStatusId=url.pathname.match(/^\/v1\/user\/pagadito\/sandbox\/requests\/([a-f0-9-]{36})\/status$/);
  if(certificationStatusId&&req.method==='GET'){
    const user=await auth.currentUser(req);
    if(!relayEnabled||!user||user.email.toLowerCase()!==process.env.AD507_PAGADITO_TEST_EMAIL?.toLowerCase())return Response.json({error:'FORBIDDEN'},{status:403,headers:{'cache-control':'no-store'}});
    const mode=url.searchParams.get('mode')||'ANNUAL';
    if(!['ANNUAL','INSTALLMENTS','CERTIFICATION_1','CERTIFICATION_2','CERTIFICATION_3','CERTIFICATION_4'].includes(mode))return Response.json({error:'INVALID_MODE'},{status:400});
    try{
      const result=await lookupPagaditoCertification(sql,process.env,user.id,certificationStatusId[1],mode,url.searchParams.get('key')??undefined);
      return Response.json(result,{headers:{'cache-control':'no-store'}});
    }catch{return Response.json({error:'CERTIFICATION_STATUS_UNAVAILABLE'},{status:503,headers:{'cache-control':'no-store'}});}
  }
  const sandboxPage=await handlePagaditoSandboxPage(req,{sql,auth,env:process.env});if(sandboxPage)return sandboxPage;
  const paymentPageId=url.pathname.match(/^\/panel\/payments\/([a-f0-9-]{36})$/);
  if(paymentPageId&&req.method==='GET'){
    if(!yappyEnabled||!paymentConfig||!paymentRepository)return new Response('Pago no habilitado',{status:503,headers:{'cache-control':'no-store'}});
    const user=await auth.currentUser(req);if(!user)return new Response(null,{status:302,headers:{location:'/auth/google/login','cache-control':'no-store'}});
    try{const receiptOrder=url.searchParams.get('order');if(receiptOrder){const receipt=await paymentRepository.read(user.id,receiptOrder);if(receipt.address_id!==paymentPageId[1])throw Error('PAYMENT_NOT_FOUND');}
    else if(url.searchParams.get('advertising')==='1')await paymentRepository.quoteAdvertising(user.id,paymentPageId[1],url.searchParams.get('mode')||'PLACE_AD_30');else if(url.searchParams.get('installment')==='2')await paymentRepository.quoteSecond(user.id,paymentPageId[1]);else if(url.searchParams.get('renewal')==='1')await paymentRepository.quoteRenewal(user.id,paymentPageId[1]);else await paymentRepository.quote(user.id,paymentPageId[1]);}catch(error){const reason=error instanceof Error?error.message:'';const unavailable=['PAYMENT_NOT_FOUND','INVALID_PAYMENT_REQUEST','INVALID_PAYMENT_PLAN'].includes(reason);return new Response(unavailable?'Solicitud no disponible. Regresa a Mi cuenta para consultar tus solicitudes.':'No se pudo verificar la solicitud de pago. Intenta de nuevo desde Mi cuenta.',{status:unavailable?404:503,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});}
    return new Response(paymentPage(paymentPageId[1],paymentConfig.environment,false,pagaditoCommercialEnabled(process.env)),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex','x-content-type-options':'nosniff'}});
  }
  const adReview=url.pathname.match(/^\/v1\/admin\/advertising(?:\/([a-f0-9-]{36}))?$/);
  if(adReview){
    const json=(status:number,data:unknown)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
    const user=await auth.currentUser(req);if(!user)return json(401,{ok:false,error:'UNAUTHENTICATED'});if(!user.roles.includes('ADMIN'))return json(403,{ok:false,error:'FORBIDDEN'});
    const ads=createAdvertisingRepository(sql,'production');
    try{
      if(req.method==='GET'&&!adReview[1])return json(200,{ok:true,advertising:await ads.pending(user.id)});
      const origin=req.headers.get('origin');if(req.method!=='POST'||!adReview[1])return json(405,{ok:false,error:'METHOD_NOT_ALLOWED'});
      if(req.headers.get('sec-fetch-site')==='cross-site'||!origin||!['https://direcciones.lat','https://direcciones507.com'].includes(origin))return json(403,{ok:false,error:'ORIGIN_DENIED'});
      const text=await req.text();if(text.length>256)return json(413,{ok:false,error:'PAYLOAD_TOO_LARGE'});const body=JSON.parse(text);
      return json(200,{ok:true,advertising:await ads.review(user.id,adReview[1],body.decision)});
    }catch{return json(409,{ok:false,error:'ADVERTISING_REVIEW_FAILED'});}
  }
  // Read-only Pagadito preview. Disabled by default; does not require credentials
  // and cannot create orders or initiate card transactions.
  const pagaditoQuoteResponse=await handlePagaditoSandboxQuote(req,{enabled:process.env.AD507_PAGADITO_QUOTE_PREVIEW_ENABLED==='true',auth,bridge:createPagaditoSandboxOrderBridge(sql),certificationEmail:process.env.AD507_PAGADITO_TEST_EMAIL,certificationRelayEnabled:relayEnabled});
  if(pagaditoQuoteResponse)return pagaditoQuoteResponse;
  if(url.pathname.startsWith('/v1/user/pagadito/sandbox/')&&url.pathname.endsWith('/checkout')){
    const enabled=process.env.AD507_PAGADITO_CERTIFICATION_ENABLED==='true'&&process.env.AD507_PAGADITO_ISOLATED_DB==='true';
    const client=enabled?createPagaditoSandboxClient(process.env):null;
    const certificationAuth=relayEnabled?{currentUser:async(request:Request)=>{const user=await auth.currentUser(request);return user?.email.toLowerCase()===process.env.AD507_PAGADITO_TEST_EMAIL?.toLowerCase()?user:null;}}:auth;
    const response=await handleSandboxCheckout(req,{enabled:enabled||relayEnabled,auth:certificationAuth,checkout:relayEnabled?createPagaditoCertificationRelay(sql,process.env):client?createSandboxCheckout(sql,client):null,origin:relayEnabled?'https://'+url.hostname:process.env.AD507_PAGADITO_CERTIFICATION_ORIGIN||'',testCards:['4111111111111111'],customerIp:req.headers.get('x-real-ip')||req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||null});
    if(response)return response;
  }
  const paymentResponse=await handlePaymentRoutes(req,{enabled:yappyEnabled,auth,repository:paymentRepository,provider:paymentProvider});
  if(paymentResponse)return paymentResponse;
  if(req.method==='GET'&&url.pathname==='/admin/create')return new Response(adminCreationHtml(),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex'}});
  const businessContent = await handleBusinessContent(req, { enabled: commercialWorkflowEnabled, sql, auth, r2: requestR2 });
  if (businessContent) return businessContent;
  const publicResponse=await handleNewPublicRoutes(req,{enabled:commercialWorkflowEnabled,sql,r2:requestR2});if(publicResponse)return publicResponse;
  const requestResponse = await handleRequestRoutes(req, { enabled: commercialWorkflowEnabled, sql, auth, repository: requestRepository, r2: requestR2 });
  if (requestResponse) return requestResponse;
  const temporaryEventResponse=await handleTemporaryEventRoutes(req,{enabled:process.env.AD507_TEMPORARY_EVENTS_ENABLED==='true',certificationEnv:process.env,sql,auth,media:temporaryMedia,payment:temporaryPayment});
  if(temporaryEventResponse)return temporaryEventResponse;
  const userPanel = await handleUserPanel(req, sql, auth);
  if (userPanel) return userPanel;
  if (req.method === 'GET' && url.pathname === '/' && req.headers.get('cookie')?.includes('ad507_session=')) {
    try { const user = await auth.currentUser(req); if (user) return new Response(null, { status: 302, headers: { location: user.roles.includes('ADMIN') ? '/admin' : '/panel', 'cache-control': 'no-store' } }); } catch {}
  }
  if (req.method === 'GET' && (url.pathname === '/admin' || url.pathname === '/admin/')) { const nonce=crypto.randomUUID().replaceAll('-',''); return new Response(withCoreRadarAdmin(adminHtml,process.env).replace('<button id="statsTile"', isRankRentAccountHost(url.hostname)&&process.env.AD507_RANK_RENT_ENABLED==='true'?'<a id="rankRentTile" class="tile action" aria-label="Rank &amp; Rent" href="/admin/rank-rent/"><b>Rank &amp; Rent</b><span class="muted">Crear, editar y publicar páginas</span></a><button id="statsTile"':'<button id="statsTile"').replaceAll('<script>','<script nonce="'+nonce+'">'), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'", 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' } }); }
  if (req.method === 'GET' && url.pathname === '/v1/admin/addresses') {
    try {
      const user = await auth.currentUser(req);
      if (!user) return Response.json({ ok: false, error: 'UNAUTHENTICATED' }, { status: 401, headers: { 'cache-control': 'no-store' } });
      if (!user.roles.includes('ADMIN')) return Response.json({ ok: false, error: 'FORBIDDEN' }, { status: 403, headers: { 'cache-control': 'no-store' } });
      const page=await adminAddressPage(sql,url.searchParams,'addresses');
      return Response.json({ok:true,count:page.count,addresses:page.items,nextCursor:page.nextCursor},{headers:{'cache-control':'no-store'}});
    } catch(error) { return Response.json({ ok: false, error: error instanceof Error&&['INVALID_PAGE','INVALID_COUNTRY'].includes(error.message)?error.message:'ADMIN_ADDRESSES_UNAVAILABLE' }, { status: error instanceof Error&&['INVALID_PAGE','INVALID_COUNTRY'].includes(error.message)?400:503, headers: { 'cache-control': 'no-store' } }); }
  }
  if (req.method === 'GET' && (url.pathname === '/v1/admin/requests' || url.pathname === '/v1/admin/places')) {
    try {
      const user = await auth.currentUser(req);
      if (!user) return Response.json({ ok: false, error: 'UNAUTHENTICATED' }, { status: 401, headers: { 'cache-control': 'no-store' } });
      if (!user.roles.includes('ADMIN')) return Response.json({ ok: false, error: 'FORBIDDEN' }, { status: 403, headers: { 'cache-control': 'no-store' } });
      const places = url.pathname.endsWith('/places');
      const page=await adminAddressPage(sql,url.searchParams,places?'places':'requests');
      return Response.json(places?{ok:true,count:page.count,places:page.items,nextCursor:page.nextCursor}:{ok:true,count:page.count,requests:page.items,nextCursor:page.nextCursor,actions:{reviewRequests:commercialWorkflowEnabled}},{headers:{'cache-control':'no-store'}});
    } catch(error) { return Response.json({ ok: false, error: error instanceof Error&&['INVALID_PAGE','INVALID_COUNTRY'].includes(error.message)?error.message:'ADMIN_LIST_UNAVAILABLE' }, { status: error instanceof Error&&['INVALID_PAGE','INVALID_COUNTRY'].includes(error.message)?400:503, headers: { 'cache-control': 'no-store' } }); }
  }
  if (req.method === 'GET' && ['/v1/admin/users', '/v1/admin/plans', '/v1/admin/stats'].includes(url.pathname)) {
    try {
      const user = await auth.currentUser(req);
      if (!user) return Response.json({ ok: false, error: 'UNAUTHENTICATED' }, { status: 401, headers: { 'cache-control': 'no-store' } });
      if (!user.roles.includes('ADMIN')) return Response.json({ ok: false, error: 'FORBIDDEN' }, { status: 403, headers: { 'cache-control': 'no-store' } });
      let data: Record<string, unknown>;
      if (url.pathname.endsWith('/users')) {
        const users = await sql.unsafe(`SELECT u.id::text,u.email,u.display_name AS "displayName",u.status,u.created_at AS "createdAt",COALESCE(array_agg(r.role ORDER BY r.role) FILTER (WHERE r.role IS NOT NULL),'{}') AS roles FROM ad507.users u LEFT JOIN ad507.user_roles r ON r.user_id=u.id GROUP BY u.id ORDER BY u.created_at DESC,u.id LIMIT 500`);
        data = { users, count: users.length };
      } else if (url.pathname.endsWith('/plans')) {
        const plans = await sql.unsafe(`SELECT p.id::text,p.code,p.name,p.status,COALESCE(jsonb_object_agg(c.capability,c.value_json) FILTER (WHERE c.capability IS NOT NULL),'{}'::jsonb) AS capabilities FROM ad507.plans p LEFT JOIN ad507.plan_capabilities c ON c.plan_id=p.id GROUP BY p.id ORDER BY p.code`);
        data = { plans, count: plans.length };
      } else {
        const totals = await sql.unsafe(`SELECT (SELECT count(*)::int FROM ad507.users) AS users,(SELECT count(*)::int FROM ad507.addresses) AS addresses,(SELECT count(*)::int FROM ad507.addresses WHERE status='PENDING_REVIEW') AS requests,(SELECT count(*)::int FROM ad507.addresses WHERE address_type='PLACE') AS places,(SELECT count(*)::int FROM ad507.plans) AS plans,(SELECT count(*)::int FROM ad507.audit_log) AS "auditEvents",(SELECT count(*)::int FROM ad507.orders) AS orders,(SELECT count(*)::int FROM ad507.orders WHERE status='PAID') AS "paidOrders"`);
        data = { totals: totals[0] };
      }
      return Response.json({ ok: true, ...data }, { headers: { 'cache-control': 'no-store' } });
    } catch { return Response.json({ ok: false, error: 'ADMIN_DATA_UNAVAILABLE' }, { status: 503, headers: { 'cache-control': 'no-store' } }); }
  }
  if (req.method === 'GET' && url.pathname === '/health') return Response.json({ ok: true, service: 'ad507-core' }, { headers: { 'cache-control': 'no-store' } });
  if (req.method === 'GET' && url.pathname === '/ready') {
    try {
      const rows = await sql.unsafe("SELECT to_regclass('ad507.users') IS NOT NULL AND to_regclass('ad507.user_roles') IS NOT NULL AND to_regclass('ad507.oauth_transactions') IS NOT NULL AND to_regclass('ad507.google_identities') IS NOT NULL AND to_regclass('ad507.auth_sessions') IS NOT NULL AS ready");
      const ready = rows[0]?.ready === true && auth.configured;
      return Response.json({ ok: ready, database: rows[0]?.ready === true, authConfigured: auth.configured }, { status: ready ? 200 : 503, headers: { 'cache-control': 'no-store' } });
    } catch { return Response.json({ ok: false, database: false }, { status: 503 }); }
  }
  const rankRentResponse = await rankRent(req);
  if (rankRentResponse) return rankRentResponse;
  return auth.handle(req);
}));
