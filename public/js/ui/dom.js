/** Shared UI state and a tiny query helper. */

export const $ = (selector) => document.querySelector(selector);

/** Current protection mode ("offline" | "ai" | "live") and the attached file, if any. */
export const state = { mode: "ai", file: null, sharedPending: false };
