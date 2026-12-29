import type { Translator } from '../i18n.js';
import type { FieldDescriptor, FieldDescriptorBase } from '../property-panel/FieldDescriptor.js';
import type { FieldContext, FieldInstance, FieldRenderer } from '../property-panel/FieldRenderer.js';
import type { ActionHost, ActionSetting, MapFields } from './declaredActions.js';
import { readMap, readSetting, sourceOf, writeMap, writeSetting } from './settingValue.js';
import type { SettingValue } from './settingValue.js';

/** A setting of a declared action; its value is the expression kept in the task's `inputs`. */
export interface ActionSettingFieldDescriptor extends FieldDescriptorBase {
    readonly type: 'action-setting';
    readonly setting: ActionSetting;
}

export interface ActionSettingFieldServices {
    readonly t: Translator;
    readonly host: ActionHost;
    /** The expression another setting of the same task holds. */
    readonly valueOf: (setting: string) => unknown;
}

type Mode = Exclude<SettingValue['mode'], 'empty'>;

/** One value: how it is said, and the control for it. */
interface ValueEditor {
    set(source: unknown): void;
    disable(disabled: boolean): void;
    destroy(): void;
}

/**
 * Draws a setting by its kind. Every value may also be a process variable or an expression, so each has a small choice
 * of how it is said; a value that is an expression already opens as one.
 */
export class ActionSettingField implements FieldRenderer {
    readonly type = 'action-setting';

    constructor(private readonly services: ActionSettingFieldServices) {}

    create(host: HTMLElement, descriptor: FieldDescriptor, context: FieldContext): FieldInstance {
        const { setting } = descriptor as unknown as ActionSettingFieldDescriptor;
        const missing = line(host, 'coolms-designer__field-missing', this.services.t('designer.bpmn.action.required'));
        const body = host.ownerDocument.createElement('div');
        host.insertBefore(body, missing);

        let kept = context.initialValue;
        const show = (): void => {
            missing.hidden = setting.required !== true || sourceOf(kept).trim() !== '';
        };
        const commit = (source: string | undefined): void => {
            kept = source;
            show();
            context.onChange(source);
        };
        const editor = setting.kind === 'map'
            ? new MapEditor(body, setting, this.services, context.readOnly, kept, commit)
            : new OneValueEditor(body, setting, this.services, context.readOnly, kept, commit, 'text');
        show();

        return {
            setValue: (value: unknown): void => {
                kept = value;
                show();
                editor.set(value);
            },
            setDisabled: (disabled: boolean): void => editor.disable(disabled),
            destroy: (): void => {
                editor.destroy();
                body.remove();
                missing.remove();
            },
        };
    }
}

/** A single value: the way it is said on the left, its control beside it. */
class OneValueEditor implements ValueEditor {
    private mode: Mode;
    private kept: string;
    private disabled: boolean;
    private destroyed = false;
    private readonly ways: HTMLSelectElement;
    private readonly slot: HTMLElement;
    private readonly name: string;
    /** The words for values chosen here. */
    private readonly words = new Map<string, string>();

    constructor(
        private readonly host: HTMLElement,
        private readonly setting: ActionSetting,
        private readonly services: ActionSettingFieldServices,
        readOnly: boolean,
        source: unknown,
        private readonly commit: (source: string | undefined) => void,
        private readonly usual: Mode,
        name: string = setting.label,
    ) {
        const doc = host.ownerDocument;
        this.disabled = readOnly;
        this.kept = sourceOf(source);
        this.mode = this.modeOf(this.kept);
        this.host.classList.add('coolms-designer__setting');

        this.ways = doc.createElement('select');
        this.ways.classList.add('coolms-designer__field-input', 'coolms-designer__setting-way');
        this.ways.setAttribute('aria-label', services.t('designer.bpmn.action.way.label', { setting: name }));
        const ways: ReadonlyArray<readonly [Mode, string]> = [
            ['text', services.t(this.wordForValue())],
            ['variable', services.t('designer.bpmn.action.way.variable')],
            ['expression', services.t('designer.bpmn.action.way.expression')],
        ];
        for (const [mode, label] of ways) this.ways.append(option(doc, mode, label));
        this.ways.value = this.mode;
        this.ways.addEventListener('change', () => {
            this.mode = this.ways.value as Mode;
            // What is shown is what the task holds: a value the chosen way cannot show is taken out of it.
            if (this.kept !== '' && this.mode !== 'expression' && this.modeOf(this.kept) !== this.mode) {
                this.kept = '';
                this.commit(undefined);
            }
            this.draw();
        });

        this.slot = doc.createElement('div');
        this.slot.classList.add('coolms-designer__setting-value');
        this.name = name;
        this.host.append(this.ways, this.slot);
        this.draw();
    }

    set(source: unknown): void {
        const next = sourceOf(source);
        if (next === this.kept) return;
        this.kept = next;
        this.mode = this.modeOf(next);
        this.ways.value = this.mode;
        this.draw();
    }

    disable(disabled: boolean): void {
        this.disabled = disabled;
        this.draw();
    }

    destroy(): void {
        this.destroyed = true;
        this.ways.remove();
        this.slot.remove();
    }

    private modeOf(source: string): Mode {
        const value = readSetting(source);
        if (value.mode === 'empty') return this.usual;
        // A text that is none of the choices would show as the first of them.
        if (value.mode === 'text' && this.setting.kind === 'choice' && !this.isChoice(value.text)) return 'expression';
        return value.mode;
    }

    private isChoice(text: string): boolean {
        return (this.setting.options ?? []).some((each) => each.value === text);
    }

    private wordForValue(): string {
        const words: Readonly<Record<string, string>> = {
            choice: 'designer.bpmn.action.way.choice',
            file: 'designer.bpmn.action.way.file',
            folder: 'designer.bpmn.action.way.folder',
        };
        return words[this.setting.kind] ?? 'designer.bpmn.action.way.text';
    }

    private write(value: SettingValue): void {
        const source = writeSetting(value);
        if (source === undefined && value.mode === 'variable' && value.name.trim() !== '') {
            // A name the expression cannot carry: the field goes back to what the task holds.
            this.draw();
            return;
        }
        this.kept = source ?? '';
        this.commit(source);
    }

    private draw(): void {
        this.ways.disabled = this.disabled;
        this.slot.replaceChildren();
        const value = readSetting(this.kept);
        if (this.mode === 'expression') {
            this.input(this.kept, 'designer.bpmn.action.expression.placeholder', (source) =>
                this.write({ mode: 'expression', source })).classList.add('coolms-designer__field-el-expression');
        } else if (this.mode === 'variable') {
            this.input(value.mode === 'variable' ? value.name : '', 'designer.bpmn.action.variable.placeholder', (name) =>
                this.write({ mode: 'variable', name }));
        } else {
            const text = value.mode === 'text' ? value.text : '';
            if (this.setting.kind === 'choice') this.choice(text);
            else if (!this.isChosenThroughHost()) this.input(text, null, (next) => this.write({ mode: 'text', text: next }));
            else if (this.setting.kind === 'folder') this.folder(text);
            else this.chosen(text);
        }
    }

    private isChosenThroughHost(): boolean {
        return (this.setting.kind === 'file' || this.setting.kind === 'folder') && this.services.host.choose !== undefined;
    }

    private input(value: string, placeholder: string | null, take: (value: string) => void): HTMLInputElement {
        const input = this.slot.ownerDocument.createElement('input');
        input.type = 'text';
        input.classList.add('coolms-designer__field-input');
        input.value = value;
        input.disabled = this.disabled;
        input.setAttribute('aria-label', this.name);
        if (placeholder !== null) input.placeholder = this.services.t(placeholder);
        input.addEventListener('change', () => take(input.value));
        this.slot.append(input);
        return input;
    }

    private choice(value: string): void {
        const doc = this.slot.ownerDocument;
        const select = doc.createElement('select');
        select.classList.add('coolms-designer__field-input', 'coolms-designer__field-select');
        select.setAttribute('aria-label', this.name);
        select.append(option(doc, '', this.services.t('designer.bpmn.action.choice.none')));
        for (const each of this.setting.options ?? []) select.append(option(doc, each.value, each.label));
        select.value = value;
        select.disabled = this.disabled;
        select.addEventListener('change', () => this.write({ mode: 'text', text: select.value }));
        this.slot.append(select);
    }

    /** A folder is kept by its path, so it can be typed too, also with a process value in it that no folder bears yet. */
    private folder(path: string): void {
        const input = this.input(path, null, (next) => this.write({ mode: 'text', text: next }));
        this.slot.append(this.chooser(() => input.value));
    }

    /** The words for what was chosen, a button that asks the host for another, and one that takes it away. */
    private chosen(value: string): void {
        const { t, host } = this.services;
        const doc = this.slot.ownerDocument;
        const shown = doc.createElement('span');
        shown.classList.add('coolms-designer__setting-chosen');
        const words = this.words.get(value);
        shown.textContent = value === '' ? t('designer.bpmn.action.nothing') : (words ?? value);
        this.slot.append(shown, this.chooser(() => value));
        if (value === '') return;
        const clear = button(doc, t('designer.bpmn.action.clear'), this.disabled);
        clear.setAttribute('aria-label', t('designer.bpmn.action.clearFor', { setting: this.name }));
        clear.addEventListener('click', () => {
            this.write({ mode: 'text', text: '' });
            this.draw();
        });
        this.slot.append(clear);
        if (words !== undefined) return;
        void host.describe?.(this.setting, value).then((found) => {
            if (!shown.isConnected) return;
            shown.textContent = found ?? t('designer.bpmn.action.notFound', { value });
        }, () => undefined);
    }

    private chooser(current: () => string): HTMLButtonElement {
        const { t, host } = this.services;
        const choose = button(this.slot.ownerDocument, t('designer.bpmn.action.choose'), this.disabled);
        choose.setAttribute('aria-label', t('designer.bpmn.action.chooseFor', { setting: this.name }));
        choose.addEventListener('click', () => {
            void host.choose?.(this.setting, current()).then((next) => {
                if (next === null || this.destroyed || !choose.isConnected) return;
                this.words.set(next.value, next.label);
                this.write({ mode: 'text', text: next.value });
                this.draw();
            }, () => undefined);
        });
        return choose;
    }
}

/** A map: a line for each field, those the host lists and those that are filled already, and one to add another. */
class MapEditor implements ValueEditor {
    private kept: string;
    private disabled: boolean;
    private address: string | null | undefined;
    private listed: MapFields = { fields: [] };
    private added: string[] = [];
    private rows: ValueEditor[] = [];
    private destroyed = false;

    constructor(
        private readonly host: HTMLElement,
        private readonly setting: ActionSetting,
        private readonly services: ActionSettingFieldServices,
        readOnly: boolean,
        source: unknown,
        private readonly commit: (source: string | undefined) => void,
    ) {
        this.disabled = readOnly;
        this.kept = sourceOf(source);
        this.host.classList.add('coolms-designer__setting-map');
        this.follow();
        this.draw();
    }

    set(source: unknown): void {
        const next = sourceOf(source);
        const isOther = next !== this.kept;
        this.kept = next;
        if (this.follow() || isOther) this.draw();
    }

    disable(disabled: boolean): void {
        this.disabled = disabled;
        this.draw();
    }

    destroy(): void {
        this.destroyed = true;
        for (const row of this.rows) row.destroy();
        this.host.replaceChildren();
    }

    /** Asks for the fields again when the settings their address names have changed; whether they have. */
    private follow(): boolean {
        const address = this.fieldsAddress();
        if (address === this.address) return false;
        this.address = address;
        this.listed = { fields: [] };
        const { fieldsAt } = this.services.host;
        if (address === null || fieldsAt === undefined) return true;
        const take = (listed: MapFields): void => {
            if (this.destroyed || this.address !== address) return;
            this.listed = listed;
            this.draw();
        };
        fieldsAt.call(this.services.host, address).then(take, () =>
            take({ fields: [], note: this.services.t('designer.bpmn.action.map.unread') }));
        return true;
    }

    /** `fieldsFrom` with its braces filled; null while a setting it names is empty or no plain text. */
    private fieldsAddress(): string | null {
        let isWhole = this.setting.fieldsFrom !== undefined;
        const address = (this.setting.fieldsFrom ?? '').replace(/\{([^{}]+)\}/g, (_, name: string) => {
            const value = readSetting(this.services.valueOf(name));
            if (value.mode !== 'text') isWhole = false;
            return value.mode === 'text' ? encodeURIComponent(value.text) : '';
        });
        return isWhole ? address : null;
    }

    private draw(): void {
        for (const row of this.rows) row.destroy();
        this.rows = [];
        this.host.replaceChildren();
        const { t } = this.services;
        const entries = readMap(this.kept);
        if (entries === null) {
            // Written by hand as something else than a list of fields: shown as it is.
            const whole = this.host.ownerDocument.createElement('div');
            this.host.append(whole);
            this.rows.push(new OneValueEditor(
                whole, { ...this.setting, kind: 'text' }, this.services, this.disabled, this.kept,
                (source) => this.take(source), 'expression',
            ));
            return;
        }
        const filled = new Map(entries.map((entry) => [entry.name, entry.source]));
        const labels = new Map(this.listed.fields.map((field) => [field.name, field.label]));
        for (const name of new Set([...labels.keys(), ...filled.keys(), ...this.added])) {
            this.row(name, labels.get(name) ?? name, filled);
        }
        if (this.listed.note !== undefined) line(this.host, 'coolms-designer__field-empty', this.listed.note);
        else if (labels.size === 0 && this.setting.fieldsFrom !== undefined && this.address === null) {
            line(this.host, 'coolms-designer__field-empty', t('designer.bpmn.action.map.waits'));
        }
        if (!this.disabled) this.adder(new Set([...labels.keys(), ...filled.keys(), ...this.added]));
    }

    private row(name: string, label: string, filled: Map<string, string>): void {
        const doc = this.host.ownerDocument;
        const row = doc.createElement('div');
        row.classList.add('coolms-designer__setting-row');
        row.setAttribute('data-map-field', name);
        const words = doc.createElement('span');
        words.classList.add('coolms-designer__setting-row-label');
        words.textContent = label;
        if (label !== name) words.title = name;
        const value = doc.createElement('div');
        row.append(words, value);
        this.host.append(row);
        this.rows.push(new OneValueEditor(
            value, { name, label, kind: 'text' }, this.services, this.disabled, filled.get(name),
            (source) => {
                const next = new Map(filled);
                if (source === undefined) next.delete(name);
                else next.set(name, source);
                // The other rows go on from what this one wrote.
                filled.clear();
                next.forEach((each, field) => filled.set(field, each));
                this.take(writeMap([...next].map(([field, each]) => ({ name: field, source: each }))));
            },
            'variable', label,
        ));
    }

    private adder(known: ReadonlySet<string>): void {
        const { t } = this.services;
        const doc = this.host.ownerDocument;
        const input = doc.createElement('input');
        input.type = 'text';
        input.classList.add('coolms-designer__field-input', 'coolms-designer__setting-add');
        input.placeholder = t('designer.bpmn.action.map.add');
        input.setAttribute('aria-label', t('designer.bpmn.action.map.add'));
        input.addEventListener('change', () => {
            const name = input.value.trim();
            if (name === '' || known.has(name)) return;
            this.added.push(name);
            this.draw();
        });
        this.host.append(input);
    }

    private take(source: string | undefined): void {
        this.kept = source ?? '';
        this.commit(source);
    }
}

function option(doc: Document, value: string, label: string): HTMLOptionElement {
    const element = doc.createElement('option');
    element.value = value;
    element.textContent = label;
    return element;
}

function button(doc: Document, label: string, disabled: boolean): HTMLButtonElement {
    const element = doc.createElement('button');
    element.type = 'button';
    element.classList.add('coolms-designer__setting-button');
    element.textContent = label;
    element.disabled = disabled;
    return element;
}

function line(host: HTMLElement, className: string, text: string): HTMLParagraphElement {
    const element = host.ownerDocument.createElement('p');
    element.classList.add(className);
    element.textContent = text;
    host.append(element);
    return element;
}
