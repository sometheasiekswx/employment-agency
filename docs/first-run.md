# From a clean checkout to a first draft

[Watch the 40-second walkthrough](media/first-run.mp4) · [Install](../README.md#run-locally) · [Repeat the browser check](../CONTRIBUTING.md#browser-checks)

The same task was tested from the [previous checkout](https://github.com/sometheasiekswx/employment-agency/tree/b4c5421c4c4bdc96d14fdd6ed1b0b3454c13204e) and the revised source on Linux. Each run used an empty installation directory, a new SQLite workspace and separate local configuration. The measurements below count commands a person enters, including cloning and entering the checkout.

| Task | Previously | Current source |
| --- | --- | --- |
| Start a new personal workspace | 8 commands across two README sections | 3 commands in one block, or 1 inside the checkout |
| Return to the same workspace | Run the underlying CLI in the correct environment | Repeat the same launcher command. It reuses a completed build. |
| Start on the empty Jobs board | One suggested action, **Add opportunities** | Three links for experience, search profile and job entry, with the next incomplete step highlighted |
| Understand a disabled **Prepare application** button on a pasted job | Generic suggestion to review requirements or preferences | The role names the open check and relevant option and links to the active profile |
| Try drafting without personal data | Manually supply operation payloads and IDs or seed the full demo | One `--smoke` command verifies two PDFs in a temporary folder |
| Run an unscoped company lookup with no selected or default workspace | Could create an empty workspace and return no cooldowns | Exits with status 2 and asks for `--workspace PATH`. [Regression test](../tests/test_cli.py) |
| Export to an existing backup filename | Protected the file but printed a traceback | Asks for a new name, leaves the original ZIP unchanged and supports a fresh export. [Regression test](../tests/test_cli.py) |

The [old instructions](https://github.com/sometheasiekswx/employment-agency/blob/b4c5421c4c4bdc96d14fdd6ed1b0b3454c13204e/README.md#run-locally) required clone, change directory, virtual environment, npm install, build, pip install, initialize, serve. The [launcher](../start.py) automates the last six operations and checks for stale inputs. The underlying build still takes time and needs network access on first install.

## Release install and recovery

The [previous release instructions](https://github.com/sometheasiekswx/employment-agency/blob/592fb9d8237286d630a921468681305b28e70667/README.md#install-the-published-release) required five terminal commands. The [new instructions](../README.md#install-the-published-release) require **one file download and one command** with Python 3.11+ installed. Reopening takes the same command.

| Check on Linux | Observed result |
| --- | --- |
| Copied only `run_release.py` into a Downloads folder with spaces, with Git and Node.js absent from PATH | Installed v0.10.1, served six routes and reopened the same workspace after Ctrl+C. A nearby Python file named like the app was ignored. |
| Disabled package index access during the source launcher's pip step | Setup exited without a success marker or a career folder. On restoring access, the same command retried pip. The npm lockfile in `node_modules` and the packaged homepage kept their original modification times. |
| Made the test environment invalid by moving `pyvenv.cfg`, then ran `python3 start.py --repair` | The original environment and a test file were preserved. The existing career database stayed byte-for-byte identical and the new environment passed `--smoke`. |

To reproduce the [standalone launcher check](../tests/check_release_launcher.py) on macOS or Linux, run `python3 tests/check_release_launcher.py`. It downloads the real release and uses a temporary home. The [offline tests](../tests/test_start.py) cover interrupted stages, changed inputs, missing outputs, failed downloads, nonempty folders and repair. Run `python3 -m unittest discover -s tests -p test_start.py -v` on any platform. On Windows use `py -3` for Python.

To repeat the failed download experiment on macOS or Linux, start in a disposable fresh checkout with the normal prerequisites and a working npm connection. The first command intentionally prevents pip from downloading its build tools. Check the pip error, then run the second command. Expect one npm installation, one frontend build and two attempts at the Python install across both commands.

```sh
PIP_NO_INDEX=1 PIP_NO_CACHE_DIR=1 python3 start.py --smoke
python3 start.py --smoke
```

## What changed in the browser

| Before | After |
| --- | --- |
| [![Empty Jobs board with an Add opportunities button](evidence/first-run-before.png)](evidence/first-run-before.png) | [![Three direct links with Add your experience highlighted](evidence/first-run-steps.png)](evidence/first-run-steps.png) |

[Phone layout at 320 pixels](evidence/first-run-mobile.png) · [Why drafting is blocked](evidence/first-run-checks.png) · [Open the resulting draft](evidence/first-run-draft.png)

### Walkthrough transcript

1. **0–5 s** · Check the private folder, choose **Use this workspace**, then **Add your experience**.
2. **5–13 s** · Import the fictional resume, review and confirm the selected fact. Save the name and contact details for the CV.
3. **13–20 s** · Return to Jobs. Create a Toronto engineering profile and keep both optional draft settings off.
4. **20–27 s** · Choose **Add a job**. Enter the fictional advert, employer, location and URL. Enter `Python APIs` in **Requirements**, save and open the role.
5. **27–33 s** · The role has unverified eligibility. Follow **Edit Software roles** and select **Prepare drafts when eligibility or other checks need confirmation**. Keep stretch roles off and save.
6. **33–40 s** · Return to the same role and choose **Prepare application**. Review the CV. The role stays in Draft with eligibility unresolved and no submission.

To repeat this by hand in a disposable workspace, save `Built Python APIs and automated integration tests.` in a plain text resume. Use [the fictional name, email and job](../examples/workflow.json) with target role `Engineer` and location `Toronto`. The CLI example sets its profile options up front. The browser test starts with the defaults and checks that the disabled button explains how to proceed.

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

On Linux with Python 3.12.14, Node.js 24.22.3 and npm 11.19.1, a clean source setup started in 55.76 seconds and reopened in 0.23 seconds in one run. The standalone release launcher started in 20.64 seconds and reopened in 0.26 seconds in a separate run. Package download caches were available. These timings describe one machine and do not measure a speedup or human task completion time.

The [original first-run checkout](https://github.com/sometheasiekswx/employment-agency/tree/a87c99b1d51e3571335bbc01a63c62a5295d444e) and the [v0.10.0 wheel](https://github.com/sometheasiekswx/employment-agency/releases/tag/v0.10.0) were tested independently in directories with spaces. Both served the home, Jobs, Career, Search, History and Settings routes, passed the [agent connection check](agents.md#check-a-running-app), released the lock on Ctrl+C and returned to the same workspace ID on restart. The wheel was installed outside the checkout without an npm build. Its interface predates the checklist.

For v0.10.1, a separate upgrade test restored a backup from a fictional v0.10.0 launcher workspace, then opened the original workspace using the new wheel. The original workspace ID and draft were preserved. Both PDFs matched the originals byte for byte.

The browser run used Playwright Chromium 156. The local checks did not exercise Windows, macOS, live employer sites, paid services or real submissions. Automated accessibility checks cover a subset of accessibility requirements.
