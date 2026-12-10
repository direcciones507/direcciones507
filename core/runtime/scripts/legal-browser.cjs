const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.cwd(),out=path.join(root,'legal-browser-evidence');fs.mkdirSync(out,{recursive:true});
const version=JSON.parse(fs.readFileSync(path.join(root,'core/runtime/legal-content.json'),'utf8'))[0].version,results=[];
const fixtures=path.join(root,'.legal-browser-fixtures');
(async()=>{
 const browser=await chromium.launch({headless:true});
 for(const [device,width,height]of [['mobile',390,844],['tablet',820,1180],['desktop',1440,1000]]){
  console.log('Checking',device);const context=await browser.newContext({viewport:{width,height}});let authenticated=false,analytics=0,posts=[],registers=0;const errors=[];
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),last=posts.at(-1);const lastFree=last&&(last.type==='PLACE'||last.plan==='BUSINESS_FREE');
   if(url.hostname==='www.googletagmanager.com'){analytics++;return route.fulfill({contentType:'application/javascript',body:''});}
   if(!['direcciones.lat','direcciones507.com'].includes(url.hostname)){if(['unpkg.com','cdnjs.cloudflare.com','fonts.googleapis.com','fonts.gstatic.com','raw.githubusercontent.com'].includes(url.hostname))return route.continue();return route.abort();}
   if(url.pathname==='/v1/user/panel')return route.fulfill({status:authenticated?200:401,contentType:'application/json',body:JSON.stringify(authenticated?{user:{email:'fixture@example.test',displayName:'Prueba local'},addresses:last?[{id:'11111111-1111-4111-8111-111111111111',source:'USER_REQUEST',countryCode:'PA',name:last.name,addressType:last.type,planCode:last.plan,status:lastFree?'PENDING_REVIEW':'DRAFT',workflow:lastFree?null:'PAYMENT_PENDING'}]:[],orders:[],plans:[{code:'BUSINESS_FREE',name:'Negocio Gratis'},{code:'BUSINESS_PREMIUM',name:'Premium'},{code:'BUSINESS_PREMIUM_PRO',name:'Premium Pro'}],actions:{prepareRequest:true,submitRequest:true},nextAddressCursor:null}:{error:'UNAUTHENTICATED'})});
   if(url.pathname==='/v1/user/requests'&&request.method()==='POST'){
    const body=request.postDataBuffer().toString();const match=body.match(/name="payload"\r\n\r\n([^\r]+)\r\n/);assert(match,'multipart payload');const payload=JSON.parse(match[1]);posts.push(payload);
    const free=payload.type==='PLACE'||payload.plan==='BUSINESS_FREE';return route.fulfill({contentType:'application/json',body:JSON.stringify({request:{id:'11111111-1111-4111-8111-111111111111',status:free?'PENDING_REVIEW':'DRAFT',...(free?{}:{workflow:'PAYMENT_PENDING'})}})});
   }
   if(url.pathname==='/v1/auth/email/register'){registers++;return route.fulfill({contentType:'application/json',body:'{"ok":true}'});}
   if(url.pathname==='/v1/user/code-availability')return route.fulfill({json:{ok:true,available:true,code:(url.searchParams.get('plan')==='BUSINESS_PREMIUM'?'AD507-':'')+url.searchParams.get('name')}});
   if(url.pathname==='/v1/legal/account-acceptance')return route.fulfill({contentType:'application/json',body:'{"ok":true}'});
   let filename;
   if(url.pathname==='/')filename=url.hostname==='direcciones507.com'?path.join(root,'index.html'):path.join(fixtures,'latam.html');
   else if(url.pathname==='/panel')filename=path.join(fixtures,'panel.html');
   else if(url.pathname.startsWith('/legal/'))filename=path.join(root,url.pathname,'index.html');
   else filename=path.join(root,url.pathname);
   if(!filename.startsWith(root)||!fs.existsSync(filename)||!fs.statSync(filename).isFile())return route.fulfill({status:404,body:''});
   const ext=path.extname(filename),contentType=({'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'})[ext]||'application/octet-stream';
   return route.fulfill({contentType,body:fs.readFileSync(filename)});
  });
  const page=await context.newPage();page.on('pageerror',e=>{errors.push(e.message);console.error('Browser JS error:',e.stack||e.message)});
  for(const key of ['terms','privacy','commercial','cookies']){
   const response=await page.goto('https://direcciones.lat/legal/'+key+'/');assert.equal(response.status(),200);await page.waitForSelector('article');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'legal overflow '+device+' '+key);
   assert.equal(await page.locator('body').innerText().then(t=>/REVISIÓN INTERNA|NO PUBLICAR|\{\{|debe verificarse antes/.test(t)),false);
   await page.screenshot({path:path.join(out,device+'-'+key+'.png')});
   results.push({device,key,status:200,horizontalOverflow:false});
  }
  await page.goto('https://direcciones507.com/');assert.equal(analytics,0,'no analytics before choice');
  await page.locator('[data-analytics-choice="false"]').click();assert.equal(analytics,0,'reject analytics');
  await page.locator('[data-cookie-settings]').first().click();const loaded=page.waitForResponse(r=>r.url().includes('/gtag/js'));await page.locator('[data-analytics-choice="true"]').click();await loaded;assert.equal(analytics,1,'only accepted GA loaded');
  assert.equal(await page.locator('iframe[src*="googletagmanager"]').count(),0);assert.equal(await page.locator('script[src*="gtm.js"]').count(),0);
  for(const card of await page.locator('.plan-pricing-card').all())assert.equal(await card.locator('.plan-legal a').count(),0,'legal links should not repeat inside plan cards');
  assert.equal(await page.locator('.footer-legal-links a').count(),4,'all four legal documents remain in the footer');
  assert.equal(await page.locator('#plan507Details nav a').count(),0,'plan details do not repeat legal documents');
  assert.equal(await page.locator('.footer-legal-links a').first().evaluate(a=>getComputedStyle(a).textDecorationLine),'none','footer links are not underlined');
  assert.equal(await page.locator('.footer-cookie-settings').count(),1,'cookie settings control retained');
  await page.locator('.planes-grid-layout').screenshot({path:path.join(out,device+'-507-plans.png')});
  await page.goto('https://direcciones.lat/?access=1');await page.waitForSelector('#latamAccess[open]');
  // Returning users see login without repeat acceptance; new users must opt in.
  assert.equal(await page.locator('#latamRegistrationTerms').isVisible(),false,'login must not require repeat legal acceptance');
  await page.locator('#latamCreateAccount').click();
  assert.equal(await page.locator('#latamRegistrationTerms').isVisible(),true,'registration must show legal acceptance');
  // Leave optional cookies undecided while registering: they are never a condition of service.
  assert.equal(await page.locator('#latamRegistrationTermsAccepted').isChecked(),false);
  await page.locator('#latamAccessEmail').fill('fixture@example.test');await page.locator('#latamAccessPassword').fill('isolated-password-long');
  await page.locator('#latamEmailSubmit').click();assert.equal(registers,0);
  await page.locator('#latamRegistrationTermsAccepted').check();await page.locator('#latamEmailSubmit').click();await page.waitForFunction(()=>document.getElementById('latamPasswordNotice').textContent.includes('recibirás'));
  assert.equal(registers,1);await page.locator('#latamAccess').screenshot({path:path.join(out,device+'-account-legal.png')});
  await page.locator('#latamAccess button[aria-label="Cerrar acceso"]').click();
  if(await page.locator('#ad507CookieOptions').isVisible())await page.locator('[data-analytics-choice="false"]').click();
  assert.equal(await page.locator('.latam-plan-card').count(),3);
  for(const card of await page.locator('.latam-plan-card').all())assert.equal(await card.locator('.plan-legal a').count(),0);
  await page.locator('#planes').screenshot({path:path.join(out,device+'-latam-plans.png')});
  authenticated=true;
  const png=fs.readFileSync(path.join(fixtures,'fixture.png'));
  for(const plan of ['RESIDENTIAL','BUSINESS_PREMIUM_PRO','PLACE']){
   console.log('Form',device,plan);await page.goto('https://direcciones.lat/panel?selectedPlan='+plan);try{await page.waitForSelector('#requestForm:not(.hidden)');}catch(error){await page.screenshot({path:path.join(out,device+'-panel-failure.png')});fs.writeFileSync(path.join(out,device+'-panel-failure.json'),JSON.stringify({errors,url:page.url(),text:await page.locator('body').innerText()},null,2));throw error;}
   assert.equal(await page.locator('#requestTermsAccepted').isChecked(),false);const before=posts.length;
   await page.locator('#name').fill('Fixture '+plan);await page.locator('#reference').fill('Ubicación sintética');await page.locator('#coordinates').fill('8.1, -80.9');
   if(plan.startsWith('BUSINESS'))await page.locator('#logo').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
   if(plan==='PLACE')await page.locator('#cover').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
   const previewButton=page.getByRole('button',{name:plan==='BUSINESS_PREMIUM_PRO'?'Guardar cambios':'Vista previa',exact:true});
   await previewButton.click();
   if(plan!=='BUSINESS_PREMIUM_PRO')await page.locator('#send').click();
   assert.equal(posts.length,before,'unchecked form must not send');
   if(['BUSINESS_PREMIUM','BUSINESS_PREMIUM_PRO'].includes(plan)){await page.locator('#namedCode').fill('Fixture-'+plan.replaceAll('_','-'));await page.locator('#name').focus();await page.getByRole('status').filter({hasText:'Código disponible:'}).waitFor();}
   await page.locator('#requestTermsAccepted').check();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'form overflow '+device+' '+plan);
   if(plan==='RESIDENTIAL')await page.locator('#requestForm').screenshot({path:path.join(out,device+'-form-legal.png')});
   await previewButton.click();
   if(plan!=='BUSINESS_PREMIUM_PRO')await page.locator('#send').click();await page.waitForFunction(name=>Array.from(document.querySelectorAll('.address-name')).some(el=>el.textContent===name),'Fixture '+plan);
   assert.equal(posts.length,before+1);assert.equal(posts.at(-1).legalAcceptance.accepted,true);assert.equal(posts.at(-1).legalAcceptance.version,version);
   results.push({device,plan,withoutAcceptance:'blocked',withAcceptance:'sent',analyticsRequired:false});
  }
  assert.deepEqual(errors,[],'browser JS errors '+device);await context.close();
 }
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2)+'\n');await browser.close();console.log('Legal browser checks passed: 3 viewports, 4 policies, 3 current forms and optional cookies.');
})().catch(error=>{console.error(error);process.exit(1);});
