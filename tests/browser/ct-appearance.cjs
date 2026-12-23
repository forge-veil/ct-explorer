const vm = require("node:vm"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const source = fs.readFileSync("web/ct-appearance.js", "utf8");
const storage = new Map();
function setup() {
  const events = {
    addEventListener(name, fn) {
      this[name] = fn;
    },
  };
  const system = { ...events, matches: true };
  const picker = { parentElement: {}, selectedOptions: [{ text: "System" }] };
  const document = {
    ...events,
    documentElement: { dataset: {} },
    getElementById: () => picker,
  };
  const window = { ...events };
  vm.runInNewContext(source, {
    document,
    window,
    matchMedia: () => system,
    localStorage: {
      getItem: (key) => storage.get(key),
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
  });
  document.DOMContentLoaded();
  return { system, picker, window, root: document.documentElement.dataset };
}
const first = setup();
assert.equal(first.root.appearance, "dark");
first.picker.value = "light";
first.picker.onchange();
assert.equal(first.root.appearance, "light");
const reload = setup();
assert.equal(reload.root.appearance, "light");
reload.system.change();
assert.equal(reload.root.appearance, "light");
reload.picker.value = "system";
reload.picker.onchange();
assert.equal(reload.root.appearance, "dark");
assert.equal(storage.has("theme"), false);
reload.system.matches = false;
reload.system.change();
assert.equal(reload.root.appearance, "light");
reload.window.storage({ key: "theme", newValue: "dark" });
assert.equal(reload.root.appearance, "dark");
console.log("CT appearance preferences passed");
