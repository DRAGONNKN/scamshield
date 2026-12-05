/** Accessibility preferences: text size and high contrast, saved on this device. */

import { $ } from "./dom.js";

export function initPreferences() {
  const root = document.documentElement;
  let scale = Number(localStorage.getItem("scamshield.scale")) || 1;
  const applyScale = () => {
    root.style.setProperty("--font-scale", String(scale));
    localStorage.setItem("scamshield.scale", String(scale));
  };
  applyScale();
  $("#text-larger").addEventListener("click", () => {
    scale = Math.min(1.5, +(scale + 0.1).toFixed(1));
    applyScale();
  });
  $("#text-smaller").addEventListener("click", () => {
    scale = Math.max(0.9, +(scale - 0.1).toFixed(1));
    applyScale();
  });

  const toggle = $("#contrast-toggle");
  const setContrast = (on) => {
    root.classList.toggle("high-contrast", on);
    toggle.setAttribute("aria-pressed", String(on));
    localStorage.setItem("scamshield.contrast", on ? "1" : "0");
  };
  setContrast(localStorage.getItem("scamshield.contrast") === "1");
  toggle.addEventListener("click", () => setContrast(!root.classList.contains("high-contrast")));
}
