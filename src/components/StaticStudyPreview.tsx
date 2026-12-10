import { useEffect } from 'react';
import { Box, Image } from '@mantine/core';
import { useParams, useSearchParams } from 'react-router';
import type { StudyConfig } from '../parser/types';
import { isDynamicBlock, isFactorBlock } from '../parser/utils';
import { getComponent } from '../utils/handleComponentInheritance';
import { getStaticAssetByPath } from '../utils/getStaticAsset';
import { PREFIX } from '../utils/Prefix';
import { parseStepIndex } from '../utils/encryptDecryptIndex';
import { getComponentContainerStyle } from '../utils/componentStyle';
import { useAsyncResource } from '../store/hooks/useAsyncResource';
import { useAssetLoadStatus } from '../store/hooks/useAssetStatus';
import { ReactMarkdownWrapper } from './ReactMarkdownWrapper';

function getFirstStaticStep(sequence: StudyConfig['sequence']): string | undefined {
  if (isDynamicBlock(sequence) || isFactorBlock(sequence) || sequence.order !== 'fixed'
    || sequence.conditional || sequence.numSamples !== undefined || sequence.skip || sequence.interruptions?.length) {
    return undefined;
  }
  const first = sequence.components[0];
  return typeof first === 'string' ? first : first && getFirstStaticStep(first);
}

export function StaticStudyPreview({ config, onReady }: { config: StudyConfig; onReady: (ready: boolean) => void }) {
  const { index, funcIndex } = useParams();
  const [search] = useSearchParams();
  const first = getFirstStaticStep(config.sequence);
  const component = typeof first === 'string' && (index === undefined || parseStepIndex(index) === 0) && funcIndex === undefined
    && !search.has('participantId')
    ? getComponent(first, config) : null;
  const preview = component && (component.type === 'markdown' || component.type === 'image')
    && !JSON.stringify(component).includes('{{') ? component : null;
  const url = preview ? (preview.path.startsWith('http') ? preview.path : `${PREFIX}${preview.path}`) : undefined;
  const markdown = useAsyncResource(preview?.type === 'markdown' ? url : undefined, getStaticAssetByPath);
  const image = useAssetLoadStatus(url);
  const plainMarkdown = markdown.status === 'success' && !markdown.value?.includes('{{');
  const ready = preview?.type === 'image' ? image.status === 'ready' : plainMarkdown;

  useEffect(() => {
    onReady(ready);
    return () => onReady(false);
  }, [onReady, ready]);

  if (!preview || (preview.type === 'markdown' && !plainMarkdown)) return null;
  return (
    <Box className={`stimulus ${preview.type}`} style={getComponentContainerStyle(preview.type, preview.style)}>
      {preview.type === 'image'
        ? <Image key={url} mx="auto" src={url} onLoad={image.onReady} onError={image.onError} />
        : <ReactMarkdownWrapper text={markdown.value ?? ''} />}
    </Box>
  );
}
