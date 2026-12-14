# commit-ledger

Turn your commit history from **Bitbucket and GitHub** into a work profile you can verify: when you worked, how much, on which features. You collect, seal and timestamp it **on your own computer**, then publish only what you approve.

> **Your data stays on this computer.** The only network connections are your code hosts' APIs (read-only, with your own tokens) and the OpenTimestamps servers, which receive **one 32-byte hash**. Commit messages, file names and code never leave your machine. The optional AI drafts use Chrome's **on-device** model: your text isn't sent anywhere. The first click on an AI button will make Chrome download its model, which is a few GB.

- **Python 3.9+, nothing to install.** Only the standard library is used.
- **Several sources in one profile:** Bitbucket and GitHub, as many of each as you like (e.g. two clients and your open-source work). New platforms plug in through one small interface.
- **A local web page** with every step, a live log, and Stop/Resume buttons.
- **A review page** where you decide what's public: a cloud of phrases and file-name words, and a **timeline** by quarter or half-year with a note per period. Click any ticket to read its commits in full, and optionally let Chrome's on-device AI draft the note.
- **Resumable.** Stop any time, including Ctrl+C or closing the tab; it carries on where it left off.
- **Under each platform's rate limit.** Requests are paced per source, and rate-limit responses, 5xx errors, timeouts and network drops are retried automatically.
- **Every run is logged** to `logs/run-<date-time>.log`, with the token removed.

---

## The site

`site/` is a static web app: drop a project's `public.json` + its `.ots` files in, and it checks the seal and timestamp in your browser and draws your work as charts. Nothing is uploaded. See [site/README.md](site/README.md).

## Quick start

```bash
python3 commit_ledger.py
```

Your browser opens **http://127.0.0.1:4321**. Follow steps 2–7 on the page. Ctrl+C in the terminal quits; run the same command later to carry on.

**What you need for step 2.** You'll need Python 3.9+ (`python3 --version`; on a Mac it comes with Apple's Command Line Tools, `xcode-select --install`, which you already have if you use git) and your commit emails, every email you've committed with (`git log --format='%ae' | sort -u`). Then add one or more sources:

| | Bitbucket Cloud | GitHub |
|---|---|---|
| **Token** | Atlassian API token: Bitbucket → ⚙ Settings → *Atlassian account settings* → *Security* → *Create API token with scopes* → app **Bitbucket**, scopes `read:repository:bitbucket` + `read:user:bitbucket` | GitHub → Settings → *Developer settings* → *Personal access tokens*. **Fine-grained:** repository access to the repos, permission *Contents: Read-only*. **Classic:** scope `repo` for private repos |
| **Also needed** | Your Atlassian **email** (tokens work with the email, not the username) | — |
| **Owner** | Workspace: `bitbucket.org/<workspace>/…` | User or organisation: `github.com/<owner>/…` |
| **Repos** | `web-app, api` (or `other-workspace/repo`) | `web-app, api` (or `other-owner/repo`) |
| **Worked from / until** | **Required:** the day you started. Optional end date. Older history is never fetched | Same; the dates are sent to GitHub's API |
| **Speed** | No author filter: every commit is listed, ~900 requests/hour | Lists only *your* commits, ~4,500 requests/hour |
| **Self-hosted** | — | GitHub Enterprise: set *API URL* to `https://your-host/api/v3` |

Org repos protected by SAML single sign-on need the GitHub token authorised for that org (GitHub shows a "Configure SSO" button next to the token).

> ⏰ **Run it before your access is removed.** Once your account loses access, the data can't be fetched any more. Sealed and timestamped data stays valid afterwards.

---

## The seven steps

```mermaid
flowchart LR
    subgraph PC["Your computer"]
        S1["1 · Install<br/>python3 commit_ledger.py"] --> S2["2 · Connect<br/>sources → sources.json, tokens → .env"]
        S2 --> S3["3 · Collect<br/>list commits, then stats per commit"]
        S3 --> S4["4 · Seal<br/>per repo, in batches → one root each"]
        S4 --> S5["5 · Timestamp<br/>each new root → .ots proof"]
        S5 --> S6["6 · Review<br/>per project: phrases, words, notes, about you"]
        S6 --> S7["7 · Export<br/>per project: leak check → public.json + seals/*.ots"]
    end
    BB[("Bitbucket API")]
    GH[("GitHub API")]
    OTS[("OpenTimestamps<br/>calendars")]
    SITE["The site<br/>charts, word art, timeline"]
    S3 <-->|"read-only API calls"| BB
    S3 <-->|"read-only API calls"| GH
    S5 <-->|"32-byte root out, proof back"| OTS
    S7 -->|"you upload one project's folder"| SITE
```

| Step | What happens | Where the result goes |
|---|---|---|
| **1 Install** | You start the tool. | — |
| **2 Connect** | Add your sources and test their tokens. | `sources.json`, tokens in `.env` (readable by you only) |
| **3 Collect** | Source by source. **3a:** list commits and keep yours (GitHub lists only yours). **3b:** for each of yours, fetch files and lines changed. | `data/progress.db` |
| **4 Seal** | Per repo: build a salted Merkle tree over the commits not sealed yet and keep its **root**. Each run that finds new commits adds a **batch**. | `data/progress.db` |
| **5 Timestamp** | Send only each new root to OpenTimestamps and get a proof that it existed today. | `seal/<repo>/batch-N.ots` |
| **6 Review** | A cloud of **phrases** from your commit messages and **words** from your file names, plus a **timeline** by quarter or half-year where you write a note per period (with every commit one click away, and optional on-device AI drafts). Hide, feature ★ and block anything. Everything here is **per project**. | `review/` |
| **7 Export** | For the selected project: rebuild its public file from an allowlist, run the leak check, write it. | `export/<project>/public.json`, `export/<project>/seals/*.ots` |

### What leaves your computer

| Connection | What is sent | When |
|---|---|---|
| Bitbucket / GitHub APIs | Read-only requests, each with its own token | Steps 2–3 |
| OpenTimestamps calendars | The 32-byte seal root, nothing else | Step 5 |
| Chrome's on-device AI (optional) | **Nothing of yours.** Chrome downloads its model from Google once (a few GB); drafting then runs on this computer | Step 6, only if you click an AI button |
| The site | Only the two files in `export/`, and only when *you* upload them | After step 7 |

### How long it takes

Each source is paced separately, under its platform's limit. For example, 25,000 commits of which 2,500 are yours:

| | Bitbucket (900/hour) | GitHub (4,500/hour) |
|---|---|---|
| **3a: list** | every commit: ~250 requests → **~20 min** | only yours: ~25 requests → **< 1 min** |
| **3b: details** | one per commit: ~2,500 → **~3 hours** | one per commit: ~2,500 → **~35 min** |

Leave it running, or stop and resume whenever you like. Running requests in parallel wouldn't help, because the hourly limit is the bottleneck, not network speed.

**Your working window cuts this down.** If you joined a 4-year-old repo for its last year, "Worked from" means the three years before you joined are never listed or fetched. See [Your working window](#your-working-window).

---

## Terminal commands

The web page is easiest, but every step also works from the terminal:

```bash
python3 commit_ledger.py whoami        # test every source's token
python3 commit_ledger.py run           # step 3: collect + details (resumable)
python3 commit_ledger.py status        # progress, no API calls
python3 commit_ledger.py retry-failed  # queue failed commits again
python3 commit_ledger.py seal          # step 4
python3 commit_ledger.py timestamp     # step 5
python3 commit_ledger.py analyze       # step 6: words, tickets, periods → review/analysis.json
python3 commit_ledger.py publish       # step 7, using choices saved from the review page
```

Also: `collect` and `details` run step 3's halves separately, `--dir PATH` uses another folder, `--no-browser` stops the page opening automatically. Ctrl+C once stops at the next safe point; twice quits immediately.

## Sources (`sources.json`)

The step-2 form writes this file; you can also edit it by hand. Tokens are kept out of it, in `.env` under `TOKEN_<SOURCE_ID>`:

```json
[
  {"id": "bitbucket-1", "provider": "bitbucket", "label": "Client A",
   "email": "me@corp.com", "workspace": "acme", "repos": ["web-app", "api"],
   "since": "2022-06-01", "until": "2026-11-30"},
  {"id": "github-1", "provider": "github", "label": "Open source",
   "owner": "jane", "repos": ["dotfiles", "someorg/tool"], "ticket_pattern": "#\\d+",
   "since": "2019-01-01"}
]
```

```bash
# .env
MY_EMAILS=me@corp.com, jane@users.noreply.github.com
TOKEN_BITBUCKET_1=…
TOKEN_GITHUB_1=…
```

Required per source: `since` ("Worked from", `YYYY-MM-DD`). Optional: `until` ("Worked until"), `label`, `api_url` (self-hosted), `requests_per_hour`, and `ticket_pattern`, e.g. `#\d+` for GitHub issues instead of the default Jira-style `ENC-123`.

### Your working window

Each source has **Worked from** (required) and **Worked until** (optional). It's the stretch of time you worked there, and only commits made inside it are collected.

| Where | What the window saves |
|---|---|
| **GitHub** | The dates are sent to GitHub's commits API (`since` / `until`), so commits outside the window are never listed at all. |
| **Bitbucket** | Bitbucket can't filter by date, but it lists newest first. A repo's listing stops at the first page where **every** commit is older than "Worked from", so the years before you joined are never paged through. Newer commits (after "Worked until") are still paged through but not kept. |
| **Details** (one request per commit) | Only commits inside the window are fetched. If you narrow the window after listing, waiting commits outside it are set aside as **outside**, not fetched. They aren't sealed or analysed. |

Changing it later:

- **Wider** (an earlier start or a later end): the next Collect notices and lists the affected repos again from the top. Already-saved commits aren't duplicated, and any set aside as *outside* are queued again.
- **Narrower:** commits not yet fetched are set aside. Commits whose details were **already fetched** stay in your record; the window doesn't delete anything you collected.
- Dates are compared as UTC days, both ends included. Repos listed before windows existed count as fully listed and aren't fetched again.

### Coming back later: new commits

Months later, still on the job or with a new client? Run Collect again (on the page the button then reads **Check for new commits**):

- **Repos listed before are topped up, not listed again.** Listing starts from the newest commit and stops at the first page that is entirely older than the last listing, minus 7 days for commits pushed a few days after they were made. GitHub is simply asked for commits since then. A repo you haven't touched costs one request.
- **New repos and new sources** are listed from the start as usual, inside their working window.
- **New commits get details, then their own seal batch** in step 4 ("Seal new commits"), and step 5 timestamps just that batch. Older commits keep their seals and their older timestamps: that's the point of a timestamp, it proves *when*.
- A top-up is resumable like any listing. If "Worked until" ended before the last listing, the repo isn't checked at all.

## Files it creates

All in the folder you run it from:

| Path | Contains | Share it? |
|---|---|---|
| `.env` | Global settings **and your tokens** (`TOKEN_<SOURCE_ID>`) | **Never** |
| `sources.json` | Your sources: platform, owner, repos (no secrets) | No need |
| `data/progress.db` | Everything collected, including commit messages and file paths | **Never** |
| `logs/run-*.log` | Every log line of every run (token removed) | No, it has repo names |
| `review/analysis.json` | Phrases, words, tickets and periods, with example messages and file paths | **Never** |
| `review/review.json` | Your choices on the review page, per project (`projectSettings`), including your timeline notes | No |
| `seal/<repo>/batch-N.ots` | The timestamp proof of each seal batch (the roots themselves are in `progress.db`) | Yes |
| `export/<project>/public.json`, `export/<project>/seals/*.ots` | What you approved for one project | **Yes: this is what you upload, one folder per project** |
| `seal/legacy/` | The single `root.json` / `root.ots` from before seals were per repo, kept for reference | Yes |

All of these except `export/` and `seal/` contents are git-ignored. Delete `data/` to start over.

---

## How the code fits together

The code is organised **by feature**: each feature keeps its Python and its browser code side by side, so everything needed to understand one part of the tool is in one folder.

```
commit_ledger/
  core/        shared plumbing: settings, logging, database, HTTP, jobs, web server, CLI
    web/       shared browser helpers (dom, api, format, pager, tooltip, live log, page state)
  features/
    sources/   step 2 – providers (Bitbucket, GitHub), "who am I", the sources form
    collect/   step 3 – list commits, fetch stats, the progress table
    seal/      steps 4–5 – Merkle root, OpenTimestamps, the seal's part of public.json
    analysis/  step 6 – one pass over your commits that feeds terms, tickets + timeline
    terms/     phrases + file-name words: extraction, rules (py + js), cloud, tables
    tickets/   groups commits by ticket id (local only: counted, never published)
    timeline/  periods (quarter / half-year), your note per period, the chart, the commit drawer, AI drafts
    projects/  repos grouped into projects: each gets its own analysis, timeline notes and page on the site
    block/     block terms (py + js)
    profile/   about you + highlights (py + js)
    overview/  the review page's summary tiles
    publish/   step 7 – assembles public.json from each feature, leak check, publish button
  pages/       the two HTML pages, their CSS, and the small entry scripts that wire features in
```

### Feature map

Which feature owns what, and how they connect. Arrows show who calls whom.

```mermaid
flowchart TD
    subgraph CORE["core/"]
        CLI["cli.py"] --> SRV["server.py"]
        CLI --> JOBS["jobs.py<br/>run_job()"]
        SRV --> JOBS
        CFG["config.py<br/>.env + sources.json"]
        DB[("db.py<br/>progress.db")]
        HTTP["http_client.py"]
    end
    subgraph SOURCES["features/sources/"]
        PROV["providers/<br/>bitbucket.py · github.py"]
        IDN["identity.py"]
        SJS["sources.js"]
    end
    subgraph COLLECT["features/collect/"]
        COL["collect.py · details.py"]
        CJS["collect.js"]
    end
    subgraph SEAL["features/seal/"]
        SL["seal.py · merkle.py · timestamp.py"]
        SEX["export.py<br/>commit rows + seal block"]
        SLJS["seal.js"]
    end
    subgraph ANALYSIS["features/analysis/"]
        AN["analyze.py<br/>one pass over commits"]
    end
    subgraph TERMS["features/terms/"]
        TT["text.py · terms.py<br/>phrases + file words"]
        TR["rules.py ⇄ rules.js<br/>what's public, the cloud"]
        TJS["cloud.js · tables.js"]
    end
    TK["features/tickets/<br/>tickets.py"]
    PRJ["features/projects/<br/>projects.py · projects.js<br/>resolve_projects(), public_projects()"]
    subgraph TIMELINE["features/timeline/"]
        TL["timeline.py<br/>periods, period_commits(), public_periods()"]
        TLJS["timeline.js · drawer.js · ai.js"]
    end
    subgraph PUBLISH["features/publish/"]
        PUB["publish.py<br/>assembles public.json"]
        LEAK["leak_check.py"]
        PJS["publish.js"]
    end
    BLK["features/block/<br/>block.py · block.js"]
    PRF["features/profile/<br/>profile.py · profile.js"]

    JOBS --> COL
    JOBS --> SL
    COL --> PROV
    IDN --> PROV
    PROV --> HTTP
    COL --> DB
    SL --> DB
    SRV -->|"POST /api/analyze"| AN
    AN --> TT
    AN --> TK
    AN --> TL
    AN -->|"once per project"| PRJ
    SRV -->|"GET /api/period"| TL
    SRV -->|"POST /api/preview, /api/publish"| PUB
    PUB --> TR
    PUB --> TL
    PUB --> PRJ
    PUB --> SEX
    PUB --> PRF
    PUB --> LEAK
    TR --> BLK
    LEAK --> BLK
```

Each file starts with a comment saying what it does and what it returns. The pages are thin: `pages/app.js` and `pages/review.js` import each feature's browser module and call its `init()` and `render()`.

### Step 3: Collect (one source, one page, one commit)

```mermaid
sequenceDiagram
    autonumber
    participant UI as Web page
    participant S as server.py
    participant J as jobs.run_job(run)
    participant C as collect.py
    participant D as details.py
    participant P as Provider (Bitbucket / GitHub)
    participant H as HttpClient
    participant DB as progress.db

    UI->>S: POST /api/jobs/run
    S->>J: JobRunner.start() (background thread)
    S-->>UI: {ok: true}
    loop every source in sources.json
        J->>P: make_provider(source), resolve_identity()
        P->>H: get_json(".../user")
        H-->>P: {ids, name, login}
        loop every repo, every pass (Bitbucket: one pass for all, GitHub: one per author)
            C->>DB: get_pass() → next_url (resume point)
            C->>P: commits_page(url)
            P->>H: get_json(url) — paced, retried
            H-->>P: (data, headers)
            P-->>C: {commits: [normalized], next}
            C->>C: match_author(commit) → "account" | "email" | None
            C->>DB: save_page(repo, pass, yours, next) — one transaction
        end
        loop every pending commit of this source, oldest first
            D->>DB: next_pending(source) → commit
            D->>P: commit_stats(repo_path, sha)
            P->>H: get_json(…) (all pages)
            P-->>D: {files_changed, lines_added, lines_removed, files}
            D->>DB: mark_done(commit, stats) — or mark_failed on a 4xx
        end
    end
    Note over UI,S: Meanwhile the page polls GET /api/state every 2 s<br/>and streams GET /api/logs (Server-Sent Events)
```

### Steps 4 and 5: Seal and timestamp

```mermaid
sequenceDiagram
    autonumber
    participant J as jobs.run_job
    participant SE as seal.py
    participant DB as progress.db
    participant T as timestamp.py
    participant O as OpenTimestamps calendars

    J->>SE: seal(db, cfg)
    SE->>DB: seal_batches() – drop any batch whose commits changed (stale)
    SE->>DB: unsealed_finished(), pending_by_repo()
    loop each repo with unsealed commits and nothing pending
        SE->>SE: set salts, leaf per row (sorted by date, hash), root_of(rows)
        SE->>DB: add_batch(repo, root, rows) – next number from meta last_batch:<repo>, never reused
    end
    SE-->>J: {batches: [...new], skipped}
    J->>T: timestamp_batches(db, cfg)
    loop each current batch without a proof
        loop each calendar (need ≥ 2 answers)
            T->>O: POST /digest – the 32-byte root only
            O-->>T: pending timestamp bytes
        end
        T->>T: writes seal/<repo>/batch-N.ots
        T->>DB: set_batch_ots(repo, batch, path, calendars)
    end
```

### Steps 6 and 7: Review and export

```mermaid
sequenceDiagram
    autonumber
    participant UI as Review page
    participant S as core/server.py
    participant A as analysis/analyze.py
    participant T as terms/terms.py
    participant K as tickets/tickets.py
    participant L as timeline/timeline.py
    participant P as publish/publish.py

    UI->>S: POST /api/analyze
    S->>A: analyze(db, cfg)
    loop every non-merge commit
        A->>A: scrub(message) – ids, URLs, emails, hashes removed
        A->>T: add(commit, cleaned, file paths) → phrases, words
        A->>K: add(commit, ticket ids, phrases, words)
        A->>L: add(commit, ticket ids, phrases, words, paths) – merges count here too
    end
    Note over A: the same pass again for each project's commits<br/>(projects.resolve_projects(): your grouping, or one project per repo)
    A->>T: result() – plurals folded, junk phrases pruned
    A-->>S: writes review/analysis.json (local only)
    UI->>S: GET /api/analysis, GET /api/review
    Note over UI: you select a project, then hide / feature ★ its phrases and words,<br/>add its block terms, write its notes and about-you<br/>(st.R.projectSettings[id]) – auto-saved with PUT /api/review
    UI->>S: GET /api/period?key=2022-Q1 (when you open a period's commits)
    S->>L: period_commits(db, cfg, key) – full messages + files, read-only
    L-->>UI: commits for the drawer (and for the AI draft)
    Note over UI: optional: ai.js sends cleaned commit subjects to Chrome's<br/>on-device model (LanguageModel) – never over the network
    UI->>S: POST /api/preview {review, project}
    S->>P: build_public(db, cfg, analysis, review, project)
    P->>P: project_settings(review, project) – that project's choices only
    P->>P: profile + highlights, cloud, timeline (totals + notes), seal batches + commits of its repos
    P->>P: leak_check(): block terms, ticket ids, hidden terms in your own text
    P-->>UI: {output, findings}
    UI->>S: POST /api/publish
    S->>P: publish() – refuses while there are errors
    P-->>UI: {written: true} → export/<project>/public.json + seals/*.ots
```

## Phrases and words (step 6)

The cloud is built from two kinds of items, and you control each one separately.

| | Phrases | Words |
|---|---|---|
| **From** | Your commit messages | The names of files and folders your commits changed |
| **Looks like** | "payment gateway retries", "invoice pdf export" | `billing`, `saml`, `exporter` |
| **How** | 2–3 words that stood next to each other, never across punctuation or a line break | Folder and file names split on camelCase, `_`, `-`; counted once per commit |
| **Noise removed** | Ticket ids, URLs, emails, hashes, `#123`, and boilerplate ("fix", "merge", "wip"…) | Every-project names (`src`, `utils`, `index`…) and extensions |
| **Examples shown (locally)** | Commit messages | File paths |

**Rules:**

- **Public** means in at least *min commits* commits (default 2), or featured ★. It must not be hidden, and must not contain a block term.
- **Featured ★** items are always published (unless blocked), stand out in the cloud, and are flagged in `public.json` so the site can show them prominently.
- **Phrases and words are independent.** Hiding the word `loader` doesn't touch the phrase "plugin loader".
- **Merge commits add nothing here.** They usually bring in other people's work, so they only count toward your monthly activity.
- **Single words from messages are not collected.** A term you only ever wrote alone ("BOM") shows up only if it's also in a phrase or a file name.

**How junk phrases are pruned.** "Improve invoice pdf export edge cases" also yields "pdf export edge" and "export edge". Three rules in `features/terms/terms.py` keep only the real phrases:

1. A 3-word phrase must be the usual form of its parts.
2. A 2-word phrase that only appears where two stronger phrases meet is dropped.
3. A 2-word phrase that always comes inside the same 3-word phrase adds nothing, so it's dropped too.

**In `public.json`:**

```jsonc
"cloud":   [{ "text": "invoice pdf export", "kind": "phrase", "commits": 15, "featured": true, … },
            { "text": "billing", "kind": "word", "commits": 29, "featured": false, … }],
"phrases": [ …every public phrase… ],
"words":   [ …every public file-name word… ],
```

## Projects (step 6)

A project is what you hand to one client or show as one piece of work: a product's frontend and backend, or one client's repos. **Everything on the review page is per project, and each project is exported on its own**, so a file for client A never mentions client B.

- **The project bar** sits at the top of the review page and stays there while you scroll. It has one tab per project, each with its export status: *Not exported yet*, *Exported · up to date*, *Changed since export*, or *Left out*. You can see at a glance which clients still need a review. Click a tab to review that project. Your choice is remembered for the browser tab.
- **Below the bar, the page is about the selected project:** first its *Project details* (public name, description, repos, dates, export folder, "leave out"), then Overview, Phrases & words, Block terms, Timeline and About you, and finally **Review & export**, the last step for each project.
- **Sections fold.** Click a section's title to fold it. A one-line summary stays visible (for example "12 of 19 periods have a note"). Folding is remembered per project in this browser. A nav link unfolds the section it points to.
- **Review & export checks by itself.** When the section is on screen, the leak check runs and shows its findings, followed by a single **Export** button, which stays disabled while there are errors. After any change the check runs again.
- **Every repo starts as its own project.** **Manage projects** (top right) opens a panel where you can use **Move to** to put a repo in another project or a new one.
- **How the status is worked out:** the server builds each project's file in memory from your saved choices and compares it with `export/<project>/public.json` (about 0.1 s per project). Nothing is written. The status refreshes after every save and export.
- **All settings are the project's own** (`review.json` → `projectSettings[projectId]`): hidden and starred terms, block terms, minimum commits, cloud size, quarter or half-year, notes, ticket counts, commit hashes, your name and headline, highlights. The first time you open a project it starts from your earlier (pre-project) hidden terms, block terms and sliders, so that protection isn't lost. **★ stars always start empty:** a star forces a term into the export, so you set it per client. Hiding or starring "payments" in one project doesn't affect another.
- **Name and describe each project.** The name and description are **published** and leak-checked. Repo names stay local unless `EXPORT_REPO_NAMES` is on; otherwise repos are `repo-1`, `repo-2`… within each file.
- **Moving a repo** re-runs the analysis (under a second). A project that ends up with a new id keeps its settings.
- **Leave a project out** with a checkbox: it's simply never exported.
- **The seal doesn't care about projects.** Seals are per repo, and a leaf doesn't include its repo or project, so regrouping never needs a new seal or timestamp. Export again.

Each export folder:

```
export/payments-api/
  public.json
  seals/repo-1-batch-1.ots          one proof per seal batch of the project's repos
```

```jsonc
{
  "schema": "commit-ledger-public/v6",
  "project": { "name": "Payments API", "description": "Billing, invoicing and payment gateway service" },
  "profile": { … }, "highlights": [ … ], "summary": { "commits": 901, "repos": 1, … },
  "cloud": [ … ], "periodSize": "quarter", "timeline": [ … ],
  "seal": { "perRepo": true, "batches": [{ "repo": "repo-1", "batch": 1, "root": "7f90…", "commits": 901,
            "firstCommit": "…", "lastCommit": "…", "createdAt": "…",
            "timestamp": { "file": "seals/repo-1-batch-1.ots", "createdAt": "…", "standard": "OpenTimestamps" } }] },
  "commits": [{ "date": "…", "repo": "repo-1", "batch": 1, "files": 1, "added": 26, "removed": 38, "hash": "…", "salt": "…" }, …]
}
```

### In `public.json`

```jsonc
"periodSize": "quarter",
"timeline": [{ "period": "2022-Q1", "label": "Jan–Mar 2022", "from": "2022-01-01", "to": "2022-03-31",
               "commits": 226, "files": 148, "linesAdded": 22371, "linesRemoved": 9335,
               "tickets": 73, "newTickets": 71,          // left out with "include ticket counts" off
               "note": "Rebuilt invoicing: PDF export, credit notes and tax rules." }, …]
```

**Why the timeline carries only numbers and your note.** Tying phrases to dates ("payments" spiking in March 2023) says more than a cloud does. So each period publishes totals plus the note you wrote, and nothing else: no ticket ids, phrases or words are attached to a date. Ticket ids are never published at all: the leak check blocks anything matching your ticket pattern, notes included, and warns if a note uses a phrase or word you hid.

## Adding another platform (e.g. GitLab)

Every platform lives in one file under `commit_ledger/features/sources/providers/`. To add one:

1. Create `providers/gitlab.py` with a class that subclasses `Provider` from `providers/base.py`.
2. Set `name`, `label`, `default_requests_per_hour`, `token_help` and `fields` (these build the step-2 form).
3. Implement the HTTP details: `auth_headers()`, and `rate_limit_wait(status, headers)` if the platform signals limits differently from a plain 429.
4. Implement the four calls, returning the shapes documented in `providers/base.py`:

| Method | Returns |
|---|---|
| `current_user()` | `{"ids": [...], "name", "login"}` |
| `listing_passes(repo_path, identity, emails, newer_than=None)` | `[(pass_id, first_url), …]`: one pass over everything, or one per author filter. `newer_than` (a day) is set for a top-up: filter by date if the platform can, otherwise ignore it (newest-first listing stops by itself) |
| `commits_page(url)` | `{"commits": [{hash, date, message, author_email, author_ids, parent_count}], "next": url \| None}` |
| `commit_stats(repo_path, sha)` | `{files_changed, lines_added, lines_removed, extensions, files}` |

5. Register the class in `providers/__init__.py`.

Collection, resuming, the seal, the analysis, the review page and the export work unchanged.

## The seal: how anyone can verify it

Each commit row becomes a **leaf**:

```
leaf = SHA-256( "salt|hash|date|files|added|removed|merge" )      e.g.
       SHA-256( "9c1f…e2|4f2a…91|2023-04-02T10:22:01+00:00|5|120|30|0" )
```

Leaves are sorted by (date, hash) and hashed in pairs, `SHA-256(left + right)`, level by level, until one hash is left: the **root**. An odd one out is carried up unchanged.

- **Why the salt?** A row is only a date and a few numbers. Without a random salt, a hidden row could be guessed by trying combinations. The salt also makes the root reveal nothing, which is why it's safe to send to OpenTimestamps.
- **One tree per repo per batch.** Step 4 seals each repo on its own, and later runs seal only the commits added since, as batch 2, 3… Each batch has its own root and its own timestamp, so old commits keep their older proof.
- **Verifying:** `public.json` lists every row with its `repo`, `batch`, `salt` and `hash`, in leaf order within each batch, and `seal.batches` lists every root. For each batch: rebuild its leaves and tree, compare the root, then check its `.ots` file (in `seals/`) covers that root. If you untick "include commit hashes", each row carries its precomputed `leaf` instead.
- **If commits change** (say you retry a failed one), the batch that holds them no longer matches: step 4 shows it as out of date and re-seals those commits in a new batch, which needs a new timestamp. Batch numbers are never reused.

## The timestamp proof

Each `seal/<repo>/batch-N.ots` is a standard OpenTimestamps file. It's **pending** at first, while the calendars wait to include the root in a Bitcoin transaction, which takes a few hours. To upgrade and verify one later (the root is in the exported `public.json`, under `seal.batches`):

```bash
pip install opentimestamps-client
ots upgrade seal/github-jane-payments-api/batch-1.ots
ots verify -d <root from seal.batches> seal/github-jane-payments-api/batch-1.ots
```

Or drag the file onto [opentimestamps.org](https://opentimestamps.org).

When step 4 makes a new batch, step 5 shows "Timestamp N new seals": only those are sent.

---

## Troubleshooting

| Message | Fix |
|---|---|
| Bitbucket `401` | Use your Atlassian **email** and an API token **with scopes**. App passwords no longer work. |
| GitHub `401` | Token expired or mistyped. Fine-grained tokens also need access to each repo. |
| GitHub *403 – Resource protected by organization SAML enforcement* | Authorise the token for that org (Settings → Tokens → Configure SSO). |
| *profile couldn't be read (403)* | Matching falls back to "Your commit emails". For Bitbucket, add the `read:user:bitbucket` scope. |
| Repo shows *HTTP 404: can't list this repo* | Check the name and that your token can see it. The other repos carry on. |
| *Rate limited by … Waiting…* | Normal. It waits (until GitHub's reset time, if given) and continues. Other tools using the same token share the quota. |
| *made by an older version of commit-ledger* | Data from the single-source version can't be mapped to sources. Move `data/` aside and collect again. |
| *Only 0 calendar(s) answered* | The OpenTimestamps servers couldn't be reached. Check your connection or firewall and press Timestamp again. |
| *seal out of date* on publish | Your data changed after sealing. Run steps 4 and 5 again. |
| *Port 4321 is busy* | Set `UI_PORT` in `.env`. |
| No ✨ AI buttons on the review page | The hint under *Timeline* says why: Chrome older than 148, another browser, a machine below the requirements above, or AI turned off by your company's Chrome policy. Everything else works without it. `chrome://on-device-internals` shows the model's state. |
| First AI draft takes long | The first click on an AI button will make Chrome download its model, which is a few GB. The first draft shows the download progress; later drafts take seconds. |
| Timeline says *older version* | Go back to Steps and open the review again, so the analysis is rebuilt with periods. |
| "Missing settings – …: Worked from" | Every source needs the day you started (step 2). It decides how much history is fetched. |
| A repo shows "outside your working window" | Those commits were listed, but are outside the dates you set, so their details weren't fetched and they're not in your record. Widen the window and run Details again to bring them back. |
| Cloud full of noise | Click items to hide them, or raise *min commits*. Generic words are listed in `commit_ledger/features/terms/stopwords.py`; restart after editing it. |

## Project layout

```
commit_ledger.py                launcher: python3 commit_ledger.py
commit_ledger/
  core/
    cli.py                      command-line entry, Ctrl+C handling
    server.py                   local web server (127.0.0.1 only): pages, /ui/ files, JSON API
    jobs.py                     runs one job at a time, source by source (CLI and web page)
    config.py                   .env + sources.json → Config and Source objects
    log.py                      terminal + logs/*.log + live stream; hides tokens
    util.py                     stop flag, interruptible sleep, dates, formatting
    http_client.py              every API request: pacing, retries, rate-limit waits
    db.py                       SQLite schema + queries (resumability lives here)
    status.py                   progress summary for the page and `status`
    web/                        dom.js, api.js, format.js, pager.js, tooltip.js,
                                livelog.js, app-store.js, review-store.js
  features/
    sources/                    providers/ (base, bitbucket, github), identity.py, sources.js
    collect/                    collect.py, details.py, collect.js
    seal/                       merkle.py, seal.py, timestamp.py, export.py, seal.js
    analysis/                   analyze.py
    terms/                      text.py, stopwords.py, terms.py, rules.py, rules.js, cloud.js, tables.js
    tickets/                    tickets.py
    timeline/                   timeline.py, timeline.js, drawer.js (commit drawer), ai.js (on-device AI drafts)
    projects/                   projects.py, projects.js
    block/                      block.py, block.js
    profile/                    profile.py, profile.js
    overview/                   overview.js
    publish/                    publish.py, leak_check.py, publish.js
  pages/
    app.html  app.css  app.js           the steps page (+ steps.js: header badge, status pills)
    review.html  review.css  review.js  the review page
```

The server only ever serves `.js` and `.css` files from `pages/`, `features/` and `core/web/`, under `/ui/…`. It never serves Python files or your data.

## License

MIT, see [LICENSE](LICENSE). Use it, change it, share it; just keep the copyright notice.
