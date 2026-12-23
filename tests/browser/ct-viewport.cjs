const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const html = fs.readFileSync("web/index.html", "utf8");
const css = fs.readFileSync("web/ct.css", "utf8");
const template = html.match(/<template id="desktopScripts">([\s\S]*?)<\/template>/)[0];
const sources = [...template.matchAll(/src="([^"]+)"/g)].map(([, src]) => ({ src }));
assert.deepEqual([...html.replace(template, "").matchAll(/<script[^>]*src="([^"]+)"/g)]
  .map(([, src]) => src), ["ct-appearance.js", "ct-viewport.js"]);
assert.equal(sources[0].src, "ct-data.js");
assert.equal(sources.at(-1).src, "ct-tour.js");

for (const small of [true, false]) {
  const loaded = [];
  const notice = {
    open: false,
    showModal() { this.open = true; },
    close() { this.open = false; },
  };
  const media = {
    matches: small,
    addEventListener(type, update) { this.update = update; },
  };
  vm.runInNewContext(fs.readFileSync("web/ct-viewport.js", "utf8"), {
    matchMedia(query) {
      assert.equal(query, "screen and (width < 960px)");
      assert.ok(css.includes("@media " + query));
      return media;
    },
    document: {
      getElementById: id => id === "desktopNotice" ? notice : { content: { querySelectorAll: () => sources } },
      createElement: () => ({}),
      head: { append(script) { assert.equal(script.async, false); loaded.push(script.src); } },
      addEventListener() {},
    },
  });
  assert.equal(notice.open, small);
  assert.equal(loaded.length, small ? 0 : sources.length);
  for (const narrow of [false, true, false]) {
    media.matches = narrow;
    media.update();
    assert.equal(notice.open, narrow);
    assert.deepEqual(loaded, sources.map(s => s.src));
  }
}
console.log("CT small-screen gate and desktop startup passed");
