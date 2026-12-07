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
const separator = (page) =>
  page.getByRole("separator", { name: "Workspace navigation", exact: true });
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
      return rect && Math.abs(rect[mobile ? "height" : "width"] - expected) < 0.5;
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

async function measureDockStops(page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await waitForExpanded(page, false);
  const small = await axisSize(page, true);
  await grip(page).press("Enter");
  await waitForExpanded(page, true);
  const large = await axisSize(page, true);
  await grip(page).press("Space");
  await waitForExpanded(page, false);
  assert.equal(await axisSize(page, true), small);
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
  assert.ok(
    large - small >= 32,
    "The two navigation positions are visibly distinct",
  );
  await grip(page).press("ArrowUp");
  await waitForExpanded(page, true);
  await waitForSize(page, true, large);
  await grip(page).press("ArrowDown");
  await waitForExpanded(page, false);
  await waitForSize(page, true, small);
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
  const handle = mobile ? grip(page) : separator(page);
  const point = options.point ?? center(await handle.boundingBox());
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

async function checkCompactRailTargets(page, expandedGlyphSizes) {
  const rail = dock(page);
  await rail.getByRole("button", { name: /^Color theme:/ }).waitFor();
  const failures = await rail.evaluate((node) => {
    const railBox = node.getBoundingClientRect();
    const x = railBox.left + railBox.width / 2;
    const targets = [
      [node.querySelector(".brand"), ".brand-glyph"],
      ...Array.from(node.querySelectorAll(".workspace-nav a"), (link) => [
        link,
        ".workspace-nav-icon svg",
      ]),
      [node.querySelector(".desktop-appearance button"), "svg"],
    ];
    return targets.flatMap(([target, selector]) => {
      const bounds = target.getBoundingClientRect();
      const icon = target.querySelector(selector).getBoundingClientRect();
      const centered = Math.abs(icon.left + icon.width / 2 - x) <= 1;
      const largeEnough = bounds.width >= 44 && bounds.height >= 44;
      const y = bounds.top + bounds.height / 2;
      const reachable = [-21, 0, 21].every((offset) =>
        target.contains(document.elementFromPoint(x + offset, y)),
      );
      return centered && largeEnough && reachable
        ? []
        : [
            {
              label: target.getAttribute("aria-label") || target.title,
              centered,
              largeEnough,
              reachable,
            },
          ];
    });
  });
  assert.deepEqual(
    failures,
    [],
    "Compact rail controls are centered and reachable across 44px",
  );
  const geometry = await rail.evaluate((node) => {
    const box = (element) => element.getBoundingClientRect();
    const mark = box(node.querySelector(".brand-glyph"));
    const links = [...node.querySelectorAll(".workspace-nav a")].map(box);
    const divider = box(node.querySelector(".rail-bottom"));
    const theme = box(node.querySelector(".desktop-appearance button"));
    return {
      mark: { width: mark.width, height: mark.height },
      linkGaps: links.slice(1).map((link, index) => link.top - links[index].bottom),
      linkSteps: links.slice(1).map((link, index) => link.top - links[index].top),
      dividerGap: divider.top - links.at(-1).bottom,
      themeGap: theme.top - divider.top,
    };
  });
  assert.deepEqual(geometry.mark, { width: 40, height: 40 });
  assert.deepEqual(await railGlyphSizes(page), expandedGlyphSizes);
  assert.deepEqual(geometry.linkGaps, [2, 2, 2, 2]);
  assert.deepEqual(geometry.linkSteps, [46, 46, 46, 46]);
  assert.equal(geometry.dividerGap, 8);
  assert.equal(geometry.themeGap, 9);
}

function railGlyphSizes(page) {
  return dock(page)
    .locator(".workspace-nav-icon svg, .desktop-appearance button svg")
    .evaluateAll((icons) =>
      icons.map((icon) => {
        const { width, height } = icon.getBoundingClientRect();
        return { width, height };
      }),
    );
}

async function checkRailIdentity(page, description) {
  const identity = dock(page).locator(".rail-identity");
  assert.equal(await identity.locator(".workspace-owner strong").innerText(), "Alex Morgan");
  assert.equal(await identity.locator(".workspace-mode").innerText(), "Local workspace");
  const problems = await identity.evaluate((node) => {
    const rail = node.closest(".workspace-header");
    const bounds = rail.getBoundingClientRect();
    const visible = (element) => element.getBoundingClientRect().width > 0;
    const problems = [];
    const words = node.querySelectorAll(".workspace-owner strong, .workspace-mode");
    for (const label of words) {
      for (const child of label.childNodes) {
        if (child.nodeType !== Node.TEXT_NODE) continue;
        for (const word of child.textContent.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(child, word.index);
          range.setEnd(child, word.index + word[0].length);
          const parts = [...range.getClientRects()];
          if (
            parts.length !== 1 ||
            parts.some(
              (part) =>
                part.left < Math.max(0, bounds.left) ||
                part.right > Math.min(innerWidth, bounds.right) ||
                part.top < Math.max(0, bounds.top) ||
                part.bottom > Math.min(innerHeight, bounds.bottom),
            )
          ) {
            problems.push(word[0]);
          }
        }
      }
    }
    const theme = rail.querySelector(".desktop-appearance button");
    if (theme && visible(theme)) {
      const control = theme.getBoundingClientRect();
      const owner = node.getBoundingClientRect();
      if (
        control.left < owner.right && control.right > owner.left &&
        control.top < owner.bottom && control.bottom > owner.top
      ) {
        problems.push("theme control overlaps identity");
      }
      if (control.left < bounds.left || control.right > bounds.right) {
        problems.push("theme control extends past rail edge");
      }
    }
    return problems;
  });
  assert.deepEqual(problems, [], description);
}

async function checkEnlargedDockIdentity(page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await grip(page).press("Enter");
    await waitForExpanded(page, true);
    await dock(page).locator(".rail-identity").evaluate((node) =>
      node.scrollIntoView({ block: "nearest" }),
    );
    await checkRailIdentity(page, `Expanded dock identity at ${width}px and 200% text`);
    await grip(page).press("Enter");
    await waitForExpanded(page, false);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ""));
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

async function checkDockProfile(page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => window.scrollTo(0, 0));
  const dockViewport = page.viewportSize();
  const details = dock(page).locator(".rail-context .profile-context-details");
  const disclosure = details.getByText("Profile details", { exact: true });
  const fields = details.locator("dl > div");
  const search = destinations(page).getByRole("link", {
    name: "Search preferences",
    exact: true,
  });

  for (const { width, height } of [
    dockViewport,
    { width: 320, height: 844 },
    { width: 690, height: 900 },
    { width: 844, height: 320 },
  ]) {
    await page.setViewportSize({ width, height });
    await waitForExpanded(page, false);
    await destinations(page).waitFor();
    if (height < 480) {
      await page.evaluate(() => window.scrollTo(0, 180));
      await page.waitForFunction(() => window.scrollY > 80);
    }
    const shortSearchLabel = destinations(page).locator('a[href="/search/"] .nav-label');
    assert.equal(await shortSearchLabel.innerText(), "Search");
    assert.equal(await search.getAttribute("href"), "/search/");
    await grip(page).press("Enter");
    await waitForExpanded(page, true);

    const rail = await dock(page).boundingBox();
    const header = page.locator(".workspace-topbar");
    const masthead = await header.boundingBox();
    assert.ok(
      masthead.y + masthead.height > 0 &&
        rail.height > height * 0.65 &&
        Math.abs(rail.y - (masthead.y + masthead.height)) <= 1,
      `Expanded dock meets the visible header at ${width}×${height}`,
    );
    const handleBox = await grip(page).boundingBox();
    assert.ok(
      handleBox.y >= rail.y - 1 &&
        handleBox.y + handleBox.height <= rail.y + rail.height &&
        handleBox.height >= 23 &&
        handleBox.height <= 25,
      "The expanded dock handle stays inside the sheet",
    );
    for (const targets of [
      header.locator("button:visible, summary:visible"),
      destinations(page).getByRole("link"),
    ]) {
      assert.ok(await targets.count() > 0);
      assert.deepEqual(
        await targets.evaluateAll((controls) =>
          controls.flatMap((control) => {
            const { left, top, width, height } = control.getBoundingClientRect();
            const hit = document.elementFromPoint(left + width / 2, top + height / 2);
            return control.contains(hit) ? [] : [control.textContent.trim()];
          }),
        ),
        [],
        `Header controls and the first nav row remain reachable at ${width}×${height}`,
      );
    }
    assert.equal(
      await search.locator(".nav-label").innerText(),
      "Search preferences",
    );
    await details.locator("dl").waitFor();
    assert.equal(await fields.filter({ visible: true }).count(), 4);
    assert.deepEqual(await fields.locator("dt").allInnerTexts(),
      ["Role family", "Locations", "Work model", "Seniority"],
    );
    for (const value of await fields.locator("dd").allInnerTexts()) assert.ok(value.trim());

    if (height < 480) {
      const scrolling = dock(page).locator(".workspace-navigation-scroll");
      const overflow = await scrolling.evaluate((node) => ({
        scrollable: node.scrollHeight > node.clientHeight,
        overflow: getComputedStyle(node).overflowY,
      }));
      assert.deepEqual(overflow, { scrollable: true, overflow: "auto" });
      await fields.last().scrollIntoViewIfNeeded();
      assert.ok(await scrolling.evaluate((node) => node.scrollTop > 0));
    }

    await disclosure.press("Enter");
    await details.locator("dl").waitFor({ state: "hidden" });
    await grip(page).press("Enter");
    await waitForExpanded(page, false);
    await grip(page).press("Enter");
    await waitForExpanded(page, true);
    await details.locator("dl").waitFor();
    assert.equal(await fields.filter({ visible: true }).count(), 4);
    await grip(page).press("Enter");
    await waitForExpanded(page, false);
  }
  await page.setViewportSize(dockViewport);
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function dockJourney(page, session) {
  const { small, large, travel } = await measureDockStops(page);
  const before = page.url();
  const historyLength = await page.evaluate(() => history.length);
  const tabs = await jobsTabs(page).boundingBox();
  const near = travel * 0.26;
  const far = travel * 0.71;
  const lineStyle = () =>
    grip(page).evaluate((node) => {
      const line = getComputedStyle(node, "::after");
      return {
        height: Number.parseFloat(line.height),
        width: Number.parseFloat(line.width),
        color: line.backgroundColor,
      };
    });
  const focused = await lineStyle();
  assert.equal(focused.height, 3, "Keyboard focus highlights the dock edge");
  await grip(page).evaluate((node) => node.blur());
  const idleLine = await lineStyle();
  assert.equal(idleLine.height, 1, "The dock edge rests as a thin line");
  const rail = await dock(page).boundingBox();
  const handleBounds = await grip(page).boundingBox();
  assert.ok(Math.abs(handleBounds.width - rail.width) <= 2,
    "The entire pill edge is interactive");
  assert.ok(idleLine.width < rail.width && idleLine.width > rail.width - 30,
    "The focus line fits inside the capsule corners");
  assert.notEqual(focused.color, idleLine.color);
  assert.ok(small >= 60 && small <= 70, `The typical compact dock measures ${small}px`);
  const tabsRow = await destinations(page).boundingBox();
  const band = tabsRow.y - rail.y;
  assert.ok(band >= 10 && band <= 13, `The compact dock has a ${band}px top band`);
  const grabber = await grip(page).evaluate((node) => {
    const style = getComputedStyle(node, "::before");
    return {
      width: Number.parseFloat(style.width),
      height: Number.parseFloat(style.height),
      left: Number.parseFloat(style.left),
      color: style.backgroundColor,
    };
  });
  assert.equal(grabber.width, 32);
  assert.equal(grabber.height, 3);
  assert.ok(Math.abs(grabber.left + grabber.width / 2 - handleBounds.width / 2) <= 1);
  assert.notEqual(grabber.color, "rgba(0, 0, 0, 0)");
  const dockEdge = async (fraction) => {
    const bounds = await grip(page).boundingBox();
    return {
      x: bounds.x + 1 + fraction * (bounds.width - 2),
      y: (await dock(page).boundingBox()).y + 1,
    };
  };
  const dragFromEdge = async (x) =>
    startGripDrag(page, true, session, { point: await dockEdge(x) });
  const tapEdge = async (x, useTouchscreen = false) => {
    const point = await dockEdge(x);
    if (useTouchscreen && !session) {
      await page.touchscreen.tap(point.x, point.y);
      return;
    }
    const tap = await startPointer(page, session, point);
    await tap.end();
  };
  const left = 0;
  const right = 1;

  // Reverse promptly near the end of the opening animation at the physical edge.
  await tapEdge(left);
  await waitForExpanded(page, true);
  await waitForSize(page, true, large);
  await tapEdge(right);
  await waitForExpanded(page, false);
  await waitForSize(page, true, small);
  await tapEdge(right);
  await waitForExpanded(page, true);
  await waitForSize(page, true, large);
  await tapEdge(left);
  await waitForExpanded(page, false);
  await waitForSize(page, true, small);

  let gesture = await dragFromEdge(left);
  await gesture.move(near);
  const first = await checkPartial(page, true, small + 4, large - 4);
  const dragging = await lineStyle();
  assert.equal(dragging.height, idleLine.height);
  assert.notEqual(dragging.color, idleLine.color);
  await waitForExpanded(page, false);
  await page.waitForTimeout(190);
  await gesture.end();
  await waitForSize(page, true, small);
  await waitForExpanded(page, false);

  gesture = await dragFromEdge(right);
  await gesture.move(near);
  await checkPartial(page, true, small + 4, large - 4);
  await gesture.move(far);
  await checkPartial(page, true, first + 8, large - 4);
  await page.waitForTimeout(190);
  await gesture.end();
  await waitForExpanded(page, true);
  await waitForSize(page, true, large);
  const endHandle = await grip(page).boundingBox();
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

  gesture = await dragFromEdge(left);
  await gesture.move(-near);
  await checkPartial(page, true, small + 4, large - 4);
  await gesture.move(-far);
  await page.waitForTimeout(190);
  await gesture.end();
  await waitForExpanded(page, false);
  await waitForSize(page, true, small);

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
  gesture = await startGripDrag(page, true, session, {
    timestamp: session ? () => startTime + offsets.shift() : undefined,
  });
  await page.waitForTimeout(100);
  await gesture.move((travel * 0.12));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await gesture.move((travel * 0.42));
  await gesture.end();
  try {
    await waitForExpanded(page, true);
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
  await waitForSize(page, true, large);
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
    gesture = await dragFromEdge(right);
    await gesture.move(-far);
    await checkPartial(page, true, small + 4, large - 4);
    await gesture.end(true);
    await waitForSize(page, true, large);
    await waitForExpanded(page, true);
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
  gesture = await startGripDrag(page, true, null);
  await gesture.move(-far);
  await checkPartial(page, true, small + 4, large - 4);
  await grip(page).evaluate(
    (node, id) => {
      if (!node.hasPointerCapture(id))
        throw new Error("The drag has no pointer capture to lose");
      node.releasePointerCapture(id);
    },
    await pointerId,
  );
  // Releasing capture is applied on the next pointer event.
  await gesture.move(-(far + 1));
  await gesture.end();
  await waitForSize(page, true, large);
  await waitForExpanded(page, true);

  gesture = await startGripDrag(page, true, session);
  await gesture.move(-2);
  await gesture.end();
  await waitForExpanded(page, false);
  await waitForSize(page, true, small);
  assert.equal(page.url(), before, "Closing at the tap threshold cannot click a dock link");

  // Re-grab while the panel is still settling. Its current handle and final
  // handle overlap, so the browser doesn't have to hit a fast-moving target.
  gesture = await startGripDrag(page, true, session);
  await gesture.move(far);
  await page.waitForTimeout(190);
  await gesture.end();
  const overlap = endHandle.height / 2 - 1;
  await checkPartial(page, true, large - overlap, large - 1);
  gesture = await startGripDrag(page, true, session, {
    point: center(endHandle),
  });
  await gesture.move(-travel);
  await page.waitForTimeout(190);
  await gesture.end();
  await waitForExpanded(page, false);
  await waitForSize(page, true, small);

  // WebKit has native touch taps and uses trusted mouse input for the drag
  // fallback above. Exercise the native rapid reversal without mixing inputs.
  if (!session) {
    await tapEdge(left, true);
    await waitForExpanded(page, true);
    await waitForSize(page, true, large);
    await tapEdge(right, true);
    await waitForExpanded(page, false);
    await waitForSize(page, true, small);
  }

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
  assert.deepEqual(await jobsTabs(page).boundingBox(), tabs);
  return { small, large };
}

async function railJourney(page, session) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const handle = separator(page);
  const small = session ? 88 : 80;
  const labeled = 219;
  const large = 272;
  const { height } = page.viewportSize();
  const top = 2;
  const middle = Math.floor(height / 2);
  const bottom = height - 2;
  const before = page.url();
  const historyLength = await page.evaluate(() => history.length);

  const atEdge = async (y) => {
    const rail = await dock(page).boundingBox();
    return { x: rail.x + rail.width - 1, y };
  };
  const lineStyle = () =>
    handle.evaluate((node) => {
      const line = getComputedStyle(node, "::after");
      return {
        color: line.backgroundColor,
        height: Number.parseFloat(line.height),
        width: Number.parseFloat(line.width),
        cursor: getComputedStyle(node).cursor,
      };
    });
  const expectWidth = async (width) => {
    await waitForSize(page, false, width);
    assert.equal(await handle.getAttribute("aria-valuenow"), String(width));
  };
  const dragTo = async (y, width) => {
    const start = await axisSize(page, false);
    const drag = await startGripDrag(page, false, session, {
      point: await atEdge(y),
    });
    await drag.move(width - start);
    const expected = Math.max(small, Math.min(large, width));
    try {
      await waitForSize(page, false, expected);
    } catch (error) {
      throw new Error(
        `Dragging the rail from ${start}px at y=${y} should reach ${expected}px live (measured ${await axisSize(page, false)}px)`,
        { cause: error },
      );
    }
    return drag;
  };

  // Check the first pointer gesture before any keyboard or programmatic focus
  // input in this context. Start at the measured rail edge.
  await waitForSize(page, false, large);
  const expandedGlyphSizes = await railGlyphSizes(page);
  assert.deepEqual(expandedGlyphSizes, [
    ...Array.from({ length: 5 }, () => ({ width: 19, height: 19 })),
    { width: 18, height: 18 },
  ]);
  const idleLine = await lineStyle();
  assert.equal(idleLine.width, 1, "The fresh rail edge is one pixel wide");
  if (!session) {
    const point = await atEdge(top);
    await page.mouse.move(point.x, point.y);
    const hover = await lineStyle();
    assert.equal(hover.width, idleLine.width, "Mouse hover keeps a thin edge");
    assert.notEqual(hover.color, idleLine.color);
  }
  const firstDrag = await dragTo(top, 232);
  const draggingLine = await lineStyle();
  assert.equal(
    draggingLine.width,
    idleLine.width,
    "First pointer drag keeps a thin edge",
  );
  assert.notEqual(draggingLine.color, idleLine.color);
  await firstDrag.end();
  await expectWidth(232);
  if (!session) await page.mouse.move(4, middle);
  assert.deepEqual(
    await lineStyle(),
    idleLine,
    "First pointer release restores the idle edge",
  );
  for (const [y, from, to] of [
    [top, 232, labeled],
    [middle, labeled, 240],
    [middle, 240, labeled],
    [bottom, labeled, 250],
    [bottom, 250, labeled],
  ]) {
    await waitForSize(page, false, from);
    const drag = await dragTo(y, to);
    await drag.end();
    await expectWidth(to);
    await checkNarrowRailContent(page);
    const links = destinations(page).getByRole("link");
    assert.equal(
      await destinations(page).getByRole("link", { name: "History", exact: true }).count(),
      1,
      "History keeps its accessible name at custom widths",
    );
    assert.equal(await links.locator(".nav-label:visible").count(), 5);
    assert.ok(
      await links.locator(".nav-label").evaluateAll((labels) =>
        labels.every((label) => getComputedStyle(label).opacity === "1"),
      ),
      "Settled widths 219px and above have legible labels",
    );
  }

  assert.equal(await handle.getAttribute("aria-orientation"), "vertical");
  assert.equal(await handle.getAttribute("aria-valuemin"), String(small));
  assert.equal(await handle.getAttribute("aria-valuemax"), String(large));
  const controlled = await handle.getAttribute("aria-controls");
  assert.ok(
    controlled &&
      (await dock(page).evaluate(
        (rail, id) => rail.contains(document.getElementById(id)),
        controlled,
      )),
    "The named separator controls the navigation pane",
  );
  assert.equal(await grip(page).count(), 0);
  assert.equal(await page.url(), before);
  assert.equal(await page.evaluate(() => history.length), historyLength);
  assert.equal(await page.getByRole("dialog").count(), 0);

  // Start from the far endpoint so nearby release widths still clear drag slop.
  const midpoint = (small + labeled) / 2;
  for (const [key, releaseWidth, settledWidth, pause] of [
    ["End", 111, small, 0],
    ["End", 151, session ? small : labeled, 0],
    ["End", 191, labeled, 180],
    ["End", Math.floor(midpoint), small, 0],
    ["End", Math.ceil(midpoint), labeled, 0],
    ["End", 213, labeled, 0],
    ["End", labeled - 1, labeled, 0],
    ["End", labeled, labeled, 0],
    ["End", labeled + 1, labeled + 1, 0],
    ["Home", 259, 259, 180],
    ["Home", 260, 260, 0],
    ["Home", 271, 271, 0],
    ["End", small - 40, small, 0],
    ["Home", large + 40, large, 0],
  ]) {
    await handle.press(key);
    await expectWidth(key === "End" ? large : small);
    const drag = await dragTo(middle, releaseWidth);
    if (releaseWidth === 111) await checkNarrowRailContent(page);
    if (releaseWidth === 213) await checkRailIdentity(page, "Identity at a held 213px");
    if (pause) await page.waitForTimeout(pause);
    await drag.end();
    try {
      await expectWidth(settledWidth);
    } catch (error) {
      throw new Error(
        `Releasing at ${releaseWidth}px should settle at ${settledWidth}px (measured ${await axisSize(page, false)}px)`,
        { cause: error },
      );
    }
  }

  await handle.press("Home");
  const labeledDrag = await dragTo(middle, labeled);
  await labeledDrag.end();
  await expectWidth(labeled);
  await checkRailIdentity(page, "Identity at a settled 219px");
  await handle.press("End");

  let drag = await dragTo(top, 232);
  await drag.end();
  await expectWidth(232);
  const click = await startPointer(page, session, await atEdge(bottom));
  await click.end();
  await expectWidth(232);

  if (!session) {
    const themeButton = dock(page).getByRole("button", { name: /^Color theme:/ });
    await page.emulateMedia({ colorScheme: "dark" });
    for (const theme of ["light", "dark"]) {
      // The default Dark preference cycles to Light, then System (dark here).
      await themeButton.press("Enter");
      await page.waitForFunction(
        (theme) => document.documentElement.dataset.theme === theme,
        theme,
      );
      await handle.evaluate((node) => node.blur());
      await page.mouse.move(4, middle);
      const idle = await lineStyle();
      assert.ok(idle.height >= height - 2, "The visible line spans the rail");
      const point = await atEdge(bottom);
      await page.mouse.move(point.x, point.y);
      const hover = await lineStyle();
      assert.equal(hover.cursor, "ew-resize");
      assert.notEqual(hover.color, idle.color);
      drag = await dragTo(bottom, 250);
      assert.notEqual((await lineStyle()).color, idle.color);
      await page.keyboard.press("Escape");
      await drag.end();
      await expectWidth(232);
      await page.mouse.move(4, middle);
      await handle.press("ArrowLeft");
      const focus = await lineStyle();
      assert.ok(focus.width > idle.width && focus.color !== idle.color);
      await handle.press("ArrowRight");
      await expectWidth(232);
    }
    if (await page.evaluate(() => matchMedia("(forced-colors: none)").matches)) {
      await page.emulateMedia({ forcedColors: "active" });
      await page.waitForFunction(() => matchMedia("(forced-colors: active)").matches);
      const focused = await lineStyle();
      assert.ok(focused.width >= 2 && focused.color !== "rgba(0, 0, 0, 0)");
      await page.emulateMedia({ forcedColors: "none" });
    }
  }

  if (session) {
    drag = await dragTo(bottom, 245);
    await drag.end(true);
  } else {
    await handle.evaluate((node) => {
      node.addEventListener("pointerdown", (event) => {
        node.dataset.testPointerId = event.pointerId;
      }, { once: true });
    });
    drag = await dragTo(bottom, 245);
    await handle.evaluate((node) => {
      const id = Number(node.dataset.testPointerId);
      if (!node.hasPointerCapture(id)) throw new Error("Expected pointer capture");
      node.releasePointerCapture(id);
    });
    await drag.move(14);
    await drag.end();
  }
  await expectWidth(232);

  if (session) await jobsTabs(page).getByRole("button", { pressed: true }).focus();
  drag = await dragTo(top, 250);
  if (session) {
    assert.equal(
      await handle.evaluate((node) => node === document.activeElement),
      false,
      "The held touch drag can start while focus is outside the rail",
    );
  }
  await page.keyboard.press("Escape");
  await waitForSize(page, false, 232);
  await drag.end();
  await expectWidth(232);

  await handle.press("ArrowLeft");
  await expectWidth(231);
  await handle.press("ArrowRight");
  await expectWidth(232);
  await handle.press("Home");
  await expectWidth(small);
  await handle.press("ArrowRight");
  await expectWidth(labeled);
  await handle.press("ArrowRight");
  await expectWidth(labeled + 1);
  await handle.press("ArrowLeft");
  await expectWidth(labeled);
  await handle.press("ArrowLeft");
  await expectWidth(small);
  await handle.press("Enter");
  await expectWidth(large);
  await handle.press("Space");
  await expectWidth(small);
  await checkCompactRailTargets(page, expandedGlyphSizes);
  assert.ok(
    await handle.evaluate((node) => node.matches(":focus-visible")),
    "Keyboard operation visibly focuses the separator",
  );
  drag = await dragTo(middle, 232);
  await drag.end();
  await expectWidth(232);
  await destinations(page).getByRole("link", { name: "History", exact: true }).click();
  await page.waitForURL(base + "/history/");
  await expectWidth(232);
  assert.equal(
    await destinations(page).locator('[aria-current="page"]').getAttribute("href"),
    "/history/",
  );

  await page.setViewportSize({ width: 900, height });
  await waitForExpanded(page, false);
  assert.equal(await handle.count(), 0);
  await page.setViewportSize({ width: 901, height });
  await handle.waitFor();
  assert.equal(await grip(page).count(), 0);
  await expectWidth(232);
  await page.reload();
  await expectWidth(large);
}

async function checkMobileBoard(page, session, { small }) {
  const { width, height } = page.viewportSize();
  const initial = await dock(page).boundingBox();
  assert.ok(
    Math.abs(initial.y + initial.height - (height - 10)) < 1 &&
      initial.x >= 12 && width - initial.x - initial.width >= 12,
    "The pill floats above the bottom edge and clears both sides",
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
  assert.ok(Math.abs(rotated.y + rotated.height - (390 - 10)) < 1);
  await page.setViewportSize({ width: 900, height: 320 });
  await grip(page).press("ArrowUp");
  await waitForExpanded(page, true);
  const expandedLandscape = await dock(page).boundingBox();
  assert.ok(Math.abs(expandedLandscape.x) < 1 && Math.abs(expandedLandscape.width - 900) < 1,
    "The expanded sheet reaches both edges in a short landscape viewport");
  await grip(page).press("ArrowDown");
  await waitForExpanded(page, false);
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
    for (const mode of chrome ? ["dock", "rail", "touch rail"] : ["dock", "rail"]) {
      const mobile = mode === "dock";
      const touch = mobile || mode === "touch rail";
      const context = await browser.newContext({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 1000 },
        hasTouch: touch,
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
          await checkEnlargedDockIdentity(page);
        }
        const session =
          touch && chrome ? await context.newCDPSession(page) : null;
        if (mobile) {
          const sizes = await dockJourney(page, session);
          await checkMobileBoard(page, session, sizes);
          // Keep viewport changes for the scrolled landscape case after the
          // mouse-drag journey. WebKit's emulated mouse can drop input after them.
          await checkDockProfile(page);
        } else {
          await railJourney(page, session);
        }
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
      ? "PASS Chromium trusted mouse and native touch. Checked desktop resize, exact fine/coarse snap thresholds, cancellation, keyboard, route and viewport retention, and mobile dock and board."
      : "PASS WebKit trusted mouse drag and touch taps. Checked desktop resize, exact fine snap thresholds, cancellation, keyboard, route and viewport retention, and mobile dock and board.",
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
