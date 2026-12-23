#!/bin/sh
# Run from the repository root via make release. No signing or publishing.
set -eu
export CGO_ENABLED=0
tmp=$(mktemp -d dist/.release-XXXXXX)
trap 'rm -rf "$tmp"' EXIT
cp -R README.md CONTRIBUTING.md SECURITY.md docs licenses "$tmp/"
mkdir "$tmp/web"
cp web/ct-mark.svg "$tmp/web/"
cp dist/CT-Explorer-source.zip "$tmp/"
for os in darwin linux windows; do
  case "$os" in
    darwin) platform=macOS ;;
    linux) platform=Linux ;;
    windows) platform=Windows ;;
  esac
  binary=ct-explorer
  if [ "$os" = windows ]; then binary=ct-explorer.exe; fi
  for arch in amd64 arm64; do
    archive="CT-Explorer-$platform-$arch.zip"
    echo "Building $archive"
    GOOS=$os GOARCH=$arch go build -trimpath -buildvcs=false -ldflags="-s -w" -o "$tmp/$binary" .
    (
      cd "$tmp"
      zip -q -X "$archive" "$binary" README.md web/ct-mark.svg CONTRIBUTING.md SECURITY.md docs/guide.md docs/deployment.md licenses/Go.txt licenses/x-mod.txt
      unzip -tq "$archive"
    )
  done
done
(
  cd "$tmp"
  shasum -a 256 CT-Explorer-*.zip > SHA256SUMS
  shasum -a 256 -c SHA256SUMS
)
mv "$tmp"/CT-Explorer-*.zip "$tmp"/SHA256SUMS dist/
