#!/usr/bin/env bash
# Runs Muli on the server. Installed as "muli", needs sudo. Without a command it lists them.
set -euo pipefail
cd "${MULI_DIR:-/opt/muli}"
umask 077
compose() { docker compose "$@"; }
sql() { compose exec -T db psql -U muli -d "${2:-muli}" -v ON_ERROR_STOP=1 -Atc "$1"; }
keep=14

case "${1:-help}" in
  # Reads the settings from the other computer. The database password is made here and never leaves.
  settings)
    [ -s db-password ] || head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' > db-password
    cat > .env.new
    grep -q '^MULI_DOMAIN=' .env.new || { echo "The settings arrived empty" >&2; exit 1; }
    echo "POSTGRES_PASSWORD=$(cat db-password)" >> .env.new
    mv .env.new .env ;;
  up)
    compose up -d --wait db
    compose run --rm -T migrate
    compose up -d --wait --remove-orphans
    compose restart caddy ;; # picks up a changed Caddyfile
  prices) compose run --rm -T prices ;;
  backup)
    mkdir -p backups
    f="backups/muli-$(date -u +%Y%m%d-%H%M%S).dump"
    trap 'rm -f "$f.part"' EXIT
    compose exec -T db pg_dump -U muli -Fc muli > "$f.part"
    # Read the whole list first: "grep -q" on a pipe stops early, and that looks like a failure.
    list=$(compose exec -T db pg_restore -l < "$f.part")
    [[ $list == *"TABLE DATA public accounts"* ]] || { echo "The backup is not readable" >&2; exit 1; }
    mv "$f.part" "$f"
    # By count and not by age, so a server that slept for a month still has its old backups.
    ls -1 backups/muli-*.dump | sort -r | tail -n +$((keep + 1)) | xargs -r rm --
    echo "$f" ;;
  # Replaces all the data. First loads the file into a second database, so a bad file changes nothing.
  restore)
    file="${2:?Which file? For example: muli restore backups/muli-....dump}"
    [ -s "$file" ] || { echo "No such file: $file" >&2; exit 1; }
    compose up -d --wait db
    sql "drop database if exists muli_new with (force)" postgres >/dev/null
    sql "create database muli_new" postgres >/dev/null
    compose exec -T db pg_restore -U muli -d muli_new --no-owner --exit-on-error < "$file"
    [ "$(sql "select to_regclass('accounts') is not null" muli_new)" = t ] || { echo "Not a Muli backup: $file" >&2; exit 1; }
    if [ "$(sql "select to_regclass('accounts') is not null")" = t ]; then
      saved=$("$0" backup)   # on its own line, so a failed backup stops the restore
      echo "Data until now: $saved"
    fi
    compose stop web
    sql "drop database muli with (force)" postgres >/dev/null
    sql "alter database muli_new rename to muli" postgres >/dev/null
    "$0" up
    echo "Restored $file" ;;
  accounts) if [ "$(sql "select to_regclass('accounts') is not null")" = t ]; then sql "select count(*) from accounts"; else echo 0; fi ;;
  # Before new images arrive, remember the ones that work.
  remember) for i in muli-web muli-prices; do if docker image inspect $i:latest >/dev/null 2>&1; then docker tag $i:latest $i:previous; fi; done ;;
  # Goes back one version. The database stays as it is, so database changes must suit the version before too.
  rollback)
    for i in muli-web muli-prices; do docker tag $i:previous $i:latest; done
    compose up -d --wait ;;
  status)
    compose ps -a --format 'table {{.Service}}\t{{.Status}}'
    echo; echo "Newest prices: $(sql "select coalesce(max(loaded_at)::text, 'none') from price_files" 2>/dev/null || echo none)"
    echo "Newest backup: $(ls -1 backups/*.dump 2>/dev/null | tail -1 || true)"
    echo; free -h; df -h / | tail -1; systemctl list-timers 'muli-*' --no-pager 2>/dev/null || true ;;
  logs) compose logs --tail "${2:-100}" web caddy ;;
  *) echo "muli up | status | logs [lines] | prices | backup | restore FILE | rollback" ;;
esac
