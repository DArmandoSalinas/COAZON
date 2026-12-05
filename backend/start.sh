#!/bin/sh
# Railway start command: migrate to the Alembic head, then serve.
# If the release step fails the API does not start, the health check fails,
# and Railway keeps the previous deployment live.
set -e
cd "$(dirname "$0")"
python release.py
exec uvicorn main:app --host 0.0.0.0 --port "${PORT:-8000}"
