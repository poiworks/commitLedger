/**
 * WordCloud.jsx – the phrases and file-name words the person approved in the
 * local tool (public.json's "cloud"). Size = commits, darker = used more
 * recently, gold underline = featured ★. Phrases in Lato, file-name words in
 * a monospace font, as on the review page.
 *
 * Drawn as SVG (so it prints sharply in the PDF). Layout: cloudLayout.js.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { monthYear, num } from '../../core/format.js';
import { useRecord } from '../../state/RecordContext.jsx';
import { useSettings } from '../../state/SettingsContext.jsx';
import ChartCard from './ChartCard.jsx';
import { layoutCloud } from './cloudLayout.js';
import { mixHex } from './data.js';
import Segmented from './Segmented.jsx';

const HEIGHT = 380;
const FEATURED = '#d4a72c';
const FONT = {
  phrase: (s) => `700 ${s}px Lato, ui-sans-serif, system-ui, sans-serif`,
  word: (s) => `500 ${s}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`,
};

let canvas;
function measure(text, size, kind) {
  canvas = canvas || document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = FONT[kind](size);
  return ctx.measureText(text).width;
}

/** Width of the box, kept up to date, plus a "fonts ready" flag (measuring before Lato loads gives wrong widths). */
function useBox() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    document.fonts.ready.then(() => setFontsReady(true));
    return () => ro.disconnect();
  }, []);
  return [ref, width, fontsReady];
}

export default function WordCloud() {
  const { record } = useRecord();
  const palette = useSettings().paletteFor('cloud');
  const [show, setShow] = useState('all');
  const [tip, setTip] = useState(null);
  const [ref, width, fontsReady] = useBox();

  const items = useMemo(() => (record.cloud || []).filter((i) => show === 'all' || i.kind === show), [record, show]);
  const placed = useMemo(
    () => (fontsReady ? layoutCloud(items, { width, height: HEIGHT, measure }) : []),
    [items, width, fontsReady],
  );
  const t0 = Date.parse(record.summary?.firstCommit), t1 = Date.parse(record.summary?.lastCommit);
  const colour = (item) => {
    const r = t1 > t0 && item.last ? (Date.parse(item.last) - t0) / (t1 - t0) : 1;
    return mixHex(palette.soft, palette.accent, 0.45 + 0.55 * r);
  };

  return (
    <ChartCard
      id="cloud"
      defaultTitle="What I worked on"
      defaultDescription="Phrases from my commit messages and words from the files I changed. Bigger means more commits."
      toolbar={<Segmented label="Show" value={show} onChange={setShow}
        options={[{ value: 'all', label: 'All' }, { value: 'phrase', label: 'Phrases' }, { value: 'word', label: 'File words' }]} />}
      footer={<p className="text-xs text-muted">Size = commits · darker = used more recently · <span className="font-bold" style={{ color: FEATURED }}>gold underline</span> = featured</p>}
    >
      <div ref={ref} className="relative rounded-lg bg-subtle" style={{ height: HEIGHT }}>
        {placed.length === 0 && items.length === 0 && <p className="p-6 text-sm text-muted">Nothing to show.</p>}
        <svg width={width} height={HEIGHT} role="img" aria-label="Word cloud">
          {placed.map((p) => (
            <g key={`${p.kind}:${p.text}`}
              onMouseMove={(e) => setTip({ p, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY })}
              onMouseLeave={() => setTip(null)} style={{ cursor: 'default' }}>
              <text x={p.x + 4} y={p.y + p.size} fontSize={p.size} fill={colour(p)}
                fontFamily={p.kind === 'phrase' ? 'Lato, ui-sans-serif, system-ui, sans-serif' : 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}
                fontWeight={p.kind === 'phrase' ? 700 : 500}>{p.text}</text>
              {p.featured && <rect x={p.x + 4} y={p.y + p.size + 3} width={p.w - 8} height={Math.max(2, p.size / 12)} rx={1} fill={FEATURED} />}
            </g>
          ))}
        </svg>
        {tip && (
          <div className="pointer-events-none absolute z-10 rounded-lg bg-ink px-3 py-2 text-xs text-white shadow-lg"
            style={{ left: Math.min(tip.x + 12, width - 240), top: tip.y + 14, maxWidth: 240 }}>
            <b>{tip.p.featured ? '★ ' : ''}{tip.p.text}</b><br />
            {tip.p.kind === 'phrase' ? 'Phrase from commit messages' : 'Word from file names'}<br />
            {num(tip.p.commits)} commits · {monthYear(tip.p.first)} – {monthYear(tip.p.last)}
          </div>
        )}
      </div>
      {items.length > placed.length && fontsReady && (
        <p className="mt-2 text-xs text-muted">{items.length - placed.length} smaller items didn’t fit at this width.</p>
      )}
    </ChartCard>
  );
}
