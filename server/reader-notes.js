// Reader highlights and notes of a signed-in reader: a quoted stretch of a page, a colour, and an
// optional note. Every query is scoped to the account, so another user's id behaves like a missing one.

const COLORS=new Set(['yellow','green','blue','pink']);
const MAX_NOTES=5000,MAX_QUOTE=2000,MAX_NOTE=5000;
const invalid=message=>Object.assign(new Error(message),{status:400});

export function ensureReaderNotesSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS reader_notes(
    id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,book_id INTEGER NOT NULL,page_id INTEGER NOT NULL,
    part INTEGER,page INTEGER,book_title TEXT,quote TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',color TEXT NOT NULL DEFAULT 'yellow',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS reader_notes_user ON reader_notes(user_id,book_id,page_id);`);
}

const integer=(value,name,{optional=false}={})=>{
  if(optional&&(value===undefined||value===null))return null;
  if(!Number.isSafeInteger(value)||value<0)throw invalid(`${name} tidak valid.`);
  return value;
};
const text=(value,max,name,{optional=false}={})=>{
  if(optional&&(value===undefined||value===null))return '';
  if(typeof value!=='string')throw invalid(`${name} tidak valid.`);
  const clean=value.trim();
  if(clean.length>max)throw invalid(`${name} terlalu panjang (paling banyak ${max} huruf).`);
  return clean;
};
const color=value=>{
  if(value===undefined||value===null)return 'yellow';
  if(!COLORS.has(value))throw invalid('Warna sorotan tidak valid.');
  return value;
};

/** A note as the browser sends it, checked field by field. */
export function readNote(body) {
  const quote=text(body?.quote,MAX_QUOTE,'Kutipan');
  if(!quote)throw invalid('Pilih teks yang ingin disorot.');
  return {bookId:integer(body.bookId,'Kitab'),pageId:integer(body.pageId,'Halaman'),part:integer(body.part,'Jilid',{optional:true}),page:integer(body.page,'Nomor halaman',{optional:true}),
    bookTitle:text(body.bookTitle,300,'Judul kitab',{optional:true}),quote,note:text(body.note,MAX_NOTE,'Catatan',{optional:true}),color:color(body.color)};
}

const shape=row=>({serverId:row.id,bookId:row.book_id,pageId:row.page_id,part:row.part,page:row.page,bookTitle:row.book_title||'',quote:row.quote,note:row.note,color:row.color,
  createdAt:row.created_at,updatedAt:row.updated_at});

export function registerReaderNotes(app,{getStateDb,requireUser}) {
  const route=work=>(req,res)=>{
    res.set('Cache-Control','no-store');
    try {
      const db=getStateDb();
      if(!db)return res.status(503).json({error:'Penyimpanan belum tersedia.'});
      ensureReaderNotesSchema(db);
      work(db,req,res);
    } catch(error) {
      res.status(error.status||503).json({error:error.status?error.message:'Catatan belum dapat disimpan. Silakan coba lagi.'});
    }
  };
  const missing=res=>res.status(404).json({error:'Catatan tidak ditemukan.'});
  app.get('/api/user/reader-notes',requireUser,route((db,req,res)=>{
    const bookId=req.query.bookId===undefined?null:Number(req.query.bookId);
    const rows=bookId===null
      ?db.prepare('SELECT * FROM reader_notes WHERE user_id=? ORDER BY updated_at DESC,id DESC LIMIT ?').all(req.user.id,MAX_NOTES)
      :db.prepare('SELECT * FROM reader_notes WHERE user_id=? AND book_id=? ORDER BY page_id,id').all(req.user.id,bookId);
    res.json({data:rows.map(shape)});
  }));
  app.post('/api/user/reader-notes',requireUser,route((db,req,res)=>{
    const note=readNote(req.body);
    if(db.prepare('SELECT COUNT(*) n FROM reader_notes WHERE user_id=?').get(req.user.id).n>=MAX_NOTES)throw invalid(`Batas ${MAX_NOTES} sorotan dan catatan tercapai. Hapus beberapa terlebih dahulu.`);
    const info=db.prepare('INSERT INTO reader_notes(user_id,book_id,page_id,part,page,book_title,quote,note,color) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(req.user.id,note.bookId,note.pageId,note.part,note.page,note.bookTitle,note.quote,note.note,note.color);
    res.json({data:shape(db.prepare('SELECT * FROM reader_notes WHERE id=?').get(info.lastInsertRowid))});
  }));
  app.put('/api/user/reader-notes/:id',requireUser,route((db,req,res)=>{
    const row=db.prepare('SELECT * FROM reader_notes WHERE id=? AND user_id=?').get(Number(req.params.id),req.user.id);
    if(!row)return missing(res);
    const note=text(req.body?.note,MAX_NOTE,'Catatan',{optional:true}),next=req.body?.color===undefined?row.color:color(req.body.color);
    db.prepare('UPDATE reader_notes SET note=?,color=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(req.body?.note===undefined?row.note:note,next,row.id);
    res.json({data:shape(db.prepare('SELECT * FROM reader_notes WHERE id=?').get(row.id))});
  }));
  app.delete('/api/user/reader-notes/:id',requireUser,route((db,req,res)=>{
    const info=db.prepare('DELETE FROM reader_notes WHERE id=? AND user_id=?').run(Number(req.params.id),req.user.id);
    if(!info.changes)return missing(res);
    res.json({success:true});
  }));
}
