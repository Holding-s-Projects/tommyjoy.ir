#!/usr/bin/env bash
# Sync project to the dedicated brand host (torshx:/opt/brands/tommyjoy-ir).
# Preserves server-side compose.override.yml, .env, and data/ SQLite volume.
set -euo pipefail
SSH_CMD="${SSH_CMD:-ssh}"
TARGET="${DEPLOY_TARGET:-torshx:/opt/brands/tommyjoy-ir/}"
rsync -az --progress -e "$SSH_CMD" \
    --exclude='.git' \
    --exclude='.env' \
    --exclude='.env.*' \
    --exclude='compose.override.yml' \
    --exclude='node_modules' \
    --exclude='data/' \
    --exclude='graphify-out/' \
    ./ "$TARGET"
