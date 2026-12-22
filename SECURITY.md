# Security policy

## Report a vulnerability privately

If you suspect a security issue in CT Explorer, use [Report a vulnerability](https://github.com/forge-veil/ct-explorer/security/advisories/new) on GitHub. Keep technical details, reproduction steps and affected data out of public issues and pull requests.

If the private form is unavailable, [open an issue](https://github.com/forge-veil/ct-explorer/issues/new) asking only for a private contact method. A message such as “How can I contact the maintainers privately?” is enough. Wait for a private channel before sending the report.

## What to include

- The affected release or commit, or the approximate UTC time for a report about ct-explorer.app.
- The affected feature and whether you used a local build, Docker or the hosted app.
- Expected and actual behavior, the potential impact and the smallest safe reproduction you have.
- For a hosted lookup, the lookup ID from **Locate → All requests**, if available.

Remove credentials, cookies, private keys, private hostnames and personal data. Use synthetic examples or public certificates when possible. A maintainer should never need your private key.

## Scope and safe testing

This policy covers CT Explorer’s code, release artifacts and hosted application. Examples include incorrect proof verification, unintended network access, exposed lookup data and bypasses of hosted protections.

Use a local instance and systems you control for testing. Avoid disrupting the public service, sending large request volumes to CT logs or accessing other people’s data. If you encounter sensitive data, stop and report the circumstances without copying it.

A certificate appearing in a public log does not establish that its issuance was authorized. Report suspected misissuance to the issuing certificate authority. For a bug in how CT Explorer displays or verifies that evidence, contact this project.
