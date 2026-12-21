"use strict";

// Half-open ranges. CT splits at the largest power of two strictly
// smaller than the subtree size, even on an incomplete right edge.
function merkleSteps(index, size) {
  if (
    !Number.isSafeInteger(size) ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= size
  )
    return [];
  let start = 0,
    end = size;
  const steps = [];
  while (end - start > 1) {
    const split = merkleSplit(start, end);
    steps.push({ start, split, end });
    if (index < split) end = split;
    else start = split;
  }
  return steps.reverse();
}

function merkleView(e, cache, head, source, canFetch, openEntry) {
  const index = e.Index;
  const known = head && head.tree_size > index;
  const size = known ? head.tree_size : Math.max(index, ...cache.keys()) + 1;
  const steps = merkleSteps(index, size);
  const proof = head?.proof;
  const siblings = new Map();
  if (proof)
    steps.forEach(({ start, split, end }, i) => {
      siblings.set(
        index < split ? split + "-" + end : start + "-" + split,
        proof.Path[i],
      );
    });
  const fmt = (n) => n.toLocaleString("en-US");
  const range = (a, b) =>
    b === a + 1 ? "#" + fmt(a) : fmt(a) + "–" + fmt(b - 1);
  const first = Math.min(3, steps.length);
  const html = `<section class="merkle">
    <div class="treeTitle"><b>Merkle tree</b><span>${known ? source : "Prefix preview"}</span></div>
    <p>${known ? fmt(size) + (size === 1 ? " entry" : " entries") : "Preview through #" + fmt(size - 1) + " · " + (head ? "Outside reported head" : "Size unknown")}</p>
    <div class="treeCanvas"></div>
    <div class="branchKey"><span>Selected path</span><span>Sibling</span><span>Leaf</span></div>
    <div class="treeSeek" ${steps.length <= first ? "hidden" : ""}>
      <button data-step="-1">Leaf</button>
      <input type="range" min="${first}" max="${steps.length}" value="${first}" aria-label="Move from the selected leaf to the root">
      <button data-step="1">Root</button>
    </div>
    <div class="treeNode" aria-live="polite"></div>
    ${canFetch ? '<button class="treeFetch">Fetch current tree head</button><p role="status"></p>' : ""}
    ${
      proof
        ? `<details><summary>Verified inclusion proof · ${steps.length} hashes</summary>
      <pre>${esc(JSON.stringify(proof, null, 2))}</pre></details>`
        : ""
    }
    <details><summary>Hash evidence</summary>
    Leaf #${fmt(index)} · SHA-256 · hex<pre>${esc(e.LeafHash || "Unavailable")}</pre>
    ${known ? "Reported root · SHA-256 · Base64<pre>" + esc(head.sha256_root_hash) + "</pre>" : ""}
    </details></section>`;
  function mount(section) {
    if (!section) return;
    const slider = section.querySelector("input");
    const [leaf, root] = section.querySelectorAll("[data-step]");
    const canvas = section.querySelector(".treeCanvas");
    const info = section.querySelector(".treeNode");
    function render() {
      const level = Number(slider.value);
      const { start, end } = steps[level - 1] || { start: 0, end: 1 };
      const nodes = [],
        edges = [];
      function visit(a, b, x, y, dx, parent) {
        const active = a <= index && index < b;
        const single = b === a + 1;
        const collapsed = !single && y === 164;
        const id = nodes.length;
        const sibling = !active && parent?.active;
        const label = single
          ? active
            ? "Selected leaf"
            : "Leaf"
          : a === 0 && b === size
            ? known
              ? "Root"
              : "Preview root"
            : sibling
              ? "Sibling subtree"
              : "Subtree";
        const node = { a, b, x, y, active, single, label };
        nodes.push(node);
        if (parent) {
          const mid = y - 24;
          edges.push(
            `<path class="${active ? "lit" : ""}" d="M${parent.x} ${parent.y} C${parent.x} ${mid + 9} ${x} ${mid - 9} ${x} ${y}"/>`,
          );
        }
        const shape = single
          ? '<rect x="-8" y="-8" width="16" height="16" rx="4"/>'
          : collapsed
            ? '<path d="M0 -9 10 8H-10Z"/>'
            : '<circle r="8"/>';
        const title = label + " " + range(a, b);
        node.mark = `<g transform="translate(${x} ${y})" class="twig${active ? " lit" : ""}${sibling ? " sibling" : ""}" role="button" tabindex="0" aria-label="${title}" data-node="${id}">
          <title>${title}</title><circle r="15" class="hit"/>${shape}
          ${single && a < 10000 ? '<text y="24">' + a + "</text>" : ""}
        </g>`;
        if (!single && !collapsed) {
          const split = merkleSplit(a, b);
          visit(a, split, x - dx, y + 48, dx / 2, node);
          visit(split, b, x + dx, y + 48, dx / 2, node);
        }
      }
      visit(start, end, 144, 20, 72);
      const height = Math.max(...nodes.map((n) => n.y)) + 32;
      canvas.innerHTML = `<div class="treeScale"><span>${level === steps.length ? (known ? "Root" : "Preview root") : "Subtree"} · ${range(start, end)}</span><span>${level} / ${steps.length} merges</span></div>
        <svg viewBox="0 0 288 ${height}" role="group" aria-label="Merkle branches for entry ${index}">${edges.join("")}${nodes.map((n) => n.mark).join("")}</svg>`;
      const marks = canvas.querySelectorAll("[data-node]");
      function select(id) {
        const { a, b, label, single, active } = nodes[id];
        marks.forEach((m, i) =>
          m.setAttribute("aria-pressed", String(i === id)),
        );
        const record = cache.get(a)?.record;
        const name = single && (record?.Names?.[0] || record?.Subject);
        const jump =
          !active && openEntry ? `<button>Open #${fmt(a)} ↗</button>` : "";
        info.innerHTML = `<div class="treeTitle"><b>${label} ${range(a, b)}</b>${jump}</div>
          ${name ? esc(name) : single ? "One logged entry" : fmt(b - a) + " entries"}
          <div class="digest"></div>`;
        if (jump)
          info.querySelector("button").onclick = () => {
            openEntry(a);
          };
        const digest = info.querySelector(".digest");
        const hash = single ? record?.LeafHash : null;
        const showHash = (label, value) => {
          digest.innerHTML = esc(label) + "<code>" + esc(value) + "</code>";
        };
        const sibling = siblings.get(a + "-" + b);
        if (sibling) showHash("Proof sibling · Base64", sibling);
        else if (proof && a === 0 && b === size && !single)
          showHash("Verified root · Base64", proof.Root);
        else if (hash) showHash("Leaf SHA-256", hash);
        else if (!single) {
          digest.textContent = "Hash unavailable · missing leaves";
          localMerkleHash(a, b, cache)
            .then((value) => {
              if (value) showHash("SHA-256 computed locally", value);
            })
            .catch(() => {
              digest.textContent = "Local hash unavailable";
            });
        }
      }
      marks.forEach((m, id) => {
        m.onclick = () => select(id);
        m.onkeydown = (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            select(id);
          }
        };
      });
      select(
        level === first ? nodes.findIndex((n) => n.active && n.single) : 0,
      );
      leaf.disabled = level === first;
      root.disabled = level === steps.length;
      slider.setAttribute(
        "aria-valuetext",
        level + " of " + steps.length + " merges",
      );
    }
    slider.oninput = render;
    leaf.onclick = () => {
      slider.value = first;
      render();
    };
    root.onclick = () => {
      slider.value = steps.length;
      render();
    };
    render();
  }
  return { html, mount };
}

function merkleSplit(start, end) {
  let width = 1;
  while (width * 2 < end - start) width *= 2;
  return start + width;
}

// Only combine complete, locally available ranges. Never pad a partial tree.
async function localMerkleHash(start, end, cache) {
  if (end - start > cache.size || end <= start) return null;
  if (end - start === 1) {
    const hash = cache.get(start)?.record.LeafHash;
    return /^[a-f0-9]{64}$/i.test(hash) ? hash : null;
  }
  const split = merkleSplit(start, end);
  const [left, right] = await Promise.all([
    localMerkleHash(start, split, cache),
    localMerkleHash(split, end, cache),
  ]);
  if (!left || !right) return null;
  const bytes = Uint8Array.from(("01" + left + right).match(/../g), (pair) =>
    parseInt(pair, 16),
  );
  const result = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(result), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
