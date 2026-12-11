const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { chromium } = require("playwright");

test("download page serves both packages and links to the live browser app", async () => {
  const browser = await chromium.launch({ executablePath: process.env.QUIET_ROOM_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 700 } });
    const base = process.env.QUIET_ROOM_URL || "http://127.0.0.1:3000/";
    await page.goto(new URL("downloads/", base).href);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const checksums = await readFile(resolve(__dirname, "../downloads/SHA256SUMS.txt"), "utf8");

    for (const extension of ["apk", "exe"]) {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: `Download ${extension.toUpperCase()}` }).click(),
      ]);
      const filename = `quiet-room.${extension}`;
      assert.equal(download.suggestedFilename(), filename);
      const digest = createHash("sha256").update(await readFile(await download.path())).digest("hex");
      assert.ok(checksums.includes(`${digest}  ${filename}`));
    }

    const live = "https://quiet-rooms.pages.dev/";
    const link = page.getByRole("link", { name: "Browser Test" });
    assert.equal(await link.getAttribute("href"), live);
    await page.route(live, (route) => route.fulfill({ body: "Live browser app" }));
    await link.click();
    await page.waitForURL(live);
  } finally {
    await browser.close();
  }
});
