import type { BpmnElement } from './types.js';

/**
 * A task's `inputs` and `outputs`, two maps of expressions that ride in the element's `extras`. Every entry a caller
 * does not name is left as it was, and a map that holds nothing goes.
 */

const VARIABLE_PREFIX = 'vars.';

/** A process variable name. */
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function stepMap(element: BpmnElement, name: 'inputs' | 'outputs'): Readonly<Record<string, unknown>> {
    const raw = element.extras?.[name];
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
}

export function withStepMap(
    element: BpmnElement,
    name: 'inputs' | 'outputs',
    value: Record<string, unknown>,
): BpmnElement {
    const extras: Record<string, unknown> = { ...(element.extras ?? {}) };
    if (Object.keys(value).length === 0) {
        delete extras[name];
    } else {
        extras[name] = value;
    }
    const next: Record<string, unknown> = { ...element };
    if (Object.keys(extras).length === 0) {
        delete next['extras'];
    } else {
        next['extras'] = extras;
    }
    return next as unknown as BpmnElement;
}

/** The process variable one of these expressions over the step's result is saved to. */
export function readSavedAs(element: BpmnElement, answers: ReadonlyArray<string>): string | undefined {
    for (const [lvalue, expression] of Object.entries(stepMap(element, 'outputs'))) {
        if (isOneOf(answers, expression) && lvalue.startsWith(VARIABLE_PREFIX)) {
            return lvalue.slice(VARIABLE_PREFIX.length);
        }
    }
    return undefined;
}

/**
 * The element with the result saved to that variable, in the first of the spellings; an empty name saves it nowhere.
 * A name that is no variable name leaves the element as it was.
 */
export function withSavedAs(element: BpmnElement, answers: ReadonlyArray<string>, value: unknown): BpmnElement {
    const name = typeof value === 'string' ? value.trim() : '';
    if (name !== '' && !VARIABLE_NAME.test(name)) return element;
    const outputs: Record<string, unknown> = {};
    for (const [lvalue, expression] of Object.entries(stepMap(element, 'outputs'))) {
        if (!(isOneOf(answers, expression) && lvalue.startsWith(VARIABLE_PREFIX))) {
            outputs[lvalue] = expression;
        }
    }
    if (name !== '') {
        outputs[VARIABLE_PREFIX + name] = answers[0];
    }
    return withStepMap(element, 'outputs', outputs);
}

function isOneOf(answers: ReadonlyArray<string>, expression: unknown): boolean {
    return typeof expression === 'string' && answers.includes(expression);
}
