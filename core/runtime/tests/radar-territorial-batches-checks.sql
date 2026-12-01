DO $test$
DECLARE
 admin constant uuid:='00000000-0000-4000-8000-000000000001';
 client constant uuid:='00000000-0000-4000-8000-000000000002';
 sources text[];
 batch uuid;
 result jsonb;
 round integer;
BEGIN
 WITH requests AS (
  INSERT INTO radar.territorial_search_reservations(request_id,candidate_source_id)
  SELECT gen_random_uuid(),'batch-'||i FROM generate_series(1,201) i
  RETURNING request_id,candidate_source_id
 )
 INSERT INTO radar.territorial_review(source_id,request_id,name,latitude,longitude,confidence,evidence_url,activity_status)
 SELECT candidate_source_id,request_id,'Isolated '||candidate_source_id,8.1,-80.98,.95,
  'https://example.com/store','official_listing_candidate' FROM requests;
 SELECT array_agg('batch-'||i) INTO sources FROM generate_series(1,200) i;
 BEGIN
  PERFORM radar.authorize_territorial_batch(sources,client,200);
  RAISE EXCEPTION 'client authorized';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF radar.discard_territorial_review('batch-201',admin,'Incorrect candidate')<>'discarded'
 OR radar.approve_territorial_review('batch-201',admin)<>'discarded' THEN
  RAISE EXCEPTION 'discard protection failed';
 END IF;
 batch:=radar.authorize_territorial_batch(sources,admin,200);
 IF EXISTS(SELECT 1 FROM radar.territorial_review WHERE source_id LIKE 'batch-%' AND published_at IS NOT NULL) THEN
  RAISE EXCEPTION 'authorization published';
 END IF;
 result:=radar.process_territorial_batch(batch,20);
 IF result->>'status'<>'daily_limit' THEN RAISE EXCEPTION 'pilot cap not enforced: %',result; END IF;
 UPDATE radar.territorial_publication_policy SET daily_limit=200;
 IF radar.correct_territorial_coordinates('batch-200',admin,8.11,-80.98)<>'corrected' THEN
  RAISE EXCEPTION 'coordinate correction failed';
 END IF;
 FOR round IN 1..11 LOOP
  result:=radar.process_territorial_batch(batch,20);
 END LOOP;
 IF result#>>'{counts,published}'<>'190' OR result#>>'{counts,changed}'<>'1'
 OR result#>>'{counts,approved}'<>'9' THEN
  RAISE EXCEPTION 'unexpected first day result: %',result;
 END IF;
 UPDATE radar.territorial_review SET published_at=published_at-interval '1 day' WHERE published_at IS NOT NULL;
 result:=radar.process_territorial_batch(batch,20);
 IF result#>>'{counts,published}'<>'199' OR result#>>'{counts,changed}'<>'1'
 OR result#>>'{counts,approved}' IS NOT NULL THEN
  RAISE EXCEPTION 'resume failed: %',result;
 END IF;
 IF result IS DISTINCT FROM radar.process_territorial_batch(batch,20) THEN RAISE EXCEPTION 'replay changed result'; END IF;
 IF (SELECT count(*) FROM ad507.audit_log WHERE action='RADAR_TERRITORIAL_BATCH_AUTHORIZED')<>1
 OR (SELECT count(*) FROM ad507.audit_log WHERE action='RADAR_TERRITORIAL_DISCARDED')<>1
 OR (SELECT count(*) FROM radar.establishments)<>209 THEN RAISE EXCEPTION 'audit or deduplication failed'; END IF;
END
$test$;
