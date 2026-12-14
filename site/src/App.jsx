/**
 * App.jsx – the page.
 *
 *   no record yet → Landing (what this is, how it works, drop files or try the demo)
 *   record loaded → the verdict, your details, verification, summary tiles, the
 *                   documents (PDFs + letter), charts (features/charts/registry.js)
 *   record from a dropped PDF → the same, read-only: no documents panel, no
 *                   editing, no settings (it's someone else's record)
 *
 * Layout pieces (Header, Footer) live here; everything else is a feature
 * under src/features/.
 */
import Icon from './core/Icon.jsx';
import { REPO_URL } from './config.js';
import PalettePicker from './features/charts/PalettePicker.jsx';
import HiddenCharts from './features/charts/HiddenCharts.jsx';
import { CHARTS } from './features/charts/registry.js';
import ProfileHeader from './features/profile/ProfileHeader.jsx';
import SettingsMenu from './features/settings/SettingsMenu.jsx';
import SummaryTiles from './features/summary/SummaryTiles.jsx';
import Landing from './features/landing/Landing.jsx';
import DocumentsPanel from './features/documents/DocumentsPanel.jsx';
import VerifyPanel from './features/verify/VerifyPanel.jsx';
import { useRecord } from './state/RecordContext.jsx';
import { useSettings } from './state/SettingsContext.jsx';
import Verdict from './features/verify/Verdict.jsx';

function Header() {
  const { record, clear } = useRecord();
  const { readOnly } = useSettings();
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-surface/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-brand-600 text-sm font-black text-white">cL</span>
          <span className="text-lg font-black tracking-tight text-ink">commit<span className="text-brand-600">Ledger</span></span>
        </div>
        {!record && (
          <nav className="flex items-center gap-5 text-sm font-bold">
            <a className="hidden text-body hover:text-brand-700 sm:inline" href="#how">How it works</a>
            <a className="hidden text-body hover:text-brand-700 sm:inline" href="#proof">Proof of work</a>
            <a className="btn-secondary px-3 py-1.5" href={REPO_URL} target="_blank" rel="noreferrer">Get the tool</a>
          </nav>
        )}
        {record && (
          <div className="flex items-center gap-4">
            {readOnly && <span className="hidden rounded-full bg-subtle px-3 py-1 text-xs font-bold text-muted sm:inline">Viewing a record · read-only</span>}
            <PalettePicker />
            {!readOnly && <SettingsMenu />}
            <button type="button" className="btn-secondary px-3 py-1.5" onClick={clear}>
              <Icon name="file" className="size-4" /> Other files
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-8 text-sm text-muted">
        <p className="flex items-center gap-2">
          <Icon name="lock" className="size-4" /> Everything on this page runs in your browser. Your files are never uploaded.
        </p>
        <p>
          commitLedger · free and open source ·{' '}
          <a className="font-bold text-brand-700 hover:underline" href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>
        </p>
      </div>
    </footer>
  );
}

function Record() {
  const { problems } = useRecord();
  const { readOnly } = useSettings();
  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-6 py-8">
      <Verdict />
      <ProfileHeader />
      {problems.length > 0 && (
        <div className="rounded-lg bg-warn-soft px-4 py-3 text-sm text-warn">{problems.map((x) => <p key={x}>{x}</p>)}</div>
      )}
      <VerifyPanel />
      <SummaryTiles />
      {!readOnly && <DocumentsPanel />}
      {CHARTS.map(({ id, Component }) => <Component key={id} />)}
      {!readOnly && <HiddenCharts />}
    </main>
  );
}

export default function App() {
  const { status, record } = useRecord();
  return (
    <div className="min-h-screen">
      <Header />
      {status === 'ready' && record ? <Record /> : <Landing />}
      <Footer />
    </div>
  );
}
