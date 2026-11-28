import {
  CheckCircle2,
  Download,
  FileAudio,
  FileVideo,
  Loader2,
  RotateCcw,
  Volume2,
  VolumeX,
  AlertTriangle,
} from 'lucide-react';
import type { MediaTab } from '../hooks/useMediaExtractor';
import type {
  AudioFormatOption,
  FormatDownloadState,
  VideoFormatOption,
} from '../types/media';
import { previewSanitizedFilename } from '../utils/urlValidator';

interface FormatTabsTableProps {
  videoTitle: string;
  activeTab: MediaTab;
  onTabChange: (tab: MediaTab) => void;
  videoFormats: VideoFormatOption[];
  audioFormats: AudioFormatOption[];
  externalConverterUrl?: string | null;
  downloadStates: Record<string, FormatDownloadState>;
  onDownloadVideo: (format: VideoFormatOption) => void;
  onDownloadAudio: (format: AudioFormatOption) => void;
}

const STAGE_LABELS: Record<FormatDownloadState['status'], string> = {
  idle: 'Siap diunduh',
  fetching: 'Fetching',
  converting: 'Merging / Converting',
  downloading: 'Downloading',
  completed: 'Completed',
  error: 'Error',
};

function DownloadActionCell({
  state,
  expectedFilename,
  onStart,
}: {
  state: FormatDownloadState | undefined;
  expectedFilename: string;
  onStart: () => void;
}) {
  const status = state?.status ?? 'idle';
  const isBusy = status === 'fetching' || status === 'converting' || status === 'downloading';

  return (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <div className="flex items-center justify-between gap-2 sm:justify-end">
        {status === 'completed' ? (
          <button
            type="button"
            onClick={onStart}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span>Unduh Ulang</span>
          </button>
        ) : status === 'error' ? (
          <button
            type="button"
            onClick={onStart}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Coba Lagi</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={isBusy}
            onClick={onStart}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-wait disabled:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isBusy ? STAGE_LABELS[status] : 'Download'}</span>
          </button>
        )}
      </div>

      {state && status !== 'idle' && (
        <div className="w-full min-w-[200px] sm:max-w-[260px]">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                status === 'error'
                  ? 'text-red-700'
                  : status === 'completed'
                    ? 'text-emerald-700'
                    : 'text-slate-700'
              }`}
            >
              {status === 'error' && <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              <span>{STAGE_LABELS[status]}</span>
            </span>
            {status !== 'error' && (
              <span className="font-mono text-slate-500 tabular-nums">
                {state.progress}%
              </span>
            )}
          </div>

          {status !== 'error' && (
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full transition-all duration-200 ${
                  status === 'completed' ? 'bg-emerald-600' : 'bg-red-600'
                }`}
                style={{ width: `${Math.max(4, state.progress)}%` }}
              />
            </div>
          )}

          <p
            className={`mt-1 truncate text-[11px] ${
              status === 'error' ? 'text-red-600 whitespace-normal' : 'text-slate-500'
            }`}
            title={state.error || state.message}
          >
            {status === 'error'
              ? state.error || state.message
              : state.filename || expectedFilename}
          </p>
        </div>
      )}
    </div>
  );
}

export function FormatTabsTable({
  videoTitle,
  activeTab,
  onTabChange,
  videoFormats,
  audioFormats,
  externalConverterUrl,
  downloadStates,
  onDownloadVideo,
  onDownloadAudio,
}: FormatTabsTableProps) {
  return (
    <section id="formats" aria-label="Daftar Kualitas Unduhan">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="Pilih jenis media"
            className="inline-flex w-fit items-center gap-1 rounded-lg bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mp4'}
              onClick={() => onTabChange('mp4')}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'mp4'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileVideo className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Video (MP4)</span>
              <span className="font-mono text-slate-400 tabular-nums">{videoFormats.length}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mp3'}
              onClick={() => onTabChange('mp3')}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'mp3'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileAudio className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Audio (MP3)</span>
              <span className="font-mono text-slate-400 tabular-nums">{audioFormats.length}</span>
            </button>
          </div>

          <p className="text-xs text-slate-500">
            {activeTab === 'mp4'
              ? 'Resolusi di atas 360p digabungkan otomatis dengan audio melalui FFmpeg.'
              : 'Dikonversi ke MP3 stereo 44.1 kHz lengkap dengan tag judul & channel.'}
          </p>
        </div>

        {activeTab === 'mp4' ? (
          videoFormats.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <p className="text-sm font-medium text-slate-900">
                Stream video MP4 langsung tidak tersedia untuk video berdurasi sangat panjang ini.
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                Audio MP3 tetap dapat diunduh langsung dengan cepat, atau buka konverter eksternal untuk opsi video MP4.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onTabChange('mp3')}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileAudio className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Unduh Audio (MP3)</span>
                </button>
                {externalConverterUrl && (
                  <a
                    href={externalConverterUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Buka Konverter Eksternal</span>
                  </a>
                )}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              <div className="hidden grid-cols-[1.2fr_0.9fr_1.4fr_1fr_1.5fr] items-center gap-4 bg-slate-50/70 px-5 py-2.5 text-xs font-medium text-slate-500 md:grid">
                <span>Resolusi</span>
                <span>FPS &amp; Codec</span>
                <span>Status Audio</span>
                <span className="text-right">Perkiraan Ukuran</span>
                <span className="text-right">Aksi</span>
              </div>

              {videoFormats.map((format) => {
                const expectedFilename = previewSanitizedFilename(
                  videoTitle,
                  format.qualityLabel,
                  'mp4'
                );
                return (
                  <div
                    key={format.id}
                    className="grid grid-cols-1 items-center gap-3 px-5 py-4 transition-colors hover:bg-slate-50/60 md:grid-cols-[1.2fr_0.9fr_1.4fr_1fr_1.5fr] md:gap-4"
                  >
                    <div>
                      <div className="flex items-baseline gap-2">
                        <span className="font-display text-base font-semibold text-slate-900 tabular-nums">
                          {format.qualityLabel}
                        </span>
                        <span className="font-mono text-xs text-slate-500">.mp4</span>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 md:hidden">
                        <span className={format.fps >= 50 ? 'font-semibold text-red-600' : ''}>
                          {format.fps > 0 ? `${format.fps} fps` : '30 fps'}
                        </span>
                        {' · '}
                        {format.codec} · {format.estimatedSizeLabel}
                      </p>
                    </div>

                    <div className="hidden font-mono text-xs tabular-nums md:block">
                      <span
                        className={
                          format.fps >= 50
                            ? 'font-semibold text-red-600'
                            : 'font-medium text-slate-700'
                        }
                      >
                        {format.fps > 0 ? `${format.fps} fps` : '30 fps'}
                      </span>
                      <span className="text-slate-400"> · </span>
                      <span className="text-slate-600">{format.codec}</span>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs">
                      {format.hasAudio ? (
                        <>
                          <Volume2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                          <span className="font-medium text-slate-700">Audio bawaan</span>
                        </>
                      ) : (
                        <>
                          <VolumeX className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                          <span className="text-slate-600">Perlu muxing (otomatis)</span>
                        </>
                      )}
                    </div>

                    <div className="hidden text-right font-mono text-xs font-medium text-slate-700 tabular-nums md:block">
                      {format.estimatedSizeLabel}
                    </div>

                    <DownloadActionCell
                      state={downloadStates[format.id]}
                      expectedFilename={expectedFilename}
                      onStart={() => onDownloadVideo(format)}
                    />
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="divide-y divide-slate-100">
            <div className="hidden grid-cols-[1fr_1.5fr_1fr_1fr_1.5fr] items-center gap-4 bg-slate-50/70 px-5 py-2.5 text-xs font-medium text-slate-500 md:grid">
              <span>Bitrate</span>
              <span>Profil Audio</span>
              <span>Sampling</span>
              <span className="text-right">Estimasi Ukuran</span>
              <span className="text-right">Aksi</span>
            </div>

            {audioFormats.map((format) => {
              const expectedFilename = previewSanitizedFilename(
                videoTitle,
                `${format.bitrateKbps}kbps`,
                'mp3'
              );
              return (
                <div
                  key={format.id}
                  className="grid grid-cols-1 items-center gap-3 px-5 py-4 transition-colors hover:bg-slate-50/60 md:grid-cols-[1fr_1.5fr_1fr_1fr_1.5fr] md:gap-4"
                >
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-display text-base font-semibold text-slate-900 tabular-nums">
                        {format.qualityLabel}
                      </span>
                      <span className="font-mono text-xs text-slate-500">.mp3</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 md:hidden">
                      {format.profileLabel} · {format.estimatedSizeLabel}
                    </p>
                  </div>

                  <div className="hidden text-xs font-medium text-slate-700 md:block">
                    {format.profileLabel}
                  </div>

                  <div className="hidden font-mono text-xs text-slate-600 tabular-nums md:block">
                    {format.sampleRateLabel}
                  </div>

                  <div className="hidden text-right font-mono text-xs font-medium text-slate-700 tabular-nums md:block">
                    {format.estimatedSizeLabel}
                  </div>

                  <DownloadActionCell
                    state={downloadStates[format.id]}
                    expectedFilename={expectedFilename}
                    onStart={() => onDownloadAudio(format)}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
