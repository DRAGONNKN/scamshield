import assert from "node:assert/strict";
import { test } from "node:test";

import { alertMessage, loadGuardian, normalizePhone, saveGuardian, whatsappLink } from "../../public/js/family.js";

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

test("normalizePhone accepts Indian mobile formats", () => {
  assert.equal(normalizePhone("98765 43210"), "919876543210");
  assert.equal(normalizePhone("+91-98765-43210"), "919876543210");
  assert.equal(normalizePhone("09876543210"), "919876543210");
});

test("normalizePhone rejects invalid numbers", () => {
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone("1234567890"), null);
  assert.equal(normalizePhone("abc"), null);
});

test("guardian round-trips through storage", () => {
  const storage = memoryStorage();
  assert.equal(saveGuardian("Priya", "9876543210", storage).phone, "919876543210");
  assert.deepEqual(loadGuardian(storage), { name: "Priya", phone: "919876543210" });
});

test("invalid guardian is not saved", () => {
  const storage = memoryStorage();
  assert.equal(saveGuardian("", "9876543210", storage), null);
  assert.equal(loadGuardian(storage), null);
});

test("alert link is URL-encoded and contains no message content", () => {
  const msg = alertMessage(92, "Digital arrest / fake police");
  const link = whatsappLink(msg, { name: "Priya", phone: "919876543210" });
  assert.ok(link.startsWith("https://wa.me/919876543210?text="));
  assert.ok(!link.includes(" "));
  assert.match(decodeURIComponent(link), /risk 92\/100/);
});
