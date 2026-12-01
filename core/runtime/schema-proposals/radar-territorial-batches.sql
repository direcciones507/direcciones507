-- Apply after radar-territorial-publication-policy.sql. The batch worker
-- accepts a batch ID only. It cannot create or alter an authorization.
BEGIN;
CREATE TABLE radar.territorial_publication_batches (
 id uuid PRIMARY KEY,
 authorized_by uuid NOT NULL REFERENCES ad507.users(id),
 authorized_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 requested_size integer NOT NULL CHECK (requested_size IN (10,50,100,200))
);

CREATE TABLE radar.territorial_publication_items (
 batch_id uuid NOT NULL REFERENCES radar.territorial_publication_batches(id),
 source_id text NOT NULL REFERENCES radar.territorial_review(source_id),
 approved_snapshot jsonb NOT NULL,
 status text NOT NULL DEFAULT 'approved' CHECK (status IN
  ('approved','published','duplicate','discarded','stale_evidence','changed','error')),
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts>=0),
 processed_at timestamptz,
 PRIMARY KEY (batch_id,source_id)
);

REVOKE ALL ON radar.territorial_publication_batches,radar.territorial_publication_items FROM PUBLIC;
CREATE UNIQUE INDEX territorial_publication_one_active_batch_per_candidate
 ON radar.territorial_publication_items(source_id) WHERE status IN ('approved','error');

CREATE FUNCTION radar.territorial_review_snapshot(c radar.territorial_review)
RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('name',c.name,'latitude',c.latitude,'longitude',c.longitude,
  'evidenceUrl',c.evidence_url,'evidenceDate',c.evidence_date,'activityStatus',c.activity_status)
$$;

CREATE FUNCTION radar.authorize_territorial_batch(p_sources text[],p_admin uuid,p_size integer)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,radar,ad507 AS $$
DECLARE batch uuid:=gen_random_uuid();
BEGIN
 IF NOT EXISTS(SELECT 1 FROM ad507.users u JOIN ad507.user_roles r ON r.user_id=u.id
  WHERE u.id=p_admin AND u.status='ACTIVE' AND r.role='ADMIN') THEN
  RAISE EXCEPTION 'ADMIN required' USING ERRCODE='42501';
 END IF;
 IF p_size IS NULL OR p_size NOT IN (10,50,100,200) OR coalesce(cardinality(p_sources),0) NOT BETWEEN 1 AND p_size
  OR (SELECT count(DISTINCT source) FROM unnest(p_sources) AS ids(source))<>cardinality(p_sources) THEN
  RAISE EXCEPTION 'Invalid batch' USING ERRCODE='22023';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('radar:territorial:publication',0));
 IF (SELECT count(*) FROM radar.territorial_review WHERE source_id=ANY(p_sources)
  AND establishment_id IS NULL AND discarded_at IS NULL)<>cardinality(p_sources) THEN
  RAISE EXCEPTION 'Candidate cannot be authorized' USING ERRCODE='22023';
 END IF;
 INSERT INTO radar.territorial_publication_batches(id,authorized_by,requested_size) VALUES(batch,p_admin,p_size);
 INSERT INTO radar.territorial_publication_items(batch_id,source_id,approved_snapshot)
 SELECT batch,source_id,radar.territorial_review_snapshot(c)
 FROM radar.territorial_review c WHERE source_id=ANY(p_sources);
 INSERT INTO ad507.audit_log(actor_user_id,actor_type,action,entity_type,entity_id,after_json)
 VALUES(p_admin,'ADMIN','RADAR_TERRITORIAL_BATCH_AUTHORIZED','radar_territorial_batch',batch::text,
  jsonb_build_object('sourceIds',p_sources,'requestedSize',p_size));
 RETURN batch;
END;
$$;

CREATE FUNCTION radar.process_territorial_batch(p_batch uuid,p_block integer DEFAULT 10)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,radar,ad507 AS $$
DECLARE
 batch radar.territorial_publication_batches%ROWTYPE;
 item radar.territorial_publication_items%ROWTYPE;
 candidate radar.territorial_review%ROWTYPE;
 outcome text;
BEGIN
 IF p_block IS NULL OR p_block NOT BETWEEN 1 AND 20 THEN
  RAISE EXCEPTION 'Invalid block size' USING ERRCODE='22023';
 END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended('radar:territorial:publication',0)) THEN
  RETURN jsonb_build_object('status','busy');
 END IF;
 SELECT * INTO batch FROM radar.territorial_publication_batches WHERE id=p_batch;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF NOT EXISTS(SELECT 1 FROM ad507.users u JOIN ad507.user_roles r ON r.user_id=u.id
  WHERE u.id=batch.authorized_by AND u.status='ACTIVE' AND r.role='ADMIN') THEN
  RETURN jsonb_build_object('status','authorization_revoked');
 END IF;
 FOR item IN SELECT * FROM radar.territorial_publication_items WHERE batch_id=p_batch
  AND status IN ('approved','error') ORDER BY attempts,source_id LIMIT p_block
 LOOP
  BEGIN
   SELECT * INTO STRICT candidate FROM radar.territorial_review WHERE source_id=item.source_id FOR UPDATE;
   IF candidate.discarded_at IS NOT NULL THEN outcome:='discarded';
   ELSIF radar.territorial_review_snapshot(candidate)<>item.approved_snapshot THEN outcome:='changed';
   ELSE
    outcome:=radar.approve_territorial_review(item.source_id,batch.authorized_by);
   END IF;
   EXIT WHEN outcome='daily_limit';
   IF outcome='already_published' THEN outcome:='published'; END IF;
   IF outcome NOT IN ('published','duplicate','discarded','stale_evidence','changed') THEN outcome:='error'; END IF;
  EXCEPTION WHEN OTHERS THEN
   outcome:='error';
  END;
  UPDATE radar.territorial_publication_items SET status=outcome,attempts=attempts+1,processed_at=clock_timestamp()
   WHERE batch_id=p_batch AND source_id=item.source_id;
 END LOOP;
 RETURN jsonb_build_object('status',CASE WHEN outcome='daily_limit' THEN 'daily_limit' ELSE 'processed' END,
  'counts',(SELECT jsonb_object_agg(status,total) FROM
   (SELECT status,count(*) AS total FROM radar.territorial_publication_items WHERE batch_id=p_batch GROUP BY status) counts));
END;
$$;

REVOKE ALL ON FUNCTION radar.territorial_review_snapshot(radar.territorial_review) FROM PUBLIC;
REVOKE ALL ON FUNCTION radar.authorize_territorial_batch(text[],uuid,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION radar.process_territorial_batch(uuid,integer) FROM PUBLIC;
COMMIT;
