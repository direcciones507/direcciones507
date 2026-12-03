const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { PNG } = require('pngjs');
const decodeQr = require('jsqr');

const pages = 'https://direcciones507.com';
const core = 'https://cuenta.direcciones507.com';
const phase = process.env.VERIFICATION_PHASE;
const codes = [
  'THE1920', 'LABDIESELMONTERO', 'JIMENEZBARBER', 'TRANSPORTEJEDIDIAS',
  'LAURAMARIASTUDIO', 'MORATRUCK',
].map(name => 'AD507-' + name);

async function checkQr(card, request, original) {
  const qr = card.locator('#qrImg');
  await qr.waitFor({ state: 'attached' });
  const src = new URL(await qr.getAttribute('src'));
  assert.equal(src.origin, 'https://api.qrserver.com');
  assert.equal(src.searchParams.get('data'), original);
  const response = await request.get(src.href);
  assert.equal(response.status(), 200);
  const png = PNG.sync.read(await response.body());
  assert.equal(decodeQr(new Uint8ClampedArray(png.data), png.width, png.height)?.data, original);
}

async function verify(page, code) {
  const original = pages + '/' + code.toLowerCase() + '/';
  const response = await page.request.get(core + '/v1/addresses/' + code);
  assert.equal(response.status(), 200, 'CORE public record');
  const { ok, address } = await response.json();
  assert.ok(ok && address.extras.historical && ['BUSINESS', 'PLACE'].includes(address.type));
  assert.equal(address.code, code);
  assert.equal(address.url, original);

  const historical = await page.request.get(original);
  assert.equal(historical.status(), 200, 'historical link');
  assert.equal(historical.url(), original);
  const html = await historical.text();
  const marker = html.match(/<!-- AD507-CUTOVER:([a-f0-9-]{36}):([a-f0-9]{64}) -->/);
  assert.ok(marker, 'published cutover marker');
  const endpoint = core + '/v1/historical-card/' + marker[1] + '/' + marker[2] + '/' + code;

  if (phase === 'core') {
    const frame = await page.goto(endpoint, { waitUntil: 'domcontentloaded' });
    assert.equal(frame.status(), 200, 'CORE iframe endpoint');
    assert.match(frame.headers()['content-security-policy'], /frame-ancestors https:\/\/direcciones507\.com;/);
    await page.locator('body.cinematic-ready[data-concept="cinematic"]').waitFor();
    await checkQr(page, page.request, original);
  } else {
    const navigation = await page.goto(original, { waitUntil: 'domcontentloaded' });
    assert.equal(navigation.status(), 200);
    if (phase === 'pages') {
      const selector = 'iframe[src="' + endpoint + '"]';
      await page.locator(selector).waitFor({ state: 'visible' });
      const frame = page.frameLocator(selector);
      await frame.locator('body.cinematic-ready[data-concept="cinematic"]').waitFor();
      await checkQr(frame, page.request, original);
    } else {
      await checkQr(page, page.request, original);
    }
    assert.equal(page.url(), original);
  }
  console.log(code + ' | ' + phase + ' | ' + original + ' | QR decodificado');
}

async function main() {
  assert.ok(['preflight', 'core', 'pages'].includes(phase));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const results = await Promise.allSettled(codes.map(async code => {
      const page = await browser.newPage();
      page.setDefaultTimeout(15000);
      try {
        // Keep this check read-only, including analytics and legacy fallback traffic.
        await page.route('**/*', route => {
          const url = new URL(route.request().url());
          if (route.request().method() !== 'GET' || url.origin === 'https://script.google.com') {
            return route.abort();
          }
          return route.continue();
        });
        await verify(page, code);
      } catch (error) {
        throw new Error(code + ' | ' + error.message);
      } finally {
        await page.close();
      }
    }));
    const failures = results.filter(result => result.status === 'rejected');
    for (const failure of failures) console.error(failure.reason.message);
    if (failures.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
