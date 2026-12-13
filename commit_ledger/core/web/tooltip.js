/**
 * tooltip.js – the small dark hover label (element #tooltip in the page).
 */
import { $ } from './dom.js';

export function showTip(event, text) {
  const t = $('tooltip');
  t.textContent = text;
  t.style.left = event.clientX + 12 + 'px';
  t.style.top = event.clientY + 14 + 'px';
  t.style.opacity = 1;
}

export function hideTip() {
  $('tooltip').style.opacity = 0;
}
