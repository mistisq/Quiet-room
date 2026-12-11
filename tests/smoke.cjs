const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { chromium } = require("playwright");

const url = process.env.QUIET_ROOM_URL || "http://127.0.0.1:3000/";
let browser;

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.QUIET_ROOM_CHROME });
});
after(async () => {
  await browser?.close();
});

test("compact mixer supports touch, keyboard and saved mixes", async () => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    await page.goto(url);
    assert.equal(await page.locator("button, input, select").count(), 12);
    assert.ok(await page.evaluate(() => document.querySelector("#share").getBoundingClientRect().bottom <= innerHeight));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);

    const timer = page.getByRole("combobox", { name: "Session duration" });
    await timer.tap();
    await page.getByRole("option", { name: "45 min" }).tap();
    assert.equal(await timer.getAttribute("aria-expanded"), "false");
    assert.equal(await page.locator("#duration-value").textContent(), "45 min");
    await timer.press("ArrowDown");
    await timer.press("End");
    await timer.press("Escape");
    assert.equal(await page.locator("#duration-value").textContent(), "45 min");
    await timer.press("ArrowDown");
    await timer.press("End");
    await timer.press("Enter");
    await page.reload();
    assert.equal(await page.locator("#duration-value").textContent(), "No Timer");

    const brown = page.getByRole("slider", { name: "Brown noise" });
    const box = await brown.boundingBox();
    await page.touchscreen.tap(box.x + 10, box.y + box.height / 2);
    assert.equal(await brown.inputValue(), "0");
    await brown.press("Space");
    assert.equal(await brown.inputValue(), "60");
    await brown.press("End");
    await page.getByRole("button", { name: "Focus", exact: true }).click();
    assert.equal(await brown.inputValue(), "100");

    // Reload immediately after a change to exercise the pagehide save.
    await brown.press("ArrowLeft");
    await page.reload();
    assert.equal(await brown.inputValue(), "99");
    await page.goto(new URL("#mix=invalid", url).href);
    await page.reload();
    assert.equal(await brown.inputValue(), "99");

    await page.getByRole("button", { name: "Warm Evening" }).click();
    assert.equal(await page.locator(".ambient-light").evaluate((element) => getComputedStyle(element).backgroundColor), "rgb(174, 111, 89)");
    assert.equal(await page.locator(".particles:visible").count(), 0);
  } finally {
    await context.close();
  }
});

test("audio starts on action, survives mood changes and pauses", async () => {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(url);
    assert.equal(await page.evaluate(() => audio.context), null);
    await page.getByRole("button", { name: "Start session" }).click();
    await page.getByRole("button", { name: "Pause" }).waitFor();

    const startedAt = await page.evaluate(() => session.started);
    const driftStartedAt = await page.locator(".particles.motes").evaluate((element) => element.getAnimations()[0].startTime);
    await page.getByRole("button", { name: "Rain & Night" }).click();
    await page.waitForFunction(() => {
      const light = getComputedStyle(document.querySelector(".ambient-light")).backgroundColor;
      return light !== "rgb(139, 119, 167)" && light !== "rgb(103, 129, 165)";
    });
    const interruption = await page.evaluate(() => {
      const light = document.querySelector(".ambient-light");
      const before = getComputedStyle(light).backgroundColor;
      document.querySelector('.mood[data-mood="warm"]').click();
      return {
        continuous: before === getComputedStyle(light).backgroundColor,
        motesVisible: getComputedStyle(document.querySelector(".particles.motes")).visibility === "visible",
      };
    });
    assert.deepEqual(interruption, { continuous: true, motesVisible: true });
    await page.waitForFunction(() => {
      return getComputedStyle(document.querySelector(".ambient-light")).backgroundColor === "rgb(174, 111, 89)"
        && Math.abs(audio.layers[1].gain.value - 0.88 * 0.1 ** 1.4) < 0.0001;
    });
    assert.equal(await page.locator(".particles.motes").evaluate((element) => element.getAnimations()[0].startTime), driftStartedAt);
    assert.equal(await page.evaluate(() => session.started), startedAt);
    assert.equal(await page.evaluate(() => audio.context.state), "running");
    await page.getByRole("button", { name: "Pause" }).click();
    await page.waitForFunction(() => audio.context.state === "suspended");

    await page.getByRole("button", { name: "Resume" }).click();
    await page.getByRole("button", { name: "Pause" }).waitFor();
    await page.evaluate(() => {
      session.started -= 24 * 60_000;
      updateClock();
    });
    await page.getByText("Winding down", { exact: true }).waitFor();
    assert.equal(await page.getByRole("progressbar").getAttribute("aria-valuetext"), "96% complete");
    assert.ok(await page.locator("#dusk-light").evaluate((element) => Number(element.style.opacity) >= 0.96));
    await page.evaluate(() => {
      session.started -= 2 * 60_000;
      updateClock();
    });
    await page.getByText("Session complete", { exact: true }).waitFor();
    assert.equal(await page.getByRole("progressbar").getAttribute("aria-valuetext"), "100% complete");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("plays the bundled recordings with a fallback for a missing track", async () => {
  const page = await browser.newPage();
  const paths = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith(".mp3")) paths.push(path.split("/").at(-1));
  });
  try {
    await page.addInitScript(() => {
      window.startedLoops = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.startedLoops.push({
          duration: this.buffer.duration,
          offset: this.loopStart,
          loop: this.loop,
        });
        return start.apply(this, args);
      };
    });
    await page.route("**/sounds/rain.mp3", (route) => route.abort());
    await page.goto(url);
    assert.deepEqual(paths, []);
    await page.getByRole("button", { name: "Start session" }).click();
    await page.getByRole("button", { name: "Pause" }).waitFor();
    assert.deepEqual(paths.sort(), ["brown-noise.mp3", "fireplace.mp3", "rain.mp3", "wind-lake.mp3"]);
    const loops = await page.evaluate(() => window.startedLoops);
    assert.equal(loops.length, 4);
    assert.ok(loops.every(({ loop }) => loop));
    assert.deepEqual(loops.map(({ duration }) => Math.floor(duration)), [34, 17, 47, 36]);
    assert.deepEqual(loops.map(({ offset }) => offset), [0.65, 0.12, 0.65, 0.65]);

    await page.unroute("**/sounds/rain.mp3");
    await page.reload();
    await page.getByRole("button", { name: "Start session" }).click();
    await page.getByRole("button", { name: "Pause" }).waitFor();
    const recorded = await page.evaluate(() => window.startedLoops);
    assert.deepEqual(recorded.map(({ duration }) => Math.floor(duration)), [34, 42, 47, 36]);
  } finally {
    await page.close();
  }
});
