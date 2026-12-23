import assert from 'node:assert/strict';
import test from 'node:test';
import { nearestBoundary } from './ai-position.js';

function row(line, top, bottom) {
    return { dataset: { line }, getBoundingClientRect: () => ({ top, bottom }) };
}

test('drop edges use source numbers even for scrolled, wrapped and blank rows', () => {
    const rows = [row('51', -40, 80), row('52', 80, 106), row('53', 106, 132)];
    assert.deepEqual(nearestBoundary(rows, 19), { line: 50, y: -40 });
    assert.deepEqual(nearestBoundary(rows, 21), { line: 51, y: 80 });
    assert.deepEqual(nearestBoundary(rows, 85), { line: 51, y: 80 });
    assert.deepEqual(nearestBoundary(rows, 102), { line: 52, y: 106 });
    assert.deepEqual(nearestBoundary(rows, 126), { line: 53, y: 132 });
});

test('a single line has both start and end drop positions', () => {
    const rows = [row('1', 10, 40)];
    assert.deepEqual(nearestBoundary(rows, 0), { line: 0, y: 10 });
    assert.deepEqual(nearestBoundary(rows, 42), { line: 1, y: 40 });
});

test('empty panes and note edge hints are not source lines', () => {
    assert.equal(nearestBoundary([], 10), null);
    assert.equal(nearestBoundary([row(undefined, 0, 25)], 12), null);
});
