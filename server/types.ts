export interface VideoMetadata {
  videoId: string;
  canonicalUrl: string;
  title: string;
  channelName: string;
  durationSeconds: number;
  durationFormatted: string;
  thumbnailUrl: string;
  viewCount: number | null;
  isLive: boolean;
}

export interface VideoFormatOption {
  id: string;
  itag: number;
  qualityLabel: string;
  height: number;
  fps: number;
  container: 'mp4';
  codec: string;
  hasAudio: boolean;
  needsMuxing: boolean;
  estimatedBytes: number | null;
  estimatedSizeLabel: string;
}

export interface AudioFormatOption {
  id: string;
  bitrateKbps: 320 | 192 | 128;
  qualityLabel: string;
  profileLabel: string;
  container: 'mp3';
  sampleRateLabel: string;
  estimatedBytes: number;
  estimatedSizeLabel: string;
}

export interface FormatsResponse {
  metadata: VideoMetadata;
  videoFormats: VideoFormatOption[];
  audioFormats: AudioFormatOption[];
  isFallbackMode?: boolean;
  externalConverterUrl?: string | null;
}

export type DownloadStage =
  | 'queued'
  | 'fetching'
  | 'converting'
  | 'ready'
  | 'error';

export interface DownloadProgressEvent {
  jobId: string;
  stage: DownloadStage;
  progress: number;
  message: string;
  filename: string;
  fileSizeBytes?: number;
  error?: string;
}

export interface StartDownloadPayload {
  url: string;
  type: 'mp4' | 'mp3';
  itag?: number;
  qualityLabel?: string;
  targetFps?: number;
  audioBitrate?: 320 | 192 | 128;
}
