import { WifiOff } from 'lucide-react';
import { EmptyWorkspaceState } from './components/EmptyWorkspaceState';
import { FormatTabsTable } from './components/FormatTabsTable';
import { TopBar } from './components/TopBar';
import { UrlInputSection } from './components/UrlInputSection';
import { VideoMetadataCard, VideoMetadataSkeleton } from './components/VideoMetadataCard';
import { useMediaExtractor } from './hooks/useMediaExtractor';

export default function App() {
  const {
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
  } = useMediaExtractor();

  const handleTrySample = (sampleUrl: string) => {
    setUrlInput(sampleUrl);
    void extractFormats(sampleUrl);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <TopBar health={health} onRefreshHealth={refreshHealth} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 sm:px-8">
        {health.state === 'offline' && (
          <div
            role="alert"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <div className="flex items-center gap-2.5">
              <WifiOff className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>
                Koneksi ke server backend Express terputus. Pastikan server berjalan di port 3000.
              </span>
            </div>
            <button
              type="button"
              onClick={refreshHealth}
              className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Hubungkan Ulang
            </button>
          </div>
        )}

        <UrlInputSection
          urlInput={urlInput}
          onUrlChange={setUrlInput}
          hasSubmitted={hasSubmitted}
          validation={validation}
          isExtracting={isExtracting}
          extractError={extractError}
          extractErrorCode={extractErrorCode}
          clipboardNotice={clipboardNotice}
          backendOffline={health.state === 'offline'}
          onPaste={pasteFromClipboard}
          onClear={clearInput}
          onSubmit={() => void extractFormats()}
          onTrySample={handleTrySample}
        />

        {isExtracting ? (
          <VideoMetadataSkeleton />
        ) : formatsData ? (
          <>
            <VideoMetadataCard
              metadata={formatsData.metadata}
              mp4Count={formatsData.videoFormats.length}
              mp3Count={formatsData.audioFormats.length}
            />
            <FormatTabsTable
              videoTitle={formatsData.metadata.title}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              videoFormats={formatsData.videoFormats}
              audioFormats={formatsData.audioFormats}
              externalConverterUrl={formatsData.externalConverterUrl}
              downloadStates={downloadStates}
              onDownloadVideo={(format) =>
                void startFormatDownload({ kind: 'mp4', format })
              }
              onDownloadAudio={(format) =>
                void startFormatDownload({ kind: 'mp3', format })
              }
            />
          </>
        ) : (
          <EmptyWorkspaceState />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-8">
          <span>StreamVault · YouTube MP4 &amp; MP3 Media Extractor</span>
          <span>Gunakan hanya untuk konten yang Anda miliki hak unduhnya.</span>
        </div>
      </footer>
    </div>
  );
}
