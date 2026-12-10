import {pagaditoCertifiedBadge} from './pagadito-certified-badge';
import {pagaditoOptionStyles,pagaditoPaymentButton} from './pagadito-card-branding';
import {LEGAL_VERSION,legalLinks} from './legal';
export function paymentPage(id:string,environment:'test'|'production',pagaditoSandbox=false,pagaditoCommercial=false) {
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('INVALID_PAYMENT_REQUEST');
  const cdn=environment==='test'?'https://bt-cdn-uat.yappycloud.com/v1/cdn/web-component-btn-yappy.js':'https://bt-cdn.yappy.cloud/v1/cdn/web-component-btn-yappy.js';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Direcciones507 | Pago</title><style>
:root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color-scheme:light}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;padding:clamp(16px,4vw,40px);font-size:16px;line-height:1.5;color:#172b47;background:linear-gradient(150deg,#06152c 0%,#102d55 58%,#0a1c37 100%)}
main{position:relative;overflow:hidden;width:100%;max-width:580px;margin:clamp(12px,5vh,56px) auto;padding:clamp(24px,4.7vw,36px);background:#fff;border:1px solid #dae5f1;border-radius:24px;box-shadow:0 24px 64px #010f2570,0 3px 12px #0619341c}main:before{content:'';position:absolute;inset:0 0 auto;height:4px;background:linear-gradient(90deg,#1260af,#22a5d6)}
.back-link{display:inline-flex;align-items:center;gap:9px;min-height:40px;padding:8px 13px;color:#19476e;background:#f1f6fc;border:1px solid #d8e5f3;border-radius:11px;font-weight:750;font-size:14px;line-height:1.3;text-decoration:none;transition:background-color .15s,border-color .15s}.back-link:hover{background:#e6f1fc;border-color:#b9d3ed;text-decoration:none}.back-link .arrow{font-size:18px;line-height:1}
nav a{color:#155c9c!important;display:inline-block;min-height:44px;padding:8px 3px}select:focus-visible{outline:3px solid #3b82f6;outline-offset:3px}
a:focus-visible,input:focus-visible,button:focus-visible,btn-yappy:focus-visible{outline:3px solid #3b82f6;outline-offset:3px}
.eyebrow{margin:28px 0 7px!important;color:#42688b;font-size:12px;font-weight:800;letter-spacing:.065em;text-transform:uppercase}
h1{font-size:clamp(27px,4.2vw,35px);line-height:1.2;letter-spacing:-.035em;color:#102b4d;margin:0 0 10px;font-weight:850}
.intro{color:#526881;line-height:1.55;margin:0 0 24px;font-size:15px}
#quote{padding:18px 20px;background:#eff6ff;border:1px solid #d2e3f5;border-radius:15px;color:#0b396d;font-weight:850;font-size:clamp(18px,3vw,22px);letter-spacing:-.012em;margin:0 0 25px}
#checkout{min-width:0}
label{display:block;margin:0 0 9px;color:#183554;font-weight:750;font-size:15px}
input{font:inherit;width:100%;min-width:0;min-height:52px;padding:12px 15px;border:1px solid #b6c7d9;border-radius:12px;background:#fff;color:#102b4d;box-sizing:border-box;margin:0 0 12px;box-shadow:inset 0 1px 2px #102b4d08}
input::placeholder{color:#60738a}
#checkout .hint{font-size:13px;line-height:1.45;color:#50657e;margin:0 0 16px}
btn-yappy{display:block;width:100%;min-height:52px;margin:12px 0 18px}
#message:not(:empty){margin:16px 0;padding:13px 15px;color:#153b65;background:#eaf3ff;border-left:4px solid #2371c2;border-radius:9px;line-height:1.5;overflow-wrap:anywhere}
button{font:inherit;cursor:pointer;min-height:48px;padding:11px 17px;border:1px solid #afc7e4;border-radius:11px;background:#eaf3ff;color:#173a68;font-weight:750}
button:hover{background:#dbeafe}
.hidden{display:none!important}
@media(max-width:600px){body{padding:12px}main{margin:14px auto;border-radius:19px;padding:22px 18px}h1{font-size:28px}#quote{padding:16px 17px}btn-yappy{margin-top:14px}.eyebrow{margin-top:24px!important}.back-link{font-size:14px}}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{scroll-behavior:auto!important;transition:none!important}}
${pagaditoOptionStyles}</style><script type="module" src="${cdn}"></script></head><body><main><a class="back-link" href="/panel"><span class="arrow" aria-hidden="true">←</span><span>Volver a Mi cuenta</span></a><p class="eyebrow">Direcciones 507/LATAM · Panamá</p><h1>Pago de tu dirección</h1><p class="intro">${pagaditoCommercial?'Confirma los datos y elige cómo pagar.':'Confirma los datos antes de continuar con Yappy.'}</p><div id="modeField" class="hidden"><label for="purchaseMode">Modalidad de pago</label><select id="purchaseMode" style="display:block;width:100%;min-height:48px;font:inherit;padding:10px;border-radius:10px"><option value="ANNUAL">Pago anual completo</option><option value="INSTALLMENTS">Dos cuotas · vigencia anual</option></select></div><p id="quote">Consultando importe…</p><fieldset id="advertisingFields" class="hidden" style="border:1px solid #d2e3f5;border-radius:12px;padding:14px;margin:14px 0"><legend>Contenido publicitario</legend><label>Título<input id="adTitle" maxlength="100"></label><label>Descripción<textarea id="adText" maxlength="500" style="width:100%;min-height:90px;font:inherit"></textarea></label><label>Enlace HTTPS<input id="adLink" type="url" placeholder="https://"></label><label>Fotografía del Lugar<select id="adMedia" style="width:100%;min-height:44px;font:inherit"></select></label></fieldset><div id="checkout" class="hidden"><label for="alias">Celular registrado en Yappy</label><input id="alias" inputmode="numeric" maxlength="8" autocomplete="tel-national"><p class="hint">Escribe los ocho dígitos del celular asociado a tu cuenta Yappy.</p><label style="display:flex;gap:10px;align-items:flex-start;margin:16px 0"><input type="checkbox" id="purchaseTerms" style="width:22px;min-width:22px;min-height:22px"><span>Acepto las condiciones comerciales de esta compra, su importe y vigencia. Sin cobros automáticos.</span></label><nav style="font-size:14px">${legalLinks}</nav><btn-yappy theme="blue"></btn-yappy></div>${pagaditoSandbox?`<a class="back-link" style="display:flex;justify-content:center;margin:12px 0;min-height:52px" href="/panel/pagadito/sandbox/${id}">Pagar con Pagadito (Prueba)</a><p style="font-size:13px;color:#52657b">Sandbox: no se realizan cobros reales.</p>`:""}${pagaditoCommercial?'<div id="cardMethod" class="hidden">'+pagaditoPaymentButton('pay-pagadito')+pagaditoCertifiedBadge('m')+'</div>':''}<p id="message" role="status" aria-live="polite"></p><button type="button" id="refresh" class="hidden">Actualizar confirmación</button></main><script>
const $=id=>document.getElementById(id);
const addressId='${id}',q=$('quote'),m=$('message'),checkout=$('checkout'),refresh=$('refresh'),cardMethod=$('cardMethod');
const params=new URL(location.href).searchParams;
const advertising=params.get('advertising')==='1',renewal=params.get('renewal')==='1',second=params.get('installment')==='2';
const paymentAction=advertising?'advertising':second?'installment':renewal?'renewal':'payment';
const modeSelect=$('purchaseMode'),terms=$('purchaseTerms'),aliasInput=$('alias'),adFields=$('advertisingFields');
const quoteUrl='/v1/user/requests/'+addressId+'/'+paymentAction;
let cardRetry=false;
let orderId=params.get('order'),key=crypto.randomUUID(),busy=false,blocked=!!orderId,quoteVersion=0,retryReady=false,pollTimer=null,polls=0,currentQuote=null;
const setMethods=visible=>{
 checkout.classList.toggle('hidden',!visible||currentQuote?.paymentAvailable===false);
 cardMethod?.classList.toggle('hidden',!visible||(retryReady&&!cardRetry)||currentQuote?.cardAvailable===false);
};
try{aliasInput.value=sessionStorage.getItem('ad507YappyAlias:'+addressId)||'';}catch{}
aliasInput.oninput=()=>{try{sessionStorage.setItem('ad507YappyAlias:'+addressId,aliasInput.value);}catch{}};
if(advertising){
 modeSelect.replaceChildren(...[['PLACE_AD_30','30 días · $14.99'],['PLACE_AD_365','365 días · $161.89']].map(([value,label])=>new Option(label,value)));
}
const mode=()=>advertising?modeSelect.value:second?'SECOND_INSTALLMENT':renewal?'RENEWAL':currentQuote?.mode||modeSelect.value;
const pagadito=$('pay-pagadito');
if(pagadito)pagadito.onclick=()=>{if(!busy&&!blocked&&currentQuote)location.assign('/panel/pagadito/comercial/'+addressId+'?mode='+encodeURIComponent(mode()));};
const json=async(url,options)=>{const r=await fetch(url,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(25000),...options});return {r,v:await r.json()};};
const waitForPayment=()=>{
 clearTimeout(pollTimer);
 if(polls++<12)pollTimer=setTimeout(reconcile,5000);
};
function showConfirmation(payment){
 m.textContent=advertising?'Pago confirmado. Revisaremos tu publicidad antes de publicarla.':'Pago confirmado.';
 if(!advertising){
  const link=document.createElement('a');
  link.href=payment.publicUrl||'/panel';
  link.textContent=payment.publicUrl?' Abrir dirección':' Volver a Mi cuenta';
  m.append(link);
 }
}
async function state(){
 if(!orderId)return false;
 const {r,v}=await json('/v1/user/payments/'+orderId);
 if(!r.ok)throw Error();
 const payment=v.payment;
 blocked=true;
 cardRetry=paymentAction==='payment'&&(payment.cardDeclined===true||payment.cardUnsent===true||payment.cardSwitchAllowed===true);
 const retry=cardRetry||payment.resumeAllowed===true||(paymentAction==='payment'&&payment.retryAllowed===true);
 if(retry&&!retryReady)key=crypto.randomUUID();
 retryReady=retry;
 setMethods(false);adFields.classList.add('hidden');modeSelect.disabled=true;clearTimeout(pollTimer);
 refresh.classList.toggle('hidden',payment.status!=='PENDING'&&!payment.activationPending);
 if(payment.status==='PAID'){
  showConfirmation(payment);
  if(payment.activationPending)waitForPayment();
 }else if(retryReady){
  blocked=false;m.textContent=payment.cardDeclined?'Pago rechazado. Puedes intentar nuevamente con otra tarjeta o utilizar Yappy.':payment.cardUnsent?'El pago aún no se envió a Pagadito. Puedes elegir cómo pagar.':payment.resumeAllowed===true?'Tu pago aún no se ha enviado a Yappy. Puedes continuar con el pago.':'El intento anterior terminó sin pago. Puedes volver a intentar.';
 }else if(payment.status==='PENDING'){
  m.textContent='Pago pendiente de confirmación. Espera antes de volver a pagar.';
  waitForPayment();
 }else m.textContent='El pago no se completó. Si necesitas ayuda, consulta Mi cuenta.';
 return retryReady;
}
async function reconcile(){
 if(busy)return;
 try{
  if(!orderId){blocked=false;await init();return;}
  if(await state()){
   if(!currentQuote)await init();
   else{resetYappy();setMethods(true);if(advertising)adFields.classList.remove('hidden');}
  }
 }catch{setMethods(false);m.textContent='Aún estamos verificando el pago. Puedes volver a Mi cuenta mientras tanto.';refresh.classList.remove('hidden');waitForPayment();}
}
function bindYappy(button){
 const reset=()=>{if(button.isConnected)resetYappy();};
 button.addEventListener('eventClick',async()=>{
  if(busy)return;
  if(blocked||!currentQuote){if(orderId)await reconcile();else reset();return;}
  if(!terms.checked){m.textContent='Revisa y acepta las condiciones antes de pagar.';reset();terms.focus();return;}
  const alias=aliasInput.value.trim();
  if(!/^6[0-9]{7}$/.test(alias)){m.textContent='Introduce tu celular de ocho dígitos.';reset();aliasInput.focus();return;}
  if(typeof button.eventPayment!=='function'){m.textContent='Yappy aún no está disponible. Intenta nuevamente.';reset();return;}
  busy=true;modeSelect.disabled=true;polls=0;
  try{
   if(orderId&&!await state())return;
   setMethods(true);if(!cardRetry)cardMethod?.classList.add('hidden');
   const ad=advertising?{title:$('adTitle').value.trim(),text:$('adText').value.trim(),mediaId:$('adMedia').value,link:$('adLink').value.trim()}:null;
   if(ad&&(!ad.title||!ad.text||!ad.mediaId||!ad.link.startsWith('https://'))){
    m.textContent='Completa el contenido, el enlace HTTPS y la foto de la publicidad.';reset();return;
   }
   m.textContent='Preparando tu pago…';
   const {r,v}=await json(quoteUrl,{method:'POST',headers:{'content-type':'application/json','idempotency-key':key},
    body:JSON.stringify({alias,mode:mode()==='SECOND_INSTALLMENT'||mode()==='RENEWAL'?'ANNUAL':mode(),...(paymentAction==='payment'&&orderId&&retryReady?{resumeOrderId:orderId}:{}),legalAcceptance:{accepted:true,version:'${LEGAL_VERSION}'},...(advertising?{advertising:ad}:{})})});
   if(v.orderId){
    orderId=v.orderId;const url=new URL(location.href);url.searchParams.set('order',orderId);history.replaceState(null,'',url);
   }
   if(!r.ok&&!v.orderId&&r.status===400){
    m.textContent='Revisa los datos de pago e intenta nuevamente.';reset();setMethods(true);return;
   }
   if(!r.ok||v.amountCents!==currentQuote.amountCents||!v.button)throw Error(v.error);
   retryReady=false;blocked=true;
   button.eventPayment(v.button);
   m.textContent='Confirma el pago en Yappy.';
   refresh.classList.remove('hidden');
   waitForPayment();
  }catch(error){
   blocked=true;setMethods(false);reset();
   m.textContent=error.message==='PAYMENT_SECURITY_REVIEW_REQUIRED'?'Tu dirección necesita una revisión antes de pagar. Consulta Mi cuenta.':'Estamos verificando si tu pago se inició. Espera antes de volver a pagar.';
   refresh.classList.remove('hidden');waitForPayment();
  }finally{busy=false;modeSelect.disabled=blocked||!!orderId;}
 });
 for(const type of ['eventSuccess','eventError','eventClose'])button.addEventListener(type,reconcile);
}
function resetYappy(){const button=checkout.querySelector('btn-yappy'),replacement=button.cloneNode(false);button.replaceWith(replacement);bindYappy(replacement);}
bindYappy(checkout.querySelector('btn-yappy'));
modeSelect.onchange=()=>{terms.checked=false;if(!orderId&&!busy&&!blocked)init();};
async function init(){
 const version=++quoteVersion;currentQuote=null;setMethods(false);
 try{
  const {r,v}=await json(quoteUrl+'?mode='+encodeURIComponent(modeSelect.value));
  if(version!==quoteVersion)return;
  if(!r.ok){
   if(orderId){await reconcile();return;}
   throw Error();
  }
  currentQuote=v.quote;
  const amount=(currentQuote.amountCents/100).toFixed(2);
  q.textContent=(second?'Segunda cuota: $':renewal?'Renovación anual manual: $':currentQuote.mode==='INSTALLMENTS'?'Primera cuota: $':'Pago anual: $')+amount+' USD · '+(currentQuote.installments===2?'2 cuotas, total $'+(currentQuote.totalCents/100).toFixed(2)+' · ':'')+'Vigencia 12 meses · Sin cobro automático';
  if(currentQuote.mode==='INSTALLMENTS'&&currentQuote.secondDueDays)q.textContent+=' · Segunda cuota a los '+currentQuote.secondDueDays+' días de la activación.';
  if(second&&currentQuote.secondDueAt)q.textContent+=' · Vencimiento: '+new Intl.DateTimeFormat('es-PA',{dateStyle:'long',timeZone:'America/Panama'}).format(new Date(currentQuote.secondDueAt));
  $('modeField').classList.toggle('hidden',!(advertising||!second&&!renewal&&!currentQuote.orderId&&currentQuote.plan!=='RESIDENTIAL'&&currentQuote.modalitiesEnabled));
  if(advertising){
   q.textContent='Publicidad de Lugar · '+currentQuote.durationDays+' días · $'+amount+' USD · Pago único';
   adFields.classList.remove('hidden');
   if(!$('adMedia').options.length)for(const [i,image] of currentQuote.images.entries())$('adMedia').add(new Option('Fotografía '+(i+1),image.id));
  }
  orderId=orderId||currentQuote.orderId;
  if(orderId&&!await state())return;
  if(currentQuote.amountCents===0){m.textContent='Este plan no requiere pago.';return;}
  if(currentQuote.plan==='RESIDENTIAL'&&currentQuote.paymentAvailable===false){m.textContent='Residencial: tarifa anual US$14.99. Las nuevas contrataciones permanecen deshabilitadas; no se generará ningún cobro.';return;}
  if(currentQuote.paymentAvailable===false&&(!cardMethod||currentQuote.cardAvailable===false)){m.textContent='El pago aún no está disponible para este producto.';return;}
  setMethods(true);
  if(retryReady&&!cardRetry)cardMethod?.classList.add('hidden');
 }catch{if(version===quoteVersion){setMethods(false);q.textContent='No se pudo consultar el importe. Vuelve a tu panel.';}}
}
refresh.onclick=reconcile;
window.addEventListener('focus',()=>{if(orderId)reconcile();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&orderId)reconcile();});
init();
</script></body></html>`;
}
