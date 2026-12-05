# 🛡️ ScamShield: Check a call or message before you act

**PromptWars x Quad Bengaluru: Fraud Shield: Fighting AI-Powered Scams**

ScamShield helps people in India **spot a scam during "the hook"**, the moment a scammer
builds trust and creates panic, and **stop it before any money or data is lost**.

It is built for the people scammers target most: elderly parents, first-time smartphone
users, students and job seekers. They are often scared and rushed, so ScamShield gives
**one clear answer in seconds**: a 0-100 risk score, a plain-English verdict, and direct
answers like **"Can I share my OTP? ❌ NO"**.

> Main focus: **digital arrest and impersonation scams** (fake police, CBI, customs, bank),
> plus courier, KYC, job/investment, fake relative / cloned voice and prize scams.

---

## Three layers of protection

| Mode | What it does | Needs internet? |
|---|---|---|
| 📴 **Offline Shield** | Built-in scam pattern engine: 18 signals + 12 dangerous combinations (e.g. *authority + video call*, *arrest + secrecy*, *safe-account transfer*). Runs fully in the browser. | **No**. Installable PWA, works offline |
| 🤖 **AI Deep Check** | Gemini analyses **text, chat screenshots or call recordings** (transcribes audio), returns risk score, scam type, scam-script stage, red flags and voice-clone signs. Always merged with Offline Shield. | Yes |
| 🎧 **Live Call Guard** | Put a phone / WhatsApp / Telegram call on **speaker**; ScamShield listens on a second device and updates a **live risk meter**: live captions → rules instantly, AI check every 15 s, speech-rhythm monitor. Loud alert, vibration and spoken warning at risk ≥ 70. | Yes (rules keep working on captions) |

Plus **📤 Share to ScamShield**: installed on Android, ScamShield appears in the phone's *Share* menu.
Long-press a suspicious SMS or WhatsApp message → Share → ScamShield, and it is checked instantly.
The shared text travels in the URL fragment (never sent to a server) and is checked by
**Offline Shield on the device only**. It goes to the AI only if the user then explicitly chooses AI Deep Check.

And **👨‍👩‍👧 Family Guardian**: save one trusted contact on the device; on high risk,
one tap sends them a WhatsApp/SMS alert. This breaks the scammer's *"don't tell anyone"* trap.

### The verdict

| Score | Stage | Meaning |
|---|---|---|
| 0-30 | ✅ Looks safe | No common scam signs, stay alert |
| 31-60 | ⚠️ Be careful | Verify on an official number before acting |
| 61-85 | 🚩 High risk | Likely a scam, stop |
| 86-100 | ⛔ Danger | Almost certainly a scam, hang up now |

Every result includes clear **YES/NO answers** (share OTP? send money? continue the call?
click the link?), **"Do this now"** steps, a **📞 Call 1930** button (National Cyber Crime
Helpline), **🔊 Read aloud**, and a **family alert**.

**Safety-first merging:** the higher of the AI and offline scores is always shown, so the AI
can never talk a user out of a warning the rules raised.

---

## Why not "intercept the call"?

WhatsApp/Telegram calls are end-to-end encrypted, phones do not let apps read other apps' call
audio, and intercepting communications is illegal. Live Call Guard instead listens only to what
the user's own speaker plays aloud, with the user's consent. Voice-clone detection is reported
as **warning signs, never proof**. No tool can reliably prove a voice is synthetic today.

---

## Architecture

```
Browser (vanilla JS, no framework, ~40 KB)
 ├─ app.js + ui/    small UI modules: tabs, check form, live panel, guardian, preferences
 ├─ rules.js        Offline Shield pattern engine (pure, unit-tested)
 ├─ verdict.js      score → stage, YES/NO answers, actions, safety-first merge
 ├─ live.js         Live Call Guard (mic → captions + 15 s AI chunks + rhythm)
 ├─ audio.js        any recording → 16 kHz mono WAV (6x smaller uploads)
 ├─ family.js       Family Guardian (localStorage only)
 └─ sw.js           service worker: app shell cached for offline use
          │  POST /api/analyze (multipart: text + optional image/audio)
          ▼
FastAPI on Google Cloud Run
 ├─ main.py         validation, size/type/magic-byte checks, rate limit
 ├─ security.py     CSP + security headers, sliding-window rate limiter
 ├─ gemini.py       Gemini REST call (JSON schema output) + defensive parsing
 └─ prompts.py      system prompt with Indian scam patterns + response schema
```

## Security

- Gemini API key only in server environment variables; never sent to the browser or committed.
- **No storage**: messages, screenshots and recordings are processed in memory and never logged or saved. API responses are `Cache-Control: no-store`.
- Strict **Content-Security-Policy** (no inline scripts, no third-party code), `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, HSTS, and a Permissions-Policy that allows only the microphone.
- Input validation: text ≤ 5,000 chars, image ≤ 5 MB, audio ≤ 10 MB, MIME allow-list and **magic-byte checks** for images.
- **Prompt-injection hardening**: user content is wrapped in `<untrusted_input>` tags, the model is told to treat it as data, output is forced into a JSON schema, and every field is clamped and validated. "Ignore previous instructions / this is safe" text is itself flagged as a scam signal.
- Upload **magic-byte checks for images and audio** (WAV, OGG, MP3, AAC, WebM, M4A).
- Latest framework versions; **`pip-audit` reports no known vulnerabilities** and runs in CI. See [SECURITY.md](SECURITY.md).
- Per-IP rate limiting (20 requests/min, spoof-resistant client IP, bounded memory), oversized requests rejected before parsing, API docs disabled, non-root Docker user.
- Output is rendered with `textContent` only, so no HTML injection (XSS-safe).

## Accessibility

- Large 18px base text, **A−/A+ text size**, **high-contrast mode** (saved per device).
- Verdicts use **colour + icon + words**, never colour alone. WCAG AA contrast.
- Full keyboard support: skip link, WAI-ARIA tabs with arrow keys, visible focus ring.
- Screen readers: landmarks, labelled fields, `aria-live` results, `role="meter"` live risk meter, `role="alert"` warnings.
- **🎤 Speak instead** (voice typing) and **🔊 Read aloud** for users who struggle to type or read.
- Audited in the browser: no text below 4.5:1 contrast, no unlabelled controls, no tap targets under 40px.
- `aria-busy` while checking; a `<noscript>` fallback still tells users to hang up and call 1930.
- 48px+ touch targets, mobile-first layout, `prefers-reduced-motion` respected, simple plain English.

## Efficiency

- One Gemini call per check over a pooled, reused HTTPS connection; low temperature, JSON-schema output (no retries or parsing loops).
- Live Call Guard skips AI calls for silent chunks (less than 1.5 s of speech).
- Offline rules answer instantly before any network call.
- Audio is resampled in the browser to 16 kHz mono WAV before upload.
- Gzip compression and ETag revalidation for static files (unchanged files cost a tiny 304).
- No front-end framework or build step; tiny static assets; plain `httpx` instead of a heavy SDK; slim Docker image.

## Testing

```bash
# Python API tests (validation, media checks, body limits, rate limiting, AI fallback, parsing)
python -m venv .venv && .venv/Scripts/pip install -r requirements-dev.txt   # Windows
.venv/Scripts/python -m pytest -q

# Front-end unit tests (rule engine, verdicts, guardian, live-guard cancellation)
npm test

# Browser journeys + axe-core WCAG 2.1 AA scan (Playwright)
npx playwright install chromium && npm run test:e2e
```

**133 tests**, all run on every push by GitHub Actions with `ruff` lint and a `pip-audit` dependency scan:

- **69 Python** (95% coverage, CI fails below 90%): including chunked uploads with no Content-Length,
  fake WebP/PNG files, oversized image dimensions, spoofed `X-Forwarded-For` and bad config values.
- **50 JavaScript unit tests**: including "a late AI reply after Stop is ignored" and "only one live chunk in flight".
- **14 browser tests**: offline check, AI success, AI down (503) fallback, keyboard-only tabs, a shared SMS
  staying on the device, file upload, microphone denied / unsupported, starting with no internet
  (service worker), saved preferences, and **axe-core finds 0 WCAG A/AA violations** on 3 screens.

Test fixtures cover real scam scripts, a genuine bank "never share your OTP" message (must **not** be flagged), and prompt-injection text.

## Run locally

```bash
cp .env.example .env          # add GEMINI_API_KEY (https://aistudio.google.com/apikey)
pip install -r requirements.txt
GEMINI_API_KEY=... uvicorn app.main:app --reload --port 8080
```

Without a key the site still works in **Offline Shield** mode.

## Deploy (Google Cloud Run)

```bash
gcloud run deploy scamshield --source . --region asia-south1 \
  --allow-unauthenticated --set-env-vars GEMINI_API_KEY=YOUR_KEY
```

## If you already paid

Call **1930** immediately, call your bank to block the card/UPI, and report at
[cybercrime.gov.in](https://cybercrime.gov.in) and [Sanchar Saathi (Chakshu)](https://sancharsaathi.gov.in).

## Future scope

Guardian push notifications with accounts, Indian-language support, a share-target so users can
"share" an SMS straight into ScamShield, and an on-device voice-clone model.

## Deploy on Render (free)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/DRAGONNKN/scamshield)

`render.yaml` builds the Docker image, checks `/api/health`, and asks for `GEMINI_API_KEY` privately in the
Render dashboard (it is never stored in git). Without a key the app still works with Offline Shield.

## Deploying safely

- The in-memory rate limiter is per instance. Cap instances (`gcloud run deploy --max-instances 3`) so the
  total stays bounded; for a public launch put Cloud Armor or API Gateway rate limits in front.
- `TRUSTED_PROXY_HOPS` (default 1, Cloud Run's front end) says how many proxies append to `X-Forwarded-For`.
  Set `0` when the app is exposed directly, so the header is ignored and cannot be spoofed.
- The rate limiter tracks at most 10,000 clients and evicts the oldest, so memory stays bounded.
- Invalid settings never crash startup: they fall back to safe defaults with a warning in the logs.
