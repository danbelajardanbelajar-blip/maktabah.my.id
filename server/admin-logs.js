import {ensureKhutbahLogSchema} from './khutbah-log.js';
import {ensureVisitTrackingSchema} from './visit-tracking.js';
const tables={activity:'site_action_logs',search:'search_logs',ask:'ask_logs',khutbah:'khutbah_logs',visit:'visit_logs',download:'download_logs',quran:'quran_logs',rowa:'rowa_logs',hadith:'hadith_logs',authors:'authors_logs'};
// Start of the current calendar day in WIB (UTC+7), as a UTC SQLite datetime. created_at is stored in UTC.
// Every "hari ini" figure in admin uses this, so the header chart and the log pages agree and reset at 00:00 WIB.
export const TODAY_WIB_START="datetime('now','+7 hours','start of day','-7 hours')";
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const column=(name,columns)=>columns.has(name)?`COALESCE(CAST(${name} AS TEXT),'')`:"''";
function definitions(db,type) {
  if(!Object.hasOwn(tables,type))throw fail('Jenis log tidak valid.');
  if(type==='khutbah')ensureKhutbahLogSchema(db);
  const table=tables[type],columns=new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c=>c.name));
  const query=column('query',columns),question=column('question',columns),ip=column('ip',columns);
  const page=['visit','activity'].includes(type)?column('path',columns):type==='download'?column('book_title',columns):type==='quran'?"'Surah #' || COALESCE(surah_id,'')":type==='rowa'?"COALESCE(rowa_name,'Perawi') || ' (ID: ' || COALESCE(rowa_id,'') || ')'":['hadith','authors'].includes(type)?
    "CASE WHEN target_id IS NOT NULL AND action IN ('read_book','book_detail','profile') THEN CASE WHEN action='profile' THEN 'Penulis #' ELSE 'Kitab #' END || target_id || CASE WHEN json_valid(context) AND json_extract(CASE WHEN json_valid(context) THEN context ELSE '{}' END,'$.page_id') IS NOT NULL THEN ' · halaman #' || json_extract(CASE WHEN json_valid(context) THEN context ELSE '{}' END,'$.page_id') ELSE '' END ELSE '' END":
    type==='ask'&&columns.has('context_json')?"CASE WHEN json_valid(context_json) AND json_extract(CASE WHEN json_valid(context_json) THEN context_json ELSE '{}' END,'$.source.bookId') IS NOT NULL THEN 'Kitab #' || json_extract(CASE WHEN json_valid(context_json) THEN context_json ELSE '{}' END,'$.source.bookId') || ' · halaman #' || COALESCE(json_extract(CASE WHEN json_valid(context_json) THEN context_json ELSE '{}' END,'$.source.pageId'),'') ELSE '' END":"''";
  // Only groups this log actually records: searches in search logs, questions in Tanya AI logs, pages/books
  // where a page column exists. A group without a source column would always be empty.
  const dimensions={};
  if(columns.has('query'))dimensions.query=`LOWER(TRIM(${query}))`;
  if(columns.has('theme'))dimensions.query=`LOWER(TRIM(COALESCE(theme,'')))`;
  if(columns.has('question'))dimensions.question=`LOWER(TRIM(${question}))`;
  if(type==='hadith'&&columns.has('context'))dimensions.group="COALESCE(NULLIF(TRIM(json_extract(CASE WHEN json_valid(context) THEN context ELSE '{}' END,'$.group_name')),''),NULLIF(TRIM(json_extract(CASE WHEN json_valid(context) THEN context ELSE '{}' END,'$.group')),''),'')";
  if(page!=="''")dimensions.page=`TRIM(${page})`;
  if(columns.has('ip'))dimensions.ip=`TRIM(${ip})`;
  let answeredCond=null,failedCond=null;
  if(type==='ask'){
    const hasMeta=columns.has('meta_json');
    answeredCond=hasMeta
      ? `((json_valid(meta_json) AND json_extract(meta_json, '$.mode') IN ('grounded', 'catalogue')) OR ((meta_json IS NULL OR NOT json_valid(meta_json)) AND NOT (response LIKE '%belum dapat memastikan%' OR response LIKE '%belum menemukan teks%' OR response LIKE '%tidak menemukan teks%' OR response LIKE '%لم أتمكن من التحقق%' OR response LIKE '%لم أجد نصا%' OR TRIM(COALESCE(response, '')) = '')))`
      : `NOT (response LIKE '%belum dapat memastikan%' OR response LIKE '%belum menemukan teks%' OR response LIKE '%tidak menemukan teks%' OR response LIKE '%لم أتمكن من التحقق%' OR response LIKE '%لم أجد نصا%' OR TRIM(COALESCE(response, '')) = '')`;
    failedCond=hasMeta
      ? `((json_valid(meta_json) AND (json_extract(meta_json, '$.mode') = 'no_context' OR json_extract(meta_json, '$.rejection') IS NOT NULL)) OR ((meta_json IS NULL OR NOT json_valid(meta_json)) AND (response LIKE '%belum dapat memastikan%' OR response LIKE '%belum menemukan teks%' OR response LIKE '%tidak menemukan teks%' OR response LIKE '%لم أتمكن من التحقق%' OR response LIKE '%لم أجد نصا%' OR TRIM(COALESCE(response, '')) = '')))`
      : `(response LIKE '%belum dapat memastikan%' OR response LIKE '%belum menemukan teks%' OR response LIKE '%tidak menemukan teks%' OR response LIKE '%لم أتمكن من التحقق%' OR response LIKE '%لم أجد نصا%' OR TRIM(COALESCE(response, '')) = '')`;
  }
  if(type==='khutbah'){
    answeredCond="status='success'";
    failedCond="status IN ('rejected','error')";
  }
  return {table,columns,dimensions,answeredCond,failedCond};
}
function filtersFor(def,raw={}) {
  const value=(key,max=250)=>{const value=raw[key]??'';if(typeof value!=='string'||value.length>max)throw fail('Filter log tidak valid.');return value.trim();};
  const filters={q:value('q',200),dimension:value('dimension',20),value:value('value',2000),action:value('action',40),outcome:value('outcome',20),status:value('status',20),from:value('from',10),to:value('to',10)};
  const conditions=[],params=[];
  if(filters.q){
    const fields=['query','question','response','theme','reason','model','provider','action','path','target','meta_json','book_title','rowa_name','target_name','context','ip','user_agent'].filter(c=>def.columns.has(c));
    conditions.push('('+fields.map(c=>`${c} LIKE ? ESCAPE '\\'`).join(' OR ')+')');
    params.push(...fields.map(()=>'%'+filters.q.replace(/[\\%_]/g,'\\$&')+'%'));
  }
  if(filters.dimension){
    if(!Object.hasOwn(def.dimensions,filters.dimension)||!filters.value)throw fail('Kelompok ringkasan tidak valid.');
    conditions.push(`${def.dimensions[filters.dimension]}=?`);params.push(filters.value);
  } else if(filters.value)throw fail('Pilih jenis kelompok ringkasan.');
  if(filters.action){if(!def.columns.has('action'))throw fail('Filter aktivitas tidak tersedia.');conditions.push('action=?');params.push(filters.action);}
  if(filters.outcome){
    if(!['zero','positive','unknown'].includes(filters.outcome)||!def.columns.has('result_count'))throw fail('Filter hasil tidak tersedia.');
    conditions.push(filters.outcome==='zero'?'result_count=0':filters.outcome==='positive'?'result_count>0':'result_count IS NULL');
  }
  if(filters.status){
    if(!def.answeredCond||!['answered','failed'].includes(filters.status))throw fail('Filter status tidak tersedia.');
    conditions.push(filters.status==='answered'?def.answeredCond:def.failedCond);
  }
  for(const key of ['from','to'])if(filters[key]){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(filters[key])||!Number.isFinite(Date.parse(filters[key]))||new Date(filters[key]).toISOString().slice(0,10)!==filters[key])throw fail('Tanggal filter tidak valid.');
    conditions.push(`created_at ${key==='from'?'>=':'<'} datetime(?, '${key==='from'?'-7 hours':'+17 hours'}')`);params.push(filters[key]);
  }
  if(filters.from&&filters.to&&filters.from>filters.to)throw fail('Rentang tanggal tidak valid.');
  return {filters,conditions,params,where:conditions.length?' WHERE '+conditions.join(' AND '):''};
}
const DAY_MS=86400e3,isoDay=time=>new Date(time).toISOString().slice(0,10);
// Stat cards follow only the date range (WIB, inclusive). With both ends set they are compared with the
// equally long range that ends the day before it; an open-ended range has nothing to compare with.
function statRanges(def,f){
  const {from,to}=f.filters,range=filtersFor(def,{from,to});
  if(!from||!to)return {range,previous:null};
  const start=Date.parse(from),days=Math.round((Date.parse(to)-start)/DAY_MS)+1;
  return {range,previous:filtersFor(def,{from:isoDay(start-days*DAY_MS),to:isoDay(start-DAY_MS)})};
}
function countStats(db,def,scope,cte=''){
  const events=def.table==='tracking_events'?",COALESCE(SUM(event_type='visit'),0) visits_total,COALESCE(SUM(event_type='click'),0) clicks_total":'';
  const outcome=def.answeredCond?`,COALESCE(SUM(CASE WHEN ${def.answeredCond} THEN 1 ELSE 0 END),0) answered,COALESCE(SUM(CASE WHEN ${def.failedCond} THEN 1 ELSE 0 END),0) failed`:'';
  return db.prepare(`${cte} SELECT COUNT(*) total,COUNT(DISTINCT NULLIF(TRIM(ip),'')) unique_ips${events}${outcome} FROM ${def.table}${scope.where}`).get(...scope.params);
}
function readStats(db,def,f,cte=''){
  const {range,previous}=statRanges(def,f);
  const stats=countStats(db,def,range,cte);
  stats.previous=previous?countStats(db,def,previous,cte):null;
  stats.range={from:f.filters.from||null,to:f.filters.to||null,previousFrom:previous?.filters.from??null,previousTo:previous?.filters.to??null};
  return {stats,range};
}
const integer=(value,fallback,max)=>{if(value===undefined)return fallback;if(!/^\d+$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)<1||Number(value)>max)throw fail('Pagination tidak valid.');return Number(value);};

const NON_ADMIN_PATH_SQL="NOT (LOWER(TRIM(COALESCE(path,'')))='/admin' OR LOWER(TRIM(COALESCE(path,''))) LIKE '/admin/%' OR LOWER(TRIM(COALESCE(path,''))) LIKE '/admin?%' OR LOWER(TRIM(COALESCE(path,''))) LIKE '#/admin%')";
function trackingContext(db) {
  ensureVisitTrackingSchema(db);
  const hasUsersRole=Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get())
    && db.prepare("PRAGMA table_info(users)").all().some(c=>c.name==='role');
  const nonAdminUser=hasUsersRole?"(user_id IS NULL OR user_id NOT IN (SELECT id FROM users WHERE LOWER(COALESCE(role,''))='admin'))":'1=1';
  const cte=`WITH tracking_events AS (
    SELECT id,'visit' AS source_table,'visit' AS event_type,'visit' AS action,
      path,'' AS target,NULL AS meta_json,ip,user_agent,user_id,created_at
    FROM visit_logs
    WHERE ${NON_ADMIN_PATH_SQL} AND ${nonAdminUser}
    UNION ALL
    SELECT id,'action' AS source_table,'click' AS event_type,action,
      path,
      COALESCE(NULLIF(TRIM(target),''),CASE WHEN action='qris_view' THEN 'Lihat QRIS' WHEN action='qris_download' THEN 'Unduh QRIS' ELSE '' END) AS target,
      meta_json,ip,user_agent,user_id,created_at
    FROM site_action_logs
    WHERE ${NON_ADMIN_PATH_SQL} AND ${nonAdminUser}
  )`;
  const columns=new Set(['action','path','target','meta_json','ip','user_agent']);
  const dimensions={page:"TRIM(COALESCE(path,''))",target:"TRIM(COALESCE(target,''))",ip:"TRIM(COALESCE(ip,''))"};
  return {cte,nonAdminUser,def:{table:'tracking_events',columns,dimensions,answeredCond:null,failedCond:null}};
}
function trackingFilters(def,raw={}) {
  const f=filtersFor({...def,columns:new Set([...def.columns])},{...raw,action:''});
  const action=typeof raw.action==='string'?raw.action.trim():'';
  if(action.length>40)throw fail('Filter log tidak valid.');
  if(action){
    if(action==='all_clicks'){f.conditions.push("event_type='click'");}
    else {f.conditions.push('action=?');f.params.push(action);}
  }
  f.filters.action=action;
  f.where=f.conditions.length?' WHERE '+f.conditions.join(' AND '):'';
  return f;
}
function readTrackingLogs(db,raw={}) {
  return db.transaction(()=>{
    const {cte,def}=trackingContext(db);
    const f=trackingFilters(def,raw);
    const limit=integer(raw.limit,20,500),requested=integer(raw.page,1,10000000);
    const {stats}=readStats(db,def,f,cte);
    const scope=db.prepare(`${cte} SELECT COUNT(*) total,COALESCE(MAX(id),0) snapshot FROM tracking_events${f.where}`).get(...f.params);
    const page=Math.min(requested,Math.max(1,Math.ceil(scope.total/limit)));
    const data=db.prepare(`${cte} SELECT * FROM tracking_events${f.where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`).all(...f.params,limit,(page-1)*limit);
    const top={};
    for(const [kind,expr] of Object.entries(def.dimensions)){
      const extra=kind==='target'?"event_type='click' AND ":'';
      top[kind]=db.prepare(`${cte} SELECT ${expr} value,COUNT(*) count FROM tracking_events${f.where}${f.where?' AND ':' WHERE '}${extra}${expr}<>'' GROUP BY ${expr} ORDER BY count DESC,value ASC LIMIT 5`).all(...f.params);
    }
    return {data,stats,top,total:scope.total,snapshotId:scope.snapshot,page,limit,filters:f.filters,capabilities:{action:true,outcome:false,status:false}};
  }).deferred();
}
function deleteTrackingLogs(db,body={}) {
  if(!body||typeof body!=='object'||Array.isArray(body))throw fail('Data penghapusan tidak valid.');
  const {cte,nonAdminUser,def}=trackingContext(db);
  if(Array.isArray(body.items)){
    if(body.filters||body.items.length<1||body.items.length>500||body.items.some(item=>!item||!['visit','action'].includes(item.source)||!Number.isSafeInteger(item.id)||item.id<1))throw fail('Pilih 1–500 ID log yang valid.');
    const visitIds=[...new Set(body.items.filter(i=>i.source==='visit').map(i=>i.id))];
    const actionIds=[...new Set(body.items.filter(i=>i.source==='action').map(i=>i.id))];
    return db.transaction(()=>{
      let deleted=0;
      if(visitIds.length)deleted+=db.prepare(`DELETE FROM visit_logs WHERE id IN (${visitIds.map(()=>'?').join(',')})`).run(...visitIds).changes;
      if(actionIds.length)deleted+=db.prepare(`DELETE FROM site_action_logs WHERE id IN (${actionIds.map(()=>'?').join(',')})`).run(...actionIds).changes;
      return {deleted};
    })();
  }
  const f=trackingFilters(def,body.filters);
  if(!body.filters||!f.conditions.length||body.confirm!=='DELETE_MATCHING_LOGS'||!Number.isSafeInteger(body.expectedCount)||body.expectedCount<1)throw fail('Pratinjau dan konfirmasi filter diperlukan.');
  return db.transaction(()=>{
    const count=db.prepare(`${cte} SELECT COUNT(*) n FROM tracking_events${f.where}`).get(...f.params).n;
    if(count!==body.expectedCount)throw fail('Catatan berubah. Muat ulang pratinjau sebelum menghapus.',409);
    const matching=db.prepare(`${cte} SELECT id,source_table FROM tracking_events${f.where}`).all(...f.params);
    const visitIds=matching.filter(r=>r.source_table==='visit').map(r=>r.id);
    const actionIds=matching.filter(r=>r.source_table==='action').map(r=>r.id);
    let deleted=0;
    for(let i=0;i<visitIds.length;i+=500){
      const chunk=visitIds.slice(i,i+500);
      deleted+=db.prepare(`DELETE FROM visit_logs WHERE ${NON_ADMIN_PATH_SQL} AND ${nonAdminUser} AND id IN (${chunk.map(()=>'?').join(',')})`).run(...chunk).changes;
    }
    for(let i=0;i<actionIds.length;i+=500){
      const chunk=actionIds.slice(i,i+500);
      deleted+=db.prepare(`DELETE FROM site_action_logs WHERE ${NON_ADMIN_PATH_SQL} AND ${nonAdminUser} AND id IN (${chunk.map(()=>'?').join(',')})`).run(...chunk).changes;
    }
    return {deleted};
  })();
}

export function readAdminLogs(db,type,raw={}) {
  if(type==='tracking')return readTrackingLogs(db,raw);
  return db.transaction(()=>{
  const def=definitions(db,type),f=filtersFor(def,raw);
  const limit=integer(raw.limit,20,500),requested=integer(raw.page,1,10000000);
  const {stats,range}=readStats(db,def,f);
  if(type==='search'){
    const iv=db.prepare(`WITH ordered AS (
      SELECT (julianday(created_at) - LAG(julianday(created_at)) OVER (ORDER BY created_at ASC, id ASC)) * 86400.0 AS diff_sec
      FROM ${def.table}
      WHERE created_at IS NOT NULL AND julianday(created_at) IS NOT NULL${range.conditions.map(c=>' AND '+c).join('')}
    )
    SELECT COUNT(*) AS count, MIN(diff_sec) AS min_sec, MAX(diff_sec) AS max_sec, AVG(diff_sec) AS avg_sec
    FROM ordered
    WHERE diff_sec IS NOT NULL AND diff_sec >= 0`).get(...range.params);
    stats.interval=iv&&iv.count>0
      ? {count:iv.count,minSeconds:Math.round(iv.min_sec),maxSeconds:Math.round(iv.max_sec),avgSeconds:Math.round(iv.avg_sec)}
      : {count:0,minSeconds:null,maxSeconds:null,avgSeconds:null};
  }
  const scope=db.prepare(`SELECT COUNT(*) total,COALESCE(MAX(id),0) snapshot FROM ${def.table}${f.where}`).get(...f.params);
  const page=Math.min(requested,Math.max(1,Math.ceil(scope.total/limit)));
  const data=db.prepare(`SELECT * FROM ${def.table}${f.where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...f.params,limit,(page-1)*limit);
  const top={};
  for(const [kind,expr] of Object.entries(def.dimensions)){
    top[kind]=db.prepare(`SELECT ${expr} value,COUNT(*) count FROM ${def.table}${f.where}${f.where?' AND ':' WHERE '} ${expr}<>'' GROUP BY ${expr} ORDER BY count DESC,value ASC LIMIT 5`).all(...f.params);
  }
  return {data,stats,top,total:scope.total,snapshotId:scope.snapshot,page,limit,filters:f.filters,capabilities:{action:def.columns.has('action'),outcome:def.columns.has('result_count'),status:Boolean(def.answeredCond)}};
  }).deferred();
}

export function deleteAdminLogs(db,type,body={}) {
  if(type==='tracking')return deleteTrackingLogs(db,body);
  const def=definitions(db,type);
  if(!body||typeof body!=='object'||Array.isArray(body))throw fail('Data penghapusan tidak valid.');
  if(Array.isArray(body.ids)){
    if(body.filters||body.ids.length<1||body.ids.length>500||body.ids.some(id=>!Number.isSafeInteger(id)||id<1))throw fail('Pilih 1–500 ID log yang valid.');
    const ids=[...new Set(body.ids)];
    return db.transaction(()=>({deleted:db.prepare(`DELETE FROM ${def.table} WHERE id IN (${ids.map(()=>'?').join(',')})`).run(...ids).changes}))();
  }
  const f=filtersFor(def,body.filters);
  if(!body.filters||!f.conditions.length||body.confirm!=='DELETE_MATCHING_LOGS'||!Number.isSafeInteger(body.throughId)||body.throughId<1||!Number.isSafeInteger(body.expectedCount)||body.expectedCount<1)throw fail('Pratinjau dan konfirmasi filter diperlukan.');
  const where=f.where+' AND id<=?';
  return db.transaction(()=>{
    const count=db.prepare(`SELECT COUNT(*) n FROM ${def.table}${where}`).get(...f.params,body.throughId).n;
    if(count!==body.expectedCount)throw fail('Catatan berubah. Muat ulang pratinjau sebelum menghapus.',409);
    return {deleted:db.prepare(`DELETE FROM ${def.table}${where}`).run(...f.params,body.throughId).changes};
  })();
}

export function registerAdminLogs(app,{getStateDb,requireAdmin,isBusy=()=>false}) {
  app.get('/api/admin/logs/:type',requireAdmin,(req,res)=>{
    res.set('Cache-Control','no-store');
    try{res.json(readAdminLogs(getStateDb(),req.params.type,req.query));}catch(e){res.status(e.status||503).json({error:e.status?e.message:'Riwayat log belum dapat dimuat.'});}
  });
  app.delete('/api/admin/logs/:type',requireAdmin,(req,res)=>{
    res.set('Cache-Control','no-store');
    if(isBusy())return res.status(409).json({error:'Tunggu pembaruan atau transfer database selesai.'});
    try{res.json(deleteAdminLogs(getStateDb(),req.params.type,req.body));}catch(e){res.status(e.status||503).json({error:e.status?e.message:'Log belum dapat dihapus.'});}
  });
}
