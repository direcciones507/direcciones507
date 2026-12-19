import {test,expect} from 'bun:test';
import {userPanelPresentation,userPanelHtml,handleUserPanel,adminCreationHtml} from '../user-panel';

test('LATAM presentation changes display brand while Panama and execution logic retain their authority',()=>{
 const latam=userPanelPresentation(new URL('https://direcciones.lat/panel'));
 expect(latam).toContain('<title>Direcciones LATAM | Mi cuenta</title>');
 expect(latam).toContain('Aún no tienes Direcciones LATAM vinculadas.');
 expect(latam).toContain('Preparar Dirección LATAM de negocio');
 for(const host of ['direcciones507.com','cuenta.direcciones507.com'])expect(userPanelPresentation(new URL('https://'+host+'/panel'))).toBe(userPanelHtml);
 const scripts=(html:string)=>[...html.matchAll(/<script(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
 expect(scripts(latam).map(s=>s.replace('const commercialInitialCountry="PA";','').replaceAll('Aún no tienes Direcciones LATAM vinculadas.','Aún no tienes Direcciones507 vinculadas.').replaceAll('Preparar Dirección LATAM Residencial','Preparar Dirección507 Residencial').replaceAll('Preparar Dirección LATAM de negocio','Preparar Dirección507 de negocio'))).toEqual(scripts(userPanelHtml));
 expect(latam).toContain('id="send" type="button" disabled');
 expect(latam).toContain('https://direcciones507.com/assets/icon-192.png');
});

test('existing LATAM panel route applies display brand and preserves CSP nonce for every script',async()=>{
 const response=await handleUserPanel(new Request('https://direcciones.lat/panel'),{} as any,{currentUser:async()=>({id:'visual-test',roles:['CLIENT']})} as any);
 expect(response!.status).toBe(200);const html=await response!.text();expect(html).toContain('<h1>Mi cuenta</h1>');
 const csp=response!.headers.get('content-security-policy')!;let count=0;
 await new HTMLRewriter().on('script',{element(e){count++;expect(csp).toContain("'nonce-"+e.getAttribute('nonce')+"'");}}).transform(new Response(html)).text();
 expect(count).toBeGreaterThan(0);
});

test('owner map assets are narrowly allowed only on account panel',async()=>{
 const response=await handleUserPanel(new Request('https://direcciones.lat/panel'),{} as any,{currentUser:async()=>({id:'map-test',roles:['CLIENT']})} as any);
 const csp=response!.headers.get('content-security-policy')!;
 expect(csp).toContain('https://radar.direcciones.lat/radar/ui/vendor/leaflet.js');
 expect(csp).toContain('https://radar.direcciones.lat/radar/ui/vendor/leaflet.css');
 expect(csp).toContain("'nonce-");
 expect(csp).not.toContain("'unsafe-eval'");
});

test('anonymous shared panel stays on the panel behind Railway TLS and retains only a configured country',async()=>{
 for(const [country,expected]of [['CR','CR'],['https://evil.test','PA']]){
  const response=await handleUserPanel(new Request('http://direcciones.lat/panel?country='+encodeURIComponent(country)),{} as any,{currentUser:async()=>null} as any);
  expect(response!.status).toBe(200);
  expect(response!.headers.get('location')).toBeNull();
  expect(await response!.text()).toContain('const commercialInitialCountry='+JSON.stringify(expected)+';');
 }
});


test('Radar stays hidden by default and returns when its public visibility switch is enabled',()=>{
 const previous=process.env.AD507_RADAR_PUBLIC_ENABLED;
 try{
  for(const enabled of [false,true]){
   if(enabled)process.env.AD507_RADAR_PUBLIC_ENABLED='true';else delete process.env.AD507_RADAR_PUBLIC_ENABLED;
   for(const host of ['direcciones507.com','cuenta.direcciones507.com','direcciones.lat']){
    const html=userPanelPresentation(new URL('https://'+host+'/panel'));
    const position=(id:string)=>html.indexOf('id="'+id+'"');
    const radar=position('radarAccountSection');
    if(enabled){
     expect(radar).toBeGreaterThan(position('identity'));
     expect(radar).toBeLessThan(position('addressSection'));
     expect(radar).toBeLessThan(position('requestDetail'));
     expect(radar).toBeLessThan(position('actions'));
     expect(position('actions')).toBeLessThan(position('orderSection'));
     expect(html.match(/id="radarAccountSection"/g)).toHaveLength(1);
     expect(html).toContain('id="radarAccountItems"');
    }else{
     expect(radar).toBe(-1);
     expect(html).not.toContain('id="radarOwnerCreateButton"');
     expect(html).not.toContain('id="radarAccountItems"');
    }
    expect(html).not.toContain('<button id="refresh">Actualizar</button>');
    expect(html).toContain('id="toggleNewRequest"');
   }
  }
 }finally{
  if(previous===undefined)delete process.env.AD507_RADAR_PUBLIC_ENABLED;else process.env.AD507_RADAR_PUBLIC_ENABLED=previous;
 }
});

test('Dirección Temporal is integrated as one more modality in Crear nueva dirección',()=>{
 const previous=process.env.AD507_TEMPORARY_EVENTS_ENABLED;
 try{
  delete process.env.AD507_TEMPORARY_EVENTS_ENABLED;
  expect(userPanelPresentation(new URL('https://direcciones.lat/panel'))).not.toContain('id="temporary"');
  process.env.AD507_TEMPORARY_EVENTS_ENABLED='true';
  for(const host of ['direcciones507.com','cuenta.direcciones507.com','direcciones.lat']){
   const html=userPanelPresentation(new URL('https://'+host+'/panel'));
   const grid=html.slice(html.indexOf('<div id="newRequestContent"'),html.indexOf('<form id="requestForm"'));
   expect(grid).toContain('id="residential"');
   expect(grid).toContain('id="business"');
   expect(grid).toContain('id="place"');
   expect(grid).toContain('id="temporary"');
   expect(grid).toContain('Dirección Temporal');
   expect(grid).toContain('US$12.99');
   expect(grid).toContain('US$19.99');
   expect(html).not.toContain('<section class="card temporary-event-entry"');
   expect(html.match(/id="temporary"/g)).toHaveLength(1);
   expect(html).toContain("$('temporary')?.addEventListener('click',()=>location.assign('/panel/evento/nuevo'))");
  }
  const adminHtml=adminCreationHtml();
  expect(adminHtml).toContain('id="temporary"');
  expect(adminHtml).not.toContain('<section class="card temporary-event-entry"');
 }finally{
  if(previous===undefined)delete process.env.AD507_TEMPORARY_EVENTS_ENABLED;else process.env.AD507_TEMPORARY_EVENTS_ENABLED=previous;
 }
});

test('El botón Actualizar ya no se muestra pero el mecanismo interno de carga permanece',()=>{
 const html=userPanelPresentation(new URL('https://direcciones.lat/panel'));
 expect(html).not.toContain('<button id="refresh">Actualizar</button>');
 expect(html).not.toContain('Pulsa Actualizar');
 expect(html).toContain('async function load(){');
 expect(html).toContain("$('refresh')?.addEventListener('click',()=>{addressCursor=null;load()})");
});
