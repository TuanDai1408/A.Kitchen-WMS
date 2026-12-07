-- 0006_site_doc_outbox.sql
-- Temporary outbox queue for WebApp -> OneDrive 2-way sync (mkdir & file upload).
-- file_base64 is cleared to NULL immediately after the Windows OneDrive agent acknowledges sync.

CREATE TABLE IF NOT EXISTS wms.site_doc_outbox (
  id text PRIMARY KEY,
  action text NOT NULL,
  site_code text NOT NULL,
  folder_path text DEFAULT '',
  file_name text NOT NULL,
  file_ext text DEFAULT '',
  file_size bigint DEFAULT 0,
  file_base64 text,
  status text DEFAULT 'PENDING',
  error_msg text DEFAULT '',
  created_by text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  synced_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_site_doc_outbox_status ON wms.site_doc_outbox(status, created_at);
