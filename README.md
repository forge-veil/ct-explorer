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

## Run with Docker

From the repository root, build the image and publish its port on loopback.

```sh
docker build -t ct-explorer .
docker run --rm --read-only --cap-drop=ALL -p 127.0.0.1:8080:8080 ct-explorer
```

Open [CT Explorer](http://127.0.0.1:8080/). The container listens on all interfaces inside its network namespace so Docker can forward traffic. Keep the host binding on loopback and use a trusted Docker network. The image runs as a non-root user and includes CA certificates for outbound HTTPS.

The image disables startup indexing by default to avoid repeated log requests on restarts. Append `-ct-depth=256` after the image name to enable it. Browsing and on-demand lookups still work with indexing disabled.

## Where it runs

The native executable defaults to `127.0.0.1:8080`. The default mode is for one local user. The Go process serves the interface, decodes saved responses, fetches CT records and verifies proofs. Preferences and the search index stay in your browser.

A static site can host downloads and documentation. Running the app requires the Go process. The local API checks the host and browser origin. Keep the default mode private. The public Worker uses a separate hosted configuration.

## Explore

- **CT Logs** offers Expiry and Changes. These views show certificate expiry windows and the latest known log states. Switch from Usable to All states to include historical logs.
- **Search** looks through the directory and locally indexed entries. Try `issuer:"Let's Encrypt" type:precert`. A missing result may reflect incomplete coverage.
- **Locate** takes a website hostname, PEM chain, DER certificate or leaf hash and checks inclusion against supported logs. An inclusion proof does not establish certificate trust.
- In Locate results, **Certificate → History** compares indexed entries and recent lookups for an exact DNS name. **Policy** explains Chrome and Apple’s embedded SCT checks.
- **Certificate → Evidence** saves the verified positions from Locate. Run `./ct-explorer -verify-evidence ct-evidence.json` for offline verification with bundled log keys.
- **Activity** compares observed log growth over 24 hours, 7 days, 30 days or a year.
- **Issuers** shows submitted CA chains by default and groups entries without chain data by issuer name. Explore verified website chains from this tab alongside the index, or open a specific log entry.
- **Analytics** separates observed tree sizes, sampling estimates and indexed entries.

See the [user guide](docs/guide.md) for export instructions, search syntax, data sources, privacy and verification limits.

## Contributing

See the [contributing guide](CONTRIBUTING.md) to report bugs, run the project locally and prepare a pull request.

## Security

Please report suspected vulnerabilities privately. The [security policy](SECURITY.md) explains how to reach the maintainers and what to include.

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

## GitHub Actions

- **CI** runs on pull requests, pushes to `main` and manual runs. It checks the code, builds the Linux executable and smoke-tests both the executable and Docker image with startup indexing disabled.
- **Release** runs when a tag matching `v*` is pushed. It builds the six native packages and source ZIP, verifies the checksums and publishes the files with release notes on GitHub. Only the publishing job has repository write access.
- The **Deploy to Cloudflare** job in CI is disabled by default. Once enabled, successful pushes to `main` and manual **CI** runs on `main` invoke it. Pull requests never deploy.

## Public deployment

The root `wrangler.jsonc` maps the Worker to `https://ct-explorer.app` as a Cloudflare Custom Domain. The Worker routes website lookups and CT requests to separate named Containers using the Durable Object Container API. The container starts with `CT_HOSTED=true`, outbound HTTPS for the approved CT destinations, no startup indexing and a five-minute idle timeout. The public service processes uploaded certificates and saved CT responses remotely. Never submit secrets.

The Worker limits each client IP to 240 reads (including UI assets) and 12 combined Locate, evidence verification and file import requests per minute. Limits are approximate per Cloudflare location. Shared IPs share a quota. The server also bounds concurrent API calls and imports. The rate limits are not a spending cap.

1. Enable R2, then confirm the target account has Workers Paid and the active `ct-explorer.app` zone. Check that the apex hostname is available for a Custom Domain. Do not remove existing DNS records without checking their use. Wrangler provisions the domain and certificate during deployment.
2. In GitHub, restrict the `production` environment to `main`. Set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` as environment secrets. The CI deployment job reads them directly from `production` and checks for missing values before installing Wrangler. The token needs Workers R2 Storage write access for bucket provisioning plus Worker, Container and custom domain deployment permissions for this account and zone.
3. Keep the repository variable `CLOUDFLARE_DEPLOY_ENABLED` unset for the first push. CI checks the local and hosted Docker modes and runs `wrangler deploy --dry-run` without production credentials.
4. After CI passes, set `CLOUDFLARE_DEPLOY_ENABLED` to `true` and choose **Actions → CI → Run workflow** on `main`. Subsequent pushes to `main` will deploy after checks pass. Unsetting the variable stops future deployments but leaves the running service in place.
5. Verify the homepage, `/ct-api/index`, live entry browsing and Locate using a public certificate. If a deployment fails, inspect the Actions logs before retrying.

## Website lookup

The native server accepts Website requests from loopback clients. The hosted Worker sends them to a separate Website container. Standard Docker port forwarding can use a non-loopback client address, so use the native executable for local Website checks. Certificate upload and paste work in all modes.

For hosted lookup, create a [managed Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/) for `ct-explorer.app`. Add `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` to the GitHub `production` environment. The public site key can also be an environment variable. Keep the secret key in Secrets. CI uploads both as Worker secrets alongside the code using [Wrangler deploy](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy). Rotate them in GitHub and rerun CI on `main` to update the Worker. The site key is sent to browsers. The secret key is used only in the Worker. Website lookup fails closed when configuration is missing. For the zone challenge, configure Turnstile pre-clearance as described below and verify the Website form after deployment.

The Worker limits website requests to five per IP per minute and checks the Turnstile hostname and action. The reader permits four concurrent lookups, caches up to 128 validated chains in memory for up to five minutes, and applies a five-second DNS and TLS deadline. It accepts DNS names only, validates every returned IP address, dials a numeric public destination on port 443 and verifies the original hostname. It sends no HTTP request to the destination. The website can see the connection and SNI. The public service can initiate TLS handshakes to public sites.

Hosted Website lookups use [Cloudflare 1.1.1.1 for Families](https://developers.cloudflare.com/1.1.1.1/setup/) over HTTPS for malware, phishing and adult domain filtering. Turnstile screens the caller. The TLS container checks A and AAAA responses before dialing or returning a cached chain. A blocked address or resolver failure stops the lookup. There is no unfiltered fallback. Classification can miss new threats and can block legitimate sites. Local runs retain the system resolver. The policy applies to outbound website lookups only.

After deployment, test a public hostname such as `example.com` and Cloudflare’s category test domains `malware.testcategory.com` and `nudity.testcategory.com`. Confirm the latter two are blocked before a TLS call in **All requests**.

## Persistent hosted index

Cloudflare Cron invokes the Worker at minute 17 of every hour UTC. Each run asks the named container to sample up to 32 entries per usable bundled log using the existing per-operator limits. Static logs use the tail of the last complete tile. This is sampled coverage and can miss issuances between runs.

The `CT_INDEX` binding uses [Wrangler automatic provisioning](https://developers.cloudflare.com/workers/wrangler/configuration/#automatic-provisioning). Enable R2 in the deployment account before pushing. Keep the bucket private and retain the Worker and binding names across deployments. For an existing dedicated bucket, specify its `bucket_name` in `wrangler.jsonc` instead. The Worker uses its binding at runtime and needs no S3 access keys.

The collector stores metadata from public CT reads only. It publishes the catalog after the data write and retains 168 successful hourly batches. A failed or empty run leaves the previous catalog available. Logs that fail individually are counted in `failed`. The bucket is independent of the container lifetime. User searches, uploaded files, raw certificate bytes and Locate inputs do not enter the snapshots.

After deployment, check `https://ct-explorer.app/ct-api/index`. The `snapshots` array is empty until the first scheduled run completes. Its identifiers are UTC Unix timestamps in milliseconds, newest first. Check the Worker’s scheduled events for failures. Remove the cron schedule and redeploy to stop future collection. Disabling the GitHub deployment job alone does not stop a deployed schedule.

### One-time historical samples

Set the GitHub production environment variable `CT_BACKFILL_ENABLED` to `true` and deploy with CI. The next hourly Worker invocation wakes the `history-control-v1` Durable Object. It freezes the three calendar months before the current UTC day and the current usable log list, restricted to known bundled endpoints and log IDs. This uses the existing Explorer container class and private R2 binding. No new API credentials are required.

The coordinator uses alarms, checkpoints its queue and stops when the queue empties. Setting the variable to `false` and redeploying pauses new batches. Re-enabling resumes the same queue. A completed run stays complete. The hourly job can wake a stalled queue. Stopping the cron alone does not cancel an active alarm.

- Each batch targets 12 UTC hours for one log with up to 34 range probes plus a tree-size read and bounded retries. Up to three different operators run concurrently. A full run may keep a separate Go container active for days and incur container, Worker and R2 charges.
- The sampler estimates positions from nearby timestamps and keeps up to 32 entries whose actual timestamps fall in each hour. Log order, short responses, unavailable shards and incomplete tiles can leave gaps. These samples cannot recreate past signed tree heads or establish complete issuance history.
- Inspect `ct-history/v1/progress.json` or Worker events `history.progress`, `history.retry` and `history.complete`. `done` includes failed windows. Compare `hours` with `12 × done` for represented log-hours. `bytes` counts compressed sample payloads. After three failed attempts a window gets a record under `ct-history/v1/failures/`.
- The archive lives under `ct-history/v1/days/`, separate from the rolling seven-day catalog. There is no automatic archive expiry or ongoing extension of the frozen window. Configure R2 lifecycle rules separately if required.

Hosted Search requests available UTC days with `GET /ct-api/index?days`. An explicit date search sends terms and log scope via same-origin `POST /ct-api/history`, sharing the upload rate limiter. All-dates searches request one day at a time, newest first, and pause on rate limits. Each page scans the selected day's R2 objects and returns up to 40 matching summaries. Queries stay out of URLs, custom events and stored snapshots. Monitor R2 reads and Worker CPU before increasing coverage.

## Cloudflare bot check

Deploy the updated browser assets first. In the **ct-explorer.app** zone, open **Security rules → Create rule → Custom rules**. Name the rule **CT Explorer browser check**, choose **Edit expression**, enter `(http.host eq "ct-explorer.app")`, and select **Managed Challenge**. Review any existing Skip rules and deploy the rule. Keep the default Challenge Passage duration. The zone rule is managed separately from Wrangler.

For this zone-wide rule, set the widget hostname to `ct-explorer.app` and enable [Turnstile pre-clearance](https://developers.cloudflare.com/cloudflare-challenges/concepts/clearance/) at the **Managed** level for the same zone. Otherwise a valid one-use token may still leave API requests subject to a separate challenge. Widget settings are managed outside this repo. Check Security Events for the exact path and matching rule if challenges recur. Keep server-side Siteverify enabled.

The rule covers the homepage and direct API requests. Browsers send Cloudflare’s clearance cookie on same-origin requests. The Worker strips cookies before forwarding requests to Go. If a challenge interrupts a request, Locate shows an inline link to a same-origin check page. Other views offer this link in a dialog. The link sends no original request body. After verification, return to the original tab and retry. Direct command-line API clients may receive a challenge page. Scheduled collection uses an internal RPC and does not visit the public hostname.

Verify in a new private window by loading the homepage and browsing a log. Check **Security Events** for the matching rule. To roll back, disable that specific rule. Keep the existing application rate limits enabled.

## Worker observability

After deployment, open **Workers & Pages → ct-explorer → Observability → Logs**. In the hosted app, choose **Locate → All requests → Copy** beside Lookup ID. Search the logs for the copied UUID across Worker and container records. Expand the time range if needed. Each lookup groups multiple requests under `lookupId`. The Worker generates a separate `requestId` per request and returns it in `X-CT-Request-ID`. The browser supplies the grouping ID. Never use it as proof of identity.

| Investigate | Events and fields |
| --- | --- |
| Visitor activity | Filter `request.response` by `clientIp` and inspect `activity` in time order. Examples include `visit_home`, `browse_entries`, `check_website` and `search_history`. Background requests and pagination can generate several events per interaction. |
| Edge decisions | `request.rejected`, `rate_limit.rejected`, `turnstile.failed`, `turnstile.passed`. Check `reason`, `bucket` and `durationMs`. |
| Traffic and failures | `request.response` includes HTTP status and `headersMs`. Check `request.failed`, `container.rejected` or `container.response` for failures and total container time. |
| Website | `website.completed` includes `cached` and `chainLength`. Check `website.blocked` and `website.failed` for policy, resolver and TLS errors. |
| Proofs | `lookup.call` gives the call kind, status and duration. Check `lookup.retry`, `proof.failed`, `proof.verified`, `lookup.failed` and `lookup.completed`. Read `outcome`, `verified` and `total` for the final result. A streamed HTTP 200 can still end in a block or failed proof. |
| Log browsing | `ct.upstream` records call kind, status and duration. Status 0 means there was no HTTP response. |
| Hourly index | Search by `jobId` for `index.retry`, `index.failed`, `snapshot.failed` and `snapshot.published`. Check records, failed logs, poll count and duration. |

In `wrangler.jsonc`, invocation logging is configured at 100% and distributed tracing at 10%. Monitor volume and costs after launch. Sampling, platform limits, client disconnects and blocked requests can leave gaps. Zone firewall challenges that stop before the Worker appear in **Security Events**.

The Worker records the full `CF-Connecting-IP` as `clientIp` on homepage and API responses and failed asset requests. Missing addresses appear as `unknown`. Multiple visitors may share an IP. Custom events exclude raw URLs, submitted hostnames, search terms, credentials, tokens and certificate contents. Browser-only searches stay local. [Cloudflare automatic invocation logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) can include IP addresses, request headers and query parameters. Restrict access accordingly. [Container logs](https://developers.cloudflare.com/containers/faq/) inherit Worker observability.
