/** Offline banner and service-worker registration (installable, offline-capable app). */

import { $ } from "./dom.js";

export function initNetwork() {
  const banner = $("#network-status");
  const update = () => {
    banner.hidden = navigator.onLine;
    banner.textContent = "📴 You are offline. Offline Shield still protects you - AI and Live checks need internet.";
  };
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  update();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
}
