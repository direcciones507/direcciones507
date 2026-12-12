import adminScript from './admin-client.js' with { type: 'text' };
import style from './nature.css' with { type: 'text' };
import script from './nature-client.js' with { type: 'text' };
import { countryConfiguration, INITIAL_COUNTRIES } from '../country-configuration';
import { business, commercialSections, marketPath, models, origin, type Model, type Page, type Palette, type Photo, type Section } from './model';

export const assets = {
  '/rank-rent/admin.js': { body: adminScript, type: 'text/javascript' },
  '/rank-rent/nature.css': { body: style, type: 'text/css' },
  '/rank-rent/nature.js': { body: script, type: 'text/javascript' },
} as const;

export function escape(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]!);
}
export function shell(title: string, body: string, options: {
  palette?: Palette; model?: Model; description?: string; canonical?: string; image?: string; schema?: object; analytics?: boolean; admin?: boolean;
} = {}) {
  const { description, canonical, image, schema } = options;
  return '<!doctype html><html lang="es" data-palette="' + (options.palette ?? 'forest') + '" data-model="' + (options.model ?? 'nature-cinematic') + '"><head>' +
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<title>' + escape(title) + '</title>' +
    '<meta name="robots" content="' + (canonical ? 'index,follow' : 'noindex,nofollow') + '">' +
    (description ? '<meta name="description" content="' + escape(description) + '">' : '') +
    (canonical ? '<link rel="canonical" href="' + escape(canonical) + '">' +
      Object.entries({ title, description, url: canonical, type: 'website', image }).filter(([, v]) => v)
        .map(([key, value]) => '<meta property="og:' + key + '" content="' + escape(value) + '">').join('') : '') +
    (schema && canonical ? '<script type="application/ld+json">' + JSON.stringify(schema).replaceAll('<', '\\u003c') + '</script>' : '') +
    '<link rel="stylesheet" href="/rank-rent/nature.css">' +
    (options.analytics ? '<script defer src="/assets/legal-consent.js"></script>' : '') + '<script defer src="/rank-rent/nature.js"></script>' + (options.admin ? '<script defer src="/rank-rent/admin.js"></script>' : '') + '</head><body>' +
    '<a class="skip" href="#principal">Saltar al contenido</a>' + body + '</body></html>';
}
export function html(body: string, isPublic = false, status = 200) {
  return new Response(body, { status, headers: {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
    'x-robots-tag': isPublic ? 'index, follow' : 'noindex, nofollow',
    'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' https:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
  } });
}
export function paletteSelect(value: Palette = 'forest', name = 'palette', model: Model = 'nature-cinematic') {
  return '<label>Paleta <select data-palette-select name="' + escape(name) + '">' +
    Object.entries(models[model].palettes).map(([key, label]) => '<option value="' + key + '"' + (key === value ? ' selected' : '') + '>' + label + '</option>').join('') +
    '</select></label>';
}
export function navigation(links: [string, string][] = []) {
  return '<nav class="top" aria-label="Navegación principal"><b><a href="/">Direcciones LATAM</a></b>' +
    (links.length ? '<button id="burger" type="button" hidden aria-expanded="false" aria-controls="rank-rent-nav">Menú</button>' +
      '<ul id="rank-rent-nav">' + links.map(([href,label]) => '<li><a href="' + escape(href) + '">' + escape(label) + '</a></li>').join('') + '</ul>' : '') +
    '</nav>';
}
function illustration() {
  const layers = [[.06,420], [.1,520], [.16,620], [.28,720]];
  return '<svg viewBox="0 0 1200 800" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' +
    layers.map(([opacity, y], i) => '<g class="ly ly-' + i + '"><path d="M0 ' + y + 'L160 ' + (y-170) +
      'L300 ' + (y-60) + 'L470 ' + (y-220) + 'L700 ' + (y-70) + 'L900 ' + (y-190) +
      'L1200 ' + (y-40) + 'V800H0Z" fill="var(--on)" opacity="' + opacity + '"/></g>').join('') + '</svg>';
}
function image(value: Photo, className = 'art', eager = false) {
  return '<img class="' + className + '" src="' + escape(value.url) + '" alt="' + escape(value.alt) +
    '" loading="' + (eager ? 'eager" fetchpriority="high' : 'lazy') + '" decoding="async">';
}
function entries(items: Section[]) {
  return items.map(item => '<article class="fd" data-reveal><h3>' + escape(item.title) + '</h3><p>' + escape(item.body) + '</p></article>').join('');
}
function gallery(photos: Photo[], id = 'galeria') {
  if (!photos.length) return '';
  return '<section id="' + id + '" class="s wrap sec" data-gallery><h2>Galería</h2>' +
    '<ul class="gallery-fallback">' + photos.map(photo => '<li>' + image(photo) + '</li>').join('') + '</ul>' +
    '<div class="gal" hidden><div><div class="stage" tabindex="0" role="region" aria-label="Galería de fotos">' +
    '<button type="button" class="pv" aria-label="Foto anterior">‹</button><button type="button" class="nx" aria-label="Foto siguiente">›</button>' +
    '</div><p class="cap" aria-live="polite"></p></div><div class="thumbs">' +
    photos.map((photo, i) => '<button type="button" data-photo aria-label="Mostrar foto ' + (i + 1) + '">' + image(photo) + '</button>').join('') +
    '</div></div></section>';
}
export function amount(page: Page) {
  return page.monthly_cents == null ? 'Precio pendiente de aprobación' :
    new Intl.NumberFormat('es', { style: 'currency', currency: page.currency, currencyDisplay: 'code', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(page.monthly_cents / 100) + ' al mes';
}
export function rentalOffer(page: Page) {
  return '<aside class="rent s" id="alquiler"><div class="wrap in2"><div><h2>Cómo funciona</h2>' +
    '<p>Solicita el alquiler con tu cuenta de Direcciones LATAM. El equipo confirma disponibilidad, plazo y condiciones antes de habilitar tu acceso.</p>' +
    '<h3>Personaliza la página</h3><p>Presenta tu negocio con tus fotografías, catálogo y horarios. Puedes cambiar el modelo y la paleta en Mi Panel. La dirección web y la guía editorial se conservan.</p>' +
    '<h3>Beneficios comerciales</h3><p>Reúne tus servicios y canales de contacto en una página que puedes compartir con tus clientes.</p></div>' +
    '<div><h3>Condiciones del alquiler</h3><p><strong>' + escape(amount(page)) + '</strong></p>' +
    '<p>La solicitud está sujeta a confirmación. La tarifa, la vigencia y la renovación se acuerdan antes de activar el alquiler. El acceso de edición dura mientras la asignación esté activa.</p>' +
    '<a class="btn" href="' + marketPath + page.id + '/">Alquila esta página</a></div></div></aside>';
}
function questions(items: Section[]) {
  return items.map(item => '<details><summary>' + escape(item.title) + '</summary><p>' +
    escape(item.body) + '</p></details>').join('');
}
// Derive public metadata from the active assignment on every render, without
// changing the editorial record, route or canonical. Respect hidden sections.
function landingMetadata(page: Page, tenant: ReturnType<typeof business> | null, canonical: string | undefined, cover: Photo | undefined) {
  const title = tenant?.name ? tenant.name + ' | ' + page.title.split(' | ')[0] : page.title;
  const visible = (key: keyof typeof commercialSections) => !!tenant && !tenant.hidden.includes(key);
  const clean = (value: string, max: number) => {
    const normalized = value.replace(/\s+/g, ' ').trim();
    return normalized.length > max ? normalized.slice(0, max - 1).trimEnd() + '…' : normalized;
  };
  const parts: string[] = [];
  if (tenant && visible('contact')) {
    if (tenant.location) parts.push('Ubicación: ' + clean(tenant.location, 90));
    if (tenant.phone) parts.push('Contacto: ' + tenant.phone);
    else if (tenant.whatsapp) parts.push('WhatsApp: +' + tenant.whatsapp);
    if (tenant.hours) parts.push('Horario: ' + clean(tenant.hours, 70));
  }
  if (tenant && visible('services') && tenant.services.length) parts.push('Servicios: ' + clean(tenant.services.map(item => item.title).join(', '), 70));
  if (tenant && visible('products') && tenant.products.length) parts.push('Productos: ' + clean(tenant.products.map(item => item.title).join(', '), 70));
  if (!parts.length && tenant && visible('profile') && tenant.intro) parts.push(clean(tenant.intro, 300));
  const description = parts.length ? clean(parts.join('. ') + '.', 320) : page.description;
  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org', '@type': 'WebPage', name: title, description,
    inLanguage: 'es', url: canonical, ...(cover ? { primaryImageOfPage: cover.url } : {}),
  };
  if (tenant?.name && canonical) {
    const types: Record<string, string> = {
      restaurantes: 'Restaurant', restaurante: 'Restaurant', cafeterias: 'CafeOrCoffeeShop',
      hoteles: 'Hotel', hotel: 'Hotel', barberias: 'HairSalon', talleres: 'LocalBusiness',
      bares: 'BarOrPub', clinicas: 'MedicalClinic', ferreterias: 'HardwareStore',
    };
    const entity: Record<string, unknown> = {
      '@type': Object.hasOwn(types, page.category) ? types[page.category] : 'LocalBusiness',
      name: tenant.name, url: canonical,
    };
    if (visible('profile') && tenant.logo) entity.logo = tenant.logo.url;
    if (visible('profile') && tenant.intro) entity.description = tenant.intro;
    if (visible('photos') && tenant.photos.length) entity.image = tenant.photos.map(photo => photo.url);
    if (visible('contact')) {
      if (tenant.location) entity.address = tenant.location;
      if (tenant.phone) entity.telephone = tenant.phone;
      else if (tenant.whatsapp) entity.telephone = '+' + tenant.whatsapp;
      const links = [tenant.website, ...tenant.socials.map(item => item.url)].filter(Boolean);
      if (links.length) entity.sameAs = links;
    }
    // Free-form hours remain in the snippet; do not invent structured schedules.
    schema.mainEntity = entity;
  }
  return { title, description, schema };
}
export function landing(page: Page, options: { preview?: boolean; palette?: Palette; model?: Model; embedded?: boolean; market?: boolean; related?: string; analytics?: boolean } = {}) {
  const { content } = page;
  const tenant = page.commercial_state === 'RENTED' && page.business ? business(page.business) : null;
  const model = options.model ?? tenant?.model ?? content.model;
  const photos = content.photos;
  const cover = (tenant && !tenant.hidden.includes('photos') ? tenant.photos[0] : null) ?? photos[0];
  const country = countryConfiguration(page.country).name;
  const location = [...new Set([page.locality, content.district, page.province, country].filter(Boolean))].join(', ');
  const title = tenant?.name ? tenant.name + ' | ' + page.title.split(' | ')[0] : page.title.split(' | ')[0];
  const heading = escape(title).replace(/(\S+)$/, '<em>$1</em>');
  const available = options.market && page.commercial_state === 'AVAILABLE' && page.editorial_state === 'PUBLISHED';
  const links: [string, string][] = [['#historia', 'La guía']];
  if (photos.length) links.push(['#galeria', 'Galería']);
  if (tenant) links.push(['#negocio', 'Negocio']);
  if (content.faq.length) links.push(['#faq', 'Preguntas']);
  const contactLinks = tenant ? [
    [tenant.whatsapp && 'https://wa.me/' + tenant.whatsapp, 'WhatsApp', 'WHATSAPP'],
    [tenant.phone && 'tel:' + tenant.phone, 'Teléfono', 'PHONE'],
    [tenant.map, 'Cómo llegar', 'DIRECTIONS'], [tenant.website, 'Sitio web'],
    ...tenant.socials.map(({ url, name }) => [url, name]),
  ].filter(([href]) => href).map(([href, label, event]) => '<a class="btn ghost" href="' + escape(href) +
    '"' + (event ? ' data-rank-event="' + event + '"' : '') + ' rel="noopener noreferrer">' + escape(label) + '</a>').join('') : '';
  const commercial = tenant ? {
    profile: tenant.logo || tenant.intro ? '<section class="s wrap sec"><h3>Presentación</h3>' +
      (tenant.logo ? image(tenant.logo, 'logo') : '') + '<p>' + escape(tenant.intro) + '</p></section>' : '',
    products: tenant.products.length ? '<section class="s wrap sec"><h3>Productos</h3><div class="svc">' + entries(tenant.products) + '</div></section>' : '',
    services: tenant.services.length ? '<section class="s wrap sec"><h3>Servicios del negocio</h3><div class="svc">' + entries(tenant.services) + '</div></section>' : '',
    photos: gallery(tenant.photos, 'fotos-negocio'),
    contact: tenant.location || tenant.hours || contactLinks ? '<section class="s wrap sec"><h3>Contacto y ubicación</h3><p>' +
      escape(tenant.location) + '</p><p>' + escape(tenant.hours) + '</p><div class="ctas">' + contactLinks + '</div></section>' : '',
    faq: tenant.faq.length ? '<section class="s wrap sec"><h3>' + escape(commercialSections.faq) + '</h3>' + questions(tenant.faq) + '</section>' : '',
  } : null;
  const canonical = options.preview ? undefined : origin + page.route;
  const palette = options.palette ?? tenant?.palette ?? content.palette;
  const metadata = landingMetadata(page, tenant, canonical, cover);
  return shell(metadata.title, navigation(links) +
    (options.preview && !options.embedded ? '<div class="panel-controls"><div class="wrap actions"><b>Vista previa</b>' + paletteSelect(palette, 'palette', model) + '</div></div>' : '') +
    '<main id="principal"' + (options.analytics ? ' data-rank-page="' + escape(page.id) + '"' : '') + '><header class="hero">' + (cover ? image(cover, 'hero-image', true) : illustration()) +
    '<div class="wrap copy"><span class="eyebrow">' + escape(location) + '</span><h1>' + heading + '</h1><p>' + escape(page.description) +
    '</p><div class="ctas"><a class="btn ghost" href="#historia">Explorar la guía <i aria-hidden="true">→</i></a>' +
    (tenant ? '<a class="btn" href="#negocio">Ver negocio</a>' : '') + '</div></div></header><div class="rank-layout">' +
    '<section id="historia" class="s wrap sec"><div class="' + (photos[1] ? 'story' : '') + '">' +
    (photos[1] ? '<div class="fig rv" data-reveal>' + image(photos[1]) + '</div>' : '') +
    '<div class="fd" data-reveal><h2>Planifica tu estadía</h2><p>' + escape(content.intro || page.description) + '</p></div></div>' +
    (content.sections.length ? '<div class="svc">' + entries(content.sections) + '</div>' : '') + '</section>' +
    (content.services.length ? '<section class="s band"><div class="wrap sec"><h2>Servicios</h2><ul class="acts">' +
      content.services.map(item => '<li><h3>' + escape(item.title) + '</h3><p>' + escape(item.body) + '</p></li>').join('') + '</ul></div></section>' : '') +
    gallery(photos) +
    (tenant && commercial ? '<section id="negocio" class="band"><header class="wrap tenant-header"><span class="eyebrow">Negocio asociado</span><h2>' +
      escape(tenant.name) + '</h2></header>' + tenant.order.filter(key => !tenant.hidden.includes(key)).map(key => commercial[key]).join('') + '</section>' : '') +
    (content.faq.length ? '<section class="s wrap sec" id="faq"><h2>Preguntas frecuentes</h2>' + questions(content.faq) + '</section>' : '') +
    '</div>' + (available ? rentalOffer(page) : '') + '</main>' +
    '<footer><div class="wrap g"><a href="/">Direcciones LATAM</a>' +
    (options.related ?? '') + (options.analytics ? '<button class="btn ghost" type="button" data-cookie-settings>Preferencias de privacidad</button>' : '') + '</div></footer>', {
      palette, model, description: metadata.description, canonical, image: cover?.url, analytics: options.analytics,
      schema: metadata.schema,
    });
}
export function marketplace(pages: Page[], search: URLSearchParams, pageNumber: number) {
  const cards = pages.slice(0, 24).map(page =>
    '<article class="card" data-palette-card data-model="' + page.content.model + '" data-palette="' + page.content.palette + '">' +
    (page.content.photos[0] ? image(page.content.photos[0]) : '') + '<h2>' + escape(page.title) + '</h2>' +
    '<small>' + escape([page.category.replaceAll('-', ' '), page.locality, page.province, countryConfiguration(page.country).name].filter(Boolean).join(' · ')) +
    ' · ' + escape(models[page.content.model].name) + '</small><p>' + escape(page.description) + '</p><b>' + escape(amount(page)) + '</b>' +
    (page.visits_last_30_days == null ? '' : '<small>' + escape(page.visits_last_30_days) +
      ' visitas registradas en 30 días · medición con consentimiento</small>') +
    paletteSelect(page.content.palette, 'palette', page.content.model) + '<div class="actions"><a class="btn ghost" data-preview href="' + marketPath + page.id +
    '/vista-previa/">Vista previa</a><a class="btn" href="' + marketPath + page.id + '/">Solicitar alquiler</a></div></article>').join('');
  const controls = [['q', 'Buscar'], ['province', 'Provincia'], ['locality', 'Localidad'], ['category', 'Categoría']];
  const filter = '<form class="filters" action="' + marketPath + '">' +
    '<label>País <select name="country"><option value="">Todos</option>' + INITIAL_COUNTRIES.map(code =>
      '<option value="' + code + '"' + (search.get('country') === code ? ' selected' : '') + '>' + countryConfiguration(code).name + '</option>').join('') +
    '</select></label>' + controls.map(([key, label]) => '<label>' + label + '<input name="' + key + '" value="' + escape(search.get(key)) + '"></label>').join('') +
    '<button class="btn">Filtrar</button></form>';
  const pagination = [[pageNumber - 1, 'Anterior'], [pageNumber + 1, 'Siguiente']].map(([number, label], i) => {
    if (i === 0 ? pageNumber <= 1 : pages.length <= 24) return '';
    const params = new URLSearchParams(search);
    params.set('page', String(number));
    return '<a class="btn ghost" href="?' + escape(params) + '">' + label + '</a>';
  }).join('');
  return shell('Alquilar una página | Direcciones LATAM', navigation() + '<main id="principal" class="pane wrap"><h1>Alquilar una página</h1>' +
    filter + '<div class="cards">' + (cards || '<p>No hay páginas disponibles para estos filtros.</p>') +
    '</div><nav class="actions" aria-label="Paginación">' + pagination + '</nav></main>',
    search.size ? {} : { canonical: origin + marketPath, description: 'Consulta las páginas comerciales disponibles para alquiler en Direcciones LATAM.' });
}
