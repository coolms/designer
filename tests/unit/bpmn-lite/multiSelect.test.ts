import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CommandStack } from '../../../src/canvas/CommandStack.js';
import { BpmnLiteEditor } from '../../../src/bpmn-lite/BpmnLiteEditor.js';
import { BpmnLiteSelectionController } from '../../../src/bpmn-lite/BpmnLiteSelectionController.js';
import { MoveElementController } from '../../../src/bpmn-lite/MoveElementController.js';
import type { BpmnElement, BpmnLiteModel } from '../../../src/bpmn-lite/types.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SELECTED = 'coolms-designer__bpmn-element--selected';
const task = (id: string, x: number, y: number, extra: Partial<BpmnElement> = {}): BpmnElement => ({
    id, type: 'task', position: { x, y }, size: { width: 100, height: 80 }, ...extra,
});

/** a, b and c in a row; a subprocess "sp" below holding "inner"; flows a -> b -> c. */
const model: BpmnLiteModel = {
    processId: 'multi',
    elements: [
        task('a', 100, 100), task('b', 300, 100), task('c', 500, 100),
        { id: 'sp', type: 'subProcess', position: { x: 100, y: 300 }, size: { width: 300, height: 200 } },
        task('inner', 150, 350, { parent: 'sp' }),
    ],
    flows: [{ id: 'ab', source: 'a', target: 'b' }, { id: 'bc', source: 'b', target: 'c' }],
};

describe('multi-selection: pick several, move them together, connections follow', () => {
    let svg: SVGSVGElement;
    let host: HTMLDivElement;
    let editor: BpmnLiteEditor;
    let selection: BpmnLiteSelectionController;
    let mover: MoveElementController;

    beforeEach(() => {
        host = document.createElement('div');
        svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
        const g = document.createElementNS(SVG_NS, 'g') as SVGGElement;
        svg.appendChild(g);
        document.body.appendChild(svg);
        document.body.appendChild(host);
        svg.getBoundingClientRect = (): DOMRect =>
            ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
        editor = new BpmnLiteEditor({ host, commands: new CommandStack(), svgGroup: g, initialModel: model });
        selection = new BpmnLiteSelectionController({ editor });
        mover = new MoveElementController({ editor });
    });

    afterEach(() => {
        mover.dispose();
        selection.dispose();
        editor.dispose();
        svg.remove();
        host.remove();
    });

    const g = (id: string): SVGGElement => editor.canvasGroup.querySelector<SVGGElement>(`[data-element-id="${id}"]`)!;
    const fire = (target: Element | Document, type: string, x: number, y: number, t: number, keys: { shiftKey?: boolean } = {}): void => {
        const ev = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: x, clientY: y, ...keys });
        Object.defineProperty(ev, 'timeStamp', { value: t, configurable: true });
        target.dispatchEvent(ev);
    };
    const click = (id: string, keys: { shiftKey?: boolean } = {}): void => {
        const el = editor.findElement(id)!;
        fire(g(id), 'pointerdown', el.position.x + 10, el.position.y + 10, 1000, keys);
        fire(document, 'pointerup', el.position.x + 10, el.position.y + 10, 1010, keys);
    };
    const dragBy = (id: string, dx: number, dy: number): void => {
        const el = editor.findElement(id)!;
        const x = el.position.x + 10;
        const y = el.position.y + 10;
        fire(g(id), 'pointerdown', x, y, 2000);
        fire(document, 'pointermove', x + 8, y + 5, 2150);
        fire(document, 'pointermove', x + 8 + dx, y + 5 + dy, 2200);
        fire(document, 'pointerup', x + 8 + dx, y + 5 + dy, 2300);
    };
    const route = (flowId: string) => editor.resolveFlowWaypoints(flowId)!;

    it('Shift adds an element and takes it out again; every selected element is lit', () => {
        click('a');
        click('b', { shiftKey: true });
        expect(editor.selection.elementIds).toEqual(['b', 'a']);
        expect(g('a').classList.contains(SELECTED) && g('b').classList.contains(SELECTED)).toBe(true);
        click('a', { shiftKey: true });
        expect(editor.selection.elementIds).toEqual(['b']);
        expect(g('a').classList.contains(SELECTED)).toBe(false);
    });

    it('dragging one of several moves them all by the same delta, connections follow, one undo puts them back', () => {
        click('a');
        click('b', { shiftKey: true });
        const bcBefore = route('bc');
        dragBy('a', 0, 150);
        expect(editor.findElement('a')!.position).toEqual({ x: 100, y: 250 });
        expect(editor.findElement('b')!.position).toEqual({ x: 300, y: 250 });
        expect(editor.findElement('c')!.position).toEqual({ x: 500, y: 100 });
        expect(editor.selection.elementIds).toEqual(['b', 'a']);
        // The flow from b to c (c stayed) is routed again from b's new place.
        expect(route('bc')[0]).not.toEqual(bcBefore[0]);
        expect(route('ab')[0]!.y).toBe(290);

        editor.commandStack.undo();
        expect(editor.findElement('a')!.position).toEqual({ x: 100, y: 100 });
        expect(editor.findElement('b')!.position).toEqual({ x: 300, y: 100 });
    });

    it('a selected subprocess carries its contents once, even when they are selected too', () => {
        click('sp');
        click('inner', { shiftKey: true });
        click('c', { shiftKey: true });
        dragBy('c', 20, 0);
        expect(editor.findElement('sp')!.position).toEqual({ x: 120, y: 300 });
        expect(editor.findElement('inner')!.position).toEqual({ x: 170, y: 350 });
        expect(editor.findElement('c')!.position).toEqual({ x: 520, y: 100 });
    });

    it('a drag on empty canvas draws a marquee and selects the elements wholly inside; a click there clears', () => {
        fire(svg, 'pointerdown', 80, 80, 3000);
        fire(document, 'pointermove', 300, 200, 3050);
        expect(editor.canvasGroup.querySelector('.coolms-designer__bpmn-marquee')).not.toBeNull();
        fire(document, 'pointermove', 420, 200, 3100);
        fire(document, 'pointerup', 420, 200, 3150);
        expect(editor.canvasGroup.querySelector('.coolms-designer__bpmn-marquee')).toBeNull();
        expect([...editor.selection.elementIds].sort()).toEqual(['a', 'b']);

        fire(svg, 'pointerdown', 900, 700, 4000);
        fire(document, 'pointerup', 901, 700, 4010);
        expect(editor.selection.elementIds).toEqual([]);
    });

    it('dragging a child whose subprocess is selected too moves it once, with its subprocess', () => {
        click('sp');
        click('inner', { shiftKey: true });
        dragBy('inner', 20, 0);
        expect(editor.findElement('sp')!.position).toEqual({ x: 120, y: 300 });
        expect(editor.findElement('inner')!.position).toEqual({ x: 170, y: 350 });
        editor.commandStack.undo();
        expect(editor.findElement('inner')!.position).toEqual({ x: 150, y: 350 });
    });

    it('a group dropped inside a subprocess joins it; undo takes it back out', () => {
        click('a');
        click('b', { shiftKey: true });
        // a's centre from (150,140) to (200,390) and b's from (350,140) to (400,390): both inside sp (100..400, 300..500).
        dragBy('a', 50, 250);
        expect(editor.findElement('a')!.parent).toBe('sp');
        expect(editor.findElement('b')!.parent).toBe('sp');
        editor.commandStack.undo();
        expect(editor.findElement('a')!.parent).toBeUndefined();
        expect(editor.findElement('b')!.parent).toBeUndefined();
    });

    it('a hand-routed flow between two moved shapes shifts with them, and undo puts its route back', () => {
        const route = [{ x: 200, y: 140 }, { x: 250, y: 140 }, { x: 250, y: 120 }, { x: 300, y: 120 }];
        editor.updateFlowWaypoints('ab', route);
        click('a');
        click('b', { shiftKey: true });
        dragBy('a', 0, -60);
        expect(editor.findFlow('ab')!.waypoints).toEqual(route.map((p) => ({ x: p.x, y: p.y - 60 })));
        editor.commandStack.undo();
        expect(editor.findFlow('ab')!.waypoints).toEqual(route);
    });

    it('a move that bends a hand-placed route it does not shift: undo puts the exact route back, redo bends it again', () => {
        // b -> c is hand-placed; moving a and b together takes its source end along and bends it to stay orthogonal.
        const route = [{ x: 400, y: 120 }, { x: 450, y: 120 }, { x: 450, y: 140 }, { x: 500, y: 140 }];
        editor.updateFlowWaypoints('bc', route);
        click('a');
        click('b', { shiftKey: true });
        dragBy('a', 0, -60);
        const bent = editor.findFlow('bc')!.waypoints;
        expect(bent, 'the move bent the route').not.toEqual(route);
        editor.commandStack.undo();
        expect(editor.findFlow('bc')!.waypoints).toEqual(route);
        editor.commandStack.redo();
        expect(editor.findFlow('bc')!.waypoints).toEqual(bent);
    });

    it('a single drag still moves one element alone', () => {
        click('a');
        dragBy('a', 0, 150);
        expect(editor.findElement('a')!.position).toEqual({ x: 100, y: 250 });
        expect(editor.findElement('b')!.position).toEqual({ x: 300, y: 100 });
    });
});
