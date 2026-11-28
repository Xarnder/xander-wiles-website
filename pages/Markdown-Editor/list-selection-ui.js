import { changeSelectedListIndent, copySelectedListItems, dateSelectedListItems, listSelectionAvailability, listSelectionSignature } from './list-selection.js';
import { stripAiTags } from './ai-tags.js';
import { stripDateTags } from './dates.js';
import { showEditorToast } from './ui.js';

let context = null;
let selection = null;
let rowEvents = null;
let restoreControls = [];

function undecorate() {
    rowEvents?.abort();
    rowEvents = null;
    for (const restore of restoreControls) restore();
    restoreControls = [];
    context?.root.querySelectorAll('.list-selection-check').forEach(el => el.remove());
    context?.root.querySelectorAll('[data-selection-index]').forEach(el => { delete el.dataset.selectionIndex; });
    context?.root.querySelectorAll('.is-multiselected, .is-multiselect-list').forEach(el => {
        el.classList.remove('is-multiselected', 'is-multiselect-list');
    });
    context?.root.querySelectorAll('.mdlist-select-btn').forEach(btn => btn.setAttribute('aria-pressed', 'false'));
}

export function clearListSelection({ focus = false } = {}) {
    const button = context?.lists.get(selection?.key)?.button;
    undecorate();
    selection = null;
    if (context?.toolbar) context.toolbar.hidden = true;
    if (focus && button?.isConnected) button.focus({ preventScroll: true });
}

export function beginListSelectionRender(root, { fileId, enabled }) {
    undecorate();
    const toolbar = root.ownerDocument.getElementById('list-selection-toolbar');
    if (!enabled || !toolbar || context?.fileId !== fileId) clearListSelection();
    context = { root, fileId, enabled: enabled && Boolean(toolbar), toolbar, lists: new Map() };
    if (toolbar && !toolbar.dataset.wired) {
        toolbar.dataset.wired = 'true';
        toolbar.addEventListener('click', event => {
            const button = event.target.closest('button[data-selection-action]');
            if (button && !button.disabled) performAction(button.dataset.selectionAction);
        });
        root.ownerDocument.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !event.defaultPrevented && selection &&
                !root.closest('[hidden]') && !root.ownerDocument.querySelector('dialog[open]')) {
                event.preventDefault();
                clearListSelection({ focus: true });
            }
        });
    }
}

/** Register after building the list so the new button is always directly right of Edit. */
export function registerListSelection(spec) {
    if (!context?.enabled) return;
    const edit = spec.element.querySelector('.mdlist-edit-btn');
    if (!edit) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mdlist-select-btn';
    button.setAttribute('aria-label', `Multi-select items in ${stripAiTags(spec.title || 'list')}`);
    button.setAttribute('aria-pressed', 'false');
    button.title = 'Select multiple list items';
    button.innerHTML = '<span class="mdlist-select-icon" aria-hidden="true"></span>';
    button.disabled = !spec.items.length;
    const pair = document.createElement('span');
    pair.className = 'mdlist-edit-pair';
    edit.replaceWith(pair);
    pair.append(edit, button);
    spec.button = button;
    context.lists.set(spec.key, spec);
    button.addEventListener('click', () => {
        if (selection?.key === spec.key) return clearListSelection();
        clearListSelection();
        spec.beforeSelect?.();
        selection = { key: spec.key, indices: new Set(), signature: listSelectionSignature(spec.items, spec.kind) };
        decorate(spec);
        updateToolbar();
    });
}

export function finishListSelectionRender() {
    const spec = context?.lists.get(selection?.key);
    if (!spec || listSelectionSignature(spec.items, spec.kind) !== selection.signature) {
        clearListSelection();
        return;
    }
    decorate(spec);
    updateToolbar();
}

function decorate(spec) {
    undecorate();
    rowEvents = new AbortController();
    const signal = rowEvents.signal;
    spec.element.classList.add('is-multiselect-list');
    spec.button.setAttribute('aria-pressed', 'true');
    for (const button of spec.element.querySelectorAll('.mdlist-header-actions button, .mdplain-convert-btn')) {
        if (button === spec.button) continue;
        const disabled = button.disabled;
        button.disabled = true;
        restoreControls.push(() => { button.disabled = disabled; });
    }
    const rows = spec.element.querySelectorAll(spec.kind === 'plain' ? '[data-plain-item-id].mdplain-view-item' : '[data-item-id].mdlist-view-item');
    const byId = new Map(spec.items.map((item, index) => [item.id, index]));
    for (const row of rows) {
        const index = byId.get(spec.kind === 'plain' ? row.dataset.plainItemId : row.dataset.itemId);
        if (index == null) continue;
        row.dataset.selectionIndex = String(index);
        const title = row.getAttribute('title');
        row.title = 'Select or deselect this item';
        restoreControls.push(() => {
            if (title == null) row.removeAttribute('title');
            else row.title = title;
        });
        const label = document.createElement('label');
        label.className = 'list-selection-check';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.setAttribute('aria-label', `Select item ${index + 1}: ${stripAiTags(stripDateTags(spec.items[index].text)).slice(0, 90)}`);
        input.checked = selection.indices.has(index);
        input.addEventListener('change', () => toggleIndex(index, input.checked), { signal });
        label.append(input);
        const main = spec.kind === 'plain' ? row.querySelector(':scope > .mdplain-view-item-main') : row;
        main.prepend(label);
        row.classList.toggle('is-multiselected', input.checked);
    }
    // Capture prevents the existing long-press editor and double-tap copy from
    // firing during selection, while allowing native vertical touch scrolling.
    for (const type of ['pointerdown', 'pointerup', 'dblclick', 'contextmenu']) {
        spec.element.addEventListener(type, event => {
            if (!event.target.closest('.mdplain-view-item, .mdlist-view-item')) return;
            event.stopPropagation();
            if (type === 'contextmenu') event.preventDefault();
        }, { capture: true, signal });
    }
    spec.element.addEventListener('click', event => {
        const row = event.target.closest('.mdplain-view-item, .mdlist-view-item');
        if (!row || !spec.element.contains(row)) return;
        if (event.target.closest('.list-selection-check')) {
            // Keep native activation, but stop the row's existing edit handlers.
            event.stopPropagation();
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        toggleIndex(Number(row.dataset.selectionIndex));
    }, { capture: true, signal });
}

function toggleIndex(index, checked = !selection?.indices.has(index)) {
    if (!selection || !Number.isInteger(index)) return;
    if (checked) selection.indices.add(index);
    else selection.indices.delete(index);
    updateToolbar();
}

function updateToolbar() {
    const spec = context?.lists.get(selection?.key);
    if (!spec) return;
    const toolbar = context.toolbar;
    const available = listSelectionAvailability(spec.items, selection.indices, spec.kind);
    toolbar.hidden = false;
    toolbar.querySelector('[data-selection-count]').textContent = `${available.count} selected`;
    const all = toolbar.querySelector('[data-selection-action="all"]');
    all.textContent = available.count === spec.items.length ? 'Clear' : 'Select all';
    for (const action of ['indent', 'outdent', 'date', 'copy']) {
        const button = toolbar.querySelector(`[data-selection-action="${action}"]`);
        button.disabled = action === 'copy' ? !available.count : !available[action];
        if (action === 'indent' || action === 'outdent') button.title = spec.kind === 'custom'
            ? 'Custom ranked lists have no indentation' : action === 'indent' ? 'Indent each selected item one level' : 'Outdent each selected item one level';
    }
    spec.element.querySelectorAll('[data-selection-index]').forEach(row => {
        const checked = selection.indices.has(Number(row.dataset.selectionIndex));
        row.classList.toggle('is-multiselected', checked);
        const box = row.querySelector(':scope > .list-selection-check input, :scope > .mdplain-view-item-main > .list-selection-check input');
        if (box) box.checked = checked;
    });
}

function performAction(action) {
    const spec = context?.lists.get(selection?.key);
    if (!spec) return;
    if (action === 'done') return clearListSelection({ focus: true });
    if (action === 'all') {
        selection.indices = selection.indices.size === spec.items.length ? new Set() : new Set(spec.items.map((_, index) => index));
        updateToolbar();
        return;
    }
    if (action === 'copy') {
        spec.copy(copySelectedListItems(spec.items, selection.indices, spec.kind));
        return;
    }
    const changed = action === 'date' ? dateSelectedListItems(spec.items, selection.indices)
        : spec.kind === 'plain' ? changeSelectedListIndent(spec.items, selection.indices, action === 'indent' ? 1 : -1) : 0;
    if (!changed) return;
    const skipped = selection.indices.size - changed;
    selection.signature = listSelectionSignature(spec.items, spec.kind);
    const scroller = context.root.closest('.editor-scroll');
    const scrollTop = scroller?.scrollTop;
    spec.commit();
    if (scroller && scrollTop != null) requestAnimationFrame(() => { scroller.scrollTop = scrollTop; });
    showEditorToast(`${action === 'date' ? 'Dated' : action === 'indent' ? 'Indented' : 'Outdented'} ${changed} item${changed === 1 ? '' : 's'}${skipped ? ` · ${skipped} unchanged` : ''}`, 'ok', { durationMs: 1800 });
}
