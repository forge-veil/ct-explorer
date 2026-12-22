const vm = require("node:vm"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const markup = fs.readFileSync("web/index.html", "utf8");
assert.match(
  markup.match(/<header>[\s\S]*?<\/header>/)[0],
  /<h1>Certificate Transparency<\/h1>\s*<button\s+id="replayTour"[\s\S]*?>Tour<\/span>[\s\S]*?class="toolLens logTools"/,
);
assert.equal(markup.match(/id="replayTour"/g).length, 1);
const scripts = ["ct-export", "ct-tour"]
  .map((name) => fs.readFileSync("web/" + name + ".js", "utf8"))
  .join("\n");
const store = new Map();
function visit(hash = "", blocked = false) {
  const nodes = new Map(),
    hidden = new Set(["hide-side", "hide-info"]);
  const target = {
    offsetWidth: 80,
    offsetHeight: 30,
    scrollIntoView() {
      $("detail").scrollTop = 180;
    },
    getBoundingClientRect() {
      return this.rect;
    },
  };
  const $ = (id) => {
    assert.ok(markup.includes('id="' + id + '"'), id);
    if (!nodes.has(id))
      nodes.set(id, {
        children: [],
        open: false,
        removeAttribute(k) {
          delete this[k];
        },
        toggleAttribute(k, v) {
          if (v) this[k] = "";
          else delete this[k];
        },
        style: {
          setProperty(k, v) {
            this[k] = v;
          },
          removeProperty(k) {
            delete this[k];
          },
        },
        dataset: {},
        clientWidth: 1240,
        clientHeight: 800,
        offsetWidth: 420,
        offsetHeight: 480,
        classList: {
          contains: (k) => hidden.has(k),
          toggle(k, v) {
            if (v) hidden.add(k);
            else hidden.delete(k);
          },
        },
        querySelectorAll(selector) {
          if (selector.startsWith("#sidebar,")) return [$("detail")];
          this.target = selector;
          target.rect = selector.includes("Tree")
            ? { left: 1130, top: 310, right: 1180, bottom: 335 }
            : selector.includes("operators")
              ? { left: 10, top: 110, right: 198, bottom: 140 }
              : selector.includes("indices")
                ? { left: 674, top: 108, right: 941, bottom: 760 }
                : { left: 245, top: 10, right: 426, bottom: 46 };
          return [target];
        },
        add(option) {
          this.children.push(option);
        },
        setAttribute(k, v) {
          this[k] = v;
        },
        focus() {},
        click() { this.clicked = true; },
        showModal() {
          this.open = true;
        },
        close() {
          this.open = false;
        },
        hidePopover() {
          this.open = false;
        },
      });
    return nodes.get(id);
  };
  const storage = {
    getItem: (k) => store.get(k),
    setItem: (k, v) => store.set(k, v),
  };
  $("detail").scrollTop = 42;
  const Observer = class {
    observe() {}
    disconnect() {}
  };
  const ctx = vm.createContext({
    window: { addEventListener() {}, removeEventListener() {} },
    op: "",
    esc: (value) =>
      value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;"),
    ResizeObserver: Observer,
    MutationObserver: Observer,
    cancelAnimationFrame() {},
    $,
    document: { documentElement: { dataset: { appearance: "dark" } } },
    location: { hash },
    Option: class {},
    localStorage: blocked ? undefined : storage,
    sessionStorage: storage,
  });
  vm.runInContext(scripts, ctx);
  $.place = ctx.tourPlacement;
  $.illustrate = ctx.tourIllustration;
  return $;
}
assert.equal(visit("#one")("ctTour").open, false);
let $ = visit();
const dialog = $("ctTour");
assert.equal(dialog.open, true);
assert.equal($("tourBubble").dataset.side, "below");
for (const [width, height] of [
  [320, 570],
  [390, 844],
  [844, 390],
  [1220, 750],
]) {
  const w = Math.min(420, width - 24),
    h = Math.min(495, height - 24);
  for (const x of [8, width / 2 - 50, width - 110])
    for (const y of [8, height / 2 - 20, height - 50]) {
      const box = { left: x, right: x + 100, top: y, bottom: y + 40 };
      const p = $.place(box, w, h, width, height),
        bottom = p.y + Math.min(h, p.room);
      assert.ok(
        p.x >= 12 &&
          p.x + w <= width - 12 &&
          p.y >= 12 &&
          bottom <= height - 12,
      );
      assert.ok(
        p.x >= box.right ||
          p.x + w <= box.left ||
          p.y >= box.bottom ||
          bottom <= box.top,
      );
    }
}
assert.equal($("tourChapter").children.length, 10);
assert.ok($("tourBack").disabled);
const arrow = (key) => dialog.onkeydown({ key, preventDefault() {} });
arrow("ArrowRight");
assert.equal($("tourChapter").value, "1");
assert.equal($("explorer").classList.contains("hide-side"), false);
assert.equal($("tourSpot").style.left, "6px");
assert.match($("tourImage").innerHTML, /y="99"[^>]*>All operators</);
assert.doesNotMatch($("tourImage").innerHTML, /Example CT/);
assert.match($.illustrate("logs", false, "A & B"), /y="123"[^>]*>A &amp; B</);
$("tourSpot").onclick();
assert.equal($("tourChapter").value, "2");
arrow("ArrowLeft");
arrow("ArrowLeft");
$("tourImage").onclick();
$("tourBack").onclick();
assert.equal($("tourChapter").value, "0");
$("tourSteps").onclick({
  target: { closest: () => ({ dataset: { tour: "5" } }) },
});
assert.match($("tourTip").textContent, /dns:example.com/);
$("tourChapter").value = "0";
$("tourChapter").onchange();
const pictures = new Set();
for (let i = 0; i < 10; i++) {
  if (i === 3 || i === 4) assert.equal($("explorer")["data-tour-log"], "");
  if (i === 3) {
    assert.equal($("explorer").target, "#indices");
    assert.equal($("tourSpot").style.height, "660px");
    assert.equal($("tourBubble").dataset.side, "left");
  }
  if (i === 4) {
    assert.equal($("tourBubble").dataset.side, "left");
    assert.equal($("explorer").classList.contains("hide-info"), false);
  }
  if (i === 5) assert.equal($("explorer").target, "#query");
  if (i >= 6 && i <= 8) assert.equal($("explorer").target, "#openLocate");
  if (i === 9) assert.equal($("explorer").target, "#analytics");
  const svg = $("tourImage").innerHTML;
  assert.match(svg, /id="tourSky"/);
  assert.match(svg, /focusGlow/);
  assert.doesNotMatch(svg, /undefined|NaN/);
  pictures.add(svg);
  assert.equal($("tourChapter").value, String(i));
  if (i === 6) assert.match(svg, /Website.*Hostname.*example.com.*Locate/);
  if (i === 7) assert.match(svg, /Maple.*Entry #42.*View proof.*Cedar.*Entry #908/);
  if (i === 8) assert.match(svg, /Trusted root.*Example Issuing CA.*example.com/);
  if (i === 9) {
    assert.equal($("tourNext").textContent, "Done");
    assert.equal($("skipTour").textContent, "Open Help");
  }
  $("tourNext").onclick();
}
assert.equal(pictures.size, 10);
assert.equal($("helpButton").clicked, undefined);
for (const scene of ["locate", "sightings", "chain"]) {
  const light = $.illustrate(scene, false);
  assert.match(light, /focusGlow/);
  assert.doesNotMatch(light, /undefined|NaN/);
  assert.notEqual(light, $.illustrate(scene, true));
}
assert.equal(dialog.open, false);
assert.equal($("detail").scrollTop, 42);
assert.equal($("explorer").classList.contains("hide-info"), true);
assert.equal($("explorer").classList.contains("hide-side"), true);
$ = visit();
assert.equal($("ctTour").open, false);
$("replayTour").onclick();
assert.equal($("ctTour").open, true);
assert.equal($("tourChapter").value, "0");
$("skipTour").onclick();
assert.equal($("ctTour").open, false);
assert.equal($("helpButton").clicked, undefined);
$("replayTour").onclick();
$("tourChapter").value = "9";
$("tourChapter").onchange();
$("skipTour").onclick();
assert.equal($("ctTour").open, false);
assert.equal($("helpButton").clicked, true);
assert.equal($("detail").scrollTop, 42);
store.clear();
$ = visit("", true);
$("ctTour").oncancel({ preventDefault() {} });
assert.equal(visit("", true)("ctTour").open, false);
console.log("CT guided tour passed");
