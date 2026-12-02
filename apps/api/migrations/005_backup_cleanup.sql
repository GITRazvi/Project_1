CREATE TABLE backup_cleanup_jobs (
  id UUID PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  archive_name TEXT NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  error_message TEXT
);

CREATE UNIQUE INDEX backup_cleanup_jobs_one_active ON backup_cleanup_jobs ((true))
  WHERE status IN ('pending', 'running');
