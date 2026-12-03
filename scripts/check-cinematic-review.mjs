import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '../core/runtime/node_modules/playwright/index.mjs';
import qr from '../core/runtime/node_modules/qrcode/lib/index.js';

const output = resolve(process.argv[2] ?? '/tmp/direcciones-cinematic-core');
const base = process.argv[3] ?? 'http://127.0.0.1:8914';
const captures = resolve(output, 'capturas');
await mkdir(captures, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const tiers = ['premium', 'premium-pro', 'premium-sin-logo', 'premium-pro-sin-logo', 'premium-pro-sin-fotos', 'lugar'];
const styles = ['classic', 'cinematic'];
const devices = [
  { name: 'android', width: 360, height: 800, hasTouch: true },
  { name: 'iphone', width: 390, height: 844, hasTouch: true },
  { name: 'tableta-vertical', width: 820, height: 1180, hasTouch: true },
  { name: 'tableta-horizontal', width: 1180, height: 820, hasTouch: true },
  { name: 'escritorio', width: 1440, height: 900, hasTouch: false },
];

async function installRoutes(context) {
  await context.route(/^https?:/, async route => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(base).origin) return route.continue();
    if (url.hostname === 'raw.githubusercontent.com') {
      const file = url.pathname.match(/\/img\/(the1920\/(?:interior|martini|mojito)\.jpg|logos\/jbarberlogo\.png)$/)?.[1];
      if (file) return route.fulfill({ path: new URL('../img/' + file, import.meta.url).pathname });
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
  if (concept !== 'classic') await page.locator('body.cinematic-ready').waitFor();
  const logo = page.locator('#logoNegocio');
  if (await logo.isVisible()) await logo.evaluate(image => image.decode());
  const cover = page.locator('.concept-scene img');
  if (await cover.count()) await cover.evaluate(image => image.decode());
  await page.evaluate(() => document.fonts.ready);
}

async function verifyGallerySize(page) {
  const stage = page.locator('#galeriaFotos');
  const active = stage.locator('img[tabindex="0"]');
  await active.evaluate(image => image.decode());
  await page.waitForFunction(() => {
    const gallery = document.querySelector('#galeriaFotos');
    const image = gallery.querySelector('img[tabindex="0"]');
    return image?.offsetHeight > 0 && Math.abs(gallery.offsetHeight - image.offsetHeight) <= 1;
  });
  const { naturalRatio, ratio, fit } = await active.evaluate(image => ({
    naturalRatio: image.naturalWidth / image.naturalHeight,
    ratio: image.offsetWidth / image.offsetHeight,
    fit: getComputedStyle(image).objectFit,
  }));
  await active.evaluate(image => Promise.allSettled(image.getAnimations().map(animation => animation.finished)));
  const spacing = await stage.evaluate(gallery => {
    const shell = gallery.parentElement;
    const heading = shell.querySelector('.gallery-heading-row');
    const controls = shell.querySelector('.premium-gallery-controls');
    const lowerLayout = document.querySelector('.public-lower-layout');
    const photo = gallery.querySelector('img[tabindex="0"]');
    return {
      topMargin: parseFloat(getComputedStyle(shell).marginTop),
      abovePhoto: photo.getBoundingClientRect().top - heading.getBoundingClientRect().bottom,
      belowPhoto: controls.getBoundingClientRect().top - photo.getBoundingClientRect().bottom,
      afterControls: lowerLayout.getBoundingClientRect().top + parseFloat(getComputedStyle(lowerLayout).paddingTop) - controls.getBoundingClientRect().bottom,
    };
  });
  assert.ok(spacing.topMargin <= 22, JSON.stringify(spacing));
  assert.ok(spacing.abovePhoto >= -1 && spacing.abovePhoto <= 7, JSON.stringify(spacing));
  assert.ok(spacing.belowPhoto >= -1 && spacing.belowPhoto <= 7, JSON.stringify(spacing));
  assert.ok(spacing.afterControls >= 0 && spacing.afterControls <= 25, JSON.stringify(spacing));
  assert.equal(fit, 'contain');
  assert.ok(Math.abs(ratio / naturalRatio - 1) < 0.025);
}

async function swipeLeft(page, target) {
  await target.scrollIntoViewIfNeeded();
  const rect = await target.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (const distance of [20, 45, 75, 100]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - distance, y }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function links(page) {
  return page.locator('.card a[id]').evaluateAll(nodes => Object.fromEntries(nodes.map(node => [node.id, node.getAttribute('href')])));
}

async function verifyLayout(page, tier) {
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
    const description = document.querySelector('#commercialDescription').getBoundingClientRect();
    const gallery = document.querySelector('#premiumGalleryContainer').getBoundingClientRect();
    const wideLayout = matchMedia('(min-width: 900px) and (orientation: landscape)').matches;
    return {
      outside,
      wideLayout,
      descriptionBesideGallery: description.right <= gallery.left && description.bottom > gallery.top,
      horizontalScroll: document.documentElement.scrollWidth > innerWidth,
      heroAction: primary.getBoundingClientRect().bottom <= innerHeight,
      nameFits: lettering.top >= hero.top && lettering.bottom <= hero.bottom && lettering.right <= hero.right,
      description: visible(document.querySelector('#commercialDescription')),
      logo: document.querySelector('#logoNegocio').getAttribute('src'),
      logoVisible: visible(document.querySelector('#logoNegocio')),
      watermark: document.querySelector('#identityWatermark').getAttribute('src'),
      cover: document.querySelector('.concept-scene img')?.getAttribute('src'),
      nav: visible(document.querySelector('#publicNavigationTitle')),
      marks: [...document.querySelectorAll('.main-nav-grid a:not([hidden]) .cinematic-nav-icon')]
        .filter(icon => icon.getBoundingClientRect().width >= 24).length,
      hours: visible(document.querySelector('#horario')),
      social: visible(document.querySelector('#btnWeb')),
      photos: document.querySelectorAll('#galeriaFotos img').length,
    };
  });
  assert.deepEqual(geometry.outside, [], 'Overflow: ' + page.url());
  assert.equal(geometry.horizontalScroll, false);
  assert.equal(geometry.heroAction, true, 'CTA below viewport: ' + page.url());
  assert.equal(geometry.nameFits, true);
  const hasLogo = tier !== 'lugar' && !tier.endsWith('-sin-logo');
  const hasCover = tier === 'lugar' || tier.startsWith('premium-pro') && !tier.endsWith('-sin-fotos');
  assert.equal(geometry.logoVisible, hasLogo);
  if (hasLogo) {
    assert.match(geometry.logo, /\/logos\/jbarberlogo\.png$/);
    assert.equal(geometry.logo, geometry.watermark);
  } else {
    assert.equal(geometry.logo, '');
    assert.equal(geometry.watermark, null);
  }
  assert.equal(Boolean(geometry.cover), hasCover);
  if (hasCover) assert.match(geometry.cover, /\/the1920\/interior\.jpg$/);
  assert.equal(geometry.nav, true);
  assert.equal(geometry.hours, true);
  assert.equal(geometry.marks, 4);
  assert.equal(geometry.social, tier !== 'lugar');
  assert.equal(geometry.description, tier.startsWith('premium-pro') || tier === 'lugar');
  assert.equal(geometry.photos, hasCover ? 3 : 0);
  if (geometry.description && geometry.photos) {
    assert.equal(geometry.descriptionBesideGallery, geometry.wideLayout && tier !== 'lugar', page.url());
  }
}

async function verifyMotion(page, tier, device) {
  const card = page.locator('.card');
  const navigation = card.locator('.public-navigation-section');
  const business = card.locator('.public-business-info');
  for (const selector of ['.public-navigation-section', '.public-business-info', '.premium-footer']) {
    await card.locator(selector).scrollIntoViewIfNeeded();
    const revealed = card.locator(selector + '.pcm-visible');
    await revealed.waitFor({ state: 'visible' });
    assert.equal(await revealed.evaluate(section => getComputedStyle(section).animationName), 'cinematic-enter');
  }
  const buttons = navigation.locator('.nav-box:not([hidden])');
  assert.deepEqual(await buttons.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).animationDelay)),
    ['0s', '0.045s', '0.09s', '0.135s']);
  const details = business.locator('#btnHorario');
  await details.click();
  const value = details.locator('.accordion-value');
  assert.equal(await value.evaluate(node => getComputedStyle(node).animationName), 'cinematic-fade');
  await details.click();
  assert.ok((await card.locator('#btnGoogleSecundario').getAttribute('href')).startsWith('https://www.google.com/maps'));

  const gallery = card.locator('#premiumGalleryContainer');
  if (await gallery.isVisible()) {
    await gallery.scrollIntoViewIfNeeded();
    await card.locator('#premiumGalleryContainer.pcm-visible').waitFor({ state: 'visible' });
    assert.equal(await gallery.evaluate(node => getComputedStyle(node).animationName), 'cinematic-fade');
  }
  if (['premium', 'premium-pro', 'lugar'].includes(tier)) {
    await navigation.scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(captures, `motion-${tier}-${device}.jpg`), animations: 'disabled', type: 'jpeg', quality: 82 });
  }
}

async function verifyActions(page, hasTouch) {
  const stage = page.locator('#galeriaFotos');
  // Vary only the gallery media, leaving the commercial cover fixture intact.
  await stage.locator('img').evaluateAll(async images => {
    const dimensions = [[960, 540], [540, 960], [720, 720]];
    await Promise.all(images.map((image, i) => {
      const [width, height] = dimensions[i];
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width +
        '" height="' + height + '"><rect width="100%" height="100%" fill="#345"/></svg>';
      image.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
      return image.decode();
    }));
  });
  await verifyGallerySize(page);
  await page.locator('.concept-primary').focus();
  assert.equal(await page.locator('.concept-primary').evaluate(node => node.matches(':focus-visible')), true);
  await page.keyboard.press('Enter');
  assert.equal(new URL(page.url()).hash, '#publicNavigationTitle');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: async data => { window.reviewShared = data; } });
  });
  await page.locator('#btnShare').click();
  assert.equal(await page.evaluate(() => window.reviewShared?.url),
    await page.locator('link[rel="canonical"]').getAttribute('href'));
  await page.locator('#btnQR').click();
  const qrDialog = page.locator('#addressQrModal[open]');
  await qrDialog.waitFor();
  await qrDialog.locator('img').evaluate(image => image.decode());
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.card').isVisible(), false);
  assert.equal(await page.locator('#addressQrPoster').isVisible(), true);
  await page.emulateMedia({ media: 'screen' });
  await qrDialog.getByRole('button', { name: 'Cerrar código QR' }).click();
  await page.getByRole('button', { name: 'Fotografía siguiente', exact: true }).click();
  assert.equal(await page.locator('.premium-gallery-dot[aria-current="true"]').getAttribute('aria-label'), 'Ver fotografía 2');
  await verifyGallerySize(page);
  if (hasTouch) {
    await swipeLeft(page, page.locator('#galeriaFotos img[tabindex="0"]'));
  } else {
    await page.locator('#galeriaFotos img[tabindex="0"]').focus();
    await page.keyboard.press('ArrowRight');
  }
  await page.locator('.premium-gallery-dot[aria-current="true"][aria-label="Ver fotografía 3"]').waitFor();
  await verifyGallerySize(page);
  const active = page.locator('#galeriaFotos img[tabindex="0"]');
  await active.click();
  const viewer = page.locator('#continuousGallery[open]');
  await viewer.waitFor();
  assert.equal(await viewer.locator('.cg-count').textContent(), '3 / 3');
  const next = viewer.locator('.cg-next');
  if (hasTouch) {
    assert.equal(await next.isVisible(), false);
    await swipeLeft(page, viewer.locator('.cg-image'));
  } else {
    await viewer.locator('.cg-stage').hover();
    await next.click();
  }
  assert.equal(await viewer.locator('.cg-count').textContent(), '1 / 3');
  if (hasTouch) await viewer.getByRole('button', { name: 'Cerrar visor de fotografías' }).click();
  else {
    await page.keyboard.press('ArrowLeft');
    assert.equal(await viewer.locator('.cg-count').textContent(), '3 / 3');
    await page.keyboard.press('Escape');
  }
  await viewer.waitFor({ state: 'hidden' });
  await active.click();
  await viewer.waitFor();
  assert.equal(await viewer.locator('.cg-image').evaluate(image => getComputedStyle(image).objectFit), 'contain');
  await viewer.locator('.cg-stage').click({ position: { x: 2, y: 20 } });
  await viewer.waitFor({ state: 'hidden' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.locator('.public-navigation-section').evaluate(el => getComputedStyle(el).animationName), 'none');
  assert.equal(await page.locator('.orbit-trace').evaluate(el => getComputedStyle(el).animationName), 'none');
  assert.equal(await page.locator('#nombre').evaluate(el => getComputedStyle(el).animationName), 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}

async function verifyMotionFallback() {
  const context = await browser.newContext();
  try {
    await installRoutes(context);
    await context.addInitScript(() => { delete window.IntersectionObserver; });
    const page = await context.newPage();
    await load(page, 'cinematic', 'premium-pro');
    for (const selector of ['#commercialDescription', '#premiumGalleryContainer', '.public-navigation-section']) {
      const section = page.locator(selector);
      assert.equal(await section.isVisible(), true);
      assert.equal(await section.evaluate(node => getComputedStyle(node).opacity), '1');
    }
  } finally {
    await context.close();
  }
}

try {
  await verifyMotionFallback();
  for (const { name, width, height, hasTouch } of devices) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch, isMobile: hasTouch });
    await installRoutes(context);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const tier of tiers) {
      let originalLinks;
      for (const concept of styles) {
        await load(page, concept, tier);
        const gallery = ['premium-pro', 'premium-pro-sin-logo', 'lugar'].includes(tier);
        if (concept === 'classic') {
          originalLinks = await links(page);
        } else {
          await verifyLayout(page, tier);
          assert.deepEqual(await links(page), originalLinks);
          if (gallery) await verifyGallerySize(page);
          if (['premium', 'premium-pro', 'lugar'].includes(tier)) await verifyMotion(page, tier, name);
        }
        await page.evaluate(() => {
          scrollTo(0, 0);
          return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        await page.screenshot({ path: resolve(captures, `${tier}-${name}-${concept}.jpg`), type: 'jpeg', quality: 82 });
        if (concept === 'cinematic' && tier === 'premium-pro') {
          await verifyActions(page, hasTouch);
        }
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`OK ${name} ${width} × ${height}: seis registros, Classic y Cinematic`);
  }
} finally {
  await browser.close();
}
