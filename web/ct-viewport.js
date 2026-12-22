"use strict";

(() => {
  const narrow = matchMedia("screen and (width < 960px)");
  const notice = document.getElementById("desktopNotice");
  const scripts = document.getElementById("desktopScripts");
  let started = false;

  function update() {
    if (narrow.matches) {
      if (!notice.open) notice.showModal();
      return;
    }
    if (notice.open) notice.close();
    if (started) return;
    started = true;
    // Fetch in parallel, execute in dependency order. Keep the live app intact
    // when an existing desktop session temporarily loses space.
    for (const source of scripts.content.querySelectorAll("script")) {
      const script = document.createElement("script");
      script.async = false;
      script.src = source.src;
      document.head.append(script);
    }
  }

  notice.oncancel = (event) => event.preventDefault();
  document.addEventListener("keydown", (event) => {
    if (narrow.matches) event.stopImmediatePropagation();
  }, true);
  narrow.addEventListener("change", update);
  update();
})();
