import type { DownloadProgressEvent, FormatsResponse } from '../types/media';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status = 500, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new ApiError(
      `Server mengembalikan respons non-JSON (HTTP ${response.status}). Silakan coba beberapa saat lagi.`,
      response.status || 500,
      'INVALID_SERVER_RESPONSE'
    );
  }
  return (await response.json()) as T;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as { error?: string; code?: string };
    return new ApiError(
      body.error || `Permintaan gagal dengan status HTTP ${response.status}.`,
      response.status,
      body.code || `HTTP_${response.status}`
    );
  } catch {
    return new ApiError(
      `Terjadi kesalahan server (HTTP ${response.status}).`,
      response.status,
      `HTTP_${response.status}`
    );
  }
}

export async function checkBackendHealth(): Promise<{
  ok: boolean;
  ffmpeg: boolean;
  timestamp: string;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw await parseErrorResponse(response);
    }
    return await parseJsonOrThrow<{
      ok: boolean;
      ffmpeg: boolean;
      timestamp: string;
    }>(response);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('Tidak dapat terhubung ke server backend.', 0, 'NETWORK_OFFLINE');
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchVideoFormats(url: string): Promise<FormatsResponse> {
  try {
    const response = await fetch('/api/formats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    return await parseJsonOrThrow<FormatsResponse>(response);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      'Gagal menghubungi server backend. Pastikan server Express berjalan dan koneksi stabil.',
      0,
      'NETWORK_ERROR'
    );
  }
}

export interface StartDownloadRequest {
  url: string;
  type: 'mp4' | 'mp3';
  itag?: number;
  qualityLabel?: string;
  targetFps?: number;
  audioBitrate?: 320 | 192 | 128;
}

export async function startDownloadJob(
  payload: StartDownloadRequest
): Promise<{ jobId: string; filename: string }> {
  try {
    const response = await fetch('/api/download/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    return await parseJsonOrThrow<{ jobId: string; filename: string }>(response);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      'Gagal memulai proses unduhan karena gangguan jaringan.',
      0,
      'NETWORK_ERROR'
    );
  }
}

export function subscribeDownloadProgress(
  jobId: string,
  onEvent: (event: DownloadProgressEvent) => void,
  onStreamError: (message: string) => void
): () => void {
  const source = new EventSource(`/api/download/progress/${encodeURIComponent(jobId)}`);
  let finished = false;

  source.onmessage = (msgEvent) => {
    try {
      const parsed = JSON.parse(msgEvent.data) as DownloadProgressEvent;
      if (parsed.stage === 'ready' || parsed.stage === 'error') {
        finished = true;
        source.close();
      }
      onEvent(parsed);
    } catch {
      // Ignore malformed SSE frame
    }
  };

  source.onerror = () => {
    if (!finished) {
      source.close();
      onStreamError('Koneksi pemantauan progres terputus dari server.');
    }
  };

  return () => {
    finished = true;
    source.close();
  };
}

export async function downloadPreparedFileWithProgress(
  jobId: string,
  fallbackFilename: string,
  onTransferProgress: (percent: number, receivedBytes: number, totalBytes: number | null) => void
): Promise<string> {
  const response = await fetch(`/api/download/file/${encodeURIComponent(jobId)}`, {
    method: 'GET',
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const contentLengthHeader = response.headers.get('content-length');
  const totalBytes = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) || null : null;

  let resolvedFilename = fallbackFilename;
  const disposition = response.headers.get('content-disposition');
  if (disposition) {
    const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    const asciiMatch = disposition.match(/filename="([^"]+)"/i);
    if (utfMatch?.[1]) {
      resolvedFilename = decodeURIComponent(utfMatch[1]);
    } else if (asciiMatch?.[1]) {
      resolvedFilename = asciiMatch[1];
    }
  }

  if (!response.body) {
    const blob = await response.blob();
    triggerBrowserSave(blob, resolvedFilename);
    onTransferProgress(100, blob.size, blob.size);
    return resolvedFilename;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      receivedBytes += value.byteLength;
      const percent = totalBytes ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : 50;
      onTransferProgress(percent, receivedBytes, totalBytes);
    }
  }

  const contentType = response.headers.get('content-type') || 'application/octet-stream';
  const blob = new Blob(chunks as BlobPart[], { type: contentType });
  triggerBrowserSave(blob, resolvedFilename);
  onTransferProgress(100, receivedBytes, totalBytes ?? receivedBytes);
  return resolvedFilename;
}

export function triggerDirectFileDownload(jobId: string, filename: string): string {
  const anchor = document.createElement('a');
  anchor.href = `/api/download/file/${encodeURIComponent(jobId)}`;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  return filename;
}

function triggerBrowserSave(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
