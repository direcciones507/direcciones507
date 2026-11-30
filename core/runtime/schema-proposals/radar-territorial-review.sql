-- Proposal only; apply after budget proposal, 0013 and privilege review.
BEGIN;
CREATE TABLE radar.territorial_review (
 source_id text PRIMARY KEY CHECK(source_id ~ '^[A-Za-z0-9_-]{1,100}$'),
 request_id uuid UNIQUE NOT NULL REFERENCES radar.territorial_search_reservations(request_id),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160),
 latitude double precision NOT NULL CHECK(latitude BETWEEN 8.07 AND 8.14),
 longitude double precision NOT NULL CHECK(longitude BETWEEN -81.02 AND -80.92),
 confidence double precision NOT NULL CHECK(confidence BETWEEN 0.7 AND 1),
 evidence_url text NOT NULL CHECK(length(evidence_url) BETWEEN 12 AND 2048 AND evidence_url LIKE 'https://%'),
 evidence_date date,
 activity_status text NOT NULL CHECK(activity_status IN ('active_candidate','official_listing_candidate')),
 staged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 establishment_id uuid UNIQUE REFERENCES radar.establishments(id) ON DELETE RESTRICT,
 published_at timestamptz,
 reviewed_by uuid REFERENCES ad507.users(id) ON DELETE SET NULL,
 CHECK((activity_status='active_candidate' AND evidence_date IS NOT NULL) OR (activity_status='official_listing_candidate' AND evidence_date IS NULL)),
 CHECK((establishment_id IS NULL)=(published_at IS NULL))
);
CREATE INDEX ON radar.territorial_review(published_at);
CREATE FUNCTION radar.stage_territorial_review(p_source text,p_request uuid,p_name text,p_lat double precision,p_lon double precision,p_conf double precision,p_url text,p_date date,p_status text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,radar,ad507 AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM radar.territorial_search_reservations WHERE request_id=p_request AND candidate_source_id=p_source AND reserved_at>=clock_timestamp()-interval '24 hours') THEN RETURN 'reservation_required'; END IF;
 IF p_status='active_candidate' AND (p_date IS NULL OR p_date<current_date-180 OR p_date>current_date) THEN RETURN 'stale_evidence'; END IF;
 INSERT INTO radar.territorial_review(source_id,request_id,name,latitude,longitude,confidence,evidence_url,evidence_date,activity_status)
 VALUES(p_source,p_request,trim(p_name),p_lat,p_lon,p_conf,p_url,p_date,p_status) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN 'already_staged'; END IF;
 RETURN 'review_required';
END;
$$;
-- Explicit human approval only; do not grant a machine credential approval access.
-- Unclaimed imported pins have no account_ref, private profile, owner or activity report.
-- Existing user registration trigger is unmodified. Pilot has its own cap of 10 per Panama day.
CREATE FUNCTION radar.approve_territorial_review(p_source text,p_admin uuid)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,radar,ad507 AS $$
DECLARE c radar.territorial_review%ROWTYPE; new_id uuid; day_start timestamptz;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM ad507.users u JOIN ad507.user_roles r ON r.user_id=u.id WHERE u.id=p_admin AND u.status='ACTIVE' AND r.role='ADMIN') THEN RETURN 'forbidden'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('radar:territorial:publication',0));
 SELECT * INTO c FROM radar.territorial_review WHERE source_id=p_source FOR UPDATE;
 IF NOT FOUND THEN RETURN 'not_found'; END IF;
 IF c.establishment_id IS NOT NULL THEN RETURN 'already_published'; END IF;
 IF c.staged_at<clock_timestamp()-interval '7 days' OR (c.evidence_date IS NOT NULL AND c.evidence_date<current_date-180) THEN RETURN 'stale_evidence'; END IF;
 day_start:=date_trunc('day',clock_timestamp() AT TIME ZONE 'America/Panama') AT TIME ZONE 'America/Panama';
 IF (SELECT count(*) FROM radar.territorial_review WHERE published_at>=day_start)>=10 THEN RETURN 'daily_limit'; END IF;
 IF EXISTS(SELECT 1 FROM radar.establishments e WHERE country='PA' AND lower(trim(e.name))=lower(trim(c.name)) AND abs(e.latitude-c.latitude)<=0.0005 AND abs(e.longitude-c.longitude)<=0.0005) THEN RETURN 'duplicate'; END IF;
 INSERT INTO radar.establishments(account_ref,name,category,country,latitude,longitude,published)
 VALUES(NULL,c.name,'shop','PA',c.latitude,c.longitude,true) ON CONFLICT DO NOTHING RETURNING id INTO new_id;
 IF new_id IS NULL THEN RETURN 'duplicate'; END IF;
 UPDATE radar.territorial_review SET establishment_id=new_id,published_at=clock_timestamp(),reviewed_by=p_admin WHERE source_id=p_source;
 INSERT INTO ad507.audit_log(actor_user_id,actor_type,action,entity_type,entity_id,after_json)
 VALUES(p_admin,'ADMIN','RADAR_TERRITORIAL_PUBLISHED','radar_establishment',new_id::text,jsonb_build_object('source','Overture Maps','sourceId',c.source_id,'evidenceReviewed',true));
 RETURN 'published';
END;
$$;
REVOKE ALL ON radar.territorial_review FROM PUBLIC;
REVOKE ALL ON FUNCTION radar.stage_territorial_review(text,uuid,text,double precision,double precision,double precision,text,date,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION radar.approve_territorial_review(text,uuid) FROM PUBLIC;
COMMIT;
