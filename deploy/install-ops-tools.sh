#!/bin/sh
# Ops/debug toolchain for images an agent works inside of.
# One list, one owner: deploy/unified.Dockerfile (production/VPS) and
# tmp/Dockerfile.harnesys-dev (containerized dev stand) both install exactly
# these packages, so a command that works on one stand works on the other.
#
# postgresql-client-18 comes from PGDG: Debian trixie ships only 17, and a 17
# client refuses to dump an 18 server. The PGDG suite name follows the base
# image codename, so a base bump (bookworm/trixie/…) needs no edit here.
#
# Root only; idempotent. Installs curl itself: oven/bun:1.5.0-slim has none.
set -eu

. /etc/os-release

apt-get update
apt-get install -y --no-install-recommends ca-certificates curl

install -d /usr/share/postgresql-common/pgdg
curl -fsSL --retry 5 --retry-all-errors --retry-delay 2 --connect-timeout 20 \
  -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
  https://www.postgresql.org/media/keys/ACCC4CF8.asc
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" \
  > /etc/apt/sources.list.d/pgdg.list
apt-get update

# postgresql-client-18 — pg_dump/pg_restore/psql: dumps, schema diff tests
# redis-tools         — redis-cli: the cache is part of the backend
# jq                  — API/OpenAPI JSON
# pv                  — restore progress
# rsync               — moving dumps between host and container
# tmux                — long background runs
# less, psmisc        — pager, killall for a wedged watcher
# wget, zip           — archives and quick fetches
# netcat-openbsd      — port reachability (nc -z)
# imagemagick         — image work for the admin UI
apt-get install -y --no-install-recommends \
  postgresql-client-18 redis-tools jq pv rsync tmux less psmisc wget zip \
  netcat-openbsd imagemagick

apt-get clean
rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*
