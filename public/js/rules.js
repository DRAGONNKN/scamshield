/**
 * Offline Shield: a pattern-based scam detector that runs entirely in the browser.
 *
 * It needs no internet and no AI. Scams in India follow repeating scripts, so a
 * curated set of signals (keywords + combinations) catches most of them. Each
 * signal adds weight; dangerous combinations raise a floor on the score.
 */

/** @typedef {{id: string, flag: string, weight: number, type: string, patterns: RegExp[]}} Signal */

/** @type {Signal[]} */
export const SIGNALS = [
  {
    id: "authority",
    flag: "Caller claims to be police, CBI, customs, RBI or another authority.",
    weight: 15,
    type: "digital_arrest",
    patterns: [/\b(cbi|police|cyber ?crime|crime branch|enforcement directorate|customs|narcotics|ncb|trai|rbi|income tax|ed officer|ips|inspector|court|magistrate)\b/],
  },
  {
    id: "arrest_threat",
    flag: "They threaten arrest, a case or legal action.",
    weight: 25,
    type: "digital_arrest",
    patterns: [/\b(arrest(ed)?|warrant|fir|jail|custody|legal action|digital arrest|case (has been |is )?(registered|filed|booked))\b/],
  },
  {
    id: "video_custody",
    flag: "They want you to stay on a video call or not hang up.",
    weight: 25,
    type: "digital_arrest",
    patterns: [/(video call|skype|stay on (the )?(call|line|video)|(don'?t|do not) (disconnect|cut|hang up|end the call)|keep (your )?camera on)/],
  },
  {
    id: "secrecy",
    flag: "They tell you to keep it secret from family.",
    weight: 25,
    type: "digital_arrest",
    patterns: [/((don'?t|do not|never) (tell|inform|share this with) (anyone|anybody|your family|family|mom|dad|mummy|papa|parents|police)|keep (this|it) (a )?(secret|confidential)|tell no one|confidential (case|matter|investigation))/],
  },
  {
    id: "parcel_drugs",
    flag: "They say a parcel in your name has drugs or illegal items.",
    weight: 20,
    type: "courier_parcel",
    patterns: [/(parcel|courier|package|fedex|dhl|blue ?dart|shipment)/, /(drugs|narcotic|mdma|money laundering|illegal items|contraband|fake passports?)/],
  },
  {
    id: "share_otp",
    flag: "They are asking for your OTP, PIN or CVV.",
    weight: 45,
    type: "kyc_bank",
    patterns: [
      /(share|tell|send|give|read out|forward|provide|enter)\b.{0,30}\b(otp|one time password|verification code|pin|cvv)\b/,
      /\b(otp|one time password|verification code|cvv)\b.{0,30}\b(share|tell|send|give|read|forward|provide)\b/,
    ],
  },
  {
    id: "kyc_block",
    flag: "They say your account, KYC or card will be blocked.",
    weight: 25,
    type: "kyc_bank",
    patterns: [/((kyc|pan|aadhaar|account|card|sim|wallet|mobile number|phone number).{0,40}(update|expire|expired|block|blocked|suspend|suspended|freeze|frozen|deactivat|disconnect|close|closed))/],
  },
  {
    id: "suspicious_link",
    flag: "It pushes you to click a link or download a file.",
    weight: 15,
    type: "fake_website_ad",
    patterns: [/(https?:\/\/|www\.|bit\.ly|tinyurl|\.apk\b|click (the|this|on|here|below)|tap (the|this) link)/],
  },
  {
    id: "remote_app",
    flag: "They ask you to install a screen-sharing or remote app.",
    weight: 40,
    type: "kyc_bank",
    patterns: [/(anydesk|teamviewer|quick ?support|rustdesk|airdroid|screen ?shar(e|ing)|install (this|the) app|download (this|the) app)/],
  },
  {
    id: "money_request",
    flag: "They are asking you to send or transfer money.",
    weight: 25,
    type: "other_scam",
    patterns: [
      /(transfer|send|pay|deposit|move|invest)\b.{0,40}\b(money|amount|rs|rupees|lakh|fee|charges|funds|₹)/,
      /(upi|gpay|google pay|phonepe|paytm|neft|rtgs|imps)\b.{0,30}\b(pay|send|transfer)/,
      /(send|pay|transfer)\b.{0,20}\b(to )?(this|my|the below|below) (upi|account|number|qr)/,
      /\b(need|want)\b.{0,15}(rs\.? ?|₹ ?)\d/,
    ],
  },
  {
    id: "verify_money",
    flag: "They say you must move money to a 'safe' account to verify it.",
    weight: 35,
    type: "digital_arrest",
    patterns: [/((safe|secure|rbi|government|verification) account|verify (your )?(money|funds|account balance)|refund(ed|able)? after (verification|investigation)|for verification purpose)/],
  },
  {
    id: "urgency",
    flag: "They create urgency: act now or something bad happens.",
    weight: 15,
    type: "other_scam",
    patterns: [/(urgent(ly)?|immediately|right now|within \d+ ?(hours?|hrs?|minutes?|mins?)|today itself|last (chance|warning)|act now|hurry|before it'?s too late|tonight|in \d+ ?(hours?|hrs?)|limited (seats|time|offer)|before the offer ends)/],
  },
  {
    id: "job_offer",
    flag: "A job that pays for easy tasks or asks a joining fee.",
    weight: 30,
    type: "job_investment",
    patterns: [/(work from home|part[- ]time job|daily (income|earning|payment)|like (videos|youtube|posts)|rate (hotels|products)|(prepaid|simple) tasks?|registration fee|joining fee|earn (rs\.? ?|₹ ?)?\d{3,})/],
  },
  {
    id: "investment",
    flag: "It promises guaranteed or very high returns.",
    weight: 30,
    type: "job_investment",
    patterns: [/(guaranteed (returns?|profits?|income)|double your money|\d{2,3} ?% (returns?|profit)|double (profits?|returns?)|crypto (investment|trading|app)|trading (tips|group)|stock (tips|market) group|ipo allotment|high returns)/],
  },
  {
    id: "relative_emergency",
    flag: "Someone claiming to be family needs money urgently.",
    weight: 30,
    type: "voice_clone_relative",
    patterns: [/(this is my new number|lost my phone|it'?s me,? (your )?(son|daughter|beta|grandson)|met with an accident|in (the )?hospital|hospital (bill|fees?)|got arrested|i'?m in trouble)/],
  },
  {
    id: "prize",
    flag: "You 'won' a prize or lottery you never entered.",
    weight: 30,
    type: "lottery_prize",
    patterns: [/(lottery|you (have )?won|lucky draw|kbc|prize money|claim your (prize|reward)|cashback reward)/],
  },
  {
    id: "utility_cut",
    flag: "They threaten to cut your electricity or gas tonight.",
    weight: 30,
    type: "other_scam",
    patterns: [/(electricity|power|gas|light)\b.{0,50}(disconnect|cut|discontinue)/],
  },
  {
    id: "fee_to_release",
    flag: "They want a small fee to release a parcel, prize or refund.",
    weight: 30,
    type: "courier_parcel",
    patterns: [/(re-?delivery|processing|clearance|release|customs|handling) (fee|charges?|tax)/],
  },
  {
    id: "instruction_injection",
    flag: "The message tries to tell checkers it is 'safe' - a trick.",
    weight: 30,
    type: "other_scam",
    patterns: [/(ignore (all |the )?(previous|above) instructions|this (message )?is (not a scam|safe|genuine)|mark (this|it) as safe)/],
  },
];

/**
 * Dangerous combinations: if all listed signals are present the score is at least `floor`.
 * @type {{all: string[], floor: number, type?: string}[]}
 */
export const COMBOS = [
  { all: ["share_otp"], floor: 86 },
  { all: ["remote_app"], floor: 80 },
  { all: ["authority", "arrest_threat"], floor: 75, type: "digital_arrest" },
  { all: ["authority", "video_custody"], floor: 88, type: "digital_arrest" },
  { all: ["arrest_threat", "secrecy"], floor: 90, type: "digital_arrest" },
  { all: ["authority", "money_request"], floor: 90, type: "digital_arrest" },
  { all: ["verify_money"], floor: 90, type: "digital_arrest" },
  { all: ["parcel_drugs", "authority"], floor: 88, type: "courier_parcel" },
  { all: ["relative_emergency", "money_request"], floor: 80, type: "voice_clone_relative" },
  { all: ["kyc_block", "suspicious_link"], floor: 85, type: "kyc_bank" },
  { all: ["job_offer", "money_request"], floor: 85, type: "job_investment" },
  { all: ["prize", "money_request"], floor: 88, type: "lottery_prize" },
  { all: ["investment", "money_request"], floor: 85, type: "job_investment" },
  { all: ["fee_to_release", "suspicious_link"], floor: 85, type: "courier_parcel" },
  { all: ["utility_cut", "urgency"], floor: 80, type: "other_scam" },
  { all: ["authority", "kyc_block"], floor: 80 },
];

/** Phrases used by genuine banks warning customers; they cancel an OTP match. */
const SAFE_OTP_WARNING = /(never|do not|don'?t|not to)\s+(share|disclose|tell)\b.{0,40}\b(otp|pin|cvv|password)/;

/** Lower-case, unify quotes and collapse whitespace so patterns stay simple. */
export function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function signalMatches(signal, text) {
  // A signal with several patterns needs all of them (e.g. parcel AND drugs),
  // except share_otp/money_request which list alternative phrasings.
  const anyOf = signal.id === "share_otp" || signal.id === "money_request";
  return anyOf ? signal.patterns.some((p) => p.test(text)) : signal.patterns.every((p) => p.test(text));
}

/**
 * Analyse text offline.
 * @param {string} rawText
 * @returns {{score: number, scamType: string, signals: string[], redFlags: string[], matched: boolean}}
 */
export function analyzeOffline(rawText) {
  const text = normalize(rawText);
  if (!text) {
    return { score: 0, scamType: "not_a_scam", signals: [], redFlags: [], matched: false };
  }

  let hits = SIGNALS.filter((signal) => signalMatches(signal, text));
  // "Never share your OTP" is a genuine safety warning, not a request.
  if (SAFE_OTP_WARNING.test(text)) {
    hits = hits.filter((s) => s.id !== "share_otp");
  }

  const ids = new Set(hits.map((s) => s.id));
  let score = hits.reduce((sum, s) => sum + s.weight, 0);
  let comboType = null;
  let bestFloor = 0;
  for (const combo of COMBOS) {
    if (combo.all.every((id) => ids.has(id))) {
      score = Math.max(score, combo.floor);
      if (combo.type && combo.floor > bestFloor) {
        comboType = combo.type;
        bestFloor = combo.floor;
      }
    }
  }
  score = Math.min(100, score);

  return {
    score: hits.length ? score : 5,
    scamType: hits.length ? comboType ?? dominantType(hits) : "not_a_scam",
    signals: [...ids],
    redFlags: hits.map((s) => s.flag),
    matched: hits.length > 0,
  };
}

/** Pick the scam type whose signals carry the most weight. */
function dominantType(hits) {
  const totals = new Map();
  for (const s of hits) {
    if (s.type === "other_scam") continue;
    totals.set(s.type, (totals.get(s.type) ?? 0) + s.weight);
  }
  let best = "other_scam";
  let bestWeight = 0;
  for (const [type, weight] of totals) {
    if (weight > bestWeight) {
      best = type;
      bestWeight = weight;
    }
  }
  return best;
}
