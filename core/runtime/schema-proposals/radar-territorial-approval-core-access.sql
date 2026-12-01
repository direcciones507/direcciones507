-- Apply to the CORE login only, after the territorial review schema.
BEGIN;
GRANT EXECUTE ON FUNCTION radar.approve_territorial_review(text,uuid) TO ad507_core_login;
GRANT UPDATE (establishment_id,published_at,reviewed_by)
 ON radar.territorial_review TO ad507_core_login;
COMMIT;
