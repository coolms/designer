/** An axis-aligned box in diagram coordinates. */
export interface AlignBox {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** A guide line: where a moving shape lines up with another, drawn across both. */
export interface AlignGuide {
    /** `x`: a vertical line at x = `at`; `y`: a horizontal line at y = `at`. */
    readonly axis: 'x' | 'y';
    readonly at: number;
    readonly from: number;
    readonly to: number;
}

export interface AlignOptions {
    /** How near (diagram units) an edge or centre must come to another's to snap to it. */
    readonly threshold: number;
    /** The grid a position snaps to when it lines up with nothing; 0 for none. */
    readonly grid: number;
}

/** The grid the designer draws and snaps to, in diagram units. */
export const GRID_SIZE = 10;
/** How near, in screen pixels, a shape must come to line up with another. */
export const ALIGN_THRESHOLD_PX = 6;

/**
 * Where a moving shape settles: on each axis, its left, centre or right (top, middle or bottom) snaps to the nearest
 * left, centre or right of another shape within the threshold, with a guide drawn across both; when nothing is that
 * near, its corner snaps to the grid. The two axes are worked out apart, so a shape can line up on one and sit on the
 * grid on the other.
 */
export function alignBox(
    moving: AlignBox,
    others: ReadonlyArray<AlignBox>,
    options: AlignOptions,
): { x: number; y: number; guides: AlignGuide[] } {
    const x = alignAxis(moving.x, moving.width, others.map((o) => [o.x, o.width] as const), options);
    const y = alignAxis(moving.y, moving.height, others.map((o) => [o.y, o.height] as const), options);
    const placed: AlignBox = { ...moving, x: x.value, y: y.value };
    const guides: AlignGuide[] = [];
    if (x.line !== null) {
        const with_ = others.filter((o) => hasLine(o.x, o.width, x.line!));
        guides.push({
            axis: 'x', at: x.line,
            from: Math.min(placed.y, ...with_.map((o) => o.y)),
            to: Math.max(placed.y + placed.height, ...with_.map((o) => o.y + o.height)),
        });
    }
    if (y.line !== null) {
        const with_ = others.filter((o) => hasLine(o.y, o.height, y.line!));
        guides.push({
            axis: 'y', at: y.line,
            from: Math.min(placed.x, ...with_.map((o) => o.x)),
            to: Math.max(placed.x + placed.width, ...with_.map((o) => o.x + o.width)),
        });
    }
    return { x: x.value, y: y.value, guides };
}

/** Snaps a position to the grid; unchanged with no grid. */
export function snapToGrid(value: number, grid: number): number {
    return grid > 0 ? Math.round(value / grid) * grid : value;
}

function alignAxis(
    start: number,
    length: number,
    others: ReadonlyArray<readonly [number, number]>,
    options: AlignOptions,
): { value: number; line: number | null } {
    let best: { value: number; line: number; distance: number } | null = null;
    for (const offset of [0, length / 2, length]) {
        const mine = start + offset;
        for (const [oStart, oLength] of others) {
            for (const line of [oStart, oStart + oLength / 2, oStart + oLength]) {
                const distance = Math.abs(mine - line);
                if (distance <= options.threshold && (best === null || distance < best.distance)) {
                    best = { value: line - offset, line, distance };
                }
            }
        }
    }
    if (best !== null) return { value: best.value, line: best.line };
    return { value: snapToGrid(start, options.grid), line: null };
}

function hasLine(start: number, length: number, line: number): boolean {
    return [start, start + length / 2, start + length].some((l) => Math.abs(l - line) < 0.5);
}
