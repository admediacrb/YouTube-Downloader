const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
]);

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export interface UrlValidationResult {
  isValid: boolean;
  videoId: string | null;
  canonicalUrl: string | null;
  errorMessage: string | null;
}

export function validateYouTubeUrl(rawInput: string): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      isValid: false,
      videoId: null,
      canonicalUrl: null,
      errorMessage: null,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      isValid: false,
      videoId: null,
      canonicalUrl: null,
      errorMessage:
        'Format tautan tidak valid. Gunakan format https://youtube.com/watch?v=..., https://youtu.be/..., atau https://youtube.com/shorts/...',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      isValid: false,
      videoId: null,
      canonicalUrl: null,
      errorMessage: 'Tautan harus menggunakan protokol HTTP atau HTTPS.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    return {
      isValid: false,
      videoId: null,
      canonicalUrl: null,
      errorMessage: 'Hanya tautan dari domain youtube.com atau youtu.be yang didukung.',
    };
  }

  let videoId: string | null = null;

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
  } else {
    const pathname = parsed.pathname;
    if (pathname === '/watch' || pathname === '/watch/') {
      videoId = parsed.searchParams.get('v');
    } else if (
      pathname.startsWith('/shorts/') ||
      pathname.startsWith('/embed/') ||
      pathname.startsWith('/live/')
    ) {
      videoId = parsed.pathname.split('/').filter(Boolean)[1] ?? null;
    }
  }

  if (!videoId || !VIDEO_ID_REGEX.test(videoId)) {
    return {
      isValid: false,
      videoId: null,
      canonicalUrl: null,
      errorMessage: 'ID video YouTube (11 karakter) tidak ditemukan dalam tautan ini.',
    };
  }

  return {
    isValid: true,
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    errorMessage: null,
  };
}

export function previewSanitizedFilename(
  rawTitle: string,
  suffix: string,
  ext: 'mp4' | 'mp3'
): string {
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

  const safeSuffix = suffix.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
  return `${safeSuffix ? `${safeBase}_${safeSuffix}` : safeBase}.${ext}`;
}
