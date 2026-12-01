import { describe, expect, it } from 'vitest';
import { bpmnLiteModelToWire, bpmnLiteWireToModel } from '../../../src/bpmn-lite/index.js';

/** A wire body with one gateway branch: its flow carries a condition and, when given, a name. */
const wire = (flowFields: Record<string, unknown>) => ({
    process: { id: 'p' },
    elements: [
        { id: 'g', type: 'exclusiveGateway', label: 'Verified?' },
        { id: 'e', type: 'endEvent' },
        { id: 'f', type: 'sequenceFlow', source: 'g', target: 'e', condition: { language: 'EL', expression: 'variables["verified"] == true' }, ...flowFields },
    ],
});

describe('a flow\'s name', () => {
    it('is read from `label` and written back as `label`, the condition kept beside it', () => {
        const model = bpmnLiteWireToModel(wire({ label: 'Yes' }));
        const flow = model.flows.find((f) => f.id === 'f')!;
        expect(flow.label).toBe('Yes');
        expect(flow.condition).toBe('variables["verified"] == true');

        const out = bpmnLiteModelToWire(model) as { elements: Array<Record<string, unknown>> };
        const written = out.elements.find((e) => e['id'] === 'f')!;
        expect(written['label']).toBe('Yes');
        expect(written['condition']).toEqual({ language: 'EL', expression: 'variables["verified"] == true' });
    });

    it('a `name` an older tool wrote is read as the name and written as `label`, never twice', () => {
        const model = bpmnLiteWireToModel(wire({ name: 'Yes' }));
        expect(model.flows.find((f) => f.id === 'f')!.label).toBe('Yes');
        const written = (bpmnLiteModelToWire(model) as { elements: Array<Record<string, unknown>> }).elements.find((e) => e['id'] === 'f')!;
        expect(written['label']).toBe('Yes');
        expect('name' in written).toBe(false);
    });

    it('a flow with no name has none, and writes none', () => {
        const model = bpmnLiteWireToModel(wire({}));
        expect(model.flows.find((f) => f.id === 'f')!.label).toBeUndefined();
        const written = (bpmnLiteModelToWire(model) as { elements: Array<Record<string, unknown>> }).elements.find((e) => e['id'] === 'f')!;
        expect('label' in written).toBe(false);
    });
});
