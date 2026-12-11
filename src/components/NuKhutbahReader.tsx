import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, ExternalLink, FileText, Loader2, Printer } from 'lucide-react';
import { nuKhutbahPrintHtml, nuKhutbahText, type NuKhutbahArticle } from '../lib/nu-khutbah';

const button = 'inline-flex items-center gap-2 rounded-xl border border-[var(--app-primary)]/40 px-3.5 py-2 text-sm font-semibold text-[var(--app-primary)] hover:bg-[var(--app-primary)]/10 disabled:opacity-50 min-h-11';
const KINDS: Record<string, string> = { jumat: 'Khutbah Jumat', fitri: 'Khutbah Idul Fitri', adha: 'Khutbah Idul Adha', nikah: 'Khutbah Nikah' };
const date = (value: string | null) => {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
};

/** A khutbah from NU Online read in full on Maktabah, with copy, Word and PDF that keep the source link. */
export default function NuKhutbahReader({ url, onBack }: { url: string; onBack: () => void }) {
  const [article, setArticle] = useState<NuKhutbahArticle | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setArticle(null); setError(''); setNotice('');
    fetch(`/api/khutbah/nu-online/read?url=${encodeURIComponent(url)}`, { signal: controller.signal })
      .then(response => response.json())
      .then(data => { if (data.status === 'success') setArticle(data); else setError(data.message || 'Naskah belum dapat dimuat.'); })
      .catch(() => { if (!controller.signal.aborted) setError('Naskah belum dapat dimuat. Periksa koneksi lalu coba lagi.'); });
    window.scrollTo(0, 0);
    return () => controller.abort();
  }, [url]);

  const copy = async () => {
    if (!article) return;
    setNotice('');
    try { await navigator.clipboard.writeText(nuKhutbahText(article)); setBusy('copied'); setTimeout(() => setBusy(current => current === 'copied' ? '' : current), 2500); }
    catch { setNotice('Browser menolak menyalin. Pilih teks naskah lalu salin secara manual.'); }
  };
  const word = async () => {
    if (!article) return;
    setBusy('word'); setNotice('');
    try {
      const response = await fetch(`/api/khutbah/nu-online/docx?url=${encodeURIComponent(article.url)}`, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw new Error();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = `${article.title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 100)}.docx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch { setNotice('File Word belum dapat diunduh. Periksa koneksi lalu coba lagi.'); }
    setBusy('');
  };
  // A separate frame keeps the site chrome off the paper; choose "Save as PDF" in the print dialog.
  const pdf = () => {
    if (!article) return;
    setNotice('');
    document.querySelectorAll('iframe[data-nu-khutbah-print]').forEach(old => old.remove());
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.dataset.nuKhutbahPrint = '';
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
    frame.onload = () => {
      const view = frame.contentWindow;
      if (!view) return setNotice('Browser ini tidak mendukung cetak. Unduh file Word sebagai gantinya.');
      view.onafterprint = () => frame.remove();
      view.focus(); view.print();
    };
    frame.srcdoc = nuKhutbahPrintHtml(article);
    document.body.appendChild(frame);
  };

  const source = (link: string) => (
    <a href={link} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-[var(--app-primary)] underline">{link}</a>
  );

  return (
    <article aria-labelledby="nu-khutbah-title" className="max-w-4xl mx-auto space-y-4 text-[var(--app-text)]">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--app-primary)] min-h-11"><ArrowLeft size={18} />Daftar khutbah NU Online</button>
      {error && <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700 space-y-2">
        <p>{error}</p>
        {nuUrl(url) && <p>Baca langsung di NU Online: {source(nuUrl(url)!)}</p>}
      </div>}
      {!article && !error && <p role="status" className="flex items-center gap-2 opacity-70"><Loader2 size={18} className="animate-spin" />Memuat naskah khutbah…</p>}

      {article && <>
        <header className="space-y-2">
          <p className="text-sm font-semibold text-[var(--app-primary)]">{KINDS[article.kind] || 'Khutbah'}{article.language !== 'indonesia' ? ` · Bahasa ${article.language[0].toUpperCase()}${article.language.slice(1)}` : ''}</p>
          <h1 id="nu-khutbah-title" className="text-3xl font-bold leading-tight">{article.title}</h1>
          <p className="text-sm opacity-75">{[article.author && `oleh ${article.author}`, date(article.publishedAt)].filter(Boolean).join(' · ')}</p>
          <p className="rounded-xl bg-[var(--app-primary)]/5 p-3 text-sm">Sumber: NU Online — {source(article.url)}</p>
        </header>

        <div className="sticky top-0 z-10 flex flex-wrap gap-2 rounded-2xl border border-black/10 bg-[var(--reader-bg)] p-2 shadow-sm">
          <button type="button" onClick={copy} className={button}>{busy === 'copied' ? <Check size={17} /> : <Copy size={17} />}{busy === 'copied' ? 'Tersalin' : 'Salin'}</button>
          <button type="button" onClick={word} disabled={busy === 'word'} className={button}>{busy === 'word' ? <Loader2 size={17} className="animate-spin" /> : <FileText size={17} />}{busy === 'word' ? 'Menyiapkan…' : 'Export DOCX'}</button>
          <button type="button" onClick={pdf} className={button} title="Pilih “Simpan sebagai PDF” di dialog cetak"><Printer size={17} />Export PDF</button>
          <a href={article.url} target="_blank" rel="noopener noreferrer" className={button}><ExternalLink size={17} />Buka di NU Online</a>
        </div>
        {notice && <p role="alert" className="text-sm text-red-600">{notice}</p>}

        <div className="rounded-2xl border border-black/10 bg-[var(--reader-bg)] p-5 shadow-sm space-y-6 sm:p-8">
          {article.sections.map((section, index) => (
            <section key={index} className="space-y-4">
              <h2 className="border-b border-black/10 pb-1 text-xl font-bold text-[var(--app-primary)]">{section.title}</h2>
              {section.blocks.map((block, i) => block.kind === 'arabic'
                ? <p key={i} dir="rtl" lang="ar" className="text-2xl leading-loose text-justify" style={{ fontFamily: 'var(--arabic-font)' }}>{block.text}</p>
                : <p key={i} dir="auto" className="leading-relaxed text-justify">{block.text}</p>)}
            </section>
          ))}
          <p className="border-t border-black/10 pt-3 text-sm opacity-80">Naskah ini berasal dari NU Online: {source(article.url)}</p>
        </div>
      </>}
    </article>
  );
}

const nuUrl = (value: string) => /^https:\/\/islam\.nu\.or\.id\/khutbah\/[^/?#]+$/.test(value) ? value : null;
