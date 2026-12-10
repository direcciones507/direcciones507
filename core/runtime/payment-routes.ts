import {requireLegalAcceptance} from './legal';
import type {createGeneralAuth} from './general-auth';
import type {createPaymentRepository} from './payment-repository';
import type {createYappyProvider} from './yappy-provider';
import {readRequestBody} from './request-routes';

type Context={enabled:boolean;auth:Pick<ReturnType<typeof createGeneralAuth>,'currentUser'>;repository:ReturnType<typeof createPaymentRepository>|null;provider:ReturnType<typeof createYappyProvider>|null};
const rates=new Map<string,{at:number;count:number}>();
export async function handlePaymentRoutes(req:Request,context:Context):Promise<Response|null> {
  const url=new URL(req.url),ipn=url.pathname==='/v1/payments/yappy/ipn';
  const quote=url.pathname.match(/^\/v1\/user\/requests\/([a-f0-9-]{36})\/(payment|renewal|installment|advertising)$/);
  const status=url.pathname.match(/^\/v1\/user\/payments\/([a-f0-9-]{36})$/);
  if(!ipn&&!quote&&!status)return null;
  const respond=(code:number,value:unknown)=>Response.json(value,{status:code,headers:{'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'}});
  if(!context.enabled||!context.repository||!context.provider)return respond(503,{ok:false,error:'YAPPY_NOT_ENABLED'});
  if(ipn&&req.method!=='GET'||status&&req.method!=='GET'||quote&&!['GET','POST'].includes(req.method))return respond(405,{ok:false,error:'METHOD_NOT_ALLOWED'});
  let publicOrderId:string|undefined;
  try {
    if(ipn){await context.repository.confirm(url.searchParams);return respond(200,{success:true});}
    const origin=req.headers.get('origin');
    // Railway may forward the request using an internal origin. The browser's
    // Origin must still be one of our public first-party domains, never arbitrary.
    const allowedOrigins=new Set(['https://direcciones.lat','https://www.direcciones.lat','https://direcciones507.com','https://www.direcciones507.com']);
    const forwardedHost=req.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
    const publicHost=forwardedHost||url.host.toLowerCase();
    const publicOrigin='https://'+publicHost;
    if(req.headers.get('sec-fetch-site')==='cross-site'||req.method==='POST'&&(!origin||!allowedOrigins.has(origin)||origin!==publicOrigin&&origin!==url.origin))return respond(403,{ok:false,error:'ORIGIN_DENIED'});
    const user=await context.auth.currentUser(req);if(!user)return respond(401,{ok:false,error:'UNAUTHENTICATED'});
    if(!user.roles.some(role=>['CLIENT','ADMIN'].includes(role)))return respond(403,{ok:false,error:'FORBIDDEN'});
    const now=Date.now();for(const [key,item]of rates)if(now-item.at>60000)rates.delete(key);
    const item=rates.get(user.id);if(item&&++item.count>20||!item&&rates.size>=1024)return respond(429,{ok:false,error:'RATE_LIMITED'});if(!item)rates.set(user.id,{at:now,count:1});
    if(status)return respond(200,{ok:true,payment:await context.repository.read(user.id,status[1])});
    if(quote![2]==='advertising'&&req.method==='GET')return respond(200,{ok:true,quote:await context.repository.quoteAdvertising(user.id,quote![1],url.searchParams.get('mode')||'PLACE_AD_30')});
    if(quote![2]==='installment'&&req.method==='GET')return respond(200,{ok:true,quote:await context.repository.quoteSecond(user.id,quote![1])});
    if(req.method==='GET')return respond(200,{ok:true,quote:await (quote![2]==='renewal'?context.repository.quoteRenewal(user.id,quote![1]):context.repository.quote(user.id,quote![1],url.searchParams.get('mode')||'ANNUAL'))});
    if(!req.headers.get('content-type')?.startsWith('application/json'))throw Error('INVALID_PAYMENT_REQUEST');
    const body=JSON.parse((await readRequestBody(req,quote![2]==='advertising'?8192:1024)).toString('utf8'));
    if(!body||typeof body.alias!=='string'||Object.keys(body).some(key=>!['alias','mode','advertising','legalAcceptance','resumeOrderId'].includes(key))||body.mode!==undefined&&!['ANNUAL','INSTALLMENTS','PLACE_AD_30','PLACE_AD_365'].includes(body.mode)||!/^6[0-9]{7}$/.test(body.alias))throw Error('INVALID_PAYMENT_REQUEST');
    if(body.resumeOrderId!==undefined&&(quote![2]!=='payment'||typeof body.resumeOrderId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(body.resumeOrderId)))throw Error('INVALID_PAYMENT_REQUEST');
    const acceptance=requireLegalAcceptance(body);
    const intent=await (quote![2]==='advertising'?context.repository.prepareAdvertising(user.id,quote![1],req.headers.get('idempotency-key')??'',body.mode||'PLACE_AD_30',body.advertising):quote![2]==='installment'?context.repository.prepareSecond(user.id,quote![1],req.headers.get('idempotency-key')??''):quote![2]==='renewal'?context.repository.prepareRenewal(user.id,quote![1],req.headers.get('idempotency-key')??''):context.repository.prepare(user.id,quote![1],req.headers.get('idempotency-key')??'',body.mode||'ANNUAL',body.resumeOrderId));
    if(!intent.required)return respond(200,{ok:true,required:false,amountCents:0});
    publicOrderId=String(intent.order.id);
    await context.repository.acceptPurchase(user.id,publicOrderId,acceptance);
    if(intent.order.provider_reference||intent.order.status!=='PENDING')return respond(409,{ok:false,error:'PAYMENT_ALREADY_INITIALIZED',orderId:intent.order.id});
    // Claim before network I/O: a second POST must not send another provider order.
    // On an uncertain failure keep the intent for reconciliation, never replace it.
    await context.repository.claimProviderOrder(intent.order.id);
    let button;
    try {
      button=await context.provider.createOrder({providerOrderId:intent.order.provider_order_id,amountCents:intent.order.amount_cents},body.alias);
    }catch(error){
      if(error instanceof Error&&error.message==='YAPPY_PROVIDER_UNCONFIRMED_BEFORE_ORDER'){
        await context.repository.releaseUndispatchedProviderOrder(intent.order.id,intent.order.provider_order_id);
        throw Error('YAPPY_PROVIDER_UNCONFIRMED');
      }
      throw error;
    }
    // Replace the initialization marker through a backend-only method.
    await context.repository.completeProviderOrder(intent.order.id,button.transactionId);
    return respond(200,{ok:true,required:true,orderId:intent.order.id,amountCents:intent.order.amount_cents,button});
  }catch(error){
    const name=error instanceof Error?error.message:'';
    const safe=/^(PAYMENT_NOT_FOUND|INVALID_PAYMENT_[A-Z_]+|INVALID_IDEMPOTENCY_KEY|INVALID_YAPPY_ORDER|PAYMENT_[A-Z_]+|YAPPY_PROVIDER_UNCONFIRMED|PAYLOAD_TOO_LARGE)$/.test(name)?name:'PAYMENT_OPERATION_FAILED';
    if(ipn)console.error('YAPPY_IPN_REJECTED',safe,'code',name==='INVALID_PAYMENT_SIGNATURE'?'SIGNATURE':name==='INVALID_PAYMENT_NOTIFICATION'?'FORMAT':name==='PAYMENT_NOT_FOUND'?'ORDER':name==='PAYMENT_PROVIDER_REFERENCE_REQUIRED'?'PROVIDER_REFERENCE':'PROCESSING');
    const code=name==='PAYMENT_NOT_FOUND'?404:name==='INVALID_PAYMENT_SIGNATURE'?401:name==='YAPPY_PROVIDER_UNCONFIRMED'?502:name.startsWith('PAYMENT_')?409:400;
    return respond(code,ipn?{success:false}:{ok:false,error:safe,...(publicOrderId?{orderId:publicOrderId}:{})});
  }
}
