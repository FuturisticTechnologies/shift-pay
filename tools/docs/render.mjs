/**
 * Wraps a guide in a minimal HTML page with the version in the footer (SP-262). The real rendering is
 * done by pandoc in the release workflow; this page is the fallback that still carries the version.
 */
function escape(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function htmlFor(markdown, version) {
  return `<!DOCTYPE html><html><body><pre>${escape(markdown)}</pre><footer>ShiftPay ${version}</footer></body></html>\n`;
}
