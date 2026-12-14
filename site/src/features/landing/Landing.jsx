/**
 * Landing.jsx – the first page for someone who has never heard of commitLedger.
 *
 *   Hero          what it is, in one line + the drop box for returning users
 *   How it works  the four steps: two on your computer, two here
 *   Proof of work  the signed documents: record PDF, AI-drafted letter, signatures
 *   Privacy       what leaves your computer (almost nothing) and why
 *   Badges        what Self-reported / Sealed / Timestamped mean
 *   Get started   the command, and a link to the repo
 *
 * Text lives in the arrays below so it's easy to edit without touching layout.
 */
import Icon from '../../core/Icon.jsx';
import { REPO_URL, TOOL_COMMAND } from '../../config.js';
import DropZone from '../upload/DropZone.jsx';

const STEPS = [
  {
    where: 'On your computer',
    icon: 'terminal',
    title: 'Collect your commits',
    text: 'Run the free commitLedger tool. It reads your commit history from Bitbucket and GitHub with a read-only token and saves it locally, while you still have access.',
  },
  {
    where: 'On your computer',
    icon: 'shield',
    title: 'Seal, timestamp and review',
    text: 'The tool seals your history and timestamps it on Bitcoin. Then you choose what’s public, per project: hide client names, star your best work, write a note per quarter.',
  },
  {
    where: 'Here',
    icon: 'upload',
    title: 'Drop a project’s folder',
    text: 'The tool exports one folder per project: public.json and its timestamp proofs. Drop it on this page: it re-checks every seal and timestamp in your browser.',
  },
  {
    where: 'Here',
    icon: 'sign',
    title: 'Get it signed',
    text: 'See your work as charts, then download it as a PDF with a recommendation letter drafted on your computer. Your referee signs both: proof of work.',
  },
];

const PRIVACY = [
  { icon: 'lock', title: 'Your code never leaves your machine', text: 'Commit messages, file names and code stay on your computer. The tool talks only to your code host (read-only) and sends one 32-byte fingerprint to the timestamp service.' },
  { icon: 'eye', title: 'You decide what’s public', text: 'public.json holds dates, numbers, the phrases you approved and the notes you wrote. A leak check blocks client names and ticket numbers before anything is written.' },
  { icon: 'code', title: 'This page can’t upload anything', text: 'Files you drop here are read in your browser. The site has no server, and its security policy stops it from sending data anywhere.' },
];

const BADGES = [
  { tone: 'bg-brand-50 text-brand-800 border-brand-200', icon: 'user', title: 'Self-reported', text: 'The person collected these commits from their own history, like a CV. Not vouched for by the platform.' },
  { tone: 'bg-ok-soft text-ok border-ok/25', icon: 'shield', title: 'Sealed', text: 'Every row is re-hashed in your browser and matches the published fingerprint. Change one number and it fails.' },
  { tone: 'bg-brand-50 text-brand-800 border-brand-200', icon: 'clock', title: 'Timestamped', text: 'The fingerprint is anchored in Bitcoin through OpenTimestamps, so the record can’t have been edited since that date.' },
];

function Hero() {
  return (
    <section className="border-b border-line bg-gradient-to-b from-surface to-canvas">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-6 py-14 lg:grid-cols-[1.15fr_1fr] lg:py-20">
        <div>
          <p className="eyebrow">Your work, verified</p>
          <h1 className="mt-3 text-4xl font-black leading-tight tracking-tight text-ink lg:text-5xl">
            Your commit history is your best CV. Keep it, prove it, share it.
          </h1>
          <p className="mt-5 max-w-xl text-lg text-body">
            commitLedger turns the commits you made at a job into a work record anyone can check, without breaking your NDA.
            You collect and seal it on your own computer, then present it here.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a className="btn-primary px-5 py-2.5 text-base" href="#how">How it works <Icon name="arrow" className="size-4" /></a>
            <a className="btn-secondary px-5 py-2.5 text-base" href={REPO_URL} target="_blank" rel="noreferrer">Get the free tool</a>
          </div>
          <p className="mt-6 text-sm text-muted">Free and open source · Bitbucket and GitHub · Python, nothing to install</p>
        </div>
        <DropZone />
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16">
      <p className="eyebrow">How it works</p>
      <h2 className="mt-2 text-3xl font-black tracking-tight text-ink">Two steps on your computer, two here</h2>
      <p className="mt-3 max-w-2xl text-body">
        The private part happens on your machine, with your own tokens. Only the file you approve ever comes to this page.
      </p>
      <ol className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="card relative p-6">
            <div className="flex items-center justify-between">
              <span className="flex size-10 items-center justify-center rounded-lg bg-brand-600 text-white">
                <Icon name={s.icon} className="size-5" />
              </span>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${s.where === 'Here' ? 'bg-brand-50 text-brand-700' : 'bg-subtle text-muted border border-line'}`}>
                {s.where}
              </span>
            </div>
            <p className="mt-5 text-sm font-bold text-brand-600">Step {i + 1}</p>
            <h3 className="mt-1 text-lg font-bold text-ink">{s.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-body">{s.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const PROOF = [
  { icon: 'file', title: 'A work record PDF', text: 'Your details, the verification of every seal batch, your charts and your notes for the project, with a signature field for your referee.' },
  { icon: 'sparkle', title: 'A recommendation letter, drafted on your computer', text: 'Optional. Chrome’s built-in AI writes a first draft from the project’s facts, with blanks for what only your referee can say. Nothing is sent to a server. You edit it; they sign it.' },
  { icon: 'sign', title: 'Signed by someone who was there', text: 'Your manager signs both PDFs in Adobe Acrobat Reader or their company’s signing tool. Each PDF carries the sealed record inside it, so the signature covers the evidence too, and anyone can check it by dropping the PDF here.' },
];

function ProofOfWork() {
  return (
    <section id="proof" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-16">
      <div className="card overflow-hidden">
        <div className="grid gap-8 p-8 lg:grid-cols-[1fr_1.6fr] lg:p-10">
          <div>
            <p className="eyebrow">New: proof of work</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight text-ink">From a record to signed documents</h2>
            <p className="mt-3 text-body">
              Drop a project’s folder, generate its PDF and an optional recommendation letter, and get them approved by your referee.
              A signed letter and record, backed by a history that’s sealed and timestamped, is proof of work an employer can check.
            </p>
            <p className="mt-4 text-sm text-muted">One project at a time, so each client gets only their own documents.</p>
          </div>
          <div className="grid gap-5">
            {PROOF.map((p) => (
              <div key={p.title} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Icon name={p.icon} className="size-5" /></span>
                <div>
                  <h3 className="font-bold text-ink">{p.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-body">{p.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Privacy() {
  return (
    <section className="border-y border-line bg-surface">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <p className="eyebrow">Privacy by design</p>
        <h2 className="mt-2 text-3xl font-black tracking-tight text-ink">Built for people under NDA</h2>
        <div className="mt-10 grid gap-8 md:grid-cols-3">
          {PRIVACY.map((p) => (
            <div key={p.title}>
              <span className="flex size-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Icon name={p.icon} className="size-5" /></span>
              <h3 className="mt-4 font-bold text-ink">{p.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-body">{p.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Badges() {
  return (
    <section className="mx-auto max-w-6xl px-6 py-16">
      <p className="eyebrow">For employers and recruiters</p>
      <h2 className="mt-2 text-3xl font-black tracking-tight text-ink">What the badges mean</h2>
      <p className="mt-3 max-w-2xl text-body">
        Got a commitLedger record from a candidate? Drop their PDF or export folder above and the page checks it for you. Here’s exactly what each badge does, and doesn’t, prove.
      </p>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {BADGES.map((b) => (
          <div key={b.title} className={`flex gap-3 rounded-xl border p-5 ${b.tone}`}>
            <Icon name={b.icon} className="mt-0.5 size-5 shrink-0" />
            <div>
              <p className="font-bold">{b.title}</p>
              <p className="mt-1 text-sm text-body">{b.text}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function GetStarted() {
  return (
    <section className="mx-auto max-w-6xl px-6 pb-20">
      <div className="overflow-hidden rounded-2xl bg-brand-900 text-white">
        <div className="grid gap-8 p-8 md:grid-cols-[1fr_auto] md:items-center lg:p-12">
          <div>
            <h2 className="text-2xl font-black tracking-tight lg:text-3xl">Leaving a job? Collect your history first.</h2>
            <p className="mt-3 max-w-xl text-brand-100">
              Once your access is removed, the commits can’t be fetched any more. Run the tool while you still can. It takes an afternoon, and it can pause and resume.
            </p>
            <pre className="mt-5 inline-block rounded-lg bg-black/30 px-4 py-3 font-mono text-sm text-white">{TOOL_COMMAND}</pre>
          </div>
          <div className="flex flex-col gap-3">
            <a className="btn bg-white px-5 py-2.5 text-base text-brand-800 hover:bg-brand-50" href={REPO_URL} target="_blank" rel="noreferrer">
              Get the tool on GitHub <Icon name="arrow" className="size-4" />
            </a>
            <a className="btn justify-center border border-white/30 px-5 py-2.5 text-base text-white hover:bg-white/10" href="#drop">I have my files</a>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <main>
      <Hero />
      <HowItWorks />
      <ProofOfWork />
      <Privacy />
      <Badges />
      <GetStarted />
    </main>
  );
}
