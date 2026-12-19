import { businessSeoFingerprint } from '../rank-rent/seo';
import { business as normalizeBusiness } from '../rank-rent/model';
import { createGeneralAuth } from '../general-auth';
import { handleAccountLegal } from '../legal-account';
import { LEGAL_VERSION } from '../legal';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import sharp from 'sharp';
import { business, draft, marketPath, models, origin, type Model, type Palette } from '../rank-rent/model';
import { pilotDrafts, pilotPage } from '../rank-rent/pilots';
import { landing, marketplace } from '../rank-rent/render';
import { clientPanelSection } from '../rank-rent/panels';
import { rankRentRepository } from '../rank-rent/repository';
import { createRankRentRoutes } from '../rank-rent/routes';

const external = process.env.AD507_TEST_DATABASE_URL;
const databaseName = 'rank_rent_test_' + crypto.randomUUID().replaceAll('-', '');
const admin: string = crypto.randomUUID(), client: string = crypto.randomUUID(), other: string = crypto.randomUUID();
const auth = { currentUser: async (req: Request) => {
  const id = req.headers.get('x-fixture-user');
  return id && [admin, client, other].includes(id) ? { id, roles: id === admin ? ['ADMIN'] : ['CLIENT'] } : null;
} };
const env = { AD507_RANK_RENT_ENABLED: 'true', AD507_RANK_RENT_PUBLIC_ENABLED: 'true', AD507_RANK_RENT_ANALYTICS_ENABLED: 'true' };
let control: postgres.Sql | undefined, sql: postgres.Sql, repo: ReturnType<typeof rankRentRepository>;
let handle: ReturnType<typeof createRankRentRoutes>;

beforeAll(async () => {
  if (!external) return;
  const url = new URL(external);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('TEST_DATABASE_MUST_BE_LOCAL');
  control = postgres(url.href, { connect_timeout: 5 });
  await control.unsafe('CREATE DATABASE ' + databaseName);
  url.pathname = '/' + databaseName;
  sql = postgres(url.href, { connect_timeout: 5, max: 6 });
  const root = new URL('../../../db/migrations/', import.meta.url);
  const setup = await sql.reserve();
  try {
    for (const name of ['0001_core_foundation', '0005_general_google_auth', '0028_rank_rent', '0028_rank_rent']) {
      await setup.unsafe(readFileSync(new URL(name + '.sql', root), 'utf8'));
    }
    await setup.unsafe(readFileSync(new URL('../schema-proposals/email-auth.sql', import.meta.url),'utf8'));
  } finally {
    setup.release();
  }
  for (const [i, id] of [admin, client, other].entries()) {
    await sql`INSERT INTO ad507.users (id, email) VALUES (${id}, ${'rank-' + i + '@example.test'})`;
  }
  repo = rankRentRepository(sql);
  handle = createRankRentRoutes(sql, auth, env);
}, 15000);
afterAll(async () => {
  await sql?.end({ timeout: 1 });
  if (control) {
    await control.unsafe('DROP DATABASE IF EXISTS ' + databaseName + ' WITH (FORCE)');
    await control.end({ timeout: 1 });
  }
});

function request(path: string, actor?: string, body?: Record<string, string>, requestOrigin = origin) {
  return new Request(origin + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(actor ? { 'x-fixture-user': actor } : {}), ...(body ? { origin: requestOrigin } : {}) },
    body: body ? new URLSearchParams(body) : undefined,
  });
}
async function apply(id: string, action: string, data = {}) {
  const page = (await repo.page(id, 'private'))!;
  return repo.apply(id, admin, { revision: page.revision, action, ...data }, true);
}

test('reuses both pilot routes, renders Spanish editorial HTML and rejects unsafe media URLs', () => {
  expect(pilotDrafts.map(page => page.route)).toEqual(['/panama/cabanas/', '/panama/cabanas/boquete/']);
  for (const palette of ['forest', 'earth', 'mist', 'black'] as const) {
    const html = landing(pilotPage(pilotDrafts[1]), { preview: true, palette });
    expect(html).toContain('data-palette="' + palette + '"');
    expect(html).toContain('noindex,nofollow');
    expect(html).toContain('¿Puedo viajar con mascotas?');
    expect(html).not.toContain('rel="canonical"');
    expect(html).not.toContain('Alquila esta página');
  }
  const base = pilotDrafts[0];
  expect(() => draft({ ...base, content: { ...base.content, photos: [{ url: 'javascript:alert(1)', alt: 'Foto' }] } })).toThrow();
  expect(landing({ ...pilotPage(base), title: '<script>x</script>' }, { preview: true })).toContain('&lt;script&gt;');
  expect(marketplace([], new URLSearchParams(), 1)).toContain('No hay páginas disponibles');
});

test('selects five layouts with four palettes and preserves editorial metadata', () => {
  const page = { ...pilotPage(pilotDrafts[1]), editorial_state: 'PUBLISHED' as const };
  for (const [key, config] of Object.entries(models)) {
    expect(Object.keys(config.palettes)).toHaveLength(8);
    for (const selected of Object.keys(config.palettes)) {
      const html = landing(page, { model: key as Model, palette: selected as Palette });
      expect(html).toContain('data-model="' + key + '"');
      expect(html).toContain('data-palette="' + selected + '"');
      expect(html).toContain('rel="canonical" href="' + origin + page.route);
      expect(html).toContain('¿Puedo viajar con mascotas?');
    }
  }
});

test('derives SEO from active visible business fields and restores editorial metadata on expiry', () => {
  const page = { ...pilotPage(pilotDrafts[1]), editorial_state: 'PUBLISHED' as const };
  const details = business({ name: 'Negocio & Jardín', location: 'Boquete centro', phone: '+507 6000-0000',
    hours: 'Lunes a viernes 09:00 a 17:00', services: [{ title: 'Alojamiento', body: 'Servicio de prueba' }] });
  const active = { ...page, commercial_state: 'RENTED' as const, business: details };
  const canonical = 'rel="canonical" href="' + origin + page.route + '"';
  const html = landing(active);
  expect(html).toContain('<title>Negocio &amp; Jardín | Cabañas en Boquete</title>');
  expect(html).toContain('property="og:title" content="Negocio &amp; Jardín | Cabañas en Boquete"');
  expect(html).toContain('Boquete centro · Alojamiento · Tel. +50760000000 · Horario: Lunes a viernes');
  expect(html).toContain(canonical);
  expect(html).not.toContain('"mainEntity"');
  const hidden = landing({ ...active, business: business({ ...details, hidden: ['contact','services'] }) });
  expect(hidden).not.toContain('60000000');
  expect(hidden).not.toContain('Boquete centro');
  const preview = landing(active, { preview: true });
  expect(preview).toContain('noindex,nofollow');
  expect(preview).not.toContain('rel="canonical"');
  expect(preview).not.toContain('application/ld+json');
  const customTitle = 'Guía de cabañas y naturaleza en Boquete';
  const custom = landing({ ...page, title: customTitle });
  expect(custom).toContain('<title>' + customTitle + '</title>');
  expect(custom).toContain('property="og:title" content="' + customTitle + '"');
  expect(landing({ ...active, title: customTitle })).toContain('<title>Negocio &amp; Jardín | Cabañas en Boquete</title>');
  for (const commercial_state of ['AVAILABLE','RESERVED','EXPIRED'] as const) {
    const inactive = landing({ ...active, commercial_state });
    expect(inactive).toContain('<title>Cabañas en Boquete, Panamá</title>');
    expect(inactive).toContain(canonical);
    expect(inactive).not.toContain('Negocio &amp; Jardín');
    expect(inactive).not.toContain('60000000');
    expect(inactive).not.toContain('"mainEntity"');
  }
});

test.skipIf(!external)('persists unique pages and isolates editorial, administrative and commercial lifecycles', async () => {
  const reference = pilotDrafts[1];
  const seed = { ...reference, content: { ...reference.content,
    photos: [{ url: 'https://example.test/editorial.webp', alt: 'Fotografía de prueba' }],
  } };
  const insertions = await Promise.allSettled([repo.create(seed, admin), repo.create(seed, admin)]);
  const [created] = insertions.filter(result => result.status === 'fulfilled');
  expect(insertions.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  expect(insertions.find(result => result.status === 'rejected')).toMatchObject({ reason: { code: '23505' } });
  const id = (created as PromiseFulfilledResult<string>).value;
  const item = '/admin/rank-rent/' + id + '/';
  expect(await handle(request(seed.route))).toBeNull();
  expect(await (await handle(request('/sitemap-rank-rent.xml')))?.text()).not.toContain(seed.route);
  expect((await handle(request(item)))?.status).toBe(303);
  expect((await handle(request(item, client)))?.status).toBe(403);
  expect((await handle(request(item, admin, { action: 'review', revision: '1' }, 'https://example.test')))?.status).toBe(403);
  expect((await handle(request(item + 'vista-previa/', admin)))?.headers.get('x-robots-tag')).toContain('noindex');

  await expect(apply(id, 'publish')).rejects.toMatchObject({ status: 409 });
  expect((await handle(request(item, admin, { action: 'review', revision: '1' })))?.status).toBe(303);
  await apply(id, 'approve');
  const dark = createRankRentRoutes(sql, auth, { AD507_RANK_RENT_ENABLED: 'true' });
  expect((await dark(request(item, admin, { action: 'publish', revision: '3' })))?.status).toBe(403);
  expect(await dark(request(marketPath))).toBeNull();
  await apply(id, 'publish');
  await apply(id, 'price', { monthly_cents: 12345 });
  const available = await (await handle(request(seed.route)))!.text();
  expect(available).toContain('Alquila esta página');
  expect(available).toContain('Cómo funciona');
  expect(available).toContain('<title>Cabañas en Boquete, Panamá</title>');
  expect(available).not.toContain('"mainEntity"');
  expect(available).toContain('Condiciones del alquiler');
  expect(available).toContain('rel="canonical" href="' + origin + seed.route);
  expect(available).toContain('application/ld+json');
  expect(await (await handle(request('/sitemap-rank-rent.xml')))!.text()).toContain(seed.route);
  expect(await (await handle(request(marketPath + '?country=PA&locality=Boquete')))!.text()).toContain(seed.title);
  expect(await (await handle(request(marketPath + '?country=CO')))!.text()).not.toContain(seed.title);
  expect(await handle(new Request('https://direcciones507.com' + seed.route))).toBeNull();
  expect(await handle(new Request('https://direcciones507.com' + marketPath))).toBeNull();
  expect((await handle(new Request('https://direcciones507.com' + item, {headers:{'x-fixture-user':admin}})))?.status).toBe(200);
  expect((await handle(new Request('https://direcciones507.com' + item, {headers:{'x-fixture-user':client}})))?.status).toBe(403);
  expect((await handle(new Request('https://direcciones507.com' + item, {method:'POST',headers:{'x-fixture-user':admin,origin},body:new URLSearchParams({action:'unpublish',revision:'4'})})))?.status).toBe(403);

  const listing = marketPath + id + '/';
  const guest = await handle(request(listing + '?acceder=1'));
  expect(guest?.headers.get('location')).toBe('/commercial/international?access=1');
  const marker = guest!.headers.get('set-cookie')!.split(';')[0];
  expect(guest!.headers.get('set-cookie')).toContain('Secure; HttpOnly');
  const outbound: string[] = [];
  const realAuth = createGeneralAuth(sql, {
    AD507_GOOGLE_CLIENT_ID: 'fixture', AD507_GOOGLE_CLIENT_SECRET: 'fixture', AD507_SESSION_SECRET: crypto.randomUUID(),
    AD507_GOOGLE_REDIRECT_URI: origin + '/auth/google/callback', AD507_AUTH_SUCCESS_URL: '/panel',
    RESEND_API_KEY: 'fixture', EMAIL_FROM: 'no-reply@example.test',
  }, fetch, (async (_url, init) => {
    outbound.push(JSON.parse(String(init?.body)).text);
    return Response.json({ id: 'isolated-test-mail' });
  }) as typeof fetch);
  const publicFlow = createRankRentRoutes(sql, realAuth, env);
  const email = 'rank-new-account@example.test', password = 'Isolated-register-test-123';
  const authRequest = (action: string, data: object) => new Request(origin + '/v1/auth/email/' + action, {
    method: 'POST', headers: { origin, 'content-type': 'application/json', cookie: marker },
    body: JSON.stringify({ email, ...data }),
  });
  expect((await publicFlow(new Request(origin + '/panel', { headers: { cookie: marker } })))).toBeNull();
  expect((await handleAccountLegal(authRequest('register', { password, legalAcceptance: { accepted: true, version: LEGAL_VERSION } }), sql, realAuth))?.status).toBe(200);
  expect(outbound).toHaveLength(1);
  const verification = new URL(outbound[0]).searchParams.get('token');
  expect((await realAuth.handle(authRequest('verify', { token: verification })))?.status).toBe(200);
  const signedIn = await realAuth.handle(authRequest('login', { password }));
  expect(signedIn?.status).toBe(200);
  const cookie = marker + '; ' + signedIn!.headers.getSetCookie()[0].split(';')[0];
  const returned = await publicFlow(new Request(origin + '/panel', { headers: { cookie } }));
  expect(returned?.headers.get('location')).toBe(listing);
  expect(returned?.headers.get('set-cookie')).toContain('Max-Age=0');
  const sent = await publicFlow(new Request(origin + listing, { method: 'POST', headers: { origin, cookie } }));
  expect(sent?.headers.get('location')).toBe(listing + '?solicitud=enviada');

  expect((await handle(request(listing, client, { intencion: 'information' })))?.status).toBe(303);
  expect((await repo.detail(id)).requests.find(row => row.client_id === client)?.intent).toBe('REQUEST_INFORMATION');
  const recent = await Promise.all([
    handle(request(listing, client, {})), handle(request(listing, client, {})),
  ]);
  expect(recent.every(response => response?.status === 303)).toBe(true);
  expect((await repo.detail(id)).requests.filter(row => row.client_id === client)).toHaveLength(1);
  expect((await repo.detail(id)).requests.find(row => row.client_id === client)?.intent).toBe('REQUEST_RENTAL');
  expect(await (await handle(request(marketPath)))!.text()).not.toContain('visitas registradas');
  await repo.track(id, 'VISIT');
  expect(await (await handle(request(marketPath)))!.text()).toContain('1 visitas registradas');
  const revision = (await repo.page(id, 'private'))!.revision;
  const simultaneous = await Promise.allSettled([
    repo.apply(id, admin, { action: 'reserve', revision, client_id: client }, true),
    repo.apply(id, admin, { action: 'reserve', revision, client_id: other }, true),
  ]);
  expect(simultaneous.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  const { assignment } = await repo.detail(id);
  const owner = assignment.client_id, stranger = owner === client ? other : client;
  expect((await repo.page(seed.route, 'public'))!.commercial_state).toBe('RESERVED');
  expect((await handle(request(listing, stranger, {})))?.status).toBe(404);
  expect(await (await handle(request(marketPath)))!.text()).not.toContain(seed.title);

  const business = { name: 'Registro de prueba aislado', whatsapp: '+507 1234-5678', phone: '+507 1234-5678',
    location: 'Avenida de prueba', hours: 'Mo-Fr 09:00-17:00', services: [{ title: 'Desayuno', body: 'Servicio de prueba' }] };
  await apply(id, 'rent', { client_id: owner, business });
  const rented = await (await handle(request(seed.route)))!.text();
  expect(rented).toContain(business.name);
  expect(rented).toContain('<title>Registro de prueba aislado | Cabañas en Boquete</title>');
  expect(rented).toContain('Avenida de prueba · Desayuno · Tel. +50712345678 · Horario: Mo-Fr 09:00-17:00');
  expect(rented).not.toContain('"mainEntity"');
  const fingerprint = businessSeoFingerprint(seed.category, normalizeBusiness(business));
  await apply(id, 'verify-business-seo', { seoReview: fingerprint });
  const verified = await (await handle(request(seed.route)))!.text();
  expect(verified).toContain('"@type":"LodgingBusiness"');
  expect(verified).toContain('"streetAddress":"Avenida de prueba"');
  expect(verified).toContain('"openingHours":"Mo-Fr 09:00-17:00"');
  expect(rented).toContain('https://wa.me/50712345678');
  expect(rented).not.toContain('Alquila esta página');
  expect(await (await handle(request(marketPath)))!.text()).not.toContain(seed.title);
  expect((await handle(request('/panel/rank-rent/' + id + '/', stranger, { name: 'Ajeno' })))?.status).toBe(404);
  expect((await handle(request('/panel/rank-rent/' + id + '/', owner, { name: 'Negocio renovado', location: 'Calle nueva', palette: 'mist', route: '/ajeno/', monthly_cents: '1', seoReview: fingerprint })))?.status).toBe(303);
  const updated = (await repo.page(seed.route, 'public'))!;
  const changedSeo = await (await handle(request(seed.route)))!.text();
  expect(changedSeo).toContain('<title>Negocio renovado | Cabañas en Boquete</title>');
  expect(changedSeo).toContain('rel="canonical" href="' + origin + seed.route);
  expect(changedSeo).not.toContain('"mainEntity"');
  await expect(apply(id, 'verify-business-seo', { seoReview: fingerprint })).rejects.toMatchObject({ status: 409 });
  expect(updated).toMatchObject({ route: seed.route, monthly_cents: 12345, business: { palette: null } });
  expect((await repo.clientPages(stranger))).toBeEmpty();
  const ownPages=clientPanelSection(await repo.clientPages(owner));
  expect(ownPages).toContain('Negocio renovado');
  expect(ownPages).toContain('/panel/rank-rent/' + id + '/');
  expect(ownPages).not.toContain('<!doctype html>');
  expect(clientPanelSection(await repo.clientPages(stranger))).not.toContain(business.name);
  expect((await handle(request('/panel/rank-rent/',owner)))?.headers.get('location')).toBe('/panel/#rank-rent');

  expect((await handle(request('/rank-rent/event/', undefined, { page: id, kind: 'VISIT', consent: 'false' })))?.status).toBe(204);
  expect((await repo.clientPages(owner))[0].metrics).toBeNull();
  expect((await handle(request('/rank-rent/event/', undefined, { page: id, kind: 'VISIT', consent: 'true' })))?.status).toBe(204);
  expect((await repo.clientPages(owner))[0].metrics).toEqual({ VISIT: 1 });

  const [term] = await repo.clientPages(owner);
  const editorPath = '/panel/rank-rent/' + id + '/';
  expect((await handle(request(editorPath, stranger)))?.status).toBe(404);
  const editor = await (await handle(request(editorPath, owner)))!.text();
  expect(editor).toContain('Orden y visibilidad');
  expect(editor).not.toContain('JSON');
  const externalCalls = new Map<string, Uint8Array>();
  const mediaHandler = createRankRentRoutes(sql, auth, {
    ...env, AD507_R2_CONFIGURATION_VERIFIED: 'true', R2_ACCOUNT_ID: '0'.repeat(32),
    R2_BUCKET: 'direcciones507-media', R2_ACCESS_KEY_ID: 'fixture', R2_SECRET_ACCESS_KEY: 'fixture',
  }, (async (url, options) => {
    const key = new URL(String(url)).pathname;
    if (options?.method === 'PUT') {
      externalCalls.set(key, new Uint8Array(options.body as Uint8Array));
      return new Response(null, { status: 200 });
    }
    const image = externalCalls.get(key);
    return image ? new Response(new Uint8Array(image), { headers: { 'content-type': 'image/webp' } }) :
      new Response(null, { status: 404 });
  }) as typeof fetch);
  const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#006050' } }).png().toBuffer();
  const upload = (actor: string) => new Request(origin + editorPath + 'subir-imagen/', {
    method: 'POST', headers: { origin, 'x-fixture-user': actor, 'content-type': 'image/png' }, body: new Uint8Array(png),
  });
  expect((await mediaHandler(upload(stranger)))?.status).toBe(404);
  const uploaded = await mediaHandler(upload(owner));
  expect(uploaded?.status).toBe(200);
  const { url } = await uploaded!.json() as { url: string };
  const imagePath = new URL(url).pathname;
  expect(await (await mediaHandler(upload(owner)))!.json()).toEqual({ url });
  expect(externalCalls.size).toBe(1);
  expect((await mediaHandler(request(imagePath)))?.status).toBe(404);
  expect((await mediaHandler(request(imagePath, owner)))?.status).toBe(200);
  const form = new URLSearchParams({
    assignment: (await repo.clientPage(id, owner)).assignment, name: 'Nombre comercial actualizado', intro: 'Perfil comercial de prueba',
    model: 'urban-motion', palette: 'earth', photos_title: 'Foto de prueba', photos_body: url,
    faq_title: '¿Atienden con cita?', faq_body: 'Consulta el horario.',
    products_title: 'Producto de prueba', products_body: 'Descripción de prueba.',
    order: 'products', visible: 'photos', title: 'Intento de cambiar el SEO',
  });
  form.append('order', 'faq');
  form.append('visible', 'faq');
  form.append('visible', 'products');
  const editRequest = (path: string, actor: string) => new Request(origin + path, {
    method: 'POST', headers: { origin, 'x-fixture-user': actor }, body: form,
  });
  const preview = await handle(editRequest(editorPath + 'vista-previa/', owner));
  expect(preview?.status).toBe(200);
  expect(await preview!.text()).toContain('data-model="urban-motion"');
  expect((await repo.page(id, 'private'))?.business?.model).toBeNull();
  expect((await handle(editRequest(editorPath, owner)))?.status).toBe(303);
  const editorAction = (action: string, model = 'visual-gallery', palette = 'ocean', actor = owner) =>
    handle(request(editorPath, actor, { action, model, palette, assignment: form.get('assignment')! }));
  expect((await editorAction('publish-design', 'visual-gallery', 'ocean', stranger))?.status).toBe(404);
  expect((await editorAction('draft-design'))?.status).toBe(303);
  expect((await repo.page(id, 'private'))?.business).toMatchObject({ model: null, designDraft: { model: 'visual-gallery', palette: 'ocean' } });
  expect((await editorAction('publish-design'))?.status).toBe(303);
  expect((await editorAction('draft-design', 'split-elegance', 'rose'))?.status).toBe(303);
  expect((await editorAction('restore-design'))?.status).toBe(303);
  expect((await repo.page(id, 'private'))?.business?.designDraft).toBeUndefined();
  const saved = (await repo.page(id, 'private'))!;
  expect(saved.title).toBe(seed.title);
  expect(saved.business).toMatchObject({ model: "visual-gallery", palette: "ocean" });
  expect((await editorAction('rollback-design'))?.status).toBe(303);
  expect((await repo.page(id, 'private'))?.business?.model).toBe(seed.content.model);
  expect((await editorAction('rollback-design'))?.status).toBe(303);
  expect(saved.business?.photos[0].url).toBe(url);
  expect(saved.business?.order.slice(0, 2)).toEqual(['products', 'faq']);
  expect((await mediaHandler(request(imagePath)))?.status).toBe(200);
  const personalized = await (await handle(request(seed.route)))!.text();
  expect(personalized).toContain('<title>Nombre comercial actualizado | Cabañas en Boquete</title>');
  expect(personalized).toContain('rel="canonical" href="' + origin + seed.route + '"');
  expect(personalized).toContain('Producto de prueba');
  expect(personalized).toContain('¿Atienden con cita?');
  expect(personalized).not.toContain('Perfil comercial de prueba');
  expect(personalized).not.toContain('Cómo funciona');
  expect(term.kind).toBe('RENTED');

  await apply(id, 'renew', { hours: 24 });
  expect((await repo.clientPages(owner))[0].metrics).toBeNull();
  expect((await mediaHandler(request(imagePath)))?.status).toBe(200);
  expect((await handle(editRequest(editorPath, owner)))?.status).toBe(409);
  await sql`UPDATE ad507.rank_rent_assignments SET started_at=now()-interval '2 days', expires_at=now()-interval '1 day'
    WHERE page_id=${id} AND closed_at IS NULL`;
  expect((await repo.page(seed.route, 'public'))?.commercial_state).toBe('EXPIRED');
  const expired = await (await handle(request(seed.route)))!.text();
  expect(expired).not.toContain(business.name);
  expect(expired).not.toContain('Nombre comercial actualizado');
  expect(expired).toContain('<title>Cabañas en Boquete, Panamá</title>');
  expect(expired).not.toContain('"mainEntity"');
  expect(expired).not.toContain('Alquila esta página');
  expect((await repo.clientPages(owner))).toBeEmpty();
  expect((await mediaHandler(request(imagePath, owner)))?.status).toBe(404);
  await apply(id, 'release');
  expect(await (await handle(request(marketPath)))!.text()).toContain(seed.title);

  const current = (await repo.page(id, 'private'))!;
  const newIntro = 'Introducción editorial revisada para la página pública.';
  const edit = {
    revision: String(current.revision), title: current.title, description: current.description,
    model: current.content.model, palette: current.content.palette, keyword: current.content.keyword,
    intro: newIntro, sections_title: 'Guía revisada', sections_body: 'Contenido editorial autorizado.',
    photos_title: 'Fotografía de prueba', photos_body: 'https://example.test/editorial.webp',
  };
  const editorialPreview = await handle(request(item, admin, { ...edit, action: 'preview-edit' }));
  expect(editorialPreview?.status).toBe(200);
  expect(await editorialPreview!.text()).toContain(newIntro);
  expect(editorialPreview!.headers.get('x-robots-tag')).toContain('noindex');
  expect(await (await handle(request(seed.route)))!.text()).not.toContain(newIntro);
  expect((await handle(request(item, client, { ...edit, action: 'update-publication' })))?.status).toBe(403);
  expect((await dark(request(item, admin, { ...edit, action: 'update-publication' })))?.status).toBe(403);
  expect((await handle(request(item, admin, { ...edit, photos_title: '', photos_body: '', action: 'update-publication' })))?.status).toBe(409);
  expect((await handle(request(item, admin, { ...edit, action: 'update-publication' })))?.status).toBe(303);
  expect((await repo.page(seed.route, 'public'))?.editorial_state).toBe('PUBLISHED');
  expect(await (await handle(request(seed.route)))!.text()).toContain(newIntro);
  expect(await (await handle(request('/sitemap-rank-rent.xml')))!.text()).toContain(seed.route);
  expect((await handle(request(item, admin, { ...edit, action: 'update-publication' })))?.status).toBe(409);
  await apply(id, 'unpublish');
  await apply(id, 'archive');
  expect(await handle(request(seed.route))).toBeNull();
  expect(await (await handle(request('/sitemap-rank-rent.xml')))!.text()).not.toContain(seed.route);
  expect((await repo.detail(id)).history.map(row => row.action)).toContain('ARCHIVE');
}, 20000);
