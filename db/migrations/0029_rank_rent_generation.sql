BEGIN;

CREATE TABLE IF NOT EXISTS ad507.rank_rent_generations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES ad507.users(id),
  category text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rank_rent_generations_recent_idx ON ad507.rank_rent_generations(created_at DESC);

CREATE TABLE IF NOT EXISTS ad507.rank_rent_generation_items (
  batch_id uuid NOT NULL REFERENCES ad507.rank_rent_generations(id),
  position integer NOT NULL CHECK (position BETWEEN 1 AND 24),
  input jsonb NOT NULL CHECK (jsonb_typeof(input) = 'object'),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CREATED','DUPLICATE','FAILED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  page_id uuid REFERENCES ad507.rank_rent_pages(id),
  message text,
  PRIMARY KEY (batch_id, position)
);
REVOKE ALL ON ad507.rank_rent_generations, ad507.rank_rent_generation_items FROM PUBLIC;

COMMIT;
