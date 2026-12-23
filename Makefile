.PHONY: build run test check release source clean

build:
	go build -trimpath -o dist/ct-explorer$$(go env GOEXE) .

run:
	go run . $(ARGS)

test:
	go test ./...
	for suite in tests/*/ct-*.cjs; do node "$$suite" || exit 1; done

check: test
	go vet ./...
	test -z "$$(gofmt -l *.go internal web)"
	go mod verify

source:
	mkdir -p dist
	zip -q -X -FS dist/CT-Explorer-source.zip .gitignore .dockerignore Dockerfile wrangler.jsonc cloudflare/*.mjs .github/workflows/*.yml Makefile README.md CONTRIBUTING.md SECURITY.md docs/guide.md docs/deployment.md \
		licenses/*.txt go.mod go.sum *.go internal/*/*.go web/*.go scripts/*.sh tests/*/ct-*.cjs \
		web/*.html web/ct*.js web/ct.css web/ct-mark.svg
	unzip -tq dist/CT-Explorer-source.zip

release: check source
	sh scripts/release.sh

clean:
	rm -f dist/ct-explorer dist/ct-explorer.exe dist/CT-Explorer-*.zip dist/SHA256SUMS
