import type { Media } from '../../shared/types.ts';

export class ApiError extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}

export const getPassword = () => localStorage.getItem('adminPassword') ?? '';
export const setPassword = (p: string) => localStorage.setItem('adminPassword', p);

export async function api<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      'x-admin-password': getPassword(),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'error', res.status);
  return data as T;
}

export async function upload(file: File): Promise<Media> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/upload', {
    method: 'POST',
    headers: { 'x-admin-password': getPassword() },
    body: fd,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'error', res.status);
  return data as Media;
}

export interface ServerInfo {
  lan: string[];
  port: number;
  passwordRequired: boolean;
}
