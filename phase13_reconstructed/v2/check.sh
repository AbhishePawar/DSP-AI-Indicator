#!/bin/bash
set -eu
cd "$(dirname "$0")"
bash verify.sh
echo 'Checking configured PDF routes read-only'
docker exec -i dsp-production-api-1 python -B - <check-routes.py
