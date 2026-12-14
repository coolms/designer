import type { BpmnElement } from './types.js';

/**
 * A service task that calls a decision table.
 *
 * The engine's `dmn.evaluate` handler reads three things off the task, all
 * kept on the wire in the task's `inputs` / `outputs` maps of expressions:
 *  - `inputs.decisionKey` -- the deployed table's key, as a quoted literal;
 *  - `inputs.inputs`      -- the data the table reads (the process data);
 *  - `outputs`            -- where the table's answer is saved.
 *
 * The property panel edits them through two keys of its own, which name no
 * wire field: `decisionTable` (the key, unquoted) and `decisionAnswer` (the
 * name of the process variable that receives the answer). This module reads
 * and writes those two over the element's `extras`, where `inputs` and
 * `outputs` ride; every other entry of either map is left as it was.
 */

/** The handler key of a service task that calls a decision table. */
export const DECISION_TABLE_HANDLER = 'dmn.evaluate';

/** The panel keys this module serves. */
export type DecisionPropertyKey = 'decisionTable' | 'decisionAnswer';

/** The whole process data, as the expression scope names it. */
const ALL_PROCESS_DATA = 'variables';

/** The table's answer, as the outputs' expression scope names it. */
const ANSWER = 'result["value"]';

const VARIABLE_PREFIX = 'vars.';

/** A table key the quoted literal can carry without escaping. */
const TABLE_KEY = /^[A-Za-z0-9_.:-]+$/;

/** A process variable name. */
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

const QUOTED = /^'([^'\\]*)'$/;

export function isDecisionProperty(key: string): key is DecisionPropertyKey {
    return key === 'decisionTable' || key === 'decisionAnswer';
}

/** Whether the task calls a decision table. */
export function callsDecisionTable(element: BpmnElement): boolean {
    return element.implementation === DECISION_TABLE_HANDLER;
}

export function readDecisionProperty(element: BpmnElement, key: DecisionPropertyKey): string | undefined {
    if (key === 'decisionTable') {
        const raw = map(element, 'inputs')['decisionKey'];
        if (typeof raw !== 'string') return undefined;
        // A key written as an expression other than a literal is shown as written.
        return QUOTED.exec(raw)?.[1] ?? raw;
    }
    for (const [lvalue, expression] of Object.entries(map(element, 'outputs'))) {
        if (expression === ANSWER && lvalue.startsWith(VARIABLE_PREFIX)) {
            return lvalue.slice(VARIABLE_PREFIX.length);
        }
    }
    return undefined;
}

/**
 * The element with one of the two keys set. An empty or missing value takes
 * the entry away; a value the wire cannot carry (a key with a quote in it, a
 * variable name with a space) leaves the element as it was.
 */
export function withDecisionProperty(element: BpmnElement, key: DecisionPropertyKey, value: unknown): BpmnElement {
    const text = typeof value === 'string' ? value.trim() : '';
    if (key === 'decisionTable') {
        const inputs = { ...map(element, 'inputs') };
        if (text === '') {
            delete inputs['decisionKey'];
            // The process data was handed over only for the table; with no table, a map that holds nothing
            // else goes too, so taking the table away restores a task that had no inputs.
            if (inputs['inputs'] === ALL_PROCESS_DATA && Object.keys(inputs).length === 1) {
                delete inputs['inputs'];
            }
        } else {
            if (!TABLE_KEY.test(text)) return element;
            inputs['decisionKey'] = `'${text}'`;
            inputs['inputs'] ??= ALL_PROCESS_DATA;
        }
        return withExtra(element, 'inputs', inputs);
    }
    if (text !== '' && !VARIABLE_NAME.test(text)) return element;
    const outputs: Record<string, unknown> = {};
    for (const [lvalue, expression] of Object.entries(map(element, 'outputs'))) {
        if (!(expression === ANSWER && lvalue.startsWith(VARIABLE_PREFIX))) {
            outputs[lvalue] = expression;
        }
    }
    if (text !== '') {
        outputs[VARIABLE_PREFIX + text] = ANSWER;
    }
    return withExtra(element, 'outputs', outputs);
}

function map(element: BpmnElement, name: 'inputs' | 'outputs'): Readonly<Record<string, unknown>> {
    const raw = element.extras?.[name];
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
}

function withExtra(element: BpmnElement, name: 'inputs' | 'outputs', value: Record<string, unknown>): BpmnElement {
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
