import { StoredAnswer } from './types';

export function mergeRecordingCheckpointAnswer(checkpointAnswer: StoredAnswer, latestAnswer: StoredAnswer): StoredAnswer {
  const rangesByAsset = new Map((checkpointAnswer.recordingSegmentRanges ?? []).map((range) => [range.assetIdentifier, range]));
  (latestAnswer.recordingSegmentRanges ?? []).forEach((range) => {
    const checkpointRange = rangesByAsset.get(range.assetIdentifier);
    if (!checkpointRange || range.endTime >= checkpointRange.endTime) rangesByAsset.set(range.assetIdentifier, range);
  });
  const chunkKeys = { ...checkpointAnswer.recordingChunkKeys, ...latestAnswer.recordingChunkKeys };
  Object.keys(chunkKeys).forEach((segment) => {
    chunkKeys[segment] = Array.from(new Set([
      ...(checkpointAnswer.recordingChunkKeys?.[segment] ?? []),
      ...(latestAnswer.recordingChunkKeys?.[segment] ?? []),
    ]));
  });
  const windowEvents = [...(latestAnswer.windowEvents ?? [])];
  (checkpointAnswer.windowEvents ?? []).forEach((event) => {
    if (!windowEvents.some((saved) => saved[0] === event[0] && saved[1] === event[1] && saved[2] === event[2])) {
      windowEvents.push(event);
    }
  });
  const recordingSegmentTimes = {
    ...checkpointAnswer.recordingSegmentTimes,
    ...latestAnswer.recordingSegmentTimes,
  };
  Object.keys(recordingSegmentTimes).forEach((segment) => {
    const checkpointTime = checkpointAnswer.recordingSegmentTimes?.[segment];
    const latestTime = latestAnswer.recordingSegmentTimes?.[segment];
    if (checkpointTime && latestTime && checkpointTime.endTime > latestTime.endTime) {
      recordingSegmentTimes[segment] = checkpointTime;
    }
  });
  return {
    ...checkpointAnswer,
    ...latestAnswer,
    assetIdentifier: checkpointAnswer.assetIdentifier,
    windowEvents,
    recordingSegments: Array.from(new Set([
      ...(checkpointAnswer.recordingSegments ?? []),
      ...(latestAnswer.recordingSegments ?? []),
    ])),
    recordingSegmentRanges: Array.from(rangesByAsset.values()),
    recordingChunkKeys: chunkKeys,
    recordingEndTime: Math.max(checkpointAnswer.recordingEndTime ?? 0, latestAnswer.recordingEndTime ?? 0),
    recordingSegmentTimes,
  };
}
