import { models } from '../rank-rent/model';
import { chromium } from '@playwright/test';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import postgres from 'postgres';

const external = process.env.AD507_TEST_DATABASE_URL;
if (!external) throw Error('AD507_TEST_DATABASE_URL is required');
const url = new URL(external);
if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw Error('TEST_DATABASE_MUST_BE_LOCAL');
const name = 'rank_browser_' + crypto.randomUUID().replaceAll('-', '');
const control = postgres(url.href, { max: 1, connect_timeout: 5 });
await control.unsafe('CREATE DATABASE ' + name);
url.pathname = '/' + name;
const sql = postgres(url.href, { max: 1, onnotice: () => {} });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let core: ReturnType<typeof Bun.spawn> | undefined;
let proxy: ReturnType<typeof Bun.serve> | undefined;
const output = process.env.AD507_RANK_RENT_SCREENSHOTS;
try {
  for (const file of ['0001_core_foundation', '0005_general_google_auth', '0028_rank_rent', '0029_rank_rent_generation']) {
    await sql.unsafe(readFileSync(new URL('../../../db/migrations/' + file + '.sql', import.meta.url), 'utf8'));
  }
  const uid = crypto.randomUUID(), email = 'rank-admin@example.test', secret = randomBytes(48).toString('hex');
  const sid = randomBytes(32).toString('base64url'), exp = Math.floor(Date.now() / 1000) + 3600;
  await sql`INSERT INTO ad507.users(id,email) VALUES(${uid},${email})`;
  await sql`INSERT INTO ad507.user_roles(user_id,role) VALUES(${uid},'ADMIN')`;
  await sql`INSERT INTO ad507.auth_sessions(session_hash,user_id,expires_at)
    VALUES(${createHash('sha256').update(sid).digest('hex')},${uid},to_timestamp(${exp}))`;
  const body = Buffer.from(JSON.stringify({ uid, email, sid, exp, origin: 'https://direcciones.lat' })).toString('base64url');
  const token = body + '.' + createHmac('sha256', secret).update(body).digest('base64url');
  const socket = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() });
  const port = socket.port;
  socket.stop();
  const backend = 'http://127.0.0.1:' + port;
  core = Bun.spawn([process.execPath, 'server.ts'], {
    cwd: new URL('..', import.meta.url).pathname, stdout: 'inherit', stderr: 'inherit',
    env: { PATH: process.env.PATH!, PORT: String(port), DATABASE_URL: url.href,
      AD507_RANK_RENT_ENABLED: 'true', AD507_RANK_RENT_PUBLIC_ENABLED: 'false',
      AD507_GOOGLE_CLIENT_ID: 'local-browser-fixture', AD507_GOOGLE_CLIENT_SECRET: 'local-browser-fixture',
      AD507_SESSION_SECRET: secret, AD507_GOOGLE_REDIRECT_URI: 'https://direcciones.lat/auth/google/callback',
      AD507_AUTH_SUCCESS_URL: '/panel' },
  });
  for (let i = 0; i < 50; ++i) {
    try { if ((await fetch(backend + '/health')).ok) break; } catch {}
    await Bun.sleep(100);
  }
  const ready = await fetch(backend + '/health');
  if (!ready.ok) throw Error('Core not ready');
  proxy = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
    const target = new URL(req.url);
    const headers = new Headers(req.headers);
    headers.set('host', 'direcciones.lat');
    headers.set('x-forwarded-proto', 'https');
    if (req.method === 'POST' && headers.get('origin') === target.origin) headers.set('origin', 'https://direcciones.lat');
    return fetch(backend + target.pathname + target.search, {
      method: req.method, headers, body: req.method === 'GET' ? undefined : await req.arrayBuffer(), redirect: 'manual',
    });
  } });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 980 }, reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'ad507_session', value: token, url: proxy.url.href, httpOnly: true }]);
  const page = await context.newPage();
  if (output) await mkdir(output, { recursive: true });
  async function screenshot(name: string) { if (output) await page.screenshot({ path: output + '/' + name + '.png', fullPage: true }); }
  await page.goto(new URL('/admin', proxy.url).href);
  await page.getByRole('link', { name: 'Rank & Rent' }).click();
  await page.getByRole('heading', { name: 'Generar páginas' }).waitFor();
  async function generate(category: string, localities: string[], status = 'Borrador guardado', capture?: string, research = false) {
    const tab = page.getByRole('navigation', { name: 'Secciones Rank & Rent' }).getByRole('link', { name: 'Generar páginas' });
    if (await tab.count()) await tab.click();
    await page.getByLabel('Categoría comercial').fill(category);
    for (const [i, locality] of localities.entries()) {
      if (i) await page.getByRole('button', { name: 'Añadir localidad' }).click();
      const field = page.locator('[name="locality"]').nth(i);
      await field.fill(locality);
      await field.press('Tab');
      if (!await page.locator('[name="province"]').nth(i).inputValue()) throw Error('Falta sugerencia territorial: ' + locality);
    }
    if (research) {
      await page.getByText('Guardar investigación editorial', { exact: true }).click();
      await page.getByLabel('URL de la fuente comprobada').fill('https://es.tourismpanama.com/lugares-para-visitar/boquete/');
      await page.getByLabel('Hallazgos verificados').fill('Referencia oficial recopilada para revisar el borrador de Boquete.');
    }
    if (capture) await screenshot(capture);
    const submitted = page.waitForResponse(res => new URL(res.url()).pathname === '/admin/rank-rent/generar/' && res.request().method() === 'POST');
    await page.getByRole('button', { name: 'Generar página' }).click();
    const response = await submitted;
    if (response.status() !== 303) throw Error('Generación: HTTP ' + response.status() + ' · ' + (await page.locator('h1').textContent()));
    await page.getByText(localities.length + ' de ' + localities.length + ' procesadas', { exact: true }).waitFor();
    await page.getByText(status, { exact: true }).first().waitFor();
    await page.waitForFunction(({ status, n }) => [...document.querySelectorAll('[data-item-status]')]
      .filter(node => node.textContent === status).length === n &&
      !document.querySelector('[data-process-batch]'), { status, n: localities.length });
  }

  await generate('Cabañas', ['Boquete'], 'Borrador guardado', '01-generacion-individual', true);
  await screenshot('02-borrador-guardado');
  await page.getByRole('link', { name: 'Vista previa' }).click();
  if (!(await page.locator('meta[name=robots]').getAttribute('content'))?.includes('noindex')) throw Error('El borrador se puede indexar');
  await screenshot('03-vista-previa-boquete');
  await page.goBack();
  await generate('Restaurantes', ['Panamá', 'La Chorrera', 'Santiago', 'David', 'Chitré', 'Penonomé'], 'Borrador guardado', '04-generador-por-lotes');
  await screenshot('05-resultados-lote');
  await generate('Alojamientos vacacionales', ['Panamá']);
  await generate('Barberías', ['Santiago']);
  await generate('Talleres', ['David']);
  await generate('Cabañas', ['Boquete'], 'Duplicado');
  await page.getByRole('link', { name: 'Fuente editorial' }).waitFor();
  await screenshot('06-duplicado');

  await sql.unsafe(`CREATE FUNCTION ad507.rank_browser_fail() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.category = 'categoria-de-prueba' THEN RAISE EXCEPTION 'test only'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER rank_browser_fail BEFORE INSERT ON ad507.rank_rent_pages
      FOR EACH ROW EXECUTE FUNCTION ad507.rank_browser_fail()`);
  await generate('Categoría de prueba', ['David'], 'Error');
  await sql.unsafe('DROP TRIGGER rank_browser_fail ON ad507.rank_rent_pages');
  await page.getByRole('button', { name: 'Reintentar esta localidad' }).click();
  await page.getByText('Borrador guardado', { exact: true }).waitFor();
  const [attempt] = await sql`SELECT attempts FROM ad507.rank_rent_generation_items WHERE input->>'category'='Categoría de prueba'`;
  if (attempt.attempts !== 2) throw Error('Se esperaba reintentar solo el registro fallido');

  await page.getByRole('navigation', { name: 'Secciones Rank & Rent' }).getByRole('link', { name: 'Inventario' }).click();
  const expected = ['Cabañas en Boquete', 'Restaurantes en La Chorrera', 'Restaurantes en Panamá',
    'Alojamientos vacacionales en Panamá', 'Barberías en Santiago', 'Talleres en David'];
  for (const title of expected) await page.getByRole('link', { name: new RegExp(title) }).waitFor();
  await screenshot('07-inventario');
  await page.getByRole('link', { name: 'Talleres en David' }).click();
  await page.getByText('Editar borrador', { exact: true }).click();
  await page.getByLabel('Título SEO').fill('Talleres en David | Guía local');
  await page.getByLabel('Paleta').selectOption('mist');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('heading', { name: 'Talleres en David | Guía local' }).waitFor();
  await screenshot('08-editor-visual');
  const [counts] = await sql`SELECT count(*)::int AS total, count(*) FILTER (WHERE editorial_state='DRAFT')::int AS drafts
    FROM ad507.rank_rent_pages`;
  if (counts.total !== 11 || counts.drafts !== 11) throw Error('Inventario inválido');
  if ((await page.request.get(new URL('/panama/cabanas/boquete/', proxy.url).href)).status() !== 404) throw Error('El piloto es público');
  await sql`INSERT INTO ad507.rank_rent_assignments
    (page_id, client_id, kind, expires_at, monthly_cents, currency, business)
    SELECT id, ${uid}, 'RENTED', now() + interval '1 day', 1000, 'USD', '{"name":"Negocio de prueba"}'::jsonb
    FROM ad507.rank_rent_pages WHERE category IN ('talleres', 'barberias')`;
  await page.goto(new URL('/panel', proxy.url).href);
  await page.getByRole('link', { name: 'Mis páginas alquiladas' }).click();
  if (await page.getByRole('link', { name: 'Editar página' }).count() !== 2) throw Error('La cuenta debe administrar ambas páginas');
  await page.locator('section.s').filter({ hasText: 'Talleres en David' }).getByRole('link', { name: 'Editar página' }).click();
  const preview = page.frameLocator('iframe[title="Vista previa de la página"]');
  for (const [id, definition] of Object.entries(models)) {
    const colors = new Set<string>();
    await page.getByLabel('Modelo visual').selectOption(id);
    for (const selected of Object.keys(definition.palettes)) {
      await page.getByLabel('Paleta').selectOption(selected);
      const themed = preview.locator('html[data-model="' + id + '"][data-palette="' + selected + '"]');
      await themed.waitFor();
      colors.add(await themed.evaluate(node => getComputedStyle(node).getPropertyValue('--bg').trim()));
    }
    if (colors.size !== 4) throw Error('El modelo debe tener cuatro paletas diferentes');
    if (output) await preview.locator('.hero').screenshot({ path: output + '/modelo-' + id + '.png' });
  }
  await page.getByLabel('Modelo visual').selectOption('luxury-editorial');
  await page.getByLabel('Paleta').selectOption('mist');
  await page.getByLabel('Descripción del negocio').fill('Presentación de prueba del editor');
  await preview.locator('html[data-model="luxury-editorial"][data-palette="mist"]').waitFor();
  await preview.getByText('Presentación de prueba del editor').waitFor();
  await page.getByRole('checkbox', { name: 'Presentación' }).uncheck();
  await preview.getByText('Presentación de prueba del editor').waitFor({ state: 'detached' });
  await page.getByRole('checkbox', { name: 'Presentación' }).check();
  await preview.getByText('Presentación de prueba del editor').waitFor();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByText('Cambios guardados.', { exact: true }).waitFor();
  await screenshot('09-editor-del-cliente');
  const [profile] = await sql`SELECT p.route, p.title, a.business FROM ad507.rank_rent_assignments a
    JOIN ad507.rank_rent_pages p ON p.id=a.page_id WHERE a.client_id=${uid} AND p.category='talleres'`;
  if (!profile.route.startsWith('/panama/talleres/') || profile.title !== 'Talleres en David | Guía local' ||
      profile.business.model !== 'luxury-editorial' || profile.business.palette !== 'mist') {
    throw Error('La edición del cliente no conservó la URL o los metadatos');
  }
  console.log('Mi Panel: varias asignaciones, editor visual, vista previa real y guardado sin alterar URL ni SEO.');
  console.log('ADMIN Core: seis casos obligatorios, lote de seis, duplicado y fuente reutilizada, fallo reanudado, edición visual y 11 borradores.');
} finally {
  await browser?.close();
  proxy?.stop(true);
  if (core) { core.kill(); await core.exited; }
  await sql.end({ timeout: 1 });
  await control.unsafe('DROP DATABASE ' + name + ' WITH (FORCE)');
  await control.end({ timeout: 1 });
}
