import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test, vi } from 'vitest';

test('keeps the displayed and scored ink color when trial data is delivered again', () => {
  const html = readFileSync('public/demo-factors-html-stroop/assets/trial.html', 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error('The Stroop trial must contain its stimulus script');

  const stimulus = { innerHTML: '', style: { color: '' } };
  const onDataReceive = vi.fn();
  const postAnswers = vi.fn();
  const random = vi.fn().mockReturnValueOnce(0).mockReturnValue(0.99);
  runInNewContext(script, {
    Revisit: { onDataReceive, postAnswers },
    document: { querySelector: () => stimulus },
    Math: { floor: Math.floor, random },
  });

  const receive = onDataReceive.mock.calls[0][0];
  const parameters = { color: 'RED', congruence: 'incongruent' };
  const factorDefinitions = { color: ['RED', 'YELLOW', 'BLACK'] };
  receive(parameters, factorDefinitions);
  expect(stimulus.style.color).toBe('YELLOW');

  receive(parameters, factorDefinitions);
  expect(stimulus.style.color).toBe('YELLOW');
  expect(random).toHaveBeenCalledTimes(1);
  expect(postAnswers.mock.calls).toEqual([
    [{ word: 'RED', inkColor: 'YELLOW' }],
    [{ word: 'RED', inkColor: 'YELLOW' }],
  ]);
});
