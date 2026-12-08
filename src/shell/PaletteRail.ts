/**
 * The palette rail -- the element palette as a panel on the left of the canvas, the property panel staying on the
 * right (the editor's layout: what to place on the left, what is placed in the middle, its properties on the right).
 *
 * It holds the palette's tiles in their own column, so every element can show its name and shape beside the canvas
 * rather than as unnamed chips in the action bar. It never covers the canvas: it takes its width in the body's row, so
 * the canvas is measured beside it.
 *
 * A switch at its top shows the tiles with their names (two to a row) or as icons only (one narrow column, more room
 * for the canvas). Each tile keeps its name as its accessible name either way; with icons only, pointing at a tile or
 * focusing it shows its name in a tooltip beside the rail (drawn on the page, so it escapes the rail's scrolling box,
 * and in place of the browser's own title tooltip, which would show the same name a second time); Escape dismisses it.
 * The tile keeps its aria-label throughout, so its name is announced whatever the tooltip does. The rail does not keep the
 * choice: it starts from `labels` and tells `onLabelsChange`, so the host keeps it where the person's other
 * preferences live.
 *
 * Mount-and-destroy, as the other shell parts: the editor creates it when asked (`paletteRail: true`) and removes it
 * on `destroy()`.
 */
import { defaultTranslator } from '../i18n.js';
import type { Translator } from '../i18n.js';

export interface PaletteRailOptions {
    readonly t?: Translator;
    /** Whether the tiles start with their names (the default) or as icons only. */
    readonly labels?: boolean;
    /** Told each time the person switches between names and icons only. */
    readonly onLabelsChange?: (labels: boolean) => void;
}

const ICONS_ONLY = 'coolms-designer__palette-rail--icons';
const TILE = '.coolms-designer__palette-button';
/** Where a tile's own title waits while the rail's tooltip stands in for it. */
const TITLE_KEPT = 'data-rail-title';

/** Four squares: the tiles as icons only. */
const ICONS_GLYPH =
    '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">' +
    '<rect x="2" y="2" width="5" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
    '<rect x="9" y="2" width="5" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
    '<rect x="2" y="9" width="5" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
    '<rect x="9" y="9" width="5" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

export class PaletteRail {
    private readonly rail: HTMLElement;
    private readonly tiles: HTMLElement;
    private readonly toggle: HTMLButtonElement;
    private readonly onLabelsChange: ((labels: boolean) => void) | undefined;
    private readonly onToggleClick: () => void;
    private readonly tip: HTMLElement;
    private readonly onTipShow: (ev: Event) => void;
    private readonly onTipHide: (ev: Event) => void;
    private readonly onTipKey: (ev: KeyboardEvent) => void;
    private labels_: boolean;
    private disposed = false;

    /** Puts the rail first in `body`'s row, before the canvas. */
    constructor(body: Element, options: PaletteRailOptions = {}) {
        const t = options.t ?? defaultTranslator;
        const doc = body.ownerDocument;
        this.onLabelsChange = options.onLabelsChange;
        this.labels_ = options.labels ?? true;
        this.rail = doc.createElement('aside');
        this.rail.classList.add('coolms-designer__palette-rail');
        this.rail.setAttribute('aria-label', t('designer.palette.rail'));
        const head = doc.createElement('div');
        head.classList.add('coolms-designer__palette-rail-head');
        this.toggle = doc.createElement('button');
        this.toggle.type = 'button';
        this.toggle.classList.add('coolms-designer__palette-rail-toggle');
        this.toggle.setAttribute('aria-label', t('designer.palette.iconsOnly'));
        this.toggle.setAttribute('title', t('designer.palette.iconsOnly'));
        this.toggle.innerHTML = ICONS_GLYPH;
        this.onToggleClick = (): void => {
            this.setLabels(!this.labels_);
            this.onLabelsChange?.(this.labels_);
        };
        this.toggle.addEventListener('click', this.onToggleClick);
        head.appendChild(this.toggle);
        this.rail.appendChild(head);
        this.tiles = doc.createElement('div');
        this.tiles.classList.add('coolms-designer__palette-rail-tiles');
        this.rail.appendChild(this.tiles);
        this.tip = doc.createElement('div');
        this.tip.classList.add('coolms-designer__palette-rail-tip');
        this.tip.setAttribute('role', 'tooltip');
        this.tip.hidden = true;
        this.onTipShow = (ev: Event): void => this.showTip(ev);
        this.onTipHide = (): void => this.hideTip();
        // Escape dismisses the tooltip wherever the focus is (a tooltip shown by hover leaves the focus on the canvas):
        // listened for on the document, in the capture phase, only while one shows; taken only then.
        this.onTipKey = (ev: KeyboardEvent): void => {
            if (ev.key !== 'Escape' || this.tip.hidden) return;
            this.hideTip();
            ev.stopPropagation();
        };
        this.tiles.addEventListener('pointerover', this.onTipShow);
        this.tiles.addEventListener('focusin', this.onTipShow);
        this.tiles.addEventListener('pointerout', this.onTipHide);
        this.tiles.addEventListener('focusout', this.onTipHide);
        this.tiles.addEventListener('pointerdown', this.onTipHide);
        this.rail.addEventListener('scroll', this.onTipHide);
        this.render();
        body.insertBefore(this.rail, body.firstChild);
        // Beside the rail, in the editor's own element (its tokens apply there); fixed, so no scrolling box clips it.
        (body.closest('.coolms-designer') ?? body).appendChild(this.tip);
    }

    /** The tooltip shown beside a tile with icons only (test affordance). */
    get tooltip(): HTMLElement {
        return this.tip;
    }

    /** The rail itself. */
    get element(): HTMLElement {
        return this.rail;
    }

    /** Where the palette mounts its tiles. */
    get host(): HTMLElement {
        return this.tiles;
    }

    /** Whether the tiles show their names (false: icons only). */
    get labels(): boolean {
        return this.labels_;
    }

    /** Shows the tiles with their names or as icons only, as the host restores a choice; tells no one. */
    setLabels(labels: boolean): void {
        if (this.disposed || labels === this.labels_) return;
        this.labels_ = labels;
        this.render();
    }

    /** Removes the rail; a second call does nothing. */
    destroy(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.toggle.removeEventListener('click', this.onToggleClick);
        this.hideTip();
        this.tiles.removeEventListener('pointerover', this.onTipShow);
        this.tiles.removeEventListener('focusin', this.onTipShow);
        this.tiles.removeEventListener('pointerout', this.onTipHide);
        this.tiles.removeEventListener('focusout', this.onTipHide);
        this.tiles.removeEventListener('pointerdown', this.onTipHide);
        this.rail.removeEventListener('scroll', this.onTipHide);
        this.tip.remove();
        this.rail.remove();
    }

    /** With icons only: the tile's name beside it, in place of its own title tooltip. */
    private showTip(ev: Event): void {
        if (this.disposed || this.labels_ || !(ev.target instanceof Element)) return;
        const tile = ev.target.closest<HTMLElement>(TILE);
        if (tile === null || !this.tiles.contains(tile)) return;
        const name = tile.getAttribute('aria-label') ?? tile.getAttribute(TITLE_KEPT) ?? tile.getAttribute('title');
        if (name === null || name === '') return;
        const title = tile.getAttribute('title');
        if (title !== null) {
            tile.setAttribute(TITLE_KEPT, title);
            tile.removeAttribute('title');
        }
        const box = tile.getBoundingClientRect();
        this.tip.textContent = name;
        this.tip.style.left = `${Math.round(box.right + 8)}px`;
        this.tip.style.top = `${Math.round(box.top + box.height / 2)}px`;
        if (this.tip.hidden) this.rail.ownerDocument.addEventListener('keydown', this.onTipKey, true);
        this.tip.hidden = false;
    }

    private hideTip(): void {
        if (!this.tip.hidden) this.rail.ownerDocument.removeEventListener('keydown', this.onTipKey, true);
        this.tip.hidden = true;
    }

    /** Names shown again: each tile gets its own title back. */
    private restoreTitles(): void {
        for (const tile of Array.from(this.tiles.querySelectorAll<HTMLElement>(`[${TITLE_KEPT}]`))) {
            tile.setAttribute('title', tile.getAttribute(TITLE_KEPT) ?? '');
            tile.removeAttribute(TITLE_KEPT);
        }
    }

    private render(): void {
        this.rail.classList.toggle(ICONS_ONLY, !this.labels_);
        this.toggle.setAttribute('aria-pressed', String(!this.labels_));
        if (this.labels_) {
            this.hideTip();
            this.restoreTitles();
        }
    }
}
