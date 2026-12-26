const origin = 'https://cuenta.direcciones507.com';
const route = '/admin/tiktok-sandbox';
const callback = origin + route + '/callback';
const api = 'https://open.tiktokapis.com';
const limit = 16 * 1024 * 1024;
const lifetime = 10 * 60 * 1000;
const cookieName = '__Secure-ad507-tiktok-sandbox';
const headers = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
};
type Demo = { owner: string; expires: number; state?: string; token?: string; attempted?: boolean; publishId?: string };
const demos = new Map<string, Demo>();
type Context = {
  env: Record<string, string | undefined>;
  auth: { currentUser(req: Request): Promise<{id: string; roles: unknown[]} | null> };
};

function page(status: number, body: string, extra: Record<string, string> = {}) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Direcciones507 | TikTok Sandbox</title><meta name="viewport" content="width=device-width, initial-scale=1"><main><h1>AS Technologies | Direcciones507</h1><h2>TikTok Sandbox</h2>${body}</main></html>`, {
    status,
    headers: {...headers, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; form-action 'self' https://www.tiktok.com/v2/auth/authorize/; frame-ancestors 'none'; base-uri 'none'", ...extra},
  });
}

function redirect(location: string, cookie?: string) {
  return new Response(null, {status: 303, headers: {...headers, location, ...(cookie ? {'set-cookie': cookie} : {})}});
}

async function tiktok(path: string, token: string, payload: object) {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json'},
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (!response.ok || result.error?.code !== 'ok') throw new Error('TikTok request failed');
  return result.data;
}

export async function handleTikTokSandbox(req: Request, {env, auth}: Context): Promise<Response | null> {
  const url = new URL(req.url);
  if (url.pathname !== route && !url.pathname.startsWith(route + '/')) return null;
  const key = env.TIKTOK_SANDBOX_CLIENT_KEY;
  const secret = env.TIKTOK_SANDBOX_CLIENT_SECRET;
  if (url.hostname !== new URL(origin).hostname || !key || !secret) return page(404, '<p>Sandbox unavailable.</p>');
  const user = await auth.currentUser(req);
  if (!user?.roles.includes('ADMIN')) return page(403, '<p>Administrator access required. <a href="/admin">Open the admin panel</a>.</p>');
  const requestOrigin = req.headers.get('origin');
  // The private-route wrapper omits referrers, so browsers may send Origin: null.
  const sameOriginForm = requestOrigin === 'null' && req.headers.get('sec-fetch-site') === 'same-origin';
  if (req.method === 'POST' && requestOrigin !== origin && !sameOriginForm) return page(403, '<p>Request rejected.</p>');
  const now = Date.now();
  for (const [id, entry] of demos) if (entry.expires <= now) demos.delete(id);
  const id = req.headers.get('cookie')?.split(';').map(value => value.trim()).find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const candidate = id ? demos.get(id) : undefined;
  const demo = candidate?.owner === user.id ? candidate : undefined;

  if (url.pathname === route && req.method === 'GET') {
    if (demo?.attempted) return page(200, `<p>Draft upload started. Check the TikTok inbox before retrying.</p><a href="${route}/status">Check delivery status</a>`);
    if (!demo?.token) return page(200, `<form method="post" action="${route}/connect"><button>Connect with TikTok</button></form>`);
    return page(200, `<p>TikTok account authorized for this Sandbox.</p><form method="post" enctype="multipart/form-data" action="${route}/draft"><label>Select an MP4 (up to 16 MiB) <input type="file" name="video" accept="video/mp4" required></label><p><label><input type="checkbox" name="consent" value="yes" required> I authorize sending this video to my TikTok inbox as a draft.</label></p><button>Send draft to TikTok</button></form>`);
  }

  try {
    if (url.pathname === route + '/connect' && req.method === 'POST') {
      if (demo?.attempted || demos.size >= 32) return page(409, '<p>Sandbox demo unavailable.</p>');
      const state = crypto.randomUUID();
      const session = crypto.randomUUID();
      if (id && demo) demos.delete(id);
      demos.set(session, {owner: user.id, expires: now + lifetime, state});
      const authorize = new URL('https://www.tiktok.com/v2/auth/authorize/');
      authorize.search = new URLSearchParams({client_key: key, response_type: 'code', scope: 'user.info.basic,video.upload', redirect_uri: callback, state}).toString();
      return redirect(authorize.href, `${cookieName}=${session}; Path=${route}; Secure; HttpOnly; SameSite=Lax; Max-Age=600`);
    }
    if (url.pathname === route + '/callback' && req.method === 'GET') {
      const code = url.searchParams.get('code');
      if (!demo?.state || url.searchParams.get('state') !== demo.state || !code) return page(400, '<p>TikTok authorization could not be verified.</p>');
      delete demo.state;
      const response = await fetch(api + '/v2/oauth/token/', {
        method: 'POST',
        headers: {'content-type': 'application/x-www-form-urlencoded', 'cache-control': 'no-cache'},
        body: new URLSearchParams({client_key: key.trim(), client_secret: secret.trim(), code, grant_type: 'authorization_code', redirect_uri: callback}).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!response.ok || typeof result.access_token !== 'string') {
        const knownErrors = new Set(['invalid_client', 'invalid_grant', 'invalid_request', 'unauthorized_client', 'unsupported_grant_type', 'invalid_scope', 'server_error']);
        const reason = knownErrors.has(result.error) ? result.error : 'unclassified';
        return page(502, '<p>TikTok token exchange failed (' + response.status + ', ' + reason + ').</p>');
      }
      const granted = String(result.scope ?? '').split(/[\s,]+/);
      if (!granted.includes('video.upload')) return page(502, '<p>TikTok issued a token without the draft upload permission.</p>');
      demo.token = result.access_token;
      return redirect(route);
    }
    if (url.pathname === route + '/draft' && req.method === 'POST' && demo?.token) {
      const size = Number(req.headers.get('content-length'));
      if (demo.attempted) return redirect(route);
      if (!Number.isSafeInteger(size) || size <= 0 || size > limit + 65536) return page(413, '<p>Video exceeds the sandbox limit.</p>');
      const form = await req.formData();
      const video = form.get('video');
      if (!(video instanceof File) || video.type !== 'video/mp4' || !video.size || video.size > limit || form.get('consent') !== 'yes') return page(400, '<p>Select a valid MP4 and confirm consent.</p>');
      if (demo.attempted) return redirect(route);
      demo.attempted = true;
      const data = await tiktok('/v2/post/publish/inbox/video/init/', demo.token, {source_info: {source: 'FILE_UPLOAD', video_size: video.size, chunk_size: video.size, total_chunk_count: 1}});
      if (typeof data?.publish_id !== 'string' || typeof data.upload_url !== 'string') throw new Error('Missing upload details');
      const upload = new URL(data.upload_url);
      if (upload.protocol !== 'https:' || !['open-upload.tiktokapis.com', 'open.tiktokapis.com'].includes(upload.hostname)) throw new Error('Unexpected upload host');
      demo.publishId = data.publish_id;
      const result = await fetch(upload, {method: 'PUT', headers: {'content-type': 'video/mp4', 'content-range': `bytes 0-${video.size - 1}/${video.size}`}, body: video, redirect: 'error', signal: AbortSignal.timeout(45000)});
      if (!result.ok) throw new Error('Upload failed');
      return redirect(route + '/status');
    }
    if (url.pathname === route + '/status' && req.method === 'GET' && demo?.token && demo.publishId) {
      const data = await tiktok('/v2/post/publish/status/fetch/', demo.token, {publish_id: demo.publishId});
      if (data?.status === 'SEND_TO_USER_INBOX') return page(200, '<p>TikTok confirmed receipt. Open your TikTok inbox to view the draft notification.</p>');
      if (data?.status === 'FAILED') return page(502, '<p>TikTok reported that the draft upload failed.</p>');
      return page(200, `<p>TikTok has yet to confirm inbox delivery.</p><a href="${route}/status">Check again</a>`);
    }
  } catch {
    return page(502, '<p>TikTok could not confirm this operation. Check the TikTok inbox before starting another upload.</p>');
  }
  return page(404, '<p>Sandbox action unavailable.</p>');
}


