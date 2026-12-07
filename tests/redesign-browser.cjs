// Production UI checks; run only through the disposable local fixture.
const { chromium, webkit } = require(
  process.env.PLAYWRIGHT_PATH || "../frontend/node_modules/playwright",
);
const AxeBuilder =
  require("../frontend/node_modules/@axe-core/playwright").default;
const assert = require("node:assert/strict");
const { decideDialog } = require("./browser-dialog.cjs");
const fs = require("node:fs");

const primaryNavigation = (page) =>
  page.getByRole("navigation", { name: "Workspace sections", exact: true });
const primaryLink = (page, name) =>
  primaryNavigation(page).getByRole("link", { name, exact: typeof name === "string" });
const currentLink = (navigation) =>
  navigation.getByRole("link").and(navigation.locator('[aria-current="page"]'));
const primaryBounds = (page) =>
  primaryNavigation(page)
    .getByRole("link")
    .evaluateAll((links) =>
      links.map((link) => link.getBoundingClientRect().toJSON()),
    );
const opportunityViews = (page) =>
  page.getByRole("group", { name: "Opportunity views", exact: true });
const preferencesLink = (page) =>
  primaryLink(page, "Search preferences");
const workspaceOptions = (page) => page.getByLabel(/workspace options/i);
// Let Next finish prefetching before the test replaces the entire document.
const openPage = (page, url) => page.goto(url, { waitUntil: "networkidle" });
const hoverLayer = (group) => group.locator(".nav-hover");
const pressedView = (group) => group.getByRole("button", { pressed: true });
const bounds = (group, role) =>
  group
    .getByRole(role)
    .evaluateAll((controls) =>
      controls.map((control) => control.getBoundingClientRect().toJSON()),
    );

async function assertCurrentSelection(current) {
  await current.waitFor();
  assert.equal(
    await current.count(),
    1,
    "There is exactly one current control",
  );
  const style = await current.evaluate((control) => {
    const css = getComputedStyle(control);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const pixel = canvas.getContext("2d");
    pixel.fillStyle = css.backgroundColor;
    pixel.fillRect(0, 0, 1, 1);
    return {
      fill: css.backgroundColor,
      rgba: Array.from(pixel.getImageData(0, 0, 1, 1).data),
      radius: css.borderRadius,
      inDock: Boolean(control.closest('[data-dock-expanded="false"] .workspace-nav')) &&
        matchMedia("(max-width: 900px)").matches,
      underline: getComputedStyle(control.querySelector(".nav-label"), "::after").borderBottomWidth,
      forcedColors: matchMedia("(forced-colors: active)").matches,
      outline: css.outlineStyle,
      border: css.borderStyle,
    };
  });
  assert.equal(style.radius, style.inDock ? "999px" : "8px",
    "Selection follows its navigation control shape");
  assert.equal(style.underline, "0px", "Selection does not underline the label");
  const [red, green, blue, alpha] = style.rgba;
  if (style.forcedColors) {
    assert.ok(
      alpha > 0 || style.outline !== "none" || style.border !== "none",
      "Forced colors preserves a visible selection",
    );
  } else {
    assert.ok(
      blue > red && red > green && alpha > 0,
      `The whole current control has a visible lavender fill (${style.fill})`,
    );
  }
  return style.fill;
}

async function awaitHover(layer, target) {
  const box = await target.boundingBox();
  await layer.evaluate(
    (node, target) =>
      new Promise((resolve, reject) => {
        const started = performance.now();
        let last = "";
        let stable = 0;
        const sample = () => {
          const style = getComputedStyle(node);
          const rect = node.getBoundingClientRect();
          const position = JSON.stringify([
            rect.x,
            rect.y,
            rect.width,
            rect.height,
          ]);
          const centered =
            Math.abs(rect.x + rect.width / 2 - target.x - target.width / 2) <
              2 &&
            Math.abs(rect.y + rect.height / 2 - target.y - target.height / 2) <
              2;
          stable =
            centered && Number(style.opacity) > 0.95 && position === last
              ? stable + 1
              : 0;
          last = position;
          if (stable >= 2) return resolve();
          if (performance.now() - started > 3000)
            return reject(
              new Error("The hover surface did not settle at the target"),
            );
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }),
    box,
  );
}

async function awaitNoHover(page, group) {
  const layer = hoverLayer(group);
  await layer.waitFor({ state: "attached" });
  const handle = await layer.elementHandle();
  try {
    await page.waitForFunction((node) => {
      const style = getComputedStyle(node);
      return style.visibility === "hidden" || Number(style.opacity) <= 0.01;
    }, handle);
  } finally {
    await handle.dispose();
  }
}

async function moveWhileGliding(page, layer, destination, vertical) {
  const from = await layer.boundingBox();
  const center = vertical ? from.y + from.height / 2 : from.x + from.width / 2;
  const end = vertical
    ? destination.y + destination.height / 2
    : destination.x + destination.width / 2;
  assert.ok(
    Math.abs(center - end) > 10,
    "Hover targets are far enough apart to measure the glide",
  );

  const progress = layer.evaluate(
    (node, { vertical, center, end }) =>
      new Promise((resolve) => {
        const started = performance.now();
        const sample = () => {
          const rect = node.getBoundingClientRect();
          const position = vertical
            ? rect.y + rect.height / 2
            : rect.x + rect.width / 2;
          const ratio = (position - center) / (end - center);
          if (ratio > 0.05 && ratio < 0.95) return resolve(true);
          if (performance.now() - started > 1500) return resolve(false);
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }),
    { vertical, center, end },
  );
  await page.mouse.move(
    destination.x + destination.width / 2,
    destination.y + destination.height / 2,
  );
  assert.ok(
    await progress,
    "The shared hover surface paints an intermediate position",
  );
}

async function checkHover(
  page,
  group,
  role,
  current,
  first,
  farthest,
  interruption,
) {
  const layer = hoverLayer(group);
  const previous = await bounds(group, role);
  const currentText = await current.textContent();
  assert.equal(
    await layer.count(),
    1,
    "The group has one shared hover surface",
  );
  assert.equal(
    await group.locator("canvas").count(),
    0,
    "Navigation does not render to canvas",
  );
  await awaitNoHover(page, group);
  const activeFill = await assertCurrentSelection(current);
  await current.hover();
  await awaitHover(layer, current);
  assert.equal(
    await assertCurrentSelection(current),
    activeFill,
    "The current tile stays lavender while hovered",
  );
  await first.hover();
  await awaitHover(layer, first);
  const style = await layer.evaluate((node) => {
    const css = getComputedStyle(node);
    return {
      background: css.backgroundColor,
      radius: css.borderRadius,
      pointerEvents: css.pointerEvents,
    };
  });
  const gray = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(
    style.background,
  );
  assert.ok(gray, "The hover surface has a visible gray fill");
  const channels = gray.slice(1, 4).map(Number);
  assert.ok(
    Math.max(...channels) - Math.min(...channels) <= 10 &&
      Number(gray[4] ?? 1) > 0,
    "Hover stays gray",
  );
  assert.equal(style.radius, "8px");
  assert.equal(
    style.pointerEvents,
    "none",
    "Hover cannot intercept links or buttons",
  );

  const firstBox = await first.boundingBox();
  const destination = await farthest.boundingBox();
  const adjacent = group.getByRole(role).nth(1);
  const adjacentBox = await adjacent.boundingBox();
  const centerX = firstBox.x + firstBox.width / 2;
  const centerY = firstBox.y + firstBox.height / 2;
  const vertical =
    Math.abs(centerX - adjacentBox.x - adjacentBox.width / 2) < 2;
  const firstEnd = vertical
    ? firstBox.y + firstBox.height
    : firstBox.x + firstBox.width;
  const nextStart = vertical ? adjacentBox.y : adjacentBox.x;
  const gapCenter = (firstEnd + nextStart) / 2;
  assert.ok(nextStart > firstEnd, "Adjacent controls have a gap to cross");
  await page.mouse.move(
    vertical ? centerX : gapCenter,
    vertical ? gapCenter : centerY,
  );
  const stayedVisible = await layer.evaluate(
    (node) =>
      new Promise((resolve) => {
        let frames = 0;
        const sample = () => {
          if (Number(getComputedStyle(node).opacity) < 0.95)
            return resolve(false);
          if (++frames === 6) return resolve(true);
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }),
  );
  assert.ok(
    stayedVisible,
    "The hover surface stays painted across a narrow gap",
  );
  await moveWhileGliding(page, layer, adjacentBox, vertical);
  await awaitHover(layer, adjacent);
  await moveWhileGliding(page, layer, destination, vertical);
  await interruption.hover();
  await awaitHover(layer, interruption);
  assert.equal(
    await current.textContent(),
    currentText,
    "Hover preserves the current selection",
  );
  assert.equal(
    await assertCurrentSelection(current),
    activeFill,
    "Hovering another item preserves the current tile",
  );
  assert.deepEqual(
    await bounds(group, role),
    previous,
    "Hover does not move the hit targets",
  );
  const groupBox = await group.boundingBox();
  const blankStart = vertical ? groupBox.y : destination.x + destination.width;
  const blankEnd = vertical ? firstBox.y : groupBox.x + groupBox.width;
  assert.ok(
    blankEnd - blankStart >= 16,
    "The group has a materially blank area",
  );
  const blankCenter = (blankStart + blankEnd) / 2;
  await page.mouse.move(
    vertical ? centerX : blankCenter,
    vertical ? blankCenter : centerY,
  );
  await awaitNoHover(page, group);
  await interruption.hover();
  await awaitHover(layer, interruption);
  await page.mouse.move(
    destination.x + destination.width / 2,
    destination.y + destination.height / 2,
  );
  await page.mouse.move(0, 0);
  await awaitNoHover(page, group);
  assert.deepEqual(
    await bounds(group, role),
    previous,
    "Pointer leave does not move the hit targets",
  );
}

async function checkCompactNavigation(page, width) {
  const dock = await page.locator(".workspace-header").boundingBox();
  const navigation = await primaryNavigation(page).boundingBox();
  const { height, width: viewportWidth } = await page.evaluate(() => ({
    height: innerHeight,
    width: document.documentElement.clientWidth,
  }));
  assert.ok(
    navigation.x >= 0 && navigation.x + navigation.width <= viewportWidth,
    `Primary navigation remains within ${width}px`,
  );
  assert.ok(
    Math.abs(dock.y + dock.height - (height - 10)) <= 1 &&
      dock.x >= 12 && viewportWidth - dock.x - dock.width >= 12 &&
      dock.width <= 448 &&
      dock.height <= 96 &&
      navigation.y >= dock.y &&
      navigation.y + navigation.height <= height + 1,
    `The centered pill dock floats clear of the edges at ${width}px`,
  );
  const links = await primaryBounds(page);
  assert.equal(links.length, 5);
  assert.ok(
    links.every((target) => Math.abs(target.y - links[0].y) < 1),
    `The five navigation destinations share one row at ${width}px`,
  );
  for (const target of links) {
    assert.ok(
      target.width >= 44 &&
        target.height >= 44 &&
        target.left >= 0 &&
        target.right <= viewportWidth,
      `Touch target at ${width}px`,
    );
  }
}

async function checkViewSpacing(page, width) {
  const buttons = await opportunityViews(page)
    .getByRole("button")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().toJSON()),
    );
  assert.equal(buttons.length, 3);
  for (const [index, button] of buttons.entries()) {
    assert.ok(
      button.width >= 44 && button.height >= 44,
      `Opportunity view touch target at ${width}px`,
    );
    if (index === 0) continue;
    const previous = buttons[index - 1];
    assert.ok(
      Math.abs(button.y - previous.y) <= 1,
      `Opportunity views share one row at ${width}px`,
    );
    assert.ok(
      button.x - previous.right >= -1 && button.x - previous.right <= 24,
      `Opportunity views remain adjacent without overlap at ${width}px`,
    );
  }
}

(async () => {
  const url = process.env.TEST_URL;
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.notEqual(new URL(url).port, "8766", "Never use the private workspace");
  const usesWebKit = process.env.BROWSER_ENGINE === "webkit";
  const output = usesWebKit
    ? "output/playwright/redesign/webkit"
    : "output/playwright/redesign";
  const review = usesWebKit ? output : ".impeccable/review";
  const browser = usesWebKit
    ? await webkit.launch()
    : await chromium.launch({
        channel: process.env.BROWSER_CHANNEL || "chrome",
      });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const initial = await (await page.request.get(url + "/api/state")).json();
    assert.ok(
      initial.state._workspace.path.includes(
        "employment-agency-folder-browser-",
      ),
      "Refuse a real workspace",
    );
    const token = initial.token;
    async function action(operation, body) {
      const response = await page.request.post(url + "/api/" + operation, {
        data: body,
        headers: { Origin: url, "X-Workspace-Token": token },
      });
      assert.equal(response.status(), 200, await response.text());
      return (await response.json()).result;
    }
    await action("workspace-settings", { setup_complete: true });
    await action("identity", {
      name: "Alex Morgan",
      email: "alex@example.test",
    });
    const fact = await action("fact", {
      text: "Built reliable Python APIs and integration tests.",
      category: "experience",
    });
    await action("confirm", { id: fact.id });
    const profile = await action("profile", {
      name: "Engineering",
      roles: ["Engineer"],
      locations: ["Toronto"],
      hard: ["roles", "locations"],
      include_unknown: true,
      include_stretch: true,
    });
    const job = await action("job", {
      title: "Software Engineer",
      employer: "Fictional Systems",
      location: "Toronto",
      description: "Build Python APIs",
      requirements: ["Python APIs"],
    });
    const application = await action("local-package", {
      profile_id: profile.id,
      job_id: job.id,
    });
    fs.mkdirSync(output, { recursive: true });
    fs.mkdirSync(review, { recursive: true });
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const [route, title] of [
        ["/discover/?view=all", "Opportunities"],
        ["/discover/?view=applications", "Opportunities"],
        ["/career/", "Career profile"],
        ["/search/", "Search preferences"],
        ["/history/", "History"],
        ["/settings/", "Settings"],
      ]) {
        await openPage(page, url + route);
        const heading = page.getByRole("heading", {
          name: title,
          exact: true,
          level: 1,
        });
        await heading.waitFor();
        assert.ok(
          (await heading.boundingBox()).height >= 20,
          `${route} has a visible page title at ${width}px`,
        );
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
          `${route} overflow at ${width}`,
        );
        const routePath = new URL(url + route).pathname;
        const primary = primaryNavigation(page);
        const current = currentLink(primary);
        assert.equal(await primary.getByRole("link").count(), 5);
        if (width <= 900 && route === "/discover/?view=all") {
          await checkCompactNavigation(page, width);
        }
        assert.equal(await current.count(), 1, "One current workspace link");
        assert.equal(await current.getAttribute("href"), routePath);
        if (routePath === "/discover/") {
          await checkViewSpacing(page, width);
          if (width <= 390) {
            const add = page.getByRole("link", {
              name: "Add opportunities",
              exact: true,
            });
            const hitArea = await add.boundingBox();
            assert.ok(
              hitArea.width >= 44 && hitArea.height >= 44,
              `Direct import target at ${width}px`,
            );
            assert.equal(
              await add.getAttribute("href"),
              "/search/#add-opportunity",
            );
          }
        }
        if (width <= 900 && routePath === "/search/") {
          const options = workspaceOptions(page);
          const masthead = page.locator(".workspace-topbar");
          const add = masthead.getByRole("link", {
            name: "Add opportunities",
            exact: true,
          });
          await options.press("Enter");
          await add.waitFor();
          assert.equal(
            await add.getAttribute("href"),
            "/search/#add-opportunity",
          );
          assert.equal(await current.getAttribute("href"), routePath);
          await add.focus();
          await page.keyboard.press("Escape");
          await add.waitFor({ state: "hidden" });
          assert.ok(
            await options.evaluate((node) => document.activeElement === node),
          );
        }
        const violations = (
          await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
            .analyze()
        ).violations;
        assert.deepEqual(
          violations.map((v) => ({
            id: v.id,
            nodes: v.nodes.map((n) => n.target),
          })),
          [],
          `${route} accessibility at ${width}`,
        );
        if (width === 1440) {
          const name = route.includes("view=applications")
            ? "applications"
            : routePath.split("/")[1];
          await page.screenshot({
            path: `${output}/${name}-desktop.png`,
          });
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openPage(
      page,
      `${url}/discover/?view=applications&section=active&application=${application.id}&panel=activity`,
    );
    await page
      .getByRole("heading", {
        name: "Software Engineer",
        exact: true,
        level: 2,
      })
      .waitFor();
    assert.equal(
      await page
        .locator(".workspace-header")
        .evaluate((node) => getComputedStyle(node).backgroundColor),
      "rgb(23, 24, 25)",
    );
    assert.equal(
      await page
        .locator("body")
        .evaluate((node) => getComputedStyle(node).backgroundColor),
      "rgb(30, 31, 33)",
    );
    assert.equal(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue("--accent")
          .trim(),
      ),
      "#c994f3",
    );
    assert.match(
      await page
        .locator("body")
        .evaluate((node) => getComputedStyle(node).fontFamily),
      /Inter/,
    );
    assert.equal(
      await page.locator(".review-pane button[value=reviewed]").count(),
      0,
      "Reviewed action moved into the status tag",
    );
    await page
      .getByRole("button", { name: "Draft — switch to Reviewed", exact: true })
      .waitFor();
    const tokenColour = async (token) =>
      page.evaluate((token) => {
        const probe = document.createElement("span");
        probe.style.color = `var(${token})`;
        document.body.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      }, token);
    const confirmationColors = await page
      .locator(".review-pane .record-submission")
      .evaluate((button) => {
        const style = getComputedStyle(button);
        return [style.backgroundColor, style.color];
      });
    assert.deepEqual(confirmationColors, [
      await tokenColour("--confirm-bg"),
      await tokenColour("--confirm-ink"),
    ]);
    const luminance = (color) => {
      const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
      assert.ok(rgb, `Expected an opaque RGB color: ${color}`);
      const [red, green, blue] = rgb.slice(1).map((value) => {
        const channel = Number(value) / 255;
        return channel <= 0.04045
          ? channel / 12.92
          : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const [background, foreground] = confirmationColors.map(luminance);
    assert.ok(
      (background + 0.05) / (foreground + 0.05) >= 4.5,
      "Dark appearance uses readable dark text on the confirmation fill",
    );
    assert.equal(
      await page.getByRole("button", { name: "Reject", exact: true }).count(),
      0,
      "Removal replaces the separate rejection action",
    );
    const removeRole = { name: "Remove Software Engineer", exact: true };
    assert.equal(
      await page
        .locator(".discover-inspector-toolbar")
        .getByRole("button", removeRole)
        .count(),
      0,
      "Role removal stays away from the workbench's Close button",
    );
    await page
      .locator(".discover-inspector-footer")
      .getByRole("button", removeRole)
      .waitFor();
    await page.screenshot({ path: `${review}/desktop.png` });
    const navigation = primaryNavigation(page);
    const career = primaryLink(page, /^(?:Profile, )?Career profile$/);
    const opportunities = primaryLink(page, /^(?:Roles, )?Opportunities$/);
    const history = primaryLink(page, "History");
    const settings = primaryLink(page, "Settings");
    await openPage(page, url + "/discover/");
    const views = opportunityViews(page);
    await views.waitFor();
    const jobs = views.getByRole("button", { name: "Jobs", exact: true });
    const toApply = views.getByRole("button", {
      name: "To apply",
      exact: true,
    });
    const applications = views.getByRole("button", {
      name: "Applications",
      exact: true,
    });

    assert.equal(
      await page
        .getByRole("link", { name: "Add opportunities", exact: true })
        .evaluate((cta) => getComputedStyle(cta).borderRadius),
      "8px",
      "The primary action and navigation hover share an 8px corner radius",
    );
    await checkHover(
      page,
      navigation,
      "link",
      currentLink(navigation),
      opportunities,
      settings,
      history,
    );
    await checkHover(
      page,
      views,
      "button",
      pressedView(views),
      jobs,
      applications,
      toApply,
    );
    const before = await primaryBounds(page);
    await career.click();
    await page.waitForURL(url + "/career/");
    await assertCurrentSelection(currentLink(navigation));
    assert.equal(
      await currentLink(navigation).getAttribute("href"),
      "/career/",
    );
    assert.deepEqual(
      await primaryBounds(page),
      before,
      "Selecting a route keeps the same hit targets",
    );
    await history.click();
    await page.waitForURL(url + "/history/");
    await opportunities.click();
    await page.waitForURL(url + "/discover/");
    await page.goBack();
    await page.waitForURL(url + "/history/");
    assert.equal(
      await currentLink(navigation).getAttribute("href"),
      "/history/",
    );
    await page.goForward();
    await page.waitForURL(url + "/discover/");
    assert.equal(
      await currentLink(navigation).getAttribute("href"),
      "/discover/",
    );

    const viewsBefore = await bounds(views, "button");
    await toApply.click();
    await page.waitForURL((url) => url.searchParams.get("view") === "to-apply");
    await views
      .getByRole("button", { name: "To apply", exact: true, pressed: true })
      .waitFor();
    await assertCurrentSelection(pressedView(views));
    assert.deepEqual(
      await bounds(views, "button"),
      viewsBefore,
      "Selecting a view keeps the same hit targets",
    );

    await jobs.hover();
    await awaitHover(hoverLayer(views), jobs);
    for (const width of [
      900, 901, 719, 720, 414, 390, 376, 375, 350, 320, 1440,
    ]) {
      await page.setViewportSize({ width, height: 1000 });
      await checkViewSpacing(page, width);
      const desktopEdge = page.getByRole("separator", {
        name: "Workspace navigation",
        exact: true,
      });
      if (width <= 900) {
        await checkCompactNavigation(page, width);
        await desktopEdge.waitFor({ state: "hidden" });
        assert.equal(
          await preferencesLink(page).locator(".nav-label").innerText(),
          "Search",
          "The slim dock displays Search with the Search preferences accessible name",
        );
      } else {
        await desktopEdge.waitFor();
        assert.equal(
          await preferencesLink(page).locator(".nav-label").innerText(),
          "Search preferences",
        );
      }
      assert.equal(await preferencesLink(page).getAttribute("href"), "/search/");
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
        `Hover and responsive changes cannot make the page overflow at ${width}px`,
      );
    }
    await page.mouse.move(0, 0);
    await awaitNoHover(page, views);
    const skip = page.getByRole("link", { name: "Skip to content", exact: true });
    const handle = page.getByRole("button", { name: "Expand workspace navigation", exact: true });
    // macOS WebKit's Option-Tab includes links in sequential keyboard focus.
    const tabKey =
      usesWebKit && process.platform === "darwin" ? "Alt+Tab" : "Tab";
    for (const width of [719, 720, 900]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      await skip.focus();
      for (const target of [handle, opportunities, career, preferencesLink(page), history, settings]) {
        await page.keyboard.press(tabKey);
        assert.ok(
          await target.evaluate((control) => control === document.activeElement),
          `Keyboard order follows the dock at ${width}px`,
        );
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });

    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [group, from, to] of [
      [navigation, opportunities, settings],
      [views, jobs, applications],
    ]) {
      const layer = hoverLayer(group);
      await from.hover();
      await awaitHover(layer, from);
      await to.hover();
      assert.equal(
        await layer.evaluate((node) => node.getAnimations().length),
        0,
        "Reduced motion disables hover transitions",
      );
      await awaitHover(layer, to);
    }
    await applications.press("Space");
    await page.waitForURL(
      (url) => url.searchParams.get("view") === "applications",
    );
    await assertCurrentSelection(pressedView(views));
    await career.press("Enter");
    await page
      .getByRole("heading", { name: "Your details", exact: true })
      .waitFor();
    await assertCurrentSelection(currentLink(navigation));
    assert.equal(
      await currentLink(navigation).getAttribute("href"),
      "/career/",
    );
    await page
      .getByLabel("Name", { exact: true })
      .fill("Unsaved synthetic draft");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    const popupPromise = context.waitForEvent("page");
    await opportunities.click({ modifiers: [modifier] });
    const popup = await popupPromise;
    await popup.waitForURL(url + "/discover/");
    await popup.close();
    assert.equal(
      await currentLink(navigation).getAttribute("href"),
      "/career/",
    );
    await decideDialog(page, () => opportunities.click(), false);
    assert.ok(
      page.url().endsWith("/career/"),
      "Draft guard cancelled navigation",
    );
    await assertCurrentSelection(currentLink(navigation));
    assert.equal(
      await currentLink(navigation).getAttribute("href"),
      "/career/",
    );
    await decideDialog(page, () => opportunities.click(), true);
    await page
      .getByRole("heading", {
        name: "Software Engineer",
        exact: true,
        level: 3,
      })
      .waitFor();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: "networkidle" });
    await page
      .getByRole("heading", {
        name: "Software Engineer",
        exact: true,
        level: 3,
      })
      .waitFor();
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await page.screenshot({ path: `${review}/mobile.png` });
    await page.setViewportSize({ width: 320, height: 900 });
    await checkCompactNavigation(page, 320);
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll("body *")]
        .filter((n) => n.getBoundingClientRect().right > innerWidth + 1)
        .map((n) => ({
          tag: n.tagName,
          cls: n.className,
          width: n.getBoundingClientRect().width,
          right: n.getBoundingClientRect().right,
        })),
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      "200% text overflow: " + JSON.stringify(overflow),
    );
    for (const target of await primaryBounds(page)) {
      assert.ok(
        target.left >= 0 &&
          target.right <= 320 &&
          target.width >= 44 &&
          target.height >= 44,
        "Enlarged navigation keeps every destination within reach",
      );
    }
    await primaryLink(page, "Settings").focus();
    const mobileSettings = await primaryLink(page, "Settings").boundingBox();
    assert.ok(
      mobileSettings.x >= 0 && mobileSettings.x + mobileSettings.width <= 320,
    );
    assert.ok(
      await primaryLink(page, "Settings").evaluate((link) =>
        link.matches(":focus-visible"),
      ),
    );
    await page.evaluate(() => (document.documentElement.style.fontSize = ""));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page
      .getByRole("separator", { name: "Workspace navigation", exact: true })
      .waitFor();
    await page.locator(".rail-context").waitFor();
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    const disclosure = page.locator(".rail-context summary");
    await disclosure.press("Enter");
    await page.locator(".rail-context details[open]").waitFor();
    const collisions = await page
      .locator(".rail-context dl > div")
      .evaluateAll((rows) =>
        rows
          .filter((row) => {
            const term = row.querySelector("dt").getBoundingClientRect();
            const value = row.querySelector("dd").getBoundingClientRect();
            return (
              term.left < value.right &&
              value.left < term.right &&
              term.top < value.bottom &&
              value.top < term.bottom
            );
          })
          .map((row) => row.textContent),
      );
    assert.equal(
      await page.locator(".rail-context dl > div:visible").count(),
      4,
    );
    assert.deepEqual(
      collisions,
      [],
      "Enlarged sidebar labels and values must not collide",
    );
    const rail = page.locator(".workspace-header");
    await rail.getByRole("link", { name: "Settings", exact: true }).focus();
    const settingsBox = await rail
      .getByRole("link", { name: "Settings", exact: true })
      .boundingBox();
    assert.ok(
      settingsBox.y >= 0 && settingsBox.y + settingsBox.height <= 900,
      "All rail destinations remain reachable by keyboard with enlarged text",
    );
    await page.evaluate(() => (document.documentElement.style.fontSize = ""));
    await page
      .getByRole("button", {
        name: "Color theme: Dark. Switch to Light",
        exact: true,
      })
      .click();
    await page.waitForFunction(
      () => document.documentElement.dataset.theme === "light",
    );
    await assertCurrentSelection(currentLink(navigation));
    await assertCurrentSelection(pressedView(views));
    const lightResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    assert.deepEqual(
      lightResults.violations.map(({ id, nodes }) => [
        id,
        nodes.map((node) => node.target),
      ]),
      [],
      "Light desktop accessibility",
    );
    if (!usesWebKit) {
      await page.emulateMedia({
        reducedMotion: "no-preference",
        forcedColors: "active",
      });
      await history.click();
      await page.waitForURL(url + "/history/");
      await assertCurrentSelection(currentLink(navigation));
      await opportunities.click();
      await page.waitForURL(url + "/discover/");
      await toApply.press("Enter");
      await views
        .getByRole("button", { name: "To apply", exact: true, pressed: true })
        .waitFor();
      await assertCurrentSelection(pressedView(views));
    }

    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    try {
      const phonePage = await phone.newPage();
      await openPage(phonePage, url + "/discover/");
      const phoneNav = primaryNavigation(phonePage);
      const phoneViews = opportunityViews(phonePage);
      await checkCompactNavigation(phonePage, 390);
      await phoneViews
        .getByRole("button", { name: "To apply", exact: true })
        .tap();
      await phonePage.waitForURL(
        (url) => url.searchParams.get("view") === "to-apply",
      );
      await assertCurrentSelection(pressedView(phoneViews));
      await awaitNoHover(phonePage, phoneViews);
      await preferencesLink(phonePage).tap();
      await phonePage.waitForURL(url + "/search/");
      await assertCurrentSelection(currentLink(phoneNav));
      await awaitNoHover(phonePage, phoneNav);
    } finally {
      await phone.close();
    }

    assert.deepEqual(errors, []);
    console.log(
      "PASS: six workspace views at five widths, dark brand tokens, WCAG axe checks, persistent active tiles and gliding gray hover, stable targets, workspace options, touch, forced colors, reduced motion, modified links, keyboard/draft guard and 200% text.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
