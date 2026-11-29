import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { getUserToken } from '../lib/user-auth';
import { submissionFetch, submissionStatusLabels } from '../lib/submission-conversations';
import type { SubmissionKind, SubmissionReply, SubmissionStatus, SubmissionThread } from '../lib/submission-conversations';

const MAX_REPLY = 4000;

type ConversationProps = {
  kind: SubmissionKind;
  id: number;
  title: string;
  context?: string;
  adminToken?: string;
  onRead?: () => void;
  onClose: () => void;
};

function SubmissionConversation({ kind, id, title, context, adminToken, onRead, onClose }: ConversationProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const url = `/api/${adminToken ? 'admin' : 'user'}/submission-threads/${kind}/${id}`;
  const token = adminToken ?? getUserToken();
  const [thread, setThread] = useState<SubmissionThread | null>(null);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<SubmissionStatus | ''>('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const previousSend = useRef<{ key: string; requestId: string } | null>(null);
  const onMarkedRead = useEffectEvent(() => onRead?.());
  const latestMessageId = thread?.messages.at(-1)?.id;

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    submissionFetch<SubmissionThread>(url, token, undefined, controller.signal)
      .then(async result => {
        if (controller.signal.aborted) return;
        setThread(result);
        const through = result.messages.at(-1)?.id;
        if (through) {
          await submissionFetch(`${url}/read`, token, { through }, controller.signal);
          if (!controller.signal.aborted) onMarkedRead();
        }
      })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [url, token, refresh]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [latestMessageId]);

  const loadEarlier = async () => {
    const before = thread?.messages[0]?.id;
    if (!before || loading || busy) return;
    setLoading(true);
    setError('');
    try {
      const earlier = await submissionFetch<SubmissionThread>(`${url}?before=${before}`, token);
      setThread(current => current && { ...current, messages: [...earlier.messages, ...current.messages], hasMore: earlier.hasMore });
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || busy || loading) return;
    const nextStatus = status || null;
    const key = JSON.stringify([body, nextStatus]);
    const requestId = previousSend.current?.key === key ? previousSend.current.requestId : crypto.randomUUID();
    previousSend.current = { key, requestId };
    setBusy(true);
    setError('');
    try {
      const result = await submissionFetch<{ message: SubmissionReply; status: SubmissionStatus | null }>(
        url, token, { body, status: nextStatus, requestId },
      );
      setThread(current => current && {
        ...current,
        messages: current.messages.some(message => message.id === result.message.id)
          ? current.messages : [...current.messages, result.message],
        status: result.status,
      });
      previousSend.current = null;
      setDraft('');
      setStatus('');
      // Reload the latest page so messages arriving during composition also appear.
      setRefresh(version => version + 1);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-xl rounded-2xl border bg-white p-0 text-gray-900 shadow-xl backdrop:bg-black/50">
      <div className="flex max-h-[86dvh] flex-col">
        <header className="flex items-start justify-between gap-3 border-b p-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold">Percakapan kiriman</h2>
            <p dir="auto" className="line-clamp-2 break-words text-sm text-gray-700">{title}</p>
            {thread?.status && <p className="text-xs text-gray-600">{submissionStatusLabels[thread.status] || thread.status}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg border px-3 py-1 text-sm">Tutup</button>
        </header>
        <div className="min-h-24 overflow-y-auto p-4 text-sm" aria-busy={loading}>
          {context && (
            <details className="mb-3 rounded-lg border p-2">
              <summary className="cursor-pointer font-medium">Detail kiriman</summary>
              <p dir="auto" className="mt-2 whitespace-pre-wrap break-words">{context}</p>
            </details>
          )}
          {thread?.hasMore && <button type="button" onClick={loadEarlier} disabled={loading || busy} className="mb-3 text-emerald-800 underline">Muat pesan sebelumnya</button>}
          {thread?.messages.length ? (
            <ol className="space-y-3">
              {thread.messages.map(message => (
                <li key={message.id} className={`rounded-xl p-3 ${message.sender === 'admin' ? 'bg-emerald-50' : 'bg-gray-100'}`}>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 text-xs text-gray-600">
                    <span className="font-semibold">{message.sender === 'admin' ? 'Admin' : adminToken ? 'Pengirim' : 'Anda'}</span>
                    <time dateTime={message.created_at.replace(' ', 'T') + 'Z'}>
                      {new Date(message.created_at.replace(' ', 'T') + 'Z').toLocaleString('id-ID')}
                    </time>
                  </div>
                  {message.status && <p className="mb-1 text-xs font-medium">Status diubah ke {submissionStatusLabels[message.status]}</p>}
                  <p dir="auto" className="whitespace-pre-wrap break-words">{message.body}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-gray-600">{loading ? 'Memuat percakapan…' : 'Belum ada balasan.'}</p>
          )}
          <div ref={bottom} />
        </div>
        <footer className="space-y-2 border-t p-4">
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {thread?.canReply && (
            <form onSubmit={send} className="space-y-2">
              <label className="block text-sm font-medium">Balasan
                <textarea required maxLength={MAX_REPLY} rows={3} value={draft} onChange={event => setDraft(event.target.value)}
                  disabled={busy} className="mt-1 block w-full resize-y rounded-lg border px-3 py-2 font-normal" />
              </label>
              {adminToken && kind !== 'feedback' && (
                <label className="flex flex-wrap items-center gap-2 text-sm">Ubah status
                  <select value={status} onChange={event => setStatus(event.target.value as SubmissionStatus | '')} disabled={busy} className="rounded-lg border px-2 py-1">
                    <option value="">Pertahankan status</option>
                    {Object.entries(submissionStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              )}
              <button type="submit" disabled={loading || busy || !draft.trim()}
                className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Kirim balasan</button>
            </form>
          )}
          {thread && !thread.canReply && <p className="text-sm text-gray-600">Anda bisa menanggapi setelah admin membalas.</p>}
          <button type="button" onClick={() => setRefresh(version => version + 1)} disabled={loading || busy} className="text-sm text-emerald-800 underline disabled:opacity-50">Muat ulang percakapan</button>
        </footer>
      </div>
    </dialog>
  );
}

interface ActionProps {
  kind: SubmissionKind;
  id: number;
  title: string;
  context?: string;
  unread: number;
  adminToken?: string;
  onRead?: () => void;
  onClose?: () => void;
}

export function SubmissionConversationAction({ kind, id, title, context, unread, adminToken, onRead, onClose }: ActionProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="whitespace-nowrap rounded-lg px-2 py-1 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">
        {adminToken ? 'Balas' : 'Percakapan'}
        {unread > 0 && <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">Balasan baru</span>}
      </button>
      {open && <SubmissionConversation kind={kind} id={id} title={title} context={context} adminToken={adminToken} onRead={onRead} onClose={() => { setOpen(false); onClose?.(); }} />}
    </>
  );
}
