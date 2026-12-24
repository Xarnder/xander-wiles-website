import { normalizeEditorText } from './editor.js';

// Find an ordered sequence of matching content, independent of line numbers.
// Hunt–Szymanski keeps only the best ending position for each subsequence length.
function matches(a, b, meaningful) {
    const pairs = [];
    let start = 0;
    let endA = a.length;
    let endB = b.length;
    while (start < endA && start < endB && a[start] === b[start]) {
        pairs.push([start, start]);
        start++;
    }
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
        endA--;
        endB--;
    }
    const positions = new Map();
    for (let j = start; j < endB; j++) {
        if (!meaningful(b[j])) continue;
        if (!positions.has(b[j])) positions.set(b[j], []);
        positions.get(b[j]).push(j);
    }

    // Bound work for repetitive documents. Anchor rare content first, then
    // recover matching runs between anchors without a quadratic matrix.
    const limit = Math.max(1, Math.floor(400000 / Math.max(1, endA - start)));
    const tails = [];
    for (let i = start; i < endA; i++) {
        const indices = positions.get(a[i]);
        if (!indices || indices.length > limit) continue;
        for (let k = indices.length - 1; k >= 0; k--) {
            const j = indices[k];
            let lo = 0;
            let hi = tails.length;
            while (lo < hi) {
                const mid = (lo + hi) >>> 1;
                if (tails[mid].j < j) lo = mid + 1;
                else hi = mid;
            }
            if (tails[lo]?.j !== j) tails[lo] = { i, j, prev: tails[lo - 1] };
        }
    }
    const anchors = [];
    for (let node = tails.at(-1); node; node = node.prev) anchors.push(node);
    let x = start;
    let y = start;
    function fill(i, j) {
        while (x < i && y < j && a[x] === b[y]) pairs.push([x++, y++]);
        let suffix = 0;
        while (x < i - suffix && y < j - suffix && a[i - suffix - 1] === b[j - suffix - 1]) suffix++;
        // A run of common lines can sit between two unrelated edits and
        // have no rare anchor at all. Match them in order, once per occurrence.
        while (x < i - suffix && y < j - suffix) {
            if (a[x] === b[y]) {
                pairs.push([x++, y++]);
                continue;
            }
            const options = positions.get(a[x]);
            if (options && options.length > limit) {
                let lo = 0;
                let hi = options.length;
                while (lo < hi) {
                    const mid = (lo + hi) >>> 1;
                    if (options[mid] < y) lo = mid + 1;
                    else hi = mid;
                }
                if (options[lo] < j - suffix) {
                    y = options[lo];
                    continue;
                }
            }
            x++;
        }
        for (let n = suffix; n > 0; n--) pairs.push([i - n, j - n]);
    }
    for (const { i, j } of anchors.reverse()) {
        fill(i, j);
        pairs.push([i, j]);
        x = i + 1;
        y = j + 1;
    }
    fill(endA, endB);
    while (endA < a.length) pairs.push([endA++, endB++]);
    return pairs;
}

function gaps(a, b, meaningful) {
    const changes = [];
    let mine = 0;
    let drive = 0;
    const pairs = matches(a, b, meaningful);
    pairs.push([a.length, b.length]);
    for (const [i, j] of pairs) {
        if (mine < i || drive < j) changes.push({ mine, drive, mineEnd: i, driveEnd: j });
        mine = i + 1;
        drive = j + 1;
    }
    return changes;
}

// Keep punctuation, Markdown syntax, spacing and hard wraps in the diff.
export function compareWords(mine, drive) {
    const tokens = text => text.match(/[\p{L}\p{M}\p{N}_]+|[^\S\n]+|./gsu) || [];
    const a = tokens(mine);
    const b = tokens(drive);
    const result = { mine: [], drive: [] };
    let x = 0;
    let y = 0;
    function add(side, text, changed) {
        if (text) result[side].push({ text, changed });
    }
    for (const gap of gaps(a, b, token => token.trim() !== '')) {
        add('mine', a.slice(x, gap.mine).join(''), false);
        add('drive', b.slice(y, gap.drive).join(''), false);
        add('mine', a.slice(gap.mine, gap.mineEnd).join(''), true);
        add('drive', b.slice(gap.drive, gap.driveEnd).join(''), true);
        x = gap.mineEnd;
        y = gap.driveEnd;
    }
    add('mine', a.slice(x).join(''), false);
    add('drive', b.slice(y).join(''), false);
    return result;
}

export function compareVersions(localText, driveText) {
    const lines = text => text ? normalizeEditorText(text).split('\n') : [];
    const mine = lines(localText);
    const drive = lines(driveText);
    const changes = gaps(mine, drive, line => line.trim() !== '');

    // Pair only unmatched occurrences. An extra copy of an unchanged paragraph
    // is an addition, and a displaced paragraph retains its exact wording.
    const moved = { mine: new Map(), drive: new Map() };
    const remaining = new Map();
    for (let k = changes.length - 1; k >= 0; k--) {
        const gap = changes[k];
        for (let i = gap.driveEnd - 1; i >= gap.drive; i--) {
            const text = drive[i];
            if (!text.trim()) continue;
            if (!remaining.has(text)) remaining.set(text, []);
            remaining.get(text).push(i);
        }
    }
    for (const gap of changes) {
        for (let i = gap.mine; i < gap.mineEnd; i++) {
            const j = remaining.get(mine[i])?.pop();
            if (j === undefined) continue;
            moved.mine.set(i, j);
            moved.drive.set(j, i);
        }
    }
    return { mine, drive, changes, moved };
}

// Compare the remaining wording independently of moves in the same section.
// Split the resulting spans back into lines to put moved text in its exact place.
function restoreMoves(rows, start, moved, spans) {
    const byLine = [[]];
    for (const span of spans) {
        span.text.split('\n').forEach((text, i) => {
            if (i) byLine.push([]);
            if (text) byLine.at(-1).push({ text, changed: span.changed });
        });
    }
    const parts = [];
    let next = 0;
    rows.forEach((text, i) => {
        if (i) parts.push({ text: '\n' });
        const movedTo = moved.get(start + i);
        if (movedTo !== undefined) parts.push({ text, movedTo });
        else {
            const line = byLine[next++];
            if (!line.length) parts.push({ text: '', changed: true });
            for (const part of line) parts.push(part);
        }
    });
    return parts;
}

export function describeChange(diff, gap) {
    const localRows = diff.mine.slice(gap.mine, gap.mineEnd);
    const driveRows = diff.drive.slice(gap.drive, gap.driveEnd);
    const localEdits = localRows.filter((_, i) => !diff.moved.mine.has(gap.mine + i));
    const driveEdits = driveRows.filter((_, i) => !diff.moved.drive.has(gap.drive + i));
    const mine = localEdits.join('\n');
    const drive = driveEdits.join('\n');
    const parts = mine && drive ? compareWords(mine, drive) : {
        mine: [{ text: mine, changed: true }],
        drive: [{ text: drive, changed: true }],
    };
    if (localRows.length !== localEdits.length || driveRows.length !== driveEdits.length) {
        return {
            kind: mine.trim() || drive.trim() ? 'Moved and edited' : 'Moved',
            mine: restoreMoves(localRows, gap.mine, diff.moved.mine, parts.mine),
            drive: restoreMoves(driveRows, gap.drive, diff.moved.drive, parts.drive),
        };
    }
    let kind = 'Edited';
    if (mine.replace(/\s+/g, '') === drive.replace(/\s+/g, '')) kind = 'Spacing';
    else if (!localRows.length) kind = 'Only on Drive';
    else if (!driveRows.length) kind = 'Only in my version';
    return { kind, ...parts };
}
