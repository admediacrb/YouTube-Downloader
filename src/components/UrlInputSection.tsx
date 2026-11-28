import { AlertCircle, ClipboardPaste, Link2, Loader2, Search, X } from 'lucide-react';
import type { FormEvent } from 'react';
import type { UrlValidationResult } from '../utils/urlValidator';

interface UrlInputSectionProps {
  urlInput: string;
  onUrlChange: (value: string) => void;
  hasSubmitted: boolean;
  validation: UrlValidationResult;
  isExtracting: boolean;
  extractError: string | null;
  extractErrorCode: string | null;
  clipboardNotice: string | null;
  backendOffline: boolean;
  onPaste: () => void;
  onClear: () => void;
  onSubmit: () => void;
  onTrySample: (sampleUrl: string) => void;
}

const SAMPLE_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

export function UrlInputSection({
  urlInput,
  onUrlChange,
  hasSubmitted,
  validation,
  isExtracting,
  extractError,
  extractErrorCode,
  clipboardNotice,
  backendOffline,
  onPaste,
  onClear,
  onSubmit,
  onTrySample,
}: UrlInputSectionProps) {
  const showInlineValidationError =
    Boolean(urlInput.trim()) && !validation.isValid && (hasSubmitted || urlInput.trim().length > 14);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  return (
    <section id="extractor" className="pt-8 pb-6 sm:pt-12 sm:pb-8">
      <div className="max-w-3xl">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
          Ekstraktor Video &amp; Audio YouTube
        </h1>
        <p className="mt-3 text-base leading-relaxed text-slate-600">
          Tempel tautan YouTube untuk memeriksa metadata, melihat daftar resolusi MP4 beserta status audio, dan mengunduh file MP4 atau MP3 dengan nama berkas aman.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="mt-6">
        <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex flex-1 items-center">
              <Link2
                className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="url"
                inputMode="url"
                value={urlInput}
                onChange={(e) => onUrlChange(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                aria-label="Tautan video YouTube"
                aria-invalid={showInlineValidationError || Boolean(extractError)}
                className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 pl-10 pr-24 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
              />

              <div className="absolute right-1.5 flex items-center gap-1">
                {urlInput.length > 0 ? (
                  <button
                    type="button"
                    onClick={onClear}
                    aria-label="Hapus tautan"
                    className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onPaste}
                    aria-label="Tempel dari clipboard"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Paste</span>
                  </button>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={isExtracting || backendOffline}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-red-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
            >
              {isExtracting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Memeriksa...</span>
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>Ambil Format</span>
                </>
              )}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>Format didukung:</span>
              <span className="font-mono text-slate-700">youtube.com/watch?v=...</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700">youtu.be/...</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700">youtube.com/shorts/...</span>
            </div>

            <button
              type="button"
              onClick={() => onTrySample(SAMPLE_URL)}
              className="text-xs font-medium text-slate-700 underline underline-offset-4 hover:text-red-600 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Gunakan tautan contoh
            </button>
          </div>
        </div>
      </form>

      {showInlineValidationError && !extractError && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span>{validation.errorMessage}</span>
        </div>
      )}

      {clipboardNotice && (
        <div
          role="status"
          className="mt-3 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <span>{clipboardNotice}</span>
        </div>
      )}

      {extractError && (
        <div
          role="alert"
          className="mt-3 flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <div>
              <p>{extractError}</p>
              {extractErrorCode === 'BOT_VERIFICATION_REQUIRED' && (
                <p className="mt-1 text-xs text-red-700">
                  Server cloud saat ini dibatasi oleh verifikasi anti-bot YouTube untuk tautan tersebut. Anda dapat langsung menguji unduhan MP4 &amp; MP3 menggunakan tautan contoh.
                </p>
              )}
            </div>
          </div>

          {extractErrorCode === 'BOT_VERIFICATION_REQUIRED' && (
            <button
              type="button"
              onClick={() => onTrySample(SAMPLE_URL)}
              className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              Uji Unduh dengan Tautan Contoh
            </button>
          )}
        </div>
      )}
    </section>
  );
}
