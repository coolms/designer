import type { FieldDescriptor } from '../property-panel/FieldDescriptor.js';
import { defaultTranslator } from '../i18n.js';
import type { Translator } from '../i18n.js';
import type { BpmnElement, BpmnElementKind } from './types.js';
import { actionFields } from './actionStep.js';
import type { DeclaredAction } from './declaredActions.js';
import { callsDecisionTable, DECISION_TABLE_HANDLER } from './decisionTask.js';

/**
 * The kind discriminator the schema provider dispatches on. Elements
 * carry their own {@link BpmnElementKind}; the literal `'flow'`
 * stands in for sequence flows so the lookup table is a single
 * Record<string, FieldDescriptor[]>.
 *
 * **Task variants**, layered on top of the 5-kind set:
 *  - `'userTask'` -- task variant; surfaces a `formKey` autocomplete
 *    driven by the XRefs scope `'workflow.forms'`.
 *  - `'serviceTask'` -- task variant; surfaces an `implementation`
 *    autocomplete driven by XRefs scope `'workflow.handlers'`.
 *
 * Both variants live in the same SCHEMA TABLE as the kind set; the
 * dispatch is `getSchemaForElement` deciding which key to use.
 *
 * **In the EDITOR model**, `BpmnElement.type` stays `'task'` for all
 * three variants -- the variant tag in {@link BpmnElement.variant} is
 * the pivot per the closed-set decision. **On the WIRE**, the
 * engine's BPMN-Lite parser dispatches on the full type string (`userTask`,
 * `serviceTask`, `task`) -- it doesn't consult `variant` on tasks --
 * so the {@link bpmnLiteModelToJson} serializer encodes the editor
 * variant into the wire `type` field (see the docblock on
 * `WIRE_TASK_TYPE_TO_VARIANT` in `fromJson.ts` + the inverse encoder
 * in `toJson.ts`). Editor model + wire shape stay distinct + the
 * translation is at the serializer seam, not in the editor's runtime.
 */
export type BpmnLiteSchemaKey =
    | BpmnElementKind
    | 'flow'
    | 'userTask'
    | 'serviceTask'
    // Added to the service task's fields when the task calls a decision table.
    | 'serviceTask:dmn.evaluate'
    // Typed-event schemas, keyed `<kind>:<subtype>` -- the same pivot
    // idea as the task variants above, but the discriminator is a real
    // wire field rather than one the serializer synthesises.
    | 'intermediateCatchEvent:timer'
    | 'intermediateCatchEvent:message'
    | 'intermediateCatchEvent:signal'
    | 'intermediateCatchEvent:condition'
    | 'boundaryEvent:timer'
    | 'boundaryEvent:message'
    | 'boundaryEvent:signal'
    | 'boundaryEvent:error'
    | 'boundaryEvent:compensation';

/**
 * Static option list that pivots a `task` element's schema. Three
 * variants ship; more can be added without touching the lookup
 * mechanism.
 *
 * The empty-value option (rendered by the SELECT field renderer
 * when `allowEmpty: true`) maps to the plain-task schema; the named
 * options switch to the variant schemas.
 */
const taskVariantOptions = (t: Translator) => [
    { value: 'userTask', label: t('designer.option.userTask') },
    { value: 'serviceTask', label: t('designer.option.serviceTask') },
] as const;

/**
 * Option list that re-types an intermediate catch event in place, so an
 * author who dropped the wrong tile can pivot without deleting +
 * re-connecting the element.
 *
 * NOT `allowEmpty` -- the engine parser hard-fails an
 * `intermediateCatchEvent` with no `subtype`
 * (`WF.UNKNOWN_CONSTRUCT_TYPE`), so offering "none" would let the
 * author build a body that cannot deploy.
 */
const eventSubtypeOptions = (t: Translator) => [
    { value: 'timer', label: t('designer.option.timer') },
    { value: 'message', label: t('designer.option.message') },
    { value: 'signal', label: t('designer.option.signal') },
    { value: 'condition', label: t('designer.option.condition') },
] as const;

/**
 * Fork/join picker shared by the gateway kinds that carry a `direction`
 * (parallel + inclusive). NOT `allowEmpty`: the parser silently defaults
 * a missing direction to diverging and leaves `GatewayDegreeRule` to
 * report the consequences, so offering "unset" would let an author
 * build a join that reads as a fork.
 */
const gatewayDirectionField = (t: Translator): FieldDescriptor => ({
    type: 'select',
    key: 'direction',
    label: t('designer.bpmn.field.direction.label'),
    description: t(
        'designer.bpmn.field.direction.description',
    ),
    options: [
        { value: 'diverging', label: t('designer.option.diverging') },
        { value: 'converging', label: t('designer.option.converging') },
    ],
    // !! `allowEmpty` DEFAULTS TO TRUE in SelectField -- it must be
    // switched off explicitly or the control offers a blank option.
    allowEmpty: false,
});

/** Subtypes a BOUNDARY event may carry (no `condition`; plus error + compensation). */
const boundarySubtypeOptions = (t: Translator) => [
    { value: 'timer', label: t('designer.option.timer') },
    { value: 'message', label: t('designer.option.message') },
    { value: 'signal', label: t('designer.option.signal') },
    { value: 'error', label: t('designer.option.error') },
    { value: 'compensation', label: t('designer.option.compensation') },
] as const;

/**
 * Label + subtype picker + the interrupting toggle every boundary
 * event opens with.
 *
 * The interrupting toggle is deliberately NOT constrained per subtype
 * here even though the engine is strict (message = non-interrupting
 * only, error = interrupting only). Those live in deploy-time rules
 * (`G7ScopeGuardRule`, `ErrorBoundaryScopeRule`); duplicating them in
 * the panel would drift from the engine and silently disagree. The
 * descriptions say what the engine will enforce instead.
 */
const boundaryCommon = (t: Translator): FieldDescriptor[] => [
    {
        type: 'text',
        key: 'label',
        label: t('designer.bpmn.boundary.label.label'),
        description: t('designer.bpmn.boundary.label.description'),
        placeholder: t('designer.bpmn.boundary.label.placeholder'),
        maxLength: 80,
    },
    {
        type: 'select',
        key: 'subtype',
        label: t('designer.bpmn.field.subtype.label'),
        description: t(
            'designer.bpmn.boundary.subtype.description',
        ),
        options: boundarySubtypeOptions(t),
        allowEmpty: false,
    },
    {
        type: 'boolean',
        key: 'interrupting',
        label: t('designer.bpmn.field.interrupting.label'),
        checkboxLabel: t('designer.bpmn.field.interrupting.checkboxLabel'),
        description: t(
            'designer.bpmn.field.interrupting.description',
        ),
    },
];

/** The label + subtype picker every typed catch event opens with. */
const catchEventCommon = (t: Translator): FieldDescriptor[] => [
    {
        type: 'text',
        key: 'label',
        label: t('designer.bpmn.catchEvent.label.label'),
        description: t('designer.bpmn.catchEvent.label.description'),
        placeholder: t('designer.bpmn.catchEvent.label.placeholder'),
        maxLength: 80,
    },
    {
        type: 'select',
        key: 'subtype',
        label: t('designer.bpmn.field.subtype.label'),
        description: t(
            'designer.bpmn.catchEvent.subtype.description',
        ),
        options: eventSubtypeOptions(t),
        allowEmpty: false,
    },
];

/**
 * Default schema table -- the per-kind field set + the task
 * variant schemas + a `variant` picker on the `task` schema so the
 * author can pivot the task subkind without re-creating the element.
 *
 * **All kinds get a `label` text field**, which the node
 * renderers paint inside (task) or below (events + gateways) per
 * BPMN convention. **Sequence flows get a `condition`** EL field
 * (evaluated by the engine when the source is an exclusive gateway,
 * per the engine's `WF.GATEWAY_CONDITION_*` validator rules) and an
 * **`isDefault`** boolean (marks the default outgoing flow per
 * `WF.GATEWAY_DEFAULT_*`).
 *
 * **Tasks** get a variant SELECT after the label; the
 * variant-aware lookup picks `userTask` / `serviceTask` schemas
 * when the user selects a variant + falls back to the plain `task`
 * schema otherwise.
 *
 * **User tasks** inherit label + variant + add `formKey` --
 * autocomplete-backed by the XRefs scope `'workflow.forms'`
 * (populated by the Angular wrapper from
 * `GET /api/v1/forms`).
 *
 * **Service tasks** inherit label + variant + add `implementation`
 * -- autocomplete-backed by the XRefs scope
 * `'workflow.handlers'` (populated by the wrapper from
 * `GET /api/v1/workflow/handlers`).
 *
 * Surface authors that want a different schema construct a custom
 * provider + pass it to {@link BpmnLitePropertyPanel}.
 */
/**
 * Multi-instance fields, shared by every activity that can carry the
 * marker (both task variants, subprocess, call activity).
 *
 * **No "parallel" toggle.** The engine rejects parallel multi-instance
 * at deploy (`WF.MI_PARALLEL_UNSUPPORTED`) because concurrent
 * iterations would each need their own `elementVariable` and process
 * variables are shared per instance -- so offering the checkbox would
 * only let an author build something that cannot ship.
 *
 * Leaving the collection blank turns the activity back into a plain
 * one; the serializer keys the whole block off that field.
 */
const multiInstanceFields = (t: Translator): FieldDescriptor[] => [
    {
        type: 'text',
        key: 'loopCollection',
        label: t('designer.bpmn.field.loopCollection.label'),
        description: t(
            'designer.bpmn.field.loopCollection.description',
        ),
        placeholder: t('designer.bpmn.field.loopCollection.placeholder'),
        maxLength: 255,
    },
    {
        type: 'text',
        key: 'loopElementVariable',
        label: t('designer.bpmn.field.loopElementVariable.label'),
        description: t(
            'designer.bpmn.field.loopElementVariable.description',
        ),
        placeholder: t('designer.bpmn.field.loopElementVariable.placeholder'),
        maxLength: 80,
    },
    {
        type: 'text',
        key: 'loopCompletionCondition',
        label: t('designer.bpmn.field.loopCompletionCondition.label'),
        description: t(
            'designer.bpmn.field.loopCompletionCondition.description',
        ),
        placeholder: t('designer.bpmn.field.loopCompletionCondition.placeholder'),
        maxLength: 255,
    },
];

/** The fields a service task that calls a decision table adds to the service task's own. */
const DECISION_TABLE_SCHEMA = `serviceTask:${DECISION_TABLE_HANDLER}` as const;

/**
 * The service task's fields with those of what it calls right after the
 * `implementation` picker, which is what they qualify (at the end when a
 * custom schema has no such picker).
 */
function withStepFields(
    fields: ReadonlyArray<FieldDescriptor>,
    own: ReadonlyArray<FieldDescriptor>,
): ReadonlyArray<FieldDescriptor> {
    const at = fields.findIndex((field) => field.key === 'implementation');
    if (at < 0) return [...fields, ...own];
    return [...fields.slice(0, at + 1), ...own, ...fields.slice(at + 1)];
}

const decisionTableFields = (t: Translator): FieldDescriptor[] => [
    {
        type: 'select',
        key: 'decisionTable',
        label: t('designer.bpmn.field.decisionTable.label'),
        description: t('designer.bpmn.field.decisionTable.description'),
        xrefScope: 'workflow.decisions',
        allowEmpty: true,
        placeholder: t('designer.bpmn.field.decisionTable.placeholder'),
        emptyText: t('designer.bpmn.field.decisionTable.empty'),
    },
    {
        type: 'text',
        key: 'decisionAnswer',
        label: t('designer.bpmn.field.decisionAnswer.label'),
        description: t('designer.bpmn.field.decisionAnswer.description'),
        placeholder: t('designer.bpmn.field.decisionAnswer.placeholder'),
        maxLength: 80,
    },
];

const defaultSchemas = (t: Translator): Record<BpmnLiteSchemaKey, FieldDescriptor[]> => ({
    [DECISION_TABLE_SCHEMA]: decisionTableFields(t),
    startEvent: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.startEvent.label.label'),
            description: t('designer.bpmn.startEvent.label.description'),
            placeholder: t('designer.bpmn.startEvent.label.placeholder'),
            maxLength: 80,
        },
    ],
    endEvent: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.endEvent.label.label'),
            description: t('designer.bpmn.endEvent.label.description'),
            placeholder: t('designer.bpmn.endEvent.label.placeholder'),
            maxLength: 80,
        },
    ],
    // Bare kind schema -- reached only by an event whose subtype is
    // somehow unset (hand-authored bodies with an unknown subtype are
    // kept out of the model entirely, so in practice the `:subtype`
    // keys below are what render).
    intermediateCatchEvent: catchEventCommon(t),
    'intermediateCatchEvent:timer': [
        ...catchEventCommon(t),
        {
            type: 'select',
            key: 'timer.kind',
            label: t('designer.bpmn.field.timer.kind.label'),
            description: t(
                'designer.bpmn.field.timer.kind.description',
            ),
            options: [
                { value: 'duration', label: t('designer.option.duration') },
                { value: 'date', label: t('designer.option.date') },
                { value: 'cycle', label: t('designer.option.cycle') },
            ],
            // Clearing the kind would leave `toJson` emitting a timer
            // block keyed by the literal string "undefined".
            allowEmpty: false,
        },
        {
            type: 'text',
            key: 'timer.value',
            label: t('designer.bpmn.field.timer.value.label'),
            description: t(
                'designer.bpmn.intermediateCatchEvent.timer.value.description',
            ),
            placeholder: t('designer.bpmn.field.timer.value.placeholder'),
            maxLength: 255,
        },
    ],
    'intermediateCatchEvent:message': [
        ...catchEventCommon(t),
        {
            type: 'text',
            key: 'message.name',
            label: t('designer.bpmn.field.message.name.label'),
            description: t(
                'designer.bpmn.intermediateCatchEvent.message.name.description',
            ),
            placeholder: t('designer.bpmn.intermediateCatchEvent.message.name.placeholder'),
            maxLength: 255,
        },
        {
            type: 'text',
            key: 'message.correlation',
            label: t('designer.bpmn.field.message.correlation.label'),
            description: t(
                'designer.bpmn.field.message.correlation.description',
            ),
            placeholder: t('designer.bpmn.field.message.correlation.placeholder'),
            maxLength: 255,
        },
    ],
    'intermediateCatchEvent:signal': [
        ...catchEventCommon(t),
        {
            type: 'text',
            key: 'signal.name',
            label: t('designer.bpmn.field.signal.name.label'),
            description: t(
                'designer.bpmn.intermediateCatchEvent.signal.name.description',
            ),
            placeholder: t('designer.bpmn.field.signal.name.placeholder'),
            maxLength: 255,
        },
    ],
    'intermediateCatchEvent:condition': [
        ...catchEventCommon(t),
        {
            type: 'text',
            key: 'condition.expression',
            label: t('designer.bpmn.field.condition.expression.label'),
            description: t(
                'designer.bpmn.field.condition.expression.description',
            ),
            placeholder: t('designer.bpmn.field.condition.expression.placeholder'),
            maxLength: 500,
        },
    ],
    // Boundary events. `attachedTo` is intentionally NOT an editable
    // field: the attachment is expressed by the docking gesture on the
    // canvas, and a free-text host id would let the author point it at
    // a non-existent element.
    boundaryEvent: boundaryCommon(t),
    'boundaryEvent:timer': [
        ...boundaryCommon(t),
        {
            type: 'select',
            key: 'timer.kind',
            label: t('designer.bpmn.field.timer.kind.label'),
            description: t(
                'designer.bpmn.field.timer.kind.description',
            ),
            options: [
                { value: 'duration', label: t('designer.option.duration') },
                { value: 'date', label: t('designer.option.date') },
                { value: 'cycle', label: t('designer.option.cycle') },
            ],
            // Clearing the kind would leave `toJson` emitting a timer
            // block keyed by the literal string "undefined".
            allowEmpty: false,
        },
        {
            type: 'text',
            key: 'timer.value',
            label: t('designer.bpmn.field.timer.value.label'),
            description: t(
                'designer.bpmn.boundaryEvent.timer.value.description',
            ),
            placeholder: t('designer.bpmn.field.timer.value.placeholder'),
            maxLength: 255,
        },
    ],
    'boundaryEvent:message': [
        ...boundaryCommon(t),
        {
            type: 'text',
            key: 'message.name',
            label: t('designer.bpmn.field.message.name.label'),
            description: t(
                'designer.bpmn.boundaryEvent.message.name.description',
            ),
            placeholder: t('designer.bpmn.boundaryEvent.message.name.placeholder'),
            maxLength: 255,
        },
        {
            type: 'text',
            key: 'message.correlation',
            label: t('designer.bpmn.field.message.correlation.label'),
            description: t(
                'designer.bpmn.field.message.correlation.description',
            ),
            placeholder: t('designer.bpmn.field.message.correlation.placeholder'),
            maxLength: 255,
        },
    ],
    'boundaryEvent:signal': [
        ...boundaryCommon(t),
        {
            type: 'text',
            key: 'signal.name',
            label: t('designer.bpmn.field.signal.name.label'),
            description: t(
                'designer.bpmn.boundaryEvent.signal.name.description',
            ),
            placeholder: t('designer.bpmn.field.signal.name.placeholder'),
            maxLength: 255,
        },
    ],
    'boundaryEvent:error': [
        ...boundaryCommon(t),
        {
            type: 'text',
            key: 'errorCode',
            label: t('designer.bpmn.field.errorCode.label'),
            description: t(
                'designer.bpmn.field.errorCode.description',
            ),
            placeholder: t('designer.bpmn.field.errorCode.placeholder'),
            maxLength: 255,
        },
    ],
    'boundaryEvent:compensation': boundaryCommon(t),
    task: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.task.label.label'),
            description: t('designer.bpmn.task.label.description'),
            placeholder: t('designer.bpmn.task.label.placeholder'),
            maxLength: 80,
        },
        {
            type: 'select',
            key: 'variant',
            label: t('designer.bpmn.field.variant.label'),
            description: t(
                'designer.bpmn.task.variant.description',
            ),
            options: taskVariantOptions(t),
            /**
             * `allowEmpty` stays TRUE here, unlike the other pickers --
             * NOT because an untyped task is a legitimate choice, but so
             * a legacy body that already contains one DISPLAYS honestly
             * as unset. Forcing the picker closed would make the browser
             * fall back to the first option, showing "User task" over an
             * element the model says is untyped.
             *
             * The palette can no longer CREATE one (its tiles stamp a
             * variant), and the placeholder says what happens if it is
             * left this way.
             */
            allowEmpty: true,
            placeholder: t('designer.bpmn.field.variant.placeholder'),
        },
    ],
    userTask: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.userTask.label.label'),
            description: t('designer.bpmn.userTask.label.description'),
            placeholder: t('designer.bpmn.userTask.label.placeholder'),
            maxLength: 80,
        },
        {
            type: 'select',
            key: 'variant',
            label: t('designer.bpmn.field.variant.label'),
            description: t(
                'designer.bpmn.userTask.variant.description',
            ),
            options: taskVariantOptions(t),
            /**
             * `allowEmpty` stays TRUE here, unlike the other pickers --
             * NOT because an untyped task is a legitimate choice, but so
             * a legacy body that already contains one DISPLAYS honestly
             * as unset. Forcing the picker closed would make the browser
             * fall back to the first option, showing "User task" over an
             * element the model says is untyped.
             *
             * The palette can no longer CREATE one (its tiles stamp a
             * variant), and the placeholder says what happens if it is
             * left this way.
             */
            allowEmpty: true,
            placeholder: t('designer.bpmn.field.variant.placeholder'),
        },
        {
            type: 'select',
            key: 'formKey',
            label: t('designer.bpmn.field.formKey.label'),
            description: t(
                'designer.bpmn.field.formKey.description',
            ),
            xrefScope: 'workflow.forms',
            allowEmpty: true,
        },
        ...multiInstanceFields(t),
    ],
    serviceTask: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.serviceTask.label.label'),
            description: t('designer.bpmn.serviceTask.label.description'),
            placeholder: t('designer.bpmn.serviceTask.label.placeholder'),
            maxLength: 80,
        },
        {
            type: 'select',
            key: 'variant',
            label: t('designer.bpmn.field.variant.label'),
            description: t(
                'designer.bpmn.serviceTask.variant.description',
            ),
            options: taskVariantOptions(t),
            /**
             * `allowEmpty` stays TRUE here, unlike the other pickers --
             * NOT because an untyped task is a legitimate choice, but so
             * a legacy body that already contains one DISPLAYS honestly
             * as unset. Forcing the picker closed would make the browser
             * fall back to the first option, showing "User task" over an
             * element the model says is untyped.
             *
             * The palette can no longer CREATE one (its tiles stamp a
             * variant), and the placeholder says what happens if it is
             * left this way.
             */
            allowEmpty: true,
            placeholder: t('designer.bpmn.field.variant.placeholder'),
        },
        {
            type: 'select',
            key: 'implementation',
            label: t('designer.bpmn.field.implementation.label'),
            description: t(
                'designer.bpmn.field.implementation.description',
            ),
            xrefScope: 'workflow.handlers',
            allowEmpty: true,
        },
        ...multiInstanceFields(t),
    ],
    inclusiveGateway: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.inclusiveGateway.label.label'),
            description: t(
                'designer.bpmn.inclusiveGateway.label.description',
            ),
            placeholder: t('designer.bpmn.inclusiveGateway.label.placeholder'),
            maxLength: 80,
        },
        gatewayDirectionField(t),
    ],
    eventBasedGateway: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.eventBasedGateway.label.label'),
            description: t(
                'designer.bpmn.eventBasedGateway.label.description',
            ),
            placeholder: t('designer.bpmn.eventBasedGateway.label.placeholder'),
            maxLength: 80,
        },
    ],
    /**
     * A subprocess carries only a label. Everything that makes it a
     * scope -- which elements are inside it -- is authored by DROPPING
     * them in the container, not typed into a field here, so a
     * "children" or "parent" input would be a second, contradictory way
     * to say the same thing.
     */
    subProcess: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.subProcess.label.label'),
            description: t(
                'designer.bpmn.subProcess.label.description',
            ),
            placeholder: t('designer.bpmn.subProcess.label.placeholder'),
            maxLength: 80,
        },
        ...multiInstanceFields(t),
    ],
    /**
     * `calledElement` is the ONE field that makes a call activity work,
     * so it is a plain text input rather than a picker: the key resolves
     * at CALL time against whatever is deployed, which means a caller
     * may legitimately reference a definition that does not exist yet.
     * A dropdown of currently-deployed keys would make that legal case
     * unauthorable.
     */
    callActivity: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.callActivity.label.label'),
            description: t(
                'designer.bpmn.callActivity.label.description',
            ),
            placeholder: t('designer.bpmn.callActivity.label.placeholder'),
            maxLength: 80,
        },
        {
            type: 'text',
            key: 'calledElement',
            label: t('designer.bpmn.field.calledElement.label'),
            description: t(
                'designer.bpmn.field.calledElement.description',
            ),
            placeholder: t('designer.bpmn.field.calledElement.placeholder'),
            maxLength: 255,
        },
        ...multiInstanceFields(t),
    ],
    exclusiveGateway: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.exclusiveGateway.label.label'),
            description: t(
                'designer.bpmn.exclusiveGateway.label.description',
            ),
            placeholder: t('designer.bpmn.exclusiveGateway.label.placeholder'),
            maxLength: 80,
        },
    ],
    parallelGateway: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.parallelGateway.label.label'),
            description: t('designer.bpmn.parallelGateway.label.description'),
            maxLength: 80,
        },
        // Pre-existing authorability gap closed alongside the inclusive
        // gateway: the wire has always carried `direction` on parallel
        // gateways, but nothing surfaced it, so a converging JOIN could
        // be hand-authored yet never created or edited on the canvas.
        gatewayDirectionField(t),
    ],
    flow: [
        {
            type: 'text',
            key: 'label',
            label: t('designer.bpmn.flow.label.label'),
            description: t('designer.bpmn.flow.label.description'),
            placeholder: t('designer.bpmn.flow.label.placeholder'),
            maxLength: 80,
        },
        {
            type: 'el-expression',
            key: 'condition',
            label: t('designer.bpmn.field.condition.label'),
            description: t(
                'designer.bpmn.field.condition.description',
            ),
            placeholder: t('designer.bpmn.field.condition.placeholder'),
            elFlavour: 'workflow',
        },
        {
            type: 'boolean',
            key: 'isDefault',
            label: t('designer.bpmn.field.isDefault.label'),
            description: t(
                'designer.bpmn.field.isDefault.description',
            ),
            checkboxLabel: t('designer.bpmn.field.isDefault.checkboxLabel'),
        },
    ],
});

/**
 * Schema provider for the BPMN-Lite property panel. Its lookup is
 * variant-aware, so a `task` element carrying
 * `variant: 'userTask'` / `'serviceTask'` resolves to the variant
 * schema instead of the plain task schema.
 *
 * **Why a class with a `schemas` constructor map**: surface authors
 * that want a tenant-specific schema (additional fields, custom
 * field types) construct a provider with the extended map. Future
 * ships can layer a per-instance override (e.g. a task with
 * `extensionElements.fields` from the wire payload) without
 * changing the consumer interface.
 *
 * **What this provider does NOT do** (deferred):
 *  - **Per-element overrides** -- the engine's BPMN-Lite JSON shape
 *    can carry `extensionElements` on individual elements; later
 *    ships can layer those as instance-level extra fields on top
 *    of the kind / variant schema.
 *  - **Non-task variants** -- timer / message event variants
 *    (startEvent + timerEventDefinition, intermediateThrowEvent +
 *    messageEventDefinition, ...) follow the same variant pivot
 *    pattern but are not shipped yet. The mechanism is here;
 *    those variants land when their renderers + palette tiles do.
 */
export class BpmnLiteSchemaProvider {
    private readonly schemas: Record<string, FieldDescriptor[]>;

    /**
     * @param schemas Overrides merged over the defaults.
     * @param t       Resolves the field text. Note the order: overrides come
     *                first because they are the commoner customisation, and
     *                an override brings its own strings anyway.
     */
    constructor(
        schemas: Partial<Record<BpmnLiteSchemaKey, FieldDescriptor[]>> = {},
        private readonly t: Translator = defaultTranslator,
    ) {
        // Merge caller overrides over defaults so partial customisation
        // (e.g. "swap the task label field for a richer renderer") works
        // without replicating the whole table.
        this.schemas = { ...defaultSchemas(t), ...schemas };
    }

    /**
     * Get the field descriptor list for the given key. Returns the
     * empty array when no schema is registered.
     *
     * **Variant pivot is NOT applied here** -- this entry point is
     * still keyed on a literal {@link BpmnLiteSchemaKey}. Tests + the
     * surface API for "give me the schema for variant X" continue to
     * call this. Use {@link getSchemaForElement} when you have an
     * element + want the variant-aware dispatch.
     */
    getSchema(key: BpmnLiteSchemaKey): ReadonlyArray<FieldDescriptor> {
        return this.schemas[key] ?? [];
    }

    /**
     * variant-aware schema lookup for an element.
     *
     * Currently `task` is the only kind with declared variants; for
     * other kinds this just falls through to {@link getSchema}.
     * When a task carries `variant: 'userTask'` or
     * `variant: 'serviceTask'`, the resolved schema is the variant's
     * fields (label + variant picker + variant-specific field). A
     * task with no `variant` (or with `variant === 'task'`) gets
     * the plain task schema.
     *
     * The variant pivot is intentionally permissive: an unknown
     * variant value (e.g. `'workflowTask'` from a custom tenant
     * extension) falls back to the plain task schema. The schema
     * provider is a UI affordance, not a validator -- the engine is the
     * authoritative validator at deploy time.
     *
     * `action` is the declaration of what the service task runs, when it
     * has one: its fields follow the `implementation` picker.
     */
    getSchemaForElement(
        element: BpmnElement,
        action?: DeclaredAction,
    ): ReadonlyArray<FieldDescriptor> {
        if (element.type === 'task' && typeof element.variant === 'string') {
            if (element.variant === 'serviceTask' && callsDecisionTable(element)) {
                return withStepFields(this.getSchema('serviceTask'), this.getSchema(DECISION_TABLE_SCHEMA));
            }
            if (element.variant === 'serviceTask' && action !== undefined) {
                return withStepFields(this.getSchema('serviceTask'), actionFields(action, this.t));
            }
            if (element.variant === 'userTask' || element.variant === 'serviceTask') {
                return this.getSchema(element.variant);
            }
        }
        // Typed-event pivot -- same permissiveness as the task variant
        // pivot above: an unrecognised subtype falls back to the bare
        // kind schema (label + subtype picker) rather than rendering
        // nothing, so the author can always re-type the element.
        if (element.subtype !== undefined) {
            const keyed = `${element.type}:${element.subtype}`;
            if (this.schemas[keyed] !== undefined) {
                return this.getSchema(keyed as BpmnLiteSchemaKey);
            }
        }
        return this.getSchema(element.type satisfies BpmnLiteSchemaKey);
    }

    /** All registered kind keys -- test affordance + future tooling. */
    keys(): ReadonlyArray<string> {
        return Object.keys(this.schemas);
    }
}

/** Factory that returns the default schema set. */
export function defaultBpmnLiteSchemaProvider(
    t: Translator = defaultTranslator,
): BpmnLiteSchemaProvider {
    return new BpmnLiteSchemaProvider({}, t);
}
