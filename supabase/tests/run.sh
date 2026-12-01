#!/usr/bin/env bash
# Applies the migrations to a scratch database (with a stub of Supabase's auth schema) and runs integrity tests.
set -euo pipefail
DB=slr_test
psql -v ON_ERROR_STOP=1 -q -c "drop database if exists $DB" -c "create database $DB" postgres
psql -v ON_ERROR_STOP=1 -q $DB <<'SQL'
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
-- Stub of the columns the allowlist trigger reads, so the trigger attaches and can be tested.
create table auth.users (id uuid primary key, email text);
SQL
for f in "$(dirname "$0")"/../migrations/*.sql; do psql -v ON_ERROR_STOP=1 -q $DB -f "$f"; done
psql -v ON_ERROR_STOP=1 -q $DB -f "$(dirname "$0")/integrity.sql"
