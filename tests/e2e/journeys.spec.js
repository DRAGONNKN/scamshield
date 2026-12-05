// Real user journeys in a real browser: offline check, AI success and
// fallback, keyboard use, share-to-app privacy, uploads, microphone errors,
// offline start-up and an automated accessibility (axe-core) scan.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const AI_DANGER = {
  analysis: {
    risk_score: 93,
    scam_type: "digital_arrest",
    script_stage: "isolation_secrecy",
    red_flags: ["Caller says you are under digital arrest"],
    summary: "This is a digital arrest scam.",
    transcript: "",
    voice_signals: { synthetic_voice_likelihood: 0, observations: [] },
  },
};

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
});

test("offline check of a fake-police script gives a clear scam verdict", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: /Offline Shield/ }).click();
  await page.getByRole("button", { name: "Fake police call" }).click();
  await page.getByRole("button", { name: /Check now/ }).click();

  const result = page.locator("#result");
  await expect(result).toContainText("This is almost certainly a scam");
  await expect(result).toContainText("Digital arrest / fake police");
  await expect(result.getByText("Can I share my OTP / PIN?")).toBeVisible();
  await expect(result.getByRole("link", { name: "Call 1930" })).toHaveAttribute("href", "tel:1930");
  await expect(result).toContainText("Offline Shield");
});

test("a normal message is marked safe", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Normal message" }).click();
  await page.getByRole("button", { name: /Check now/ }).click();
  await expect(page.locator("#result")).toContainText("No common scam signs found");
});

test("AI result is merged with offline rules and shows the scam-script stage", async ({ page }) => {
  await page.route("**/api/analyze", (route) => route.fulfill({ json: AI_DANGER }));
  await page.goto("/");
  await page.getByLabel(/Paste the message/).fill("Sir, CBI here. Stay on the call.");
  await page.getByRole("button", { name: /Check now/ }).click();

  const result = page.locator("#result");
  await expect(result).toContainText("93");
  await expect(result).toContainText("This is a digital arrest scam.");
  await expect(result).toContainText("4 of 5");
  await expect(result).toContainText("AI Deep Check + Offline Shield");
});

test("when the AI is down the offline result is shown with a notice", async ({ page }) => {
  await page.route("**/api/analyze", (route) =>
    route.fulfill({ status: 503, json: { detail: "AI check is unavailable right now." } }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Bank KYC SMS" }).click();
  await page.getByRole("button", { name: /Check now/ }).click();
  const result = page.locator("#result");
  await expect(result).toContainText("AI check unavailable");
  await expect(result).toContainText("Fake bank / KYC scam");
});

test("mode tabs work with the keyboard (arrow keys)", async ({ page }) => {
  await page.goto("/");
  const aiTab = page.getByRole("tab", { name: /AI Deep Check/ });
  await aiTab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /Live Call Guard/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: /Start listening/ })).toBeVisible();
  await page.keyboard.press("Home");
  await expect(page.getByRole("tab", { name: /Offline Shield/ })).toBeFocused();
});

test("a shared SMS is checked on the device only - nothing is sent to the server", async ({ page }) => {
  let apiCalls = 0;
  await page.route("**/api/analyze", (route) => {
    apiCalls += 1;
    return route.fulfill({ json: AI_DANGER });
  });
  const sms = "Your parcel has drugs. Customs officer: police will arrest you";
  await page.goto(`/#shared=${encodeURIComponent(sms)}`);

  await expect(page.locator("#result")).toContainText("Courier / parcel scam");
  await expect(page.locator("#result")).toContainText("nothing was sent anywhere");
  await expect(page).toHaveURL(/\/$/); // fragment removed from the address bar
  expect(apiCalls).toBe(0);
});

test("attaching a screenshot shows its name and sends it to the AI", async ({ page }) => {
  let contentType = "";
  await page.route("**/api/analyze", (route) => {
    contentType = route.request().headers()["content-type"] ?? "";
    return route.fulfill({ json: AI_DANGER });
  });
  await page.goto("/");
  await page.locator("#attachment").setInputFiles({
    name: "chat.png",
    mimeType: "image/png",
    buffer: Buffer.from("89504e470d0a1a0a", "hex"),
  });
  await expect(page.locator("#attach-name")).toContainText("Attached: chat.png");
  await page.getByRole("button", { name: /Check now/ }).click();
  await expect(page.locator("#result")).toContainText("93");
  expect(contentType).toContain("multipart/form-data");
});

test("microphone permission denied is explained", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
  await page.goto("/");
  await page.getByRole("tab", { name: /Live Call Guard/ }).click();
  await page.getByRole("button", { name: /Start listening/ }).click();
  await expect(page.locator("#live-status")).toContainText("Microphone permission was denied");
});

test("browsers without microphone support get a clear message", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", { value: undefined });
  });
  await page.goto("/");
  await page.getByRole("tab", { name: /Live Call Guard/ }).click();
  await page.getByRole("button", { name: /Start listening/ }).click();
  await expect(page.locator("#live-status")).toContainText("cannot use the microphone");
});

test("the app starts and checks messages with no internet (service worker)", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // let the worker control and cache the page
  await page.evaluate(() => navigator.serviceWorker.ready);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("#network-status")).toContainText("You are offline");
  await page.getByRole("tab", { name: /Offline Shield/ }).click();
  await page.getByRole("button", { name: "Job offer" }).click();
  await page.getByRole("button", { name: /Check now/ }).click();
  await expect(page.locator("#result")).toContainText("Fake job or investment");
  await context.setOffline(false);
});

test("text size and high contrast preferences persist", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Make text larger" }).click();
  await page.getByRole("button", { name: "High contrast" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/high-contrast/);
  await expect(page.getByRole("button", { name: "High contrast" })).toHaveAttribute("aria-pressed", "true");
});

for (const state of ["home page", "danger result", "live panel"]) {
  test(`no accessibility violations (axe-core): ${state}`, async ({ page }) => {
    await page.goto("/");
    if (state === "danger result") {
      await page.getByRole("button", { name: "Fake police call" }).click();
      await page.getByRole("tab", { name: /Offline Shield/ }).click();
      await page.getByRole("button", { name: /Check now/ }).click();
      await expect(page.locator("#result")).toBeVisible();
    }
    if (state === "live panel") await page.getByRole("tab", { name: /Live Call Guard/ }).click();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  });
}

test("a PDF (fake notice) can be uploaded and checked", async ({ page }) => {
  let body = "";
  await page.route("**/api/analyze", (route) => {
    body = route.request().postDataBuffer()?.toString("latin1") ?? "";
    return route.fulfill({ json: AI_DANGER });
  });
  await page.goto("/");
  await expect(page.getByText("Upload a file to check")).toBeVisible();
  await page.locator("#attachment").setInputFiles({
    name: "arrest-warrant.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF"),
  });
  await expect(page.locator("#attach-name")).toContainText("arrest-warrant.pdf");
  await page.getByRole("button", { name: /Check now/ }).click();
  await expect(page.locator("#result")).toContainText("93");
  expect(body).toContain("application/pdf");
});

test("an oversized video is refused before upload with a clear message", async ({ page }) => {
  await page.goto("/");
  await page.locator("#attachment").setInputFiles({
    name: "call.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.alloc(13 * 1024 * 1024),
  });
  await expect(page.locator("#attach-name")).toContainText("too large");
  await expect(page.getByRole("button", { name: "Remove file" })).toBeHidden();
});

test("offline mode explains that files need AI Deep Check", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: /Offline Shield/ }).click();
  await expect(page.locator("#attach-offline-note")).toBeVisible();
  await expect(page.locator("#attach-group")).toBeHidden();
});
