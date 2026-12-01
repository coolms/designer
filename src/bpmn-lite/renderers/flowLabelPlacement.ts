import type { BpmnPosition } from '../types.js';

/** An axis-aligned box in diagram coordinates. */
export interface LabelRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** A straight piece of a flow's route. */
export interface RouteSegment {
    readonly a: BpmnPosition;
    readonly b: BpmnPosition;
}

/**
 * What a flow's label must keep clear of: every shape's box, every other flow's route, and the labels already placed
 * (a renderer adds each label it places, so a later one keeps clear of it too).
 */
export interface FlowLabelContext {
    readonly shapes: ReadonlyArray<LabelRect>;
    readonly otherRoutes: ReadonlyArray<ReadonlyArray<BpmnPosition>>;
    readonly placed: LabelRect[];
}

/** The label's drawn size: 11px monospace, about 6.7px a character, with a little air. */
export const LABEL_CHAR_WIDTH = 6.7;
export const LABEL_HEIGHT = 14;
/** The gap between a label and the segment it names. */
export const LABEL_GAP = 3;

/** The size a label of this text takes. */
export function labelSize(text: string): { width: number; height: number } {
    return { width: Math.ceil(text.length * LABEL_CHAR_WIDTH) + 4, height: LABEL_HEIGHT };
}

/**
 * Where a flow's label goes: beside one of its own segments, the longest first, at its middle and then at a quarter
 * and three quarters along it; above or below a horizontal segment, right or left of a vertical one. The first place
 * that crosses no shape, no other segment of its own route (near a bend), no other flow's route and no label already
 * placed wins. When none is clear, the middle of the longest segment, above or to the right of it: the label is then
 * where an author looks for it.
 */
export function placeFlowLabel(
    text: string,
    route: ReadonlyArray<BpmnPosition>,
    context: FlowLabelContext | undefined,
): LabelRect | null {
    if (route.length < 2 || text.trim().length === 0) return null;
    const { width, height } = labelSize(text);
    const segments: RouteSegment[] = [];
    for (let i = 0; i + 1 < route.length; i += 1) {
        segments.push({ a: route[i]!, b: route[i + 1]! });
    }
    const length = (s: RouteSegment): number => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    const bySize = [...segments].sort((p, q) => length(q) - length(p));

    // Each place remembers the segment it is beside: the label may touch that one, never the route's others.
    const candidates: Array<{ rect: LabelRect; beside: RouteSegment }> = [];
    for (const s of bySize) {
        const horizontal = Math.abs(s.b.x - s.a.x) >= Math.abs(s.b.y - s.a.y);
        for (const t of [0.5, 0.25, 0.75]) {
            const px = s.a.x + (s.b.x - s.a.x) * t;
            const py = s.a.y + (s.b.y - s.a.y) * t;
            if (horizontal) {
                candidates.push({ rect: { x: px - width / 2, y: py - LABEL_GAP - height, width, height }, beside: s });
                candidates.push({ rect: { x: px - width / 2, y: py + LABEL_GAP, width, height }, beside: s });
            } else {
                candidates.push({ rect: { x: px + LABEL_GAP, y: py - height / 2, width, height }, beside: s });
                candidates.push({ rect: { x: px - LABEL_GAP - width, y: py - height / 2, width, height }, beside: s });
            }
        }
    }
    const first = candidates[0]!.rect;
    if (context === undefined) return first;

    const crossing: RouteSegment[] = [];
    for (const other of context.otherRoutes) {
        for (let i = 0; i + 1 < other.length; i += 1) crossing.push({ a: other[i]!, b: other[i + 1]! });
    }
    const clear = (c: { rect: LabelRect; beside: RouteSegment }): boolean =>
        !context.shapes.some((s) => overlaps(c.rect, s))
        && !context.placed.some((p) => overlaps(c.rect, p))
        && !crossing.some((s) => segmentCrosses(s, c.rect))
        && !segments.some((s) => s !== c.beside && segmentCrosses(s, c.rect));
    const chosen = candidates.find(clear)?.rect ?? first;
    context.placed.push(chosen);
    return chosen;
}

/** Whether two boxes overlap (touching edges do not). */
export function overlaps(p: LabelRect, q: LabelRect): boolean {
    return p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
}

/** Whether a straight segment passes through a box. */
export function segmentCrosses(s: RouteSegment, r: LabelRect): boolean {
    const inside = (p: BpmnPosition): boolean => p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;
    if (inside(s.a) || inside(s.b)) return true;
    const corners: BpmnPosition[] = [
        { x: r.x, y: r.y }, { x: r.x + r.width, y: r.y },
        { x: r.x + r.width, y: r.y + r.height }, { x: r.x, y: r.y + r.height },
    ];
    for (let i = 0; i < 4; i += 1) {
        if (properlyIntersect(s.a, s.b, corners[i]!, corners[(i + 1) % 4]!)) return true;
    }
    return false;
}

function properlyIntersect(p1: BpmnPosition, p2: BpmnPosition, q1: BpmnPosition, q2: BpmnPosition): boolean {
    const cross = (o: BpmnPosition, a: BpmnPosition, b: BpmnPosition): number =>
        (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const d1 = cross(q1, q2, p1);
    const d2 = cross(q1, q2, p2);
    const d3 = cross(p1, p2, q1);
    const d4 = cross(p1, p2, q2);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
