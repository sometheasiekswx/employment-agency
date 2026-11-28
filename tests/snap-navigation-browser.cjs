// Browser acceptance against the disposable fictional, production-export fixture.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium, webkit } = require(
  process.env.PLAYWRIGHT_PATH || "../frontend/node_modules/playwright",
);

const base = process.env.TEST_URL;
const shell = ".workspace-header";
const dock = (page) => page.locator(shell);
const destinations = (page) =>
  page.getByRole("navigation", { name: "Workspace sections", exact: true });
const grip = (page) =>
  page.getByRole("button", {
    name: /^(Expand|Collapse) workspace navigation$/,
  });
const jobsTabs = (page) =>
  page.getByRole("group", { name: "Opportunity views", exact: true });
const firstCompany = (page) =>
  page.locator(".discover-column > header").first();
const center = ({ x, y, width, height }) => ({
  x: x + width / 2,
  y: y + height / 2,
});
const axisSize = (page, mobile) =>
  dock(page).evaluate((node, mobile) => {
    const box = node.getBoundingClientRect();
    return mobile ? box.height : box.width;
  }, mobile);

function waitForSize(page, mobile, expected) {
  return page.waitForFunction(
    ({ mobile, expected, shell }) => {
      const rect = document.querySelector(shell)?.getBoundingClientRect();
      return rect && Math.abs(rect[mobile ? "height" : "width"] - expected) < 1;
    },
    { mobile, expected, shell },
  );
}

async function waitForExpanded(page, expanded) {
  await page
    .getByRole("button", {
      name: `${expanded ? "Collapse" : "Expand"} workspace navigation`,
      exact: true,
    })
    .waitFor({ state: "visible" });
  assert.equal(
    await grip(page).getAttribute("aria-expanded"),
    String(expanded),
  );
}

async function measureStops(page, mobile) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await waitForExpanded(page, !mobile);
  const initial = await axisSize(page, mobile);
  await grip(page).press("Enter");
  await waitForExpanded(page, mobile);
  const alternate = await axisSize(page, mobile);
  await grip(page).press("Space");
  await waitForExpanded(page, !mobile);
  assert.equal(await axisSize(page, mobile), initial);
  assert.equal(
    await dock(page).evaluate(
      (node) =>
        node
          .getAnimations()
          .filter((animation) => animation.playState === "running").length,
    ),
    0,
    "Keyboard toggling under reduced motion settles without an animation",
  );
  const [small, large] = mobile ? [initial, alternate] : [alternate, initial];
  assert.ok(
    large - small >= 32,
    "The two navigation positions are visibly distinct",
  );
  await grip(page).press(mobile ? "ArrowUp" : "ArrowLeft");
  await waitForExpanded(page, mobile);
  await waitForSize(page, mobile, alternate);
  await grip(page).press(mobile ? "ArrowDown" : "ArrowRight");
  await waitForExpanded(page, !mobile);
  await waitForSize(page, mobile, initial);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  return { small, large, travel: large - small };
}

async function startPointer(page, session, point, timestamp) {
  let last = point;
  const touch = (type, touchPoints) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints,
      timestamp: timestamp?.(),
    });
  if (session) await touch("touchStart", [point]);
  else {
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
  }
  return {
    async move(next) {
      last = next;
      if (session) await touch("touchMove", [next]);
      else await page.mouse.move(next.x, next.y);
    },
    async end(cancel = false) {
      if (session) await touch(cancel ? "touchCancel" : "touchEnd", []);
      else await page.mouse.up();
      return last;
    },
  };
}

async function startGripDrag(page, mobile, session, options = {}) {
  const point = options.point ?? center(await grip(page).boundingBox());
  const viewport = page.viewportSize();
  const pointer = await startPointer(page, session, point, options.timestamp);
  const clip = (coordinate, size) =>
    Math.max(1, Math.min(size - 1, coordinate));
  return {
    move: (length) =>
      pointer.move({
        x: clip(point.x + (mobile ? 0 : length), viewport.width),
        y: clip(point.y - (mobile ? length : 0), viewport.height),
      }),
    end: pointer.end,
  };
}

async function checkPartial(page, mobile, low, high) {
  await page.waitForFunction(
    ({ mobile, low, high, shell }) => {
      const box = document.querySelector(shell)?.getBoundingClientRect();
      const size = box?.[mobile ? "height" : "width"];
      return size > low && size < high;
    },
    { mobile, low, high, shell },
  );
  return axisSize(page, mobile);
}

async function checkNarrowRailContent(page) {
  const overflow = await dock(page).evaluate((rail) => {
    const edge = rail.getBoundingClientRect().right;
    const brand = [...rail.querySelectorAll(".brand img")].flatMap((image) => [
      ...image.getClientRects(),
    ]);
    const brandFits =
      brand.length > 0 && brand.every((box) => box.right <= edge + 1);
    const overflowingLabels = [...rail.querySelectorAll(".workspace-nav a")]
      .filter((link) => {
        const bounds = link.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(link.querySelector(".nav-label"));
        return [...text.getClientRects()].some(
          (box) => box.left < bounds.left - 1 || box.right > bounds.right + 1,
        );
      })
      .map((link) => link.getAttribute("aria-label"));
    return { brandFits, overflowingLabels };
  });
  assert.deepEqual(
    overflow,
    { brandFits: true, overflowingLabels: [] },
    "During a held drag, the visible brand and labels stay within the narrow rail",
  );
  assert.equal(await destinations(page).getByRole("link").count(), 5);
}

async function checkEnlargedDockLabels(page) {
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
    });
    const links = destinations(page).getByRole("link");
    assert.equal(await links.count(), 5);
    const clipped = await links.evaluateAll(
      (items, width) =>
        items.flatMap((link) => {
          const box = link.getBoundingClientRect();
          const label = link.querySelector(".workspace-nav-compact-label");
          const text = document.createRange();
          text.selectNodeContents(label);
          const parts = [...text.getClientRects()].filter(
            (part) => part.width > 0 && part.height > 0,
          );
          const lineCount = new Set(parts.map((part) => Math.round(part.top)))
            .size;
          const hit = document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2,
          );
          const labelFits =
            lineCount === 1 &&
            parts.every(
              (part) =>
                part.left >= box.left - 1 && part.right <= box.right + 1,
            );
          const targetFits =
            box.width >= 44 &&
            box.height >= 44 &&
            box.left >= 0 &&
            box.right <= width &&
            box.top >= 0 &&
            box.bottom <= innerHeight;
          const tappable = link.contains(hit);
          return labelFits && targetFits && tappable
            ? []
            : [
                {
                  label: label.textContent,
                  lineCount,
                  labelFits,
                  targetFits,
                  tappable,
                },
              ];
        }),
      width,
    );
    assert.deepEqual(
      clipped,
      [],
      `Every compact label stays whole and tappable at ${width}px and 200% text`,
    );
    assert.ok(
      await page.evaluate(
        (width) => document.documentElement.scrollWidth <= width,
        width,
      ),
      `The ${width}px layout does not scroll horizontally with enlarged text`,
    );
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ""));
}

async function gestureJourney(page, mobile, session) {
  const { small, large, travel } = await measureStops(page, mobile);
  const before = page.url();
  const historyLength = await page.evaluate(() => history.length);
  const tabs = await jobsTabs(page).boundingBox();
  const opening = mobile ? 1 : -1;
  const near = travel * 0.26;
  const far = travel * 0.71;
  const start = mobile ? small : large;
  const end = mobile ? large : small;
  let gesture = await startGripDrag(page, mobile, session);
  await gesture.move(opening * near);
  const first = await checkPartial(page, mobile, small + 4, large - 4);
  await waitForExpanded(page, !mobile);
  await page.waitForTimeout(190);
  await gesture.end();
  await waitForSize(page, mobile, start);
  await waitForExpanded(page, !mobile);

  gesture = await startGripDrag(page, mobile, session);
  await gesture.move(opening * near);
  await checkPartial(page, mobile, small + 4, large - 4);
  await gesture.move(opening * far);
  await checkPartial(
    page,
    mobile,
    mobile ? first + 8 : small + 4,
    mobile ? large - 4 : first - 8,
  );
  if (!mobile) {
    const narrow = small + 27;
    await gesture.move(narrow - large);
    await checkPartial(page, false, narrow - 2, narrow + 2);
    await checkNarrowRailContent(page);
  }
  await page.waitForTimeout(190);
  await gesture.end();
  await waitForExpanded(page, mobile);
  await waitForSize(page, mobile, end);
  const endHandle = await grip(page).boundingBox();
  if (mobile) {
    assert.deepEqual(
      await jobsTabs(page).boundingBox(),
      tabs,
      "Expanding the dock leaves the Jobs tabs in place",
    );
    const identityFits = await dock(page).evaluate((rail) => {
      const region = rail.querySelector(".workspace-navigation-scroll");
      const identity = region.querySelector(".rail-identity");
      const bounds = identity.getBoundingClientRect();
      const top = region.getBoundingClientRect().top + region.clientTop;
      return (
        bounds.height > 0 &&
        bounds.top >= top - 1 &&
        bounds.bottom <= top + region.clientHeight + 1
      );
    });
    assert.ok(
      identityFits,
      "The 390px expanded dock shows the whole identity row",
    );
  }

  gesture = await startGripDrag(page, mobile, session);
  await gesture.move(-opening * near);
  await checkPartial(page, mobile, small + 4, large - 4);
  await gesture.move(-opening * far);
  await page.waitForTimeout(190);
  await gesture.end();
  await waitForExpanded(page, !mobile);
  await waitForSize(page, mobile, start);

  // A quick directional pull can cross the projected midpoint from within the
  // origin's half of the range. The pause separates the fast movement from setup.
  await grip(page).evaluate((handle) => {
    const samples = [];
    const events = [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "gotpointercapture",
      "lostpointercapture",
      "dragstart",
    ];
    const record = (event) =>
      samples.push({
        event,
        onHandle: handle.contains(event.target),
        captured:
          event instanceof PointerEvent &&
          handle.hasPointerCapture(event.pointerId),
      });
    for (const event of events) document.addEventListener(event, record, true);
    window.readFlickSamples = () => {
      for (const event of events)
        document.removeEventListener(event, record, true);
      return samples.map(({ event, onHandle, captured }) => ({
        event: event.type,
        trusted: event.isTrusted,
        canceled: event.defaultPrevented,
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        time: event.timeStamp,
        onHandle,
        captured,
      }));
    };
  });
  // CDP can wait for a renderer acknowledgement between packets. Supply native
  // input timestamps so a busy runner still presents a fast touch gesture.
  const startTime = Date.now() / 1_000 - 0.05;
  const offsets = [0, 0.12, 0.136, 0.152];
  gesture = await startGripDrag(page, mobile, session, {
    timestamp: session ? () => startTime + offsets.shift() : undefined,
  });
  await page.waitForTimeout(100);
  await gesture.move(opening * (travel * 0.12));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await gesture.move(opening * (travel * 0.42));
  await gesture.end();
  try {
    await waitForExpanded(page, mobile);
  } catch (error) {
    throw new Error(
      "Fast flick failed. Input events " +
        JSON.stringify(await page.evaluate(() => window.readFlickSamples())),
      {
        cause: error,
      },
    );
  }
  const flick = await page.evaluate(() => window.readFlickSamples());
  await waitForSize(page, mobile, end);
  const release = flick.find(({ event }) => event === "pointerup");
  assert.ok(
    release?.trusted,
    "The trusted pointer releases after a fast flick",
  );
  if (session) {
    const moves = flick.filter(({ event }) => event === "pointermove");
    assert.ok(
      moves.length >= 2 &&
        moves.every(({ trusted }) => trusted) &&
        moves[0].time < moves.at(-1).time &&
        release.time - moves[0].time < 60,
      "The browser receives a fast sequence of trusted touch events",
    );
  }
  assert.ok(
    flick.every(({ event, canceled }) => event !== "dragstart" || canceled),
    "A link crossing the press origin cannot take over the resize as a native drag",
  );
  assert.equal(
    await grip(page).evaluate(
      (handle, pointer) => handle.hasPointerCapture(pointer),
      release.pointer,
    ),
    false,
    "The handle relinquishes pointer capture after the panel snaps",
  );

  if (session) {
    gesture = await startGripDrag(page, mobile, session);
    await gesture.move(-opening * far);
    await checkPartial(page, mobile, small + 4, large - 4);
    await gesture.end(true);
    await waitForSize(page, mobile, end);
    await waitForExpanded(page, mobile);
  }

  // Interrupt capture on the real pointerdown. WebKit has no CDP touch-drag API,
  // so this case uses trusted mouse movement in both engines.
  const pointerId = grip(page).evaluate(
    (node) =>
      new Promise((resolve) => {
        node.addEventListener(
          "pointerdown",
          (event) => resolve(event.pointerId),
          {
            once: true,
          },
        );
      }),
  );
  gesture = await startGripDrag(page, mobile, null);
  await gesture.move(-opening * far);
  await checkPartial(page, mobile, small + 4, large - 4);
  await grip(page).evaluate(
    (node, id) => {
      if (!node.hasPointerCapture(id))
        throw new Error("The drag has no pointer capture to lose");
      node.releasePointerCapture(id);
    },
    await pointerId,
  );
  // Releasing capture is applied on the next pointer event.
  await gesture.move(-opening * (far + 1));
  await gesture.end();
  await waitForSize(page, mobile, end);
  await waitForExpanded(page, mobile);

  gesture = await startGripDrag(page, mobile, session);
  await gesture.move(-opening * 2);
  await gesture.end();
  await waitForExpanded(page, !mobile);
  await waitForSize(page, mobile, start);

  // Re-grab while the panel is still settling. Its current handle and final
  // handle overlap, so the browser doesn't have to hit a fast-moving target.
  gesture = await startGripDrag(page, mobile, session);
  await gesture.move(opening * far);
  await page.waitForTimeout(190);
  await gesture.end();
  const overlap = (mobile ? endHandle.height : endHandle.width) / 2 - 1;
  await checkPartial(
    page,
    mobile,
    mobile ? large - overlap : small + 1,
    mobile ? large - 1 : small + overlap,
  );
  gesture = await startGripDrag(page, mobile, session, {
    point: center(endHandle),
  });
  await gesture.move(-opening * travel);
  await page.waitForTimeout(190);
  await gesture.end();
  await waitForExpanded(page, !mobile);
  await waitForSize(page, mobile, start);

  assert.equal(
    page.url(),
    before,
    "Resizing cannot change route, view or selected role",
  );
  assert.equal(await page.evaluate(() => history.length), historyLength);
  assert.equal(
    await page.getByRole("dialog").count(),
    0,
    "Drag release cannot click through",
  );
  assert.equal(await destinations(page).getByRole("link").count(), 5);
  assert.equal(
    await destinations(page)
      .locator('[aria-current="page"]')
      .getAttribute("href"),
    "/discover/",
  );
  assert.equal(
    await jobsTabs(page).getByRole("button", { pressed: true }).innerText(),
    "Jobs",
  );
  if (mobile) assert.deepEqual(await jobsTabs(page).boundingBox(), tabs);

  if (!mobile) {
    assert.ok((await dock(page).boundingBox()).x <= 1);
    await grip(page).click();
    await waitForExpanded(page, false);
    await waitForSize(page, false, small);
    await destinations(page)
      .getByRole("link", { name: "History", exact: true })
      .click();
    await page.waitForURL(base + "/history/");
    await waitForExpanded(page, false);
    assert.equal(
      await destinations(page)
        .locator('[aria-current="page"]')
        .getAttribute("href"),
      "/history/",
    );
  }
  return { small, large };
}

async function checkMobileBoard(page, session, { small }) {
  const { width, height } = page.viewportSize();
  const initial = await dock(page).boundingBox();
  assert.ok(
    Math.abs(initial.y + initial.height - height) < 1,
    "The dock stays at the safe bottom edge",
  );
  assert.ok(initial.y >= height - 96, "The initial dock is slim");
  const company = await firstCompany(page).boundingBox();
  assert.ok(
    company.y >= 0 && company.y <= 210,
    `First company begins at y=${company.y} on a 390 px viewport`,
  );
  assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
  assert.equal(
    await page.getByRole("button", { name: /^Color theme:/ }).count(),
    1,
  );
  assert.equal(await page.getByLabel(/Workspace options/i).count(), 1);
  const search = page.getByRole("button", { name: "Search", exact: true });
  const input = page.getByRole("searchbox", {
    name: "Filter roles",
    exact: true,
  });
  assert.equal(await input.isVisible(), false);
  await search.tap();
  assert.ok(
    await input.evaluate((node) => node === document.activeElement),
    "One tap opens and focuses Search",
  );
  await input.press("Escape");
  await input.waitFor({ state: "hidden" });
  assert.ok(await search.evaluate((node) => node === document.activeElement));

  const filters = page.locator(".discover-filters > summary");
  const location = page.getByRole("combobox", {
    name: "Location",
    exact: true,
  });
  assert.equal(await location.isVisible(), false);
  await filters.tap();
  await location.waitFor();
  await filters.tap();
  await location.waitFor({ state: "hidden" });

  if (session) {
    // A native swipe can keep scrolling after touchend. The next tap tests
    // the dock action, so wait until the document's scroll gesture has ended.
    await page.evaluate(() => {
      window.boardScrollFinished = false;
      document.addEventListener("scrollend", function finish() {
        if (scrollY <= 80) return;
        window.boardScrollFinished = true;
        document.removeEventListener("scrollend", finish);
      });
    });
    const finger = await startPointer(page, session, { x: width / 2, y: 640 });
    for (const y of [606, 560, 510, 456, 390]) {
      await finger.move({ x: width / 2, y });
    }
    await finger.end();
    await page.waitForFunction(() => window.boardScrollFinished);
  } else {
    // Mobile WebKit supports touch taps and a trusted mouse drag, but its
    // Playwright driver cannot issue touch drags or mouse wheel events.
    await page.keyboard.press("PageDown");
  }
  await page.waitForFunction(() => scrollY > 80);
  await waitForSize(page, true, small);
  await waitForExpanded(page, false);
  assert.ok(Math.abs((await dock(page).boundingBox()).y - initial.y) < 1);

  // Moving keyboard focus into the content closes the expanded dock and
  // reveals a control near the bottom of the document.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await grip(page).tap();
  await waitForExpanded(page, true);
  const role = page.getByRole("button", { name: /^Assess / }).last();
  await role.press("Tab");
  await role.focus();
  await waitForExpanded(page, false);
  const dockTop = (await dock(page).boundingBox()).y;
  await page.waitForFunction(
    ({ dockTop }) => {
      const rect = document.activeElement?.getBoundingClientRect();
      return rect && rect.bottom <= dockTop + 1 && rect.top >= 0;
    },
    { dockTop },
  );
  await role.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  assert.ok(await dialog.evaluate((node) => node.matches("dialog:modal")));
  await destinations(page)
    .getByRole("link")
    .first()
    .evaluate((link) => link.focus());
  assert.ok(
    await dialog.evaluate((node) => node.contains(document.activeElement)),
    "Native modal keeps the dock out of the document focus order",
  );
  await page.keyboard.press("Tab");
  assert.ok(
    await dialog.evaluate((node) => node.contains(document.activeElement)),
  );
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await waitForExpanded(page, false);
  assert.ok(await role.evaluate((node) => node === document.activeElement));
  assert.equal(page.url(), base + "/discover/?view=jobs");

  await page.setViewportSize({ width: 844, height: 390 });
  assert.equal(await destinations(page).getByRole("link").count(), 5);
  const rotated = await dock(page).boundingBox();
  assert.ok(Math.abs(rotated.y + rotated.height - 390) < 1);
  await page.setViewportSize({ width: 1024, height: 768 });
  const desktop = await dock(page).boundingBox();
  assert.ok(desktop.x <= 1 && desktop.y <= 1 && desktop.width < 450);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => scrollTo(0, 0));
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  assert.deepEqual(await jobsTabs(page).getByRole("button").allInnerTexts(), [
    "Jobs",
    "To apply",
    "Applications",
  ]);
  await destinations(page)
    .getByRole("link", { name: /Search preferences/ })
    .tap();
  await page.waitForURL(base + "/search/");
  await page.goBack();
  await page.waitForURL(base + "/discover/?view=jobs");
  assert.equal(
    await destinations(page)
      .locator('[aria-current="page"]')
      .getAttribute("href"),
    "/discover/",
  );
}

async function run(engine) {
  const chrome = engine === chromium;
  const browser = await engine.launch(
    chrome ? { channel: process.env.BROWSER_CHANNEL || "chrome" } : {},
  );
  try {
    for (const mobile of [true, false]) {
      const context = await browser.newContext({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 1000 },
        hasTouch: mobile,
        isMobile: mobile,
      });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        const { state } = await (
          await page.request.get(base + "/api/state")
        ).json();
        assert.equal(state._workspace.demo, true);
        assert.match(state._workspace.path, /ea-concept-a-preview-/);
        await page.goto(base + "/discover/?view=jobs");
        await firstCompany(page).waitFor();
        const bounds = await dock(page).boundingBox();
        if (mobile) {
          assert.ok(
            bounds.y >= page.viewportSize().height - 96,
            "The five primary destinations start in a slim bottom dock",
          );
          await checkEnlargedDockLabels(page);
        }
        const session =
          mobile && chrome ? await context.newCDPSession(page) : null;
        const sizes = await gestureJourney(page, mobile, session);
        if (mobile) await checkMobileBoard(page, session, sizes);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  console.log(
    chrome
      ? "PASS Chromium native touch drag and trusted mouse rail. Checked live movement, snaps, cancellation, click, keyboard, route stability, mobile board and modal."
      : "PASS WebKit trusted mouse drag fallback and touch taps. Checked dock and rail snaps, click, keyboard, route stability, mobile board and modal.",
  );
}

(async () => {
  assert.match(base || "", /^http:\/\/127\.0\.0\.1:\d+$/);
  if (process.env.BROWSER_ENGINE !== "webkit") await run(chromium);
  if (
    process.env.BROWSER_ENGINE === "webkit" ||
    fs.existsSync(webkit.executablePath())
  )
    await run(webkit);
  else
    console.log(
      "SKIP optional WebKit. Chromium native touch and mouse coverage is required.",
    );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
