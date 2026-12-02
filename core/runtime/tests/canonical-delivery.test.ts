import {test,expect} from 'bun:test';
import {renderNewPublicAddress,handleNewPublicRoutes} from '../new-address-publication';
import {proposedCountryUrl} from '../country-configuration';
import {readFileSync} from 'node:fs';
import {normalizeAd507Code} from '../../postgres/public-address-repository';

test('existing QR/share/copy mechanisms use canonical country URL rather than preview URL',()=>{
 for(const [country,code] of [['PA','AD507-N12345678123412341234123456789ABC'],['CO','AD57-N12345678123412341234123456789ABC'],['CR','AD506-N12345678123412341234123456789ABC']]){
  const url=proposedCountryUrl(country,code);
  const html=renderNewPublicAddress({name:'Synthetic',url,code,socials:[],media:[],coordinates:{latitude:8,longitude:-80},extras:{countryCode:country,historical:false,postalCode:null}} as any);
  expect(html).not.toContain('window.location.href');expect(html).toContain('url: '+JSON.stringify(url));expect(html).toContain('navigator.clipboard.writeText('+JSON.stringify(url)+')');
  const line=html.match(/const qrUrl = [^\n]+/)![0];const qr=new Function(line+';return qrUrl;')();
  expect(new URL(qr).searchParams.get('data')).toBe(url);
  for(const script of html.matchAll(/<script(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/g))expect(()=>new Function(script[1])).not.toThrow();
 }
 // The source template's historical QR behavior remains byte-for-byte in Git.
 const source=readFileSync(new URL('../../../ad507.template.html',import.meta.url),'utf8');expect(source).toContain('encodeURIComponent(window.location.href)');
});

test('prepared individual historical renderer preserves original URL for QR and delivery',()=>{
 const url='https://direcciones507.com/ad507-0038/';
 const html=renderNewPublicAddress({name:'Synthetic imported',url,code:'AD507-0038',socials:[],media:[],coordinates:{latitude:8,longitude:-80},extras:{historical:true,countryCode:'PA'}} as any);
 const qr=new Function(html.match(/const qrUrl = [^\n]+/)![0]+';return qrUrl;')();
 expect(new URL(qr).searchParams.get('data')).toBe(url);expect(html).toContain('DIRECCIONES<span>507</span>');
});

test('delivery reuses canonical URL policy and only preserves a validated original Panama URL',()=>{
 expect(proposedCountryUrl('PA','AD507-N12345678123412341234123456789ABC')).toBe('https://direcciones.lat/AD507-N12345678123412341234123456789ABC/');
 expect(proposedCountryUrl('PA','AD507-0038','https://direcciones507.com/ad507-0038/')).toBe('https://direcciones507.com/ad507-0038/');
 for(const bad of ['javascript:alert(1)','https://evil.test/ad507-0038/','https://direcciones507.com/ad507-0038/?token=private','https://user:pass@direcciones507.com/ad507-0038/','https://direcciones507.com/ad507-9999/'])expect(()=>proposedCountryUrl('PA','AD507-0038',bad)).toThrow();
 expect(()=>proposedCountryUrl('CO','AD57-0038','https://direcciones507.com/ad507-0038/')).toThrow();
});

test('Cinematic Lugar uses its submitted photograph only as the cover',()=>{
 const photo='https://direcciones.lat/v1/addresses/AD507-N123/media/123';
 const record={type:'PLACE',name:'Fixture place',url:'https://direcciones.lat/AD507-N123/',code:'AD507-N123',socials:[],media:[{type:'IMAGE',url:photo}],coordinates:{latitude:8,longitude:-80},extras:{countryCode:'PA',historical:false}} as any;
 expect(renderNewPublicAddress(record)).not.toContain('"logo":'+JSON.stringify(photo));
 expect(renderNewPublicAddress(record)).toContain('src='+JSON.stringify(photo)+' alt="" fetchpriority="high"');
 expect(renderNewPublicAddress({...record,type:'BUSINESS'})).not.toContain('"logo":'+JSON.stringify(photo));
});


test('public route recognition covers Panama and international prefixes without enabling foreign commerce',async()=>{
 const sql=Object.assign(async()=>{throw Error('ISOLATED_ROUTE_PROBE');},{unsafe:async()=>{throw Error('ISOLATED_ROUTE_PROBE');}}) as any;
 const context={enabled:true,sql,r2:null};
 for(const code of ['AD507-N12345678123412341234123456789ABC','AD57-N12345678123412341234123456789ABC','AD506-N12345678123412341234123456789ABC']){
  const pageUrl='https://direcciones.lat/'+code+'/';
  expect(new URL(pageUrl).pathname).toMatch(/^\/(AD[0-9]{2,3}-[A-Z0-9_-]+)\/$/);
  const page=await handleNewPublicRoutes(new Request(pageUrl,{method:'GET'}),context);
  expect(page?.status).toBe(503); // recognized, but no real publication is available
  const api=await handleNewPublicRoutes(new Request('https://direcciones.lat/v1/addresses/'+code),context);
  expect(api?.status).toBe(503);
  const media=await handleNewPublicRoutes(new Request('https://direcciones.lat/v1/addresses/'+code+'/media/11111111-1111-4111-8111-111111111111'),context);
  expect(media?.status).toBe(503);
 }
 for(const code of ['AD9999-N123','AD999-N123','AD99-N123']){
  expect(await handleNewPublicRoutes(new Request('https://direcciones.lat/'+code+'/'),context)).toBeNull();
  expect(await handleNewPublicRoutes(new Request('https://direcciones.lat/v1/addresses/'+code),context)).toBeNull();
  expect(await handleNewPublicRoutes(new Request('https://direcciones.lat/v1/addresses/'+code+'/media/11111111-1111-4111-8111-111111111111'),context)).toBeNull();
 }
 expect(await handleNewPublicRoutes(new Request('https://direcciones.lat/AD57-N123/'),{...context,enabled:false})).toBeNull();
});


test('PostgreSQL public reader accepts only configured country prefixes',()=>{
 for(const code of ['AD507-N12345678123412341234123456789ABC','AD57-N12345678123412341234123456789ABC','AD506-N12345678123412341234123456789ABC','AD593-N12345678123412341234123456789ABC'])expect(normalizeAd507Code(code)).toBe(code);
 for(const code of ['AD999-N123','AD9999-N123','AD57-N123/extra','AD57-N123?x=1'])expect(normalizeAd507Code(code)).toBeNull();
});
