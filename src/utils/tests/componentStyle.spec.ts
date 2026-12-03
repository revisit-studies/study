import { expect, test } from 'vitest';
import { getComponentContainerStyle } from '../componentStyle';

test('preserves configured sizing for the component viewport to contain', () => {
  expect(getComponentContainerStyle('react-component', {
    width: 'var(--w, min-content)',
    minWidth: 'max-content',
    maxWidth: 'var(--cap, none)',
  })).toMatchObject({
    width: 'var(--w, min-content)',
    minWidth: 'max-content',
    maxWidth: 'var(--cap, none)',
  });
});

test('allows an unconstrained website stimulus to grow vertically', () => {
  expect(getComponentContainerStyle('website')).toMatchObject({
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
  });
});

test.each([
  { height: '800px' },
  { maxHeight: '800px' },
])('preserves configured website height constraints %o', (style) => {
  expect(getComponentContainerStyle('website', style).flexGrow).toBeUndefined();
});
