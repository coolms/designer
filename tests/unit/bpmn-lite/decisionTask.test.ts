import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { CommandStack } from '../../../src/canvas/CommandStack.js';
import {
    BpmnLiteEditor,
    BpmnLitePropertyPanel,
    SVG_NS,
    bpmnLiteModelToWire,
} from '../../../src/bpmn-lite/index.js';
import type { BpmnElement } from '../../../src/bpmn-lite/index.js';
import { XRefs } from '../../../src/shell/XRefs.js';
import {
    readDecisionProperty,
    withDecisionProperty,
} from '../../../src/bpmn-lite/decisionTask.js';

/**
 * A service task that calls a decision table names the table and where
 * its answer goes. Both are written into the task's `inputs` / `outputs`
 * maps in the form the engine's `dmn.evaluate` handler reads: the key as a
 * quoted literal, the process data as `variables`, the answer as
 * `result["value"]` saved to `vars.<name>`.
 */
function serviceTask(extra: Partial<BpmnElement> = {}): BpmnElement {
    return {
        id: 'svc',
        type: 'task',
        variant: 'serviceTask',
        position: { x: 100, y: 100 },
        size: { width: 100, height: 80 },
        ...extra,
    };
}

describe('decision task properties', () => {
    it('writes the table key as a quoted literal and hands the table the process data', () => {
        const next = withDecisionProperty(serviceTask(), 'decisionTable', 'larkwell.expense_route');
        expect(next.extras?.['inputs']).toEqual({
            decisionKey: "'larkwell.expense_route'",
            inputs: 'variables',
        });
        expect(readDecisionProperty(next, 'decisionTable')).toBe('larkwell.expense_route');
    });

    it('keeps the inputs the author wrote and the extras it does not own', () => {
        const element = serviceTask({ extras: { inputs: { inputs: 'variables["expense"]', note: "'x'" }, documentation: 'd' } });
        const next = withDecisionProperty(element, 'decisionTable', 'larkwell.expense_route');
        expect(next.extras).toEqual({
            inputs: { inputs: 'variables["expense"]', note: "'x'", decisionKey: "'larkwell.expense_route'" },
            documentation: 'd',
        });
    });

    it('taking the table away restores a task that had no inputs', () => {
        const chosen = withDecisionProperty(serviceTask(), 'decisionTable', 'larkwell.expense_route');
        const cleared = withDecisionProperty(chosen, 'decisionTable', null);
        expect(cleared.extras).toBeUndefined();
    });

    it('refuses a key the quoted literal cannot carry', () => {
        const element = serviceTask();
        expect(withDecisionProperty(element, 'decisionTable', "a' or 'b")).toBe(element);
    });

    it('saves the answer under the name given, replacing the previous answer only', () => {
        const element = serviceTask({ extras: { outputs: { 'vars.route': 'result["value"]', 'vars.rules': 'result["matchedRuleIds"]' } } });
        const next = withDecisionProperty(element, 'decisionAnswer', 'approver');
        expect(next.extras?.['outputs']).toEqual({
            'vars.rules': 'result["matchedRuleIds"]',
            'vars.approver': 'result["value"]',
        });
        expect(readDecisionProperty(next, 'decisionAnswer')).toBe('approver');
    });

    it('refuses an answer name that is not a variable name', () => {
        const element = serviceTask();
        expect(withDecisionProperty(element, 'decisionAnswer', 'my route')).toBe(element);
    });

    it('rides the wire in the task\'s inputs and outputs', () => {
        let element = withDecisionProperty(serviceTask({ implementation: 'dmn.evaluate' }), 'decisionTable', 'larkwell.expense_route');
        element = withDecisionProperty(element, 'decisionAnswer', 'route');
        const wire = bpmnLiteModelToWire({ processId: 'p', elements: [element], flows: [] });
        const item = (wire['elements'] as ReadonlyArray<Record<string, unknown>>).find((e) => e['id'] === 'svc');
        expect(item?.['type']).toBe('serviceTask');
        expect(item?.['implementation']).toBe('dmn.evaluate');
        expect(item?.['inputs']).toEqual({ decisionKey: "'larkwell.expense_route'", inputs: 'variables' });
        expect(item?.['outputs']).toEqual({ 'vars.route': 'result["value"]' });
    });
});

describe('decision task fields in the property panel', () => {
    let host: HTMLElement;
    let panelHost: HTMLElement;
    let svg: SVGSVGElement;
    let editor: BpmnLiteEditor;
    let xrefs: XRefs;

    beforeEach(() => {
        host = document.createElement('div');
        panelHost = document.createElement('div');
        document.body.appendChild(host);
        document.body.appendChild(panelHost);
        svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
        const g = document.createElementNS(SVG_NS, 'g') as SVGGElement;
        svg.appendChild(g);
        document.body.appendChild(svg);
        editor = new BpmnLiteEditor({
            host,
            commands: new CommandStack(),
            svgGroup: g,
            initialModel: { processId: 'p', elements: [serviceTask({ implementation: 'http.request' })], flows: [] },
        });
        xrefs = new XRefs();
        xrefs.registerLookup('workflow.handlers', [
            { id: 'http.request', label: 'HTTP request' },
            { id: 'dmn.evaluate', label: 'Decision table' },
        ]);
        xrefs.registerLookup('workflow.decisions', [
            { id: 'larkwell.expense_route', label: 'Expense route' },
        ]);
    });

    afterEach(() => {
        editor.dispose();
        host.remove();
        panelHost.remove();
        svg.remove();
    });

    function select(key: string): HTMLSelectElement {
        const control = panelHost.querySelector(`[data-field-key="${key}"] select`);
        if (!(control instanceof HTMLSelectElement)) throw new Error(`no select for ${key}`);
        return control;
    }

    function choose(key: string, value: string): void {
        const control = select(key);
        control.value = value;
        control.dispatchEvent(new Event('change'));
    }

    function type(key: string, value: string): void {
        const control = panelHost.querySelector(`[data-field-key="${key}"] input`);
        if (!(control instanceof HTMLInputElement)) throw new Error(`no input for ${key}`);
        control.value = value;
        control.dispatchEvent(new Event('change'));
    }

    it('shows the table and answer fields right after the action, only when the task calls a decision table', () => {
        const panel = new BpmnLitePropertyPanel({ host: panelHost, editor, xrefs });
        editor.selection.select({ kind: 'element', id: 'svc' });
        expect(panel.fieldKeys).not.toContain('decisionTable');

        choose('implementation', 'dmn.evaluate');
        const keys = panel.fieldKeys;
        const at = keys.indexOf('implementation');
        expect(keys.slice(at, at + 3)).toEqual(['implementation', 'decisionTable', 'decisionAnswer']);

        choose('implementation', 'http.request');
        expect(panel.fieldKeys).not.toContain('decisionTable');
        panel.dispose();
    });

    it('lists the deployed tables and writes the chosen one and the answer onto the task', () => {
        const panel = new BpmnLitePropertyPanel({ host: panelHost, editor, xrefs });
        editor.selection.select({ kind: 'element', id: 'svc' });
        choose('implementation', 'dmn.evaluate');

        expect(Array.from(select('decisionTable').options).map((o) => o.value)).toContain('larkwell.expense_route');
        choose('decisionTable', 'larkwell.expense_route');
        type('decisionAnswer', 'route');

        const task = editor.findElement('svc');
        expect(task?.extras?.['inputs']).toEqual({ decisionKey: "'larkwell.expense_route'", inputs: 'variables' });
        expect(task?.extras?.['outputs']).toEqual({ 'vars.route': 'result["value"]' });
        panel.dispose();
    });

    it('undo takes the chosen table back off the task', () => {
        const panel = new BpmnLitePropertyPanel({ host: panelHost, editor, xrefs });
        editor.selection.select({ kind: 'element', id: 'svc' });
        choose('implementation', 'dmn.evaluate');
        choose('decisionTable', 'larkwell.expense_route');

        editor.commandStack.undo();
        expect(editor.findElement('svc')?.extras).toBeUndefined();
        panel.dispose();
    });

    it('a task that already calls a table shows the table and the answer name', () => {
        editor.dispose();
        const g = svg.firstChild as SVGGElement;
        editor = new BpmnLiteEditor({
            host,
            commands: new CommandStack(),
            svgGroup: g,
            initialModel: {
                processId: 'p',
                elements: [serviceTask({
                    implementation: 'dmn.evaluate',
                    extras: {
                        inputs: { decisionKey: "'larkwell.expense_route'", inputs: 'variables' },
                        outputs: { 'vars.route': 'result["value"]' },
                    },
                })],
                flows: [],
            },
        });
        const panel = new BpmnLitePropertyPanel({ host: panelHost, editor, xrefs });
        editor.selection.select({ kind: 'element', id: 'svc' });

        expect(select('decisionTable').value).toBe('larkwell.expense_route');
        const input = panelHost.querySelector('[data-field-key="decisionAnswer"] input') as HTMLInputElement;
        expect(input.value).toBe('route');
        panel.dispose();
    });

    it('undo after switching tables brings the first table back', () => {
        xrefs.registerLookup('workflow.decisions', [
            { id: 'larkwell.expense_route', label: 'Expense route' },
            { id: 'larkwell.contract_route', label: 'Contract route' },
        ]);
        const panel = new BpmnLitePropertyPanel({ host: panelHost, editor, xrefs });
        editor.selection.select({ kind: 'element', id: 'svc' });
        choose('implementation', 'dmn.evaluate');
        choose('decisionTable', 'larkwell.expense_route');
        choose('decisionTable', 'larkwell.contract_route');

        editor.commandStack.undo();
        expect(readDecisionProperty(editor.findElement('svc')!, 'decisionTable')).toBe('larkwell.expense_route');
        panel.dispose();
    });

    it('with no deployed table, the picker says in one line that one must be deployed first', () => {
        xrefs.registerLookup('workflow.decisions', []);
        const panel = new BpmnLitePropertyPanel({ host: panelHost, editor, xrefs });
        editor.selection.select({ kind: 'element', id: 'svc' });
        choose('implementation', 'dmn.evaluate');
        const line = panelHost.querySelector('[data-field-key="decisionTable"] .coolms-designer__field-empty') as HTMLElement | null;
        expect(line?.hidden).toBe(false);
        expect(line?.textContent).toBe('A decision table must be deployed before a step can call it.');

        xrefs.registerLookup('workflow.decisions', [{ id: 'larkwell.expense_route', label: 'Expense route' }]);
        expect(line?.hidden).toBe(true);
        panel.dispose();
    });

    it('an answer name with a space is not taken, and the field shows what the task holds', () => {
        const panel = new BpmnLitePropertyPanel({ host: panelHost, editor, xrefs });
        editor.selection.select({ kind: 'element', id: 'svc' });
        choose('implementation', 'dmn.evaluate');
        const lastEdit = editor.commandStack.nextUndoLabel;
        expect(lastEdit).toContain('implementation');

        type('decisionAnswer', 'my route');

        expect(editor.findElement('svc')?.extras).toBeUndefined();
        // No empty edit was pushed: undo still names the action change.
        expect(editor.commandStack.nextUndoLabel).toBe(lastEdit);
        const input = panelHost.querySelector('[data-field-key="decisionAnswer"] input') as HTMLInputElement;
        expect(input.value).toBe('');
        panel.dispose();
    });
});
