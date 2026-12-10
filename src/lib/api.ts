let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    let message = `Permintaan gagal (${res.status})`;
    if (contentType.includes('application/json')) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (data?.error) message = data.error;
    }
    throw new ApiError(message, res.status);
  }

  if (contentType.includes('text/csv')) {
    return (await res.text()) as unknown as T;
  }

  return (await res.json()) as T;
}

export function formatRupiah(amount: number): string {
  const rounded = Math.round(amount || 0);
  return `Rp ${rounded.toLocaleString('id-ID')}`;
}

export function formatTimeShort(isoOrSqliteDate: string): string {
  if (!isoOrSqliteDate) return '-';
  const normalized = isoOrSqliteDate.includes('T') ? isoOrSqliteDate : isoOrSqliteDate.replace(' ', 'T');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrSqliteDate;
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTimeID(isoOrSqliteDate: string): string {
  if (!isoOrSqliteDate) return '-';
  const normalized = isoOrSqliteDate.includes('T') ? isoOrSqliteDate : isoOrSqliteDate.replace(' ', 'T');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrSqliteDate;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
