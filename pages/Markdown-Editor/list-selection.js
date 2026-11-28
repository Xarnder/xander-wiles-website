import { PLAIN_LIST_MAX_DEPTH, plainListDepthFromIndent, plainListIndentForDepth, plainListOrderedDisplayNumber } from './markdown.js';
import { buildDateTag, extractDateTag } from './dates.js';

/** Indices follow document order, independently of the order items were selected. */
export function selectedListEntries(items, selection) {
    return items.map((item, index) => ({ item, index })).filter(entry => selection.has(entry.index));
}

export function listSelectionSignature(items, kind) {
    // Plain item IDs are regenerated when parsing. Content/order identifies a safe
    // re-render; a different note, reorder or unrelated edit cancels the selection.
    return JSON.stringify(items.map(item => [kind === 'custom' ? item.id : null,
        item.text, item.indent || '', item.marker || '', item.checked ?? null, item.score ?? null, item.tags || []]));
}

export function listSelectionAvailability(items, selection, kind = 'plain') {
    const entries = selectedListEntries(items, selection);
    return {
        count: entries.length,
        indent: kind === 'plain' && entries.some(({ item }) => plainListDepthFromIndent(item.indent) < PLAIN_LIST_MAX_DEPTH),
        outdent: kind === 'plain' && entries.some(({ item }) => plainListDepthFromIndent(item.indent) > 0),
        date: entries.some(({ item }) => !extractDateTag(item.text)),
    };
}

/** Move each selected item by one level; unselected descendants are untouched. */
export function changeSelectedListIndent(items, selection, delta) {
    if (delta !== 1 && delta !== -1) return 0;
    let changed = 0;
    for (const { item } of selectedListEntries(items, selection)) {
        const depth = plainListDepthFromIndent(item.indent);
        const next = Math.max(0, Math.min(PLAIN_LIST_MAX_DEPTH, depth + delta));
        if (next === depth) continue;
        item.indent = plainListIndentForDepth(next);
        changed += 1;
    }
    return changed;
}

export function dateSelectedListItems(items, selection, tag = buildDateTag()) {
    let changed = 0;
    for (const { item } of selectedListEntries(items, selection)) {
        if (extractDateTag(item.text)) continue;
        item.text = `${String(item.text || '').trimEnd()} ${tag}`;
        changed += 1;
    }
    return changed;
}

/** Only selected rows, once each, with Markdown nesting, tasks and tags preserved. */
export function copySelectedListItems(items, selection, kind = 'plain') {
    const entries = selectedListEntries(items, selection);
    if (!entries.length) return '';
    const baseDepth = kind === 'plain' ? Math.min(...entries.map(({ item }) => plainListDepthFromIndent(item.indent))) : 0;
    return entries.map(({ item, index }) => {
        const indent = kind === 'plain' ? plainListIndentForDepth(plainListDepthFromIndent(item.indent) - baseDepth) : '';
        const ordered = /^\d+[.)]$/.test(item.marker || '');
        const marker = kind === 'custom' ? `${index + 1}.` : ordered
            ? `${plainListOrderedDisplayNumber(items, index)}${item.marker.endsWith(')') ? ')' : '.'}` : item.marker || '-';
        const task = typeof item.checked === 'boolean' ? `[${item.checked ? 'x' : ' '}] ` : '';
        const tags = kind === 'custom' && item.tags?.length ? ` (${item.tags.join(', ')})` : '';
        const [first, ...rest] = String(item.text || '').split('\n');
        return [`${indent}${marker} ${task}${first}${tags}`, ...rest.map(line => `${indent}  ${line}`)].join('\n');
    }).join('\n');
}
