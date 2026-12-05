import type { Command } from '../canvas/CommandStack.js';
import type { BpmnLiteEditor } from './BpmnLiteEditor.js';
import type { BpmnPosition } from './types.js';

/** One element's part in a group move. */
export interface ElementMove {
    readonly id: string;
    readonly from: BpmnPosition;
    readonly to: BpmnPosition;
}

/**
 * Moves several selected elements together, one undo step. Each moves through
 * {@link BpmnLiteEditor.updateElementPosition}, so its boundary events and, for a subprocess, its contents come along,
 * and the connections are routed again on paint. The moves name only elements that ride no other moved element, so
 * nothing moves twice. Undo moves them back in the reverse order.
 */
export class MoveElementsCommand implements Command {
    readonly label: string;

    constructor(
        private readonly editor: BpmnLiteEditor,
        private readonly moves: ReadonlyArray<ElementMove>,
    ) {
        this.label = editor.t('designer.command.moveElements', { count: String(moves.length) });
    }

    apply(): void {
        for (const m of this.moves) this.editor.updateElementPosition(m.id, m.to);
    }

    revert(): void {
        for (const m of [...this.moves].reverse()) this.editor.updateElementPosition(m.id, m.from);
    }

    /** Test affordance -- the moves this command makes. */
    get targets(): ReadonlyArray<ElementMove> {
        return this.moves;
    }
}
