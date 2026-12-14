/**
 * SettingsContext – everything the user chooses on the site, saved in this
 * browser (localStorage) and exportable as a file.
 *
 *   const s = useSettings();
 *
 *   s.palette              the default chart colours (theme/palettes.js)
 *   s.paletteFor(id)       a chart's own colours if set, else the default
 *   s.chart(id)            { title, description, hidden, palette } for one chart
 *   s.setChart(id, patch)
 *   s.details / s.setDetails(patch)      name, role, employer, dates, links…
 *   s.letter / s.setLetter(patch)        the recommendation letter: referee, what to
 *                                        emphasise, and the (edited) text
 *   s.toFile(record)       the settings as an object, ready to download
 *   s.fromFile(obj, record) → { ok, message }   apply a downloaded settings file
 *   s.reset()              back to defaults
 *
 * The settings file holds no commit data – only your choices and details.
 *
 * Per project: each export is for one client, so details (employer, role…)
 * and chart titles are kept per project (keyed by its public name) and never
 * carried from one client's record to another's. main.jsx remounts this
 * provider when another project is loaded. The colour palette is yours
 * everywhere.
 */
import { recordId } from '../features/verify/verify.js';
import { createContext, useCallback, useContext, useMemo } from 'react';
import { usePersistentState } from '../core/storage.js';
import { DEFAULT_PALETTE, PALETTES, paletteById } from '../theme/palettes.js';

export const SETTINGS_SCHEMA = 'commit-ledger-site-settings/v1';

export const DETAIL_FIELDS = ['name', 'role', 'employer', 'start', 'end', 'location', 'email', 'link', 'about'];

const Ctx = createContext(null);

export const REFEREE_FIELDS = ['kind', 'name', 'title', 'company', 'email', 'relationship'];
export const EMPTY_LETTER = {
  referee: { kind: 'client', name: '', title: '', company: '', email: '', relationship: '' },
  emphasis: '',      // what you'd like the letter to focus on (goes to the AI with the facts)
  text: '',          // the letter body, as generated and then edited
  generatedAt: null,
};

/** Only known string fields from a settings file. */
function cleanLetter(raw) {
  if (!raw || typeof raw !== 'object') return EMPTY_LETTER;
  const referee = { ...EMPTY_LETTER.referee };
  for (const k of REFEREE_FIELDS) if (typeof raw.referee?.[k] === 'string') referee[k] = raw.referee[k];
  return {
    referee,
    emphasis: typeof raw.emphasis === 'string' ? raw.emphasis : '',
    text: typeof raw.text === 'string' ? raw.text : '',
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : null,
  };
}

/** The storage scope of a loaded record: its project's public name. */
export const settingsScope = (record) => (record ? `project:${record.project?.name || 'unnamed'}` : 'none');

export function SettingsProvider({ scope = 'none', children }) {
  const [paletteId, setPaletteId] = usePersistentState('palette', DEFAULT_PALETTE);
  const [charts, setCharts] = usePersistentState(`${scope}:charts`, {});
  const [details, setDetailsState] = usePersistentState(`${scope}:details`, {});
  const [letter, setLetterState] = usePersistentState(`${scope}:letter`, EMPTY_LETTER);

  const chart = useCallback((id) => charts[id] || {}, [charts]);
  const setChart = useCallback((id, patch) => setCharts((c) => ({ ...c, [id]: { ...c[id], ...patch } })), [setCharts]);
  const paletteFor = useCallback((id) => paletteById((charts[id] && charts[id].palette) || paletteId), [charts, paletteId]);
  const setDetails = useCallback((patch) => setDetailsState((d) => ({ ...d, ...patch })), [setDetailsState]);
  const setLetter = useCallback((patch) => setLetterState((l) => ({ ...EMPTY_LETTER, ...l, ...patch,
    referee: { ...EMPTY_LETTER.referee, ...l.referee, ...(patch.referee || {}) } })), [setLetterState]);

  const toFile = useCallback((record) => ({
    schema: SETTINGS_SCHEMA,
    savedAt: new Date().toISOString(),
    forRecord: record ? recordId(record) : null,   // which export these were made for (its seal roots)
    forProject: record?.project?.name || null,
    palette: paletteId,
    details,
    charts,
    letter,
  }), [paletteId, details, charts, letter]);

  const fromFile = useCallback((obj, record) => {
    if (!obj || obj.schema !== SETTINGS_SCHEMA) return { ok: false, message: 'This is not a commitLedger settings file.' };
    if (obj.palette && PALETTES.some((p) => p.id === obj.palette)) setPaletteId(obj.palette);
    const d = {};
    for (const k of DETAIL_FIELDS) if (typeof obj.details?.[k] === 'string') d[k] = obj.details[k];
    setDetailsState(d);
    setCharts(obj.charts && typeof obj.charts === 'object' ? obj.charts : {});
    setLetterState(cleanLetter(obj.letter));
    const other = obj.forRecord && record && obj.forRecord !== recordId(record);
    return { ok: true, message: other ? 'Settings loaded. They were saved for a different public.json; check your details still fit.' : 'Settings loaded.' };
  }, [setPaletteId, setDetailsState, setCharts, setLetterState]);

  const reset = useCallback(() => {
    setPaletteId(DEFAULT_PALETTE);
    setCharts({});
    setDetailsState({});
    setLetterState(EMPTY_LETTER);
  }, [setPaletteId, setCharts, setDetailsState, setLetterState]);

  const value = useMemo(() => ({
    palette: paletteById(paletteId), paletteId, setPaletteId, paletteFor,
    chart, setChart, details, setDetails, letter, setLetter, toFile, fromFile, reset,
  }), [paletteId, setPaletteId, paletteFor, chart, setChart, details, setDetails, letter, setLetter, toFile, fromFile, reset]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSettings = () => useContext(Ctx);
