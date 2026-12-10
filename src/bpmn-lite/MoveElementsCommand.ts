import type { Command } from '../canvas/CommandStack.js';
import type { BpmnLiteEditor } from './BpmnLiteEditor.js';
import type { BpmnPosition } from './types.js';

/** One element's part in a group move. */
export interface ElementMove {
    readonly id: string;
    readonly from: BpmnPosition;
    readonly to: BpmnPosition;
    /** The scope change its drop makes (a subprocess id, null for the root), when it left its scope. */
    readonly scope?: { readonly from: string | null; readonly to: string | null };
}

/**
 * Moves several selected elements together, one undo step. Each moves through
 * {@link BpmnLiteEditor.updateElementPosition}, so its boundary events and, for a subprocess, its contents come along,
 * and the automatic connections are routed again on paint. The moves name only elements that ride no other moved
 * element, so nothing moves twice. A hand-routed flow whose two ends both moved (`moved` lists every element that
 * moved, the riders included) shifts whole by the same delta. Undo puts everything back in the reverse order.
 */
export class MoveElementsCommand implements Command {
    readonly label: string;
    private shifted: Array<{ id: string; route: ReadonlyArray<BpmnPosition> }> = [];
    private routesBefore: ReadonlyMap<string, ReadonlyArray<BpmnPosition> | undefined> | null = null;

    constructor(
        private readonly editor: BpmnLiteEditor,
        private readonly moves: ReadonlyArray<ElementMove>,
        private readonly moved: ReadonlySet<string> = new Set(moves.map((m) => m.id)),
    ) {
        this.label = editor.t('designer.command.moveElements', { count: String(moves.length) });
    }

    apply(): void {
        // Every hand-placed route as it was: a move can put a bend into a route it does not shift, and undo puts the
        // exact route back.
        this.routesBefore = this.editor.manualRoutes();
        const first = this.moves[0];
        const delta = first === undefined ? { x: 0, y: 0 } : { x: first.to.x - first.from.x, y: first.to.y - first.from.y };
        this.shifted = this.editor.state.flows
            .filter((f) => f.waypoints !== undefined && this.moved.has(f.source) && this.moved.has(f.target))
            .map((f) => ({ id: f.id, route: [...f.waypoints!] }));
        for (const m of this.moves) this.editor.updateElementPosition(m.id, m.to);
        for (const m of this.moves) if (m.scope !== undefined) this.editor.updateElementScope(m.id, m.scope.to);
        for (const s of this.shifted) {
            this.editor.updateFlowWaypoints(s.id, s.route.map((p) => ({ x: p.x + delta.x, y: p.y + delta.y })));
        }
    }

    revert(): void {
        for (const m of [...this.moves].reverse()) if (m.scope !== undefined) this.editor.updateElementScope(m.id, m.scope.from);
        for (const m of [...this.moves].reverse()) this.editor.updateElementPosition(m.id, m.from);
        // The routes last: putting an element back can bend a route again, so the saved routes go back after it.
        if (this.routesBefore !== null) this.editor.restoreManualRoutes(this.routesBefore);
        else for (const s of this.shifted) this.editor.updateFlowWaypoints(s.id, s.route);
    }

    /** Test affordance -- the moves this command makes. */
    get targets(): ReadonlyArray<ElementMove> {
        return this.moves;
    }
}
