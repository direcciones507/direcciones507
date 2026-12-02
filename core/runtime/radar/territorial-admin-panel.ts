/** Private, authenticated CORE ADMIN review page. No external scripts or automatic publication. */
export function renderRadarTerritorialAdminPanel(nonce:string):string {
 const key=nonce.replace(/[^a-f0-9]/gi,'');
 return \`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta name="robots" content="noindex,nofollow"><title>Revisión territorial | Radar ADMIN</title>
 <style nonce="\${key}">
 :root{color-scheme:dark;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b111c;color:#eef3ff}
 *{box-sizing:border-box}body{margin:0;padding:24px;min-height:100vh;background:radial-gradient(ellipse at top left,#162b37,#0b111c 60%)}
 main{max-width:1100px;margin:0 auto}a{color:#88d8fa}h1{margin:5px 0 10px;font-size:clamp(1.5rem,4vw,2.4rem);letter-spacing:-.04em}
 p{line-height:1.5}.muted{color:#aab8c8}.head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:24px}
 .eyebrow{text-transform:uppercase;letter-spacing:.15em;font-size:11px;color:#74d6e7;font-weight:700}
 .stats{display:flex;gap:12px;flex-wrap:wrap;margin:20px 0}.stat{background:#13202d;border:1px solid #2e4354;padding:13px 17px;border-radius:13px;min-width:140px}
 .stat strong{display:block;font-size:1.6rem}.stat small{color:#aab8c8}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr));gap:15px;margin-top:18px}
 article{background:#13202d;border:1px solid #2e4354;border-radius:16px;padding:17px;min-width:0}
 article h2{font-size:1.2rem;margin:0 0 7px;overflow-wrap:anywhere}
 .pill{display:inline-block;background:#38321c;color:#ffdb91;border:1px solid #6c5c27;border-radius:99px;font-size:12px;padding:4px 9px;margin:5px 0 10px}
 .links{display:flex;gap:15px;margin:11px 0 15px;font-size:14px}
 select,button{font:inherit;border-radius:10px;border:1px solid #466074;padding:10px;color:#f4f8ff;background:#202e3b}
 select{width:100%;margin:8px 0 10px}button{cursor:pointer}button:hover:not(:disabled){border-color:#87daff}button:disabled{opacity:.42;cursor:not-allowed}
 .primary{background:#117c99;border-color:#2bb8d7;font-weight:700}.small{font-size:13px;padding:9px}.danger{color:#ffb3b3;border-color:#6a3b40}
 .actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.verification{font-size:13px;display:flex;align-items:flex-start;gap:9px;margin:4px 0}
 .verification input{margin-top:4px}.message{margin:12px 0;color:#ffd595;min-height:22px}.state{font-size:13px;color:#aab8c8}
 @media(max-width:600px){body{padding:14px}.stats{gap:8px}.stat{flex:1;min-width:100px}.actions button{flex:1}}
 </style></head><body><main>
 <div class="head"><div><div class="eyebrow">Radar · Dirección territorial</div><h1>Negocios pendientes de revisión</h1><p class="muted">Comprueba el negocio y su pin antes de publicarlo. Ningún candidato se publica por una búsqueda automática.</p></div><button id="refresh" type="button">Actualizar lista</button></div>
 <div class="stats"><div class="stat"><strong id="count">...</strong><small>Por revisar</small></div><div class="stat"><strong id="budget">...</strong><small>Búsquedas reservadas este mes / 700</small></div></div>
 <div class="message" role="status" id="status"></div><section id="list" class="grid" aria-label="Candidatos territoriales"></section>
 </main><script nonce="\${key}">
 (function(){
 'use strict';
 const api='/v1/admin/radar',list=document.getElementById('list'),status=document.getElementById('status');
 const count=document.getElementById('count'),budget=document.getElementById('budget');
 const choices=[['','Selecciona categoría verificada'],['restaurant','Restaurante'],['fonda','Fonda'],['bar','Bar'],['nightclub','Discoteca'],['lounge','Lounge'],['karaoke','Karaoke'],['rooftop','Rooftop'],['cafe','Cafetería'],['pizza','Pizzería'],['fast-food','Comida rápida'],['bakery','Panadería']];
 async function post(body){const r=await fetch(api,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const data=await r.json().catch(()=>({error:'RESPUESTA_INVALIDA'}));if(!r.ok)throw new Error(data.error||data.status||'HTTP '+r.status);return data;}
 function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;}
 function link(label,url){const a=el('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
 function button(label,css,fn){const b=el('button',label,css);b.type='button';b.onclick=fn;return b;}
 function safeEvidence(url){try{const u=new URL(url);return u.protocol==='https:'?u.href:null;}catch{return null;}}
 function setStatus(message){status.textContent=message;}
 function draw(item){
  const box=el('article'),name=String(item.name||'Sin nombre'),sid=item.source_id;
  box.append(el('h2',name),el('span',item.activity_status==='active_candidate'?'Actividad con evidencia · verificar':'Ficha localizada · verificar actividad','pill'));
  const lat=Number(item.latitude),lon=Number(item.longitude);
  box.append(el('p','Pin: '+lat.toFixed(6)+', '+lon.toFixed(6),'state'));
  const links=el('div',undefined,'links');links.append(link('Ver pin en Google Maps','https://www.google.com/maps?q='+encodeURIComponent(lat+','+lon)));
  const evidence=safeEvidence(item.evidence_url);if(evidence)links.append(link('Abrir evidencia',evidence));box.append(links);
  const selector=el('select');selector.setAttribute('aria-label','Categoría para '+name);
  choices.forEach(([value,label])=>{const o=el('option',label);o.value=value;selector.append(o);});box.append(selector);
  const checked=el('label',undefined,'verification'),check=document.createElement('input');check.type='checkbox';checked.append(check,el('span','Confirmé el nombre, la existencia y la ubicación. Revisé la evidencia.'));box.append(checked);
  const actions=el('div',undefined,'actions');
  const approve=button('Aprobar y publicar','primary small',async()=>{
   if(!selector.value||!check.checked)return;
   if(!window.confirm('Publicar '+name+' en Radar como '+selector.selectedOptions[0].textContent+'?'))return;
   approve.disabled=true;try{await post({action:'territorial_approve_categorized',sourceId:sid,confirmName:name,category:selector.value,evidenceReviewed:true});setStatus(name+' publicado correctamente');await refresh();}catch(e){setStatus('No publicado: '+e.message);approve.disabled=false;}
  });
  approve.disabled=true;const verify=()=>approve.disabled=!check.checked||!selector.value;check.onchange=verify;selector.onchange=verify;
  actions.append(approve,button('Corregir pin','small',async()=>{
    const nlat=window.prompt('Latitud verificada',String(lat));if(nlat===null)return;
    const nlon=window.prompt('Longitud verificada',String(lon));if(nlon===null)return;
    const a=Number(nlat),b=Number(nlon);if(!Number.isFinite(a)||!Number.isFinite(b)||a===lat&&b===lon){setStatus('Coordenadas sin cambios o inválidas');return;}
    try{await post({action:'territorial_correct_coordinates',sourceId:sid,latitude:a,longitude:b});setStatus('Pin corregido; revisa otra vez antes de aprobar');await refresh();}catch(e){setStatus('No se corrigió el pin: '+e.message);}
  }),button('Descartar','small danger',async()=>{
   const reason=window.prompt('Motivo del descarte de '+name);if(!reason||!reason.trim())return;
   if(!window.confirm('¿Descartar '+name+' de la revisión?'))return;
   try{await post({action:'territorial_discard',sourceId:sid,reason:reason.trim()});setStatus(name+' descartado');await refresh();}catch(e){setStatus('No se descartó: '+e.message);}
  }));
  box.append(actions);return box;
 }
 async function refresh(){
  setStatus('Consultando pendientes...');list.replaceChildren();try{
   const [reviews,credits]=await Promise.all([post({action:'territorial_list'}),post({action:'territorial_budget'})]);
   const items=Array.isArray(reviews.items)?reviews.items:[];count.textContent=String(items.length);budget.textContent=String(credits.reserved??'?');
   if(!items.length)list.append(el('p','No hay negocios pendientes en esta revisión.','muted'));
   else items.forEach(item=>list.append(draw(item)));
   setStatus(items.length+' candidatos listados. Revisión y publicación exclusivamente manual.');
  }catch(e){setStatus('No se pudo consultar la revisión: '+e.message);}
 }
 document.getElementById('refresh').onclick=refresh;void refresh();
 })();
 </script></body></html>\`;
}
