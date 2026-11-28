import { Film } from 'lucide-react';
import { useState } from 'react';
import type { VideoMetadata } from '../types/media';

interface VideoMetadataCardProps {
  metadata: VideoMetadata;
  mp4Count: number;
  mp3Count: number;
}

export function VideoMetadataCard({
  metadata,
  mp4Count,
  mp3Count,
}: VideoMetadataCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const formattedViews =
    metadata.viewCount && metadata.viewCount > 0
      ? `${new Intl.NumberFormat('id-ID').format(metadata.viewCount)} tayangan`
      : null;

  return (
    <section aria-label="Informasi Video" className="mb-6">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 items-stretch md:grid-cols-[320px_1fr]">
          <div className="relative aspect-video w-full bg-slate-900 md:aspect-auto md:h-full md:min-h-[192px]">
            {!imgFailed ? (
              <img
                src={metadata.thumbnailUrl}
                alt={`Thumbnail video ${metadata.title}`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-800 to-slate-900 p-4 text-center text-slate-300">
                <Film className="h-8 w-8 text-slate-400" aria-hidden="true" />
                <span className="line-clamp-2 text-xs font-medium text-slate-300">
                  {metadata.title}
                </span>
              </div>
            )}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 via-black/30 to-transparent" />
            <span className="absolute bottom-2.5 right-2.5 rounded bg-black/80 px-2 py-0.5 font-mono text-xs font-medium text-white tabular-nums">
              {metadata.durationFormatted}
            </span>
          </div>

          <div className="flex flex-col justify-between gap-4 p-5 sm:p-6">
            <div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
                <span className="text-slate-800">{metadata.channelName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Durasi {metadata.durationFormatted}</span>
                {formattedViews && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formattedViews}</span>
                  </>
                )}
              </div>

              <h2 className="mt-2 text-lg font-semibold leading-snug text-slate-900 sm:text-xl [text-wrap:balance]">
                {metadata.title}
              </h2>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="tabular-nums">
                  <strong className="font-semibold text-slate-900">{mp4Count}</strong> resolusi MP4 tersedia
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  <strong className="font-semibold text-slate-900">{mp3Count}</strong> profil audio MP3
                </span>
              </div>

              <span className="font-mono text-slate-500">ID: {metadata.videoId}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function VideoMetadataSkeleton() {
  return (
    <div aria-busy="true" aria-label="Memuat metadata video" className="space-y-6">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 md:grid-cols-[320px_1fr]">
          <div className="aspect-video w-full animate-pulse bg-slate-200 md:h-48" />
          <div className="flex flex-col justify-between gap-4 p-5 sm:p-6">
            <div className="space-y-3">
              <div className="h-3.5 w-48 animate-pulse rounded bg-slate-200" />
              <div className="h-6 w-11/12 animate-pulse rounded bg-slate-200" />
              <div className="h-6 w-2/3 animate-pulse rounded bg-slate-200" />
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 pt-4">
              <div className="h-3.5 w-52 animate-pulse rounded bg-slate-200" />
              <div className="h-3.5 w-24 animate-pulse rounded bg-slate-200" />
            </div>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="h-9 w-56 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-4 w-32 animate-pulse rounded bg-slate-200" />
        </div>
        <div className="divide-y divide-slate-100">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="flex items-center justify-between gap-4 px-5 py-4">
              <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
              <div className="hidden h-4 w-20 animate-pulse rounded bg-slate-200 sm:block" />
              <div className="hidden h-4 w-32 animate-pulse rounded bg-slate-200 sm:block" />
              <div className="h-9 w-28 animate-pulse rounded-lg bg-slate-200" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
