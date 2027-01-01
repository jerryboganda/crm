#!/bin/sh
# All that GitHub's key may start on this server: "check", which changes nothing, or "deploy <commit>".
# allow-github.sh makes that key. What this prints stands in GitHub's public log, so it never prints a setting, an
# address or what Docker says. That goes to from-github.log, beside this file.
set -euf
cd "$(dirname "$0")"
umask 077
repository=${CRM_REPOSITORY:-https://github.com/jerryboganda/crm.git}
log=from-github.log
stop() { echo "Stopped: $*"; exit 1; }
# Without blobs the history is small, and comparing files needs only their names and sums.
history() { GIT_NO_LAZY_FETCH=1 git --git-dir=github.git "$@" 2>>"$log"; }
sum() { history rev-parse --quiet --verify "$1:deploy/$2" || echo none; }

# The words come from outside, so they are only ever compared, never run.
set -- ${SSH_ORIGINAL_COMMAND:-"$@"}
what=${1:-}; commit=${2:-}
case "$what" in
  check) ;;
  deploy)
    case "$commit" in '' | *[!0-9a-f]*) stop 'That is not a commit.' ;; esac
    [ ${#commit} -eq 40 ] || stop 'Give the full 40-character commit.'
    # Held until up.sh ends, even when the line to GitHub breaks.
    exec 9>.from-github.lock
    flock -w 2400 9 || stop 'Another deployment still runs on the server.'
    ;;
  *) stop 'Only check and deploy are known here.' ;;
esac
[ -f env/compose.env ] || stop 'There is no installation in this folder yet.'
running=$(sed -n 's/^CRM_VERSION=//p' env/compose.env)
[ -n "$running" ] || stop 'No version runs here yet. Bring the first one up by hand.'

[ -d github.git ] || git clone --quiet --bare --filter=blob:none --single-branch --branch main "$repository" github.git 2>>"$log" ||
  stop 'The server could not read the repository.'
history fetch --quiet "$repository" +main:main || stop 'The server could not read the repository.'
history merge-base --is-ancestor "$running" main ||
  stop 'The version that runs now is not on main. Bring a version of main up by hand once.'
if [ "$what" = check ]; then
  commit=$(history rev-parse main)
# GitHub also hands out commits of strangers' copies under this address, so only what is on main counts.
elif ! history merge-base --is-ancestor "$commit" main; then
  stop 'That commit is not on main.'
elif [ "$commit" != "$running" ] && history merge-base --is-ancestor "$commit" "$running"; then
  echo "A newer version already runs: $running. Nothing was changed."
  exit 0
fi

# The server's own files decide what may run on it, so a push never replaces them. A person does.
changed=
for file in compose.yml up.sh do.sh pitr.sh from-github.sh; do
  new=$(sum "$commit" "$file")
  [ "$new" = "$(sum "$running" "$file")" ] || [ "$new" = "$(git hash-object "$file")" ] || changed="$changed $file"
done
migrations=$(history diff --name-only --diff-filter=A "$running" "$commit" -- migrations | sed 's|.*/||; s|\.sql$||' | tr '\n' ' ')

echo "Running now: $running"
echo "To deploy:   $commit"
echo "New database migrations: ${migrations:-none}"
[ -z "$changed" ] ||
  echo "Files of the server to copy first:$changed (docs/OPERATIONS.md, Deploying by itself)"
if [ "$what" = check ]; then
  docker info >/dev/null 2>>"$log" || stop 'This login cannot use Docker.'
  echo 'The connection works. Nothing was changed.'
  exit 0
fi
[ -z "$changed" ] || stop 'This version needs the files named above. Nothing was changed.'

echo "Started at $(date -u '+%Y-%m-%d %H:%M:%S') UTC. To undo it, the databases can go back to that minute for three days."
printf '\n== %s %s\n' "$(date -u '+%Y-%m-%d %H:%M:%S')" "$commit" >>"$log"
# Stopping halfway could leave the app down, so this goes on when the line to GitHub breaks.
nohup ./up.sh production "$commit" >>"$log" 2>&1 </dev/null &
if ! wait $!; then
  [ "$(sed -n 's/^CRM_VERSION=//p' env/compose.env)" = "$commit" ] ||
    stop "The new version could not be built, so $running still runs. Look at the end of $log on the server."
  stop "The new version did not come up, and the app may be down. Look at the end of $log on the server now."
fi
answer=$(./do.sh production exec -T app node -e \
  "fetch('http://127.0.0.1:3000/api/health').then((r) => r.json()).then((r) => console.log(r.revision))" </dev/null 2>>"$log") || answer=
[ "$answer" = "$commit" ] || stop "The app does not name the new version. Look at $log on the server."

# Every release leaves three images. The running one, the one before and one more stay.
for name in conversation-sales conversation-sales-keeper conversation-sales-ai-cli; do
  docker image ls --format '{{.Repository}}:{{.Tag}}' "$name" | grep -vE ":($commit|$running|<none>)\$" | tail -n +2 |
    xargs -r docker image rm >>"$log" 2>&1 || true
done
echo "Live: $commit"
