export type SubmissionKind = 'feedback' | 'book-request' | 'book-submit';
export type SubmissionStatus = 'pending' | 'approved' | 'rejected';
export const submissionStatusLabels: Record<SubmissionStatus, string> = {
  pending: 'Menunggu',
  approved: 'Disetujui',
  rejected: 'Ditolak',
};

export type SubmissionReply = {
  id: number;
  sender: 'admin' | 'user';
  body: string;
  status: SubmissionStatus | null;
  created_at: string;
};

export type SubmissionThread = {
  messages: SubmissionReply[];
  hasMore: boolean;
  canReply: boolean;
  status: SubmissionStatus | null;
};

export async function submissionFetch<T>(
  url: string,
  token: string,
  payload?: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(url, {
    method: payload ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(payload && { 'Content-Type': 'application/json' }) },
    body: payload && JSON.stringify(payload),
    signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.error || 'Data kiriman tidak dapat diproses.');
  }
  return result;
}
