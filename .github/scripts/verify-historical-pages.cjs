const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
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
  if (phase !== 'preflight') return;
  const response = await request.get(src.href);
  assert.equal(response.status(), 200);
  const png = PNG.sync.read(await response.body());
  assert.equal(decodeQr(new Uint8ClampedArray(png.data), png.width, png.height)?.data, original);
}

const socialIds = {instagram:'btnInstagram',facebook:'btnFacebook',tiktok:'btnTikTok',web:'btnWeb'};
const viewports = [
  {width:1440,height:900}, {width:1024,height:768}, {width:768,height:1024},
  {width:412,height:840}, {width:390,height:844},
];

async function checkFinishing(page, card, address) {
  await card.locator('body.cinematic-ready[data-historical-card]').waitFor();
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    const logo = card.locator('#logoNegocio');
    if (address.media.some(media => media.type === 'LOGO')) {
      await logo.waitFor();
      const hasCover = await card.locator('.concept-scene > img').count() > 0;
      const expected = hasCover ? Math.min(136, Math.max(88, viewport.width * 0.1)) :
        Math.min(168, Math.max(108, viewport.width * 0.12));
      const width = await logo.evaluate(element =>
        getComputedStyle(element).objectFit === 'contain' ? element.getBoundingClientRect().width : 0);
      assert.ok(Math.abs(width - expected) < 1, 'logo at width '+viewport.width+' ('+width+'px, expected '+expected+'px)');
    }
    for (const social of address.socials) {
      const id = socialIds[social.platform.toLowerCase()];
      assert.ok(id, 'registered social platform is supported');
      const link = card.locator('#'+id);
      await link.waitFor();
      assert.equal(new URL(await link.getAttribute('href')).href, new URL(social.url).href);
    }
    assert.equal(await card.locator('#btnSaveContact').isVisible(), address.type === 'BUSINESS');
  }
  if (address.type === 'BUSINESS') {
    const reject = card.getByRole('button',{name:'Rechazar',exact:true});
    if (await reject.isVisible()) await reject.click();
    const download = page.waitForEvent('download');
    await card.locator('#btnSaveContact').click();
    const file = await download;
    assert.equal(file.suggestedFilename(), address.code+'.vcf');
    const content = await readFile(await file.path(), 'utf8');
    assert.match(content, /^BEGIN:VCARD\r?\nVERSION:3\.0/);
    assert.ok(content.includes('URL:'+address.url));
  }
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
    await checkFinishing(page, page, address);
  } else {
    if (phase === 'pages') {
      await page.addInitScript(() => {
        if (window.top !== window) return;
        window.legacyCardPainted = false;
        function sample() {
          const card = document.querySelector('body > .card');
          if (card && getComputedStyle(document.body).opacity !== '0' &&
              card.getBoundingClientRect().height > 0) window.legacyCardPainted = true;
          if (!document.querySelector('body > iframe[style*="visibility: visible"]')) requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      });
      await page.route(endpoint, async route => {
        await new Promise(resolve => setTimeout(resolve, 450));
        await route.continue();
      });
    }
    const navigation = await page.goto(original, { waitUntil: 'domcontentloaded' });
    assert.equal(navigation.status(), 200);
    if (phase === 'pages') {
      const selector = 'iframe[src="' + endpoint + '"]';
      await page.locator(selector).waitFor({ state: 'visible' });
      const frame = page.frameLocator(selector);
      await frame.locator('body.cinematic-ready[data-concept="cinematic"]').waitFor();
      await checkQr(frame, page.request, original);
      await checkFinishing(page, frame, address);
      assert.equal(await page.evaluate(() => window.legacyCardPainted), false, 'legacy card painted while loading');
      if (code === codes[0]) {
        await page.unroute(endpoint);
        await page.route(endpoint, route => route.fulfill({status:503}));
        await page.reload({waitUntil:'domcontentloaded'});
        await page.waitForFunction(() => {
          const card = document.querySelector('body > .card');
          return card && getComputedStyle(document.body).opacity === '1' &&
            !document.documentElement.hasAttribute('data-historical-card-loading');
        });
        assert.equal(page.url(), original);
      }
    } else {
      await checkQr(page, page.request, original);
    }
    assert.equal(page.url(), original);
  }
  console.log(code + ' | ' + phase + ' | ' + original + ' | comprobado');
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
    for (const failure of failures) console.error('::error::'+failure.reason.message.replace(/%/g,'%25').replace(/\r/g,'%0D').replace(/\n/g,'%0A'));
    if (failures.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
