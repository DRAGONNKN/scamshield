import assert from "node:assert/strict";
import { test } from "node:test";

import { rhythmStats } from "../../public/js/live.js";

test("not enough audio yet", () => {
  assert.equal(rhythmStats([0.1, 0.1]).enoughSpeech, false);
});

test("steady, pause-free speech is flagged", () => {
  const levels = Array.from({ length: 200 }, () => 0.3);
  const stats = rhythmStats(levels);
  assert.equal(stats.enoughSpeech, true);
  assert.equal(stats.steady, true);
});

test("natural speech with pauses and varying loudness is not flagged", () => {
  const levels = Array.from({ length: 200 }, (_, i) => (i % 5 === 0 ? 0 : 0.1 + (i % 7) * 0.08));
  const stats = rhythmStats(levels);
  assert.equal(stats.steady, false);
  assert.ok(stats.pauseRatio > 0.1);
});

import { LiveGuard } from "../../public/js/live.js";

function makeGuard() {
  const events = { updates: [], alerts: [], status: [] };
  const guard = new LiveGuard({
    onUpdate: (s) => events.updates.push(s),
    onAlert: (s) => events.alerts.push(s),
    onStatus: (m) => events.status.push(m),
  });
  return { guard, events };
}

test("live risk rises as the scam script unfolds, and alerts exactly once", () => {
  const { guard, events } = makeGuard();
  guard.transcript = "Hello sir, how are you";
  guard.emit();
  assert.ok(events.updates.at(-1).score <= 30);
  assert.equal(events.alerts.length, 0);

  guard.transcript += " this is CBI, an arrest warrant is issued, stay on video call";
  guard.emit();
  guard.emit();
  assert.ok(events.updates.at(-1).score >= 70);
  assert.equal(events.alerts.length, 1);
  assert.equal(events.updates.at(-1).stage.id, "danger");
});

test("AI score and script stage feed the live state (safety-first max)", () => {
  const { guard } = makeGuard();
  guard.aiScore = 82;
  guard.scriptStage = "isolation_secrecy";
  const s = guard.state;
  assert.equal(s.score, 82);
  assert.match(s.scriptLabel, /4 of 5/);
});

test("start fails clearly when the microphone API is missing", async () => {
  const { guard } = makeGuard();
  await assert.rejects(guard.start(), /microphone/);
});

/** A fake AI whose replies we release manually, to simulate slow networks. */
function deferredAI() {
  const pending = [];
  const analyze = ({ signal }) =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
      signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });
  return { analyze, pending };
}

function runningGuard(ai) {
  const { guard, events } = makeGuard();
  guard.encode = async (b) => b;
  guard.analyze = ai.analyze;
  guard.running = true;
  guard.session = 1;
  return { guard, events };
}

const blob = new Blob(["audio"]);

test("only one chunk is analysed at a time", async () => {
  const ai = deferredAI();
  const { guard } = runningGuard(ai);
  const first = guard.sendChunk(blob);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(await guard.sendChunk(blob), "skipped");
  ai.pending[0].resolve({ risk_score: 40, script_stage: "approach" });
  assert.equal(await first, "sent");
  assert.equal(guard.aiScore, 40);
  assert.equal(guard.inFlight, null);
});

test("stopping cancels the in-flight request and discards its reply", async () => {
  const ai = deferredAI();
  const { guard } = runningGuard(ai);
  const pending = guard.sendChunk(blob);
  await new Promise((r) => setTimeout(r, 0));
  guard.running = false; // stop() without real media devices
  guard.session += 1;
  guard.inFlight.abort();
  assert.equal(await pending, "stale");
  assert.equal(guard.aiScore, 0);
});

test("a late reply from an old session never updates the new one", async () => {
  const ai = deferredAI();
  const { guard } = runningGuard(ai);
  const pending = guard.sendChunk(blob);
  await new Promise((r) => setTimeout(r, 0));
  guard.session += 1; // user stopped and started again
  ai.pending[0].resolve({ risk_score: 99, script_stage: "money_or_data_request" });
  assert.equal(await pending, "stale");
  assert.equal(guard.aiScore, 0);
});

test("AI cannot move the script tracker backwards", async () => {
  const ai = deferredAI();
  const { guard } = runningGuard(ai);
  guard.scriptStage = "isolation_secrecy";
  const pending = guard.sendChunk(blob);
  await new Promise((r) => setTimeout(r, 0));
  ai.pending[0].resolve({ risk_score: 10, script_stage: "approach" });
  await pending;
  assert.equal(guard.scriptStage, "isolation_secrecy");
});

test("chunks are not sent when the guard is stopped", async () => {
  const { guard } = makeGuard();
  assert.equal(await guard.sendChunk(blob), "skipped");
});
