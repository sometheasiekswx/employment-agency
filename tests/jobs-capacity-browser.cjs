const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit } = require(
  process.env.PLAYWRIGHT_PATH || "../frontend/node_modules/playwright",
);
const AxeBuilder = require("../frontend/node_modules/@axe-core/playwright").default;

(async () => {
  const base = process.env.TEST_URL;
  assert.equal(new URL(base).hostname, "127.0.0.1");
  const engine = process.env.BROWSER_ENGINE === "webkit" ? webkit : chromium;
  const browser = await engine.launch(engine === chromium ? { channel: process.env.BROWSER_CHANNEL || "chrome" } : {});
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 930 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    if (engine === chromium) await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
    const readClipboard = () => engine === chromium
      ? page.evaluate(() => navigator.clipboard.readText())
      : readClipboardByPaste();
    async function readClipboardByPaste() {
      // Paste through a real keyboard event to exercise WebKit without a
      // readText permission prompt. This field exists only in the test.
      await page.evaluate(() => {
        const field = document.createElement("textarea");
        field.setAttribute("aria-label", "Clipboard reader");
        field.style.position = "fixed";
        field.style.inset = "0 auto auto 0";
        document.body.append(field);
        field.focus();
      });
      const field = page.getByRole("textbox", { name: "Clipboard reader" });
      await field.press(process.platform === "darwin" ? "Meta+v" : "Control+v");
      const value = await field.inputValue();
      await field.evaluate((element) => element.remove());
      return value;
    }
    const aiPrompts = page.getByRole("button", { name: "AI prompts", exact: true });
    const filters = page.locator(".discover-filters > summary");
    const location = page.getByRole("combobox", { name: "Location", exact: true });
    const visualWidths = [1440, 390];
    async function checkNarrowJobsToolbar() {
      const toolbar = page.locator(".discover-toolbar");
      const views = toolbar.getByRole("group", { name: "Opportunity views" });
      const copy = toolbar.getByRole("button", { name: "Copy AI research prompt" });
      const form = toolbar.getByRole("search", { name: "Filter opportunities" });
      const search = page.getByRole("searchbox", { name: "Filter roles" });
      const resize = async (width) => {
        await page.setViewportSize({ width, height: 930 });
        await page.evaluate(() => new Promise(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))));
      };
      await resize(920);
      const [row, tabs, prompt, field, filter] = await Promise.all(
        [toolbar, views, copy, form, filters].map(control => control.boundingBox()),
      );
      const sameRow = (a, b) => a.y < b.y + b.height && b.y < a.y + a.height;
      assert.ok(sameRow(tabs, prompt) && tabs.x + tabs.width <= prompt.x + 1,
        "Jobs tabs and Copy share the first row without overlap at 920px");
      assert.ok(field.y >= Math.max(tabs.y + tabs.height, prompt.y + prompt.height) &&
        sameRow(field, filter), "Search and Filters share the second row");
      const gap = filter.x - (field.x + field.width);
      assert.ok(Math.abs(field.x - row.x) <= 1 && gap >= 0 && gap <= 16 &&
        Math.abs(filter.x + filter.width - row.x - row.width) <= 1,
        "Search fills the second row through to Filters");

      await views.getByRole("button", { name: "Applications" }).focus();
      for (const next of [copy, search, filters]) {
        await page.keyboard.press("Tab");
        assert.ok(await next.evaluate(node => node === document.activeElement),
          `Native Tab should focus ${next}`);
      }
      await search.focus();
      await page.keyboard.type("Engineer");
      await page.waitForURL(url => url.searchParams.get("q") === "Engineer");
      assert.ok(Math.abs((await form.boundingBox()).y - field.y) <= 1,
        "Entering a search keeps the 920px field in place");
      await page.keyboard.press("ArrowLeft");
      for (const width of [920, 1440, 920, 390, 920]) {
        await resize(width);
        assert.deepEqual(await search.evaluate(input =>
          [document.activeElement === input, input.value, input.selectionStart, input.selectionEnd]),
        [true, "Engineer", 7, 7], `Typing and resizing preserve search focus and caret at ${width}px`);
      }
      await form.getByRole("button", { name: "Clear search" }).click();
      await views.waitFor();
      assert.equal(await search.inputValue(), "");
      assert.ok(Math.abs((await form.boundingBox()).y - field.y) <= 1,
        "Clearing a search keeps the 920px field in place");
      assert.ok(await search.evaluate(input => input === document.activeElement),
        "Clearing the narrow search returns focus to the input");

      await resize(1024);
      await page.locator(".discover-card-open").first().click();
      await page.locator(".discover-inspector").waitFor();
      await search.click();
      await page.keyboard.type("Engineer", { delay: 20 });
      await page.waitForURL(url => url.searchParams.get("q") === "Engineer" && !url.searchParams.has("opportunity"));
      assert.ok(await search.evaluate(input => input === document.activeElement),
        "Typing into search keeps keyboard focus when the docked inspector closes");
      await form.getByRole("button", { name: "Clear search" }).click();
    }
    async function captureRowsAndCopy(board) {
      const trigger = page.getByRole("button", {
        name: board === "jobs" ? "Copy AI research prompt" : "Copy AI application prompt",
        exact: true,
      });
      const prompts = [];
      let desktopLocations;
      for (const width of visualWidths) {
        await page.setViewportSize({ width, height: 930 });
        const total = page.locator(".discover-filters .discover-result-count");
        assert.equal(await total.isVisible(), false);
        await filters.click();
        await total.waitFor();
        const locations = await location.locator("option").allTextContents();
        assert.ok(locations.includes("All locations"));
        if (width === 1440) desktopLocations = locations;
        else assert.deepEqual(locations, desktopLocations);
        await filters.click();
        if (width <= 900) {
          await aiPrompts.waitFor();
          assert.equal(await trigger.isVisible(), false);
          await aiPrompts.click();
        } else {
          const views = await page.getByRole("group", { name: "Opportunity views" }).boundingBox();
          const search = await page.getByRole("search", { name: "Filter opportunities" }).boundingBox();
          assert.ok(views.y < search.y + search.height && search.y < views.y + views.height,
            "Desktop views and search share one row");
        }
        await trigger.waitFor();
        if (board === "to-apply")
          await page.getByText("All To apply (3)", { exact: true }).waitFor();
        assert.match(await trigger.getAttribute("title"), /copy an AI instruction prompt/i);
        assert.ok((await trigger.boundingBox()).height >= 36);
        if (board === "jobs") {
          assert.equal(await page.getByText(/^Find 5 more companies ·/).isVisible(), false);
        }
        if (process.env.EA_COPY_SCREENSHOTS && engine === chromium) {
          fs.mkdirSync(process.env.EA_COPY_SCREENSHOTS, { recursive: true });
          await trigger.locator("../..").screenshot({
            path: path.join(process.env.EA_COPY_SCREENSHOTS, board + "-" + width + ".png"),
          });
        }
        prompts.push(await copyPrompt(trigger));
        if (width <= 900) await aiPrompts.click();
      }
      await page.setViewportSize({ width: 1440, height: 930 });
      return prompts;
    }
    async function copyPrompt(trigger) {
      const url = page.url();
      const buttonBefore = await trigger.boundingBox();
      const toolbar = page.locator(".discover-toolbar");
      const toolbarBefore = await toolbar.boundingBox();
      await trigger.click();
      const copied = page.getByRole("region", { name: "Notifications" })
        .getByText("Prompt copied to clipboard.", { exact: true });
      const fallback = page.getByRole("dialog", { name: "Agent instructions", exact: true });
      await copied.or(fallback).waitFor();
      assert.equal(await fallback.count(), 0, await fallback.textContent({ timeout: 100 }).catch(() => ""));
      assert.deepEqual(await trigger.boundingBox(), buttonBefore, "Copy feedback keeps the button in place");
      assert.deepEqual(await toolbar.boundingBox(), toolbarBefore, "Copy feedback keeps the toolbar in place");
      assert.equal(page.url(), url);
      await copied.waitFor({ state: "hidden", timeout: 10000 });
      return readClipboard();
    }
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
    );
    const initial = await (await page.request.get(base + "/api/state")).json();
    assert.match(initial.state._workspace.path, /ea-sqlite-browser-/);
    const action = async (name, data) => {
      const response = await page.request.post(base + "/api/" + name, {
        data,
        headers: { Origin: base, "X-Workspace-Token": initial.token },
      });
      assert.ok(response.ok(), await response.text());
      return (await response.json()).result;
    };
    const [first, second, third] = initial.state.jobs;
    const employer = second.employer;
    const employerId = second.company.id;
    const relate = (role, id) =>
      action("company-map", { job_id: role.id, employer_id: id, confirmed: true });
    const save = (role) => action("save-job", { id: role.id, saved: true });
    await relate(first, employerId);
    await relate(third, employerId);
    await save(first);
    await save(second);

    const makeRole = (title, company, location, slug, availability = "retrieved") =>
      action("job", {
        title, employer: company, location, availability,
        description: "Maintain fictional Python services.",
        requirements: ["Python services"],
        url: "https://employer.example.test/opportunities/" + slug,
      });
    const fourth = await makeRole("Senior Observability and Production Reliability Engineer",
      employer, "Berlin", "observability");
    const closed = await makeRole("Closed Systems Engineer", employer, "Berlin", "closed", "closed");
    await relate(fourth, employerId);
    await relate(closed, employerId);
    const otherName = "Fictional Harbour Partners International Engineering and Platform Services";
    const otherPending = await makeRole("Backend Engineer", otherName, "Toronto", "backend");
    const otherEmployer = await action("company-map", { job_id: otherPending.id, confirmed: true });
    await save(otherPending);
    const available = await makeRole("Data Platform Engineer", otherName, "Toronto", "data");
    await relate(available, otherEmployer.employer_id);

    const jobsUrl = base + "/discover/?view=jobs";
    const company = page.getByRole("region", { name: employer + " opportunities", exact: true });
    const role = (job) => page.getByRole("button", {
      name: "Assess " + job.title + " at " + job.employer,
      exact: true,
    });
    const compact = company.locator(".discover-compact-role");
    const change = company.getByRole("link", { name: "Change selections" });
    const chip = page.getByRole("button", { name: "Clear company filter: " + employer });
    const inspect = (job) => page.getByRole("dialog", { name: job.title, exact: true });
    await page.goto(jobsUrl);
    await company.getByText("2 of 2 selected", { exact: true }).waitFor();
    await checkNarrowJobsToolbar();
    for (const prompt of await captureRowsAndCopy("jobs")) {
      assert.match(prompt, /^Find at most 5 varied jobs that fit, from five additional eligible hiring companies/);
      assert.match(prompt, /at most 2 roles of one type/);
    }
    assert.equal(await compact.count(), 2);
    assert.equal(await company.getByText("2 of 2 selected", { exact: true }).count(), 1);
    assert.ok(await role(third).isVisible() && await role(fourth).isVisible());
    for (const job of [third, fourth]) {
      const listing = compact.getByRole("link", { name: `View listing for ${job.title} at ${job.employer}`, exact: true });
      assert.equal(await listing.getAttribute("href"), job.url);
      assert.equal((await listing.innerText()).trim(), "");
      assert.equal(await listing.getAttribute("title"), "View listing (opens in a new tab)");
      assert.ok(await listing.locator("svg").isVisible());
    }
    assert.equal(await company.getByRole("button", { name: "Apply later · " + fourth.title }).count(), 0);
    await company.getByText("This vacancy is closed or its deadline has passed").waitFor();
    assert.ok(await page.getByRole("button", { name: "Apply later · " + available.title }).isEnabled());

    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      const targets = await compact.locator(".discover-card-open").evaluateAll((buttons) => {
        const bounds = buttons.map(button => button.getBoundingClientRect());
        return bounds.every((box, index) =>
          box.height >= 44 && (!index || bounds[index - 1].bottom <= box.top));
      });
      assert.ok(targets, "compact role controls stay large and do not overlap");
      for (const row of await compact.all()) {
        // The board repacks one frame after a resize. Read the row in one step
        // so its parts are never measured in different frames.
        const [card, opener, listing] = await row.evaluate((element) =>
          [element, ...element.querySelectorAll(".discover-card-open, .discover-card-tools a")]
            .map((part) => part.getBoundingClientRect().toJSON()));
        assert.ok(card && opener && listing);
        const rightInset = card.x + card.width - (listing.x + listing.width);
        assert.ok(listing.x >= opener.x + opener.width && rightInset >= 0 && rightInset <= 24,
          `${width}px: the compact listing icon sits at the card's right edge`);
        assert.ok(listing.y < opener.y + opener.height && opener.y < listing.y + listing.height,
          `${width}px: the listing icon shares the compact role row`);
        const minimumTarget = width <= 1000 ? 44 : 32;
        assert.ok(listing.width >= minimumTarget && listing.height >= minimumTarget,
          `${width}px: the compact listing target is at least ${minimumTarget}px`);
      }
    }
    await page.setViewportSize({ width: 1440, height: 930 });
    if (engine === chromium) {
      const audit = await new AxeBuilder({ page }).include(".discover-stack-heading")
        .include(".discover-compact-role").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      assert.deepEqual(audit.violations.map(({ id }) => id), []);
    }
    const firstVisible = compact.locator(".discover-card-open").first();
    const firstTitle = (await firstVisible.locator("h3").innerText()).trim();
    const secondTitle = (await compact.locator("button h3").nth(1).innerText()).trim();
    const ordinaryTitles = await company.locator("article h3").allTextContents();
    const expectedSecond = ordinaryTitles[ordinaryTitles.indexOf(firstTitle) + 1];
    await firstVisible.focus();
    await firstVisible.press("Enter");
    await page.getByRole("dialog", { name: firstTitle, exact: true }).waitFor();
    await page.getByRole("button", { name: "Next opportunity" }).click();
    const nextInspector = page.getByRole("dialog", { name: expectedSecond, exact: true });
    await nextInspector.waitFor();
    await nextInspector.getByRole("button", { name: "Close opportunity details" }).click();
    await page.getByRole("dialog", { name: expectedSecond, exact: true }).waitFor({ state: "hidden" });
    assert.ok(await page.locator(".discover-card-open[aria-label]").evaluateAll(
      (buttons, title) => buttons.some(button => button === document.activeElement && button.querySelector("h3").textContent === title),
      expectedSecond,
    ));
    assert.notEqual(firstTitle, secondTitle);

    await page.getByRole("searchbox", { name: "Filter roles" }).fill(fourth.title);
    await role(fourth).waitFor();
    assert.equal(await compact.count(), 0);
    await page.getByRole("button", { name: "Clear search", exact: true }).click();
    await change.waitFor();
    assert.equal(await compact.count(), 2);
    await change.click();
    await chip.waitFor();
    await page.waitForURL(url => url.searchParams.get("employer") === employerId);
    assert.equal(new URL(page.url()).searchParams.has("q"), false);
    assert.ok(await chip.evaluate(button => button === document.activeElement));
    assert.ok(await role(first).isVisible() && await role(second).isVisible());
    assert.equal(await role(otherPending).count(), 0);
    await page.getByText("All To apply (3)", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Select", exact: true }).count(), 0);
    assert.equal(await page.locator(".discover-card input[type=checkbox]").count(), 0);
    const requests = [];
    const captureRequest = (request) => {
      if (request.method() === "POST") requests.push(new URL(request.url()).pathname);
    };
    page.on("request", captureRequest);
    const instructions = await captureRowsAndCopy("to-apply");
    page.off("request", captureRequest);
    assert.deepEqual(
      requests.filter((request) => request !== "/api/agent-application-status"),
      visualWidths.map(() => "/api/application-handoff"),
    );
    for (const prompt of instructions)
      for (const pending of [first, second, otherPending]) assert.ok(prompt.includes(pending.id));
    await page.goBack();
    await change.waitFor();
    assert.equal(await compact.count(), 2);
    await page.goForward();
    await chip.waitFor();

    await page.getByRole("button", { name: "Remove from To apply · " + first.title }).click();
    await role(first).waitFor({ state: "hidden" });
    await chip.click();
    await role(otherPending).waitFor();
    await page.getByRole("button", { name: "Jobs", exact: true }).click();
    await page.getByRole("button", { name: "Apply later · " + fourth.title }).waitFor();
    assert.equal(await compact.count(), 0);
    await role(fourth).click();
    await inspect(fourth).getByRole("link", { name: fourth.title, exact: true }).waitFor();
    assert.equal(await inspect(fourth).getByRole("link", { name: fourth.title, exact: true }).getAttribute("href"), fourth.url);
    assert.ok(await inspect(fourth).getByRole("button", { name: "Remove " + fourth.title }).isVisible());
    assert.deepEqual(errors, []);

    console.log("PASS: Jobs shows readable compact rows, exact employer navigation, scoped queue with all-pending instructions, and full cards after capacity is released.");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
