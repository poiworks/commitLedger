/**
 * dom.js – the three DOM helpers every module uses.
 *
 * Safety: all text goes in with textContent, never innerHTML, so a commit
 * message that contains HTML can't run as code on this page.
 */

/** Element by id. */
export const $ = (id) => document.getElementById(id);

/**
 * Create an element.
 *   el('button', { class: 'primary', text: 'Save', onclick: fn }, ...children)
 * Props: class, text, style (CSS text), on<event> (listener), anything else
 * becomes an attribute (true → present, false/null → left out).
 * Children: nodes or strings; null, undefined and false are skipped (so
 * `cond && el(...)` works); nested arrays are flattened.
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'style') node.style.cssText = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Replace a node's children, skipping null/false entries (handy for "maybe" pieces). */
export const put = (node, ...children) => node.replaceChildren(...children.flat(Infinity).filter(Boolean));
