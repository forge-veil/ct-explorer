# Contributing to CT Explorer

Bug reports, documentation improvements, tests and code changes are welcome. If a bug could expose data or compromise security, follow the [security policy](SECURITY.md) before sharing details.

## Report a bug or suggest a change

Search [existing issues](https://github.com/forge-veil/ct-explorer/issues) first. For a bug, include the smallest steps that reproduce it, what you expected and what happened. Mention whether you used ct-explorer.app or a local build, along with the browser and operating system.

For an entry or proof problem, a public log name and entry index can be more useful than a screenshot. Use public examples and remove sensitive information. For a feature request, describe the task you were trying to complete.

## Run locally

Fork the repository, clone your fork and create a branch from `main`. Use the Go version in [go.mod](https://github.com/forge-veil/ct-explorer/blob/main/go.mod), Node.js 24 and Make. The browser tests need no npm installation or Cloudflare credentials.

```sh
make run ARGS="-ct-depth 0"
```

Open [localhost on port 8080](http://127.0.0.1:8080/). This skips startup indexing. Opening a log or running a lookup can still make network requests. Restart the server after editing embedded files in `web/`.

## Find the relevant code

| Area | Where to start |
| --- | --- |
| CLI flags and server startup | `main.go` |
| HTTP routes, log reads, indexing and certificate proofs | `internal/explorer/`, starting with `server.go` |
| Outbound connections and public address checks | `internal/egress/` |
| Interface and embedded assets | `web/`, with the public file list in `assets.go` |
| Hosted routing, rate limits and snapshots | `cloudflare/` and `wrangler.jsonc` |
| Tests | Go tests live beside their packages. JavaScript suites live in `tests/browser/` and `tests/cloudflare/`. |
| User documentation | [User guide](docs/guide.md) |

## Submit a pull request

1. Keep the change focused. For a bug fix, add a regression test when possible. Use fixtures or mocked responses for network behavior.
2. Format changed Go files with `gofmt`. Run `make check build` from the repository root. For interface changes, check light and dark appearances, keyboard navigation and a narrow window.
3. Open a pull request against `main`. Explain the user-visible change, link the related issue if there is one and list what you tested. Include screenshots for visual changes.
4. Call out changes to network destinations, certificate verification, data collection or the bundled log directory so reviewers can evaluate them explicitly.

Keep generated archives, downloaded log data, credentials and private keys out of commits. Pull requests run CI without deploying to production.
