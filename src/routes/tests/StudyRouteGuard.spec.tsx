import { MantineProvider } from '@mantine/core';
import {
  cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  MemoryRouter, Route, Routes, useLocation, useNavigate,
} from 'react-router';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { StudyRouteGuard } from '../StudyRouteGuard';
import { encryptIndex } from '../../utils/encryptDecryptIndex';
import { makeStoredAnswer, makeStudyConfig } from '../../tests/utils';
import { StoreState } from '../../store/types';

const studyConfig = makeStudyConfig({
  components: {
    intro: { type: 'markdown', path: 'intro.md', response: [] },
    'trials__mixed=%221%22__trial': { type: 'markdown', path: 'intro.md', response: [] },
  },
  sequence: {
    order: 'fixed',
    components: ['intro', { id: 'adaptive', order: 'dynamic', functionPath: 'adaptive.ts' }],
  },
});
const sequence: StoreState['sequence'] = {
  orderPath: 'root',
  order: 'fixed',
  skip: [],
  components: ['intro', {
    id: 'adaptive', orderPath: 'root-1', order: 'dynamic', components: [], skip: [],
  }],
};
const renderStudy = vi.fn(() => <div>Study content</div>);
let answers: StoreState['answers'] = {};
let config = studyConfig;
let developmentModeEnabled = false;

vi.mock('../../store/hooks/useStudyConfig', () => ({
  useStudyConfig: () => config,
}));

vi.mock('../../store/store', () => ({
  useFlatSequence: () => ['intro', 'adaptive', 'end'],
  useStoreSelector: (selector: (state: Pick<StoreState, 'answers' | 'sequence' | 'modes'>) => unknown) => selector({
    answers,
    sequence,
    modes: { developmentModeEnabled, dataCollectionEnabled: true, dataSharingEnabled: false },
  }),
}));

function StudyContent() {
  return renderStudy();
}

function renderPath(path: string) {
  return renderToStaticMarkup(
    <MantineProvider>
      <MemoryRouter initialEntries={[`/study/${path}`]}>
        <Routes>
          <Route
            path="/:studyId/:index?/:funcIndex?"
            element={<StudyRouteGuard><StudyContent /></StudyRouteGuard>}
          />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

function CurrentLocation() {
  const { pathname, search } = useLocation();
  return <output>{`${pathname}${search}`}</output>;
}

function OpenFirstStep() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(`/study/${encryptIndex(0)}`)}>Open first step</button>;
}

function LiveStudy({ path }: { path: string }) {
  return (
    <MemoryRouter initialEntries={[`/study/${path}`]}>
      <Routes>
        <Route
          path="/:studyId/:index?/:funcIndex?"
          element={<StudyRouteGuard><StudyContent /></StudyRouteGuard>}
        />
      </Routes>
      <CurrentLocation />
      <OpenFirstStep />
    </MemoryRouter>
  );
}

function renderLivePath(path: string) {
  return render(<LiveStudy path={path} />);
}

function submit(identifier: string, componentName: string, trialOrder: string) {
  answers[identifier] = makeStoredAnswer({
    identifier, componentName, trialOrder, endTime: 1,
  });
}

describe('StudyRouteGuard', () => {
  beforeEach(() => {
    renderStudy.mockClear();
    answers = {};
    config = studyConfig;
    developmentModeEnabled = false;
  });

  afterEach(cleanup);

  test.each([
    '', encryptIndex(0), encryptIndex(2),
    `${encryptIndex(1)}/${encryptIndex(0)}`,
    'reviewer-intro', `reviewer-${encodeURIComponent('trials__mixed=%221%22__trial')}`,
    '__trainingFailed', '__timedOut',
  ])('preserves valid navigation to %s', (path) => {
    expect(renderPath(path)).toContain('Study content');
    expect(renderStudy).toHaveBeenCalledOnce();
  });

  test.each([
    `${encryptIndex(0)}\u0100`, 'invalid-base64', btoa('not ciphertext'),
    encryptIndex(-1), encryptIndex(1.5), encryptIndex(3),
    encryptIndex(Number.MAX_SAFE_INTEGER + 1),
    `${encryptIndex(1)}/\u0100`, `${encryptIndex(1)}/${encryptIndex(-1)}`,
    `${encryptIndex(1)}/${encryptIndex(1)}`, `${encryptIndex(1)}/${encryptIndex(999)}`,
    `${encryptIndex(0)}/${encryptIndex(0)}`,
    'reviewer-missing', '__missing',
  ])('shows 404 without mounting study content for %s', (path) => {
    const html = renderPath(path);
    expect(html).toContain('404');
    expect(html).toContain('href="mailto:test@test.com"');
    expect(renderStudy).not.toHaveBeenCalled();
  });

  test.each([0, 1, 2])('allows saved iterations and the next iteration %i after restoring answers', (iteration) => {
    [0, 1].forEach((ordinal) => {
      const identifier = `adaptive_1_intro_${ordinal}`;
      answers[identifier] = makeStoredAnswer({ identifier, componentName: 'intro', trialOrder: `1_${ordinal}` });
    });

    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(iteration)}`)).toContain('Study content');
  });

  test('does not allow jumping past a gap in saved iterations', () => {
    [0, 2].forEach((ordinal) => {
      const identifier = `adaptive_1_intro_${ordinal}`;
      answers[identifier] = makeStoredAnswer({ identifier, componentName: 'intro', trialOrder: `1_${ordinal}` });
    });

    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(3)}`)).toContain('404');
    expect(renderStudy).not.toHaveBeenCalled();
    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(1)}`)).toContain('Study content');
  });

  test.each(['other_1_intro_0', 'adaptive_2_intro_0', 'adaptive_1___dynamicLoading_0'])('does not count unrelated or unresolved answer %s as a valid iteration', (identifier) => {
    answers[identifier] = makeStoredAnswer({
      identifier,
      componentName: identifier.includes('__dynamicLoading') ? '__dynamicLoading' : 'intro',
      trialOrder: '1_0',
    });

    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(1)}`)).toContain('404');
    expect(renderStudy).not.toHaveBeenCalled();
    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(0)}`)).toContain('Study content');
  });

  test.each([
    ['a submitted trial', encryptIndex(0)],
    ['a submitted iteration', `${encryptIndex(1)}/${encryptIndex(0)}`],
    ['a dynamic block before its iterations', encryptIndex(1)],
  ])('resumes %s at the next unanswered iteration before rendering it', async (_, path) => {
    submit('intro_0', 'intro', '0');
    submit('adaptive_1_intro_0', 'intro', '1_0');

    renderLivePath(`${path}?keep=1`);

    expect(await screen.findByText(`/study/${encryptIndex(1)}/${encryptIndex(1)}?keep=1`)).toBeTruthy();
    expect(renderStudy).toHaveBeenCalledOnce();
  });

  test.each([
    ['the next unanswered trial', `${encryptIndex(1)}/${encryptIndex(0)}`],
    ['a later trial', encryptIndex(2)],
  ])('stays on %s', (_, path) => {
    submit('intro_0', 'intro', '0');

    renderLivePath(path);

    expect(screen.getByText(`/study/${path}`)).toBeTruthy();
    expect(screen.getByText('Study content')).toBeTruthy();
  });

  test.each([
    ['Development Mode', () => { developmentModeEnabled = true; }],
  ])('keeps a submitted trial open for %s', (_, configure) => {
    submit('intro_0', 'intro', '0');
    configure();

    renderLivePath(encryptIndex(0));

    expect(screen.getByText(`/study/${encryptIndex(0)}`)).toBeTruthy();
    expect(screen.getByText('Study content')).toBeTruthy();
  });

  test('resumes global store studies', async () => {
    config = { ...studyConfig, globalVariables: {} };
    submit('intro_0', 'intro', '0');

    renderLivePath(encryptIndex(0));

    expect(await screen.findByText(`/study/${encryptIndex(1)}/${encryptIndex(0)}`)).toBeTruthy();
  });

  test('keeps a submitted trial open for analysis', () => {
    submit('intro_0', 'intro', '0');

    renderLivePath(`${encryptIndex(0)}?participantId=participant`);

    expect(screen.getByText(`/study/${encryptIndex(0)}?participantId=participant`)).toBeTruthy();
    expect(screen.getByText('Study content')).toBeTruthy();
  });

  test('does not redirect in-app navigation back to a submitted trial', () => {
    submit('intro_0', 'intro', '0');
    renderLivePath(encryptIndex(1));

    fireEvent.click(screen.getByRole('button', { name: 'Open first step' }));

    expect(screen.getByText(`/study/${encryptIndex(0)}`)).toBeTruthy();
    expect(screen.getByText('Study content')).toBeTruthy();
  });

  test('keeps the current trial mounted when its answer is saved before Next navigates', () => {
    const { rerender } = renderLivePath(encryptIndex(0));
    submit('intro_0', 'intro', '0');

    rerender(<LiveStudy path={encryptIndex(0)} />);

    expect(screen.getByText(`/study/${encryptIndex(0)}`)).toBeTruthy();
    expect(screen.getByText('Study content')).toBeTruthy();
  });
});
