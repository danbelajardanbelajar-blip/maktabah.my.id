const actionNames:Record<string,string> = {browse:'Telusur & filter',search:'Pencarian',profile:'Profil penulis',timeline:'Muat linimasa',read_book:'Buka pembaca',book_detail:'Detail kitab',edition:'Pilih edisi',timeline_year:'Pilih tahun linimasa'};
const contextNames:Record<string,string> = {mode:'Cari dalam',group:'Kelompok',group_name:'Nama kelompok',book:'Sumber kitab',edition:'Edisi',matching:'Pencocokan',available:'Hanya tersedia',page:'Halaman daftar',page_id:'ID halaman kitab',part:'Jilid',source_page:'Halaman asli',century:'Abad Hijriah',initial:'Huruf awal',sort:'Urutan',view:'Tampilan',start:'Awal rentang',end:'Akhir rentang',total:'Total hasil',total_pages:'Total halaman daftar',total_groups:'Total kelompok tahun',has_more:'Ada halaman berikutnya',author_id:'ID penulis',author_name:'Nama penulis',year:'Tahun dipilih'};
const values:Record<string,string> = {content:'Isi kitab',catalog:'Katalog',all:'Semua kata',phrase:'Frasa berurutan',cards:'Kartu',timeline:'Linimasa',death:'Tahun wafat',name:'Nama',unknown:'Belum terpetakan',other:'Lainnya'};
export function LibraryLogData({row}:{row:any}) {
  let context:Record<string,unknown> = {};
  try {const parsed = JSON.parse(row.context || '{}');if(parsed && typeof parsed === 'object' && !Array.isArray(parsed))context=parsed;}catch{/* Older or malformed data still displays the activity. */}
  const groupLabel = typeof context.group_name === 'string' && context.group_name.trim()
    ? context.group_name.trim()
    : typeof context.group === 'string' && context.group.trim()
      ? context.group.trim()
      : '';
  const modeLabel = typeof context.mode === 'string' && context.mode ? (values[context.mode] || context.mode) : '';
  return <div className="space-y-2 min-w-[200px] max-w-lg break-words">
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="inline-flex text-[10px] font-bold px-2 py-1 rounded-md bg-blue-100 text-blue-800">{actionNames[row.action] || row.action}</span>
      {groupLabel && <span className="inline-flex text-[10px] font-semibold px-2 py-1 rounded-md bg-emerald-100 text-emerald-800" dir="auto">{groupLabel}</span>}
      {modeLabel && <span className="inline-flex text-[10px] font-medium px-2 py-1 rounded-md bg-gray-100 text-gray-700">{modeLabel}</span>}
    </div>
    {row.query && <p className="text-sm text-gray-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5" dir="auto"><span className="text-xs font-semibold text-amber-800 mr-1.5">Diketik di pencarian:</span><span className="font-semibold">{row.query}</span></p>}
    {(row.target_name || row.target_id) && <p dir="auto">{row.target_name || 'ID'}{row.target_id ? ` (ID: ${row.target_id})` : ''}</p>}
    {row.result_count !== null && row.result_count !== undefined && <p className="text-xs text-gray-500">Ditampilkan: {row.result_count} {row.action === 'profile' ? 'karya' : row.action === 'timeline' ? 'penulis dalam rentang ini' : 'hasil'}</p>}
    {Object.entries(context).some(([key,value])=>contextNames[key] && value !== '') && <details className="text-xs text-gray-600">
      <summary className="cursor-pointer text-blue-600 font-semibold py-1">Filter & konteks aktivitas</summary>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {Object.entries(context).filter(([key,value])=>contextNames[key] && value !== '').map(([key,value])=><div key={key} className="contents"><dt>{contextNames[key]}</dt><dd dir="auto">{typeof value === 'boolean' ? value ? 'Ya' : 'Tidak' : values[String(value)] || String(value)}</dd></div>)}
      </dl>
    </details>}
  </div>;
}
