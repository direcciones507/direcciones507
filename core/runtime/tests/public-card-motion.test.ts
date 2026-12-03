import {test,expect} from 'bun:test';
import {publicCardPresentation,publicCardMotionStyle,publicCardMotionScript} from '../public-card-presentation';
import {renderNewPublicAddress} from '../new-address-publication';
function fixture(type='BUSINESS',code='BUSINESS_PREMIUM_PRO',historical=false){return {code:'AD507-N12345678',name:'Negocio de prueba',reference:'Frente al parque',description:'Descripción propia',commercialDescription:null,type,plan:{code,name:code==='BUSINESS_PREMIUM_PRO'?'Premium Pro':code==='BUSINESS_PREMIUM'?'Premium':'Negocio Gratis'},url:'https://direcciones.lat/AD507-N12345678/',coordinates:{latitude:8,longitude:-80},phone:'+50760000000',landlinePhone:null,hours:'8 a 4',socials:[],media:[],publication:null,extras:{countryCode:'PA',historical,postalCode:null}} as any;}
test('presentation preserves every original element and script after removing its own additions',()=>{
 const original='<html><head><title>Original</title></head><body><a id="maps" href="https://example.com/map" hidden>Mapa</a><script>const code="UNCHANGED";</script></body></html>';
 const result=publicCardPresentation(original);
 expect(result.replace('<body class="public-card-motion">','<body>').replace('<style id="new-public-card-motion">'+publicCardMotionStyle+'</style>','').replace('<script id="new-public-card-motion-script">'+publicCardMotionScript+'</script>','')).toBe(original);
 expect(()=>new Function(publicCardMotionScript)).not.toThrow();
 expect(publicCardMotionScript).not.toMatch(/fetch\(|XMLHttpRequest|localStorage|\.href\s*=|\.hidden\s*=|innerHTML|cloneNode/);
 expect(publicCardMotionStyle).not.toMatch(/\bdisplay\s*:/);
});
for(const [type,plan] of [['BUSINESS','BUSINESS_PREMIUM_PRO'],['BUSINESS','BUSINESS_PREMIUM'],['BUSINESS','BUSINESS_FREE'],['PLACE','PLACE']])test(plan+' receives only the visual layer and preserves descriptive gating',()=>{
 const html=renderNewPublicAddress(fixture(type,plan));
 expect(html).toMatch(/<body class="public-card-motion"(?: data-concept="cinematic")?>/);expect(html).toContain('id="new-public-card-motion"');
 expect(html).toContain('"descripcionComercial":'+(plan==='BUSINESS_PREMIUM_PRO'||type==='PLACE'?'"Descripción propia"':'null'));
 for(const id of ['btnGoogle','btnWaze','btnUber','btnWhats','btnQR','qrImg'])expect(html.match(new RegExp('id="'+id+'"','g'))?.length).toBe(1);
 for(const s of html.matchAll(/<script(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/g))expect(()=>new Function(s[1])).not.toThrow();
});
test('residential cards receive no commercial styling or motion',()=>{
 for(const record of [fixture('RESIDENTIAL','RESIDENTIAL'),fixture('RESIDENTIAL','RESIDENTIAL',true)]){
  const html=renderNewPublicAddress(record);expect(html).not.toContain('new-public-card-motion');expect(html).not.toContain('<body class="public-card-motion">');
 }
});

test('migrated commercial cards preserve historical controls and support a visual-only rollback',()=>{
 const previous = process.env.AD507_HISTORICAL_CARD_STYLE;
 try {
  const newBusiness = fixture();
  const newBusinessHtml = renderNewPublicAddress(newBusiness);
  for(const [type,plan] of [['BUSINESS','BUSINESS_PREMIUM_PRO'],['BUSINESS','BUSINESS_FREE'],['PLACE','PLACE']]){
   const record = fixture(type,plan,true);
   record.url = 'https://direcciones507.com/ad507-0012/';
   record.extras.historicalContact = type==='BUSINESS';
   delete process.env.AD507_HISTORICAL_CARD_STYLE;
   const cinematic = renderNewPublicAddress(record);
   expect(cinematic).toContain('<body class="public-card-motion" data-concept="cinematic" data-historical-card>');
   process.env.AD507_HISTORICAL_CARD_STYLE = 'classic';
   const classic = renderNewPublicAddress(record);
   expect(classic).not.toContain('new-public-card-motion');
   expect(classic).not.toContain('id="cinematic-commercial-card"');
   for(const html of [classic,cinematic]){
    expect(html).toContain('id="historical-card-fix"');
    expect(html).toContain('encodeURIComponent("'+record.url+'")');
    expect(html.includes('id="btnSaveContact"')).toBe(html===cinematic&&type==='BUSINESS');
    expect(html).toContain('"descripcionComercial":'+(plan==='BUSINESS_FREE'?'null':'"Descripción propia"'));
   }
   expect(renderNewPublicAddress(newBusiness)).toBe(newBusinessHtml);
  }
 } finally {
  if(previous===undefined) delete process.env.AD507_HISTORICAL_CARD_STYLE;
  else process.env.AD507_HISTORICAL_CARD_STYLE = previous;
 }
});

test('classic restores the original Place photo fallback and the Cinematic layer leaves all other payload data and scripts intact', () => {
 const photo = 'https://media.example.test/cover.jpg';
 const place = {...fixture('PLACE','PLACE'), media:[{type:'IMAGE',url:photo}]};
 const previous = process.env.AD507_COMMERCIAL_CARD_STYLE;
 try {
  process.env.AD507_COMMERCIAL_CARD_STYLE = 'classic';
  const classic = renderNewPublicAddress(place);
  expect(classic.includes('data-concept="cinematic"')).toBe(false);
  expect(classic.includes('"logo":"'+photo+'"')).toBe(true);
  delete process.env.AD507_COMMERCIAL_CARD_STYLE;
  const cinematic = renderNewPublicAddress(place);
  expect(cinematic.includes('data-concept="cinematic"')).toBe(true);
  expect(cinematic.includes('src="'+photo+'" alt="" fetchpriority="high"')).toBe(true);
  const scripts = (html:string) => [...html.matchAll(/<script[^>]*>[\s\S]*?<\/script>/g)]
    .map(match=>match[0]).filter(script=>!script.includes('id="cinematic-commercial-layout"'));
  expect(scripts(cinematic)).toEqual(scripts(classic.replace('"logo":"'+photo+'",','')));
  expect([...cinematic.matchAll(/<(?:title|meta|link)\b[^>]*>/g)].map(match=>match[0]))
    .toEqual([...classic.matchAll(/<(?:title|meta|link)\b[^>]*>/g)].map(match=>match[0]));
 } finally {
  if (previous === undefined) delete process.env.AD507_COMMERCIAL_CARD_STYLE;
  else process.env.AD507_COMMERCIAL_CARD_STYLE = previous;
 }
});
