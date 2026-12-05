// Browser end-to-end tests. Locally they use the installed Chrome
// (PW_CHANNEL=chrome); CI installs Playwright's Chromium.
import { defineConfig } from "@playwright/test";

const PORT = 8790;
const python = process.env.PYTHON ?? "python";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: process.env.PW_CHANNEL || undefined,
    serviceWorkers: "allow",
  },
  webServer: {
    // No GEMINI_API_KEY: the AI is mocked per test with page.route().
    command: `${python} -m uvicorn app.main:app --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    env: { GEMINI_API_KEY: "" },
  },
});
