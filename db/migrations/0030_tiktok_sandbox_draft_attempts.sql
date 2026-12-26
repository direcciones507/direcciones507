-- Private operational state for the one-draft TikTok Sandbox demonstration.
BEGIN;
CREATE TABLE ad507.tiktok_sandbox_draft_attempts (
    owner_id uuid PRIMARY KEY REFERENCES ad507.users(id) ON DELETE CASCADE,
    phase text NOT NULL CHECK (phase IN (
        'initializing', 'initialization_uncertain', 'initialized', 'upload_not_started',
        'uploading', 'upload_uncertain', 'awaiting_delivery', 'delivered', 'failed'
    )),
    publish_id text CHECK (length(publish_id) BETWEEN 1 AND 256),
    error_code text CHECK (error_code ~ '^[a-z][a-z0-9_]{0,79}$'),
    http_status integer CHECK (http_status BETWEEN 100 AND 599),
    updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON ad507.tiktok_sandbox_draft_attempts FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ad507_core_login') THEN
        GRANT SELECT, INSERT ON ad507.tiktok_sandbox_draft_attempts TO ad507_core_login;
        GRANT UPDATE(phase, publish_id, error_code, http_status, updated_at)
            ON ad507.tiktok_sandbox_draft_attempts TO ad507_core_login;
    END IF;
END;
$$;
COMMIT;
