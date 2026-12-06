import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CommandStack } from '../../../src/canvas/CommandStack.js';
import { BpmnLiteEditor } from '../../../src/bpmn-lite/BpmnLiteEditor.js';
import { MoveElementCommand } from '../../../src/bpmn-lite/MoveElementCommand.js';
import {
    doublesBack,
    moveEndOrthogonally,
    movePointOrthogonally,
    simplifyRoute,
} from '../../../src/bpmn-lite/renderers/orthogonalEdit.js';
import type { BpmnPosition } from '../../../src/bpmn-lite/types.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Every segment horizontal or vertical. */
const orthogonal = (route: ReadonlyArray<BpmnPosition>): boolean =>
    route.every((p, i) => i === 0 || p.x === route[i - 1]!.x || p.y === route[i - 1]!.y);

// A Z from (0, 0) right to x 100, down to y 200, right to (300, 200).
const z: BpmnPosition[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 200 }, { x: 300, y: 200 }];

describe('movePointOrthogonally', () => {
    it('a bend moved sideways takes its vertical neighbour along: the Z\'s middle leg moves', () => {
        const out = movePointOrthogonally(z, 1, { x: 150, y: 0 });
        expect(out).toEqual([{ x: 0, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 200 }, { x: 300, y: 200 }]);
    });

    it('a bend moved off its pinned end\'s line puts a bend in beside the end', () => {
        const out = movePointOrthogonally(z, 1, { x: 150, y: 40 });
        expect(out).toEqual([
            { x: 0, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 40 }, { x: 150, y: 200 }, { x: 300, y: 200 },
        ]);
        expect(orthogonal(out)).toBe(true);
    });

    it('reads a zero-length segment by its neighbours: the aligned auto-route', () => {
        const straight = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }];
        const out = movePointOrthogonally(straight, 2, { x: 70, y: 0 });
        expect(out).toEqual([{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 0 }, { x: 100, y: 0 }]);
    });

    it('never turns the route back on itself: a bend lifted off a straight line between pinned ends moves along it', () => {
        const straight = [{ x: 200, y: 140 }, { x: 300, y: 140 }, { x: 300, y: 140 }, { x: 400, y: 140 }];
        const out = movePointOrthogonally(straight, 1, { x: 280, y: 30 });
        expect(doublesBack(out)).toBe(false);
        expect(out.every((p) => p.y === 140)).toBe(true);
        expect(doublesBack([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: -30 }, { x: 50, y: 0 }])).toBe(true);
    });

    it('stays orthogonal wherever the bend goes', () => {
        for (const to of [{ x: -40, y: 300 }, { x: 500, y: -10 }, { x: 100, y: 100 }]) {
            expect(orthogonal(movePointOrthogonally(z, 2, to))).toBe(true);
        }
    });
});

describe('moveEndOrthogonally', () => {
    it('the source moved down takes the first bend with it', () => {
        expect(moveEndOrthogonally(z, 'source', { x: 0, y: 30 })).toEqual([
            { x: 0, y: 30 }, { x: 100, y: 30 }, { x: 100, y: 200 }, { x: 300, y: 200 },
        ]);
    });

    it('a two-point route gets a bend when an end moves off its line', () => {
        const out = moveEndOrthogonally([{ x: 0, y: 0 }, { x: 100, y: 0 }], 'target', { x: 0, y: 50 });
        expect(out).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }]);
    });
});

describe('simplifyRoute', () => {
    it('drops repeats and points in the middle of a straight run, keeps the ends and real turns', () => {
        expect(simplifyRoute([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }]))
            .toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }]);
        const spike = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: -30 }, { x: 50, y: 0 }, { x: 100, y: 0 }];
        expect(simplifyRoute(spike)).toEqual(spike);
    });
});

describe('a moved shape keeps its hand-routed flows', () => {
    let editor: BpmnLiteEditor;
    let svg: SVGSVGElement;

    beforeEach(() => {
        svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
        const svgGroup = document.createElementNS(SVG_NS, 'g') as SVGGElement;
        svg.appendChild(svgGroup);
        document.body.appendChild(svg);
        editor = new BpmnLiteEditor({
            host: document.createElement('div'), commands: new CommandStack(), svgGroup,
            initialModel: {
                processId: 'p',
                elements: [
                    { id: 'a', type: 'task', position: { x: 0, y: 0 }, size: { width: 100, height: 80 } },
                    { id: 'b', type: 'task', position: { x: 300, y: 200 }, size: { width: 100, height: 80 } },
                    { id: 'c', type: 'task', position: { x: 600, y: 0 }, size: { width: 100, height: 80 } },
                ],
                flows: [
                    { id: 'ab', source: 'a', target: 'b', waypoints: [{ x: 100, y: 40 }, { x: 200, y: 40 }, { x: 200, y: 240 }, { x: 300, y: 240 }] },
                    { id: 'bc', source: 'b', target: 'c' },
                ],
            },
        });
    });

    afterEach(() => {
        editor.dispose();
        svg.remove();
    });

    it('the moved source takes its end of the route along, and undo puts back the exact route', () => {
        const before = editor.findFlow('ab')!.waypoints;
        editor.commandStack.execute(new MoveElementCommand(editor, 'a', { x: 0, y: 0 }, { x: 0, y: 60 }));
        const after = editor.findFlow('ab')!.waypoints!;
        expect(after).toEqual([{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 240 }, { x: 300, y: 240 }]);
        expect(editor.findFlow('bc')!.waypoints).toBeUndefined();

        editor.commandStack.execute(new MoveElementCommand(editor, 'b', { x: 300, y: 200 }, { x: 320, y: 300 }));
        const target = editor.findFlow('ab')!.waypoints!;
        expect(target[target.length - 1]).toEqual({ x: 320, y: 340 });
        expect(orthogonal(target)).toBe(true);

        editor.commandStack.undo();
        editor.commandStack.undo();
        expect(editor.findFlow('ab')!.waypoints).toEqual(before);
    });
});
