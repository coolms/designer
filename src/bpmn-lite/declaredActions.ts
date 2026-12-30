import { Emitter } from '../internal/Emitter.js';

/**
 * An action a service task may run, as its owner declares it. The host hands the declarations over; the designer
 * draws a tile and a form from them and knows nothing of what an action is about.
 */
export interface DeclaredAction {
    /** The task's `implementation`. */
    readonly key: string;
    readonly label: string;
    readonly description?: string;
    /** The heading its tile stands under; without one it follows the tiles that have none. */
    readonly group?: string;
    /** Class names of an icon font the host has loaded; without them the tile shows the service task's shape. */
    readonly iconClass?: string;
    readonly settings: ReadonlyArray<ActionSetting>;
    readonly outputs: ReadonlyArray<ActionOutput>;
}

/** One field of an action's form, kept in the task's `inputs` under `name`. */
export interface ActionSetting {
    readonly name: string;
    readonly label: string;
    /** `text`, `choice`, `file`, `folder` or `map`; a kind this version does not know is edited as text. */
    readonly kind: string;
    readonly required?: boolean;
    readonly help?: string;
    /** `choice`: what may be chosen, in this order. */
    readonly options?: ReadonlyArray<{ readonly value: string; readonly label: string }>;
    /** `file`: the endings that fit, without the dot. */
    readonly extensions?: ReadonlyArray<string>;
    /** `map`: where its fields are listed, with the name of another setting in braces: `/things/{thingId}/fields`. */
    readonly fieldsFrom?: string;
}

/** One value an action gives back, which the task may save as a process variable. */
export interface ActionOutput {
    readonly name: string;
    readonly label: string;
    readonly help?: string;
}

/** What a person chose: the value the task keeps, and the words that stand for it. */
export interface ChosenValue {
    readonly value: string;
    readonly label: string;
}

/** The fields of a map; `note` says in words why there are none, or not all. */
export interface MapFields {
    readonly fields: ReadonlyArray<{ readonly name: string; readonly label: string }>;
    readonly note?: string;
}

/**
 * What the designer asks its host, since it can draw neither a file picker nor read a list from a server. Each
 * question is optional: without an answer a file or a folder is a plain text field, and a map's fields are typed.
 */
export interface ActionHost {
    /** Lets the person choose a file or a folder; null when they chose none. A folder may also be typed. */
    choose?(setting: ActionSetting, current: string): Promise<ChosenValue | null>;
    /** The words for a value that is already kept; null when it is not found. */
    describe?(setting: ActionSetting, value: string): Promise<string | null>;
    /** The fields listed at the address `fieldsFrom` gives once its braces are filled. */
    fieldsAt?(address: string): Promise<MapFields>;
}

interface DeclaredActionsEvents extends Record<string, unknown> {
    change: undefined;
}

/**
 * The declared actions of one editor. The palette and the property panel read the same list and follow it, so a host
 * may hand it over after both are drawn.
 */
export class DeclaredActions {
    private items: ReadonlyArray<DeclaredAction> = [];
    private readonly emitter = new Emitter<DeclaredActionsEvents>();

    constructor(actions: ReadonlyArray<DeclaredAction> = []) {
        this.items = [...actions];
    }

    get all(): ReadonlyArray<DeclaredAction> {
        return this.items;
    }

    find(key: string | undefined): DeclaredAction | undefined {
        return key === undefined ? undefined : this.items.find((action) => action.key === key);
    }

    replace(actions: ReadonlyArray<DeclaredAction>): void {
        this.items = [...actions];
        this.emitter.emit('change', undefined);
    }

    onChange(listener: () => void): () => void {
        return this.emitter.on('change', listener);
    }

    dispose(): void {
        this.emitter.dispose();
    }
}
