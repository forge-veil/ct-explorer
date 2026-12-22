"use strict";

function revealDetail() {
  if ($("explorer").classList.contains("hide-info")) $("infoToggle").click();
  if (matchMedia("(max-width: 800px)").matches) $("detail").scrollIntoView();
}

// All index controls share the selected log’s debounced reader.
function setupEntryPane(tree, reader) {
  const limit = tree?.tree_size ?? Number.MAX_SAFE_INTEGER;
  const pageSize = 32;
  const numbers = $("numbers"),
    jump = $("index"),
    note = $("indexNote");
  numbers.go = (n) => reader.go(n);
  let end = tree?.tree_size,
    page = 0,
    selected = -1;
  let loaded = new Map();
  const hint = tree
    ? limit.toLocaleString("en-US") + " entries"
    : "Available range unknown";
  const count = $("pageCount");
  jump.title = hint;
  numbers.updateRecords = (cache) => {
    loaded = cache;
    const y = numbers.scrollTop;
    const focused = numbers.contains?.(document.activeElement);
    draw(page);
    numbers.scrollTop = y;
    const active = numbers.querySelector('[aria-pressed="true"]');
    if (
      active &&
      (active.offsetTop < y ||
        active.offsetTop + active.offsetHeight > y + numbers.clientHeight)
    )
      numbers.scrollTop = active.offsetTop;
    if (focused) numbers.querySelector('[aria-pressed="true"]')?.focus();
  };

  const range = $("seek"),
    slider = $("position"),
    caption = $("seekLabel");
  range.hidden = !tree?.tree_size;
  slider.max = String(limit - 1);
  function locationAt(n) {
    slider.value = String(n);
    caption.textContent = "Index " + n.toLocaleString("en-US");
  }
  slider.oninput = () => {
    const n = Number(slider.value);
    locationAt(n);
    jump.value = String(n);
    reader.queue(n);
  };
  locationAt(0);
  const filter = $("entryFilter");
  filter.value = "";
  filter.oninput = () => draw(page);
  // Anchor 32-entry pages at the newest available index. Only the oldest
  // page can be short. Unknown ranges still allow direct index lookups.
  function draw(n) {
    const upper = end === 0 ? 0 : end == null
      ? Math.min(limit, (Math.floor(n / pageSize) + 1) * pageSize)
      : end - Math.floor((end - 1 - n) / pageSize) * pageSize;
    const start = Math.max(0, upper - pageSize);
    numbers.pageEnd = upper;
    page = numbers.pageStart = start;
    const loadedCount = Array.from(loaded.keys()).filter(
      (n) => n >= start && n < upper,
    ).length;
    note.textContent = "";
    $("earlier").disabled = page === 0;
    $("later").disabled = upper >= (end ?? limit);
    const term = filter.value.trim().toLowerCase();
    const terms = searchTerms(term);
    let matches = 0;
    numbers.innerHTML = Array.from(
      { length: upper - start },
      (_, offset) => {
        const n = upper - 1 - offset;
        const item = loaded.get(n),
          r = item?.record;
        if (term && (!r || !matchesEntry(r, terms))) return "";
        if (r) matches++;
        const matchedName =
          term &&
          r?.Names?.find((name) =>
            terms.some((t) =>
              name.toLowerCase().includes(t.replace(/^dns:/, "")),
            ),
          );
        const number = "#" + n.toLocaleString("en-US");
        const button = `<button data-index="${n}" aria-pressed="${selected === n}">`;
        if (!r) return button + number + "</button>";
        const name = matchedName || r.Names?.[0] || r.Subject || r.Kind;
        const issuer =
          r.Issuer?.match(/^CN=([^,\\]+)(?:,|$)/)?.[1] ||
          r.Issuer ||
          "Issuer unavailable";
        const pre = r.Kind === "Precertificate";
        return `${button}<strong>${esc(name)}</strong><small title="${esc(r.Issuer || "")}">${esc(issuer)}</small><span class="entryLine"><span>${number}</span><span title="${esc(r.Kind)}">${item.imported ? "File · " : ""}${pre ? "Precert" : "Cert"}</span><time>${esc(r.Timestamp?.slice(0, 10) || "")}</time></span></button>`;
      },
    ).join("");
    count.textContent = loadedCount
      ? term
        ? matches + " of " + loadedCount
        : String(loadedCount)
      : "";
    count.title = loadedCount
      ? term
        ? count.textContent + " loaded entries match"
        : loadedCount + " loaded on this page"
      : "";
    count.setAttribute("aria-label", count.title);
    if (term && !numbers.innerHTML)
      numbers.innerHTML = "<p>No matches on this page.</p>";
    numbers.scrollTop = 0;
  }
  numbers.setEnd = (size) => {
    end = size;
    numbers.pageEnd = 0;
    if (!size) {
      count.textContent = "";
      numbers.innerHTML = "";
      $("earlier").disabled = $("later").disabled = true;
    }
  };
  numbers.showIndex = (n) => {
    if (end != null && n >= end) {
      end = undefined;
      numbers.pageEnd = 0;
    }
    selected = n;
    jump.value = String(n);
    locationAt(n);
    note.textContent = "";
    if (n < page || n >= numbers.pageEnd) {
      filter.value = "";
      draw(n);
    }
    for (const b of numbers.children) {
      const active = Number(b.dataset.index) === n;
      b.setAttribute("aria-pressed", active);
      if (
        active &&
        (b.offsetTop < numbers.scrollTop ||
          b.offsetTop + b.offsetHeight >
            numbers.scrollTop + numbers.clientHeight)
      )
        numbers.scrollTop = b.offsetTop;
    }
  };
  function choose(n) {
    if (!Number.isSafeInteger(n) || n < 0 || n >= limit) {
      reader.cancel();
      note.textContent = "Index outside this log’s range.";
      return;
    }
    revealDetail();
    if (matchMedia("(max-width: 800px)").matches)
      $("browse").scrollIntoView({ block: "start" });
    return reader.go(n);
  }
  function turn(start) {
    filter.value = "";
    return reader.go(start, true);
  }
  $("earlier").onclick = () => turn(page - 1);
  $("later").onclick = () => turn(Math.min(end ?? limit, numbers.pageEnd + pageSize) - 1);
  numbers.onkeydown = (e) => {
    if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
    const b = e.target.closest("button");
    if (!b) return;
    e.preventDefault();
    const target =
      e.key === "ArrowUp" ? b.previousElementSibling : b.nextElementSibling;
    if (target) choose(Number(target.dataset.index));
  };
  numbers.onclick = (e) => {
    const b = e.target.closest("button");
    if (b) choose(Number(b.dataset.index));
  };
  if (limit) draw(0);
  else numbers.setEnd(0);
}

function splitter(id, side, panel, min, max, sign) {
  const grip = $(id),
    key = "ct.width." + side;
  const size = () => Math.round($(panel).getBoundingClientRect().width);
  const set = (n) => {
    const value = Math.max(min, Math.min(max, Math.round(n)));
    $("explorer").style.setProperty("--preferred-" + side, value + "px");
    grip.setAttribute("aria-valuenow", size());
  };
  const save = () => {
    try {
      localStorage.setItem(key, String(size()));
    } catch {}
  };
  grip.setAttribute("aria-valuemin", min);
  grip.setAttribute("aria-valuemax", max);
  grip.setAttribute("aria-valuenow", size());
  try {
    const value = Number(localStorage.getItem(key));
    if (value > 0) set(value);
  } catch {}
  grip.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const x = e.clientX,
      width = size();
    grip.setPointerCapture(e.pointerId);
    grip.onpointermove = (ev) => set(width + sign * (ev.clientX - x));
    grip.onlostpointercapture = () => {
      grip.onpointermove = null;
      save();
    };
  };
  grip.onkeydown = (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    set(
      e.key === "Home"
        ? min
        : e.key === "End"
          ? max
          : size() + sign * (e.key === "ArrowRight" ? 12 : -12),
    );
    save();
  };
  grip.ondblclick = () => {
    $("explorer").style.removeProperty("--preferred-" + side);
    grip.setAttribute("aria-valuenow", size());
    try {
      localStorage.removeItem(key);
    } catch {}
  };
}
splitter("leftGrip", "left", "sidebar", 186, 330, 1);
splitter("rightGrip", "right", "detail", 280, 520, -1);

const quick = $("quick"),
  menu = $("logMenu");
const currentLog = () => logs.find((l) => l.raw.name === chosen);
const activeRow = () => $("rows").querySelector('.row[aria-pressed="true"]');
function preview() {
  const l = currentLog();
  if (!l || $("look").disabled) return;
  const tree = l.info.final_tree_head;
  const rows = visibleLogRows(),
    i = rows.indexOf(activeRow());
  $("priorLog").disabled = i <= 0;
  $("nextLog").disabled = i >= rows.length - 1;
  $("quickContent").innerHTML = `
  <img src="ct-mark.svg" alt="" width="82" height="82">
  <h2 id="quickName">${esc(l.raw.description)}</h2>
  <p>${esc(l.op)} · ${l.kind}</p>
  <dl><dt>Chrome state</dt><dd>${badge(l)} ${l.time ? "since " + date(l.time) : ""}</dd>
  <dt>Expiry window</dt><dd>${l.start ? date(l.start) + " to " + date(l.end) + " (exclusive)" : "Unspecified"}</dd>
  <dt>Merge delay limit</dt><dd>${Number(l.raw.mmd).toLocaleString("en-US")} seconds</dd>
  ${tree ? "<dt>Final tree size</dt><dd>" + Number(tree.tree_size).toLocaleString("en-US") + " entries</dd>" : ""}
  <dt>Log ID</dt><dd><code>${esc(l.raw.log_id)}</code></dd></dl>
  <p>${notes[l.state]}</p>${rejectionContext(l)}`;
  if (!quick.open) quick.showModal();
  quick.scrollTop = 0;
}
function movePreview(step) {
  const rows = visibleLogRows(),
    b = rows[rows.indexOf(activeRow()) + step];
  if (!b) return;
  select(logs.find((l) => l.raw.name === b.dataset.name));
  b.scrollIntoView({ block: "nearest" });
  preview();
}
$("priorLog").onclick = () => movePreview(-1);
$("nextLog").onclick = () => movePreview(1);
$("dismissQuick").onclick = () => quick.close();
$("look").onclick = preview;
quick.onclick = (e) => {
  if (e.target === quick) quick.close();
};
document.addEventListener("keydown", (e) => {
  if (e.repeat && e.code === "Space") {
    e.preventDefault();
    return;
  }
  if (
    analyzing || $("activityDetails").open || $("certificateSightings").open ||
    e.defaultPrevented ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.target.closest("input,select,textarea,summary,a")
  )
    return;
  if (quick.open) {
    if (e.code === "Space") {
      e.preventDefault();
      quick.close();
    }
    if (["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(e.key)) {
      e.preventDefault();
      movePreview(["ArrowDown", "ArrowRight"].includes(e.key) ? 1 : -1);
    }
  } else if (
    e.code === "Space" &&
    (e.target.closest(".row") || e.target === document.body)
  ) {
    e.preventDefault();
    if (!e.repeat) preview();
  }
});
function showMenu(x, y) {
  const l = currentLog();
  if (!l) return;
  const endpoint = l.raw.monitoring_url || l.raw.url;
  const url = new URL(
    l.raw.monitoring_url ? "checkpoint" : "ct/v1/get-sth",
    endpoint,
  );
  $("visit").textContent = l.raw.monitoring_url
    ? "Open Checkpoint ↗"
    : "Open Tree Head ↗";
  $("visit").hidden = url.protocol !== "https:";
  if (!$("visit").hidden) $("visit").href = url.href;
  function action(id, fn) {
    $(id).onclick = () => {
      menu.hidePopover();
      fn();
    };
  }
  action("look", preview);
  action("showInfo", () => {
    revealDetail();
    $("detail").scrollTop = 0;
  });
  async function copy(value) {
    try {
      await navigator.clipboard.writeText(value);
      $("notice").textContent = "Copied to clipboard.";
    } catch {
      $("notice").textContent = "Copy manually — " + value;
    }
  }
  action("copyId", () => copy(l.raw.log_id));
  action("copyUrl", () => copy(endpoint));
  action("saveRecord", () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(l.raw, null, 2)], { type: "application/json" }),
    );
    link.download = l.raw.name + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  menu.showPopover();
  menu.style.left =
    Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6)) + "px";
  menu.style.top =
    Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 6)) + "px";
  $("look").focus({ preventScroll: true });
}
$("actions").onclick = () => {
  const rect = $("actions").getBoundingClientRect();
  showMenu(rect.left, rect.bottom + 4);
};
$("rows").oncontextmenu = (e) => {
  const row = e.target.closest(".row");
  if (!row) return;
  e.preventDefault();
  if (row !== activeRow())
    select(logs.find((l) => l.raw.name === row.dataset.name));
  const rect = row.getBoundingClientRect();
  showMenu(e.clientX || rect.left, e.clientY || rect.bottom);
};
$("visit").onclick = () => menu.hidePopover();
try {
  const view = localStorage.getItem("ct.view");
  events = view === "events";
  if (events) lastLogMode = "events";
  activityView = view === "activity";
} catch {}
// Set up both panes only after their handlers and restored view are ready.
render();

// Track only the small reflective controls. The rest of the UI stays still.
const glossEnabled = matchMedia(
  "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (not (prefers-reduced-transparency: reduce))",
);
let reflecting;
function clearGloss() {
  reflecting?.style.removeProperty("--gloss-x");
  reflecting?.style.removeProperty("--gloss-y");
  reflecting = null;
}
document.addEventListener(
  "pointermove",
  (event) => {
    if (!glossEnabled.matches || event.pointerType === "touch") return;
    const lens = event.target.closest(
      '.lookupPair, .switch button[aria-pressed="true"], .treeFetch',
    );
    if (lens !== reflecting) clearGloss();
    if (!lens) return;
    reflecting = lens;
    const box = lens.getBoundingClientRect();
    lens.style.setProperty(
      "--gloss-x",
      Math.round(event.clientX - box.left) + "px",
    );
    lens.style.setProperty(
      "--gloss-y",
      Math.round(event.clientY - box.top) + "px",
    );
  },
  { passive: true },
);
document.addEventListener("pointerleave", clearGloss);
glossEnabled.addEventListener?.("change", clearGloss);
