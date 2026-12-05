/** ScamShield entry point: initialises each UI module. */

import { initCheckForm } from "./ui/check-form.js";
import { initGuardian } from "./ui/guardian-panel.js";
import { initLive } from "./ui/live-panel.js";
import { initNetwork } from "./ui/network.js";
import { initPreferences } from "./ui/preferences.js";
import { initTabs } from "./ui/tabs.js";

initPreferences();
initTabs();
initCheckForm();
initLive();
initGuardian();
initNetwork();
