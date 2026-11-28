import { Ytdl } from '@distube/ytdl-core';
import type {
  AudioFormatOption,
  FormatsResponse,
  VideoFormatOption,
  VideoMetadata,
} from '../types.ts';
import {
  AppError,
  formatBytes,
  formatDuration,
  mapExtractorError,
  parseYouTubeUrl,
} from '../utils/youtube.ts';

import {
  fetchSavetubeInfo,
  fetchYtSearchMetadata,
  probeSavetubeHighFps,
  requestFlvtoMp3,
  requestSavetubeDownloadUrl,
} from './fallbackProviders.ts';

const youtubeCookie = process.env.YOUTUBE_COOKIE?.trim() || undefined;
const ytdl = new Ytdl(youtubeCookie ? { cookie: youtubeCookie } : undefined);

const CLOUD_FALLBACK_CODES = new Set([
  'BOT_VERIFICATION_REQUIRED',
  'PLAYER_INIT_FAILED',
  'RATE_LIMITED',
  'EXTRACTION_FAILED',
  'NO_FORMATS_FOUND',
  'AGE_RESTRICTED',
  'INCOMPLETE_METADATA',
]);

function isCloudFallbackEligible(err: AppError): boolean {
  return CLOUD_FALLBACK_CODES.has(err.code);
}

interface RawYtdlFormat {
  itag?: number;
  url?: string;
  mimeType?: string;
  qualityLabel?: string;
  height?: number;
  width?: number;
  fps?: number;
  hasVideo?: boolean;
  hasAudio?: boolean;
  contentLength?: string | number;
  bitrate?: number;
  audioBitrate?: number;
  codecs?: string;
  videoCodec?: string;
  audioCodec?: string;
}

interface RawYtdlInfo {
  videoDetails?: {
    videoId?: string;
    title?: string;
    lengthSeconds?: string | number;
    viewCount?: string | number;
    isLiveContent?: boolean;
    isPrivate?: boolean;
    author?: { name?: string };
    ownerChannelName?: string;
    thumbnails?: Array<{ url: string; width?: number; height?: number }>;
  };
  formats?: RawYtdlFormat[];
}

function parseContentLength(raw: string | number | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

function estimateBytes(
  fmt: RawYtdlFormat,
  durationSeconds: number
): number | null {
  const exact = parseContentLength(fmt.contentLength);
  if (exact) return exact;

  if (durationSeconds > 0 && fmt.bitrate && Number.isFinite(fmt.bitrate)) {
    return Math.round((fmt.bitrate * durationSeconds) / 8);
  }
  return null;
}

function estimateMp4BytesByHeight(
  height: number,
  durationSeconds: number
): number | null {
  if (durationSeconds <= 0) return null;
  let kbps = 600;
  if (height >= 2160) kbps = 14000;
  else if (height >= 1440) kbps = 8000;
  else if (height >= 1080) kbps = 3800;
  else if (height >= 720) kbps = 1800;
  else if (height >= 480) kbps = 950;
  else if (height >= 360) kbps = 550;
  else kbps = 280;
  return Math.round(durationSeconds * ((kbps * 1000) / 8));
}

function isMp4Container(fmt: RawYtdlFormat): boolean {
  const mime = (fmt.mimeType ?? '').toLowerCase();
  return mime.includes('video/mp4');
}

function isH264Codec(fmt: RawYtdlFormat): boolean {
  const codecs = `${fmt.codecs ?? ''} ${fmt.videoCodec ?? ''} ${fmt.mimeType ?? ''}`.toLowerCase();
  return codecs.includes('avc1') || codecs.includes('h264');
}

function pickBestAudioFormat(formats: RawYtdlFormat[]): RawYtdlFormat | null {
  const audioOnly = formats.filter(
    (f) => Boolean(f.url) && !f.hasVideo && f.hasAudio
  );
  if (audioOnly.length === 0) return null;

  audioOnly.sort((a, b) => {
    const aM4a = (a.mimeType ?? '').toLowerCase().includes('audio/mp4') ? 1 : 0;
    const bM4a = (b.mimeType ?? '').toLowerCase().includes('audio/mp4') ? 1 : 0;
    const aBitrate = a.audioBitrate ?? a.bitrate ?? 0;
    const bBitrate = b.audioBitrate ?? b.bitrate ?? 0;
    if (aM4a !== bM4a) return bM4a - aM4a;
    return bBitrate - aBitrate;
  });

  return audioOnly[0] ?? null;
}

function pickBestThumbnail(
  videoId: string,
  thumbnails?: Array<{ url: string; width?: number; height?: number }>
): string {
  if (thumbnails && thumbnails.length > 0) {
    const sorted = [...thumbnails].sort(
      (a, b) => (b.width ?? 0) - (a.width ?? 0)
    );
    const best = sorted.find((t) => t.url?.startsWith('https://'));
    if (best) return best.url;
  }
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function buildAudioPresets(durationSeconds: number): AudioFormatOption[] {
  const safeDuration = durationSeconds > 0 ? durationSeconds : 180;
  const presets: Array<{ bitrateKbps: 320 | 192 | 128; profileLabel: string }> = [
    { bitrateKbps: 320, profileLabel: 'Kualitas Studio (Tertinggi)' },
    { bitrateKbps: 192, profileLabel: 'Kualitas Seimbang (Direkomendasikan)' },
    { bitrateKbps: 128, profileLabel: 'Kualitas Standar (Hemat Kuota)' },
  ];

  return presets.map((preset) => {
    const estimatedBytes = Math.round(
      safeDuration * ((preset.bitrateKbps * 1000) / 8)
    );
    return {
      id: `mp3-${preset.bitrateKbps}`,
      bitrateKbps: preset.bitrateKbps,
      qualityLabel: `${preset.bitrateKbps} kbps`,
      profileLabel: preset.profileLabel,
      container: 'mp3',
      sampleRateLabel: '44.1 kHz Stereo',
      estimatedBytes,
      estimatedSizeLabel: formatBytes(estimatedBytes),
    };
  });
}

async function fetchYtdlInfo(canonicalUrl: string): Promise<RawYtdlInfo> {
  try {
    const info = (await ytdl.getInfo(canonicalUrl)) as unknown as RawYtdlInfo;
    if (!info || !info.videoDetails || !Array.isArray(info.formats)) {
      throw new AppError(
        'Metadata video tidak lengkap atau format tidak tersedia.',
        500,
        'INCOMPLETE_METADATA'
      );
    }
    return info;
  } catch (error) {
    throw mapExtractorError(error);
  }
}

async function extractFallbackFormats(
  videoId: string,
  canonicalUrl: string
): Promise<FormatsResponse> {
  const [ytsResult, savetubeResult, flvtoResult] = await Promise.allSettled([
    fetchYtSearchMetadata(videoId, canonicalUrl),
    fetchSavetubeInfo(canonicalUrl),
    requestFlvtoMp3(videoId, 2),
  ]);

  const ytsMeta = ytsResult.status === 'fulfilled' ? ytsResult.value : null;
  const savetube = savetubeResult.status === 'fulfilled' ? savetubeResult.value : null;
  const flvto = flvtoResult.status === 'fulfilled' ? flvtoResult.value : null;

  if (!ytsMeta && !savetube && !flvto) {
    throw new AppError(
      'Video tidak ditemukan, bersifat pribadi, atau sedang tidak tersedia.',
      404,
      'VIDEO_UNAVAILABLE'
    );
  }

  const durationSeconds =
    ytsMeta?.durationSeconds ||
    savetube?.durationSeconds ||
    Math.round(flvto?.durationSeconds ?? 0) ||
    0;

  const metadata: VideoMetadata = {
    videoId,
    canonicalUrl,
    title:
      ytsMeta?.title ||
      savetube?.title ||
      flvto?.title ||
      `YouTube Video (${videoId})`,
    channelName: ytsMeta?.channelName || 'Channel YouTube',
    durationSeconds,
    durationFormatted: ytsMeta?.durationFormatted || formatDuration(durationSeconds),
    thumbnailUrl:
      ytsMeta?.thumbnailUrl ||
      savetube?.thumbnail ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    viewCount: ytsMeta?.viewCount ?? null,
    isLive: false,
  };

  const uniqueHeights: number[] = [];
  const seenHeights = new Set<number>();
  if (savetube && savetube.videoFormats.length > 0) {
    for (const fmt of savetube.videoFormats) {
      const q = fmt.quality || fmt.height || 0;
      if (!q || q <= 0 || seenHeights.has(q)) continue;
      seenHeights.add(q);
      uniqueHeights.push(q);
    }
  }

  let detectedHighFps: number | null = null;
  if (savetube && uniqueHeights.length > 0) {
    detectedHighFps = await probeSavetubeHighFps(savetube.cdn, savetube.key);
  }
  const titleMentions60Fps = /\b(60\s*fps|60p|4k\s*60|1080p60|720p60)\b/i.test(
    metadata.title
  );
  const highFps =
    detectedHighFps !== null
      ? detectedHighFps >= 50
        ? 60
        : detectedHighFps
      : titleMentions60Fps
        ? 60
        : 30;

  const videoFormats: VideoFormatOption[] = [];
  for (const q of uniqueHeights.sort((a, b) => b - a)) {
    const estimatedBytes = estimateMp4BytesByHeight(q, durationSeconds);

    if (q >= 720 && highFps >= 50) {
      videoFormats.push({
        id: `mp4-st-${q}-60`,
        itag: q,
        qualityLabel: `${q}p60`,
        height: q,
        fps: 60,
        container: 'mp4',
        codec: 'H.264 / AAC',
        hasAudio: true,
        needsMuxing: false,
        estimatedBytes,
        estimatedSizeLabel: formatBytes(estimatedBytes),
      });

      if (q === 1080 || q === 720) {
        videoFormats.push({
          id: `mp4-st-${q}-30`,
          itag: q,
          qualityLabel: `${q}p`,
          height: q,
          fps: 30,
          container: 'mp4',
          codec: 'H.264 / AAC',
          hasAudio: true,
          needsMuxing: false,
          estimatedBytes,
          estimatedSizeLabel: formatBytes(estimatedBytes),
        });
      }
    } else {
      const fps = q < 720 ? Math.min(highFps, 30) : highFps;
      videoFormats.push({
        id: `mp4-st-${q}-${fps}`,
        itag: q,
        qualityLabel: `${q}p`,
        height: q,
        fps,
        container: 'mp4',
        codec: 'H.264 / AAC',
        hasAudio: true,
        needsMuxing: false,
        estimatedBytes,
        estimatedSizeLabel: formatBytes(estimatedBytes),
      });
    }
  }

  return {
    metadata,
    videoFormats,
    audioFormats: buildAudioPresets(durationSeconds),
    isFallbackMode: true,
    externalConverterUrl:
      videoFormats.length === 0 ? `https://y2mate.gs/#${videoId}/mp4` : null,
  };
}

export async function extractVideoFormats(rawUrl: string): Promise<FormatsResponse> {
  const { videoId, canonicalUrl } = parseYouTubeUrl(rawUrl);

  let info: RawYtdlInfo;
  try {
    info = await fetchYtdlInfo(canonicalUrl);
  } catch (error) {
    const mapped = mapExtractorError(error);
    if (!isCloudFallbackEligible(mapped)) {
      throw mapped;
    }
    return await extractFallbackFormats(videoId, canonicalUrl);
  }

  const details = info.videoDetails!;

  if (details.isPrivate) {
    throw new AppError(
      'Video ini bersifat pribadi (Private) dan tidak dapat diakses.',
      422,
      'VIDEO_PRIVATE'
    );
  }

  const durationSeconds = Number(details.lengthSeconds ?? 0) || 0;
  if (details.isLiveContent && durationSeconds === 0) {
    throw new AppError(
      'Video siaran langsung (Live Stream) aktif belum mendukung pengunduhan langsung.',
      400,
      'LIVE_STREAM_UNSUPPORTED'
    );
  }

  const formats = (info.formats ?? []).filter((f) => Boolean(f.url && f.itag));
  const bestAudio = pickBestAudioFormat(formats);
  const bestAudioBytes = bestAudio ? estimateBytes(bestAudio, durationSeconds) ?? 0 : 0;

  const videoCandidates = formats.filter(
    (f) => f.hasVideo && (f.height ?? 0) > 0
  );

  // Deduplicate by qualityLabel (e.g. "1080p", "1080p60", "720p", "360p")
  const bestByLabel = new Map<string, RawYtdlFormat>();

  for (const fmt of videoCandidates) {
    const height = fmt.height ?? 0;
    const fps = fmt.fps ?? 30;
    const label = fmt.qualityLabel || `${height}p${fps > 30 ? fps : ''}`;
    const existing = bestByLabel.get(label);

    if (!existing) {
      bestByLabel.set(label, fmt);
      continue;
    }

    const score = (f: RawYtdlFormat): number => {
      let s = 0;
      if (isMp4Container(f)) s += 100;
      if (isH264Codec(f)) s += 50;
      if (f.hasAudio) s += 25;
      if (parseContentLength(f.contentLength)) s += 10;
      return s;
    };

    if (score(fmt) > score(existing)) {
      bestByLabel.set(label, fmt);
    }
  }

  const videoFormats: VideoFormatOption[] = Array.from(bestByLabel.entries())
    .map(([label, fmt]) => {
      const height = fmt.height ?? 0;
      const fps = fmt.fps ?? 30;
      const hasAudio = Boolean(fmt.hasAudio);
      const videoBytes = estimateBytes(fmt, durationSeconds);
      const combinedBytes =
        videoBytes !== null
          ? hasAudio
            ? videoBytes
            : videoBytes + bestAudioBytes
          : null;

      const codecRaw = (fmt.videoCodec ?? fmt.codecs ?? '').split('.')[0].toUpperCase();
      const codec = codecRaw || (isMp4Container(fmt) ? 'AVC1' : 'VP9');

      return {
        id: `mp4-${fmt.itag}`,
        itag: fmt.itag!,
        qualityLabel: label,
        height,
        fps,
        container: 'mp4' as const,
        codec,
        hasAudio,
        needsMuxing: !hasAudio,
        estimatedBytes: combinedBytes,
        estimatedSizeLabel: formatBytes(combinedBytes),
      };
    })
    .sort((a, b) => {
      if (b.height !== a.height) return b.height - a.height;
      return b.fps - a.fps;
    });

  if (videoFormats.length === 0) {
    return await extractFallbackFormats(videoId, canonicalUrl);
  }

  const metadata: VideoMetadata = {
    videoId,
    canonicalUrl,
    title: details.title?.trim() || `YouTube Video (${videoId})`,
    channelName:
      details.author?.name?.trim() ||
      details.ownerChannelName?.trim() ||
      'Channel YouTube',
    durationSeconds,
    durationFormatted: formatDuration(durationSeconds),
    thumbnailUrl: pickBestThumbnail(videoId, details.thumbnails),
    viewCount: details.viewCount ? Number(details.viewCount) || null : null,
    isLive: Boolean(details.isLiveContent),
  };

  return {
    metadata,
    videoFormats,
    audioFormats: buildAudioPresets(durationSeconds),
    isFallbackMode: false,
    externalConverterUrl: null,
  };
}

export type ResolvedDownloadStreams =
  | {
      mode: 'ytdl';
      rawInfo: RawYtdlInfo;
      metadata: VideoMetadata;
      videoFormat: RawYtdlFormat | null;
      audioFormat: RawYtdlFormat | null;
      qualityLabel: string;
    }
  | {
      mode: 'direct';
      directUrl: string;
      metadata: VideoMetadata;
      qualityLabel: string;
    };

export async function openYtdlFormatStream(
  rawInfo: RawYtdlInfo,
  format: RawYtdlFormat
): Promise<NodeJS.ReadableStream> {
  const stream = await (
    ytdl as unknown as {
      download: (info: RawYtdlInfo, opts: { format: RawYtdlFormat }) => Promise<NodeJS.ReadableStream>;
    }
  ).download(rawInfo, { format });
  return stream;
}

async function resolveFallbackStreamsForDownload(
  videoId: string,
  canonicalUrl: string,
  type: 'mp4' | 'mp3',
  itag?: number,
  qualityLabel?: string
): Promise<ResolvedDownloadStreams> {
  const [ytsResult, savetubeResult] = await Promise.allSettled([
    fetchYtSearchMetadata(videoId, canonicalUrl),
    fetchSavetubeInfo(canonicalUrl),
  ]);

  const ytsMeta = ytsResult.status === 'fulfilled' ? ytsResult.value : null;
  const savetube = savetubeResult.status === 'fulfilled' ? savetubeResult.value : null;

  const durationSeconds = ytsMeta?.durationSeconds || savetube?.durationSeconds || 0;
  const metadata: VideoMetadata = ytsMeta ?? {
    videoId,
    canonicalUrl,
    title: savetube?.title || `YouTube Video (${videoId})`,
    channelName: 'Channel YouTube',
    durationSeconds,
    durationFormatted: formatDuration(durationSeconds),
    thumbnailUrl: savetube?.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    viewCount: null,
    isLive: false,
  };

  if (type === 'mp3') {
    const flvto = await requestFlvtoMp3(videoId, 10);
    if (flvto) {
      if (metadata.title.startsWith('YouTube Video') && flvto.title) {
        metadata.title = flvto.title;
      }
      if (metadata.durationSeconds === 0 && flvto.durationSeconds > 0) {
        metadata.durationSeconds = Math.round(flvto.durationSeconds);
        metadata.durationFormatted = formatDuration(metadata.durationSeconds);
      }
      return {
        mode: 'direct',
        directUrl: flvto.link,
        metadata,
        qualityLabel: 'mp3',
      };
    }

    if (savetube) {
      const audioUrl = await requestSavetubeDownloadUrl(
        savetube.cdn,
        savetube.key,
        'audio',
        128,
        canonicalUrl
      );
      if (audioUrl) {
        return {
          mode: 'direct',
          directUrl: audioUrl,
          metadata,
          qualityLabel: 'mp3',
        };
      }
    }

    throw new AppError(
      'Gagal memperoleh stream audio MP3 untuk video ini. Silakan coba beberapa saat lagi.',
      502,
      'AUDIO_STREAM_NOT_FOUND'
    );
  }

  // Fallback MP4 path via Savetube CDN
  if (savetube && savetube.videoFormats.length > 0) {
    const labelResolutionMatch = (qualityLabel ?? '').match(/^(\d{3,4})p/i);
    const parsedFromLabel = labelResolutionMatch
      ? Number.parseInt(labelResolutionMatch[1], 10)
      : 0;
    const parsedQuality =
      typeof itag === 'number' && itag > 0 ? itag : parsedFromLabel || 720;

    const available = savetube.videoFormats;
    const matched =
      available.find((f) => f.quality === parsedQuality || f.height === parsedQuality) ??
      available.sort((a, b) => (b.height ?? b.quality) - (a.height ?? a.quality))[0];

    const targetQuality = matched?.quality ?? 720;
    const videoUrl = await requestSavetubeDownloadUrl(
      savetube.cdn,
      savetube.key,
      'video',
      targetQuality,
      canonicalUrl
    );

    if (videoUrl) {
      const resolvedLabel =
        qualityLabel && /^\d{3,4}p(60)?$/i.test(qualityLabel.trim())
          ? qualityLabel.trim()
          : matched?.label || `${targetQuality}p`;
      return {
        mode: 'direct',
        directUrl: videoUrl,
        metadata,
        qualityLabel: resolvedLabel,
      };
    }

    throw new AppError(
      'Server konversi MP4 sedang sibuk untuk tautan ini. Silakan coba klik ulang beberapa saat lagi atau unduh melalui tab Audio (MP3).',
      429,
      'MP4_CONVERSION_BUSY'
    );
  }

  throw new AppError(
    'Konversi MP4 langsung di server tidak tersedia untuk video berdurasi sangat panjang yang dibatasi YouTube. Gunakan tab Audio (MP3) atau tautan konverter eksternal.',
    422,
    'MP4_DURATION_UNSUPPORTED'
  );
}

export async function resolveStreamsForDownload(
  rawUrl: string,
  type: 'mp4' | 'mp3',
  itag?: number,
  qualityLabel?: string
): Promise<ResolvedDownloadStreams> {
  const { videoId, canonicalUrl } = parseYouTubeUrl(rawUrl);

  let info: RawYtdlInfo;
  try {
    info = await fetchYtdlInfo(canonicalUrl);
  } catch (error) {
    const mapped = mapExtractorError(error);
    if (!isCloudFallbackEligible(mapped)) {
      throw mapped;
    }
    return await resolveFallbackStreamsForDownload(
      videoId,
      canonicalUrl,
      type,
      itag,
      qualityLabel
    );
  }

  const details = info.videoDetails!;
  const durationSeconds = Number(details.lengthSeconds ?? 0) || 0;
  const formats = (info.formats ?? []).filter((f) => Boolean(f.url && f.itag));
  const bestAudio = pickBestAudioFormat(formats);

  const metadata: VideoMetadata = {
    videoId,
    canonicalUrl,
    title: details.title?.trim() || `YouTube Video (${videoId})`,
    channelName:
      details.author?.name?.trim() ||
      details.ownerChannelName?.trim() ||
      'Channel YouTube',
    durationSeconds,
    durationFormatted: formatDuration(durationSeconds),
    thumbnailUrl: pickBestThumbnail(videoId, details.thumbnails),
    viewCount: details.viewCount ? Number(details.viewCount) || null : null,
    isLive: Boolean(details.isLiveContent),
  };

  if (type === 'mp3') {
    if (!bestAudio || !bestAudio.url) {
      return await resolveFallbackStreamsForDownload(
        videoId,
        canonicalUrl,
        type,
        itag,
        qualityLabel
      );
    }
    return {
      mode: 'ytdl',
      rawInfo: info,
      metadata,
      videoFormat: null,
      audioFormat: bestAudio,
      qualityLabel: 'mp3',
    };
  }

  let selectedVideo = itag
    ? formats.find((f) => f.itag === itag && f.hasVideo && f.url)
    : undefined;

  if (!selectedVideo) {
    selectedVideo = formats
      .filter((f) => f.hasVideo && f.url)
      .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0];
  }

  if (!selectedVideo || !selectedVideo.url) {
    return await resolveFallbackStreamsForDownload(
      videoId,
      canonicalUrl,
      type,
      itag,
      qualityLabel
    );
  }

  if (!selectedVideo.hasAudio && (!bestAudio || !bestAudio.url)) {
    return await resolveFallbackStreamsForDownload(
      videoId,
      canonicalUrl,
      type,
      itag,
      qualityLabel
    );
  }

  return {
    mode: 'ytdl',
    rawInfo: info,
    metadata,
    videoFormat: selectedVideo,
    audioFormat: selectedVideo.hasAudio ? null : bestAudio,
    qualityLabel: selectedVideo.qualityLabel || `${selectedVideo.height ?? 720}p`,
  };
}
