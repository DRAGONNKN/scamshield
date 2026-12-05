import assert from "node:assert/strict";
import { test } from "node:test";

import { encodeWav } from "../../public/js/audio.js";

test("encodeWav writes a valid 16 kHz mono 16-bit WAV header", async () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1, -1, 2]);
  const blob = encodeWav(samples, 16000);
  assert.equal(blob.type, "audio/wav");
  const view = new DataView(await blob.arrayBuffer());
  const text = (o) => String.fromCharCode(...new Uint8Array(view.buffer, o, 4));
  assert.equal(text(0), "RIFF");
  assert.equal(text(8), "WAVE");
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), samples.length * 2);
  assert.equal(blob.size, 44 + samples.length * 2);
});

test("encodeWav clips out-of-range samples instead of overflowing", async () => {
  const view = new DataView(await encodeWav(new Float32Array([2, -2])).arrayBuffer());
  assert.equal(view.getInt16(44, true), 32767);
  assert.equal(view.getInt16(46, true), -32768);
});
