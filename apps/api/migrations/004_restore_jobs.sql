CREATE TABLE restore_jobs (
  id UUID PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  archive_name TEXT NOT NULL,
  target_database TEXT NOT NULL UNIQUE,
  error_message TEXT
);

CREATE UNIQUE INDEX restore_jobs_one_active ON restore_jobs ((true))
  WHERE status IN ('pending', 'running');
