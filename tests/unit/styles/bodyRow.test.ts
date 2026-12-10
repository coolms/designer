import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * The body's row, read from the stylesheet the package ships: the palette rail, the canvas and the properties panel
 * stand side by side. The properties panel takes its width in the row, so opening it narrows the canvas and nothing of
 * the diagram is ever under it; collapsed, it is not drawn. The canvas may shrink below its content's width.
 */
const CSS = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../../../src/styles/coolms-designer.css'),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

function body(selector: string): string {
    for (const m of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if ((m[1] ?? '').trim() === selector) return m[2] ?? '';
    }
    throw new Error(`no rule for ${selector}`);
}

function declaration(rule: string, property: string): string | null {
    const m = new RegExp(`(?:^|;|\\s)${property}\\s*:\\s*([^;]+)`).exec(rule);
    return m?.[1]?.trim() ?? null;
}

describe('the body row: rail, canvas, properties side by side', () => {
    it('docks the properties panel in the row: never over the canvas', () => {
        const sidebar = body('.coolms-designer__sidebar');
        expect(declaration(sidebar, 'position')).not.toBe('absolute');
        expect(declaration(sidebar, 'flex')).toBe('0 0 auto');
        expect(declaration(sidebar, 'transform')).toBeNull();
        expect(declaration(body('.coolms-designer__sidebar--collapsed'), 'display')).toBe('none');
    });

    it('lets the canvas narrow beside the panels', () => {
        expect(declaration(body('.coolms-designer__canvas'), 'min-width')).toBe('0');
    });

    it('presses the rail switch in the host selected colours, never the engine blue', () => {
        const pressed = body('.coolms-designer__palette-rail-toggle[aria-pressed="true"]');
        expect(declaration(pressed, 'background')).toBe('var(--cms-selected-light, var(--coolms-designer-accent-wash))');
        expect(declaration(pressed, 'border-color')).toBe('var(--cms-selected, var(--coolms-designer-accent))');
        expect(declaration(pressed, 'color')).toBe('var(--cms-selected-text, var(--coolms-designer-accent-strong))');
        expect(body('.coolms-designer__palette-rail-toggle:hover')).not.toContain('accent');
    });

    it('draws the rail as one narrow column of icons when its names are off', () => {
        expect(declaration(body('.coolms-designer__palette-rail--icons'), 'width')).toBe('64px');
        expect(declaration(body('.coolms-designer__palette-rail--icons .coolms-designer__palette-label'), 'display')).toBe('none');
    });
});
