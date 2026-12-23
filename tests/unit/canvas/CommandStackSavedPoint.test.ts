import { describe, expect, it } from 'vitest';
import { CommandStack, type Command } from '../../../src/canvas/CommandStack.js';

const step = (label: string): Command => ({ label, apply: () => undefined, revert: () => undefined });

describe('CommandStack saved point', () => {
    it('a fresh stack is at its saved point; a command moves off it, undoing it comes back', () => {
        const s = new CommandStack();
        expect(s.atSavedPoint).toBe(true);
        s.execute(step('a'));
        expect(s.atSavedPoint).toBe(false);
        s.undo();
        expect(s.atSavedPoint).toBe(true);
        s.redo();
        expect(s.atSavedPoint).toBe(false);
    });

    it('marking saved moves the point; undo past it and redo back to it', () => {
        const s = new CommandStack();
        s.execute(step('a'));
        s.execute(step('b'));
        s.markSaved();
        expect(s.atSavedPoint).toBe(true);
        s.undo();
        expect(s.atSavedPoint).toBe(false);
        s.redo();
        expect(s.atSavedPoint).toBe(true);
        s.execute(step('c'));
        expect(s.atSavedPoint).toBe(false);
    });

    it('a new command over an undone saved state makes it unreachable', () => {
        const s = new CommandStack();
        s.execute(step('a'));
        s.markSaved();
        s.undo();
        s.execute(step('b'));
        expect(s.atSavedPoint).toBe(false);
        s.undo();
        expect(s.atSavedPoint).toBe(false);
    });

    it('the saved state falling off a full history is unreachable, the empty stack included', () => {
        const s = new CommandStack({ limit: 2 });
        s.execute(step('a'));
        s.execute(step('b'));
        s.execute(step('c'));
        s.undo();
        s.undo();
        expect(s.canUndo).toBe(false);
        expect(s.atSavedPoint).toBe(false);
    });

    it('clear (a model loaded) is the saved point again, and marking saved tells the listeners', () => {
        const s = new CommandStack();
        let changes = 0;
        s.onChange(() => (changes += 1));
        s.execute(step('a'));
        s.markSaved();
        expect(changes).toBe(2);
        s.execute(step('b'));
        s.clear();
        expect(s.atSavedPoint).toBe(true);
    });
});

describe('CommandStack save point: a save answered after the work went on', () => {
    it('a command made while the save ran is unsaved; undoing it comes back to what was saved', () => {
        const s = new CommandStack();
        s.execute(step('a'));
        const sent = s.savePoint();
        s.execute(step('b'));
        s.markSaved(sent);
        expect(s.atSavedPoint).toBe(false);
        s.undo();
        expect(s.atSavedPoint).toBe(true);
        s.undo();
        expect(s.atSavedPoint).toBe(false);
    });

    it('nothing done meanwhile: the present state is saved', () => {
        const s = new CommandStack();
        s.execute(step('a'));
        const sent = s.savePoint();
        s.markSaved(sent);
        expect(s.atSavedPoint).toBe(true);
    });

    it('the state sent was undone meanwhile: unsaved, and redo comes back to it', () => {
        const s = new CommandStack();
        s.execute(step('a'));
        s.execute(step('b'));
        const sent = s.savePoint();
        s.undo();
        s.markSaved(sent);
        expect(s.atSavedPoint).toBe(false);
        s.redo();
        expect(s.atSavedPoint).toBe(true);
    });

    it('undone and replaced by another command meanwhile: no undo or redo is the saved state', () => {
        const s = new CommandStack();
        s.execute(step('a'));
        const sent = s.savePoint();
        s.undo();
        s.execute(step('b'));
        s.markSaved(sent);
        expect(s.atSavedPoint).toBe(false);
        s.undo();
        expect(s.atSavedPoint).toBe(false);
    });

    it('an empty history that was sent is not the empty history left when a full one lost its first commands', () => {
        const s = new CommandStack({ limit: 1 });
        const sent = s.savePoint();
        s.execute(step('a'));
        s.execute(step('b'));
        s.markSaved(sent);
        s.undo();
        expect(s.canUndo).toBe(false);
        expect(s.atSavedPoint).toBe(false);
    });

    it('the save of a model no longer open says nothing about the one that is', () => {
        const s = new CommandStack();
        s.execute(step('a'));
        const sent = s.savePoint();
        s.clear();
        s.execute(step('b'));
        s.markSaved(sent);
        expect(s.atSavedPoint).toBe(false);
        s.undo();
        expect(s.atSavedPoint).toBe(true);
    });
});
