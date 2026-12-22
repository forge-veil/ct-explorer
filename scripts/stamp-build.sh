#!/bin/sh
# Run in the disposable Actions checkout before Docker or Wrangler builds it.
set -eu
sha=$(git rev-parse HEAD)
test "$sha" = "$GITHUB_SHA"
printf '%s\n' 'package main' '' "func init() { buildRevision = \"$sha\" }" > build_revision.go
short=$(printf '%.7s' "$sha")
sed "s|<dd id=\"aboutBuild\">Local</dd>|<dd id=\"aboutBuild\" title=\"$sha\">$short</dd>|" web/index.html > web/index.html.tmp
grep -Fq "title=\"$sha\">$short</dd>" web/index.html.tmp
mv web/index.html.tmp web/index.html
