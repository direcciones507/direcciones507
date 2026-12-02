import {test,expect} from 'bun:test';
import {renderNewPublicAddress} from '../new-address-publication';
const logo='https://direcciones.lat/v1/addresses/AD507-N123/media/logo';
const photo='https://direcciones.lat/v1/addresses/AD507-N123/media/photo';
function fixture(type='BUSINESS',plan='BUSINESS_FREE',media=[{type:'IMAGE',url:photo},{type:'LOGO',url:logo}]){return {code:'AD507-N123',name:'Nombre & negocio',reference:'Frente al parque',description:'Descripción propia',commercialDescription:null,type,plan:{code:plan,name:plan},url:'https://direcciones.lat/nombre-propio/',coordinates:{latitude:8,longitude:-80},phone:null,landlinePhone:null,hours:null,socials:[],media,publication:null,extras:{countryCode:'PA',historical:false,postalCode:null,publicCode:'nombre-propio'}} as any;}
for(const [type,plan] of [['BUSINESS','BUSINESS_FREE'],['BUSINESS','BUSINESS_PREMIUM'],['BUSINESS','BUSINESS_PREMIUM_PRO'],['PLACE','PLACE_FREE']])test(`${plan}: initial HTML prefers logo and contains consistent social metadata`,()=>{
 const head=renderNewPublicAddress(fixture(type,plan)).split('</head>')[0];
 expect(head).toContain(`<meta property="og:image" content="${logo}">`);
 expect(head).toContain(`<meta property="og:image:secure_url" content="${logo}">`);
 expect(head).toContain(`<meta name="twitter:image" content="${logo}">`);
 expect(head).toContain('<meta name="twitter:card" content="summary_large_image">');
 expect(head).toContain('<meta property="og:title" content="Nombre &amp; negocio, Panamá | Ubicación y cómo llegar">');
 expect(head).toContain('<link rel="canonical" href="https://direcciones.lat/nombre-propio/">');
 expect(head).toContain('<meta property="og:url" content="https://direcciones.lat/nombre-propio/">');
 expect(head).toContain('<meta property="og:description" content="');
 expect(head).toContain('Ubicación: Frente al parque, Panamá');
 expect(head).not.toContain('og:image:width');expect(head).not.toContain('og:image:height');
});
test('main photo and site image are fallbacks; residential policy remains unchanged',()=>{
 expect(renderNewPublicAddress(fixture('PLACE','PLACE_FREE',[{type:'IMAGE',url:photo}]))).toContain(`<meta property="og:image" content="${photo}">`);
 expect(renderNewPublicAddress(fixture('BUSINESS','BUSINESS_FREE',[]))).toContain('<meta property="og:image" content="https://direcciones.lat/assets/og-latam-map-v2.jpg">');
 const html=renderNewPublicAddress(fixture('RESIDENTIAL','RESIDENTIAL'));
 expect(html).toContain(`<meta property="og:image" content="${photo}">`);expect(html).toContain('og:image:width');expect(html).not.toContain('og:image:secure_url');
});
test('individual SEO: indexable emits JSON-LD, noindex omits it, robots meta follows policy',()=>{
 const rec=fixture('BUSINESS','BUSINESS_PREMIUM_PRO');rec.phone='+507 6000-0000';
 rec.publication={code:'AD507-N123',canonicalPath:'/',indexable:true,updatedAt:''};
 const html=renderNewPublicAddress(rec);
 const ld=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]);
 expect(ld['@type']).toBe('LocalBusiness');expect(ld.name).toBe('Nombre & negocio');expect(ld.telephone).toBe('+507 6000-0000');expect(ld.image).toBe(logo);
 expect(html).toContain('<meta name="robots" content="index, follow">');
 rec.publication.indexable=false;const no=renderNewPublicAddress(rec);
 expect(no).toContain('<meta name="robots" content="noindex, nofollow">');expect(no).not.toContain('ld+json');
});

test('new CORE SEO uses stored city and region for original and migrated records',()=>{
 const rec=fixture('BUSINESS','BUSINESS_PREMIUM_PRO');
 rec.extras.territory={region:'Veraguas',municipality:'Santiago',locality:'',city:'Santiago de Veraguas',sector:''};
 rec.publication={code:'AD507-N123',canonicalPath:'/',indexable:true,updatedAt:''};
 const html=renderNewPublicAddress(rec);
 expect(html).toContain('<title>Nombre &amp; negocio, Santiago de Veraguas | Ubicación y cómo llegar</title>');
 expect(html).toContain('<meta property="og:title" content="Nombre &amp; negocio, Santiago de Veraguas | Ubicación y cómo llegar">');
 const ld=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]);
 expect(ld.address.addressLocality).toBe('Santiago de Veraguas');
 expect(ld.address.addressRegion).toBe('Veraguas');
 rec.extras.territory.city='';
 expect(renderNewPublicAddress(rec)).toContain('Nombre &amp; negocio, Santiago, Veraguas | Ubicación y cómo llegar');
 rec.extras.historical=true;
 // A migrated address is historical by origin but is still served from CORE.
 expect(renderNewPublicAddress(rec)).toContain('Nombre &amp; negocio, Santiago, Veraguas | Ubicación y cómo llegar');
 rec.extras.territory=null;
 rec.name='Mora Truck Service';
 rec.url='https://direcciones507.com/ad507-moratruck/';
 const migrated=renderNewPublicAddress(rec);
 expect(migrated).toContain('<title>Mora Truck Service, Panamá | Ubicación y cómo llegar</title>');
 expect(migrated).toContain('<meta property="og:title" content="Mora Truck Service, Panamá | Ubicación y cómo llegar">');
 expect(migrated).toContain('<link rel="canonical" href="https://direcciones507.com/ad507-moratruck/">');
 expect(migrated).not.toContain('Dirección AD507-');
});
