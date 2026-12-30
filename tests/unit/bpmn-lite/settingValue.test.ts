import { describe, expect, it } from 'vitest';

import { readMap, readSetting, sourceOf, writeMap, writeSetting } from '../../../src/bpmn-lite/settingValue.js';

describe('how a setting is written', () => {
    it.each([
        ['Proposal {var:customer}', "'Proposal {var:customer}'"],
        ["Tom's plan", "'Tom\\'s plan'"],
        ['a\\b', "'a\\\\b'"],
        ['say "yes"', "'say \"yes\"'"],
    ])('a text is quoted and read back: %s', (text, source) => {
        expect(writeSetting({ mode: 'text', text })).toBe(source);
        expect(readSetting(source)).toEqual({ mode: 'text', text });
    });

    it('a process variable that is not there is a missing value, not a fault', () => {
        expect(writeSetting({ mode: 'variable', name: ' customer ' })).toBe('variables["customer"] ?? null');
    });

    it.each(['variables["customer"] ?? null', 'variables["customer"]', "variables['customer']"])(
        'a process variable is read however it is spelled: %s',
        (source) => expect(readSetting(source)).toEqual({ mode: 'variable', name: 'customer' }),
    );

    it('a name the brackets cannot carry is no variable', () => {
        expect(writeSetting({ mode: 'variable', name: 'a"] ~ secret["b' })).toBeUndefined();
    });

    it.each([
        'variables["a"] ~ " and " ~ variables["b"]',
        "'a' ~ 'b'",
        "'line\\nbreak'",
        'variables["a"]["b"]',
        'variables',
        '6',
    ])('everything else is an expression and stays as it is: %s', (source) => {
        expect(readSetting(source)).toEqual({ mode: 'expression', source });
        expect(writeSetting({ mode: 'expression', source })).toBe(source);
    });

    it('an empty value leaves its key out', () => {
        expect(readSetting(undefined)).toEqual({ mode: 'empty' });
        expect(writeSetting({ mode: 'text', text: '' })).toBeUndefined();
        expect(writeSetting({ mode: 'variable', name: '' })).toBeUndefined();
        expect(writeSetting({ mode: 'expression', source: ' ' })).toBeUndefined();
    });

    it('a value a file holds as no text is shown as the expression the engine makes of it', () => {
        expect(sourceOf(6)).toBe('6');
        expect(sourceOf({ a: 'b' })).toBe('{"a":"b"}');
    });
});

describe('how a map is written', () => {
    it('is written and read back, field by field', () => {
        const entries = [
            { name: 'Customer name', source: 'variables["customer"] ?? null' },
            { name: "the year's sum", source: "'1,000: net'" },
            { name: 'lines', source: 'filter({"a": [1, 2]}, "x")' },
        ];
        const source = writeMap(entries);
        expect(source).toBe(
            "{'Customer name': variables[\"customer\"] ?? null, 'the year\\'s sum': '1,000: net', 'lines': filter({\"a\": [1, 2]}, \"x\")}",
        );
        expect(readMap(source)).toEqual(entries);
    });

    it('a condition keeps its own colon', () => {
        expect(readMap('{a: variables["x"] ? 1 : 2}')).toEqual([{ name: 'a', source: 'variables["x"] ? 1 : 2' }]);
    });

    it('is left out when no field is filled', () => {
        expect(writeMap([{ name: 'a', source: '' }])).toBeUndefined();
        expect(readMap(undefined)).toEqual([]);
        expect(readMap('{}')).toEqual([]);
    });

    it.each(['variables["data"]', '{(a): 1}', "{'a': 1", "{'a': 1, 'a': 2}", "{'a': 1,}", "{'a'}", "{'a': (1]}", '{a: 1} ~ {b: 2}'])(
        'something else than a list of fields is no map: %s',
        (source) => expect(readMap(source)).toBeNull(),
    );
});
