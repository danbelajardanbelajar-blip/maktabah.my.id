import { useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import { khutbahDocument, khutbahPrintHtml, type KhutbahDraft } from '../lib/khutbah';

const button = 'flex items-center gap-2 rounded-xl border px-4 py-2.5 font-semibold disabled:opacity-50';

export default function KhutbahOutput({ draft }: { draft: KhutbahDraft }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const word = async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/khutbah/export/docx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(khutbahDocument(draft)), signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw new Error();
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `${khutbahDocument(draft).title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80)}.docx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch { setError('File Word belum dapat diunduh. Periksa koneksi lalu coba lagi.'); }
    setLoading(false);
  };

  // Printing a separate frame keeps the site chrome off the paper; the print dialog also saves as PDF.
  const print = () => {
    setError('');
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
    frame.onload = () => {
      const view = frame.contentWindow;
      if (!view) return setError('Browser ini tidak mendukung cetak. Unduh file Word sebagai gantinya.');
      view.onafterprint = () => frame.remove();
      view.focus(); view.print();
    };
    document.querySelectorAll('iframe[data-khutbah-print]').forEach(old => old.remove());
    frame.dataset.khutbahPrint = '';
    frame.srcdoc = khutbahPrintHtml(draft);
    document.body.appendChild(frame);
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={word} disabled={loading} className={button}><FileText size={18} />{loading ? 'Menyiapkan…' : 'Unduh Word'}</button>
        <button type="button" onClick={print} className={button}><Printer size={18} />Cetak / PDF</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </>
  );
}
