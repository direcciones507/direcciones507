import { landingSeo } from './seo';
import adminScript from './admin-client.js' with { type: 'text' };
import admin from './admin.css' with { type: 'text' };
import market from './marketplace.css' with { type: 'text' };
import design from './design.css' with { type: 'text' };
import style from './nature.css' with { type: 'text' };
import script from './nature-client.js' with { type: 'text' };
import { countryConfiguration, INITIAL_COUNTRIES } from '../country-configuration';
import { acceptedPalettes, business, commercialSections, marketPath, models, origin, type Model, type Page, type Palette, type Photo, type Section } from './model';

export const assets = {
  '/rank-rent/admin.js': { body: adminScript, type: 'text/javascript' },
  '/rank-rent/nature.css': { body: style + design + admin + market, type: 'text/css' },
  '/rank-rent/nature.js': { body: script, type: 'text/javascript' },
} as const;

export function escape(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]!);
}
export function shell(title: string, body: string, options: {
  palette?: Palette; model?: Model; description?: string; canonical?: string; image?: string; schema?: object; analytics?: boolean; admin?: boolean; bodyClass?: string;
} = {}) {
  const { description, canonical, image, schema } = options;
  const bodyClass = [options.admin ? 'admin' : '', options.bodyClass ?? ''].filter(Boolean).join(' ').trim();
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
    (options.analytics ? '<script defer src="/assets/legal-consent.js"></script>' : '') + '<script defer src="/rank-rent/nature.js"></script>' + (options.admin ? '<script defer src="/rank-rent/admin.js"></script>' : '') + '</head><body' + (bodyClass ? ' class="' + escape(bodyClass) + '"' : '') + '>' +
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
    Object.entries({ ...models[model].palettes, ...(Object.hasOwn(models[model].palettes, value) ? {} : { [value]: acceptedPalettes[value] }) }).map(([key, label]) => '<option value="' + key + '"' + (key === value ? ' selected' : '') + '>' + label + '</option>').join('') +
    '</select></label>';
}
export function navigation(links: [string, string][] = [], options: { logo?: boolean } = {}) {
  const brandMark = options.logo
    ? '<svg class="brand-mark" width="26" height="30" viewBox="0 0 24 28" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 26S3 18 3 11a9 9 0 1 1 18 0c0 7-9 15-9 15Z"/><circle cx="12" cy="11" r="3"/></svg>'
    : '';
  return '<nav class="top" aria-label="Navegación principal"><b><a href="/">' + brandMark + 'Direcciones LATAM</a></b>' +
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
export function landing(page: Page, options: { preview?: boolean; palette?: Palette; model?: Model; embedded?: boolean; market?: boolean; related?: string; analytics?: boolean; bodyClass?: string } = {}) {
  const { content } = page;
  const tenant = page.commercial_state === 'RENTED' && page.business ? business(page.business) : null;
  const model = options.model ?? tenant?.model ?? content.model;
  const photos = content.photos;
  const cover = (tenant && !tenant.hidden.includes('photos') ? tenant.photos[0] : null) ?? photos[0];
  const country = countryConfiguration(page.country).name;
  const location = [...new Set([page.locality, content.district, page.province, country].filter(Boolean))].join(', ');
  const title = page.title.split(' | ')[0];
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
  const seo = landingSeo(page, tenant, Boolean(options.preview));
  const palette = options.palette ?? tenant?.palette ?? content.palette;
  return shell(seo.title, navigation(links) +
    (options.preview && !options.embedded ? '<div class="panel-controls"><div class="wrap actions"><div class="preview-copy"><b class="preview-badge">Vista previa</b><span class="preview-hint">Explora el diseño y las características antes de solicitar el alquiler.</span></div><div class="preview-palette">' + paletteSelect(palette, 'palette', model) + '</div><a class="btn ghost preview-back" href="' + marketPath + '">Volver a las páginas</a></div></div>' : '') +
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
    gallery(photos, 'galeria') +
    (tenant && commercial ? '<section id="negocio" class="band"><header class="wrap tenant-header"><span class="eyebrow">Negocio asociado</span><h2>' +
      escape(tenant.name) + '</h2></header>' + tenant.order.filter(key => !tenant.hidden.includes(key)).map(key => commercial[key]).join('') + '</section>' : '') +
    (content.faq.length ? '<section class="s wrap sec" id="faq"><h2>Preguntas frecuentes</h2>' + questions(content.faq) + '</section>' : '') +
    '</div>' + (available ? rentalOffer(page) : '') + '</main>' +
    '<footer><div class="wrap g"><a href="/">Direcciones LATAM</a>' +
    (options.related ?? '') + (options.analytics ? '<button class="btn ghost" type="button" data-cookie-settings>Preferencias de privacidad</button>' : '') + '</div></footer>', {
      ...seo, palette, model, image: photos[0]?.url, analytics: options.analytics, bodyClass: options.bodyClass,
    });
}
type MarketplaceIcon = 'search' | 'globe' | 'map' | 'pin' | 'tag' | 'spark' | 'image';
function marketplaceIcon(name: MarketplaceIcon, className = 'market-icon') {
  const paths: Record<MarketplaceIcon, string> = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
    pin: '<path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z"/><circle cx="12" cy="11" r="2.2"/>',
    tag: '<path d="M3 11.5V4h7.5l9.2 9.2a1.5 1.5 0 0 1 0 2.1l-5.4 5.4a1.5 1.5 0 0 1-2.1 0Z"/><circle cx="7" cy="8" r="1"/>',
    spark: '<path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6Z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/>',
    image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m21 16-4.5-4.5L9 19"/>',
  };
  return '<svg class="' + className + '" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
}
export function marketplace(pages: Page[], search: URLSearchParams, pageNumber: number) {
  const hasFilters = ['q', 'country', 'province', 'locality', 'category'].some(key => (search.get(key) ?? '').trim() !== '');
  const value = (key: string) => search.get(key) ?? '';
  const field = (key: string, label: string, icon: MarketplaceIcon, control: string) =>
    '<label class="market-field" for="market-' + key + '"><span class="market-field-label">' + label + '</span><span class="market-control">' + marketplaceIcon(icon) + control + '</span></label>';
  const textInput = (key: string, placeholder: string) =>
    '<input id="market-' + key + '" name="' + key + '" type="' + (key === 'q' ? 'search' : 'text') + '" value="' + escape(value(key)) + '" placeholder="' + escape(placeholder) + '" autocomplete="off">';
  const country = '<select id="market-country" name="country"><option value="">Todos</option>' + INITIAL_COUNTRIES.map(code =>
    '<option value="' + code + '"' + (value('country') === code ? ' selected' : '') + '>' + escape(countryConfiguration(code).name) + '</option>').join('') + '</select>';
  const filter = '<form class="filters market-filters" action="' + marketPath + '" role="search" aria-label="Buscar páginas disponibles">' +
    '<div class="market-filter-grid">' +
    field('q', 'Buscar por palabra clave', 'search', textInput('q', 'Ej. cabañas, restaurantes…')) +
    field('country', 'País', 'globe', country) +
    field('province', 'Provincia', 'map', textInput('province', 'Ej. Chiriquí')) +
    field('locality', 'Localidad', 'pin', textInput('locality', 'Ej. Boquete')) +
    field('category', 'Categoría comercial', 'tag', textInput('category', 'Ej. cabañas')) +
    '</div>' +
    '<div class="market-filter-actions">' +
    '<button class="btn market-search-button" type="submit">' + marketplaceIcon('search') + '<span>Buscar páginas</span></button>' +
    '<a class="btn ghost market-clear-filters" href="' + marketPath + '">Limpiar filtros</a>' +
    '</div></form>';
  const cards = pages.slice(0, 24).map((page, index) => {
    const categoryText = page.category.replaceAll('-', ' ');
    const countryName = countryConfiguration(page.country).name;
    const location = [page.locality, page.province, countryName].filter(Boolean).join(' · ');
    const photo = page.content.photos[0];
    const cover = photo
      ? image(photo, 'art market-cover-img', index === 0)
      : '<div class="market-cover-fallback" aria-hidden="true">' + marketplaceIcon('image', 'market-cover-fallback-icon') + '</div>';
    const visits = page.visits_last_30_days;
    const stats = visits == null ? '' : '<div class="market-stat"><span class="market-price-label">Actividad verificada</span><span class="market-stat-number">' + escape(visits) + ' visitas registradas</span><span class="market-stat-note">últimos 30 días · medición con consentimiento</span></div>';
    return '<article class="card market-card" data-palette-card data-model="' + escape(page.content.model) + '" data-palette="' + escape(page.content.palette) + '">' +
      '<div class="market-cover">' + cover + '<span class="market-category">' + escape(categoryText) + '</span></div>' +
      '<div class="market-card-body">' +
      '<h3 class="market-card-title">' + escape(page.title) + '</h3>' +
      '<p class="market-location">' + marketplaceIcon('pin', 'market-location-icon') + '<span>' + escape(location) + '</span></p>' +
      '<p class="market-template">Diseño <strong>' + escape(models[page.content.model].name) + '</strong></p>' +
      '<p class="market-description">' + escape(page.description) + '</p>' +
      '<div class="market-card-meta">' +
      '<div class="market-price"><span class="market-price-label">Alquiler mensual</span><strong class="market-price-value">' + escape(amount(page)) + '</strong></div>' + stats +
      '</div>' +
      '<div class="market-palette">' + paletteSelect(page.content.palette, 'palette', page.content.model) + '</div>' +
      '<div class="actions market-actions"><a class="btn ghost" data-preview href="' + marketPath + page.id + '/vista-previa/">Vista previa</a>' +
      '<a class="btn" href="' + marketPath + page.id + '/">Solicitar alquiler</a></div>' +
      '</div></article>';
  }).join('');
  const emptyState = hasFilters
    ? '<div class="market-empty" role="status"><div class="market-empty-icon" aria-hidden="true">' + marketplaceIcon('search', 'market-empty-icon-svg') + '</div>' +
      '<h2 class="market-empty-title">No encontramos páginas para tu búsqueda</h2>' +
      '<p>Prueba con otras palabras, amplía la zona o limpia los filtros para ver todas las páginas disponibles.</p>' +
      '<a class="btn ghost" href="' + marketPath + '">Limpiar filtros</a></div>'
    : '<div class="market-empty" role="status"><div class="market-empty-icon" aria-hidden="true">' + marketplaceIcon('spark', 'market-empty-icon-svg') + '</div>' +
      '<h2 class="market-empty-title">Próximamente encontrarás nuevas páginas disponibles para tu negocio</h2>' +
      '<p>No hay páginas disponibles todavía. Estamos preparando nuevas propuestas comerciales para tu ciudad.</p></div>';
  const resultsHead = '<div class="market-results-head"><div><p class="eyebrow">Escaparate comercial</p><h2 id="market-results-title">' + (hasFilters ? 'Resultados de tu búsqueda' : 'Páginas disponibles') + '</h2></div>' +
    '<p class="market-results-note">Explora el diseño, la ubicación y el precio de cada página antes de solicitar su alquiler.</p></div>';
  const pagination = [[pageNumber - 1, 'Anterior'], [pageNumber + 1, 'Siguiente']].map(([number, label], i) => {
    if (i === 0 ? pageNumber <= 1 : pages.length <= 24) return '';
    const params = new URLSearchParams(search);
    params.set('page', String(number));
    return '<a class="btn ghost" href="?' + escape(params) + '">' + label + '</a>';
  }).join('');
  const paginationHtml = pagination ? '<nav class="actions market-pagination" aria-label="Paginación">' + pagination + '</nav>' : '';
  const hero = '<section class="market-hero" aria-labelledby="market-title">' +
    '<p class="eyebrow">Marketplace · Direcciones LATAM</p>' +
    '<h1 id="market-title">Encuentra la página ideal para tu negocio</h1>' +
    '<p class="market-lead">Explora páginas web comerciales listas para tu actividad: elige por categoría y localidad, revisa su diseño y solicita el alquiler. Una vez asignada, personalizas tu contenido desde Mi Panel.</p>' +
    '<ul class="market-benefits" aria-label="Beneficios del servicio"><li>Elige por actividad y localidad</li><li>Revisa el diseño antes de solicitar</li><li>Personaliza tu página desde Mi Panel</li></ul>' +
    '</section>';
  const how = '<section class="market-how" aria-labelledby="market-how-title">' +
    '<div class="market-how-head"><p class="eyebrow">Así funciona</p><h2 id="market-how-title">¿Cómo funciona?</h2><p class="market-how-lead">Cuatro pasos para tener una página propia para tu negocio.</p></div>' +
    '<ol class="market-steps">' +
    ['Encuentra una página para tu actividad comercial.', 'Explora su diseño y características.', 'Solicita su alquiler.', 'Personalízala desde Mi Panel una vez asignada.'].map((text, i) =>
      '<li class="market-step"><span class="market-step-number" aria-hidden="true">' + (i + 1) + '</span><h3>' + escape(text) + '</h3></li>').join('') +
    '</ol></section>';
  return shell('Alquilar una página | Direcciones LATAM',
    navigation([['/', 'Inicio'], ['/panel', 'Mi Panel']], { logo: true }) +
    '<main id="principal" class="pane wrap">' + hero + filter +
    '<section class="market-results" id="resultados" aria-label="Páginas disponibles">' +
    (cards ? resultsHead + '<div class="cards market-grid">' + cards + '</div>' + paginationHtml : emptyState) +
    '</section>' + how + '</main>',
    { bodyClass: 'marketplace', ...(search.size ? {} : { canonical: origin + marketPath, description: 'Consulta las páginas comerciales disponibles para alquiler en Direcciones LATAM.' }) });
}
