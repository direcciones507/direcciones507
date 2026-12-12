import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { draft, marketPath, origin } from '../rank-rent/model';
import { pilotDrafts, pilotPage } from '../rank-rent/pilots';
import { landing, marketplace } from '../rank-rent/render';
import { rankRentRepository } from '../rank-rent/repository';
import { createRankRentRoutes } from '../rank-rent/routes';

const external = process.env.AD507_TEST_DATABASE_URL;
const databaseName = 'rank_rent_test_' + crypto.randomUUID().replaceAll('-', '');
const admin = crypto.randomUUID(), client = crypto.randomUUID(), other = crypto.randomUUID();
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
    for (const name of ['0001_core_foundation', '0028_rank_rent', '0028_rank_rent']) {
      await setup.unsafe(readFileSync(new URL(name + '.sql', root), 'utf8'));
    }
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

test.skipIf(!external)('persists unique pages and isolates editorial, administrative and commercial lifecycles', async () => {
  const seed = pilotDrafts[1];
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
  expect(available).toContain('rel="canonical" href="' + origin + seed.route);
  expect(available).toContain('application/ld+json');
  expect(await (await handle(request('/sitemap-rank-rent.xml')))!.text()).toContain(seed.route);
  expect(await (await handle(request(marketPath + '?country=PA&locality=Boquete')))!.text()).toContain(seed.title);
  expect(await (await handle(request(marketPath + '?country=CO')))!.text()).not.toContain(seed.title);
  expect(await handle(new Request('https://direcciones507.com' + seed.route))).toBeNull();

  const listing = marketPath + id + '/';
  const recent = await Promise.all([
    handle(request(listing, client, {})), handle(request(listing, client, {})),
  ]);
  expect(recent.every(response => response?.status === 303)).toBe(true);
  expect((await repo.detail(id)).requests).toHaveLength(1);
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

  const business = { name: 'Registro de prueba aislado', whatsapp: '+507 1234-5678', hours: '09:00–17:00' };
  await apply(id, 'rent', { client_id: owner, business });
  const rented = await (await handle(request(seed.route)))!.text();
  expect(rented).toContain(business.name);
  expect(rented).toContain('https://wa.me/50712345678');
  expect(rented).not.toContain('Alquila esta página');
  expect(await (await handle(request(marketPath)))!.text()).not.toContain(seed.title);
  expect((await handle(request('/panel/rank-rent/' + id + '/', stranger, { name: 'Ajeno' })))?.status).toBe(404);
  expect((await handle(request('/panel/rank-rent/' + id + '/', owner, { name: business.name, palette: 'mist', route: '/ajeno/', monthly_cents: '1' })))?.status).toBe(303);
  const updated = (await repo.page(seed.route, 'public'))!;
  expect(updated).toMatchObject({ route: seed.route, monthly_cents: 12345, business: { palette: 'mist' } });
  expect((await repo.clientPages(stranger))).toBeEmpty();

  expect((await handle(request('/rank-rent/event/', undefined, { page: id, kind: 'VISIT', consent: 'false' })))?.status).toBe(204);
  expect((await repo.clientPages(owner))[0].metrics).toBeNull();
  expect((await handle(request('/rank-rent/event/', undefined, { page: id, kind: 'VISIT', consent: 'true' })))?.status).toBe(204);
  expect((await repo.clientPages(owner))[0].metrics).toEqual({ VISIT: 1 });

  await apply(id, 'renew', { hours: 24 });
  expect((await repo.clientPages(owner))[0].metrics).toBeNull();
  await sql`UPDATE ad507.rank_rent_assignments SET started_at=now()-interval '2 days', expires_at=now()-interval '1 day'
    WHERE page_id=${id} AND closed_at IS NULL`;
  expect((await repo.page(seed.route, 'public'))?.commercial_state).toBe('EXPIRED');
  const expired = await (await handle(request(seed.route)))!.text();
  expect(expired).not.toContain(business.name);
  expect(expired).not.toContain('Alquila esta página');
  expect((await repo.clientPages(owner))).toBeEmpty();
  await apply(id, 'release');
  expect(await (await handle(request(marketPath)))!.text()).toContain(seed.title);
  await apply(id, 'unpublish');
  await apply(id, 'archive');
  expect(await handle(request(seed.route))).toBeNull();
  expect(await (await handle(request('/sitemap-rank-rent.xml')))!.text()).not.toContain(seed.route);
  expect((await repo.detail(id)).history.map(row => row.action)).toContain('ARCHIVE');
}, 20000);
