import type { FieldDescriptor } from '../property-panel/FieldDescriptor.js';
import type { Translator } from '../i18n.js';
import type { ActionSettingFieldDescriptor } from './ActionSettingField.js';
import type { DeclaredAction } from './declaredActions.js';
import { readSavedAs, stepMap, withSavedAs, withStepMap } from './stepMaps.js';
import type { BpmnElement } from './types.js';

/**
 * The fields a declared action adds to its service task. `input:<name>` is the expression kept in the task's `inputs`,
 * exactly as it is written there; `output:<name>` is the process variable that part of the result is saved to.
 */
export type ActionPropertyKey = `input:${string}` | `output:${string}`;

const INPUT = 'input:';
const OUTPUT = 'output:';

export function isActionProperty(key: string): key is ActionPropertyKey {
    return key.startsWith(INPUT) || key.startsWith(OUTPUT);
}

export function readActionProperty(element: BpmnElement, key: ActionPropertyKey): unknown {
    return key.startsWith(INPUT)
        ? stepMap(element, 'inputs')[key.slice(INPUT.length)]
        : readSavedAs(element, resultAt(key.slice(OUTPUT.length)));
}

/** The element with one of them set; an empty value leaves its key out. */
export function withActionProperty(element: BpmnElement, key: ActionPropertyKey, value: unknown): BpmnElement {
    if (key.startsWith(OUTPUT)) return withSavedAs(element, resultAt(key.slice(OUTPUT.length)), value);
    const name = key.slice(INPUT.length);
    const inputs = { ...stepMap(element, 'inputs') };
    if (value === undefined || value === null || value === '') {
        delete inputs[name];
    } else {
        inputs[name] = value;
    }
    return withStepMap(element, 'inputs', inputs);
}

/** The form of an action: its settings, then a line for each part of its result. */
export function actionFields(action: DeclaredAction, t: Translator): FieldDescriptor[] {
    const settings = action.settings.map((setting): ActionSettingFieldDescriptor => ({
        type: 'action-setting',
        key: `${INPUT}${setting.name}`,
        label: setting.label,
        ...(setting.help !== undefined ? { description: setting.help } : {}),
        setting,
    }));
    const outputs = action.outputs.map((output): FieldDescriptor => ({
        type: 'text',
        key: `${OUTPUT}${output.name}`,
        label: t('designer.bpmn.action.output.label', { output: output.label }),
        description: output.help ?? t('designer.bpmn.action.output.description'),
        placeholder: output.name,
        maxLength: 80,
    }));
    return [...(settings as unknown as FieldDescriptor[]), ...outputs];
}

/** The two ways a file may spell one part of the result; the first is the one written here. */
function resultAt(name: string): string[] {
    return [`result["${name}"]`, `result['${name}']`];
}
