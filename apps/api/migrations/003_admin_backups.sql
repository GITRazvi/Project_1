ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE backup_jobs (
  id UUID PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('manual', 'scheduled')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  file_name TEXT,
  error_message TEXT
);

CREATE UNIQUE INDEX backup_jobs_one_active ON backup_jobs ((true))
  WHERE status IN ('pending', 'running');
