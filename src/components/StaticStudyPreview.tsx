import { useEffect } from 'react';
import {
  Box, Button, Group, Image,
} from '@mantine/core';
import type { ImageComponent, MarkdownComponent, StudyConfig } from '../parser/types';
import { isDynamicBlock, isFactorBlock } from '../parser/utils';
import { getComponent } from '../utils/handleComponentInheritance';
import { isComponentInAllBetweenSubjectsAssignments } from '../utils/handleRandomSequences';
import { getStaticAssetByPath, rememberStartupAsset } from '../utils/getStaticAsset';
import { PREFIX } from '../utils/Prefix';
import { getComponentContainerStyle } from '../utils/componentStyle';
import { useFetchStylesheet } from '../utils/fetchStylesheet';
import { useAsyncResource } from '../store/hooks/useAsyncResource';
import { useAssetLoadStatus } from '../store/hooks/useAssetStatus';
import { ReactMarkdownWrapper } from './ReactMarkdownWrapper';
import classes from './response/css/ButtonsInput.module.css';

export type StartupPreview = { name: string; component: MarkdownComponent | ImageComponent };

const nextButtonJustify = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;

function getFirstFixedStep(sequence: StudyConfig['sequence']): string | undefined {
  if (isDynamicBlock(sequence) || isFactorBlock(sequence) || sequence.order !== 'fixed'
    || sequence.conditional || sequence.numSamples !== undefined || sequence.skip || sequence.interruptions?.length) {
    return undefined;
  }
  const first = sequence.components[0];
  return typeof first === 'string' ? first : first && getFirstFixedStep(first);
}

/**
 * The first step every new participant of this config sees, when it is a static page that
 * can be shown before startup finishes: plain Markdown or an image with no responses,
 * instructions, templates, recording requirements, or time limits.
 */
export function getStartupPreview(config: StudyConfig): StartupPreview | null {
  const name = getFirstFixedStep(config.sequence);
  const component = name ? getComponent(name, config) : null;
  if (!name || !component || (component.type !== 'markdown' && component.type !== 'image')) return null;
  const { uiConfig } = config;
  const hasRecording = (component.recordScreen ?? uiConfig.recordScreen)
    || (component.recordAudio ?? uiConfig.recordAudio)
    || (component.recordWebcam ?? uiConfig.recordWebcam);
  const eligible = !hasRecording
    && (component.response ?? []).length === 0
    && !component.instruction
    && !component.previousButton
    && !component.hideNextButton
    // A step that ends on its own or locks Next after a time limit would be shown longer than set.
    && component.nextButtonAutoAdvanceTime === undefined
    && (component.nextButtonDisableTime ?? uiConfig.nextButtonDisableTime) === undefined
    && (component.nextButtonLocation ?? uiConfig.nextButtonLocation ?? 'belowStimulus') === 'belowStimulus'
    && !JSON.stringify(component).includes('{{')
    && isComponentInAllBetweenSubjectsAssignments(name, config);
  return eligible ? { name, component } : null;
}

/**
 * Loads the startup preview while the participant's session starts, and shows it once
 * `visible`. The Next button is a disabled placeholder in the live button's position.
 */
export function StaticStudyPreview({
  preview, uiConfig, visible, onReady,
}: {
  preview: StartupPreview;
  uiConfig: StudyConfig['uiConfig'];
  visible: boolean;
  onReady: (ready: boolean) => void;
}) {
  const { component, name } = preview;
  const url = component.path.startsWith('http') ? component.path : `${PREFIX}${component.path}`;
  const markdown = useAsyncResource(component.type === 'markdown' ? url : undefined, getStaticAssetByPath);
  const image = useAssetLoadStatus(component.type === 'image' ? url : undefined);
  // Templated text depends on the participant, so only plain text is previewed.
  const plainMarkdown = markdown.status === 'success' && !markdown.value?.includes('{{');
  const ready = visible && (component.type === 'image' ? image.status === 'ready' : plainMarkdown);
  useFetchStylesheet(visible ? component.stylesheetPath : undefined);

  useEffect(() => {
    onReady(ready);
    return () => onReady(false);
  }, [onReady, ready]);

  // Hand the text to the live trial. It is kept only once this preview accepts it, so a
  // request from an abandoned startup that finishes late cannot replace it.
  useEffect(() => {
    if (markdown.status === 'success' && markdown.value !== undefined) rememberStartupAsset(url, markdown.value);
  }, [markdown.status, markdown.value, url]);

  const containerStyle = getComponentContainerStyle(component.type, component.style);
  const alignment = component.nextButtonAlignment ?? uiConfig.nextButtonAlignment ?? 'right';
  const label = component.nextButtonText ?? uiConfig.nextButtonText ?? 'Next';

  // Only an image renders while hidden, since it must be in the page to load.
  if (!ready && component.type !== 'image') return null;
  return (
    <div hidden={!ready} style={{ display: ready ? 'contents' : 'none' }}>
      <Box id={name} className={`stimulus ${component.type}`} style={containerStyle}>
        {component.type === 'image'
          ? <Image key={url} mx="auto" src={url} onLoad={image.onReady} onError={image.onError} />
          : <ReactMarkdownWrapper text={markdown.value ?? ''} />}
      </Box>
      {ready && (
        <Group
          className="responseBlock-actions"
          data-alignment={alignment}
          justify={nextButtonJustify[alignment]}
          gap="xs"
          mt="sm"
          style={{ width: containerStyle.width, maxWidth: containerStyle.maxWidth }}
        >
          <Button className={classes.nextButton} fw={700} loading aria-label={`${label} (loading)`}>
            {label}
          </Button>
        </Group>
      )}
    </div>
  );
}
