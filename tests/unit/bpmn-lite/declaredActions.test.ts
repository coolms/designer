import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CommandStack } from '../../../src/canvas/CommandStack.js';
import {
    BpmnLiteEditor,
    BpmnLitePropertyPanel,
    DeclaredActions,
    PALETTE_ITEMS,
    Palette,
    SVG_NS,
    bpmnLiteModelToWire,
    bpmnLiteWireToModel,
} from '../../../src/bpmn-lite/index.js';
import type { ActionHost, BpmnElement, DeclaredAction } from '../../../src/bpmn-lite/index.js';

const LETTER: DeclaredAction = {
    key: 'print:letter',
    label: 'Print a letter',
    description: 'Prints a letter and keeps it.',
    group: 'Post',
    settings: [
        { name: 'form', label: 'Form', kind: 'file', required: true, extensions: ['tpl'] },
        { name: 'values', label: 'Values', kind: 'map', fieldsFrom: '/forms/{form}/fields' },
        { name: 'paper', label: 'Paper', kind: 'choice', options: [{ value: 'a4', label: 'A4' }, { value: 'a5', label: 'A5' }] },
        { name: 'shelf', label: 'Shelf', kind: 'folder' },
        { name: 'title', label: 'Title', kind: 'text' },
    ],
    outputs: [{ name: 'letterId', label: 'Letter' }],
};

function step(extra: Partial<BpmnElement> = {}): BpmnElement {
    return {
        id: 'svc',
        type: 'task',
        variant: 'serviceTask',
        implementation: 'print:letter',
        position: { x: 100, y: 100 },
        size: { width: 100, height: 80 },
        ...extra,
    };
}

let hosts: HTMLElement[];
let svg: SVGSVGElement;
let editor: BpmnLiteEditor;
let panelHost: HTMLElement;
let paletteHost: HTMLElement;
let panel: BpmnLitePropertyPanel | undefined;

function edit(element: BpmnElement): void {
    editor.load({ processId: 'p', elements: [element], flows: [] });
}

function open(actionHost: ActionHost = {}, actions = new DeclaredActions([LETTER]), readOnly = false): void {
    panel = new BpmnLitePropertyPanel({ host: panelHost, editor, actions, actionHost, readOnly });
    editor.selection.select({ kind: 'element', id: 'svc' });
}

function part<T extends Element>(selector: string, within: Element = panelHost): T {
    const found = within.querySelector<T>(selector);
    if (found === null) throw new Error(`nothing at ${selector}`);
    return found;
}

const field = (name: string): HTMLElement => part(`[data-field-key="input:${name}"]`);

function give(control: HTMLInputElement | HTMLSelectElement, value: string): void {
    control.value = value;
    control.dispatchEvent(new Event('change'));
}

const inputs = (): unknown => editor.findElement('svc')?.extras?.['inputs'];

const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

beforeEach(() => {
    hosts = [0, 1, 2].map(() => document.body.appendChild(document.createElement('div')));
    panelHost = hosts[1]!;
    paletteHost = hosts[2]!;
    svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
    const group = document.createElementNS(SVG_NS, 'g') as SVGGElement;
    svg.append(group);
    document.body.append(svg);
    svg.getBoundingClientRect = (): DOMRect => ({
        left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}),
    });
    editor = new BpmnLiteEditor({ host: hosts[0]!, commands: new CommandStack(), svgGroup: group });
    edit(step());
});

afterEach(() => {
    panel?.dispose();
    panel = undefined;
    editor.dispose();
    for (const host of hosts) host.remove();
    svg.remove();
});

describe('the tile of a declared action', () => {
    it('stands under the name of its group, after the shapes', () => {
        const palette = new Palette({ host: paletteHost, editor, actions: new DeclaredActions([LETTER]) });
        const heading = part('.coolms-designer__palette-group', paletteHost);
        expect(heading.textContent).toBe('Post');
        expect(heading.nextElementSibling?.getAttribute('data-palette-item')).toBe('action:print:letter');
        expect(heading.nextElementSibling?.getAttribute('title')).toBe('Prints a letter and keeps it.');
        expect(palette.buttonElements).toHaveLength(PALETTE_ITEMS.length + 1);
        palette.dispose();
        expect(paletteHost.childElementCount).toBe(0);
    });

    it('follows a list that comes later, and is never drawn twice', () => {
        const actions = new DeclaredActions();
        const palette = new Palette({ host: paletteHost, editor, actions });
        expect(palette.buttonElements).toHaveLength(PALETTE_ITEMS.length);
        actions.replace([LETTER]);
        actions.replace([LETTER]);
        expect(paletteHost.querySelectorAll('[data-palette-item="action:print:letter"]')).toHaveLength(1);
        expect(paletteHost.querySelectorAll('.coolms-designer__palette-group')).toHaveLength(1);
        palette.dispose();
    });

    it('drops a service task that runs the action and bears its name', () => {
        const palette = new Palette({ host: paletteHost, editor, actions: new DeclaredActions([LETTER]) });
        part('[data-palette-item="action:print:letter"]', paletteHost)
            .dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 5, clientY: 5, bubbles: true }));
        expect(palette.ghostElement?.textContent).toBe('Print a letter');
        document.dispatchEvent(new MouseEvent('pointerup', { clientX: 400, clientY: 300 }));
        const dropped = editor.state.elements.find((element) => element.id !== 'svc');
        expect(dropped).toMatchObject({
            type: 'task', variant: 'serviceTask', implementation: 'print:letter', label: 'Print a letter',
        });
        palette.dispose();
    });

    it('takes no markup from a declaration', () => {
        const actions = new DeclaredActions([{ ...LETTER, label: '<img src=x>', group: '<b>Post</b>' }]);
        const palette = new Palette({ host: paletteHost, editor, actions });
        expect(paletteHost.querySelector('img, b')).toBeNull();
        expect(part('.coolms-designer__palette-group', paletteHost).textContent).toBe('<b>Post</b>');
        palette.dispose();
    });
});

describe('the form of a declared action', () => {
    it('follows the implementation, in the order it is declared, then what it gives back', () => {
        open();
        const keys = panel!.fieldKeys;
        const at = keys.indexOf('implementation');
        expect(keys.slice(at + 1, at + 7)).toEqual([
            'input:form', 'input:values', 'input:paper', 'input:shelf', 'input:title', 'output:letterId',
        ]);
    });

    it('comes when the list of actions comes', () => {
        const actions = new DeclaredActions();
        open({}, actions);
        expect(panel!.fieldKeys).not.toContain('input:form');
        actions.replace([LETTER]);
        expect(panel!.fieldKeys).toContain('input:form');
    });

    it('is not there for an action that declares nothing, which looks and is saved as before', () => {
        const other = step({ implementation: 'other', extras: { inputs: { a: 'variables["b"]' } } });
        edit(other);
        open();
        const before = panel!.fieldKeys;
        panel!.dispose();
        panel = new BpmnLitePropertyPanel({ host: panelHost, editor });
        expect(before).toEqual(panel.fieldKeys);
        expect(editor.findElement('svc')).toEqual(other);
    });

    it('writes what is chosen and typed, and leaves an empty value out', () => {
        open();
        give(part('.coolms-designer__field-select', field('paper')), 'a5');
        give(part('.coolms-designer__setting-value input', field('title')), "Tom's letter");
        expect(inputs()).toEqual({ paper: "'a5'", title: "'Tom\\'s letter'" });
        give(part('.coolms-designer__field-select', field('paper')), '');
        expect(inputs()).toEqual({ title: "'Tom\\'s letter'" });
    });

    it('takes a process value or an expression in place of the value', () => {
        open();
        give(part('.coolms-designer__setting-way', field('title')), 'variable');
        give(part('.coolms-designer__setting-value input', field('title')), 'subject');
        expect(inputs()).toEqual({ title: 'variables["subject"] ?? null' });
        give(part('.coolms-designer__setting-way', field('title')), 'expression');
        give(part('.coolms-designer__setting-value input', field('title')), 'variables["a"] ~ "!"');
        expect(inputs()).toEqual({ title: 'variables["a"] ~ "!"' });
    });

    it.each([
        ['form', "'7'", 'variable', 'text'],
        ['form', 'variables["paper"] ?? null', 'text', 'variable'],
        ['paper', "'a5'", 'variable', 'text'],
        ['title', 'variables["a"] ~ "!"', 'text', 'expression'],
    ])('takes out of the task what the way chosen cannot show, and undo brings it back: %s, %s', (name, source, way, before) => {
        edit(step({ extras: { inputs: { [name]: source } } }));
        open({ choose: () => Promise.resolve(null) });
        const ways = part<HTMLSelectElement>('.coolms-designer__setting-way', field(name));
        const missing = part<HTMLElement>('.coolms-designer__field-missing', field(name));
        give(ways, way);
        expect(inputs()).toBeUndefined();
        expect(ways.value).toBe(way);
        expect(missing.hidden).toBe(name !== 'form');
        editor.commandStack.undo();
        expect(inputs()).toEqual({ [name]: source });
        expect(ways.value).toBe(before);
        expect(missing.hidden).toBe(true);
    });

    it('keeps a value that the way chosen can show, there and back', () => {
        edit(step({ extras: { inputs: { paper: "'a5'" } } }));
        open();
        const ways = part<HTMLSelectElement>('.coolms-designer__setting-way', field('paper'));
        give(ways, 'expression');
        expect(part<HTMLInputElement>('.coolms-designer__setting-value input', field('paper')).value).toBe("'a5'");
        give(ways, 'text');
        expect(part<HTMLSelectElement>('.coolms-designer__field-select', field('paper')).value).toBe('a5');
        expect(inputs()).toEqual({ paper: "'a5'" });
        expect(editor.commandStack.canUndo).toBe(false);
    });

    it('takes one field out of a map and leaves the others when its way is changed', () => {
        edit(step({ extras: { inputs: { values: "{'a': variables[\"b\"] ?? null, 'c': 'd'}" } } }));
        open();
        give(part('[data-map-field="a"] .coolms-designer__setting-way', field('values')), 'text');
        expect(inputs()).toEqual({ values: "{'c': 'd'}" });
        give(part('[data-map-field="a"] input', field('values')), 'e');
        expect(inputs()).toEqual({ values: "{'c': 'd', 'a': 'e'}" });
    });

    it('opens an expression as one, and undo brings the very same back', () => {
        edit(step({ extras: { inputs: { paper: 'variables["paper"] ?: "a4"', title: "'odd'  ~ 'text'" } } }));
        open();
        expect(part<HTMLSelectElement>('.coolms-designer__setting-way', field('paper')).value).toBe('expression');
        const title = part<HTMLInputElement>('.coolms-designer__setting-value input', field('title'));
        expect(title.value).toBe("'odd'  ~ 'text'");
        give(title, '"other"');
        editor.commandStack.undo();
        expect(inputs()).toEqual({ paper: 'variables["paper"] ?: "a4"', title: "'odd'  ~ 'text'" });
        expect(part<HTMLInputElement>('.coolms-designer__setting-value input', field('title')).value).toBe("'odd'  ~ 'text'");
    });

    it('a choice that is no longer offered is shown as it is, not as another one', () => {
        edit(step({ extras: { inputs: { paper: "'a3'" } } }));
        open();
        expect(part<HTMLInputElement>('.coolms-designer__setting-value input', field('paper')).value).toBe("'a3'");
    });

    it('says at the field that a required value is missing', () => {
        open();
        const missing = part<HTMLElement>('.coolms-designer__field-missing', field('form'));
        expect(missing.hidden).toBe(false);
        expect(part<HTMLElement>('.coolms-designer__field-missing', field('title')).hidden).toBe(true);
        give(part('.coolms-designer__setting-value input', field('form')), '7');
        expect(missing.hidden).toBe(true);
    });

    it('saves a part of the result under the name given', () => {
        open();
        const output = part<HTMLInputElement>('[data-field-key="output:letterId"] input');
        give(output, 'letter');
        expect(editor.findElement('svc')?.extras?.['outputs']).toEqual({ 'vars.letter': 'result["letterId"]' });
        give(part('[data-field-key="output:letterId"] input'), 'my letter');
        expect(editor.findElement('svc')?.extras?.['outputs']).toEqual({ 'vars.letter': 'result["letterId"]' });
        expect(part<HTMLInputElement>('[data-field-key="output:letterId"] input').value).toBe('letter');
    });

    it('brings back a process written by hand as it was', () => {
        const wire = {
            processId: 'p',
            elements: [{
                id: 'svc', type: 'serviceTask', name: 'Letter', implementation: 'print:letter',
                inputs: { form: '"7"', unknown: 'variables["z"]', copies: 6, values: { a: 'b' } },
                outputs: { 'vars.x': "result['letterId']", 'task.y': 'result["other"]' },
            }],
            flows: [],
        };
        const model = bpmnLiteWireToModel(wire);
        editor.load(model);
        open();
        panel!.dispose();
        const saved = bpmnLiteModelToWire(editor.state);
        const item = (saved['elements'] as ReadonlyArray<Record<string, unknown>>)[0];
        expect(item?.['inputs']).toEqual(wire.elements[0]!.inputs);
        expect(item?.['outputs']).toEqual(wire.elements[0]!.outputs);
    });

    it('lets nothing be changed where the editor is read only', () => {
        edit(step({ extras: { inputs: { form: "'7'", values: "{'a': variables[\"b\"]}" } } }));
        open({ choose: () => Promise.resolve(null) }, new DeclaredActions([LETTER]), true);
        const controls = panelHost.querySelectorAll<HTMLInputElement>('[data-field-key^="input:"] :is(input, select, button)');
        expect(controls.length).toBeGreaterThan(5);
        expect([...controls].filter((control) => !control.disabled)).toEqual([]);
    });
});

describe('what the form asks its host', () => {
    it('is a plain text field for a file where the host cannot choose one', () => {
        open();
        expect(field('form').querySelector('button')).toBeNull();
        give(part('.coolms-designer__setting-value input', field('form')), '7');
        expect(inputs()).toEqual({ form: "'7'" });
    });

    it('keeps the value chosen and shows its words, also after it is opened again', async () => {
        const choose = vi.fn(() => Promise.resolve({ value: '7', label: 'Reminder.tpl' }));
        const describe = vi.fn((_: unknown, value: string) => Promise.resolve(value === '7' ? 'Reminder.tpl' : null));
        open({ choose, describe });
        part<HTMLButtonElement>('button', field('form')).click();
        await settled();
        expect(choose).toHaveBeenCalledWith(LETTER.settings[0], '');
        expect(inputs()).toEqual({ form: "'7'" });
        editor.selection.clear();
        editor.selection.select({ kind: 'element', id: 'svc' });
        await settled();
        expect(part('.coolms-designer__setting-chosen', field('form')).textContent).toBe('Reminder.tpl');
    });

    it('takes a folder that is chosen or typed, also with a process value in its path', async () => {
        const choose = vi.fn((_: unknown, current: string) => Promise.resolve({ value: `${current}/north`, label: 'north' }));
        const describe = vi.fn(() => Promise.resolve(null));
        open({ choose, describe });
        const typed = (): HTMLInputElement => part('.coolms-designer__setting-value input', field('shelf'));
        give(typed(), '/shelves');
        part<HTMLButtonElement>('button', field('shelf')).click();
        await settled();
        expect(choose).toHaveBeenCalledWith(LETTER.settings[3], '/shelves');
        expect(inputs()).toEqual({ shelf: "'/shelves/north'" });
        expect(typed().value).toBe('/shelves/north');
        give(typed(), '/shelves/{var:customer}');
        expect(inputs()).toEqual({ shelf: "'/shelves/{var:customer}'" });
        give(typed(), '{var:folder}');
        expect(inputs()).toEqual({ shelf: "'{var:folder}'" });
        give(typed(), '');
        expect(inputs()).toBeUndefined();
        expect(describe).not.toHaveBeenCalled();
    });

    it('changes nothing when the person chose none, and takes a value away on demand', async () => {
        edit(step({ extras: { inputs: { form: "'7'" } } }));
        open({ choose: () => Promise.resolve(null), describe: () => Promise.resolve(null) });
        await settled();
        expect(part('.coolms-designer__setting-chosen', field('form')).textContent).toContain('7');
        const [choose, clear] = field('form').querySelectorAll('button');
        choose!.click();
        await settled();
        expect(inputs()).toEqual({ form: "'7'" });
        clear!.click();
        expect(inputs()).toBeUndefined();
    });

    it('lists the fields of a map once the setting they come from is chosen, and again when it changes', async () => {
        const fieldsAt = vi.fn((address: string) => Promise.resolve({
            fields: [{ name: address.includes('a%20b') ? 'other' : 'customer', label: 'Customer' }],
        }));
        open({ fieldsAt });
        expect(field('values').querySelectorAll('[data-map-field]')).toHaveLength(0);
        expect(fieldsAt).not.toHaveBeenCalled();
        give(part('.coolms-designer__setting-value input', field('form')), '7');
        await settled();
        expect(fieldsAt).toHaveBeenLastCalledWith('/forms/7/fields');
        give(part('[data-map-field="customer"] input', field('values')), 'client');
        expect(inputs()).toEqual({ form: "'7'", values: "{'customer': variables[\"client\"] ?? null}" });

        give(part('.coolms-designer__setting-value input', field('form')), 'a b');
        await settled();
        expect(fieldsAt).toHaveBeenLastCalledWith('/forms/a%20b/fields');
        const names = [...field('values').querySelectorAll('[data-map-field]')].map((row) => row.getAttribute('data-map-field'));
        expect(names).toEqual(['other', 'customer']);
    });

    it('puts a value into the address as one part of it', async () => {
        const fieldsAt = vi.fn(() => Promise.resolve({ fields: [] }));
        edit(step({ extras: { inputs: { form: "'../a?b=/c#d'" } } }));
        open({ fieldsAt });
        await settled();
        expect(fieldsAt).toHaveBeenCalledWith('/forms/..%2Fa%3Fb%3D%2Fc%23d/fields');
    });

    it('says why no fields are listed, and lets them be added by name', async () => {
        edit(step({ extras: { inputs: { form: "'7'" } } }));
        open({ fieldsAt: () => Promise.resolve({ fields: [], note: 'You may not read the form.' }) });
        await settled();
        expect(field('values').textContent).toContain('You may not read the form.');
        give(part('.coolms-designer__setting-add', field('values')), 'Sum');
        give(part('[data-map-field="Sum"] input', field('values')), 'total');
        expect(inputs()).toEqual({ form: "'7'", values: "{'Sum': variables[\"total\"] ?? null}" });
    });

    it('goes on by name when the question fails', async () => {
        edit(step({ extras: { inputs: { form: "'7'" } } }));
        open({ fieldsAt: () => Promise.reject(new Error('gone')) });
        await settled();
        expect(part('.coolms-designer__field-empty', field('values')).textContent).not.toBe('');
        expect(field('values').querySelector('.coolms-designer__setting-add')).not.toBeNull();
    });

    it('shows a map that is no list of fields as the expression it is', () => {
        edit(step({ extras: { inputs: { values: 'variables["all"]["values"]' } } }));
        open();
        expect(field('values').querySelector('.coolms-designer__setting-add')).toBeNull();
        expect(part<HTMLInputElement>('.coolms-designer__setting-value input', field('values')).value)
            .toBe('variables["all"]["values"]');
    });
});
