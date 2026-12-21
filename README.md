# CT Explorer

Browse Certificate Transparency logs, inspect certificates and precertificates, and follow an inclusion proof from a leaf to the Merkle root.

## Run CT Explorer

Choose the ZIP for your operating system and processor. Use **arm64** for Apple silicon or other ARM64 machines, and **amd64** for Intel or AMD x86-64 machines. Extract the ZIP and open a terminal in that folder.

| Platform | Command |
| --- | --- |
| macOS or Linux | `./ct-explorer` |
| Windows PowerShell | `.\ct-explorer.exe` |

Open [CT Explorer](http://127.0.0.1:8080/) and choose **Tour** beside the title. Keep the process running while you browse. Press Ctrl+C to stop it. The executable includes the interface and log directory. You can move it without the source tree or a Go installation.

On startup, CT Explorer contacts Chrome’s directory and requests up to 256 recent entries per usable log. Append `-ct-depth 0` to disable startup indexing. Opening a log can still trigger requests.

## Where it runs

CT Explorer listens only on `127.0.0.1:8080`. It is a single-user local app. The Go process serves the interface, decodes saved responses, fetches CT records and verifies proofs. Preferences and the search index stay in your browser.

A static site can host downloads and documentation. Running the app requires the Go process. The local API checks the host and browser origin. Do not expose it through a public proxy or tunnel as-is.

## Explore

- **Expiry and Changes** show certificate expiry windows and the latest known log states. Switch from Usable to All states to include historical logs.
- **Search** looks through the directory and locally indexed entries. Try `issuer:"Let's Encrypt" type:precert`. A missing result may reflect incomplete coverage.
- **Locate** takes a certificate or leaf hash and checks inclusion against supported logs. An inclusion proof does not establish certificate trust.
- **Analytics** separates observed tree sizes, sampling estimates and indexed entries.

See the [user guide](docs/guide.md) for export instructions, search syntax, data sources, privacy and verification limits.

## Development

From the repository root with Go 1.27.5 or later, run `go run .`. Changes to files in `web/` take effect after rebuilding or restarting with `go run .`. The Go server and tests live at the project root. The browser logic tests in `tests/` run with Node.js 24 and use no npm packages.

| Command | Purpose |
| --- | --- |
| `make build` | Compile the current platform’s executable in `dist/` |
| `make run` | Run from source, optionally with `ARGS="-ct-depth 0"` |
| `make test` | Run Go and browser logic tests |
| `make check` | Run tests, vet, formatting checks and module verification |
| `make source` | Package the source tree |
| `make release` | Check the code and build six native ZIPs, source and SHA-256 checksums in `dist/` |
| `make clean` | Remove generated binaries and release files |

Release packaging uses Make, a POSIX shell, zip, unzip and shasum. Run `shasum -a 256 -c SHA256SUMS` in the release directory to check a complete set. The build does not publish, sign or notarize packages.

The bundled [Chrome log directory](https://www.gstatic.com/ct/log_list/v3/all_logs_list.json) in `web/ct-data.js` defines allowed CT destinations. Review destination changes before updating it. Third-party license notices are in `licenses/`.
