import { renderToStaticMarkup } from 'react-dom/server';
import {
  beforeEach, describe, expect, test, vi,
} from 'vitest';
import { ElementType, ReactNode } from 'react';
import { matchPath } from 'react-router';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { AppHeader } from '../interface/AppHeader';

let mockPathname = '/analysis/stats/my-study';
let mockColorMode = 'light';
const mockToggleColorMode = vi.fn();

vi.mock('../../components/AppThemeProvider', () => ({
  useAppColorMode: () => ({ colorMode: mockColorMode, toggleColorMode: mockToggleColorMode }),
}));

vi.mock('react-router', async () => {
  const actual = await vi.importActual<{ matchPath: typeof matchPath }>('react-router');
  return {
    matchPath: actual.matchPath,
    Link: ({ to, ...props }: { to: string }) => <a href={to} {...props} />,
    useNavigate: () => vi.fn(),
    useParams: vi.fn(() => ({ studyId: 'my-study' })),
    useLocation: () => ({ pathname: mockPathname }),
  };
});

vi.mock('../../utils/Prefix', () => ({ PREFIX: '/' }));

vi.mock('@mantine/core', () => {
  function Div({ children }: { children?: ReactNode }) {
    return <div>{children}</div>;
  }
  const GridWithCol = Object.assign(Div, { Col: Div });
  const AppShellWithHeader = Object.assign(Div, {
    Header: ({ children }: { children?: ReactNode }) => <header>{children}</header>,
  });
  return {
    Box: Div,
    AppShell: AppShellWithHeader,
    Grid: GridWithCol,
    Flex: ({
      component: Component = 'div', children, to, 'aria-label': label,
    }: { component?: ElementType; children?: ReactNode; to?: string; 'aria-label'?: string }) => (
      <Component to={to} aria-label={label}>{children}</Component>
    ),
    Image: ({ alt }: { alt?: string }) => <img alt={alt} />,
    Space: () => null,
    Title: ({ children }: { children?: ReactNode }) => <h1>{children}</h1>,
    Text: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
    Select: ({ value }: { value?: string }) => <select><option>{value}</option></select>,
    Button: ({ children }: { children?: ReactNode }) => <button type="button">{children}</button>,
    ActionIcon: ({ children, onClick, 'aria-label': label }: { children: ReactNode; onClick: () => void; 'aria-label': string }) => (
      <button type="button" aria-label={label} onClick={onClick}>{children}</button>
    ),
    Tooltip: Div,
    Menu: Object.assign(Div, {
      Target: Div,
      Dropdown: Div,
      Label: Div,
      Divider: () => <hr />,
      Item: ({ component: Component = 'button', children, to }: { component?: ElementType; children?: ReactNode; to?: string }) => (
        <Component role="menuitem" to={to}>{children}</Component>
      ),
      CheckboxItem: ({ children, checked, onChange }: { children?: ReactNode; checked?: boolean; onChange?: (checked: boolean) => void }) => (
        <button type="button" role="menuitemcheckbox" aria-checked={!!checked} onClick={() => onChange?.(!checked)}>{children}</button>
      ),
    }),
  };
});

vi.mock('@tabler/icons-react', () => ({
  IconListCheck: () => null,
  IconSettings: () => <svg />,
  IconMoon: () => null,
  IconSun: () => null,
}));

beforeEach(() => {
  mockPathname = '/analysis/stats/my-study';
  mockColorMode = 'light';
  mockToggleColorMode.mockClear();
  cleanup();
});

describe('AppHeader', () => {
  test.each([
    '/', '/settings', '/settings/', '/Settings', '/login', '/login/', '/LOGIN',
    '/analysis/stats', '/analysis/stats/my-study/summary', '/Analysis/stats/my-study/summary/',
  ])('offers a theme toggle on %s', (pathname) => {
    mockPathname = pathname;
    const { getByRole } = render(<AppHeader studyIds={[]} />);
    fireEvent.click(getByRole('button', { name: 'Switch to dark mode' }));
    expect(mockToggleColorMode).toHaveBeenCalledOnce();
  });

  test('labels the toggle with the destination mode', () => {
    mockColorMode = 'dark';
    const { getByRole } = render(<AppHeader studyIds={[]} />);
    expect(getByRole('button', { name: 'Switch to light mode' })).toBeDefined();
  });

  test.each(['/demo-style', '/demo-analysis', '/settings-study', '/login-study', '/analysis-study'])('does not offer a toggle on %s', (pathname) => {
    mockPathname = pathname;
    const { queryByRole } = render(<AppHeader studyIds={[]} />);
    expect(queryByRole('button', { name: /Switch to .* mode/ })).toBeNull();
  });

  test('shows analytics platform title when in analysis route', () => {
    const html = renderToStaticMarkup(<AppHeader studyIds={['my-study']} />);
    expect(html).toContain('ReVISit Analytics Platform');
  });

  test('shows studies title when not in analysis route', () => {
    mockPathname = '/';
    const html = renderToStaticMarkup(<AppHeader studyIds={['my-study']} />);
    expect(html).toContain('ReVISit Studies');
  });

  test('renders the logo image', () => {
    const html = renderToStaticMarkup(<AppHeader studyIds={['my-study']} />);
    expect(html).toContain('Revisit Logo');
  });

  test('renders Go to Study button in analysis route', () => {
    const html = renderToStaticMarkup(<AppHeader studyIds={['my-study']} selectedStudyId="my-study" />);
    expect(html).toContain('Go to Study');
  });

  test('does not crash when a loaded config has no schema', () => {
    const html = renderToStaticMarkup(
      <AppHeader studyIds={['my-study']} studyConfigs={{ 'my-study': {} }} />,
    );
    expect(html).toContain('ReVISit Analytics Platform');
  });

  test('places the version, which appears only once configs load, before the header controls so they do not move', () => {
    mockPathname = '/';
    const { getByText, getByRole } = render(
      <AppHeader studyIds={['my-study']} studyConfigs={{ 'my-study': { $schema: 'https://example.com/study/v3.0.0/src/parser/StudyConfigSchema.json' } }} />,
    );
    const version = getByText('reVISit v3.0.0');
    const toggle = getByRole('button', { name: 'Switch to dark mode' });
    // eslint-disable-next-line no-bitwise
    expect(version.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('offers the landing-page toggles on the landing page and saves them to localStorage', () => {
    mockPathname = '/';
    window.localStorage.clear();
    const { getByRole } = render(<AppHeader studyIds={[]} />);

    const tutorials = getByRole('menuitemcheckbox', { name: 'Show tutorials', checked: false });
    const tests = getByRole('menuitemcheckbox', { name: 'Show tests', checked: false });
    // The checkbox item carries the state itself; no nested switch or input.
    expect(tutorials.querySelector('input, [role="switch"]')).toBeNull();

    fireEvent.click(tests);
    expect(window.localStorage.getItem('revisit-landing-show-tests')).toBe('true');
    expect(tests.getAttribute('aria-checked')).toBe('true');
    expect(window.localStorage.getItem('revisit-landing-show-tutorials')).not.toBe('true');
    expect(getByRole('menuitem', { name: 'Settings' })).toBeDefined();
  });

  test('offers only the Settings link away from the landing page', () => {
    mockPathname = '/analysis/stats/my-study';
    const { queryByRole, getByRole } = render(<AppHeader studyIds={[]} />);

    expect(queryByRole('menuitemcheckbox', { name: 'Show tutorials' })).toBeNull();
    expect(queryByRole('menuitemcheckbox', { name: 'Show tests' })).toBeNull();
    expect(getByRole('link', { name: 'reVISit home' }).getAttribute('href')).toBe('/');
    expect(getByRole('menuitem', { name: 'Settings' }).closest('a')?.getAttribute('href')).toBe('/settings');
  });
});
