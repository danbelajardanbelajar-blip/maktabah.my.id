// Toolbar of the print-ready pages (book PDF and NU khutbah PDF): "Simpan sebagai PDF" and "Tutup".
// Browsers print and close themselves. The Maktabah Turats Android app (WebView) cannot do either on its own:
// from version 1.1.5 it offers window.AndroidPrint (print through Android's print service, close = go back).
// An older app without it gets a short notice with the Word (DOCX) download instead.

export const PRINT_ACTIONS_CSS = `
.pa-bar{position:sticky;top:0;z-index:1000;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:10px 16px;background:#1e293b;color:#fff;font:600 14px/1.3 system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.3)}
.pa-title{min-width:0;flex:1 1 12rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pa-actions{display:flex;gap:8px}
.pa-btn{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:8px 16px;border:0;border-radius:8px;font:600 13px system-ui,sans-serif;cursor:pointer;text-decoration:none;touch-action:manipulation}
.pa-primary{background:#2563eb;color:#fff}.pa-primary:hover{background:#1d4ed8}
.pa-secondary{background:#334155;color:#e2e8f0}.pa-secondary:hover{background:#475569}
.pa-notice{margin:0;padding:10px 16px;background:#fef3c7;color:#78350f;font:14px/1.5 system-ui,sans-serif}
.pa-notice a{color:#1d4ed8;font-weight:700}
@media print{.pa-bar,.pa-notice{display:none!important}}`;

/** Toolbar markup; `title` must already be HTML-escaped. */
export function printActionsHtml(title) {
  return `<div class="pa-bar" data-print-actions>
  <div class="pa-title">📄 ${title} — Pratinjau Cetak / PDF</div>
  <div class="pa-actions">
    <button type="button" class="pa-btn pa-primary" onclick="maktabahPrint()" title="Cetak atau Simpan sebagai PDF">🖨️ Simpan sebagai PDF</button>
    <button type="button" class="pa-btn pa-secondary" onclick="maktabahClose()" title="Tutup halaman ini">Tutup</button>
  </div>
</div>
<p class="pa-notice" id="pa-notice" hidden>Aplikasi ini belum bisa mencetak atau menyimpan PDF. Perbarui <b>Maktabah Turats</b> di Play Store, atau <a id="pa-docx" href="#">unduh versi Word (DOCX)</a>.</p>`;
}

/** Script for the toolbar. With autoPrintMs the print dialog opens by itself after loading (not with ?autoprint=0). */
export function printActionsScript({ autoPrintMs = 0 } = {}) {
  return `<script>
(function () {
  var app = window.AndroidPrint;
  var webView = /; wv\\)|MaktabahApp\\//.test(navigator.userAgent);
  var match = location.pathname.match(/\\/api\\/(?:download\\/(\\d+)\\/pdf|pdf\\/(\\d+))/) || [];
  var id = match[1] || match[2] || '';
  var notice = function () {
    var box = document.getElementById('pa-notice'), docx = document.getElementById('pa-docx');
    if (docx) { if (id) docx.href = '/api/download/' + id; else docx.parentNode.removeChild(docx); }
    if (box) { box.hidden = false; box.scrollIntoView({ block: 'nearest' }); }
  };
  window.maktabahPrint = function () {
    if (app && app.print) { app.print(document.title || 'Maktabah'); return; }
    if (webView) { notice(); return; }
    window.print();
  };
  window.maktabahClose = function () {
    if (app && app.close) { app.close(); return; }
    window.close();
    // Still open (an app, or a tab the browser will not close): go back, or to the book in the reader.
    setTimeout(function () { if (history.length > 1) history.back(); else location.href = id ? '/#/read/' + id : '/'; }, 200);
  };
  ${autoPrintMs ? `window.addEventListener('load', function () {
    if (location.search.indexOf('autoprint=0') >= 0) return;
    setTimeout(function () { try { if (webView && !(app && app.print)) notice(); else window.maktabahPrint(); } catch (e) {} }, ${Number(autoPrintMs)});
  });` : ''}
})();
</script>`;
}
