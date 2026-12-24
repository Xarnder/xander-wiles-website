import test from 'node:test';
import assert from 'node:assert/strict';
import { findAllMatches, matchIndexFromCaret, replaceMatches } from './search.js';

test('literal queries and replacements preserve Markdown, regex symbols and dollars', () => {
    const source = '😀 [a](b.*) [a](B.*)';
    const matches = findAllMatches(source, '[a](b.*)');
    assert.equal(matches.length, 2);
    assert.equal(findAllMatches(source, '[a](b.*)', { caseSensitive: true }).length, 1);
    assert.equal(replaceMatches(source, matches, '$1 $&').text, '😀 $1 $& $1 $&');
});

test('whole words respect Unicode letters, combining marks, digits and underscores', () => {
    const source = '猫cat cat猫 cat_ cat4 CAT cat\u0301 (cat)';
    const matches = findAllMatches(source, 'cat', { wholeWord: true });
    assert.deepEqual(matches.map(({ start, end }) => source.slice(start, end)), ['CAT', 'cat']);
});

test('replace once targets the chosen occurrence and advances past inserted text', () => {
    const source = 'abc abc abc';
    const matches = findAllMatches(source, 'abc');
    const result = replaceMatches(source, matches, 'abc abc', 1);
    assert.deepEqual(result, { text: 'abc abc abc abc', count: 1, caret: 11 });
    assert.equal(matchIndexFromCaret(findAllMatches(result.text, 'abc'), result.caret), 3);
    assert.equal(matchIndexFromCaret(matches, source.length), 0);
});

test('replace all uses non-overlapping original offsets and skips unchanged text', () => {
    assert.equal(replaceMatches('aaaaa', findAllMatches('aaaaa', 'aa'), 'aaa').text, 'aaaaaaa');
    const source = 'A a A';
    const result = replaceMatches(source, findAllMatches(source, 'a'), 'a');
    assert.equal(result.count, 2);
    assert.equal(result.text, 'a a a');
});

test('multiline matches can be removed or expanded, and empty searches do nothing', () => {
    const source = 'x\nxx\nx';
    const matches = findAllMatches(source, 'x\nx');
    assert.equal(replaceMatches(source, matches, '').text, '');
    assert.equal(replaceMatches(source, matches, 'z\n').text, 'z\nz\n');
    assert.equal(replaceMatches(source, findAllMatches(source, ''), 'oops').text, source);
    assert.equal(matchIndexFromCaret([], 0), -1);
});
