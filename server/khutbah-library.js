// Buat Khutbah: Word download (open to everyone) and per-account saved scripts.
import {createRequire} from 'node:module';
import {ARABIC_FONT,LATIN_FONT} from './word-export.js';
import {recordKhutbahLog} from './khutbah-log.js';

const {Document,Packer,Paragraph,TextRun,AlignmentType,ExternalHyperlink}=createRequire(import.meta.url)('./vendor/docx.cjs');
const MAX_SAVED=50,MAX_DRAFT=200000;
const invalid=message=>Object.assign(new Error(message),{status:400});

/** The page sends the script exactly as previewed; only its shape and size are checked. */
export function readScript(body) {
  const title=typeof body?.title==='string'?body.title.trim().slice(0,200):'';
  const sections=body?.sections;
  if(!title||!Array.isArray(sections)||!sections.length||sections.length>4)throw invalid('Naskah tidak valid.');
  let total=0;
  return {title,sections:sections.map(section=>{
    if(typeof section?.title!=='string'||!Array.isArray(section.blocks)||section.blocks.length>80)throw invalid('Naskah tidak valid.');
    return {title:section.title.slice(0,100),blocks:section.blocks.map(block=>{
      if(!['arabic','latin'].includes(block?.kind)||typeof block.text!=='string')throw invalid('Naskah tidak valid.');
      total+=block.text.length;
      if(total>MAX_DRAFT)throw invalid('Naskah terlalu panjang.');
      // XML cannot hold control characters; line breaks are handled as paragraphs.
      // eslint-disable-next-line no-control-regex
      return {kind:block.kind,text:block.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'')};
    })};
  })};
}

/** Word file of a khutbah; with source, a clickable link to the original sits under the title and at the end. */
export function generateKhutbahDocx({title,sections,source=null}) {
  const paragraph=(text,{arabic=false,heading=false,center=false}={})=>new Paragraph({
    children:[new TextRun({text,font:arabic?ARABIC_FONT:LATIN_FONT,size:heading?30:arabic?36:24,sizeComplexScript:arabic?36:24,bold:heading,rightToLeft:arabic})],
    alignment:center?AlignmentType.CENTER:AlignmentType.BOTH,bidirectional:arabic,spacing:{after:180,line:arabic?360:300},
  });
  const sourceLine=()=>new Paragraph({alignment:AlignmentType.LEFT,spacing:{after:240},children:[
    new TextRun({text:`Sumber: ${source.label}${source.author?`, ${source.author}`:''}${source.publishedAt?` (${String(source.publishedAt).slice(0,10)})`:''} — `,font:LATIN_FONT,size:20}),
    new ExternalHyperlink({link:source.url,children:[new TextRun({text:source.url,font:LATIN_FONT,size:20,style:'Hyperlink',color:'0563C1',underline:{}})]}),
  ]});
  const children=[paragraph(title,{heading:true,center:true})];
  if(source)children.push(sourceLine());
  for(const section of sections) {
    children.push(paragraph(section.title,{heading:true}));
    for(const block of section.blocks)
      for(const line of block.text.split(/\n+/).filter(Boolean))children.push(paragraph(line,{arabic:block.kind==='arabic'}));
  }
  if(source)children.push(sourceLine());
  return Packer.toBuffer(new Document({title,creator:'al Maktabah as Sunniyyah',sections:[{children}]}));
}

export function ensureKhutbahSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS khutbah_drafts(
    id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,title TEXT NOT NULL,draft TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS khutbah_drafts_user ON khutbah_drafts(user_id,updated_at);`);
}

export function registerKhutbahLibrary(app,{getStateDb,requireUser}) {
  app.post('/api/khutbah/export/docx',async(req,res)=>{
    try {
      const script=readScript(req.body);
      const buffer=await generateKhutbahDocx(script);
      recordKhutbahLog(getStateDb,req,{action:'export_docx',theme:script.title,status:'success',meta:{sections:script.sections}});
      res.set({'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','Content-Disposition':'attachment; filename="khutbah.docx"','Cache-Control':'no-store'}).send(buffer);
    } catch(error) {
      res.status(error.status||500).json({error:error.status?error.message:'File Word belum dapat dibuat. Silakan coba lagi.'});
    }
  });

  // Every query is scoped to the signed-in account, so an id of another user behaves like a missing one.
  const route=work=>(req,res)=>{
    res.set('Cache-Control','no-store');
    try {
      const db=getStateDb();
      if(!db)return res.status(503).json({error:'Penyimpanan belum tersedia.'});
      ensureKhutbahSchema(db);
      work(db,req,res);
    } catch(error) {
      res.status(error.status||503).json({error:error.status?error.message:'Penyimpanan khutbah belum berhasil. Silakan coba lagi.'});
    }
  };
  const missing=res=>res.status(404).json({error:'Khutbah tersimpan tidak ditemukan.'});

  app.get('/api/khutbah/saved',requireUser,route((db,req,res)=>{
    res.json({data:db.prepare('SELECT id,title,updated_at FROM khutbah_drafts WHERE user_id=? ORDER BY updated_at DESC,id DESC').all(req.user.id)});
  }));
  app.get('/api/khutbah/saved/:id',requireUser,route((db,req,res)=>{
    const row=db.prepare('SELECT id,draft FROM khutbah_drafts WHERE id=? AND user_id=?').get(Number(req.params.id),req.user.id);
    if(!row)return missing(res);
    res.json({id:row.id,draft:row.draft});
  }));
  app.post('/api/khutbah/saved',requireUser,route((db,req,res)=>{
    const {id,title,draft}=req.body||{};
    if(typeof title!=='string'||!title.trim()||typeof draft!=='object'||!draft||Array.isArray(draft))throw invalid('Draf tidak valid.');
    const json=JSON.stringify(draft),name=title.trim().slice(0,200);
    if(json.length>MAX_DRAFT)throw invalid('Draf terlalu besar untuk disimpan.');
    if(Number.isSafeInteger(id)) {
      const info=db.prepare('UPDATE khutbah_drafts SET title=?,draft=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?').run(name,json,id,req.user.id);
      if(info.changes){recordKhutbahLog(db,req,{action:'save',theme:name,khutbahType:draft.type,language:draft.language,status:'success',userId:req.user.id});return res.json({id});}
    }
    if(db.prepare('SELECT COUNT(*) AS n FROM khutbah_drafts WHERE user_id=?').get(req.user.id).n>=MAX_SAVED)
      throw invalid(`Sudah ada ${MAX_SAVED} khutbah tersimpan. Hapus salah satu terlebih dahulu.`);
    const savedId=Number(db.prepare('INSERT INTO khutbah_drafts(user_id,title,draft) VALUES(?,?,?)').run(req.user.id,name,json).lastInsertRowid);
    recordKhutbahLog(db,req,{action:'save',theme:name,khutbahType:draft.type,language:draft.language,status:'success',userId:req.user.id});
    res.json({id:savedId});
  }));
  app.delete('/api/khutbah/saved/:id',requireUser,route((db,req,res)=>{
    const row=db.prepare('SELECT title FROM khutbah_drafts WHERE id=? AND user_id=?').get(Number(req.params.id),req.user.id);
    const info=db.prepare('DELETE FROM khutbah_drafts WHERE id=? AND user_id=?').run(Number(req.params.id),req.user.id);
    if(!info.changes)return missing(res);
    recordKhutbahLog(db,req,{action:'delete',theme:row?.title||null,status:'success',userId:req.user.id});
    res.json({success:true});
  }));
}
