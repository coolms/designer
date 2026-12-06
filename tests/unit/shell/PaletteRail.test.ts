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

    it('on its own, it puts itself first in its body', () => {
        const body = document.createElement('div');
        body.appendChild(document.createElement('svg'));
        const rail = new PaletteRail(body);

        expect(body.firstElementChild).toBe(rail.element);
        rail.destroy();
        expect(body.contains(rail.element)).toBe(false);
    });
});
