import { businessSeoFacts, businessSeoFingerprint } from './seo';
import { provinces, territories, territorySource, type GenerationBatch, type generationRepository } from './generation';
import { countryConfiguration, INITIAL_COUNTRIES } from '../country-configuration';
import { business, commercialSections, editorialTransitions, models, marketPath, origin, type CommercialSection, type Model, type Page } from './model';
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
function modelsSelect(selected: Model = 'nature-cinematic') {
  return '<label>Modelo visual <select name="model" data-model-select>' + Object.entries(models).filter(([id, model]) => model.ready || id === selected).map(([id, model]) =>
    '<option value="' + id + '" data-palettes="' + escape(JSON.stringify(model.palettes)) + '"' +
    (id === selected ? ' selected' : '') + '>' + escape(model.name) + '</option>').join('') + '</select></label>';
}
function fieldGroup(name: string, label: string, rows: { title: string; body: string }[], kind: 'photo' | 'link' | 'text' = 'text', upload = false) {
  const photos = kind === 'photo';
  function row(value = { title: '', body: '' }) {
    return '<div class="rank-editor-row">' +
      input(name + '_title', photos ? 'Texto alternativo' : 'Título', value.title, 'maxlength="180"') +
      (kind !== 'text' ? input(name + '_body', photos ? 'URL HTTPS de la foto autorizada' : 'Enlace HTTPS', value.body, 'type="url"') :
        '<label>Texto<textarea name="' + name + '_body" maxlength="2500">' + escape(value.body) + '</textarea></label>') +
      (upload ? '<label>Subir fotografía<input type="file" accept="image/jpeg,image/png,image/webp" data-upload-image="photos_body"></label>' : '') +
      '<button type="button" class="btn ghost" data-remove-editor-row>Quitar</button></div>';
  }
  return '<fieldset data-editor-group data-limit="' + (photos ? 16 : kind === 'link' ? 10 : 20) + '"><legend>' + label +
    '</legend><div data-editor-rows>' + (rows.length ? rows.map(row).join('') : row()) +
    '</div><template>' + row() + '</template><button class="btn ghost" type="button" data-add-editor-row>Añadir</button>' +
    '<p>Para eliminar una entrada, borra sus dos campos.</p></fieldset>';
}
function draftFields(page: Page) {
  const content = page.content;
  return input('title', 'Título SEO', page.title, 'required maxlength="150"') +
    input('description', 'Descripción SEO', page.description, 'required maxlength="320"') +
    input('keyword', 'Palabra clave principal', content.keyword, 'required maxlength="150"') +
    modelsSelect(content.model) + paletteSelect(content.palette, 'palette', content.model) + '<label>Introducción<textarea name="intro" maxlength="2500">' +
    escape(content.intro) + '</textarea></label>' + fieldGroup('sections', 'Secciones informativas', content.sections) +
    fieldGroup('faq', 'Preguntas frecuentes', content.faq) + fieldGroup('services', 'Servicios', content.services) +
    fieldGroup('photos', 'Fotografías autorizadas', content.photos.map(photo => ({ title: photo.alt, body: photo.url })), 'photo');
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
    modelsSelect() + paletteSelect().replace('<option value="forest" selected>', '<option value="auto" selected>Recomendación automática</option><option value="forest">') + '</div>' +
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
  const metrics = '<dl class="metrics">' + Object.entries(labels).filter(([key]) => view === 'estadisticas' ? ['visits','contacts'].includes(key) :
    !['visits','contacts'].includes(key)).map(([key, label]) => '<div><dt>' + label + '</dt><dd>' + escape(counts[key] ?? 'Sin datos') + '</dd></div>').join('') + '</dl>';
  const catalog = '<div class="cards">' + pages.slice(0, 50).map(page =>
    '<article class="card"><h3><a href="' + adminPath + page.id + '/">' + escape(page.title) + '</a></h3><p>' +
    escape(stateLabels[page.editorial_state]) + ' · ' + escape(stateLabels[page.commercial_state]) + '</p></article>').join('') +
    (pages.length ? '' : '<p>Sin páginas en esta sección.</p>') + '</div><nav class="actions" aria-label="Paginación">' +
    (current > 1 ? '<a href="?vista=' + view + '&amp;page=' + (current - 1) + '">Anterior</a>' : '') +
    (pages.length > 50 ? '<a href="?vista=' + view + '&amp;page=' + (current + 1) + '">Siguiente</a>' : '') + '</nav>';
  const content = {
    generar: '', inventario: metrics + catalog, publicaciones: catalog,
    marketplace: '<p>Publicadas y disponibles.</p>' + (published ? '<p><a href="' + origin + marketPath + '">Abrir marketplace público</a></p>' : '<p>Marketplace público desactivado.</p>') + catalog,
    alquileres: catalog,
    estadisticas: metrics + '<p>Visitas con consentimiento e interacciones registradas por el Core. Search Console y GA4 aún no están conectados.</p>',
    plantillas: templateCards(),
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
  const facts = page.business && businessSeoFacts(page.category, business(page.business));
  const review = page.business && facts?.location && businessSeoFingerprint(page.category, business(page.business));
  const seoReview = review && facts ? '<details><summary>Verificar datos estructurados del negocio</summary>' +
    '<p>Confirma con una fuente autorizada la categoría, la dirección postal completa y su correspondencia con el territorio de la página, y los datos públicos de contacto.</p><dl>' +
    ([['Categoría', facts.category], ['Negocio', facts.name], ['Dirección postal', facts.location], ['Teléfono', facts.phone],
      ['Horario', facts.hours], ['Sitio web', facts.website]]).filter(([, value]) => value)
      .map(([label, value]) => '<dt>' + escape(label) + '</dt><dd>' + escape(value) + '</dd>').join('') +
    '</dl>' + (page.business?.seoReview === review ? '<p>Datos verificados.</p>' :
      '<form method="post">' + revision + '<input type="hidden" name="seoReview" value="' + review + '">' +
      button('Verificar datos estructurados', 'verify-business-seo') + '</form>') + '</details>' : '';
  return panel(page.title, '<p>' + (eligible ? '<a href="' + escape(origin + page.route) + '">Ver página publicada</a>' : escape(page.route)) + '</p><p>' + escape(stateLabels[page.editorial_state]) + ' · ' +
    escape(stateLabels[page.commercial_state]) + '</p><div class="actions"><a class="btn ghost" href="' + adminPath + page.id +
    '/vista-previa/">Vista previa</a><form method="post" class="actions">' + revision + stateButtons +
    (!['PUBLISHED', 'ARCHIVED'].includes(page.editorial_state) ? button('Archivar', 'archive') : '') + '</form></div>' +
    (page.editorial_state === 'DRAFT' || eligible ? '<details><summary>' +
      (eligible ? 'Editar página publicada' : 'Editar borrador') + '</summary><form method="post" class="form">' +
      (eligible ? '<p>Revisa los cambios antes de actualizar la página pública. Se conserva la URL.</p>' : '') +
      revision + draftFields(page) + '<div class="actions"><button class="btn ghost" name="action" value="preview-edit" formtarget="_blank">Vista previa de cambios</button>' +
      button(eligible ? 'Actualizar publicación' : 'Guardar cambios', eligible ? 'update-publication' : 'edit') + '</div></form></details>' : '') +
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
    seoReview + '<details><summary>Solicitudes pendientes (' + detail.requests.length + ')</summary>' + detail.requests.map(request =>
      '<form method="post" class="actions">' + revision + '<input type="hidden" name="client_id" value="' + escape(request.client_id) +
      '"><span>' + escape(request.email) + ' · ' + (request.intent === 'REQUEST_INFORMATION' ? 'Información' : 'Alquiler') + ' · ' + escape(request.client_id) + '</span>' + button('Cerrar solicitud', 'resolve-request') + '</form>').join('') +
    '</details><details><summary>Historial de cambios</summary><ul>' + detail.history.map(event =>
      '<li>' + escape(event.action) + ' · <time>' + escape(new Date(event.recorded_at).toISOString()) + '</time></li>').join('') +
    '</ul></details>', [[adminPath, 'Inventario']]);
}
export function clientPanelSection(pages: Awaited<ReturnType<ReturnType<typeof rankRentRepository>['clientPages']>>) {
  return pages.map(page => {
    const metrics = page.metrics ? '<dl class="metrics" style="display:grid;grid-template-columns:repeat(2,auto);column-gap:1.1rem;row-gap:.3rem;margin:.4rem 0 .6rem">' + Object.entries({
      VISIT: 'Visitas con consentimiento', WHATSAPP: 'Clics en WhatsApp', PHONE: 'Clics en teléfono',
      DIRECTIONS: 'Clics en Cómo llegar',
    }).map(([kind, label]) => '<dt>' + label + '</dt><dd>' + escape(page.metrics[kind] ?? 0) + '</dd>').join('') + '</dl>' : '';
    return '<article class="address-card"><h3>' + escape(page.business?.name || page.title) + '</h3>' +
      (page.business?.name && page.business.name !== page.title ? '<p>' + escape(page.title) + '</p>' : '') +
      '<p>' + escape(stateLabels[page.kind]) +
      ' · Vence <time>' + escape(new Date(page.expires_at).toISOString()) + '</time></p>' + metrics +
      (page.editorial_state === 'PUBLISHED' ? '<p><a href="' + escape(origin + page.route) + '">Ver página</a></p>' : '') +
      (page.kind === 'RENTED' ? '<p><a class="btn" href="' + clientPath + page.id + '/">Editar página</a></p>' : '') + '</article>';
  }).join('') || '<p class="muted">No tienes páginas alquiladas ni reservas activas.</p>';
}

function templateCards(select = false) {
  return '<div class="cards rank-template-cards">' + Object.entries(models).filter(([, item]) => item.ready).map(([id, item]) =>
    '<article class="card"><div role="img" aria-label="Miniatura de ' + escape(item.name) + '" class="rank-thumb rank-thumb-' + item.thumbnail +
    '"><i></i><i></i><i></i></div><h3>' + escape(item.name) + '</h3><p>' + escape(item.description) + '</p><small>' +
    escape(item.effects.join(' · ')) + '</small>' + (select ?
      '<button type="button" class="btn ghost" data-pick-template="' + id + '">Seleccionar ' + escape(item.name) + '</button>' :
      '<a class="btn" href="' + adminPath + 'piloto/boquete/?modelo=' + id + '">Ver modelo</a>') + '</article>').join('') + '</div>';
}
export function clientEditor(page: Page, assignment: string, saved: boolean, upload: boolean, designStatus = '') {
  const value = business(page.business);
  const design = page.business?.designDraft;
  const currentModel = design?.model ?? value.model ?? page.content.model;
  const path = clientPath + page.id + '/';
  const sections = value.order.map(key => {
    const label = commercialSections[key as CommercialSection];
    return '<li data-section-row><input type="hidden" name="order" value="' + key + '">' +
      '<label><input type="checkbox" name="visible" value="' + key + '"' + (value.hidden.includes(key) ? '' : ' checked') + '>' +
      escape(label) + '</label><button type="button" class="btn ghost" aria-label="Subir ' + escape(label) +
      '" data-move-section="-1">↑</button><button type="button" class="btn ghost" aria-label="Bajar ' + escape(label) +
      '" data-move-section="1">↓</button></li>';
  }).join('');
  return panel('Editar página alquilada', '<p>' + escape(page.title) + ' · <a href="' + escape(origin + page.route) + '">Ver página</a></p>' +
    (saved ? '<p role="status">Cambios guardados.</p>' : '') +
    (designStatus ? '<p role="status">' + escape(designStatus) + '</p>' : '') +
    '<div class="rank-editor"><form method="post" action="' + path + '" class="form" data-tenant-editor data-preview-url="' + path +
    'vista-previa/"' + (upload ? ' data-upload-url="' + path + 'subir-imagen/"' : '') + '><input type="hidden" name="assignment" value="' + assignment + '">' +
    '<div class="rank-form-grid">' + modelsSelect(currentModel) + paletteSelect(design?.palette ?? value.palette ?? page.content.palette, 'palette', currentModel) + '</div>' +
    '<details><summary>Explorar catálogo AS Design</summary>' + templateCards(true) + '</details>' +
    '<fieldset><legend>Diseño de la página</legend><div class="actions">' +
    '<button type="submit" class="btn" name="action" value="draft-design" formnovalidate>Guardar diseño como borrador</button>' + '<button type="submit" class="btn" name="action" value="publish-design" formnovalidate>Publicar diseño</button>' +
    '<button type="submit" class="btn ghost" name="action" value="restore-design" formnovalidate>Recuperar diseño publicado</button>' +
    (page.business?.designPrevious ? '<button type="submit" class="btn ghost" name="action" value="rollback-design" formnovalidate>Restaurar publicación anterior</button>' : '') + '</div></fieldset>' +
    '<fieldset><legend>Presentación y contacto</legend><div class="rank-form-grid">' +
    input('name', 'Nombre comercial', value.name, 'required maxlength="150"') +
    input('phone', 'Teléfono', value.phone, 'type="tel"') + input('whatsapp', 'WhatsApp', value.whatsapp, 'type="tel"') +
    input('hours', 'Horarios', value.hours, 'maxlength="500"') + input('location', 'Ubicación', value.location, 'maxlength="300"') +
    input('website', 'Sitio web', value.website, 'type="url"') + input('map', 'Enlace del mapa', value.map, 'type="url"') +
    '</div><label>Descripción del negocio<textarea name="intro" maxlength="2500">' + escape(value.intro) + '</textarea></label></fieldset>' +
    '<fieldset><legend>Logotipo</legend><div class="rank-form-grid">' +
    input('logo_url', 'URL HTTPS del logotipo', value.logo?.url, 'type="url"') +
    input('logo_alt', 'Texto alternativo del logotipo', value.logo?.alt, 'maxlength="180"') +
    (upload ? '<label>Subir logotipo<input type="file" accept="image/jpeg,image/png,image/webp" data-upload-image="logo_url"></label>' : '') +
    '</div></fieldset>' +
    fieldGroup('photos', 'Fotografías', value.photos.map(photo => ({ title: photo.alt, body: photo.url })), 'photo', upload) +
    fieldGroup('products', 'Productos', value.products) + fieldGroup('services', 'Servicios', value.services) +
    fieldGroup('socials', 'Redes sociales', value.socials.map(link => ({ title: link.name, body: link.url })), 'link') +
    fieldGroup('faq', 'Preguntas frecuentes', value.faq) +
    '<fieldset><legend>Orden y visibilidad de secciones comerciales</legend><ol class="rank-section-order">' + sections + '</ol></fieldset>' +
    button('Guardar cambios') + '</form><aside class="rank-editor-preview"><h2>Vista previa</h2>' +
    '<div class="actions" aria-label="Tamaño de vista previa"><button type="button" data-preview-width="desktop">Escritorio</button>' +
    '<button type="button" data-preview-width="tablet">Tablet</button><button type="button" data-preview-width="mobile">Móvil</button></div>' +
    '<p data-preview-status role="status"></p><div class="rank-preview-viewport"><iframe title="Vista previa de la página" sandbox="allow-same-origin"></iframe></div></aside></div>',
    [['/panel/#rank-rent', 'Mis páginas alquiladas'], ['/panel', 'Mi Panel']]);
}
