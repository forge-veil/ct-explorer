# CT Explorer guide

## Log directory

CT Explorer starts with [Chrome’s all-logs directory](https://www.gstatic.com/ct/log_list/v3/all_logs_list.json) version 101.5 from December 20, 2026. This includes logs outside Chrome’s trusted set. The bars show certificate expiration windows in UTC. The state view lists the latest dated state in each record. It cannot reconstruct earlier transitions.

**Refresh directory** requests the latest Chrome list and compares selected states with the bundled snapshot in memory. The server supports tree-head and checkpoint retrieval for the fixed set of bundled log endpoints. New logs require a new build for these requests. The selected log operator will see your request. Ordinary keyword searches stay local.

**Search** filters the local index by keyword or a field such as `dns:example.com`. **Locate** checks inclusion of a specific certificate or leaf. Press Shift+Command+L for Locate or Shift+Command+F for Search. On Windows and Linux use Ctrl in place of Command. In Locate, open the illustrated export guide for your browser. Follow the highlighted controls in another tab, click each illustration to advance, then choose the exported file. You can change browsers or press Escape to return to Locate.

The server accepts no domain or destination URL for lookups. CT reads use the bundled log prefixes and a fixed Chrome directory URL over HTTPS. The network client blocks local and reserved socket destinations, does not follow redirects and bypasses environment proxies. Networks requiring a proxy may prevent live reads. Loopback and browser origin checks do not isolate the server from other local processes.

## Guided tour

The first visit opens an eight-step illustrated tour using a fictional log and example.com. The tour moves beside the highlighted control. Click the highlight or the picture, use the arrow keys or jump to a section using the menu. Closing the tour restores the original pane visibility and scroll positions. Done, Skip tour and Escape dismiss the tour and save that choice in this browser. Links to a specific log bypass the tour. To replay it, choose **Tour** beside the Certificate Transparency title. On smaller screens, look for the compass icon.

## Analytics

Open **Analytics** beside Expiry and Changes. The explorer still opens on Expiry or the saved Changes view. All three analytics sources follow operator, state and API filters. A certificate may appear at multiple log positions.

- **Observed** combines reported tree sizes from startup, manual refreshes and directory final heads. Counts reflect each log’s latest available measurement. Signatures are unchecked in this view. Refresh sizes contacts bundled endpoints on demand. Failed requests preserve previous measurements. Filter the tree-size table by log, operator or API. Select a column heading to sort by name, size or change since the previous measurement. Expand a log for up to 24 saved observations in this browser. Growth rates normalize the change between the earliest and latest saved measurements over at least one minute.
- **Estimated** makes up to 100 random reads on demand. Each eligible log position has equal probability on each draw, with replacement. Only measured, bundled logs and complete static tiles participate. The 95% Wilson intervals describe sampling uncertainty per category among responses. Missing logs and failed reads can introduce additional bias. Sampling stops on HTTP 429 or five consecutive failures. The latest sample stays in memory and is separate from the search index.
- **Indexed** counts distinct saved log positions. Select a month, issuer, public key, signature algorithm or entry type to browse matching records and open an entry. Expiry uses UTC and excludes unknown dates.

## Locate certificate

Open **Locate** in the top toolbar. This is an on-demand lookup independent of the startup index. The server uses `golang.org/x/mod/sumdb/tlog` for inclusion proofs. No external certificate search account is required.

- **Certificate** accepts PEM text, a PEM chain (leaf first) or a DER file. If you only have the site certificate, Locate can reuse the issuer key hash from a verified static entry for that certificate or try hashes from the local startup index. A candidate must match the signed SCT before the server requests a proof by hash. If prompted, attach the named issuer or export the full PEM chain. Never submit private keys. The browser sends these inputs to the server running CT Explorer. At ct-explorer.app this is a remote Cloudflare Container. Use the local executable for sensitive data. Log requests contain hashes or positions, not uploaded certificate files.
- **Leaf hash** takes the bundled log ID and Merkle leaf hash in hex or Base64. Static logs also require the entry index.

For [RFC 6962](https://www.rfc-editor.org/rfc/rfc6962.html) embedded SCTs, the server reconstructs the precertificate leaf using the issuer key, then asks for a proof by hash. For [Static CT](https://c2sp.org/static-ct-api) it reads the embedded index and obtains data and proof tiles at a signed checkpoint. Lookup verifies SCT signatures when supplied, the tree head signature against the packaged log key, and inclusion of the retrieved leaf. Select **View proof** for the tree and sibling hashes. Results last in the tab until a new lookup or reload.

A successful lookup establishes inclusion at that tree size. It does not establish that the log remains consistent, authenticate extra chain data, validate uploaded certificate trust, or find every other log submission. A missing proof can reflect merge delay, a retired endpoint or missing issuer information.

## Automatic indexing

On ct-explorer.app, the server samples up to 32 recent entries from each usable log every six hours. The app loads the newest snapshot on startup. Opening Search imports missing samples from the last 28 successful runs, normally seven days. Search checks for updates when reopened after 15 minutes. The timestamp shows the latest scheduled sample. Overlapping log entries count once. Browser history can outlast the server’s retention window. Clear the local index to discard it and pause synchronization until reload.

By default, starting the native executable contacts Chrome’s directory and fetches recent public entries in the background from usable logs with matching bundled names and IDs. If the directory request fails, the server uses bundled states. Operators see the requests even if no browser is open. Startup fetches up to 256 entries per usable log by default. It starts at most two requests per second overall and one every two seconds per operator, with up to three concurrent requests. HTTP 429 responses pause the entire operator. Each request gets up to two retries, allowing at least 5 and 10 seconds respectively or a longer Retry-After delay. Cooldowns over two minutes skip affected work. Short pages have a per-log request budget of eight data pages or one per 32 requested entries, whichever is greater. Interactive browsing and manual scans are separate. Static logs start with the most recent completed tile. Use `./ct-explorer -ct-depth 1024` for a deeper startup snapshot (maximum 4,096 per log) or `./ct-explorer -ct-depth 0` to disable automatic network requests at startup.

The server holds the snapshot in memory until exit, with a 256 MiB limit on serialized metadata. Opening CT Explorer merges it into the browser index by log ID and entry index. Clearing local data stops synchronization for the tab. Reloading retrieves the snapshot again. Advanced indexing and browsing can add other logs. Search shows progress and failures. The server logs individual errors. Coverage is partial and updates once per server start.

Automatic indexing and ordinary browsing use HTTPS observations without checking directory or tree signatures. A matching final root and size alone do not establish certificate inclusion.

## Browse log entries

The entry index stays visible in both Expiry and Changes. Opening the explorer or choosing a different log automatically requests a page of up to 32 records. Switching views preserves the same log, index and loaded records. Use the refresh arrow beside Entry index to reload the page. Logs may return fewer entries than requested. Numbered rows without details are index shortcuts. For one record, type a zero-based index. The inspector updates after a brief pause, or immediately on Enter. Use the inspector arrows to move one entry at a time and the Entry index arrows to change pages. RFC 6962 logs serve individual records. Static CT logs serve groups of 256 entries and this explorer only requests completed tiles. The operator sees the requested index or tile. Some older logs no longer respond. Responses over 8 MiB are rejected.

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

Click the toolbar search bar or press Shift + Command/Ctrl + F to search the log directory and locally indexed certificates together. A keyword matches names, issuer, log information and other certificate fields. Results highlight the matching value. Use Advanced to narrow the result type or field, or try `dns:example.org`, `issuer:"Let's Encrypt" type:precert`, `serial:00:12:34`, `fingerprint:abcd1234` or `#123`. Results count individual log entries, so a certificate in multiple logs can appear multiple times. Opening a result requests its source entry.

Coverage is partial. The explorer saves public entry metadata as you browse in this browser's IndexedDB, keyed by log ID and index. Imported files, raw leaf bytes and DER bytes are excluded. If storage is unavailable, the index lasts only for the session. Use Advanced → Expand search coverage to clear the index, read a range of up to 4,096 entries in one log, or sample the most recent 32 entries per log. Sampling can target the current log, usable logs or all bundled logs present in the directory. Static CT sampling uses the last completed tile. Scans contact operators sequentially. Stop or close the dialog to cancel. Already indexed entries remain available. An empty result only applies to indexed entries.

Serial lookup accepts hexadecimal digits, byte pairs separated by spaces, colons or hyphens, and OpenSSL's `serial=` output. Digits alone use hexadecimal. For decimal input use `serial:dec:43794`. Add an issuer to narrow results, for example `serial:AB12 issuer:"Let's Encrypt"`. Clicking the optional crt.sh link sends only the serial number to that service, without the other filters.
