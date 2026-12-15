import { MantineProvider } from '@mantine/core';
import { cleanup, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, expect, test, vi,
} from 'vitest';
import { ReactComponentController } from '../ReactComponentController';
import { makeStoredAnswer } from '../../tests/utils';
import type { StimulusParams } from '../../store/types';

vi.mock('../../store/hooks/useGlobalStore', () => ({ useGlobalStore: () => ({ budget: 100 }), useGlobalStoreUpdaterRegistration: () => vi.fn() }));
vi.mock('../../public/demo-react-trrack/assets/DemoReactTrrack', () => ({
  default: ({
    globalVariables, parameters, factorDefinitions,
  }: Pick<StimulusParams<{ factor_definitions: string } | undefined>, 'globalVariables' | 'parameters' | 'factorDefinitions'>) => (
    <>
      <p>{`Budget: ${globalVariables?.budget}`}</p>
      <p>{`Parameter: ${parameters?.factor_definitions}`}</p>
      <p>{`Factors: ${JSON.stringify(factorDefinitions)}`}</p>
    </>
  ),
}));
vi.mock('../../store/hooks/useTrialProvenance', () => ({ useTrialProvenance: () => undefined }));
vi.mock('../../store/hooks/useIsAnalysis', () => ({ useIsAnalysis: () => false }));
vi.mock('../../store/hooks/useStudyConfig', () => ({ useStudyConfig: () => ({ uiConfig: {}, factors: { color: ['RED', 'BLUE'] } }) }));
vi.mock('../../store/hooks/useTemplateAnswerContext', () => ({ useTemplateAnswerContext: () => ({}) }));
vi.mock('../../routes/utils', () => ({ useCurrentIdentifier: () => 'trial_0', useStudyId: () => 'study' }));
vi.mock('../../store/hooks/useAssetStatus', () => ({
  useAssetStatus: () => {},
  useAssetLoadStatus: () => ({ status: 'ready' }),
}));
vi.mock('../../store/store', () => ({
  useStoreSelector: () => ({}),
  useStoreDispatch: () => vi.fn(),
  useStoreActions: () => ({ updateProvenance: vi.fn(), updateResponseBlockValidation: vi.fn(), setReactiveAnswers: vi.fn() }),
}));

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('React content receives the globalVariables prop directly', async () => {
  render(
    <MantineProvider>
      <ReactComponentController
        currentConfig={{ type: 'react-component', path: 'demo-react-trrack/assets/DemoReactTrrack.tsx', response: [] }}
        answers={{ trial_0: makeStoredAnswer({ identifier: 'trial_0' }) }}
      />
    </MantineProvider>,
  );
  expect(await screen.findByText('Budget: 100')).toBeDefined();
});

test('React content receives factor definitions separately from configured parameters', async () => {
  render(
    <MantineProvider>
      <ReactComponentController
        currentConfig={{
          type: 'react-component',
          path: 'demo-react-trrack/assets/DemoReactTrrack.tsx',
          response: [],
          parameters: { factor_definitions: 'configured' },
        }}
        answers={{ trial_0: makeStoredAnswer({ identifier: 'trial_0' }) }}
      />
    </MantineProvider>,
  );
  expect(await screen.findByText('Factors: {"color":["RED","BLUE"]}')).toBeDefined();
  expect(screen.getByText('Parameter: configured')).toBeDefined();
});
