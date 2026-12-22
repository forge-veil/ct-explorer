// Check both entry pages from the embedded UI.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

for (const page of ["index.html", "ct.html"]) {
  const html = fs.readFileSync("web/" + page, "utf8");
  for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^(https?:|#|mailto:)/.test(url)) continue;
    if (url === "/ct-api/browser-check") continue;
    const file = "web/" + url.split(/[?#]/)[0];
    assert.ok(fs.existsSync(file), page + " references missing " + file);
  }
}

const redirect = fs.readFileSync("web/ct-redirect.js", "utf8");
for (const base of ["http://localhost:8080/", "http://127.0.0.1:8080/"]) {
  const suffix = "?view=expiry#google_argon2026h2";
  const location = new URL(base + "ct.html" + suffix);
  let target;
  location.replace = (url) => (target = new URL(url, location).href);
  vm.runInNewContext(redirect, { location });
  assert.equal(target, base + "index.html" + suffix);
}
console.log("CT browser assets and bookmark redirects passed");
