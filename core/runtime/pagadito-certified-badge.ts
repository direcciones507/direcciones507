const merchant = '999c8c51208bce2ef233f1cf8d9ba883';
const badgeOrigin = 'https://comercios.pagadito.com';
const badgePath = '/assets/pagadito-certified';
type BadgeSize = 'm' | 'l';

export function pagaditoCertifiedBadge(size: BadgeSize) {
  const [width,height] = size === 'm' ? [180,76] : [246,110];
  return `<iframe class="pg-certified-badge" src="${badgePath}/${size}" title="Comercio certificado por Pagadito" width="${width}" height="${height}" scrolling="no" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>`;
}

export function pagaditoCertifiedBadgeResponse(req: Request): Response | null {
  const url = new URL(req.url);
  if (url.pathname !== badgePath+'/m' && url.pathname !== badgePath+'/l') return null;
  if (req.method !== 'GET') return new Response(null,{status:405,headers:{allow:'GET'}});
  const size = url.pathname.endsWith('/m') ? 'm' : 'l';
  return new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><title>Comercio certificado por Pagadito</title><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}body{display:grid;place-items:center}body>*{min-width:0;max-width:100%}a{display:block}img{display:block;max-width:100vw;max-height:100vh;width:auto;height:auto;object-fit:contain}</style><body><!-- Pagadito Comercio Certificado --><script type="text/javascript" src="${badgeOrigin}/validate/index.php?merchant=${merchant}&amp;size=${size}&amp;_idioma=es"></script></body></html>`,{
    headers:{
      'content-type':'text/html; charset=utf-8','cache-control':'public, max-age=300',
      'x-content-type-options':'nosniff','referrer-policy':'no-referrer',
      'content-security-policy':"default-src 'none'; script-src https://comercios.pagadito.com/validate/index.php; img-src https://comercios.pagadito.com https://www.pagadito.com https://pagadito.com; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; sandbox allow-scripts",
    },
  });
}
