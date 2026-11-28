import assert from 'node:assert/strict';
import test from 'node:test';
import { changeSelectedListIndent, copySelectedListItems, dateSelectedListItems, listSelectionAvailability, listSelectionSignature } from './list-selection.js';
import { plainListDepthFromIndent, plainListIndentForDepth, serializePlainList, splitMarkdownBlocks } from './markdown.js';

const item = (text, depth = 0, extra = {}) => ({ id: text, text, indent: plainListIndentForDepth(depth), marker: '-', checked: null, ...extra });
const depths = items => items.map(it => plainListDepthFromIndent(it.indent));

test('batch indent moves each selected row independently and skips the maximum', () => {
    const items = [item('Parent'), item('Unselected child', 1), item('Nested', 2), item('Deepest', 4)];
    const selected = new Set([3, 0, 2]);
    assert.equal(changeSelectedListIndent(items, selected, 1), 2);
    assert.deepEqual(depths(items), [1, 1, 3, 4]);
    assert.deepEqual(items.map(it => it.text), ['Parent', 'Unselected child', 'Nested', 'Deepest']);
    const reparsed = splitMarkdownBlocks(serializePlainList({ items })).find(block => block.type === 'plainlist');
    assert.deepEqual(depths(reparsed.items), [1, 1, 3, 4]);
});

test('batch outdent skips roots without blocking nested selections', () => {
    const items = [item('Root'), item('Child', 1), item('Deep', 4)];
    const selected = new Set([0, 2]);
    assert.equal(changeSelectedListIndent(items, selected, -1), 1);
    assert.deepEqual(depths(items), [0, 1, 3]);
    assert.equal(changeSelectedListIndent(items, new Set(), 1), 0);
    assert.equal(changeSelectedListIndent(items, selected, 7), 0);
});

test('availability reflects mixed limits, no selection and flat ranked lists', () => {
    const items = [item('Root'), item('Deep', 4)];
    assert.deepEqual(listSelectionAvailability(items, new Set()), { count: 0, indent: false, outdent: false, date: false });
    assert.equal(listSelectionAvailability(items, new Set([0])).outdent, false);
    assert.equal(listSelectionAvailability(items, new Set([1])).indent, false);
    assert.deepEqual(listSelectionAvailability(items, new Set([0, 1])), { count: 2, indent: true, outdent: true, date: true });
    assert.deepEqual(listSelectionAvailability(items, new Set([0, 1]), 'custom'), { count: 2, indent: false, outdent: false, date: true });
});

test('batch date only adds missing tags and preserves existing dates and AI tags', () => {
    const items = [item('New {{ai}}'), item('Old {{date:2025-01-02}}'), item('Untouched')];
    const selected = new Set([1, 0]);
    assert.equal(dateSelectedListItems(items, selected, '{{date:2026-11-28}}'), 1);
    assert.deepEqual(items.map(it => it.text), ['New {{ai}} {{date:2026-11-28}}', 'Old {{date:2025-01-02}}', 'Untouched']);
    assert.equal(dateSelectedListItems(items, selected, '{{date:2026-11-29}}'), 0);
    assert.equal(listSelectionAvailability(items, selected).date, false);
});

test('copy follows document order, includes only selected rows once, and preserves tasks/nesting/tags', () => {
    const items = [item('Parent', 1, { checked: false }), item('Child {{ai}}', 2, { checked: true }), item('Excluded', 2), item('Other {{date:2026-11-28}}', 1)];
    assert.equal(copySelectedListItems(items, new Set([3, 1, 0])), '- [ ] Parent\n  - [x] Child {{ai}}\n- Other {{date:2026-11-28}}');
    assert.equal(copySelectedListItems(items, new Set()), '');
});

test('copy preserves ordered item numbers and multiline continuations', () => {
    const items = [item('First', 0, { marker: '1)' }), item('Second\ncontinuation', 0, { marker: '2)' }), item('Third', 0, { marker: '3)' })];
    assert.equal(copySelectedListItems(items, new Set([2, 1])), '2) Second\n  continuation\n3) Third');
    assert.equal(copySelectedListItems([{ id: 'a', text: 'Ranked', tags: ['work'] }, { id: 'b', text: 'Second' }], new Set([1, 0]), 'custom'), '1. Ranked (work)\n2. Second');
});

test('selection survives identical reparsing but detects content/order/marker changes', () => {
    const items = [item('A'), item('B')];
    const signature = listSelectionSignature(items, 'plain');
    assert.equal(listSelectionSignature(items.map(it => ({ ...it, id: `${it.id}-new` })), 'plain'), signature);
    assert.notEqual(listSelectionSignature([...items].reverse(), 'plain'), signature);
    assert.notEqual(listSelectionSignature([items[0], { ...items[1], marker: '*' }], 'plain'), signature);
    assert.notEqual(listSelectionSignature([items[0], { ...items[1], text: 'Changed' }], 'plain'), signature);
});
