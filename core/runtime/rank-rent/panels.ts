import { provinces, territories, territorySource, type GenerationBatch, type generationRepository } from './generation';
import { countryConfiguration, INITIAL_COUNTRIES } from '../country-configuration';
import { editorialTransitions, models, palettes, marketPath, type Page } from './model';
import { amount, escape, navigation, paletteSelect, shell } from './render';
import type { rankRentRepository } from './repository';

export const adminPath = '/admin/rank-rent/';
export const clientPath = '/panel/rank-rent/';
const stateLabels: Record<string, string> = {
  DRAFT: 'Borrador', REVIEW: 'En revisión', APPROVED: 'Aprobada', PUBLISHED: 'Publicada', ARCHIVED: 'Archivada',
  AVAILABLE: 'Disponible', RESERVED: 'Reservada', RENTED: 'Alquilada', EXPIRED: 'Vencida',
};
function panel(title: string, body: string, links: [string, string][]) {
  return shell(title, navigation(links) + '<main class="pane wrap" id="principal"><h1>' + escape(title) + '</h1>' + body + '</main>', { admin: true });
}
function button(label: string, action?: string) {
  return '<button class="btn"' + (action ? ' name="action" value="' + action + '"' : '') + '>' + escape(label) + '</button>';
}
function input(name: string, label: string, value: unknown = '', extra = '') {
  return '<label>' + escape(label) + '<input name="' + name + '" value="' + escape(value) + '" ' + extra + '></label>';
}
function textarea(name: string, label: string, value: unknown) {
  return '<label>' + escape(label) + '<textarea name="' + name + '">' + escape(JSON.stringify(value, null, 2)) + '</textarea></label>';
}
function modelsSelect() {
  return '<label>Modelo visual <select name="model">' + Object.entries(models).map(([id, model]) =>
    '<option value="' + id + '"' + (model.ready ? '' : ' disabled') + '>' + escape(model.name) + (model.ready ? '' : ' · En preparación') + '</option>').join('') + '</select></label>';
}
function fieldGroup(name: string, label: string, rows: { title: string; body: string }[], photos = false) {
  function row(value = { title: '', body: '' }) {
    return '<div class="rank-editor-row">' +
      input(name + '_title', photos ? 'Texto alternativo' : 'Título', value.title, 'maxlength="180"') +
      (photos ? input(name + '_body', 'URL HTTPS de la foto autorizada', value.body, 'type="url"') :
        '<label>Texto<textarea name="' + name + '_body" maxlength="2500">' + escape(value.body) + '</textarea></label>') + '</div>';
  }
  return '<fieldset data-editor-group data-limit="' + (photos ? 16 : 20) + '"><legend>' + label +
    '</legend><div data-editor-rows>' + (rows.length ? rows.map(row).join('') : row()) +
    '</div><template>' + row() + '</template><button class="btn ghost" type="button" data-add-editor-row>Añadir</button>' +
    '<p>Para eliminar una entrada, borra sus dos campos.</p></fieldset>';
}
function draftFields(page: Page) {
  const content = page.content;
  return input('title', 'Título SEO', page.title, 'required maxlength="150"') +
    input('description', 'Descripción SEO', page.description, 'required maxlength="320"') +
    input('keyword', 'Palabra clave principal', content.keyword, 'required maxlength="150"') +
    modelsSelect() + paletteSelect(content.palette) + '<label>Introducción<textarea name="intro" maxlength="2500">' +
    escape(content.intro) + '</textarea></label>' + fieldGroup('sections', 'Secciones informativas', content.sections) +
    fieldGroup('faq', 'Preguntas frecuentes', content.faq) + fieldGroup('services', 'Servicios', content.services) +
    fieldGroup('photos', 'Fotografías autorizadas', content.photos.map(photo => ({ title: photo.alt, body: photo.url })));
}
export const adminViews = {
  generar: 'Generar páginas', inventario: 'Inventario', publicaciones: 'Publicaciones', marketplace: 'Marketplace',
  alquileres: 'Alquileres', plantillas: 'Plantillas y paletas', estadisticas: 'Estadísticas SEO', configuracion: 'Configuración',
} as const;
export type AdminView = keyof typeof adminViews;
function adminNavigation() {
  return '<nav class="rank-tabs actions" aria-label="Secciones Rank &amp; Rent">' +
    Object.entries(adminViews).map(([key, value]) => '<a href="' + adminPath + '?vista=' + key + '">' + value + '</a>').join('') + '</nav>';
}
export function generatorForm(saved: Awaited<ReturnType<ReturnType<typeof generationRepository>['suggestions']>>, batches: Awaited<ReturnType<ReturnType<typeof generationRepository>['list']>>) {
  const options = [...new Map([...territories, ...saved].map(value =>
    [JSON.stringify([value.country, value.province, value.district, value.locality]), value])).values()];
  const row = '<fieldset class="rank-territory"><legend>Localidad</legend>' +
    input('locality', 'Localidad', '', 'required maxlength="65" list="rank-territories"') +
    input('province', 'Provincia', '', 'required maxlength="65" list="rank-provinces"') +
    input('district', 'Distrito', '', 'required maxlength="65"') +
    '<button class="btn ghost" type="button" data-remove-territory>Quitar localidad</button></fieldset>';
  return panel('Generar páginas', adminNavigation() +
    '<form class="form" data-generator action="' + adminPath + 'generar/" method="post">' +
    '<div class="rank-form-grid"><label>País <select name="country">' + INITIAL_COUNTRIES.map(code =>
      '<option value="' + code + '">' + escape(countryConfiguration(code).name) + '</option>').join('') + '</select></label>' +
    input('category', 'Categoría comercial', '', 'required maxlength="80" list="rank-categories"') +
    modelsSelect() + '<label>Paleta <select name="palette"><option value="auto">Recomendación automática</option>' +
    Object.entries(palettes).map(([id, label]) => '<option value="' + id + '">' + label + '</option>').join('') + '</select></label></div>' +
    '<datalist id="rank-categories">' + [...new Set(saved.map(row => row.category))].map(value =>
      '<option value="' + escape(value) + '">').join('') + '</datalist>' +
    '<datalist id="rank-provinces">' + provinces.map(value => '<option value="' + escape(value) + '">').join('') + '</datalist>' +
    '<datalist id="rank-territories">' + options.map(value => '<option value="' + escape(value.locality) + '" data-country="' +
      escape(value.country) + '" data-province="' + escape(value.province) + '" data-district="' + escape(value.district) + '">').join('') +
    '</datalist><div data-territory-rows>' + row + '</div><template>' + row + '</template>' +
    '<div class="actions"><button class="btn ghost" type="button" data-add-territory>Añadir localidad</button></div>' +
    '<details><summary>Guardar investigación editorial</summary><p>La referencia se guarda para revisión interna y se reutiliza al repetir la misma categoría y localidad.</p>' +
    input('source', 'URL de la fuente comprobada', '', 'type="url" maxlength="2000"') +
    '<label>Hallazgos verificados<textarea name="notes" maxlength="1200"></textarea></label></details>' +
    button('Generar página') + '</form><section class="s"><h2>Generaciones recientes</h2><ul>' +
    batches.map(batch => '<li><a href="' + adminPath + 'generaciones/' + batch.id + '/">' + escape(batch.category) +
      '</a> · <time>' + escape(new Date(batch.created_at).toISOString().slice(0, 10)) + '</time></li>').join('') +
    '</ul></section>', [['/admin', 'Administración']]);
}
export function generationProgress(batch: GenerationBatch) {
  const complete = batch.items.filter(item => item.status !== 'PENDING').length;
  const statuses: Record<string, string> = { PENDING: 'Pendiente', CREATED: 'Borrador guardado', DUPLICATE: 'Duplicado', FAILED: 'Error' };
  return panel('Generación de ' + batch.category, adminNavigation() +
    '<progress data-batch-progress max="' + batch.items.length + '" value="' + complete + '" aria-label="Localidades procesadas"></progress>' +
    '<p data-batch-status aria-live="polite">' + complete + ' de ' + batch.items.length + ' procesadas</p>' +
    (complete === batch.items.length ? '' : '<form data-process-batch method="post" action="' + adminPath + 'generaciones/' +
      batch.id + '/">' + button('Continuar pendientes', 'next') + '</form>') +
    '<div class="cards">' + batch.items.map(item => '<article class="card"><h2>' + escape(item.input.locality) + '</h2><p>' +
      escape(item.input.province + ' · ' + item.input.district) + '</p><strong data-item-status="' + item.position + '">' +
      escape(statuses[item.status]) + '</strong>' + (item.message ? '<p>' + escape(item.message) + '</p>' : '') +
      (item.pageId ? '<a href="' + adminPath + item.pageId + '/">Editar borrador</a><a href="' + adminPath + item.pageId +
        '/vista-previa/">Vista previa</a>' : '') +
      (item.status === 'FAILED' ? '<form method="post">' + '<input type="hidden" name="position" value="' + item.position + '">' +
        button('Reintentar esta localidad', 'retry') + '</form>' : '') +
      (item.input.source ? '<p><a href="' + escape(item.input.source) + '" rel="noreferrer">Fuente editorial</a> · ' + escape(item.input.notes) + '</p>' : '') +
      '<p>Fotografías pendientes de aprobación.</p></article>').join('') + '</div>', [['/admin', 'Administración']]);
}
export function adminList(pages: Page[], counts: Record<string, unknown>, current: number, view: AdminView = 'inventario', published = false) {
  const labels = { total: 'Páginas', drafts: 'Borradores', published: 'Publicadas', available: 'Disponibles',
    reserved: 'Reservadas', rented: 'Alquiladas', expired: 'Vencidas', requests: 'Solicitudes', visits: 'Visitas', contacts: 'Contactos' };
  const metrics = '<dl>' + Object.entries(labels).filter(([key]) => view === 'estadisticas' ? ['visits','contacts'].includes(key) :
    !['visits','contacts'].includes(key)).map(([key, label]) => '<dt>' + label + '</dt><dd>' + escape(counts[key] ?? 'Sin datos') + '</dd>').join('') + '</dl>';
  const catalog = '<div class="cards">' + pages.slice(0, 50).map(page =>
    '<article class="card"><h3><a href="' + adminPath + page.id + '/">' + escape(page.title) + '</a></h3><p>' +
    escape(stateLabels[page.editorial_state]) + ' · ' + escape(stateLabels[page.commercial_state]) + '</p></article>').join('') +
    (pages.length ? '' : '<p>Sin páginas en esta sección.</p>') + '</div><nav class="actions" aria-label="Paginación">' +
    (current > 1 ? '<a href="?vista=' + view + '&amp;page=' + (current - 1) + '">Anterior</a>' : '') +
    (pages.length > 50 ? '<a href="?vista=' + view + '&amp;page=' + (current + 1) + '">Siguiente</a>' : '') + '</nav>';
  const content = {
    generar: '', inventario: metrics + catalog, publicaciones: catalog,
    marketplace: '<p>Publicadas y disponibles.</p>' + (published ? '<p><a href="' + marketPath + '">Abrir marketplace público</a></p>' : '<p>Marketplace público desactivado.</p>') + catalog,
    alquileres: catalog,
    estadisticas: metrics + '<p>Visitas con consentimiento e interacciones registradas por el Core. Search Console y GA4 aún no están conectados.</p>',
    plantillas: '<ul>' + Object.values(models).map(model => '<li>' + escape(model.name) + ' · ' +
      (model.ready ? 'Disponible' : 'En preparación') + '</li>').join('') + '</ul><h2>Paletas de Nature Cinematic</h2>' + paletteSelect(),
    configuracion: '<dl><dt>Publicación pública</dt><dd>' + (published ? 'Habilitada' : 'Desactivada') +
      '</dd><dt>Generación</dt><dd>Editorial local, sin consumo de créditos de IA.</dd></dl><p><a href="' +
      escape(territorySource) + '" rel="noreferrer">Referencia provincial de Panamá</a></p>',
  };
  return panel('Rank & Rent · ' + adminViews[view], adminNavigation() + content[view], [['/admin', 'Administración']]);
}
export function adminDetail(page: Page, detail: Awaited<ReturnType<ReturnType<typeof rankRentRepository>['detail']>>, canPublish: boolean) {
  const revision = '<input type="hidden" name="revision" value="' + page.revision + '">';
  const actions = { review: 'Enviar a revisión', approve: 'Aprobar', publish: 'Publicar', unpublish: 'Despublicar',
    revise: 'Devolver a borrador', return: 'Devolver a borrador' };
  const stateButtons = Object.entries(editorialTransitions).filter(([action, [from]]) =>
    from === page.editorial_state && (action !== 'publish' || canPublish)).map(([action]) => button(actions[action as keyof typeof actions], action)).join('');
  const eligible = page.editorial_state === 'PUBLISHED' && canPublish;
  const commercial = detail.assignment;
  return panel(page.title, '<p>' + escape(page.route) + '</p><p>' + escape(stateLabels[page.editorial_state]) + ' · ' +
    escape(stateLabels[page.commercial_state]) + '</p><div class="actions"><a class="btn ghost" href="' + adminPath + page.id +
    '/vista-previa/">Vista previa</a><form method="post" class="actions">' + revision + stateButtons +
    (!['PUBLISHED', 'ARCHIVED'].includes(page.editorial_state) ? button('Archivar', 'archive') : '') + '</form></div>' +
    (page.editorial_state === 'DRAFT' ? '<details><summary>Editar borrador</summary><form method="post" class="form">' +
      revision + draftFields(page) + button('Guardar cambios', 'edit') + '</form></details>' : '') +
    '<details><summary>Precio de alquiler</summary><form method="post" class="form">' + revision +
    '<p>' + escape(amount(page)) + '</p>' + input('monthly_cents', 'Precio mensual en centavos', page.monthly_cents, 'type="number" min="1"') +
    input('currency', 'Moneda', page.currency, 'maxlength="3" required') + button('Guardar precio', 'price') + '</form></details>' +
    '<details><summary>Asignación comercial</summary>' +
    (commercial ? '<p>Cliente: ' + escape(commercial.client_id) + '</p><p>Vencimiento: <time>' + escape(new Date(commercial.expires_at).toISOString()) + '</time></p>' +
      '<p>Estado de pago: ' + (commercial.payment_status === 'PAID' ? 'Pagado' : commercial.payment_status === 'VOID' ? 'Anulado' : 'Pendiente') + '</p>' : '') +
    '<form method="post" class="form">' + revision +
    (eligible ? input('client_id', 'Identificador del cliente', page.commercial_state === 'RESERVED' ? commercial?.client_id : '', 'maxlength="36"') +
      input('hours', 'Duración en horas', '', 'type="number" min="1" max="8760"') +
      input('business_name', 'Nombre comercial') + input('business_phone', 'Teléfono') +
      input('business_whatsapp', 'WhatsApp') + input('business_location', 'Ubicación') +
      input('business_hours', 'Horario comercial') + input('business_website', 'Sitio web', '', 'type="url"') +
      input('business_map', 'Mapa', '', 'type="url"') +
      '<div class="actions">' +
      (page.commercial_state === 'AVAILABLE' ? button('Reservar', 'reserve') : '') +
      (['AVAILABLE','RESERVED'].includes(page.commercial_state) ? button('Asignar alquiler', 'rent') : '') +
      (page.commercial_state === 'RENTED' ? button('Renovar', 'renew') : '') + '</div>' : '') +
    (page.commercial_state !== 'AVAILABLE' ? button('Liberar asignación', 'release') : '') + '</form></details>' +
    '<details><summary>Solicitudes pendientes (' + detail.requests.length + ')</summary>' + detail.requests.map(request =>
      '<form method="post" class="actions">' + revision + '<input type="hidden" name="client_id" value="' + escape(request.client_id) +
      '"><span>' + escape(request.email) + ' · ' + escape(request.client_id) + '</span>' + button('Cerrar solicitud', 'resolve-request') + '</form>').join('') +
    '</details><details><summary>Historial de cambios</summary><ul>' + detail.history.map(event =>
      '<li>' + escape(event.action) + ' · <time>' + escape(new Date(event.recorded_at).toISOString()) + '</time></li>').join('') +
    '</ul></details>', [[adminPath, 'Inventario']]);
}
export function clientPanel(pages: Awaited<ReturnType<ReturnType<typeof rankRentRepository>['clientPages']>>) {
  return panel('Mis páginas alquiladas', pages.map(page => {
    const value = page.business;
    const metrics = page.metrics ? '<dl>' + Object.entries({
      VISIT: 'Visitas con consentimiento', WHATSAPP: 'Clics en WhatsApp', PHONE: 'Clics en teléfono',
      DIRECTIONS: 'Clics en Cómo llegar',
    }).map(([kind, label]) => '<dt>' + label + '</dt><dd>' + escape(page.metrics[kind] ?? 0) + '</dd>').join('') + '</dl>' : '';
    return '<section class="s"><h2>' + escape(page.title) + '</h2><p>' + escape(stateLabels[page.kind]) +
      ' · Vence <time>' + escape(new Date(page.expires_at).toISOString()) + '</time></p>' + metrics +
      (page.editorial_state === 'PUBLISHED' ? '<p><a href="' + escape(page.route) + '">Ver página</a></p>' : '') +
      (page.kind === 'RENTED' ? '<form method="post" action="' + clientPath + page.id + '/" class="form">' +
        input('name', 'Nombre comercial', value.name, 'required maxlength="150"') +
        input('phone', 'Teléfono', value.phone) + input('whatsapp', 'WhatsApp', value.whatsapp) +
        input('hours', 'Horario', value.hours) + input('location', 'Ubicación', value.location) +
        input('website', 'Sitio web', value.website, 'type="url"') + input('map', 'Mapa', value.map, 'type="url"') +
        paletteSelect(value.palette ?? 'forest') + textarea('media', 'Logotipo, fotos, servicios y redes sociales (JSON)', {
          logo: value.logo, photos: value.photos, services: value.services, socials: value.socials,
        }) + button('Guardar información comercial') + '</form>' : '') + '</section>';
  }).join('') || '<p>No tienes asignaciones activas.</p>', [['/panel', 'Mi cuenta']]);
}
