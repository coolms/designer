import { Emitter } from '../internal/Emitter.js';
import { defaultTranslator } from '../i18n.js';
import type { Translator } from '../i18n.js';

export interface SidebarOptions {
    /**
     * Resolves this component's user-visible text. Defaults to the English
     * written at each call site, so nothing needs configuring to work.
     */
    readonly t?: Translator;

    /**
     * Which side of the canvas the sidebar attaches to. Default 'right'
     * (matches Figma, Sketch, dmn-js convention). 'left' is exposed for
     * future tenant themes that prefer the alternative.
     */
    readonly position?: 'left' | 'right';
    /** Initial collapse state. Default false (expanded). */
    readonly collapsed?: boolean;
    /**
     * Visible width in pixels when expanded. Default 400 ({@link SIDEBAR_DEFAULT_WIDTH}). Honored via
     * inline style so the editor's CSS contract doesn't have to know
     * the value at compile time.
     */
    readonly width?: number;
}

/** The panel's width when nobody chose another. */
export const SIDEBAR_DEFAULT_WIDTH = 400;
/** The narrowest the panel is dragged to: every field and hint still fits. */
export const SIDEBAR_MIN_WIDTH = 280;
/** The widest the panel is dragged to. */
export const SIDEBAR_MAX_WIDTH = 720;
/** How far one arrow key moves the panel's edge. */
export const SIDEBAR_KEY_STEP = 16;

interface SidebarEvents extends Record<string, unknown> {
    collapse: boolean;
    width: number;
}

/**
 * F-8 redesign -- right-side floating panel that hosts the property
 * panel ONLY. The palette section that used to live in the top half
 * of the sidebar moved to the {@link Toolbar} `paletteHost` so all
 * create-tools (Connect + element palette) cluster together in the
 * action bar (Figma / Camunda Modeler / diagrams.net convention).
 *
 * **Docked** -- the sidebar takes its width in the body's row, beside
 * the canvas, never over it: opening it narrows the canvas, closing it
 * gives the room back. The diagram does not move on the screen (the
 * canvas keeps its origin at its left edge); only the right part of the
 * canvas is given to the panel. Nothing of the diagram is ever hidden
 * under the properties.
 *
 * **Default state** -- collapsed. The BPMN-Lite dialog wires
 * `selection.onChange` to flip the panel on/off so the user sees
 * the property panel only when an element or flow is actively
 * selected (Figma / Sketch / XD convention).
 *
 * DOM structure (post-F-8):
 *
 *   <aside class="coolms-designer__sidebar coolms-designer__sidebar--right">
 *     <button class="coolms-designer__sidebar-toggle"><</button>
 *     <div class="coolms-designer__sidebar-body">
 *       <section class="coolms-designer__sidebar-properties" data-section="properties"/>
 *     </div>
 *   </aside>
 *
 * Collapsed, it is not drawn and the canvas has the whole row; the
 * host opens it again (the BPMN-Lite page on selection).
 */
export class Sidebar {
    private readonly t: Translator;
    private readonly host: HTMLElement;
    private readonly toggle: HTMLButtonElement;
    private readonly body: HTMLElement;
    private readonly properties: HTMLElement;
    private readonly emitter = new Emitter<SidebarEvents>();
    private readonly position: 'left' | 'right';
    private expandedWidth: number;
    private readonly resizer: HTMLElement;
    /** The drag under way: where the pointer and the width started. */
    private drag: { pointerId: number; startX: number; startWidth: number } | null = null;
    private collapsed: boolean;
    private disposed = false;

    private readonly onToggleClick: () => void;

    constructor(parent: Element, options: SidebarOptions = {}) {
        this.t = options.t ?? defaultTranslator;
        const doc = parent.ownerDocument;
        this.position = options.position ?? 'right';
        this.expandedWidth = clampWidth(options.width ?? SIDEBAR_DEFAULT_WIDTH);
        // F-8 redesign -- default collapsed. The BPMN-Lite dialog
        // expands on selection.onChange; the property panel has
        // nothing to show without a selection so showing it empty
        // is wasted real estate.
        this.collapsed = options.collapsed ?? true;

        this.host = doc.createElement('aside');
        this.host.classList.add(
            'coolms-designer__sidebar',
            `coolms-designer__sidebar--${this.position}`,
        );

        // The panel's inner edge: dragged, or moved from the keyboard, to resize it.
        this.resizer = doc.createElement('div');
        this.resizer.classList.add('coolms-designer__sidebar-resize');
        this.resizer.setAttribute('role', 'separator');
        this.resizer.setAttribute('aria-orientation', 'vertical');
        this.resizer.setAttribute('aria-label', this.t('designer.sidebar.resize'));
        this.resizer.setAttribute('aria-valuemin', String(SIDEBAR_MIN_WIDTH));
        this.resizer.setAttribute('aria-valuemax', String(SIDEBAR_MAX_WIDTH));
        this.resizer.tabIndex = 0;
        this.host.appendChild(this.resizer);

        this.toggle = doc.createElement('button');
        this.toggle.type = 'button';
        this.toggle.classList.add('coolms-designer__sidebar-toggle');
        this.toggle.setAttribute('aria-label', this.t('designer.sidebar.toggle'));
        this.host.appendChild(this.toggle);

        this.body = doc.createElement('div');
        this.body.classList.add('coolms-designer__sidebar-body');
        this.host.appendChild(this.body);

        this.properties = doc.createElement('section');
        this.properties.classList.add('coolms-designer__sidebar-properties');
        this.properties.setAttribute('data-section', 'properties');
        this.body.appendChild(this.properties);

        this.applyCollapsedState();
        parent.appendChild(this.host);

        this.onToggleClick = () => this.setCollapsed(!this.collapsed);
        this.toggle.addEventListener('click', this.onToggleClick);
        this.resizer.addEventListener('pointerdown', this.onPointerDown);
        this.resizer.addEventListener('pointermove', this.onPointerMove);
        this.resizer.addEventListener('pointerup', this.onPointerUp);
        this.resizer.addEventListener('pointercancel', this.onPointerUp);
        this.resizer.addEventListener('keydown', this.onKeyDown);
        this.resizer.addEventListener('dblclick', this.onReset);
    }

    /** The panel's width when shown, in px. */
    get width(): number {
        return this.expandedWidth;
    }

    /**
     * Sets the panel's width (the width a person chose, kept by the host), within the limits. Says nothing back: the
     * host already knows it.
     */
    setWidth(width: number): void {
        if (this.disposed) return;
        this.expandedWidth = clampWidth(width);
        this.applyCollapsedState();
    }

    /** Subscribe to the width a person chose (at the end of a drag, a key, a reset). Returns unsubscribe thunk. */
    onWidthChange(listener: (width: number) => void): () => void {
        return this.emitter.on('width', listener);
    }

    /** A width chosen: applied, and said once it is final. */
    private choose(width: number, final: boolean): void {
        const next = clampWidth(width);
        if (next === this.expandedWidth && !final) return;
        this.expandedWidth = next;
        this.applyCollapsedState();
        if (final) this.emitter.emit('width', next);
    }

    /** Dragging the inner edge away from the panel's side widens it. */
    private readonly onPointerDown = (e: PointerEvent): void => {
        if (e.button !== 0) return;
        e.preventDefault();
        this.drag = { pointerId: e.pointerId, startX: e.clientX, startWidth: this.expandedWidth };
        this.resizer.setPointerCapture?.(e.pointerId);
        this.host.classList.add('coolms-designer__sidebar--resizing');
    };

    private readonly onPointerMove = (e: PointerEvent): void => {
        if (this.drag === null || e.pointerId !== this.drag.pointerId) return;
        const dx = e.clientX - this.drag.startX;
        this.choose(this.drag.startWidth + (this.position === 'right' ? -dx : dx), false);
    };

    private readonly onPointerUp = (e: PointerEvent): void => {
        if (this.drag === null || e.pointerId !== this.drag.pointerId) return;
        this.drag = null;
        this.resizer.releasePointerCapture?.(e.pointerId);
        this.host.classList.remove('coolms-designer__sidebar--resizing');
        this.choose(this.expandedWidth, true);
    };

    /** Arrows move the edge (towards the canvas widens the panel), Home and End go to the limits, Enter resets. */
    private readonly onKeyDown = (e: KeyboardEvent): void => {
        const wider = this.position === 'right' ? 'ArrowLeft' : 'ArrowRight';
        const narrower = this.position === 'right' ? 'ArrowRight' : 'ArrowLeft';
        let next: number | null = null;
        if (e.key === wider) next = this.expandedWidth + SIDEBAR_KEY_STEP;
        else if (e.key === narrower) next = this.expandedWidth - SIDEBAR_KEY_STEP;
        else if (e.key === 'Home') next = SIDEBAR_MIN_WIDTH;
        else if (e.key === 'End') next = SIDEBAR_MAX_WIDTH;
        else if (e.key === 'Enter') next = SIDEBAR_DEFAULT_WIDTH;
        if (next === null) return;
        e.preventDefault();
        this.choose(next, true);
    };

    /** A double-click on the edge gives the panel its default width back. */
    private readonly onReset = (): void => this.choose(SIDEBAR_DEFAULT_WIDTH, true);

    /** The sidebar's root `<aside>` element. */
    get element(): HTMLElement {
        return this.host;
    }

    /**
     * Host element for property-panel content. The property
     * framework binds field renderers here based on selection state.
     */
    get propertyHost(): HTMLElement {
        return this.properties;
    }

    get isCollapsed(): boolean {
        return this.collapsed;
    }

    /**
     * Shows or hides the panel; the canvas widens or narrows. Emits
     * `collapse` event when the state changes. The BPMN-Lite dialog
     * calls this from its `selection.onChange` subscription
     * (`setCollapsed(target === null)`) so the panel auto-toggles
     * with selection state.
     */
    setCollapsed(collapsed: boolean): void {
        if (this.disposed) return;
        if (this.collapsed === collapsed) return;
        this.collapsed = collapsed;
        this.applyCollapsedState();
        this.emitter.emit('collapse', collapsed);
    }

    /** Subscribe to collapse changes. Returns unsubscribe thunk. */
    onCollapseChange(listener: (collapsed: boolean) => void): () => void {
        return this.emitter.on('collapse', listener);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.toggle.removeEventListener('click', this.onToggleClick);
        this.resizer.removeEventListener('pointerdown', this.onPointerDown);
        this.resizer.removeEventListener('pointermove', this.onPointerMove);
        this.resizer.removeEventListener('pointerup', this.onPointerUp);
        this.resizer.removeEventListener('pointercancel', this.onPointerUp);
        this.resizer.removeEventListener('keydown', this.onKeyDown);
        this.resizer.removeEventListener('dblclick', this.onReset);
        this.emitter.dispose();
        this.host.remove();
    }

    private applyCollapsedState(): void {
        this.host.classList.toggle('coolms-designer__sidebar--collapsed', this.collapsed);
        // The width the panel takes in the row when shown; collapsed,
        // CSS does not draw it at all.
        this.host.style.width = `${this.expandedWidth}px`;
        this.resizer.setAttribute('aria-valuenow', String(this.expandedWidth));
        // Arrow direction toggles based on position + collapse state.
        // right + expanded -> >, right + collapsed -> <
        // left  + expanded -> <, left  + collapsed -> >
        const expandedArrow = this.position === 'right' ? '›' : '‹';
        const collapsedArrow = this.position === 'right' ? '‹' : '›';
        this.toggle.textContent = this.collapsed ? collapsedArrow : expandedArrow;
        this.toggle.setAttribute('aria-expanded', String(!this.collapsed));
    }
}

/** A width within the panel's limits, in whole pixels. */
function clampWidth(width: number): number {
    if (!Number.isFinite(width)) return SIDEBAR_DEFAULT_WIDTH;
    return Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width)));
}
