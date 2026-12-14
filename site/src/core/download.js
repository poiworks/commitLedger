/**
 * download.js – save something the page made as a file (no upload: a local
 * blob URL the browser saves).
 *
 *   downloadBlob(bytesOrString, fileName, mimeType)
 */
export function downloadBlob(data, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
