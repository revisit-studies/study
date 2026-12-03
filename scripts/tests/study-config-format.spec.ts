// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { formatConfig } from '../study-config-format.mjs';

describe('formatConfig', () => {
  it('changes whitespace while preserving literal spelling, key order and empty collections', () => {
    const input = String.raw`{"2":[],"1":{},"literal":["a\":,{}","\u0041",1.2300,90071992547409931]}`;
    const expected = String.raw`{
  "2": [],
  "1": {},
  "literal": [
    "a\":,{}",
    "\u0041",
    1.2300,
    90071992547409931
  ]
}
`;
    expect(formatConfig('config.json', input)).toBe(expected);
    expect(formatConfig('config.json', expected)).toBe(expected);
  });

  it('preserves comments in YAML configs and rejects incomplete input', () => {
    const result = formatConfig('config.json', '# study note\nname:  example\n');
    expect(result).toContain('# study note');
    expect(formatConfig('config.json', result)).toBe(result);
    expect(() => formatConfig('config.json', '{"unfinished": [')).toThrow();
  });
});
