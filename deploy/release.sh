#!/bin/sh
# Puts version $1 (an image tag) live in the folder this script lies in, and goes back by itself when it does not work.
#   1. a copy of the database   2. the new image   3. health   4. the smoke test   5. back to the old tag if one of them fails
set -u
cd "$(dirname "$0")" || exit 1
NEW=${1:?which version?}; NAME=$(sed -n 's/^NAME=//p' .env); DB=$(sed -n 's/^DB=//p' .env); PREV=$(sed -n 's/^TAG=//p' .env | tail -n 1)
tag() { install -m 600 /dev/null .env.new; grep -v '^TAG=' .env > .env.new; echo "TAG=$1" >> .env.new; mv .env.new .env; }
well() { [ "$(docker inspect -f '{{.State.Health.Status}}' "$NAME-web" 2>/dev/null)" = healthy ]; }
wait_well() { for _ in $(seq 1 60); do well && return 0; sleep 2; done; return 1; }
back() {
  echo "$1"; docker logs --tail 30 "$NAME-web" 2>&1
  if [ -n "$PREV" ] && [ "$PREV" != "$NEW" ]; then echo "Going back to $PREV"; tag "$PREV"; docker compose up -d; wait_well && echo "$PREV is live again"; fi
  exit 1
}
mkdir -p files backups; chown 10001 files; chmod 700 backups
# the pool in front of the database cannot run a dump, so this asks the database itself
docker exec platform-postgres pg_dump -U platform_admin -Fc "$DB" > "backups/before-$NEW.dump" || { echo "No copy of the database, so nothing was changed."; exit 1; }
ls -t backups/before-*.dump | tail -n +11 | xargs -r rm --
tag "$NEW"
docker compose pull -q || back "The image could not be fetched."
docker compose up -d --remove-orphans || back "The container did not start."
wait_well || back "The new version is not healthy."
sh ./smoke.sh || back "The smoke test failed."
echo "$NAME runs $NEW"
