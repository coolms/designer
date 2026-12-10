import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CommandStack } from '../../../src/canvas/CommandStack.js';
import { BpmnLiteEditor, SVG_NS } from '../../../src/bpmn-lite/index.js';
import type { BpmnElement, BpmnLiteModel, BpmnPosition } from '../../../src/bpmn-lite/index.js';
import { overlaps, segmentCrosses } from '../../../src/bpmn-lite/renderers/flowLabelPlacement.js';
import {
    chooseShapeLabelSide,
    type LabelBlock,
    type ShapeLabelContext,
} from '../../../src/bpmn-lite/renderers/shapeLabelPlacement.js';

/** A 50 x 50 gateway at (100, 100): its centre is (125, 125). */
const gateway: BpmnElement = {
    id: 'g', type: 'exclusiveGateway', position: { x: 100, y: 100 }, size: { width: 50, height: 50 }, label: 'Approved?',
};
const block: LabelBlock = { width: 60, height: 14 };

const down: BpmnPosition[] = [{ x: 125, y: 150 }, { x: 125, y: 300 }];
const up: BpmnPosition[] = [{ x: 125, y: 100 }, { x: 125, y: 0 }];
const right: BpmnPosition[] = [{ x: 150, y: 125 }, { x: 400, y: 125 }];
const left: BpmnPosition[] = [{ x: 100, y: 125 }, { x: 0, y: 125 }];

const context = (...routes: BpmnPosition[][]): ShapeLabelContext => ({ routes, shapes: [], placed: [] });

describe('chooseShapeLabelSide', () => {
    it('is below its shape when nothing is in the way', () => {
        expect(chooseShapeLabelSide(gateway, block, context(right, left)).side).toBe('below');
    });

    it('goes above when a flow leaves through the bottom: the gateway label clear of its line', () => {
        const c = context(down, right);
        const { side, rect } = chooseShapeLabelSide(gateway, block, c);
        expect(side).toBe('above');
        expect([down, right].some((r) => segmentCrosses({ a: r[0]!, b: r[1]! }, rect))).toBe(false);
        expect(c.placed).toEqual([rect]);
    });

    it('goes right when flows leave through the bottom and the top, left when the right is taken too', () => {
        expect(chooseShapeLabelSide(gateway, block, context(down, up)).side).toBe('right');
        expect(chooseShapeLabelSide(gateway, block, context(down, up, right)).side).toBe('left');
    });

    it('stays below when every side is crossed', () => {
        expect(chooseShapeLabelSide(gateway, block, context(down, up, right, left)).side).toBe('below');
    });

    it('keeps clear of another shape and of a label already placed', () => {
        const under = { id: 't', rect: { x: 80, y: 160, width: 100, height: 60 } };
        expect(chooseShapeLabelSide(gateway, block, { routes: [], shapes: [under], placed: [] }).side).toBe('above');
        const taken = { x: 60, y: 60, width: 130, height: 40 };
        const c: ShapeLabelContext = { routes: [down], shapes: [], placed: [taken] };
        const { side, rect } = chooseShapeLabelSide(gateway, block, c);
        expect(side).toBe('right');
        expect(overlaps(rect, taken)).toBe(false);
    });

    it('ignores its own shape', () => {
        const self = { id: 'g', rect: { x: 100, y: 100, width: 50, height: 50 } };
        expect(chooseShapeLabelSide(gateway, block, { routes: [], shapes: [self], placed: [] }).side).toBe('below');
    });
});

describe('BpmnLiteEditor places shape labels', () => {
    let host: HTMLElement;
    let svgGroup: SVGGElement;

    beforeEach(() => {
        host = document.createElement('div');
        document.body.appendChild(host);
        const svg = document.createElementNS(SVG_NS, 'svg');
        svgGroup = document.createElementNS(SVG_NS, 'g') as SVGGElement;
        svg.appendChild(svgGroup);
        document.body.appendChild(svg);
    });

    afterEach(() => {
        host.remove();
        svgGroup.ownerSVGElement?.remove();
    });

    const model = (flows: BpmnLiteModel['flows']): BpmnLiteModel => ({
        processId: 'process.labels',
        elements: [
            gateway,
            { id: 't', type: 'task', position: { x: 75, y: 300 }, size: { width: 100, height: 80 }, label: 'Ship' },
        ],
        flows,
    });
    const labelOf = (id: string): SVGTextElement =>
        svgGroup.querySelector<SVGTextElement>(`[data-element-id="${id}"] > text.coolms-designer__bpmn-label`)!;

    it('draws the gateway label above when its flow leaves downward, and keeps a task label inside', () => {
        const editor = new BpmnLiteEditor({
            host, commands: new CommandStack(), svgGroup,
            initialModel: model([{ id: 'f', source: 'g', target: 't', waypoints: down }]),
        });
        const text = labelOf('g');
        expect(text.getAttribute('data-label-side')).toBe('above');
        expect(Number(text.getAttribute('y'))).toBeLessThan(0);
        expect(text.getAttribute('text-anchor')).toBe('middle');
        expect(labelOf('t').getAttribute('data-label-side')).toBeNull();
        editor.dispose();
    });

    it('inside a subprocess, the subprocess around it is no obstacle: the label still leaves a crossing flow', () => {
        const inner: BpmnElement = { ...gateway, parent: 'sp' };
        const editor = new BpmnLiteEditor({
            host, commands: new CommandStack(), svgGroup,
            initialModel: {
                processId: 'process.labels',
                elements: [
                    { id: 'sp', type: 'subProcess', position: { x: 0, y: 0 }, size: { width: 400, height: 500 } },
                    inner,
                    { id: 't', type: 'task', position: { x: 75, y: 300 }, size: { width: 100, height: 80 }, label: 'Ship', parent: 'sp' },
                ],
                flows: [{ id: 'f', source: 'g', target: 't', waypoints: down }],
            },
        });
        expect(labelOf('g').getAttribute('data-label-side')).toBe('above');
        editor.dispose();
    });

    it('keeps the label below when no flow crosses it', () => {
        const editor = new BpmnLiteEditor({
            host, commands: new CommandStack(), svgGroup,
            initialModel: model([{ id: 'f', source: 'g', target: 't', waypoints: [{ x: 150, y: 125 }, { x: 200, y: 125 }, { x: 200, y: 340 }] }]),
        });
        const text = labelOf('g');
        expect(text.getAttribute('data-label-side')).toBe('below');
        expect(Number(text.getAttribute('y'))).toBe(64);
        editor.dispose();
    });

    it('moves every line of a wrapped label to the side it takes', () => {
        const long: BpmnElement = { ...gateway, label: 'Is the order approved by finance and legal?' };
        const editor = new BpmnLiteEditor({
            host, commands: new CommandStack(), svgGroup,
            initialModel: { ...model([{ id: 'f', source: 'g', target: 't', waypoints: down }]), elements: [long, model([]).elements[1]!] },
        });
        const text = labelOf('g');
        const xs = Array.from(text.querySelectorAll('tspan')).map((t) => t.getAttribute('x'));
        expect(xs.length).toBeGreaterThan(1);
        expect(new Set(xs)).toEqual(new Set([text.getAttribute('x')]));
        editor.dispose();
    });
});
