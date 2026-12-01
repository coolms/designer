import { describe, expect, it } from 'vitest';
import {
    type FlowLabelContext,
    labelSize,
    overlaps,
    placeFlowLabel,
    segmentCrosses,
} from '../../../src/bpmn-lite/renderers/flowLabelPlacement.js';

/** The rectangle a label of this text takes, as placed. */
const rectOf = (text: string, at: { x: number; y: number }) => ({ ...at, ...labelSize(text) });

describe('placeFlowLabel', () => {
    // A flow going right from (100, 100) to (400, 100), its label "Verified".
    const route = [{ x: 100, y: 100 }, { x: 400, y: 100 }];

    it('without a context, sits above the middle of the longest segment', () => {
        const box = placeFlowLabel('Verified', route, undefined)!;
        expect(box.x + box.width / 2).toBeCloseTo(250, 5);
        expect(box.y + box.height).toBeLessThanOrEqual(100);
    });

    it('draws nothing for a blank name or a route with no length to it', () => {
        expect(placeFlowLabel('   ', route, undefined)).toBeNull();
        expect(placeFlowLabel('Yes', [{ x: 0, y: 0 }], undefined)).toBeNull();
    });

    it('moves off a flow that crosses its first place: the loop back through "Verified?"', () => {
        // Another flow runs straight up through x = 250, crossing the place above the middle.
        const context: FlowLabelContext = { shapes: [], otherRoutes: [[{ x: 250, y: 300 }, { x: 250, y: 0 }]], placed: [] };
        const box = placeFlowLabel('Verified', route, context)!;
        expect(segmentCrosses({ a: { x: 250, y: 300 }, b: { x: 250, y: 0 } }, box)).toBe(false);
        expect(context.placed).toEqual([box]);
    });

    it('moves off a shape over its first place', () => {
        const shape = { x: 200, y: 60, width: 100, height: 40 };
        const context: FlowLabelContext = { shapes: [shape], otherRoutes: [], placed: [] };
        const box = placeFlowLabel('Verified', route, context)!;
        expect(overlaps(box, shape)).toBe(false);
    });

    it('keeps clear of a label already placed', () => {
        const other = rectOf('Verified', { x: 250 - labelSize('Verified').width / 2, y: 100 - 3 - 14 });
        const context: FlowLabelContext = { shapes: [], otherRoutes: [], placed: [other] };
        const box = placeFlowLabel('Verified', route, context)!;
        expect(overlaps(box, other)).toBe(false);
    });

    it('keeps clear of its own route\'s other segments near a bend', () => {
        // Right 60, then straight up past where a label above the first segment's middle would sit.
        const bent = [{ x: 100, y: 100 }, { x: 160, y: 100 }, { x: 160, y: 0 }];
        const context: FlowLabelContext = { shapes: [], otherRoutes: [], placed: [] };
        const box = placeFlowLabel('Verified', bent, context)!;
        expect(segmentCrosses({ a: { x: 160, y: 100 }, b: { x: 160, y: 0 } }, box)).toBe(false);
        expect(segmentCrosses({ a: { x: 100, y: 100 }, b: { x: 160, y: 100 } }, box)).toBe(false);
    });

    it('beside a vertical segment, to its side', () => {
        const box = placeFlowLabel('Yes', [{ x: 100, y: 100 }, { x: 100, y: 400 }], undefined)!;
        expect(box.x).toBeGreaterThan(100);
    });

    it('when nothing is clear, keeps the first place rather than none', () => {
        const everywhere = { x: -1000, y: -1000, width: 3000, height: 3000 };
        const box = placeFlowLabel('Verified', route, { shapes: [everywhere], otherRoutes: [], placed: [] })!;
        expect(box).toEqual(placeFlowLabel('Verified', route, undefined));
    });
});
