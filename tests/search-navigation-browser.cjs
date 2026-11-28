// Selected profiles and unsaved edits survive client-side search navigation.
const { chromium } = require(
  process.env.PLAYWRIGHT_PATH || "../frontend/node_modules/playwright",
);
const assert = require("node:assert/strict");
const { decideDialog } = require("./browser-dialog.cjs");

(async () => {
  const base = process.env.TEST_URL;
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chrome",
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    const errors = [];
    let rankings = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/rank") rankings++;
    });
    page.on("pageerror", (error) => errors.push(error.message));
    const response = await page.request.get(base + "/api/state");
    const original = await response.json();
    assert.match(
      original.state._workspace.path,
      /ea-concept-a-preview-/,
      "Refuse a personal workspace",
    );
    assert.equal(original.state._workspace.demo, true);
    const created = await page.request.post(base + "/api/profile", {
      headers: { Origin: base, "X-Workspace-Token": original.token },
      data: {
        name: "Secondary search fixture",
        roles: ["Engineer"],
        locations: ["Berlin"],
        hard: ["locations"],
        include_unknown: true,
        include_stretch: true,
      },
    });
    assert.equal(created.status(), 200, await created.text());
    const second = (await created.json()).result;
    assert.notEqual(second.id, original.state.profiles[0].id);

    await page.goto(base + "/discover/?view=all");
    await page.locator(".discover-filters > summary").click();
    await page
      .getByRole("combobox", { name: "Search profile", exact: true })
      .waitFor();
    await page
      .getByLabel("Search profile", { exact: true })
      .selectOption(second.id);
    await page.locator(".discover-filters > summary").click();
    await page.evaluate(() => {
      window.__searchNavigationSentinel = "same document";
    });
    const assertProfile = async () => {
      const context = page.getByLabel("Search profile", { exact: true });
      await context.waitFor({ state: "attached" });
      assert.equal(
        await page.getByLabel("Search profile", { exact: true }).inputValue(),
        second.id,
      );
      assert.equal(
        await page.evaluate(() => window.__searchNavigationSentinel),
        "same document",
        "Search must not reload the document and reset its provider",
      );
    };

    await page
      .getByRole("link", { name: "Add opportunities", exact: true })
      .click();
    await page.waitForURL(base + "/search/#add-opportunity");
    const importHeading = page.getByRole("heading", {
      name: "Add an opportunity",
      exact: true,
    });
    await importHeading.waitFor();
    await page.waitForFunction(
      () => document.activeElement?.id === "add-opportunity",
    );
    const importBounds = await importHeading.boundingBox();
    assert.ok(
      importBounds.y >= 0 && importBounds.y < 1000,
      "Add opportunities scrolls directly to import controls",
    );
    const jobUrl = page.getByLabel("Job URL with JobPosting structured data", {
      exact: true,
    });
    await jobUrl.fill("https://example.com/jobs/unsaved-fixture");
    const discoverLink = page.getByRole("link", {
      name: "Opportunities",
      exact: true,
    });
    await decideDialog(page, () => discoverLink.click(), false);
    assert.equal(new URL(page.url()).hash, "#add-opportunity");
    assert.equal(
      await jobUrl.inputValue(),
      "https://example.com/jobs/unsaved-fixture",
    );
    await decideDialog(page, () => discoverLink.click(), true);
    await page.waitForURL(base + "/discover/");
    await assertProfile();

    const localSearch = page.getByRole("searchbox", {
      name: "Filter roles",
      exact: true,
    });
    const sources = page.getByRole("group", {
      name: "Search sources",
      exact: true,
    });
    const clear = page.getByRole("button", {
      name: "Clear search",
      exact: true,
    });
    await localSearch.fill("Backend");
    await localSearch.press("Enter");
    await page.waitForURL(
      (url) =>
        url.pathname === "/discover/" &&
        url.searchParams.get("q") === "Backend",
    );
    await sources
      .getByRole("button", { name: /^All sources /, pressed: true })
      .waitFor();
    await clear.click();
    await assertProfile();

    await page
      .getByRole("button", { name: "Applications", exact: true })
      .click();
    await page.getByRole("button", { name: /^Submitted / }).click();
    await localSearch.fill("Cedarlight");
    await page.waitForURL(
      (url) =>
        url.searchParams.get("q") === "Cedarlight" &&
        url.searchParams.get("section") === "submitted",
    );
    await page
      .getByRole("button", { name: /Assess .* at Cedarlight/ })
      .waitFor();
    await sources.getByRole("button", { name: /^Applications 1$/ }).waitFor();
    await clear.click();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "To apply", exact: true }).click();
    await page.waitForURL((url) => url.searchParams.get("view") === "to-apply");
    assert.equal(await localSearch.isVisible(), false);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await localSearch.waitFor({ state: "visible" });
    assert.ok(
      await localSearch.evaluate((element) => element === document.activeElement),
      "One action opens and focuses mobile search",
    );
    const rankingsBeforeTyping = rankings;
    await localSearch.fill("");
    await localSearch.pressSequentially("DevOps", { delay: 40 });
    await page.waitForURL((url) => url.searchParams.get("q") === "DevOps");
    assert.equal(
      await localSearch.evaluate(
        (element) => element === document.activeElement,
      ),
      true,
      "live filtering retains the keyboard/input focus",
    );
    await page
      .getByRole("button", {
        name: "Assess DevOps Engineer at Northglass Works",
        exact: true,
      })
      .waitFor();
    assert.equal(
      rankings,
      rankingsBeforeTyping,
      "typing filters loaded rows without re-ranking",
    );
    await localSearch.press("Enter");
    await sources
      .getByRole("button", { name: /^All sources /, pressed: true })
      .waitFor();
    await clear.click();
    await assertProfile();

    await page.getByLabel(/workspace options/i).click();
    const add = page.getByRole("link", {
      name: "Add opportunities",
      exact: true,
    });
    assert.equal(
      await add.count(),
      1,
      "Discover has a single direct import link",
    );
    await page.keyboard.press("Escape");
    await add.click();
    await page.waitForURL(base + "/search/#add-opportunity");
    await page.waitForFunction(
      () => document.activeElement?.id === "add-opportunity",
    );

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page
      .getByRole("link", { name: "Career profile", exact: true })
      .click();
    await page
      .getByLabel("Name", { exact: true })
      .fill("Unsaved search fixture name");
    const globalSearch = page.locator(".workspace-search input[name=q]");
    await globalSearch.fill("Python");
    await decideDialog(page, () => globalSearch.press("Enter"), false);
    assert.equal(
      new URL(page.url()).pathname,
      "/career/",
      "Cancelling search navigation preserves the editing page",
    );
    assert.equal(
      await page.getByLabel("Name", { exact: true }).inputValue(),
      "Unsaved search fixture name",
    );
    const unchanged = await (
      await page.request.get(base + "/api/state")
    ).json();
    assert.equal(unchanged.state.identity.name, original.state.identity.name);

    const dialogs = [];
    const recordDialog = (dialog) => {
      dialogs.push(dialog.type());
    };
    page.on("dialog", recordDialog);
    await decideDialog(page, () => globalSearch.press("Enter"), true);
    await page.waitForURL(
      (url) =>
        url.pathname === "/discover/" && url.searchParams.get("q") === "Python",
    );
    await sources
      .getByRole("button", { name: /^All sources /, pressed: true })
      .waitFor();
    await clear.click();
    await assertProfile();
    page.off("dialog", recordDialog);
    assert.deepEqual(
      dialogs,
      ["confirm"],
      "Accepted SPA navigation asks once, without a second beforeunload prompt",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS: header and local search preserve the selected second profile; Enter uses SPA navigation; unsaved draft cancellation and one-time confirmation retain their boundaries.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
