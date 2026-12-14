/**
 * prompt.js – what the on-device AI is told when it drafts a recommendation
 * letter, and a plain template for when there's no AI.
 *
 *   letterFacts(record, details, letter) → [{ label, text }]   shown to the user
 *                                         ("What the AI will read") and sent as is
 *   letterPrompt(facts, letter)          → { system, user }
 *   templateLetter(record, details, letter) → string            no-AI starting point
 *   placeholders(text)                   → ['[an example …]', …] still to fill in
 *   REFEREE_KINDS                        the "who is writing it" choice
 *
 * Only public material goes in: what's in public.json (numbers, approved
 * phrases, your notes and highlights) plus what you typed on this page. No
 * commit hashes, nothing you hid in the local tool – it was never exported.
 *
 * The letter is written in the referee's voice, so it's a DRAFT for them. The
 * model is told to use only these facts and to leave [square-bracket
 * placeholders] for anything only the referee can say; the editor flags any
 * left before you export.
 */
import { monthLabel } from '../profile/details.js';

export const REFEREE_KINDS = [
  { id: 'client', label: 'A manager at the client I worked for',
    hint: 'You worked on their product, placed by your employer or as a contractor.' },
  { id: 'employer', label: 'My own employer (agency or consultancy)',
    hint: 'They placed you with a client and can speak to your work there.' },
  { id: 'colleague', label: 'A colleague or tech lead',
    hint: 'Someone who worked alongside you on this project.' },
];

const num = (n) => (n == null ? '' : Number(n).toLocaleString('en-GB'));
const yearsMonths = (from, to) => {
  if (!from || !to) return '';
  const a = new Date(from);
  const b = new Date(to);
  const months = Math.max(1, (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() + 1);
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y && `${y} year${y === 1 ? '' : 's'}`, m && `${m} month${m === 1 ? '' : 's'}`].filter(Boolean).join(' ');
};

function relationshipLine(letter, details) {
  const r = letter.referee;
  const company = r.company || '[company]';
  const employer = details.employer;
  switch (r.kind) {
    case 'employer':
      return `The referee works at the candidate's own employer, ${company}, which placed the candidate with a client for this project.`;
    case 'colleague':
      return `The referee is a colleague of the candidate at ${company} and worked alongside them on this project.`;
    default:
      return `The referee is at ${company}, the client where the candidate worked on this project`
        + (employer ? `; the candidate was employed by ${employer}.` : '.');
  }
}

/** Every fact the model gets, in order. Empty ones are left out. */
export function letterFacts(record, details, letter) {
  const s = record.summary || {};
  const r = letter.referee;
  const facts = [];
  const add = (label, text) => { if (text && String(text).trim()) facts.push({ label, text: String(text).trim() }); };

  add('Candidate', [details.name, details.role].filter(Boolean).join(', '));
  add('Candidate’s employer', details.employer);
  add('Period', [monthLabel(details.start), monthLabel(details.end)].filter(Boolean).join(' – '));
  add('Referee', [r.name, r.title, r.company].filter(Boolean).join(', '));
  add('Relationship', [relationshipLine(letter, details), r.relationship].filter(Boolean).join(' '));
  add('Project', [record.project?.name, record.project?.description].filter(Boolean).join(': '));
  add('Work record', `${num(s.commits)} commits over ${yearsMonths(s.firstCommit, s.lastCommit)}`
    + (s.tickets ? `, ${num(s.tickets)} tickets` : '')
    + (s.repos ? ` in ${num(s.repos)} repositor${s.repos === 1 ? 'y' : 'ies'}` : '')
    + '. The record is sealed and timestamped, so these numbers can be checked.');
  const featured = (record.cloud || []).filter((c) => c.featured).map((c) => c.text);
  const top = (record.cloud || []).filter((c) => !c.featured && c.kind === 'phrase').slice(0, 8).map((c) => c.text);
  add('Highlighted topics', featured.join(', '));
  add('Frequent topics', top.join(', '));
  for (const h of record.highlights || []) {
    add('Highlight', `${h.title}${h.from ? ` (${[h.from, h.to].filter(Boolean).join(' – ')})` : ''}${h.description ? `: ${h.description}` : ''}`);
  }
  for (const t of record.timeline || []) if (t.note && t.note.trim()) add(`Note for ${t.label}`, t.note);
  add('About the candidate (their words)', details.about);
  add('What the candidate would like emphasised', letter.emphasis);
  return facts;
}

export function letterPrompt(facts, letter) {
  const r = letter.referee;
  const system = [
    'You draft recommendation letters for software engineers.',
    `Write in the first person as the referee${r.name ? `, ${r.name}` : ''}, about the candidate.`,
    'Use ONLY the facts you are given. Never invent numbers, dates, names, employers, technologies, products or achievements.',
    'Where a good letter needs something that is not in the facts (a specific example, a quality the referee observed, how long they worked together),',
    'write a short placeholder in square brackets for the referee to fill in, for example [an example of how they handled a production issue].',
    'Use at most four placeholders.',
    'Plain text only: no markdown, no headings, no bullet points.',
    'Start with "To whom it may concern," and end with one closing sentence of recommendation.',
    'Do not add a sign-off, a signature, the referee\'s name or the date: they are added separately.',
    'Do not mention AI, hashes, seals or timestamps. 250 to 380 words.',
  ].join(' ');
  const user = `Facts:\n${facts.map((f) => `- ${f.label}: ${f.text}`).join('\n')}\n\nWrite the letter body now.`;
  return { system, user };
}

/** A starting point with placeholders, for browsers without on-device AI. */
export function templateLetter(record, details, letter) {
  const r = letter.referee;
  // Without a name, use placeholders that never end up inside other placeholders.
  const name = details.name || '[candidate’s name]';
  const first = details.name ? details.name.split(' ')[0] : '[candidate’s first name]';
  const them = details.name ? first : 'them';
  const their = details.name ? `${first}'s` : 'their';
  const project = record.project?.name || '[project]';
  const s = record.summary || {};
  const period = [monthLabel(details.start), monthLabel(details.end)].filter(Boolean).join(' to ') || '[period]';
  const where = r.kind === 'employer'
    ? `while we placed ${first} with our client to work on ${project}`
    : r.kind === 'colleague' ? `when we worked together on ${project}` : `while ${first} worked with us on ${project}`;
  return [
    'To whom it may concern,',
    '',
    `I am writing to recommend ${name}${details.role ? `, ${details.role},` : ''} whom I know as [how you know them] ${where}, from ${period}.`,
    '',
    `Over that time ${first} made ${num(s.commits)} commits${s.tickets ? ` across ${num(s.tickets)} tickets` : ''}. [What they worked on and why it mattered to the team.]`,
    '',
    `[An example of ${their} work that stood out to you.]`,
    '',
    `[A quality you saw in ${them}: ownership, communication, care for quality…]`,
    '',
    `I recommend ${first} without hesitation and am happy to answer any questions.`,
  ].join('\n');
}

/** Innermost [brackets] only: in "[An example of [name]'s work]" that's [name]; fill it and the outer one is found next. */
export const placeholders = (text) => (String(text || '').match(/\[[^[\]\n]{1,200}\]/g) || []);
