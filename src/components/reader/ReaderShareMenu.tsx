import { useState } from 'react';
import { Check, Copy, Send, Share2, X } from 'lucide-react';
import { shareText, telegramLink, whatsappLink, type ShareSource } from '../../lib/reader-text';

const item = 'flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-[var(--reader-surface-alt)]';

/** Share a quotation (or the page): the device's share sheet when there is one, WhatsApp, Telegram, or copy. */
export function ReaderShareMenu({ quote, source, onClose }: { quote?: string; source: ShareSource; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = shareText({ quote, source });
  const native = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  return (
    <div role="dialog" aria-label={quote ? 'Bagikan kutipan' : 'Bagikan halaman'} onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}
      className="w-[min(20rem,calc(100vw-1rem))] rounded-2xl border border-[var(--reader-line)] bg-[var(--reader-surface)] p-3 text-[var(--app-text)] shadow-2xl font-sans space-y-2">
      <div className="flex items-center justify-between"><h3 className="font-bold text-sm">{quote ? 'Bagikan kutipan' : 'Bagikan halaman'}</h3><button type="button" onClick={onClose} aria-label="Tutup" className="rounded-lg p-1.5 hover:bg-[var(--reader-surface-alt)]"><X size={16} /></button></div>
      <p dir="auto" className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-lg bg-[var(--reader-surface-alt)] p-2 text-xs">{text}</p>
      {native && <button type="button" className={item} onClick={() => { navigator.share({ title: source.bookTitle, text }).then(onClose, () => {}); }}><Share2 size={17} />Bagikan…</button>}
      <a className={item} href={whatsappLink(text)} target="_blank" rel="noopener noreferrer" onClick={onClose}><span className="grid h-[17px] w-[17px] place-items-center rounded-full bg-emerald-600 text-[10px] text-white">W</span>WhatsApp</a>
      <a className={item} href={telegramLink(text, source.url)} target="_blank" rel="noopener noreferrer" onClick={onClose}><Send size={17} />Telegram</a>
      <button type="button" className={item} onClick={() => { navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(onClose, 900); }, () => {}); }}>{copied ? <Check size={17} className="text-emerald-600" /> : <Copy size={17} />}{copied ? 'Tersalin' : 'Salin teks & tautan'}</button>
    </div>
  );
}
