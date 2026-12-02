#!/bin/sh
set -u
umask 077

interval=${BACKUP_INTERVAL_SECONDS:-3456000}
retry=${BACKUP_RETRY_SECONDS:-3600}
poll=${BACKUP_POLL_SECONDS:-15}
case "$interval:$retry:$poll" in
  *[!0-9:]*|0:*|*:0:*|*:0|'':*|*::*) echo 'Backup intervals must be positive integers.' >&2; exit 1 ;;
esac
export PGCONNECT_TIMEOUT=5

sql() { psql -X -q -t -A -v ON_ERROR_STOP=1 -c "$1"; }
next_scheduled=0

process_restore() {
  # Older deployed databases can keep backing up before the restore migration.
  restore_ready=$(sql "SELECT to_regclass('public.restore_jobs') IS NOT NULL") || return 1
  [ "$restore_ready" = 't' ] || return 0
  sql "UPDATE restore_jobs SET status='failed', completed_at=NOW(), error_message='Worker stopped before completing the restore; the new database may be incomplete.' WHERE status='running' AND started_at < NOW() - INTERVAL '24 hours'" >/dev/null || return 1
  restore_job=$(sql "UPDATE restore_jobs SET status='running', started_at=NOW() WHERE id = (SELECT id FROM restore_jobs WHERE status='pending' ORDER BY requested_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id") || return 1
  [ -n "$restore_job" ] || return 0
  if ! printf '%s' "$restore_job" | grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'; then
    echo 'Invalid restore job ID.' >&2; return 1
  fi
  archive_name=$(sql "SELECT archive_name FROM restore_jobs WHERE id='$restore_job' AND status='running'") || return 1
  recorded_target=$(sql "SELECT target_database FROM restore_jobs WHERE id='$restore_job' AND status='running'") || return 1
  target="restore_$(printf '%s' "$restore_job" | tr -d '-')"
  archive="/backups/$archive_name"
  if ! printf '%s' "$archive_name" | grep -Eq '^cloud-notes-[A-Za-z0-9-]+\.dump$' ||
     [ "$recorded_target" != "$target" ] || [ ! -f "$archive" ] || [ -L "$archive" ] ||
     ! pg_restore --list "$archive" >/dev/null 2>&1; then
    sql "UPDATE restore_jobs SET status='failed', completed_at=NOW(), error_message='Archive is unavailable or invalid.' WHERE id='$restore_job' AND status='running'" >/dev/null || true
    echo 'Restore failed: archive unavailable or invalid.' >&2
    return 0
  fi
  echo "Starting restore into new database: $target"
  if createdb --maintenance-db="$PGDATABASE" --template=template0 "$target" &&
     pg_restore --exit-on-error --no-owner --no-privileges --dbname="$target" "$archive" >/dev/null 2>&1; then
    sql "UPDATE restore_jobs SET status='completed', completed_at=NOW() WHERE id='$restore_job' AND status='running'" >/dev/null || echo 'Could not record restore completion.' >&2
    echo "Restore completed in new database: $target"
  else
    sql "UPDATE restore_jobs SET status='failed', completed_at=NOW(), error_message='Restore failed; the new database may be incomplete.' WHERE id='$restore_job' AND status='running'" >/dev/null || true
    echo "Restore failed; the new database may be incomplete: $target" >&2
  fi
}

process_cleanup() {
  cleanup_ready=$(sql "SELECT to_regclass('public.backup_cleanup_jobs') IS NOT NULL") || return 1
  [ "$cleanup_ready" = 't' ] || return 0
  sql "UPDATE backup_cleanup_jobs SET status='failed', completed_at=NOW(), error_message='Worker stopped; check whether the archive still exists.' WHERE status='running' AND started_at < NOW() - INTERVAL '24 hours'" >/dev/null || return 1
  cleanup_job=$(sql "UPDATE backup_cleanup_jobs SET status='running', started_at=NOW() WHERE id = (SELECT id FROM backup_cleanup_jobs WHERE status='pending' ORDER BY requested_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id") || return 1
  [ -n "$cleanup_job" ] || return 0
  if ! printf '%s' "$cleanup_job" | grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'; then echo 'Invalid cleanup job ID.' >&2; return 1; fi
  cleanup_name=$(sql "SELECT archive_name FROM backup_cleanup_jobs WHERE id='$cleanup_job' AND status='running'") || return 1
  cleanup_file="/backups/$cleanup_name"
  if printf '%s' "$cleanup_name" | grep -Eq '^cloud-notes-[A-Za-z0-9-]+\.dump$' &&
     [ -f "$cleanup_file" ] && [ ! -L "$cleanup_file" ] && rm -- "$cleanup_file"; then
    sql "UPDATE backup_cleanup_jobs SET status='completed', completed_at=NOW() WHERE id='$cleanup_job' AND status='running'" >/dev/null || echo 'Could not record backup deletion.' >&2
    echo "Backup archive deleted: $cleanup_name"
  else
    sql "UPDATE backup_cleanup_jobs SET status='failed', completed_at=NOW(), error_message='Archive unavailable or could not be deleted.' WHERE id='$cleanup_job' AND status='running'" >/dev/null || true
    echo 'Backup deletion failed.' >&2
  fi
}

while :; do
  now=$(date +%s)
  if [ "$now" -ge "$next_scheduled" ]; then
    if sql "INSERT INTO backup_jobs (id, source, status) VALUES (gen_random_uuid(), 'scheduled', 'pending') ON CONFLICT DO NOTHING" >/dev/null; then
      next_scheduled=$((now + interval))
    else
      echo 'Could not schedule backup; retrying.' >&2
      next_scheduled=$((now + poll))
    fi
  fi
  process_restore || { sleep "$poll"; continue; }
  process_cleanup || { sleep "$poll"; continue; }
  # A crashed worker's job becomes retryable after a conservative 24-hour lease.
  sql "UPDATE backup_jobs SET status='failed', completed_at=NOW(), error_message='Worker stopped before completing the backup.' WHERE status='running' AND started_at < NOW() - INTERVAL '24 hours'" >/dev/null || { sleep "$poll"; continue; }
  job=$(sql "UPDATE backup_jobs SET status='running', started_at=NOW() WHERE id = (SELECT id FROM backup_jobs WHERE status='pending' ORDER BY requested_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id") || { sleep "$poll"; continue; }
  if [ -z "$job" ]; then sleep "$poll"; continue; fi
  case "$job" in *[!0-9a-f-]*|'') echo 'Invalid job ID.' >&2; sleep "$poll"; continue ;; esac

  temporary=$(mktemp /backups/.cloud-notes-XXXXXX) || {
    echo 'Could not create backup file.' >&2
    sql "UPDATE backup_jobs SET status='failed', completed_at=NOW(), error_message='Could not create backup file.' WHERE id='$job' AND status='running'" >/dev/null || true
    next_scheduled=$((now + retry)); sleep "$poll"; continue
  }
  suffix=${temporary##*-}
  filename="cloud-notes-$(date -u +%Y%m%dT%H%M%SZ)-${suffix}.dump"
  destination="/backups/$filename"
  echo "Starting database backup at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if pg_dump --format=custom --no-owner --no-privileges --file="$temporary" &&
     pg_restore --list "$temporary" >/dev/null &&
     mv -n "$temporary" "$destination" && [ ! -e "$temporary" ]; then
    echo "Backup completed: $destination"
    sql "UPDATE backup_jobs SET status='completed', completed_at=NOW(), file_name='$filename' WHERE id='$job' AND status='running'" >/dev/null || echo 'Could not record completed backup.' >&2
  else
    echo "Backup failed; retrying in $retry seconds." >&2
    rm -f -- "$temporary"
    sql "UPDATE backup_jobs SET status='failed', completed_at=NOW(), error_message='Backup could not be completed.' WHERE id='$job' AND status='running'" >/dev/null || true
    next_scheduled=$((now + retry))
  fi
  sleep "$poll"
done
