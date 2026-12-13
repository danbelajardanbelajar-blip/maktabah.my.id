export type AdminView = 'authors_database' | 'authors_review' | 'rowa_database' | 'storage' | 'ai_settings' | 'users' | 'categories' | 'short_books' | 'books' | 'pages' | 'edit_page' | 'transfer' | 'nu_online' | 'nu_khutbah' | 'messages' | 'feedback' | 'requests' | 'submissions' | 'log_tracking' | 'log_search' | 'log_download' | 'log_visit' | 'log_quran' | 'log_rowa' | 'log_ask' | 'log_khutbah' | 'log_hadith' | 'log_authors' | 'log_activity';

const parents: Record<AdminView, AdminView> = {
  authors_database:'categories',authors_review:'authors_database',
  rowa_database:'categories',
  categories:'categories', short_books:'categories', books:'categories', pages:'books', edit_page:'pages', transfer:'categories', nu_online:'categories', nu_khutbah:'categories',
  messages:'categories', feedback:'categories', requests:'categories', submissions:'categories', ai_settings:'categories', storage:'categories', users:'categories',
  log_tracking:'categories', log_search:'categories', log_download:'categories', log_visit:'categories', log_quran:'categories', log_rowa:'categories', log_ask:'categories', log_khutbah:'categories', log_hadith:'categories', log_authors:'categories', log_activity:'categories',
};
const titles: Record<AdminView,string> = {
  authors_database:'Database Penulis',authors_review:'Tinjau Relasi Penulis',
  rowa_database:'Database Perawi',
  categories:'Database Kitab', short_books:'Deteksi Kitab Pendek', books:'Database Kitab', pages:'Database Kitab', edit_page:'Database Kitab',
  transfer:'Import / Export', nu_online:'Import NU Online', nu_khutbah:'Import Khutbah NU Online', messages:'Pesan Pengunjung', feedback:'Masukan', requests:'Permintaan Kitab', submissions:'Kiriman Kitab', ai_settings:'Pengaturan AI', storage:'Backup & Penyimpanan', users:'Kelola User',
  log_tracking:'Track Lengkap', log_search:'Log Pencarian', log_download:'Log Unduhan', log_visit:'Log Kunjungan', log_quran:"Log Al-Qur’an", log_rowa:'Log Perawi', log_ask:'Log Tanya AI', log_khutbah:'Log Khutbah', log_hadith:'Log Kutub Hadis', log_authors:'Log Penulis & Karya', log_activity:'Log Aktivitas Situs',
};
export const adminParent = (view: AdminView) => parents[view];
export const adminTitle = (view: AdminView) => titles[view];
export const adminGroups: {label:string;views:AdminView[]}[] = [
  {label:'Kitab',views:['categories','short_books']},{label:'Penulis',views:['authors_database','authors_review']},{label:'Transfer',views:['transfer','nu_online','nu_khutbah','rowa_database']},
  {label:'Aktivitas',views:['log_tracking','log_visit','log_search','log_download','log_quran','log_rowa','log_hadith','log_authors','log_ask','log_khutbah','log_activity']},
  {label:'Masukan',views:['messages','feedback','requests','submissions']},{label:'Pengguna',views:['users']},{label:'Pengaturan',views:['ai_settings','storage']},
];
export const adminGroup = (view:AdminView) => ['books','pages','edit_page'].includes(view)?'Kitab':adminGroups.find(g=>g.views.includes(view))?.label||'Kitab';
export function adminLocation(hash:string) {
  const p=new URLSearchParams(hash.split('?')[1]||'');
  const raw=p.get('view')||'categories';const view:AdminView=Object.hasOwn(titles,raw)?raw as AdminView:'categories';
  const id=(name:string,zero=false)=>{const v=p.get(name);return v!==null&&/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))&&Number(v)>=(zero?0:1)?Number(v):undefined;};
  return {view,categoryId:id('cat',true),bookId:id('book'),pageId:id('pid',true),
    ...((view==='pages'||view==='edit_page') && p.get('from')==='short_books' ? {fromShortBooks:true} : {})};
}
