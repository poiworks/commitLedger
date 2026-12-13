/**
 * features/terms/rules.js – which phrases and words are public, and what goes
 * in the cloud. These mirror rules.py (same folder) exactly, so the page shows
 * what will really be published. The server applies rules.py again when it
 * builds public.json – the page can't loosen them.
 *
 *   public  = (≥ minCommits commits OR featured ★) AND not hidden AND no block term
 *   cloud   = public phrases + public words, by commits, top maxCloud + every featured one
 *
 * Phrases and words are independent: hiding a word never hides a phrase.
 */
import { lc } from '../../core/web/format.js';
import { st, toggleIn } from '../../core/web/review-store.js';

// kind → the review.json lists it uses
const LISTS = {
  phrase: { hidden: 'hiddenPhrases', featured: 'featuredPhrases', items: () => st.A.phrases },
  word: { hidden: 'hiddenWords', featured: 'featuredWords', items: () => st.A.words },
};
const list = (name) => (st.R[name] ||= []);

const blockTerms = () => (st.R.blockTerms || []).map((t) => lc(t).trim()).filter(Boolean);

/** Contains a block term (client name, codename…)? Also used by the overview. */
export const isBlocked = (text) => blockTerms().some((t) => lc(text).includes(t));

export const isHidden = (kind, text) => list(LISTS[kind].hidden).includes(text);
export const isFeatured = (kind, text) => list(LISTS[kind].featured).includes(text);

export const isPublic = (kind, item) =>
  (item.commits >= st.R.minCommits || isFeatured(kind, item.text)) && !isHidden(kind, item.text) && !isBlocked(item.text);

/** Public items of one kind, in analysis order (most commits first). */
export const publicItems = (kind) => LISTS[kind].items().filter((i) => isPublic(kind, i));

/** Sets of public texts – the timeline's memory hints are limited to these. */
export const publicSets = () => ({
  phrases: new Set(publicItems('phrase').map((p) => p.text)),
  words: new Set(publicItems('word').map((w) => w.text)),
});

/** The cloud, exactly as rules.py builds it: [{...item, kind, featured}] */
export function cloudItems() {
  const all = [
    ...publicItems('phrase').map((p) => ({ ...p, kind: 'phrase', featured: isFeatured('phrase', p.text) })),
    ...publicItems('word').map((w) => ({ ...w, kind: 'word', featured: isFeatured('word', w.text) })),
  ].sort((a, b) => b.commits - a.commits || b.count - a.count || (a.text < b.text ? -1 : 1));
  const max = st.R.maxCloud;
  return all.slice(0, max).concat(all.slice(max).filter((x) => x.featured));
}

/** Why an item isn't public ('' if it is). */
export function reasonNotPublic(kind, item) {
  if (isPublic(kind, item)) return '';
  if (isBlocked(item.text)) return 'blocked';
  if (isHidden(kind, item.text)) return 'hidden';
  return `< ${st.R.minCommits} commits (★ to publish anyway)`;
}

/** Feature / un-feature. Featuring un-hides. */
export function toggleFeatured(kind, text) {
  const { hidden, featured } = LISTS[kind];
  toggleIn(list(featured), text);
  if (isFeatured(kind, text)) st.R[hidden] = list(hidden).filter((x) => x !== text);
}

/** Hide / un-hide. Hiding un-features. */
export function toggleHidden(kind, text) {
  const { hidden, featured } = LISTS[kind];
  toggleIn(list(hidden), text);
  if (isHidden(kind, text)) st.R[featured] = list(featured).filter((x) => x !== text);
}
