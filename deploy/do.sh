#!/bin/sh
# Any docker compose command for one installation, at the version that runs now.
# Usage: ./do.sh staging|production ps | logs worker | exec keeper node scripts/keeper.mjs list
set -eu
cd "$(dirname "$0")"
kind=${1:?staging or production}; shift
case "$kind" in
  production) set -- -p conversation-sales -f compose.yml "$@" ;;
  # Its own project name keeps the rehearsal's volumes apart from real ones.
  staging) set -- -p conversation-sales-staging -f compose.yml -f compose.staging.yml "$@" ;;
  *) echo 'Say staging or production.' >&2; exit 2 ;;
esac
exec docker compose --env-file env/compose.env "$@"
