// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const { release, notify } = parse(readFileSync(new URL('../../.github/workflows/release.yaml', import.meta.url), 'utf8')).jobs;
const expression = (name: string) => `\${{ ${name} }}`;
const environment = (title: string) => ({
  ...process.env,
  RELEASE_TAG: release.env.RELEASE_TAG.replaceAll(expression('github.event.pull_request.title'), title),
});
const validate = (title: string) => execFileSync('bash', ['-e', '-o', 'pipefail', '-c', release.steps[0].run], {
  env: environment(title), stdio: 'pipe',
});

describe('study release workflow contract', () => {
  it('notifies docs and both Python packages after the release', () => {
    expect(notify.needs).toBe('release');
    expect(notify.strategy['fail-fast']).toBe(false);
    expect(notify.strategy.matrix.repository).toEqual([
      'reVISit-studies.github.io', 'revisitpy', 'revisitpy-server',
    ]);
  });

  it.each(['v1.0.0', 'v3.12.100'])('validates and sends exact stable tag %s', (title) => {
    validate(title);
    const [dispatch] = notify.steps;
    expect(dispatch.with.repository).toBe(`revisit-studies/${expression('matrix.repository')}`);
    const payload = JSON.parse(dispatch.with['client-payload'].replaceAll(expression('github.event.pull_request.title'), title));
    expect(payload).toEqual({ release_tag: title });
    expect(dispatch.with['event-type']).toBe('study_repo_publish');
  });

  it.each(['v3.0.0-beta.1', 'v3.0', '3.0.0', 'v03.0.0', 'v3.0.0\n', 'v3.0.0$(true)'])('rejects invalid release title %j before publication', (title) => {
    expect(() => validate(title)).toThrow();
  });
});
