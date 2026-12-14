/**
 * features/timeline/ai.js – drafts a period's note with Chrome's built-in,
 * ON-DEVICE language model (Gemini Nano, through the Prompt API).
 *
 * Nothing is sent anywhere: the model runs inside Chrome on this computer,
 * and the page talks to it through the browser (`LanguageModel`), not over the
 * network. It needs Chrome 148+ on a desktop that meets Google's hardware
 * requirements. The first click on an AI button will make Chrome download its
 * model, which is a few GB (once; Chrome keeps it for every site).
 * In any other browser the AI buttons simply don't appear.
 *
 *   status()                     → 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'missing'
 *   buildInput(period, commits)  → the text the model reads (ticket ids and block terms removed)
 *   draft(input, note, onProgress) → the model's draft (a string)
 *
 * The draft is only a suggestion: you choose "Use this", and the leak check
 * still scans the note before anything is published.
 */
import { ps, st } from '../../core/web/review-store.js';

// Same options for availability() and create(), as the API requires.
const OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

const SYSTEM = [
  'You help a software engineer describe their own work for a public portfolio that recruiters read.',
  'You get the commit messages of one period, grouped by task.',
  'Write 2 to 4 sentences, under 70 words, first person, past tense, plain English.',
  'Describe the features, improvements and fixes as outcomes. Do not list individual commits.',
  'Never mention ticket numbers, repository names, file names, people or company names.',
  'Only use what the commits say. Do not invent numbers or results.',
  'Reply with the text only: no heading, no bullet points, no quotes.',
].join(' ');

const INPUT_BUDGET = 6000;     // characters of commit text per period (the model's context is small)
const SUBJECTS_PER_TASK = 4;

/** Is the on-device model usable here? Never throws. */
export async function status() {
  if (!('LanguageModel' in self)) return 'missing';
  try {
    return await self.LanguageModel.availability(OPTIONS);
  } catch {
    return 'unavailable';
  }
}

// ─── Input ──────────────────────────────────────────────────────────────

function ticketRegexes() {
  return (st.A.ticketPatterns || []).flatMap((p) => {
    try { return [new RegExp(p, 'g')]; } catch { return []; }   // a Python-only pattern: skip it
  });
}

/** One commit subject, cleaned: no ticket ids, no block terms, no "Merge…" noise. */
function cleanSubject(message, regexes, blocks) {
  let s = String(message || '').split('\n')[0];
  for (const re of regexes) s = s.replace(re, ' ');
  for (const b of blocks) s = s.replace(new RegExp(b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
  return s.replace(/^[\s:/\-–—[\]()#]+/, '').replace(/\s+/g, ' ').trim();
}

/**
 * The text the model reads. Commits are grouped by ticket (one line per
 * task, biggest task first) so the model sees the work, not 200 one-liners.
 * Commits without a ticket are one task each. Stops at INPUT_BUDGET characters.
 */
export function buildInput(period, commits) {
  const regexes = ticketRegexes();
  const blocks = (ps().blockTerms || []).map((t) => t.trim()).filter(Boolean);
  const tasks = new Map();
  commits.forEach((c, i) => {
    const key = c.tickets[0] || `#${i}`;
    if (!tasks.has(key)) tasks.set(key, []);
    const subject = cleanSubject(c.message, regexes, blocks);
    const list = tasks.get(key);
    if (subject && !list.some((x) => x.toLowerCase() === subject.toLowerCase())) list.push(subject);
  });
  const lines = [...tasks.values()].filter((l) => l.length)
    .sort((a, b) => b.length - a.length)
    .map((l) => '- ' + l.slice(0, SUBJECTS_PER_TASK).join('; '));

  let text = `Period: ${period.label}. ${commits.length} commits.\nWork, one line per task:\n`;
  for (const line of lines) {
    if (text.length + line.length > INPUT_BUDGET) break;
    text += line + '\n';
  }
  return text;
}

// ─── Model ──────────────────────────────────────────────────────────────

let base = null;   // one session with the instructions; each draft uses a fresh clone of it

async function session(onProgress) {
  if (base) return base;
  base = await self.LanguageModel.create({
    ...OPTIONS,
    initialPrompts: [{ role: 'system', content: SYSTEM }],
    monitor(m) {
      m.addEventListener('downloadprogress', (e) => onProgress && onProgress(e.loaded));
    },
  });
  return base;
}

/**
 * Draft (or, when `note` has text, improve) a period's note.
 * The first call must come from a click: Chrome only creates the model
 * session after a user action.
 */
export async function draft(input, note, onProgress) {
  let b;
  try {
    b = await session(onProgress);
  } catch (e) {
    base = null;
    throw e;
  }
  const s = await b.clone();    // fresh conversation each time: periods don't leak into each other
  try {
    const ask = note.trim()
      ? `${input}\nMy rough note for this period – keep its meaning and facts, make it clearer and better written:\n${note.trim()}`
      : `${input}\nWrite the summary of this period.`;
    return (await s.prompt(ask)).trim().replace(/^["“]|["”]$/g, '');
  } finally {
    s.destroy();
  }
}

/** Anything in a draft the leak check would refuse? (ticket ids, block terms) */
export function draftProblems(text) {
  const found = [];
  for (const re of ticketRegexes()) for (const m of text.matchAll(re)) found.push(m[0]);
  const low = text.toLowerCase();
  for (const b of ps().blockTerms || []) if (b.trim() && low.includes(b.trim().toLowerCase())) found.push(b.trim());
  return found;
}
