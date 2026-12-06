import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CommandStack } from '../../../src/canvas/CommandStack.js';
import { BpmnLiteEditor } from '../../../src/bpmn-lite/BpmnLiteEditor.js';
import { BpmnLiteSelectionController } from '../../../src/bpmn-lite/BpmnLiteSelectionController.js';
import { MoveElementController } from '../../../src/bpmn-lite/MoveElementController.js';
import type { BpmnElement, BpmnLiteModel } from '../../../src/bpmn-lite/types.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const task = (id: string, x: number, y: number): BpmnElement => ({
    id, type: 'task', position: { x, y }, size: { width: 100, height: 80 },
});

/** a -> b -> c in a row, d below; b -> d is hand-routed. */
const model: BpmnLiteModel = {
    processId: 'live',
    elements: [task('a', 100, 100), task('b', 300, 100), task('c', 500, 100), task('d', 300, 300)],
    flows: [
        { id: 'ab', source: 'a', target: 'b', label: 'Yes' },
        { id: 'bc', source: 'b', target: 'c', label: 'Verified' },
        { id: 'bd', source: 'b', target: 'd', waypoints: [{ x: 350, y: 180 }, { x: 350, y: 240 }, { x: 350, y: 300 }] },
    ],
};

describe('connections follow a dragged shape live, as the drop will draw them', () => {
    let svg: SVGSVGElement;
    let host: HTMLDivElement;
    let editor: BpmnLiteEditor;
    let commands: CommandStack;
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
        commands = new CommandStack();
        editor = new BpmnLiteEditor({ host, commands, svgGroup: g, initialModel: model });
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
    const path = (flowId: string): string | null =>
        editor.canvasGroup.querySelector(`[data-flow-id="${flowId}"] .coolms-designer__bpmn-flow-path`)?.getAttribute('d') ?? null;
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
    /** Starts a drag of `id` and moves it by (dx, dy), still held. Returns the pointer's place, for the release. */
    const holdAt = (id: string, dx: number, dy: number): { x: number; y: number } => {
        const el = editor.findElement(id)!;
        const x = el.position.x + 10;
        const y = el.position.y + 10;
        fire(g(id), 'pointerdown', x, y, 2000);
        fire(document, 'pointermove', x + 8, y + 5, 2150);
        fire(document, 'pointermove', x + 8 + dx, y + 5 + dy, 2200);
        return { x: x + 8 + dx, y: y + 5 + dy };
    };

    /** The live view paints on the next frame; the tests read it after that frame. */
    const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

    it('redraws the flows of a dragged shape while it moves, with no change to the model', async () => {
        const before = { ab: path('ab'), bc: path('bc'), unrelated: path('bd') };
        let changes = 0;
        editor.onChange(() => { changes += 1; });
        holdAt('a', 0, 60);
        await frame();
        expect(path('ab'), 'a flow of the dragged shape').not.toBe(before.ab);
        expect(path('bc'), 'a flow that does not touch it').toBe(before.bc);
        expect(editor.findElement('a')!.position).toEqual({ x: 100, y: 100 });
        expect(changes).toBe(0);
        expect(commands.canUndo).toBe(false);
    });

    it('draws mid-drag exactly what the drop draws', async () => {
        const at = holdAt('a', 0, 60);
        await frame();
        const live = path('ab');
        fire(document, 'pointerup', at.x, at.y, 2300);
        expect(editor.findElement('a')!.position).toEqual({ x: 100, y: 160 });
        expect(path('ab')).toBe(live);
    });

    it('draws every route and label mid-drag where the drop draws them, so letting go moves nothing', async () => {
        const layer = (): string => editor.canvasGroup.querySelector('.coolms-designer__bpmn-lite-flows')!.innerHTML;
        // An offset where a label placed without the other routes lands elsewhere than the drop's.
        const at = holdAt('b', -120, 80);
        await frame();
        const live = layer();
        expect(live).toContain('Verified');
        fire(document, 'pointerup', at.x, at.y, 2300);
        expect(layer()).toBe(live);
    });

    it('puts the flows back when the drag is cancelled', async () => {
        const before = path('ab');
        const at = holdAt('a', 0, 60);
        await frame();
        fire(document, 'pointercancel', at.x, at.y, 2300);
        expect(path('ab')).toBe(before);
        expect(editor.findElement('a')!.position).toEqual({ x: 100, y: 100 });
    });

    it('in a group drag, shifts a hand-routed flow whose two ends move, as the drop does', async () => {
        click('b');
        click('d', { shiftKey: true });
        const at = holdAt('b', 40, 0);
        await frame();
        const live = { bd: path('bd'), ab: path('ab') };
        expect(live.bd).not.toBe(null);
        fire(document, 'pointerup', at.x, at.y, 2300);
        expect(editor.findFlow('bd')!.waypoints).toEqual([{ x: 390, y: 180 }, { x: 390, y: 240 }, { x: 390, y: 300 }]);
        expect(path('bd')).toBe(live.bd);
        expect(path('ab'), 'a flow with one end moving').toBe(live.ab);
    });

    it('paints the live view at most once a frame, with the latest positions', async () => {
        const paint = vi.spyOn(editor, 'previewFlows');
        const el = editor.findElement('a')!;
        const x = el.position.x + 10;
        const y = el.position.y + 10;
        fire(g('a'), 'pointerdown', x, y, 2000);
        fire(document, 'pointermove', x + 8, y + 5, 2150);
        for (let i = 1; i <= 5; i += 1) fire(document, 'pointermove', x + 8, y + 5 + 10 * i, 2150 + i);
        await frame();
        expect(paint).toHaveBeenCalledTimes(1);
        expect(paint.mock.calls[0]![0].get('a')).toEqual({ x: 100, y: 150 });
        fire(document, 'pointerup', x + 8, y + 55, 2300);
        paint.mockRestore();
    });
});
