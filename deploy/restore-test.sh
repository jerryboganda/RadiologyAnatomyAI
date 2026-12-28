#!/bin/sh
# Proves that a backup can be used: restores the newest nightly copy into a database of its own, compares it with the live one, and removes it again.
#   restore-test.sh [file.dump]
set -eu
cd "$(dirname "$0")"
DB=$(sed -n 's/^DB=//p' .env); F=${1:-$(ls -t /opt/platform/backups/nightly/*/"$DB".dump 2>/dev/null | head -n 1)}; [ -s "$F" ] || { echo "There is no copy of $DB."; exit 1; }
T="${DB}_restore_test"; q() { docker exec -i platform-postgres psql -U platform_admin -v ON_ERROR_STOP=1 -Atq -d "$1"; }
clean() { echo "drop database if exists $T with (force)" | q platform; }; trap clean EXIT; clean
echo "create database $T" | q platform; echo "Copy: $F, $(stat -c '%s bytes, %y' "$F")"
docker exec -i platform-postgres pg_restore -U platform_admin --no-owner --exit-on-error -d "$T" < "$F"
count="select string_agg(t || '=' || n, ' ' order by t) from (select table_name t, (xpath('/row/c/text()', query_to_xml('select count(*) c from public.' || quote_ident(table_name), false, true, '')))[1]::text n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') x"
A=$(echo "$count" | q "$DB"); B=$(echo "$count" | q "$T"); echo "Live:     $A"; echo "Restored: $B"
[ -n "$B" ] && echo "$B" | grep -q 'users=' && echo "The copy can be restored."
