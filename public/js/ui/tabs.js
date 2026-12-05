/** Mode tabs following the WAI-ARIA tabs pattern (arrow keys, Home/End). */

import { $, state } from "./dom.js";

export function initTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const select = (tab) => {
    tabs.forEach((t) => {
      const selected = t === tab;
      t.setAttribute("aria-selected", String(selected));
      t.tabIndex = selected ? 0 : -1;
    });
    state.mode = tab.dataset.mode;
    const live = state.mode === "live";
    $("#panel-check").hidden = live;
    $("#panel-live").hidden = !live;
    $("#panel-check").setAttribute("aria-labelledby", tab.id);
    $("#attach-group").hidden = state.mode === "offline";
    $("#attach-offline-note").hidden = state.mode !== "offline";
    $("#check-label").textContent = state.mode === "offline" ? "Check now (offline)" : "Check now";
    $("#result").hidden = true;
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(tab));
    tab.addEventListener("keydown", (event) => {
      const moves = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
      let next = null;
      if (event.key in moves) next = tabs[(index + moves[event.key] + tabs.length) % tabs.length];
      if (event.key === "Home") next = tabs[0];
      if (event.key === "End") next = tabs[tabs.length - 1];
      if (next) {
        event.preventDefault();
        next.focus();
        select(next);
      }
    });
  });
}
