import { HeartHandshake, ChevronRight } from 'lucide-react';

// Warm gradient, independent of the reader theme, so the donation call stands out
// from the neutral cards around it.
const SURFACE = 'bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 text-white shadow-md shadow-orange-500/25 hover:shadow-lg hover:shadow-rose-500/30 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-orange-300 transition-all';

type Props = {
  href: string;
  onOpen: () => void;
  variant: 'tile' | 'banner';
};

export function DonationCard({ href, onOpen, variant }: Props) {
  const open = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen();
  };

  if (variant === 'tile') {
    return (
      <a href={href} onClick={open} data-donation-card="tile"
        className={`${SURFACE} p-3 md:p-5 rounded-2xl flex flex-col items-center justify-center gap-2 md:gap-3`}>
        <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-white/25 ring-1 ring-white/40 flex items-center justify-center">
          <HeartHandshake size={20} className="md:hidden" />
          <HeartHandshake size={24} className="hidden md:block" />
        </div>
        <span className="font-bold text-[10px] sm:text-xs md:text-base text-center leading-tight">Bantu Bayar VPS Maktabah</span>
      </a>
    );
  }

  return (
    <a href={href} onClick={open} data-donation-card="banner"
      className={`${SURFACE} group mt-4 p-4 sm:p-5 rounded-2xl flex items-center gap-4`}>
      <div className="w-11 h-11 sm:w-12 sm:h-12 shrink-0 rounded-full bg-white/25 ring-1 ring-white/40 flex items-center justify-center">
        <HeartHandshake size={24} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-bold text-base sm:text-lg leading-tight">Beri Dukungan</div>
        <p className="text-xs sm:text-sm text-white/90 mt-0.5 leading-snug">Bantu merawat Maktabah agar khazanah kitab semakin mudah diakses dan dipelajari.</p>
      </div>
      <span className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-full bg-white text-orange-600 font-semibold text-sm px-4 py-2 group-hover:bg-orange-50">
        Dukung <ChevronRight size={16} />
      </span>
      <ChevronRight size={20} className="sm:hidden shrink-0" />
    </a>
  );
}
