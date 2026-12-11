import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import JSZip from 'jszip';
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
import { getCorrectAnswerConfigError } from '../correctAnswer';

const zipLoader = vi.hoisted(() => ({ failure: null as unknown }));

vi.mock('../deferredModules', async (importOriginal) => {
  const actual = await importOriginal<typeof DeferredModules>();
  return { ...actual, loadJsZip: () => (zipLoader.failure ? Promise.reject(zipLoader.failure) : actual.loadJsZip()) };
});

vi.mock('../notifications', () => ({ showNotification: vi.fn() }));

const mockUrl = 'blob:mock-object-url';

function makeRangeConfig() {
  const config = makeStudyConfig({
    components: {
      ranges: {
        type: 'questionnaire',
        response: [],
        correctAnswer: [{
          id: 'q1', answer: 8, lowestCorrect: 7, highestCorrect: 10,
        }],
      },
    },
  });
  const rule = config.components.ranges.correctAnswer?.[0];
  if (!rule) throw new Error('The range fixture must include a correct-answer rule');
  expect(getCorrectAnswerConfigError(rule)).toBeUndefined();
  return config;
}

let clickSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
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

  test('downloads configured valid numeric ranges', async () => {
    const config = makeRangeConfig();

    await downloadConfigFile({ studyId: 'my-study', hash: 'range', config });

    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    const downloadedConfig = JSON.parse(await blob.text());
    expect(downloadedConfig.components.ranges.correctAnswer[0]).toEqual({
      id: 'q1', answer: 8, lowestCorrect: 7, highestCorrect: 10,
    });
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

  test('archives configured valid numeric ranges', async () => {
    const config = makeRangeConfig();

    await downloadConfigFilesZip({
      studyId: 'zip-study',
      configs: [{ hash: 'range', config }],
      hashes: ['range'],
    });

    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    const zip = await JSZip.loadAsync(blob);
    const configFile = zip.file('zip-study_range_config.json');
    expect(configFile).toBeDefined();
    const downloadedConfig = JSON.parse(await configFile!.async('string'));
    expect(downloadedConfig.components.ranges.correctAnswer[0]).toEqual({
      id: 'q1', answer: 8, lowestCorrect: 7, highestCorrect: 10,
    });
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
  test('fetches screen recordings for each completed trial and downloads zip', async () => {
    const screenUrl = 'https://example.com/recording.webm';
    const storageEngine = makeStorageEngine({
      getScreenRecording: vi.fn(async () => screenUrl),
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

    expect((storageEngine.getScreenRecording as ReturnType<typeof vi.fn>)).toHaveBeenCalled();
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('keeps the legacy screen-only archive and member names', async () => {
    const storageEngine = makeStorageEngine({
      getScreenRecording: vi.fn(async () => 'https://example.com/recording.webm'),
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
      getScreenRecording: vi.fn(async () => 'https://example.com/recording.webm'),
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

    expect(storageEngine.getScreenRecording).toHaveBeenCalledWith('dynamic_generated_0', 'p1');
  });

  test('skips trials where endTime is 0 (not completed)', async () => {
    const storageEngine = makeStorageEngine({
      getScreenRecording: vi.fn(async () => 'https://example.com/rec.webm'),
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

    expect((storageEngine.getScreenRecording as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('uses the provided fileName as zip name prefix', async () => {
    const storageEngine = makeStorageEngine();

    await downloadParticipantsRecordingsZip({
      storageEngine, participants: [], studyId: 'study', fileName: 'custom-name', includeScreen: true, includeWebcam: false,
    });

    expect(clickSpy).toHaveBeenCalledOnce();
  });

  test('continues and downloads zip when getScreenRecording throws', async () => {
    const storageEngine = makeStorageEngine({
      getScreenRecording: vi.fn().mockRejectedValue(new Error('Storage error')),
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
      getScreenRecording: vi.fn(async () => 'https://example.com/screen.webm'),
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

    expect(storageEngine.getScreenRecording).toHaveBeenCalledWith('trial_0', 'p1');
    expect(storageEngine.getWebcamRecording).toHaveBeenCalledWith('trial_0', 'p1');
    expect(clickSpy).toHaveBeenCalledOnce();
  });
});
