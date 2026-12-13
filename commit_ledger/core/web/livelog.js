/**
 * log.js – the live log panel, fed by Server-Sent Events from GET /api/logs.
 *
 * Shows the last 1,500 lines; the complete log is in the file named above
 * the panel (logs/run-….log). Auto-scrolls only when you're at the bottom,
 * so you can scroll up and read without being yanked down. Reconnects by
 * itself if the server restarts.
 */
import { $, el } from './dom.js';

const MAX_LINES = 1500;
let lastId = 0;

/** `onJobEdge` is called when a job starts (▶) or ends (■), to refresh the page. */
export function start(onJobEdge) {
  const source = new EventSource('/api/logs?since=' + lastId);
  const box = $('log');

  source.onmessage = (event) => {
    const entry = JSON.parse(event.data);
    lastId = entry.id;
    const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
    box.append(el('div', { class: entry.level },
      el('span', { class: 't', text: entry.time.slice(11) + ' ' }), entry.text));
    while (box.childElementCount > MAX_LINES) box.firstChild.remove();
    if (atBottom) box.scrollTop = box.scrollHeight;
    if (/^(▶|■)/.test(entry.text)) onJobEdge();
  };
  source.onerror = () => {
    source.close();
    setTimeout(() => start(onJobEdge), 2000);
  };
}
