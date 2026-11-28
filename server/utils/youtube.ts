const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
]);

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export interface ParsedYouTubeUrl {
  videoId: string;
  canonicalUrl: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 400, code = 'BAD_REQUEST') {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function parseYouTubeUrl(rawInput: unknown): ParsedYouTubeUrl {
  if (typeof rawInput !== 'string') {
    throw new AppError('URL video harus berupa teks yang valid.', 400, 'INVALID_URL');
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new AppError('Masukkan tautan video YouTube terlebih dahulu.', 400, 'EMPTY_URL');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(
      'Format URL tidak valid. Gunakan tautan https://youtube.com/watch?v=..., https://youtu.be/..., atau https://youtube.com/shorts/...',
      400,
      'INVALID_URL'
    );
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError('Protokol URL harus HTTP atau HTTPS.', 400, 'INVALID_PROTOCOL');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(hostname)) {
    throw new AppError(
      'Domain tidak didukung. Hanya tautan youtube.com dan youtu.be yang diperbolehkan.',
      400,
      'UNSUPPORTED_HOST'
    );
  }

  let videoId: string | null = null;

  if (hostname === 'youtu.be' || hostname === 'www.youtu.be') {
    const segments = parsed.pathname.split('/').filter(Boolean);
    videoId = segments[0] ?? null;
  } else {
    const pathname = parsed.pathname;
    if (pathname === '/watch' || pathname === '/watch/') {
      videoId = parsed.searchParams.get('v');
    } else if (pathname.startsWith('/shorts/')) {
      const segments = pathname.split('/').filter(Boolean);
      videoId = segments[1] ?? null;
    } else if (pathname.startsWith('/embed/') || pathname.startsWith('/live/')) {
      const segments = pathname.split('/').filter(Boolean);
      videoId = segments[1] ?? null;
    }
  }

  if (!videoId || !VIDEO_ID_PATTERN.test(videoId)) {
    throw new AppError(
      'ID video YouTube tidak ditemukan atau tidak valid pada tautan tersebut.',
      400,
      'INVALID_VIDEO_ID'
    );
  }

  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export function sanitizeFilename(rawTitle: string, suffix: string, ext: 'mp4' | 'mp3'): string {
  const normalized = rawTitle
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/[^\w\s\-().[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const safeBase = (normalized || 'youtube-media')
    .slice(0, 96)
    .replace(/[\s.]+$/g, '')
    .replace(/\s+/g, '_');

  const safeSuffix = suffix
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 24);

  const combined = safeSuffix ? `${safeBase}_${safeSuffix}` : safeBase;
  return `${combined}.${ext}`;
}

export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '0:00';
  }
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) {
    return 'Estimasi tidak tersedia';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const decimals = unitIndex >= 2 ? 1 : 0;
  return `~${value.toFixed(decimals)} ${units[unitIndex]}`;
}

export function mapExtractorError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  const attempts =
    typeof error === 'object' && error !== null && 'attempts' in error
      ? (error as { attempts?: Array<{ code?: string; reason?: string }> }).attempts
      : undefined;

  if (Array.isArray(attempts)) {
    const botAttempt = attempts.find(
      (a) => a.code === 'BOT_CHECK' || (a.reason ?? '').toLowerCase().includes('not a bot')
    );
    if (botAttempt) {
      return new AppError(
        'YouTube membatasi akses video ini karena verifikasi anti-bot pada IP server. Coba tautan video lain atau coba kembali nanti.',
        429,
        'BOT_VERIFICATION_REQUIRED'
      );
    }
    const privateAttempt = attempts.find((a) =>
      (a.reason ?? '').toLowerCase().includes('private')
    );
    if (privateAttempt) {
      return new AppError(
        'Video ini bersifat pribadi (Private) dan tidak dapat diakses.',
        422,
        'VIDEO_PRIVATE'
      );
    }
  }

  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const lower = rawMessage.toLowerCase();

  if (lower.includes('private') || lower.includes('pribadi')) {
    return new AppError('Video ini bersifat pribadi (Private) dan tidak dapat diakses.', 422, 'VIDEO_PRIVATE');
  }
  if (lower.includes('unavailable') || lower.includes('not available') || lower.includes('removed')) {
    return new AppError('Video tidak tersedia, telah dihapus, atau dibatasi wilayah.', 404, 'VIDEO_UNAVAILABLE');
  }
  if (lower.includes('not a bot') || lower.includes('confirm you')) {
    return new AppError(
      'YouTube membatasi akses video ini karena verifikasi anti-bot pada IP server. Coba tautan video lain atau coba kembali nanti.',
      429,
      'BOT_VERIFICATION_REQUIRED'
    );
  }
  if (lower.includes('could not prepare player')) {
    return new AppError(
      'Gagal menyiapkan pemutar YouTube untuk video ini. Coba tautan video lain atau ulangi beberapa saat lagi.',
      422,
      'PLAYER_INIT_FAILED'
    );
  }
  if (lower.includes('age') || lower.includes('sign in') || lower.includes('login')) {
    return new AppError(
      'Video dibatasi usia atau memerlukan login YouTube untuk diakses.',
      422,
      'AGE_RESTRICTED'
    );
  }
  if (lower.includes('429') || lower.includes('too many requests') || lower.includes('rate')) {
    return new AppError(
      'Permintaan ke YouTube sedang dibatasi sementara. Coba lagi dalam beberapa saat.',
      429,
      'RATE_LIMITED'
    );
  }
  if (lower.includes('enotfound') || lower.includes('econnrefused') || lower.includes('fetch failed') || lower.includes('timeout')) {
    return new AppError(
      'Gagal terhubung ke server YouTube. Periksa koneksi jaringan Anda dan coba lagi.',
      500,
      'NETWORK_ERROR'
    );
  }

  return new AppError(
    rawMessage ? `Gagal memproses video: ${rawMessage}` : 'Terjadi kesalahan saat mengekstrak video.',
    500,
    'EXTRACTION_FAILED'
  );
}
