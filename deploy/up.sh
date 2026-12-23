#!/bin/sh
# Builds one commit with a capped builder, so the neighbours keep their processor time, then brings it up.
# Usage: ./up.sh staging|production <commit>
set -eu
cd "$(dirname "$0")"
kind=${1:?staging or production}; commit=${2:?commit}
# Docker's Git source cannot look up a shortened commit.
[ ${#commit} -eq 40 ] || { echo 'Give the full 40-character commit.' >&2; exit 1; }
repository=${CRM_REPOSITORY:-https://github.com/jerryboganda/crm.git}
[ -f env/compose.env ] || { echo 'Run make-env.sh first.' >&2; exit 1; }
if [ "$kind" = staging ]; then
  docker network inspect conversation-sales-edge >/dev/null 2>&1 || docker network create conversation-sales-edge >/dev/null
fi
if ! docker image inspect "conversation-sales-keeper:$commit" >/dev/null 2>&1; then
  docker buildx inspect crm-capped >/dev/null 2>&1 || docker buildx create --name crm-capped --driver docker-container \
    --driver-opt memory=4g,memory-swap=4g,cpu-quota=200000,cpu-period=100000,cpu-shares=64 >/dev/null
  for target in app keeper; do
    name=conversation-sales; [ "$target" = app ] || name=conversation-sales-keeper
    docker buildx build --builder crm-capped --file deploy/Dockerfile --target "$target" --tag "$name:$commit" --load \
      "$repository#$commit"
  done
  # The builder holds its cache in a container that would keep running.
  docker buildx rm crm-capped >/dev/null
fi
sed -i "s/^CRM_VERSION=.*/CRM_VERSION=$commit/" env/compose.env
# On a first installation the keeper waits, or the restart below would cut its first test restore short.
hold=; ! grep -q '^CRM_CHATWOOT_PLATFORM_TOKEN=pending$' env/app.env || hold='--scale keeper=0'
./do.sh "$kind" up -d --wait --wait-timeout 600 --remove-orphans $hold
if grep -q '^CRM_CHATWOOT_PLATFORM_TOKEN=pending$' env/app.env; then
  # Until its first-run page is closed, any visitor could make themselves its administrator.
  token=$(./do.sh "$kind" exec -T chat bundle exec rails runner \
    'Redis::Alfred.delete(Redis::Alfred::CHATWOOT_INSTALLATION_ONBOARDING); puts "token:" + PlatformApp.find_or_create_by!(name: "Conversation Sales").access_token.token' | sed -n 's/^token://p')
  [ -n "$token" ] || { echo 'The message server gave no platform token.' >&2; exit 1; }
  sed -i "s/^CRM_CHATWOOT_PLATFORM_TOKEN=pending$/CRM_CHATWOOT_PLATFORM_TOKEN=$token/" env/app.env
  ./do.sh "$kind" up -d --wait --wait-timeout 300 app worker keeper
fi
./do.sh "$kind" ps --format 'table {{.Service}}\t{{.Status}}'
