import type { BpmnElement, BpmnPosition } from '../types.js';
import { overlaps, segmentCrosses, type LabelRect, type RouteSegment } from './flowLabelPlacement.js';
import { LABEL_CHAR_WIDTH, LABEL_LINE_HEIGHT, LABEL_PADDING } from './nodeRenderers.js';

/** The sides an event's or a gateway's label may take, in the order they are tried. */
export type ShapeLabelSide = 'below' | 'above' | 'right' | 'left';
export const SHAPE_LABEL_SIDES: ReadonlyArray<ShapeLabelSide> = ['below', 'above', 'right', 'left'];

/** Below, the first line's top sits this far under the shape (room for a flow's arrowhead into the bottom). */
export const BELOW_OFFSET = 14;

/** What a shape's label keeps clear of: every flow's route, every other shape, the labels already placed. */
export interface ShapeLabelContext {
    readonly routes: ReadonlyArray<ReadonlyArray<BpmnPosition>>;
    readonly shapes: ReadonlyArray<{ readonly id: string; readonly rect: LabelRect }>;
    readonly placed: LabelRect[];
}

/** A label's block size: its widest line and its line count. */
export interface LabelBlock {
    readonly width: number;
    readonly height: number;
}

/** The size of a drawn label: its tspans, one per line. */
export function labelBlockOf(text: SVGTextElement): LabelBlock {
    const lines = Array.from(text.querySelectorAll('tspan')).map((t) => t.textContent ?? '');
    const all = lines.length > 0 ? lines : [text.textContent ?? ''];
    const widest = Math.max(...all.map((l) => l.length));
    return { width: Math.ceil(widest * LABEL_CHAR_WIDTH), height: all.length * LABEL_LINE_HEIGHT };
}

/** Where the label's block lies on that side, in the shape's own coordinates. */
export function localLabelRect(size: { width: number; height: number }, block: LabelBlock, side: ShapeLabelSide): LabelRect {
    const { width: w, height: h } = size;
    return match(side, {
        below: { x: w / 2 - block.width / 2, y: h + BELOW_OFFSET, width: block.width, height: block.height },
        above: { x: w / 2 - block.width / 2, y: -LABEL_PADDING - block.height, width: block.width, height: block.height },
        right: { x: w + LABEL_PADDING, y: h / 2 - block.height / 2, width: block.width, height: block.height },
        left: { x: -LABEL_PADDING - block.width, y: h / 2 - block.height / 2, width: block.width, height: block.height },
    });
}

/**
 * The side a shape's label goes on: below, then above, right and left, the first whose block no flow crosses, no other
 * shape covers and no label already placed overlaps. Below, the BPMN convention, when none is clear. The block's
 * diagram box is added to the placed labels, so a later label keeps clear of it.
 */
export function chooseShapeLabelSide(
    element: BpmnElement,
    block: LabelBlock,
    context: ShapeLabelContext,
): { side: ShapeLabelSide; rect: LabelRect } {
    const segments: RouteSegment[] = [];
    for (const route of context.routes) {
        for (let i = 0; i + 1 < route.length; i += 1) segments.push({ a: route[i]!, b: route[i + 1]! });
    }
    const at = (side: ShapeLabelSide): LabelRect => {
        const r = localLabelRect(element.size, block, side);
        return { ...r, x: r.x + element.position.x, y: r.y + element.position.y };
    };
    const clear = (rect: LabelRect): boolean =>
        !segments.some((s) => segmentCrosses(s, rect))
        && !context.shapes.some((s) => s.id !== element.id && overlaps(rect, s.rect))
        && !context.placed.some((p) => overlaps(rect, p));
    const side = SHAPE_LABEL_SIDES.find((s) => clear(at(s))) ?? 'below';
    const rect = at(side);
    context.placed.push(rect);
    return { side, rect };
}

/** Moves a drawn label to that side of its shape. */
export function moveShapeLabel(text: SVGTextElement, size: { width: number; height: number }, side: ShapeLabelSide): void {
    const rect = localLabelRect(size, labelBlockOf(text), side);
    const anchor = match(side, { below: 'middle', above: 'middle', right: 'start', left: 'end' });
    const x = match(side, { below: size.width / 2, above: size.width / 2, right: rect.x, left: rect.x + rect.width });
    text.setAttribute('x', String(x));
    text.setAttribute('y', String(rect.y));
    text.setAttribute('text-anchor', anchor);
    text.setAttribute('data-label-side', side);
    for (const tspan of Array.from(text.querySelectorAll('tspan'))) tspan.setAttribute('x', String(x));
}

function match<T>(side: ShapeLabelSide, cases: Record<ShapeLabelSide, T>): T {
    return cases[side];
}
