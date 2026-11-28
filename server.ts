import 'dotenv/config';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  cleanupJob,
  createAndStartDownloadJob,
  getJob,
} from './server/services/downloader.ts';
import { extractVideoFormats } from './server/services/extractor.ts';
import type { DownloadProgressEvent, StartDownloadPayload } from './server/types.ts';
import { AppError, mapExtractorError } from './server/utils/youtube.ts';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

let ffmpegAvailable = false;
async function checkFfmpeg(): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function startServer(): Promise<void> {
  ffmpegAvailable = await checkFfmpeg();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // 1. Health endpoint for frontend connection indicator
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      status: 'connected',
      ffmpeg: ffmpegAvailable,
      timestamp: new Date().toISOString(),
    });
  });

  // 2. Extract video metadata & MP4/MP3 format options
  app.post('/api/formats', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url : '';
      const result = await extractVideoFormats(url);
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  // 3. Start download / conversion job
  app.post('/api/download/start', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const payload = req.body as StartDownloadPayload;
      const result = await createAndStartDownloadJob(payload);
      res.status(202).json(result);
    } catch (error) {
      next(error);
    }
  });

  // 4. Stream real-time job progress via Server-Sent Events (SSE)
  app.get('/api/download/progress/:jobId', (req: Request, res: Response, next: NextFunction) => {
    try {
      const jobId = String(req.params.jobId ?? '');
      const job = getJob(jobId);

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const sendEvent = (event: DownloadProgressEvent) => {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
        if (event.stage === 'ready' || event.stage === 'error') {
          res.end();
        }
      };

      const initialEvent: DownloadProgressEvent = {
        jobId: job.jobId,
        stage: job.stage,
        progress: Math.round(job.progress),
        message: job.message,
        filename: job.filename,
        fileSizeBytes: job.fileSizeBytes,
        error: job.error,
      };
      sendEvent(initialEvent);

      if (job.stage === 'ready' || job.stage === 'error') {
        return;
      }

      const listener = (event: DownloadProgressEvent) => {
        sendEvent(event);
      };
      job.emitter.on('progress', listener);

      const keepAlive = setInterval(() => {
        res.write(': ping\n\n');
      }, 15000);

      req.on('close', () => {
        clearInterval(keepAlive);
        job.emitter.off('progress', listener);
      });
    } catch (error) {
      next(error);
    }
  });

  // 5. Serve completed MP4/MP3 file and clean up temporary storage
  app.get('/api/download/file/:jobId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const jobId = String(req.params.jobId ?? '');
      const job = getJob(jobId);

      if (job.stage !== 'ready') {
        throw new AppError(
          job.stage === 'error'
            ? job.error || 'Proses media gagal diselesaikan.'
            : 'Berkas media masih dalam tahap pemrosesan.',
          job.stage === 'error' ? 409 : 425,
          'FILE_NOT_READY'
        );
      }

      const stat = await fsp.stat(job.outputFilePath);
      const encodedFilename = encodeURIComponent(job.filename);

      res.setHeader('Content-Type', job.contentType);
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${job.filename}"; filename*=UTF-8''${encodedFilename}`
      );
      res.setHeader('Cache-Control', 'no-store');

      const stream = fs.createReadStream(job.outputFilePath);
      let cleaned = false;
      const runCleanup = () => {
        if (!cleaned) {
          cleaned = true;
          void cleanupJob(job.jobId);
        }
      };

      res.on('finish', runCleanup);
      res.on('close', runCleanup);
      stream.on('error', (err) => {
        runCleanup();
        if (!res.headersSent) {
          next(err);
        }
      });

      stream.pipe(res);
    } catch (error) {
      next(error);
    }
  });

  // Return JSON 404 for unknown /api routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'Endpoint API tidak ditemukan.',
      code: 'NOT_FOUND',
    });
  });

  // Centralized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const mapped = mapExtractorError(err);
    res.status(mapped.statusCode).json({
      error: mapped.message,
      code: mapped.code,
    });
  });

  if (IS_PROD) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StreamVault server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
