import { CheckCircle2, RefreshCw, WifiOff } from 'lucide-react';
import type { BackendHealthInfo } from '../types/media';

interface TopBarProps {
  health: BackendHealthInfo;
  onRefreshHealth: () => void;
}

export function TopBar({ health, onRefreshHealth }: TopBarProps) {
  const isConnected = health.state === 'connected';
  const isChecking = health.state === 'checking';

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-8 px-4 py-4 sm:px-8">
        <a
          href="#extractor"
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-slate-900"
        >
          StreamVault
        </a>

        <nav
          aria-label="Navigasi utama"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          <a
            href="#extractor"
            className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Extractor
          </a>
          <a
            href="#formats"
            className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Daftar Format
          </a>
          <a
            href="#workflow"
            className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Alur Proses
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onRefreshHealth}
            title={
              health.lastCheckedAt
                ? `Terakhir diperiksa pukul ${health.lastCheckedAt}${health.ffmpegReady ? ' · FFmpeg aktif' : ''}`
                : 'Periksa koneksi server backend'
            }
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              isConnected
                ? 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                : isChecking
                  ? 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
            }`}
          >
            {isChecking ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-500" aria-hidden="true" />
            ) : isConnected ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
            )}
            <span>
              {isChecking
                ? 'Memeriksa Server'
                : isConnected
                  ? health.ffmpegReady
                    ? 'Server Terhubung'
                    : 'Server Aktif (Tanpa FFmpeg)'
                  : 'Server Terputus'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
