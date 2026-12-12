import adminScript from './admin-client.js' with { type: 'text' };
import style from './nature.css' with { type: 'text' };
import script from './nature-client.js' with { type: 'text' };
import { countryConfiguration, INITIAL_COUNTRIES } from '../country-configuration';
import { marketPath, models, origin, palettes, type Page, type Palette, type Photo, type Section } from './model';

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
  palette?: Palette; description?: string; canonical?: string; image?: string; schema?: object; analytics?: boolean; admin?: boolean;
} = {}) {
  const { description, canonical, image, schema } = options;
  return '<!doctype html><html lang="es" data-palette="' + (options.palette ?? 'forest') + '"><head>' +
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
    'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self' https:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
  } });
}
export function paletteSelect(value: Palette = 'forest', name = 'palette') {
  return '<label>Paleta <select data-palette-select name="' + escape(name) + '">' +
    Object.entries(palettes).map(([key, label]) => '<option value="' + key + '"' + (key === value ? ' selected' : '') + '>' + label + '</option>').join('') +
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
function gallery(photos: Photo[]) {
  if (!photos.length) return '';
  return '<section id="galeria" class="s wrap sec" data-gallery><h2>Galería</h2>' +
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
function nature(page: Page, options: { preview?: boolean; palette?: Palette; market?: boolean; related?: string; analytics?: boolean }) {
  const { content } = page;
  const tenant = page.commercial_state === 'RENTED' ? page.business : null;
  const photos = [...(tenant?.photos ?? []), ...content.photos];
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
  const canonical = options.preview ? undefined : origin + page.route;
  const palette = options.palette ?? tenant?.palette ?? content.palette;
  return shell(page.title, navigation(links) +
    (options.preview ? '<div class="panel-controls"><div class="wrap actions"><b>Vista previa</b>' + paletteSelect(palette) + '</div></div>' : '') +
    '<main id="principal"' + (options.analytics ? ' data-rank-page="' + escape(page.id) + '"' : '') + '><header class="hero">' + (photos[0] ? image(photos[0], 'hero-image', true) : illustration()) +
    '<div class="wrap copy"><span class="eyebrow">' + escape(location) + '</span><h1>' + heading + '</h1><p>' + escape(page.description) +
    '</p><div class="ctas"><a class="btn ghost" href="#historia">Explorar la guía <i aria-hidden="true">→</i></a>' +
    (tenant ? '<a class="btn" href="#negocio">Ver negocio</a>' : '') + '</div></div></header>' +
    '<section id="historia" class="s wrap sec"><div class="' + (photos[1] ? 'story' : '') + '">' +
    (photos[1] ? '<div class="fig rv" data-reveal>' + image(photos[1]) + '</div>' : '') +
    '<div class="fd" data-reveal><h2>Planifica tu estadía</h2><p>' + escape(content.intro || page.description) + '</p></div></div>' +
    (content.sections.length ? '<div class="svc">' + entries(content.sections) + '</div>' : '') + '</section>' +
    (content.services.length ? '<section class="s band"><div class="wrap sec"><h2>Servicios</h2><ul class="acts">' +
      content.services.map(item => '<li><h3>' + escape(item.title) + '</h3><p>' + escape(item.body) + '</p></li>').join('') + '</ul></div></section>' : '') +
    gallery(photos) +
    (tenant ? '<section id="negocio" class="s band"><div class="wrap sec"><span class="eyebrow">Negocio asociado</span>' +
      (tenant.logo ? image(tenant.logo, 'logo') : '') + '<h2>' + escape(tenant.name) + '</h2><p>' +
      escape(tenant.location) + '</p><p>' + escape(tenant.hours) + '</p>' +
      entries(tenant.services) + '<div class="ctas">' + contactLinks + '</div></div></section>' : '') +
    (content.faq.length ? '<section class="s wrap sec" id="faq"><h2>Preguntas frecuentes</h2>' + content.faq.map(item =>
      '<details><summary>' + escape(item.title) + '</summary><p>' + escape(item.body) + '</p></details>').join('') + '</section>' : '') +
    (available ? '<aside class="rent panel-controls"><div class="wrap"><a href="' + marketPath + page.id +
      '/">¿Tienes un negocio? Alquila esta página.</a></div></aside>' : '') + '</main>' +
    '<footer><div class="wrap g"><a href="/">Direcciones LATAM</a>' +
    (options.related ?? '') + (options.analytics ? '<button class="btn ghost" type="button" data-cookie-settings>Preferencias de privacidad</button>' : '') + '</div></footer>', {
      palette, description: page.description, canonical, image: photos[0]?.url, analytics: options.analytics,
      schema: { '@context': 'https://schema.org', '@type': 'WebPage', name: page.title, description: page.description,
        inLanguage: 'es', url: canonical, ...(photos[0] ? { primaryImageOfPage: photos[0].url } : {}) },
    });
}
const renderers = { 'nature-cinematic': nature };
export function landing(page: Page, options: Parameters<typeof nature>[1] = {}) {
  return renderers[page.content.model](page, options);
}
export function marketplace(pages: Page[], search: URLSearchParams, pageNumber: number) {
  const cards = pages.slice(0, 24).map(page =>
    '<article class="card" data-palette-card data-palette="' + page.content.palette + '">' +
    (page.content.photos[0] ? image(page.content.photos[0]) : '') + '<h2>' + escape(page.title) + '</h2>' +
    '<small>' + escape([page.locality, page.province, countryConfiguration(page.country).name].filter(Boolean).join(', ')) +
    ' · ' + escape(models[page.content.model].name) + '</small><p>' + escape(page.description) + '</p><b>' + escape(amount(page)) + '</b>' +
    paletteSelect(page.content.palette) + '<div class="actions"><a class="btn ghost" data-preview href="' + marketPath + page.id +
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
