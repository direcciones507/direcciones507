BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
ALTER TABLE ad507.temporary_events ADD COLUMN IF NOT EXISTS palette text
 CHECK (palette IN ('ROSA_ELITE','BLACK_PRESTIGE','OLIVO_NATURAL','AZUL_IMPERIAL'));
COMMIT;
