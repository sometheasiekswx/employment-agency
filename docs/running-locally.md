# Running locally

Build from the **software checkout**, which contains `pyproject.toml`, `frontend/` and `employment_agency/`. Keep the **career workspace** in a separate folder. New local workspaces keep live records in `workspace.sqlite3` and publish `state.json` and `state/` for private Git. Select the data folder using `--workspace` or **Settings → Workspace files → Open Folder**. Start with the [personal-workspace quick start](../README.md#run-locally), then follow [your first application](getting-started.md). Replace the example paths with your own.

## Which command do I run next?

| Situation | Action |
| --- | --- |
| First install, no development tools | [Python-only release](../README.md#install-the-published-release). Start in a terminal outside any source checkout. |
| Fresh software checkout | Run `python3 start.py --check`, then the [launcher](#install-from-source). Use `py -3` on Windows. |
| Returning to a release | Repeat the [launcher command](../README.md#install-the-published-release). For a manual install, repeat only the `cd` and `serve` lines. |
| Returning to a source checkout | Repeat `start.py --workspace` with the path you intend to open. If you switched folders in Settings, use the new path. |
| Trying the app with fictional data | Run [one temporary draft](agents.md#make-a-fictional-draft) or [open a populated local demo](demo.md#start-and-reopen). |
| Missing data, an upgrade or an old snapshot | Stop and check the active folder. Follow [upgrade and recovery](#existing-environments-and-upgrades) before opening a different version. |

For the [manual v0.10.1 installation](#manual-release-installation), use these commands from a new terminal. If you used `run_release.py`, keep using that file instead.

```sh
cd "$HOME/EmploymentAgency/v0.10.1"
.venv/bin/python -m employment_agency --workspace "$HOME/Documents/my-career-workspace" serve
```

```powershell
cd "$HOME\EmploymentAgency\v0.10.1"
.\.venv\Scripts\python.exe -m employment_agency --workspace "$HOME\Documents\my-career-workspace" serve
```

## Find the software folder

`cd employment-agency` means “enter a child folder of the directory I am currently in.” It does not search your computer. If that fails, stop and locate the checkout in Finder. On macOS you can type `cd `, drag the software folder from Finder into Terminal, and press Return. Confirm the location:

```sh
pwd
ls pyproject.toml frontend/package.json
```

For repositories stored under `Documents/GitHub`, the command is:

```sh
cd "$HOME/Documents/GitHub/employment-agency"
```

Clone only when you do not already have a checkout. A failed clone (network, access or destination already exists) does not create a new usable checkout. Do not continue through errors or clone inside the private data folder.

## Install from source

Use Python 3.11+ and Node.js 24+ with npm. From a fresh checkout on macOS or Linux, run

```sh
python3 start.py --workspace "$HOME/Documents/my-career-workspace"
```

In Windows PowerShell, run

```powershell
py -3 start.py --workspace "$HOME\Documents\my-career-workspace"
```

The launcher installs in the checkout on first use. It accepts a new or empty directory or an existing live SQLite workspace outside this checkout. It refuses unrelated files, legacy data and incomplete snapshots. Your private folder remains separate from `.venv`, the browser build and dependencies. Check the path before opening it. **Open Folder** can switch to another workspace for this session and remember it for the plain CLI. An explicit launch path always takes precedence.

- `--check` checks tool versions and Python support for virtual environments. It does not test network access or open a workspace.
- `--setup` installs or rebuilds without opening a workspace. Stop the app first. Use it after changing UI sources or dependencies, on a partial install, or to adopt an existing source environment. For upgrades, preserve the working installation and [test in another checkout](#existing-environments-and-upgrades).
- `--smoke` uses an isolated fictional sample after setup. [Expected result](agents.md#make-a-fictional-draft)
- `--workspace PATH --port 0` picks a free port. Use the printed address, including its port. For a Codex gate use a fixed port that matches the hooks.

### Resume or repair source setup

If you closed the terminal, lost your connection or a package download failed, fix the reported problem and **repeat your original command**. This works for `--workspace`, `--smoke` and `--setup`. The launcher records the next step in the checkout’s ignored `.venv`. It waits for installation to finish before initializing a career folder.

| Interrupted during | On retry |
| --- | --- |
| Python environment creation | Finish creating the local environment. |
| Installing frontend dependencies | Restart the locked npm install. |
| Building the interface | Reuse the completed npm install and rebuild the interface. |
| Installing Python packages | Reuse the completed npm install and interface build and retry pip. |

Changes to build inputs or missing outputs can require earlier steps to run again. After a completed install, use `python3 start.py --setup` to refresh a changed checkout.

If the interpreter is damaged or a retry keeps failing because the environment is incomplete, stop the app, leave any activated environment and use a working system Python. On Windows replace `python3` with `py -3`.

```sh
python3 start.py --repair
```

Repair moves the original `.venv` into a new ignored `.venv-recovery-*/.venv` folder and prints its location. It then builds a new environment in the same checkout. It never deletes the old environment or opens career data. Keep the backup until you have verified the replacement. If repair itself is interrupted, use the original launch command to resume. Leave linked environments alone and use an ordinary checkout directory.

### Manual source build

These are the underlying steps for a fresh install without the launcher. Run each successfully before continuing.

```sh
python3 --version
node --version
npm --version
python3 -m venv .venv
npm --prefix frontend ci --ignore-scripts
npm --prefix frontend run build
.venv/bin/python -m pip install .
.venv/bin/python -m employment_agency --workspace "$HOME/Documents/my-career-workspace" init
.venv/bin/python -m employment_agency --workspace "$HOME/Documents/my-career-workspace" serve
```

Use `init` only for a new workspace. On Windows, follow the [PowerShell commands](../README.md#set-up-once) or use `py -3` and `.\.venv\Scripts\python.exe` in the steps above. Dependencies and the frontend are installed locally. Routine use needs no provider key. The build creates `employment_agency/web/` for the checkout and for inclusion in a built wheel.

The server prints `Employment Agency: http://127.0.0.1:8766`. Open that exact address; `localhost` is rejected by the strict local host check. Keep Terminal open. Ctrl+C stops the server. The terminal continuing to run after printing the address is expected.

The plain CLI remembers the folder after a successful `serve` or workspace switch. `init` alone leaves the selection unchanged. Use explicit paths for agents. In current source, `action`, `state` and `export` will not create a missing default workspace. Without `--workspace`, `serve` opens the remembered workspace. With no remembered path, a checkout associated with the package, environment or working directory supplies the default `workspace/` folder. Otherwise the app uses `~/EmploymentAgency/workspace`. To select existing data explicitly, put the global option **before** `serve`:

```sh
.venv/bin/python -m employment_agency --workspace "/absolute/path/to/private-workspace" serve
```

Startup exits with an error if the explicit or remembered folder has no workspace state. Specify an existing workspace with `--workspace`, or run the following once for a new workspace outside the public checkout. The app's **Open Folder** can also initialize an empty folder or new Git repository. A Git clone containing only the published snapshot needs `restore-snapshot` first.

```sh
.venv/bin/python -m employment_agency --workspace "/absolute/path/to/new-workspace" init
```

## Install a release wheel

The [release launcher](../README.md#install-the-published-release) is a single Python file. Use Python 3.11+ with venv and pip. The `-I` flag isolates imports from the current directory and user Python packages. You can replace the Downloads path with the actual location of the file. First installation needs network access.

- **Software** lives in `~/EmploymentAgency/launcher-0.10.1/.venv`. The installed CLI is `.venv/bin/python -I -m employment_agency` from the launcher directory or `.\.venv\Scripts\python.exe -I -m employment_agency` on Windows.
- **Career data** defaults to `~/Documents/my-career-workspace`. To choose a different new folder on first run, append `--workspace "/absolute/path/to/new-folder"`. A nonempty folder is refused. Use the [upgrade procedure](#existing-environments-and-upgrades) for existing data.
- **Returning** with the same file reopens the original folder even if you switched folders in the UI. If that database is missing, startup stops. Check your files and backups before going further.
- **Recovering** from a failed package download takes the same command. If port 8766 is in use, append `--port 0` and open the printed address. If the download was renamed, use its actual filename. The launcher doesn't silently upgrade you to a newer release.

### Manual release installation

For direct installation of [v0.10.1](https://github.com/sometheasiekswx/employment-agency/releases/tag/v0.10.1) without the launcher, open a terminal outside any checkout. Use a new career folder. Stop on any error. Pip checks the pinned release digest.

**macOS or Linux**

```sh
python3 -m venv "$HOME/EmploymentAgency/v0.10.1/.venv"
cd "$HOME/EmploymentAgency/v0.10.1"
.venv/bin/python -m pip install "https://github.com/sometheasiekswx/employment-agency/releases/download/v0.10.1/employment_agency_local-0.10.1-py3-none-any.whl#sha256=03c8ba76faf3b4b208ace5b147e823cda78dfa6e197a83187507e606bd4a481d"
.venv/bin/python -m employment_agency --workspace "$HOME/Documents/my-career-workspace" init
.venv/bin/python -m employment_agency --workspace "$HOME/Documents/my-career-workspace" serve
```

<details>
<summary><strong>Windows PowerShell</strong></summary>

```powershell
py -3 -m venv "$HOME\EmploymentAgency\v0.10.1\.venv"
cd "$HOME\EmploymentAgency\v0.10.1"
.\.venv\Scripts\python.exe -m pip install "https://github.com/sometheasiekswx/employment-agency/releases/download/v0.10.1/employment_agency_local-0.10.1-py3-none-any.whl#sha256=03c8ba76faf3b4b208ace5b147e823cda78dfa6e197a83187507e606bd4a481d"
.\.venv\Scripts\python.exe -m employment_agency --workspace "$HOME\Documents\my-career-workspace" init
.\.venv\Scripts\python.exe -m employment_agency --workspace "$HOME\Documents\my-career-workspace" serve
```

</details>

For a different release, download the wheel from [GitHub Releases](https://github.com/sometheasiekswx/employment-agency/releases), compare it with that release’s checksum and substitute the local file path in the pip command. Use an installation directory for that version. The wheel includes the browser assets. Codex gate setup scripts require a checkout.

## Existing environments and upgrades

**Upgrading from the v0.10.0 launcher?** Keep your old launcher and installation. The new launcher is for new workspaces. To keep your existing data, use the [manual v0.10.1 commands](#manual-release-installation) through the pip install step only. Skip `init` and `serve`. In the backup and restore steps below, use the interpreter in `~/EmploymentAgency/launcher-0.10.0/.venv` for the old build and the one in `~/EmploymentAgency/v0.10.1/.venv` for the candidate. After verification, use the new interpreter with `--workspace` and the original folder to reopen it.

A virtual environment belongs to the Python interpreter that created it. Reusing an old `.venv` after changing Python installations can leave stale links or packages. Do not delete a working environment to troubleshoot. Create a separate one, keeping the old installation available:

```sh
python3 -m venv .venv-next
.venv-next/bin/python -m pip install .
```

Build the frontend before installing from source. Both `.venv` and `.venv-next` are ignored by this repository. `python -m employment_agency` from the checkout imports that checkout's code. To test an installed build, invoke its installed interpreter from outside source checkouts.

Before opening real data with a new release, stop the old app and export using its exact build and interpreter. Use a fresh ZIP filename for every backup. If you see `Export destination exists`, the existing file is intact. Choose another name and run the export again. Restore the archive to a **new** directory and test the candidate on that copy. If both builds are installed packages, run the following from a recovery folder outside either source checkout. If the old app ran from source, export from the original source revision with its original interpreter.

```sh
"/absolute/path/to/old-install/.venv/bin/python" -m employment_agency --workspace "/absolute/path/to/private-workspace" export "/absolute/path/to/backup.zip"
"/absolute/path/to/candidate-install/.venv-next/bin/python" -m employment_agency restore "/absolute/path/to/backup.zip" "/absolute/path/to/restored-copy"
EA_CONFIG_HOME="/absolute/path/to/test-config" "/absolute/path/to/candidate-install/.venv-next/bin/python" -m employment_agency --workspace "/absolute/path/to/restored-copy" serve --port 8767
```

The separate `EA_CONFIG_HOME` keeps the candidate test from changing the remembered folder or the machine-local permissions of the original installation. In PowerShell, set `$env:EA_CONFIG_HOME` before running the candidate and use its `Scripts\python.exe`. Check the restored workspace's state, application history and exact submitted documents before switching. Export covers the workspace's career data directories, settings, root Markdown files, configured master and verified recovery copies. Set `backup_paths` in `workspace.json` to include additional workspace-relative files or folders. Use new archive and restore paths outside the public checkout. A restored SQLite workspace receives a new workspace ID and requires fresh provider consent.

When a Git clone lacks recovery metadata, opening it can verify recorded documents against their application manifest hashes. History-only documents can use the manifest committed in Git. Keep a portable backup for original bytes or versions that Git did not preserve. A workspace's `workspace.lock.json` records the accepted installation. Update it after deliberately accepting an upgrade.

To use the accepted candidate, stop the old runtime and launch the workspace explicitly with the candidate interpreter, using your usual configuration location. Record the package version, source revision and wheel SHA-256 in the workspace lock after checking the live workspace. Local builds can differ even when their base release version is the same. Keep the previous interpreter, wheel and verified pre-upgrade backup for recovery.

### Reclaim space after upgrades

If you keep one recovery folder per release, with a `release-env`, `wheel`, `source`, `pre-upgrade-workspace.zip` and its SHA-256 in `backup-sha256.txt`, earlier releases can take more space than the app and workspace together. Once the new release is accepted, and while no other release is being prepared, preview the cleanup. Then repeat it with `--apply`, which needs the [`zstd`](https://facebook.github.io/zstd/) command.

```sh
python3 scripts/compact-recovery.py /path/to/recovery --workspace /path/to/private-workspace
```

The script finds the installed release through the interpreter path recorded as `python` in `workspace.lock.json`, and keeps that release's backup ZIP. Every other release's backup ZIP, and each workspace export more than an hour old, becomes a small delta against it. The original is removed only after the delta has rebuilt it with the same SHA-256. A ZIP stays as it is if it fails its recorded checksum or if a delta would save less than 10%.

In every release, the script also removes `source/frontend/node_modules` and the build caches, which `npm ci` and a build recreate. It keeps everything else, including source folders, interpreters and wheels. A `restored-workspace` folder is listed with its size but kept, because it may hold newer records. Delete it yourself if it was only a test.

To use an earlier backup, recreate the original ZIP first. The `.json` file beside each delta records its checksum and base. Deltas, including those of workspace exports, depend on the backups in the recovery folder. Keep every release's backup files, and keep the recovery folder and workspace where they are.

```sh
python3 scripts/compact-recovery.py --rebuild /path/to/recovery/earlier-release/pre-upgrade-workspace.zip
```

## SQLite workspaces and backups

New local workspaces use SQLite. With the app closed, convert a legacy JSON workspace into a separate folder using the tested installed build. Run these examples outside the software checkout. The source folder stays available for recovery.

```sh
EA_WORKSPACE_PYTHON="/absolute/path/to/installation/.venv/bin/python"
"$EA_WORKSPACE_PYTHON" -m employment_agency migrate-sqlite /path/to/legacy-workspace /path/to/sqlite-workspace
"$EA_WORKSPACE_PYTHON" -m employment_agency --workspace /path/to/sqlite-workspace serve
```

If you already exported a legacy ZIP with the previous build, use `restore /path/to/backup.zip /path/to/sqlite-workspace --sqlite` with the same interpreter. For a SQLite ZIP omit `--sqlite`. To restore a complete private Git clone into a new live workspace, use `restore-snapshot /path/to/clone /path/to/sqlite-workspace`. These recovery paths assign a new workspace ID and reset local provider permissions.

Each save updates the corresponding readable records under `state/` and publishes a small `state.json` manifest. Git tracks those files alongside workspace documents. SQLite, its journal and machine permissions stay local. Check the snapshot status in **Settings → Workspace files**. With the app stopped, run `.venv/bin/python -m employment_agency --workspace /path/to/sqlite-workspace action snapshot-status` from the software folder. This read operation needs no input JSON. Pending publication retries on save or reopen. For a snapshot conflict, preserve the incoming snapshot in a separate folder and restore it there to review the two workspaces.

In **Settings → Company cooldown**, choose 1 to 24 calendar months. The default is three months from the second confirmed application to a distinct vacancy at the same employer. Changing the duration recalculates company rounds from the recorded submission dates.

The live SQLite database uses schema 7. Schema 5 added the indexed cooldown deadline. Schema 6 added the local agent queue, and schema 7 rebuilds the two queue indexes from existing bookmarks and agent marks. Git snapshots use schema 3. Portable SQLite ZIPs use schema 4, which stores each document once and lists its recovery copy instead of repeating it; `restore` recreates every copy and still accepts schema 3 ZIPs. Version 0.9.0 and earlier cannot restore a schema 4 ZIP, but they can open the same workspace folder because the live database has not changed. For rollback, use the earlier build to restore its verified pre-upgrade backup into a separate folder. Restored agent records retain history. Reconcile any uncertain external outcome before granting fresh submission authority. [Connected application runtime and channel support](apply-for-me.md)

After using the new workspace, export its current state before recovering to a previous copy. Reconcile later decisions and any uncertain attempts with the original evidence. Record the tested installed build in the workspace lock only after verifying the intended upgrade.

## Find new jobs

First save a search profile with your role and location preferences. Then open **Search preferences → Find new jobs**. Choose configured feeds or enter one public HTTPS address per line. A careers index or sitemap can lead to related vacancies. The app saves structured postings and shows readable excerpts and links for other pages. Review the source status when coverage is partial.

Use **Live sources** to register Greenhouse, Lever, SmartRecruiters, Ashby or Workable by employer board identifier. We Work Remotely accepts `all`, `programming`, `full-stack` and `devops`. Remotive accepts `all`, `software-dev`, `devops`, `product`, `data` and `qa`. The original feed links retain attribution. [We Work Remotely RSS](https://weworkremotely.com/remote-job-rss-feed) · [Remotive API terms](https://remotive.com/remote-jobs/api)

String reads public careers pages and sitemaps. It can render JavaScript for incomplete pages. Select **Ask String to render JavaScript on the first read** when a careers site needs rendering from the start. Documented job feeds, original PDF files and logo files use their existing readers.

The same provider order applies to **Add an opportunity → Import URL**. The keyless allowance works immediately and resets at 00:00 UTC. To connect a String account, configure the MCP server named `string` in local Codex with `codex mcp add string --url "https://mcp.usestring.ai?login"` and finish browser sign-in. The app checks funding before each signed-in page read. It uses keyless access unless String identifies the free trial and confirms that automatic top-up is off. String’s current balance report gives the total credit and plan, so a Free account showing $5 also uses keyless access when the report omits the funding source. [String authentication](https://docs.usestring.ai/get-started/authentication) · [String pricing](https://docs.usestring.ai/get-started/pricing)

If String confirms exhaustion, Firecrawl can check up to two public pages across the search. Clear the Firecrawl checkbox to turn it off for that run. The app uses the Firecrawl CLI sign-in or `FIRECRAWL_API_KEY` from its launcher environment. Check **Source checks** for the provider or the reason a source was incomplete. [Firecrawl CLI](https://docs.firecrawl.dev/sdks/cli) · [Firecrawl billing](https://docs.firecrawl.dev/billing)

## Back up without upgrading

In Settings, **Export private workspace** downloads a portable ZIP. The workspace also keeps a copy under `.runtime/exports/`; [reclaim space](#reclaim-space-after-upgrades) shows how to shrink older ones. To use the CLI, stop the app first and run these commands from your software folder:

```sh
.venv/bin/python -m employment_agency --workspace "$HOME/Documents/my-career-workspace" export "$HOME/Documents/career-backup.zip"
.venv/bin/python -m employment_agency restore "$HOME/Documents/career-backup.zip" "$HOME/Documents/career-restored"
.venv/bin/python -m employment_agency --workspace "$HOME/Documents/career-restored" serve
```

Choose a new archive filename and a new restore folder each time. On Windows, use `.\.venv\Scripts\python.exe` and paths under `$env:USERPROFILE`. The restored workspace does not inherit machine-local provider permissions or trusted Codex hooks; run the [gate setup](agents.md#enable-the-codex-job-research-gate) for its new path.

## Troubleshooting

| Symptom | Meaning and action |
| --- | --- |
| `cd: no such file or directory` | Wrong starting directory or clone did not succeed. Find the existing software folder and use its full path. |
| `python ... can't open file .../venv` | Use `python3 -m venv .venv`; `venv` is a Python module. |
| `.venv/bin/python: no such file` or bad interpreter | Create a separate environment using an installed Python. Preserve the previous one. |
| `py` missing or Python below 3.11 | Install [Python](https://www.python.org/downloads/), reopen your terminal and check `python3 --version` or `py -3 --version`. Windows can use `python` if that reports 3.11+. |
| Missing `ensurepip` or `venv` on Debian/Ubuntu | Install `python3-venv` for the same Python version, then retry with a fresh environment. |
| No `start.py` file | The launcher is in current source. Use the [release command](#which-command-do-i-run-next) if you installed a wheel. |
| Source changed or setup is incomplete | [Retry an interrupted setup or repair a broken environment](#resume-or-repair-source-setup). For changed source, run `python3 start.py --setup` (Windows `py -3 start.py --setup`). Retry after the build succeeds. This also refreshes a manually installed checkout. |
| Workspace changed during setup | Both launchers check the destination again after installation. Verify the path and any files that appeared during setup. If you expected an existing database and it disappeared, check your backups before trying again. |
| No workspace selected | Supply `--workspace PATH` before the CLI command. Confirm the actual location in Settings before doing any work. |
| Node engine/build error | Check `node --version`; source builds require Node 24+. Run the dependency installation before building. |
| Missing frontend assets | Run `npm --prefix frontend ci --ignore-scripts`, then `npm --prefix frontend run build` in the software checkout. Reinstall if you need a new wheel. |
| React hydration warning after formatting generated files | Rebuild with `npm --prefix frontend run build`. Do not format/edit `employment_agency/web/` or `frontend/out/`; their HTML and scripts must match the Next export. |
| `No module named ...` | Install with the exact interpreter used to start the app: `.venv/bin/python -m pip install .`. |
| Address already in use | Stop the previous app with Ctrl+C, or use `serve --port 8767` and open `http://127.0.0.1:8767`. |
| Workspace already open | Stop the other process using that workspace. Deleting `.lock` is not a safe way to unlock an active process. |
| Browser cannot connect | Confirm the server printed its address and is still running; use the printed port. |
| HTTP 403 | Use `http://127.0.0.1:PORT` exactly. Reload after a workspace switch to refresh its token. |
| Empty queue or missing personal data | Check the selected folder. Source and installed-package defaults differ. Open the existing private workspace explicitly. |
| Older/unsupported schema | Use the documented explicit migration into a new folder or the compatible installed release. Preserve originals. |

For build/runtime boundaries, storage, recovery and verification, see [system design](system-design.md).
