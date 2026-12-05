import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { analyzeWithAI, ApiError } from "../../public/js/api.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("sends text, mode and file as multipart and returns the analysis", async () => {
  let sent;
  globalThis.fetch = async (url, options) => {
    sent = { url, options };
    return new Response(JSON.stringify({ analysis: { risk_score: 77 } }), { status: 200 });
  };
  const result = await analyzeWithAI({ text: "hi", file: new Blob(["x"]), fileName: "a.wav", mode: "live" });
  assert.equal(result.risk_score, 77);
  assert.equal(sent.url, "/api/analyze");
  assert.equal(sent.options.method, "POST");
  assert.equal(sent.options.body.get("mode"), "live");
  assert.equal(sent.options.body.get("text"), "hi");
  assert.ok(sent.options.body.get("file"));
});

test("server error message is surfaced with its status", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ detail: "Too many checks." }), { status: 429 });
  await assert.rejects(analyzeWithAI({ text: "x" }), (err) => err instanceof ApiError && err.status === 429 && /Too many/.test(err.message));
});

test("non-JSON error body falls back to a friendly message", async () => {
  globalThis.fetch = async () => new Response("<html>oops</html>", { status: 502 });
  await assert.rejects(analyzeWithAI({ text: "x" }), (err) => err.status === 502 && /unavailable/.test(err.message));
});

test("network failure becomes an offline-fallback error", async () => {
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  await assert.rejects(analyzeWithAI({ text: "x" }), (err) => err instanceof ApiError && err.status === 0);
});

test("caller can cancel a request", async () => {
  globalThis.fetch = (url, { signal }) =>
    new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
  const controller = new AbortController();
  const pending = analyzeWithAI({ text: "x", signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (err) => err instanceof ApiError && err.status === -1);
});
