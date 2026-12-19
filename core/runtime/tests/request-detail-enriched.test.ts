import {expect,test} from 'bun:test';
import {requestClientScript} from '../request-client-ui';
import {prepareContacts} from '../panel-preparation';
import {handleRequestRoutes} from '../request-routes';

const id='11111111-1111-4111-8111-111111111111';

test('Ver detalles muestra logotipo, fotos, contacto, redes, QR, compartir y productos/servicios con datos reales',async()=>{
 class Node{
  textContent='';children:any[]=[];dataset:any={};className='';href='';src='';alt='';target='';rel='';type='';loading='';
  style:any={};onclick:any=null;classList={remove(){},add(){},toggle(){},contains(){return false}};
  append(...nodes:any[]){this.children.push(...nodes)}
  replaceChildren(...nodes:any[]){this.children=nodes;this.textContent=''}
  scrollIntoView(){} focus(){} addEventListener(){} setAttribute(){}
 }
 const view=new Node(),addresses=new Node();
 const doc={getElementById:(key:string)=>key==='addresses'?addresses:key==='requestDetail'?view:null,createElement:()=>new Node(),createTextNode:(s:string)=>({textContent:s}),querySelector:()=>null};
 const qr='/v1/user/requests/'+id+'/qr.png';
 const detail={
  id,code:'AD507-N00900792',publicCode:'direcciones-507',name:'Direcciones LATAM',type:'BUSINESS',status:'ACTIVE',review:'APPROVED',
  publicUrl:'https://direcciones.lat/direcciones-507/',qrUrl:qr,description:'Creamos direcciones digitales',commercialDescription:'Tu negocio en un enlace',
  reference:'Oficina Central',latitude:8.1,longitude:-80.9,countryCode:'PA',phone:'65996532',landlinePhone:null,hours:'8:00 am - 5:00 pm',
  extras:{plan:'BUSINESS_PREMIUM_PRO',email:'hola@example.test',territory:{city:'Panamá',region:'Panamá'}},canEdit:false,
  media:[{id:'m1',type:'IMAGE',status:'READY'},{id:'m-logo',type:'LOGO',status:'READY'},{id:'m-pending',type:'IMAGE',status:'PENDING'}],
  socials:[{platform:'instagram',url:'https://www.instagram.com/direccioneslatam'},{platform:'malicious',url:'javascript:alert(1)'}],
  businessContent:{menu:{kind:'catalog',mime:'application/pdf',url:'/v1/addresses/AD507-N00900792/business-content/asset-1'},offers:[{title:'Oferta especial',description:'Descripción de la oferta',image:'/v1/addresses/AD507-N00900792/business-content/asset-2'}]},
 };
 const http=async(url:string)=>{expect(url).toBe('/v1/user/requests/'+id);return Response.json({request:detail})};
 const open=new Function('document','fetch','countrySettings','prepareContacts',requestClientScript+';return openUserRequest')(doc,http,{PA:{name:'Panamá',prefix:'507'}},prepareContacts);
 await open(id);
 const walk=(node:any):any[]=>[node,...(Array.isArray(node.children)?node.children:[]).flatMap(walk)];
 const nodes=walk(view),text=nodes.map(n=>String(n.textContent||'')).join(' ');
 expect(text).toContain('Direcciones LATAM');
 expect(text).toContain('AD507-N00900792');
 expect(text).toContain('Premium Pro');
 expect(nodes.some(n=>n.className==='detail-logo'&&n.src==='/v1/user/requests/'+id+'/media/m-logo')).toBe(true);
 expect(nodes.some(n=>n.className==='detail-photo'&&n.src==='/v1/user/requests/'+id+'/media/m1')).toBe(true);
 expect(nodes.some(n=>n.src==='/v1/user/requests/'+id+'/media/m-pending')).toBe(false);
 expect(nodes.some(n=>n.href==='https://wa.me/50765996532')).toBe(true);
 expect(nodes.some(n=>n.href==='tel:+50765996532')).toBe(true);
 expect(nodes.some(n=>n.href==='https://www.instagram.com/direccioneslatam')).toBe(true);
 expect(nodes.some(n=>String(n.href||'').startsWith('javascript:'))).toBe(false);
 expect(nodes.some(n=>n.href==='/v1/addresses/AD507-N00900792/contact.vcf')).toBe(true);
 expect(nodes.some(n=>n.type==='button'&&n.textContent==='Compartir dirección')).toBe(true);
 expect(nodes.some(n=>n.className==='detail-qr'&&n.src===qr)).toBe(true);
 expect(nodes.some(n=>n.href==='https://direcciones.lat/direcciones-507/'&&n.textContent==='Abrir dirección digital')).toBe(true);
 expect(nodes.some(n=>n.href?.startsWith('https://www.google.com/maps/search/'))).toBe(true);
 expect(nodes.some(n=>n.href?.startsWith('https://waze.com/ul?ll='))).toBe(true);
 expect(nodes.some(n=>n.textContent==='Oferta especial')).toBe(true);
 expect(nodes.some(n=>n.textContent==='Ver catálogo'&&n.href?.includes('/business-content/asset-1'))).toBe(true);
 expect(nodes.some(n=>n.className==='detail-offer-image'&&n.src?.includes('/business-content/asset-2'))).toBe(true);
});

test('detalle autenticado expone QR de la dirección pública y conserva el contenido comercial publicado',async()=>{
 const record={id,code:'AD507-N00900792',publicCode:'direcciones-507',name:'Direcciones LATAM',type:'BUSINESS',status:'ACTIVE',publicUrl:'https://direcciones.lat/direcciones-507/',extras:{plan:'BUSINESS_PREMIUM_PRO'},media:[],socials:[],businessContent:{menu:{kind:'catalog',mime:'application/pdf',url:'/v1/addresses/AD507-N00900792/business-content/a'},offers:[]}};
 const context={enabled:true,sql:null as any,auth:{currentUser:async()=>({id:'user-test',roles:['CLIENT']})} as any,repository:{read:async()=>record} as any,r2:null};
 const response=await handleRequestRoutes(new Request('https://direcciones.lat/v1/user/requests/'+id),context);
 expect(response?.status).toBe(200);
 const data=await response!.json();
 expect(data.request.qrUrl).toBe('/v1/user/requests/'+id+'/qr.png');
 expect(data.request.businessContent).toEqual(record.businessContent);
 const qr=await handleRequestRoutes(new Request('https://direcciones.lat/v1/user/requests/'+id+'/qr.png'),context);
 expect(qr?.status).toBe(200);
 expect(qr?.headers.get('content-type')).toBe('image/png');
 const bytes=new Uint8Array(await qr!.arrayBuffer());
 expect(Array.from(bytes.slice(0,8))).toEqual([137,80,78,71,13,10,26,10]);
});
