/**
 * localAi.js – Chrome's built-in, on-device language model (the Prompt API,
 * `LanguageModel`, Chrome 148+ on desktop). The model runs on this computer:
 * the prompt and the letter never leave it, and this site's security policy
 * (connect-src 'self') stays as it is – Chrome downloads the model itself.
 *
 *   aiStatus()  → 'unsupported' | 'unavailable' | 'downloadable' | 'downloading' | 'available'
 *   draftWithAi({ system, user, onText, onProgress, signal }) → full text
 *
 * The first create() downloads the model (Chrome reports around 4 GB, shared by
 * every site that uses it) and needs a click, so it's only called from the
 * "I agree and continue" / "Draft with AI" buttons.
 */
const OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

export async function aiStatus() {
  if (typeof globalThis.LanguageModel === 'undefined') return 'unsupported';
  try {
    return await globalThis.LanguageModel.availability(OPTIONS);
  } catch {
    return 'unavailable';
  }
}

export async function draftWithAi({ system, user, onText, onProgress, signal }) {
  const session = await globalThis.LanguageModel.create({
    ...OPTIONS,
    initialPrompts: [{ role: 'system', content: system }],
    monitor(m) {
      m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
    },
  });
  try {
    let text = '';
    const stream = session.promptStreaming(user, { signal });
    for await (const chunk of stream) {
      // Older Chrome versions sent the whole text so far; newer ones send only what's new.
      text = chunk.startsWith(text) ? chunk : text + chunk;
      onText?.(text);
    }
    return text.trim();
  } finally {
    session.destroy();
  }
}
