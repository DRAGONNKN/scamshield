/**
 * Family Guardian: one trusted contact, stored only on this device.
 * When risk is high, the user can alert them with one tap - this breaks the
 * scammer's "keep it secret" trap.
 */

const STORAGE_KEY = "scamshield.guardian";

/** Keep only digits; accept 10-digit Indian numbers with optional +91 / 0 prefix. */
export function normalizePhone(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  const local = digits.replace(/^(91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(local) ? `91${local}` : null;
}

export function loadGuardian(storage = window.localStorage) {
  try {
    const data = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (data && typeof data.name === "string" && normalizePhone(data.phone)) return data;
  } catch {
    /* corrupted storage: ignore */
  }
  return null;
}

export function saveGuardian(name, phone, storage = window.localStorage) {
  const cleanName = String(name ?? "").trim().slice(0, 40);
  const cleanPhone = normalizePhone(phone);
  if (!cleanName || !cleanPhone) return null;
  const guardian = { name: cleanName, phone: cleanPhone };
  storage.setItem(STORAGE_KEY, JSON.stringify(guardian));
  return guardian;
}

export function clearGuardian(storage = window.localStorage) {
  storage.removeItem(STORAGE_KEY);
}

/** Ready-to-send alert text. Contains no message content - only the verdict. */
export function alertMessage(score, scamLabel) {
  return (
    `ScamShield alert: I may be talking to a scammer right now (${scamLabel}, risk ${score}/100). ` +
    "Please call me immediately."
  );
}

export function whatsappLink(message, guardian) {
  const base = guardian ? `https://wa.me/${guardian.phone}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(message)}`;
}

export function smsLink(message, guardian) {
  return `sms:${guardian ? `+${guardian.phone}` : ""}?body=${encodeURIComponent(message)}`;
}
