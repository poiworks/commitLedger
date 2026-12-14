/** SummaryTiles.jsx – the headline numbers from public.json's summary. */
import { compact, monthYear, num, span } from '../../core/format.js';
import { useRecord } from '../../state/RecordContext.jsx';

const SOURCE_NAMES = { github: 'GitHub', bitbucket: 'Bitbucket', gitlab: 'GitLab' };

function Tile({ label, value, sub }) {
  return (
    <div className="card p-5">
      <p className="text-sm font-bold text-muted">{label}</p>
      <p className="mt-1 text-3xl font-black tracking-tight text-ink tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
    </div>
  );
}

export default function SummaryTiles() {
  const { record } = useRecord();
  const s = record.summary || {};
  const sources = (s.sources || []).map((x) => SOURCE_NAMES[x] || x).join(' + ');
  return (
    <section className="grid grid-cols-2 gap-4 lg:grid-cols-5">
      <Tile label="Tenure" value={span(s.firstCommit, s.lastCommit)} sub={`${monthYear(s.firstCommit)} – ${monthYear(s.lastCommit)}`} />
      <Tile label="Commits" value={num(s.commits)} sub={sources && `${sources} · ${num(s.repos)} repo${s.repos === 1 ? '' : 's'}`} />
      {s.tickets != null && <Tile label="Tickets" value={num(s.tickets)} sub="worked on" />}
      <Tile label="Files changed" value={compact(s.filesChanged)} sub="across all commits" />
      <Tile label="Lines" value={`+${compact(s.linesAdded)}`} sub={`−${compact(s.linesRemoved)} removed`} />
    </section>
  );
}
