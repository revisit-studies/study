// @vitest-environment node
import JSZip from 'jszip';
import {
  afterEach, expect, test, vi,
} from 'vitest';
import { audioSegmentIndexKey, audioSegmentKey } from '../../store/audioSegments';
import { createGlobalStoreSubmission, GLOBAL_STORE_TASK } from '../../store/globalStoreProvenance';
import type { StorageEngine } from '../../storage/engines/types';
import { makeStoredAnswer } from '../../tests/utils';
import { downloadParticipantsAudioZip } from '../handleDownloadFiles';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('the generated audio ZIP preserves a historical visit, gaps, and participant boundaries', async () => {
  const currentKey = 'intro_0__global_current';
  const historicalKey = 'intro_0__global_previous';
  const segments = Array.from({ length: 5 }, (_, i) => ({
    assetIdentifier: audioSegmentKey(historicalKey, i + 1),
    startTime: 1000 + i * 1000,
    endTime: 1500 + i * 1000,
    mimeType: 'audio/webm',
  }));
  const before = makeStoredAnswer({
    identifier: 'intro_0', assetIdentifier: historicalKey, hasAudioSegmentIndex: true, startTime: 1000, endTime: 6000,
  });
  const after = makeStoredAnswer({
    identifier: 'intro_0', assetIdentifier: currentKey, hasAudioSegmentIndex: true, startTime: 7000, endTime: 8000,
  });
  const initial = createGlobalStoreSubmission(undefined, {}, before, {}, [], {});
  const latest = createGlobalStoreSubmission(initial.graph, {}, after, {}, [], {});
  const currentSegment = {
    assetIdentifier: currentKey, startTime: 7000, endTime: 8000, mimeType: 'audio/webm',
  };
  const assets: Record<string, [string, number?]> = {
    [`p1/${audioSegmentIndexKey(historicalKey)}`]: [JSON.stringify({ interrupted: true, segments })],
    [`p1/${historicalKey}`]: ['before disconnect'],
    [`p1/${segments[1].assetIdentifier}`]: ['failed upload or expired URL', 410],
    [`p1/${segments[3].assetIdentifier}`]: [''],
    [`p1/${segments[4].assetIdentifier}`]: ['after reconnect'],
    [`p1/${audioSegmentIndexKey(currentKey)}`]: [JSON.stringify({ interrupted: false, segments: [currentSegment] })],
    [`p1/${currentKey}`]: ['later visit'],
    'p2/intro_0': ['legacy recording'],
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const [body, status] = assets[url];
    return new Response(body, { status });
  }));
  const getAudioUrl = vi.fn(async (asset: string, participantId: string) => {
    const url = `${participantId}/${asset}`;
    return Object.hasOwn(assets, url) ? url : null;
  });
  const storageEngine = {
    getAudioUrl,
    getTranscriptUrl: vi.fn(async () => null),
    getProvenance: vi.fn(async (task: string, participantId: string) => (
      task === GLOBAL_STORE_TASK && participantId === 'p1' ? { globalStore: latest.graph } : null
    )),
  } as unknown as StorageEngine;
  vi.stubGlobal('document', { createElement: () => ({ click: vi.fn() }) });
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:zip');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

  await downloadParticipantsAudioZip({
    storageEngine,
    participants: [
      { participantId: 'p1', answers: { intro_0: after } },
      { participantId: 'p2', answers: { intro_0: makeStoredAnswer({ identifier: 'intro_0', endTime: 5 }) } },
    ],
    studyId: 'study',
  });

  const [archive] = createObjectURL.mock.lastCall!;
  if (!(archive instanceof Blob)) throw new Error('The audio archive must be a Blob.');
  const zip = await JSZip.loadAsync(await archive.arrayBuffer());
  const historyPrefix = `study_p1_${historicalKey}`;
  const first = `${historyPrefix}_clip_01.webm`;
  const fifth = `${historyPrefix}_clip_05.webm`;
  expect(Object.keys(zip.files).filter((name) => name.startsWith(historyPrefix))).toEqual([
    first, fifth, `${historyPrefix}_segments.json`,
  ]);
  expect(await zip.file(first)?.async('string')).toBe('before disconnect');
  expect(await zip.file(fifth)?.async('string')).toBe('after reconnect');
  expect(await zip.file(`study_p1_${currentKey}.webm`)?.async('string')).toBe('later visit');
  expect(await zip.file('study_p2_intro_0.webm')?.async('string')).toBe('legacy recording');
  const manifest = JSON.parse(await zip.file(`${historyPrefix}_segments.json`)!.async('string'));
  expect(manifest).toEqual({
    interrupted: true,
    segments: segments.map((segment, i) => ({ ...segment, file: [first, null, null, null, fifth][i] })),
  });
  expect(getAudioUrl.mock.calls.filter(([, id]) => id === 'p2')).toEqual([['intro_0', 'p2']]);
});
