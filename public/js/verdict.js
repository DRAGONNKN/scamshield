/**
 * Turns a risk score into a clear, plain-English verdict: stage, yes/no answers
 * and "do this now" steps. Shared by all three modes so the advice is consistent.
 */

export const STAGES = [
  { id: "safe", min: 0, max: 30, label: "Looks safe", icon: "✅", headline: "No common scam signs found" },
  { id: "caution", min: 31, max: 60, label: "Be careful", icon: "⚠️", headline: "Some warning signs - check before you act" },
  { id: "high", min: 61, max: 85, label: "High risk", icon: "🚩", headline: "This is likely a scam" },
  { id: "danger", min: 86, max: 100, label: "Scam", icon: "⛔", headline: "This is almost certainly a scam" },
];

export const SCAM_TYPE_LABELS = {
  digital_arrest: "Digital arrest / fake police",
  kyc_bank: "Fake bank / KYC scam",
  courier_parcel: "Courier / parcel scam",
  job_investment: "Fake job or investment",
  voice_clone_relative: "Fake relative / cloned voice",
  fake_website_ad: "Fake website or link",
  lottery_prize: "Fake prize / lottery",
  other_scam: "Scam pattern",
  not_a_scam: "No scam pattern found",
};

/** The five stages of a typical scam script, in order. */
export const SCRIPT_STAGE_LABELS = {
  none: "No scam script detected",
  approach: "1 of 5 - Approach",
  trust_building: "2 of 5 - Building trust",
  fear_and_pressure: "3 of 5 - Fear and pressure",
  isolation_secrecy: "4 of 5 - Isolating you / secrecy",
  money_or_data_request: "5 of 5 - Asking for money or data",
};

const SCRIPT_ORDER = ["none", "approach", "trust_building", "fear_and_pressure", "isolation_secrecy", "money_or_data_request"];

/** Which offline signals show that the scam script has reached each stage. */
const STAGE_SIGNALS = {
  money_or_data_request: ["money_request", "share_otp", "verify_money", "remote_app", "suspicious_link"],
  isolation_secrecy: ["secrecy", "video_custody"],
  fear_and_pressure: ["arrest_threat", "urgency", "kyc_block", "parcel_drugs", "utility_cut", "relative_emergency"],
  trust_building: ["authority", "job_offer", "investment", "prize"],
};

/** Furthest scam-script stage implied by the offline signals. */
export function scriptStageFromSignals(signals = []) {
  for (const stage of ["money_or_data_request", "isolation_secrecy", "fear_and_pressure", "trust_building"]) {
    if (STAGE_SIGNALS[stage].some((id) => signals.includes(id))) return stage;
  }
  return signals.length ? "approach" : "none";
}

/** The later of two scam-script stages. */
export function laterStage(a = "none", b = "none") {
  return SCRIPT_ORDER.indexOf(a) >= SCRIPT_ORDER.indexOf(b) ? a : b;
}

const HELPLINE_STEP = "Call 1930 (National Cyber Crime Helpline) or report at cybercrime.gov.in.";

const TYPE_TIPS = {
  digital_arrest: "Real police, CBI or courts never arrest anyone on a video call or ask for money.",
  kyc_bank: "Your bank will never ask for OTP, PIN or to install an app over a call.",
  courier_parcel: "Courier companies do not transfer calls to police. Hang up.",
  job_investment: "Real jobs never ask you to pay. Guaranteed returns do not exist.",
  voice_clone_relative: "Call your relative back on their OLD number before doing anything.",
  fake_website_ad: "Do not open the link. Type the official website address yourself.",
  lottery_prize: "You cannot win a lottery you never entered. Never pay to claim a prize.",
};

/** Clamp to an integer 0-100. */
export function clampScore(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
}

export function stageFor(score) {
  const s = clampScore(score);
  return STAGES.find((stage) => s >= stage.min && s <= stage.max) ?? STAGES[0];
}

/**
 * Clear answers to the questions a scared person actually asks.
 * Each answer is "NO", "CAREFUL" or "OK" with a one-line reason.
 */
export function answersFor(score, signals = []) {
  const s = clampScore(score);
  const has = (id) => signals.includes(id);
  return [
    {
      question: "Can I share my OTP / PIN?",
      answer: "NO",
      reason: "Never share an OTP or PIN with anyone - not even bank or police.",
    },
    {
      question: "Can I send money?",
      answer: s > 30 || has("money_request") ? "NO" : "CAREFUL",
      reason: s > 30 ? "Do not pay. This has scam warning signs." : "Only pay people you know, after checking yourself.",
    },
    {
      question: "Can I continue the call / chat?",
      answer: s > 60 ? "NO" : s > 30 ? "CAREFUL" : "OK",
      reason: s > 60 ? "Hang up or stop replying now." : s > 30 ? "Do not share anything. Verify on an official number." : "Stay alert and share nothing private.",
    },
    {
      question: "Can I click the link / install the app?",
      answer: s > 30 || has("suspicious_link") || has("remote_app") ? "NO" : "CAREFUL",
      reason: "Only open links and apps you went looking for yourself.",
    },
  ];
}

/** Step-by-step actions for the current stage. */
export function actionsFor(score, scamType) {
  const stage = stageFor(score).id;
  const tip = TYPE_TIPS[scamType];
  if (stage === "danger" || stage === "high") {
    return [
      "Stop now: hang up the call or stop replying.",
      "Do NOT pay, share OTP, or install any app.",
      ...(tip ? [tip] : []),
      "Tell a family member you trust - scammers want you to stay silent.",
      HELPLINE_STEP,
    ];
  }
  if (stage === "caution") {
    return [
      "Pause. Do not share OTP, PIN, Aadhaar or bank details.",
      "Call the company or person back on their official number.",
      ...(tip ? [tip] : []),
      "Ask a family member before you pay or click anything.",
    ];
  }
  return [
    "No common scam signs found - but stay alert.",
    "Never share OTP or PIN, even if the person sounds genuine.",
    "If they start asking for money or secrecy, check again.",
  ];
}

/**
 * Merge offline and AI results. Safety-first: the higher score wins, so the
 * AI can never talk the user out of a warning the offline rules raised.
 */
export function combineResults(offline, ai) {
  const offlineStage = scriptStageFromSignals(offline.signals);
  if (!ai) {
    return { ...offline, source: "offline", scriptStage: offlineStage };
  }
  const aiScore = clampScore(ai.risk_score);
  const score = Math.max(offline.score, aiScore);
  const aiType = ai.scam_type && ai.scam_type !== "not_a_scam" ? ai.scam_type : null;
  const scamType = aiType ?? (offline.matched ? offline.scamType : ai.scam_type ?? "not_a_scam");
  const flags = [...(ai.red_flags ?? []), ...offline.redFlags];
  const redFlags = [...new Set(flags)].slice(0, 8);
  return {
    score,
    scamType: score <= 30 && !offline.matched && !aiType ? "not_a_scam" : scamType,
    signals: offline.signals,
    redFlags,
    matched: offline.matched || aiScore > 30,
    source: "ai+offline",
    summary: ai.summary ?? "",
    transcript: ai.transcript ?? "",
    scriptStage: laterStage(ai.script_stage ?? "none", offlineStage),
    voice: ai.voice_signals ?? null,
  };
}
