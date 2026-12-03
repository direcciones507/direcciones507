import type { Sql } from 'postgres';
import type { createGeneralAuth } from './general-auth';
import { annualServiceDisconnected } from './annual-service';
import { assertCountryPublication } from './country-configuration';
import { optimizeRequestImage } from './image-processing';
import { readRequestBody } from './request-body';
import { signedR2Request } from './r2-signing';
import type { R2Settings } from './r2-storage';

const MAX_FILE = 8 * 1024 * 1024;
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const ownerPath = new RegExp('^/v1/user/business-content/(' + UUID + ')$');
const mediaPath = new RegExp('^/v1/addresses/(AD[0-9]{2,3}-[A-Z0-9_-]+)/business-content/(' + UUID + ')$');

type Asset = { id: string; mime: 'image/webp' | 'application/pdf' };
type Menu = { kind: 'menu' | 'catalog'; link?: string; asset?: Asset };
type Offer = { id: string; title: string; description: string; expires: string; active: boolean; asset: Asset };
type Content = { revision: string; menu: Menu | null; offers: Offer[] };
type Context = { enabled: boolean; sql: Sql; r2: R2Settings | null; fetch?: typeof fetch };
const empty: Content = { revision: '', menu: null, offers: [] };
const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

function httpsLink(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 2048) return url.href;
  } catch {}
  throw Error('INVALID_LINK');
}

export function offerExpiry(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('INVALID_CONTENT');
  const start = new Date(date + 'T00:00:00.000Z');
  if (!Number.isFinite(+start) || start.toISOString().slice(0, 10) !== date) throw Error('INVALID_CONTENT');
  // A date remains valid through the end of that day in Panama.
  return +start + 29 * 60 * 60 * 1000;
}

export function publicBusinessContent(data: { businessContent?: Content }, code: string, now = Date.now()) {
  const content = data?.businessContent;
  if (!content) return undefined;
  const url = (asset: Asset) => '/v1/addresses/' + code + '/business-content/' + asset.id;
  const menu = content.menu;
  const offers = content.offers.filter(o => o.active && (!o.expires || offerExpiry(o.expires) > now));
  return {
    menu: menu && { kind: menu.kind, mime: menu.asset?.mime, url: menu.asset ? url(menu.asset) : menu.link! },
    offers: offers.map(o => ({ title: o.title, description: o.description, image: url(o.asset) })),
  };
}

function assetKey(address: string, asset: Asset) {
  return 'business-content/' + address + '/' + asset.id + (asset.mime === 'application/pdf' ? '.pdf' : '.webp');
}

async function r2Request(context: Context, address: string, asset: Asset, method: 'GET' | 'PUT' | 'DELETE', bytes = new Uint8Array()) {
  if (!context.r2) throw Error('STORAGE_UNAVAILABLE');
  const signed = signedR2Request(context.r2, method, assetKey(address, asset), bytes, asset.mime);
  const response = await (context.fetch ?? fetch)(signed.url, {
    method, headers: signed.headers, redirect: 'error', signal: AbortSignal.timeout(8000),
    ...(method === 'PUT' ? { body: Buffer.from(bytes) } : {}),
  }).catch(() => { throw Error('STORAGE_UNAVAILABLE'); });
  if (!response.ok && !(method === 'DELETE' && response.status === 404)) throw Error('STORAGE_UNAVAILABLE');
  return response;
}

async function cleanup(context: Context, address: string, asset?: Asset) {
  if (!asset) return;
  try { await r2Request(context, address, asset, 'DELETE'); }
  catch { console.warn('Business content R2 cleanup failed', address, asset.id); }
}

async function prepare(file: File, allowPdf: boolean) {
  if (!file.size || file.size > MAX_FILE) throw Error('INVALID_FILE');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const id = crypto.randomUUID();
  const generic = !file.type || file.type === 'application/octet-stream';
  if (allowPdf && (file.type === 'application/pdf' || generic && /\.pdf$/i.test(file.name))) {
    const pdf = Buffer.from(bytes);
    const trailer = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(pdf.subarray(-2048).toString());
    const xref = Number(trailer?.[1]);
    if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(pdf.subarray(0, 16).toString()) ||
        !Number.isSafeInteger(xref) || xref < 9 || xref >= pdf.length ||
        !/^(?:xref\s|\d+\s+\d+\s+obj\b)/.test(pdf.subarray(xref, xref + 64).toString())) throw Error('INVALID_PDF');
    return { asset: { id, mime: 'application/pdf' } satisfies Asset, bytes };
  }
  try {
    const mime = generic ? ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as Record<string, string>)[file.name.split('.').pop()!.toLowerCase()] : file.type;
    const normalized = await optimizeRequestImage(bytes, mime ?? '');
    return { asset: { id, mime: 'image/webp' } satisfies Asset, bytes: new Uint8Array(normalized.bytes) };
  } catch { throw Error('INVALID_IMAGE'); }
}

const publishedBusiness = `a.source='USER_REQUEST' AND a.address_type='BUSINESS' AND a.status='ACTIVE'
  AND a.publication_receipt IS NOT NULL AND a.request_data->'migration' IS NULL`;

function available(row: any) {
  if (!row || annualServiceDisconnected(row.request_data)) return false;
  try {
    assertCountryPublication(row.country_code ?? row.request_data?.countryCode ?? 'PA', 'BUSINESS', row.request_data?.plan);
    return true;
  } catch { return false; }
}

async function owned(sql: Pick<Sql, 'unsafe'>, id: string, userId: string, lock = false) {
  const [row] = await sql.unsafe(`SELECT a.request_data,a.country_code FROM ad507.addresses a
    JOIN ad507.address_ownership o ON o.address_id=a.id
    WHERE a.id=$1::uuid AND o.user_id=$2::uuid AND o.ownership_role='OWNER' AND ${publishedBusiness}
    ${lock ? 'FOR UPDATE OF a, o' : ''}`, [id, userId]);
  if (!available(row)) throw Error('CONTENT_NOT_FOUND');
  return (row.request_data?.businessContent ?? empty) as Content;
}

async function save(req: Request, context: Context, address: string, user: string) {
  const type = req.headers.get('content-type') ?? '';
  if (!type.startsWith('multipart/form-data;')) throw Error('INVALID_CONTENT');
  const bytes = await readRequestBody(req, MAX_FILE + 16384);
  const data = await new Response(bytes, { headers: { 'content-type': type } }).formData().catch(() => { throw Error('INVALID_CONTENT'); });
  const field = (key: string) => {
    const value = data.get(key);
    if (data.getAll(key).length > 1 || value !== null && typeof value !== 'string') throw Error('INVALID_CONTENT');
    return typeof value === 'string' ? value.trim() : '';
  };
  const action = field('action');
  const revision = field('revision');
  const file = data.get('file');
  if (data.getAll('file').length > 1 || file !== null && !(file instanceof File)) throw Error('INVALID_FILE');
  const upload = file instanceof File && file.size ? await prepare(file, action === 'menu') : null;
  let replaced: Asset | undefined;
  let attempted = false;
  let transactionReady = false;
  let content: Content;
  try {
    content = await context.sql.begin(async tx => {
      const current = await owned(tx, address, user, true);
      if (revision !== current.revision) throw Error('CONTENT_CONFLICT');
      const next = { ...current, revision: crypto.randomUUID(), offers: [...current.offers] };
      if (action === 'menu') {
        const kind = field('kind'), link = field('link'), mode = field('mode');
        if (kind !== 'none' && mode) {
          if (mode === 'link') {
            if (!link || upload) throw Error('INVALID_LINK');
          } else if (mode === 'pdf' || mode === 'image') {
            const mime = mode === 'pdf' ? 'application/pdf' : 'image/webp';
            if (link || (upload?.asset.mime ?? current.menu?.asset?.mime) !== mime) throw Error(mode === 'pdf' ? 'INVALID_PDF' : 'INVALID_IMAGE');
          } else throw Error('INVALID_CONTENT');
        }
        if (kind === 'none' && !upload && !link) next.menu = null;
        else if ((kind === 'menu' || kind === 'catalog') && !(link && upload)) {
          if (link) next.menu = { kind, link: httpsLink(link) };
          else if (upload) next.menu = { kind, asset: upload.asset };
          else if (current.menu?.asset) next.menu = { kind, asset: current.menu.asset };
          else throw Error('INVALID_CONTENT');
        } else throw Error('INVALID_CONTENT');
        if (next.menu?.asset?.id !== current.menu?.asset?.id) replaced = current.menu?.asset;
      } else {
        const id = field('id');
        const index = current.offers.findIndex(o => o.id === id);
        const old = current.offers[index];
        if (id && !old) throw Error('CONTENT_NOT_FOUND');
        if (action === 'delete' && old && !upload) {
          next.offers.splice(index, 1);
          replaced = old.asset;
        } else if (action === 'offer') {
          const title = field('title'), description = field('description'), expires = field('expires');
          const active = field('active');
          const asset = upload?.asset ?? old?.asset;
          if (!title || title.length > 120 || !description || description.length > 1500 ||
              !['true', 'false'].includes(active) || !asset || (!old && next.offers.length >= 10)) throw Error('INVALID_CONTENT');
          if (expires) offerExpiry(expires);
          const offer = { id: old?.id ?? crypto.randomUUID(), title, description, expires, active: active === 'true', asset };
          if (old) next.offers[index] = offer;
          else next.offers.unshift(offer);
          if (upload) replaced = old?.asset;
        } else throw Error('INVALID_CONTENT');
      }
      if (upload) {
        attempted = true;
        await r2Request(context, address, upload.asset, 'PUT', upload.bytes);
      }
      await tx.unsafe("UPDATE ad507.addresses SET request_data=jsonb_set(COALESCE(request_data,'{}'::jsonb),'{businessContent}',$2::jsonb) WHERE id=$1::uuid",
        [address, tx.json(next)]);
      transactionReady = true;
      return next;
    });
  } catch (error) {
    // A failed COMMIT can be ambiguous. Preserve the upload if it may already be published.
    if (attempted && !transactionReady) await cleanup(context, address, upload?.asset);
    throw error;
  }
  await cleanup(context, address, replaced);
  return content;
}

export async function handleBusinessContent(req: Request, context: Context & {
  auth: Pick<ReturnType<typeof createGeneralAuth>, 'currentUser'>;
}) {
  const url = new URL(req.url);
  const owner = ownerPath.exec(url.pathname), media = mediaPath.exec(url.pathname);
  if (!owner && !media) return null;
  const respond = (status: number, value?: unknown) => value ? Response.json(value, { status, headers }) : new Response(null, { status, headers });
  if (!context.enabled) return respond(404);
  try {
    if (owner) {
      if (!['GET', 'POST'].includes(req.method)) return respond(405);
      const origin = url.protocol === 'http:' && req.headers.get('x-forwarded-proto') === 'https' ? 'https://' + url.host : url.origin;
      const supplied = req.headers.get('origin');
      if (req.headers.get('sec-fetch-site') === 'cross-site' || ((supplied !== null || req.method === 'POST') && supplied !== origin)) return respond(403);
      const user = await context.auth.currentUser(req);
      if (!user) return respond(401);
      if (!user.roles.some(role => role === 'CLIENT' || role === 'ADMIN')) return respond(403);
      const current = await owned(context.sql, owner[1], user.id);
      const content = req.method === 'GET' ? current : await save(req, context, owner[1], user.id);
      return respond(200, { content });
    }
    if (!['GET', 'HEAD'].includes(req.method)) return respond(405);
    const [row] = await context.sql.unsafe(`SELECT a.id::text,a.request_data,a.country_code FROM ad507.addresses a
      WHERE a.code=$1 AND ${publishedBusiness}`, [media![1]]);
    if (!available(row)) return respond(404);
    const state: Content = row.request_data?.businessContent ?? empty;
    const id = media![2];
    const asset = state.menu?.asset?.id === id ? state.menu.asset : state.offers.find(o =>
      o.asset.id === id && o.active && (!o.expires || offerExpiry(o.expires) > Date.now()))?.asset;
    if (!asset) return respond(404);
    const response = await r2Request(context, row.id, asset, 'GET');
    if (response.headers.get('content-type') !== asset.mime || Number(response.headers.get('content-length')) > MAX_FILE) {
      await response.body?.cancel();
      return respond(503);
    }
    if (req.method === 'HEAD') await response.body?.cancel();
    const body = req.method === 'HEAD' ? null : await readRequestBody(response, MAX_FILE);
    const pdf = asset.mime === 'application/pdf';
    return new Response(body, { headers: { ...headers, 'content-type': asset.mime,
      'content-disposition': pdf ? 'inline; filename="documento.pdf"' : 'inline',
      // Chromium's native PDF viewer requires access to the same-origin PDF object.
      'content-security-policy': pdf ? "default-src 'none'; object-src 'self'; frame-ancestors 'none'" : "default-src 'none'; sandbox",
      'referrer-policy': 'no-referrer' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const status = ({ CONTENT_NOT_FOUND: 404, CONTENT_CONFLICT: 409, INVALID_CONTENT: 400,
      INVALID_FILE: 400, INVALID_PDF: 400, INVALID_IMAGE: 400, INVALID_LINK: 400,
      INVALID_REQUEST: 400, PAYLOAD_TOO_LARGE: 413 } as Record<string, number>)[code] ?? 503;
    return respond(status, { error: status === 503 && code !== 'STORAGE_UNAVAILABLE' ? 'CONTENT_UNAVAILABLE' : code });
  }
}
