import {renderMarkdown} from '../lib/ai-markdown';
import type {AiPageSource,AiIntent,AiRequest,AiHistoryItem} from '../lib/ai-source';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { webAPI } from '../api';
import { AI_SESSION_KEY, readAiSession } from '../lib/ai-session';
import {aiFailureMessage} from '../lib/ai-errors';
import { Send, Bot, User, BookOpen, AlertCircle, X, Copy, Check, ThumbsUp, ThumbsDown } from 'lucide-react';

interface Message {
  role: 'user' | 'ai' | 'error';
  content: string;
  logId?: number;
  feedback?: 1 | -1;
  references?: Array<{bkid: number, title: string, juz: number | string | null, page: number | string | null; pageId?: number | null; excerpt?: string}>;
}

const FOLLOWUP_SUGGESTIONS = [
  'Apa dalilnya?',
  'Bagaimana pendapat mazhab lain dalam masalah ini?',
  'Apa syarat dan ketentuannya?',
];

export default function AskAI({ openBook, initialQuestion = '', questionVersion = 0, initialSource, initialIntent, initialPreviousQuestions, onBusyChange, redirectNotice = '', onCancelRedirect, inputRef, compactBack }: { inputRef: React.RefObject<HTMLInputElement | null>; compactBack?: React.ReactNode; openBook: (id: number, pageId?: number) => void; initialSource?:AiPageSource; initialIntent?:AiIntent; initialPreviousQuestions?:string[]; initialQuestion?: string; questionVersion?: number; onBusyChange?: (busy:boolean)=>void; redirectNotice?: string; onCancelRedirect?: () => void }) {
  const [restored] = useState(() => readAiSession(sessionStorage));
  const welcome: Message[] = [
    { role: "ai", content: "Assalamu'alaikum. Saya Maktabah Bot, asisten AI Anda. Tanyakan apa saja seputar ilmu agama, dan saya akan mencarikannya di dalam ribuan kitab database ini." }
  ];
  const [messages, setMessages] = useState<Message[]>(restored.messages.length ? restored.messages : welcome);
  const messagesRef=useRef(messages);
  messagesRef.current=messages;
  const [available, setAvailable] = useState<boolean | null>(null);
  const [availabilityMessage,setAvailabilityMessage]=useState('');
  const [input, setInput] = useState<string>(initialQuestion || restored.input);
  const [source,setSource]=useState<AiPageSource|undefined>(initialSource || restored.source);
  const [intent,setIntent]=useState<AiIntent>(initialIntent || restored.intent || 'explain');
  const [categoryId,setCategoryId]=useState<number|undefined>(restored.categoryId);
  const [categories,setCategories]=useState<Array<{id:number;name:string}>>([]);
  const [progress,setProgress]=useState('');
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const failedRequest=useRef<{q:string;options:AiRequest}|null>(null);
  const [loading, setLoading] = useState(false);
  const [recentQuestions, setRecentQuestions] = useState<AiHistoryItem[]>([]);
  const [showNotice, setShowNotice] = useState(true);
  useEffect(() => { if (redirectNotice) setShowNotice(true); }, [redirectNotice]);
  const lastQuestion = useRef('');
  const requestActive = useRef(false);
  const handledQuestionVersion = useRef(0);
  useEffect(() => {
    try { sessionStorage.setItem(AI_SESSION_KEY,JSON.stringify({messages,input,source,intent,categoryId,pending:loading,lastQuestion:lastQuestion.current})); } catch {}
  },[messages,input,source,intent,categoryId,loading]);
  useEffect(() => { onBusyChange?.(loading); },[loading,onBusyChange]);
  const endRef = useRef<HTMLDivElement>(null);
  const compact = Boolean(compactBack);
  useEffect(() => {
    if (initialQuestion) setInput(initialQuestion);
    if(questionVersion>0 && initialQuestion){setSource(initialSource);setIntent(initialIntent || 'explain');}
    if (initialQuestion) inputRef.current?.focus({ preventScroll: true });
  }, [initialQuestion, questionVersion, initialSource, initialIntent, inputRef]);

  useEffect(() => {
    let disposed=false;let controller:AbortController|null=null;
    const refresh=async()=>{
      controller?.abort();controller=new AbortController();
      try {
        const r=await fetch('/api/ai/status',{cache:'no-store',signal:controller.signal});
        if(!r.ok)throw new Error('status');
        const data=await r.json();
        if(!disposed){setAvailable(data.available===true);setAvailabilityMessage(data.message || (data.available?'':'Tanya AI belum tersedia. Silakan coba lagi nanti.'));}
      } catch {if(!disposed && !controller?.signal.aborted){setAvailable(false);setAvailabilityMessage('Status Tanya AI belum dapat diperiksa. Memeriksa kembali secara otomatis…');}}
    };
    const visible=()=>{if(document.visibilityState!=='hidden')void refresh();};
    void refresh();const interval=setInterval(visible,5000);document.addEventListener('visibilitychange',visible);
    webAPI.getRecentQuestions().then(res => {
      if (res.data) setRecentQuestions(res.data);
    }).catch(() => {});
    webAPI.getCategories().then(res => {
      if (!disposed && Array.isArray(res?.data)) setCategories(res.data);
    }).catch(() => {});
    return()=>{disposed=true;controller?.abort();clearInterval(interval);document.removeEventListener('visibilitychange',visible);};
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendQuestion = useCallback(async (question:string,options:AiRequest={}) => {
    const q = question.trim();
    if (!q || requestActive.current || available !== true) return;
    const requestOptions={...options,previousQuestions:options.previousQuestions??messagesRef.current.filter(message=>message.role==='user').slice(-4).map(message=>message.content.slice(0,1500))};
    // A ref closes the gap before React renders loading=true (double clicks/effect replay).
    requestActive.current = true;
    lastQuestion.current = q;
    setInput('');
    setMessages(prev => [...prev, { role: 'user', content: q }]);
    setLoading(true);setProgress('Memeriksa permintaan…');failedRequest.current=null;

    try {
      const res = await webAPI.askAI(q,requestOptions,setProgress);
      webAPI.getRecentQuestions().then(data => { if (data.data) setRecentQuestions(data.data); }).catch(() => {});
      if (res.status === 'success') {
        setMessages(prev => [...prev, { role: "ai", content: res.answer, references: res.references, ...(Number.isSafeInteger(res.logId) ? { logId: res.logId } : {}) }]);
      } else {
        setMessages(prev => [...prev, { role: 'error', content: res.message || 'Terjadi kesalahan sistem.' }]);
        failedRequest.current={q,options:requestOptions};setInput(current=>current || q);
      }
    } catch (err: any) {
      if(err.status===409){setAvailable(false);setAvailabilityMessage(aiFailureMessage(err));}
      setMessages(prev => [...prev, { role: 'error', content: aiFailureMessage(err) }]);
      failedRequest.current={q,options:requestOptions};setInput(current=>current || q);
    }
    finally {
      requestActive.current = false;
      setLoading(false);
    }
  },[available]);

  useEffect(() => {
    if (!initialQuestion.trim() || questionVersion <= handledQuestionVersion.current || loading || requestActive.current || available !== true) return;
    // Only an explicit history click creates a new version. Opening the tab or restoring
    // a saved conversation must never resend a question or duplicate a provider request.
    handledQuestionVersion.current = questionVersion;
    void sendQuestion(initialQuestion,{...(initialSource?{source:initialSource,intent:initialIntent || 'explain'}:{}),previousQuestions:initialPreviousQuestions||[]});
  },[initialQuestion,questionVersion,initialSource,initialIntent,initialPreviousQuestions,loading,available,sendQuestion]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input,source?{source,intent}:(categoryId?{categoryId}:{}));
  };

  const copyAnswer = async (m: Message, idx: number) => {
    const refsText = m.references?.length
      ? '\n\nReferensi Kitab:\n' + m.references.map((r, rIdx) => `[${rIdx + 1}] ${r.title}${r.pageId == null ? ' (Katalog)' : ` — Juz ${r.juz ?? '—'}, Hal. ${r.page ?? '—'}`}`).join('\n')
      : '';
    try {
      await navigator.clipboard.writeText(`${m.content}${refsText}`);
      setCopiedIndex(idx);
      setTimeout(() => setCopiedIndex(current => current === idx ? null : current), 2000);
    } catch { /* Clipboard may be unavailable in restricted contexts. */ }
  };

  const handleFeedback = async (idx: number, logId: number, rating: 1 | -1) => {
    const current = messagesRef.current[idx]?.feedback;
    const nextRating = current === rating ? null : rating;
    setMessages(prev => prev.map((msg, mIdx) => mIdx === idx ? { ...msg, feedback: nextRating ?? undefined } : msg));
    try {
      await webAPI.sendAiFeedback(logId, nextRating);
    } catch { /* Non-blocking feedback update. */ }
  };

  const availabilityNotice = available !== true && (
    <p role="status" className="bg-amber-50 text-amber-900 text-sm p-4 border-b">
      {available === null ? 'Memeriksa ketersediaan Tanya AI…' : availabilityMessage}
    </p>
  );

  return (
    <div className={`flex flex-col bg-gray-50 max-w-4xl mx-auto w-full border-x border-gray-200 ${compact ? 'h-full min-h-0' : 'h-[calc(100dvh-150px)] xl:h-[calc(100dvh-140px)] min-h-[22rem]'}`}>
      
      {/* Header */}
      {!compact && <div className="bg-white p-4 border-b border-gray-200 flex items-center gap-3 shrink-0 shadow-sm">
        <div className="bg-emerald-100 p-2 rounded-full text-emerald-600">
          <Bot size={24} />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 className="font-bold text-gray-800 text-lg">Tanya AI Maktabah</h2>
            <span className="inline-flex rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-sm font-bold text-amber-950">Masa Percobaan</span>
          </div>
          <p className="text-xs text-gray-500">Gemini AI + Rujukan Kitab Perpustakaan</p>
        </div>
      </div>}

      {!compact && redirectNotice && showNotice && (
        <div role="status" className="bg-emerald-50 border-b border-emerald-200 px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-sm">
          <div className="flex items-center gap-2 text-emerald-900">
            <Bot size={18} className="text-emerald-700 shrink-0" />
            <span>Pencarian <strong>"{redirectNotice}"</strong> terdeteksi sebagai pertanyaan dan otomatis dialihkan ke Tanya AI.</span>
          </div>
          <div className="flex items-center gap-3">
            {onCancelRedirect && (
              <button
                type="button"
                onClick={onCancelRedirect}
                className="text-xs font-semibold text-emerald-800 hover:text-emerald-950 underline shrink-0 text-left sm:text-right cursor-pointer"
              >
                Tetap cari di katalog buku biasa &rarr;
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowNotice(false)}
              className="text-emerald-600 hover:text-emerald-800 p-1 rounded-lg cursor-pointer"
              title="Tutup pemberitahuan"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}
      {!compact && availabilityNotice}
      {!compact && loading && initialQuestion.trim() && questionVersion > handledQuestionVersion.current && <p role="status" className="bg-emerald-50 text-emerald-800 text-sm p-4 border-b">Pertanyaan yang dipilih akan dikirim otomatis setelah jawaban sebelumnya selesai.</p>}
      <div className={`flex shrink-0 items-center gap-2 bg-white border-b py-2 ${compact ? 'px-3' : 'flex-wrap justify-between px-4'}`}>
        {compact && <div className="shrink-0">{compactBack}</div>}
        {!source && categories.length > 0 ? (
          <div className="flex items-center gap-2 min-w-0">
            {!compact && <label htmlFor="ai-category-filter" className="text-xs font-medium text-gray-600 shrink-0">Cakupan:</label>}
            <select
              id="ai-category-filter"
              aria-label="Filter kategori kitab"
              disabled={loading}
              value={categoryId ?? ''}
              onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : undefined)}
              dir="auto"
              className="min-w-0 max-w-[220px] sm:max-w-xs truncate rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs text-gray-700 focus:border-[var(--app-primary)] focus:outline-none disabled:opacity-50"
            >
              <option value="">Semua Kategori Kitab</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>
            {!compact && categoryId !== undefined && (
              <button
                type="button"
                disabled={loading}
                onClick={() => setCategoryId(undefined)}
                className="text-xs text-emerald-700 hover:text-emerald-900 underline shrink-0 disabled:opacity-40"
              >
                Reset
              </button>
            )}
          </div>
        ) : <span />}
        {!compact && <button type="button" disabled={loading} onClick={() => { if (messages.length>1 && !window.confirm('Mulai percakapan baru? Percakapan pada sesi ini akan dikosongkan.')) return; setMessages(welcome); setInput(''); setSource(undefined); setCategoryId(undefined); }} className="text-sm font-semibold text-emerald-700 disabled:opacity-40">Percakapan baru</button>}
      </div>
      {!compact && source && <section aria-label="Halaman sumber" className="bg-emerald-50 border-b border-emerald-200 px-4 py-3 text-sm shrink-0 max-h-44 overflow-y-auto">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold text-emerald-900" dir="auto">{source.title}</p><p className="text-xs text-emerald-800">Jilid {source.part ?? '—'} · Halaman {source.page ?? '—'} · {source.text?'Teks pilihan':'Seluruh halaman'}</p></div><button type="button" disabled={loading} onClick={()=>setSource(undefined)} className="min-h-11 px-2 text-emerald-800 underline disabled:opacity-40">Lepas sumber</button></div>
        {source.text && <p dir="auto" className="truncate mt-1">{source.text}</p>}
        <label className="flex items-center gap-2 mt-2">Tindakan <select aria-label="Tindakan halaman" value={intent} disabled={loading} onChange={e=>setIntent(e.target.value as AiIntent)} className="rounded-lg border border-emerald-300 bg-white p-2"><option value="explain">Jelaskan</option><option value="translate">Terjemahkan</option></select></label>
      </section>}
      {/* Messages */}
      <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-6 ${compact ? 'p-3' : 'p-4 md:p-6'}`}>
        {compact && availabilityNotice}
        {messages.map((m, i) => (
          <div key={i} className={`flex gap-3 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
            <div className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${m.role === 'user' ? 'bg-[var(--app-primary)] text-white' : m.role === 'error' ? 'bg-red-100 text-red-500' : 'bg-emerald-100 text-emerald-600'}`}>
              {m.role === 'user' ? <User size={16} /> : m.role === 'error' ? <AlertCircle size={16} /> : <Bot size={16} />}
            </div>
            
            <div className={`max-w-[85%] md:max-w-[75%] rounded-2xl px-4 py-3 shadow-sm ${m.role === 'user' ? 'bg-[var(--app-primary)] text-white rounded-tr-none' : m.role === 'error' ? 'bg-red-50 border border-red-100 text-red-700 rounded-tl-none' : 'bg-white border border-gray-100 text-gray-800 rounded-tl-none'}`}>
              <div
                className="leading-relaxed text-[15px] prose prose-sm max-w-none"
                dir="auto"
                style={m.role === 'ai' ? { fontFamily: 'var(--arabic-font)' } : {}}
                dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }}
              />
              
              {m.role==='error' && i===messages.length-1 && <div className="flex flex-wrap gap-2 mt-3">
                {failedRequest.current && <button type="button" disabled={loading || available!==true} onClick={()=>{const failed=failedRequest.current;if(failed){setSource(failed.options.source);setIntent(failed.options.intent || 'explain');void sendQuestion(failed.q,failed.options);}}} className="min-h-11 rounded-lg border border-red-300 px-3 font-semibold disabled:opacity-40">Coba lagi</button>}
                <button type="button" disabled={loading} onClick={()=>inputRef.current?.focus()} className="min-h-11 rounded-lg px-3 underline">Ubah pertanyaan</button>
              </div>}
              {m.references && m.references.length > 0 && (
                <div className="mt-4 pt-4 border-t border-gray-100 space-y-2">
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Referensi Kitab:</p><p className="text-xs text-gray-500">Periksa penjelasan dengan teks sumber melalui tautan di bawah.</p>
                  {m.references.map((ref, idx) => (
                    <button 
                      key={idx}
                      onClick={() => openBook(ref.bkid, ref.pageId ?? undefined)}
                      className="w-full text-left bg-gray-50 hover:bg-emerald-50 border border-gray-200 hover:border-emerald-200 p-2 rounded-lg text-sm flex items-start gap-2 transition-colors"
                    >
                      <BookOpen size={16} className="shrink-0 mt-0.5 text-emerald-600" />
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-gray-700 truncate" dir="auto">[{idx + 1}] {ref.title}</p>
                        <p className="text-xs text-gray-500">{ref.pageId == null ? 'Informasi katalog kitab' : `Juz ${ref.juz ?? '—'} • Halaman ${ref.page ?? '—'}`}</p>
                        {ref.excerpt && ref.pageId != null && <p className="text-xs text-gray-600 mt-1" dir="auto">{ref.excerpt.slice(0, 240)}…</p>}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {m.role === 'ai' && i > 0 && (
                <div className="mt-3 pt-2.5 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                  <button
                    type="button"
                    onClick={() => void copyAnswer(m, i)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-gray-100 hover:text-gray-700 transition-colors cursor-pointer"
                  >
                    {copiedIndex === i ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                    <span>{copiedIndex === i ? 'Tersalin' : 'Salin jawaban'}</span>
                  </button>
                  {m.logId && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleFeedback(i, m.logId!, 1)}
                        aria-pressed={m.feedback === 1}
                        aria-label="Jawaban membantu"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${m.feedback === 1 ? 'bg-emerald-50 border-emerald-300 text-emerald-700 font-semibold' : 'border-transparent hover:bg-gray-100 text-gray-500'}`}
                      >
                        <ThumbsUp size={13} />
                        <span>Membantu</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleFeedback(i, m.logId!, -1)}
                        aria-pressed={m.feedback === -1}
                        aria-label="Jawaban kurang tepat"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${m.feedback === -1 ? 'bg-rose-50 border-rose-300 text-rose-700 font-semibold' : 'border-transparent hover:bg-gray-100 text-gray-500'}`}
                      >
                        <ThumbsDown size={13} />
                        <span>Kurang tepat</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {m.role === 'ai' && i === messages.length - 1 && !loading && available === true && !source && m.references && m.references.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {FOLLOWUP_SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void sendQuestion(suggestion, categoryId ? { categoryId } : {})}
                      className="text-xs bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-3 py-1.5 rounded-full transition-colors cursor-pointer"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        
        {messages.length === 1 && (
          <div className="flex gap-3">
            <div className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center bg-transparent"></div>
            <div className="max-w-[85%] md:max-w-[75%]">
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 ml-1">Pertanyaan Terakhir Anda:</p>
              {recentQuestions.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {recentQuestions.map((rq, idx) => (
                    <button 
                      key={idx}
                      onClick={() => { setSource(rq.source);setIntent(rq.intent || 'explain');setCategoryId(rq.source ? undefined : rq.categoryId);void sendQuestion(rq.query,{...(rq.source?{source:rq.source,intent:rq.intent || 'explain'}:(rq.categoryId?{categoryId:rq.categoryId}:{})),previousQuestions:rq.previousQuestions||[]}); }}
                      disabled={loading || available !== true}
                      className="bg-white hover:bg-emerald-50 hover:text-emerald-700 text-gray-600 border border-gray-200 hover:border-emerald-200 px-4 py-2 rounded-full text-sm transition-all shadow-sm"
                      dir="auto"
                    >
                      {rq.query}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-400 italic ml-1">Belum ada riwayat pertanyaan Anda di browser ini.</p>
              )}
            </div>
          </div>
        )}
        {loading && (
          <div className="flex gap-3" role="status" aria-live="polite">
            <div className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center bg-emerald-100 text-emerald-600">
              <Bot size={16} />
            </div>
            <div className="bg-white border border-emerald-100 rounded-2xl rounded-tl-none px-4 py-3 shadow-sm flex items-center gap-3">
              <div className="flex gap-1">
                <div className="w-2 h-2 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <div className="w-2 h-2 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <div className="w-2 h-2 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
              <span className="text-sm text-emerald-700 italic">{progress || 'Memeriksa permintaan…'}</span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input */}
      <form onSubmit={handleSubmit} className="shrink-0 p-3 md:p-4 bg-white border-t border-gray-200">
        <div className="relative flex items-center">
          <input 
            ref={inputRef}
            data-keyboard-lift="off"
            type="text" 
            maxLength={1500}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
            placeholder="Tanya soal fiqih, hadits, atau akidah..."
            className="w-full bg-gray-100 border-transparent focus:bg-white focus:border-[var(--app-primary)] focus:ring-2 focus:ring-[var(--app-primary)]/20 rounded-full py-3 md:py-4 pl-6 pr-14 text-base outline-none transition-all disabled:opacity-50"
          />
          <button 
            type="submit"
            aria-label="Kirim pertanyaan"
            disabled={input.trim().length < 2 || loading || available !== true}
            className="absolute right-2 w-10 h-10 md:w-12 md:h-12 bg-[var(--app-primary)] hover:bg-[var(--app-primary-hover)] text-white rounded-full flex items-center justify-center transition-transform active:scale-95 disabled:opacity-50 disabled:active:scale-100"
          >
            <Send size={18} className={input.trim() && !loading ? "translate-x-0.5" : ""} />
          </button>
        </div>
        {!compact && <p className="text-[10px] text-center text-gray-400 mt-2">AI dapat membuat kesalahan. Selalu periksa kembali rujukan aslinya.</p>}
      </form>
    </div>
  );
}
