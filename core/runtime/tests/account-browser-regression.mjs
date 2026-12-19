// Isolated real-browser regression. All account and request data below is synthetic.
import {mkdirSync,readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixtures=JSON.parse(readFileSync(process.env.ACCOUNT_FIXTURES||'/tmp/ad507-account-fixtures.json','utf8'));
for(const [name,{html}]of Object.entries(fixtures)){
 for(const [i,m]of [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].entries())new Script(m[1],{filename:name+'-'+i});
}
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-gpu']}: {})});
const id='11111111-1111-4111-8111-111111111111';
const plans=['BUSINESS_FREE','BUSINESS_PREMIUM','BUSINESS_PREMIUM_PRO'].map(code=>({code,name:code}));
let passed=0;
const screenshotDir=process.env.ACCOUNT_REVIEW_SCREENSHOTS;
if(screenshotDir)mkdirSync(screenshotDir,{recursive:true});

try{
 // Mi Panel: isolate editors and return to the card only after a confirmed save.
 for(const viewport of [{width:390,height:844},{width:1440,height:1000}]){
  const context=await browser.newContext({viewport}),page=await context.newPage();page.setDefaultTimeout(7000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  let content={revision:'',menu:null,offers:[]},rejectCatalog=true;
  const request={id,name:'Negocio de prueba',type:'BUSINESS',status:'ACTIVE',countryCode:'PA',latitude:8,longitude:-80,reference:'Referencia de prueba',extras:{plan:'BUSINESS_FREE',workflow:'PUBLISHED'},media:[],socials:[],canEdit:true,version:1};
  await page.route('https://direcciones.lat/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/panel')return route.fulfill({status:200,...fixtures.plan,body:fixtures.plan.html});
   if(path==='/v1/user/panel')return route.fulfill({json:{ok:true,user:{email:'test@example.invalid'},addresses:[{id,source:'USER_REQUEST',name:request.name,addressType:'BUSINESS',planCode:'BUSINESS_FREE',planName:'Negocio',status:'ACTIVE',workflow:'PUBLISHED',canArchive:true,publicUrl:'https://direcciones.lat/ad507-test/'}],orders:[],plans,actions:{prepareRequest:true,submitRequest:true}}});
   if(path==='/v1/user/requests/'+id)return route.fulfill({json:{request}});
   if(path==='/v1/user/requests/'+id+'/edit')return route.fulfill({json:{request}});
   if(path==='/v1/user/business-content/'+id){
    if(route.request().method()==='GET')return route.fulfill({json:{content}});
    const body=route.request().postData()||'';
    if(body.includes('name="action"')&&body.includes('name="title"')){
     content={...content,revision:'offer',offers:[{id,title:'Oferta de prueba',description:'Promoción',active:true,expires:'',asset:{id,mime:'image/webp'}}]};
    }else{
     if(rejectCatalog){rejectCatalog=false;return route.fulfill({status:400,json:{error:'INVALID_LINK'}});}
     content={...content,revision:'catalog',menu:{kind:'catalog',link:'https://example.com/catalogo'}};
    }
    return route.fulfill({json:{content}});
   }
   return route.fulfill({status:404,body:''});
  });
  await page.goto('https://direcciones.lat/panel?country=PA');await page.locator('[data-business-editor]').waitFor();
  if(await page.getByRole('button',{name:'Rechazar',exact:true}).isVisible())await page.getByRole('button',{name:'Rechazar',exact:true}).click();
  const commercial=page.locator('.business-content-editor'),detail=page.locator('#requestDetail');
  await page.locator('[data-business-editor]').click();await commercial.locator('[data-menu-section] > details').first().waitFor();
  assert.equal(await commercial.locator('details[open]').count(),0);
  await page.locator('[data-edit-address]').click();await detail.locator('form').waitFor();assert.equal(await commercial.count(),0);
  await page.locator('[data-business-editor]').click();await commercial.locator('[data-menu-section] > details').first().waitFor();assert.equal(await detail.isVisible(),false);
  const catalog=commercial.locator('[data-menu-section] > details').nth(1);
  await catalog.locator('summary').click();await catalog.locator('select[name="mode"]').selectOption('link');await catalog.locator('input[name="link"]').fill('https://example.com/catalogo');
  await catalog.getByRole('button',{name:'Publicar catálogo',exact:true}).click();
  await catalog.locator('[role="alert"]').filter({hasText:'Introduce un enlace HTTPS válido'}).waitFor();
  assert.equal(await catalog.locator('input[name="link"]').inputValue(),'https://example.com/catalogo');
  await catalog.getByRole('button',{name:'Publicar catálogo',exact:true}).click();
  await page.locator('[data-address-save-status]').filter({hasText:'Catálogo publicado correctamente.'}).waitFor();assert.equal(await commercial.count(),0);
  await page.locator('[data-business-editor]').click();await commercial.locator('[data-menu-section] > details').first().waitFor();assert.equal(await commercial.locator('details[open]').count(),0);
  await commercial.locator('[data-offers-section] > details > summary').click();const offer=commercial.locator('[data-action="offer"]');await commercial.locator('[data-offers-section] details details > summary').click();
  await offer.locator('[name="title"]').fill('Oferta de prueba');await offer.locator('[name="description"]').fill('Promoción');
  await offer.locator('[name="file"]').setInputFiles({name:'offer.png',mimeType:'image/png',buffer:Buffer.from('synthetic image')});
  await offer.getByRole('button',{name:'Publicar oferta',exact:true}).click();await page.locator('[data-address-save-status]').filter({hasText:'Oferta publicada correctamente.'}).waitFor();assert.equal(await commercial.count(),0);
  await page.locator('[data-edit-address]').click();await detail.locator('form').waitFor();
  await detail.getByRole('button',{name:'Guardar cambios gratis',exact:true}).click();
  await page.locator('[data-address-save-status]').filter({hasText:'Cambios guardados correctamente.'}).waitFor();assert.equal(await detail.isVisible(),false);
  assert.deepEqual(errors,[]);await context.close();console.log('PASS: retractable Mi Panel editors and success confirmation at '+viewport.width+'px.');
 }
 // Shared card + real Radar UI; every HTTP request is isolated and no real account is used.
 for(const registrationKind of ['user','owner']){
  const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'}),page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>console.error('RADAR_PAGE_ERROR',e.stack||e.message));
  const radar='https://radar.direcciones.lat',latam='https://direcciones.lat';let loginPosts=0,logoutPosts=0;
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),path=url.pathname;
   if(![radar,latam].includes(url.origin))return route.abort();
   if(url.origin===radar){
    if(path==='/')return route.fulfill({contentType:'text/html',body:readFileSync(new URL('../radar/ui/index.html',import.meta.url),'utf8').replace('</head>','<meta name="radar-registration-profiles" content="true"></head>')});
    if(path.startsWith('/radar/ui/')&&!path.includes('..')){
     const asset=path.slice('/radar/ui/'.length);
     // This test covers authentication, so no map engines or remote tiles are required.
     if(asset.includes('vendor/')||asset==='raster-map.js')return route.fulfill({status:404,body:''});
     return route.fulfill({contentType:asset.endsWith('.css')?'text/css':'text/javascript',body:readFileSync(new URL('../radar/ui/'+asset,import.meta.url))});
    }
    if(path==='/v1/auth/me')return route.fulfill({status:request.headers().cookie?.includes('__Secure-ad507_radar_session=isolated-test')?200:401,json:request.headers().cookie?.includes('__Secure-ad507_radar_session=isolated-test')?{user:{id:'00000000-0000-4000-8000-000000000001',roles:['CLIENT']}}:{error:'UNAUTHENTICATED'}});
    if(path==='/v1/radar/map')return route.fulfill({json:{type:'FeatureCollection',features:[]}});
    if(path==='/auth/logout'){logoutPosts++;return route.fulfill({status:204,headers:{'set-cookie':'__Secure-ad507_radar_session=; Max-Age=0; Path=/; Secure; HttpOnly; Domain=direcciones.lat; SameSite=Lax'}});}
   }else{
    if(path==='/auth/radar')return route.fulfill({status:302,headers:{location:url.searchParams.get('panel')==='1'?latam+'/panel?radar=1'+(url.searchParams.get('add')==='1'?'&addLocal=1':'')+'#radarAccountSection':loginPosts?radar+'/':latam+'/commercial/international?access=1&radar=1'}});
    if(path==='/panel')return route.fulfill({contentType:'text/html; charset=utf-8',body:fixtures.plan.html});
    if(path==='/'||path==='/commercial/international')return route.fulfill({contentType:'text/html',body:fixtures.commercial.html});
    if(path==='/v1/user/panel')return route.fulfill({status:401,json:{error:'UNAUTHENTICATED'}});
    if(path==='/v1/auth/email/login'){
     loginPosts++;assert.equal(request.method(),'POST');assert.equal(request.headers().origin,latam);
     assert.deepEqual(request.postDataJSON(),{email:'radar-browser@example.invalid',password:'synthetic-password-123',token:''});
     return route.fulfill({json:{ok:true,redirect:radar+'/'},headers:{'set-cookie':'__Secure-ad507_radar_session=isolated-test; Path=/; Secure; HttpOnly; Domain=direcciones.lat; SameSite=Lax'}});
    }
   }
   return route.fulfill({status:404,body:''});
  });
  await page.goto(radar+'/');await page.locator('#addButton').click();await page.getByRole('button',{name:registrationKind==='owner'?'Soy propietario de un comercio':'Soy usuario',exact:true}).click();await page.waitForURL(latam+'/commercial/international?access=1&radar=1');
  if(await page.getByRole('button',{name:'Rechazar',exact:true}).isVisible()){
   // The access dialog is modal: close it before using a background consent control.
   await page.getByRole('button',{name:'Cerrar acceso',exact:true}).click();
   await page.getByRole('button',{name:'Rechazar',exact:true}).click();
   await page.reload();await page.locator('#latamAccess').waitFor({state:'visible'});
  }
  await page.locator('#latamAccessEmail').fill('radar-browser@example.invalid');await page.locator('#latamAccessPassword').fill('synthetic-password-123');
  await page.locator('#latamEmailSubmit').click();
  if(registrationKind==='owner'){
   await page.waitForURL(latam+'/panel?radar=1&addLocal=1#radarAccountSection');
  }else{
   await page.waitForURL(radar+'/');
   try{await page.locator('#addDialog').waitFor({state:'visible'});}
   catch(error){
    const diag=await page.evaluate(()=>({url:location.href,button:document.querySelector('#accountButton')?.textContent,storage:sessionStorage.getItem('radarAction'),dialogOpen:document.querySelector('#addDialog')?.open,logoutPresent:!!document.querySelector('#radarLogoutButton'),logoutVisible:!document.querySelector('#radarLogoutButton')?.hidden}));
    console.error('RADAR_COMMUNITY_RESUME_DIAGNOSTIC',JSON.stringify(diag));
    throw error;
   }
   assert.equal(await page.locator('#accountButton').innerText(),'Mi panel');
   assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('radarAction')).type),'add');
   assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('radarAction')).registrationKind),'user');
   assert.equal(await page.locator('#ownerRegistrationFields').isVisible(),false);
   // A modal dialog makes controls outside it inert. Close it before checking the header.
   await page.locator('#addDialog [data-close]').click();
   const logoutView=await page.locator('#radarLogoutButton').evaluate(el=>({hidden:el.hidden,display:getComputedStyle(el).display}));
   assert.equal(logoutView.hidden,false,'Authenticated Radar logout must be unhidden: '+JSON.stringify(logoutView));
   assert.equal(await page.locator('#radarLogoutButton').isVisible(),true);
   await page.locator('#accountButton').click();
   await page.waitForURL(latam+'/panel?radar=1#radarAccountSection');
  }
  assert.equal(loginPosts,1);assert.equal(logoutPosts,0);
  const cookie=(await context.cookies(radar)).find(c=>c.name==='__Secure-ad507_radar_session');assert.ok(cookie?.httpOnly&&cookie?.secure);
  assert.ok((await context.cookies(radar)).some(c=>c.name==='__Secure-ad507_radar_session'&&c.httpOnly&&c.secure));
  await context.close();console.log('PASS: isolated Radar -> dedicated shared LATAM email card -> automatic Radar pending add action -> CORE account; no real accounts or writes.');
 }

 for(const viewport of [{width:390,height:844},{width:820,height:1180},{width:1440,height:1000}]){
  const homeContext=await browser.newContext({viewport,hasTouch:viewport.width===390}),home=await homeContext.newPage();home.setDefaultTimeout(7000);
  await home.route('**/*',route=>new URL(route.request().url()).pathname==='/'?route.fulfill({status:200,contentType:'text/html',body:fixtures.home507.html}):route.fulfill({status:404,body:''}));
  await home.goto('https://direcciones507.com/');
  assert.equal(await home.locator('[data-commercial-plan="BUSINESS_PREMIUM"]').isVisible(),false);
  const homePlans={};
  for(const plan of ['PLACE','TEMPORARY_ADDRESS','BUSINESS_PREMIUM_PRO']){
   const card=home.locator('[data-commercial-plan="'+plan+'"]');
   await card.locator('.btn-plan-action-trigger').click();
   const expected=plan==='TEMPORARY_ADDRESS'?'https://direcciones.lat/panel/evento/nuevo':'https://direcciones.lat/panel?country=PA&origin=507&selectedPlan='+plan;
   assert.equal(await home.locator('#plan507Continue').getAttribute('href'),expected);
   homePlans[plan]={title:await home.locator('#plan507Title').textContent(),price:await home.locator('#plan507Price').textContent(),features:await home.locator('#plan507Features li').allTextContents(),summary:await card.locator('.plan-507-summary').textContent(),style:await card.evaluate(c=>{const s=getComputedStyle(c);return [s.backgroundColor,s.borderRadius,s.padding];})};
   await home.locator('#plan507Close').click();
  }
  const latam=await homeContext.newPage();latam.setDefaultTimeout(7000);
  await latam.route('**/*',route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/')return route.fulfill({contentType:'text/html',body:fixtures.commercial.html});
   if(path==='/v1/user/panel')return route.fulfill({status:401,json:{ok:false,error:'UNAUTHENTICATED'}});
   return route.fulfill({status:404,body:''});
  });
  await latam.goto('https://direcciones.lat/');
  if(await latam.getByRole('button',{name:'Rechazar',exact:true}).isVisible())await latam.getByRole('button',{name:'Rechazar',exact:true}).click();
  assert.equal(await latam.locator('[data-commercial-plan="BUSINESS_PREMIUM"]').count(),0);
  for(const [plan,expected]of Object.entries(homePlans)){
   const card=latam.locator('[data-commercial-plan="'+plan+'"]');await card.click();
   await latam.locator('#latamPlanDetails').waitFor({state:'visible'});
   assert.equal(await latam.locator('#latamPlanDetailsTitle').textContent(),expected.title);
   assert.equal(await latam.locator('#latamPlanDetailsPrice').textContent(),expected.price);
   assert.deepEqual(await latam.locator('#latamPlanDetailsFeatures li').allTextContents(),expected.features);
   assert.equal(await card.locator('.latam-plan-action>p').textContent(),expected.summary);
   assert.deepEqual(await card.evaluate(c=>{const s=getComputedStyle(c);return [s.backgroundColor,s.borderRadius,s.padding];}),expected.style);
   assert.equal(await latam.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.equal(await latam.locator('#latamPlanDetails').evaluate(c=>c.scrollWidth<=c.clientWidth+1),true);
   await latam.locator('#latamPlanDetailsBack').click();
  }
  for(const [entry,dialogPage] of [['latam',latam],['507',home]]){
   if(entry==='507'){
    await home.route('https://direcciones.lat/**',route=>{
     const path=new URL(route.request().url()).pathname;
     if(path==='/')return route.fulfill({contentType:'text/html',body:fixtures.commercial.html});
     if(path==='/v1/user/panel')return route.fulfill({status:401,json:{error:'UNAUTHENTICATED'}});
     if(path==='/auth/google/login')return route.fulfill({contentType:'text/html',body:'<p>Google simulado</p>'});
     return route.fulfill({status:404,body:''});
    });
    if(await home.locator('#headerMenuToggle').isVisible())await home.locator('#headerMenuToggle').click();
    await home.locator('.btn-nav-login').click();
    assert.equal(new URL(home.url()).searchParams.get('origin'),'507');
   }else{
    await latam.route('https://direcciones.lat/auth/google/login?*',route=>route.fulfill({contentType:'text/html',body:'<p>Google simulado</p>'}));
    const login=latam.locator('.latam-account a.latam-outline[data-latam-session="guest"]');
    if(!await login.isVisible())await latam.locator('.latam-menu > summary').click();
    await login.click();
   }
   const dialog=dialogPage.locator('#latamAccess');
   await dialog.waitFor();
   const google=dialog.locator('#latamGoogleAccess');
   assert.equal(await dialog.evaluate(el=>el.querySelector('form button')===document.activeElement),true);
   const bounds=await dialog.evaluate(el=>['h2','#latamAccessCountry','#latamGoogleAccess','#latamAccessEmail'].map(selector=>el.querySelector(selector).getBoundingClientRect().top));
   assert.deepEqual(bounds,[...bounds].sort((a,b)=>a-b));
   if(screenshotDir&&viewport.width===390)await dialog.screenshot({path:screenshotDir+'/ingreso-'+entry+'.png'});
   if(viewport.width===390)await google.tap();
   else await google.click();
   await dialogPage.waitForURL(url=>url.pathname==='/auth/google/login'&&url.searchParams.get('country')==='PA');
  }
  await homeContext.close();
  // Checkout is rendered without provider activity or real payment. Keep the
  // official Yappy custom-element host and verify responsive legibility.
  const payContext=await browser.newContext({viewport});
  const payPage=await payContext.newPage();payPage.setDefaultTimeout(7000);
  const checkoutErrors=[];payPage.on('pageerror',e=>checkoutErrors.push(e.message));
  await payPage.route('https://bt-cdn.yappy.cloud/**',route=>route.fulfill({status:200,contentType:'application/javascript',body:''}));
  await payPage.route('https://direcciones.lat/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/panel/payments/'+id)return route.fulfill({status:200,contentType:'text/html',body:fixtures.payment.html});
    if(path==='/v1/user/requests/'+id+'/payment')return route.fulfill({status:200,json:{ok:true,quote:{amountCents:4999,orderId:null}}});
    return route.fulfill({status:404,body:''});
  });
  await payPage.goto('https://direcciones.lat/panel/payments/'+id);
  await payPage.locator('#checkout').waitFor({state:'visible'});
  assert.equal(await payPage.locator('#quote').textContent(),'Pago anual: $49.99 USD · Vigencia 12 meses · Sin cobro automático');
  assert.equal(await payPage.locator('btn-yappy').count(),1);
  assert.equal(await payPage.locator('.back-link').getAttribute('href'),'/panel');
  const backStyle=await payPage.locator('.back-link').evaluate(link=>({
    label:link.textContent.replace(/\\s+/g,' ').trim(),
    decoration:getComputedStyle(link).textDecorationLine,
    background:getComputedStyle(link).backgroundColor,
    borderRadius:getComputedStyle(link).borderRadius
  }));
  assert.equal(backStyle.label,'←Volver a Mi cuenta');
  assert.equal(backStyle.decoration,'none');
  assert.notEqual(backStyle.background,'rgba(0, 0, 0, 0)');
  assert.notEqual(backStyle.borderRadius,'0px');

  assert.doesNotMatch(await payPage.locator('main').innerText(),/PayPal|Activación tras confirmación auténtica/);
  assert.equal(await payPage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true);
  const background=await payPage.locator('main').evaluate(main=>getComputedStyle(main).backgroundColor);
  assert.equal(background,'rgb(255, 255, 255)');
  assert.deepEqual(checkoutErrors,[]);
  await payContext.close();
  for(const status of [200,401,503]){
   const context=await browser.newContext({viewport});const page=await context.newPage();page.setDefaultTimeout(7000);const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   let panelReads=0,activeStatus=status,savedRequests=0;
   await context.route('https://direcciones.lat/**',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/panel')return route.fulfill({status:200,...fixtures.plan,body:fixtures.plan.html});
    if(url.pathname==='/v1/user/panel'){panelReads++;return route.fulfill({status:activeStatus,json:activeStatus===200?{ok:true,user:{email:'test@example.invalid'},addresses:[{id,source:'USER_REQUEST',name:'Solicitud de prueba',addressType:'BUSINESS',planCode:'BUSINESS_PREMIUM_PRO',planName:'Premium Pro',status:'PENDING_REVIEW',workflow:'PAYMENT_PENDING'}],orders:[],plans,actions:{prepareRequest:true,submitRequest:true}}:{ok:false,error:status===401?'UNAUTHENTICATED':'USER_PANEL_UNAVAILABLE'}});}
    if(url.pathname==='/v1/user/code-availability')return url.searchParams.get('name')==='codigo-ocupado'?route.fulfill({status:409,json:{ok:false,error:'CANONICAL_CODE_COLLISION'}}):route.fulfill({json:{ok:true,available:true,code:url.searchParams.get('name')}});
    if(url.pathname==='/v1/user/requests'&&route.request().method()==='POST'){
     savedRequests++;
     return route.fulfill({json:{request:{id,status:'DRAFT',workflow:'PAYMENT_PENDING'},paymentUrl:'/panel/payments/'+id}});
    }
    if(url.pathname==='/panel/payments/'+id)return route.fulfill({contentType:'text/html',body:fixtures.paymentWithCard.html});
    if(url.pathname==='/v1/user/requests/'+id+'/payment')return route.fulfill({json:{quote:{mode:'ANNUAL',amountCents:2499}}});
    if(url.pathname==='/v1/user/requests/'+id+'/preview')return route.fulfill({contentType:'text/html',body:fixtures.premiumDraftPreview.html});
    if(url.pathname==='/v1/user/requests/'+id)return route.fulfill({json:{request:{id,name:'Solicitud de prueba',type:'BUSINESS',status:savedRequests?'DRAFT':'PENDING_REVIEW',countryCode:'PA',latitude:8,longitude:-80,extras:{plan:'BUSINESS_PREMIUM_PRO',workflow:'PAYMENT_PENDING'},media:[]}}});
    if(url.pathname==='/auth/google/login'){
     assert.equal(url.searchParams.get('country'),'PA');
     // Simulates only the callback destination; actual provider auth needs a private session.
     return route.fulfill({status:200,contentType:'text/html',body:'<p>Proveedor Google simulado</p>'});
    }
    return route.fulfill({status:404,body:''});
   });
   await page.goto('https://direcciones.lat/panel?country=PA&origin=507&selectedPlan=BUSINESS_PREMIUM_PRO');
   await page.locator('#loading').waitFor({state:'hidden'});
   assert.equal(new URL(page.url()).pathname,'/panel');assert.equal(panelReads,1);if(await page.getByRole('button',{name:'Rechazar',exact:true}).isVisible())await page.getByRole('button',{name:'Rechazar',exact:true}).click();
   if(status===200){
    await page.locator('#requestForm').waitFor({state:'visible'});
    assert.equal(await page.locator('#plan').inputValue(),'BUSINESS_PREMIUM_PRO');
    assert.equal(await page.locator('#countryCode').inputValue(),'PA');
    // Contrast regression: blue business card and white review preview must
    // never inherit the opposite surface's foreground colors.
    const cardContrast=await page.locator('.address-card').evaluate(card=>({
      background:getComputedStyle(card).backgroundImage,
      kind:getComputedStyle(card.querySelector('.address-kind')).color,
      plan:getComputedStyle(card.querySelector('.address-plan')).color
    }));
    if(!/linear-gradient/.test(cardContrast.background))console.log('CARD_VISUAL_DIAGNOSTIC',JSON.stringify({
      cardContrast,
      bodyClass:await page.locator('body').getAttribute('class'),
      visibleStyleCount:await page.evaluate(()=>document.styleSheets.length),
      styleHasContract:await page.evaluate(()=>document.head.innerHTML.includes('Final contrast contract')),
      cardClass:await page.locator('.address-card').first().getAttribute('class'),
      computed:await page.locator('.address-card').evaluate(card=>{
        const c=getComputedStyle(card);
        return {background:c.background,backgroundColor:c.backgroundColor,backgroundImage:c.backgroundImage,cssText:card.getAttribute('style')};
      }),
      matchingCss:await page.evaluate(()=>Array.from(document.styleSheets).flatMap(sheet=>Array.from(sheet.cssRules||[]).filter(rule=>rule.selectorText?.includes('.address-card')&&rule.style?.background).map(rule=>({selector:rule.selectorText,background:rule.style.background}))).slice(-10))
    }));
    assert.match(cardContrast.background,/linear-gradient/);
    assert.equal(cardContrast.kind,'rgb(255, 255, 255)');
    assert.equal(cardContrast.plan,'rgb(234, 245, 255)');
    const reviewContrast=await page.locator('#preview').evaluate(preview=>{
      preview.innerHTML='<div class="review-title">Prueba de contraste</div><div class="review-ref">Referencia visible</div><p>Celular visible</p>';
      return {
        background:getComputedStyle(preview).backgroundColor,
        title:getComputedStyle(preview.querySelector('.review-title')).color,
        ref:getComputedStyle(preview.querySelector('.review-ref')).color,
        phone:getComputedStyle(preview.querySelector('p')).color
      };
    });
    assert.equal(reviewContrast.background,'rgb(255, 255, 255)');
    assert.equal(reviewContrast.title,'rgb(18, 43, 72)');
    assert.equal(reviewContrast.ref,'rgb(24, 50, 77)');
    assert.equal(reviewContrast.phone,'rgb(32, 59, 89)');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true);

    for(const plan of ['PLACE','RESIDENTIAL','BUSINESS_PREMIUM_PRO']){
     await page.goto('https://direcciones.lat/panel?country=PA&origin=507&selectedPlan='+plan);
     const form=page.locator('#requestForm');
     await form.waitFor();
     if(plan.startsWith('BUSINESS_'))assert.equal(await page.locator('#plan').inputValue(),plan);
     else assert.equal(await page.locator('#formTitle').textContent(),plan==='PLACE'?'Preparar datos del lugar':'Preparar Dirección LATAM Residencial');
     const buttons=await form.locator('.form-actions > button:visible').evaluateAll(elements=>elements.map(el=>{
      const {x,width,height,y}=el.getBoundingClientRect();
      return {id:el.id,type:el.type,label:el.textContent,secondary:el.classList.contains('secondary'),x,width,height,y};
     }));
     assert.equal(buttons[0].label,plan==='BUSINESS_PREMIUM_PRO'?'Guardar cambios':'Vista previa');
     assert.equal(buttons[0].type,'submit');
     assert.equal(buttons[1].id,'cancel');
     assert.equal(buttons[1].secondary,true);
     assert.equal(buttons.length,2);
     assert.equal(await form.locator('#send').isVisible(),false);
     assert.ok(buttons.every(button=>Math.abs(button.height-buttons[0].height)<1&&button.height>=47.5));
     if(viewport.width<700){
      const formBounds=await form.boundingBox();
      assert.ok(buttons.every(button=>Math.abs(button.width-formBounds.width)<1&&Math.abs(button.x-formBounds.x)<1));
      for(let index=1;index<buttons.length;index++){
       const previous=buttons[index-1];
       assert.ok(Math.abs(buttons[index].y-previous.y-previous.height-12)<1);
      }
     }
     if(screenshotDir)await form.screenshot({path:screenshotDir+'/'+plan.toLowerCase()+'-'+viewport.width+'.png'});
     if(plan==='BUSINESS_PREMIUM_PRO'){
      const save=form.getByRole('button',{name:'Guardar cambios',exact:true});
      await form.locator('#name').fill('Dirección de prueba');
      await form.locator('#reference').fill('Referencia de prueba');
      await form.locator('#coordinates').fill('8.1, -80.1');
      await form.locator('#logo').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXYsAAAAASUVORK5CYII=','base64')});
      await form.locator('#namedCode').fill('codigo-ocupado');
      await form.locator('#countryCode').selectOption(viewport.width<700?'CR':'PA');
      await page.locator('#message').evaluate(el=>el.textContent='Dirección o solicitud retirada de Mi cuenta.');
      await save.click();
      await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('Acepta las condiciones'));
      assert.equal(savedRequests,0);
      await form.locator('#requestTermsAccepted').check();
      await save.click();
      await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('Este código ya existe'));
      assert.equal(savedRequests,0);
      await form.locator('#namedCode').fill('premium-pro-prueba');
      await save.click();
      const detail=page.locator('#requestDetail');
      const [popup]=await Promise.all([page.waitForEvent('popup'),detail.getByRole('link',{name:'Ver vista previa',exact:true}).click()]);
      await popup.locator('#nombre').filter({hasText:'Dirección guardada de prueba'}).waitFor();
      assert.match(popup.url(),/\/preview$/);
      await popup.close();
      await detail.getByRole('link',{name:'Ir al pago',exact:true}).click();
      await page.waitForURL('**/panel/payments/'+id);
      await page.getByRole('heading',{name:'Pago de tu dirección'}).waitFor();
      await page.getByRole('button',{name:/Pagar con Visa o Mastercard/}).waitFor();
      assert.equal(await page.locator('btn-yappy').count(),1);
      assert.equal(savedRequests,1);
      await page.goto("https://direcciones.lat/panel?country=PA&origin=507&selectedPlan="+plan);
      await form.waitFor();
     }
    }

    // A selected plan opens the focused creation view. Close it before inspecting an existing request.
    if(await page.locator('#panel').evaluate(el=>el.classList.contains('panel-creation-focus'))){
      assert.equal(await page.locator('#requestForm').isVisible(),true);
      assert.equal(await page.locator('[data-request-detail]').isVisible(),false);
      await page.locator('#panel-creation-close').click();
      assert.equal(await page.locator('[data-request-detail]').isVisible(),true);
    }
    await page.locator('[data-request-detail]').click();
    await page.locator('#requestDetail').getByRole('heading',{name:'Solicitud de prueba',exact:true}).waitFor();
    assert.equal(await page.getByRole('link',{name:'Ir al pago'}).getAttribute('href'),'/panel/payments/'+id);
    assert.equal(await page.locator('#requestForm').isVisible(),false);
    await page.getByRole('button',{name:'Cerrar detalle'}).click();
    await page.locator('#toggleNewRequest').click();await page.locator('#business').click();await page.locator('#requestForm').waitFor({state:'visible'});
    assert.equal(await page.locator('#plan option[value=BUSINESS_FREE]').count(),0);
    assert.deepEqual(await page.locator('#plan option').allTextContents(),['Premium Pro · $24.99 / año']);
    assert.equal(await page.locator('#plan').inputValue(),'BUSINESS_PREMIUM_PRO');
    assert.equal(await page.locator('#namedCodeField').isVisible(),true);
   }else{
    await page.locator('#login').waitFor({state:'visible'});
    assert.equal(await page.locator('#panel').isVisible(),false);
    if(status===401){
     await page.locator('#google').click();
     await page.waitForURL('**/auth/google/login?country=PA');
     assert.equal(await page.evaluate(()=>sessionStorage.getItem('ad507PendingPlan')),'BUSINESS_PREMIUM_PRO');
     assert.equal(await page.evaluate(()=>sessionStorage.getItem('ad507EntryOrigin')),'507');
     activeStatus=200;await page.goto('https://direcciones.lat/panel?country=PA');await page.locator('#requestForm').waitFor({state:'visible'});assert.equal(await page.locator('#plan').inputValue(),'BUSINESS_PREMIUM_PRO');assert.equal(new URL(page.url()).searchParams.get('origin'),'507');
    }
   }
   assert.deepEqual(errors,[]);passed++;await context.close();
  }
 }
 // Re-enter an expired/rejected/cancelled purchase on both first-party hosts.
 // Provider CDN and HTTP responses are synthetic; no financial traffic occurs.
 for(const host of ['direcciones507.com','direcciones.lat']){
  const context=await browser.newContext({viewport:{width:820,height:1180}}),page=await context.newPage();page.setDefaultTimeout(7000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const order='22222222-2222-4222-8222-222222222222';let current='PENDING',retryAllowed=false,posts=0,statusReads=0;
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url()),path=url.pathname;
   if(url.hostname==='bt-cdn.yappy.cloud')return route.fulfill({contentType:'application/javascript',body:"customElements.define('btn-yappy',class extends HTMLElement{eventPayment(){window.providerDisplays=(window.providerDisplays||0)+1;}});"});
   if(path==='/panel/payments/'+id)return route.fulfill({contentType:'text/html',body:fixtures.payment.html});
   if(path==='/v1/user/payments/'+order){statusReads++;return route.fulfill({json:{payment:{status:current,retryAllowed}}});}
   if(path==='/v1/user/requests/'+id+'/payment'){
    if(route.request().method()==='POST'){posts++;assert.equal(current==='FAILED'||current==='CANCELLED',true);current='PENDING';retryAllowed=false;return route.fulfill({json:{orderId:order,amountCents:4999,button:{transactionId:'fake',token:'fake',documentName:'fake'}}});}
    return route.fulfill({json:{quote:{amountCents:4999,orderId:order}}});
   }
   if(path==='/panel')return route.fulfill({contentType:'text/html',body:fixtures.pa.html});
   if(path==='/admin/create')return route.fulfill({contentType:'text/html',body:fixtures.admin.html});
   if(path==='/v1/user/panel')return route.fulfill({json:{user:{email:'test@example.invalid'},addresses:[],orders:[],plans,actions:{prepareRequest:true,submitRequest:true}}});
   return route.fulfill({status:404,body:''});
  });
  await page.goto('https://'+host+'/panel?country=PA&selectedPlan=BUSINESS_PREMIUM_PRO');
  await page.locator('#requestForm').waitFor({state:'visible'});
  if(await page.getByRole('button',{name:'Rechazar',exact:true}).isVisible())await page.getByRole('button',{name:'Rechazar',exact:true}).click();
  assert.equal(await page.locator('#plan').inputValue(),'BUSINESS_PREMIUM_PRO');
  assert.deepEqual(await page.locator('#plan option').evaluateAll(options=>options.map(o=>o.value)),['BUSINESS_PREMIUM_PRO']);
  await page.locator('#name').fill('Borrador');
  // Form changes are unsaved edits: accept discard confirmation before changing form type.
  page.once('dialog',async dialog=>{assert.match(dialog.message(),/datos sin guardar/);await dialog.accept();});
  await page.locator('#panel-creation-close').click();
  assert.equal(await page.locator('#panel').evaluate(el=>el.classList.contains('panel-creation-focus')),false);
  await page.locator('#toggleNewRequest').click();
  await page.locator('#place').click();assert.equal(await page.locator('#coverField').isVisible(),true);
  for(const status of ['FAILED','FAILED','CANCELLED']){
   current='PENDING';retryAllowed=false;
   await page.goto('https://'+host+'/panel/payments/'+id+'?order='+order);
   await page.locator('#message').filter({hasText:'Pago pendiente'}).waitFor();assert.equal(await page.locator('#checkout').isVisible(),false);
   current=status;retryAllowed=true;
   await page.locator('#refresh').click();await page.locator('#checkout').waitFor({state:'visible'});
   await page.locator('#alias').fill('60000000');await page.locator('#purchaseTerms').check();
   await page.reload();await page.locator('#checkout').waitFor({state:'visible'});assert.equal(await page.locator('#alias').inputValue(),'60000000');
   await page.locator('#purchaseTerms').check();const beforeReads=statusReads,beforePosts=posts;
   await page.locator('btn-yappy').dispatchEvent('eventClick');await page.waitForFunction(()=>window.providerDisplays===1);
   assert.equal(posts,beforePosts+1);assert.ok(statusReads>beforeReads);
   await page.locator('btn-yappy').dispatchEvent('eventClick');await page.locator('#refresh').click();await page.locator('#checkout').waitFor({state:'hidden'});assert.equal(posts,beforePosts+1);
   current='PAID';retryAllowed=false;await page.locator('#refresh').click();await page.locator('#message').filter({hasText:'Pago confirmado'}).waitFor();assert.equal(await page.locator('#checkout').isVisible(),false);
  }
  await page.goto('https://'+host+'/admin/create');
  await page.locator('#plan option[value=BUSINESS_FREE]').waitFor({state:'attached'});
  assert.deepEqual(errors,[]);await context.close();
 }
 // ADMIN sees the same forms with server-authorized free actions, never checkout.
 for(const width of [390,820]){
  const context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage();page.setDefaultTimeout(7000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
   const p=new URL(route.request().url()).pathname;
   if(p==='/panel')return route.fulfill({contentType:'text/html',body:fixtures.admin.html});
   if(p==='/panel/evento/nuevo')return route.fulfill({contentType:'text/html',body:fixtures.adminEvent.html});
   if(p==='/v1/addresses/AD507-N12345678/contact.vcf')return route.fulfill({contentType:'text/vcard',headers:{'content-disposition':'inline; filename="AD507-N12345678.vcf"'},body:'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Icon fixture\r\nEND:VCARD\r\n'});
   if(p==='/icons')return route.fulfill({contentType:'text/html',body:fixtures.businessIcons.html});
   if(p==='/v1/user/panel')return route.fulfill({json:{user:{email:'admin@example.invalid'},billingExempt:true,addresses:[],orders:[],plans,actions:{prepareRequest:true,submitRequest:true}}});
   if(p==='/v1/user/temporary-events')return route.fulfill({json:{events:[]}});
   return route.fulfill({status:404,body:''});
  });
  await page.goto('https://direcciones.lat/panel?selectedPlan=BUSINESS_PREMIUM');await page.locator('#requestForm').waitFor({state:'visible'});
  if(await page.getByRole('button',{name:'Rechazar',exact:true}).isVisible())await page.getByRole('button',{name:'Rechazar',exact:true}).click();
  assert.equal(await page.locator('#orderSection').isVisible(),false);
  assert.equal((await page.locator('#plan option').allTextContents()).some(s=>s.includes('$')),false);
  assert.equal(await page.locator('#newRequestContent>.grid>.temporary-event-cta').count(),1,'Dirección Temporal debe vivir en la rejilla de modalidades');
  assert.match(await page.locator('#newRequestContent>.grid>.temporary-event-cta').textContent(),/Gratis/);
  // El formulario enfocado oculta la rejilla de modalidades: ciérralo y vuelve a abrir "Crear nueva dirección".
  await page.locator('#panel-creation-close').click();
  await page.locator('#toggleNewRequest').click();
  await page.locator('#newRequestContent>.grid>.temporary-event-cta').click();await page.locator('#temporary-event-draft').waitFor({state:'visible'});
  assert.equal(await page.locator('btn-yappy').count(),0);assert.equal(await page.locator('#event-alias').count(),0);assert.equal(await page.locator('#event-publish').count(),1);
  await page.goto('https://direcciones.lat/icons');
  const contact=page.locator('.public-lower-layout').getByRole('link',{name:'Guardar contacto vCard'});
  const downloaded=page.waitForEvent('download');
  await contact.click();
  assert.equal((await downloaded).suggestedFilename(),'AD507-N12345678.vcf');
  for(const target of ['#btnHorario .accordion-icon-left i','#btnQR .accordion-icon-left i'])assert.equal(await page.locator(target).evaluate(e=>getComputedStyle(e).color),'rgb(238, 244, 252)');
  assert.deepEqual(errors,[]);await context.close();
 }
 // Icon color parity: use the same rendered commercial card at every breakpoint.
 for(const viewport of [{width:390,height:844},{width:820,height:1180},{width:1180,height:820},{width:1440,height:1000}]){
  const context=await browser.newContext({viewport}),page=await context.newPage();
  await page.route('**/*',route=>new URL(route.request().url()).pathname==='/icons'?route.fulfill({contentType:'text/html',body:fixtures.businessIcons.html}):route.fulfill({status:404,body:''}));
  await page.goto('https://direcciones.lat/icons');
  for(const [selector,expected] of Object.entries({
   '#btnGoogleSecundario i':'rgb(180, 83, 9)',
   '#btnCall i':'rgb(21, 128, 61)',
   '#btnShare i':'rgb(124, 58, 237)',
   '#btnSaveContact i':'rgb(238, 244, 252)',
   '#btnRef .accordion-icon-left i':'rgb(190, 18, 60)',
   '#codigoPostalContainer .accordion-icon-left i':'rgb(15, 118, 110)',
   '#btnHorario .accordion-icon-left i':'rgb(238, 244, 252)',
   '#btnQR .accordion-icon-left i':'rgb(238, 244, 252)',
   '#btnInstagram i':'rgb(232, 121, 249)',
   '#btnInstagram .tablet-social-glyph':'rgb(232, 121, 249)',
   '#btnFacebook i':'rgb(96, 165, 250)',
   '#btnTikTok i':'rgb(255, 255, 255)',
   '#btnTikTok .tablet-social-glyph':'rgb(255, 255, 255)',
   '#btnGoogle .cinematic-nav-icon':viewport.width<768?'rgb(255, 255, 255)':'rgb(255, 145, 139)',
   '#btnWaze .cinematic-nav-icon':viewport.width<768?'rgb(11, 37, 53)':'rgb(121, 228, 255)',
   '#btnWhats .cinematic-nav-icon':viewport.width<768?'rgb(255, 255, 255)':'rgb(97, 237, 170)'
  })){
   assert.equal(await page.locator(selector).evaluate(el=>getComputedStyle(el).color),expected,selector+' at '+viewport.width+'px');
  }
  // Isolate each download in a fresh context, dismiss consent and wait for the final layout.
  for(const [fixture,host] of [[fixtures.businessIcons,'direcciones.lat'],[fixtures.historicalBusinessIcons,'cuenta.direcciones507.com']]){
   const iconContext=await browser.newContext({viewport,reducedMotion:'reduce',acceptDownloads:true});
   const iconPage=await iconContext.newPage();iconPage.setDefaultTimeout(7000);
   let requests=0;
   try {
    await iconPage.route('**/*',route=>{
     const path=new URL(route.request().url()).pathname;
     if(path==='/icons')return route.fulfill({contentType:'text/html',body:fixture.html});
     if(path==='/v1/addresses/AD507-N12345678/contact.vcf'){requests++;return route.fulfill({contentType:'text/vcard',headers:{'content-disposition':'inline; filename="AD507-N12345678.vcf"'},body:'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Icon fixture\r\nEND:VCARD\r\n'});}
     return route.fulfill({status:404,body:''});
    });
    await iconPage.goto('https://'+host+'/icons');
    await iconPage.locator('body.cinematic-ready').waitFor();
    const reject=iconPage.getByRole('button',{name:'Rechazar',exact:true});
    if(await reject.isVisible())await reject.click();
    // The four navigation links are full cards in two columns only on phones.
    const nav=iconPage.locator('.main-nav-grid');
    const layout=async()=>nav.evaluate(el=>{
     const ids=['btnGoogle','btnWaze','btnUber','btnWhats'];
     const box=el.getBoundingClientRect();
     return {display:getComputedStyle(el).display,items:ids.map(id=>{
      const link=el.querySelector('#'+id),r=link.getBoundingClientRect(),s=getComputedStyle(link);
      const icon=link.querySelector('.cinematic-nav-icon'),glyph=icon.getBoundingClientRect(),label=link.querySelector('.nav-box-text').getBoundingClientRect();
      return {id,x:r.x,y:r.y,w:r.width,h:r.height,inside:r.left>=box.left-1&&r.right<=box.right+1,
       radius:parseFloat(s.borderRadius),border:parseFloat(s.borderTopWidth),href:link.getAttribute('href'),background:s.backgroundColor,foreground:s.color,iconColor:getComputedStyle(icon).color,
       horizontal:s.flexDirection==='row'&&glyph.right<=label.left+1&&Math.abs((glyph.top+glyph.bottom)/2-(label.top+label.bottom)/2)<2,
       contentFits:glyph.left>=r.left-1&&label.right<=r.right+1&&label.bottom<=r.bottom+1&&label.top>=r.top-1&&glyph.width>=24};
     })};
    });
    if(viewport.width<768){
     for(const width of [320,360,390,430]){
      await iconPage.setViewportSize({width,height:844});
      await iconPage.waitForFunction(()=>getComputedStyle(document.querySelector('.main-nav-grid')).display==='grid');
      const {display,items}=await layout();
      assert.equal(display,'grid');
      assert.ok(items.every(x=>x.w>0&&x.h>=64&&x.h<=84&&x.radius>=12&&x.border>=1&&x.inside&&x.href&&x.href!=='#'&&x.horizontal&&x.contentFits),JSON.stringify(items));
      assert.deepEqual(items.map(x=>x.background),['rgb(180, 35, 24)','rgb(121, 228, 255)','rgb(0, 0, 0)','rgb(8, 127, 69)']);
      assert.deepEqual(items.map(x=>x.foreground),['rgb(255, 255, 255)','rgb(11, 37, 53)','rgb(255, 255, 255)','rgb(255, 255, 255)']);
      assert.deepEqual(items.map(x=>x.iconColor),items.map(x=>x.foreground));
      const [a,b,c,d]=items;
      assert.ok(Math.abs(a.y-b.y)<1&&Math.abs(c.y-d.y)<1&&c.y>a.y&&Math.abs(a.x-c.x)<1&&Math.abs(b.x-d.x)<1&&b.x>a.x,JSON.stringify(items));
     }
     await iconPage.setViewportSize(viewport);
    }else{
     assert.equal((await layout()).display,'flex','wide navigation remains unchanged');
    }
    const contact=iconPage.locator('#btnSaveContact');
    assert.equal(await contact.getAttribute('href'),'/v1/addresses/AD507-N12345678/contact.vcf');
    const icon=contact.locator('i.fa-address-card');
    await icon.waitFor({state:'visible'});
    const svg=icon.locator('svg.wide-card-icon');
    // The phone now uses the same local SVG rather than the duplicate font glyph.
    await svg.waitFor({state:'visible'});
    const glyph=await svg.evaluate(el=>{const rect=el.getBoundingClientRect(),box=el.querySelector('path').getBBox();return {width:rect.width,height:rect.height,pathWidth:box.width,pathHeight:box.height,fill:getComputedStyle(el.querySelector('path')).fill};});
    assert.ok(glyph.width>0&&glyph.height>0&&glyph.pathWidth>0&&glyph.pathHeight>0,JSON.stringify(glyph));
    assert.equal(glyph.fill,'rgb(238, 244, 252)');
    if(viewport.width<768){
     assert.equal(await icon.evaluate(el=>getComputedStyle(el,'::before').content),'none','no duplicate font glyph on phone');
     assert.equal(glyph.width,20);
     assert.equal(glyph.height,20);
     for(const id of ['btnInstagram','btnFacebook','btnTikTok']){
      const link=iconPage.locator('#'+id);
      if(!await link.isVisible())continue;
      assert.equal(await link.locator('i').isVisible(),false,id+' duplicate glyph');
      const social=link.locator('svg.tablet-social-glyph');
      await social.waitFor({state:'visible'});
      const dimensions=await social.evaluate(el=>{const r=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();return {w:r.width,h:r.height,inside:r.left>=p.left-1&&r.right<=p.right+1&&r.top>=p.top-1&&r.bottom<=p.bottom+1}});
      assert.ok(dimensions.w>=35&&dimensions.h>=35&&dimensions.inside,JSON.stringify(dimensions));
     }
    }
    const [download]=await Promise.all([iconPage.waitForEvent('download',{timeout:10000}),contact.click()]);
    assert.equal(requests,1);
    assert.equal(download.suggestedFilename(),'AD507-N12345678.vcf');
    assert.match(readFileSync(await download.path(),'utf8'),/^BEGIN:VCARD\r?\nVERSION:3\.0/);
    console.log('PASS: contact icon and vCard at '+viewport.width+'px on '+host);
   } finally { await iconContext.close(); }
  }
  await context.close();
 }
 // Compact rented-pages CTA and closed-by-default orders disclosure.
 for(const viewport of [{width:320,height:900},{width:390,height:844},{width:820,height:1180},{width:1440,height:1000}]){
  const context=await browser.newContext({viewport}),page=await context.newPage();page.setDefaultTimeout(7000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const orderFixtures=[
   {id:'o1',status:'PAID',currency:'USD',amountCents:2499,createdAt:'2026-12-01T15:04:00.000Z',confirmedAt:'2026-12-01T15:05:00.000Z',paymentPlan:'BUSINESS_PREMIUM_PRO',provider:'YAPPY'},
   {id:'o2',status:'PENDING',currency:'USD',amountCents:2999,createdAt:'2026-12-10T09:34:00.000Z',confirmedAt:null,paymentPlan:'BUSINESS_PREMIUM',provider:'PAGADITO'},
   {id:'o3',status:'FAILED',currency:'USD',amountCents:1500,createdAt:'2026-11-28T22:10:00.000Z',confirmedAt:null,paymentPlan:null,provider:'YAPPY'},
  ];
  let marketplaceVisited=false;
  await page.route('https://direcciones.lat/**',route=>{
   const p=new URL(route.request().url()).pathname;
   if(p==='/panel')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:fixtures.panelOrders.html});
   if(p==='/v1/user/panel')return route.fulfill({json:{ok:true,user:{email:'orders@example.invalid'},billingExempt:false,addresses:[],orders:orderFixtures,plans:[],actions:{prepareRequest:false,submitRequest:false,checkout:false},rankRentPages:'<p class="muted">No tienes páginas alquiladas ni reservas activas.</p>'}});
   if(p==='/alquilar-una-pagina/'){marketplaceVisited=true;return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="es"><head><title>Marketplace Rank &amp; Rent</title></head><body><main><h1>Páginas disponibles</h1></main></body></html>'});}
   return route.fulfill({status:404,body:''});
  });
  await page.goto('https://direcciones.lat/panel?country=PA');
  await page.locator('#ordersToggle').waitFor({state:'visible'});
  try{const reject=page.getByRole('button',{name:'Rechazar',exact:true});if(await reject.isVisible({timeout:500}))await reject.click();}catch{}
  assert.equal(await page.locator('#ordersDisclosure').getAttribute('data-open'),'false');
  assert.equal(await page.locator('#ordersToggle').getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('#ordersCollapse').getAttribute('aria-hidden'),'true');
  assert.notEqual(await page.locator('#ordersCollapse').getAttribute('inert'),null);
  assert.equal(await page.locator('#ordersCount').innerText(),String(orderFixtures.length));
  assert.equal(await page.locator('#orderSection').isVisible(),true);
  assert.equal(await page.locator('.order-summary').first().isVisible(),false);
  const rent=page.locator('#rank-rent'),explore=rent.locator('.rank-explore-button');
  await explore.waitFor({state:'visible'});
  assert.equal(await explore.getAttribute('href'),'https://direcciones.lat/alquilar-una-pagina/');
  assert.match((await explore.innerText()).trim(),/^Explorar páginas disponibles/);
  const rentStyle=await explore.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {display:s.display,height:r.height,background:s.backgroundColor,radius:s.borderRadius,width:r.width};});
  assert.ok(rentStyle.height>=44&&rentStyle.display.includes('flex')&&rentStyle.background!=='rgba(0, 0, 0, 0)'&&parseFloat(rentStyle.radius)>=20,JSON.stringify(rentStyle));
  const rentBox=await rent.boundingBox();assert.ok(rentBox&&rentBox.height<240,'compact rented-pages container '+JSON.stringify(rentBox));
  await explore.click();
  await page.waitForURL('**/alquilar-una-pagina/');
  assert.equal(new URL(page.url()).pathname,'/alquilar-una-pagina/');
  assert.equal(await page.title(),'Marketplace Rank & Rent');
  assert.equal(marketplaceVisited,true);
  await page.goto('https://direcciones.lat/panel?country=PA');
  await page.locator('#ordersToggle').click();
  await page.waitForFunction(()=>document.getElementById('ordersToggle')?.getAttribute('aria-expanded')==='true');
  assert.equal(await page.locator('#ordersCollapse').getAttribute('aria-hidden'),'false');
  assert.equal(await page.locator('#ordersCollapse').getAttribute('inert'),null);
  const opened=await page.evaluate(()=>({rows:[...document.querySelectorAll('.order-summary')].map(el=>el.innerText.replace(/\s+/g,' ').trim()),statuses:[...document.querySelectorAll('.order-summary .order-status')].map(el=>({text:el.innerText.trim(),tone:el.dataset.tone})),heights:[...document.querySelectorAll('.order-summary')].map(el=>el.getBoundingClientRect().height),amounts:[...document.querySelectorAll('.order-summary .order-amount')].map(el=>el.innerText)}));
  assert.deepEqual(opened.statuses,[{text:'Completado',tone:'complete'},{text:'Pendiente',tone:'pending'},{text:'No completado',tone:'failed'}]);
  assert.ok(opened.rows[0].includes('1 dic 2026')&&opened.rows[0].includes('USD 24.99'),JSON.stringify(opened.rows));
  assert.ok(opened.heights.every(h=>h<=60),JSON.stringify(opened.heights));
  await page.locator('.order-summary').nth(0).click();await page.locator('.order-summary').nth(1).click();
  const details=page.locator('.order-row .order-detail');
  await details.nth(0).waitFor({state:'visible'});
  assert.equal(await page.locator('.order-row').nth(0).getAttribute('open'),'');
  assert.equal(await page.locator('.order-row').nth(1).getAttribute('open'),'');
  assert.equal(await page.locator('.order-row').nth(2).getAttribute('open'),null);
  assert.match(await details.nth(0).innerText(),/Número de pedido/i);
  assert.match(await details.nth(0).innerText(),/Yappy/);
  assert.match(await details.nth(0).innerText(),/Premium Pro/);
  assert.match(await details.nth(0).innerText(),/Fecha de confirmación/i);
  assert.match(await details.nth(1).innerText(),/Pagadito/);
  await page.locator('#ordersToggle').click();
  await page.waitForFunction(()=>document.getElementById('ordersToggle')?.getAttribute('aria-expanded')==='false');
  assert.equal(await page.locator('#ordersCollapse').getAttribute('aria-hidden'),'true');
  assert.notEqual(await page.locator('#ordersCollapse').getAttribute('inert'),null);
  await page.locator('.order-summary').first().waitFor({state:'hidden'});
  assert.equal(await page.locator('.order-summary').first().isVisible(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS: compact rented-pages CTA and orders disclosure at '+viewport.width+'px.');
 }
 console.log('PASS: generated JavaScript, 10 account browser scenarios + 3 visual Yappy fixtures, mobile/tablet/desktop, 200/401/503, contrast, detail, plans and Google return context; terminal Yappy retries and preserved Lugar on both production hosts');
}finally{await browser.close();}
