import { useEffect } from 'react';
import { BookOpen, FileText, HeartHandshake, ScrollText, Upload, X } from 'lucide-react';

export type SubmissionType = 'kitab' | 'bahtsul_masail';

interface WelcomeContributionModalProps {
  onSelectUpload: (type: SubmissionType) => void;
  onDonate: () => void;
  onDismiss: () => void;
}

export default function WelcomeContributionModal({
  onSelectUpload,
  onDonate,
  onDismiss,
}: WelcomeContributionModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDismiss]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-upload-title"
      onClick={onDismiss}
    >
      <div
        className="relative w-full max-w-lg rounded-3xl bg-[var(--reader-bg)] border border-black/10 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-[var(--app-primary)] via-[#124d29] to-[#0b331a] p-6 text-white relative">
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Tutup penawaran"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
          >
            <X size={18} />
          </button>
          <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold mb-3">
            <Upload size={14} />
            <span>Berbagi Khazanah Keilmuan</span>
          </div>
          <h2 id="welcome-upload-title" className="text-xl sm:text-2xl font-bold leading-snug">
            Selamat Datang di Maktabah
          </h2>
          <p className="text-white/85 text-sm mt-1.5 leading-relaxed">
            Punya file kitab atau hasil Bahtsul Masail? Anda dapat langsung mengunggahnya tanpa perlu login agar bermanfaat bagi pembaca lain.
          </p>
        </div>

        <div className="p-5 sm:p-6 space-y-3">
          <button
            type="button"
            onClick={() => onSelectUpload('kitab')}
            className="w-full text-left flex items-start gap-4 p-4 rounded-2xl border-2 border-black/10 hover:border-[var(--app-primary)] hover:bg-[var(--app-primary)]/5 transition-all group"
          >
            <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <BookOpen size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-base text-[var(--app-text)]">Upload File Kitab</div>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Kitab kuning, terjemahan, atau karya ilmiah (.pdf, .doc, .docx)
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectUpload('bahtsul_masail')}
            className="w-full text-left flex items-start gap-4 p-4 rounded-2xl border-2 border-black/10 hover:border-[var(--app-primary)] hover:bg-[var(--app-primary)]/5 transition-all group"
          >
            <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <ScrollText size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-base text-[var(--app-text)]">Upload Hasil Bahtsul Masail</div>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Rumusan keputusan, LBM, atau deskripsi masalah (.docx, .pdf, .doc)
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onDonate}
            className="w-full text-left flex items-start gap-4 p-4 rounded-2xl border-2 border-orange-200 bg-orange-50/40 hover:border-orange-400 hover:bg-orange-50/80 transition-all group"
          >
            <div className="w-11 h-11 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <HeartHandshake size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-base text-[var(--app-text)]">Bantu Bayar VPS Maktabah</div>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Bantu biaya server dan penyimpanan agar Maktabah tetap aktif dan mudah diakses
              </p>
            </div>
          </button>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-gray-500">
            <span className="flex items-center gap-1.5">
              <FileText size={14} />
              Maks. 50 MB • Ditinjau admin sebelum terbit
            </span>
            <button
              type="button"
              onClick={onDismiss}
              className="w-full sm:w-auto px-4 py-2 rounded-xl font-semibold text-gray-600 hover:bg-black/5 transition-colors"
            >
              Nanti saja, mulai membaca
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
