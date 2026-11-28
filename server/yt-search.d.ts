declare module 'yt-search' {
  export interface YtSearchVideoResult {
    videoId?: string;
    title?: string;
    seconds?: number;
    timestamp?: string;
    views?: number;
    thumbnail?: string;
    image?: string;
    author?: {
      name?: string;
      url?: string;
    };
  }

  export default function yts(query: { videoId: string } | string): Promise<YtSearchVideoResult>;
}
