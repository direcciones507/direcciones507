import { businessSeoFacts, businessSeoFingerprint } from './seo';
import type { Sql } from 'postgres';
import { business, draft, editorialTransitions, model, object, palette, price, RankRentError, uuid, type Design, type Draft, type Page } from './model';

const state = `CASE WHEN a.id IS NULL THEN 'AVAILABLE'
  WHEN a.expires_at <= now() THEN 'EXPIRED' ELSE a.kind END`;
const join = 'LEFT JOIN ad507.rank_rent_assignments a ON a.page_id = p.id AND a.closed_at IS NULL';
const projection = `p.id, p.route, p.country, p.province, p.locality, p.category,
  p.title, p.description, p.content, p.revision, p.editorial_state, p.monthly_cents, p.currency,
  (${state}) AS commercial_state,
  CASE WHEN a.kind = 'RENTED' AND a.expires_at > now() THEN a.business END AS business`;

type Executor = Sql;
type Event = 'VISIT' | 'WHATSAPP' | 'PHONE' | 'DIRECTIONS' | 'INQUIRY' | 'RENTAL_REQUEST' | 'VERIFIED_CONVERSION';

async function record(db: Executor, id: string, kind: Event) {
  await db`INSERT INTO ad507.rank_rent_daily_events (page_id, day, kind)
    VALUES (${id}, (now() AT TIME ZONE 'UTC')::date, ${kind})
    ON CONFLICT (page_id, day, kind) DO UPDATE SET total = rank_rent_daily_events.total + 1`;
}

async function audit(db: Executor, page: string, actor: string, action: string, assignment: string | null = null) {
  await db`INSERT INTO ad507.rank_rent_audit (page_id, actor_id, action, assignment_id)
    VALUES (${page}, ${actor}, ${action}, ${assignment})`;
}

async function lock(db: Executor, id: string) {
  const [page] = await db`SELECT * FROM ad507.rank_rent_pages WHERE id = ${id} FOR UPDATE`;
  if (!page) throw new RankRentError('Página no encontrada.', 404);
  return page;
}

function duration(value: unknown, maximum: number) {
  if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > maximum) {
    throw new RankRentError('Duración inválida.');
  }
  return Number(value);
}

async function validatePublication(tx: Sql, id: string, content: Page['content'], publicationAllowed: boolean) {
  if (!publicationAllowed) throw new RankRentError('La publicación está desactivada.', 403);
  if (!content.photos.length || !content.sections.length) {
    throw new RankRentError('Añade contenido editorial y al menos una fotografía autorizada antes de publicar.', 409);
  }
  await tx`SELECT pg_advisory_xact_lock(hashtextextended('rank-rent-editorial-publish', 0))`;
  const [duplicate] = await tx`SELECT id FROM ad507.rank_rent_pages
    WHERE id <> ${id} AND editorial_state='PUBLISHED'
      AND content->>'intro' = ${content.intro}
      AND content->'sections' = ${tx.json(content.sections)}`;
  if (duplicate) throw new RankRentError('Ya hay una página publicada con ese contenido editorial.', 409);
}

export async function insertRankRentDraft(tx: Sql, value: Draft, actor: string) {
  const [page] = await tx`INSERT INTO ad507.rank_rent_pages
    (route, country, province, locality, category, territory_key, title, description, content)
    VALUES (${value.route}, ${value.country}, ${value.province}, ${value.locality}, ${value.category},
      ${value.territoryKey}, ${value.title}, ${value.description}, ${tx.json(value.content)})
    RETURNING id`;
  await audit(tx, page.id, actor, 'CREATE');
  return String(page.id);
}

export function rankRentRepository(sql: Sql) {
  return {
    create(value: Draft, actor: string) {
      return sql.begin(tx => insertRankRentDraft(tx, value, actor));
    },
    async page(key: string, mode: 'private' | 'public') {
      const [page] = await sql.unsafe<Page[]>(`
        SELECT ${projection} FROM ad507.rank_rent_pages p ${join}
        WHERE ${mode === 'private' ? 'p.id = $1::uuid' : "p.route = $1 AND p.editorial_state = 'PUBLISHED'"}`, [key]);
      return page ?? null;
    },
    async detail(id: string) {
      const [assignment] = await sql`SELECT id, kind, client_id, started_at, expires_at, closed_at,
        monthly_cents, currency, payment_status FROM ad507.rank_rent_assignments
        WHERE page_id = ${id} ORDER BY started_at DESC LIMIT 1`;
      const requests = await sql`SELECT r.client_id, u.email, r.created_at,
        COALESCE((SELECT a.action FROM ad507.rank_rent_audit a
          WHERE a.page_id=r.page_id AND a.actor_id=r.client_id AND a.recorded_at>=r.created_at
            AND a.action IN ('REQUEST_INFORMATION','REQUEST_RENTAL')
          ORDER BY a.id DESC LIMIT 1),'REQUEST_RENTAL') AS intent
        FROM ad507.rank_rent_requests r JOIN ad507.users u ON u.id = r.client_id
        WHERE r.page_id = ${id} AND r.resolved_at IS NULL ORDER BY r.created_at DESC LIMIT 100`;
      const history = await sql`SELECT action, recorded_at FROM ad507.rank_rent_audit
        WHERE page_id = ${id} ORDER BY id DESC LIMIT 30`;
      return { assignment, requests, history };
    },
    async catalog(filters: URLSearchParams) {
      const search = (filters.get('q') ?? '').trim().slice(0, 120);
      const raw = filters.get('page');
      const offset = raw && /^[1-9]\d{0,4}$/.test(raw) ? (Number(raw) - 1) * 24 : 0;
      const params = ['country', 'province', 'locality', 'category'].map(key => (filters.get(key) ?? '').trim().slice(0, 100));
      return sql.unsafe<Page[]>(`SELECT ${projection},
        (SELECT sum(e.total)::text FROM ad507.rank_rent_daily_events e
          WHERE e.page_id=p.id AND e.kind='VISIT'
            AND e.day >= (now() AT TIME ZONE 'UTC')::date - 29) AS visits_last_30_days
        FROM ad507.rank_rent_pages p ${join}
        WHERE p.editorial_state = 'PUBLISHED' AND a.id IS NULL
          AND ($1 = '' OR p.country = $1) AND ($2 = '' OR lower(p.province) = lower($2))
          AND ($3 = '' OR lower(p.locality) = lower($3)) AND ($4 = '' OR lower(p.category) = lower($4))
          AND ($5 = '' OR strpos(lower(concat_ws(' ', p.title, p.description, p.locality, p.category)), lower($5)) > 0)
        ORDER BY p.title, p.id LIMIT 25 OFFSET $6`, [...params, search, offset]);
    },
    async sitemap() {
      return sql<{ route: string }[]>`SELECT route FROM ad507.rank_rent_pages
        WHERE editorial_state = 'PUBLISHED' ORDER BY route`;
    },
    async dashboard() {
      const [counts] = await sql.unsafe(`SELECT count(*)::int AS total,
        count(*) FILTER (WHERE editorial_state = 'DRAFT')::int AS drafts,
        count(*) FILTER (WHERE editorial_state = 'PUBLISHED')::int AS published,
        count(*) FILTER (WHERE editorial_state = 'PUBLISHED' AND (${state}) = 'AVAILABLE')::int AS available,
        count(*) FILTER (WHERE (${state}) = 'RESERVED')::int AS reserved,
        count(*) FILTER (WHERE (${state}) = 'RENTED')::int AS rented,
        count(*) FILTER (WHERE (${state}) = 'EXPIRED')::int AS expired,
        (SELECT count(*)::int FROM ad507.rank_rent_requests WHERE resolved_at IS NULL) AS requests,
        (SELECT sum(total) FROM ad507.rank_rent_daily_events WHERE kind = 'VISIT') AS visits,
        (SELECT sum(total) FROM ad507.rank_rent_daily_events WHERE kind IN ('WHATSAPP','PHONE','DIRECTIONS','INQUIRY')) AS contacts
        FROM ad507.rank_rent_pages p ${join}`);
      return counts;
    },
    async adminPages(pageNumber: number, view = 'inventario') {
      const filter = view === 'publicaciones' ? "WHERE p.editorial_state IN ('REVIEW','APPROVED','PUBLISHED')" :
        view === 'alquileres' ? 'WHERE a.id IS NOT NULL' :
        view === 'marketplace' ? "WHERE p.editorial_state = 'PUBLISHED' AND a.id IS NULL" : '';
      return sql.unsafe<Page[]>(`SELECT ${projection} FROM ad507.rank_rent_pages p ${join}
        ${filter} ORDER BY p.updated_at DESC, p.id LIMIT 51 OFFSET $1`, [(pageNumber - 1) * 50]);
    },
    async apply(id: string, actor: string, input: unknown, publicationAllowed: boolean) {
      const data = object(input);
      const action = data.action;
      return sql.begin(async tx => {
        const page = await lock(tx, id);
        if (data.revision !== page.revision) throw new RankRentError('La página cambió. Recarga e intenta nuevamente.', 409);
        const [assignment] = await tx`SELECT *, expires_at > now() AS active FROM ad507.rank_rent_assignments
          WHERE page_id = ${id} AND closed_at IS NULL`;
        let assignmentId: string | null = assignment?.id ?? null;
        if (action === 'edit' || action === 'update-publication') {
          const updating = action === 'update-publication';
          if (page.editorial_state !== (updating ? 'PUBLISHED' : 'DRAFT')) {
            throw new RankRentError('El estado editorial cambió. Recarga la página.', 409);
          }
          const next = draft(data.page);
          if (next.route !== page.route || next.territoryKey !== page.territory_key) {
            throw new RankRentError('La ruta y el territorio se conservan.');
          }
          if (updating) await validatePublication(tx, id, next.content, publicationAllowed);
          await tx`UPDATE ad507.rank_rent_pages SET title=${next.title}, description=${next.description},
            content=${tx.json(next.content)} WHERE id=${id}`;
        } else if (typeof action === 'string' && Object.hasOwn(editorialTransitions, action)) {
          const [from, to] = editorialTransitions[action as keyof typeof editorialTransitions];
          if (page.editorial_state !== from) throw new RankRentError('Transición editorial inválida.', 409);
          if (action === 'review' && !page.content.sections.length) throw new RankRentError('Añade contenido editorial antes de enviar a revisión.');
          if (action === 'publish') await validatePublication(tx, id, page.content, publicationAllowed);
          await tx`UPDATE ad507.rank_rent_pages SET editorial_state=${to} WHERE id=${id}`;
        } else if (action === 'verify-business-seo') {
          if (!assignment?.active || assignment.kind !== 'RENTED') {
            throw new RankRentError('Se requiere un alquiler activo.', 409);
          }
          const details = business(assignment.business);
          const facts = businessSeoFacts(page.category, details);
          if (!facts.name || !facts.location) throw new RankRentError('Confirma el nombre y una ubicación pública.', 409);
          const review = businessSeoFingerprint(page.category, details);
          if (review !== data.seoReview) throw new RankRentError('Los datos comerciales cambiaron. Revísalos nuevamente.', 409);
          if (review === assignment.business.seoReview) return;
          await tx`UPDATE ad507.rank_rent_assignments SET business=jsonb_set(business,'{seoReview}',to_jsonb(${review}::text))
            WHERE id=${assignment.id}`;
        } else if (action === 'archive') {
          if (assignment?.active || page.editorial_state === 'PUBLISHED' || page.editorial_state === 'ARCHIVED') {
            throw new RankRentError('Despublica o libera la asignación antes de archivar.', 409);
          }
          await tx`UPDATE ad507.rank_rent_pages SET editorial_state='ARCHIVED' WHERE id=${id}`;
        } else if (action === 'price') {
          const next = price(data, page.country);
          await tx`UPDATE ad507.rank_rent_pages SET monthly_cents=${next.cents}, currency=${next.currency} WHERE id=${id}`;
        } else if (action === 'release') {
          if (!assignment) throw new RankRentError('No hay una asignación abierta.', 409);
          await tx`UPDATE ad507.rank_rent_assignments SET closed_at=now() WHERE id=${assignment.id}`;
        } else if (action === 'reserve' || action === 'rent' || action === 'renew') {
          if (!publicationAllowed || page.editorial_state !== 'PUBLISHED') throw new RankRentError('La página debe estar publicada.', 409);
          const client = action === 'renew' ? assignment?.client_id : uuid(data.client_id);
          const reserved = action === 'reserve';
          const renewal = action === 'renew';
          const promotion = action === 'rent' && assignment?.active && assignment.kind === 'RESERVED' && assignment.client_id === client;
          if (renewal ? !assignment?.active || assignment.kind !== 'RENTED' : assignment && !promotion) {
            throw new RankRentError('La página tiene una asignación abierta. Libérala antes de reasignar.', 409);
          }
          const monthsPrice = renewal ? assignment.monthly_cents : page.monthly_cents;
          const currency = renewal ? assignment.currency : page.currency;
          if (!reserved && !monthsPrice) throw new RankRentError('Configura el precio mensual antes de asignar.');
          const [user] = await tx`SELECT id FROM ad507.users WHERE id=${client} AND status='ACTIVE'`;
          if (!user) throw new RankRentError('El cliente debe tener una cuenta activa.');
          const details = renewal
            ? { ...business(assignment.business), uploads: assignment.business.uploads ?? [], seoReview: assignment.business.seoReview ?? null, designDraft: assignment.business.designDraft ?? null, designPrevious: assignment.business.designPrevious ?? null }
            : business(data.business ?? {});
          if (!reserved && !details.name) throw new RankRentError('Indica el nombre comercial.');
          const hours = duration(data.hours ?? (reserved ? 72 : 720), reserved ? 720 : 8760);
          if (assignment) await tx`UPDATE ad507.rank_rent_assignments SET closed_at=now() WHERE id=${assignment.id}`;
          const [term] = await tx`INSERT INTO ad507.rank_rent_assignments
            (page_id, client_id, kind, expires_at, monthly_cents, currency, business)
            VALUES (${id}, ${client}, ${reserved ? 'RESERVED' : 'RENTED'},
              COALESCE(${renewal ? assignment.expires_at : null}::timestamptz, now()) + ${hours} * interval '1 hour',
              ${monthsPrice}, ${currency}, ${tx.json(details)}) RETURNING id`;
          assignmentId = term.id;
          await tx`UPDATE ad507.rank_rent_requests SET resolved_at=now()
            WHERE page_id=${id} AND resolved_at IS NULL`;
        } else if (action === 'resolve-request') {
          const client = uuid(data.client_id);
          await tx`UPDATE ad507.rank_rent_requests SET resolved_at=now()
            WHERE page_id=${id} AND client_id=${client} AND resolved_at IS NULL`;
        } else {
          throw new RankRentError('Acción inválida.');
        }
        await tx`UPDATE ad507.rank_rent_pages SET revision=revision+1, updated_at=now() WHERE id=${id}`;
        await audit(tx, id, actor, String(action).toUpperCase(), assignmentId);
      });
    },
    async request(id: string, actor: string, intent: 'information' | 'rental' = 'rental') {
      return sql.begin(async tx => {
        const page = await lock(tx, id);
        const [assignment] = await tx`SELECT id FROM ad507.rank_rent_assignments WHERE page_id=${id} AND closed_at IS NULL`;
        if (page.editorial_state !== 'PUBLISHED' || assignment) throw new RankRentError('La página no está disponible.', 409);
        const action = intent === 'information' ? 'REQUEST_INFORMATION' : 'REQUEST_RENTAL';
        const [open] = await tx`SELECT created_at::text AS created_at FROM ad507.rank_rent_requests
          WHERE page_id=${id} AND client_id=${actor} AND resolved_at IS NULL`;
        if (open) {
          const [prior] = await tx`SELECT action FROM ad507.rank_rent_audit
            WHERE page_id=${id} AND actor_id=${actor} AND recorded_at>=${open.created_at}
              AND action IN ('REQUEST_INFORMATION','REQUEST_RENTAL') ORDER BY id DESC LIMIT 1`;
          // A pending rental already covers an information request.
          if (intent === 'information' || prior?.action !== 'REQUEST_INFORMATION') return;
        } else {
          await tx`INSERT INTO ad507.rank_rent_requests (page_id, client_id) VALUES (${id}, ${actor})`;
        }
        await audit(tx, id, actor, action);
        await record(tx, id, intent === 'information' ? 'INQUIRY' : 'RENTAL_REQUEST');
      });
    },
    async clientPages(client: string) {
      return sql`SELECT p.id, p.route, p.title, p.editorial_state, a.kind, a.expires_at, a.business,
        (SELECT jsonb_object_agg(e.kind, e.total) FROM ad507.rank_rent_assignment_events e WHERE e.assignment_id=a.id) AS metrics
        FROM ad507.rank_rent_assignments a JOIN ad507.rank_rent_pages p ON p.id=a.page_id
        WHERE a.client_id=${client} AND a.closed_at IS NULL AND a.expires_at > now() ORDER BY p.title LIMIT 100`;
    },
    async clientPage(id: string, actor: string) {
      const [page] = await sql.unsafe<(Page & { assignment: string })[]>(`
        SELECT ${projection}, a.id AS assignment FROM ad507.rank_rent_pages p ${join}
        WHERE p.id=$1 AND a.client_id=$2 AND a.kind='RENTED' AND a.expires_at>now()`, [id, actor]);
      if (!page) throw new RankRentError('No hay un alquiler activo para esta página.', 404);
      return page;
    },
    async editBusiness(id: string, actor: string, value: unknown, assignment: string | null = null) {
      const details = business(value);
      if (!details.name) throw new RankRentError('Indica el nombre comercial.');
      return sql.begin(async tx => {
        await lock(tx, id);
        const rows = await tx`UPDATE ad507.rank_rent_assignments SET business=(${tx.json(details)}::jsonb - 'model' - 'palette') ||
          jsonb_build_object('uploads', COALESCE(business->'uploads', '[]'::jsonb), 'seoReview', business->'seoReview',
            'model', business->'model', 'palette', business->'palette', 'designDraft', business->'designDraft', 'designPrevious', business->'designPrevious')
          WHERE page_id=${id} AND client_id=${actor} AND closed_at IS NULL AND expires_at > now()
            AND kind='RENTED' AND (${assignment}::uuid IS NULL OR id=${assignment}) RETURNING id`;
        if (!rows.length) throw new RankRentError('No hay un alquiler activo para esta página.', 404);
        await audit(tx, id, actor, 'UPDATE_BUSINESS', rows[0].id);
      });
    },
    async changeDesign(id: string, actor: string, assignment: string, action: 'draft-design' | 'publish-design' | 'restore-design' | 'rollback-design', design: Design) {
      return sql.begin(async tx => {
        const page = await lock(tx, id);
        const [row] = await tx`SELECT business FROM ad507.rank_rent_assignments WHERE id=${assignment}
          AND page_id=${id} AND client_id=${actor} AND kind='RENTED' AND closed_at IS NULL AND expires_at>now()`;
        if (!row) throw new RankRentError('No hay un alquiler activo para esta página.', 404);
        const next = { ...row.business };
        if (action === 'draft-design') next.designDraft = design;
        else {
          delete next.designDraft;
          const active = { model: model(next.model ?? page.content.model), palette: palette(next.palette ?? page.content.palette) };
          const selected = action === 'rollback-design' ? next.designPrevious : action === 'publish-design' ? design : null;
          if (action === 'rollback-design' && !selected) throw new RankRentError('No hay un diseño anterior.', 409);
          if (selected && (selected.model !== active.model || selected.palette !== active.palette)) {
            next.designPrevious = active;
            Object.assign(next, selected);
          }
        }
        if (JSON.stringify(next) === JSON.stringify(row.business)) return;
        await tx`UPDATE ad507.rank_rent_assignments SET business=${tx.json(next)} WHERE id=${assignment}`;
        await audit(tx, id, actor, action.toUpperCase(), assignment);
      });
    },
    async reserveMedia(id: string, actor: string, assignment: string, hash: string) {
      return sql.begin(async tx => {
        await lock(tx, id);
        const [row] = await tx`SELECT business FROM ad507.rank_rent_assignments WHERE id=${assignment}
          AND page_id=${id} AND client_id=${actor} AND kind='RENTED' AND closed_at IS NULL AND expires_at>now()`;
        if (!row) throw new RankRentError('No hay un alquiler activo para esta página.', 404);
        const uploads: string[] = row.business.uploads ?? [];
        if (uploads.includes(hash)) return;
        if (uploads.length >= 100) throw new RankRentError('Se alcanzó el límite de archivos de este alquiler.', 409);
        await tx`UPDATE ad507.rank_rent_assignments SET business=jsonb_set(business,'{uploads}',${tx.json([...uploads, hash])})
          WHERE id=${assignment}`;
      });
    },
    async mediaAssignment(id: string, owner: string, hash: string) {
      const [row] = await sql`SELECT p.editorial_state, a.business FROM ad507.rank_rent_assignments a
        JOIN ad507.rank_rent_pages p ON p.id=a.page_id
        WHERE a.page_id=${id} AND a.client_id=${owner} AND a.kind='RENTED' AND a.closed_at IS NULL AND a.expires_at>now()
          AND a.business->'uploads' ? ${hash}`;
      return row;
    },
    async track(id: string, kind: Event) {
      await sql.begin(async tx => {
        const [page] = await tx`SELECT id FROM ad507.rank_rent_pages WHERE id=${id} AND editorial_state='PUBLISHED' FOR SHARE`;
        if (!page) return;
        await record(tx, id, kind);
        await tx`INSERT INTO ad507.rank_rent_assignment_events (assignment_id, kind)
          SELECT id, ${kind} FROM ad507.rank_rent_assignments WHERE page_id=${id}
            AND kind='RENTED' AND closed_at IS NULL AND expires_at > now()
          ON CONFLICT (assignment_id, kind) DO UPDATE SET total=rank_rent_assignment_events.total+1`;
      });
    },
  };
}
