#!/bin/sh
# A few questions to the running container that only a working Strata answers. Changes nothing.
set -u
cd "$(dirname "$0")" || exit 1
NAME=$(sed -n 's/^NAME=//p' .env); IP=$(docker inspect -f '{{(index .NetworkSettings.Networks "platform").IPAddress}}' "$NAME-web"); AT="http://$IP:8080"; bad=0
ask() { # path, what the answer has to contain, what this proves
  if curl -sf -m 10 "$AT$1" | grep -q -- "$2"; then echo "ok   $3"; else echo "FAIL $3"; bad=1; fi
}
ask /api/health ok "the database answers"
ask / '<div id="root">' "the page is there"
ask /api/session '"cases"' "published cases are listed"
curl -s -m 10 -o /dev/null -w '%{http_code}' "$AT/api/state" | grep -q 401 && echo "ok   private data needs a sign-in" || { echo "FAIL private data needs a sign-in"; bad=1; }
curl -sI -m 10 "$AT/" | grep -qi '^content-security-policy:' && echo "ok   the page rules are sent" || { echo "FAIL the page rules are sent"; bad=1; }
exit $bad
