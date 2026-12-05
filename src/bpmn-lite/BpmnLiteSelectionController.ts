import type { BpmnLiteEditor } from './BpmnLiteEditor.js';
import { SVG_NS } from './renderers/svg.js';

/**
 * Options for constructing a {@link BpmnLiteSelectionController}.
 */
export interface BpmnLiteSelectionControllerOptions {
    readonly editor: BpmnLiteEditor;
    /**
     * When it returns true, a drag on empty canvas draws no marquee (the hand tool or connect mode owns the canvas).
     * Absent = always free.
     */
    readonly isMarqueeSuppressed?: () => boolean;
}

/**
 * selection controller -- wires canvas pointer events into
 * the editor's selection state. Constructed once per editor; lives
 * for the editor's lifetime.
 *
 * **Behaviour**:
 *  - Pointerdown on the canvas SVG walks the event target chain.
 *    Finds the closest `[data-flow-id]` OR `[data-element-id]`
 *    ancestor + calls `editor.selection.select({kind, id})`.
 *    **Flow takes precedence** when both are matched (the flow
 *    `<g>` is a child of the flows group, NOT a child of any
 *    element `<g>`, so a single closest-walk reaches whichever sits
 *    above the cursor first).
 *  - Pointerdown on empty canvas (no data attribute matched) clears
 *    the selection.
 *  - Coexistence with {@link ConnectMode}: the controller
 *    skips its own work when an event was handled at the SVG-root
 *    level by ConnectMode (left-button pointerdowns on elements
 *    are already consumed by ConnectMode + start a connection
 *    drag). The seam is at the `editor.selection` -- ConnectMode
 *    doesn't touch it, so a selection click on a different element
 *    while connect mode is OFF is the regular path. When connect
 *    mode is ON, the controller still selects on element clicks
 *    (so the user sees the element light up + the property panel
 *    opens), AND ConnectMode starts its drag in parallel -- the
 *    user gets both affordances at once, no conflict.
 *  - Coexistence with {@link WaypointDragController}: the
 *    waypoint handles call `ev.stopPropagation()` on pointerdown
 *    so the canvas-level listener never sees the down -- a click
 *    on a handle does NOT change selection.
 *
 * **Multi-select**: Shift, Ctrl or Cmd click adds an element to the selection or takes it out; a plain press on an
 * element already selected keeps the selection, so the drag that follows moves them all. A drag on empty canvas
 * draws a marquee and selects every element wholly inside it (with Shift, Ctrl or Cmd, adds them).
 *
 * **What this controller does NOT do** (deferred):
 *  - Keyboard navigation (arrow keys between selected elements).
 *  - Right-click context menu surfacing.
 *
 * **Dispose contract**: detaches the pointer listener. Safe to call
 * multiple times.
 */
export class BpmnLiteSelectionController {
    private readonly editor: BpmnLiteEditor;
    private readonly options: BpmnLiteSelectionControllerOptions;
    /** Ends a marquee in flight without selecting (dispose). */
    private endMarquee: (() => void) | null = null;
    private hostSvg: SVGSVGElement | null = null;
    private onDown: ((ev: PointerEvent) => void) | null = null;
    private disposed = false;

    constructor(options: BpmnLiteSelectionControllerOptions) {
        this.editor = options.editor;
        this.options = options;
        const svg = this.editor.canvasGroup.ownerSVGElement;
        if (svg === null) return;
        this.hostSvg = svg;
        this.onDown = (ev: PointerEvent): void => this.handlePointerDown(ev);
        svg.addEventListener('pointerdown', this.onDown);
    }

    /**
     * Detach + tear down. Idempotent.
     */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.endMarquee?.();
        if (this.hostSvg !== null && this.onDown !== null) {
            this.hostSvg.removeEventListener('pointerdown', this.onDown);
        }
        this.hostSvg = null;
        this.onDown = null;
    }

    private handlePointerDown(ev: PointerEvent): void {
        // Left button only -- right-click context menus + middle-click
        // pan should not change selection.
        if (ev.button !== 0) return;
        if (!(ev.target instanceof Element)) return;
        const flowG = ev.target.closest('[data-flow-id]');
        if (flowG !== null) {
            const id = flowG.getAttribute('data-flow-id');
            if (id !== null) {
                this.editor.selection.select({ kind: 'flow', id });
                return;
            }
        }
        const adding = ev.shiftKey || ev.ctrlKey || ev.metaKey;
        const elementG = ev.target.closest('[data-element-id]');
        if (elementG !== null) {
            const id = elementG.getAttribute('data-element-id');
            if (id !== null) {
                const selection = this.editor.selection;
                if (adding) selection.toggleElement(id);
                // A press on one of several selected elements keeps them all: the drag that follows moves them.
                else if (!(selection.hasElement(id) && selection.elementIds.length > 1)) selection.select({ kind: 'element', id });
                return;
            }
        }
        // Empty canvas: a press clears the selection (unless adding), as it always did; dragged on, it draws a
        // marquee that selects what it covers on release.
        if (!adding) this.editor.selection.clear();
        if (this.options.isMarqueeSuppressed?.() === true) return;
        this.startMarquee(ev, adding);
    }

    /** How far, in screen pixels, a press on empty canvas must travel before it draws a marquee. */
    static readonly MARQUEE_THRESHOLD_PX = 4;

    private startMarquee(down: PointerEvent, adding: boolean): void {
        const start = this.editor.clientToWorld(down.clientX, down.clientY);
        if (start === null) {
            // No canvas to measure on: the press already cleared, as a click does.
            return;
        }
        const before = [...this.editor.selection.elementIds];
        let rect: SVGRectElement | null = null;
        const box = (e: PointerEvent): { x: number; y: number; width: number; height: number } | null => {
            const at = this.editor.clientToWorld(e.clientX, e.clientY);
            if (at === null) return null;
            return {
                x: Math.min(start.x, at.x), y: Math.min(start.y, at.y),
                width: Math.abs(at.x - start.x), height: Math.abs(at.y - start.y),
            };
        };
        const far = (e: PointerEvent): boolean =>
            Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) >= BpmnLiteSelectionController.MARQUEE_THRESHOLD_PX;
        const onMove = (e: PointerEvent): void => {
            if (e.pointerId !== down.pointerId) return;
            if (rect === null && !far(e)) return;
            const b = box(e);
            if (b === null) return;
            if (rect === null) {
                rect = this.editor.canvasGroup.ownerDocument.createElementNS(SVG_NS, 'rect') as SVGRectElement;
                rect.classList.add('coolms-designer__bpmn-marquee');
                rect.setAttribute('pointer-events', 'none');
                this.editor.canvasGroup.appendChild(rect);
            }
            rect.setAttribute('x', String(b.x));
            rect.setAttribute('y', String(b.y));
            rect.setAttribute('width', String(b.width));
            rect.setAttribute('height', String(b.height));
        };
        const finish = (e: PointerEvent, cancelled: boolean): void => {
            if (e.pointerId !== down.pointerId) return;
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onCancel);
            this.endMarquee = null;
            const drew = rect !== null;
            rect?.remove();
            if (cancelled) return;
            if (!drew) {
                // Only clicked: the press already cleared the selection (unless adding).
                return;
            }
            const b = box(e);
            if (b === null) return;
            const inside = this.editor.state.elements
                .filter((el) => el.position.x >= b.x && el.position.y >= b.y
                    && el.position.x + el.size.width <= b.x + b.width && el.position.y + el.size.height <= b.y + b.height)
                .map((el) => el.id);
            this.editor.selection.selectElements(adding ? [...inside, ...before.filter((id) => !inside.includes(id))] : inside);
        };
        const onUp = (e: PointerEvent): void => finish(e, false);
        const onCancel = (e: PointerEvent): void => finish(e, true);
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onCancel);
        this.endMarquee = () => finish(new PointerEvent('pointercancel', { pointerId: down.pointerId }), true);
    }
}
