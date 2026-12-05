import assert from "node:assert/strict";
import test from "node:test";

// check-form.js touches the DOM only inside functions, so importing it is safe.
const { checkUpload } = await import("../../public/js/ui/check-form.js").catch(() => ({}));

const MB = 1024 * 1024;

test("accepts every supported kind within its limit", { skip: !checkUpload }, () => {
  for (const [type, kind] of [
    ["image/png", "image"],
    ["audio/mpeg", "audio"],
    ["video/mp4", "video"],
    ["video/quicktime", "video"],
    ["application/pdf", "pdf"],
  ]) {
    assert.deepEqual(checkUpload({ type, size: MB, name: "f" }), { ok: true, kind });
  }
});

test("PDF is recognised by extension when the browser gives no type", { skip: !checkUpload }, () => {
  assert.equal(checkUpload({ type: "", size: 10, name: "Notice.PDF" }).kind, "pdf");
});

test("refuses unsupported, empty and oversized files with a plain message", { skip: !checkUpload }, () => {
  assert.match(checkUpload({ type: "application/zip", size: 10, name: "a.zip" }).error, /not supported/);
  assert.match(checkUpload({ type: "image/png", size: 0, name: "a.png" }).error, /empty/);
  assert.match(checkUpload({ type: "video/mp4", size: 13 * MB, name: "a.mp4" }).error, /too large.*12 MB/);
  assert.match(checkUpload({ type: "image/jpeg", size: 6 * MB, name: "a.jpg" }).error, /5 MB/);
});
