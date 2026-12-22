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

function proofChecks(proof) {
  if (!Number.isSafeInteger(proof.Index) || !Number.isSafeInteger(proof.Size)) return "";
  const fmt = n => n.toLocaleString("en-US");
  const count = proof.Path?.length || 0;
  const time = new Date(proof.Timestamp);
  const signedAt = Number.isFinite(time.getTime())
    ? " at " + time.toISOString().slice(0, 19).replace("T", " ") + " UTC" : "";
  const path = count
    ? "Combining the leaf with " + count + (count === 1 ? " sibling hash" : " sibling hashes") +
      " produced the root signed by the log."
    : "This tree has one entry. Its leaf hash is the signed root.";
  const check = (title, detail) =>
    `<li><strong>${title}</strong><span>${detail}</span></li>`;
  return `<ul class="proofChecks">
    ${check("Log signature verified", "The log’s public key verified its signature on a tree of " +
      fmt(proof.Size) + (proof.Size === 1 ? " entry" : " entries") + signedAt + ".")}
    ${check("Entry matched", "CT Explorer hashed the entry at index #" + fmt(proof.Index) +
      (proof.SCTVerified ? ". The logged precertificate matched the signed timestamp." :
        ". Its hash matched the requested leaf."))}
    ${check("Root matched", path)}
    ${proof.SCTVerified ? check("Signed timestamp verified",
      "The log’s signature on the timestamp embedded in the certificate matched this precertificate.") : ""}
  </ul>`;
}

function proofRequestText(certificate) {
  return certificate
    ? "Checking the certificate’s signed timestamps, then matching each logged entry to a root signed by its log…"
    : "Reading the log’s signed tree head and checking that the entry’s hash and proof lead to that root…";
}

function proofProblem(message) {
  if (/does not match the requested leaf/.test(message))
    return "The returned entry could not be linked to both the requested leaf and the signed root.";
  if (/Invalid inclusion proof/.test(message))
    return "The entry and its proof did not reproduce the signed root. Inclusion remains unverified.";
  if (/signed tree head/.test(message))
    return "The tree head could not be authenticated with the listed log key. Its root cannot confirm inclusion.";
  if (/HTTP 429|rate limit/i.test(message))
    return "The log or service is rate limiting requests. Wait a minute and try again.";
  if (/unreachable|HTTP 5\d\d|fetch failed|failed to fetch/i.test(message))
    return "The verifier could not retrieve the log data. Try again later.";
  return message || "The log returned no proof for this entry.";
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
        proof.Path?.[i],
      );
    });
  const fmt = (n) => n.toLocaleString("en-US");
  const range = (a, b) =>
    b === a + 1 ? "#" + fmt(a) : fmt(a) + "–" + fmt(b - 1);
  const first = Math.min(3, steps.length);
  const html = `<section class="merkle">
    ${proof ? `<section class="proofReceipt">
      <strong>Verified inclusion proof</strong>
      <p>Entry #${fmt(index)} belongs to this signed tree of ${fmt(size)} ${size === 1 ? "entry" : "entries"}.</p>
      <details><summary>What was checked</summary>${proofChecks(proof)}
      <p>Certificate trust, revocation and supplementary data were not checked.</p></details>
    </section>` : ""}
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
    ${proof && steps.length ? `<details class="proofWalk">
      <summary>Follow the proof · ${steps.length} ${steps.length === 1 ? "merge" : "merges"}</summary>
      <div class="mergeControls"><button type="button" aria-label="Previous merge">‹</button>
        <strong></strong><button type="button" aria-label="Next merge">›</button></div>
      <div class="mergeEvidence" aria-live="polite"></div>
    </details>` : ""}
    ${canFetch ? '<button class="treeFetch">Fetch current tree head</button><p role="status"></p>' : ""}
    ${
      proof
        ? `<details><summary>Raw inclusion proof</summary>
      <pre>${esc(JSON.stringify(proof, null, 2))}</pre></details>`
        : ""
    }
    <details><summary>Hash evidence</summary>
    Leaf #${fmt(index)} · SHA-256 · hex<pre>${esc(e.LeafHash || "Unavailable")}</pre>
    ${known ? "Reported root · SHA-256 · Base64<pre>" + esc(head.sha256_root_hash) + "</pre>" : ""}
    </details></section>`;
  function mount(section) {
    if (!section) return;
    const walk = section.querySelector(".proofWalk");
    if (walk) mountProofWalk(walk, proof, steps, range);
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
  return mergeHash(left, right);
}

async function mergeHash(left, right) {
  const bytes = Uint8Array.from(("01" + left + right).match(/../g), (pair) =>
    parseInt(pair, 16),
  );
  const result = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(result), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

// Replay the verified path in the browser, keeping left/right order at each split.
async function proofMerges(proof, steps) {
  const hex = value => {
    const bytes = atob(value);
    if (bytes.length !== 32) throw Error("Invalid digest");
    return Array.from(bytes, c => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  };
  let hash = hex(proof.Leaf);
  const merges = [];
  for (const [i, step] of steps.entries()) {
    const sibling = hex(proof.Path[i]);
    const siblingLeft = proof.Index >= step.split;
    const parent = siblingLeft ? await mergeHash(sibling, hash) : await mergeHash(hash, sibling);
    merges.push({ hash, sibling, siblingLeft, parent });
    hash = parent;
  }
  if (hash !== hex(proof.Root)) throw Error("Root mismatch");
  return merges;
}

function mountProofWalk(walk, proof, steps, range) {
  const [previous, next] = walk.querySelectorAll("button");
  const title = walk.querySelector("strong");
  const evidence = walk.querySelector(".mergeEvidence");
  let position = 0;
  previous.disabled = next.disabled = true;
  walk.ontoggle = async () => {
    if (!walk.open) return;
    walk.ontoggle = null;
    evidence.textContent = "Rebuilding the path in this browser…";
    let merges;
    try {
      merges = await proofMerges(proof, steps);
    } catch (error) {
      evidence.textContent = error.message === "Root mismatch"
        ? "The browser calculated a different root. Check the raw proof."
        : "Browser replay unavailable. Open the raw proof to inspect the hashes.";
      return;
    }
    function draw() {
      const { start, split, end } = steps[position];
      const { hash, sibling, siblingLeft, parent } = merges[position];
      previous.disabled = position === 0;
      next.disabled = position === merges.length - 1;
      title.textContent = "Merge " + (position + 1) + " of " + merges.length;
      const node = (label, digest) =>
        `<div>${label}<code title="${digest}">${digest.slice(0, 12)}…${digest.slice(-8)}</code></div>`;
      const current = node(position ? "Previous result" : "Selected leaf", hash);
      const adjacent = node("Sibling", sibling);
      const span = siblingLeft ? range(start, split) : range(split, end);
      evidence.innerHTML = `<p>The sibling covers ${span} and goes on the ${siblingLeft ? "left" : "right"}.</p>
        ${siblingLeft ? adjacent + current : current + adjacent}
        ${node(next.disabled ? "Signed root" : "Parent", parent)}
        <p>${next.disabled ? "The browser’s result matches the root signed by the log." :
          "This parent covers " + range(start, end) + ". It becomes the input to the next merge."}</p>`;
    }
    previous.onclick = () => { position--; draw(); };
    next.onclick = () => { position++; draw(); };
    draw();
  };
}
