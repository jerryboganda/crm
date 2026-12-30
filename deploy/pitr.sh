#!/bin/sh
# Point-in-time recovery for one database. The database writes its change log into $CRM_WAL/log at least every
# minute. This script keeps the base copies that the log is replayed onto, and replays it up to a chosen moment.
# It protects against mistakes and bad releases. It does not survive the loss of the server: the nightly backup to
# an outside place does that.
# Usage: pitr.sh run | base | list | restore <time|latest> <empty folder>
#        pitr.sh replace <time|latest> <database folder>   (only while the database is stopped)
set -eu
wal=${CRM_WAL:-/wal}
keep=${CRM_WAL_KEEP:-3}
hours=${CRM_WAL_BASE_HOURS:-24}

# A new volume belongs to root, and the database writes into it as postgres.
if [ "$(id -u)" = 0 ]; then
  mkdir -p "$wal/log" "$wal/base"
  chown postgres:postgres "$wal" "$wal/log" "$wal/base"
  chmod 700 "$wal" "$wal/log" "$wal/base"
  exec gosu postgres sh "$0" "$@"
fi

newest() { ls -1 "$wal/base" 2>/dev/null | grep -v partial | sort | tail -n 1; }

base() {
  mkdir -p "$wal/log" "$wal/base"
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  rm -rf "$wal/base"/*.partial
  mkdir "$wal/base/$stamp.partial"
  # Every log file written after this mark belongs to this copy or a later one.
  : >"$wal/base/$stamp.partial/start"
  pg_basebackup -U "${POSTGRES_USER:-postgres}" -D "$wal/base/$stamp.partial/data" -Ft -z -X fetch -c fast
  date -u +%Y-%m-%dT%H:%M:%SZ >"$wal/base/$stamp.partial/finished"
  mv "$wal/base/$stamp.partial" "$wal/base/$stamp"
  echo "Base copy $stamp written."
  prune
}

prune() {
  ls -1 "$wal/base" | grep -v partial | sort -r | tail -n +$((keep + 1)) | while read -r old; do
    rm -rf "${wal:?}/base/$old"
  done
  oldest=$(ls -1 "$wal/base" | grep -v partial | sort | head -n 1)
  # Log older than the oldest copy can no longer be replayed. Timeline history files are tiny and always kept.
  [ -z "$oldest" ] || find "$wal/log" -type f -name '*.gz' ! -name '*.history.gz' \
    ! -newer "$wal/base/$oldest/start" -delete
}

# The newest copy that was finished before the wanted moment, so that the log can be replayed forward to it.
pick() {
  if [ "$1" = latest ]; then newest; return; fi
  wanted=$(date -u -d "$1" +%Y-%m-%dT%H:%M:%SZ)
  for name in $(ls -1 "$wal/base" | grep -v partial | sort -r); do
    if [ "$(printf '%s\n%s\n' "$(cat "$wal/base/$name/finished")" "$wanted" | sort | head -n 1)" != "$wanted" ]; then
      echo "$name"
      return
    fi
  done
}

# While the database runs, what it has not written out yet is sent out first, or the last minute could not be reached.
flush() {
  last=$(psql -U "${POSTGRES_USER:-postgres}" -d postgres -qAt -c 'select pg_walfile_name(pg_switch_wal())' 2>/dev/null) ||
    return 0
  for _ in $(seq 1 30); do
    [ ! -f "$wal/log/$last.gz" ] || return 0
    sleep 1
  done
}

unpack() {
  target=$1 into=$2 alone=$3 live=${4:-}
  name=$(pick "$target")
  [ -n "$name" ] || { echo "No base copy from before $target." >&2; exit 1; }
  mkdir -p "$into"
  [ -z "$(ls -A "$into")" ] || { echo "$into is not empty." >&2; exit 1; }
  chmod 700 "$into"
  tar -xzf "$wal/base/$name/data/base.tar.gz" -C "$into"
  {
    # With the database stopped, its newest log is still in the folder that was moved aside, so nothing is lost.
    if [ -n "$live" ]; then
      echo "restore_command = 'gzip -dc \"$wal/log/%f.gz\" > \"%p\" || cp \"$live/%f\" \"%p\"'"
    else
      echo "restore_command = 'gzip -dc \"$wal/log/%f.gz\" > \"%p\"'"
    fi
    echo "recovery_target_action = 'promote'"
    [ "$target" = latest ] || echo "recovery_target_time = '$(date -u -d "$target" '+%Y-%m-%d %H:%M:%S+00')'"
    # A copy opened beside the live database must never write into the live log.
    [ "$alone" = no ] || echo "archive_mode = 'off'"
  } >>"$into/postgresql.auto.conf"
  : >"$into/recovery.signal"
  echo "Unpacked base copy $name into $into."
}

case "${1:-}" in
  run)
    while :; do
      last=$(newest)
      if [ -z "$last" ] || [ -z "$(find "$wal/base/$last/start" -mmin -$((hours * 60)))" ]; then
        base || echo 'The base copy failed. Trying again in five minutes.' >&2
      fi
      sleep 300
    done
    ;;
  base) base ;;
  list)
    for name in $(ls -1 "$wal/base" | grep -v partial | sort); do echo "$name finished $(cat "$wal/base/$name/finished")"; done
    ;;
  restore)
    flush
    unpack "${2:?time or latest}" "${3:?empty folder}" yes
    ;;
  replace)
    data=${3:?database folder}
    [ ! -e "$data/postmaster.pid" ] || { echo 'Stop the database first.' >&2; exit 1; }
    [ -n "$(pick "${2:?time or latest}")" ] || { echo "No base copy from before $2." >&2; exit 1; }
    # The files that were live are moved aside, never deleted. The folder stays, because it can be a volume.
    aside="$wal/before-$(date -u +%Y%m%dT%H%M%SZ)"
    mkdir "$aside"
    chmod 700 "$aside"
    find "$data" -mindepth 1 -maxdepth 1 -exec mv -t "$aside" {} +
    unpack "$2" "$data" no "$aside/pg_wal"
    echo "The files that were live are in $aside. Start the database, check it, then delete that folder."
    ;;
  *) echo "Usage: $0 run | base | list | restore <time|latest> <folder> | replace <time|latest> <folder>" >&2; exit 2 ;;
esac
