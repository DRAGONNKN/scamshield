/** Offline Shield + AI Deep Check form, examples, share-target prefill and voice typing. */

import { analyzeWithAI } from "../api.js";
import { toSpeechWav } from "../audio.js";
import { el, renderResult } from "../result-view.js";
import { analyzeOffline } from "../rules.js";
import { combineResults } from "../verdict.js";
import { $, state } from "./dom.js";

const EXAMPLES = {
  arrest:
    "Hello, I am Inspector Sharma from CBI Mumbai. A parcel in your name with drugs and fake passports was seized. An arrest warrant is issued. Stay on this video call and do not tell anyone in your family. To verify your funds, transfer your money to the RBI safe account. It will be refunded after investigation.",
  kyc: "Dear customer, your SBI account will be blocked today as your KYC has expired. Update immediately: http://sbi-kyc-update.in or call our officer and share the OTP you receive.",
  job: "Hi! Work from home part-time job. Earn Rs 5000 daily by liking YouTube videos. Simple tasks. Pay a registration fee of Rs 999 on UPI to join today.",
  relative:
    "Mummy it's me, this is my new number, I lost my phone. I met with an accident and I'm in the hospital. Please send 50,000 on GPay urgently, don't tell papa.",
  safe: "Hi Aunty, I reached home safely. Will call you in the evening after dinner. Take care!",
};

function resetCheck() {
  $("#message").value = "";
  $("#attachment").value = "";
  state.file = null;
  $("#attach-name").textContent = "";
  $("#result").hidden = true;
  $("#message").focus();
}

async function prepareAttachment(file) {
  if (!file) return { blob: null, name: "" };
  if (file.type.startsWith("audio/")) {
    // Shrink audio to 16 kHz mono WAV: smaller upload, universally supported.
    try {
      return { blob: await toSpeechWav(file), name: "recording.wav" };
    } catch {
      return { blob: file, name: file.name };
    }
  }
  return { blob: file, name: file.name };
}

async function handleCheck(event) {
  event.preventDefault();
  const text = $("#message").value.trim();
  const button = $("#check-btn");
  const resultBox = $("#result");

  if (!text && !state.file) {
    resultBox.replaceChildren(
      el("p", { className: "status-text" }, "Please type or paste a message, or add a screenshot or recording."),
    );
    resultBox.hidden = false;
    resultBox.focus();
    return;
  }

  // Layer 1: offline rules always run first - instant and works with no internet.
  const offline = analyzeOffline(text);
  if (state.mode === "offline") {
    const notice = state.sharedPending
      ? "Shared message checked on this device only - nothing was sent anywhere. For a deeper check, choose AI Deep Check and press Check now (this sends the text to our server for analysis)."
      : undefined;
    state.sharedPending = false;
    renderResult(resultBox, combineResults(offline, null), { onReset: resetCheck, notice });
    return;
  }

  // Layer 2: AI deep check, merged safety-first with the offline result.
  const labelEl = $("#check-label");
  const label = labelEl.textContent;
  button.disabled = true;
  labelEl.textContent = "Analysing…";
  resultBox.replaceChildren(
    el("p", { className: "status-text" }, el("span", { className: "spinner" }), "Analysing with AI + Offline Shield… a few seconds."),
  );
  resultBox.hidden = false;
  resultBox.setAttribute("aria-busy", "true");
  try {
    const { blob, name } = await prepareAttachment(state.file);
    const ai = await analyzeWithAI({ text, file: blob, fileName: name });
    renderResult(resultBox, combineResults(offline, ai), { onReset: resetCheck });
  } catch (error) {
    const fileHint = state.file && !text ? " Offline mode cannot read files: please type what the message says." : "";
    const notice = `AI check unavailable (${error.message}) - showing Offline Shield result.${fileHint}`;
    renderResult(resultBox, combineResults(offline, null), { onReset: resetCheck, notice });
  } finally {
    resultBox.removeAttribute("aria-busy");
    button.disabled = false;
    labelEl.textContent = label;
  }
}

export function initCheckForm() {
  $("#check-form").addEventListener("submit", handleCheck);
  $("#attachment").addEventListener("change", (event) => {
    state.file = event.target.files?.[0] ?? null;
    $("#attach-name").textContent = state.file ? `Attached: ${state.file.name}` : "";
  });
  document.querySelectorAll("[data-example]").forEach((chip) =>
    chip.addEventListener("click", () => {
      $("#message").value = EXAMPLES[chip.dataset.example];
      $("#message").focus();
    }),
  );
  initDictation();
  prefillFromShare();
}

/**
 * Android "Share" menu support: the service worker turns a shared SMS into a
 * URL fragment (#shared=...), which browsers never send to a server.
 * Privacy by default: the shared text is checked by Offline Shield only, on
 * the device. It is sent to the AI only if the user then chooses AI Deep Check.
 */
function prefillFromShare() {
  const prefix = "#shared=";
  if (!window.location.hash.startsWith(prefix)) return;
  let shared = "";
  try {
    shared = decodeURIComponent(window.location.hash.slice(prefix.length));
  } catch {
    return;
  }
  history.replaceState(null, "", "/");
  if (!shared.trim()) return;
  $("#message").value = shared.slice(0, 5000);
  $("#tab-offline").click();
  state.sharedPending = true;
  $("#check-form").requestSubmit();
}

/* ---------- Voice typing for people who find typing hard ---------- */
function initDictation() {
  const button = $("#dictate-btn");
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    button.hidden = true;
    return;
  }
  let recognition = null;
  button.addEventListener("click", () => {
    if (recognition) {
      recognition.stop();
      return;
    }
    recognition = new Recognition();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.continuous = true;
    const base = $("#message").value.trim();
    let spoken = "";
    recognition.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        if (e.results[i].isFinal) spoken += ` ${e.results[i][0].transcript}`;
      }
      $("#message").value = `${base}${spoken}`.trim();
    };
    recognition.onend = () => {
      recognition = null;
      button.setAttribute("aria-pressed", "false");
      $("#dictate-label").textContent = "Speak instead";
    };
    recognition.start();
    button.setAttribute("aria-pressed", "true");
    $("#dictate-label").textContent = "Stop speaking";
  });
}
