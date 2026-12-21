"use strict";

// Apply before the stylesheet and directory load, keeping the existing theme key.
(() => {
  const system = matchMedia("(prefers-color-scheme: dark)");
  let choice = "system";
  let picker;
  function apply() {
    const dark = choice === "system" ? system.matches : choice === "dark";
    document.documentElement.dataset.appearance = dark ? "dark" : "light";
    if (picker) {
      picker.value = choice;
      picker.parentElement.title =
        "Appearance · " + picker.selectedOptions[0].text;
    }
  }
  function restore(value) {
    choice = value === "light" || value === "dark" ? value : "system";
    apply();
  }
  try {
    restore(localStorage.getItem("theme"));
  } catch {
    apply();
  }
  system.addEventListener("change", apply);
  window.addEventListener("storage", (event) => {
    if (event.key === "theme" || event.key === null) restore(event.newValue);
  });
  document.addEventListener("DOMContentLoaded", () => {
    picker = document.getElementById("appearance");
    apply();
    picker.onchange = () => {
      choice = picker.value;
      apply();
      try {
        if (choice === "system") localStorage.removeItem("theme");
        else localStorage.setItem("theme", choice);
      } catch {
        /* The current tab still follows the chosen appearance. */
      }
    };
  });
})();
