/** Family Guardian settings form. */

import { clearGuardian, loadGuardian, saveGuardian } from "../family.js";
import { $ } from "./dom.js";

export function initGuardian() {
  const status = $("#guardian-status");
  const show = () => {
    const g = loadGuardian();
    status.textContent = g ? `Saved: ${g.name} (+${g.phone}).` : "No contact saved yet.";
    if (g) {
      $("#guardian-name").value = g.name;
      $("#guardian-phone").value = g.phone.slice(2);
    }
  };
  $("#guardian-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const saved = saveGuardian($("#guardian-name").value, $("#guardian-phone").value);
    if (saved) show();
    else status.textContent = "Please enter a name and a valid 10-digit Indian mobile number.";
  });
  $("#guardian-clear").addEventListener("click", () => {
    clearGuardian();
    $("#guardian-name").value = "";
    $("#guardian-phone").value = "";
    show();
  });
  show();
}
