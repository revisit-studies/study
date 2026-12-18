import { Sequence } from '../store/types';
import {
  ComponentBlock, DynamicBlock, Factor, FactorBlock, FactorObjectValue, FactorOption, IndividualComponent, InheritedComponent, StudyConfig,
} from './types';

/** Compiler-only factor block whose ordered inputs are resolved per generated sequence. */
export type FactorRuntimePlanBlock = ComponentBlock & {
  type: 'factor-runtime-plan';
  id: string;
  factor: FactorOption;
  factors: Record<string, Factor>;
  conditionComponents: Record<string, string[]>;
  /** Set during sequence generation when a between-subjects assignment leaves some conditions without components. */
  eligibleConditions?: Record<string, FactorObjectValue>[];
};

export function hasSidebarInstruction(component: Partial<IndividualComponent>, uiConfig: StudyConfig['uiConfig']): boolean {
  return !!component.instruction && (component.instructionLocation ?? uiConfig.instructionLocation ?? 'sidebar') === 'sidebar';
}

export function isInheritedComponent(comp: IndividualComponent | InheritedComponent) : comp is InheritedComponent {
  return (<InheritedComponent>comp).baseComponent !== undefined;
}

export function isDynamicBlock(comp: StudyConfig['sequence'] | Sequence) : comp is DynamicBlock {
  return (<DynamicBlock>comp).order === 'dynamic';
}

export function isFactorBlock(comp: StudyConfig['sequence'] | Sequence) : comp is FactorBlock {
  return (<FactorBlock>comp).type === 'factor';
}

export function isFactorRuntimePlanBlock(comp: unknown): comp is FactorRuntimePlanBlock {
  return typeof comp === 'object'
    && comp !== null
    && 'type' in comp
    && comp.type === 'factor-runtime-plan';
}
