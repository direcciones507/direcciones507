import {expect,test} from 'bun:test';
import {marketplace,landing,amount} from '../rank-rent/render';

const page:any={
 id:'5f0c4c3c-0000-4000-8000-000000000001',route:'/panama/cabanas/boquete/',country:'PA',province:'Chiriquí',locality:'Boquete',category:'cabanas',
 title:'Cabañas en Boquete | Guía de alojamiento',description:'Encuentra qué considerar al elegir cabañas en Boquete, Chiriquí.',
 content:{model:'nature-cinematic',palette:'forest',keyword:'cabañas en Boquete',intro:'Introducción editorial.',district:'Boquete',sections:[],faq:[],services:[],photos:[{url:'https://example.test/portada.webp',alt:'Cabañas entre montañas'}]},
 revision:4,editorial_state:'PUBLISHED',commercial_state:'AVAILABLE',monthly_cents:12345,currency:'USD',business:null,visits_last_30_days:'42',
};

test('marketplace público presenta la nueva cabecera comercial, filtros y sección Cómo funciona',()=>{
 const html=marketplace([],new URLSearchParams(),1);
 expect(html).toContain('<body class="marketplace">');
 expect(html).toContain('Encuentra la página ideal para tu negocio');
 expect(html).toContain('brand-mark');
 expect(html).toContain('Direcciones LATAM</a>');
 expect(html).toContain('href="/"');
 expect(html).toContain('href="/panel"');
 expect(html).toContain('>Inicio<');
 expect(html).toContain('>Mi Panel<');
 expect(html.match(/class="market-field"/g)).toHaveLength(5);
 for(const name of ['q','country','province','locality','category'])expect(html).toContain('name="'+name+'"');
 expect(html).toContain('Buscar páginas');
 expect(html).toContain('Limpiar filtros');
 expect(html).toContain('Próximamente encontrarás nuevas páginas disponibles para tu negocio');
 expect(html).not.toContain('No encontramos páginas para tu búsqueda');
 expect(html).toContain('¿Cómo funciona?');
 for(const step of ['Encuentra una página para tu actividad comercial.','Explora su diseño y características.','Solicita su alquiler.','Personalízala desde Mi Panel una vez asignada.'])expect(html).toContain(step);
});

test('marketplace distingue inventario vacío de búsqueda sin coincidencias',()=>{
 const empty=marketplace([],new URLSearchParams(),1);
 expect(empty).toContain('Próximamente encontrarás nuevas páginas disponibles para tu negocio');
 const noMatch=marketplace([],new URLSearchParams('q=restaurante&country=PA'),1);
 expect(noMatch).toContain('No encontramos páginas para tu búsqueda');
 expect(noMatch).not.toContain('Próximamente encontrarás nuevas páginas disponibles para tu negocio');
 expect(noMatch).toContain('href="/alquilar-una-pagina/"');
});

test('marketplace muestra tarjetas comerciales con datos reales, acciones existentes y estadísticas solo cuando existen',()=>{
 const html=marketplace([page],new URLSearchParams(),1);
 expect(html).toContain('data-palette-card');
 expect(html).toContain('market-cover-img');
 expect(html).toContain('Cabañas en Boquete | Guía de alojamiento');
 expect(html).toContain('Boquete · Chiriquí · Panamá');
 expect(html).toContain('cabanas');
 expect(html).toContain(amount(page));
 expect(html).toContain('42 visitas registradas');
 expect(html).toContain('medición con consentimiento');
 expect(html).toContain('data-preview href="/alquilar-una-pagina/'+page.id+'/vista-previa/"');
 expect(html).toContain('href="/alquilar-una-pagina/'+page.id+'/">Solicitar alquiler</a>');
 expect(html).toContain('Vista previa');
 expect(html).toContain('Diseño <strong>Cinematic</strong>');
 expect(html).toContain('Páginas disponibles');
 const noStats=marketplace([{...page,visits_last_30_days:null,content:{...page.content,photos:[]}}],new URLSearchParams(),1);
 expect(noStats).not.toContain('visitas registradas');
 expect(noStats).not.toContain('market-cover-img');
 expect(noStats).toContain('market-cover-fallback');
});

test('la vista previa del marketplace conserva su sistema y mejora la barra de presentación',()=>{
 const html=landing(page,{preview:true,market:true,bodyClass:'marketplace-preview'});
 expect(html).toContain('<body class="marketplace-preview">');
 expect(html).toContain('Vista previa');
 expect(html).toContain('Explora el diseño y las características antes de solicitar el alquiler.');
 expect(html).toContain('Volver a las páginas');
 expect(html).toContain('href="/alquilar-una-pagina/"');
 expect(html).toContain('data-palette-select');
 expect(html).toContain('noindex,nofollow');
 expect(html).not.toContain('rel="canonical"');
});
