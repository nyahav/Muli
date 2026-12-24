#!/usr/bin/env bash
# Prepares a fresh Ubuntu server. Safe to run again. Sent by: npm run server setup
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Needs sudo" >&2; exit 1; }
. /etc/os-release
[ "$ID" = ubuntu ] || { echo "This needs Ubuntu 24.04, found $PRETTY_NAME" >&2; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq docker.io docker-compose-v2 unattended-upgrades
systemctl enable --now docker

# The smallest free server has 1 GB. Swap keeps a busy moment from stopping the database.
if [ -z "$(swapon --show --noheadings)" ] && [ "$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)" -lt 3000 ]; then
  [ -f /swapfile ] || { fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile; }
  swapon /swapfile || echo "No swap on this machine, going on without it"
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

install -d -m 700 /opt/muli /opt/muli/backups

timer() { # name, when, what
  cat > "/etc/systemd/system/muli-$1.service" <<UNIT
[Unit]
Description=Muli $1
Requires=docker.service
After=docker.service network-online.target
StartLimitIntervalSec=1h
StartLimitBurst=3
[Service]
Type=oneshot
ExecStart=/usr/local/bin/muli $3
Restart=on-failure
RestartSec=5min
UNIT
  cat > "/etc/systemd/system/muli-$1.timer" <<UNIT
[Unit]
Description=Muli $1, every day
[Timer]
OnCalendar=*-*-* $2 Asia/Jerusalem
Persistent=true
[Install]
WantedBy=timers.target
UNIT
}
timer backup 03:30:00 backup
timer prices 07:00:00 prices
systemctl daemon-reload
echo "Server ready"
