import type { StorageEngine } from '../storage/engines/types';

export type AudioSegment = {
  assetIdentifier: string;
  startTime: number;
  endTime: number;
  mimeType: string;
};

export type AudioSegmentIndex = {
  interrupted: boolean;
  segments: AudioSegment[];
};

export function audioSegmentIndexKey(assetIdentifier: string) {
  return `${assetIdentifier}__audio_segments.json`;
}

export function audioSegmentKey(visitKey: string, order: number) {
  return order === 1 ? visitKey : `${visitKey}__audio_segment_${order}`;
}

export async function getAudioSegmentIndex(storageEngine: StorageEngine, participantId: string, visitKey: string): Promise<AudioSegmentIndex | null> {
  try {
    const url = await storageEngine.getAudioUrl(audioSegmentIndexKey(visitKey), participantId);
    if (!url) return null;
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const index: AudioSegmentIndex = await response.json();
      if (typeof index.interrupted !== 'boolean' || !Array.isArray(index.segments) || !index.segments.every((segment, i) => (
        segment?.assetIdentifier === audioSegmentKey(visitKey, i + 1)
        && Number.isFinite(segment.startTime) && Number.isFinite(segment.endTime) && segment.endTime >= segment.startTime
        && typeof segment.mimeType === 'string'
      ))) return null;
      return index;
    } finally {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}
