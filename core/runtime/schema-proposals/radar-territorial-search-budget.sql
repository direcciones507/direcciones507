-- Proposal only. Not in migration ledger. Do not apply to production without review.
-- One reservation = one basic Tavily request, reserved before dispatch.
-- Retries must use fresh reservations; a repeated request ID never authorizes a new call.
BEGIN;
CREATE TABLE IF NOT EXISTS radar.territorial_search_reservations (
 request_id uuid PRIMARY KEY,
 reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 candidate_source_id text NOT NULL CHECK(length(candidate_source_id) BETWEEN 1 AND 100)
);
CREATE INDEX IF NOT EXISTS radar_territorial_search_reservation_date ON radar.territorial_search_reservations(reserved_at);
CREATE OR REPLACE FUNCTION radar.reserve_territorial_basic_search(p_request_id uuid,p_source_id text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE local_day date; month_start timestamptz; day_start timestamptz; daily_cap integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('radar:territorial:search-budget',0));
 IF EXISTS(SELECT 1 FROM radar.territorial_search_reservations WHERE request_id=p_request_id) THEN RETURN 'already_reserved'; END IF;
 local_day:=(clock_timestamp() AT TIME ZONE 'America/Panama')::date;
 IF local_day<date '2026-12-01' THEN RETURN 'not_started'; END IF;
 month_start:=date_trunc('month',local_day::timestamp) AT TIME ZONE 'America/Panama';
 day_start:=local_day::timestamp AT TIME ZONE 'America/Panama';
 daily_cap:=CASE local_day WHEN date '2026-12-01' THEN 30 WHEN date '2026-12-02' THEN 50 WHEN date '2026-12-03' THEN 75 ELSE 100 END;
 IF (SELECT count(*) FROM radar.territorial_search_reservations WHERE reserved_at>=month_start)>=700 THEN RETURN 'monthly_limit'; END IF;
 IF (SELECT count(*) FROM radar.territorial_search_reservations WHERE reserved_at>=day_start)>=daily_cap THEN RETURN 'daily_limit'; END IF;
 INSERT INTO radar.territorial_search_reservations(request_id,candidate_source_id) VALUES(p_request_id,p_source_id);
 RETURN 'reserved';
END;
$$;
REVOKE ALL ON TABLE radar.territorial_search_reservations FROM PUBLIC;
REVOKE ALL ON FUNCTION radar.reserve_territorial_basic_search(uuid,text) FROM PUBLIC;
COMMIT;
-- No grants to runtime until separately reviewed. This cap protects 300 of a nominal 1000 free credits
-- if no other usage occurs. It is not a provider balance check nor a $10 monetary cap.
