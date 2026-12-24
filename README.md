<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/public/agency-header-on-dark.svg">
  <img src="frontend/public/agency-header-on-light.svg" alt="Agency." width="180">
</picture>

# Employment Agency

**Compare jobs, draft a CV and cover letter from confirmed experience, and keep a copy of exactly what you sent.**

<p>
  <a href="https://github.com/sometheasiekswx/employment-agency/actions/workflows/check.yml"><img src="https://github.com/sometheasiekswx/employment-agency/actions/workflows/check.yml/badge.svg" alt="Checks"></a>
  <a href="https://github.com/sometheasiekswx/employment-agency/releases"><img src="https://img.shields.io/github/v/release/sometheasiekswx/employment-agency?color=C994F3" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-26272A" alt="MIT licence"></a>
</p>

[**Try the live demo**](https://employment-agency-demo.vercel.app/discover/) · [Install](#run-locally) · [Give this to an agent](#use-your-agent) · [Contribute](CONTRIBUTING.md) · [All guides](docs/README.md)

</div>

Employment Agency is a local job search and application tracker for **job seekers**. It runs in your browser on your computer. Importing a resume, comparing a pasted advert and drafting documents locally need no account, AI subscription or API key.

## What it does and what it doesn't do

| It helps you | Where it stops |
| --- | --- |
| Collect jobs from adverts, links and [supported sources](docs/running-locally.md#find-new-jobs) you choose | It isn't a recruitment agency, an employer job board or a background search service. It doesn't cover every vacancy or get around sign-ins. |
| Compare requirements with experience you confirm and see gaps | Text matches don't verify qualifications, work rights or sponsorship. There is no ATS score or guarantee of an interview. |
| Draft a CV and cover letter, edit them and keep a history of the versions you used | It won't verify the truth of your resume or know what you sent elsewhere. Check each claim and record manual submissions yourself. |
| Shortlist jobs, apply yourself or start [optional assisted submission](docs/apply-for-me.md) | Saving and drafting send nothing to employers. Starting **Apply for me** on a configured local installation authorizes disclosure and submission for the selected roles. Unsupported sites can require your help. |

Your career folder contains personal data. Keep it private and back it up. Online discovery contacts external services. Review [data boundaries and permissions](SECURITY.md) before connecting tools.

**Try it in one tab.** Open the [demo](https://employment-agency-demo.vercel.app/discover/), choose a role, check **Career evidence**, then choose **Apply later** and open **To apply**. Use the sample profile. New drafts disappear on reload, while shortlist choices can persist in this browser. [Demo privacy and recordings](docs/demo.md)

<a href="https://employment-agency-demo.vercel.app/discover/">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/discover-review.png">
    <img src="docs/media/discover-review.gif" alt="Public demo on desktop showing company listings, the Singapore filter, career evidence and adding a role to To apply" width="1120">
  </picture>
</a>

[Full desktop GIF](docs/media/discover-review.gif) · [Static preview](docs/media/discover-review.png)

## Run locally

Your software folder holds the app. Your **private career workspace** holds your resume, jobs and applications. Choose a new folder outside the software and any public repository. The examples use `Documents/my-career-workspace`. If you already have career data, [back up and test a restored copy before upgrading](docs/running-locally.md#existing-environments-and-upgrades).

| Choose your starting point | What you need |
| --- | --- |
| [Install the published release](#install-the-published-release) | [Python 3.11+](https://www.python.org/downloads/) with pip and venv |
| [Run this checkout](#set-up-once) for the new checklist and launcher | Python 3.11+, [Node.js 24+ with npm](https://nodejs.org/) and [Git](https://git-scm.com/downloads) to clone |
| [Try a fictional draft or change the code](CONTRIBUTING.md#first-checkout) | The same source tools. No personal data needed |

### Install the published release

For a **new workspace**, open [run_release.py](run_release.py) and select **Download raw file**. Save it as `run_release.py` in Downloads. You can inspect the script before running it. Open a terminal and use the command for your platform.

**macOS or Linux**

```sh
python3 -I "$HOME/Downloads/run_release.py"
```

**Windows PowerShell**

```powershell
py -3 -I "$HOME\Downloads\run_release.py"
```

The first run installs the [v0.10.0 wheel](https://github.com/sometheasiekswx/employment-agency/releases/tag/v0.10.0) and its dependencies into an isolated environment. Pip checks the release SHA-256. No Git or Node.js is needed. The wheel has the interface from that tag. [See what changed since release](CHANGELOG.md#unreleased).

Open the address printed in the terminal and follow [your first draft](#your-first-draft). **Repeat the same command to return.** The launcher keeps its own workspace path. [Choose another location, recover or install manually](docs/running-locally.md#install-a-release-wheel)

<a id="quickstart"></a>

### Set up once

**For the current source**, clone the repo and run [start.py](start.py). Already in a checkout? Run just the last line. The launcher builds the UI, installs Python packages in `.venv`, creates a new SQLite workspace if needed and starts the app. Repeat the last line from this folder to reopen it.

```sh
git clone --depth 1 https://github.com/sometheasiekswx/employment-agency.git
cd employment-agency
python3 start.py --workspace "$HOME/Documents/my-career-workspace"
```

<details>
<summary><strong>Windows PowerShell</strong></summary>

```powershell
git clone --depth 1 https://github.com/sometheasiekswx/employment-agency.git
cd employment-agency
py -3 start.py --workspace "$HOME\Documents\my-career-workspace"
```

</details>

If setup is interrupted, fix the reported problem and repeat the same command. Completed steps with unchanged inputs are reused. [Recover a damaged environment](docs/running-locally.md#resume-or-repair-source-setup)

Use `python3 start.py --check` to check prerequisites before installation. On Windows replace `python3` with `py -3`. [Build steps and troubleshooting](docs/running-locally.md#install-from-source) · [Before and after, with reproducible checks](docs/first-run.md)

## Your first draft

[Watch a fictional resume become a draft](docs/media/first-run.mp4) · [Screenshots, test steps and transcript](docs/first-run.md)

Open **[http://127.0.0.1:8766](http://127.0.0.1:8766)** and choose **Use this workspace** after checking the folder. Leave the terminal running. **Ctrl+C** stops the app. If the port is busy, append `--port 8767` and open the printed address. Use `127.0.0.1` exactly.

1. **Career profile → Import resume**. Choose **Import for review**, then **Review master changes**. Confirm only accurate statements. Save your name and contact information under **Your details**.
2. **Search preferences → Create your first profile**. Name it and add target roles and locations. Pasted adverts usually have unverified availability. If you want to draft while checks are open, select **Prepare drafts when eligibility or other checks need confirmation**. Choose **Save profile**.
3. **Add opportunity → Paste an advert or add details manually**. Enter the title, advert, employer, location and source URL. Copy the advert’s **Requirements** one per line. Choose **Save job → View saved role**.
4. **Prepare application** opens a draft. Review the CV and cover letter. Verify eligibility and availability before applying.

**Button disabled?** Check **Career evidence** and **Listing details** first. You need matching confirmed experience. With the default settings, unknowns and missing evidence can each block a draft. [Review the options and reopen the saved role](docs/getting-started.md#if-prepare-application-is-disabled).

Drafting sends nothing. **Apply for me** authorizes a configured agent to prepare and submit for the selected roles. [Understand the permissions](docs/apply-for-me.md) before starting it.

## Use your agent

Paste this into a coding agent with terminal access for a first run without personal data.

```text
Use https://github.com/sometheasiekswx/employment-agency in a fresh checkout.
Read AGENTS.md and CONTRIBUTING.md. Run python3 start.py --check, then
python3 start.py --smoke (Windows: py -3). Report the JSON result or the
first failing step. Use only the disposable fictional example. Do not open
my career data, connect providers, research employers or submit anything.
```

**Want the agent to set up your own workspace?** Use the [local installation prompt](docs/agents.md#start-a-new-workspace) with your chosen folder.

**Already installed, including from a wheel?** Start the local app and run the [read-only connection check](docs/agents.md#check-a-running-app). For a real search, choose your profile and use **Jobs → Copy AI research prompt**. It includes your local connection and the matching research guide. Share it only with a trusted agent on the same machine. [Agent workflow and limits](docs/agents.md#research-five-companies)

### Enable the Codex job research gate

Optional, for Codex users with the source checkout and an initialized private SQLite workspace. Use the same workspace path and port as the running app.

```sh
.venv/bin/python scripts/setup-codex-job-research-gate.py --workspace "$HOME/Documents/my-career-workspace"
```

This changes the workspace's Codex configuration and disables native hosted WebSearch. Open the **career workspace** in Codex and review and trust both project hooks. [Verification, Windows instructions and tool coverage](docs/agents.md#enable-the-codex-job-research-gate)

## Test locally

From the source checkout, `python3 start.py --smoke` creates a temporary SQLite workspace and verifies a fictional draft with two PDFs and zero submissions. [First contribution, targeted tests and full checks](CONTRIBUTING.md#first-checkout) · [Report a problem](https://github.com/sometheasiekswx/employment-agency/issues/new/choose) · [Security](SECURITY.md)

## The workspace

| To do this | Go here |
| --- | --- |
| Bring in jobs from your own sources | [Search preferences → Find new jobs](docs/running-locally.md#find-new-jobs) |
| Save, remove or recover a role | **Jobs → Apply later → To apply** or **Applications → Removed → Restore** |
| Submit yourself and keep a record | [Open application site → I've applied](docs/getting-started.md#6-apply-and-record-what-happened) |
| Compare exact document versions | [History and document editing](docs/document-editor.md) |
| Move your data to another machine | [Settings → Export private workspace](docs/running-locally.md#back-up-without-upgrading) |

<details>
<summary><strong>Watch the mobile walkthrough</strong></summary>

### Mobile · Search, assess, swipe

Search as you type. Swipe anywhere in the partial sheet to expand or close. Keep swiping upward to move straight into reading.

<p align="center">
  <a href="https://employment-agency-demo.vercel.app/discover/">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/mobile-review.png">
      <img src="docs/media/mobile-review.gif" alt="Public demo on mobile showing live search, swiping the opportunity sheet open to review a role, and returning to the results" width="390">
    </picture>
  </a>
</p>

<p align="center">
  <a href="docs/media/mobile-review.gif">Full mobile GIF</a> · <a href="docs/media/mobile-review.png">Static preview</a>
</p>

</details>

<details>
<summary>See document review and preserved history</summary>

<a href="https://employment-agency-demo.vercel.app/discover/?view=applications&amp;section=active">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/application-documents.png">
    <img src="docs/media/application-documents.gif" alt="Public demo showing a sample application’s CV and cover-letter files, source evidence and preserved version in History" width="1120" loading="lazy">
  </picture>
</a>

[Full documents GIF](docs/media/application-documents.gif) · [Static document preview](docs/media/application-documents.png) · [Capture provenance](docs/demo.md#current-interface-gifs)

</details>

## Documentation

[All guides](docs/README.md) · [System design](docs/system-design.md) · [Design system](DESIGN.md) · [Private phone access](docs/tailscale.md) · [Native wrappers](mobile/README.md) · [Public demo deployment](docs/public-demo-deployment.md) · [Hosted pilot](docs/hosted-pilot.md)

Original code is [MIT](LICENSE). Third-party components and fonts retain their own licences. [Dependencies and notices](docs/dependencies.md).
