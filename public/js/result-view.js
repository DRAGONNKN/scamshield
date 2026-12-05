/**
 * Renders a verdict card. All user/AI text goes through textContent, never
 * innerHTML, so a malicious message cannot inject HTML or scripts (XSS-safe).
 */

import { alertMessage, loadGuardian, smsLink, whatsappLink } from "./family.js";
import { actionsFor, answersFor, SCAM_TYPE_LABELS, SCRIPT_STAGE_LABELS, stageFor } from "./verdict.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 52;
const SCRIPT_ORDER = ["approach", "trust_building", "fear_and_pressure", "isolation_secrecy", "money_or_data_request"];
const SCRIPT_SHORT = ["Approach", "Trust", "Fear & pressure", "Secrecy", "Money / OTP"];

/** Tiny DOM helper: el("p", {className: "x"}, "text", child) */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    // aria-* / data-* are attributes, everything else is a DOM property.
    if (key.includes("-")) node.setAttribute(key, String(value));
    else node[key] = value;
  }
  for (const child of children) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

function svg(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** Point a gauge (the .gauge wrapper + its .gauge-value circle) at a score. */
export function setGauge(wrapper, ring, score) {
  const stage = stageFor(score);
  wrapper.classList.remove("gauge-safe", "gauge-caution", "gauge-high", "gauge-danger");
  wrapper.classList.add(`gauge-${stage.id}`);
  ring.style.strokeDashoffset = String(GAUGE_CIRCUMFERENCE * (1 - score / 100));
}

function gauge(score) {
  const ring = svg("circle", { class: "gauge-value", cx: 60, cy: 60, r: 52 });
  const graphic = svg("svg", { viewBox: "0 0 120 120", class: "gauge-svg", "aria-hidden": "true" });
  graphic.append(svg("circle", { class: "gauge-track", cx: 60, cy: 60, r: 52 }), ring);
  const wrapper = el(
    "div",
    { className: "gauge" },
    graphic,
    el(
      "div",
      { className: "gauge-center", "aria-hidden": "true" },
      el("span", { className: "gauge-score" }, String(score)),
      el("span", { className: "gauge-unit" }, "/ 100"),
    ),
  );
  // Animate from empty after insertion.
  requestAnimationFrame(() => requestAnimationFrame(() => setGauge(wrapper, ring, score)));
  return wrapper;
}

/** Mark the stepper items up to the reached scam-script stage. */
export function markStepper(listEl, stage) {
  const reached = SCRIPT_ORDER.indexOf(stage);
  [...listEl.children].forEach((li, i) => {
    li.classList.toggle("done", i <= reached);
    li.classList.toggle("current", i === reached);
    if (i === reached) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  });
}

function stepper(stage) {
  const list = el(
    "ol",
    { className: "stepper" },
    ...SCRIPT_SHORT.map((label) => el("li", {}, label)),
  );
  list.setAttribute("aria-label", "Stages of a scam script");
  markStepper(list, stage);
  return list;
}

function answersGrid(score, signals) {
  return el(
    "dl",
    { className: "answers-grid" },
    ...answersFor(score, signals).map(({ question, answer, reason }) =>
      el(
        "div",
        { className: "answer-card" },
        el("dt", {}, question),
        el(
          "dd",
          {},
          el("span", { className: `answer-pill answer-${answer}` }, answer === "NO" ? "No" : answer === "OK" ? "Yes" : "Be careful"),
          el("span", { className: "answer-reason" }, reason),
        ),
      ),
    ),
  );
}

function section(title, ...content) {
  return el("div", { className: "result-section" }, el("h3", {}, title), ...content);
}

function guardianButtons(score, scamLabel) {
  const guardian = loadGuardian();
  const message = alertMessage(score, scamLabel);
  const who = guardian ? guardian.name : "family";
  return [
    el("a", { className: "btn btn-whatsapp", href: whatsappLink(message, guardian), target: "_blank", rel: "noopener noreferrer" }, `Alert ${who} on WhatsApp`),
    el("a", { className: "btn btn-secondary", href: smsLink(message, guardian) }, `SMS ${who}`),
  ];
}

/** Speak a short summary aloud using the browser's built-in voice. */
export function speak(text) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-IN";
  utterance.rate = 0.9;
  window.speechSynthesis.speak(utterance);
}

/**
 * @param {HTMLElement} container
 * @param {object} result combined result from verdict.combineResults
 * @param {{onReset: () => void, notice?: string}} options
 */
export function renderResult(container, result, { onReset, notice } = {}) {
  const stage = stageFor(result.score);
  const scamLabel = SCAM_TYPE_LABELS[result.scamType] ?? SCAM_TYPE_LABELS.other_scam;
  const actions = actionsFor(result.score, result.scamType);
  const risky = stage.id !== "safe";

  const verdict = el(
    "div",
    { className: `verdict verdict-${stage.id}` },
    gauge(result.score),
    el(
      "div",
      {},
      el("span", { className: "verdict-badge" }, el("span", {}, stage.label)),
      el("p", { className: "verdict-headline" }, stage.headline),
      el("p", { className: "verdict-meta" }, `Risk score ${result.score}/100 · ${scamLabel}`),
      result.summary ? el("p", { className: "verdict-summary" }, result.summary) : null,
    ),
  );

  const readAloud = el("button", { type: "button", className: "btn btn-secondary" }, "Read aloud");
  readAloud.addEventListener("click", () =>
    speak(`${stage.headline}. Risk ${result.score} out of 100. ${actions.slice(0, 3).join(" ")}`),
  );
  const again = el("button", { type: "button", className: "btn btn-ghost" }, "Check another");
  again.addEventListener("click", () => onReset?.());

  const voice = result.voice && result.voice.synthetic_voice_likelihood > 0 ? result.voice : null;
  const hasScript = result.scriptStage && result.scriptStage !== "none";

  const body = el(
    "div",
    { className: "result-body" },
    section("Clear answers", answersGrid(result.score, result.signals ?? [])),
    result.redFlags?.length ? section("Why we think so", el("ul", { className: "flag-list" }, ...result.redFlags.map((f) => el("li", {}, f)))) : null,
    section("Do this now", el("ol", { className: "action-steps" }, ...actions.map((a) => el("li", {}, a)))),
    hasScript
      ? section(`Scam script reached: ${SCRIPT_STAGE_LABELS[result.scriptStage] ?? result.scriptStage}`, stepper(result.scriptStage))
      : null,
    voice
      ? section(
          "Voice check",
          el("p", {}, `Synthetic / cloned voice signs: ${voice.synthetic_voice_likelihood}/100. A warning sign, not proof.`),
          voice.observations?.length ? el("ul", { className: "small-list" }, ...voice.observations.map((o) => el("li", {}, o))) : null,
        )
      : null,
    result.transcript ? section("Transcript", el("div", { className: "transcript", tabIndex: 0 }, result.transcript)) : null,
    el(
      "div",
      { className: "action-row" },
      risky ? el("a", { className: "btn btn-danger", href: "tel:1930" }, "Call 1930") : null,
      ...(risky ? guardianButtons(result.score, scamLabel) : []),
      readAloud,
      again,
    ),
    el(
      "p",
      { className: "source-note" },
      notice ??
        (result.source === "offline"
          ? "Checked by Offline Shield: built-in scam patterns, no internet needed."
          : "Checked by AI Deep Check + Offline Shield. The higher risk is always shown, for your safety."),
    ),
  );

  container.replaceChildren(el("h2", { className: "visually-hidden" }, "Result"), verdict, body);
  container.hidden = false;
  container.focus();
  container.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}
