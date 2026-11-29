import { useCallback, useEffect, useState } from 'react';
import { webAPI } from '../api';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  ChevronLeft,
  ChevronRight,
  Eye,
  KeyRound,
  MessageSquare,
  MousePointerClick,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';

interface AdminUserRow {
  id: number;
  email: string;
  name: string | null;
  picture: string | null;
  role: 'admin' | 'user';
  isEnvAdmin: boolean;
  created_at: string;
  last_login_at: string;
  active_sessions: number;
  opened_books_count: number;
  feedback_count: number;
  requests_count: number;
  submissions_count: number;
}

interface UserSummary {
  total: number;
  admins: number;
  users: number;
  activeSessions: number;
}

interface UserActivityData {
  user: { id: number; email: string; name: string | null; picture: string | null; role: string; created_at: string; last_login_at: string };
  openedBooks: Array<{ book_id: number; title: string; author_name: string | null; page_id: number | null; part: string | null; page: string | null; last_opened_at: number }>;
  clicks: Array<{ kind: 'visit' | 'action' | 'download'; label: string; detail: string | null; created_at: string }>;
  searches: Array<{ id: number; query: string; mode: string | null; result_count: number | null; created_at: string }>;
  asks: Array<{ id: number; question: string; response: string | null; feedback: number | null; created_at: string }>;
  submissions: {
    feedback: Array<{ id: number; message: string; rating: number | null; created_at: string }>;
    bookRequests: Array<{ id: number; book_title: string; book_author: string | null; status: string; created_at: string }>;
    bookSubmissions: Array<{ id: number; book_title: string; book_author: string | null; file_name: string | null; status: string; created_at: string }>;
  };
}

const formatDate = (value?: string | null) => {
  if (!value) return '—';
  const normalized = value.includes('T') ? value : value.replace(' ', 'T') + 'Z';
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export function AdminUsers({
  token,
  onLogout,
  onChanged,
}: {
  token: string;
  onLogout: () => void;
  onChanged?: () => void;
}) {
  const [rows, setRows] = useState<AdminUserRow[]>([]);
  const [summary, setSummary] = useState<UserSummary>({ total: 0, admins: 0, users: 0, activeSessions: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'user'>('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedUser, setSelectedUser] = useState<AdminUserRow | null>(null);
  const [activity, setActivity] = useState<UserActivityData | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [activityTab, setActivityTab] = useState<'clicks' | 'searches' | 'asks' | 'submissions'>('clicks');

  const openActivity = async (user: AdminUserRow) => {
    setSelectedUser(user);
    setActivity(null);
    setActivityError('');
    setActivityLoading(true);
    setActivityTab('clicks');
    try {
      const data = await webAPI.getAdminUserActivity(token, user.id);
      setActivity(data);
    } catch (err: any) {
      if (err?.message === '401') onLogout();
      else setActivityError(err?.message || 'Gagal memuat aktivitas user.');
    } finally {
      setActivityLoading(false);
    }
  };

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await webAPI.getAdminUsers(token, {
        q: appliedQuery,
        role: roleFilter,
        page,
        limit,
      });
      setRows(res.data || []);
      setTotal(res.total || 0);
      if (res.summary) setSummary(res.summary);
    } catch (err: any) {
      if (err?.message === '401') onLogout();
      else setError(err?.message || 'Gagal memuat daftar user.');
    } finally {
      setLoading(false);
    }
  }, [token, appliedQuery, roleFilter, page, limit, onLogout]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  };

  const handleRoleChange = async (user: AdminUserRow, nextRole: 'admin' | 'user') => {
    if (user.isEnvAdmin && nextRole !== 'admin') return;
    const actionLabel = nextRole === 'admin' ? 'menjadikan Admin' : 'menurunkan ke User biasa';
    if (!window.confirm(`Yakin ingin ${actionLabel} untuk ${user.email}?`)) return;
    setBusyId(user.id);
    setError('');
    setNotice('');
    try {
      await webAPI.updateAdminUserRole(token, user.id, nextRole);
      setNotice(`Role ${user.email} berhasil diubah menjadi ${nextRole}.`);
      await loadUsers();
      onChanged?.();
    } catch (err: any) {
      if (err?.message === '401') onLogout();
      else setError(err?.message || 'Gagal mengubah role user.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeSessions = async (user: AdminUserRow) => {
    if (!window.confirm(`Cabut semua sesi aktif (${user.active_sessions}) milik ${user.email}?`)) return;
    setBusyId(user.id);
    setError('');
    setNotice('');
    try {
      const res = await webAPI.revokeAdminUserSessions(token, user.id);
      setNotice(`${res.revoked ?? 0} sesi aktif ${user.email} telah dicabut.`);
      await loadUsers();
    } catch (err: any) {
      if (err?.message === '401') onLogout();
      else setError(err?.message || 'Gagal mencabut sesi user.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (user: AdminUserRow) => {
    if (user.isEnvAdmin) return;
    if (!window.confirm(`Hapus akun ${user.email}? Riwayat kitab dibuka dan token sesi user ini akan dihapus.`)) return;
    setBusyId(user.id);
    setError('');
    setNotice('');
    try {
      await webAPI.deleteAdminUser(token, user.id);
      setNotice(`User ${user.email} berhasil dihapus.`);
      await loadUsers();
      onChanged?.();
    } catch (err: any) {
      if (err?.message === '401') onLogout();
      else setError(err?.message || 'Gagal menghapus user.');
    } finally {
      setBusyId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-800 flex items-center gap-2">
            <Users size={22} className="text-[var(--app-primary)]" />
            Kelola User
          </h1>
          <p className="text-sm text-gray-500">
            Kelola akun Google yang pernah masuk, atur role akses, dan cabut sesi aktif.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadUsers()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border bg-white hover:bg-gray-50 text-sm font-semibold text-gray-700 disabled:opacity-50"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          Muat Ulang
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white border rounded-xl p-4">
          <div className="text-xs font-semibold text-gray-500 uppercase">Total User</div>
          <div className="text-2xl font-bold text-gray-800 mt-1">{summary.total}</div>
        </div>
        <div className="bg-white border rounded-xl p-4">
          <div className="text-xs font-semibold text-gray-500 uppercase">Admin</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">{summary.admins}</div>
        </div>
        <div className="bg-white border rounded-xl p-4">
          <div className="text-xs font-semibold text-gray-500 uppercase">User Biasa</div>
          <div className="text-2xl font-bold text-gray-800 mt-1">{summary.users}</div>
        </div>
        <div className="bg-white border rounded-xl p-4">
          <div className="text-xs font-semibold text-gray-500 uppercase">Sesi Aktif</div>
          <div className="text-2xl font-bold text-blue-700 mt-1">{summary.activeSessions}</div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg flex items-start gap-2">
          <AlertTriangle size={18} className="mt-0.5 flex-shrink-0" />
          <span className="flex-1 text-sm">{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Tutup pesan error">
            <X size={16} />
          </button>
        </div>
      )}

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg flex items-start gap-2">
          <span className="flex-1 text-sm">{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Tutup notifikasi">
            <X size={16} />
          </button>
        </div>
      )}

      <div className="bg-white border rounded-xl p-4 flex flex-wrap gap-3 items-center justify-between">
        <form onSubmit={handleSearch} className="flex flex-1 min-w-[220px] gap-2">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama atau email…"
              className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm focus:outline-none focus:border-[var(--app-primary)]"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[var(--app-primary)] text-white text-sm font-semibold hover:opacity-90"
          >
            Cari
          </button>
          {appliedQuery && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setAppliedQuery('');
                setPage(1);
              }}
              className="px-3 py-2 rounded-lg border text-sm text-gray-600 hover:bg-gray-50"
            >
              Reset
            </button>
          )}
        </form>

        <div className="flex items-center gap-2">
          <label htmlFor="user-role-filter" className="text-xs font-semibold text-gray-500 uppercase">
            Role:
          </label>
          <select
            id="user-role-filter"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as 'all' | 'admin' | 'user');
              setPage(1);
            }}
            className="border rounded-lg px-3 py-2 text-sm bg-white"
          >
            <option value="all">Semua</option>
            <option value="admin">Admin</option>
            <option value="user">User Biasa</option>
          </select>
        </div>
      </div>

      <div className="bg-white border rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-gray-500 text-sm">Memuat data user…</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-gray-500 text-sm">
            {appliedQuery || roleFilter !== 'all'
              ? 'Tidak ada user yang cocok dengan filter.'
              : 'Belum ada user yang terdaftar.'}
          </div>
        ) : (
          <div className="divide-y">
            {rows.map((u) => {
              const isBusy = busyId === u.id;
              return (
                <div
                  key={u.id}
                  onClick={() => void openActivity(u)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void openActivity(u); } }}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-emerald-50/40 cursor-pointer transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {u.picture ? (
                      <img
                        src={u.picture}
                        alt={u.name || u.email}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center shrink-0">
                        <User size={18} />
                      </div>
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-gray-900 truncate">{u.name || '(Tanpa Nama)'}</span>
                        {u.isEnvAdmin ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                            <ShieldCheck size={12} /> Admin Utama
                          </span>
                        ) : u.role === 'admin' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <Shield size={12} /> Admin
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">
                            User
                          </span>
                        )}
                        {u.active_sessions > 0 && (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-medium">
                            {u.active_sessions} sesi aktif
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-gray-600 break-all">{u.email}</div>
                      <div className="text-xs text-gray-500 flex flex-wrap gap-x-3 gap-y-1">
                        <span>Daftar: {formatDate(u.created_at)}</span>
                        <span>Login terakhir: {formatDate(u.last_login_at)}</span>
                        <span>Kitab dibuka: {u.opened_books_count}</span>
                        <span>Masukan: {u.feedback_count}</span>
                        <span>Request: {u.requests_count}</span>
                        <span>Kiriman: {u.submissions_count}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => void openActivity(u)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
                    >
                      <Eye size={13} /> Aktivitas
                    </button>
                    {!u.isEnvAdmin && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRoleChange(u, u.role === 'admin' ? 'user' : 'admin')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${
                          u.role === 'admin'
                            ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        {u.role === 'admin' ? 'Turunkan ke User' : 'Jadikan Admin'}
                      </button>
                    )}
                    {u.active_sessions > 0 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRevokeSessions(u)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                      >
                        <KeyRound size={13} /> Cabut Sesi
                      </button>
                    )}
                    {!u.isEnvAdmin && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(u)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        <Trash2 size={13} /> Hapus
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {total > 0 && (
          <div className="flex justify-between items-center px-4 py-3 border-t bg-gray-50 flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <span className="text-sm text-gray-500">
                Hal {page} dari {totalPages} ({total} user)
              </span>
              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
                className="text-sm border border-gray-300 rounded-md py-1 px-2 bg-white outline-none cursor-pointer"
              >
                <option value={20}>20 per hal</option>
                <option value={50}>50 per hal</option>
                <option value={100}>100 per hal</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                aria-label="Halaman sebelumnya"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || loading}
                className="p-2 rounded-lg border bg-white shadow-sm hover:bg-gray-50 disabled:opacity-40"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                aria-label="Halaman berikutnya"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || loading}
                className="p-2 rounded-lg border bg-white shadow-sm hover:bg-gray-50 disabled:opacity-40"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        )}
      </div>

      {selectedUser && (
        <div
          className="fixed inset-0 z-[80] bg-black/50 flex items-end md:items-center justify-center md:p-4"
          onClick={() => setSelectedUser(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Aktivitas ${selectedUser.name || selectedUser.email}`}
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full md:max-w-3xl max-h-[90vh] rounded-t-2xl md:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 p-4 border-b bg-gray-50">
              <div className="flex items-center gap-3 min-w-0">
                {selectedUser.picture ? (
                  <img src={selectedUser.picture} alt={selectedUser.name || selectedUser.email} referrerPolicy="no-referrer" className="w-10 h-10 rounded-full object-cover border shrink-0" />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-gray-200 text-gray-600 flex items-center justify-center shrink-0"><User size={18} /></div>
                )}
                <div className="min-w-0">
                  <h2 className="font-bold text-gray-900 truncate">{selectedUser.name || '(Tanpa Nama)'}</h2>
                  <p className="text-xs text-gray-500 truncate">{selectedUser.email} · Login terakhir {formatDate(selectedUser.last_login_at)}</p>
                </div>
              </div>
              <button type="button" onClick={() => setSelectedUser(null)} className="p-2 rounded-lg hover:bg-gray-200 text-gray-600" aria-label="Tutup">
                <X size={18} />
              </button>
            </div>

            {activity && (
              <div className="flex flex-wrap gap-1.5 px-4 py-2.5 border-b bg-white text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setActivityTab('clicks')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${activityTab === 'clicks' ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'border-transparent text-gray-600 hover:bg-gray-100'}`}
                >
                  <MousePointerClick size={14} /> Kitab & Klik ({activity.openedBooks.length + activity.clicks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActivityTab('searches')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${activityTab === 'searches' ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'border-transparent text-gray-600 hover:bg-gray-100'}`}
                >
                  <Search size={14} /> Pencarian ({activity.searches.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActivityTab('asks')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${activityTab === 'asks' ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'border-transparent text-gray-600 hover:bg-gray-100'}`}
                >
                  <Bot size={14} /> Tanya AI ({activity.asks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActivityTab('submissions')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${activityTab === 'submissions' ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'border-transparent text-gray-600 hover:bg-gray-100'}`}
                >
                  <MessageSquare size={14} /> Masukan & Request ({activity.submissions.feedback.length + activity.submissions.bookRequests.length + activity.submissions.bookSubmissions.length})
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
              {activityLoading && <div className="py-10 text-center text-gray-500">Memuat riwayat aktivitas user…</div>}
              {activityError && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700">{activityError}</div>}

              {!activityLoading && activity && activityTab === 'clicks' && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2 flex items-center gap-1.5"><BookOpen size={14} /> Kitab yang Dibuka ({activity.openedBooks.length})</h3>
                    {activity.openedBooks.length === 0 ? (
                      <p className="text-xs text-gray-400 italic">Belum ada kitab yang dibuka.</p>
                    ) : (
                      <div className="divide-y border rounded-xl overflow-hidden">
                        {activity.openedBooks.map((b) => (
                          <div key={b.book_id} className="p-3 bg-white flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="font-semibold text-gray-800 truncate" dir="auto">{b.title}</div>
                              <div className="text-xs text-gray-500">{b.author_name || 'Penulis tidak tercatat'} · {b.part ? `Juz ${b.part}, ` : ''}Hal. {b.page ?? '—'}</div>
                            </div>
                            <span className="text-xs text-gray-400 shrink-0">{new Date(b.last_opened_at).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2 flex items-center gap-1.5"><MousePointerClick size={14} /> Halaman & Aksi yang Diklik ({activity.clicks.length})</h3>
                    {activity.clicks.length === 0 ? (
                      <p className="text-xs text-gray-400 italic">Belum ada catatan klik halaman/unduhan untuk akun ini.</p>
                    ) : (
                      <div className="divide-y border rounded-xl overflow-hidden">
                        {activity.clicks.map((c, idx) => (
                          <div key={idx} className="p-2.5 bg-white flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <span className={`inline-block px-2 py-0.5 rounded font-semibold mr-2 ${c.kind === 'download' ? 'bg-blue-50 text-blue-700' : c.kind === 'action' ? 'bg-amber-50 text-amber-800' : 'bg-gray-100 text-gray-700'}`}>
                                {c.kind === 'download' ? 'Unduh' : c.kind === 'action' ? 'Aksi' : 'Kunjungi'}
                              </span>
                              <span className="font-medium text-gray-800 break-all" dir="auto">{c.label}</span>
                              {c.detail && <span className="text-gray-400 ml-1">({c.detail})</span>}
                            </div>
                            <span className="text-gray-400 shrink-0">{formatDate(c.created_at)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {!activityLoading && activity && activityTab === 'searches' && (
                activity.searches.length === 0 ? (
                  <p className="text-xs text-gray-400 italic text-center py-8">Belum ada riwayat pencarian yang tercatat untuk akun ini.</p>
                ) : (
                  <div className="divide-y border rounded-xl overflow-hidden">
                    {activity.searches.map((s) => (
                      <div key={s.id} className="p-3 bg-white flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-gray-800 break-words" dir="auto">{s.query}</div>
                          <div className="text-xs text-gray-500">Mode: {s.mode === 'title' ? 'Judul Kitab' : 'Teks Kitab'} · {s.result_count ?? 0} hasil</div>
                        </div>
                        <span className="text-xs text-gray-400 shrink-0">{formatDate(s.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )
              )}

              {!activityLoading && activity && activityTab === 'asks' && (
                activity.asks.length === 0 ? (
                  <p className="text-xs text-gray-400 italic text-center py-8">Belum ada pertanyaan Tanya AI yang tercatat untuk akun ini.</p>
                ) : (
                  <div className="space-y-3">
                    {activity.asks.map((a) => (
                      <div key={a.id} className="p-3.5 border rounded-xl bg-white space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold text-gray-900" dir="auto">{a.question}</p>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {a.feedback === 1 && <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">👍</span>}
                            {a.feedback === -1 && <span className="text-xs px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-semibold">👎</span>}
                            <span className="text-xs text-gray-400">{formatDate(a.created_at)}</span>
                          </div>
                        </div>
                        {a.response && <p className="text-xs text-gray-600 line-clamp-3 whitespace-pre-wrap" dir="auto">{a.response}</p>}
                      </div>
                    ))}
                  </div>
                )
              )}

              {!activityLoading && activity && activityTab === 'submissions' && (
                <div className="space-y-4">
                  {activity.submissions.feedback.length === 0 && activity.submissions.bookRequests.length === 0 && activity.submissions.bookSubmissions.length === 0 ? (
                    <p className="text-xs text-gray-400 italic text-center py-8">Belum ada masukan, request kitab, atau kiriman kitab dari user ini.</p>
                  ) : (
                    <>
                      {activity.submissions.feedback.map((f) => (
                        <div key={`fb-${f.id}`} className="p-3 border rounded-xl bg-white text-xs space-y-1">
                          <div className="flex justify-between text-gray-400"><span>Masukan {f.rating ? `· ★ ${f.rating}` : ''}</span><span>{formatDate(f.created_at)}</span></div>
                          <p className="text-sm text-gray-800">{f.message}</p>
                        </div>
                      ))}
                      {activity.submissions.bookRequests.map((r) => (
                        <div key={`req-${r.id}`} className="p-3 border rounded-xl bg-white text-xs space-y-1">
                          <div className="flex justify-between text-gray-400"><span>Request Kitab · {r.status}</span><span>{formatDate(r.created_at)}</span></div>
                          <p className="text-sm font-semibold text-gray-800" dir="auto">{r.book_title}</p>
                        </div>
                      ))}
                      {activity.submissions.bookSubmissions.map((s) => (
                        <div key={`sub-${s.id}`} className="p-3 border rounded-xl bg-white text-xs space-y-1">
                          <div className="flex justify-between text-gray-400"><span>Kiriman Kitab · {s.status}</span><span>{formatDate(s.created_at)}</span></div>
                          <p className="text-sm font-semibold text-gray-800" dir="auto">{s.book_title}</p>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
