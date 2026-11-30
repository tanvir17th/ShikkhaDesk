#!/bin/sh
# Usage: docker-entrypoint.sh [api|worker|release|<any command>]
# Without an argument the mode comes from SERVICE_ROLE (api by default), so one image serves
# several platform services that differ only in a variable.
set -e
cd /app/apps/api

case "${1:-${SERVICE_ROLE:-api}}" in
  api)
    # Platforms without a pre-deploy hook can migrate on boot (idempotent; one instance at a time).
    if [ "${RUN_RELEASE_ON_START:-false}" = "true" ]; then node scripts/release.mjs; fi
    exec node dist/main.js
    ;;
  worker)
    exec node dist/worker.js
    ;;
  release)
    exec node scripts/release.mjs
    ;;
  *)
    exec "$@"
    ;;
esac
