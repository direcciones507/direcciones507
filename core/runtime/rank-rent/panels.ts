import { countryConfiguration, INITIAL_COUNTRIES } from '../country-configuration';
import { editorialTransitions, models, type Page } from './model';
import { amount, escape, navigation, paletteSelect, shell } from './render';
import type { rankRentRepository } from './repository';

export const adminPath = '/admin/rank-rent/';
export const clientPath = '/panel/rank-rent/';
const stateLabels: Record<string, string> = {
  DRAFT: 'Borrador', REVIEW: 'En revisión', APPROVED: 'Aprobada', PUBLISHED: 'Publicada', ARCHIVED: 'Archivada',
  AVAILABLE: 'Disponible', RESERVED: 'Reservada', RENTED: 'Alquilada', EXPIRED: 'Vencida',
};
function panel(title: string, body: string, links: [string, string][]) {
  return shell(title, navigation(links) + '<main class="pane wrap" id="principal"><h1>' + escape(title) + '</h1>' + body + '</main>');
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
function draftFields(page?: Page) {
  const { keyword = '', palette = 'forest', ...editorial } = page?.content ?? {};
  return '<label>País <select name="country">' + INITIAL_COUNTRIES.map(code => '<option value="' + code + '"' +
    (page?.country === code ? ' selected' : '') + '>' + escape(countryConfiguration(code).name) + '</option>').join('') + '</select></label>' +
    input('province', 'Provincia', page?.province) + input('district', 'Distrito', page?.content.district) +
    input('locality', 'Localidad', page?.locality) + input('category', 'Categoría', page?.category, 'required maxlength="80"') +
    input('title', 'Título SEO', page?.title, 'required maxlength="150"') +
    input('description', 'Descripción SEO', page?.description, 'required maxlength="320"') +
    input('keyword', 'Palabra clave principal', keyword, 'required maxlength="150"') + paletteSelect(palette) +
    textarea('content', 'Contenido editorial (JSON)', {
      model: 'nature-cinematic', intro: '', sections: [], faq: [], services: [], photos: [], ...editorial,
    });
}
export function adminList(pages: Page[], counts: Record<string, unknown>, current: number) {
  const labels = { total: 'Páginas', drafts: 'Borradores', published: 'Publicadas', available: 'Disponibles',
    reserved: 'Reservadas', rented: 'Alquiladas', expired: 'Vencidas', requests: 'Solicitudes', visits: 'Visitas', contacts: 'Contactos' };
  return panel('Rank & Rent', '<dl>' + Object.entries(labels).map(([key, label]) =>
    '<dt>' + label + '</dt><dd>' + escape(counts[key] ?? 'Sin datos') + '</dd>').join('') +
    '</dl><h2>Borradores del piloto</h2><div class="actions">' + ['panama', 'boquete'].map(pilot =>
    '<a class="btn ghost" href="' + adminPath + 'piloto/' + pilot + '/">Vista previa de ' + (pilot === 'panama' ? 'Panamá' : 'Boquete') + '</a>' +
    '<form method="post" action="' + adminPath + 'piloto/' + pilot + '/">' + button('Guardar borrador de ' + (pilot === 'panama' ? 'Panamá' : 'Boquete')) + '</form>').join('') +
    '</div><h2>Inventario</h2><div class="cards">' + pages.slice(0, 50).map(page =>
    '<article class="card"><h3><a href="' + adminPath + page.id + '/">' + escape(page.title) + '</a></h3><p>' +
    escape(stateLabels[page.editorial_state]) + ' · ' + escape(stateLabels[page.commercial_state]) + '</p></article>').join('') +
    '</div><nav class="actions" aria-label="Paginación">' +
    (current > 1 ? '<a href="?page=' + (current - 1) + '">Anterior</a>' : '') +
    (pages.length > 50 ? '<a href="?page=' + (current + 1) + '">Siguiente</a>' : '') +
    '</nav><h2>Crear un borrador</h2><form class="form" method="post">' + draftFields() + button('Guardar borrador', 'create') +
    '</form><section class="s"><h2>Biblioteca de modelos</h2><ul>' + Object.values(models).map(model =>
      '<li>' + escape(model.name) + ' · ' + (model.ready ? 'Disponible' : 'En preparación') + '</li>').join('') +
    '</ul></section>', [['/admin', 'Administración']]);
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
      textarea('business', 'Datos comerciales (JSON)', { name: '', phone: '', whatsapp: '', location: '', hours: '', website: '', map: '', logo: null, photos: [], services: [], socials: [] }) +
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
