DO $test$
DECLARE a uuid:='00000000-0000-4000-8000-000000000001'; u uuid:='00000000-0000-4000-8000-000000000002'; r uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); i integer; s text;
BEGIN
 IF radar.stage_territorial_review('fixture',r,'Test cafe',8.1,-80.98,.95,'https://example.com/store',NULL,'official_listing_candidate')<>'reservation_required' THEN RAISE EXCEPTION 'missing reservation accepted'; END IF;
 INSERT INTO radar.territorial_search_reservations(request_id,candidate_source_id) VALUES(r,'fixture'),(d,'duplicate');
 IF radar.stage_territorial_review('fixture',r,'Test cafe',8.1,-80.98,.95,'https://example.com/store',NULL,'official_listing_candidate')<>'review_required' THEN RAISE EXCEPTION 'stage failed'; END IF;
 IF radar.stage_territorial_review('fixture',r,'Test cafe',8.1,-80.98,.95,'https://example.com/store',NULL,'official_listing_candidate')<>'already_staged' THEN RAISE EXCEPTION 'replay accepted'; END IF;
 IF EXISTS(SELECT 1 FROM radar.establishments) THEN RAISE EXCEPTION 'staging published'; END IF;
 IF radar.approve_territorial_review('fixture',u)<>'forbidden' THEN RAISE EXCEPTION 'nonadmin approved'; END IF;
 IF radar.approve_territorial_review('fixture',a)<>'published' THEN RAISE EXCEPTION 'approval failed'; END IF;
 IF radar.approve_territorial_review('fixture',a)<>'already_published' THEN RAISE EXCEPTION 'duplicate publish'; END IF;
 IF (SELECT count(*) FROM radar.establishments WHERE published AND account_ref IS NULL AND category='shop')<>1 OR (SELECT count(*) FROM ad507.audit_log WHERE actor_user_id=a AND action='RADAR_TERRITORIAL_PUBLISHED')<>1 OR EXISTS(SELECT 1 FROM radar.activity_reports) THEN RAISE EXCEPTION 'bad publication or audit'; END IF;
 PERFORM radar.stage_territorial_review('duplicate',d,' TEST CAFE ',8.1001,-80.9801,.95,'https://example.com/store',NULL,'official_listing_candidate');
 IF radar.approve_territorial_review('duplicate',a)<>'duplicate' THEN RAISE EXCEPTION 'nearby duplicate accepted'; END IF;
 FOR i IN 2..11 LOOP
  s:='fixture-'||i;r:=gen_random_uuid();
  INSERT INTO radar.territorial_search_reservations(request_id,candidate_source_id) VALUES(r,s);
  PERFORM radar.stage_territorial_review(s,r,'Test '||i,8.1,-80.98,.95,'https://example.com/store',NULL,'official_listing_candidate');
  IF radar.approve_territorial_review(s,a)<>(CASE WHEN i<=10 THEN 'published' ELSE 'daily_limit' END) THEN RAISE EXCEPTION 'daily cap failed %',i; END IF;
 END LOOP;
 IF (SELECT count(*) FROM radar.establishments)<>10 OR (SELECT count(*) FROM ad507.audit_log)<>10 THEN RAISE EXCEPTION 'unexpected final counts'; END IF;
END $test$;
