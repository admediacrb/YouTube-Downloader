import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { DownloadProgressEvent, StartDownloadPayload } from '../types.ts';
import { AppError, mapExtractorError, parseYouTubeUrl, sanitizeFilename } from '../utils/youtube.ts';
import { downloadHttpFileWithProgress, probeVideoFps } from './fallbackProviders.ts';
import { openYtdlFormatStream, resolveStreamsForDownload } from './extractor.ts';

const TEMP_ROOT = path.resolve(os.tmpdir(), 'streamvault-jobs');
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JOB_TTL_MS = 15 * 60 * 1000;
const ALLOWED_AUDIO_BITRATES = new Set<number>([320, 192, 128]);

export interface DownloadJob {
  jobId: string;
  jobDir: string;
  outputFilePath: string;
  filename: string;
  contentType: string;
  stage: DownloadProgressEvent['stage'];
  progress: number;
  message: string;
  fileSizeBytes?: number;
  error?: string;
  createdAt: number;
  emitter: EventEmitter;
}

const jobs = new Map<string, DownloadJob>();

function ensureConfinedPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(TEMP_ROOT + path.sep)) {
    throw new AppError('Akses jalur berkas tidak valid.', 400, 'INVALID_PATH');
  }
  return resolved;
}

export function validateJobId(jobId: string): string {
  if (!UUID_V4_REGEX.test(jobId)) {
    throw new AppError('ID unduhan tidak valid.', 400, 'INVALID_JOB_ID');
  }
  return jobId;
}

export function getJob(jobId: string): DownloadJob {
  const safeId = validateJobId(jobId);
  const job = jobs.get(safeId);
  if (!job) {
    throw new AppError(
      'Sesi unduhan tidak ditemukan atau sudah kedaluwarsa.',
      404,
      'JOB_NOT_FOUND'
    );
  }
  return job;
}

export async function cleanupJob(jobId: string): Promise<void> {
  const job = jobs.get(jobId);
  if (!job) return;
  jobs.delete(jobId);
  try {
    const safeDir = ensureConfinedPath(job.jobDir);
    await fsp.rm(safeDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors on already-removed directories
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    if (now - job.createdAt > JOB_TTL_MS) {
      void cleanupJob(id);
    }
  }
}, 5 * 60 * 1000).unref();

function emitJobUpdate(
  job: DownloadJob,
  patch: Partial<Omit<DownloadProgressEvent, 'jobId' | 'filename'>>
): void {
  if (patch.stage !== undefined) job.stage = patch.stage;
  if (patch.progress !== undefined) job.progress = patch.progress;
  if (patch.message !== undefined) job.message = patch.message;
  if (patch.fileSizeBytes !== undefined) job.fileSizeBytes = patch.fileSizeBytes;
  if (patch.error !== undefined) job.error = patch.error;

  const event: DownloadProgressEvent = {
    jobId: job.jobId,
    stage: job.stage,
    progress: Math.max(0, Math.min(100, Math.round(job.progress))),
    message: job.message,
    filename: job.filename,
    fileSizeBytes: job.fileSizeBytes,
    error: job.error,
  };
  job.emitter.emit('progress', event);
}

async function downloadFormatToFile(
  rawInfo: Parameters<typeof openYtdlFormatStream>[0],
  format: Parameters<typeof openYtdlFormatStream>[1],
  destinationPath: string,
  onProgress: (downloadedBytes: number, totalBytes: number | null) => void
): Promise<void> {
  const safeDest = ensureConfinedPath(destinationPath);
  const rawLen = format.contentLength;
  const totalBytes =
    typeof rawLen === 'number'
      ? rawLen
      : typeof rawLen === 'string'
        ? Number.parseInt(rawLen, 10) || null
        : null;

  const nodeReadable = await openYtdlFormatStream(rawInfo, format);
  let downloadedBytes = 0;
  const fileStream = fs.createWriteStream(safeDest);

  await new Promise<void>((resolve, reject) => {
    nodeReadable.on('data', (chunk: Buffer) => {
      downloadedBytes += chunk.length;
      onProgress(downloadedBytes, totalBytes);
    });
    nodeReadable.on('error', reject);
    fileStream.on('error', reject);
    fileStream.on('finish', resolve);
    nodeReadable.pipe(fileStream);
  });
}

function runFfmpeg(
  args: string[],
  durationSeconds: number,
  onPercent: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-y', '-progress', 'pipe:1', '-nostats', ...args], {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderrBuffer = '';
    const totalUs = Math.max(durationSeconds, 1) * 1_000_000;

    proc.stdout.on('data', (chunk: Buffer) => {
      const lines = chunk.toString('utf8').split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const us = Number.parseInt(line.slice('out_time_us='.length), 10);
          if (Number.isFinite(us) && us >= 0) {
            const pct = Math.min(99, Math.max(0, (us / totalUs) * 100));
            onPercent(pct);
          }
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrBuffer = (stderrBuffer + chunk.toString('utf8')).slice(-2000);
    });

    proc.on('error', (err) => {
      reject(
        new AppError(
          `FFmpeg tidak dapat dijalankan: ${err.message}`,
          500,
          'FFMPEG_SPAWN_ERROR'
        )
      );
    });

    proc.on('close', (code) => {
      if (code === 0) {
        onPercent(100);
        resolve();
      } else {
        reject(
          new AppError(
            `Proses konversi media gagal (kode keluar ${code}). ${stderrBuffer.split('\n').slice(-2).join(' ')}`.trim(),
            500,
            'FFMPEG_FAILED'
          )
        );
      }
    });
  });
}

export async function createAndStartDownloadJob(
  payload: StartDownloadPayload
): Promise<{ jobId: string; filename: string }> {
  if (!payload || typeof payload !== 'object') {
    throw new AppError('Permintaan unduhan tidak valid.', 400, 'INVALID_PAYLOAD');
  }

  const type = payload.type;
  if (type !== 'mp4' && type !== 'mp3') {
    throw new AppError('Tipe format harus mp4 atau mp3.', 400, 'INVALID_TYPE');
  }

  const audioBitrate: 320 | 192 | 128 =
    payload.audioBitrate && ALLOWED_AUDIO_BITRATES.has(payload.audioBitrate)
      ? payload.audioBitrate
      : 192;

  const { videoId } = parseYouTubeUrl(payload.url);

  const jobId = crypto.randomUUID();
  const jobDir = ensureConfinedPath(path.resolve(TEMP_ROOT, jobId));
  await fsp.mkdir(jobDir, { recursive: true });

  const initialQuality =
    type === 'mp3'
      ? `${audioBitrate}kbps`
      : typeof payload.qualityLabel === 'string' && payload.qualityLabel.trim()
        ? payload.qualityLabel.trim()
        : typeof payload.itag === 'number'
          ? `${payload.itag}p`
          : 'mp4';
  const filename = sanitizeFilename(`youtube_${videoId}`, initialQuality, type);
  const outputFilePath = ensureConfinedPath(path.resolve(jobDir, filename));

  const job: DownloadJob = {
    jobId,
    jobDir,
    outputFilePath,
    filename,
    contentType: type === 'mp3' ? 'audio/mpeg' : 'video/mp4',
    stage: 'queued',
    progress: 2,
    message: 'Menyiapkan antrean proses media...',
    createdAt: Date.now(),
    emitter: new EventEmitter(),
  };
  jobs.set(jobId, job);

  void processDownloadJob(job, payload, type, audioBitrate).catch((err) => {
    const mapped = mapExtractorError(err);
    emitJobUpdate(job, {
      stage: 'error',
      progress: 0,
      message: mapped.message,
      error: mapped.message,
    });
  });

  return { jobId, filename };
}

async function processDownloadJob(
  job: DownloadJob,
  payload: StartDownloadPayload,
  type: 'mp4' | 'mp3',
  audioBitrate: 320 | 192 | 128
): Promise<void> {
  emitJobUpdate(job, {
    stage: 'fetching',
    progress: 5,
    message:
      type === 'mp4'
        ? `Menyiapkan stream video ${payload.qualityLabel || ''}...`.trim()
        : 'Menyiapkan stream audio MP3...',
  });

  const resolved = await resolveStreamsForDownload(
    payload.url,
    type,
    typeof payload.itag === 'number' ? payload.itag : undefined,
    typeof payload.qualityLabel === 'string' ? payload.qualityLabel : undefined
  );

  const suffix = type === 'mp3' ? `${audioBitrate}kbps` : resolved.qualityLabel;
  job.filename = sanitizeFilename(resolved.metadata.title, suffix, type);
  job.outputFilePath = ensureConfinedPath(path.resolve(job.jobDir, job.filename));

  if (resolved.mode === 'direct') {
    const { directUrl, metadata, qualityLabel } = resolved;

    if (type === 'mp4') {
      const shouldCheckDownsample30 =
        payload.targetFps === 30 &&
        metadata.durationSeconds <= 900 &&
        (qualityLabel === '1080p' || qualityLabel === '720p');

      if (!shouldCheckDownsample30) {
        emitJobUpdate(job, {
          stage: 'fetching',
          progress: 10,
          message: `Mengunduh video MP4 (${qualityLabel})...`,
        });

        await downloadHttpFileWithProgress(directUrl, job.outputFilePath, (dl, total) => {
          const ratio = total ? dl / total : 0.5;
          emitJobUpdate(job, {
            stage: 'fetching',
            progress: 10 + ratio * 88,
            message: `Mengunduh video MP4 (${qualityLabel})...`,
          });
        });

        const stat = await fsp.stat(job.outputFilePath);
        emitJobUpdate(job, {
          stage: 'ready',
          progress: 100,
          fileSizeBytes: stat.size,
          message: 'File MP4 siap dikirim ke browser.',
        });
        return;
      }

      const rawVideoPath = ensureConfinedPath(path.resolve(job.jobDir, 'source-video.mp4'));
      emitJobUpdate(job, {
        stage: 'fetching',
        progress: 10,
        message: `Mengunduh video MP4 (${qualityLabel})...`,
      });

      await downloadHttpFileWithProgress(directUrl, rawVideoPath, (dl, total) => {
        const ratio = total ? dl / total : 0.5;
        emitJobUpdate(job, {
          stage: 'fetching',
          progress: 10 + ratio * 55,
          message: `Mengunduh video MP4 (${qualityLabel})...`,
        });
      });

      const actualFps = await probeVideoFps(rawVideoPath, 4000);
      if (actualFps && actualFps > 35) {
        emitJobUpdate(job, {
          stage: 'converting',
          progress: 66,
          message: `Menyesuaikan frame rate ${qualityLabel} ke 30 fps...`,
        });

        await runFfmpeg(
          [
            '-i',
            rawVideoPath,
            '-vf',
            'fps=30',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '22',
            '-c:a',
            'copy',
            '-movflags',
            '+faststart',
            job.outputFilePath,
          ],
          metadata.durationSeconds,
          (pct) => {
            emitJobUpdate(job, {
              stage: 'converting',
              progress: 66 + pct * 0.32,
              message: `Menyesuaikan frame rate ${qualityLabel} ke 30 fps...`,
            });
          }
        );
      } else {
        await fsp.rename(rawVideoPath, job.outputFilePath);
      }

      const stat = await fsp.stat(job.outputFilePath);
      emitJobUpdate(job, {
        stage: 'ready',
        progress: 100,
        fileSizeBytes: stat.size,
        message: 'File MP4 siap dikirim ke browser.',
      });
      return;
    }

    // Direct MP3 path
    const rawAudioPath = ensureConfinedPath(path.resolve(job.jobDir, 'source-audio.mp3'));
    emitJobUpdate(job, {
      stage: 'fetching',
      progress: 8,
      message: 'Mengambil stream audio MP3...',
    });

    await downloadHttpFileWithProgress(directUrl, rawAudioPath, (dl, total) => {
      const ratio = total ? dl / total : 0.5;
      emitJobUpdate(job, {
        stage: 'fetching',
        progress: 8 + ratio * 55,
        message: 'Mengambil stream audio MP3...',
      });
    });

    const isVeryLongAudio = metadata.durationSeconds > 900;
    emitJobUpdate(job, {
      stage: 'converting',
      progress: 65,
      message: isVeryLongAudio
        ? 'Menyematkan metadata judul & channel pada MP3...'
        : `Mengonversi audio ke MP3 (${audioBitrate} kbps)...`,
    });

    const ffmpegArgs = isVeryLongAudio
      ? [
          '-i',
          rawAudioPath,
          '-vn',
          '-c:a',
          'copy',
          '-metadata',
          `title=${metadata.title}`,
          '-metadata',
          `artist=${metadata.channelName}`,
          job.outputFilePath,
        ]
      : [
          '-i',
          rawAudioPath,
          '-vn',
          '-codec:a',
          'libmp3lame',
          '-b:a',
          `${audioBitrate}k`,
          '-ar',
          '44100',
          '-ac',
          '2',
          '-metadata',
          `title=${metadata.title}`,
          '-metadata',
          `artist=${metadata.channelName}`,
          job.outputFilePath,
        ];

    await runFfmpeg(ffmpegArgs, Math.max(metadata.durationSeconds, 1), (pct) => {
      emitJobUpdate(job, {
        stage: 'converting',
        progress: 65 + pct * 0.33,
        message: isVeryLongAudio
          ? 'Menyematkan metadata judul & channel pada MP3...'
          : `Mengonversi audio ke MP3 (${audioBitrate} kbps)...`,
      });
    });

    const stat = await fsp.stat(job.outputFilePath);
    emitJobUpdate(job, {
      stage: 'ready',
      progress: 100,
      fileSizeBytes: stat.size,
      message: 'File MP3 siap dikirim ke browser.',
    });
    return;
  }

  const { rawInfo, metadata, videoFormat, audioFormat } = resolved;

  if (type === 'mp3') {
    const rawAudioPath = ensureConfinedPath(path.resolve(job.jobDir, 'source-audio.bin'));
    emitJobUpdate(job, {
      stage: 'fetching',
      progress: 8,
      message: 'Mengambil stream audio dari YouTube...',
    });

    await downloadFormatToFile(rawInfo, audioFormat!, rawAudioPath, (dl, total) => {
      const ratio = total ? dl / total : 0.5;
      emitJobUpdate(job, {
        stage: 'fetching',
        progress: 8 + ratio * 42,
        message: 'Mengambil stream audio dari YouTube...',
      });
    });

    emitJobUpdate(job, {
      stage: 'converting',
      progress: 52,
      message: `Mengonversi audio ke MP3 (${audioBitrate} kbps)...`,
    });

    await runFfmpeg(
      [
        '-i',
        rawAudioPath,
        '-vn',
        '-codec:a',
        'libmp3lame',
        '-b:a',
        `${audioBitrate}k`,
        '-ar',
        '44100',
        '-ac',
        '2',
        '-metadata',
        `title=${metadata.title}`,
        '-metadata',
        `artist=${metadata.channelName}`,
        job.outputFilePath,
      ],
      metadata.durationSeconds,
      (pct) => {
        emitJobUpdate(job, {
          stage: 'converting',
          progress: 52 + pct * 0.46,
          message: `Mengonversi audio ke MP3 (${audioBitrate} kbps)...`,
        });
      }
    );

    const stat = await fsp.stat(job.outputFilePath);
    emitJobUpdate(job, {
      stage: 'ready',
      progress: 100,
      fileSizeBytes: stat.size,
      message: 'File MP3 siap dikirim ke browser.',
    });
    return;
  }

  // MP4 path
  if (videoFormat!.hasAudio) {
    emitJobUpdate(job, {
      stage: 'fetching',
      progress: 10,
      message: `Mengunduh stream video MP4 (${resolved.qualityLabel})...`,
    });

    await downloadFormatToFile(rawInfo, videoFormat!, job.outputFilePath, (dl, total) => {
      const ratio = total ? dl / total : 0.5;
      emitJobUpdate(job, {
        stage: 'fetching',
        progress: 10 + ratio * 88,
        message: `Mengunduh stream video MP4 (${resolved.qualityLabel})...`,
      });
    });

    const stat = await fsp.stat(job.outputFilePath);
    emitJobUpdate(job, {
      stage: 'ready',
      progress: 100,
      fileSizeBytes: stat.size,
      message: 'File MP4 siap dikirim ke browser.',
    });
    return;
  }

  // Adaptive video + audio muxing via FFmpeg
  const rawVideoPath = ensureConfinedPath(path.resolve(job.jobDir, 'source-video.bin'));
  const rawAudioPath = ensureConfinedPath(path.resolve(job.jobDir, 'source-audio.bin'));

  emitJobUpdate(job, {
    stage: 'fetching',
    progress: 6,
    message: `Mengambil stream video ${resolved.qualityLabel} dan audio...`,
  });

  let videoRatio = 0;
  let audioRatio = 0;
  const updateFetchProgress = () => {
    const combined = videoRatio * 0.75 + audioRatio * 0.25;
    emitJobUpdate(job, {
      stage: 'fetching',
      progress: 6 + combined * 54,
      message: `Mengambil stream video ${resolved.qualityLabel} dan audio...`,
    });
  };

  await Promise.all([
    downloadFormatToFile(rawInfo, videoFormat!, rawVideoPath, (dl, total) => {
      videoRatio = total ? Math.min(1, dl / total) : 0.5;
      updateFetchProgress();
    }),
    downloadFormatToFile(rawInfo, audioFormat!, rawAudioPath, (dl, total) => {
      audioRatio = total ? Math.min(1, dl / total) : 0.5;
      updateFetchProgress();
    }),
  ]);

  emitJobUpdate(job, {
    stage: 'converting',
    progress: 62,
    message: `Menggabungkan (muxing) video ${resolved.qualityLabel} dan audio ke MP4...`,
  });

  const isMp4Video = (videoFormat!.mimeType ?? '').toLowerCase().includes('video/mp4');
  const ffmpegArgs = isMp4Video
    ? [
        '-i',
        rawVideoPath,
        '-i',
        rawAudioPath,
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
        job.outputFilePath,
      ]
    : [
        '-i',
        rawVideoPath,
        '-i',
        rawAudioPath,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
        job.outputFilePath,
      ];

  await runFfmpeg(ffmpegArgs, metadata.durationSeconds, (pct) => {
    emitJobUpdate(job, {
      stage: 'converting',
      progress: 62 + pct * 0.36,
      message: `Menggabungkan (muxing) video ${resolved.qualityLabel} dan audio ke MP4...`,
    });
  });

  const stat = await fsp.stat(job.outputFilePath);
  emitJobUpdate(job, {
    stage: 'ready',
    progress: 100,
    fileSizeBytes: stat.size,
    message: 'File MP4 hasil penggabungan siap dikirim ke browser.',
  });
}
