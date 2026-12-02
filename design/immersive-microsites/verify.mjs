import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '../../core/runtime/node_modules/playwright/index.mjs';
import qr from '../../core/runtime/node_modules/qrcode/lib/index.js';

const output = resolve(process.argv[2] ?? '/tmp/direcciones-microsites');
const base = process.argv[3] ?? 'http://127.0.0.1:8913';
const captures = resolve(output, 'capturas');
await mkdir(captures, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
const tiers = ['premium', 'premium-pro', 'lugar'];
const concepts = ['estable', 'cinematic', 'editorial'];
const devices = [
  { name: 'telefono', width: 390, height: 844, hasTouch: true },
  { name: 'tableta-vertical', width: 820, height: 1180, hasTouch: true },
  { name: 'tableta-horizontal', width: 1180, height: 820, hasTouch: true },
  { name: 'escritorio', width: 1440, height: 900, hasTouch: false },
];

function cleanPrototype(html) {
  return html
    .replace(/ data-concept="[^"]+" data-demo-plan="[^"]+"/, '')
    .replace('<link id="microsite-style" rel="stylesheet" href="./concept.css">', '')
    .replace(/<div class="concept-scene"[\s\S]*?<\/svg><\/div>/, '')
    .replace('<a class="concept-primary" href="#publicNavigationTitle">Cómo llegar</a>', '')
    .replace('<script id="microsite-presentation" src="./concept.js"></script>', '');
}

async function installRoutes(context) {
  await context.route(/^https?:/, async route => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(base).origin) return route.continue();
    if (url.hostname === 'raw.githubusercontent.com' && /\/img\/the1920\/[a-z]+\.jpg$/.test(url.pathname)) {
      return route.fulfill({ path: resolve(output, 'media', url.pathname.split('/').at(-1)) });
    }
    if (url.hostname === 'api.qrserver.com') {
      return route.fulfill({ contentType: 'image/png', body: await qr.toBuffer(url.searchParams.get('data')) });
    }
    return route.abort();
  });
}

async function load(page, concept, tier) {
  await page.goto(`${base}/${concept}-${tier}.html`);
  const reject = page.getByRole('button', { name: 'Rechazar', exact: true });
  if (await reject.isVisible()) await reject.click();
  await page.locator('#loaderOverlay').waitFor({ state: 'hidden' });
  if (concept !== 'estable') await page.locator('body.concept-ready').waitFor();
  const logo = page.locator('#logoNegocio');
  if (await logo.isVisible()) await logo.evaluate(image => image.decode());
  await page.evaluate(() => document.fonts.ready);
}

async function galleryMetrics(page) {
  await page.locator('#galeriaFotos').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('#premiumGalleryContainer').classList.contains('pcm-visible'));
  return page.locator('#galeriaFotos').evaluate(stage => {
    const images = [...stage.querySelectorAll('img')].map(image => {
      const css = getComputedStyle(image);
      return [image.offsetWidth, image.offsetHeight, css.objectFit, css.borderRadius, css.transform, css.transition];
    });
    return [stage.offsetWidth, stage.offsetHeight, images];
  });
}

async function links(page) {
  return page.locator('.card a[id]').evaluateAll(nodes => Object.fromEntries(nodes.map(node => [node.id, node.getAttribute('href')])));
}

async function verifyLayout(page, tier, withoutLogo = false) {
  const geometry = await page.evaluate(() => {
    const text = document.querySelector('#nombre');
    const primary = document.querySelector('.concept-primary');
    const visible = element => !!element?.getClientRects().length;
    const outside = [...document.querySelectorAll('.identity-block :is(#nombre,#codigo,.concept-primary), .public-lower-layout :is(a,.accordion-item)')]
      .filter(visible)
      .filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.left < -1 || rect.right > innerWidth + 1 || element.scrollWidth > element.clientWidth + 1;
      }).map(element => element.id || element.className);
    const range = document.createRange();
    range.selectNodeContents(text);
    const lettering = range.getBoundingClientRect();
    const hero = text.closest('.identity-block').getBoundingClientRect();
    return {
      outside,
      horizontalScroll: document.documentElement.scrollWidth > innerWidth,
      heroAction: primary.getBoundingClientRect().bottom <= innerHeight,
      nameFits: lettering.top >= hero.top && lettering.bottom <= hero.bottom && lettering.right <= hero.right,
      description: visible(document.querySelector('#commercialDescription')),
      logo: document.querySelector('#logoNegocio').getAttribute('src'),
      logoVisible: visible(document.querySelector('#logoNegocio')),
      watermark: document.querySelector('#identityWatermark').getAttribute('src'),
      cover: document.querySelector('.concept-scene img')?.getAttribute('src'),
      nav: visible(document.querySelector('#publicNavigationTitle')),
      photos: document.querySelectorAll('#galeriaFotos img').length,
    };
  });
  assert.deepEqual(geometry.outside, [], 'Overflow: ' + page.url());
  assert.equal(geometry.horizontalScroll, false);
  assert.equal(geometry.heroAction, true, 'CTA below viewport: ' + page.url());
  assert.equal(geometry.nameFits, true);
  const hasLogo = tier !== 'lugar' && !withoutLogo;
  const hasCover = tier !== 'premium' && !withoutLogo;
  assert.equal(geometry.logoVisible, hasLogo);
  assert.equal(geometry.logo, hasLogo ? './media/sample-logo.svg' : '');
  assert.equal(geometry.watermark, hasLogo ? new URL('./media/sample-logo.svg', page.url()).href : null);
  assert.equal(geometry.cover, hasCover ? './media/interior.jpg' : undefined);
  assert.equal(geometry.nav, true, 'Navigation is hidden: ' + page.url());
  assert.equal(geometry.description, tier !== 'premium');
  assert.equal(geometry.photos, tier === 'premium' ? 0 : 3);
}

async function verifyActions(page, hasTouch) {
  await page.locator('.concept-primary').focus();
  assert.equal(await page.locator('.concept-primary').evaluate(node => node.matches(':focus-visible')), true);
  await page.keyboard.press('Enter');
  assert.equal(new URL(page.url()).hash, '#publicNavigationTitle');
  await page.locator('#btnQR').click();
  const qrDialog = page.locator('#addressQrModal[open]');
  await qrDialog.waitFor();
  await qrDialog.locator('img').evaluate(image => image.decode());
  await qrDialog.getByRole('button', { name: 'Cerrar código QR' }).click();
  await page.getByRole('button', { name: 'Fotografía siguiente', exact: true }).click();
  assert.equal(await page.locator('.premium-gallery-dot[aria-current="true"]').getAttribute('aria-label'), 'Ver fotografía 2');
  if (hasTouch) {
    const active = page.locator('#galeriaFotos img[tabindex="0"]');
    await active.scrollIntoViewIfNeeded();
    const rect = await active.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (const distance of [20, 45, 75, 100]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - distance, y }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.locator('#galeriaFotos img[tabindex="0"]').focus();
    await page.keyboard.press('ArrowRight');
  }
  await page.locator('.premium-gallery-dot[aria-current="true"][aria-label="Ver fotografía 3"]').waitFor();
  const active = page.locator('#galeriaFotos img[tabindex="0"]');
  await active.click();
  const viewer = page.locator('#continuousGallery[open]');
  await viewer.waitFor();
  assert.equal(await viewer.locator('.cg-count').textContent(), '3 / 3');
  await viewer.getByRole('button', { name: 'Foto siguiente' }).click();
  assert.equal(await viewer.locator('.cg-count').textContent(), '1 / 3');
  await page.keyboard.press('Escape');
  await viewer.waitFor({ state: 'hidden' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.locator('.orbit-trace').evaluate(el => getComputedStyle(el).animationName), 'none');
  assert.equal(await page.locator('#nombre').evaluate(el => getComputedStyle(el).animationName), 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}

try {
  const dataPattern = /const data = (\{"ok":true,[^\n]+\});/;
  for (const tier of tiers) {
    const stable = await readFile(resolve(output, `estable-${tier}.html`), 'utf8');
    const stableData = stable.match(dataPattern);
    const { logo, ...withoutLogo } = JSON.parse(stableData[1]);
    const variants = concepts.slice(1).map(concept => `${concept}-${tier}`);
    if (tier !== 'lugar') variants.push(`cinematic-${tier}-sin-logo`);
    for (const variant of variants) {
      const clean = cleanPrototype(await readFile(resolve(output, variant + '.html'), 'utf8'));
      if (tier === 'lugar' || variant.endsWith('-sin-logo')) {
        assert.deepEqual(JSON.parse(clean.match(dataPattern)[1]), withoutLogo);
        assert.equal(clean.replace(dataPattern, () => stableData[0]), stable);
      } else {
        assert.equal(clean, stable);
      }
    }
  }
  for (const { name, width, height, hasTouch } of devices) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch });
    await installRoutes(context);
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const tier of tiers) {
      let originalLinks;
      let originalGallery;
      for (const concept of concepts) {
        await load(page, concept, tier);
        if (concept === 'estable') {
          originalLinks = await links(page);
          if (tier === 'premium-pro') originalGallery = await galleryMetrics(page);
        } else {
          await verifyLayout(page, tier);
          assert.deepEqual(await links(page), originalLinks);
          if (tier === 'premium-pro') {
            assert.deepEqual(await galleryMetrics(page), originalGallery);
            await page.evaluate(() => scrollTo(0, 0));
          }
        }
        // Let the original reveals settle before the full-height comparison.
        for (const section of await page.locator('.pcm-reveal:visible').all()) {
          await section.scrollIntoViewIfNeeded();
          await section.evaluate(node => new Promise(resolve => {
            if (getComputedStyle(node).opacity === '1') return resolve();
            const started = performance.now();
            const settle = () => {
              if (getComputedStyle(node).opacity === '1' || performance.now() - started > 950) resolve();
              else requestAnimationFrame(settle);
            };
            requestAnimationFrame(settle);
          }));
        }
        await page.evaluate(() => scrollTo(0, 0));
        await page.screenshot({ path: resolve(captures, `${tier}-${name}-${concept}.jpg`), type: 'jpeg', quality: 82, fullPage: true });
        if (concept !== 'estable' && tier === 'premium-pro' && ['escritorio', 'telefono'].includes(name)) {
          await verifyActions(page, hasTouch);
        }
      }
    }
    for (const plan of ['premium', 'premium-pro']) {
      await load(page, 'cinematic', plan + '-sin-logo');
      await verifyLayout(page, plan, true);
      await page.screenshot({ path: resolve(captures, `${plan}-${name}-cinematic-sin-logo.jpg`), type: 'jpeg', quality: 82 });
    }
    assert.deepEqual(errors, []);
    console.log(`OK ${name} ${width} × ${height}, tres planes y tres versiones`);
    await context.close();
  }
  const context = await browser.newContext({ viewport: { width: 320, height: 740 } });
  await installRoutes(context);
  const page = await context.newPage();
  for (const concept of concepts.slice(1)) for (const tier of tiers) {
    await load(page, concept, tier);
    await verifyLayout(page, tier);
    await page.setViewportSize({ width: 1024, height: 780 });
    await page.waitForFunction(() => document.querySelector('.public-navigation-section .main-nav-grid'));
    await verifyLayout(page, tier);
    await page.setViewportSize({ width: 320, height: 740 });
  }
  await context.close();
  console.log('OK 320 px y cambio de tamaño, reversión byte por byte y carrusel estable');
} finally {
  await browser.close();
}
