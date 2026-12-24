import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, compareWords, describeChange } from './conflict-diff.js';

test('adding a section does not change the paragraphs shifted below it', () => {
    const original = 'Intro\n\nFirst.\n\nSecond.\n\nThird.';
    const edited = original.replace('First.', 'New paragraph.\n\nFirst.');
    const diff = compareVersions(edited, original);
    assert.deepEqual(diff.changes, [{ mine: 2, mineEnd: 4, drive: 2, driveEnd: 2 }]);
    assert.equal(diff.moved.mine.size, 0);
});

test('moving an unchanged section pairs its original and new locations', () => {
    const diff = compareVersions('A\nB\nC\nD\n\nHeading\nParagraph', 'Heading\nParagraph\n\nA\nB\nC\nD');
    assert.equal(diff.moved.mine.get(5), 0);
    assert.equal(diff.moved.drive.get(1), 6);
    assert.equal(diff.moved.mine.size, 2);
});

test('extra copies of a repeated line are additions, not moves', () => {
    const diff = compareVersions('A\nB\nA\nC\nA', 'A\nB\nC\nA');
    assert.equal(diff.moved.mine.size, 0);
    assert.deepEqual(diff.changes, [{ mine: 2, mineEnd: 3, drive: 2, driveEnd: 2 }]);
});

test('short edits highlight only changed words and punctuation', () => {
    const { mine, drive } = compareWords('Meet Zoë on Friday!', 'Meet Zoë on Monday.');
    const edits = spans => spans.filter(s => s.changed).map(s => s.text);
    assert.deepEqual(edits(mine), ['Friday!']);
    assert.deepEqual(edits(drive), ['Monday.']);
});

test('hard wrapping changes only whitespace and preserves the full passage', () => {
    const mine = 'First line here\nthen more words.';
    const drive = 'First line\nhere then more words.';
    const parts = compareWords(mine, drive);
    for (const [side, original] of [[parts.mine, mine], [parts.drive, drive]]) {
        assert.equal(side.map(s => s.text).join(''), original);
        assert.ok(side.filter(s => s.changed).every(s => !s.text.trim()));
    }
});

test('empty notes, tabs, final newlines and CRLF are handled explicitly', () => {
    assert.deepEqual(compareVersions('x\r\ny', 'x\ny').changes, []);
    assert.equal(compareVersions('', 'x').changes[0].mineEnd, 0);
    assert.equal(compareVersions('x\n', 'x').changes[0].mine, 1);
    assert.equal(compareVersions('\tx', ' x').changes.length, 1);
});

test('large insertions and later changes stay separate even among repeated lines', () => {
    const drive = Array.from({ length: 5000 }, (_, i) => 'paragraph ' + i);
    const mine = drive.slice();
    mine[4100] = 'a later edit';
    mine.splice(14, 0, ...Array(600).fill('added'));
    const diff = compareVersions(mine.join('\n'), drive.join('\n'));
    assert.equal(diff.changes.length, 2);
    assert.equal(diff.changes[1].mine, 4700);
    const repeated = 'same\n'.repeat(3000);
    const other = compareVersions('first\n' + repeated + 'end', 'new\n' + repeated + 'last');
    assert.equal(other.changes.length, 2);
    assert.equal(other.moved.mine.size, 0);
});

test('an edit beside a moved section still highlights only the changed word', () => {
    const diff = compareVersions('A\nB\nC\nMeet on Friday\nMoved section', 'Moved section\nA\nB\nC\nMeet on Tuesday');
    const last = describeChange(diff, diff.changes.at(-1));
    assert.equal(last.kind, 'Moved and edited');
    assert.deepEqual(last.mine.filter(part => part.changed).map(part => part.text), ['Friday']);
    assert.equal(last.mine.at(-1).movedTo, 0);
});

test('renderable spans reconstruct both versions exactly, including repeated lines and blank space', () => {
    const samples = ['', ' ', '\n', 'A\nB\nC', 'C\n\nA\nB\n', 'B\n\nA\nB\nC', 'A new line\nB\n\t\nA', '日 🌱\n# C\n\n'];
    for (const mine of samples) for (const drive of samples) {
        const diff = compareVersions(mine, drive);
        for (const side of ['mine', 'drive']) {
            const reconstructed = [];
            let next = 0;
            for (const gap of diff.changes) {
                reconstructed.push(...diff[side].slice(next, gap[side]));
                const parts = describeChange(diff, gap)[side];
                next = gap[side + 'End'];
                if (next > gap[side]) reconstructed.push(parts.map(p => p.text).join(''));
            }
            reconstructed.push(...diff[side].slice(next));
            assert.equal(reconstructed.join('\n'), side === 'mine' ? mine : drive);
        }
    }
});
