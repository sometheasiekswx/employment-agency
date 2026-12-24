# From a clean checkout to a first draft

[Watch the 35-second walkthrough](media/first-run.mp4) · [Install](../README.md#run-locally) · [Repeat the browser check](../CONTRIBUTING.md#browser-checks)

The same task was tested from the [previous checkout](https://github.com/sometheasiekswx/employment-agency/tree/b4c5421c4c4bdc96d14fdd6ed1b0b3454c13204e) and the revised source on Linux. Each run used an empty installation directory, a new SQLite workspace and separate local configuration. The measurements below count commands a person enters, including cloning and entering the checkout.

| Task | Previously | Current source |
| --- | --- | --- |
| Start a new personal workspace | 8 commands across two README sections | 3 commands in one block, or 1 inside the checkout |
| Return to the same workspace | Run the underlying CLI in the correct environment | Repeat the same launcher command. It reuses a completed build. |
| Start on the empty Jobs board | One suggested action, **Add opportunities** | Three links for experience, search profile and job entry, with the next incomplete step highlighted |
| Try drafting without personal data | Manually supply operation payloads and IDs or seed the full demo | One `--smoke` command verifies two PDFs in a temporary folder |
| Run an unscoped company lookup with no selected or default workspace | Could create an empty workspace and return no cooldowns | Exits with status 2 and asks for `--workspace PATH`. [Regression test](../tests/test_cli.py) |

The [old instructions](https://github.com/sometheasiekswx/employment-agency/blob/b4c5421c4c4bdc96d14fdd6ed1b0b3454c13204e/README.md#run-locally) required clone, change directory, virtual environment, npm install, build, pip install, initialize, serve. The [launcher](../start.py) automates the last six operations and checks for stale inputs. The underlying build still takes time and needs network access on first install.

## What changed in the browser

| Before | After |
| --- | --- |
| [![Empty Jobs board with an Add opportunities button](evidence/first-run-before.png)](evidence/first-run-before.png) | [![Three direct links with Add your experience highlighted](evidence/first-run-steps.png)](evidence/first-run-steps.png) |

[Phone layout at 320 pixels](evidence/first-run-mobile.png) · [Open the resulting draft](evidence/first-run-draft.png)

### Walkthrough transcript

1. **0–5 s** · Check the private folder, choose **Use this workspace**, then **Add your experience**.
2. **5–13 s** · Import the fictional resume, review and confirm the selected fact. Save the name and contact details for the CV.
3. **13–21 s** · Return to Jobs. Choose roles and locations. Create a Toronto engineering profile and decide how to handle missing evidence and unknown eligibility.
4. **21–30 s** · Open **Add a job**, paste a fictional advert, save it and choose **View saved role → Prepare application**.
5. **30–35 s** · Inspect the CV. The role stays in Draft and still shows the employer and availability checks needed before applying.

The recording uses the [Playwright scenario](../tests/first-run-browser.cjs) and [fictional inputs](../examples/workflow.json). The temporary workspace path belongs to the test. The video has reading pauses and captions, with the automated viewport resize cut out. The screenshot comparison uses the same 1280 × 820 viewport. The browser check blocks off-origin HTTP requests, tests keyboard activation and verifies one draft, a rendered PDF and zero submissions. It also runs Axe WCAG A/AA checks and checks page width on the checklist at 320 and 1280 pixels.

## Run the checks

From a fresh checkout, use Python 3.11+ and Node.js 24+ with npm. PowerShell users can substitute `py -3` for `python3` and `.\.venv\Scripts\python.exe` for `.venv/bin/python`.

```sh
python3 start.py --check
python3 start.py --smoke
python3 start.py --smoke
```

Both runs should print the same JSON on standard output.

```json
{"status": "draft", "fictional": true, "verified": ["resume.pdf", "cover-letter.pdf"], "submitted": 0}
```

Follow the [browser setup](../CONTRIBUTING.md#browser-checks). For the walkthrough, run this on macOS or Linux after installing Playwright Chromium and FFmpeg.

```sh
EA_RECORD_FIRST_RUN=1 BROWSER_CHANNEL=chromium .venv/bin/python tests/run_browser_checks.py --first-run
```

Open `output/playwright/first-run/first-run.webm` and the PNGs beside it. The default [CI workflow](../.github/workflows/check.yml) runs the clean build and fictional example across three operating systems. The Linux browser job exercises the same UI with Chrome.

### Observed results

On Linux with Python 3.12.14, Node.js 24.22.3 and npm 11.19.1, the current checkout started in 55.76 seconds including setup and reopened in 0.23 seconds in one run. Package download caches were available. These timings describe one machine and do not measure a speedup or human task completion time.

The current checkout and the [SHA-256-pinned v0.10.0 wheel](../README.md#install-the-published-release) were also tested independently in directories with spaces. Both served the home, Jobs, Career, Search, History and Settings routes, passed the [agent connection check](agents.md#check-a-running-app), released the lock on Ctrl+C and returned to the same workspace ID on restart. The wheel was installed outside the checkout without an npm build. Its interface predates the checklist.

The browser run used Playwright Chromium 156. The local checks did not exercise Windows, macOS, live employer sites, paid services or real submissions. Automated accessibility checks cover a subset of accessibility requirements.
