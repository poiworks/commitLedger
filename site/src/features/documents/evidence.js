/**
 * evidence.js – a commitLedger PDF carries its own evidence.
 *
 *   attachEvidence(pdfDoc, { recordBytes, otsFiles, verification, view })
 *       attaches public.json and the .ots proof of every seal batch, and
 *       stores the full seal roots in the document's properties. `view` (the
 *       candidate's details, chart titles and colours) is attached as
 *       commitledger-view.json, so a reader sees the page as it was set up.
 *       It isn't part of the seal; the referee's signature covers it.
 *   readEvidence(pdfBytes) → { files: [{ name, bytes }], roots: [hex], signatures: [...] }
 *       the reverse, for the site's drop zone
 *
 * Why: the PDF alone is then enough to check. Drop it on the site and the
 * attached record is verified exactly like an export folder. And when the
 * referee signs, the signature covers the attachments too, so changing one
 * number in the attached public.json breaks the signature as well as the seal.
 *
 * Signatures: readEvidence reports what the file says about each filled
 * signature field – who (/Name), when (/M), and whether the signed byte range
 * reaches the end of the file (nothing appended after signing). It does NOT
 * check the certificate: a browser can't decide whom to trust. That's what
 * Adobe Acrobat Reader (or the company's signing tool) is for, and the site
 * says so.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString, PDFHexString, decodePDFRawStream } from 'pdf-lib';

export const ROOTS_KEY = 'CommitLedgerSealRoots';
const enc = new TextEncoder();

/** Which proofs belong to this record: the ones verify.js matched to a batch. */
function proofsFor(verification, otsFiles) {
  const used = new Set((verification?.batches || []).map((b) => b.proof?.name).filter(Boolean));
  return otsFiles.filter((f) => used.has(f.name));
}

export async function attachEvidence(pdf, { recordBytes, record, otsFiles = [], verification, view, date = new Date() }) {
  const bytes = recordBytes || enc.encode(JSON.stringify(record));
  await pdf.attach(bytes, 'public.json', {
    mimeType: 'application/json',
    description: 'The work record this document describes (commitLedger public.json)',
    creationDate: date, modificationDate: date,
  });
  for (const f of proofsFor(verification, otsFiles)) {
    await pdf.attach(f.bytes, f.name, {
      mimeType: 'application/octet-stream',
      description: 'OpenTimestamps proof for one seal batch',
      creationDate: date, modificationDate: date,
    });
  }
  if (view) {
    await pdf.attach(enc.encode(JSON.stringify(view, null, 2)), 'commitledger-view.json', {
      mimeType: 'application/json',
      description: 'How the record is shown: the candidate’s details, chart titles and colours (not part of the seal)',
      creationDate: date, modificationDate: date,
    });
  }
  const roots = (verification?.batches || []).map((b) => b.root);
  pdf.getInfoDict().set(PDFName.of(ROOTS_KEY), PDFString.of(roots.join(',')));
  pdf.setKeywords(['commitLedger', 'proof of work', ...roots.map((r) => `seal:${r}`)]);
}

// ── Reading ────────────────────────────────────────────────────────────────

const text = (obj) => (obj instanceof PDFString || obj instanceof PDFHexString ? obj.decodeText() : obj ? String(obj) : '');

function streamBytes(stream) {
  if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
  return stream.getContents ? stream.getContents() : new Uint8Array();
}

/** Walk the EmbeddedFiles name tree (flat /Names or /Kids). */
function embeddedFiles(pdf) {
  const out = [];
  const names = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);          // absent in most PDFs
  const tree = names && names.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
  const walk = (node, depth) => {
    if (!node || depth > 10) return;
    const flat = node.lookup(PDFName.of('Names'));
    if (flat instanceof PDFArray) {
      for (let i = 0; i + 1 < flat.size(); i += 2) {
        const spec = flat.lookup(i + 1);
        if (!(spec instanceof PDFDict)) continue;
        const ef = spec.lookupMaybe(PDFName.of('EF'), PDFDict);
        const stream = ef && (ef.lookup(PDFName.of('F')) || ef.lookup(PDFName.of('UF')));
        if (!stream) continue;
        const name = text(spec.lookup(PDFName.of('UF')) || spec.lookup(PDFName.of('F'))) || text(flat.lookup(i));
        out.push({ name: name.split(/[\\/]/).pop(), bytes: streamBytes(stream) });
      }
    }
    const kids = node.lookup(PDFName.of('Kids'));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i += 1) walk(kids.lookupMaybe(i, PDFDict), depth + 1);
  };
  walk(tree, 0);
  return out;
}

/** PDF date "D:20261214103000+01'00'" → ISO string (best effort). */
function pdfDate(raw) {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(raw || '');
  if (!m) return null;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00'] = m;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}`;
}

/** Every filled signature field: who, when, and whether it covers the whole file. */
function signatures(pdf, fileLength) {
  const out = [];
  const form = pdf.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  const fields = form && form.lookup(PDFName.of('Fields'));
  if (!(fields instanceof PDFArray)) return out;
  for (let i = 0; i < fields.size(); i += 1) {
    const field = fields.lookupMaybe(i, PDFDict);
    if (!field || String(field.get(PDFName.of('FT'))) !== '/Sig') continue;
    const sig = field.lookup(PDFName.of('V'));
    const entry = { field: text(field.lookup(PDFName.of('T'))), signed: sig instanceof PDFDict };
    if (sig instanceof PDFDict) {
      const range = sig.lookup(PDFName.of('ByteRange'));
      const nums = range instanceof PDFArray ? range.asArray().map((n) => Number(n.asNumber ? n.asNumber() : n)) : [];
      entry.name = text(sig.lookup(PDFName.of('Name')));
      entry.time = pdfDate(text(sig.lookup(PDFName.of('M'))));
      entry.reason = text(sig.lookup(PDFName.of('Reason')));
      entry.coversWholeFile = nums.length === 4 && nums[2] + nums[3] === fileLength;
    }
    out.push(entry);
  }
  return out;
}

export async function readEvidence(bytes) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  const info = pdf.getInfoDict();
  const roots = text(info.lookup(PDFName.of(ROOTS_KEY))).split(',').map((r) => r.trim()).filter(Boolean);
  return { files: embeddedFiles(pdf), roots, signatures: signatures(pdf, bytes.length), title: pdf.getTitle() || '' };
}
