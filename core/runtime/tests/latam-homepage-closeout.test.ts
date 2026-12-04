import {test,expect} from 'bun:test';
import {commercialEntryHtml,userPanelHtml} from '../user-panel';
import {bindLatamOverlays} from '../latam-presentation';
test('LATAM footer, five described plans and legal notice reuse existing content only',()=>{
 const html=commercialEntryHtml(true,new URL('https://direcciones.lat/'));
 expect(html).not.toContain('Direcciones507, presencia de Panamá');
 expect(html).not.toContain('Direcciones507 · Panamá');
 expect(html).toContain('AS Technologies');expect(html).toContain('id="modalPoliticas"');expect(html).toContain('data-latam-legal');
 expect(html.match(/data-latam-legal/g)!.length).toBeGreaterThanOrEqual(2);
 expect(html).toContain('href="https://wa.me/50765996532" target="_blank" rel="noopener noreferrer">Panamá: +507 6599 6532</a>');
 expect(html).toContain('href="mailto:soporte@direcciones507.com">soporte@direcciones507.com</a>');
 expect(html).toContain('<a href="https://wa.me/50670153453" target="_blank" rel="noopener noreferrer">Costa Rica: +506 7015 3453</a>');
 expect(html.match(/https:\/\/wa\.me\/50670153453/g)?.length).toBe(1);
 expect(html).not.toContain('href="#ayuda">Ayuda y soporte</a>');
 expect(html).toContain('galería de hasta 5 fotos');
 expect(userPanelHtml).not.toContain('latam-footer');
 for(const script of html.matchAll(/<script(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/g))expect(()=>new Function(script[1])).not.toThrow();
});
test('outside pointer closes Natalie, internal taps retain it and launcher can reopen',()=>{
 const listeners:any={};let opened=true,closed=0;
 const panel={classList:{contains:()=>opened},contains:(node:any)=>node==='inside'};
 const launcher={contains:(node:any)=>node==='launcher'};
 const close={click:()=>{opened=false;closed++;}};
 const doc={getElementById:(id:string)=>({natalieChat:panel,natalieLauncher:launcher,natalieClose:close}[id]??null),addEventListener:(key:string,fn:any)=>listeners[key]=fn,querySelectorAll:()=>[]};
 new Function('document','return ('+bindLatamOverlays.toString()+')()')(doc);
 listeners.pointerdown({target:'inside'});expect(opened).toBe(true);
 listeners.pointerdown({target:'launcher'});expect(opened).toBe(true);
 listeners.pointerdown({target:'outside'});expect(opened).toBe(false);expect(closed).toBe(1);
 opened=true;listeners.pointerdown({target:'inside'});expect(opened).toBe(true);
});

test('responsive homepage separates hero, country selection and balanced footer without duplicating controls',async()=>{
 const html=commercialEntryHtml(true,new URL('https://direcciones.lat/'));
 const count:Record<string,number>={};
 for(const selector of ['#commercialWelcome>.latam-hero>.latam-copy','#commercialWelcome>.latam-hero>#latamArt','#commercialWelcome>#paises','.latam-footer>.latam-footer-inner>nav','#latamCreate','#commercialCountry','#natalieLauncher']){
  count[selector]=0;
  await new HTMLRewriter().on(selector,{element(){count[selector]++;}}).transform(new Response(html)).text();
  expect(count[selector]).toBe(1);
 }
 expect(html).toContain('#commercialWelcome .latam-copy{display:contents}');
 expect(html).not.toContain('Todo lo incluido en Negocio Gratis, código con nombre, redes sociales, código postal, zona postal y estadísticas.');
 expect(html).toContain('Dirección Temporal');
 expect(html).toContain('US$24.99 al año o 2 cuotas de US$15.00');
 const countries:string[]=[];
 await new HTMLRewriter().on('[data-commercial-country]',{element(e){countries.push(e.getAttribute('data-commercial-country')!);}}).transform(new Response(html)).text();
 expect(countries).toEqual(['PA','CO','CR','GT','SV','HN','NI','MX']);
 expect(html.match(/id="latamAccess"/g)?.length).toBe(1);
});

test('both homepages use the current shared Direcciones LATAM social profiles',async()=>{
 const {readFileSync}=await import('node:fs');
 const pages=[readFileSync(new URL('../../../index.html',import.meta.url),'utf8'),commercialEntryHtml(true,new URL('https://direcciones.lat/'))];
 const expected=["https://www.instagram.com/direccioneslatam/","https://www.tiktok.com/@direccioneslatam","https://www.facebook.com/share/1K5ofVtKLX/"];
 for(const html of pages){
  expect(html).toContain('AS Technologies');
  expect(html).not.toContain('AD507 Technology');expect(html).not.toContain('AD507 Technologies');
  for(const href of expected)expect(html).toContain('href="'+href+'"');
  for(const obsolete of ['https://instagram.com/direcciones507','https://tiktok.com/@direcciones507','18ezKyzYvg','1GWvNrt6RP'])expect(html).not.toContain(obsolete);
 }
});
