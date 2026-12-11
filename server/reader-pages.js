// Reader navigation beyond next/previous: where a page sits in its book (for the progress bar), jumping
// to a printed page or to the n-th page, and pages in bulk (continuous scrolling and offline copies).

const MAX_BULK=100;
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const positive=(value,name)=>{
  const number=Number(value);
  if(!Number.isSafeInteger(number)||number<1)throw fail(`${name} tidak valid.`);
  return number;
};

/** Position of a page in its book: its order among the book's pages, the total, and the volumes. */
export function pagePosition(db,pages,bookId,pageId) {
  const current=db.prepare(`SELECT id,part,page FROM ${pages} p WHERE p.book_id=? AND p.id=?`).get(bookId,pageId);
  if(!current)return null;
  const index=db.prepare(`SELECT COUNT(*) n FROM ${pages} p WHERE p.book_id=? AND p.id<=?`).get(bookId,pageId).n;
  const total=db.prepare(`SELECT COUNT(*) n FROM ${pages} p WHERE p.book_id=?`).get(bookId).n;
  const parts=db.prepare(`SELECT part,COUNT(*) count,MIN(page) first,MAX(page) last FROM ${pages} p WHERE p.book_id=? GROUP BY part ORDER BY MIN(id)`).all(bookId);
  return {index,total,part:current.part,page:current.page,parts};
}

/**
 * The page to jump to: the n-th page of the book (index), or a printed page number in a volume —
 * that page, or the next one printed after it when the number itself is missing.
 */
export function findPage(db,pages,bookId,{index,part,page}={}) {
  const columns=`SELECT id,part,page,nass AS text FROM ${pages} p WHERE p.book_id=?`;
  if(index!==undefined)return db.prepare(`${columns} ORDER BY p.id LIMIT 1 OFFSET ?`).get(bookId,positive(index,'Urutan halaman')-1)??null;
  const number=positive(page,'Nomor halaman');
  if(part!==undefined&&part!==''&&part!==null) {
    const volume=Number(part);
    if(!Number.isSafeInteger(volume))throw fail('Jilid tidak valid.');
    return db.prepare(`${columns} AND p.part=? AND p.page>=? ORDER BY p.page,p.id LIMIT 1`).get(bookId,volume,number)??null;
  }
  return db.prepare(`${columns} AND p.page>=? ORDER BY p.page=? DESC,p.id LIMIT 1`).get(bookId,number,number)??null;
}

/** Up to `limit` pages after the given page id (0 = from the start), in reading order. */
export function pagesAfter(db,pages,bookId,after,limit) {
  const count=Math.min(MAX_BULK,Math.max(1,Number(limit)||MAX_BULK));
  const from=Number(after)||0;
  if(!Number.isSafeInteger(from)||from<0)throw fail('Halaman awal tidak valid.');
  const rows=db.prepare(`SELECT id,part,page,nass AS text FROM ${pages} p WHERE p.book_id=? AND p.id>? ORDER BY p.id LIMIT ?`).all(bookId,from,count+1);
  return {data:rows.slice(0,count),done:rows.length<=count};
}

export function registerReaderPages(app,{getDb,pagesUnion}) {
  const route=(path,work)=>app.get(path,(req,res)=>{
    const db=getDb();
    if(!db)return res.status(503).json({data:null,error:'Database kitab belum tersedia.'});
    try {
      const bookId=positive(req.params.id,'Kitab');
      res.set('Cache-Control','no-store').json(work(db,pagesUnion(),bookId,req));
    } catch(error) {
      res.status(error.status||500).json({data:null,error:error.status?error.message:'Halaman belum dapat dimuat.'});
    }
  });
  route('/api/book/:id/position/:pageId',(db,pages,bookId,req)=>({data:pagePosition(db,pages,bookId,positive(req.params.pageId,'Halaman')),error:null}));
  route('/api/book/:id/goto',(db,pages,bookId,req)=>({data:findPage(db,pages,bookId,{index:req.query.index,part:req.query.part,page:req.query.page}),error:null}));
  route('/api/book/:id/pages',(db,pages,bookId,req)=>({...pagesAfter(db,pages,bookId,req.query.after,req.query.limit),error:null}));
}
