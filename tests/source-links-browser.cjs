// Production-export links through the local fixture, with no employer traffic.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium, devices, webkit } = require(
  process.env.PLAYWRIGHT_PATH || "../frontend/node_modules/playwright",
);

const base = process.env.TEST_URL;
assert.match(base || "", /^http:\/\/127\.0\.0\.1:\d+$/);
const listingUrl = "https://listing.example.com/jobs/cloud?ref=workspace";
const careersUrl = "https://company.example.com/team/careers";
const fallbackListing = "https://job-board.example.com/jobs/backend";
const fallbackCompany = new URL("/", fallbackListing).href;

async function checkSourceLinks(browser, profile, label) {
  const context = await browser.newContext(devices[profile]);
  try {
    const stateUrl = base + "/api/state";
    const { state } = await (await context.request.get(stateUrl)).json();
    assert.equal(state._workspace.demo, true);
    assert.equal(state.identity.name, "Alex Morgan");
    const cloud = state.jobs.find(
      (job) => job.employer === "Emberlane Systems",
    );
    const backend = state.jobs.find((job) => job.employer === "Bayform Labs");
    const savedListing = state.jobs.find((job) => job.employer === "Paperwell Studio");
    assert.ok(cloud && backend && savedListing, "The fictional roles must be available");

    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === base
        ? route.continue()
        : route.abort(),
    );
    await context.route(stateUrl, async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      Object.assign(
        data.state.jobs.find((job) => job.id === cloud.id),
        {
          url: listingUrl,
          careers_url: careersUrl,
        },
      );
      Object.assign(
        data.state.jobs.find((job) => job.id === backend.id),
        {
          url: fallbackListing,
          careers_url: "",
        },
      );
      data.state.jobs.find((job) => job.id === savedListing.id).url = "";
      await route.fulfill({ response, json: data });
    });
    for (const [url, heading] of [
      [listingUrl, "Fictional live listing"],
      [careersUrl, "Fictional careers site"],
      [fallbackCompany, "Fictional listing source"],
    ]) {
      await context.route(url, (route) =>
        route.fulfill({
          contentType: "text/html",
          headers: { "X-Frame-Options": "DENY" },
          body: `<h1>${heading}</h1>`,
        }),
      );
    }

    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base + "/discover/?view=jobs");
    const inspector = page.locator(".discover-inspector");

    const touch = devices[profile].hasTouch;
    const activate = (control) => touch ? control.tap() : control.click();
    async function assess(role) {
      await activate(page.getByRole("button", {
        name: `Assess ${role.title} at ${role.employer}`,
      }));
      await page.waitForURL(
        (url) => url.searchParams.get("opportunity") === role.id,
      );
    }

    async function openSource(link, url, heading) {
      const selected = page.url();
      const detailsOpen = await inspector.isVisible();
      assert.equal(await link.evaluate((anchor) => anchor.href), url);
      const [popup] = await Promise.all([
        page.waitForEvent("popup"),
        activate(link),
      ]);
      await popup.waitForURL(url);
      await popup.getByRole("heading", { name: heading }).waitFor();
      assert.equal(await popup.evaluate(() => window.opener === null), true);
      assert.equal(context.pages().length, 2);
      await popup.close();
      assert.equal(page.url(), selected);
      assert.equal(await inspector.isVisible(), detailsOpen);
      assert.equal(page.frames().length, 1);
      assert.equal(await page.locator(".discover-source-preview").count(), 0);
    }

    const card = page.locator(`article[data-job-id="${cloud.id}"]`);
    await card.waitFor();
    await card.scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(() => matchMedia("(hover: hover)").matches), !touch);
    assert.equal(await card.evaluate((node) => node.matches(":hover, :focus-within")), false);
    const listing = card.getByRole("link", {
      name: `View listing for ${cloud.title} at ${cloud.employer}`, exact: true,
    });
    const remove = card.getByRole("button", { name: `Remove ${cloud.title}`, exact: true });
    const save = card.getByRole("button", { name: `Apply later · ${cloud.title}`, exact: true });
    async function checkIcon(control, title) {
      assert.equal((await control.innerText()).trim(), "", `${title} shows only an icon`);
      assert.equal(await control.getAttribute("title"), title);
      const visible = await control.evaluate((node) => {
        const icon = node.querySelector("svg");
        const visibility = { opacityProperty: true, visibilityProperty: true };
        if (!icon?.checkVisibility(visibility)) return false;
        const iconBox = icon.getBoundingClientRect();
        const box = node.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return iconBox.width > 1 && iconBox.height > 1 && node.contains(hit);
      });
      assert.ok(visible, `${title} has a visible icon and a reachable target`);
    }
    await checkIcon(listing, "View listing (opens in a new tab)");
    await checkIcon(remove, "Remove role");
    await checkIcon(save, "Apply later");
    await openSource(listing, listingUrl, "Fictional live listing");

    await assess(cloud);
    const inspectorLink = (name) => inspector.getByRole("link", { name, exact: true });
    await openSource(inspectorLink(cloud.title), listingUrl, "Fictional live listing");
    await openSource(inspectorLink(cloud.employer), careersUrl, "Fictional careers site");
    assert.equal(await inspector.getByRole("link", { name: "View job listing", exact: true }).count(), 0);
    const close = inspector.getByRole("button", { name: "Close opportunity details" });
    await activate(close);
    await assess(backend);
    await openSource(
      inspectorLink(backend.employer),
      fallbackCompany,
      "Fictional listing source",
    );
    await activate(close);
    await inspector.waitFor({ state: "hidden" });
    const fallback = page.locator(`article[data-job-id="${savedListing.id}"]`).getByRole("button", {
      name: `View saved listing for ${savedListing.title} at ${savedListing.employer}`, exact: true,
    });
    await fallback.scrollIntoViewIfNeeded();
    await checkIcon(fallback, "View saved listing");
    await activate(fallback);
    await inspector.getByRole("heading", { name: savedListing.title, exact: true }).waitFor();
    assert.equal(context.pages().length, 1);
    assert.deepEqual(errors, []);
    console.log(
      `PASS ${label}: card controls are visible at rest, source links open separately, and a saved listing opens in details.`,
    );
  } finally {
    await context.close();
  }
}

(async () => {
  for (const [engine, profile, label] of [
    [chromium, "Desktop Chrome", "Desktop Chromium"],
    [chromium, "Pixel 7", "Android Chromium"],
    [webkit, "iPhone 15", "iPhone WebKit"],
  ]) {
    if (engine === webkit && !fs.existsSync(webkit.executablePath())) {
      console.log("SKIP iPhone WebKit: browser is not installed.");
      continue;
    }
    const browser = await engine.launch(
      engine === chromium ? { channel: process.env.BROWSER_CHANNEL || "chrome" } : {},
    );
    try {
      await checkSourceLinks(browser, profile, label);
    } finally {
      await browser.close();
    }
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
