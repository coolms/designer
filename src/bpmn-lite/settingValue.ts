/**
 * How one setting of an action is written into a task's `inputs`, where every value is an expression.
 *
 * Three ways of saying a value have a control of their own: a text (`'Tom\'s plan'`), a process variable
 * (`variables["customer"] ?? null`: one that is not there is a missing value, not a fault of the expression) and, for a
 * map, a list of fields (`{'name': variables["customer"] ?? null}`). Everything else is an expression, shown as it is
 * written and never rewritten.
 */
export type SettingValue =
    | { readonly mode: 'empty' }
    | { readonly mode: 'text'; readonly text: string }
    | { readonly mode: 'variable'; readonly name: string }
    | { readonly mode: 'expression'; readonly source: string };

/** One field of a map with the expression that fills it. */
export interface MapEntry {
    readonly name: string;
    readonly source: string;
}

const TEXT = /^'((?:[^'\\]|\\[\\'"])*)'$|^"((?:[^"\\]|\\[\\'"])*)"$/;

const VARIABLE = /^variables\[(?:'([^'"\\]+)'|"([^'"\\]+)")\](?:\s*\?\?\s*null)?$/;

const CLOSES: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' };

/** The expression a kept value stands for: a file written by hand may hold a number, a list or an object. */
export function sourceOf(kept: unknown): string {
    if (kept === undefined || kept === null) return '';
    return typeof kept === 'string' ? kept : JSON.stringify(kept);
}

export function readSetting(kept: unknown): SettingValue {
    const source = sourceOf(kept).trim();
    if (source === '') return { mode: 'empty' };
    const text = readText(source);
    if (text !== undefined) return { mode: 'text', text };
    const variable = VARIABLE.exec(source);
    if (variable !== null) return { mode: 'variable', name: (variable[1] ?? variable[2])! };
    return { mode: 'expression', source };
}

/**
 * The expression for a value, or undefined for an empty one: the key is then left out. A variable whose name the
 * brackets cannot carry (a quote, a backslash) is no value either.
 */
export function writeSetting(value: SettingValue): string | undefined {
    if (value.mode === 'text') return value.text === '' ? undefined : quoted(value.text);
    if (value.mode === 'variable') {
        const source = `variables["${value.name.trim()}"] ?? null`;
        return VARIABLE.test(source) ? source : undefined;
    }
    return value.mode === 'expression' && value.source.trim() !== '' ? value.source.trim() : undefined;
}

/** The fields of a map as it is written, or null when it is something else than a plain list of fields. */
export function readMap(kept: unknown): MapEntry[] | null {
    const source = sourceOf(kept).trim();
    if (source === '') return [];
    if (!source.startsWith('{') || !source.endsWith('}')) return null;
    const parts = split(source.slice(1, -1), ',');
    if (parts === null) return null;
    if (parts.length === 1 && parts[0]!.trim() === '') return [];
    const entries: MapEntry[] = [];
    for (const part of parts) {
        const sides = split(part, ':', 2);
        if (sides === null || sides.length !== 2) return null;
        const key = sides[0]!.trim();
        const name = readText(key) ?? (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : undefined);
        const value = sides[1]!.trim();
        if (name === undefined || value === '' || entries.some((entry) => entry.name === name)) return null;
        entries.push({ name, source: value });
    }
    return entries;
}

export function writeMap(entries: ReadonlyArray<MapEntry>): string | undefined {
    const filled = entries.filter((entry) => entry.name !== '' && entry.source.trim() !== '');
    return filled.length === 0
        ? undefined
        : `{${filled.map((entry) => `${quoted(entry.name)}: ${entry.source.trim()}`).join(', ')}}`;
}

function quoted(text: string): string {
    return `'${text.replace(/[\\']/g, '\\$&')}'`;
}

function readText(source: string): string | undefined {
    const match = TEXT.exec(source);
    return match === null ? undefined : (match[1] ?? match[2] ?? '').replace(/\\([\\'"])/g, '$1');
}

/**
 * The parts between a separator that stands in no quotes and no brackets, `limit` of them at most; null when the
 * quotes or brackets do not close.
 */
function split(source: string, separator: string, limit = Infinity): string[] | null {
    const parts: string[] = [];
    const open: string[] = [];
    let quote = '';
    let start = 0;
    for (let i = 0; i < source.length; i++) {
        const char = source[i]!;
        if (quote !== '') {
            if (char === '\\') i++;
            else if (char === quote) quote = '';
        } else if (char === "'" || char === '"') {
            quote = char;
        } else if (CLOSES[char] !== undefined) {
            open.push(CLOSES[char]);
        } else if (char === ')' || char === ']' || char === '}') {
            if (open.pop() !== char) return null;
        } else if (char === separator && open.length === 0 && parts.length + 1 < limit) {
            parts.push(source.slice(start, i));
            start = i + 1;
        }
    }
    if (quote !== '' || open.length > 0) return null;
    parts.push(source.slice(start));
    return parts;
}
