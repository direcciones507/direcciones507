import type {Sql} from 'postgres';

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
type Demo = { owner: string; expires: number; state?: string; token?: string };
const demos = new Map<string, Demo>();
type Context = {
  sql: Sql;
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

class ProviderError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, httpStatus: number) {
    super('TikTok Content Posting API request failed');
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function providerCode(value: unknown): string {
  return typeof value === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(value) ? value : 'unknown';
}

class UploadDestinationError extends Error {
  readonly diagnostic: string;
  constructor(diagnostic: string) {
    super('Rejected TikTok upload destination');
    this.diagnostic = diagnostic;
  }
}

function uploadDestination(value: unknown): URL {
  if (typeof value !== 'string' || !value) throw new UploadDestinationError('upload_url_missing');
  let url: URL;
  try { url = new URL(value); } catch { throw new UploadDestinationError('upload_url_invalid'); }
  if (url.protocol !== 'https:') throw new UploadDestinationError('upload_url_insecure_scheme');
  if (url.username || url.password) throw new UploadDestinationError('upload_url_userinfo');
  if (url.port) throw new UploadDestinationError('upload_url_unexpected_port');
  if (!['open-upload.tiktokapis.com', 'open.tiktokapis.com'].includes(url.hostname)) {
    // Only a provider-owned, DNS-shaped host may appear in the diagnostic.
    const host = /^(?:[a-z0-9-]{1,24}\.){1,3}tiktokapis\.com$/.test(url.hostname) && url.hostname.length <= 62
      ? 'upload_host_' + url.hostname.replaceAll('-', '_dash_').replaceAll('.', '_dot_') : null;
    throw new UploadDestinationError(host && host.length <= 80 ? host : 'upload_url_unapproved_host');
  }
  return url;
}

const existingDraftCanBeReplaced = (attempt: {phase: string; error_code: string; updated_at: string | Date}, status: unknown, bytes: unknown) =>
  attempt.phase === 'upload_not_started' && attempt.error_code === 'response_unavailable'
  && Date.now() - new Date(attempt.updated_at).getTime() >= 60 * 60 * 1000
  && (status === 'PROCESSING_UPLOAD' || status === 'FAILED') && bytes === 0;

function draftForm(action: string, label: string) {
  return `<form method="post" enctype="multipart/form-data" action="${action}"><label>Select an MP4 (up to 16 MiB) <input type="file" name="video" accept="video/mp4" required></label><p><label><input type="checkbox" name="consent" value="yes" required> I authorize sending this video to my TikTok inbox as a draft.</label></p><button>${label}</button></form>`;
}

const draftStatuses = new Set(['PROCESSING_UPLOAD', 'PROCESSING_DOWNLOAD', 'SEND_TO_USER_INBOX', 'PUBLISH_COMPLETE', 'FAILED']);

async function tiktok(path: string, token: string, payload: object) {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json; charset=UTF-8'},
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.error?.code !== 'ok') throw new ProviderError(providerCode(result?.error?.code), response.status);
  return result.data;
}

export async function handleTikTokSandbox(req: Request, {env, auth, sql}: Context): Promise<Response | null> {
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

  try {
    if (url.pathname === route && req.method === 'GET') {
      const [attempt] = await sql`select phase from ad507.tiktok_sandbox_draft_attempts where owner_id = ${user.id}::uuid`;
      if (attempt) return redirect(route + '/status');
      if (!demo?.token) return page(200, `<form method="post" action="${route}/connect"><button>Connect with TikTok</button></form>`);
      return page(200, '<p>TikTok account authorized for this Sandbox.</p>' + draftForm(route + '/draft', 'Send draft to TikTok'));
    }
    if (url.pathname === route + '/connect' && req.method === 'POST') {
      if (demos.size >= 32) return page(409, '<p>Sandbox demo unavailable.</p>');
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
    const replacement = url.pathname === route + '/replace-expired';
    if ((url.pathname === route + '/draft' || replacement) && req.method === 'POST' && demo?.token) {
      const size = Number(req.headers.get('content-length'));
      if (!Number.isSafeInteger(size) || size <= 0 || size > limit + 65536) return page(413, '<p>Video exceeds the sandbox limit.</p>');
      const form = await req.formData();
      const video = form.get('video');
      if (!(video instanceof File) || video.type !== 'video/mp4' || !video.size || video.size > limit || form.get('consent') !== 'yes') return page(400, '<p>Select a valid MP4 and confirm consent.</p>');
      let previousId: string | null = null;
      if (replacement) {
        const [previous] = await sql`select phase, publish_id, error_code, updated_at from ad507.tiktok_sandbox_draft_attempts where owner_id = ${user.id}::uuid`;
        if (!previous?.publish_id || !existingDraftCanBeReplaced(previous, 'PROCESSING_UPLOAD', 0)) return redirect(route + '/status');
        const remote = await tiktok('/v2/post/publish/status/fetch/', demo.token, {publish_id: previous.publish_id});
        if (!existingDraftCanBeReplaced(previous, remote?.status, remote?.uploaded_bytes)) return redirect(route + '/status');
        previousId = previous.publish_id;
      }
      const claimed = previousId ? await sql`
        update ad507.tiktok_sandbox_draft_attempts
        set phase = 'initializing', publish_id = null, error_code = null, http_status = null, updated_at = now()
        where owner_id = ${user.id}::uuid and publish_id = ${previousId}
          and phase = 'upload_not_started' and error_code = 'response_unavailable'
          and updated_at <= now() - interval '1 hour'
        returning owner_id
      ` : await sql`
        insert into ad507.tiktok_sandbox_draft_attempts (owner_id, phase)
        values (${user.id}::uuid, 'initializing')
        on conflict (owner_id) do nothing returning owner_id
      `;
      if (!claimed.length) return redirect(route + '/status');
      let phase = 'initialization_uncertain';
      try {
        const data = await tiktok('/v2/post/publish/inbox/video/init/', demo.token, {source_info: {source: 'FILE_UPLOAD', video_size: video.size, chunk_size: video.size, total_chunk_count: 1}});
        if (typeof data?.publish_id !== 'string' || !data.publish_id || data.publish_id.length > 256) throw new Error('Missing upload identifier');
        await sql`update ad507.tiktok_sandbox_draft_attempts
          set publish_id = ${data.publish_id}, phase = 'initialized', updated_at = now()
          where owner_id = ${user.id}::uuid`;
        phase = 'upload_not_started';
        const upload = uploadDestination(data.upload_url);
        await sql`update ad507.tiktok_sandbox_draft_attempts set phase = 'uploading', updated_at = now() where owner_id = ${user.id}::uuid`;
        phase = 'upload_uncertain';
        const result = await fetch(upload, {
          method: 'PUT',
          headers: {'content-type': 'video/mp4', 'content-range': `bytes 0-${video.size - 1}/${video.size}`},
          body: video, redirect: 'error', signal: AbortSignal.timeout(45000),
        });
        if (!result.ok) throw new ProviderError('upload_http_error', result.status);
        await sql`update ad507.tiktok_sandbox_draft_attempts set phase = 'awaiting_delivery', updated_at = now() where owner_id = ${user.id}::uuid`;
      } catch (error) {
        const code = error instanceof ProviderError ? error.code : error instanceof UploadDestinationError ? providerCode(error.diagnostic) : 'transport_or_response_failure';
        const status = error instanceof ProviderError ? error.httpStatus : null;
        await sql`update ad507.tiktok_sandbox_draft_attempts
          set phase = ${phase}, error_code = ${code}, http_status = ${status}, updated_at = now()
          where owner_id = ${user.id}::uuid`;
      }
      return redirect(route + '/status');
    }
    if (url.pathname === route + '/status' && req.method === 'GET') {
      const [attempt] = await sql`select phase, publish_id, error_code, http_status, updated_at
        from ad507.tiktok_sandbox_draft_attempts where owner_id = ${user.id}::uuid`;
      if (!attempt) return page(404, '<p>No persisted draft attempt for this administrator.</p>');
      const messages: Record<string,string> = {
        initializing: 'Draft initialization has no final result yet.',
        initialization_uncertain: 'Initialization did not produce a confirmed upload. The MP4 transfer did not start.',
        initialized: 'TikTok initialized the draft. The MP4 transfer did not start.',
        upload_not_started: 'TikTok initialized the draft, but the upload URL could not be used.',
        uploading: 'The file transfer is in progress or was interrupted.',
        upload_uncertain: 'The file transfer could not be confirmed.',
        awaiting_delivery: 'The file was sent. TikTok has yet to confirm inbox delivery.',
        delivered: 'TikTok confirmed receipt in the inbox.',
        failed: 'TikTok reported that the draft upload failed.',
      };
      let message = messages[attempt.phase] ?? 'Draft status unavailable.';
      let diagnostic = attempt.error_code ? '<p>TikTok diagnostic: ' + providerCode(attempt.error_code) + (Number.isInteger(attempt.http_status) ? ' (HTTP ' + attempt.http_status + ')' : '') + '.</p>' : '';
      if (attempt.phase === 'upload_not_started' && Date.now() - new Date(attempt.updated_at).getTime() >= 60 * 60 * 1000) {
        diagnostic += '<p>The upload URL is past its one-hour validity window.</p>';
      }
      let replacementForm = '';
      if (attempt.publish_id && attempt.phase !== 'delivered' && attempt.phase !== 'failed') {
        if (!demo?.token) return page(200, '<p>' + message + '</p>' + diagnostic + `<form method="post" action="${route}/connect"><button>Reconnect to check TikTok delivery</button></form>`);
        try {
          const data = await tiktok('/v2/post/publish/status/fetch/', demo.token, {publish_id: attempt.publish_id});
          const eligible = existingDraftCanBeReplaced(attempt, data?.status, data?.uploaded_bytes);
          if (eligible) {
            replacementForm = draftForm(route + '/replace-expired', 'Replace expired draft upload');
          }
          const finalPhase = data?.status === 'SEND_TO_USER_INBOX' ? 'delivered' : data?.status === 'FAILED' && !eligible ? 'failed' : null;
          if (finalPhase) {
            const code = finalPhase === 'failed' ? providerCode(data.fail_reason) : null;
            await sql`update ad507.tiktok_sandbox_draft_attempts
              set phase = ${finalPhase}, error_code = ${code}, http_status = null, updated_at = now()
              where owner_id = ${user.id}::uuid and publish_id = ${attempt.publish_id} and phase not in ('delivered', 'failed')`;
            message = messages[finalPhase];
            diagnostic = code ? '<p>TikTok diagnostic: ' + code + '.</p>' : '';
          }
          if (draftStatuses.has(data?.status)) {
            diagnostic += '<p>TikTok status: ' + data.status + '.</p>';
            if (Number.isSafeInteger(data.uploaded_bytes) && data.uploaded_bytes >= 0) {
              diagnostic += '<p>Bytes received by TikTok: ' + data.uploaded_bytes + '.</p>';
            }
          }
        } catch (error) {
          const code = error instanceof ProviderError ? error.code : 'status_unavailable';
          diagnostic += '<p>Status lookup: ' + code + '.</p>';
        }
      }
      return page(200, '<p>' + message + '</p>' + diagnostic + replacementForm + `<a href="${route}/status">Refresh status</a>`);
    }
  } catch {
    return page(502, '<p>TikTok could not confirm this operation. Check the TikTok inbox before starting another upload.</p>');
  }
  return page(404, '<p>Sandbox action unavailable.</p>');
}
