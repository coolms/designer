import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CommandStack } from '../../../src/canvas/CommandStack.js';
import { BpmnLiteEditor } from '../../../src/bpmn-lite/BpmnLiteEditor.js';
import { MoveElementController } from '../../../src/bpmn-lite/MoveElementController.js';
import { alignBox, snapToGrid } from '../../../src/bpmn-lite/alignment.js';
import type { BpmnElement } from '../../../src/bpmn-lite/types.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const opts = { threshold: 6, grid: 10 };

describe('alignBox', () => {
    const other = { x: 300, y: 100, width: 100, height: 80 };

    it('snaps to the grid when nothing is near', () => {
        expect(alignBox({ x: 13, y: 527, width: 100, height: 80 }, [other], opts)).toEqual({ x: 10, y: 530, guides: [] });
    });

    it('lines a centre up with a centre and draws the guide across both', () => {
        // Its centre x 353 is 3 from the other's 350; its edges are far from the other's.
        const r = alignBox({ x: 323, y: 400, width: 60, height: 80 }, [other], opts);
        expect(r.x).toBe(320);
        expect(r.y).toBe(400);
        expect(r.guides).toEqual([{ axis: 'x', at: 350, from: 100, to: 480 }]);
    });

    it('lines a top up with a top on one axis and sits on the grid on the other', () => {
        const r = alignBox({ x: 47, y: 97, width: 36, height: 36 }, [other], opts);
        expect(r).toMatchObject({ x: 50, y: 100 });
        expect(r.guides).toEqual([{ axis: 'y', at: 100, from: 50, to: 400 }]);
    });

    it('takes the nearest line when several are in reach', () => {
        const a = { x: 0, y: 0, width: 50, height: 50 };
        const b = { x: 104, y: 0, width: 50, height: 50 };
        // Its left at 101: 3 from b's left at 104... and 1 from nothing else; b wins.
        expect(alignBox({ x: 101, y: 200, width: 50, height: 50 }, [a, b], opts).x).toBe(104);
    });

    it('snapToGrid with no grid leaves the value', () => {
        expect(snapToGrid(13, 0)).toBe(13);
        expect(snapToGrid(15, 10)).toBe(20);
    });
});

describe('the grid and the guides on the canvas', () => {
    let svg: SVGSVGElement;
    let svgGroup: SVGGElement;
    let host: HTMLDivElement;
    let editor: BpmnLiteEditor;
    let controller: MoveElementController;
    const task = (id: string, x: number, y: number): BpmnElement => ({
        id, type: 'task', position: { x, y }, size: { width: 100, height: 80 },
    });

    beforeEach(() => {
        host = document.createElement('div');
        svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
        svgGroup = document.createElementNS(SVG_NS, 'g') as SVGGElement;
        svg.appendChild(svgGroup);
        document.body.appendChild(svg);
        document.body.appendChild(host);
        editor = new BpmnLiteEditor({
            host, commands: new CommandStack(), svgGroup,
            initialModel: { processId: 'p', elements: [task('a', 100, 100), task('b', 400, 300)], flows: [] },
        });
        controller = new MoveElementController({ editor });
    });

    afterEach(() => {
        controller.dispose();
        editor.dispose();
        svg.remove();
        host.remove();
    });

    const g = (id: string): SVGGElement => svgGroup.querySelector<SVGGElement>(`[data-element-id="${id}"]`)!;
    const fire = (target: Element | Document, type: string, x: number, y: number, t: number, altKey = false): void => {
        const ev = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: x, clientY: y, altKey });
        Object.defineProperty(ev, 'timeStamp', { value: t, configurable: true });
        target.dispatchEvent(ev);
    };
    /** Drags "b" by (dx, dy) world units past the arming gate (zoom 1), without letting go. */
    const dragB = (dx: number, dy: number, altKey = false): void => {
        fire(g('b'), 'pointerdown', 410, 310, 1000);
        fire(document, 'pointermove', 418, 315, 1150);
        fire(document, 'pointermove', 418 + dx, 315 + dy, 1200, altKey);
    };

    it('draws a dotted grid behind the diagram, and none when asked not to', () => {
        const grid = svgGroup.querySelector('.coolms-designer__bpmn-grid')!;
        expect(grid).not.toBeNull();
        expect(svgGroup.firstElementChild).toBe(grid);
        expect(grid.querySelector('pattern')!.getAttribute('width')).toBe('50');
        editor.dispose();
        expect(svgGroup.querySelector('.coolms-designer__bpmn-grid')).toBeNull();
        const bare = new BpmnLiteEditor({ host, commands: new CommandStack(), svgGroup, grid: false });
        expect(svgGroup.querySelector('.coolms-designer__bpmn-grid')).toBeNull();
        bare.dispose();
    });

    it('a dragged shape lines up with a neighbour, a guide drawn while it does, gone on drop', () => {
        // b's left from 400 to 103: 3 from a's left at 100.
        dragB(-297, 33);
        const guide = svgGroup.querySelector('.coolms-designer__bpmn-guide[data-axis="x"]')!;
        expect(guide).not.toBeNull();
        expect(guide.getAttribute('x1')).toBe('100');
        fire(document, 'pointerup', 0, 0, 1300);
        expect(svgGroup.querySelector('.coolms-designer__bpmn-guides')).toBeNull();
        expect(editor.findElement('b')!.position).toEqual({ x: 100, y: 330 });
    });

    it('lands on the grid when it lines up with nothing; Alt places it freely', () => {
        dragB(57, 13);
        fire(document, 'pointerup', 0, 0, 1300);
        expect(editor.findElement('b')!.position).toEqual({ x: 460, y: 310 });

        dragB(7, 3, true);
        expect(svgGroup.querySelector('.coolms-designer__bpmn-guide')).toBeNull();
        fire(document, 'pointerup', 0, 0, 1300);
        expect(editor.findElement('b')!.position).toEqual({ x: 467, y: 313 });
    });

    it('opening a diagram moves no shape and marks nothing changed, off-grid shapes included; a click moves none', () => {
        const offGrid: BpmnElement[] = [task('x', 103, 207), task('y', 418, 333)];
        const commands = new CommandStack();
        let changes = 0;
        commands.onChange(() => (changes += 1));
        const opened = new BpmnLiteEditor({
            host, commands, svgGroup: document.createElementNS(SVG_NS, 'g') as SVGGElement,
            initialModel: { processId: 'q', elements: offGrid, flows: [] },
        });
        expect(opened.state.elements.map((e) => e.position)).toEqual([{ x: 103, y: 207 }, { x: 418, y: 333 }]);
        opened.load({ processId: 'q', elements: offGrid, flows: [] });
        expect(opened.state.elements.map((e) => e.position)).toEqual([{ x: 103, y: 207 }, { x: 418, y: 333 }]);
        expect(commands.canUndo).toBe(false);
        expect(changes).toBe(0);
        opened.dispose();

        // On the canvas under test: a press and release with no drag leaves "b" where it was.
        editor.load({ processId: 'p', elements: [task('a', 100, 100), task('b', 403, 297)], flows: [] });
        fire(g('b'), 'pointerdown', 410, 310, 1000);
        fire(document, 'pointerup', 410, 310, 1050);
        expect(editor.findElement('b')!.position).toEqual({ x: 403, y: 297 });
        expect(editor.commandStack.canUndo).toBe(false);
    });

    it('a palette drop lands on the grid', () => {
        svg.getBoundingClientRect = (): DOMRect =>
            ({ left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
        const dropped = editor.dropElementAt(613, 247, 'task', undefined, 'userTask')!;
        expect(dropped.position.x % 10).toBe(0);
        expect(dropped.position.y % 10).toBe(0);
    });
});
