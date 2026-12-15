#!/usr/bin/env bash
# Production backup: use the verified local PostgreSQL 18 instance.
set -Eeuo pipefail
umask 077

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API=dsp-production-api-1
DB=dsp-production-postgres18-local
BACKUP_DIR="${DSP_BACKUP_DIR:-$ROOT/backups}"
mkdir -p "$BACKUP_DIR"

# Never infer the production target from a historical dotenv file.
# Resolve the configured API target, require the exact local container IP,
# and verify the connected server version before taking a backup.
EXPECTED="$(docker inspect "$DB" --format '{{json .NetworkSettings.Networks}}')"
DBNAME="$(docker exec -i -e "DSP_BACKUP_EXPECTED=$EXPECTED" "$API" python - <<'PY'
import json
import os
import re
import socket
import psycopg
from psycopg.conninfo import conninfo_to_dict

dsn = os.getenv("DSP_DATABASE_URL") or os.getenv("DATABASE_URL")
assert dsn, "Database connection unavailable"
params = conninfo_to_dict(dsn)
host = params.get("host", "")
assert host and "," not in host and not params.get("service")
expected = {v["IPAddress"] for v in json.loads(os.environ["DSP_BACKUP_EXPECTED"]).values()
            if v.get("IPAddress")}
addresses = {v[4][0] for v in socket.getaddrinfo(host, params.get("port", 5432))}
assert addresses and addresses.issubset(expected)
with psycopg.connect(dsn, hostaddr=sorted(addresses)[0], connect_timeout=5,
                     options="-c default_transaction_read_only=on -c statement_timeout=5000") as conn:
    with conn.cursor() as cur:
        cur.execute("SELECT current_database(), inet_server_addr()::text, "
                    "current_setting('server_version_num'), current_setting('transaction_read_only')")
        database, address, version, readonly = cur.fetchone()
        assert address.split("/")[0] in expected
        assert 180000 <= int(version) < 190000 and readonly == "on"
        assert re.fullmatch(r"[A-Za-z0-9_.-]{1,63}", database)
        print(database)
PY
)"
[[ "$DBNAME" =~ ^[A-Za-z0-9_.-]{1,63}$ ]]
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/dsp_pg_$STAMP.sql.gz"
TMP="$(mktemp "$BACKUP_DIR/.dsp-backup.XXXXXXXX")"
trap 'rm -f "$TMP"' EXIT
echo "[backup] verified local PostgreSQL 18 target"
docker exec "$DB" sh -ec '
    export PGPASSWORD="${POSTGRES_PASSWORD:-}"
    exec pg_dump -U "$POSTGRES_USER" -d "$1" --no-owner --format=plain
' sh "$DBNAME" | gzip -c > "$TMP"
test "$(wc -c < "$TMP")" -gt 64
gzip -t "$TMP"
# Avoid overwriting an existing backup, even for simultaneous invocations.
ln "$TMP" "$OUT"
rm -f "$TMP"
sha256sum "$OUT" > "$OUT.sha256"
echo "[backup] OK: $OUT"
echo "$OUT"
