# CT Explorer guide

## Hosted activity logs

On ct-explorer.app, the service logs your IP address, request time, activity type and response status for homepage visits, API calls and failed asset requests. This includes background refreshes and server searches. These activity events omit search text, submitted hostnames and file contents. Local searches stay in your browser.

## Navigation

Choose **CT Logs**, **Issuers**, **Activity** or **Analytics** in the sidebar. When the sidebar is collapsed or the window is narrow, use the section menu in the title bar. Operator, state and API filters stay in effect across sections. Locate and Search are always available in the title bar.

## Log directory

**Entries** opens at the highest readable index and lists up to 32 entries per page, newest index first. Use the right arrow for older entries and the left arrow for newer ones. Refresh at the latest index to check for additions. Static CT browsing stops at the last complete 256-entry tile. Index order can differ from timestamp order.

CT Explorer starts with [Chrome’s all-logs directory](https://www.gstatic.com/ct/log_list/v3/all_logs_list.json) version 101.5 from December 20, 2026. This includes logs outside Chrome’s trusted set. The bars show certificate expiration windows in UTC. The state view lists the latest dated state in each record. It cannot reconstruct earlier transitions.

**Activity** compares the latest total with additions over 24 hours, 7 days, 30 days or 365 days. The first range uses hourly checks. Longer ranges use the last observation of each completed UTC day. The annual chart groups daily changes into ten-day bars, with a shorter final bar. All visible logs share a scale. Gaps mark incomplete intervals. A dot beside a count means partial coverage. Select a bar to highlight its readings, or focus a log and press Enter to inspect all checks. Select the log name to browse entries.

Growing and Quiet describe the latest two comparable checks. Pending means another reading is needed. Stale means the last measurement is over two hours old. Check failed means the collector could not obtain a tree size. Decreased flags a smaller reported tree. The hosted collector retains hourly checks with the search snapshots and keeps daily counts for a year plus a baseline. Native runs use available local observations.

**Locate results** use the same timeline as the entry inspector. Located marks a result verified by this lookup. Additional matches come from the local index and recent proofs. Select **View proof** or **Open entry**, then **Back to Locate results** to return to the same timeline. Unresolved logs appear below the timeline with any issuer request.

**Certificate sightings** appears below the certificate name on every public entry tab. It previews the number of known logs and verified entries. Select it to see matches in log timestamp order. A matching fingerprint identifies the same certificate bytes. Matching signed fields links entries by the logged precertificate fields, reconstructed for final certificates with embedded SCTs. Older indexed records support fingerprint matching until refreshed with the new fields. Select a result to open its log and index. **Verify inclusion** sends the public leaf hash, log ID and, for static logs, index to Locate. A verified result covers leaf inclusion and the signed tree head. The timeline combines local index coverage with up to 64 recent verified results in this tab.

**View proof** opens the Tree tab. Expand **What was checked** to see the log signature, leaf and root checks. Certificate lookups also show the signed timestamp check when it succeeded. **Follow the proof** recomputes each merge in your browser. Step through the left and right inputs to compare the final hash with the signed root. A one-entry tree needs no merges. **Raw inclusion proof** contains the complete values.

**Refresh directory** requests the latest Chrome list and compares selected states with the bundled snapshot in memory. The server supports tree-head and checkpoint retrieval for the fixed set of bundled log endpoints. New logs require a new build for these requests. The selected log operator will see your request. Ordinary keyword searches stay local.

**Search** filters the local index by keyword or a field such as `dns:example.com`. **Locate** checks inclusion of a specific certificate or leaf. Press Shift+Command+L for Locate or Shift+Command+F for Search. On Windows and Linux use Ctrl in place of Command. In Locate, open the illustrated export guide for your browser. Follow the highlighted controls in another tab, click each illustration to advance, then choose the exported file. You can change browsers or press Escape to return to Locate.

Website lookup accepts a public DNS hostname. It connects directly to an approved public address on TCP port 443 and completes a TLS handshake. CT reads use the bundled log prefixes and a fixed Chrome directory URL over HTTPS. The network client blocks local and reserved socket destinations, does not follow redirects and bypasses environment proxies. Networks requiring a proxy may prevent live reads. Loopback and browser origin checks do not isolate the server from other local processes.

## Guided tour

The first visit opens a ten-step illustrated tour following an example.com certificate through two fictional logs. Locate, Sightings and Certificate chain use illustrations without making a live lookup. Choose **Open Help** on the last step for guidance on the current view. The tour moves beside the highlighted control. Click the highlight or the picture, use the arrow keys or jump to a section using the menu. Closing the tour restores the original pane visibility and scroll positions. Done, Skip tour and Escape dismiss the tour and save that choice in this browser. Links to a specific log bypass the tour. To replay it, choose **Tour** beside the Certificate Transparency title. On smaller screens, look for the compass icon.

## Analytics

Choose **Analytics** under **Insights**. The explorer starts on the last saved log view or Activity. All three analytics sources follow operator, state and API filters. A certificate may appear at multiple log positions.

- **Observed** combines reported tree sizes from startup, manual refreshes and directory final heads. Counts reflect each log’s latest available measurement. Signatures are unchecked in this view. Refresh sizes contacts bundled endpoints on demand. Failed requests preserve previous measurements. Filter the tree-size table by log, operator or API. Select a column heading to sort by name, size or change since the previous measurement. Expand a log for up to 24 saved observations in this browser. Growth rates normalize the change between the earliest and latest saved measurements over at least one minute.
- **Estimated** makes up to 100 random reads on demand. Each eligible log position has equal probability on each draw, with replacement. Only measured, bundled logs and complete static tiles participate. The 95% Wilson intervals describe sampling uncertainty per category among responses. Missing logs and failed reads can introduce additional bias. Sampling stops on HTTP 429 or five consecutive failures. The latest sample stays in memory and is separate from the search index.
- **Indexed** counts distinct saved log positions. Select a month, issuer, public key, signature algorithm or entry type to browse matching records and open an entry. Expiry uses UTC and excludes unknown dates.

## Locate certificate

Open **Locate** in the top toolbar. This is an on-demand lookup independent of the startup index. The server uses `golang.org/x/mod/sumdb/tlog` for inclusion proofs. No external certificate search account is required.

- **Website** accepts a hostname such as `example.com`. CT Explorer checks the TLS certificate against the server’s trust store and passes the verified leaf and intermediates to Locate. In the Certificate drawer, expand **Verified TLS chain** to see the subjects, retrieval time and **Save PEM chain**. Hosted requests run from Cloudflare and may see a different certificate than your browser. Use **Certificate** to upload or paste a PEM chain for a specific connection.
- **Certificate** accepts PEM text, a PEM chain (leaf first) or a DER file. If you only have the site certificate, Locate can reuse the issuer key hash from a verified static entry for that certificate or try hashes from the local startup index. A candidate must match the signed SCT before the server requests a proof by hash. If prompted, attach the named issuer or export the full PEM chain. Never submit private keys. The browser sends these inputs to the server running CT Explorer. At ct-explorer.app this is a remote Cloudflare Container. Use the local executable for sensitive data. Log requests contain hashes or positions, not uploaded certificate files.
- **Leaf hash** takes the bundled log ID and Merkle leaf hash in hex or Base64. Static logs also require the entry index.

The progress indicator follows your lookup from the input through the CT logs to **Sightings**. Only Website includes a **TLS chain** step. The live view shows the current call, elapsed time and most recent response. Choose **All requests** to inspect the full trace at any point. On ct-explorer.app, copy the Lookup ID there to help an operator investigate a failed request without sharing the certificate or trace. Select **Live view** to follow the current call again or **Show sightings** to return to completed results. Select **Certificate** beside the result name to inspect the certificate. Use the selector at the top of the drawer to switch between supplied certificates or members of the retrieved TLS chain. Expand **Subject** or **Issuer** for the complete distinguished name. The date status only compares the validity interval with your clock. An uploaded certificate can be inspected even if it carries no embedded timestamps. Press Escape to return to the results.

Hosted Website lookups send the hostname to [Cloudflare’s filtered DNS resolver](https://developers.cloudflare.com/1.1.1.1/setup/) to screen for known malware, phishing and adult content. This also happens when a certificate is cached. A cache hit skips the TLS handshake. Local Website lookups use the system resolver. Search and certificate uploads do not connect to the website. CT reads include the exact log URL, HTTP status and duration, including retries. The bars share a time scale within each group. The initial total includes browser checks and local matching. Later proof checks appear separately. HTTP success means the response arrived. Check the sightings for the verification outcome.

For [RFC 6962](https://www.rfc-editor.org/rfc/rfc6962.html) embedded SCTs, the server reconstructs the precertificate leaf using the issuer key, then asks for a proof by hash. For [Static CT](https://c2sp.org/static-ct-api) it reads the embedded index and obtains data and proof tiles at a signed checkpoint. Lookup verifies SCT signatures when supplied, the tree head signature against the packaged log key, and inclusion of the retrieved leaf. Select **View proof** for the tree and sibling hashes. Results last in the tab until a new lookup or reload.

A successful lookup establishes inclusion at that tree size. It does not establish that the log remains consistent, authenticate extra chain data, validate uploaded certificate trust, or find every other log submission. A missing proof can reflect merge delay, a retired endpoint or missing issuer information.

### Issuer hierarchy

Choose **Issuers → Hierarchy** to browse TLS paths and indexed issuers alongside a certificate inspector. Switch to **Certificates** to browse indexed issuances across issuers in descending order of validity start. Filter by issuer or DNS name, including alternative names. Expand an indexed issuer to see individual issuances, newest validity start first. Selecting an issuance lists its log positions. Choose a position to inspect the entry and its inclusion evidence.

On ct-explorer.app, **Local + latest day** combines the browser index with the newest available UTC sample day. Select **Local index only** for records saved in this browser. To view server samples alone, open the calendar under **Sample dates · UTC**. Select a single day or both ends of a range in either order, then choose **Apply**. Dimmed dates have no samples. The arrows beside the calendar button jump between available days, skipping gaps. The native app offers the same controls for locally logged dates. Both views share the selection. The panel shows the active timeframe and actual log timestamps separately. Collection days may include earlier log timestamps. Website TLS chains stay independent of the timeframe.

Ranges load one sample day at a time, newest first. Overlapping samples count once per log position. If loading stops early, the panel marks the range incomplete. Issuer and DNS filters run locally.

**Indexed certificate chains** shows the paths submitted to CT logs. Root and intermediate branches open by default. Each CA total includes direct issuances and all matching issuances under subordinate CAs, even in collapsed branches. The same issuance counts once per ancestor across logs and paths. Select a CA to compare the unique issuance count with its log entry count. The label beside a CA shows its public key algorithm and RSA size or EC curve when known. Filter the hierarchy by RSA, ECDSA or a curve name such as P-256. Use **Expand All** or **Collapse All** for both website and indexed chains. The timeframe panel shows the earliest and latest CT log timestamps in the selected logs, in UTC. Samples can have gaps. The text filter only narrows the list. Expand an issuing CA to see its certificates. A root label identifies a self-signed CA in a submitted chain. It does not indicate browser trust. Static logs supply only certificate fingerprints. When the filtered index contains the same certificate from an RFC 6962 log, its name appears automatically. An unnamed parent shows a shortened fingerprint. Select it to see the full SHA-256 value.

**Indexed issuer names** groups entries without chain data, including older snapshots. Both sections use the selected operator, state and API filters. Counts cover the selected source. Equal issuer distinguished names can refer to different keys. Grouping uses the issuance hash when available, then the certificate fingerprint, then the log and index. Entries without an issuer are counted separately. Supplementary precertificate metadata is unverified.

**TLS chains** shows up to 64 recent website paths verified by the lookup server in this tab. Enter a hostname under **Website TLS chain** and choose **Show chain**. Use the red minus button beside a hostname or in the inspector to forget that website’s paths in this tab. Other websites and indexed log entries are unaffected. This leaves your Locate results intact and skips CT inclusion checks. For a full lookup use **Locate → Website**, then **Certificate → Details → View in Issuers**. The hierarchy labels a self-signed CA at the top of a path **Root**. Other anchors appear as **Parent CA**. Select the certificate to see its role as the lookup server’s trust anchor. Select a root, intermediate or leaf to inspect its certificate and associated websites. Nodes merge only for identical certificate fingerprints under the same parent. These observations are independent of CT log filters and describe trust at lookup time. Reloading or clearing the index removes them.

### Issuance history

In Locate results, open **Certificate → History**. Select a DNS name to compare distinct issuances by the start of their validity periods. A wildcard matches the same wildcard in history. An exact name and a wildcard are separate histories. The comparison uses indexed entries and metadata from up to 64 recent certificate lookups in this tab. To compare two public certificates directly, locate them in sequence. Reloading drops the tab history. Clearing the search index clears it too.

The timeline marks the selected certificate and shows the newest validity start first. Rows with the same start date show UTC times. Identical start times give no ordering, so those rows skip the comparison. Other rows compare against the next older issuance. A later expiry suggests a possible renewal. Certificates can also overlap, be reissued or serve different infrastructure. An issuer change uses the issuer distinguished name. A key rotation compares SHA-256 fingerprints of SubjectPublicKeyInfo. Expand the row to inspect the issuer, serial, key fingerprint and added or removed DNS, IP, email and URI names. Older records may have only DNS names and no key fingerprint. Matching logged signed fields group precertificates with final certificates when available. Supplementary precertificate metadata is unverified. History is partial and shows at most 50 rows near the selection.

### Browser CT policy

Open **Certificate → Policy** after a Website or Certificate lookup. The server fetches the fixed [Chrome](https://www.gstatic.com/ct/log_list/v3/all_logs_list.json) and [Apple](https://valid.apple.com/ct/log_list/current_log_list.json) log lists on demand without sending the lookup name or certificate to either list provider. The app evaluates the embedded timestamps against each list. A log can sign an SCT even when its inclusion proof is temporarily unavailable.

- [Chrome](https://googlechrome.github.io/CertificateTransparency/ct_policy.html) requires two distinct eligible logs through 180 days and three for longer lifetimes, with two operators and at least one current log. The check accounts for previous operators and uses the earliest verified embedded SCT for retirement comparisons.
- [Apple policy 1.1](https://github.com/apple/apple-root-program/blob/main/ct/ct-policy.md) counts up to one SCT per operator for the two-log tier through 180 days and two per operator for the three-log tier through 398 days. It uses inclusive lifetime and the individual SCT time for retired logs. At least one current log is required. Longer lifetimes are outside this table.

**Falls short** applies to embedded timestamps only. Other delivery mechanisms, local trust settings and browser exceptions can change a browser’s decision. Missing evidence can produce **Inconclusive**. A packaged Chrome list is shown only for context if live retrieval fails. An unavailable Apple list is never replaced by the Chrome list.

### Save and reproduce proof evidence

Open **Certificate → Evidence** after a verified lookup. The timeline shows when each log signed its tree snapshot. The entry may have been logged earlier. Expand a snapshot to inspect the leaf index, tree size and root hash. **Save evidence** downloads a JSON file with the log IDs, leaf inputs, signed tree heads and audit paths from successful positions in that lookup. Certificate lookups include the public leaf certificate and its fingerprint. The file can reveal domain names. Share only public data.

Verify on another machine with a trusted CT Explorer binary containing the corresponding log keys. This command exits before starting the web server or indexer.

```sh
./ct-explorer -verify-evidence ct-evidence.json
```

A successful check prints the verified positions as JSON and exits with status zero. An invalid bundle or unknown log exits with a failure. The verifier checks each signed root, leaf hash and audit path. For certificate evidence it also reconstructs the precertificate and verifies each included embedded SCT. The bundle cannot supply trusted keys or endpoints. Compare the reported certificate fingerprint or leaf hash with an independent reference. Verification covers the included positions only. It does not establish the completeness of the bundle, the certificate’s trust, the identity of the exporter or consistency across checkpoints.

Alternatively, **Locate → Certificate → Verify saved evidence** sends a public bundle up to 8 MiB to the running CT Explorer server for the same checks. This requires no contact with CT logs. Use the command above to keep a file on your own machine.

## Automatic indexing

On ct-explorer.app, the server samples up to 32 recent entries from each usable log every hour. The app loads the newest snapshot on startup. Opening Search fetches a list of available sample dates. **Local index** searches the records already on this device. Enter a keyword or filters and select **Search all dates on server** to check available days from newest to oldest. Search skips empty days and stops at the first page of matches. Use **Next** to continue through that day and older dates. Long searches may pause for a minute at the request limit. Editing the query or closing Search stops the scan.

To narrow the search, select a UTC day and press **Search on server** or Enter. Only an explicit server search sends your query and log filters to ct-explorer.app. Results arrive in pages of up to 40 matches. Selecting one opens the log at that index.

Recent days refer to the time of the hourly collection. Reconstructed days use timestamps from the entries themselves. A log position appears once per day and may repeat across days. Both sources have partial coverage. A missing result does not rule out issuance. Neither date searches nor browsing an issuer sample day imports the archive into the local index.

The startup timestamp shows the latest scheduled sample. Overlapping log entries count once. On sync, the browser removes automatically imported entries older than the oldest retained snapshot. Native startup samples expire on sync after seven days. Manual scans, browsed entries and older records without source information stay until cleared. Clear the local index to discard it and pause synchronization until reload.

By default, starting the native executable contacts Chrome’s directory and fetches recent public entries in the background from usable logs with matching bundled names and IDs. If the directory request fails, the server uses bundled states. Operators see the requests even if no browser is open. Startup fetches up to 256 entries per usable log by default. It starts at most two requests per second overall and one every two seconds per operator, with up to three concurrent requests. HTTP 429 responses pause the entire operator. Each request gets up to two retries, allowing at least 5 and 10 seconds respectively or a longer Retry-After delay. Cooldowns over two minutes skip affected work. Short pages have a per-log request budget of eight data pages or one per 32 requested entries, whichever is greater. Interactive browsing and manual scans are separate. Static logs start with the most recent completed tile. Use `./ct-explorer -ct-depth 1024` for a deeper startup snapshot (maximum 4,096 per log) or `./ct-explorer -ct-depth 0` to disable automatic network requests at startup.

The server holds the snapshot in memory until exit, with a 256 MiB limit on serialized metadata. Opening CT Explorer merges it into the browser index by log ID and entry index. Clearing local data stops synchronization for the tab. Reloading retrieves the snapshot again. Advanced indexing and browsing can add other logs. Search shows progress and failures. The server logs individual errors. Coverage is partial and updates once per server start.

Automatic indexing and ordinary browsing use HTTPS observations without checking directory or tree signatures. A matching final root and size alone do not establish certificate inclusion.

## Browse log entries

The entry index stays visible in Expiry, Changes and Activity. Opening the explorer or choosing a different log automatically requests a page of up to 32 records. Switching views preserves the same log, index and loaded records. Use the refresh arrow beside Entry index to reload the page. Logs may return fewer entries than requested. Numbered rows without details are index shortcuts. For one record, type a zero-based index. The inspector updates after a brief pause, or immediately on Enter. Use the inspector arrows to move one entry at a time and the Entry index arrows to change pages. RFC 6962 logs serve individual records. Static CT logs serve groups of 256 entries and this explorer only requests completed tiles. The operator sees the requested index or tile. Some older logs no longer respond. Responses over 8 MiB are rejected.

To inspect a saved response, select the matching log and starting index. In **Import and request details**, choose **Open file** and select a JSON response or a binary data tile up to 8 MiB. The browser sends the file to the CT Explorer server for in-memory decoding. On ct-explorer.app this uploads it to Cloudflare. Only choose public CT data. The decoder does not forward the file to a log or save it in the search index. The log and starting index for imported responses are supplied by the user and are not authenticated. Up to 32 entries per file selection are decoded. Paging beyond imported records may contact the selected log.

Use `curve:P-256` for the subject’s EC key and `signingcurve:P-384` for the signing key. The latter requires an issuer certificate in the RFC 6962 response whose key verifies the signature. This check does not establish trust. Static tiles provide chain references only. Older saved records need to be read again to populate these fields.

Select Details for DNS names and certificate fields, or Raw for SHA-256 hashes and Base64 bytes. A precertificate comes from supplementary data and differs from the final certificate. The server calculates the displayed leaf hash. It does not prove inclusion or authenticate the accompanying certificate. If parsing fails, the raw record may still be available.

## Explorer controls

Search shows common filters below the input. Open **All filters** to see every field with an example, or type part of a field name and choose a suggestion. For example, typing `sig` suggests `algorithm:` for signature algorithms.

In Search, type `type:`, `state:`, `api:` or `algorithm:` to see suggested values. Algorithm choices come from indexed entries in scope. Click a value or use ↑ and ↓ followed by Enter or Tab. Escape dismisses the suggestions without changing the query.

Drag either vertical divider to resize a visible pane or double-click to reset it. Focus a divider and use the arrow keys for keyboard resizing. The browser remembers pane widths and the view locally.

Select a log and press Space for Quick Look. Use arrow keys to preview neighboring logs and Escape to close. Right-click a log or use the toolbar’s actions button to copy its ID or endpoint, open the published tree head or checkpoint, or save its directory record as JSON.

The half-filled circle in the toolbar selects Light, Dark or System appearance. This preference is saved in your browser. Expiry groups logs by operator. Use Up and Down to move through logs. The inspector retains each original name. Use the path below the list to focus on a family or operator. Find on page searches only loaded records. Logs with known final sizes have an index slider. Drag to choose a position. After 300 milliseconds without movement, the list and inspector update together. An index outside a known final tree is excluded. When the final size is unknown, indices are suggestions. Choose an index or use Go to request its record.

## Searching CT entries

The blue filter defaults to Usable only. Change it to All states to include historical logs in browsing and search. An explicit search like `state:rejected` overrides the state filter. Manual sampling defaults to usable logs.

Click Search in the toolbar or press Shift + Command/Ctrl + F to search the log directory and locally indexed certificates together. A keyword matches names, issuer, log information and other certificate fields. Results highlight the matching value. Use Advanced to narrow the result type or field, or try `dns:example.org`, `issuer:"Let's Encrypt" type:precert`, `serial:00:12:34`, `fingerprint:abcd1234` or `#123`. Results count individual log entries, so a certificate in multiple logs can appear multiple times. Opening a result requests its source entry.

Coverage is partial. The explorer saves public entry metadata as you browse in this browser's IndexedDB, keyed by log ID and index. Imported files, raw leaf bytes and DER bytes are excluded. If storage is unavailable, the index lasts only for the session. Use Advanced → Expand search coverage to clear the index, read a range of up to 4,096 entries in one log, or sample the most recent 32 entries per log. Sampling can target the current log, usable logs or all bundled logs present in the directory. Static CT sampling uses the last completed tile. Scans contact operators sequentially. Stop or close the dialog to cancel. Already indexed entries remain available. An empty result only applies to indexed entries.

Serial lookup accepts hexadecimal digits, byte pairs separated by spaces, colons or hyphens, and OpenSSL's `serial=` output. Digits alone use hexadecimal. For decimal input use `serial:dec:43794`. Add an issuer to narrow results, for example `serial:AB12 issuer:"Let's Encrypt"`. Clicking the optional crt.sh link sends only the serial number to that service, without the other filters.
