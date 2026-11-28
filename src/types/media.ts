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

export type ServerStage = 'queued' | 'fetching' | 'converting' | 'ready' | 'error';

export type ClientDownloadStatus =
  | 'idle'
  | 'fetching'
  | 'converting'
  | 'downloading'
  | 'completed'
  | 'error';

export interface DownloadProgressEvent {
  jobId: string;
  stage: ServerStage;
  progress: number;
  message: string;
  filename: string;
  fileSizeBytes?: number;
  error?: string;
}

export interface FormatDownloadState {
  formatId: string;
  status: ClientDownloadStatus;
  progress: number;
  message: string;
  filename: string;
  error?: string;
}

export type BackendConnectionState = 'checking' | 'connected' | 'offline';

export interface BackendHealthInfo {
  state: BackendConnectionState;
  ffmpegReady: boolean;
  lastCheckedAt: string | null;
}
