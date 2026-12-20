#!/usr/bin/env bash
# Shared by backup.sh and restore.sh: read the database settings and wrap the MySQL client.
# Sourced, not executed.

# Fills DB_HOST DB_PORT DB_USER DB_PASS DB_NAME (+ DOCUMENT_STORAGE_DIR) from the environment,
# falling back to app/.env.local then app/.env. DB_HOST_OVERRIDE / DB_PORT_OVERRIDE let a
# wrapper such as `docker exec` use different coordinates than the app does.
load_db_settings() {
  local f line
  for f in .env .env.local; do
    [ -f "$f" ] || continue
    for key in ADAPTER_DATABASE_URL DOCUMENT_STORAGE_DIR; do
      line="$(grep -E "^${key}=" "$f" | tail -n 1 || true)"
      [ -n "$line" ] && [ -z "${!key:-}" ] && export "$key=$(printf '%s' "${line#*=}" | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")" || true
    done
  done
  [ -n "${ADAPTER_DATABASE_URL:-}" ] || { echo "ADAPTER_DATABASE_URL is not set (app/.env)"; exit 1; }

  # Parse mysql://user:pass@host:port/db — with node, which the app already needs.
  eval "$(node -e '
    const u = new URL(process.env.ADAPTER_DATABASE_URL);
    const q = (s) => "\x27" + String(s).replace(/\x27/g, "\x27\\\x27\x27") + "\x27";
    console.log("DB_HOST=" + q(u.hostname), "DB_PORT=" + q(u.port || "3306"), "DB_USER=" + q(decodeURIComponent(u.username)),
                "DB_PASS=" + q(decodeURIComponent(u.password)), "DB_NAME=" + q(u.pathname.slice(1)));
  ')"
  DB_HOST="${DB_HOST_OVERRIDE:-$DB_HOST}"
  DB_PORT="${DB_PORT_OVERRIDE:-$DB_PORT}"
  DUMP_CMD="${DUMP_CMD:-mysqldump}"
  MYSQL_CMD="${MYSQL_CMD:-mysql}"
  export MYSQL_PWD="$DB_PASS"
}

# shellcheck disable=SC2086  # DUMP_CMD / MYSQL_CMD may carry arguments (e.g. "docker exec -i name mariadb-dump")
run_dump() { $DUMP_CMD -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$@"; }
# shellcheck disable=SC2086
run_sql()  { $MYSQL_CMD -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$@"; }
