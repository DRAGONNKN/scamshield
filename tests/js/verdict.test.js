import assert from "node:assert/strict";
import { test } from "node:test";

import { actionsFor, answersFor, clampScore, combineResults, stageFor } from "../../public/js/verdict.js";

test("stage boundaries", () => {
  assert.equal(stageFor(0).id, "safe");
  assert.equal(stageFor(30).id, "safe");
  assert.equal(stageFor(31).id, "caution");
  assert.equal(stageFor(60).id, "caution");
  assert.equal(stageFor(61).id, "high");
  assert.equal(stageFor(85).id, "high");
  assert.equal(stageFor(86).id, "danger");
  assert.equal(stageFor(100).id, "danger");
});

test("clampScore handles junk", () => {
  assert.equal(clampScore(-4), 0);
  assert.equal(clampScore(140), 100);
  assert.equal(clampScore("abc"), 0);
  assert.equal(clampScore(55.6), 56);
});

test("OTP answer is always NO, even when safe", () => {
  for (const score of [0, 50, 100]) {
    assert.equal(answersFor(score)[0].answer, "NO");
  }
});

test("high risk says NO to everything", () => {
  assert.ok(answersFor(90).every((a) => a.answer === "NO"));
});

test("low risk allows continuing the chat", () => {
  const cont = answersFor(10).find((a) => a.question.startsWith("Can I continue"));
  assert.equal(cont.answer, "OK");
});

test("danger actions include helpline and family", () => {
  const actions = actionsFor(95, "digital_arrest").join(" ");
  assert.match(actions, /1930/);
  assert.match(actions, /family/i);
  assert.match(actions, /video call/);
});

const offlineSafe = { score: 5, scamType: "not_a_scam", signals: [], redFlags: [], matched: false };
const offlineScam = { score: 92, scamType: "digital_arrest", signals: ["authority"], redFlags: ["Fake police"], matched: true };

test("combine without AI keeps offline result", () => {
  assert.equal(combineResults(offlineScam, null).source, "offline");
  assert.equal(combineResults(offlineScam, null).score, 92);
});

test("AI cannot lower an offline danger score (safety-first)", () => {
  const ai = { risk_score: 10, scam_type: "not_a_scam", red_flags: [] };
  const merged = combineResults(offlineScam, ai);
  assert.equal(merged.score, 92);
  assert.equal(merged.scamType, "digital_arrest");
});

test("AI can raise risk the rules missed", () => {
  const ai = { risk_score: 80, scam_type: "job_investment", red_flags: ["Pay to work"] };
  const merged = combineResults(offlineSafe, ai);
  assert.equal(merged.score, 80);
  assert.equal(merged.scamType, "job_investment");
  assert.deepEqual(merged.redFlags, ["Pay to work"]);
});

test("red flags are de-duplicated", () => {
  const ai = { risk_score: 95, scam_type: "digital_arrest", red_flags: ["Fake police"] };
  assert.deepEqual(combineResults(offlineScam, ai).redFlags, ["Fake police"]);
});

test("every AI script stage has a readable label", async () => {
  const { SCRIPT_STAGE_LABELS } = await import("../../public/js/verdict.js");
  for (const stage of ["none", "approach", "trust_building", "fear_and_pressure", "isolation_secrecy", "money_or_data_request"]) {
    assert.ok(SCRIPT_STAGE_LABELS[stage], stage);
  }
});

test("offline signals map to the furthest scam-script stage", async () => {
  const { scriptStageFromSignals, laterStage } = await import("../../public/js/verdict.js");
  assert.equal(scriptStageFromSignals([]), "none");
  assert.equal(scriptStageFromSignals(["authority"]), "trust_building");
  assert.equal(scriptStageFromSignals(["authority", "arrest_threat", "secrecy"]), "isolation_secrecy");
  assert.equal(scriptStageFromSignals(["authority", "share_otp"]), "money_or_data_request");
  assert.equal(laterStage("approach", "fear_and_pressure"), "fear_and_pressure");
  assert.equal(laterStage("money_or_data_request", "none"), "money_or_data_request");
});

test("offline-only result carries the inferred script stage", () => {
  assert.equal(combineResults(offlineScam, null).scriptStage, "trust_building");
});
