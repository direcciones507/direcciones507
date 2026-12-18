BEGIN;

CREATE TABLE IF NOT EXISTS ad507.rank_rent_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route text NOT NULL UNIQUE CHECK (route ~ '^(/[a-z0-9]+(-[a-z0-9]+)*){2,4}/$'),
  country text NOT NULL CHECK (country IN ('PA','CO','CR','GT','SV','HN','NI','MX')),
  province text NOT NULL,
  locality text NOT NULL,
  category text NOT NULL,
  territory_key text NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 150),
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 320),
  editorial_state text NOT NULL DEFAULT 'DRAFT' CHECK (editorial_state IN ('DRAFT','REVIEW','APPROVED','PUBLISHED','ARCHIVED')),
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  monthly_cents integer CHECK (monthly_cents > 0),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD','COP','CRC','GTQ','HNL','NIO','MXN')),
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (country, category, territory_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS rank_rent_unique_title_idx ON ad507.rank_rent_pages(lower(title));
CREATE UNIQUE INDEX IF NOT EXISTS rank_rent_unique_description_idx ON ad507.rank_rent_pages(lower(description));
CREATE INDEX IF NOT EXISTS rank_rent_published_idx ON ad507.rank_rent_pages (country, province, locality, category, id)
  WHERE editorial_state = 'PUBLISHED';

CREATE TABLE IF NOT EXISTS ad507.rank_rent_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES ad507.rank_rent_pages(id),
  client_id uuid NOT NULL REFERENCES ad507.users(id),
  kind text NOT NULL CHECK (kind IN ('RESERVED','RENTED')),
  started_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL CHECK (expires_at > started_at),
  closed_at timestamptz,
  monthly_cents integer CHECK (monthly_cents > 0),
  currency text NOT NULL,
  payment_status text NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN ('PENDING','PAID','VOID')),
  business jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(business) = 'object'),
  CHECK (kind <> 'RENTED' OR monthly_cents IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS rank_rent_one_assignment_idx ON ad507.rank_rent_assignments(page_id)
  WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS rank_rent_client_idx ON ad507.rank_rent_assignments(client_id, page_id)
  WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS ad507.rank_rent_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES ad507.rank_rent_pages(id),
  client_id uuid NOT NULL REFERENCES ad507.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS rank_rent_one_pending_request_idx ON ad507.rank_rent_requests(page_id, client_id)
  WHERE resolved_at IS NULL;

CREATE TABLE IF NOT EXISTS ad507.rank_rent_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  page_id uuid NOT NULL REFERENCES ad507.rank_rent_pages(id),
  actor_id uuid NOT NULL REFERENCES ad507.users(id),
  action text NOT NULL,
  assignment_id uuid REFERENCES ad507.rank_rent_assignments(id),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rank_rent_audit_page_idx ON ad507.rank_rent_audit(page_id, id DESC);

CREATE TABLE IF NOT EXISTS ad507.rank_rent_daily_events (
  page_id uuid NOT NULL REFERENCES ad507.rank_rent_pages(id),
  day date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('VISIT','WHATSAPP','PHONE','DIRECTIONS','INQUIRY','RENTAL_REQUEST','VERIFIED_CONVERSION')),
  total bigint NOT NULL DEFAULT 1 CHECK (total > 0),
  PRIMARY KEY (page_id, day, kind)
);
CREATE TABLE IF NOT EXISTS ad507.rank_rent_assignment_events (
  assignment_id uuid NOT NULL REFERENCES ad507.rank_rent_assignments(id),
  kind text NOT NULL CHECK (kind IN ('VISIT','WHATSAPP','PHONE','DIRECTIONS','INQUIRY','VERIFIED_CONVERSION')),
  total bigint NOT NULL DEFAULT 1 CHECK (total > 0),
  PRIMARY KEY (assignment_id, kind)
);
REVOKE ALL ON ad507.rank_rent_pages, ad507.rank_rent_assignments, ad507.rank_rent_requests,
  ad507.rank_rent_audit, ad507.rank_rent_daily_events, ad507.rank_rent_assignment_events FROM PUBLIC;

COMMIT;
