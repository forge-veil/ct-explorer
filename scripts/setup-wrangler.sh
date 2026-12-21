#!/bin/sh
# Install tooling in the ephemeral runner before credentials are made available.
set -eu
npm install --prefix "$RUNNER_TEMP/ct-tools" --no-audit --no-fund --no-save wrangler@4.176.2
echo "$RUNNER_TEMP/ct-tools/node_modules/.bin" >> "$GITHUB_PATH"
