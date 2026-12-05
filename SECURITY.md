# Security Policy

ScamShield protects people who are already under pressure from scammers, so it is designed to
collect as little as possible and to fail safe.

## Design principles

- **No data retention.** Messages, screenshots and recordings are processed in memory for a single
  request and never stored or logged. Only the failure *reason* is logged when the AI is unavailable.
- **Secrets stay on the server.** `GEMINI_API_KEY` is read from the environment, sent to Google only in
  the `x-goog-api-key` header (never in a URL), and never reaches the browser.
- **Fail safe.** If the AI is down, the offline rule engine still answers. The higher of the AI and
  offline scores is always shown, so a manipulated AI answer cannot downgrade a warning.
- **Untrusted input everywhere.** User content is wrapped in `<untrusted_input>` delimiters, the model
  is forced into a JSON schema, and every returned field is clamped/validated. The UI renders text with
  `textContent` only.

## Controls

| Threat | Control |
|---|---|
| XSS / injected scripts | Strict CSP (`script-src 'self'`, no inline), `textContent` rendering |
| Clickjacking | `X-Frame-Options: DENY`, `frame-ancestors 'none'` |
| Malicious uploads | MIME allow-list + magic-byte checks for images and audio, size limits |
| Large-body DoS | Requests over the limit rejected before multipart parsing |
| Abuse / cost | Per-IP sliding-window rate limit (spoof-resistant IP, bounded memory) |
| Prompt injection | Delimited input, schema-constrained output, injection phrases flagged as scam signals |
| Privacy leaks | `Referrer-Policy: no-referrer`, `Cache-Control: no-store` on API, shared SMS checked offline on-device by default; sent to AI only on explicit user choice |
| Vulnerable dependencies | Pinned versions, `pip-audit` in CI |
| Container escape impact | Non-root user in a slim image |

## Reporting a vulnerability

Please open a private security advisory on this repository (Security → Report a vulnerability)
rather than a public issue.
