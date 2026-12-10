import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {chromium, devices} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fixtures = JSON.parse(readFileSync(process.env.ACCOUNT_FIXTURES || '/tmp/ad507-account-fixtures.json'));
const leaflet = readFileSync(new URL('../radar/ui/vendor/leaflet.js', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJioAAAAASUVORK5CYII=', 'base64');
const browser = await chromium.launch(process.env.CHROMIUM_PATH ?
  {executablePath:process.env.CHROMIUM_PATH, args:['--no-sandbox']} : {});
const cases = [
  {plan:'TEMPORARY', fixture:'temporaryMap', device:devices['iPhone 13']},
  {plan:'RESIDENTIAL', fixture:'latam', device:devices['Pixel 7']},
  {plan:'BUSINESS_PREMIUM_PRO', fixture:'plan', device:{...devices['iPad Mini'], viewport:{width:768,height:1024}}},
  {plan:'BUSINESS_PREMIUM', fixture:'admin', device:{...devices['iPad Mini landscape'], viewport:{width:1024,height:768}}},
  {plan:'PLACE', fixture:'pa', device:{viewport:{width:1440,height:900}}},
];

try {
  for (const {plan,fixture,device} of cases) {
    const temporary = plan === 'TEMPORARY';
    const admin = fixture === 'admin';
    const context = await browser.newContext({...device, reducedMotion:'reduce',
      permissions:['geolocation'], geolocation:{latitude:8.52,longitude:-80.24}});
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const base = fixture === 'pa' ? 'https://direcciones507.com' : 'https://direcciones.lat';
    const path = temporary ? '/panel/evento/nuevo' : admin ? '/admin/create' : '/panel';
    const id = '11111111-1111-4111-8111-111111111111';
    let saved;
    let signalSave;
    const saving = new Promise(resolve=>{signalSave=resolve;});
    await page.route('**/*', async route => {
      const {pathname,hostname} = new URL(route.request().url());
      if (pathname === path && route.request().isNavigationRequest()) {
        const {headers,html} = fixtures[fixture];
        return route.fulfill({headers, contentType:'text/html', body:html});
      }
      if (pathname === '/assets/location-picker-leaflet-1.9.4.js') {
        return route.fulfill({contentType:'text/javascript', body:leaflet});
      }
      if (hostname === 'tile.openstreetmap.org') return route.fulfill({contentType:'image/png', body:png});
      if (pathname === '/v1/user/panel') return route.fulfill({json:{
        ok:true,user:{email:'test@example.invalid'}, addresses:[],orders:[],billingExempt:admin,
        plans:['BUSINESS_PREMIUM','BUSINESS_PREMIUM_PRO'].map(code=>({code,name:code})),
        actions:{prepareRequest:true,submitRequest:true},
      }});
      if (pathname === '/v1/user/temporary-events' && route.request().method() === 'GET') {
        return route.fulfill({json:{events:[]}});
      }
      if (/^\/v1\/(user|admin)\/(temporary-events|requests)$/.test(pathname) && route.request().method() === 'POST') {
        const body = route.request().postData();
        saved = temporary ? JSON.parse(body) : JSON.parse(body.match(/name="payload"\r\n\r\n([^\r\n]+)/)[1]);
        signalSave();
        return route.fulfill({json:{ok:true,id,event:{id},request:{id,status:'DRAFT'}}});
      }
      if (pathname === '/v1/user/temporary-events/'+id) return route.fulfill({json:{event:{id},quote:{days:1,currency:'USD',amountCents:1299}}});
      return route.fulfill({status:404,body:''});
    });
    await page.goto(base + path + (temporary ? '' : '?selectedPlan=' + plan));
    if (!temporary) {
      await page.locator('#requestForm').waitFor();
      const reject = page.getByRole('button',{name:'Rechazar',exact:true});
      if (await reject.isVisible()) await reject.click();
      if (!admin) assert.equal(await page.locator('#plan option[value="BUSINESS_PREMIUM"]').count(),0);
      if (plan.startsWith('BUSINESS')) assert.equal(await page.locator('#plan').inputValue(),plan);
    }
    const map = page.locator('[data-location-map]');
    await map.locator('.leaflet-tile-loaded').first().waitFor();
    const tile = map.locator('.leaflet-tile-loaded').first();
    assert.notEqual(await tile.evaluate(element => getComputedStyle(element).transform), 'none');
    if (temporary) {
      const formerRule = await page.addStyleTag({content:'@media(prefers-reduced-motion:reduce){.temporary-event-form *{transform:none!important}}'});
      assert.equal(await tile.evaluate(element => getComputedStyle(element).transform), 'none');
      await formerRule.evaluate(style=>style.remove());
    }
    const before = await tile.evaluate(element => getComputedStyle(element).transform);
    await map.locator('.leaflet-control-zoom-in').click();
    await page.waitForFunction(old => {
      const tile = document.querySelector('[data-location-map] .leaflet-tile-loaded');
      return tile && getComputedStyle(tile).transform !== old;
    }, before);
    const toggle = page.locator('[data-map-touch]');
    if (await toggle.isVisible()) {
      assert.equal(await map.evaluate(el=>getComputedStyle(el).touchAction), 'pan-y');
      await toggle.click();
      assert.equal(await map.evaluate(el=>getComputedStyle(el).touchAction), 'none');
      await toggle.click();
    }
    if (!device.hasTouch) {
      const bounds = await map.boundingBox();
      const pane = map.locator('.leaflet-map-pane');
      const initialTransform = await pane.evaluate(el=>el.style.transform);
      await page.mouse.move(bounds.x+120,bounds.y+105);
      await page.mouse.down();
      await page.mouse.move(bounds.x+170,bounds.y+130,{steps:6});
      await page.mouse.up();
      assert.notEqual(await pane.evaluate(el=>el.style.transform),initialTransform);
    }
    await map.click({position:{x:120,y:110}});
    const marker = map.locator('.location-map-pin');
    await marker.waitFor();

    const displayed = () => temporary ?
      Promise.all(['latitude','longitude'].map(name=>page.locator('[name='+name+']').inputValue())).then(values=>values.map(Number)) :
      page.locator('#coordinates').inputValue().then(value=>value.split(',').map(Number));
    const selected = await displayed();
    if (!device.hasTouch) {
      const pin = await marker.boundingBox();
      await page.mouse.move(pin.x+pin.width/2,pin.y+pin.height/2);
      await page.mouse.down();
      await page.mouse.move(pin.x+pin.width/2+30,pin.y+pin.height/2+20,{steps:5});
      await page.mouse.up();
      assert.notDeepEqual(await displayed(),selected);
    }
    const url = page.locator('[data-map-link]');
    await url.fill('https://www.google.com/maps/place/X/@9,-82,15z/data=!3d8.12!4d-80.15');
    await page.locator('[data-map-link-apply]').click();
    assert.deepEqual(await displayed(),[8.12,-80.15]);
    await page.locator('[data-map-position]').click();
    await page.locator('[data-map-status]').filter({hasText:'8.520000, -80.240000'}).waitFor();
    assert.deepEqual(await displayed(),[8.52,-80.24]);
    const expected = [8.345678,-80.456789];
    if (temporary) {
      await page.locator('[name=latitude]').fill(String(expected[0]));
      await page.locator('[name=longitude]').fill(String(expected[1]));
      for (const [name,value] of Object.entries({title:'Evento de prueba',description:'Evento de prueba',
        province:'Panamá',district:'Panamá',corregimiento:'Prueba',responsibleName:'Prueba',
        responsibleEmail:'test@example.invalid',responsiblePhone:'60000000',startsOn:'2026-12-20',endsOn:'2026-12-20'})) {
        await page.locator('input[name='+name+'],textarea[name='+name+']').fill(value);
      }
      await page.locator('#temporary-event-draft button[type=submit]').click();
    } else {
      await page.locator('#coordinates').fill(expected.join(', '));
      await page.locator('#name').fill('Dirección de prueba');
      await page.locator('#reference').fill('Referencia de prueba');
      if (plan.startsWith('BUSINESS') || plan === 'PLACE') {
        await page.locator(plan === 'PLACE' ? '#cover' : '#logo').setInputFiles({name:'map.png',mimeType:'image/png',buffer:png});
      }
      await page.locator('#requestTermsAccepted').check();
      await page.getByRole('button',{name:plan==='BUSINESS_PREMIUM_PRO'?'Guardar cambios':'Vista previa',exact:true}).click();
      if(plan!=='BUSINESS_PREMIUM_PRO')await page.locator('#send').click();
    }
    await Promise.race([saving, page.waitForTimeout(1500)]);
    assert.deepEqual(await displayed(),expected);
    assert.deepEqual([saved?.latitude,saved?.longitude],expected,plan+' sends the selected coordinates');
    await context.close();
    console.log(plan + ' | ' + device.viewport.width + '×' + device.viewport.height + ' | pin, zoom, ubicación y guardado');
  }
} finally {
  await browser.close();
}
