#!/bin/sh
# Writes the settings of one installation with fresh random secrets. It never prints them and never overwrites them.
# Usage: ./make-env.sh staging
#        ./make-env.sh production https://crm.example.com https://chat.example.com operator@example.com <proxy network>
set -eu
cd "$(dirname "$0")"
kind=${1:-}
case "$kind" in
  staging) app=https://crm.example.test:8443; chat=https://chat.example.test:8443; operator=operator@example.test; edge=conversation-sales-edge ;;
  production) app=${2:?public app address}; chat=${3:?public chat address}; operator=${4:?operator email}
    edge=${5:?docker network of the reverse proxy} ;;
  *) echo "Usage: $0 staging | $0 production <app address> <chat address> <operator email> <proxy network>" >&2; exit 2 ;;
esac
[ ! -e env ] || { echo "env/ exists already. Nothing was changed." >&2; exit 1; }
umask 077
mkdir env
random() { openssl rand -hex "${1:-24}"; }
owner=$(random); runtime=$(random); identity=$(random); chatdb=$(random); redis=$(random)
key=$(random 12); secret=$(random); ownkey=$(random 12); ownsecret=$(random)
# The pair that signs notifications to phones. In this format the private half stands at byte 8 and the public half last.
openssl ecparam -name prime256v1 -genkey -noout -outform DER > env/phones.der
half() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
phonepublic=$(tail -c 65 env/phones.der | half); phoneprivate=$(tail -c +8 env/phones.der | head -c 32 | half)
rm env/phones.der

printf 'CRM_VERSION=\nCRM_EDGE_NETWORK=%s\n' "$edge" > env/compose.env
cat > env/db.env <<EOF
POSTGRES_USER=crm_owner
POSTGRES_DB=crm
POSTGRES_PASSWORD=$owner
EOF
cat > env/owner.env <<EOF
CRM_MIGRATION_DATABASE_URL=postgresql://crm_owner:$owner@db:5432/crm
CRM_S3_OWNER_KEY=$ownkey
CRM_S3_OWNER_SECRET=$ownsecret
EOF
cat > env/app.env <<EOF
APP_ORIGIN=$app
AUTH_SECRET=$(random 32)
CRM_DATABASE_URL=postgresql://crm_runtime:$runtime@db:5432/crm
CRM_AUTH_DATABASE_URL=postgresql://crm_identity:$identity@db:5432/crm
CRM_CREDENTIAL_KEYS=1:$(openssl rand -base64 32)
CRM_S3_ENDPOINT=http://files:8333
CRM_S3_BUCKET=crm-files
CRM_S3_ACCESS_KEY=$key
CRM_S3_SECRET_KEY=$secret
CRM_TRUSTED_PROXIES=172.16.0.0/12,192.168.0.0/16
CRM_CHATWOOT_URL=http://chat:3000
CRM_CHATWOOT_PUBLIC_URL=$chat
CRM_CHATWOOT_PLATFORM_TOKEN=pending
CRM_CONTACT_EMAIL=$operator
CRM_META_WORKSPACE_ID=
CRM_META_APP_ID=
CRM_META_CONFIG_ID=
CRM_META_PAGES_CONFIG_ID=
CRM_META_APP_SECRET=
CRM_VAPID_PUBLIC_KEY=$phonepublic
CRM_VAPID_PRIVATE_KEY=$phoneprivate
EOF
cat > env/keeper.env <<EOF
CRM_CHAT_DATABASE_URL=postgresql://postgres:$chatdb@chat-db:5432/chatwoot
CRM_CHAT_FILES=/chat-files
CRM_OPERATOR_EMAIL=$operator
CRM_BACKUP_PASSWORD=$(random 32)
CRM_BACKUP_SALT=$(random 32)
CRM_BACKUP_REMOTE=/backups
EOF
cat > env/files.json <<EOF
{ "identities": [
  { "name": "app", "credentials": [{ "accessKey": "$key", "secretKey": "$secret" }],
    "actions": ["Read:crm-files", "Write:crm-files", "List:crm-files"] },
  { "name": "owner", "credentials": [{ "accessKey": "$ownkey", "secretKey": "$ownsecret" }], "actions": ["Admin"] }
] }
EOF
printf 'POSTGRES_DB=chatwoot\nPOSTGRES_PASSWORD=%s\n' "$chatdb" > env/chat-db.env
printf 'REDIS_PASSWORD=%s\n' "$redis" > env/chat-redis.env
cat > env/chat.env <<EOF
RAILS_ENV=production
NODE_ENV=production
INSTALLATION_ENV=docker
RAILS_LOG_TO_STDOUT=true
SECRET_KEY_BASE=$(random 64)
FRONTEND_URL=$chat
POSTGRES_HOST=chat-db
POSTGRES_USERNAME=postgres
POSTGRES_DATABASE=chatwoot
POSTGRES_PASSWORD=$chatdb
REDIS_URL=redis://chat-redis:6379
REDIS_PASSWORD=$redis
ACTIVE_STORAGE_SERVICE=local
ENABLE_ACCOUNT_SIGNUP=false
DISABLE_TELEMETRY=true
WEB_CONCURRENCY=1
RAILS_MAX_THREADS=5
SIDEKIQ_CONCURRENCY=5
MALLOC_ARENA_MAX=2
WHATSAPP_APP_ID=
WHATSAPP_CONFIGURATION_ID=
WHATSAPP_APP_SECRET=
FB_APP_ID=
FB_APP_SECRET=
EOF

if [ "$kind" = staging ]; then
  cat >> env/app.env <<EOF
CRM_ENVIRONMENT=staging
CRM_SIGNUP=open
CRM_SMTP_URL=smtp://mail:1025
CRM_MAIL_FROM=Sales workspace <service@example.test>
EOF
  mkdir env/rehearsal
  chmod 755 env/rehearsal
  (
  cd env/rehearsal
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 90 -subj '/CN=Rehearsal' \
    -keyout ca.key -out ca.crt 2>/dev/null
  issue() {
    openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj "/CN=$1" -keyout "$1.key" -out "$1.csr" 2>/dev/null
    printf 'subjectAltName=%s\n' "$2" > "$1.ext"
    openssl x509 -req -in "$1.csr" -CA ca.crt -CAkey ca.key -CAcreateserial -days 90 -extfile "$1.ext" -out "$1.crt" 2>/dev/null
    rm "$1.csr" "$1.ext"
  }
  issue mail DNS:mail
  issue door DNS:crm.example.test,DNS:chat.example.test,DNS:mail.example.test
  rm ca.key ca.srl
  chmod 644 ./*
  )
else
  cat >> env/app.env <<EOF
CRM_SMTP_URL=
CRM_MAIL_FROM=
EOF
  echo 'Fill in the backup place in env/keeper.env. A mail account in env/app.env is optional: without one, people join by link.'
fi
# Folder defaults on some servers override umask, so the modes are set by name.
chmod 600 env/*.env env/files.json
# The file store's own user in its image.
chown 1000:1000 env/files.json
chmod 700 env
echo 'Wrote env/. Copy CRM_CREDENTIAL_KEYS, CRM_BACKUP_PASSWORD and CRM_BACKUP_SALT into your password manager now.'
