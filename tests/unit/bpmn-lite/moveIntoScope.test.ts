import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CommandStack } from '../../../src/canvas/CommandStack.js';
import { BpmnLiteEditor } from '../../../src/bpmn-lite/BpmnLiteEditor.js';
import { MoveElementController } from '../../../src/bpmn-lite/MoveElementController.js';
import type { BpmnLiteModel } from '../../../src/bpmn-lite/types.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LIT = 'coolms-designer__bpmn-element--drop-target';

/**
 * A task "t" at the root with a boundary event "b" on it, and a subprocess "sp" holding a task "c". The subprocess
 * spans x 300..600, y 100..300.
 */
const model: BpmnLiteModel = {
    processId: 'scopes',
    elements: [
        { id: 'sp', type: 'subProcess', position: { x: 300, y: 100 }, size: { width: 300, height: 200 }, label: 'Review' },
        { id: 'c', type: 'task', parent: 'sp', position: { x: 350, y: 150 }, size: { width: 100, height: 80 }, label: 'Check' },
        { id: 't', type: 'task', position: { x: 50, y: 150 }, size: { width: 100, height: 80 }, label: 'Draft' },
        { id: 'b', type: 'boundaryEvent', attachedTo: 't', position: { x: 130, y: 212 }, size: { width: 36, height: 36 } },
    ],
    flows: [],
};

describe('drag and drop across scopes', () => {
    let svg: SVGSVGElement;
    let svgGroup: SVGGElement;
    let host: HTMLDivElement;
    let editor: BpmnLiteEditor;
    let controller: MoveElementController;

    beforeEach(() => {
        host = document.createElement('div');
        svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
        svgGroup = document.createElementNS(SVG_NS, 'g') as SVGGElement;
        svg.appendChild(svgGroup);
        document.body.appendChild(svg);
        document.body.appendChild(host);
        editor = new BpmnLiteEditor({ host, commands: new CommandStack(), svgGroup, initialModel: model });
        controller = new MoveElementController({ editor });
    });

    afterEach(() => {
        controller.dispose();
        editor.dispose();
        svg.remove();
        host.remove();
    });

    const g = (id: string): SVGGElement => svgGroup.querySelector<SVGGElement>(`[data-element-id="${id}"]`)!;
    const fire = (target: Element | Document, type: string, x: number, y: number, timeStamp: number): void => {
        const ev = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: x, clientY: y });
        Object.defineProperty(ev, 'timeStamp', { value: timeStamp, configurable: true });
        target.dispatchEvent(ev);
    };
    /** Presses on the element, arms the drag, then moves the pointer by (dx, dy) world units (zoom 1). */
    const dragBy = (id: string, dx: number, dy: number): void => {
        const el = editor.findElement(id)!;
        const x = el.position.x + 10;
        const y = el.position.y + 10;
        fire(g(id), 'pointerdown', x, y, 1000);
        fire(document, 'pointermove', x + 8, y + 5, 1150);
        fire(document, 'pointermove', x + 8 + dx, y + 5 + dy, 1200);
    };
    const drop = (): void => fire(document, 'pointerup', 0, 0, 1300);

    it('a task dropped inside a subprocess joins it; undo puts it back at the root', () => {
        dragBy('t', 300, 0);
        expect(g('sp').classList.contains(LIT)).toBe(true);
        // Its boundary event follows the pointer, not only the drop.
        expect(g('b').getAttribute('transform')).toBe('translate(430,212)');
        drop();
        expect(g('sp').classList.contains(LIT)).toBe(false);
        expect(editor.findElement('t')).toMatchObject({ parent: 'sp', position: { x: 350, y: 150 } });
        expect(editor.findElement('b')!.position).toEqual({ x: 430, y: 212 });
        expect(editor.findElement('b')!.parent).toBeUndefined();

        editor.commandStack.undo();
        expect(editor.findElement('t')!.parent).toBeUndefined();
        expect(editor.findElement('t')!.position).toEqual({ x: 50, y: 150 });
        editor.commandStack.redo();
        expect(editor.findElement('t')!.parent).toBe('sp');
    });

    it('a task dragged out of its subprocess goes back to the root', () => {
        dragBy('c', 0, 300);
        expect(svgGroup.querySelector(`.${LIT}`)).toBeNull();
        drop();
        expect(editor.findElement('c')!.parent).toBeUndefined();
        editor.commandStack.undo();
        expect(editor.findElement('c')!.parent).toBe('sp');
    });

    it('a move within the scope changes no scope and lights nothing', () => {
        // To a place where no edge or centre lines up with another shape's, so nothing snaps.
        dragBy('c', 30, 30);
        expect(svgGroup.querySelector(`.${LIT}`)).toBeNull();
        drop();
        expect(editor.findElement('c')).toMatchObject({ parent: 'sp', position: { x: 380, y: 180 } });
    });

    it('a subprocess carries its contents along live, and never captures itself', () => {
        dragBy('sp', 0, 200);
        expect(g('c').getAttribute('transform')).toBe('translate(350,350)');
        expect(svgGroup.querySelector(`.${LIT}`)).toBeNull();
        drop();
        expect(editor.findElement('sp')!.parent).toBeUndefined();
        expect(editor.findElement('c')).toMatchObject({ parent: 'sp', position: { x: 350, y: 350 } });
    });

    it('a cancelled drag puts the riders back', () => {
        dragBy('t', 300, 0);
        controller.dispose();
        expect(g('b').getAttribute('transform')).toBe('translate(130,212)');
        expect(g('sp').classList.contains(LIT)).toBe(false);
        expect(editor.findElement('t')!.parent).toBeUndefined();
    });
});

describe('BpmnLiteEditor.scopeForMove', () => {
    let editor: BpmnLiteEditor;

    beforeEach(() => {
        const svg = document.createElementNS(SVG_NS, 'svg');
        const svgGroup = document.createElementNS(SVG_NS, 'g') as SVGGElement;
        svg.appendChild(svgGroup);
        editor = new BpmnLiteEditor({
            host: document.createElement('div'), commands: new CommandStack(), svgGroup,
            initialModel: {
                ...model,
                elements: [
                    ...model.elements,
                    { id: 'inner', type: 'subProcess', parent: 'sp', position: { x: 460, y: 120 }, size: { width: 120, height: 160 } },
                ],
            },
        });
    });

    it('answers the deepest subprocess under the centre, the root outside every one', () => {
        expect(editor.scopeForMove('t', { x: 470, y: 150 })).toBe('inner');
        expect(editor.scopeForMove('t', { x: 320, y: 150 })).toBe('sp');
        expect(editor.scopeForMove('t', { x: 0, y: 0 })).toBeNull();
    });

    it('never answers the element itself nor a scope inside it', () => {
        expect(editor.scopeForMove('sp', { x: 300, y: 100 })).toBeNull();
        expect(editor.scopeForMove('inner', { x: 460, y: 120 })).toBe('sp');
    });

    it('keeps a boundary event in its current scope', () => {
        expect(editor.scopeForMove('b', { x: 400, y: 200 })).toBeNull();
    });
});
