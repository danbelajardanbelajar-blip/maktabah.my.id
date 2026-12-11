import { pushLocation } from '../lib/back-navigation';
import {useEffect,useState} from 'react';
import {BookOpen,Heart,Bookmark,Trash2,StickyNote,WifiOff} from 'lucide-react';
import {useReaderNotes} from '../lib/reader-notes';
import {ReaderNotesList} from './reader/ReaderNotesList';
import {forgetBook,offlineBooks,type OfflineBook} from '../lib/offline-books';
import {getUserToken} from '../lib/user-auth';
import {navigationHash,parseNavigation} from '../lib/navigation';
import type {ReadingPosition} from '../lib/reading-position';
type Section='continue'|'favorites'|'bookmarks'|'notes'|'offline';
const SECTIONS:Section[]=['continue','favorites','bookmarks','notes','offline'];
const currentSection=():Section=>{const value=parseNavigation(window.location.hash).params.get('section') as Section;return SECTIONS.includes(value)?value:'continue';};
export function Collection({positions,favorites,bookmarks,readBook,removeFavorite,removeBookmark,removePosition}:{
  positions:ReadingPosition[];favorites:any[];bookmarks:any[];readBook:(bookId:number,pageId?:number)=>void;
  removeFavorite:(id:number)=>void;removeBookmark:(bookId:number,pageId:number)=>void;removePosition:(id:number)=>void;
}) {
  const [section,setSection]=useState(currentSection),[query,setQuery]=useState('');
  useEffect(()=>{const sync=()=>{if(parseNavigation(window.location.hash).tab==='collection')setSection(currentSection());};for(const name of ['popstate','hashchange','maktabah:navigate'])window.addEventListener(name,sync);return()=>{for(const name of ['popstate','hashchange','maktabah:navigate'])window.removeEventListener(name,sync);};},[]);
  const {notes,update:updateNote,remove:removeNote}=useReaderNotes();
  const [offline,setOffline]=useState<OfflineBook[]>([]);
  useEffect(()=>{if(section==='offline')void offlineBooks().then(setOffline);},[section]);
  const choose=(value:Section)=>{pushLocation(navigationHash('collection',{section:value}));window.dispatchEvent(new Event('maktabah:navigate'));};
  const entries=section==='notes'||section==='offline'?[]:section==='continue'?positions.map(p=>({bookId:p.bookId,pageId:p.pageId,title:p.title,page:p.page,part:p.part})):section==='favorites'?favorites.map(p=>({bookId:p.bkid,pageId:undefined,title:p.bk,page:null,part:null})):bookmarks.map(p=>({bookId:p.bkid,pageId:p.id,title:p.bk,page:p.page,part:p.juz}));
  const filtered=entries.filter(p=>p.title.toLowerCase().includes(query.toLowerCase()));
  return <section className="rounded-2xl border bg-[var(--reader-bg)] p-5 space-y-4">
    <h2 className="text-2xl font-bold flex items-center gap-2"><BookOpen/>Koleksi Saya</h2>
    <p className="text-sm text-gray-500">Tersimpan di perangkat dan peramban ini; membersihkan data situs dapat menghapusnya. {getUserToken()?'Sorotan dan catatan juga tersimpan di akun Anda.':'Masuk dengan akun Google agar sorotan dan catatan ikut tersimpan di akun.'}</p>
    <nav aria-label="Jenis koleksi" className="flex flex-wrap gap-2">{([{id:'continue',label:'Lanjutkan Membaca',count:positions.length,icon:BookOpen},{id:'favorites',label:'Favorit',count:favorites.length,icon:Heart},{id:'bookmarks',label:'Bookmark',count:bookmarks.length,icon:Bookmark},{id:'notes',label:'Sorotan & Catatan',count:notes.length,icon:StickyNote},{id:'offline',label:'Tersedia Offline',count:null,icon:WifiOff}] as const).map(item=><button key={item.id} onClick={()=>choose(item.id)} aria-current={section===item.id?'page':undefined} className={`border rounded-xl px-4 py-2 flex gap-2 items-center text-sm ${section===item.id?'bg-[var(--app-primary)] text-white':''}`}><item.icon size={16}/>{item.label}{item.count===null?'':` (${item.count})`}</button>)}</nav>
    <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cari dalam koleksi…" aria-label="Cari judul dalam koleksi" className="border rounded-xl px-4 py-3 w-full"/>
    {section==='notes'?<NotesSection notes={notes} query={query} readBook={readBook} onUpdate={updateNote} onRemove={removeNote}/>:
     section==='offline'?<OfflineSection books={offline.filter(b=>String(b.info?.bk||'').toLowerCase().includes(query.toLowerCase()))} readBook={readBook} onForget={async id=>{if(!window.confirm('Hapus salinan offline kitab ini dari perangkat?'))return;await forgetBook(id);setOffline(await offlineBooks());}}/>:
     filtered.length?<div className="space-y-3">{filtered.map(item=><article key={`${item.bookId}:${item.pageId??'book'}`} className="flex items-center gap-3 p-4 border rounded-xl bg-[var(--reader-paper)]"><button className="flex-1 min-w-0 text-left" onClick={()=>readBook(item.bookId,item.pageId)}><span dir="auto" className="font-bold block">{item.title}</span><span className="text-sm text-gray-500">{item.pageId===undefined?'Buka kitab':`Juz ${item.part??'—'} · Halaman ${item.page??'—'}`}</span></button><button aria-label={`Hapus ${item.title} dari ${section==='favorites'?'favorit':section==='bookmarks'?'bookmark':'daftar lanjut membaca'}`} className="text-red-600 p-2 rounded hover:bg-red-50" onClick={()=>{if(section==='favorites')removeFavorite(item.bookId);else if(section==='bookmarks')removeBookmark(item.bookId,item.pageId!);else removePosition(item.bookId);}}><Trash2 size={18}/></button></article>)}</div>:<p className="py-8 text-center text-gray-500">{query?'Tidak ada judul yang cocok.':'Belum ada item. Buka kitab, tandai favorit, atau tambahkan bookmark saat membaca.'}</p>}
  </section>;
}

function NotesSection({notes,query,readBook,onUpdate,onRemove}:{notes:ReturnType<typeof useReaderNotes>['notes'];query:string;readBook:(bookId:number,pageId?:number)=>void;onUpdate:ReturnType<typeof useReaderNotes>['update'];onRemove:ReturnType<typeof useReaderNotes>['remove']}) {
  const q=query.toLowerCase();
  const shown=notes.filter(n=>!q||[n.bookTitle,n.quote,n.note].some(v=>v.toLowerCase().includes(q)));
  if(!shown.length)return <p className="py-8 text-center text-gray-500">{query?'Tidak ada sorotan yang cocok.':'Belum ada sorotan. Saat membaca, pilih teks lalu pilih warna atau Catatan.'}</p>;
  const books=[...new Map(shown.map(n=>[n.bookId,n.bookTitle])).entries()];
  return <div className="space-y-5">{books.map(([bookId,title])=><section key={bookId} className="space-y-2">
    <h3 dir="auto" className="font-bold">{title||`Kitab ${bookId}`}</h3>
    <ReaderNotesList notes={shown.filter(n=>n.bookId===bookId).sort((a,b)=>a.pageId-b.pageId)} showPlace onUpdate={onUpdate} onRemove={onRemove} onOpen={note=>readBook(note.bookId,note.pageId)}/>
  </section>)}</div>;
}

function OfflineSection({books,readBook,onForget}:{books:OfflineBook[];readBook:(bookId:number,pageId?:number)=>void;onForget:(bookId:number)=>void}) {
  if(!books.length)return <p className="py-8 text-center text-gray-500">Belum ada kitab offline. Halaman yang pernah dibuka tersimpan otomatis; untuk menyimpan seluruh kitab, buka panel Aa di pembaca lalu pilih "Simpan kitab untuk offline".</p>;
  return <div className="space-y-3">{books.map(book=><article key={book.bkid} className="flex items-center gap-3 p-4 border rounded-xl bg-[var(--reader-paper)]">
    <button className="flex-1 min-w-0 text-left" onClick={()=>readBook(book.bkid)}><span dir="auto" className="font-bold block">{book.info?.bk||`Kitab ${book.bkid}`}</span><span className="text-sm text-gray-500">{book.complete?`Seluruh kitab tersimpan (${book.pages.toLocaleString('id-ID')} halaman)`:'Sebagian halaman tersimpan (yang pernah dibuka)'}</span></button>
    <button aria-label={`Hapus salinan offline ${book.info?.bk||''}`} className="text-red-600 p-2 rounded hover:bg-red-50" onClick={()=>onForget(book.bkid)}><Trash2 size={18}/></button>
  </article>)}</div>;
}
