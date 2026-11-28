import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { promisify } from 'node:util';
import yts from 'yt-search';
import type { VideoMetadata } from '../types.ts';
import { AppError, formatDuration } from '../utils/youtube.ts';

const execFileAsync = promisify(execFile);

const SAVETUBE_AES_KEY_HEX = 'C5D58EF67A7584E4A29F6C35BBC4EB12';
const SAVETUBE_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36',
  Referer: 'https://save-tube.com/',
};

const FLVTO_HEADERS = {
  'Content-Type': 'application/json',
  Origin: 'https://ht.flvto.online',
  Referer: 'https://ht.flvto.online/',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
};

export interface SavetubeVideoFormat {
  quality: number;
  label: string;
  height?: number;
}

export interface SavetubeInfo {
  cdn: string;
  key: string;
  title: string;
  durationSeconds: number;
  thumbnail: string;
  videoFormats: SavetubeVideoFormat[];
}

export interface FlvtoMp3Result {
  link: string;
  title: string;
  durationSeconds: number;
  filesize: number | null;
}

function decryptSavetubePayload(encoded: string): Record<string, unknown> {
  const data = Buffer.from(encoded, 'base64');
  const iv = data.subarray(0, 16);
  const content = data.subarray(16);
  const key = Buffer.from(SAVETUBE_AES_KEY_HEX, 'hex');
  const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
  const decrypted = Buffer.concat([decipher.update(content), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as Record<string, unknown>;
}

export async function fetchYtSearchMetadata(
  videoId: string,
  canonicalUrl: string
): Promise<VideoMetadata> {
  try {
    const info = await yts({ videoId });
    const durationSeconds = Number(info.seconds ?? 0) || 0;
    return {
      videoId,
      canonicalUrl,
      title: info.title?.trim() || `YouTube Video (${videoId})`,
      channelName: info.author?.name?.trim() || 'Channel YouTube',
      durationSeconds,
      durationFormatted: info.timestamp || formatDuration(durationSeconds),
      thumbnailUrl:
        info.thumbnail ||
        info.image ||
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      viewCount: typeof info.views === 'number' ? info.views : null,
      isLive: false,
    };
  } catch (error) {
    throw new AppError(
      error instanceof Error
        ? `Gagal mengambil metadata video: ${error.message}`
        : 'Video tidak ditemukan atau tidak tersedia.',
      404,
      'VIDEO_UNAVAILABLE'
    );
  }
}

export async function fetchSavetubeInfo(
  canonicalUrl: string
): Promise<SavetubeInfo | null> {
  try {
    const cdnRes = await fetch('https://media.savetube.vip/api/random-cdn', {
      signal: AbortSignal.timeout(5000),
    });
    if (!cdnRes.ok) return null;
    const cdnJson = (await cdnRes.json()) as { cdn?: string };
    const cdn = cdnJson.cdn?.trim();
    if (!cdn) return null;

    const infoRes = await fetch(`https://${cdn}/v2/info`, {
      method: 'POST',
      headers: {
        ...SAVETUBE_HEADERS,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url: canonicalUrl }),
      signal: AbortSignal.timeout(8000),
    });
    if (!infoRes.ok) return null;
    const infoJson = (await infoRes.json()) as { data?: string };
    if (!infoJson.data) return null;

    const decoded = decryptSavetubePayload(infoJson.data);
    const rawVideoFormats = Array.isArray(decoded.video_formats)
      ? decoded.video_formats
      : [];

    const videoFormats: SavetubeVideoFormat[] = rawVideoFormats
      .map((item) => {
        const obj = item as Record<string, unknown>;
        const quality = Number(obj.quality ?? obj.height ?? 0);
        const height = Number(obj.height ?? obj.quality ?? 0);
        const label =
          typeof obj.label === 'string' && /^\d+p$/i.test(obj.label.trim())
            ? obj.label.trim()
            : quality > 0
              ? `${quality}p`
              : height > 0
                ? `${height}p`
                : '';
        return { quality, label, height };
      })
      .filter((f) => f.quality > 0 && f.label.length > 0);

    return {
      cdn,
      key: typeof decoded.key === 'string' ? decoded.key : '',
      title: typeof decoded.title === 'string' ? decoded.title : '',
      durationSeconds: Number(decoded.duration ?? 0) || 0,
      thumbnail: typeof decoded.thumbnail === 'string' ? decoded.thumbnail : '',
      videoFormats,
    };
  } catch {
    return null;
  }
}

export async function requestSavetubeDownloadUrl(
  cdn: string,
  key: string,
  downloadType: 'video' | 'audio',
  quality: number,
  canonicalUrl?: string
): Promise<string | null> {
  if (!cdn || !key) return null;

  let activeCdn = cdn;
  let activeKey = key;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(`https://${activeCdn}/download`, {
        method: 'POST',
        headers: {
          ...SAVETUBE_HEADERS,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          downloadType,
          quality: String(quality),
          key: activeKey,
        }),
        signal: AbortSignal.timeout(95000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          status?: boolean;
          message?: string;
          data?: { downloadUrl?: string } | null;
        };
        const url = json.data?.downloadUrl;
        if (typeof url === 'string' && url.startsWith('http')) {
          return url;
        }
      }
    } catch {
      // Retry on transient error / busy node
    }

    if (attempt < 2 && canonicalUrl) {
      await new Promise((r) => setTimeout(r, 1200));
      const refreshed = await fetchSavetubeInfo(canonicalUrl);
      if (refreshed?.cdn && refreshed.key) {
        activeCdn = refreshed.cdn;
        activeKey = refreshed.key;
      }
    }
  }

  return null;
}

export async function probeVideoFps(
  target: string,
  timeoutMs = 3500
): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=r_frame_rate,avg_frame_rate',
        '-of',
        'json',
        target,
      ],
      { timeout: timeoutMs }
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ r_frame_rate?: string; avg_frame_rate?: string }>;
    };
    const stream = parsed.streams?.[0];
    const rawRate = stream?.avg_frame_rate || stream?.r_frame_rate;
    if (!rawRate || !rawRate.includes('/')) return null;
    const [numStr, denStr] = rawRate.split('/');
    const num = Number.parseFloat(numStr);
    const den = Number.parseFloat(denStr);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;
    const fps = Math.round(num / den);
    return fps > 0 && fps <= 240 ? fps : null;
  } catch {
    return null;
  }
}

export async function probeSavetubeHighFps(
  cdn: string,
  key: string
): Promise<number | null> {
  if (!cdn || !key) return null;
  try {
    const res = await fetch(`https://${cdn}/download`, {
      method: 'POST',
      headers: {
        ...SAVETUBE_HEADERS,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        downloadType: 'video',
        quality: '720',
        key,
      }),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { downloadUrl?: string } | null };
    const url = json.data?.downloadUrl;
    if (!url || !url.startsWith('http')) return null;
    return await probeVideoFps(url, 3000);
  } catch {
    return null;
  }
}

export async function requestFlvtoMp3(
  videoId: string,
  maxAttempts = 8
): Promise<FlvtoMp3Result | null> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const res = await fetch('https://ht.flvto.online/converter', {
        method: 'POST',
        headers: FLVTO_HEADERS,
        body: JSON.stringify({ id: videoId, fileType: 'mp3' }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as {
        status?: string;
        msg?: string;
        error?: string;
        link?: string;
        title?: string;
        duration?: number;
        filesize?: number;
      };

      if (data.status === 'ok' && data.link && data.link.startsWith('http')) {
        return {
          link: data.link,
          title: data.title?.trim() || '',
          durationSeconds: Number(data.duration ?? 0) || 0,
          filesize:
            typeof data.filesize === 'number' && data.filesize > 0
              ? data.filesize
              : null,
        };
      }

      const isRetryable =
        data.msg === 'Retry again' ||
        data.error === 'Retry' ||
        data.status === 'processing';
      if (!isRetryable) {
        return null;
      }
    } catch {
      if (attempt === maxAttempts - 1) return null;
    }

    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return null;
}

export async function downloadHttpFileWithProgress(
  url: string,
  destinationPath: string,
  onProgress: (downloadedBytes: number, totalBytes: number | null) => void
): Promise<void> {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
    },
  });

  if (!response.ok || !response.body) {
    throw new AppError(
      `Gagal mengunduh berkas media dari server sumber (HTTP ${response.status}).`,
      502,
      'UPSTREAM_DOWNLOAD_FAILED'
    );
  }

  const lenHeader = response.headers.get('content-length');
  const totalBytes = lenHeader ? Number.parseInt(lenHeader, 10) || null : null;

  const fileStream = fs.createWriteStream(destinationPath);
  const reader = response.body.getReader();
  let downloadedBytes = 0;
  let lastReportAt = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const buffer = Buffer.from(value);
        if (!fileStream.write(buffer)) {
          await new Promise<void>((resolve) => fileStream.once('drain', resolve));
        }
        downloadedBytes += buffer.length;
        const now = Date.now();
        if (now - lastReportAt >= 200) {
          lastReportAt = now;
          onProgress(downloadedBytes, totalBytes);
        }
      }
    }
    onProgress(downloadedBytes, totalBytes ?? downloadedBytes);
    await new Promise<void>((resolve, reject) => {
      fileStream.on('error', reject);
      fileStream.end(resolve);
    });
  } catch (err) {
    fileStream.destroy();
    throw err;
  }
}
