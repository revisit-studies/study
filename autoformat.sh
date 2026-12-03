#!/bin/sh
set -eu

cd "$(dirname "$0")"
exec node scripts/format-study-configs.mjs "$@"
