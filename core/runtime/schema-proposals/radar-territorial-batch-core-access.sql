-- Apply after radar-territorial-batches.sql. Search requests keep their
-- existing staging credential and never enter the authorized worker route.
BEGIN;
GRANT SELECT, INSERT ON radar.territorial_publication_batches,radar.territorial_publication_items TO ad507_core_login;
GRANT UPDATE (status,attempts,processed_at) ON radar.territorial_publication_items TO ad507_core_login;
GRANT UPDATE (discarded_at,latitude,longitude) ON radar.territorial_review TO ad507_core_login;
GRANT EXECUTE ON FUNCTION
 radar.territorial_review_snapshot(radar.territorial_review),
 radar.discard_territorial_review(text,uuid,text),
 radar.correct_territorial_coordinates(text,uuid,double precision,double precision),
 radar.authorize_territorial_batch(text[],uuid,integer),
 radar.process_territorial_batch(uuid,integer)
TO ad507_core_login;
COMMIT;
