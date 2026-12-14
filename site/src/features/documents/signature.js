/**
 * signature.js – a real, empty digital-signature field in a PDF (pdf-lib).
 *
 *   addSignatureField(pdfDoc, page, { x, y, width, height }, { name, tooltip })
 *
 * x / y are PDF points from the bottom-left of the page. The field is an
 * AcroForm /Sig widget: Adobe Acrobat Reader (free) shows "Click to sign",
 * and signing tools (Acrobat, DocuSign, a company's own) put the referee's
 * certificate-based signature exactly there. Signing locks the document:
 * any later change shows the signature as invalid.
 *
 * Also draws a light box and a label, so the spot is visible in readers that
 * don't show form fields (and on paper).
 */
import { PDFName, PDFNumber, PDFString, rgb } from 'pdf-lib';

export function addSignatureField(pdfDoc, page, rect, { name, tooltip, label = 'Sign here' }) {
  const { x, y, width, height } = rect;
  page.drawRectangle({ x, y, width, height, borderColor: rgb(0.58, 0.67, 0.84), borderWidth: 0.8, color: rgb(0.95, 0.97, 1) });
  page.drawText(label, { x: x + 6, y: y + height - 11, size: 7.5, color: rgb(0.42, 0.48, 0.58) });

  const form = pdfDoc.getForm();                       // creates the AcroForm if there's none
  const widget = pdfDoc.context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    T: PDFString.of(name),
    TU: PDFString.of(tooltip || label),
    Rect: [x, y, x + width, y + height],
    F: 4,                                              // print
    P: page.ref,
  });
  const ref = pdfDoc.context.register(widget);
  page.node.addAnnot(ref);
  form.acroForm.addField(ref);
  form.acroForm.dict.set(PDFName.of('SigFlags'), PDFNumber.of(1));   // "this document has signature fields"
  return ref;
}
