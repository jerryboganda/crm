#!/bin/sh
# Lets GitHub deploy to this server. Run it once, as the account that runs up.sh. It makes a key that can start
# from-github.sh and nothing else, and shows what to paste on GitHub. The private half is not kept here.
# Running it again replaces the key.
set -eu
cd "$(dirname "$0")"
umask 077
stop() { echo "$* Nothing was changed." >&2; exit 1; }
[ -f env/compose.env ] || stop 'Run this in the folder of the installation, where env/ is.'
[ -f from-github.sh ] || stop 'Copy from-github.sh into this folder first.'
for tool in git docker flock ssh-keygen; do
  command -v "$tool" >/dev/null || stop "The server has no $tool."
done
docker info >/dev/null 2>&1 || stop 'This account cannot use Docker. Use the account that runs up.sh.'
folder=$(pwd)
case "$folder" in *[!A-Za-z0-9/._-]*) stop 'The name of this folder has characters that a key cannot hold.' ;; esac
host=
for kind in ed25519 ecdsa rsa; do
  [ -n "$host" ] || [ ! -r "/etc/ssh/ssh_host_${kind}_key.pub" ] || host=$(cut -d' ' -f1,2 "/etc/ssh/ssh_host_${kind}_key.pub")
done
[ -n "$host" ] || stop 'The key that proves this server to others was not found in /etc/ssh.'

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
name=github-deploys-crm
ssh-keygen -q -t ed25519 -N '' -C "$name" -f "$work/key"
keys=$HOME/.ssh/authorized_keys
mkdir -p "$HOME/.ssh"
[ -e "$keys" ] || : > "$keys"
cp -p "$keys" "$keys.before-github"
# It leaves every other key as it was. No match at all is a 1, and anything above is a real failure.
grep -v " $name\$" "$keys.before-github" > "$work/keys" || [ $? -eq 1 ] || stop 'The list of keys could not be read.'
printf 'restrict,command="%s/from-github.sh" %s\n' "$folder" "$(cat "$work/key.pub")" >> "$work/keys"
cat "$work/keys" > "$keys"
chmod 755 from-github.sh

cat <<END

GitHub can now start a deployment here, and nothing else. On GitHub, open the repository, then
Settings > Secrets and variables > Actions, and add these four with "New repository secret":

CRM_DEPLOY_HOST
  the address you connect to this server with

CRM_DEPLOY_USER
$(id -un)

CRM_DEPLOY_HOST_KEY
$host

CRM_DEPLOY_KEY (every line, with the first and the last)
$(cat "$work/key")

The last one is a password. Paste it on GitHub only, then clear this screen.
END
