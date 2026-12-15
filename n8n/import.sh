#!/bin/sh
# Runs in the n8n-import container before n8n starts (see docker-compose.yml).
# The JSON in n8n/workflows is the source of truth: every `docker compose up`
# re-imports it. Edit in the n8n UI, then export back (see README).
set -e
n8n import:credentials --input=/lendloop/credentials/mailpit-smtp.json
n8n import:workflow --separate --input=/lendloop/workflows
# Import leaves workflows unpublished; publish all three. n8n 2.x only runs a
# published error workflow, so the error handler needs this too.
for id in lendloopLoanEvt1 lendloopOverdue1 lendloopErrorWf1; do
  n8n publish:workflow --id="$id"
done
echo "LendLoop workflows imported and published."
