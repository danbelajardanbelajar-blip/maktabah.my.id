import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { getUserToken, userAuthHeaders } from '../lib/user-auth';
import type { AuthUser } from '../lib/user-auth';
import { submissionFetch, submissionStatusLabels } from '../lib/submission-conversations';
import type { SubmissionKind, SubmissionStatus } from '../lib/submission-conversations';
import { SubmissionConversationAction } from './SubmissionConversation';

interface Props {
  open: boolean;
  user: AuthUser | null;
  onClose: () => void;
  onReadBook: (bookId: number) => void;
}

type ActivityItem = {
  id: number;
  book_title?: string;
  message?: string;
  status?: SubmissionStatus;
  unread_replies: number;
};
type ActivityData = {
  feedback: ActivityItem[];
  book_requests: ActivityItem[];
  book_submissions: ActivityItem[];
  totals: Record<SubmissionKind, number>;
};
type OpenedBook = { bkid: number; bk: string };
type ActivityPage = { data: ActivityItem[]; total: number };

const PAGE_SIZE = 30;

function SubmissionHistory({ kind, label, initial }: { kind: SubmissionKind; label: string; initial: ActivityPage }) {
  const [items, setItems] = useState(initial);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadPage = async (nextPage: number) => {
    setLoading(true);
    setError('');
    try {
      const result = await submissionFetch<ActivityPage>(`/api/user/activity?kind=${kind}&page=${nextPage}`, getUserToken());
      setItems(result);
      setPage(nextPage);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const markRead = (id: number) => {
    setItems(current => ({
      ...current,
      data: current.data.map(item => item.id === id ? { ...item, unread_replies: 0 } : item),
    }));
  };

  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-bold">{label} ({items.total})</h4>
        <button type="button" onClick={() => loadPage(page)} disabled={loading} className="text-xs text-emerald-800 underline disabled:opacity-50">Muat ulang {label}</button>
      </div>
      {error && <p role="alert" className="mb-2 text-xs text-red-700">{error}</p>}
      {items.data.length ? (
        <ul className="space-y-1.5" aria-busy={loading}>
          {items.data.map(item => (
            <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border p-2.5">
              <div className="min-w-0 flex-1 basis-48">
                <p dir="auto" className="line-clamp-3 whitespace-pre-wrap break-words">{item.book_title || item.message}</p>
                {item.status && <span className="inline-block rounded bg-gray-100 px-2 py-0.5 text-xs">{submissionStatusLabels[item.status] || item.status}</span>}
              </div>
              <SubmissionConversationAction kind={kind} id={item.id} title={item.book_title || 'Feedback'}
                context={item.message} unread={item.unread_replies} onRead={() => markRead(item.id)} />
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-gray-500">Belum ada kiriman di halaman ini.</p>}
      {(page > 1 || page * PAGE_SIZE < items.total) && (
        <div className="mt-2 flex items-center justify-end gap-3 text-xs">
          <button type="button" disabled={loading || page <= 1} onClick={() => loadPage(page - 1)} className="rounded border px-2 py-1 disabled:opacity-50">Sebelumnya</button>
          <span>Halaman {page}</span>
          <button type="button" disabled={loading || page * PAGE_SIZE >= items.total} onClick={() => loadPage(page + 1)} className="rounded border px-2 py-1 disabled:opacity-50">Selanjutnya</button>
        </div>
      )}
    </section>
  );
}

export function UserActivityModal({ open, user, onClose, onReadBook }: Props) {
  const [activity, setActivity] = useState<ActivityData | null>(null);
  const [openedBooks, setOpenedBooks] = useState<OpenedBook[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !user) return;
    const controller = new AbortController();
    setActivity(null);
    setOpenedBooks([]);
    setError('');
    submissionFetch<ActivityData>('/api/user/activity', getUserToken(), undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setActivity(data); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    fetch('/api/user/opened-books', { headers: userAuthHeaders(), signal: controller.signal })
      .then(r => r.ok ? r.json() : { data: [] })
      .then(data => { if (!controller.signal.aborted) setOpenedBooks(data.data || []); })
      .catch(() => {});
    return () => controller.abort();
  }, [open, user]);

  if (!open || !user) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div role="dialog" aria-label="Aktivitas Akun Saya" aria-modal="true" className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white text-gray-900 shadow-2xl" onClick={event => event.stopPropagation()}>
        <div className="flex items-center justify-between border-b px-6 py-4">
          <div>
            <h3 className="text-lg font-bold">Aktivitas Akun Saya</h3>
            <p className="text-xs text-gray-500">{user.email}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-gray-100" aria-label="Tutup">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-6 overflow-y-auto p-6 text-sm">
          {error && <p role="alert" className="text-red-700">{error}</p>}
          {!activity && !error && <p className="text-gray-500">Memuat data akun…</p>}
          {activity && (
            <>
              <SubmissionHistory kind="book-request" label="Request Kitab" initial={{ data: activity.book_requests, total: activity.totals['book-request'] }} />
              <SubmissionHistory kind="book-submit" label="Kirim Kitab" initial={{ data: activity.book_submissions, total: activity.totals['book-submit'] }} />
              <SubmissionHistory kind="feedback" label="Feedback" initial={{ data: activity.feedback, total: activity.totals.feedback }} />
            </>
          )}
          <section>
            <h4 className="mb-2 font-bold">Kitab yang Dibuka ({openedBooks.length})</h4>
            {openedBooks.length ? (
              <div className="space-y-1.5">
                {openedBooks.slice(0, 10).map(book => (
                  <button key={book.bkid} type="button" onClick={() => { onClose(); onReadBook(book.bkid); }}
                    className="block w-full rounded-lg border p-2.5 text-right hover:bg-gray-50" dir="rtl"
                    style={{ fontFamily: 'var(--arabic-font)' }}>{book.bk}</button>
                ))}
              </div>
            ) : <p className="text-xs text-gray-500">Belum ada riwayat kitab.</p>}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
