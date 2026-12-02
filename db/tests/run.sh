#!/usr/bin/env bash
# Applies the migrations to a scratch database and runs the integrity tests.
#
# No auth stub here any more: 20261201000050_auth_shim.sql creates one where the
# platform has not, so the test harness applies exactly the same migrations a real
# deployment does. A shim that only existed in the test script was a way for the two
# to drift.
set -euo pipefail
DB=slr_test
psql -v ON_ERROR_STOP=1 -q -c "drop database if exists $DB" -c "create database $DB" postgres
for f in "$(dirname "$0")"/../migrations/*.sql; do psql -v ON_ERROR_STOP=1 -q $DB -f "$f"; done
psql -v ON_ERROR_STOP=1 -q $DB -f "$(dirname "$0")/integrity.sql"
