import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import JSZip from 'jszip';
import { openConfirmModal, openModal } from '@mantine/modals';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  downloadConfigFile,
  downloadConfigFilesZip,
  downloadParticipantsAudioZip,
  downloadParticipantsRecordingsZip,
  handleTaskAudio,
  handleTaskRecordings,
} from '../handleDownloadFiles';
import { makeStudyConfig, makeStorageEngine } from '../../tests/utils';
import { DeferredModuleLoadError } from '../deferredModules';
import type * as DeferredModules from '../deferredModules';
import { showNotification } from '../notifications';

const zipLoader = vi.hoisted(() => ({ failure: null as unknown }));

vi.mock('../deferredModules', async (importOriginal) => {
  const actual = await importOriginal<typeof DeferredModules>();
  return { ...actual, loadJsZip: () => (zipLoader.failure ? Promise.reject(zipLoader.failure) : actual.loadJsZip()) };
});

vi.mock('../notifications', () => ({ showNotification: vi.fn() }));
vi.mock('@mantine/modals', () => ({ openConfirmModal: vi.fn(), openModal: vi.fn() }));

const mockUrl = 'blob:mock-object-url';

let clickSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.mocked(openConfirmModal).mockClear();
  vi.mocked(openModal).mockClear();
  zipLoader.failure = null;
  URL.createObjectURL = vi.fn(() => mockUrl);
  URL.revokeObjectURL = vi.fn();
  clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { });
  vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['data'], { type: 'application/octet-stream' }) })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  clickSpy.mockRestore();
});

describe('handleTaskAudio', () => {
  test('fetches the provided audioUrl and triggers a download click', async () => {
    const storageEngine = makeStorageEngine();
    await handleTaskAudio({
      storageEngine,
      participantId: 'p1',
      identifier: 'trial_0',
      audioUrl: 'https://example.com/audio.webm',
    });

    expect((storageEngine.getAudioUrl as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(mockUrl);
  });

  test('calls storageEngine.getAudioUrl when no audioUrl is provided', async () => {
    const audioUrl = 'https://example.com/fetched-audio.webm';
    const storageEngine = makeStorageEngine({
      getAudioUrl: vi.fn(async () => audioUrl),
    });

    await handleTaskAudio({ storageEngine, participantId: 'p2', identifier: 'trial_1' });

    expect((storageEngine.getAudioUrl as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('trial_1', 'p2');
    expect(clickSpy).toHaveBeenCalled();
  });

  test('downloads transcript when getTranscriptUrl returns a URL', async () => {
    const storageEngine = makeStorageEngine({
      getAudioUrl: vi.fn(async () => null),
      getTranscriptUrl: vi.fn(async () => 'https://example.com/transcript.txt'),
    });

    await handleTaskAudio({ storageEngine, participantId: 'p3', identifier: 'trial_2' });

    expect(clickSpy).toHaveBeenCalled();
  });

  test('skips download when audio and transcript URLs are both null', async () => {
    const storageEngine = makeStorageEngine();
    await handleTaskAudio({ storageEngine, participantId: 'p4', identifier: 'trial_3' });

    expect(clickSpy).not.toHaveBeenCalled();
  });
});

describe('handleTaskRecordings', () => {
  test('fetches the provided screenRecordingUrl and triggers a click', async () => {
    const storageEngine = makeStorageEngine();
    await handleTaskRecordings({
      storageEngine,
      participantId: 'p1',
      identifier: 'trial_0',
      includeScreen: true,
      includeWebcam: false,
      screenRecordingUrl: 'https://example.com/recording.webm',
    });

    expect((storageEngine.getScreenRecording as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalled();
  });

  test('calls storageEngine.getScreenRecording when no URL is provided', async () => {
    const storageEngine = makeStorageEngine({
      getScreenRecording: vi.fn(async () => 'https://example.com/rec.webm'),
    });

    await handleTaskRecordings({
      storageEngine, participantId: 'p2', identifier: 'trial_1', includeScreen: true, includeWebcam: false,
    });

    expect((storageEngine.getScreenRecording as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('trial_1', 'p2');
    expect(clickSpy).toHaveBeenCalled();
  });

  test('skips download when screen recording URL is null', async () => {
    const storageEngine = makeStorageEngine();
    await handleTaskRecordings({
      storageEngine, participantId: 'p3', identifier: 'trial_2', includeScreen: true, includeWebcam: false,
    });
    expect(clickSpy).not.toHaveBeenCalled();
  });

  test('downloads screen and webcam assets through the shared control', async () => {
    const storageEngine = makeStorageEngine();
    await handleTaskRecordings({
      storageEngine,
      participantId: 'p4',
      identifier: 'trial_3',
      includeScreen: true,
      includeWebcam: true,
      screenRecordingUrl: 'https://example.com/screen.webm',
      webcamRecordingUrl: 'https://example.com/webcam.webm',
    });
    expect(clickSpy).toHaveBeenCalledTimes(2);
  });
});

describe('downloadConfigFile', () => {
  test('creates a JSON blob from the config and triggers a download click', async () => {
    const config = makeStudyConfig();

    await downloadConfigFile({ studyId: 'my-study', hash: 'abc123', config });

    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(mockUrl);
  });
});

describe('downloadConfigFilesZip', () => {
  test('asks for a reload when the zip code cannot be downloaded', async () => {
    zipLoader.failure = new DeferredModuleLoadError(new TypeError('Failed to fetch dynamically imported module'));

    await expect(downloadConfigFilesZip({ studyId: 'zip-study', configs: [], hashes: ['h1'] })).rejects.toBe(zipLoader.failure);
    expect(clickSpy).not.toHaveBeenCalled();
    expect(showNotification).toHaveBeenCalledWith(expect.objectContaining({ title: 'Download failed', color: 'red' }));
  });

  test('creates a zip containing one JSON file per matching hash and downloads it', async () => {
    const config = makeStudyConfig();

    await downloadConfigFilesZip({
      studyId: 'zip-study',
      configs: [{ hash: 'h1', config }, { hash: 'h2', config }],
      hashes: ['h1'],
    });

    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('skips entries whose hash is not in the hashes list', async () => {
    const config = makeStudyConfig();

    await downloadConfigFilesZip({
      studyId: 'zip-study',
      configs: [{ hash: 'h1', config }],
      hashes: ['other'],
    });

    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalledOnce();
  });
});

describe('downloadParticipantsAudioZip', () => {
  test('fetches audio for each answered trial and downloads a combined zip', async () => {
    const audioUrl = 'https://example.com/audio.webm';
    const storageEngine = makeStorageEngine({
      getAudioUrl: vi.fn(async () => audioUrl),
      getTranscriptUrl: vi.fn(async () => null),
    });

    const participants = [
      {
        participantId: 'p1',
        answers: {
          trial_0: {
            endTime: 1000, startTime: 0, componentName: 'trial', trialOrder: '0',
          },
        },
      },
    ];

    await downloadParticipantsAudioZip({ storageEngine, participants, studyId: 'my-study' });

    expect((storageEngine.getAudioUrl as ReturnType<typeof vi.fn>)).toHaveBeenCalled();
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('uses the stored identifier for dynamic audio tasks', async () => {
    const storageEngine = makeStorageEngine({
      getAudioUrl: vi.fn(async () => 'https://example.com/audio.webm'),
      getTranscriptUrl: vi.fn(async () => null),
    });
    const participants = [{
      participantId: 'p1',
      answers: {
        stored_dynamic_id: {
          endTime: 1000, startTime: 0, componentName: 'dynamic', trialOrder: '0', identifier: 'dynamic_generated_0',
        },
      },
    }];

    await downloadParticipantsAudioZip({ storageEngine, participants, studyId: 'my-study' });

    expect(storageEngine.getAudioUrl).toHaveBeenCalledWith('dynamic_generated_0', 'p1');
  });

  test('skips trials where endTime is 0 (not yet completed)', async () => {
    const storageEngine = makeStorageEngine({
      getAudioUrl: vi.fn(async () => 'https://example.com/audio.webm'),
    });

    const participants = [
      {
        participantId: 'p1',
        answers: {
          trial_0: {
            endTime: 0, startTime: 0, componentName: 'trial', trialOrder: '0',
          },
        },
      },
    ];

    await downloadParticipantsAudioZip({ storageEngine, participants, studyId: 'my-study' });

    expect((storageEngine.getAudioUrl as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('uses the provided fileName as zip name prefix', async () => {
    const storageEngine = makeStorageEngine();

    await downloadParticipantsAudioZip({
      storageEngine, participants: [], studyId: 'study', fileName: 'custom-name',
    });

    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('continues and downloads zip when getAudioUrl throws', async () => {
    const storageEngine = makeStorageEngine({
      getAudioUrl: vi.fn().mockRejectedValue(new Error('Network error')),
    });
    const participants = [{
      participantId: 'p1',
      answers: {
        trial_0: {
          endTime: 1000, startTime: 0, componentName: 'trial', trialOrder: '0',
        },
      },
    }];

    await expect(
      downloadParticipantsAudioZip({ storageEngine, participants, studyId: 'my-study' }),
    ).resolves.not.toThrow();
    expect(clickSpy).toHaveBeenCalledOnce();
  });
});

describe('downloadParticipantsRecordingsZip', () => {
  test.each(['confirm', 'cancel'])('warns before downloading a ZIP that omits a pending upload (%s)', async (choice) => {
    const screenUrl = 'https://example.com/recording.webm';
    const storageEngine = makeStorageEngine({
      getScreenRecordingLookup: vi.fn(async (identifier) => ({
        pending: identifier === 'pending_0',
        url: identifier === 'ready_0' ? screenUrl : null,
      })),
      getAsset: vi.fn(async (url) => url),
    });
    const participants = [{
      participantId: 'p1',
      answers: Object.fromEntries(['pending', 'ready', 'missing'].map((name) => [`${name}_0`, {
        endTime: 1000, startTime: 0, componentName: name, trialOrder: '0',
      }])),
    }];
    const options = {
      storageEngine, participants, studyId: 'study', includeScreen: true, includeWebcam: false,
    };

    const download = downloadParticipantsRecordingsZip(options);
    await expect.poll(() => vi.mocked(openConfirmModal).mock.calls.length).toBe(1);
    expect(clickSpy).not.toHaveBeenCalled();
    const [dialog] = vi.mocked(openConfirmModal).mock.calls[0];
    const warning = renderToStaticMarkup(dialog.children);
    expect(warning).toMatch(/15 minutes.*download/i);
    expect(warning).toContain('study_p1_pending_0.webm');
    expect(warning).not.toContain('study_p1_missing_0.webm');
    if (choice === 'confirm') dialog.onConfirm?.();
    dialog.onClose?.();
    await download;

    if (choice === 'cancel') {
      expect(clickSpy).not.toHaveBeenCalled();
      return;
    }
    expect(clickSpy).toHaveBeenCalledOnce();
    const [zipBlob] = vi.mocked(URL.createObjectURL).mock.calls[0];
    const archive = await JSZip.loadAsync(zipBlob as Blob);
    expect(Object.keys(archive.files)).toEqual(['study_p1_ready_0.webm']);
  });

  test('shows retry guidance instead of downloading an empty ZIP when all uploads are pending', async () => {
    const storageEngine = makeStorageEngine({
      getScreenRecordingLookup: vi.fn()
        .mockResolvedValueOnce({ url: null, pending: true })
        .mockResolvedValueOnce({ url: 'https://example.com/ready.webm', pending: false }),
      getAsset: vi.fn(async (url) => url),
    });
    const participants = [{
      participantId: 'p1',
      answers: {
        trial_0: {
          endTime: 1000, startTime: 0, componentName: 'trial', trialOrder: '0',
        },
      },
    }];
    const options = {
      storageEngine, participants, studyId: 'study', includeScreen: true, includeWebcam: false,
    };

    await downloadParticipantsRecordingsZip(options);
    expect(openConfirmModal).not.toHaveBeenCalled();
    expect(openModal).toHaveBeenCalledOnce();
    expect(clickSpy).not.toHaveBeenCalled();
    const [dialog] = vi.mocked(openModal).mock.calls[0];
    expect(renderToStaticMarkup(dialog?.children)).toMatch(/15 minutes.*download/);

    await downloadParticipantsRecordingsZip(options);
    expect(openModal).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('fetches screen recordings for each completed trial and downloads zip', async () => {
    const screenUrl = 'https://example.com/recording.webm';
    const storageEngine = makeStorageEngine({
      getScreenRecordingUrl: vi.fn(async () => screenUrl),
      getAsset: vi.fn(async (url) => url),
    });
    const participants = [{
      participantId: 'p1',
      answers: {
        trial_0: {
          endTime: 1000, startTime: 0, componentName: 'trial', trialOrder: '0',
        },
      },
    }];

    await downloadParticipantsRecordingsZip({
      storageEngine, participants, studyId: 'my-study', includeScreen: true, includeWebcam: false,
    });

    expect((storageEngine.getScreenRecordingUrl as ReturnType<typeof vi.fn>)).toHaveBeenCalled();
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('keeps the legacy screen-only archive and member names', async () => {
    const storageEngine = makeStorageEngine({
      getScreenRecordingUrl: vi.fn(async () => 'https://example.com/recording.webm'),
      getAsset: vi.fn(async (url) => url),
    });
    const participants = [{
      participantId: 'p1',
      answers: {
        trial_0: {
          endTime: 1000, startTime: 0, componentName: 'trial', trialOrder: '0',
        },
      },
    }];

    const zipFile = vi.spyOn(JSZip.prototype, 'file');
    const anchorDownloads: string[] = [];
    clickSpy.mockImplementation(function click(this: HTMLAnchorElement) {
      anchorDownloads.push(this.download);
    });

    await downloadParticipantsRecordingsZip({
      storageEngine, participants, studyId: 'study', includeScreen: true, includeWebcam: false,
    });

    expect(zipFile).toHaveBeenCalledWith('study_p1_trial_0.webm', expect.any(Blob));
    expect(anchorDownloads).toContain('study_screenRecording.zip');
    zipFile.mockRestore();
  });

  test('uses the stored identifier for dynamic recording tasks', async () => {
    const storageEngine = makeStorageEngine({
      getScreenRecordingUrl: vi.fn(async () => 'https://example.com/recording.webm'),
      getAsset: vi.fn(async (url) => url),
    });
    const participants = [{
      participantId: 'p1',
      answers: {
        stored_dynamic_id: {
          endTime: 1000, startTime: 0, componentName: 'dynamic', trialOrder: '0', identifier: 'dynamic_generated_0',
        },
      },
    }];

    await downloadParticipantsRecordingsZip({
      storageEngine, participants, studyId: 'my-study', includeScreen: true, includeWebcam: false,
    });

    expect(storageEngine.getScreenRecordingUrl).toHaveBeenCalledWith('dynamic_generated_0', 'p1');
  });

  test('skips trials where endTime is 0 (not completed)', async () => {
    const storageEngine = makeStorageEngine({
      getScreenRecordingUrl: vi.fn(async () => 'https://example.com/rec.webm'),
      getAsset: vi.fn(async (url) => url),
    });
    const participants = [{
      participantId: 'p1',
      answers: {
        trial_0: {
          endTime: 0, startTime: 0, componentName: 'trial', trialOrder: '0',
        },
      },
    }];

    await downloadParticipantsRecordingsZip({
      storageEngine, participants, studyId: 'my-study', includeScreen: true, includeWebcam: false,
    });

    expect((storageEngine.getScreenRecordingUrl as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('uses the provided fileName as zip name prefix', async () => {
    const storageEngine = makeStorageEngine();

    await downloadParticipantsRecordingsZip({
      storageEngine, participants: [], studyId: 'study', fileName: 'custom-name', includeScreen: true, includeWebcam: false,
    });

    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('continues and downloads zip when getScreenRecordingUrl throws', async () => {
    const storageEngine = makeStorageEngine({
      getScreenRecordingUrl: vi.fn().mockRejectedValue(new Error('Storage error')),
    });
    const participants = [{
      participantId: 'p1',
      answers: {
        trial_0: {
          endTime: 1000, startTime: 0, componentName: 'trial', trialOrder: '0',
        },
      },
    }];

    await expect(
      downloadParticipantsRecordingsZip({
        storageEngine, participants, studyId: 'my-study', includeScreen: true, includeWebcam: false,
      }),
    ).resolves.not.toThrow();
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('fetches webcam recordings into the same recordings zip', async () => {
    const storageEngine = makeStorageEngine({
      getScreenRecordingUrl: vi.fn(async () => 'https://example.com/screen.webm'),
      getAsset: vi.fn(async (url) => url),
      getWebcamRecording: vi.fn(async () => 'https://example.com/webcam.webm'),
    });
    const participants = [{
      participantId: 'p1',
      answers: {
        trial_0: {
          endTime: 1000, startTime: 0, componentName: 'trial', trialOrder: '0',
        },
      },
    }];

    await downloadParticipantsRecordingsZip({
      storageEngine,
      participants,
      studyId: 'my-study',
      includeScreen: true,
      includeWebcam: true,
    });

    expect(storageEngine.getScreenRecordingUrl).toHaveBeenCalledWith('trial_0', 'p1');
    expect(storageEngine.getWebcamRecording).toHaveBeenCalledWith('trial_0', 'p1');
    expect(openConfirmModal).not.toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalledOnce();
  });
});
