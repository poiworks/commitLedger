# commitLedger site

The second half of commitLedger. The local tool exports **one folder per project**:

```
export/<project>/public.json
export/<project>/seals/repo-1-batch-1.ots, repo-1-batch-2.ots, …
```

Drop that folder (or `public.json` and its `.ots` files, or a PDF the site made) on the site, and it:

- **checks every seal batch** by recomputing its Merkle root from its commit rows, in your browser. A batch is one repo's commits sealed in one run of the tool; commits collected months later get their own batch;
- **reads each batch's timestamp proof** and says whether it's pending or confirmed in Bitcoin. Proofs are matched to batches by the root inside them, so file names don't matter;
- **shows the project's public name and description** at the top;
- **draws your work**: summary tiles, a timeline by quarter or half-year with your notes, a word cloud of your approved phrases and file words, a GitHub-style activity calendar, and lines added/removed per month;
- **adds your details**: name, role, employer, dates, location, links, a short bio;
- **makes the documents for proof of work**: a work record PDF and an optional recommendation letter drafted by Chrome's on-device AI, each with a real signature field for your referee (see [Proof of work](#proof-of-work-the-pdfs-and-the-letter));
- **saves your choices, per project**: details, chart titles and descriptions, hidden charts. They're kept in this browser under the project's public name, so one client's employer or role never shows up on another client's record. Your colour palette applies everywhere. **Settings → Save settings to a file** gives you a copy to load on another computer. The file holds no commit data.

One project at a time: each export is for one client. Click **Other files** to load the next one.

Older exports (v3/v4: `public.json` + one `root.ots`) still open. They're read as a single batch.

Every chart has an editable title and description, its own colours (or the default set), and a Hide button. Hidden charts stay out of the PDF.

It's a static site: no backend, no accounts, no uploads. The production build has a Content-Security-Policy that stops the page from sending data anywhere (`connect-src 'self'` lets it read only its own files, such as the demo record).

> **Status: milestone 2 of 4.** Done: verification, summary, four charts, your details, settings as a file. Next: the work-record PDF with a signature field and a recommendation letter draft (3), a Verify page and hosting (4).

## First page

The site is often the first thing people see, so the first page explains the whole process before asking for files: what commitLedger is, the four steps (two on your computer, two here), what stays private, and what the badges mean for employers. People who already have their files can drop them straight into the box at the top.

**Set your repo link** in `src/config.js` (`REPO_URL`). The "Get the tool" buttons use it.

## Run it

```bash
cd site
npm install
npm run dev        # http://localhost:5173, with hot reload
npm test           # seal + timestamp checks (Node's built-in test runner)
npm run build      # static files in dist/
npm run preview    # serve dist/ to try the production build, CSP included
```

Node 20 or newer. **Try it with demo data** on the first screen loads `public/demo/`, which comes from the local tool's synthetic test history.

**Hosting.** The site is live at **https://commitledger.dev**, served by GitHub Pages from `poiworks/commitLedger`. `.github/workflows/site.yml` runs the tests, builds, and publishes on every push to `main` that touches `site/` (or by hand: Actions → Site → Run workflow). The one-time setup is in [Hosting](#hosting-one-time-setup) below.

## Hosting: one-time setup

GitHub Pages at the bare domain `commitledger.dev`, with `www` redirecting to it. The DNS is at Namecheap. Do the steps in this order: claiming the domain on GitHub before pointing DNS at it stops anyone else from hosting a page on it.

1. **Verify the domain for the organization.** In github.com/poiworks: **Settings → Pages → Add a domain**, then enter `commitledger.dev`. GitHub shows a TXT record. Add it at Namecheap (step 3), come back, and click **Verify**. Keep that TXT record for good.
2. **Turn on Pages for the repo.** In poiworks/commitLedger: **Settings → Pages**. Set **Source** to *GitHub Actions* and **Custom domain** to `commitledger.dev`, then **Save**.
3. **DNS at Namecheap.** Go to **Domain List → Manage → Advanced DNS**. Delete Namecheap's default parking records (a *CNAME* `www → parkingpage.namecheap.com` and a *URL Redirect* on `@`), then add:

   | Type | Host | Value |
   |---|---|---|
   | A | `@` | `185.199.108.153` |
   | A | `@` | `185.199.109.153` |
   | A | `@` | `185.199.110.153` |
   | A | `@` | `185.199.111.153` |
   | AAAA | `@` | `2606:50c0:8000::153` |
   | AAAA | `@` | `2606:50c0:8001::153` |
   | AAAA | `@` | `2606:50c0:8002::153` |
   | AAAA | `@` | `2606:50c0:8003::153` |
   | CNAME | `www` | `poiworks.github.io.` |
   | TXT | `_github-pages-challenge-poiworks` | the value GitHub showed in step 1 |

   Namecheap adds the domain to the host itself, so the host is `@`, not `commitledger.dev`. Don't add a wildcard (`*`) record.
4. **Deploy.** Push to `main`, or open **Actions → Site → Run workflow**. The run's deploy job links to the site.
5. **HTTPS.** Once the DNS check in **Settings → Pages** turns green, tick **Enforce HTTPS**. GitHub's certificate can take a while to appear. `.dev` domains only work over HTTPS (browsers enforce it), so until the certificate exists the browser shows an error rather than an insecure page. That's expected; wait and refresh.

Check from a terminal: `dig commitledger.dev +short` should list the four `185.199.*` addresses, and `dig www.commitledger.dev +short` should show `poiworks.github.io`. DNS changes can take up to a day, but usually take minutes.

**Demo proofs.** The demo in `public/demo/` was built offline, against a stand-in timestamp calendar. To give it real proofs, run `python3 site/scripts/restamp-demo.py` once from the top of the repo, on a machine with internet access, then commit and push `site/public/demo/`. It sends only the two seal roots to the real OpenTimestamps calendars and replaces the two `.ots` files; the commit rows and roots don't change.

If you ever host somewhere else, the build in `dist/` is plain static files with relative paths: any static host works, and so does opening `index.html` locally.

## How it's organised

By feature, like the local tool. Every file starts with a comment saying what it does.

```
site/
  index.html              the page shell
  vite.config.js          build settings + the Content-Security-Policy
  public/demo/            demo export: public.json + seals/ (2 batches), made with the local tool
  test-fixtures/          a Bitcoin-confirmed .ots for demo batch 1; v4/: an older export, for the tests
  src/
    main.jsx              mounts <App/> inside the two providers
    App.jsx               layout: header, landing page or the record, footer
    config.js             ← your repo URL and the tool's command (used in links)
    theme/                ← all colours and fonts live here
      colors.css            brand blue scale + semantic colours (Tailwind @theme)
      fonts.css             Lato (bundled, not from Google Fonts)
      index.css             Tailwind + the above + shared classes (card, btn-primary…)
      palettes.js           chart colour sets the user can pick
      chartBase.js          font / axis / tooltip styling shared by every chart
    state/
      RecordContext.jsx     the loaded files + verification result
      SettingsContext.jsx   palette, per-chart settings, your details; save/load as a file
    core/                 small helpers: sha256, hex, format, storage, escape, Icon
    features/
      landing/              Landing: hero + drop box, how it works, privacy, badges, get started
      upload/               DropZone, readFiles (folders, public.json and .ots files, told apart by content)
      verify/               merkle.js, ots.js, verify.js, VerifyPanel + tests
      summary/              SummaryTiles
      profile/              ProfileHeader (your details + edit form), details.js
      settings/             SettingsMenu: save / load / reset
      documents/            DocumentsPanel (referee, both PDFs, how to sign), recordPdf.js (jsPDF +
                            svg2pdf), letterPdf.js (pdf-lib), signature.js (the /Sig field),
                            evidence.js (attach / read public.json + proofs, signatures) + tests,
                            letterRtf.js, pdfText.js
      letter/               LetterEditor, ConsentDialog, localAi.js (Chrome's Prompt API),
                            prompt.js (facts, prompt, template, placeholders) + tests
      charts/               registry.js ← the list of charts, in order
                            ChartCard (title, description, colours, hide), EChart wrapper,
                            TimelineChart, WordCloud (+ cloudLayout.js), ActivityCalendar,
                            LinesChart, data.js (monthly, daily, streaks) + tests,
                            PalettePicker, Segmented, HiddenCharts
```

```mermaid
flowchart TD
    DZ["DropZone<br/>(features/upload)"] -->|"files"| RF["readFiles()"]
    RF -->|"record + .ots files"| RC["RecordContext"]
    RC -->|"verifyRecord()"| V["per seal batch:<br/>merkle.js: recompute its root<br/>ots.js: read its proof"]
    V --> RC
    RC --> VP["VerifyPanel<br/>Self-reported · Sealed · Timestamped"]
    RC --> ST["SummaryTiles"]
    RC --> TC["TimelineChart"]
    SC["SettingsContext<br/>palette, chart text"] --> TC
    TC --> CC["ChartCard<br/>title + description"]
    TC --> EC["EChart (SVG)"]
```

## Proof of work: the PDFs and the letter

The record page has a **Proof of work** panel. Everything in it happens in the browser.

1. **Your referee.** Choose who will sign: *a manager at the client you worked for*, *your own employer (agency or consultancy)*, or *a colleague or tech lead*. Then add their name, title, company, email and how they know you. Both PDFs use these details. Like everything else, they're saved per project.
2. **Work record PDF** (`recordPdf.js`). A4 pages with:
   - the project, your details and the headline numbers;
   - verification: a line for each seal batch with its root and timestamp, plus how to check it;
   - every visible chart, with your titles, descriptions and colours;
   - your notes for each period, and your highlights;
   - a **Referee confirmation**: a short statement, the referee's details, and a real signature field.

   The charts are already SVG, so svg2pdf draws them as vectors.
3. **Recommendation letter** (optional, `letter/`). It's a draft in the referee's voice:
   - "What the AI will read" lists every fact before anything runs. The facts come only from public.json and what you typed: no commits and no hashes.
   - **Draft with on-device AI** uses Chrome's Prompt API (`LanguageModel`, Chrome 148+ on desktop). The first time, a consent dialog explains:
     - the model runs on this computer;
     - Chrome downloads it once, around 4 GB, shared by every site;
     - the hardware it needs;
     - how to remove it (Chrome → Settings → System → turn off "On-device AI").

     Nothing happens until **I agree and continue**.
   - The model is told to use only those facts, and to leave `[placeholders]` for anything only the referee can say. The editor lists the placeholders left, and the PDF is marked **DRAFT** until there are none.
   - Without on-device AI (another browser or older hardware), **Start from a template** gives the same structure to fill in.
   - Exports: a letter PDF with a signature field (its footer names the record and its seal roots), an editable `.rtf` for Word, or copy the text.
4. **Get them signed.** The referee opens each PDF in Adobe Acrobat Reader (free) or their company's signing tool and signs in the field. Signing locks the file, so a later change shows the signature as broken.

### Each PDF carries its own evidence

Both PDFs have `public.json` and the `.ots` proof of every seal batch attached inside them (`documents/evidence.js`). The full seal roots are printed on the page and also stored in the document's properties. So:

- **The PDF alone is enough to check.** Drop it on the site (signed or not). The attachments are taken out and verified exactly like an export folder. Dropping the record and the letter together works too.
- **The signature covers the evidence.** A referee's signature applies to the whole file, attachments included. Change one number in the attached record and both the seal and the signature break.
- **What the site reports about a PDF:**
  - whether the roots printed in it match its attached record;
  - for each signature field, whether it's signed, by whom and when (as the file states);
  - whether anything was added to the file after signing.
- **What it doesn't do:** check the certificate behind a signature. Deciding whom to trust is a job for Acrobat Reader or the company's signing tool, and the page says so.
- **Bitcoin:** a confirmed proof names its block. The site reports that, and points to opentimestamps.org to confirm it against the blockchain (the site's security policy doesn't let it fetch block data).

When a PDF is dropped, the site switches to a **read-only viewer**, because the record belongs to someone else:
- A large **verdict** comes first (only for a dropped PDF; your own folder shows the Verification panel as before): *Verified*, *Verified and signed by …*, *Sealed, but not fully timestamped*, or *Not verified*, with the checks behind it (`verify/verdict.js`).
- There's no Proof of work panel, no editing and no Settings, and nothing is saved in the reader's browser.
- The page looks the way the candidate set it up (details, chart titles, colours, chosen views), because those display settings travel in the PDF as `commitledger-view.json`. They aren't part of the seal, but the referee's signature covers them.

Attachments are compressed: the 695 KB demo record adds about 120 KB to a PDF. Any PDF reader can open them (the paperclip panel), and `pdfdetach -list file.pdf` lists them.

The PDFs use Helvetica and Courier, which every PDF reader has, so no fonts are embedded. Characters outside Western European text become their nearest ASCII form. The PDF libraries are only loaded when you click a download button. `SITE_URL` in `src/config.js` is printed on both PDFs as the place to check the record.

## Adding a chart

1. Write a component in `src/features/charts/` that returns `<ChartCard id="your-id" defaultTitle="…" defaultDescription="…">…</ChartCard>`. Use `useSettings().paletteFor('your-id')` for colours.
2. Add one line to `src/features/charts/registry.js`.

The title, description, colours, Hide and settings-file support come from ChartCard. Put any data crunching in `data.js` and give it a test.

## Changing the look

| To change | Edit |
|---|---|
| The blue, the greys, success/warning/error colours | `src/theme/colors.css`. Tailwind turns `--color-brand-600` into `bg-brand-600`, `text-brand-600`… |
| The font | `src/theme/fonts.css`: swap the `@fontsource/…` imports and `--font-sans` |
| Buttons, cards | the `@utility` blocks in `src/theme/index.css` |
| Chart colour choices | `src/theme/palettes.js`: add an object and it appears in the picker |
| Chart text and axis greys | `src/theme/chartBase.js` (ECharts draws SVG and can't read Tailwind classes) |

## What "Sealed" and "Timestamped" mean here

- **Sealed:** for each batch in `seal.batches`, its rows (`repo` + `batch` in each commit) are hashed exactly as the local tool did (`salt|hash|date|files|added|removed|merge`), and the tree's root equals the batch's `root`. Every row must belong to a batch, and each batch must have exactly its `commits` rows. Change one number in one row and that batch fails. The tests check this against the demo record.
- **Timestamped:** each batch needs a `.ots` file whose digest is its root. With some proofs missing the badge says how many of the batches are covered; a `.ots` that fits no batch is listed as "not for this record". *Pending* means calendars have it and Bitcoin confirmation is on its way (`ots upgrade` fetches it). *Confirmed* lists the Bitcoin block. Checking that block against the real chain needs a block header from the network, so for now the panel points to opentimestamps.org for that last step.
- **Self-reported:** always shown. The commits come from the person, not from Bitbucket or GitHub.
