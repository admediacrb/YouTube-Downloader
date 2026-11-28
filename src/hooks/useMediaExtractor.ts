import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  checkBackendHealth,
  downloadPreparedFileWithProgress,
  fetchVideoFormats,
  startDownloadJob,
  subscribeDownloadProgress,
  triggerDirectFileDownload,
} from '../services/api';
import type {
  AudioFormatOption,
  BackendHealthInfo,
  FormatDownloadState,
  FormatsResponse,
  VideoFormatOption,
} from '../types/media';
import { previewSanitizedFilename, validateYouTubeUrl } from '../utils/urlValidator';

export type MediaTab = 'mp4' | 'mp3';

export function useMediaExtractor() {
  const [urlInput, setUrlInput] = useState('');
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractErrorCode, setExtractErrorCode] = useState<string | null>(null);
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const [formatsData, setFormatsData] = useState<FormatsResponse | null>(null);
  const [activeTab, setActiveTab] = useState<MediaTab>('mp4');
  const [downloadStates, setDownloadStates] = useState<Record<string, FormatDownloadState>>({});
  const [health, setHealth] = useState<BackendHealthInfo>({
    state: 'checking',
    ffmpegReady: false,
    lastCheckedAt: null,
  });

  const activeUnsubscribesRef = useRef<Map<string, () => void>>(new Map());

  const validation = useMemo(() => validateYouTubeUrl(urlInput), [urlInput]);

  const refreshHealth = useCallback(async () => {
    setHealth((prev) => ({
      ...prev,
      state: prev.lastCheckedAt ? prev.state : 'checking',
    }));
    try {
      const res = await checkBackendHealth();
      setHealth({
        state: res.ok ? 'connected' : 'offline',
        ffmpegReady: Boolean(res.ffmpeg),
        lastCheckedAt: new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      });
    } catch {
      setHealth({
        state: 'offline',
        ffmpegReady: false,
        lastCheckedAt: new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      });
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
    const timer = setInterval(() => {
      void refreshHealth();
    }, 30_000);
    return () => {
      clearInterval(timer);
      for (const unsub of activeUnsubscribesRef.current.values()) {
        unsub();
      }
      activeUnsubscribesRef.current.clear();
    };
  }, [refreshHealth]);

  const clearInput = useCallback(() => {
    for (const unsub of activeUnsubscribesRef.current.values()) {
      unsub();
    }
    activeUnsubscribesRef.current.clear();
    setUrlInput('');
    setHasSubmitted(false);
    setExtractError(null);
    setExtractErrorCode(null);
    setClipboardNotice(null);
    setFormatsData(null);
    setDownloadStates({});
  }, []);

  const extractFormats = useCallback(
    async (overrideUrl?: string) => {
      const targetUrl = (overrideUrl ?? urlInput).trim();
      setHasSubmitted(true);
      setClipboardNotice(null);

      const check = validateYouTubeUrl(targetUrl);
      if (!check.isValid || !check.canonicalUrl) {
        setExtractError(
          check.errorMessage ||
            'Masukkan tautan YouTube yang valid (youtube.com/watch?v=..., youtu.be/..., atau youtube.com/shorts/...).'
        );
        setExtractErrorCode('INVALID_URL');
        return;
      }

      for (const unsub of activeUnsubscribesRef.current.values()) {
        unsub();
      }
      activeUnsubscribesRef.current.clear();

      setIsExtracting(true);
      setExtractError(null);
      setExtractErrorCode(null);
      setDownloadStates({});

      try {
        const data = await fetchVideoFormats(check.canonicalUrl);
        setFormatsData(data);
        setActiveTab(data.videoFormats.length > 0 ? 'mp4' : 'mp3');
      } catch (error) {
        setFormatsData(null);
        setExtractError(
          error instanceof Error
            ? error.message
            : 'Terjadi kesalahan saat mengambil informasi video.'
        );
        setExtractErrorCode(
          error && typeof error === 'object' && 'code' in error
            ? String((error as { code?: string }).code ?? '')
            : null
        );
      } finally {
        setIsExtracting(false);
      }
    },
    [urlInput]
  );

  const pasteFromClipboard = useCallback(async () => {
    setClipboardNotice(null);
    if (!navigator.clipboard?.readText) {
      setClipboardNotice('Browser tidak mengizinkan akses clipboard otomatis. Tempel tautan secara manual (Ctrl+V).');
      return;
    }

    try {
      const text = await navigator.clipboard.readText();
      const trimmed = text.trim();
      if (!trimmed) {
        setClipboardNotice('Clipboard kosong. Salin tautan video YouTube terlebih dahulu.');
        return;
      }
      setUrlInput(trimmed);
      setHasSubmitted(false);
      setExtractError(null);

      const check = validateYouTubeUrl(trimmed);
      if (check.isValid) {
        void extractFormats(trimmed);
      }
    } catch {
      setClipboardNotice('Izin membaca clipboard ditolak browser. Tempel tautan secara manual (Ctrl+V).');
    }
  }, [extractFormats]);

  const startFormatDownload = useCallback(
    async (
      option:
        | { kind: 'mp4'; format: VideoFormatOption }
        | { kind: 'mp3'; format: AudioFormatOption }
    ) => {
      if (!formatsData) return;

      const formatId = option.format.id;
      const prevUnsub = activeUnsubscribesRef.current.get(formatId);
      if (prevUnsub) {
        prevUnsub();
        activeUnsubscribesRef.current.delete(formatId);
      }

      const suffix =
        option.kind === 'mp3'
          ? `${option.format.bitrateKbps}kbps`
          : option.format.qualityLabel;
      const expectedFilename = previewSanitizedFilename(
        formatsData.metadata.title,
        suffix,
        option.kind
      );

      setDownloadStates((prev) => ({
        ...prev,
        [formatId]: {
          formatId,
          status: 'fetching',
          progress: 4,
          message: 'Menghubungi server untuk menyiapkan media...',
          filename: expectedFilename,
        },
      }));

      try {
        const { jobId, filename } = await startDownloadJob({
          url: formatsData.metadata.canonicalUrl,
          type: option.kind,
          itag: option.kind === 'mp4' ? option.format.itag : undefined,
          qualityLabel: option.format.qualityLabel,
          targetFps: option.kind === 'mp4' ? option.format.fps : undefined,
          audioBitrate: option.kind === 'mp3' ? option.format.bitrateKbps : undefined,
        });

        let downloadTriggered = false;

        const unsub = subscribeDownloadProgress(
          jobId,
          (event) => {
            if (event.stage === 'error') {
              activeUnsubscribesRef.current.delete(formatId);
              setDownloadStates((prev) => ({
                ...prev,
                [formatId]: {
                  formatId,
                  status: 'error',
                  progress: 0,
                  message: event.error || event.message,
                  filename: event.filename || filename,
                  error: event.error || event.message,
                },
              }));
              return;
            }

            if (event.stage === 'ready') {
              activeUnsubscribesRef.current.delete(formatId);
              if (downloadTriggered) return;
              downloadTriggered = true;

              const resolvedName = event.filename || filename;
              const isLargeFile = (event.fileSizeBytes ?? 0) > 150 * 1024 * 1024;

              if (isLargeFile) {
                triggerDirectFileDownload(jobId, resolvedName);
                setDownloadStates((prev) => ({
                  ...prev,
                  [formatId]: {
                    formatId,
                    status: 'completed',
                    progress: 100,
                    message: 'Unduhan 4K/HD dimulai langsung oleh browser.',
                    filename: resolvedName,
                  },
                }));
                return;
              }

              setDownloadStates((prev) => ({
                ...prev,
                [formatId]: {
                  formatId,
                  status: 'downloading',
                  progress: 5,
                  message: 'Mengunduh file ke perangkat Anda...',
                  filename: resolvedName,
                },
              }));

              void downloadPreparedFileWithProgress(
                jobId,
                resolvedName,
                (transferPct) => {
                  setDownloadStates((prev) => ({
                    ...prev,
                    [formatId]: {
                      formatId,
                      status: 'downloading',
                      progress: transferPct,
                      message: `Mengunduh file ke perangkat (${transferPct}%)...`,
                      filename: event.filename || filename,
                    },
                  }));
                }
              )
                .then((savedFilename) => {
                  setDownloadStates((prev) => ({
                    ...prev,
                    [formatId]: {
                      formatId,
                      status: 'completed',
                      progress: 100,
                      message: 'Unduhan selesai.',
                      filename: savedFilename,
                    },
                  }));
                })
                .catch((err) => {
                  setDownloadStates((prev) => ({
                    ...prev,
                    [formatId]: {
                      formatId,
                      status: 'error',
                      progress: 0,
                      message:
                        err instanceof Error
                          ? err.message
                          : 'Gagal menyimpan file ke browser.',
                      filename: event.filename || filename,
                      error:
                        err instanceof Error
                          ? err.message
                          : 'Gagal menyimpan file ke browser.',
                    },
                  }));
                });
              return;
            }

            const clientStatus =
              event.stage === 'converting' ? 'converting' : 'fetching';

            setDownloadStates((prev) => ({
              ...prev,
              [formatId]: {
                formatId,
                status: clientStatus,
                progress: event.progress,
                message: event.message,
                filename: event.filename || filename,
              },
            }));
          },
          (streamErrMsg) => {
            activeUnsubscribesRef.current.delete(formatId);
            setDownloadStates((prev) => ({
              ...prev,
              [formatId]: {
                formatId,
                status: 'error',
                progress: 0,
                message: streamErrMsg,
                filename,
                error: streamErrMsg,
              },
            }));
          }
        );

        activeUnsubscribesRef.current.set(formatId, unsub);
      } catch (err) {
        setDownloadStates((prev) => ({
          ...prev,
          [formatId]: {
            formatId,
            status: 'error',
            progress: 0,
            message:
              err instanceof Error
                ? err.message
                : 'Gagal memulai proses pengunduhan.',
            filename: expectedFilename,
            error:
              err instanceof Error
                ? err.message
                : 'Gagal memulai proses pengunduhan.',
          },
        }));
      }
    },
    [formatsData]
  );

  return {
    urlInput,
    setUrlInput,
    hasSubmitted,
    validation,
    isExtracting,
    extractError,
    extractErrorCode,
    clipboardNotice,
    formatsData,
    activeTab,
    setActiveTab,
    downloadStates,
    health,
    refreshHealth,
    clearInput,
    pasteFromClipboard,
    extractFormats,
    startFormatDownload,
  };
}
