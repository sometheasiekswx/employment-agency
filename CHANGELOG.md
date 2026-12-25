# Changelog

## 0.10.1 — 25 December 2026

- PDF import and document checks now use pypdf 7.2 or later in the 7.x series. For an existing installation, [back up and test a restored copy](docs/running-locally.md#existing-environments-and-upgrades) before switching. The SQLite schema remains at version 7.

- [Download one file and run the published wheel](README.md#install-the-published-release) without a checkout or Node.js. Source setup resumes completed steps after an interruption. [Repair](docs/running-locally.md#resume-or-repair-source-setup) preserves a damaged environment before rebuilding.
- [Run the source checkout](README.md#set-up-once) with one Python command, check prerequisites or verify a fictional draft. Empty local workspaces now link directly to experience, name, search preferences and job entry.
- CLI actions, state and export no longer create an empty fallback when a workspace is missing. Use `--workspace PATH` before the command. Common invalid action inputs, existing backup filenames and busy ports now explain how to recover. A [read-only connection check](docs/agents.md#check-a-running-app) verifies a running local app.
- Searches and applications accept pay that crosses a private minimum. Comparable fixed base pay passes each workspace and profile minimum when its lower bound meets it or its upper bound exceeds it, so a range starting below the minimum can now appear in Jobs, research shortlists and preparation. An "up to" amount must exceed the minimum. Such roles carry the non-blocking note "Pay may start below private minimum" in role details, search results and agent context. The bundled guide's fingerprint changes, so start new research tasks after upgrading.

## 0.10.0 — 11 December 2026

- Each job search presents at most five jobs that fit, across different but related role types. `company-research-complete` now requires the `shortlist` an agent will present. It refuses more than five roles, more than two of one role type, repeated vacancies and unavailable roles. Find new jobs applies the same limit and leaves out roles outside the profile's preferences. Every checked listing stays in Jobs. The bundled guide's fingerprint changes, so start new research tasks after upgrading.
- Salary can now record employer-published pay or a dated market estimate with sources. Jobs and search results mark estimates with `~`. Research completion checks pay for every checked listing. A workspace salary floor also applies to searches without a selected profile.
- Exports of SQLite workspaces store each application document once instead of twice. On a workspace with about 1,000 application versions, the ZIP is 36% smaller and takes about a quarter less time to export. Workspaces that had reached the 1 GB export limit because of the repeated copies can be exported again. Restoring recreates every recovery copy and earlier ZIPs still restore; version 0.9.0 and earlier cannot restore the new ZIPs. [Backups](docs/running-locally.md#sqlite-workspaces-and-backups)
- `scripts/compact-recovery.py` shrinks the backups kept after upgrades and the workspace's older exports, and removes installed dependencies and build caches. Every backup can be rebuilt byte for byte. [Reclaim space](docs/running-locally.md#reclaim-space-after-upgrades)

## 0.9.0 — 7 December 2026

This release uses SQLite schema 7. For an existing private workspace, export a backup and verify a restored copy before upgrading. [Upgrade and recovery](docs/running-locally.md#existing-environments-and-upgrades)

- Discover groups individual role cards under each company. View listing, Remove and Apply later are always visible where available. Filters holds the board totals, and role details show the reasons for recommended matches.
- The narrow tablet sidebar layout pairs search with Filters beneath the view tabs. On phones and tablets, the floating navigation dock keeps all five destinations within reach.
- Jobs and To apply have separate AI prompt copy buttons. A temporary notification confirms a successful copy without moving the toolbar.
- Opportunities scrolls continuously. Jobs displays at most ten matching listings per company and fills openings after decisions. History and the listing editor load smaller result sets. The local board defers descriptions and document validation until needed, and reuses compressed overviews, rankings and indexed history.
- Greenhouse placeholders fall back to the opening ID or the verified posting. The app can repair old placeholder groups, record attachment errors without reversing a submission, and confirm requirements for a single job.
- Logo backfill can replace a mistaken image after verifying the current checksum, the official source and the selected replacement checksum. The previous image and its provenance are retained.
- The AI research prompt asks for at most 10 fitting roles per company in the presented shortlist, with saved highlights first, a mix of role types, and a count of omitted roles. Completion still covers every checked job. The handoff judges fit against the profile's target roles and confirmed facts, explains when highlights are required, warns against repeated job-board probing and documents logo retrieval limits. The bundled guide's fingerprint changes, so start new research tasks after upgrading.

## 0.8.0 — 30 November 2026

Drag the desktop sidebar’s full edge to keep a labeled width between 219 and 272 px or snap to the compact icon rail. The minimized rail keeps the original icon sizes and puts 2 px between buttons. On mobile, tap or drag the dock’s top edge to open it below the page header with Profile details expanded. The compact dock includes a Search tab. [Navigation design](DESIGN.md#composition-and-navigation)

When upgrading from 0.7.0, export the workspace and verify a restored copy before switching to the schema 7 build. [Upgrade and recovery](docs/running-locally.md#existing-environments-and-upgrades)

- Find new jobs and Import URL use String’s free access for public pages. Firecrawl can read up to two pages per search after String confirms quota exhaustion. Official job feeds, PDFs and logos keep their dedicated readers. [Discovery settings](docs/running-locally.md#find-new-jobs)
- Copy agent instructions with the actual workspace connection and a bundled, fingerprinted workflow guide. Research completion now requires task-scoped source receipts and valid company logos or documented retrieval attempts, while retaining partial and blocked coverage as explicit gaps.
- Combine bookmark and agent-mark choices into **Apply later → To apply**. SQLite schema 7 rebuilds the queue indexes; the tagged 0.7.0 wheel uses schema 6.
- Keep company columns and remaining review order stable during save, remove and Undo. Preserve optimistic decisions across superseded or failed refreshes.
- Show original company logos in group headers and opened details without added backgrounds. Put titles at the top of previews, stack Remove and Apply later vertically, and place status beside location. Keep the generic work-rights confirmation notice in details.
- Enforce company allowance for pending choices and recoverably remove remaining Jobs after two distinct confirmed submissions. Preserve submitted versions, uncertain holds and removal history.
- Require reviewed, evidence-backed pairs of highlights when research covers a company with more than two suitable distinct roles. Retain every other eligible role and report missing or stale comparisons.
- Publish a dated, reviewed public catalog with official logo evidence, supported highlights and sample activity instead of automatically replacing listings from live feeds.
- Refresh current setup, architecture and security guidance; keep dated task evidence separate and local design-tool state out of Git.

## 0.7.0 — 14 November 2026

Prepare an application and open its CV in the same role workspace. Self-apply follows **Open application site → I've applied**, retaining actual submission evidence and exact documents. The local connected agent can prepare and submit a named role when started with explicit authority and a supported runtime/channel. Missing information and uncertain outcomes pause for help. Hosted and public-demo execution remain disabled.

This release uses SQLite schema 6 and the earlier **For my agent** queue. It also includes the company submission rules, private remote/development workflows and current React/Python architecture developed since 0.6. See the [release notes and verified wheel](https://github.com/sometheasiekswx/employment-agency/releases/tag/v0.7.0) and [upgrade guidance](docs/running-locally.md#existing-environments-and-upgrades).

## 0.6.0 — 30 October 2026

The then-current white/Sky Blue interface reduced visual noise and expanded the offline fictional demo to 14 dated job snapshots and 12 generated packages. README media, source setup and packaged-wheel checks were updated. Later source changes replace that visual direction. [Release notes](https://github.com/sometheasiekswx/employment-agency/releases/tag/v0.6.0)

## 0.5.0 — 30 October 2026

Added the populated offline demo, README walkthrough media and Python-only wheel installation guidance, with the then-current Sky Blue theme. Shared workspace storage, React frontend and hosted-pilot work between 0.1.1 and 0.5 are retained in the [historical documentation](docs/README.md#decisions-and-historical-evidence). [Release notes](https://github.com/sometheasiekswx/employment-agency/releases/tag/v0.5.0)

## 0.1.1

Validate restored job links at rendering time and restrict package download IDs, including for manually edited or externally supplied workspace archives.

## 0.1.0

Initial local-first release: confirmed career facts and imports, multiple search profiles, supported live-source adapters, explainable matching, bounded resumable runs, editable documents and email drafts, scoped optional AI selection, review history and portable recovery.

Known limits: Latin-script PDF templates, lexical matching, configured-source coverage and no live paid-provider verification. All applications require human review and manual submission.
