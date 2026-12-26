import {readAiResponse} from './lib/ai-stream.ts';
import type {AiRequest} from './lib/ai-source';
import {userAuthHeaders} from './lib/user-auth.ts';
export interface ShortBookMatch {
  bkid: number;
  bk: string | null;
  cat: number | null;
  cat_name: string;
  characters: number;
  pages: number;
  editable: boolean;
}

const API_BASE = '/api'; // Use relative path for production (served by Express) or proxy in dev
import {scopeParams,type SearchScope} from './lib/search-scope.ts';

async function fetchAPI(endpoint: string, signal?:AbortSignal) {
  const headers = userAuthHeaders();
  const res = await fetch(`${API_BASE}${endpoint}`,{signal,...(Object.keys(headers).length?{headers}:{})});
  if (!res.ok) {
    let errText = `${res.status}`;
    try {
        const errObj = await res.clone().json();
        errText = errObj.error || errObj.message || errText;
    } catch (e) {}
    throw new Error(`API error: ${errText}`);
  }
  return res.json();
}

async function fetchQuran(endpoint:string,signal?:AbortSignal) {
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  const timer=setTimeout(cancel,20000);
  signal?.addEventListener('abort',cancel,{once:true});
  if(signal?.aborted)cancel();
  try {return await fetchAPI(endpoint,controller.signal);}
  finally {clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}

const deletionStorageKey = 'maktabah-pending-deletion';
const rememberDeletion = (id: string | null) => {
  try { if (id) localStorage.setItem(deletionStorageKey, id); else localStorage.removeItem(deletionStorageKey); } catch {}
};
async function waitForDeletion(token: string, job: any, onProgress?: (message: string) => void): Promise<any> {
  if (!job?.id) return job;
  rememberDeletion(job.id);
  while (job.status === 'running') {
    const progress = job.progress;
    onProgress?.(progress?.totalBooks !== undefined
      ? `Sedang menghapus: ${progress.booksDone} dari ${progress.totalBooks} kitab, ${progress.pagesDone} halaman diproses. Menunggu transaksi selesai…`
      : 'Penghapusan berjalan di latar belakang. Mohon tunggu…');
    await new Promise(resolve => setTimeout(resolve, 1500));
    try {
      const response = await fetch(`${API_BASE}/admin/deletion-jobs/${job.id}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
      if (response.status === 401) throw new Error('401');
      if (response.status === 404) throw new Error('Status penghapusan tidak ditemukan. Muat ulang daftar sebelum mencoba lagi.');
      if (!response.ok) { onProgress?.('Koneksi status terganggu. Penghapusan di server mungkin masih berjalan; mencoba memantau kembali…'); continue; }
      job = await response.json();
    } catch (error: any) {
      if (error.message === '401' || error.message.includes('tidak ditemukan')) throw error;
      onProgress?.('Koneksi terputus. Penghapusan di server mungkin masih berjalan; mencoba memantau kembali…');
    }
  }
  rememberDeletion(null);
  if (job.status !== 'done') throw new Error(job.error || 'Penghapusan dibatalkan.');
  return { success: true, deleted: job.deleted };
}

export const webAPI = {
  scopeCatalogue:(q:string,ids:string,excluded:string,signal?:AbortSignal)=>fetchAPI(`/search-scope?${new URLSearchParams({q,ids,excluded})}`,signal),
  scopeBooks:(category:number,q:string,filter:string,page:number,signal?:AbortSignal)=>fetchAPI(`/search-scope/books?${new URLSearchParams({category:String(category),q,filter,page:String(page)})}`,signal),
  searchSuggestions: (query:string, mode:'text'|'title', categories:string, signal?:AbortSignal,scope?:SearchScope) =>
    fetchAPI(`/search-suggestions?${new URLSearchParams({q:query,mode,cat_id:categories,...(scope?scopeParams(scope):{})})}`, signal),
  resumeDeletion: async (token: string, onProgress: (message: string) => void) => {
    let id;
    try { id = localStorage.getItem(deletionStorageKey); } catch {}
    return id ? waitForDeletion(token, { id, status: 'running' }, onProgress) : null;
  },

  // ===== ADMIN AUTH =====
  adminLogin: async (credentials: any) => {
    const res = await fetch(`${API_BASE}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Login belum berhasil. Silakan coba lagi.');
    return data;
  },

  getAdminStats: async (token: string) => {
    const res = await fetch(`${API_BASE}/admin/stats`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  },

  getAdminShortBooks: async (token: string, threshold: number, page: number, signal?: AbortSignal):
    Promise<{ data: ShortBookMatch[]; total: number; page: number; limit: number }> => {
    const params = new URLSearchParams({ threshold: String(threshold), page: String(page) });
    const requestSignal = AbortSignal.any([AbortSignal.timeout(330_000), ...(signal ? [signal] : [])]);
    for (;;) {
      const res = await fetch(`${API_BASE}/admin/short-books?${params}`, { headers: { Authorization: `Bearer ${token}` }, signal: requestSignal });
      if (res.status === 401) throw new Error('401');
      const result = await res.json();
      if (res.status === 202) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        continue;
      }
      if (!res.ok) throw new Error(result.error || 'Gagal memuat daftar kitab.');
      return result;
    }
  },

  // ===== ADMIN CATEGORIES =====
  createAdminCategory: async (token: string, name: string) => {
    const res = await fetch(`${API_BASE}/admin/categories`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    if (res.status === 401) throw new Error('401');
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error || 'Gagal menambah kategori.');
    return json;
  },
  getAdminCategories: async (token: string) => {
    const res = await fetch(`${API_BASE}/admin/categories`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  },
  updateAdminCategory: async (token: string, id: number, data: any) => {
    const res = await fetch(`${API_BASE}/admin/category/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify(data)
    });
    if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `${res.status}`); }
    return res.json();
  },
  deleteAdminCategory: async (token: string, id: number, onProgress?: (message: string) => void) => {
    const res = await fetch(`${API_BASE}/admin/category/${id}`, {
      method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `${res.status}`); }
    return waitForDeletion(token, await res.json(), onProgress);
  },
  mergeCategories: async (token: string, data: { sourceCategoryIds: number[]; targetCategoryId?: number | null; newCategoryName?: string; deleteSourceCategories?: boolean }) => {
    const res = await fetch(`${API_BASE}/admin/categories/merge`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `${res.status}`); }
    return res.json();
  },
  bulkDeleteCategories: async (token: string, categoryIds: number[], onProgress?: (message: string) => void) => {
    const res = await fetch(`${API_BASE}/admin/categories/bulk-delete`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ categoryIds }),
    });
    if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `${res.status}`); }
    return waitForDeletion(token, await res.json(), onProgress);
  },
  // ===== ADMIN SUBMISSIONS =====
  getFeedback: async (token: string, page = 1, limit = 20) => { const r = await fetch(`${API_BASE}/admin/feedback?page=${page}&limit=${limit}`, { headers: { 'Authorization': `Bearer ${token}` } }); return r.json(); },
  deleteFeedback: async (token: string, id: number) => { const r = await fetch(`${API_BASE}/admin/feedback/${id}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } }); return r.json(); },
  getBookRequests: async (token: string, page = 1, limit = 20) => { const r = await fetch(`${API_BASE}/admin/book-requests?page=${page}&limit=${limit}`, { headers: { 'Authorization': `Bearer ${token}` } }); return r.json(); },
  updateBookRequestStatus: async (token: string, id: number, status: string) => { const r = await fetch(`${API_BASE}/admin/book-request/${id}`, { method: 'PUT', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) }); return r.json(); },
  deleteBookRequest: async (token: string, id: number) => { const r = await fetch(`${API_BASE}/admin/book-request/${id}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } }); return r.json(); },
  getBookSubmissions: async (token: string, page = 1, limit = 20) => { const r = await fetch(`${API_BASE}/admin/book-submissions?page=${page}&limit=${limit}`, { headers: { 'Authorization': `Bearer ${token}` } }); return r.json(); },
  downloadBookSubmission: async (token: string, id: number, fallbackName?: string) => {
    const res = await fetch(`${API_BASE}/admin/book-submission/${id}/download`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (res.status === 401) throw new Error('401');
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(err?.error || `Gagal mengunduh file (HTTP ${res.status})`);
    }
    const blob = await res.blob();
    const disp = res.headers.get('content-disposition') || '';
    const utf8Match = disp.match(/filename\*=UTF-8''([^;]+)/i);
    const plainMatch = disp.match(/filename="([^"]+)"/i);
    let fileName = fallbackName || `submission-${id}`;
    if (utf8Match?.[1]) {
      try { fileName = decodeURIComponent(utf8Match[1]); } catch {}
    } else if (plainMatch?.[1]) {
      fileName = plainMatch[1];
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  updateBookSubmissionStatus: async (token: string, id: number, status: string) => { const r = await fetch(`${API_BASE}/admin/book-submission/${id}`, { method: 'PUT', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) }); return r.json(); },
  deleteBookSubmission: async (token: string, id: number) => { const r = await fetch(`${API_BASE}/admin/book-submission/${id}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } }); return r.json(); },

  // ===== ADMIN BOOKS =====
  createAdminBook: async (token: string, data: { title: string; catId: number; author?: string; inf?: string; initialPart?: number | string; initialPage?: number | string; initialNass?: string }) => {
    const res = await fetch(`${API_BASE}/admin/books`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (res.status === 401) throw new Error('401');
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error || 'Gagal menambah kitab.');
    return json;
  },
  getAdminBooks: async (token: string, page = 1, query = '', catId?: number, limit = 30) => {
    let url = `${API_BASE}/admin/books?page=${page}&limit=${limit}`;
    if (query) url += `&q=${encodeURIComponent(query)}`;
    if (catId !== undefined) url += `&cat=${catId}`;
    const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  },
  updateAdminBook: async (token: string, bookId: number, data: any) => {
    const res = await fetch(`${API_BASE}/admin/book/${bookId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify(data)
    });
    if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `${res.status}`); }
    return res.json();
  },
  
  bulkMoveBooks: async (token: string, bookIds: number[], newCategoryId: number) => {
    const res = await fetch(`${API_BASE}/admin/books/bulk-move`, {
      method: 'PUT',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookIds, newCategoryId })
    });
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  },
  bulkDeleteBooks: async (token: string, bookIds: number[], onProgress?: (message: string) => void) => {
    const res = await fetch(`${API_BASE}/admin/books/bulk-delete`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookIds })
    });
    if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `${res.status}`); }
    return waitForDeletion(token, await res.json(), onProgress);
  },
  deleteAdminBook: async (token: string, bookId: number, onProgress?: (message: string) => void) => {
    const res = await fetch(`${API_BASE}/admin/book/${bookId}`, {
      method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `${res.status}`); }
    return waitForDeletion(token, await res.json(), onProgress);
  },

  // ===== ADMIN PAGES =====
  createAdminPage: async (token: string, bookId: number, data: { part: number | string; page: number | string; nass: string }) => {
    const res = await fetch(`${API_BASE}/admin/book/${bookId}/pages`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (res.status === 401) throw new Error('401');
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error || 'Gagal menambah halaman.');
    return json;
  },
  getAdminBookPages: async (token: string, bookId: number, page = 1, limit = 20) => {
    const res = await fetch(`${API_BASE}/admin/book/${bookId}/pages?page=${page}&limit=${limit}`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  },
  getAdminPage: async (token: string, bookId: number, pageId: number) => {
    const res = await fetch(`${API_BASE}/admin/page/${bookId}/${pageId}`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  },
  updateAdminPage: async (token: string, bookId: number, pageId: number, data: any) => {
    const res = await fetch(`${API_BASE}/admin/page/${bookId}/${pageId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify(data)
    });
    if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `${res.status}`); }
    return res.json();
  },
  deleteAdminPage: async (token: string, bookId: number, pageId: number) => {
    const res = await fetch(`${API_BASE}/admin/page/${bookId}/${pageId}`, {
      method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `${res.status}`); }
    return res.json();
  },



  askAI: async (query: string, options:AiRequest={}, onProgress?:(message:string)=>void, signal?:AbortSignal) => {
    const res = await fetch(`${API_BASE}/ask`, {
      method: 'POST',headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
      body: JSON.stringify({ q: query,...options,stream:true }),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(90000)]):AbortSignal.timeout(90000)
    });
    return readAiResponse(res,onProgress);
  },
  sendAiFeedback: async (logId: number, rating: 1 | -1 | null) => {
    const res = await fetch(`${API_BASE}/ai/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logId, rating }),
    });
    return res.json();
  },

  search: async (query: string, page = 1, limit = 50, cat_id?: number | string, _advanced?: boolean, bookIds: number[] = [],scope?:SearchScope, signal?:AbortSignal, countOnly?:boolean) => {
    let url = `/search?q=${encodeURIComponent(query)}&page=${page}&limit=${limit}`;
    // Ticked books replace the category filter (see BookPicker).
    if(scope)url+=`&${new URLSearchParams(scopeParams(scope))}`;
    else if (bookIds.length) url += `&book_ids=${bookIds.join(',')}`;
    else if (cat_id) url += `&cat_id=${cat_id}`;
    if (countOnly) url += '&count_only=1';
    return fetchAPI(url, signal);
  },
  
  searchTitles: async (query: string, page = 1, limit = 20, cat_id?: number | string, _advanced?: boolean,scope?:SearchScope, signal?:AbortSignal, countOnly?:boolean) => {
    let url = `/search_titles?q=${encodeURIComponent(query)}&page=${page}&limit=${limit}`;
    if (cat_id) url += `&cat_id=${cat_id}`;
    if(scope)url+=`&${new URLSearchParams(scopeParams(scope))}`;
    if (countOnly) url += '&count_only=1';
    return fetchAPI(url, signal);
  },
  searchScholarium: async (query: string, page = 1, signal?:AbortSignal) => {
    return fetchAPI(`/search_scholarium?q=${encodeURIComponent(query)}&page=${page}`, signal);
  },
  searchArchive: async (query: string, page = 1, signal?:AbortSignal) => {
    return fetchAPI(`/search_archive?q=${encodeURIComponent(query)}&page=${page}`, signal);
  },
  searchDsnMui: async (query: string, page = 1, limit = 50, signal?: AbortSignal) => {
    return fetchAPI(`/search_dsn_mui?q=${encodeURIComponent(query)}&page=${page}&limit=${limit}`, signal);
  },
  getBookInfo: async (bookId: number) => {
    return fetchAPI(`/book/${bookId}`);
  },
  getToc: async (bookId: number) => {
    return fetchAPI(`/toc/${bookId}`);
  },
  getPage: async (bookId: number, pageId?: number) => {
    return fetchAPI(`/book/${bookId}/page${pageId !== undefined ? `/${pageId}` : ''}`);
  },
  getFirstPage: async (bookId: number) => {
    return fetchAPI(`/book/${bookId}/first`);
  },
  getLastPage: async (bookId: number) => {
    return fetchAPI(`/book/${bookId}/last`);
  },
  getNextJuz: async (bookId: number, currentPageId: number) => {
    return fetchAPI(`/book/${bookId}/next_juz/${currentPageId}`);
  },
  getPrevJuz: async (bookId: number, currentPageId: number) => {
    return fetchAPI(`/book/${bookId}/prev_juz/${currentPageId}`);
  },
  getNextPage: async (bookId: number, currentPageId: number) => {
    return fetchAPI(`/book/${bookId}/next/${currentPageId}`);
  },
  getPrevPage: async (bookId: number, currentPageId: number) => {
    return fetchAPI(`/book/${bookId}/prev/${currentPageId}`);
  },
  getMatnSharh: async (bookId: number, pageId: number) => {
    return fetchAPI(`/matn_sharh/${bookId}/${pageId}`);
  },
  getQuranSurahs: async (signal?:AbortSignal) => {
    return fetchQuran(`/quran/surahs`,signal);
  },
  getQuranAyahs: async (surahId: number,signal?:AbortSignal) => {
    return fetchQuran(`/quran/surah/${surahId}`,signal);
  },
  getCategories: async () => {
    return fetchAPI(`/categories`);
  },
  getCategoryBooks: async (categoryId: number, page?: number, query = '', limit = 30) => {
    const params = page === undefined ? '' : `?page=${page}&limit=${limit}&q=${encodeURIComponent(query)}`;
    return fetchAPI(`/category/${categoryId}/books${params}`);
  },
  getRecentSearches: async () => {
    return fetchAPI(`/recent-searches`);
  },
  getLatestBooks: async (limit = 6) => {
    return fetchAPI(`/latest-books?limit=${limit}`);
  },
  getAutocomplete: async (query: string, signal?: AbortSignal): Promise<{ books: { bkid: number; title: string; category: string }[]; queries: { text: string; count: number }[] }> => {
    return fetchAPI(`/autocomplete?q=${encodeURIComponent(query)}`, signal);
  },
  getRecentQuestions: async (scope?: 'personal' | 'global') => {
    return fetchAPI(scope === 'global' ? `/recent-questions?scope=global` : `/recent-questions`);
  },
  getGlobalRecentQuestions: async () => {
    return fetchAPI(`/recent-questions?scope=global`);
  },

  // ===== TAFSIR (Multi-DB) =====
  /**
   * Ambil daftar kitab tafsir untuk surah tertentu.
   * Mengembalikan array: { id, surah_id, ayah_no, book_id, page_id, tafsir_name }
   */
  getTafsirBySurah: async (surahId: number,signal?:AbortSignal) => {
    return fetchQuran(`/quran/tafsir/${surahId}`,signal);
  },

  /**
   * Ambil isi halaman tafsir berdasarkan book_id + page_id dari tafsir_ayah_mapping.
   * Mengembalikan: { data: { id, book_id, part, page, text } }
   */
  getTafsirPage: async (bookId: number, pageId: number,signal?:AbortSignal) => {
    return fetchQuran(`/quran/tafsir-page/${bookId}/${pageId}`,signal);
  },
  // ===== ADMIN LOGS =====
  getAdminLogs: async (token: string, type: string, filters:Record<string,string>={},signal?:AbortSignal) => {
    const res = await fetch(`${API_BASE}/admin/logs/${type}?${new URLSearchParams(filters)}`, { headers: { 'Authorization': `Bearer ${token}` },signal });
    if (!res.ok) {const data=await res.json().catch(()=>({}));throw new Error(res.status===401?'401':data.error||`${res.status}`);}
    return res.json();
  },
  deleteAdminLogs: async (token:string,type:string,body:unknown) => {
    const res=await fetch(`${API_BASE}/admin/logs/${type}`,{method:'DELETE',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(res.status===401?'401':data.error||'Log belum dapat dihapus.');
    return data;
  },

  // ===== ADMIN USERS =====
  getAdminUsers: async (token: string, params: { q?: string; role?: string; page?: number; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.role && params.role !== 'all') qs.set('role', params.role);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    const res = await fetch(`${API_BASE}/admin/users?${qs.toString()}`, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 401 ? '401' : data.error || `${res.status}`);
    return data;
  },
  getAdminUserActivity: async (token: string, id: number) => {
    const res = await fetch(`${API_BASE}/admin/users/${id}/activity`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 401 ? '401' : data.error || `${res.status}`);
    return data;
  },
  updateAdminUserRole: async (token: string, id: number, role: 'admin' | 'user') => {
    const res = await fetch(`${API_BASE}/admin/users/${id}/role`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 401 ? '401' : data.error || `${res.status}`);
    return data;
  },
  revokeAdminUserSessions: async (token: string, id: number) => {
    const res = await fetch(`${API_BASE}/admin/users/${id}/revoke-sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 401 ? '401' : data.error || `${res.status}`);
    return data;
  },
  deleteAdminUser: async (token: string, id: number) => {
    const res = await fetch(`${API_BASE}/admin/users/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 401 ? '401' : data.error || `${res.status}`);
    return data;
  },
  
  // ===== CLIENT LOGS =====
  
  logDownload: async (title: string, id?: number) => {
    const res = await fetch(`${API_BASE}/log/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ book_title: title, book_id: id })
    });
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  },
  logVisit: async (path: string) => {
    const res = await fetch(`${API_BASE}/log/visit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path })
    });
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  },

  // ===== KAMUS PERAWI =====
  searchRowa: async (q: string, page = 1, limit = 20) => {
    const res = await fetch(`${API_BASE}/rowa/search?q=${encodeURIComponent(q)}&page=${page}&limit=${limit}`);
    if (!res.ok) {
      let errText = `${res.status}`;
      try { const o = await res.clone().json(); errText = o.error || errText; } catch(e) {}
      throw new Error(errText);
    }
    return res.json();
  },

  getRowaInfo: async (id: number) => {
    const res = await fetch(`${API_BASE}/rowa/${id}`);
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  },

};

