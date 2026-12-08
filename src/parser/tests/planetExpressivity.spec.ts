/**
 * The 15 experiments from the expressivity evaluation in PLanet (Bielicke et al., "PLanet: Formalizing and
 * Analyzing Assignment Procedures in the Design of Experiments", arXiv:2505.09094, Table 2), written as reVISit
 * study configs. Each test parses the design, generates participant sequences, and checks the assignment property
 * the paper describes. Where Table 2 leaves a detail open, such as level names, the test states the assumption.
 *
 * reVISit expresses 14 of the 15 fully. Design 15 is expressed only partly; see its test.
 */
import { describe, expect, test } from 'vitest';
import { generateSequenceArray } from '../../utils/handleRandomSequences';
import { getSequenceFlatMap } from '../../utils/getSequenceFlatMap';
import { materializeParticipantConfig } from '../libraryParser';
import { parseStudyConfig } from '../parser';
import { ComponentBlock, FactorBlock, StudyConfig } from '../types';

type Parameters = Record<string, unknown>;
type Participant = { between: Parameters; trials: Parameters[] };

const levels = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);

function design(
  factors: StudyConfig['factors'],
  sequence: StudyConfig['sequence'],
  numSequences: number,
  betweenSubjects?: string[],
): StudyConfig {
  return {
    $schema: '',
    studyMetadata: {
      title: '', version: '', authors: [], date: '', description: '', organizations: [],
    },
    uiConfig: {
      logoPath: '', contactEmail: '', withProgressBar: true, withSidebar: false, numSequences,
    },
    baseComponents: {
      trial: { type: 'markdown', path: 'demo-stroop-factors/assets/trial.md', response: [] },
    },
    components: {},
    factors,
    ...(betweenSubjects ? { betweenSubjects } : {}),
    sequence,
  };
}

/** A factor block; `order` is left out for factors that are sampled or ordered per participant, which set their own order. */
function factorBlock(id: string, factor: FactorBlock['factor'], order?: FactorBlock['order']): FactorBlock {
  return {
    type: 'factor', id, factor, components: 'trial', ...(order ? { order } : {}),
  };
}

/** Parses the design and returns each participant's between-subjects assignment and trial parameters in order. */
async function participants(config: StudyConfig): Promise<Participant[]> {
  const result = await parseStudyConfig(JSON.stringify(config));
  expect(result.errors).toEqual([]);
  return generateSequenceArray(result).map((sequence) => {
    const between = sequence.parameters ?? {};
    const runtime = materializeParticipantConfig(result, between);
    const trials = getSequenceFlatMap(sequence)
      .map((id) => runtime.components[id])
      .filter((component) => component !== undefined && 'parameters' in component)
      .map((component) => (component as { parameters: Parameters }).parameters);
    return { between, trials };
  });
}

const values = (trials: Parameters[], parameter: string) => trials.map((trial) => trial[parameter]);

/** How often each value of `parameter` appears at each position, across participants. */
function positionCounts(people: Participant[], parameter: string): Map<string, number>[] {
  const counts: Map<string, number>[] = [];
  people.forEach(({ trials }) => trials.forEach((trial, position) => {
    counts[position] ??= new Map();
    const key = String(trial[parameter]);
    counts[position].set(key, (counts[position].get(key) ?? 0) + 1);
  }));
  return counts;
}

/** Every value appears equally often at every position: the counterbalancing property of a Latin square. */
function expectPositionBalance(people: Participant[], parameter: string, levelCount: number) {
  const expected = people.length / levelCount;
  positionCounts(people, parameter).forEach((counts) => {
    expect(counts.size).toBe(levelCount);
    counts.forEach((count) => expect(count).toBe(expected));
  });
}

function tally(items: unknown[]): Map<string, number> {
  const counts = new Map<string, number>();
  items.forEach((item) => counts.set(JSON.stringify(item), (counts.get(JSON.stringify(item)) ?? 0) + 1));
  return counts;
}

describe('PLanet expressivity designs (Table 2)', () => {
  test('1. Fujii et al. 2024: 10 of 11 pronouns in random order', async () => {
    // Pronoun names are placeholders; the design only depends on there being 11.
    const pronouns = levels('pronoun', 11);
    const people = await participants(design(
      { pronoun: pronouns },
      factorBlock('pronouns', {
        action: 'sample', factors: ['pronoun'], numSamples: 10, samplingStrategy: 'withoutReplacement',
      }),
      40,
    ));

    people.forEach(({ trials }) => {
      const shown = values(trials, 'pronoun');
      expect(shown).toHaveLength(10);
      expect(new Set(shown).size).toBe(10);
    });
    expect(tally(people.map(({ trials }) => values(trials, 'pronoun'))).size).toBeGreaterThan(1);
  });

  test('2. Sun et al. 2023: one of 12 conditions between subjects', async () => {
    const people = await participants(design(
      { condition: levels('condition', 12) },
      factorBlock('stimulus', 'condition'),
      24,
      ['condition'],
    ));

    expect([...tally(people.map(({ between }) => between.condition)).values()]).toEqual(Array(12).fill(2));
  });

  test('3. Villa et al. 2023: one augmentation type and one avatar condition between subjects', async () => {
    // Table 2 does not give the level counts; three augmentation types and two avatar conditions are assumed.
    const people = await participants(design(
      { augmentation: levels('augmentation', 3), avatar: ['augmented', 'nonAugmented'] },
      factorBlock('vignette', { action: 'cross', factors: ['augmentation', 'avatar'] }),
      12,
      ['augmentation', 'avatar'],
    ));

    expect([...tally(people.map(({ between }) => [between.augmentation, between.avatar])).values()]).toEqual(Array(6).fill(2));
  });

  test('4. Chan et al. 2024: 3 footstep patterns x 3 postures in a degree-nine Latin square, 18 participants', async () => {
    const people = await participants(design(
      { footstep: levels('footstep', 3), posture: levels('posture', 3) },
      factorBlock('conditions', { action: 'cross', factors: ['footstep', 'posture'] }, 'latinSquare'),
      18,
    ));

    const conditions = people.map(({ trials }) => ({ trials: trials.map((trial) => ({ condition: `${trial.footstep}/${trial.posture}` })), between: {} }));
    conditions.forEach(({ trials }) => expect(new Set(values(trials, 'condition')).size).toBe(9));
    expectPositionBalance(conditions, 'condition', 9);
  });

  test('5. Lin et al. 2024: Rambler and baseline counterbalanced, 12 participants', async () => {
    const people = await participants(design(
      { tool: ['rambler', 'baseline'] },
      factorBlock('tools', 'tool', 'latinSquare'),
      12,
    ));

    expectPositionBalance(people, 'tool', 2);
  });

  test('6. Jingu et al. 2024 Exp 2: four electrode shapes, each three times, in Latin square order', async () => {
    // The Latin square row is assumed to repeat three times: 12 trials per participant.
    const people = await participants(design(
      { shape: { values: levels('shape', 4), order: 'latinSquare' } },
      factorBlock('shapes', { action: 'repeat', factors: ['shape'], numRepeats: 3 }),
      12,
    ));

    people.forEach(({ trials }) => {
      const shown = values(trials, 'shape');
      expect(shown).toHaveLength(12);
      expect(shown.slice(4, 8)).toEqual(shown.slice(0, 4));
      expect(shown.slice(8, 12)).toEqual(shown.slice(0, 4));
    });
    expectPositionBalance(people.map(({ trials, between }) => ({ trials: trials.slice(0, 4), between })), 'shape', 4);
  });

  test('7. Shen et al. 2024 Exp 1: twelve input methods, three tasks in random order repeated 10 times', async () => {
    // Read as one block per input method, blocks in random order, and 30 shuffled task trials inside each block.
    const methods = levels('method', 12);
    const people = await participants(design(
      { method: methods, task: levels('task', 3) },
      {
        id: 'methods',
        order: 'random',
        components: methods.map((method) => factorBlock(`block-${method}`, {
          action: 'cross',
          factors: [
            { action: 'keep', factor: 'method', condition: { method } },
            { action: 'repeat', factors: ['task'], numRepeats: 10 },
          ],
        }, 'random')),
      } as ComponentBlock,
      12,
    ));

    people.forEach(({ trials }) => {
      expect(trials).toHaveLength(360);
      const blocks = Array.from({ length: 12 }, (_, index) => trials.slice(index * 30, index * 30 + 30));
      blocks.forEach((block) => {
        expect(new Set(values(block, 'method')).size).toBe(1);
        expect([...tally(values(block, 'task')).values()]).toEqual([10, 10, 10]);
      });
      expect(new Set(blocks.map((block) => block[0].method)).size).toBe(12);
    });
  });

  test('8. Shen et al. 2024 Exp 2: four input methods, 50 trials each', async () => {
    // Read as blocks of 50 trials per method, with the method order counterbalanced by a Latin square.
    const people = await participants(design(
      { method: { values: levels('method', 4), order: 'latinSquare' }, repetition: levels('rep', 50) },
      factorBlock('methods', { action: 'cross', factors: ['method', 'repetition'] }),
      12,
    ));

    people.forEach(({ trials }) => {
      expect(trials).toHaveLength(200);
      [0, 50, 100, 150].forEach((start) => expect(new Set(values(trials.slice(start, start + 50), 'method')).size).toBe(1));
    });
    expectPositionBalance(people.map(({ trials, between }) => ({ trials: [0, 50, 100, 150].map((start) => trials[start]), between })), 'method', 4);
  });

  test('9. Yu et al. 2023: eleven gestures in random order', async () => {
    const people = await participants(design(
      { gesture: levels('gesture', 11) },
      factorBlock('gestures', 'gesture', 'random'),
      20,
    ));

    people.forEach(({ trials }) => expect(new Set(values(trials, 'gesture')).size).toBe(11));
    expect(tally(people.map(({ trials }) => values(trials, 'gesture'))).size).toBeGreaterThan(1);
  });

  // Designs 10 and 11 counterbalance two factors independently. Each named `latinSquare` factor gets its own row
  // (see latinSquareFactorRow), so each is balanced on its own and their pairing rotates between participants.
  test('10. Wu et al. 2024 Exp 1: five tasks and five conditions, each counterbalanced, in five trials', async () => {
    const people = await participants(design(
      {
        task: { values: levels('task', 5), order: 'latinSquare' },
        condition: { values: levels('condition', 5), order: 'latinSquare' },
      },
      factorBlock('trials', { action: 'zip', factors: ['task', 'condition'] }),
      25,
    ));

    // Every 5 participants balance both factors.
    [0, 5, 10, 15, 20].forEach((start) => {
      const group = people.slice(start, start + 5);
      expectPositionBalance(group, 'task', 5);
      expectPositionBalance(group, 'condition', 5);
    });
    // Counterbalancing the two factors independently means a task is not always paired with the same condition:
    // across 25 participants every task meets every condition, and each pairing of the two orders occurs once.
    expect(new Set(people.flatMap(({ trials }) => trials.map((trial) => `${trial.task}/${trial.condition}`))).size).toBe(25);
    expect(new Set(people.map(({ trials }) => JSON.stringify([trials[0].task, trials[0].condition]))).size).toBe(25);
  });

  test('11. Wu et al. 2024 Exp 2: two tasks with ARTiST and baseline, each counterbalanced, in two trials', async () => {
    const people = await participants(design(
      {
        task: { values: levels('task', 2), order: 'latinSquare' },
        interface: { values: ['artist', 'baseline'], order: 'latinSquare' },
      },
      factorBlock('trials', { action: 'zip', factors: ['task', 'interface'] }),
      16,
    ));

    expectPositionBalance(people, 'task', 2);
    expectPositionBalance(people, 'interface', 2);
    // Counterbalancing the two factors independently means a task is not always paired with the same interface.
    expect(new Set(people.flatMap(({ trials }) => trials.map((trial) => `${trial.task}/${trial.interface}`))).size).toBe(4);
  });

  test('12. Desai and Chin 2023: three learning strategies counterbalanced, topics assigned randomly', async () => {
    const people = await participants(design(
      {
        strategy: { values: levels('strategy', 3), order: 'latinSquare' },
        topic: { values: levels('topic', 3), order: 'random' },
      },
      factorBlock('sessions', { action: 'zip', factors: ['strategy', 'topic'] }),
      48,
    ));

    expectPositionBalance(people, 'strategy', 3);
    people.forEach(({ trials }) => expect(new Set(values(trials, 'topic')).size).toBe(3));
    expect(new Set(people.flatMap(({ trials }) => trials.map((trial) => `${trial.strategy}/${trial.topic}`))).size).toBe(9);
  });

  test('13. Danry et al. 2023: intervention between subjects, 10 or 40 statements between subjects', async () => {
    // Table 2 does not give the intervention count or statement pool; three interventions and 40 statements are assumed.
    const people = await participants(design(
      {
        intervention: levels('intervention', 3),
        statementCount: [10, 40],
        statement: levels('statement', 40),
      },
      {
        id: 'statements',
        order: 'fixed',
        components: [10, 40].map((count) => factorBlock(`statements-${count}`, {
          action: 'cross',
          factors: [
            { action: 'keep', factor: 'statementCount', condition: { statementCount: count } },
            {
              action: 'sample', factors: ['statement'], numSamples: count, samplingStrategy: 'withoutReplacement',
            },
          ],
        })),
      } as ComponentBlock,
      12,
      ['intervention', 'statementCount'],
    ));

    expect([...tally(people.map(({ between }) => [between.intervention, between.statementCount])).values()]).toEqual(Array(6).fill(2));
    people.forEach(({ between, trials }) => {
      expect(trials).toHaveLength(between.statementCount as number);
      expect(new Set(values(trials, 'statement')).size).toBe(between.statementCount);
    });
  });

  test('14. Potts et al. 2024: four emotions nested in three exercise intensities, both counterbalanced, 72 participants', async () => {
    const people = await participants(design(
      {
        intensity: { values: ['low', 'medium', 'high'], order: 'latinSquare' },
        emotion: { values: ['happiness', 'sadness', 'stress', 'calmness'], order: 'latinSquare' },
      },
      factorBlock('sessions', { action: 'cross', factors: ['intensity', 'emotion'] }),
      72,
    ));

    people.forEach(({ trials }) => {
      expect(trials).toHaveLength(12);
      const blocks = [0, 4, 8].map((start) => trials.slice(start, start + 4));
      blocks.forEach((block) => expect(new Set(values(block, 'intensity')).size).toBe(1));
      // Nesting repeats the participant's emotion order inside every intensity block.
      blocks.forEach((block) => expect(values(block, 'emotion')).toEqual(values(blocks[0], 'emotion')));
    });
    expectPositionBalance(people.map(({ trials, between }) => ({ trials: [0, 4, 8].map((start) => trials[start]), between })), 'intensity', 3);
    expectPositionBalance(people.map(({ trials, between }) => ({ trials: trials.slice(0, 4), between })), 'emotion', 4);
    // The two squares are counterbalanced independently, so every intensity order meets every emotion order.
    expect(new Set(people.map(({ trials }) => `${trials[0].intensity}/${trials[0].emotion}`)).size).toBe(12);
  });

  // PLanet could not express this design. The paper gives each participant three consecutive rows of one 12x12
  // Latin square. reVISit can only partly express it: each round below is its own Latin square with independently
  // shuffled labels, so a participant gets three different orders, each counterbalanced across participants, but not
  // three consecutive rows of the same square.
  test('15. Jingu et al. 2024 Exp 1 (partial): 3 grains x 4 electrodes, three counterbalanced rounds of 12 trials', async () => {
    const people = await participants(design(
      { grain: levels('grain', 3), electrode: levels('electrode', 4) },
      {
        id: 'rounds',
        order: 'fixed',
        components: [1, 2, 3].map((round) => factorBlock(`round-${round}`, { action: 'cross', factors: ['grain', 'electrode'] }, 'latinSquare')),
      } as ComponentBlock,
      12,
    ));

    const rounds = people.map(({ trials }) => [0, 12, 24].map((start) => trials.slice(start, start + 12).map((trial) => ({ condition: `${trial.grain}/${trial.electrode}` }))));
    rounds.forEach((participantRounds) => {
      participantRounds.forEach((round) => expect(new Set(values(round, 'condition')).size).toBe(12));
      expect(new Set(participantRounds.map((round) => values(round, 'condition').join())).size).toBe(3);
    });
    [0, 1, 2].forEach((round) => expectPositionBalance(rounds.map((participantRounds) => ({ trials: participantRounds[round], between: {} })), 'condition', 12));
  });
});
