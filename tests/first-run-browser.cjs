// Follow the local first-run guide against a fresh SQLite fixture, with no external requests.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium, webkit } = require("../frontend/node_modules/playwright");
const { default: AxeBuilder } = require("../frontend/node_modules/@axe-core/playwright");
const sample = require("../examples/workflow.json");
const origin = process.env.TEST_URL;
const output = "output/playwright/first-run";
const recording = process.env.EA_RECORD_FIRST_RUN === "1";

async function run() {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const engine = process.env.BROWSER_ENGINE === "webkit" ? webkit : chromium;
  const browser = await engine.launch({
    channel: engine === chromium ? process.env.BROWSER_CHANNEL || "chrome" : undefined,
    slowMo: recording ? 350 : 0,
  });
  try {
    const viewport = { width: 1280, height: 820 };
    const context = await browser.newContext({
      viewport,
      reducedMotion: "reduce",
      recordVideo: recording ? { dir: output, size: viewport } : undefined,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await context.route(/^https?:/, (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      errors.push("Unexpected request outside the local app");
      return route.abort();
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const link = (name) => page.getByRole("link", { name, exact: true });
    const shot = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${output}/${name}.png`, animations: "disabled" });
    };
    const visible = async (locator) => {
      await locator.waitFor();
      await page.waitForFunction((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return top >= 0 && bottom <= window.innerHeight;
      }, await locator.elementHandle(), { timeout: 5000 });
    };
    // Leave time to read the selected controls in the optional walkthrough.
    const hold = async (ms = 1400) => {
      if (recording) await page.waitForTimeout(ms);
    };
    page.setDefaultTimeout(12000);
    await page.goto(origin);
    await button("Use this workspace").waitFor();
    await hold();
    await button("Use this workspace").click();
    const steps = page.getByRole("region", { name: "Prepare your first application" });
    await steps.waitFor();
    assert.equal(await steps.getByRole("link").count(), 3);
    await page.mouse.move(0, 0);
    for (const size of [viewport, { width: 320, height: 720 }]) {
      await page.setViewportSize(size);
      const scan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      assert.deepEqual(scan.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]), []);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot(`steps-${size.width}`);
    }
    await page.setViewportSize(viewport);
    const next = steps.locator('[aria-current="step"]');
    assert.match(await next.innerText(), /Add your experience/);
    await next.focus();
    await hold();
    await page.keyboard.press("Enter");
    await visible(page.getByRole("heading", { name: "Build your career evidence", exact: true }));
    await page.getByLabel("Resume file").setInputFiles({
      name: "fictional-resume.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(sample.fact.text),
    });
    await hold();
    await button("Import for review").click();
    await button("Review master changes").click();
    await page.getByLabel("I reviewed the master changes").check();
    await hold();
    await button("Confirm master updates").click();
    await link("Add your name for the CV").click();
    await page.getByLabel("Name", { exact: true }).fill(sample.identity.name);
    await page.getByLabel("Email", { exact: true }).fill(sample.identity.email);
    await hold();
    await button("Save details").click();
    await link("Choose roles and locations").waitFor();
    await link("Opportunities").click();
    await steps.waitFor();
    assert.match(await next.innerText(), /Choose roles and locations/);
    await hold();
    await next.click();
    await visible(page.getByRole("heading", { name: "Search profiles" }));
    await page.getByLabel("Profile name").fill(sample.profile.name);
    await page.getByLabel("Target roles").fill("Engineer");
    await page.getByLabel("Locations in priority order").fill(sample.job.location);
    await hold();
    const stretch = page.getByRole("checkbox", { name: /Include stretch roles/ });
    const unknown = page.getByRole("checkbox", { name: /Prepare drafts when eligibility/ });
    assert.equal(await stretch.isChecked(), false);
    assert.equal(await unknown.isChecked(), false);
    await button("Save profile").click();
    await link("Add your first job").waitFor();
    await link("Opportunities").click();
    await steps.waitFor();
    assert.match(await next.innerText(), /Add a job/);
    await shot("progress");
    await hold();
    await next.click();
    await visible(page.getByRole("heading", { name: "Add an opportunity" }));
    await page.getByText("Paste an advert or add details manually", { exact: true }).click();
    await page.getByLabel("Job title", { exact: true }).fill(sample.job.title);
    await page.getByLabel("Employer", { exact: true }).fill(sample.job.employer);
    await page.getByLabel("Exact location").fill(sample.job.location);
    await page.getByLabel("Source URL", { exact: true }).fill(sample.job.url);
    await page.getByLabel("Paste the job advert").fill(sample.job.description);
    await page.getByLabel("Requirements —").fill(sample.job.requirements[0]);
    await hold();
    await button("Save job").click();
    await link("View saved role").waitFor();
    await hold();
    await link("View saved role").click();
    const editProfile = link(`Edit ${sample.profile.name}`);
    await editProfile.waitFor();
    assert.equal(await button("Prepare application").isDisabled(), true);
    const guidance = page.locator(".discover-preparation-note");
    assert.match(await guidance.innerText(), /Prepare drafts when eligibility/);
    assert.doesNotMatch(await guidance.innerText(), /Include stretch roles/);
    await shot("draft-checks");
    await hold(2400);
    if (!recording) {
      const requirement = sample.job.requirements[0];
      await button(`Add evidence for ${requirement}`).click();
      const evidence = page.getByLabel(`Supporting example for ${requirement}`);
      await evidence.fill("Unsaved example");
      let prompt;
      page.once("dialog", (dialog) => {
        prompt = dialog.message();
        return dialog.dismiss();
      });
      await editProfile.click();
      assert.equal(prompt, "Discard unsaved changes?");
      assert.equal(await evidence.inputValue(), "Unsaved example");
      await evidence.clear();
      await button(`Cancel evidence for ${requirement}`).click();
    }
    await editProfile.click();
    await visible(page.getByRole("heading", { name: "Search profiles" }));
    await unknown.check();
    assert.equal(await stretch.isChecked(), false);
    await hold();
    const saved = page.waitForResponse(origin + "/api/profile");
    await button("Save profile").click();
    assert.ok((await saved).ok());
    await link("Opportunities").click();
    await button(`Assess ${sample.job.title} at ${sample.job.employer}`).click();
    await hold();
    await button("Prepare application").click();
    await page.getByRole("img", { name: /^PDF page 1 of/ }).waitFor();
    await page.getByRole("heading", { name: "CV", exact: true }).evaluate((el) =>
      el.scrollIntoView({ block: "start" }),
    );
    if (recording) {
      await page.locator(".notification-card").first().waitFor({ state: "hidden" });
      await page.waitForTimeout(1800);
    }
    await shot("draft");
    const state = (await (await page.request.get(origin + "/api/state")).json()).state;
    assert.equal(state.profiles[0].include_stretch, false);
    assert.equal(state.profiles[0].include_unknown, true);
    assert.notEqual(state.jobs[0].eligibility, "confirmed");
    assert.deepEqual(state.applications.map((a) => a.status), ["draft"]);
    assert.equal(await steps.count(), 0);
    assert.deepEqual(errors, []);
    const video = page.video();
    await context.close();
    if (video) fs.renameSync(await video.path(), `${output}/first-run.webm`);
    console.log("First run passed. 320/1280px, keyboard, accessibility, resume, default settings, manual job, unresolved checks, PDF draft, zero submissions.");
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
