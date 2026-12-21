import {
  cleanup, fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import {
  afterEach, describe, expect, test, vi,
} from 'vitest';
import { createGlobalStoreSubmission } from '../../../store/globalStoreProvenance';
import { DownloadTidy, getTableData } from '../DownloadTidy';
import type { Answer, StudyConfig } from '../../../parser/types';
import type { StorageEngine } from '../../../storage/engines/types';
import type { ParticipantDataWithStatus } from '../../../storage/types';
import type { StoredAnswer } from '../../../store/types';
import testConfigSimple from '../../../storage/tests/testConfigSimple.json';
import { generateSequenceArray } from '../../../utils/handleRandomSequences';
import { StudyModuleLoadError } from '../../../utils/studyModules';
import type * as StudyModules from '../../../utils/studyModules';

// Study code loads for real unless a test makes the next load fail.
const studyModuleMocks = vi.hoisted(() => ({ failNext: null as Error | null }));
vi.mock('../../../utils/studyModules', async (importOriginal) => {
  const actual = await importOriginal() as typeof StudyModules;
  return {
    ...actual,
    ensureStudyConfigModules: async (...args: Parameters<typeof actual.ensureStudyConfigModules>) => {
      const failure = studyModuleMocks.failNext;
      studyModuleMocks.failNext = null;
      if (failure) throw failure;
      return actual.ensureStudyConfigModules(...args);
    },
  };
});

const storageEngineHookMock = vi.hoisted(() => ({
  storageEngine: undefined as StorageEngine | undefined,
}));

vi.mock('../../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: storageEngineHookMock.storageEngine }),
}));

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

const configSimple = testConfigSimple as StudyConfig;
const configWithComponentMetadata = {
  ...configSimple,
  components: {
    testComponent: {
      ...configSimple.components.testComponent,
      description: 'Config description',
      instruction: 'Config instruction',
      response: [{
        id: 'response',
        prompt: 'Config prompt',
        type: 'numerical',
        min: 0,
        max: 10,
      }],
      meta: { source: 'config' },
    },
  },
} as StudyConfig;

function makeParticipant(overrides: Partial<ParticipantDataWithStatus> = {}): ParticipantDataWithStatus {
  return {
    participantId: 'p1',
    participantConfigHash: 'hash-1',
    participantIndex: 0,
    sequence: {
      orderPath: 'root',
      order: 'fixed',
      components: ['testComponent'],
      skip: [],
    },
    answers: {
      testComponent_0: {
        answer: { response: 'participant answer' },
        identifier: 'testComponent_0',
        componentName: 'testComponent',
        trialOrder: '0',
        incorrectAnswers: {},
        startTime: 100,
        endTime: 200,
        windowEvents: [],
        timedOut: false,
        helpButtonClickedCount: 0,
        parameters: { speed: 'fast' },
        correctAnswer: [{ id: 'response', answer: 'answer from participant data' }],
        optionOrders: {},
        questionOrders: {},
      },
    },
    searchParams: {},
    metadata: {
      userAgent: '',
      resolution: { width: 0, height: 0 },
      language: '',
      ip: '',
    },
    completed: false,
    rejected: false,
    participantTags: [],
    stage: 'DEFAULT',
    ...overrides,
  };
}

function makeStorageEngine(
  configs: Record<string, StudyConfig>,
  getTranscription = vi.fn(),
  engine = 'firebase',
  getParticipantAndTaskTags = vi.fn().mockResolvedValue({ participantTags: [], taskTags: {} }),
): StorageEngine {
  return {
    getAllConfigsFromHash: vi.fn().mockResolvedValue(configs),
    getEngine: vi.fn(() => engine),
    getTranscription,
    getParticipantAndTaskTags,
  } as unknown as StorageEngine;
}

describe('getTableData', () => {
  afterEach(() => {
    cleanup();
    storageEngineHookMock.storageEngine = undefined;
    vi.clearAllMocks();
  });

  test('builds tidy rows with participant and config-derived fields', async () => {
    const storageEngine = makeStorageEngine({
      'hash-1': configWithComponentMetadata,
    });

    const tableData = await getTableData(
      ['answer', 'description', 'instruction', 'responsePrompt', 'correctAnswer', 'duration', 'meta', 'responseMin', 'responseMax'],
      [makeParticipant()],
      storageEngine,
      'test-study',
    );

    const answerRow = tableData.rows.find((row) => row.participantId === 'p1' && row.responseId === 'response');
    expect(tableData.missingConfigCount).toBe(0);
    expect(tableData.header).toEqual(expect.arrayContaining(['participantId', 'trialId', 'responseId', 'answer', 'parameters_speed']));
    expect(answerRow).toEqual(expect.objectContaining({
      participantId: 'p1',
      trialId: 'testComponent',
      responseId: 'response',
      answer: 'participant answer',
      description: 'Config description',
      instruction: 'Config instruction',
      responsePrompt: 'Config prompt',
      correctAnswer: 'answer from participant data',
      duration: 100,
      meta: JSON.stringify({ source: 'config' }, null, 2),
      responseMin: 0,
      responseMax: 10,
      parameters_speed: 'fast',
    }));
  });

  test('exports the persisted per-response score with its answer', async () => {
    const participant = makeParticipant();
    participant.answers.testComponent_0.checkAnswer = {
      attemptsUsed: 0,
      correct: false,
      responses: {},
      scores: { response: 0.5 },
      answerSnapshot: { response: 'participant answer' },
    };

    const tableData = await getTableData(
      ['answer', 'score'],
      [participant],
      makeStorageEngine({ 'hash-1': configWithComponentMetadata }),
      'test-study',
    );

    const answerRow = tableData.rows.find((row) => row.participantId === 'p1' && row.responseId === 'response');
    expect(answerRow).toEqual(expect.objectContaining({
      answer: 'participant answer',
      score: '50%',
    }));
  });

  test('does not export a saved score when its answer snapshot is stale', async () => {
    const participant = makeParticipant();
    participant.answers.testComponent_0.checkAnswer = {
      attemptsUsed: 0,
      correct: true,
      responses: {},
      scores: { response: 1 },
      answerSnapshot: { response: 'an earlier answer' },
    };

    const tableData = await getTableData(
      ['answer', 'score'],
      [participant],
      makeStorageEngine({ 'hash-1': configWithComponentMetadata }),
      'test-study',
    );

    const answerRow = tableData.rows.find((row) => row.participantId === 'p1' && row.responseId === 'response');
    expect(answerRow).toEqual(expect.objectContaining({ answer: 'participant answer' }));
    expect(answerRow?.score).toBeUndefined();
  });

  test('exports acceptable answer lists when no exact answer is defined', async () => {
    const participant = makeParticipant();
    participant.answers.testComponent_0.correctAnswer = [{
      id: 'response',
      acceptableAnswers: ['first accepted value', 'second accepted value'],
    }];
    const tableData = await getTableData(
      ['correctAnswer'],
      [participant],
      makeStorageEngine({ 'hash-1': configWithComponentMetadata }),
      'test-study',
    );

    expect(tableData.rows[0].correctAnswer).toBe(JSON.stringify(['first accepted value', 'second accepted value']));
  });

  test('exports numeric bounds when no exact answer is defined', async () => {
    const configWithRangeAnswer = {
      ...configWithComponentMetadata,
      components: {
        ...configWithComponentMetadata.components,
        testComponent: {
          ...configWithComponentMetadata.components.testComponent,
          correctAnswer: [{ id: 'response', acceptableLow: 1, acceptableHigh: 5 }],
        },
      },
    } as StudyConfig;
    const participant = makeParticipant();
    delete (participant.answers.testComponent_0 as Partial<StoredAnswer>).correctAnswer;
    const tableData = await getTableData(
      ['correctAnswer'],
      [participant],
      makeStorageEngine({ 'hash-1': configWithRangeAnswer }),
      'test-study',
    );

    expect(tableData.rows[0].correctAnswer).toBe(JSON.stringify({ acceptableLow: 1, acceptableHigh: 5 }));
  });

  test.each([
    [{ id: 'response', acceptableAnswers: ['saved option'] }, JSON.stringify(['saved option'])],
    [
      {
        id: 'response', answer: 3, acceptableLow: 0, acceptableHigh: 5,
      },
      JSON.stringify({ answer: 3, acceptableLow: 0, acceptableHigh: 5 }),
    ],
  ])('uses a saved answer rule instead of a configured exact answer: %j', async (savedRule, expected) => {
    const configWithExactAnswer = {
      ...configWithComponentMetadata,
      components: {
        ...configWithComponentMetadata.components,
        testComponent: {
          ...configWithComponentMetadata.components.testComponent,
          correctAnswer: [{ id: 'response', answer: 'configured exact answer' }],
        },
      },
    } as StudyConfig;
    const participant = makeParticipant();
    participant.answers.testComponent_0.correctAnswer = [savedRule];
    const tableData = await getTableData(['correctAnswer'], [participant], makeStorageEngine({ 'hash-1': configWithExactAnswer }), 'test-study');

    expect(tableData.rows[0].correctAnswer).toBe(expected);
  });

  test('stops instead of exporting wrong scores when a scorer fails to download', async () => {
    studyModuleMocks.failNext = new StudyModuleLoadError(['my-study/assets/Score.ts']);
    await expect(getTableData(['correctAnswer'], [makeParticipant()], makeStorageEngine({ 'hash-1': configWithComponentMetadata }), 'test-study'))
      .rejects.toThrow(StudyModuleLoadError);
  });

  test('falls back to the stored config when a legacy answer omits correctAnswer', async () => {
    const configWithCorrectAnswer = {
      ...configWithComponentMetadata,
      components: {
        ...configWithComponentMetadata.components,
        testComponent: {
          ...configWithComponentMetadata.components.testComponent,
          correctAnswer: [{ id: 'response', answer: 'config answer' }],
        },
      },
    } as StudyConfig;
    const participant = makeParticipant();
    delete (participant.answers.testComponent_0 as Partial<StoredAnswer>).correctAnswer;
    const storageEngine = makeStorageEngine({ 'hash-1': configWithCorrectAnswer });

    const tableData = await getTableData(
      ['correctAnswer'],
      [participant],
      storageEngine,
      'test-study',
    );

    expect(tableData.rows[0].correctAnswer).toBe('config answer');
  });

  test('exports a legacy answer without correctAnswer when its config is missing', async () => {
    const participant = makeParticipant({ participantConfigHash: 'missing-hash' });
    delete (participant.answers.testComponent_0 as Partial<StoredAnswer>).correctAnswer;
    const storageEngine = makeStorageEngine({});

    const tableData = await getTableData(
      ['correctAnswer'],
      [participant],
      storageEngine,
      'test-study',
    );

    expect(tableData.rows[0].correctAnswer).toBeUndefined();
  });

  test('keeps participant-derived rows when configs are missing', async () => {
    const participantWithConfig = makeParticipant({
      participantId: 'p1',
      participantConfigHash: 'hash-1',
    });
    const participantMissingConfig = makeParticipant({
      participantId: 'p2',
      participantConfigHash: 'missing-hash',
    });
    const storageEngine = makeStorageEngine({
      'hash-1': configSimple,
      'missing-hash': {} as StudyConfig,
    });
    const selectedProperties = [
      'answer',
      'configHash',
      'description',
      'instruction',
      'responsePrompt',
      'correctAnswer',
      'duration',
      'startTime',
      'endTime',
      'meta',
      'responseMin',
      'responseMax',
    ] as const;

    const tableData = await getTableData(
      [...selectedProperties],
      [participantWithConfig, participantMissingConfig],
      storageEngine,
      'test-study',
    );

    expect(tableData.missingConfigCount).toBe(1);
    expect(tableData.header).toEqual(expect.arrayContaining(['answer', 'configHash']));
    const missingConfigRow = tableData.rows.find((row) => row.participantId === 'p2' && row.responseId === 'response');
    expect(tableData.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        participantId: 'p1',
        trialId: 'testComponent',
      }),
    ]));
    expect(missingConfigRow).toEqual(expect.objectContaining({
      participantId: 'p2',
      trialId: 'testComponent',
      trialOrder: '0',
      responseId: 'response',
      answer: 'participant answer',
      configHash: 'missing-hash',
      duration: 100,
      startTime: new Date(100).toISOString(),
      endTime: new Date(200).toISOString(),
      correctAnswer: 'answer from participant data',
      parameters_speed: 'fast',
    }));
    expect(missingConfigRow?.description).toBeUndefined();
    expect(missingConfigRow?.instruction).toBeUndefined();
    expect(missingConfigRow?.responsePrompt).toBeUndefined();
    expect(missingConfigRow?.meta).toBeUndefined();
    expect(missingConfigRow?.responseMin).toBeUndefined();
    expect(missingConfigRow?.responseMax).toBeUndefined();
  });

  test('returns participant-derived rows when all selected participant configs are missing', async () => {
    const storageEngine = makeStorageEngine({});

    const tableData = await getTableData(
      ['answer'],
      [makeParticipant({ participantId: 'p1', participantConfigHash: 'missing-a' })],
      storageEngine,
      'test-study',
    );

    expect(tableData.header).toEqual(expect.arrayContaining(['participantId', 'trialId', 'responseId', 'answer']));
    expect(tableData.missingConfigCount).toBe(1);
    expect(tableData.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        participantId: 'p1',
        trialId: 'testComponent',
      }),
    ]));
  });

  test('fetches transcripts for participants whose config is missing', async () => {
    const getTranscription = vi.fn().mockResolvedValue({
      results: [{ alternatives: [{ transcript: 'spoken answer' }] }],
    });
    const participantWithConfig = makeParticipant({
      participantId: 'p1',
      participantConfigHash: 'hash-1',
    });
    const participantMissingConfig = makeParticipant({
      participantId: 'p2',
      participantConfigHash: 'missing-hash',
    });
    const storageEngine = makeStorageEngine({
      'hash-1': configSimple,
    }, getTranscription);

    await getTableData(
      ['transcript'],
      [participantWithConfig, participantMissingConfig],
      storageEngine,
      'test-study',
      true,
    );

    expect(getTranscription).toHaveBeenCalledTimes(2);
    expect(getTranscription).toHaveBeenCalledWith('testComponent_0', 'p1');
    expect(getTranscription).toHaveBeenCalledWith('testComponent_0', 'p2');
  });

  test('adds TA participant tags as participant-level row and task tags to task rows', async () => {
    const qualitativeCodes = {
      participantTags: [{ id: 'participant-code', name: 'Hesitation', color: '#ff0000' }],
      taskTags: {
        testComponent_0: [{ id: 'task-code', name: 'Chart Reading', color: '#0000ff' }],
      },
    };
    const getParticipantAndTaskTags = vi.fn().mockResolvedValue(qualitativeCodes);
    const storageEngine = makeStorageEngine({
      'hash-1': configSimple,
    }, vi.fn(), 'firebase', getParticipantAndTaskTags);

    const tableData = await getTableData(
      ['participantTags', 'taskTags'],
      [makeParticipant()],
      storageEngine,
      'test-study',
      false,
      'analyst@example.com',
    );

    const answerRow = tableData.rows.find((row) => row.responseId === 'response');
    const participantTagsRows = tableData.rows.filter((row) => row.responseId === 'participantTags');
    expect(getParticipantAndTaskTags).toHaveBeenCalledWith('analyst@example.com', 'p1', false);
    expect(tableData.header).toContain('taskTags');
    expect(tableData.header).not.toContain('participantTags');
    expect(participantTagsRows).toHaveLength(1);
    expect(participantTagsRows[0]).toEqual(expect.objectContaining({
      participantId: 'p1',
      trialId: 'participantTags',
      trialOrder: null,
      responseId: 'participantTags',
      answer: JSON.stringify([{ id: 'participant-code', name: 'Hesitation' }]),
    }));
    expect(answerRow).toEqual(expect.objectContaining({
      participantId: 'p1',
      trialId: 'testComponent',
      trialOrder: '0',
      responseId: 'response',
      taskTags: JSON.stringify([{ id: 'task-code', name: 'Chart Reading' }]),
    }));
    expect(answerRow?.participantTags).toBeUndefined();
  });

  test('includes participant status, condition, and metadata rows', async () => {
    const rejectedAt = 300;
    const participant = makeParticipant({
      completed: true,
      rejected: {
        reason: 'low quality',
        timestamp: rejectedAt,
      },
      conditions: ['alpha', 'beta'],
      metadata: {
        userAgent: 'test-agent',
        resolution: { width: 1920, height: 1080 },
        language: 'en-US',
        ip: '127.0.0.1',
      },
      participantTags: ['pilot', 'review'],
      stage: 'COMPLETE',
    });
    const storageEngine = makeStorageEngine({
      'hash-1': configSimple,
    });

    const tableData = await getTableData(
      ['condition', 'stage', 'status', 'rejectReason', 'rejectTime', 'percentComplete', 'metaData'],
      [participant],
      storageEngine,
      'test-study',
    );

    const metaDataRow = tableData.rows.find((row) => row.responseId === 'metaData');
    const answerRow = tableData.rows.find((row) => row.responseId === 'response');

    expect(tableData.header).toEqual(expect.arrayContaining(['condition', 'stage', 'status', 'rejectReason', 'rejectTime', 'percentComplete']));
    expect(tableData.header).not.toContain('metaData');
    expect(tableData.rows.find((row) => row.responseId === 'participantTags')).toBeUndefined();
    expect(metaDataRow).toEqual(expect.objectContaining({
      participantId: 'p1',
      trialId: 'metaData',
      responseId: 'metaData',
      answer: JSON.stringify(participant.metadata),
      condition: 'alpha,beta',
      stage: 'COMPLETE',
    }));
    expect(answerRow).toEqual(expect.objectContaining({
      status: 'rejected',
      rejectReason: 'low quality',
      rejectTime: new Date(rejectedAt).toISOString(),
      percentComplete: '100.00',
    }));
  });

  test('omits window event rows by default', async () => {
    const storageEngine = makeStorageEngine({
      'hash-1': configSimple,
    });

    const tableData = await getTableData(
      ['answer'],
      [makeParticipant()],
      storageEngine,
      'test-study',
    );

    expect(tableData.rows.find((row) => row.responseId === 'windowEvents')).toBeUndefined();
  });

  test.each([false, true])('exports focus duration and flags visibility-based timing during tab capture (sampled: %s)', async (sampled) => {
    const participant = makeParticipant();
    participant.answers.testComponent_0 = {
      ...participant.answers.testComponent_0,
      startTime: 100,
      endTime: 300,
      windowEvents: [
        [100, 'windowfocus', 'focused'],
        ...(sampled ? [[120, 'windowfocus', 'sampling'] satisfies StoredAnswer['windowEvents'][number]] : []),
        [150, 'windowfocus', 'blurred'],
        [200, 'windowfocus', 'focused'],
        [300, 'tabcapture', 'browser'],
        [300, 'windowfocus', 'visit-end'],
      ],
    };
    const table = await getTableData(
      ['duration', 'cleanedDuration', 'cleanedDurationStatus', 'outOfFocusDuration', 'outOfFocusDurationStatus'],
      [participant],
      makeStorageEngine({ 'hash-1': configSimple }),
      'test-study',
    );
    expect(table.rows[0]).toEqual(expect.objectContaining({
      duration: 200, cleanedDuration: -1, cleanedDurationStatus: 'tab capture', outOfFocusDuration: 50,
    }));
    expect(table.rows[0].outOfFocusDurationStatus).toBe(sampled ? 'estimated' : undefined);
  });

  test('exports empty answer rows and selected window event counts', async () => {
    const participant = makeParticipant({
      answers: {
        testComponent_0: {
          ...makeParticipant().answers.testComponent_0,
          answer: {},
          windowEvents: [
            [100, 'focus', 'visible'],
            [101, 'focus', 'hidden'],
            [102, 'input', 'typed'],
            [103, 'keydown', 'Enter'],
            [104, 'keyup', 'Enter'],
            [105, 'mousemove', [1, 2]],
            [106, 'mousedown', [1, 2]],
            [107, 'mouseup', [1, 2]],
            [108, 'resize', [800, 600]],
            [109, 'scroll', [0, 100]],
            [110, 'visibility', 'visible'],
          ],
        },
      },
    });
    const storageEngine = makeStorageEngine({
      'hash-1': configSimple,
    });

    const tableData = await getTableData(
      ['answer', 'windowEvents'],
      [participant],
      storageEngine,
      'test-study',
    );

    const emptyAnswerRow = tableData.rows.find((row) => row.responseId === '');
    const windowEventsRow = tableData.rows.find((row) => row.responseId === 'windowEvents');

    expect(emptyAnswerRow).toEqual(expect.objectContaining({
      participantId: 'p1',
      trialId: 'testComponent',
      responseId: '',
    }));
    expect(emptyAnswerRow?.answer).toBeUndefined();
    expect(tableData.header).not.toContain('windowEvents');
    expect(windowEventsRow).toEqual(expect.objectContaining({
      participantId: 'p1',
      trialId: 'testComponent',
      responseId: 'windowEvents',
      answer: JSON.stringify({
        focus: 2,
        input: 1,
        keydown: 1,
        keyup: 1,
        mousemove: 1,
        mousedown: 1,
        mouseup: 1,
        resize: 1,
        scroll: 1,
        visibility: 1,
        gamepadconnection: 0,
        gamepadbuttondown: 0,
        gamepadbuttonup: 0,
        gamepadaxis: 0,
        recording: 0,
      }),
    }));
  });

  test('exports zero window event counts when selected', async () => {
    const storageEngine = makeStorageEngine({
      'hash-1': configSimple,
    });

    const tableData = await getTableData(
      ['windowEvents'],
      [makeParticipant()],
      storageEngine,
      'test-study',
    );

    expect(tableData.rows.find((row) => row.responseId === 'windowEvents')).toEqual(expect.objectContaining({
      participantId: 'p1',
      trialId: 'testComponent',
      responseId: 'windowEvents',
      answer: JSON.stringify({
        focus: 0,
        input: 0,
        keydown: 0,
        keyup: 0,
        mousemove: 0,
        mousedown: 0,
        mouseup: 0,
        resize: 0,
        scroll: 0,
        visibility: 0,
        gamepadconnection: 0,
        gamepadbuttondown: 0,
        gamepadbuttonup: 0,
        gamepadaxis: 0,
        recording: 0,
      }),
    }));
  });

  test('keeps participant-derived rows when an answer references a missing component in an available config', async () => {
    const participant = makeParticipant({
      answers: {
        missingComponent_0: {
          ...makeParticipant().answers.testComponent_0,
          componentName: 'missingComponent',
          identifier: 'missingComponent_0',
        },
      },
    });
    const storageEngine = makeStorageEngine({
      'hash-1': configSimple,
    });

    const tableData = await getTableData(
      ['answer', 'description', 'instruction', 'responsePrompt', 'responseMin', 'responseMax'],
      [participant],
      storageEngine,
      'test-study',
    );

    const answerRow = tableData.rows.find((row) => row.responseId === 'response');
    expect(tableData.missingConfigCount).toBe(0);
    expect(answerRow).toEqual(expect.objectContaining({
      participantId: 'p1',
      trialId: 'missingComponent',
      responseId: 'response',
      answer: 'participant answer',
    }));
    expect(answerRow?.description).toBeUndefined();
    expect(answerRow?.instruction).toBeUndefined();
    expect(answerRow?.responsePrompt).toBeUndefined();
    expect(answerRow?.responseMin).toBeUndefined();
    expect(answerRow?.responseMax).toBeUndefined();
  });

  test('keeps participant-derived rows when a stored config is missing components', async () => {
    const storageEngine = makeStorageEngine({
      'hash-1': {
        studyMetadata: configSimple.studyMetadata,
      } as StudyConfig,
    });

    const tableData = await getTableData(
      ['answer', 'description', 'instruction', 'responsePrompt'],
      [makeParticipant()],
      storageEngine,
      'test-study',
    );

    const answerRow = tableData.rows.find((row) => row.responseId === 'response');
    expect(tableData.missingConfigCount).toBe(0);
    expect(answerRow).toEqual(expect.objectContaining({
      participantId: 'p1',
      trialId: 'testComponent',
      responseId: 'response',
      answer: 'participant answer',
    }));
    expect(answerRow?.description).toBeUndefined();
    expect(answerRow?.instruction).toBeUndefined();
    expect(answerRow?.responsePrompt).toBeUndefined();
  });

  test('does not fetch transcripts when audio is unavailable or storage is not firebase', async () => {
    const getTranscription = vi.fn();
    const storageEngine = makeStorageEngine({
      'hash-1': configSimple,
    }, getTranscription, 'localStorage');

    await getTableData(
      ['transcript'],
      [makeParticipant()],
      storageEngine,
      'test-study',
      true,
    );

    expect(getTranscription).not.toHaveBeenCalled();
  });

  test('keeps config lookup rejection as an export-blocking storage error', async () => {
    const storageEngine = {
      getAllConfigsFromHash: vi.fn().mockRejectedValue(new Error('storage unavailable')),
      getEngine: vi.fn(() => 'firebase'),
    } as unknown as StorageEngine;

    await expect(getTableData(
      ['answer'],
      [makeParticipant()],
      storageEngine,
      'test-study',
    )).rejects.toThrow('storage unavailable');
  });

  test('returns empty table data when storage engine is unavailable', async () => {
    const tableData = await getTableData(
      ['answer'],
      [makeParticipant()],
      undefined,
      'test-study',
    );

    expect(tableData).toEqual({
      header: [],
      rows: [],
      missingConfigCount: 0,
    });
  });
});

describe('DownloadTidy', () => {
  afterEach(() => {
    cleanup();
    storageEngineHookMock.storageEngine = undefined;
    vi.clearAllMocks();
  });

  test('downloads the effective correct answers and the recorded answers and scores', async () => {
    const configuredRules: Answer[] = [{ id: 'response', answer: 4 }, { id: 'other', answer: 8 }];
    const config: StudyConfig = {
      ...configWithComponentMetadata,
      components: {
        testComponent: {
          ...configWithComponentMetadata.components.testComponent,
          correctAnswer: configuredRules,
        },
      },
    };
    const firstOverride = { id: 'response', answer: 5 };
    const overrides = {
      absent: undefined,
      empty: [],
      partial: [firstOverride],
      populated: [firstOverride, { id: 'other', answer: 9 }],
    };
    const participants = Object.entries(overrides).map(([participantId, correctAnswer]) => {
      const participant = makeParticipant({ participantId });
      const trial = participant.answers.testComponent_0;
      if (correctAnswer === undefined) delete (trial as Partial<StoredAnswer>).correctAnswer;
      else trial.correctAnswer = correctAnswer;
      trial.answer = { response: 3, other: 7 };
      trial.checkAnswer = {
        attemptsUsed: 1,
        correct: false,
        responses: { response: true, other: false },
        scores: { response: 1, other: 0.5 },
        answerSnapshot: { ...trial.answer },
      };
      return participant;
    });
    storageEngineHookMock.storageEngine = makeStorageEngine({ 'hash-1': config });
    const downloadClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      render(
        <MantineProvider>
          <DownloadTidy opened close={vi.fn()} filename="test-study_tidy.csv" data={participants} studyId="test-study" />
        </MantineProvider>,
      );
      const downloadButton = screen.getByRole('button', { name: 'Download' });
      await waitFor(() => expect(downloadButton).toHaveProperty('disabled', false));
      fireEvent.click(downloadButton);
      await waitFor(() => expect(downloadClick).toHaveBeenCalledTimes(1));

      const anchor = downloadClick.mock.contexts[0] as HTMLAnchorElement;
      const [header, ...rows] = decodeURIComponent(anchor.href.split(',')[1]).split('\n');
      const columns = ['participantId', 'responseId', 'answer', 'score', 'correctAnswer'].map((column) => header.split(',').indexOf(column));
      expect(rows.map((row) => {
        const cells = row.split(',');
        return columns.map((index) => cells[index]);
      })).toEqual([
        ['"absent"', '"response"', '"3"', '"100%"', '"4"'],
        ['"absent"', '"other"', '"7"', '"50%"', '"8"'],
        ['"empty"', '"response"', '"3"', '"100%"', '""'],
        ['"empty"', '"other"', '"7"', '"50%"', '""'],
        ['"partial"', '"response"', '"3"', '"100%"', '"5"'],
        ['"partial"', '"other"', '"7"', '"50%"', '""'],
        ['"populated"', '"response"', '"3"', '"100%"', '"5"'],
        ['"populated"', '"other"', '"7"', '"50%"', '"9"'],
      ]);
    } finally {
      downloadClick.mockRestore();
    }
  });

  test('explains optional fields on hover and keyboard focus without changing selection', async () => {
    storageEngineHookMock.storageEngine = makeStorageEngine({ 'hash-1': configSimple });
    render(
      <MantineProvider>
        <DownloadTidy opened close={vi.fn()} filename="test-study_tidy.csv" data={[makeParticipant()]} studyId="test-study" />
      </MantineProvider>,
    );

    const durationButton = screen.getByRole('button', { name: 'duration' });
    fireEvent.mouseEnter(durationButton);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Adds the time from the start to the end of each task, in milliseconds (1,000 milliseconds = 1 second).');
    fireEvent.mouseLeave(durationButton);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());

    const eventsButton = screen.getByRole('button', { name: 'windowEvents' });
    fireEvent.focus(eventsButton);
    expect((await screen.findByRole('tooltip')).textContent).toContain('Adds a separate row for each task containing counts of recorded activity');
    await waitFor(() => expect(within(document.body.querySelector('tbody')!).getByText('response')).not.toBeNull());
    expect(within(document.body.querySelector('tbody')!).queryByText('windowEvents')).toBeNull();
    fireEvent.blur(eventsButton);
  });

  test('replaces a focused tooltip when another field is hovered and closes on leaving', async () => {
    storageEngineHookMock.storageEngine = makeStorageEngine({ 'hash-1': configSimple });
    render(
      <MantineProvider>
        <DownloadTidy opened close={vi.fn()} filename="test-study_tidy.csv" data={[makeParticipant()]} studyId="test-study" />
      </MantineProvider>,
    );

    const durationButton = screen.getByRole('button', { name: 'duration' });
    fireEvent.focus(durationButton);
    expect((await screen.findByRole('tooltip')).textContent).toContain('start to the end of each task');

    const answerButton = screen.getByRole('button', { name: 'answer' });
    fireEvent.mouseEnter(answerButton);
    await waitFor(() => {
      const tooltips = screen.getAllByRole('tooltip');
      expect(tooltips).toHaveLength(1);
      expect(tooltips[0].textContent).toContain('participant’s answer to each question');
      expect(window.getComputedStyle(tooltips[0]).pointerEvents).toBe('none');
    });

    fireEvent.mouseLeave(answerButton);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    fireEvent.blur(durationButton);
  });

  test('regression: previews generated object-valued factor parameters', async () => {
    const config: StudyConfig = {
      ...configSimple,
      uiConfig: { ...configSimple.uiConfig, numSequences: 2 },
      factors: { data: [{ stimulus: 'a' }, { stimulus: 'b' }] },
      betweenSubjects: ['data'],
      sequence: { order: 'fixed', components: ['testComponent'] },
    };
    const sequence = generateSequenceArray(config)[0];
    const participant = makeParticipant({ sequence });
    participant.answers.testComponent_0.parameters = sequence.parameters!;
    storageEngineHookMock.storageEngine = makeStorageEngine({ 'hash-1': config });

    render(
      <MantineProvider>
        <DownloadTidy opened close={vi.fn()} filename="test-study_tidy.csv" data={[participant]} studyId="test-study" />
      </MantineProvider>,
    );

    expect(await screen.findByText('{"stimulus":"a"}')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Download' }).hasAttribute('disabled')).toBe(false);
  });

  test('exposes window events as an unselected optional property', async () => {
    storageEngineHookMock.storageEngine = makeStorageEngine({
      'hash-1': configSimple,
    });

    render(
      <MantineProvider>
        <DownloadTidy
          opened
          close={vi.fn()}
          filename="test-study_tidy.csv"
          data={[makeParticipant()]}
          studyId="test-study"
        />
      </MantineProvider>,
    );

    const windowEventsButton = screen.getByRole('button', { name: 'windowEvents' });
    await waitFor(() => {
      expect(within(document.body.querySelector('tbody')!).getByText('response')).not.toBeNull();
    });
    expect(within(document.body.querySelector('tbody')!).queryByText('windowEvents')).toBeNull();

    fireEvent.click(windowEventsButton);

    await waitFor(() => {
      expect(within(document.body.querySelector('tbody')!).getByText('windowEvents')).not.toBeNull();
    });

    fireEvent.click(windowEventsButton);

    await waitFor(() => {
      expect(within(document.body.querySelector('tbody')!).queryByText('windowEvents')).toBeNull();
    });
  });

  test('shows an informational warning when selected participants reference missing configs', async () => {
    storageEngineHookMock.storageEngine = makeStorageEngine({});

    render(
      <MantineProvider>
        <DownloadTidy
          opened
          close={vi.fn()}
          filename="test-study_tidy.csv"
          data={[makeParticipant({ participantConfigHash: 'missing-hash' })]}
          studyId="test-study"
        />
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(document.body.textContent).toContain('Stored study configs could not be loaded for 1 selected participant.');
    });
    expect(document.body.textContent).toContain('Config-derived columns, such as description and instruction, may be blank for those rows.');
    expect(document.body.textContent).toContain('To restore the current config, reload the study page.');
    expect(document.body.textContent).toContain('historical configs that differ from the current config must be restored from a storage snapshot or backup.');
  });
});

test('optional global-store tidy fields use the accepted active path and leave legacy rows empty', async () => {
  const participant = makeParticipant();
  const answer = participant.answers.testComponent_0;
  const submission = createGlobalStoreSubmission(undefined, { budget: { initialValue: 100 } }, answer, { budget: 70 }, [{
    variable: 'budget', operation: 'subtract', source: 'response', operand: 30,
  }], {});
  participant.globalStoreHead = submission.nodeId;
  const storage = {
    getAllConfigsFromHash: vi.fn(async () => ({ 'hash-1': configSimple })),
    getEngine: () => 'localStorage',
    getProvenance: vi.fn(async () => ({ globalStore: submission.graph })),
  } as unknown as StorageEngine;
  const properties = ['globalStoreBefore', 'globalStoreAfter', 'globalStoreOperations'] as const;
  const data = await getTableData([...properties], [participant], storage, 'study');
  expect(data.rows[0]).toMatchObject({ globalStoreBefore: '{"budget":100}', globalStoreAfter: '{"budget":70}' });
  expect(JSON.parse(data.rows[0].globalStoreOperations as string)[0]).toMatchObject({ operation: 'subtract', operand: 30 });
  const legacy = await getTableData([...properties], [makeParticipant()], storage, 'study');
  expect(legacy.rows[0].globalStoreBefore).toBeNull();
});
