// Accuracy of the offline rules on a labelled set of 40 messages
// (tests/fixtures/eval-messages.json). "Flagged" means the user is told
// High risk or Scam (score >= 61). Fails if detection quality regresses.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { analyzeOffline } from "../../public/js/rules.js";

const { messages } = JSON.parse(readFileSync(new URL("../fixtures/eval-messages.json", import.meta.url), "utf8"));
const FLAG_AT = 61;

export function evaluate(score) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  const misses = [];
  for (const m of messages) {
    const flagged = score(m.text) >= FLAG_AT;
    if (m.label === "scam" && flagged) tp += 1;
    else if (m.label === "scam") { fn += 1; misses.push(`missed: ${m.text.slice(0, 60)}`); }
    else if (flagged) { fp += 1; misses.push(`false alarm: ${m.text.slice(0, 60)}`); }
    else tn += 1;
  }
  return { tp, fp, fn, tn, recall: tp / (tp + fn), falseAlarmRate: fp / (fp + tn), misses };
}

test("offline rules: catch most scams with no false alarms on genuine messages", () => {
  const r = evaluate((text) => analyzeOffline(text).score);
  console.log(`offline: caught ${r.tp}/${r.tp + r.fn} scams (recall ${(r.recall * 100).toFixed(0)}%), ` +
    `false alarms ${r.fp}/${r.fp + r.tn}`, r.misses);
  assert.ok(r.recall >= 0.85, `recall ${r.recall}`);
  assert.equal(r.fp, 0, "a genuine message was flagged as high risk");
});
