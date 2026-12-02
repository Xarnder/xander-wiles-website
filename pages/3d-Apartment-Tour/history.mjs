import { captureTransform, restoreTransform } from './placement.mjs';

function capture(root) {
  return { ...captureTransform(root), visible: root.visible };
}

function unchanged(before, after) {
  return before.visible === after.visible && ['position', 'quaternion', 'scale'].every(key =>
    before[key].every((value, index) => Math.abs(value - after[key][index]) < 1e-10));
}

/** Stores transform snapshots and reversible object additions as complete actions. */
export class EditHistory {
  constructor(limit = 100) {
    this.limit = limit;
    this.clear();
  }

  get canUndo() { return !this.pending && this.past.length > 0; }
  get canRedo() { return !this.pending && this.future.length > 0; }

  begin(roots, label) {
    this.pending = { label, changes: roots.map(root => ({ root, before: capture(root) })) };
  }

  commit() {
    if (!this.pending) return;
    const entry = this.pending;
    this.pending = null;
    entry.changes = entry.changes.map(change => ({ ...change, after: capture(change.root) }))
      .filter(change => !unchanged(change.before, change.after));
    // Clicking a handle without moving it must not consume a step or erase redo.
    if (!entry.changes.length) return;
    this.push(entry);
  }

  recordAddition(roots, label, { add, remove, dispose }) {
    if (this.pending) throw new Error('Finish the current edit before adding objects.');
    if (roots.length) this.push({ kind: 'addition', label, changes: roots.map(root => ({ root })), add, remove, dispose });
  }

  release(entry) {
    if (entry?.kind === 'addition') for (const change of entry.changes) entry.dispose(change.root);
  }

  push(entry) {
    this.past.push(entry);
    if (this.past.length > this.limit) this.release(this.past.shift());
    for (const future of this.future) this.release(future);
    this.future = [];
  }

  undo() { return this.apply(this.past, this.future, 'before'); }
  redo() { return this.apply(this.future, this.past, 'after'); }

  apply(from, to, side) {
    if (this.pending || !from.length) return null;
    const entry = from.pop();
    for (const change of entry.changes) {
      if (entry.kind === 'addition') entry[side === 'before' ? 'remove' : 'add'](change.root);
      else {
        restoreTransform(change.root, change[side]);
        change.root.visible = change[side].visible;
      }
    }
    to.push(entry);
    return entry.label;
  }

  forget(root) {
    // Removed models release their GPU resources, so history cannot retain them.
    for (const stack of ['past', 'future']) {
      this[stack] = this[stack].map(entry => ({ ...entry, changes: entry.changes.filter(change => change.root !== root) }))
        .filter(entry => entry.changes.length);
    }
    if (this.pending) {
      this.pending.changes = this.pending.changes.filter(change => change.root !== root);
      if (!this.pending.changes.length) this.pending = null;
    }
  }

  clear() {
    for (const entry of [...(this.past || []), ...(this.future || [])]) this.release(entry);
    this.past = [];
    this.future = [];
    this.pending = null;
  }
}
