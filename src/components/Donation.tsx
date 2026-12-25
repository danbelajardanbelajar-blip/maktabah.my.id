import {recordSiteAction} from '../lib/visit-tracker.js';
import { HeartHandshake, Server, Library, Wrench, Download, ExternalLink } from 'lucide-react';

const purposes = [
  { icon: Server, title: 'Operasional server', text: 'Membantu biaya server dan penyimpanan agar koleksi kitab tetap dapat diakses.' },
  { icon: Library, title: 'Perawatan koleksi', text: 'Mendukung penataan dan penambahan koleksi untuk memudahkan belajar.' },
  { icon: Wrench, title: 'Pengembangan aplikasi', text: 'Membantu perbaikan fitur, kenyamanan membaca, dan pemeliharaan Maktabah.' },
];

const qrisUrl = `${import.meta.env.BASE_URL}donations/qris-maktabah.jpg`;

interface MonthlyReport {
  month: string;
  income: number;
  expense: number;
  note: string;
  incomeProofUrl?: string;
  incomeProofLabel?: string;
  expenseProofUrl?: string;
  expenseProofLabel?: string;
}

const monthlyReports: MonthlyReport[] = [
  {
    month: 'Desember 2026',
    income: 4000,
    expense: 185000,
    note: 'Biaya VPS & operasional server',
    incomeProofUrl: `${import.meta.env.BASE_URL}donations/bukti-pemasukan-desember-2026.jpg`,
    incomeProofLabel: 'Lihat Bukti (p8qHID)',
    expenseProofUrl: `${import.meta.env.BASE_URL}donations/bukti-vps-desember-2026.png`,
    expenseProofLabel: 'Lihat Bukti (TXN-371629)',
  },
];

const formatRupiah = (amount: number) => {
  const formatted = `Rp${Math.abs(amount).toLocaleString('id-ID')}`;
  return amount < 0 ? `-${formatted}` : formatted;
};

export default function Donation() {
  return (
    <section aria-labelledby="donation-heading" className="max-w-4xl mx-auto my-4 text-[var(--app-text)]">
      <div className="bg-[var(--reader-bg)] border border-black/5 rounded-2xl shadow-sm overflow-hidden">
        <header className="p-6 md:p-10 text-center border-b border-black/5">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-[var(--app-primary)]/10 flex items-center justify-center text-[var(--app-primary)]">
            <HeartHandshake size={32} aria-hidden="true" />
          </div>
          <h1 id="donation-heading" className="text-2xl md:text-3xl font-bold mb-3">Bantu Bayar VPS Maktabah</h1>
          <p className="max-w-2xl mx-auto leading-relaxed opacity-80">Bantu merawat perpustakaan digital ini agar khazanah kitab semakin mudah diakses dan dipelajari. Dukungan Anda berarti bagi keberlanjutan Maktabah.</p>
        </header>
        <div className="p-6 md:p-10 space-y-8">
          <section aria-labelledby="donation-purpose">
            <h2 id="donation-purpose" className="text-lg font-bold mb-4">Untuk apa dukungan Anda?</h2>
            <div className="grid md:grid-cols-3 gap-4">
              {purposes.map(({ icon: Icon, title, text }) => (
                <div key={title} className="rounded-xl border border-black/10 p-5">
                  <Icon size={24} className="text-[var(--app-primary)] mb-3" aria-hidden="true" />
                  <h3 className="font-bold mb-2">{title}</h3>
                  <p className="text-sm leading-relaxed opacity-80">{text}</p>
                </div>
              ))}
            </div>
          </section>
          <section aria-labelledby="donation-method" className="rounded-xl bg-[var(--app-primary)]/5 border border-[var(--app-primary)]/15 p-5 md:p-6">
            <h2 id="donation-method" className="text-lg font-bold mb-5">Donasi melalui QRIS</h2>
            <div className="grid md:grid-cols-2 gap-6 items-start">
              <a href={qrisUrl} onClick={() => recordSiteAction('qris_view')} target="_blank" rel="noopener noreferrer" aria-label="Buka gambar QRIS Maktabah ukuran penuh" className="block w-full max-w-sm mx-auto rounded-xl overflow-hidden border border-black/10 focus-visible:outline-2 focus-visible:outline-[var(--app-primary)]">
                <img src={qrisUrl} alt="QRIS donasi Maktabah, penerima ZAINUL HAKIM, BUKU" width={1129} height={1600} className="w-full h-auto" />
              </a>
              <div className="space-y-5 min-w-0">
                <div>
                  <p className="text-sm opacity-75 mb-1">Nama penerima</p>
                  <p className="font-bold">ZAINUL HAKIM, BUKU</p>
                </div>
                <ol className="list-decimal pl-5 space-y-3 text-sm leading-relaxed">
                  <li>Buka aplikasi bank atau dompet digital yang mendukung QRIS.</li>
                  <li>Pindai kode QR di samping, atau unduh gambar lalu pilih dari galeri aplikasi pembayaran Anda.</li>
                  <li>Masukkan nominal donasi sesuai keinginan.</li>
                  <li>Pastikan nama penerima sesuai sebelum menyelesaikan pembayaran.</li>
                </ol>
                <a href={qrisUrl} onClick={() => recordSiteAction('qris_download')} download="QRIS-Maktabah.jpg" className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--app-primary)] text-white font-semibold px-5 py-3 text-sm hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-primary)]">
                  <Download size={18} aria-hidden="true" /> Unduh QRIS
                </a>
                <p className="text-sm leading-relaxed opacity-75">Ketuk gambar untuk melihat QRIS ukuran penuh.</p>
              </div>
            </div>
          </section>
          <section aria-labelledby="donation-report" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="donation-report" className="text-lg font-bold">Laporan Pemasukan &amp; Pengeluaran</h2>
              <span className="text-xs opacity-70">Rekap bulanan operasional VPS</span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-black/10">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--app-primary)]/5 border-b border-black/10 text-xs uppercase tracking-wider opacity-80">
                    <th scope="col" className="px-4 py-3 font-semibold">Bulan</th>
                    <th scope="col" className="px-4 py-3 font-semibold text-right">Pemasukan</th>
                    <th scope="col" className="px-4 py-3 font-semibold text-right">Pengeluaran</th>
                    <th scope="col" className="px-4 py-3 font-semibold text-right">Selisih</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Keterangan</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Bukti Pemasukan</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Bukti Pengeluaran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/10">
                  {monthlyReports.map((row) => {
                    const balance = row.income - row.expense;
                    return (
                      <tr key={row.month} className="hover:bg-black/[0.02]">
                        <td className="px-4 py-3 font-medium whitespace-nowrap">{row.month}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap text-emerald-700 font-semibold">{formatRupiah(row.income)}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap text-rose-700 font-semibold">{formatRupiah(row.expense)}</td>
                        <td className={`px-4 py-3 text-right whitespace-nowrap font-bold ${balance < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {formatRupiah(balance)}
                        </td>
                        <td className="px-4 py-3 opacity-80">{row.note}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {row.incomeProofUrl ? (
                            <a
                              href={row.incomeProofUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold hover:underline"
                            >
                              {row.incomeProofLabel || 'Lihat Bukti'}
                              <ExternalLink size={14} aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="opacity-50">-</span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {row.expenseProofUrl ? (
                            <a
                              href={row.expenseProofUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-[var(--app-primary)] font-semibold hover:underline"
                            >
                              {row.expenseProofLabel || 'Lihat Bukti'}
                              <ExternalLink size={14} aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="opacity-50">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {monthlyReports.length > 0 && (() => {
                  const totalIncome = monthlyReports.reduce((sum, r) => sum + r.income, 0);
                  const totalExpense = monthlyReports.reduce((sum, r) => sum + r.expense, 0);
                  const totalBalance = totalIncome - totalExpense;
                  return (
                    <tfoot>
                      <tr className="bg-black/[0.03] border-t border-black/15 font-bold">
                        <td className="px-4 py-3">Total</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap text-emerald-700">{formatRupiah(totalIncome)}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap text-rose-700">{formatRupiah(totalExpense)}</td>
                        <td className={`px-4 py-3 text-right whitespace-nowrap ${totalBalance < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {formatRupiah(totalBalance)}
                        </td>
                        <td className="px-4 py-3" />
                        <td className="px-4 py-3" />
                        <td className="px-4 py-3" />
                      </tr>
                    </tfoot>
                  );
                })()}
              </table>
            </div>
            {monthlyReports.some((r) => r.incomeProofUrl || r.expenseProofUrl) && (
              <details className="rounded-xl border border-black/10 p-4 bg-black/[0.02]">
                <summary className="cursor-pointer font-semibold text-sm text-[var(--app-primary)] select-none">
                  Tampilkan Lampiran Bukti Pemasukan &amp; Pengeluaran
                </summary>
                <div className="mt-4 grid sm:grid-cols-2 gap-4">
                  {monthlyReports.flatMap((r) => [
                    ...(r.incomeProofUrl ? [{
                      key: `${r.month}-income`,
                      url: r.incomeProofUrl,
                      alt: `Bukti pemasukan ${r.month}: ${formatRupiah(r.income)}`,
                      caption: `Pemasukan ${r.month} — Donasi QRIS (${formatRupiah(r.income)})`,
                    }] : []),
                    ...(r.expenseProofUrl ? [{
                      key: `${r.month}-expense`,
                      url: r.expenseProofUrl,
                      alt: `Bukti pengeluaran ${r.month}: ${r.note}`,
                      caption: `Pengeluaran ${r.month} — ${r.note} (${formatRupiah(r.expense)})`,
                    }] : []),
                  ]).map((item) => (
                    <figure key={item.key} className="rounded-xl border border-black/10 bg-white p-3 space-y-2">
                      <a href={item.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-black/5">
                        <img
                          src={item.url}
                          alt={item.alt}
                          className="w-full h-auto"
                          loading="lazy"
                        />
                      </a>
                      <figcaption className="text-xs text-gray-600">{item.caption}</figcaption>
                    </figure>
                  ))}
                </div>
              </details>
            )}
          </section>
          <p className="text-sm text-center leading-relaxed opacity-75">Terima kasih atas doa dan dukungan Anda. Donasi bersifat sukarela; Anda tetap dapat membaca dan menggunakan Maktabah seperti biasa.</p>
        </div>
      </div>
    </section>
  );
}
