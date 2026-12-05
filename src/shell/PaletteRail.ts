/**
 * The palette rail -- the element palette as a panel on the left of the canvas, the property panel staying on the
 * right (the editor's layout: what to place on the left, what is placed in the middle, its properties on the right).
 *
 * It holds the palette's tiles in their own column, so every element can show its name and shape beside the canvas
 * rather than as unnamed chips in the action bar. It never covers the canvas: it takes its width in the body's row, so
 * the canvas is measured beside it.
 *
 * Mount-and-destroy, as the other shell parts: the editor creates it when asked (`paletteRail: true`) and removes it
 * on `destroy()`.
 */
import { defaultTranslator } from '../i18n.js';
import type { Translator } from '../i18n.js';

export interface PaletteRailOptions {
    readonly t?: Translator;
}

export class PaletteRail {
    private readonly rail: HTMLElement;
    private readonly tiles: HTMLElement;
    private disposed = false;

    /** Puts the rail first in `body`'s row, before the canvas. */
    constructor(body: Element, options: PaletteRailOptions = {}) {
        const t = options.t ?? defaultTranslator;
        const doc = body.ownerDocument;
        this.rail = doc.createElement('aside');
        this.rail.classList.add('coolms-designer__palette-rail');
        this.rail.setAttribute('aria-label', t('designer.palette.rail'));
        this.tiles = doc.createElement('div');
        this.tiles.classList.add('coolms-designer__palette-rail-tiles');
        this.rail.appendChild(this.tiles);
        body.insertBefore(this.rail, body.firstChild);
    }

    /** The rail itself. */
    get element(): HTMLElement {
        return this.rail;
    }

    /** Where the palette mounts its tiles. */
    get host(): HTMLElement {
        return this.tiles;
    }

    /** Removes the rail; a second call does nothing. */
    destroy(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.rail.remove();
    }
}
