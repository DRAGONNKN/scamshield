/** Small client for the ScamShield API, with a timeout so the UI never hangs. */

const TIMEOUT_MS = 30000;

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/**
 * @param {{text?: string, file?: Blob|null, fileName?: string, mode?: "check"|"live", signal?: AbortSignal}} input
 * @returns {Promise<object>} the `analysis` object from the server
 */
export async function analyzeWithAI({ text = "", file = null, fileName = "upload", mode = "check", signal } = {}) {
  const form = new FormData();
  form.append("text", text);
  form.append("mode", mode);
  if (file) form.append("file", file, fileName);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  // Let the caller cancel too (e.g. Live Guard stopped while a chunk is in flight).
  const cancel = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const response = await fetch("/api/analyze", { method: "POST", body: form, signal: controller.signal });
    if (!response.ok) {
      let detail = "AI check is unavailable right now.";
      try {
        detail = (await response.json()).detail ?? detail;
      } catch {
        /* non-JSON error body */
      }
      throw new ApiError(detail, response.status);
    }
    return (await response.json()).analysis;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (signal?.aborted) throw new ApiError("Cancelled.", -1);
    throw new ApiError("Could not reach the AI. Showing offline result.", 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
