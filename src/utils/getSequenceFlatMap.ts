import {
  DynamicBlock, StudyConfig,
} from '../parser/types';
import {
  isDynamicBlock, isFactorBlock, isFactorPlanBlock, isFactorRuntimePlanBlock,
} from '../parser/utils';
import { Sequence } from '../store/types';

function getFactorPlanComponents(sequence: Sequence | StudyConfig['sequence']): string[] | null {
  if (
    isDynamicBlock(sequence)
    || isFactorBlock(sequence)
    || sequence.components.length === 0
    || !sequence.components.every(isFactorPlanBlock)
  ) {
    return null;
  }

  return [...new Set(sequence.components.flatMap((plan) => plan.components.filter(
    (component): component is string => typeof component === 'string',
  )))];
}

function getFactorRuntimePlanComponents(sequence: Sequence | StudyConfig['sequence']): string[] | null {
  if (!isFactorRuntimePlanBlock(sequence)) {
    return null;
  }
  return [...new Set(Object.values(sequence.conditionComponents).flat())];
}

export function getSequenceFlatMap<T extends Sequence | StudyConfig['sequence']>(sequence: T): string[] {
  if (isDynamicBlock(sequence) || isFactorBlock(sequence)) {
    return [sequence.id];
  }

  return getFactorRuntimePlanComponents(sequence)
    ?? getFactorPlanComponents(sequence)
    ?? sequence.components.flatMap((component) => (
      typeof component === 'string' ? component : getSequenceFlatMap(component)
    ));
}

function findAllFuncBlocks(sequence: StudyConfig['sequence'] | Sequence): (DynamicBlock | Sequence)[] {
  return isDynamicBlock(sequence) ? [sequence] : isFactorBlock(sequence) ? [] : sequence.components.flatMap((component) => (typeof component === 'string' ? [] : findAllFuncBlocks(component)));
}

export function findFuncBlock(name: string, sequence: Sequence): (Sequence | undefined);
export function findFuncBlock(name: string, sequence: StudyConfig['sequence']): (DynamicBlock | undefined);
export function findFuncBlock(name: string, sequence: StudyConfig['sequence'] | Sequence): (DynamicBlock | Sequence | undefined) {
  const allFuncBlocks = findAllFuncBlocks(sequence);
  return allFuncBlocks.find((funcBlock) => funcBlock.id === name);
}

export function getSequenceFlatMapWithInterruptions(sequence: StudyConfig['sequence']): string[] {
  if (isDynamicBlock(sequence) || isFactorBlock(sequence)) {
    return [];
  }

  return [
    ...(getFactorRuntimePlanComponents(sequence)
      ?? getFactorPlanComponents(sequence)
      ?? sequence.components.flatMap((component) => (
        typeof component === 'string'
          ? component
          : (isDynamicBlock(component) || isFactorBlock(component)
            ? []
            : getSequenceFlatMapWithInterruptions(component))
      ))),
    ...sequence.interruptions?.flatMap((interruption) => interruption.components) || [],
  ];
}

type SkipConditionWithExtents = {
  currentBlock: Sequence;
  firstIndex: number;
  lastIndex: number;
};

function _findBlockForStep(sequence: Sequence, pathOrStep: string | number, distance: number): (SkipConditionWithExtents[]) | number {
  if (isDynamicBlock(sequence) || isFactorBlock(sequence)) {
    return pathOrStep === distance || pathOrStep === sequence.orderPath
      ? [{ currentBlock: sequence, firstIndex: distance, lastIndex: distance }] : 1;
  }
  let componentsSeen = 0;
  for (let i = 0; i < sequence.components.length; i += 1) {
    const component = sequence.components[i];
    if (typeof component === 'string') {
      if (typeof pathOrStep === 'number' && pathOrStep === (distance + componentsSeen)) {
        return [{
          currentBlock: sequence,
          firstIndex: distance,
          lastIndex: distance + getSequenceFlatMap(sequence).length - 1,
        }];
      }
      if (typeof pathOrStep === 'string' && sequence.orderPath === pathOrStep) {
        return [{
          currentBlock: sequence,
          firstIndex: distance,
          lastIndex: distance + getSequenceFlatMap(sequence).length - 1,
        }];
      }
      componentsSeen += 1;
    } else {
      const result = _findBlockForStep(component, pathOrStep, distance + componentsSeen);
      if (typeof result === 'number') {
        componentsSeen += result;
      } else {
        const newParentBlock = { currentBlock: sequence, firstIndex: distance, lastIndex: result[0].lastIndex };
        return [...result, newParentBlock];
      }
    }
  }
  return componentsSeen;
}

export function findBlockForStep(sequence: Sequence, pathOrStep: string | number) {
  const toReturn = _findBlockForStep(sequence, pathOrStep, 0);
  return typeof toReturn === 'number' ? null : toReturn;
}

function _findIndexOfBlock(sequence: Sequence, to: string, from: number, distance: number): { found: boolean, distance: number } {
  if (sequence.id === to && distance >= from) {
    return { found: true, distance };
  }
  if (isDynamicBlock(sequence) || isFactorBlock(sequence)) return { found: false, distance: 1 };
  let componentsSeen = 0;
  for (let i = 0; i < sequence.components.length; i += 1) {
    const component = sequence.components[i];
    if (typeof component === 'string') {
      componentsSeen += 1;
    } else {
      const result = _findIndexOfBlock(component, to, from, distance + componentsSeen);
      if (result.found) {
        return result;
      }
      componentsSeen += result.distance;
    }
  }
  return { found: false, distance: componentsSeen };
}

/** Returns the flat index of the first block with id `to` that starts at or after `from`, or -1. */
export function findIndexOfBlock(sequence: Sequence, to: string, from = 0): number {
  const toReturn = _findIndexOfBlock(sequence, to, from, 0);
  return toReturn.found ? toReturn.distance : -1;
}

export function addPathToComponentBlock(order: StudyConfig['sequence'] | Sequence | string, orderPath: string): Sequence | string {
  if (typeof order === 'string') {
    return order;
  }
  if (isDynamicBlock(order)) {
    return {
      ...order, orderPath, components: [], skip: [], interruptions: [],
    };
  }
  if (isFactorBlock(order)) {
    return {
      id: order.id, order: order.order ?? 'fixed', orderPath, components: [], skip: [], interruptions: [],
    };
  }
  const factorPlanComponents = getFactorPlanComponents(order);
  return {
    ...order,
    orderPath,
    order: order.order,
    components: factorPlanComponents
      ?? order.components.map((o, i) => addPathToComponentBlock(o, `${orderPath}-${i}`)),
    skip: order.skip || [],
    interruptions: order.interruptions || [],
  };
}
