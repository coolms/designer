import { afterEach, describe, expect, it } from 'vitest';
import { createEditor, type Editor } from '../../../src/shell/index.js';
import { PaletteRail } from '../../../src/shell/PaletteRail.js';

/**
 * The palette rail: the element palette on the left of the canvas, the properties on the right. Asked for, it leads
 * the body's row (before the canvas), named for assistive technology, and takes the palette's tiles in its host; not
 * asked for, the shell is as before. Destroyed with the editor.
 */
describe('PaletteRail', () => {
    let host: HTMLDivElement | null = null;
    let editor: Editor | null = null;

    afterEach(() => {
        editor?.destroy();
        editor = null;
        host?.remove();
        host = null;
    });

    const mount = (paletteRail?: boolean): Editor => {
        host = document.createElement('div');
        document.body.appendChild(host);
        editor = createEditor(host, { surface: 'bpmn-lite', ...(paletteRail === undefined ? {} : { paletteRail }) });
        return editor;
    };

    it('asked for, it leads the body: the palette rail, then the canvas, then the properties on the right', () => {
        const made = mount(true);
        const body = made.body;
        const order = [...body.children].map((child) => (child.getAttribute('class') ?? '').split(' ')[0] ?? '');

        expect(made.paletteRail).toBeDefined();
        expect(order[0]).toBe('coolms-designer__palette-rail');
        expect(order.indexOf('coolms-designer__palette-rail')).toBeLessThan(order.findIndex((c) => c.includes('canvas')));
        expect(order[order.length - 1]).toBe('coolms-designer__sidebar');
        expect(body.querySelector('.coolms-designer__sidebar--right')).not.toBeNull();
        expect(made.paletteRail!.element.getAttribute('aria-label')).toBe('Elements');
        expect(made.paletteRail!.host.parentElement).toBe(made.paletteRail!.element);
    });

    it('not asked for, there is none: the palette still mounts into the toolbar', () => {
        const made = mount();

        expect(made.paletteRail).toBeUndefined();
        expect(made.body.querySelector('.coolms-designer__palette-rail')).toBeNull();
        expect(made.toolbar?.paletteHost).toBeDefined();
    });

    it('goes with the editor, and a second destroy does nothing', () => {
        const made = mount(true);
        const rail = made.paletteRail!;
        made.destroy();
        editor = null;

        expect(rail.element.isConnected).toBe(false);
        expect(() => rail.destroy()).not.toThrow();
    });

    it('switches its tiles between names and icons only, and tells the host each time', () => {
        host = document.createElement('div');
        document.body.appendChild(host);
        const told: boolean[] = [];
        editor = createEditor(host, { surface: 'bpmn-lite', paletteRail: { onLabelsChange: (labels) => told.push(labels) } });
        const rail = editor.paletteRail!;
        const toggle = rail.element.querySelector<HTMLButtonElement>('.coolms-designer__palette-rail-toggle')!;

        expect(rail.labels).toBe(true);
        expect(toggle.getAttribute('aria-label')).toBe('Icons only');
        expect(toggle.getAttribute('aria-pressed')).toBe('false');
        expect(rail.element.classList.contains('coolms-designer__palette-rail--icons')).toBe(false);

        toggle.click();
        expect(rail.labels).toBe(false);
        expect(toggle.getAttribute('aria-pressed')).toBe('true');
        expect(rail.element.classList.contains('coolms-designer__palette-rail--icons')).toBe(true);
        toggle.click();
        expect(rail.labels).toBe(true);
        expect(told).toEqual([false, true]);
    });

    it('Escape dismisses a tooltip shown by hover wherever the focus is, and only while one shows', () => {
        const body = document.createElement('div');
        body.className = 'coolms-designer';
        document.body.appendChild(body);
        const rail = new PaletteRail(body, { labels: false });
        const tile = document.createElement('button');
        tile.className = 'coolms-designer__palette-button';
        tile.setAttribute('aria-label', 'Timer Event');
        rail.host.appendChild(tile);

        tile.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        expect(rail.tooltip.hidden).toBe(false);
        // The focus is elsewhere (the canvas): the key goes to the document.
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(rail.tooltip.hidden).toBe(true);

        let reached = false;
        const listen = (): void => { reached = true; };
        document.addEventListener('keydown', listen);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(reached, 'with no tooltip showing, Escape is the page\'s').toBe(true);
        document.removeEventListener('keydown', listen);

        tile.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        rail.destroy();
        reached = false;
        document.addEventListener('keydown', listen);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(reached, 'a destroyed rail leaves no listener behind').toBe(true);
        document.removeEventListener('keydown', listen);
        body.remove();
    });

    it('starts as the host restores it, and a restore tells no one', () => {
        const body = document.createElement('div');
        const told: boolean[] = [];
        const rail = new PaletteRail(body, { labels: false, onLabelsChange: (labels) => told.push(labels) });

        expect(rail.element.classList.contains('coolms-designer__palette-rail--icons')).toBe(true);
        rail.setLabels(true);
        expect(rail.element.classList.contains('coolms-designer__palette-rail--icons')).toBe(false);
        expect(told).toEqual([]);
        rail.destroy();
    });

    it('with icons only, shows a tile\'s name beside it on hover and focus, in place of its own title', () => {
        const body = document.createElement('div');
        body.className = 'coolms-designer';
        document.body.appendChild(body);
        const rail = new PaletteRail(body, { labels: false });
        const tile = document.createElement('button');
        tile.className = 'coolms-designer__palette-button';
        tile.setAttribute('aria-label', 'Timer Event');
        tile.setAttribute('title', 'Timer Event');
        rail.host.appendChild(tile);

        tile.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        expect(rail.tooltip.hidden).toBe(false);
        expect(rail.tooltip.textContent).toBe('Timer Event');
        expect(rail.tooltip.getAttribute('role')).toBe('tooltip');
        expect(tile.hasAttribute('title'), 'the browser\'s own tooltip would show the name twice').toBe(false);
        tile.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
        expect(rail.tooltip.hidden).toBe(true);
        tile.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        expect(rail.tooltip.hidden).toBe(false);
        expect(tile.getAttribute('aria-label'), 'its name stays announced with icons only').toBe('Timer Event');
        const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
        tile.dispatchEvent(esc);
        expect(rail.tooltip.hidden, 'Escape dismisses it').toBe(true);
        const later = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        let reachedEditor = false;
        body.addEventListener('keydown', () => { reachedEditor = true; }, { once: true });
        tile.dispatchEvent(later);
        expect(reachedEditor, 'with no tooltip showing, Escape goes on to the editor').toBe(true);
        tile.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        expect(rail.tooltip.hidden).toBe(false);

        rail.setLabels(true);
        expect(rail.tooltip.hidden, 'names shown: no tooltip').toBe(true);
        expect(tile.getAttribute('title'), 'its own title back').toBe('Timer Event');
        tile.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        expect(rail.tooltip.hidden).toBe(true);
        rail.destroy();
        expect(rail.tooltip.isConnected).toBe(false);
        body.remove();
    });

    it('on its own, it puts itself first in its body', () => {
        const body = document.createElement('div');
        body.appendChild(document.createElement('svg'));
        const rail = new PaletteRail(body);

        expect(body.firstElementChild).toBe(rail.element);
        rail.destroy();
        expect(body.contains(rail.element)).toBe(false);
    });
});
