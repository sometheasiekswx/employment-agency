# Contributing

Start with a fictional workspace. Keep real resumes, state, recordings, browser traces, exports, private paths and tokens out of Git and public reports. For a problem with an installation, [open a bug report](https://github.com/sometheasiekswx/employment-agency/issues/new?template=bug.yml). For a product change, [suggest an improvement](https://github.com/sometheasiekswx/employment-agency/issues/new?template=idea.yml). Follow [Security](SECURITY.md) for sensitive reports.

## First checkout

For a PR, [fork the repository](https://github.com/sometheasiekswx/employment-agency/fork) and use the HTTPS clone URL of your fork. To try the original without a fork, use the commands below. Install [Git](https://git-scm.com/downloads), [Python 3.11+](https://www.python.org/downloads/) with venv and [Node.js 24+](https://nodejs.org/) with npm. No provider keys, private workspace, hosted account or global Python packages are required.

```sh
git clone --depth 1 https://github.com/sometheasiekswx/employment-agency.git
cd employment-agency
python3 start.py --check
python3 start.py --smoke
```

On Windows PowerShell, the first two lines are identical. Then run:

```powershell
py -3 start.py --check
py -3 start.py --smoke
```

The first check reports tool versions. The second runs the [source installation](docs/running-locally.md#install-from-source) on a fresh checkout and verifies [one fictional draft](examples/first_draft.py). Expect `"status": "draft"`, two verified PDFs and `"submitted": 0`. It cleans up its temporary data. To install or rebuild without running the example, use `python3 start.py --setup` (Windows `py -3 start.py --setup`). This refreshes the checkout's `.venv` and `frontend/node_modules`. Use a separate checkout from your personal installation.

1. Create a branch with `git switch -c fix/short-description`. Read [AGENTS.md](AGENTS.md) and the relevant row below. The [documentation index](docs/README.md) identifies current behavior and historical records.
2. Reproduce a problem with a [fictional example](examples/workflow.json). For a small first change, improve a validation message, add the corresponding failure test and update the troubleshooting guide. [Live editing](#live-frontend-development) uses an isolated local workspace.
3. Run the relevant checks. Review `git status --short`, stage specific files, and inspect `git diff --cached` and `git diff --cached --check` for private or generated content.
4. Commit and push your branch to your fork. Open a PR against `sometheasiekswx/employment-agency:main`. Explain what changed for users, how to reproduce it, which checks passed and what remains unverified. Use only fictional data in evidence.

## Structure

| Location | Responsibility |
| --- | --- |
| `frontend/src/app/` | Next.js routes, root providers and shared CSS |
| `frontend/src/features/` | Career, search, applications/editor, history and settings components |
| `frontend/src/components/` | Shared forms, actions, navigation, draft guards and workspace state |
| `frontend/src/lib/` | API models, explicit local/hosted transport, authentication and formatting |
| `employment_agency/service.py` | Python application operations; rules and validation stay here |
| `employment_agency/store.py`, `packages.py` | Workspace transactions, canonical documents, integrity and recovery |
| `employment_agency/server.py`, `hosted.py` | Local/hosted HTTP boundaries and shared frontend assets |
| `frontend/out/`, `employment_agency/web/` | Generated static export and packaged copy, both ignored by Git |
| `tests/` | Python contracts and production-export browser workflows |
| `run_release.py`, `start.py`, `examples/` | Standalone release launcher, source setup and runnable examples |
| `scripts/`, `.github/workflows/` | Research hooks, demo packaging, verification and CI |
| `mobile/`, `supabase/` | Optional native clients and hosted storage schema |
| `docs/`, `tasks/` | User guides and decisions, then historical plans and receipts |

The frontend uses React and TypeScript with Next.js App Router. The local app and hosted pilot serve a static export alongside Python APIs, with no second Node production server or Server Actions. Private workspaces are read at runtime. The separate public-demo build has a browser-only adapter for tab-local drafts and packages approved public inputs. A built Python wheel includes the normal export and needs no Node runtime.

## Setup and checks

Run from the checkout after [setup](#first-checkout). In PowerShell replace `.venv/bin/python` with `.\.venv\Scripts\python.exe` and `python3` with `py -3`. Stop live development before a production build.

| Change | Focused check |
| --- | --- |
| Documentation links | `python3 -m unittest discover -s tests -p test_docs.py -v` |
| Launcher or CLI | `.venv/bin/python -m unittest discover -s tests -p test_start.py -v` and repeat with `test_cli.py` |
| Published release launcher | `python3 tests/check_release_launcher.py` on Linux or macOS. Downloads the pinned wheel in a temporary home and checks the running app twice. |
| Agent connection check | `.venv/bin/python -m unittest discover -s tests -p test_company_avoid.py -k agent_connection -v` |
| Career, search or application components | `npm --prefix frontend test -- src/features/search` (substitute your feature directory) |
| First-run UI | Rebuild, then [run the browser check below](#browser-checks) with `--first-run` |
| Storage or document versions | `.venv/bin/python -m unittest discover -s tests -p 'test_sqlite*.py' -v` and [wheel checks](#builds-and-hosted-releases) |
| Public preview, deployment or hosted pilot | [Public checks](docs/demo.md#build-the-public-preview-locally), [deployment checks](docs/public-demo-deployment.md) and [hosted fixtures](docs/hosted-pilot.md) |
| Native clients | [iOS and Android build and fixture checks](mobile/README.md#verify-with-fictional-data) |

Run the core suite before a code PR. The Python suite uses the built web assets.

```sh
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend test
node --test tests/check-public-demo.test.mjs tests/stage-public-demo.test.mjs tests/promote-public-demo.test.mjs
npm --prefix frontend run build
.venv/bin/python -m unittest discover -s tests -q
```

[CI](.github/workflows/check.yml) also checks package advisories, runs on Linux, macOS and Windows, and verifies browser workflows, the wheel and deployment boundaries. Keep GitHub credentials, signing keys and deployment secrets out of contributor setup.

## Browser checks

After setup and a production build, test the first draft on an empty SQLite workspace. Playwright can download its own Chromium into the user cache. No system Chrome installation is needed for this route.

```sh
npx --prefix frontend playwright install chromium ffmpeg
BROWSER_CHANNEL=chromium .venv/bin/python tests/run_browser_checks.py --first-run
```

```powershell
npx --prefix frontend playwright install chromium ffmpeg
$env:BROWSER_CHANNEL = 'chromium'
.\.venv\Scripts\python.exe tests/run_browser_checks.py --first-run
```

Omit `--first-run` for the full local and hosted browser suite. It uses temporary services with fictional data. On Linux machines missing browser libraries use `npx --prefix frontend playwright install --with-deps chromium ffmpeg` with the appropriate system privileges. Leave `BROWSER_CHANNEL` unset to use installed Google Chrome as CI does. The optional Python connected-application checks use their own Chrome installation.

To check the first draft in WebKit, run `npx --prefix frontend playwright install webkit`, then repeat the `--first-run` command with `BROWSER_ENGINE=webkit`.

First-run screenshots go to `output/playwright/first-run/`. Set `EA_RECORD_FIRST_RUN=1` to record the walkthrough. For the full suite, `EA_RECORD_BELL_VIDEO=1` saves the Bell Toggle recording to `output/playwright/review-tag/bell-toggle/bell-toggle.webm`.

## Codex research gate integration check

The default Python suite covers the gate's response validation, tool matching, installer preservation and read-only diagnostic. To also exercise a locally installed Codex dispatcher on macOS/Linux:

```sh
python3 tests/check_codex_research_gate.py
```

This optional check needs a recent Codex CLI and `curl` on PATH; it was verified with Codex `0.167.0-alpha.4.1`. It creates disposable configuration and local mock model/MCP/HTTP services. No account, model credits or employer traffic is used. Hook trust is bypassed only inside that synthetic fixture. It proves denial and recovery for shell, MCP search/browser and nested code-mode dispatch, not the interactive trust UI or every built-in browser implementation.

## Live frontend development

After the [source installation](#first-checkout), use a separate fictional workspace and configuration for development. From the software checkout on macOS or Linux:

```sh
EA_CONFIG_HOME=.dev-config .venv/bin/python -m employment_agency --workspace workspace-dev init
EA_CONFIG_HOME=.dev-config .venv/bin/python -m employment_agency --workspace workspace-dev dev
```

This uses `workspace-dev`, not your personal career workspace. In Windows PowerShell:

```powershell
$env:EA_CONFIG_HOME = '.dev-config'
.\.venv\Scripts\python.exe -m employment_agency --workspace workspace-dev init
.\.venv\Scripts\python.exe -m employment_agency --workspace workspace-dev dev
```

Open **http://127.0.0.1:3000**. Next.js runs on port 3000 and Python runs on port 8766. **Ctrl+C stops both and releases the workspace.** If a port is occupied, stop the other app or append `--port 8767 --frontend-port 3001` to the startup command and open **http://127.0.0.1:3001**.

To open a different folder, replace `workspace-dev` with its path. Keep `--workspace` before `dev`.

The launcher configures the exact frontend origin and API/file proxy automatically, preserving origin/token checks. For a manual two-terminal setup, `serve --frontend-origin http://127.0.0.1:3000` and `npm --prefix frontend run dev -- --hostname 127.0.0.1 --port 3000` remain available. Test final behavior using the production export too.

Next.js may regenerate tracked `frontend/next-env.d.ts` to point at development route types while `dev` is running. Stop development and run the production build before reviewing the final diff; do not hand-edit generated route declarations.

The launcher lifecycle is covered by `python -m unittest discover -s tests -p test_development.py -v`. On macOS/Linux with Chrome installed, `python tests/check_development.py` checks the actual Next.js proxy, CSS Fast Refresh and shutdown/restart using a separate temporary source tree and fictional workspace. Local verification was performed on macOS; Windows console cleanup has not been verified locally.

For live changes through an existing private phone URL, use the [Tailscale development gateway](docs/tailscale.md#live-code-changes-on-the-same-private-url). It adds Caddy and Python source reloads while retaining the owner/origin/token checks. `python -m unittest discover -s tests -p 'test_live_*.py' -v` verifies private gateway access, WebSockets and reload lifecycle; `python tests/check_private_development.py` proves real Next Fast Refresh before and after a Python behavior change in an isolated fictional workspace. These checks require Caddy, and the browser check requires Chrome. Normal local `dev` remains a two-process option.

## Interface styling

Use the tokens and component rules in [DESIGN.md](DESIGN.md). Shared styles live in `frontend/src/app/globals.css`; the company board and role inspector also have feature styles under `frontend/src/features/discover/`. The current application journey lives in `frontend/src/features/applications/opportunity-application.tsx`. Check the rendered component and its scoped styles before changing a control: historical task screenshots and older button selectors are not a map of the current interface.

## Adding or changing a feature

1. Put the page behavior in its feature folder and reusable controls in `components/`. Routes should remain small. Prefer component composition over global event listeners or post-render DOM editing.
2. Add Python operations and validation before exposing them. Update the TypeScript models and use the existing API client; do not replace global `fetch`, access local paths from a hosted component or duplicate server rules in JavaScript.
3. Keep editable drafts local to their form. Refreshing server state must not replace a draft. Components remount when the workspace changes; pending responses from a previous workspace are rejected.
4. Use semantic controls, explicit labels, visible focus and local error messages. Preserve cancellation, retries, keyboard operation and unsaved-edit warnings. Text from adverts and files must remain React text, never HTML.
5. Add behavior tests for success and relevant failure cases. Keep submitted document bytes immutable. Preserve meaningful assertions in the existing workflow tests; change selectors only for deliberate UI changes.
6. Update the parity contract and documentation when behavior changes. Run the whole relevant set of checks before publishing. A mock-provider test does not prove real Google OAuth, production storage or native desktop dialog behavior.

## Builds and hosted releases

The public showcase deploys automatically after the full `Checks` matrix passes for a current `main` revision. CI publishes the tested static artifact to its dedicated Vercel project and verifies it before and after promotion. See [public deployment and recovery](docs/public-demo-deployment.md). Keep this separate from the private hosted pilot: root `vercel.json` and the local `.vercel` link belong to that Flask deployment, whose releases remain explicit.

Run `npm --prefix frontend run build` before `python -m pip wheel --no-deps .`. The build copies the static export into the Python package. Vercel remains configured as a Flask application; its build command installs and builds the frontend. Select Node.js 24+ for the build environment. Server-side Supabase keys stay in Python environment configuration, never a `NEXT_PUBLIC_` variable.

Run `python tests/check_wheel.py path/to/the-built.whl` to install the candidate outside the checkout and verify packaged routes, document generation and submitted snapshot export/restore. CI performs this check on all three operating systems.

With the frontend dependencies and Playwright Chrome installed, add `--browser` to verify the installed wheel's application queues in a real browser. Linux CI requires this check. It uses fictional versioned applications to check that submitted jobs appear once, older or later drafts stay out of Active, filters/counts agree, and History retains the documents. Testing the source frontend alone does not verify the files distributed in a wheel.

Vercel installs Python dependencies before running its configured frontend build. `[tool.uv] package = false` tells that dependency bootstrap to use the source checkout without building an incomplete wheel. Local distributors still build the frontend and use pip/setuptools to produce complete wheels. `python tests/check_hosted_install.py` (requires uv) reproduces the pre-frontend dependency phase in a disposable folder; Linux CI runs it. Do not remove the complete-wheel asset check to work around a deployment ordering error.

The browser runner checks all six routes at 320/768/1024/1440 with Axe WCAG A/AA checks, keyboard navigation, unsaved drafts, stable navigation targets, reduced motion, the responsive header and 200% text. Keep shared design guidance in `DESIGN.md` and task documentation. Local design-tool state under `.impeccable/` is ignored by Git. React Bits attribution and local adaptations are recorded in `docs/dependencies.md`.

Both Python servers allow exact hashes of Next's generated inline bootstrap scripts in their CSP. Do not add `unsafe-inline` or `unsafe-eval` to make a build work. Test direct routes, client navigation, HEAD/prefetch, downloads and PDF previews through the Python server.

Do not format or hand-edit `frontend/out/` or `employment_agency/web/`. Whitespace changes in generated HTML can break React hydration even when the page still appears to load. The repository's `.prettierignore` excludes generated output. If it has been changed, rebuild with `npm --prefix frontend run build`; edit the TSX/CSS sources instead.

Legacy JSON workspaces use schema 2. Current local SQLite databases use schema 7. Git snapshots use schema 3. Portable SQLite exports use schema 4, and schema 3 exports still restore. Export the existing workspace, restore it to a disposable folder and test the candidate there before switching the installed build. Keep the previous wheel and commit for recovery. [Workspace migration and recovery](docs/running-locally.md#sqlite-workspaces-and-backups)

## Repository administration

These settings belong to the public repository and are independent of installation and pull requests. Only maintainers with repository administration access should change them. Use the **About** gear to add the search topics from [project metadata](pyproject.toml). In **Settings → Advanced Security**, enable **Private vulnerability reporting**. Keep the [private contact instructions](SECURITY.md#report-a-security-concern) available even when the GitHub form is enabled.

The equivalent GitHub CLI commands add topics without dropping unrelated ones and enable the private form. They don't send a report.

```sh
gh repo edit sometheasiekswx/employment-agency --add-topic job-search,job-application-tracker,resume-builder,cover-letter,local-first,ai-agents
gh api --method PUT repos/sometheasiekswx/employment-agency/private-vulnerability-reporting
```

Read back both settings with the following commands. Check that all six topics are present and `enabled` is true. Package keywords alone do not change the Topics field on GitHub.

```sh
gh api repos/sometheasiekswx/employment-agency/topics
gh api repos/sometheasiekswx/employment-agency/private-vulnerability-reporting
```
