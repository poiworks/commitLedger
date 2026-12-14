/**
 * readFiles.js – turn dropped / chosen files into a record.
 *
 *   readFiles(fileList) → { record, recordBytes, otsFiles: [{name, bytes}], names: {json, ots: [name]}, pdfs: [...], problems: [string] }
 *   filesFromDrop(dataTransfer) → File[]   (folders included, read recursively)
 *
 * The local tool exports one folder per project:
 *
 *   export/<project>/public.json
 *   export/<project>/seals/repo-1-batch-1.ots, repo-1-batch-2.ots, …
 *
 * Drop the folder itself, or public.json and the .ots files together. File
 * names don't matter: we tell them apart by content, and verify.js matches
 * each proof to its seal batch by the root inside it. Older exports
 * (public.json + root.ots) still work.
 *
 * Or drop a PDF the site made (the work record or the letter, signed or not):
 * public.json and the proofs are attached inside it (documents/evidence.js),
 * so they're taken out and checked the same way. pdf-lib is loaded only then.
 *
 * Files are read in memory with the browser's File API. Nothing is uploaded.
 */
export const SUPPORTED = /^commit-ledger-public\/v[346]$/;

/** Check the parts of public.json the site relies on. Returns a list of problems (empty = fine). */
export function checkRecord(record) {
  const problems = [];
  if (!record || typeof record !== 'object') return ['This JSON file is empty or not an object.'];
  if (!String(record.schema || '').startsWith('commit-ledger-public/')) {
    return ['This JSON file is not a commitLedger public.json (no "schema": "commit-ledger-public/…").'];
  }
  if (!SUPPORTED.test(record.schema)) problems.push(`This file is ${record.schema}; the site was built for v6. Some parts may be missing.`);
  if (!Array.isArray(record.commits)) problems.push('The file has no commits list.');
  if (!record.summary) problems.push('The file has no summary.');
  if (!Array.isArray(record.timeline)) problems.push('The file has no timeline. Export it again with the latest local tool.');
  return problems;
}

const isPdf = (bytes) => bytes.length > 5 && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
const isOts = (bytes) => bytes.length > 31 && new TextDecoder().decode(bytes.subarray(1, 15)) === 'OpenTimestamps';

/** Everything that was dropped, with folders opened (Chrome, Edge, Firefox and Safari all support this). */
export async function filesFromDrop(dataTransfer) {
  const entries = Array.from(dataTransfer.items || [])
    .map((item) => (item.webkitGetAsEntry ? item.webkitGetAsEntry() : null))
    .filter(Boolean);
  if (!entries.length) return Array.from(dataTransfer.files || []);

  const files = [];
  const walk = async (entry, depth) => {
    if (entry.isFile) {
      files.push(await new Promise((resolve, reject) => entry.file(resolve, reject)));
    } else if (entry.isDirectory && depth < 3) {          // export/<project>/seals/ is two levels down
      const reader = entry.createReader();
      for (;;) {                                           // readEntries returns at most 100 at a time
        const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        for (const child of batch) await walk(child, depth + 1);
      }
    }
  };
  for (const entry of entries) await walk(entry, 0);
  return files;
}

/** Only these are read; anything else in a dropped folder (a .DS_Store, notes) is skipped quietly. */
const wanted = (name) => /\.(json|ots|pdf)$/i.test(name);

export async function readFiles(fileList) {
  const out = { record: null, recordBytes: null, otsFiles: [], names: { ots: [] }, pdfs: [], view: null, problems: [] };
  const all = Array.from(fileList);
  const picked = all.some((f) => wanted(f.name)) ? all.filter((f) => wanted(f.name)) : all;
  const files = [];
  for (const file of picked) files.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });

  // A commitLedger PDF: take out what's attached, then read it like dropped files.
  for (const file of [...files]) {
    if (!isPdf(file.bytes)) continue;
    files.splice(files.indexOf(file), 1);
    try {
      const { readEvidence } = await import('../documents/evidence.js');
      const ev = await readEvidence(file.bytes);
      if (!ev.files.some((f) => /\.json$/i.test(f.name))) {
        out.problems.push(`${file.name}: this PDF has no commitLedger record attached. Only PDFs made by this site carry one.`);
        continue;
      }
      out.pdfs.push({ name: file.name, title: ev.title, roots: ev.roots, signatures: ev.signatures, attached: ev.files.map((f) => f.name) });
      files.push(...ev.files);
    } catch (e) {
      out.problems.push(`${file.name}: couldn’t read this PDF (${e.message}).`);
    }
  }

  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  for (const { name, bytes } of files) {
    const file = { name };
    // The letter and the record carry the same attachments: identical copies are fine.
    if (isOts(bytes) && out.otsFiles.some((f) => same(f.bytes, bytes))) continue;
    if (out.recordBytes && same(out.recordBytes, bytes)) continue;
    if (isOts(bytes)) {
      out.otsFiles.push({ name: file.name, bytes });
      out.names.ots.push(file.name);
      continue;
    }
    try {
      const record = JSON.parse(new TextDecoder().decode(bytes));
      // The candidate's view settings, attached to PDFs made here (evidence.js)
      if (String(record?.schema || '').startsWith('commit-ledger-site-settings/')) {
        if (out.pdfs.length) out.view = record;
        else out.problems.push(`${file.name}: this is a settings file. Load it from Settings once a record is open.`);
        continue;
      }
      const problems = checkRecord(record);
      if (problems.length && !record.schema?.startsWith?.('commit-ledger-public/')) {
        out.problems.push(`${file.name}: ${problems[0]}`);
        continue;
      }
      if (out.record) {
        out.problems.push(`${file.name}: only one public.json at a time. Open one project’s folder.`);
        continue;
      }
      out.record = record;
      out.recordBytes = bytes;
      out.names.json = out.pdfs.length ? `${file.name} (inside ${out.pdfs.map((p) => p.name).join(', ')})` : file.name;
      out.problems.push(...problems);
    } catch {
      out.problems.push(`${file.name}: not a public.json or a .ots file.`);
    }
  }
  return out;
}

/** The demo record shipped with the site (public/demo/). Same-origin fetch only. */
export async function readDemo() {
  const base = import.meta.env.BASE_URL;
  const json = await fetch(`${base}demo/public.json`);
  if (!json.ok) throw new Error('Could not load the demo record.');
  const recordBytes = new Uint8Array(await json.arrayBuffer());
  const record = JSON.parse(new TextDecoder().decode(recordBytes));
  const files = (record.seal?.batches || []).map((b) => b.timestamp?.file).filter(Boolean);
  const otsFiles = (await Promise.all(files.map(async (file) => {
    const res = await fetch(`${base}demo/${file}`);
    return res.ok ? { name: file.split('/').pop(), bytes: new Uint8Array(await res.arrayBuffer()) } : null;
  }))).filter(Boolean);
  return {
    record,
    recordBytes,
    pdfs: [],
    otsFiles,
    names: { json: 'demo public.json', ots: otsFiles.map((f) => f.name) },
    problems: [],
  };
}
