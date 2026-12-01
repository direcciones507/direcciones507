-- Apply after radar-territorial-review.sql. Keep the pilot cap until a new
-- operating limit has been reviewed. Search credentials only retain staging.
BEGIN;
ALTER TABLE radar.territorial_review
 ADD COLUMN discarded_at timestamptz,
 ADD CONSTRAINT territorial_review_discard_unpublished
 CHECK (discarded_at IS NULL OR establishment_id IS NULL);

CREATE TABLE radar.territorial_publication_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 daily_limit integer NOT NULL CHECK (daily_limit BETWEEN 1 AND 200)
);
INSERT INTO radar.territorial_publication_policy(daily_limit) VALUES (10);
REVOKE ALL ON radar.territorial_publication_policy FROM PUBLIC;
DO $access$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ad507_core_login') THEN
  GRANT SELECT (singleton,daily_limit) ON radar.territorial_publication_policy TO ad507_core_login;
 END IF;
END;
$access$;

CREATE OR REPLACE FUNCTION radar.approve_territorial_review(p_source text,p_admin uuid)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,radar,ad507 AS $$
DECLARE c radar.territorial_review%ROWTYPE; new_id uuid; day_start timestamptz; daily_cap integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM ad507.users u JOIN ad507.user_roles r ON r.user_id=u.id WHERE u.id=p_admin AND u.status='ACTIVE' AND r.role='ADMIN') THEN RETURN 'forbidden'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('radar:territorial:publication',0));
 SELECT * INTO c FROM radar.territorial_review WHERE source_id=p_source FOR UPDATE;
 IF NOT FOUND THEN RETURN 'not_found'; END IF;
 IF c.discarded_at IS NOT NULL THEN RETURN 'discarded'; END IF;
 IF c.establishment_id IS NOT NULL THEN RETURN 'already_published'; END IF;
 IF c.staged_at<clock_timestamp()-interval '7 days' OR (c.evidence_date IS NOT NULL AND c.evidence_date<current_date-180) THEN RETURN 'stale_evidence'; END IF;
 day_start:=date_trunc('day',clock_timestamp() AT TIME ZONE 'America/Panama') AT TIME ZONE 'America/Panama';
 SELECT daily_limit INTO STRICT daily_cap FROM radar.territorial_publication_policy WHERE singleton;
 IF (SELECT count(*) FROM radar.territorial_review WHERE published_at>=day_start)>=daily_cap THEN RETURN 'daily_limit'; END IF;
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
CREATE FUNCTION radar.discard_territorial_review(p_source text,p_admin uuid,p_reason text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,radar,ad507 AS $$
DECLARE candidate radar.territorial_review%ROWTYPE;
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM ad507.users u JOIN ad507.user_roles r ON r.user_id=u.id
  WHERE u.id=p_admin AND u.status='ACTIVE' AND r.role='ADMIN'
 ) THEN RETURN 'forbidden'; END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 1 AND 500 THEN RETURN 'invalid_reason'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('radar:territorial:publication',0));
 SELECT * INTO candidate FROM radar.territorial_review WHERE source_id=p_source FOR UPDATE;
 IF NOT FOUND THEN RETURN 'not_found'; END IF;
 IF candidate.establishment_id IS NOT NULL THEN RETURN 'already_published'; END IF;
 IF candidate.discarded_at IS NOT NULL THEN RETURN 'already_discarded'; END IF;
 UPDATE radar.territorial_review SET discarded_at=clock_timestamp(),reviewed_by=p_admin WHERE source_id=p_source;
 INSERT INTO ad507.audit_log(actor_user_id,actor_type,action,entity_type,entity_id,after_json)
 VALUES(p_admin,'ADMIN','RADAR_TERRITORIAL_DISCARDED','radar_territorial_review',p_source,
        jsonb_build_object('sourceId',p_source,'reason',trim(p_reason)));
 RETURN 'discarded';
END;
$$;

REVOKE ALL ON FUNCTION radar.discard_territorial_review(text,uuid,text) FROM PUBLIC;
COMMIT;
