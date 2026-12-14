/**
 * RecordContext – the loaded record (one project's public.json + its .ots
 * proofs) and its verification, shared by every component.
 *
 *   const { record, verification, status, load, loadDemo, clear } = useRecord();
 *
 * status: 'empty' → 'loading' → 'ready'   (problems: messages to show)
 * The record lives in memory only: reloading the page forgets it.
 */
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { readDemo, readFiles } from '../features/upload/readFiles.js';
import { verifyRecord } from '../features/verify/verify.js';

const Ctx = createContext(null);
const EMPTY = { status: 'empty', record: null, otsFiles: [], names: { ots: [] }, verification: null, problems: [] };

export function RecordProvider({ children }) {
  const [state, setState] = useState(EMPTY);

  const accept = useCallback(async (result, previous) => {
    // A second drop with only .ots files completes the first; a new public.json starts over.
    const record = result.record || previous.record;
    const fresh = Boolean(result.record);
    const kept = fresh ? [] : previous.otsFiles || [];
    const seen = new Set(kept.map((f) => `${f.name}:${f.bytes.length}`));
    const otsFiles = [...kept, ...result.otsFiles.filter((f) => !seen.has(`${f.name}:${f.bytes.length}`))];
    const names = { json: result.names.json || previous.names?.json, ots: otsFiles.map((f) => f.name) };
    if (!record) {
      setState({ ...previous, status: previous.record ? 'ready' : 'empty',
        problems: result.problems.length ? result.problems : ['Drop a project’s export folder, or its public.json and .ots files.'] });
      return;
    }
    const verification = await verifyRecord(record, otsFiles);
    setState({ status: 'ready', record, otsFiles, names, verification, problems: result.problems });
  }, []);

  const load = useCallback(async (files) => {
    const previous = state;
    setState((s) => ({ ...s, status: 'loading', problems: [] }));
    await accept(await readFiles(files), previous);
  }, [accept, state]);

  const loadDemo = useCallback(async () => {
    setState((s) => ({ ...s, status: 'loading', problems: [] }));
    try {
      await accept(await readDemo(), EMPTY);
    } catch (e) {
      setState((s) => ({ ...s, status: 'empty', problems: [e.message] }));
    }
  }, [accept]);

  const clear = useCallback(() => setState(EMPTY), []);

  const value = useMemo(() => ({ ...state, load, loadDemo, clear }), [state, load, loadDemo, clear]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useRecord = () => useContext(Ctx);
