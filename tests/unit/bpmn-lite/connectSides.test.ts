import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CommandStack } from '../../../src/canvas/CommandStack.js';
import { BpmnLiteEditor } from '../../../src/bpmn-lite/BpmnLiteEditor.js';
import { ConnectHandleController } from '../../../src/bpmn-lite/ConnectHandleController.js';
import { nearestSide, routeFromSide } from '../../../src/bpmn-lite/renderers/orthogonalEdit.js';
import type { BpmnElement, BpmnPosition } from '../../../src/bpmn-lite/types.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const task = (id: string, x: number, y = 100): BpmnElement => ({
    id, type: 'task', position: { x, y }, size: { width: 100, height: 80 },
});
const orthogonal = (route: ReadonlyArray<BpmnPosition>): boolean =>
    route.every((p, i) => i === 0 || p.x === route[i - 1]!.x || p.y === route[i - 1]!.y);

describe('nearestSide', () => {
    const a = task('a', 100);
    it('answers the side the point is closest to, the centre leaning right', () => {
        expect(nearestSide(a, { x: 150, y: 140 })).toBe('right');
        expect(nearestSide(a, { x: 150, y: 175 })).toBe('bottom');
        expect(nearestSide(a, { x: 150, y: 104 })).toBe('top');
        expect(nearestSide(a, { x: 105, y: 140 })).toBe('left');
    });
});

describe('routeFromSide', () => {
    const a = task('a', 100);
    it('runs straight on into a target ahead on its line', () => {
        expect(routeFromSide(a, 'right', task('b', 400))).toEqual([{ x: 200, y: 140 }, { x: 400, y: 140 }]);
    });

    it('turns once into the near side of a target ahead and off its line', () => {
        const down = routeFromSide(a, 'right', task('b', 400, 400));
        expect(down).toEqual([{ x: 200, y: 140 }, { x: 450, y: 140 }, { x: 450, y: 400 }]);
    });

    it('leaves downward and comes back up into a target level with it', () => {
        expect(routeFromSide(a, 'bottom', task('b', 400))).toEqual([
            { x: 150, y: 180 }, { x: 150, y: 200 }, { x: 450, y: 200 }, { x: 450, y: 180 },
        ]);
    });

    it('goes out, across and back into a target behind it, every segment orthogonal', () => {
        const back = routeFromSide(task('a', 400), 'right', task('b', 100, 300));
        expect(back[0]).toEqual({ x: 500, y: 140 });
        expect(back[back.length - 1]).toEqual({ x: 200, y: 340 });
        expect(orthogonal(back)).toBe(true);
        for (const side of ['top', 'right', 'bottom', 'left'] as const) {
            for (const target of [task('b', 400), task('b', 100, 400), task('b', -300, -300), task('b', 120, -200)]) {
                expect(orthogonal(routeFromSide(a, side, target))).toBe(true);
            }
        }
    });
});

describe('the connect handle on every side', () => {
    let host: HTMLElement;
    let svg: SVGSVGElement;
    let editor: BpmnLiteEditor;
    let controller: ConnectHandleController;

    beforeEach(() => {
        host = document.createElement('div');
        document.body.appendChild(host);
        svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
        const g = document.createElementNS(SVG_NS, 'g') as SVGGElement;
        svg.appendChild(g);
        document.body.appendChild(svg);
        svg.getBoundingClientRect = (): DOMRect =>
            ({ left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
        editor = new BpmnLiteEditor({
            host, commands: new CommandStack(), svgGroup: g,
            initialModel: { processId: 'p', elements: [task('a', 100), task('b', 400, 300)], flows: [] },
        });
        controller = new ConnectHandleController({ editor });
    });

    afterEach(() => {
        controller.dispose();
        editor.dispose();
        host.remove();
        svg.remove();
    });

    const groupOf = (id: string): SVGGElement =>
        editor.canvasGroup.querySelector<SVGGElement>(`[data-element-id="${id}"]`)!;
    const pointer = (target: Element | Document, type: string, x: number, y: number): void => {
        target.dispatchEvent(new PointerEvent(type, { button: 0, clientX: x, clientY: y, bubbles: true }));
    };
    const connect = (hoverX: number, hoverY: number): void => {
        pointer(groupOf('a'), 'pointermove', hoverX, hoverY);
        pointer(controller.handleElement, 'pointerdown', hoverX, hoverY);
        pointer(groupOf('b'), 'pointerup', 450, 340);
    };

    it('sits on the side nearest the pointer, its arrow pointing out of it', () => {
        pointer(groupOf('a'), 'pointermove', 150, 176);
        expect(controller.handleElement.getAttribute('transform')).toBe('translate(150, 180) rotate(90)');
        expect(controller.handleElement.getAttribute('data-side')).toBe('bottom');
        pointer(groupOf('a'), 'pointermove', 104, 140);
        expect(controller.handleElement.getAttribute('transform')).toBe('translate(100, 140) rotate(180)');
    });

    it('from the side the automatic route uses, the flow stays automatic', () => {
        connect(196, 140);
        expect(editor.state.flows).toHaveLength(1);
        expect(editor.state.flows[0]!.waypoints).toBeUndefined();
    });

    it('from another side, the flow gets its own orthogonal route leaving by that side', () => {
        connect(150, 176);
        const route = editor.state.flows[0]!.waypoints!;
        expect(route[0]).toEqual({ x: 150, y: 180 });
        expect(route[1]!.x).toBe(150);
        expect(orthogonal(route)).toBe(true);
        editor.commandStack.undo();
        expect(editor.state.flows).toHaveLength(0);
    });
});
