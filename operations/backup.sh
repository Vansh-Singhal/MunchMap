#!/bin/sh
# Writes one backup, or one every BACKUP_EVERY_HOURS hours, and removes those older than BACKUP_KEEP_DAYS days.
set -eu

while :; do
  file="/backups/munchmap-$(date -u +%Y%m%dT%H%M%SZ).archive.gz"
  mongodump --quiet --gzip --archive="$file.part" \
    --uri "mongodb://backup:$BACKUP_DB_PASSWORD@mongo-db:27017/?authSource=admin"
  mv "$file.part" "$file"
  find /backups -name "munchmap-*" -mtime "+$BACKUP_KEEP_DAYS" -delete
  echo "Backup written: $(basename "$file")"
  [ -n "$BACKUP_EVERY_HOURS" ] || exit 0
  sleep "$((BACKUP_EVERY_HOURS * 3600))"
done
