import type { BpmnPosition } from '../types.js';

/** Two coordinates closer than this are the same line. */
const EPSILON = 0.5;

/**
 * Whether segment k (from point k to k + 1) runs along x. A segment of no length (two bends on one spot, as an
 * auto-route between aligned shapes has) takes the axis an orthogonal route gives it: across its nearest neighbour
 * segment that has a length, and the route's run direction (along x) when none has.
 */
function segmentHorizontal(route: ReadonlyArray<BpmnPosition>, k: number): boolean {
    const own = axisOf(route, k);
    if (own !== null) return own;
    for (let d = 1; d < route.length; d += 1) {
        const before = axisOf(route, k - d);
        if (before !== null) return d % 2 === 0 ? before : !before;
        const after = axisOf(route, k + d);
        if (after !== null) return d % 2 === 0 ? after : !after;
    }
    return true;
}

function axisOf(route: ReadonlyArray<BpmnPosition>, k: number): boolean | null {
    const a = route[k];
    const b = route[k + 1];
    if (a === undefined || b === undefined) return null;
    const sameY = Math.abs(a.y - b.y) < EPSILON;
    const sameX = Math.abs(a.x - b.x) < EPSILON;
    if (sameX && sameY) return null;
    return sameY;
}

/**
 * Moves one point of an orthogonal route and keeps every segment horizontal or vertical.
 *
 * The moved point's neighbours follow along the one axis their segment kept: a neighbour on a horizontal segment takes
 * the new y, one on a vertical segment the new x. A neighbour that may not move (an end pinned to its shape's edge)
 * stays, and a bend is put between them instead, so the route still leaves the end the way it did.
 */
export function movePointOrthogonally(
    route: ReadonlyArray<BpmnPosition>,
    index: number,
    to: BpmnPosition,
    pinned: (index: number) => boolean = (i) => i === 0 || i === route.length - 1,
): BpmnPosition[] {
    if (index < 0 || index >= route.length) return [...route];
    const out: BpmnPosition[] = route.map((p) => ({ x: p.x, y: p.y }));
    out[index] = { x: to.x, y: to.y };

    // The later neighbour first, so an insertion there leaves the earlier indices as they are.
    for (const j of [index + 1, index - 1]) {
        if (j < 0 || j >= route.length) continue;
        const neighbour = route[j]!;
        const alongX = segmentHorizontal(route, Math.min(j, index));
        if (!pinned(j)) {
            out[j] = alongX ? { x: neighbour.x, y: to.y } : { x: to.x, y: neighbour.y };
            continue;
        }
        const stillStraight = alongX ? Math.abs(neighbour.y - to.y) < EPSILON : Math.abs(neighbour.x - to.x) < EPSILON;
        if (stillStraight) continue;
        const bend = alongX ? { x: to.x, y: neighbour.y } : { x: neighbour.x, y: to.y };
        out.splice(j > index ? index + 1 : index, 0, bend);
    }
    return out;
}

/**
 * Moves the route's first or last point by a delta (its shape moved) and keeps the route orthogonal: the next bend
 * follows on the segment's axis, or a bend is put in when the next point is the other end.
 */
export function moveEndOrthogonally(
    route: ReadonlyArray<BpmnPosition>,
    end: 'source' | 'target',
    delta: BpmnPosition,
): BpmnPosition[] {
    if (route.length === 0) return [];
    const index = end === 'source' ? 0 : route.length - 1;
    const p = route[index]!;
    const moved = movePointOrthogonally(route, index, { x: p.x + delta.x, y: p.y + delta.y }, (i) =>
        i === 0 || i === route.length - 1 ? i !== index : false,
    );
    return simplifyRoute(moved);
}

/** Drops the points that bend nothing: repeats and the middle of three on one line. The two ends always stay. */
export function simplifyRoute(route: ReadonlyArray<BpmnPosition>): BpmnPosition[] {
    const out: BpmnPosition[] = [];
    for (const p of route) {
        const last = out[out.length - 1];
        if (last !== undefined && Math.abs(last.x - p.x) < EPSILON && Math.abs(last.y - p.y) < EPSILON) continue;
        out.push({ x: p.x, y: p.y });
    }
    for (let i = out.length - 2; i >= 1; i -= 1) {
        const a = out[i - 1]!;
        const b = out[i]!;
        const c = out[i + 1]!;
        // Only a point BETWEEN its neighbours bends nothing; one where the route turns back is a real corner.
        const between = (p: number, q: number, r: number): boolean => (q - p) * (r - q) >= 0;
        const sameX = Math.abs(a.x - b.x) < EPSILON && Math.abs(b.x - c.x) < EPSILON && between(a.y, b.y, c.y);
        const sameY = Math.abs(a.y - b.y) < EPSILON && Math.abs(b.y - c.y) < EPSILON && between(a.x, b.x, c.x);
        if (sameX || sameY) out.splice(i, 1);
    }
    return out;
}

/** A side of a shape a flow leaves or enters by. */
export type ShapeSide = 'top' | 'right' | 'bottom' | 'left';

interface Box { readonly position: BpmnPosition; readonly size: { readonly width: number; readonly height: number } }

/** The middle of that side of the shape. */
export function sideMidpoint(box: Box, side: ShapeSide): BpmnPosition {
    const { x, y } = box.position;
    const { width: w, height: h } = box.size;
    if (side === 'top') return { x: x + w / 2, y };
    if (side === 'bottom') return { x: x + w / 2, y: y + h };
    if (side === 'left') return { x, y: y + h / 2 };
    return { x: x + w, y: y + h / 2 };
}

/** The side of the shape nearest the point (a pointer over it, or a route's end on its edge), measured against the shape's size, so its centre leans right. */
export function nearestSide(box: Box, point: BpmnPosition): ShapeSide {
    const d: Array<[ShapeSide, number]> = [
        ['right', Math.abs(point.x - (box.position.x + box.size.width)) / box.size.width],
        ['left', Math.abs(point.x - box.position.x) / box.size.width],
        ['bottom', Math.abs(point.y - (box.position.y + box.size.height)) / box.size.height],
        ['top', Math.abs(point.y - box.position.y) / box.size.height],
    ];
    return d.reduce((best, next) => (next[1] < best[1] ? next : best))[0];
}

/** How far a route leaves its side straight before it turns. */
export const EXIT_STUB = 20;

/**
 * An orthogonal route that leaves the source by the given side: straight on into the target when it lies ahead on
 * that line, else one turn into the target's near side when it lies ahead, else out a short way, across, and into the
 * target's side facing back.
 */
export function routeFromSide(source: Box, side: ShapeSide, target: Box): BpmnPosition[] {
    const exit = sideMidpoint(source, side);
    const t = { left: target.position.x, top: target.position.y, right: target.position.x + target.size.width, bottom: target.position.y + target.size.height };
    const cx = (t.left + t.right) / 2;
    const cy = (t.top + t.bottom) / 2;
    if (side === 'right' || side === 'left') {
        const dir = side === 'right' ? 1 : -1;
        const near = side === 'right' ? t.left : t.right;
        const ahead = (near - exit.x) * dir > EXIT_STUB;
        if (ahead && exit.y > t.top && exit.y < t.bottom) return [exit, { x: near, y: exit.y }];
        if ((cx - exit.x) * dir > EXIT_STUB) {
            return [exit, { x: cx, y: exit.y }, { x: cx, y: cy > exit.y ? t.top : t.bottom }];
        }
        const out = exit.x + dir * EXIT_STUB;
        const back = side === 'right' ? t.right : t.left;
        return [exit, { x: out, y: exit.y }, { x: out, y: cy }, { x: back, y: cy }];
    }
    const dir = side === 'bottom' ? 1 : -1;
    const near = side === 'bottom' ? t.top : t.bottom;
    const ahead = (near - exit.y) * dir > EXIT_STUB;
    if (ahead && exit.x > t.left && exit.x < t.right) return [exit, { x: exit.x, y: near }];
    if ((cy - exit.y) * dir > EXIT_STUB) {
        return [exit, { x: exit.x, y: cy }, { x: cx > exit.x ? t.left : t.right, y: cy }];
    }
    const out = exit.y + dir * EXIT_STUB;
    const back = side === 'bottom' ? t.bottom : t.top;
    return [exit, { x: exit.x, y: out }, { x: cx, y: out }, { x: cx, y: back }];
}
