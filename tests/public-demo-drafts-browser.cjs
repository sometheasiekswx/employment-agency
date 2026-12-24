const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFile } = require("node:fs/promises");
const {
  chromium,
  webkit,
  devices,
} = require("../frontend/node_modules/playwright");
const { unzipSync, strFromU8 } = require("../frontend/node_modules/fflate");
const AxeBuilder =
  require("../frontend/node_modules/@axe-core/playwright").default;

const base = process.env.TEST_URL;
const visitor = "Demo Visitor Privacy Check 71294";
const { visitCompany } = require("./browser-applications.cjs");
const companyColumn = (page, job) =>
  page.locator(`[data-company-id="employer:${job.company.id}"]`);

async function prepare(page, job) {
  await page
    .getByRole("navigation", { name: "Workspace sections" })
    .locator('a[href="/discover/"]')
    .click();
  await visitCompany(companyColumn(page, job));
  await page.getByRole("button", { name: roleName(job), exact: true }).click();
  const inspector = page.locator(".discover-inspector");
  await inspector
    .getByRole("button", { name: "Prepare application", exact: true })
    .click();
  await inspector.getByRole("region", { name: "CV", exact: true }).waitFor();
  await inspector
    .getByRole("button", { name: "Edit CV", exact: true })
    .click();
  return page.getByRole("region", { name: "Edit demo draft" });
}

async function accessible(page, selector) {
  const result = await new AxeBuilder({ page })
    .include(selector)
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    result.violations.map((violation) => violation.id),
    [],
  );
}

const roleName = (job) => `Assess ${job.title} at ${job.employer}`;

async function documents(page, snapshot, [baseline, imported]) {
  const importedRole = roleName(imported);
  await page.goto(base + "/career/");
  const input = page.getByLabel("Your résumé file");
  if (snapshot.demo_resume) {
    await page
      .getByRole("heading", { name: snapshot.demo_resume.name, exact: true })
      .waitFor();
    const master = page.getByRole("link", { name: "View demo master PDF" });
    assert.equal(await master.getAttribute("href"), snapshot.demo_resume.pdf);
    const editor = await prepare(page, baseline);
    assert.equal(
      await editor.getByRole("textbox", { name: "CV draft" }).inputValue(),
      snapshot.demo_resume.text.trim(),
    );
    await page.goto(base + "/career/");
  }
  await input.waitFor();
  await accessible(page, ".demo-resume-panel");
  for (const ext of ["pdf", "docx"]) {
    const key = Object.keys(snapshot.files).find(
      (key) => key.startsWith("application:") && key.endsWith(":resume." + ext),
    );
    assert.ok(key, "A sample CV is available in " + ext);
    const asset = snapshot.files[key];
    const bytes = await (await page.request.get(base + asset)).body();
    await input.setInputFiles({
      name: "sample." + ext,
      mimeType: "application/octet-stream",
      buffer: bytes,
    });
    await page
      .getByRole("button", { name: "Read résumé", exact: true })
      .click();
    const review = page.getByLabel("Review extracted résumé text");
    await review.waitFor();
    const extracted = await review.inputValue();
    if (snapshot.demo_resume)
      assert.ok(
        extracted.replace(/\s+/g, " ").includes(snapshot.demo_resume.name),
      );
    else assert.match(extracted, /Fictional sample profile/i);
    await page
      .getByRole("button", { name: "Use this résumé", exact: true })
      .click();
    await review.waitFor({ state: "hidden" });
  }
  await input.setInputFiles({
    name: "empty.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("   "),
  });
  await page.getByRole("button", { name: "Read résumé", exact: true }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "selectable text" })
    .waitFor();
  await input.setInputFiles({
    name: "resume.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      visitor + "\nBuilt reliable Python APIs for a fictional employer.",
    ),
  });
  await page.getByRole("button", { name: "Read résumé", exact: true }).click();
  const review = page.getByLabel("Review extracted résumé text");
  await review.fill((await review.inputValue()) + "\nReviewed locally.");
  await page
    .getByRole("button", { name: "Use this résumé", exact: true })
    .click();
  const editor = await prepare(page, imported);
  const cv = editor.getByRole("textbox", { name: "CV draft" });
  assert.match(await cv.inputValue(), new RegExp(visitor + ".*", "s"));
  await cv.fill((await cv.inputValue()) + "\nEdited in the current tab.");
  await accessible(page, ".demo-draft-editor");
  for (const [format, ext] of [
    ["Word", "docx"],
    ["PDF", "pdf"],
  ]) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      editor
        .getByRole("button", { name: "Download " + format, exact: true })
        .click(),
    ]);
    assert.equal(download.suggestedFilename(), "cv-draft." + ext);
    const path = await download.path();
    const extracted =
      ext === "docx"
        ? strFromU8(
            unzipSync(new Uint8Array(await readFile(path)))[
              "word/document.xml"
            ],
          )
        : execFileSync(
            process.env.PYTHON_EXECUTABLE || "python3",
            [
              "-c",
              "import sys; from pypdf import PdfReader; print(' '.join(p.extract_text() for p in PdfReader(sys.argv[1]).pages))",
              path,
            ],
            { encoding: "utf8" },
          );
    assert.match(extracted, /Edited in the current tab\./);
    assert.match(extracted, new RegExp(visitor));
  }
  await editor
    .getByRole("button", { name: "Cover letter", exact: true })
    .click();
  const cover = await editor.getByRole("textbox", { name: "Cover letter draft" }).inputValue();
  assert.ok(cover.includes(`${imported.title} role`));
  for (const [format, ext] of [
    ["Word", "docx"],
    ["PDF", "pdf"],
  ]) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      editor
        .getByRole("button", { name: "Download " + format, exact: true })
        .click(),
    ]);
    assert.equal(download.suggestedFilename(), "cover-letter-draft." + ext);
    assert.ok((await readFile(await download.path())).length > 100);
  }
  assert.equal(
    await page.evaluate(
      (marker) =>
        [
          location.href,
          JSON.stringify(localStorage),
          JSON.stringify(sessionStorage),
        ].some((value) => value.includes(marker)),
      visitor,
    ),
    false,
  );
  await page
    .getByRole("button", { name: "Close opportunity details" })
    .click();
  await page.getByRole("button", { name: "Applications", exact: true }).click();
  const active =
    snapshot.state.applications.filter(
      (app) => app.status === "draft" || app.status === "reviewed",
    ).length + 1;
  await page
    .getByRole("button", { name: `Active ${active}`, exact: true })
    .click();
  await page
    .getByRole("button", { name: importedRole, exact: true })
    .waitFor();
  await page.goto(base + "/discover/?view=applications&section=active");
  await page
    .getByRole("button", { name: "Applications", exact: true })
    .waitFor();
  assert.equal(
    await page.getByRole("region", { name: "Edit demo draft" }).count(),
    0,
  );
  assert.equal(
    await page
      .getByRole("button", { name: importedRole, exact: true })
      .count(),
    0,
  );
}

async function main() {
  const safari = process.env.TEST_DEMO_WEBKIT === "1";
  const browser = safari
    ? await webkit.launch()
    : await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" });
  try {
    const context = await browser.newContext(
      safari
        ? { ...devices["iPhone 15"] }
        : { viewport: { width: 390, height: 844 }, hasTouch: true },
    );
    const externalReads = [];
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const snapshot = await (
      await page.request.get(base + "/demo/preview.json")
    ).json();
    const drafts = new Set(snapshot.state.applications.map((app) => app.job_id));
    const [job, ...draftTargets] = snapshot.state.jobs.filter((candidate, _, jobs) =>
      candidate.source?.startsWith("reviewed:") &&
      candidate.hiring_employer_verified &&
      candidate.url && candidate.careers_url &&
      !candidate.saved && !candidate.pending_blocker && !candidate.removals?.length &&
      !drafts.has(candidate.id) &&
      jobs.filter((other) =>
        other.title === candidate.title && other.employer === candidate.employer
      ).length === 1
    );
    assert.ok(job, "The dated catalog has a verified vacancy with employer links");
    assert.ok(draftTargets.length >= 2, "The demo has separate roles for tab-local draft testing");
    const advertUrl = job.url;
    const careersUrl = job.careers_url;
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      assert.equal(url.href.includes(encodeURIComponent(visitor)), false);
      assert.equal(request.postData(), null);
      assert.ok(["GET", "HEAD"].includes(request.method()));
      if (url.origin === base) {
        assert.ok(!url.pathname.startsWith("/api/"));
        return route.continue();
      }
      if (url.href === advertUrl || url.href === careersUrl) {
        assert.equal(request.isNavigationRequest(), true);
        assert.equal(request.headers().referer, undefined);
        return route.fulfill({
          contentType: "text/html",
          headers: { "x-frame-options": "DENY" },
          body: `<h1>${url.href === advertUrl ? "Live job advert" : "Employer careers"}</h1>`,
        });
      }
      externalReads.push(url.href);
      return route.abort();
    });
    await page.goto(base + "/discover/?view=all");
    if (snapshot.demo_resume) {
      const header = page.getByRole("complementary", {
        name: "Public preview information",
      });
      const about = header.getByRole("button", { name: "About this demo", exact: true });
      await about.tap();
      await header
        .getByText(snapshot.demo_resume.name + " · Public demo", {
          exact: true,
        })
        .waitFor();
      assert.equal(
        await header
          .getByRole("link", { name: "View résumé (PDF)" })
          .getAttribute("href"),
        "/demo/master-resume.pdf",
      );
      await about.tap();
    }
    const role = page.getByRole("button", {
      name: `Assess ${job.title} at ${job.employer}`,
      exact: true,
    });
    const listing = page.getByRole("link", {
      name: `View listing for ${job.title} at ${job.employer}`,
      exact: true,
    });
    async function followSourceInNewTab(link, url, heading) {
      assert.equal(await link.getAttribute("href"), url);
      const previous = page.url();
      const [tab] = await Promise.all([
        context.waitForEvent("page", { timeout: 8_000 }),
        link.tap(),
      ]);
      try {
        await tab.waitForURL(url, { timeout: 8_000 });
        await tab.getByRole("heading", { name: heading, exact: true }).waitFor();
        assert.equal(context.pages().length, 2);
        assert.equal(page.url(), previous);
        assert.ok(await link.isVisible());
      } finally {
        await tab.close();
      }
    }
    await visitCompany(companyColumn(page, job));
    await followSourceInNewTab(listing, advertUrl, "Live job advert");
    await role.click();
    await page.waitForURL((url) => url.searchParams.has("opportunity"));
    const inspector = page.locator(".discover-inspector");
    const titleLink = inspector.getByRole("link", { name: job.title, exact: true });
    await followSourceInNewTab(titleLink, advertUrl, "Live job advert");
    assert.equal(await inspector.getByRole("link", { name: "View job listing", exact: true }).count(), 0);
    await followSourceInNewTab(
      inspector.getByRole("link", { name: job.employer, exact: true }),
      careersUrl,
      "Employer careers",
    );
    await titleLink.waitFor();
    await inspector
      .getByRole("button", { name: "Apply later", exact: true })
      .click();
    await page.locator(".notification-card:not([inert])").filter({ hasText: "Role added to To apply." }).last().waitFor();
    await inspector
      .getByRole("button", { name: "Close opportunity details", exact: true })
      .click();
    await page.waitForURL((url) => !url.searchParams.has("opportunity"));
    await page.reload();
    await page.getByRole("button", { name: "To apply", exact: true }).click();
    await role.click();
    await inspector
      .getByRole("button", { name: "Remove from To apply", exact: true })
      .waitFor();
    assert.equal(await titleLink.getAttribute("href"), advertUrl);
    assert.equal(
      await page.evaluate((id) => localStorage.getItem(
        `employment-agency:employer-bookmarks:job:${id}`
      ), job.id),
      "true",
    );
    await documents(page, snapshot, draftTargets);
    assert.deepEqual(externalReads, [], "Reviewed vacancies never fetch replacements");
    assert.deepEqual(errors, []);
    console.log(
      "Static demo passed dated listing isolation, mobile employer links in new tabs, persistent employer bookmark, PDF/DOCX imports, editable draft exports and tab privacy.",
    );
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
