import {readFileSync} from 'node:fs';

// Versioned, public image, shipped in the same deployment as its metadata.
// No external fetch, authentication or database work for preview crawlers.
const image=readFileSync(new URL('./assets/og-latam-map-v2.jpg',import.meta.url));
const paymentAssets=new Map([
  ['/assets/latam-mastercard-v1.svg',{data:readFileSync(new URL('./assets/latam-mastercard-v1.svg',import.meta.url)),type:'image/svg+xml'}],
  ['/assets/latam-yappy-v1.webp',{data:readFileSync(new URL('./assets/latam-yappy-v1.webp',import.meta.url)),type:'image/webp'}],
]);
export function handleLatamOpenGraphImage(req:Request):Response|null {
  const url=new URL(req.url);
  if(url.hostname!=='direcciones.lat')return null;
  const asset=url.pathname==='/assets/og-latam-map-v2.jpg'?{data:image,type:'image/jpeg'}:paymentAssets.get(url.pathname);
  if(!asset)return null;
  if(req.method!=='GET'&&req.method!=='HEAD')return new Response(null,{status:405,headers:{allow:'GET, HEAD'}});
  return new Response(req.method==='HEAD'?null:asset.data,{headers:{
    'content-type':asset.type,
    'content-length':String(asset.data.byteLength),
    'cache-control':'public, max-age=31536000, immutable',
    'x-content-type-options':'nosniff',
  }});
}
