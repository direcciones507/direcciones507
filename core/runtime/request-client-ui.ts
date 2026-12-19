import { addressEditScript } from './address-edit-ui';
// Read-only detail inside the existing account panel. Authorization stays server-side.
export const requestClientScript=addressEditScript+String.raw`
let requestDetailVersion=0;
async function openUserRequest(id,editing=false){
  if(!/^[a-f0-9-]{36}$/.test(id))return;
  const commercial=document.querySelector('.business-content-editor');
  if(commercial?.dataset.saving==='true'||document.querySelector('#requestDetail [data-address-saving="true"]'))return;
  commercial?.querySelector('[data-close]')?.click();
  document.querySelector('[data-request="'+id+'"]')?.querySelector('[data-address-save-status]')?.remove();
  const version=++requestDetailVersion,view=document.getElementById('requestDetail');
  document.getElementById('newRequestContent')?.classList.add('hidden');document.getElementById('requestForm')?.classList.add('hidden');const toggle=document.getElementById('toggleNewRequest');if(toggle&&typeof toggle.setAttribute==='function')toggle.setAttribute('aria-expanded','false');const chevron=document.getElementById('newRequestChevron');if(chevron)chevron.textContent='▾';
  view.classList.remove('hidden');view.replaceChildren();
  const close=document.createElement('button');close.type='button';close.textContent='Cerrar detalle';close.className='secondary';
  close.onclick=()=>{requestDetailVersion++;view.classList.add('hidden');document.querySelector('[data-request="'+id+'"]')?.focus()};view.append(close);
  const content=document.createElement('div');content.className='request-detail-body';content.textContent='Cargando solicitud…';view.append(content);
  view.scrollIntoView({block:'start',behavior:'smooth'});
  try{
    const response=await fetch('/v1/user/requests/'+id,{credentials:'same-origin',cache:'no-store'});
    if(!response.ok)throw Error();const {request:r}=await response.json();if(version!==requestDetailVersion)return;
    content.replaceChildren();const title=document.createElement('h2');title.className='detail-title';title.textContent=r.name;title.tabIndex=-1;content.append(title);
    const layout=document.createElement('div');layout.className='detail-layout';
    const facts=document.createElement('div');facts.className='detail-facts';
    const main=document.createElement('div');main.className='detail-main';
    const side=document.createElement('aside');side.className='detail-aside';
    layout.append(facts,main,side);content.append(layout);
    const labels={ACTIVE:'Activa',PENDING_REVIEW:'En revisión',DRAFT:'Borrador',SUSPENDED:'Suspendida',DISABLED:'Desactivada',ARCHIVED:'Archivada'};
    const add=(label,value)=>{if(value===undefined||value===null||value==='')return;const p=document.createElement('p'),b=document.createElement('strong');b.textContent=label+': ';p.append(b,document.createTextNode(String(value)));p.style.overflowWrap='anywhere';p.className='detail-line';facts.append(p)};
    const section=(label,target=main)=>{const h=document.createElement('h3');h.className='detail-section-title';h.textContent=label;target.append(h);return h};
    const safeHttps=value=>{try{const u=new URL(String(value));return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}};
    const safeResource=value=>{const raw=String(value??'');return raw.startsWith('/')&&!raw.startsWith('//')?raw:safeHttps(raw)};
    const phoneDigits=value=>String(value??'').replace(/[^0-9]/g,'');
    add('Tipo',({PLACE:'Lugar',BUSINESS:'Negocio',RESIDENTIAL:'Residencial'})[r.type]||r.type);add('Estado',r.billingExempt&&r.status==='DRAFT'?'Borrador administrativo':r.status==='ACTIVE'?'Activa':r.extras?.workflow==='PAYMENT_CONFIRMED'?'Pago confirmado, publicación pendiente':r.extras?.workflow==='PAYMENT_PENDING'?'Pendiente de pago':r.status==='PENDING_REVIEW'&&(!r.extras?.plan||['BUSINESS_FREE','PLACE'].includes(r.extras.plan))?'En revisión · Plazo de hasta 48 horas':labels[r.status]||r.status);
    add('Código',r.code||r.publicCode);add('Código público',r.publicCode&&r.publicCode!==r.code?r.publicCode:undefined);add('Nombre de código personalizado',r.extras?.namedCode);if(r.type==='PLACE'||r.extras?.plan==='BUSINESS_PREMIUM_PRO')add('Descripción',r.description);add('Referencia',r.reference);add('Ubicación',r.latitude+', '+r.longitude);
    add('Plan',r.planName||r.plan?.name||({RESIDENTIAL:'Residencial',BUSINESS_FREE:'Negocio Gratis',BUSINESS_PREMIUM:'Premium',BUSINESS_PREMIUM_PRO:'Premium Pro',PLACE:'Lugar'})[r.extras?.plan]||r.extras?.plan);add('Código postal',r.extras?.postalCode);
    if(r.type==='RESIDENTIAL'&&r.status==='ACTIVE'&&r.extras?.annualService?.startsAt&&r.ownerId){
      const path='/v1/user/requests/'+id+'/residential';
      for(const [href,label] of [[path,'Abrir dirección privada'],[path+'/qr.png','Descargar QR privado']]){
        const link=document.createElement('a');link.href=href;link.textContent=label;link.className='btn';side.append(link);
      }
    }
    add('País',countrySettings[r.countryCode||'PA']?.name||r.countryCode);add('Zona',Object.values(r.extras?.territory||{}).filter(Boolean).join(' · '));
    add('Teléfono',r.phone);add('Teléfono fijo',r.landlinePhone);add('Correo',r.extras?.email);add('Horario',r.hours);add('Descripción comercial',r.commercialDescription);
    const readyMedia=(r.media||[]).filter(m=>m.status==='READY');
    const logos=readyMedia.filter(m=>m.type==='LOGO');
    const photos=readyMedia.filter(m=>m.type!=='LOGO');
    const addMedia=(m,className,target)=>{const img=document.createElement('img');img.alt=m.type==='LOGO'?'Logotipo enviado':'Fotografía enviada';img.loading='lazy';img.className=className;img.src='/v1/user/requests/'+id+'/media/'+m.id;target.append(img)};
    if(logos.length){section('Logotipo');const row=document.createElement('div');row.className='detail-media-grid detail-media-logos';for(const m of logos)addMedia(m,'detail-logo',row);main.append(row)}
    if(photos.length){section('Fotografías');const row=document.createElement('div');row.className='detail-media-grid detail-media-photos';for(const m of photos)addMedia(m,'detail-photo',row);main.append(row)}
    if(r.latitude!=null&&r.longitude!=null){
      const map=document.createElement('a');map.textContent='Ver ubicación en Google Maps';map.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(r.latitude+','+r.longitude);map.target='_blank';map.rel='noopener';map.className='btn secondary';main.append(map);
      const waze=document.createElement('a');waze.textContent='Abrir ruta en Waze';waze.href='https://waze.com/ul?ll='+encodeURIComponent(r.latitude+','+r.longitude)+'&navigate=yes';waze.target='_blank';waze.rel='noopener';waze.className='btn secondary';main.append(waze);
    }
    const activePublic=!!(r.status==='ACTIVE'&&r.publicUrl&&['BUSINESS','PLACE'].includes(r.type)&&safeHttps(r.publicUrl));
    if(activePublic){
      section('Dirección pública',side);
      const open=document.createElement('a');open.href=safeHttps(r.publicUrl);open.textContent='Abrir dirección digital';open.target='_blank';open.rel='noopener';open.className='btn';side.append(open);
      const share=document.createElement('button');share.type='button';share.className='btn secondary';share.textContent='Compartir dirección';share.onclick=async()=>{try{if(navigator.share){await navigator.share({title:r.name||'Dirección digital',url:r.publicUrl});}else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(r.publicUrl);share.textContent='Enlace copiado';}else{window.prompt('Copia el enlace de tu dirección',r.publicUrl);}}catch{}};side.append(share);
      const canSaveContact=r.type==='BUSINESS'&&r.code&&(!r.extras?.migration||(r.review==='APPROVED'&&r.extras?.origin==='HISTORICAL_IMPORT'&&Array.isArray(r.extras?.migration?.photoProof)));
      if(canSaveContact){const vcf=document.createElement('a');vcf.href='/v1/addresses/'+encodeURIComponent(r.code)+'/contact.vcf';vcf.textContent='Guardar contacto';vcf.className='btn secondary';vcf.target='_blank';vcf.rel='noopener';side.append(vcf);}
      if(r.qrUrl){section('Código QR',side);const qr=document.createElement('img');qr.src=r.qrUrl;qr.alt='Código QR de la dirección digital';qr.className='detail-qr';side.append(qr);const hint=document.createElement('p');hint.className='detail-hint';hint.textContent='Escanéalo para abrir tu dirección digital.';side.append(hint);}
    }
    const socialLinks=(r.socials||[]).map(s=>({label:String(s.platform||'Red social'),href:safeHttps(s.url)})).filter(s=>s.href);
    if(socialLinks.length){section('Redes sociales',side);for(const s of socialLinks){const a=document.createElement('a');a.href=s.href;a.textContent=s.label;a.className='detail-social';a.target='_blank';a.rel='noopener noreferrer';side.append(a)}}
    let normalizedPhone=String(r.phone||''),normalizedLandline=String(r.landlinePhone||'');
    try{if(typeof prepareContacts==='function'){const contacts=prepareContacts(r.phone,r.landlinePhone,countrySettings?.[r.countryCode||'PA']?.prefix||'507');normalizedPhone=contacts.phone||normalizedPhone;normalizedLandline=contacts.landlinePhone||normalizedLandline}}catch{}
    const freeBusiness=r.type==='BUSINESS'&&r.extras?.plan==='BUSINESS_FREE';
    const waDigits=phoneDigits(normalizedPhone);
    if(waDigits){const wa=document.createElement('a');wa.href='https://wa.me/'+waDigits;wa.textContent='Escribir por WhatsApp';wa.className='btn secondary';wa.target='_blank';wa.rel='noopener noreferrer';side.append(wa)}
    if(r.phone&&!freeBusiness){const call=document.createElement('a');call.href='tel:'+normalizedPhone.replace(/[^0-9+]/g,'');call.textContent='Llamar por teléfono';call.className='btn secondary';side.append(call)}
    if(r.landlinePhone&&!freeBusiness){const call=document.createElement('a');call.href='tel:'+normalizedLandline.replace(/[^0-9+]/g,'');call.textContent='Llamar al teléfono fijo';call.className='btn secondary';side.append(call)}
    const business=r.businessContent;
    if(business&&(business.menu||(business.offers&&business.offers.length))){
      section('Productos y servicios');
      const menuUrl=safeResource(business.menu?.url);
      if(menuUrl){const menu=document.createElement('a');menu.href=menuUrl;menu.textContent=business.menu.kind==='catalog'?'Ver catálogo':'Ver menú';menu.className='btn secondary';menu.target='_blank';menu.rel='noopener noreferrer';main.append(menu)}
      for(const offer of business.offers||[]){
        const item=document.createElement('article');item.className='detail-offer';
        const imageUrl=safeResource(offer.image);
        if(imageUrl){const img=document.createElement('img');img.src=imageUrl;img.alt=offer.title||'Oferta';img.loading='lazy';img.className='detail-offer-image';item.append(img)}
        const h=document.createElement('h4');h.textContent=offer.title||'Oferta';item.append(h);
        if(offer.description){const p=document.createElement('p');p.textContent=offer.description;item.append(p)}
        main.append(item);
      }
    }

    if(r.type==='BUSINESS'&&r.status==='DRAFT'&&r.extras?.plan==='BUSINESS_PREMIUM_PRO'&&r.extras?.workflow==='PAYMENT_PENDING'&&!r.extras?.migration){
      const preview=document.createElement('a');preview.className='btn';preview.href='/v1/user/requests/'+id+'/preview';
      preview.target='_blank';preview.rel='noopener noreferrer';preview.textContent='Ver vista previa';main.append(preview);
    }
    if(!r.billingExempt&&(r.extras?.workflow==='PAYMENT_PENDING'||(r.extras?.founderCheckoutReview===true&&r.status==='PENDING_REVIEW'&&r.review==='APPROVED')||(r.status==='PENDING_REVIEW'&&!r.review&&(!r.extras?.workflow||r.extras.workflow==='PAYMENT_PENDING')))&&(r.countryCode==='PA'||r.extras?.plan==='BUSINESS_PREMIUM_PRO')&&['BUSINESS_PREMIUM','BUSINESS_PREMIUM_PRO','RESIDENTIAL'].includes(r.extras?.plan)){
      const pay=document.createElement('a');pay.className='btn';pay.href='/panel/payments/'+id;pay.textContent='Ir al pago';pay.style.cssText='display:flex;width:fit-content;max-width:100%;align-items:center;justify-content:center;clear:both;margin:16px 0 12px;padding:12px 18px;font-weight:750';main.append(pay);
      const note=document.createElement('p');note.className='muted';note.textContent='El pago se confirma cuando el proveedor lo notifica al sistema. No se activará la dirección antes de esa confirmación.';main.append(note);
    }
    if(!r.billingExempt&&r.type==='PLACE'&&r.status==='ACTIVE'&&!r.extras?.migration&&r.countryCode==='PA'){
      const ad=document.createElement('a');ad.className='btn';ad.href='/panel/payments/'+id+'?advertising=1';ad.textContent='Publicidad: $14.99 / 30 días o $161.89 / 365 días';main.append(ad);
      add('Estado de publicidad',r.extras?.adService?.status||'Sin contratar');if(r.extras?.adService?.endsAt)add('Publicidad vigente hasta',new Date(r.extras.adService.endsAt).toLocaleString('es-PA'));
    }
    const service=r.extras?.annualService;
    if(!r.extras?.migration&&service?.policy==='annual-manual-20261113'&&service.endsAt){
      add('Vigencia anual hasta',new Date(service.endsAt).toLocaleString('es-PA'));add('Servicios comerciales',r.commercialService?.expired||service.paymentHold===true?'Dirección desconectada':r.commercialService?.effectivePlan==='BUSINESS_FREE'?'Ficha básica · beneficios comerciales inactivos':'Plan efectivo: '+(r.commercialService?.effectivePlan||service.plan));add('Renovación','Manual. Sin cobros automáticos.');if(r.commercialService?.graceEndsAt)add('Gracia anual hasta',new Date(r.commercialService.graceEndsAt).toLocaleString('es-PA'));
      if(!r.billingExempt&&r.status==='ACTIVE'&&(r.countryCode==='PA'||r.extras?.plan==='BUSINESS_PREMIUM_PRO')){
        if(service.mode==='INSTALLMENTS'&&!service.fullyPaid&&Date.parse(service.endsAt)>Date.now()){const second=document.createElement('a');second.className='btn';second.href='/panel/payments/'+id+'?installment=2';second.textContent='Revisar segunda cuota';main.append(second);add('Segunda cuota vence',service.secondDueAt?new Date(service.secondDueAt).toLocaleString('es-PA'):'Pendiente');}
        if(service.mode!=='INSTALLMENTS'||service.fullyPaid||Date.parse(service.endsAt)<=Date.now()){const renew=document.createElement('a');renew.className='btn';renew.href='/panel/payments/'+id+'?renewal=1';renew.textContent='Revisar renovación anual';main.append(renew);}
      }
    }
    if(r.canPublish){const publish=document.createElement('button');publish.type='button';publish.className='btn';publish.textContent='Publicar gratuitamente';publish.onclick=async()=>{publish.disabled=true;try{const response=await fetch('/v1/admin/requests/'+id+'/publish',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:'{}'});if(!response.ok)throw Error();await load();await openUserRequest(id);}catch{publish.disabled=false;publish.textContent='Reintentar publicación';}};main.append(publish);}
    // The detail endpoint grants canEdit on historical imports only to ADMIN.
    // Use the existing ADMIN editor and its server-side role checks for that case.
    const historicalAdmin=!!(r.extras?.migration&&r.canEdit===true);
    const editButton=mountAddressEditor(content,r,historicalAdmin,async()=>{await load();requestDetailVersion++;view.classList.add('hidden');view.replaceChildren();const card=document.querySelector('[data-request="'+id+'"]');const notice=document.createElement('p');notice.dataset.addressSaveStatus='true';notice.setAttribute('role','status');notice.tabIndex=-1;notice.textContent='Cambios guardados correctamente.';if(card){card.querySelector('[data-address-save-status]')?.remove();card.querySelector('.address-actions').after(notice);notice.focus({preventScroll:true});card.scrollIntoView({block:'nearest'});}else{const message=document.getElementById('message');if(message)message.textContent=notice.textContent;}});if(editing&&editButton)editButton.click();else if(editing&&!editButton){const note=document.createElement('p');note.setAttribute('role','status');note.textContent=r.extras?.migration?'Esta dirección histórica requiere permiso de administrador y una publicación activa para editarse.':'La edición no está disponible para esta dirección.';content.append(note);}
    title.focus({preventScroll:true});
  }catch{if(version===requestDetailVersion)content.textContent='No se pudo cargar la solicitud. Cierra el detalle e intenta nuevamente.'}
}
document.getElementById('addresses').addEventListener('click',async e=>{
  const archive=e.target.closest('[data-archive-request]');
  if(archive){
    e.preventDefault();e.stopPropagation();
    const id=archive.dataset.archiveRequest,card=archive.closest('[data-request]');
    if(!/^[a-f0-9-]{36}$/.test(id))return;
    const label=card?.querySelector('.address-name')?.textContent||'esta solicitud';
    if(!confirm('¿Retirar «'+label+'» de forma permanente? Desaparecerá de Mi cuenta y, si estaba publicada, su enlace y QR dejarán de abrir la ficha. Los pagos realizados no se reembolsan automáticamente. Esta acción no se puede deshacer desde tu cuenta.'))return;
    const message=document.getElementById('message');
    archive.disabled=true;archive.textContent='Eliminando…';
    try{
      const response=await fetch('/v1/user/requests/'+id+'/archive',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});
      if(!response.ok)throw Error('ARCHIVE_FAILED');
      card?.remove();
      const detail=document.getElementById('requestDetail');if(detail){requestDetailVersion++;detail.classList.add('hidden');}
      const grid=document.getElementById('addresses');
      if(!grid.querySelector('.address-card'))document.getElementById('addressSection')?.classList.add('hidden');
      message.textContent='Dirección o solicitud retirada de Mi cuenta. Su enlace público, si existía, ha quedado desactivado.';
    }catch{
      archive.disabled=false;archive.textContent=card?.querySelector('.address-status')?.textContent==='Activa'?'Eliminar dirección':'Eliminar solicitud';
      message.textContent='No se pudo retirar. Actualiza Mi cuenta y vuelve a intentarlo; las fichas históricas requieren revisión del administrador.';
    }
    return;
  }
  const edit=e.target.closest('[data-edit-address]');if(edit){openUserRequest(edit.dataset.editAddress,true);return;}
  const copy=e.target.closest('[data-copy-code]');
  if(copy){
    copy.disabled=true;
    try{
      const code=copy.dataset.copyCode;
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(code);
      else{const input=document.createElement('textarea');input.value=code;input.style.cssText='position:fixed;left:-9999px';document.body.append(input);input.select();const ok=document.execCommand('copy');input.remove();copy.focus();if(!ok)throw Error()}
      document.getElementById('message').textContent='Código copiado.';
    }catch{document.getElementById('message').textContent='No se pudo copiar. Puedes seleccionar el código de la tarjeta.'}
    finally{copy.disabled=false}return;
  }
  // Analytics is an independent interactive section inside the address card.
  // Opening/closing its details or changing the period must never open request details.
  if(e.target.closest('.address-analytics'))return;
  const card=e.target.closest('[data-request]');
  if(card&&!e.target.closest('a')&&(!e.target.closest('button')||e.target.closest('[data-request-detail]')))openUserRequest(card.dataset.request);
});
`;
