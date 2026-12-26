import { describe, expect, it } from 'vitest';
import { bpmnLiteModelToWire, bpmnLiteWireToModel } from '../../../src/bpmn-lite/index.js';

/** A body with a start and one task; the task carries the given fields beside its own. */
const wire = (taskFields: Record<string, unknown>) => ({
    process: { id: 'p' },
    elements: [
        { id: 's', type: 'startEvent', name: 'Request submitted' },
        { id: 't', type: 'userTask', formKey: 'request.form', ...taskFields },
        { id: 'f', type: 'sequenceFlow', source: 's', target: 't' },
    ],
});
const written = (model: ReturnType<typeof bpmnLiteWireToModel>, id: string) =>
    (bpmnLiteModelToWire(model) as { elements: Array<Record<string, unknown>> }).elements.find((e) => e['id'] === id)!;
const labelOf = (model: ReturnType<typeof bpmnLiteWireToModel>, id: string) => model.elements.find((e) => e.id === id)!.label;

describe('a step\'s name', () => {
    it('is the `name` of a body that has no `label`, and is written as `label`, never twice', () => {
        const model = bpmnLiteWireToModel(wire({ name: 'Approve the request' }));

        expect(labelOf(model, 's')).toBe('Request submitted');
        expect(labelOf(model, 't')).toBe('Approve the request');
        expect(written(model, 't')).toMatchObject({ type: 'userTask', label: 'Approve the request', formKey: 'request.form' });
        expect('name' in written(model, 't')).toBe(false);
    });

    it('is the `label` where a body has both', () => {
        const model = bpmnLiteWireToModel(wire({ name: 'Old name', label: 'New name' }));

        expect(labelOf(model, 't')).toBe('New name');
        expect(written(model, 't')['label']).toBe('New name');
        expect('name' in written(model, 't')).toBe(false);
    });

    it('is the `name` where the `label` is blank', () => {
        const model = bpmnLiteWireToModel(wire({ name: 'Approve the request', label: ' ' }));

        expect(labelOf(model, 't')).toBe('Approve the request');
        expect(written(model, 't')['label']).toBe('Approve the request');
    });

    it('leaves no old name behind when the step is renamed', () => {
        const model = bpmnLiteWireToModel(wire({ name: 'Old name' }));
        const renamed = { ...model, elements: model.elements.map((e) => (e.id === 't' ? { ...e, label: 'New name' } : e)) };

        expect(written(renamed, 't')['label']).toBe('New name');
        expect(JSON.stringify(bpmnLiteModelToWire(renamed))).not.toContain('Old name');
    });

    it('a step with no name has none, and writes none', () => {
        const model = bpmnLiteWireToModel(wire({}));

        expect(labelOf(model, 't')).toBeUndefined();
        expect('label' in written(model, 't')).toBe(false);
    });

    it('a `name` that is no text is kept as it came', () => {
        const model = bpmnLiteWireToModel(wire({ name: 7 }));

        expect(labelOf(model, 't')).toBeUndefined();
        expect(written(model, 't')['name']).toBe(7);
    });
});
