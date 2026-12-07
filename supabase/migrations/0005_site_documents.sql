-- 0005_site_documents.sql
-- Metadata-only index for OneDrive site documents synced via Power Automate.
-- Actual binary files remain on company OneDrive; Supabase stores lightweight text/links only.

CREATE TABLE IF NOT EXISTS wms.site_doc_folders (
  site_code text PRIMARY KEY,
  folder_name text DEFAULT '',
  onedrive_url text DEFAULT '',
  note text DEFAULT '',
  updated_by text DEFAULT '',
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wms.site_documents (
  id text PRIMARY KEY,
  site_code text NOT NULL,
  folder_path text DEFAULT '',
  file_name text NOT NULL,
  is_folder integer DEFAULT 0,
  file_ext text DEFAULT '',
  file_size bigint DEFAULT 0,
  onedrive_url text DEFAULT '',
  source text DEFAULT 'power_automate',
  modified_by text DEFAULT '',
  modified_at text DEFAULT '',
  synced_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_site_docs_site_path ON wms.site_documents(site_code, folder_path);
CREATE INDEX IF NOT EXISTS idx_site_docs_site_name ON wms.site_documents(site_code, file_name);
