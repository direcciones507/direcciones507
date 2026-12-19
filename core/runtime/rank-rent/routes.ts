import { r2Settings } from '../r2-storage';
import { isRankRentAccountHost } from './hosts';
import { mediaRoute, rankRentMedia } from './media';
import { generationInput, generationRepository } from './generation';
import type { Sql } from 'postgres';
import { acceptedPalettes, business, commercialSections, draft, marketPath, model, object, origin, palette, publicPagePattern, RankRentError, uuid } from './model';
import { pilotDrafts, pilotPage } from './pilots';
import { adminDetail, adminList, adminPath, adminViews, clientEditor, clientPath, generatorForm, generationProgress, type AdminView } from './panels';
import { rankRentRepository } from './repository';
import { amount, assets, escape, html, landing, marketplace, navigation, shell } from './render';

type Env = Record<string, string | undefined>;
type Auth = { currentUser(req: Request): Promise<{ id: string; roles: readonly unknown[] } | null> };
const sitemapPath = '/sitemap-rank-rent.xml';
const trackingPath = '/rank-rent/event/';
const privateHeaders = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };
const allowedEvents = ['VISIT', 'WHATSAPP', 'PHONE', 'DIRECTIONS', 'INQUIRY'] as const;
export function rankRentPublicEnabled(env: Env) {
  return env.AD507_RANK_RENT_ENABLED === 'true' && env.AD507_RANK_RENT_PUBLIC_ENABLED === 'true';
}
function redirect(path: string) {
  return new Response(null, { status: 303, headers: { ...privateHeaders, location: path } });
}
const rentalIntent = '__Host-rank_rent_intent';
const intentPaths = new Set(['/', '/panel', '/panel/', '/mi-cuenta', '/commercial/international']);
function rentalIntentRedirect(path: string, id: string | null) {
  const response = redirect(path);
  response.headers.set('set-cookie', rentalIntent + '=' + (id ?? '') +
    '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + (id ? 1800 : 0));
  return response;
}
function pendingRental(req: Request) {
  const value = (req.headers.get('cookie') ?? '').split(';').map(entry => entry.trim())
    .find(entry => entry.startsWith(rentalIntent + '='))?.slice(rentalIntent.length + 1);
  try { return uuid(value); } catch { return null; }
}
export function isRankRentAccountReturn(req: Request) {
  return req.method === 'GET' && intentPaths.has(new URL(req.url).pathname) && !!pendingRental(req);
}
function sameOrigin(req: Request) {
  const supplied = req.headers.get('origin');
  if (supplied === 'https://' + new URL(req.url).hostname) return;
  // With no-referrer, browsers can send a null Origin on a form navigation.
  // Fetch Metadata still distinguishes same-origin forms from other origins.
  if (supplied === 'null' && req.headers.get('sec-fetch-site') === 'same-origin' &&
      req.headers.get('sec-fetch-mode') === 'navigate') return;
  throw new RankRentError('Origen no autorizado.', 403);
}
async function formData(req: Request) {
  if (!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) {
    throw new RankRentError('Formato de formulario inválido.', 415);
  }
  const reader = req.body?.getReader();
  const decoder = new TextDecoder();
  let length = 0, raw = '';
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 160_000) {
      await reader.cancel();
      throw new RankRentError('Formulario demasiado grande.', 413);
    }
    raw += decoder.decode(value, { stream: true });
  }
  return new URLSearchParams(raw + decoder.decode());
}
function jsonField(form: URLSearchParams, name: string) {
  const value = form.get(name);
  if (!value) return {};
  try { return object(JSON.parse(value)); }
  catch { throw new RankRentError('JSON inválido en ' + name + '.'); }
}
function editorRows(form: URLSearchParams, key: string) {
  const titles = form.getAll(key + '_title'), bodies = form.getAll(key + '_body');
  if (titles.length !== bodies.length) throw new RankRentError('Formulario editorial incompleto.');
  return titles.map((title, i) => ({ title, body: bodies[i] })).filter(row => row.title.trim() || row.body.trim());
}
function draftForm(form: URLSearchParams, page: NonNullable<Awaited<ReturnType<ReturnType<typeof rankRentRepository>['page']>>>) {
  const data = Object.fromEntries(form);
  return { ...page, title: data.title, description: data.description, content: {
    ...page.content, model: data.model, keyword: data.keyword, palette: data.palette, intro: data.intro,
    sections: editorRows(form, 'sections'), faq: editorRows(form, 'faq'), services: editorRows(form, 'services'),
    photos: editorRows(form, 'photos').map(row => ({ alt: row.title, url: row.body })),
  } };
}
function pageNumber(search: URLSearchParams) {
  const raw = search.get('page') ?? '';
  return /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : 1;
}
function errorPage(message: string, status: number) {
  return html(shell(message, navigation() + '<main class="pane wrap" id="principal"><h1>' + escape(message) +
    '</h1><p><a href="' + adminPath + '">Administración Rank &amp; Rent</a></p></main>'), false, status);
}
export function createRankRentRoutes(sql: Sql, auth: Auth, env: Env, mediaFetch: typeof fetch = fetch) {
  const repo = rankRentRepository(sql);
  const generations = generationRepository(sql);
  const published = rankRentPublicEnabled(env);
  const storage = r2Settings(env);
  const media = storage && rankRentMedia(storage, mediaFetch);
  return async function rankRent(req: Request): Promise<Response | null> {
    if (env.AD507_RANK_RENT_ENABLED !== 'true') return null;
    const url = new URL(req.url);
    const publicHost = url.hostname === 'direcciones.lat';
    if (!publicHost && !isRankRentAccountHost(url.hostname)) return null;
    const path = url.pathname;
    if (publicHost && published && isRankRentAccountReturn(req)) {
      const id = pendingRental(req)!;
      try {
        if (!await auth.currentUser(req)) return null;
        const page = await repo.page(id, 'private');
        const available = page?.editorial_state === 'PUBLISHED' && page.commercial_state === 'AVAILABLE';
        return rentalIntentRedirect(available ? marketPath + id + '/' : marketPath, null);
      } catch {
        // A pending rental must not interrupt access to the existing account panel.
        return null;
      }
    }
    const get = req.method === 'GET';
    const post = req.method === 'POST';
    if (get && Object.hasOwn(assets, path)) {
      const asset = assets[path as keyof typeof assets];
      return new Response(asset.body, { headers: { 'content-type': asset.type + '; charset=utf-8',
        'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff' } });
    }
    const assetMatch = get ? mediaRoute.exec(path) : null;
    const admin = path.startsWith(adminPath);
    const client = path.startsWith(clientPath);
    const market = publicHost && published && path.startsWith(marketPath);
    const landingPath = publicHost && published && get && publicPagePattern.test(path);
    const sitemap = publicHost && published && get && path === sitemapPath;
    const eventPath = publicHost && published && env.AD507_RANK_RENT_ANALYTICS_ENABLED === 'true' && post && path === trackingPath;
    if (!assetMatch && !admin && !client && !market && !landingPath && !sitemap && !eventPath) return null;
    if (!get && !post) return new Response(null, { status: 405, headers: { ...privateHeaders, allow: 'GET, POST' } });
    try {
      if (post) sameOrigin(req);
      const privatePreview = (markup: string) => html(publicHost ? markup : markup.replaceAll('src="' + origin + '/rank-rent/media/', 'src="/rank-rent/media/'));
      if (assetMatch) {
        const [, id, owner, hash] = assetMatch;
        if (!media) return new Response(null, { status: 404 });
        const active = await repo.mediaAssignment(id, owner, hash);
        if (!active) return new Response(null, { status: 404 });
        const info = business(active.business);
        const url = origin + path;
        const referenced = (!info.hidden.includes('profile') && info.logo?.url === url) ||
          (!info.hidden.includes('photos') && info.photos.some(photo => photo.url === url));
        if (!(publicHost && published && active.editorial_state === 'PUBLISHED' && referenced) &&
            (await auth.currentUser(req))?.id !== owner) return new Response(null, { status: 404 });
        return new Response(new Uint8Array(await media.read(id, owner, hash)), {
          headers: { 'content-type': 'image/webp', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
        });
      }
      if (admin) {
        const user = await auth.currentUser(req);
        if (!user) return redirect('/admin');
        if (!user.roles.includes('ADMIN')) return errorPage('Acceso restringido.', 403);
        const pilot = /^piloto\/(panama|boquete)\/$/.exec(path.slice(adminPath.length));
        if (pilot) {
          const value = pilotDrafts[pilot[1] === 'boquete' ? 1 : 0];
          if (get) return html(landing(pilotPage(value), {
            preview: true, model: model(url.searchParams.get('modelo')), palette: palette(url.searchParams.get('palette')),
          }));
          const id = await repo.create(value, user.id);
          return redirect(adminPath + id + '/');
        }
        if (path === adminPath && get) {
          const selected = url.searchParams.get('vista') ?? 'generar';
          const view: AdminView = Object.hasOwn(adminViews, selected) ? selected as AdminView : 'generar';
          if (view === 'generar') return html(generatorForm(await generations.suggestions(), await generations.list()));
          const number = pageNumber(url.searchParams);
          const pages = ['inventario','publicaciones','marketplace','alquileres'].includes(view) ? await repo.adminPages(number, view) : [];
          const counts = ['inventario','estadisticas'].includes(view) ? await repo.dashboard() : {};
          return html(adminList(pages, counts, number, view, published));
        }
        if (path === adminPath + 'generar/' && post) {
          const id = await generations.create(generationInput(await formData(req)), user.id);
          return redirect(adminPath + 'generaciones/' + id + '/');
        }
        const batchMatch = /^generaciones\/([a-f0-9-]{36})\/$/i.exec(path.slice(adminPath.length));
        if (batchMatch) {
          const id = uuid(batchMatch[1]);
          if (get) return html(generationProgress(await generations.batch(id)));
          const form = await formData(req);
          const action = form.get('action');
          const position = Number(form.get('position'));
          if (action !== 'next' && !(action === 'retry' && Number.isInteger(position) && position >= 1 && position <= 24)) {
            throw new RankRentError('Acción de generación inválida.');
          }
          await generations.process(id, user.id, action === 'retry' ? position : null);
          if (req.headers.get('accept') === 'application/json') {
            return Response.json(await generations.batch(id), { headers: privateHeaders });
          }
          return redirect(path);
        }
        const match = /^([a-f0-9-]{36})\/(vista-previa\/)?$/i.exec(path.slice(adminPath.length));
        if (!match) return errorPage('Página no encontrada.', 404);
        const id = uuid(match[1]);
        const page = await repo.page(id, 'private');
        if (!page) return errorPage('Página no encontrada.', 404);
        if (match[2]) return get ? privatePreview(landing(page, { preview: true, palette: url.searchParams.has('palette') ? palette(url.searchParams.get('palette')) : undefined })) :
          new Response(null, { status: 405, headers: { ...privateHeaders, allow: 'GET' } });
        if (get) return html(adminDetail(page, await repo.detail(id), published));
        const form = await formData(req);
        const action = form.get('action');
        if (action === 'preview-edit') {
          if (Number(form.get('revision')) !== page.revision) throw new RankRentError('La página cambió. Recarga e intenta nuevamente.', 409);
          if (page.editorial_state !== 'DRAFT' && page.editorial_state !== 'PUBLISHED') {
            throw new RankRentError('El estado editorial cambió. Recarga la página.', 409);
          }
          const next = draft(draftForm(form, page));
          if (next.route !== page.route) throw new RankRentError('La ruta y el territorio se conservan.');
          return privatePreview(landing({ ...page, title: next.title, description: next.description, content: next.content }, { preview: true }));
        }
        await repo.apply(id, user.id, {
          action, revision: Number(form.get('revision')), seoReview: form.get('seoReview'), client_id: form.get('client_id'),
          hours: form.get('hours') ? Number(form.get('hours')) : undefined,
          monthly_cents: form.get('monthly_cents') ? Number(form.get('monthly_cents')) : null,
          currency: form.get('currency') ?? undefined,
          page: action === 'edit' || action === 'update-publication' ? draftForm(form, page) : undefined,
          business: action === 'rent' ? Object.fromEntries(
            ['name','phone','whatsapp','location','hours','website','map'].map(key => [key, form.get('business_' + key)])) : undefined,
        }, published);
        return redirect(adminPath + id + '/');
      }
      if (client) {
        const user = await auth.currentUser(req);
        if (!user) return redirect('/panel');
        if (get && path === clientPath) return redirect('/panel/#rank-rent');
        const match = /^([a-f0-9-]{36})\/(vista-previa\/|subir-imagen\/)?$/i.exec(path.slice(clientPath.length));
        if (!match) return errorPage('Página no encontrada.', 404);
        const id = uuid(match[1]);
        const page = await repo.clientPage(id, user.id);
        if (get && !match[2]) return html(clientEditor(page, page.assignment, url.searchParams.get('guardado') === '1', !!media,
          ({ draft: 'Diseño guardado como borrador.', published: 'Diseño publicado.', restored: 'Diseño publicado recuperado.', rolledBack: 'Publicación anterior restaurada.' })[url.searchParams.get('diseno') as 'draft' | 'published' | 'restored' | 'rolledBack']));
        if (!post) return errorPage('Página no encontrada.', 404);
        if (match[2] === 'subir-imagen/') {
          if (!media) throw new RankRentError('Carga de imágenes no habilitada.', 503);
          const path = await media.upload(req, id, user.id, hash => repo.reserveMedia(id, user.id, page.assignment, hash));
          return Response.json({ url: origin + path }, { headers: privateHeaders });
        }
        const form = await formData(req);
        const data = Object.fromEntries(form);
        const submittedAssignment = form.has('assignment') ? uuid(form.get('assignment')) : null;
        if (submittedAssignment && submittedAssignment !== page.assignment) {
          throw new RankRentError('El alquiler cambió. Vuelve a abrir el editor.', 409);
        }
        const action = form.get('action');
        if (!match[2] && (action === 'draft-design' || action === 'publish-design' || action === 'restore-design' || action === 'rollback-design')) {
          if (!submittedAssignment) throw new RankRentError('Vuelve a abrir el editor.', 409);
          const selected = form.get('palette');
          const selectedModel = form.get('model');
          if ((action === 'draft-design' || action === 'publish-design') && (!selected || !Object.hasOwn(acceptedPalettes, selected) || !selectedModel)) {
            throw new RankRentError('Selecciona un modelo y una paleta válidos.');
          }
          await repo.changeDesign(id, user.id, page.assignment, action, { model: model(selectedModel), palette: palette(selected) });
          return redirect(clientPath + id + '/?diseno=' + ({ 'draft-design': 'draft', 'publish-design': 'published', 'restore-design': 'restored', 'rollback-design': 'rolledBack' })[action]);
        }
        const details = form.has('order') ? business({
          ...data, order: form.getAll('order'),
          hidden: Object.keys(commercialSections).filter(key => !form.getAll('visible').includes(key)),
          logo: data.logo_url || data.logo_alt ? { url: data.logo_url, alt: data.logo_alt } : null,
          photos: editorRows(form, 'photos').map(row => ({ alt: row.title, url: row.body })),
          products: editorRows(form, 'products'), services: editorRows(form, 'services'), faq: editorRows(form, 'faq'),
          socials: editorRows(form, 'socials').map(row => ({ name: row.title, url: row.body })),
        }) : business({ ...page.business, ...jsonField(form, 'media'), ...data });
        if (match[2]) return privatePreview(landing({ ...page, business: details }, { preview: true, embedded: true }));
        await repo.editBusiness(id, user.id, details, page.assignment);
        return redirect(form.has('order') ? clientPath + id + '/?guardado=1' : '/panel/#rank-rent');
      }
      if (eventPath) {
        const form = await formData(req);
        const kind = allowedEvents.find(value => value === form.get('kind'));
        if (!kind || form.get('consent') !== 'true') return new Response(null, { status: 204 });
        await repo.track(uuid(form.get('page')), kind);
        return new Response(null, { status: 204 });
      }
      if (sitemap) {
        const rows = await repo.sitemap();
        return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
          rows.map(({ route }) => '<url><loc>' + escape(origin + route) + '</loc></url>').join('') + '</urlset>',
          { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'no-store' } });
      }
      if (market) {
        if (path === marketPath && get) return html(marketplace(await repo.catalog(url.searchParams), url.searchParams, pageNumber(url.searchParams)), !url.searchParams.size);
        const match = /^([a-f0-9-]{36})\/(vista-previa\/)?$/i.exec(path.slice(marketPath.length));
        if (!match) return errorPage('Página no encontrada.', 404);
        const id = uuid(match[1]);
        // Availability is checked again under the same lock used by assignments on submission.
        const page = await repo.page(id, 'private');
        if (page?.editorial_state !== 'PUBLISHED' || page.commercial_state !== 'AVAILABLE') return errorPage('Esta página no está disponible.', 404);
        if (match[2]) return get ? html(landing(page, { preview: true, market: true, bodyClass: 'marketplace-preview', palette: url.searchParams.has('palette') ? palette(url.searchParams.get('palette')) : undefined })) :
          new Response(null, { status: 405, headers: { ...privateHeaders, allow: 'GET' } });
        const user = await auth.currentUser(req);
        const listing = marketPath + id + '/';
        if (get && url.searchParams.get('acceder') === '1') {
          return rentalIntentRedirect(user ? listing : '/commercial/international?access=1', user ? null : id);
        }
        if (post) {
          if (!user) return rentalIntentRedirect('/commercial/international?access=1', id);
          const form = req.headers.get('content-type') ? await formData(req) : null;
          const intent = form?.get('intencion') ?? 'rental';
          if (intent !== 'information' && intent !== 'rental') throw new RankRentError('Solicitud inválida.');
          await repo.request(id, user.id, intent);
          return redirect(marketPath + id + '/?solicitud=enviada');
        }
        return html(shell('Información y solicitudes de alquiler', navigation([[marketPath, 'Páginas disponibles']]) +
          '<main class="pane wrap" id="principal"><h1>' + escape(page.title) + '</h1><p>' + escape(amount(page)) +
          '</p><p>Puedes pedir información o enviar una solicitud de alquiler. El equipo revisará tu solicitud antes de confirmar las condiciones.</p>' +
          (user && url.searchParams.get('solicitud') === 'enviada' ? '<p role="status">Solicitud registrada.</p>' :
            user ? '<form method="post"><button class="btn" name="intencion" value="rental">Enviar solicitud de alquiler</button><button class="btn ghost" name="intencion" value="information">Pedir información sobre el alquiler</button></form>' :
              '<a class="btn" href="' + listing + '?acceder=1">Ingresa o crea una cuenta para solicitar</a>') + '</main>'));
      }
      const page = await repo.page(path, 'public');
      if (!page) return null;
      const otherPilot = pilotDrafts.find(value => value.category === page.category && value.route !== page.route &&
        pilotDrafts.some(pilot => pilot.route === page.route));
      const related = otherPilot && await repo.page(otherPilot.route, 'public');
      return html(landing(page, { market: true, analytics: env.AD507_RANK_RENT_ANALYTICS_ENABLED === 'true', related: related ? '<a href="' + related.route + '">' + escape(related.title) + '</a>' : undefined }), true);
    } catch (error) {
      if (error instanceof RankRentError) return errorPage(error.message, error.status);
      if ((error as { code?: string }).code === '23505') return errorPage('Ya existe una página con esta ruta o alcance.', 409);
      if ((error as Error).message === 'INVALID_COUNTRY' || (error as Error).message === 'Invalid slug') return errorPage('País, categoría o localidad inválidos.', 400);
      if (landingPath) {
        // Preserve Core routing if the optional module is unavailable.
        console.error('RANK_RENT_LANDING_LOOKUP_UNAVAILABLE');
        return null;
      }
      console.error('RANK_RENT_ROUTE_UNAVAILABLE', (error as { code?: string }).code ?? 'internal');
      return errorPage('Rank & Rent no está disponible temporalmente.', 503);
    }
  };
}
