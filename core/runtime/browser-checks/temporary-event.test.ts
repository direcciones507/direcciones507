import {continuousGallery} from '../continuous-gallery';
import {test,expect} from 'bun:test';
import {chromium} from '@playwright/test';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import sharp from 'sharp';
import {handleTemporaryEventRoutes} from '../temporary-event-routes';
import {createTemporaryEventMedia} from '../temporary-event-media';
import {renderTemporaryEventPage} from '../temporary-event-page';
import {renderTemporaryEventDraftForm} from '../temporary-event-form';
function adapter(executor:any):any{const sql:any={};sql.unsafe=(q:string,args:any[]=[])=>executor.query(q,args).then((r:any)=>r.rows);sql.begin=(fn:any)=>executor.transaction((tx:any)=>fn(adapter(tx)));return sql}
test('Android and desktop: save, recover, upload, private preview, tap-to-advance gallery and reduced motion',async()=>{
 const db=new PGlite(),sql=adapter(db),owner='11111111-1111-4111-8111-111111111111';
 await db.exec('CREATE SCHEMA ad507;CREATE TABLE ad507.users(id uuid PRIMARY KEY);');
 await db.exec(readFileSync(new URL('../schema-proposals/temporary-events.sql',import.meta.url),'utf8'));
 await sql.unsafe('INSERT INTO ad507.users VALUES($1)',[owner]);
 const image=await sharp({create:{width:600,height:400,channels:3,background:'#1760ce'}}).jpeg().toBuffer(),objects=new Map<string,Uint8Array>();
 const media=createTemporaryEventMedia({configurationVerified:true,accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'fixture',secretAccessKey:'fixture'},(async(url:any,options:any)=>{const key=new URL(url).pathname;if(options.method==='PUT'){objects.set(key,options.body);return new Response(null)}return new Response(Buffer.from(objects.get(key)!),{headers:{'content-type':'image/webp'}})}) as typeof fetch);
 const server=Bun.serve({hostname:'127.0.0.1',port:0,fetch:async(req)=>await handleTemporaryEventRoutes(req,{enabled:true,sql,media,payment:null,auth:{currentUser:async()=>({id:owner,roles:['CLIENT']})}})??new Response('Not found',{status:404})});
 const browser=await chromium.launch({executablePath:process.env.AD507_CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 try{
  const context=await browser.newContext({viewport:{width:393,height:851},isMobile:true,hasTouch:true});const page=await context.newPage();const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.url+'panel/evento/nuevo');
  const fields={title:'Fiesta de Santiago',description:'Música y comunidad',startsOn:new Date().toISOString().slice(0,10),endsOn:new Date().toISOString().slice(0,10),hours:'18:00 a 22:00',province:'Veraguas',district:'Santiago',corregimiento:'Santiago',reference:'Parque central',responsibleName:'PRIVATE_NAME',responsibleEmail:'private@example.test',responsiblePhone:'60000000',latitude:'8.1',longitude:'-80.9'};
  for(const [name,value] of Object.entries(fields))await page.locator('[name="'+name+'"]').fill(value);
  for(let i=1;i<=3;i++)await page.locator('[name="photo'+i+'"]').setInputFiles({name:'image.jpg',mimeType:'image/jpeg',buffer:image});
  await page.getByRole('button',{name:'Guardar borrador'}).click();
  await page.waitForFunction(()=>document.getElementById('temporary-event-error')?.textContent?.startsWith('Borrador guardado. Continúa'));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(objects.size).toBe(1);
  expect(await page.locator('#event-after-save').isVisible()).toBe(true);expect(await page.locator('btn-yappy').count()).toBe(0);
  const preview=await page.locator('#event-preview-link').getAttribute('href');await page.clock.install();await page.goto(server.url+preview!.slice(1));
  expect(await page.getByText('Vista previa privada · Aún sin publicar').count()).toBe(1);expect(await page.locator('.photos img').count()).toBe(3);
  await page.waitForFunction(()=>[...document.querySelectorAll<HTMLImageElement>('.photos img')].every(i=>i.complete&&i.naturalWidth>0));expect(await page.content()).not.toContain('PRIVATE_NAME');
  expect(await page.locator('.photo-progress span[aria-current="true"]').count()).toBe(1);
  expect(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor)).toBe('rgb(28, 49, 68)');
  expect(await page.evaluate(()=>document.querySelector('main')!.getBoundingClientRect().width)).toBeLessThanOrEqual(520);
  await page.getByRole('button',{name:'Ver código QR',exact:true}).click();
  expect(await page.locator('.qr-modal').isVisible()).toBe(true);
  await page.getByRole('button',{name:'Cerrar código QR'}).click();
  expect(await page.locator('.qr-modal').isVisible()).toBe(false);
  expect(await page.locator('.photo-counter').textContent()).toBe('1 / 3');
  for(const expected of ['2 / 3','3 / 3','1 / 3','2 / 3']){await page.clock.runFor(3000);expect(await page.locator('.photo-counter').textContent()).toBe(expected);}
  await page.locator('.photo-next').tap();expect(await page.locator('#continuousGallery').isVisible()).toBe(true);
  expect(await page.locator('.cg-count').textContent()).toBe('2 / 3');
  expect(await page.locator('.cg-prev').isVisible()).toBe(true);expect(await page.locator('.cg-next').isVisible()).toBe(true);
  await page.keyboard.press('ArrowRight');expect(await page.locator('.cg-count').textContent()).toBe('3 / 3');
  await page.clock.runFor(10000);expect(await page.locator('.photo-counter').textContent()).toBe('2 / 3');
  await page.getByRole('button',{name:'Cerrar visor de fotografías'}).tap();expect(await page.locator('#continuousGallery').isVisible()).toBe(false);
  await page.clock.runFor(3000);expect(await page.locator('.photo-counter').textContent()).toBe('3 / 3');
  await page.clock.runFor(3000);expect(await page.locator('.photo-counter').textContent()).toBe('1 / 3');
  const draftUrl=server.url+'panel/evento/nuevo?draft='+(await sql.unsafe('SELECT id FROM ad507.temporary_events'))[0].id;
  await page.goto(draftUrl);await page.waitForFunction(()=>document.querySelector<HTMLInputElement>('[name=title]')?.value==='Fiesta de Santiago');
  await page.waitForFunction(()=>document.getElementById('event-quote')?.textContent?.includes('USD 12.99'));
  await page.locator('[name=startsOn]').fill('2030-12-15');await page.locator('[name=endsOn]').fill('2031-02-12');
  await page.getByRole('button',{name:'Guardar cambios'}).click();
  await page.waitForFunction(()=>document.getElementById('event-quote')?.textContent==='60 días · USD 19.99');
  expect((await sql.unsafe('SELECT price_cents FROM ad507.temporary_events'))[0].price_cents).toBe(1999);
  await page.locator('[name=endsOn]').fill('2031-02-13');await page.getByRole('button',{name:'Guardar cambios'}).click();
  // The required duration selector rejects an out-of-range end date before submit.
  expect(await page.locator('[name=durationDays]').evaluate((el:HTMLSelectElement)=>el.validity.valueMissing)).toBe(true);
  expect((await sql.unsafe('SELECT ends_on::text FROM ad507.temporary_events'))[0].ends_on).toBe('2031-02-12');
  for(const width of [360,768,1440]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
  const reduced=await browser.newPage({viewport:{width:393,height:851},reducedMotion:'reduce'});await reduced.clock.install();await reduced.goto(server.url+preview!.slice(1));await reduced.clock.fastForward(20000);expect(await reduced.locator('.photo-counter').textContent()).toBe('1 / 3');
  // Published layout and expired state use the same renderer; test both widths.
  for(const width of [393,1440]){
   await page.setViewportSize({width,height:900});await page.route('https://example.test/**',r=>r.fulfill({body:image,contentType:'image/jpeg'}));
   const event={draft:{...fields,countryCode:'PA',timezone:'America/Panama',latitude:8.1,longitude:-80.9},slug:'fiesta-0123456789abcdef',status:'ACTIVE' as const,paymentConfirmedAt:new Date().toISOString(),photos:['https://example.test/1.jpg','https://example.test/2.jpg','https://example.test/3.jpg']};
   await page.setContent(renderTemporaryEventPage(event));expect(await page.getByRole('link',{name:'Google Maps'}).count()).toBe(0);await page.locator('.directions-menu summary').click();expect(await page.getByRole('link',{name:'Google Maps'}).count()).toBe(1);expect(await page.getByRole('link',{name:'Waze'}).count()).toBe(1);expect(await page.getByRole('link',{name:'Uber'}).count()).toBe(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.setContent(renderTemporaryEventPage({...event,status:'EXPIRED'}));expect(await page.getByText('Este evento ha finalizado.').count()).toBe(1);expect(await page.locator('.actions a').count()).toBe(0);
  }
  expect(errors).toEqual([]);await context.close();await reduced.close();
 }finally{await browser.close();server.stop(true);await db.close()}
},45000);

// Isolated DOM fixtures verify viewer behavior without production writes or plan changes.
test('continuous viewer opens the selected photo, navigates without closing and isolates cards',async()=>{
 const browser=await chromium.launch({executablePath:process.env.AD507_CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 try{
  for(const width of [393,768,1440]){
   const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<1000,isMobile:width<500});
   const photo=(n:number)=>'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><text y="40">'+n+'</text></svg>');
   const html=(numbers:number[])=>continuousGallery('<html><head></head><body style="min-height:2000px"><div id="galeriaFotos">'+numbers.map(n=>'<img width="100" height="100" src="'+photo(n)+'" alt="Foto '+n+'">').join('')+'</div></body></html>');
   await page.setContent(html([1,2,2,3]));
   await page.locator('#galeriaFotos img').nth(1).click();
   expect(await page.locator('.cg-count').textContent()).toBe('2 / 3');
   expect(await page.locator('.cg-image').getAttribute('src')).toBe(photo(2));
   expect(await page.locator('.cg-prev').isVisible()).toBe(true);expect(await page.locator('.cg-next').isVisible()).toBe(true);await page.locator('.cg-next').click();expect(await page.locator('.cg-count').textContent()).toBe('3 / 3');await page.locator('.cg-prev').click();expect(await page.locator('.cg-count').textContent()).toBe('2 / 3');
   expect(await page.getByRole('button',{name:'Cerrar visor de fotografías'}).textContent()).toBe('');
   const closeBox=await page.locator('.cg-close').boundingBox();expect(closeBox!.width).toBeCloseTo(48,1);expect(closeBox!.height).toBeCloseTo(44,1);
   expect(await page.locator('.cg-close').evaluate(el=>getComputedStyle(el).borderRadius)).toBe('999px');
   await page.keyboard.press('ArrowRight');
   expect(await page.locator('.cg-count').textContent()).toBe('3 / 3');expect(await page.locator('#continuousGallery').isVisible()).toBe(true);
   await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowLeft');expect(await page.locator('.cg-count').textContent()).toBe('1 / 3');
   await page.locator('.cg-stage').dispatchEvent('touchstart',{touches:[{identifier:0,clientX:300,clientY:200}]});
   await page.locator('.cg-stage').dispatchEvent('touchend',{changedTouches:[{identifier:0,clientX:100,clientY:205}]});expect(await page.locator('.cg-count').textContent()).toBe('2 / 3');await page.locator('.cg-image').dispatchEvent('click');expect(await page.locator('.cg-count').textContent()).toBe('2 / 3');
   await page.locator('.cg-stage').dispatchEvent('touchstart',{touches:[{identifier:0,clientX:100,clientY:200}]});
   await page.locator('.cg-stage').dispatchEvent('touchend',{changedTouches:[{identifier:0,clientX:300,clientY:205}]});expect(await page.locator('.cg-count').textContent()).toBe('1 / 3');
   expect(await page.evaluate(()=>document.documentElement.style.overflow)).toBe('hidden');await page.keyboard.press('Escape');expect(await page.locator('#continuousGallery').isVisible()).toBe(false);expect(await page.evaluate(()=>document.documentElement.style.overflow)).toBe('');
   // Actual pointer clicks/taps: photo advances, letterbox/backdrop returns to card.
   await page.locator('#galeriaFotos img').first().click();
   await page.locator('.cg-image').evaluate((el:HTMLImageElement)=>el.decode());
   const center=await page.locator('.cg-image').boundingBox();if(!center)throw Error('GALLERY_IMAGE_MISSING');
   const x=center.x+center.width/2,y=center.y+center.height/2;
   if(width<1000)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
   expect(await page.locator('.cg-count').textContent()).toBe('2 / 3');
   if(width<1000)await page.touchscreen.tap(center.x+2,center.y+2);else await page.mouse.click(center.x+2,center.y+2);
   expect(await page.locator('#continuousGallery').isVisible()).toBe(false);
   expect(await page.evaluate(()=>document.documentElement.style.overflow)).toBe('');
   await page.setContent(html([4]));await page.locator('#galeriaFotos img').click();expect(await page.locator('.cg-count').textContent()).toBe('1 / 1');expect(await page.locator('.cg-prev').isVisible()).toBe(false);expect(await page.locator('.cg-next').isVisible()).toBe(false);expect(await page.locator('.cg-image').getAttribute('src')).toBe(photo(4));
   await page.getByRole('button',{name:'Cerrar visor de fotografías'}).click();await page.close();
  }
 }finally{await browser.close();}
},45000);

test('four palettes preview without reload, survive publication and can be edited without replacing event data',async()=>{
 const db=new PGlite(),sql=adapter(db),owner='11111111-1111-4111-8111-111111111111';
 await db.exec('CREATE SCHEMA ad507;CREATE TABLE ad507.users(id uuid PRIMARY KEY);CREATE TABLE ad507.audit_log(id bigint,entity_type text,entity_id text,action text,metadata jsonb,created_at timestamptz);');
 for(const migration of ['temporary-events.sql','temporary-events-palettes.sql']){
  await db.exec(readFileSync(new URL('../schema-proposals/'+migration,import.meta.url),'utf8'));
 }
 await sql.unsafe('INSERT INTO ad507.users VALUES($1)',[owner]);
 const {createTemporaryEventRepository}=await import('../temporary-event-repository');
 const repository=createTemporaryEventRepository(sql);
 const image=await sharp(readFileSync(new URL('../../../img/the1920/interior.jpg',import.meta.url))).resize(640,800,{fit:'cover'}).jpeg().toBuffer();
 const objects=new Map<string,Uint8Array>();
 const media=createTemporaryEventMedia({configurationVerified:true,accountId:'a'.repeat(32),bucket:'direcciones507-media',accessKeyId:'fixture',secretAccessKey:'fixture'},(async(url:any,options:any)=>{
  const key=new URL(url).pathname;
  if(options.method==='PUT'){objects.set(key,options.body);return new Response(null)}
  return new Response(Buffer.from(objects.get(key)!),{headers:{'content-type':'image/webp'}});
 }) as typeof fetch);
 const server=Bun.serve({hostname:'127.0.0.1',port:0,fetch:async(req)=>await handleTemporaryEventRoutes(req,{
  enabled:true,sql,media,payment:null,auth:{currentUser:async()=>({id:owner,roles:['CLIENT']})}
 })??new Response('Not found',{status:404})});
 const browser=await chromium.launch({executablePath:process.env.AD507_CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 try{
  const context=await browser.newContext({viewport:{width:393,height:851},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const page=await context.newPage();
  const palettes=[['Rosa Élite','ROSA_ELITE','#472332'],['Black Prestige','BLACK_PRESTIGE','#151518'],
   ['Olivo Natural','OLIVO_NATURAL','#596346'],['Azul Imperial','AZUL_IMPERIAL','#172D50']];
  const recent=new Date(),dates=[1,3].map(days=>new Date(recent.getTime()+days*86400000).toISOString().slice(0,10));
  const fields={title:'Encuentro en Santiago',description:'Una tarde para compartir música y buenos momentos.',
   startsOn:dates[0],endsOn:dates[1],hours:'18:00 a 22:00',province:'Veraguas',district:'Santiago',
   corregimiento:'Santiago',reference:'Parque central',responsibleName:'Contacto privado',
   responsibleEmail:'private@example.test',responsiblePhone:'60000000',latitude:'8.1',longitude:'-80.9'};
  await page.goto(server.url+'panel/evento/nuevo');
  for(const [name,value] of Object.entries(fields))await page.locator('[name="'+name+'"]').fill(value);
  await page.locator('[name="photo1"]').setInputFiles({name:'image.jpg',mimeType:'image/jpeg',buffer:image});
  const preview=page.frameLocator('#event-live-preview');
  await preview.locator('.photos img').waitFor();
  const select=async(name:string,palette:string,primary:string)=>{
   await page.getByRole('radio',{name,exact:true}).check();
   expect(await page.getByRole('radio',{name,exact:true}).isChecked()).toBe(true);
   expect(await preview.locator('body').getAttribute('data-event-palette')).toBe(palette);
   expect(await preview.locator('body').evaluate(el=>getComputedStyle(el).getPropertyValue('--navy').trim())).toBe(primary);
   expect(await preview.locator('h1').textContent()).toBe(fields.title);
   expect(await preview.locator('.photos img').count()).toBe(1);
  };
  for(const [name,palette,primary] of palettes)await select(name,palette,primary);
  await select(...palettes[0] as [string,string,string]);
  await page.getByRole('button',{name:'Guardar borrador'}).click();
  await page.waitForFunction(()=>document.getElementById('temporary-event-error')?.textContent?.startsWith('Borrador guardado. Continúa'));
  const draftUrl=page.url(),id=new URL(draftUrl).searchParams.get('draft')!;
  for(const [name,palette,primary] of palettes){
   await page.goto(draftUrl);
   await page.waitForFunction(()=>Boolean(document.querySelector<HTMLInputElement>('[name=title]')?.value));
   await preview.locator('.photos img').waitFor();
   await page.getByRole('button',{name:'Pagar',exact:true}).waitFor();
   const previousPalette=(await repository.getOwned(owner,id))?.palette;
   if(previousPalette===palette){
    const puts:string[]=[];
    const track=(request:any)=>{if(request.method()==='PUT'&&request.url().includes('/v1/user/temporary-events/'))puts.push(request.url());};
    page.on('request',track);
    await select(name,palette,primary);
    await page.getByRole('button',{name:'Pagar',exact:true}).click();
    expect(await page.locator('#event-after-save').isVisible()).toBe(true);
    expect(puts).toHaveLength(0);
    page.off('request',track);
   }else{
    await select(name,palette,primary);
    await page.getByRole('button',{name:'Guardar cambios'}).click();
    await page.waitForFunction(()=>document.getElementById('temporary-event-error')?.textContent?.startsWith('Borrador guardado. Continúa'));
   }
   await page.goto(draftUrl);
   await page.waitForFunction(value=>document.querySelector<HTMLInputElement>('[name=palette]:checked')?.value===value,palette);
   expect((await repository.getOwned(owner,id))?.palette).toBe(palette);
  }
  const [order]=await sql.unsafe("INSERT INTO ad507.temporary_event_orders(event_id,provider_order_id,environment,status,confirmed_at) VALUES($1,'fixture123','test','PAID',now()) RETURNING id",[id]);
  await sql.unsafe("UPDATE ad507.temporary_events SET status='AWAITING_PAYMENT',payment_order_id=$2,payment_confirmed_at=now() WHERE id=$1",[id,order.id]);
  expect(await repository.activateVerified(id,order.id)).toBe(true);
  const before=await repository.getOwned(owner,id);
  const beforePhotos=await repository.photos(id);
  await context.route('https://direcciones.lat/evento/**/foto/*',async route=>{
   const response=await fetch(new URL(new URL(route.request().url()).pathname,server.url));
   await route.fulfill({status:response.status,body:Buffer.from(await response.arrayBuffer()),contentType:'image/webp'});
  });
  const publicPage=await context.newPage();
  const publicUrl=server.url+'evento/'+before!.slug;
  await publicPage.goto(publicUrl);
  expect(await publicPage.locator('body').getAttribute('data-event-palette')).toBe('AZUL_IMPERIAL');
  for(const [name,palette,primary] of palettes){
   await page.goto(draftUrl);
   await page.getByRole('button',{name:'Guardar paleta'}).waitFor();
   await preview.locator('.photos img').waitFor();
   await select(name,palette,primary);
   await page.getByRole('button',{name:'Guardar paleta'}).click();
   await page.waitForFunction(()=>document.getElementById('temporary-event-error')?.textContent==='Paleta guardada.');
   await page.goto(draftUrl);
   await page.waitForFunction(value=>document.querySelector<HTMLInputElement>('[name=palette]:checked')?.value===value,palette);
   for(const [width,height] of [[393,851],[768,1024],[1024,768],[1440,900]]){
    await publicPage.setViewportSize({width,height});
    await publicPage.goto(publicUrl);
    expect(await publicPage.locator('body').getAttribute('data-event-palette')).toBe(palette);
    expect(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await publicPage.locator('.photos img').evaluate((image:HTMLImageElement)=>image.decode());
    expect(await publicPage.locator('h1').textContent()).toBe(fields.title);
    if(width===393&&process.env.AD507_PALETTE_SCREENSHOTS){
     await publicPage.screenshot({path:process.env.AD507_PALETTE_SCREENSHOTS+'/'+palette+'.png',fullPage:true});
    }
   }
  }
  const stable=(row:any)=>JSON.stringify({...row,palette:null,updated_at:null});
  expect(stable(await repository.getOwned(owner,id))).toBe(stable(before));
  expect(await repository.photos(id)).toEqual(beforePhotos);
  await context.close();
 }finally{await browser.close();server.stop(true);await db.close()}
},60000);

test('Temporal payment methods leave breathing room below the Yappy phone field',async()=>{
 const browser=await chromium.launch({executablePath:process.env.AD507_CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 try{
  for(const width of [360,393,1440]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.setContent(renderTemporaryEventDraftForm('/v1/user/temporary-events',true,false,{},true));
   await page.locator('#event-after-save').evaluate(el=>el.removeAttribute('hidden'));
   const phone=await page.locator('#event-alias').boundingBox(),yappy=await page.locator('#event-pay-container btn-yappy').boundingBox(),card=await page.locator('#event-pagadito').boundingBox();
   expect(phone).not.toBeNull();expect(yappy).not.toBeNull();expect(card).not.toBeNull();
   expect(yappy!.y-phone!.y-phone!.height).toBeGreaterThanOrEqual(12);
   expect(card!.y-yappy!.y-yappy!.height).toBeGreaterThanOrEqual(10);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.close();
  }
 }finally{await browser.close();}
},30000);
