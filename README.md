# <img src="web/ct-mark.svg" width="36" height="36" align="absmiddle" alt=""> CT Explorer

Browse Certificate Transparency logs, inspect TLS certificates, and verify inclusion proofs.

[Open CT Explorer](https://ct-explorer.app/) · [Download a release](https://github.com/forge-veil/ct-explorer/releases/latest) · [Read the user guide](docs/guide.md)

## Run locally

Download the ZIP for your operating system and processor, extract it, and open a terminal in that folder.
The executable includes the web interface and log directory.

| Platform | Command |
| --- | --- |
| macOS or Linux | `./ct-explorer` |
| Windows PowerShell | `.\ct-explorer.exe` |

Open [localhost on port 8080](http://127.0.0.1:8080/). Press Ctrl+C in the terminal to stop the server.

By default, CT Explorer fetches recent log entries at startup. Add `-ct-depth 0` to skip that step.

## Run from source

With Go 1.27.5 or later, run this from the repository root.

```sh
go run .
```

## Project resources

- [Docker, builds, and deployment](docs/deployment.md)
- [Contributing](CONTRIBUTING.md)
- [Report a security issue privately](SECURITY.md)
