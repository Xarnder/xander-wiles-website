/**
 * In-editor find for markdown (Raw selection + Preview/List highlights).
 * Literal phrase search with optional case-sensitivity / whole-word.
 */

/**
 * Escape a string for safe use inside a RegExp source.
 * @param {string} value
 */
export function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @typedef {{ start: number, end: number }} SearchMatch
 */

/**
 * Find all non-overlapping matches of a literal query in text.
 * @param {string} text
 * @param {string} query
 * @param {{ caseSensitive?: boolean, wholeWord?: boolean }} [options]
 * @returns {SearchMatch[]}
 */
export function findAllMatches(text, query, options = {}) {
    const q = String(query ?? '');
    if (!q) return [];

    const source = String(text ?? '');
    const caseSensitive = Boolean(options.caseSensitive);
    const wholeWord = Boolean(options.wholeWord);

    let pattern = escapeRegExp(q);
    if (wholeWord) {
        // Prefer Unicode letter/number boundaries; fall back to \b if unsupported.
        pattern = `(?<![\\p{L}\\p{M}\\p{N}_])${pattern}(?![\\p{L}\\p{M}\\p{N}_])`;
    }

    /** @type {RegExp} */
    let re;
    try {
        re = new RegExp(pattern, `${caseSensitive ? 'g' : 'gi'}${wholeWord ? 'u' : ''}`);
    } catch {
        // Older engines: strip lookbehind / unicode property escapes.
        pattern = escapeRegExp(q);
        if (wholeWord) pattern = `\\b${pattern}\\b`;
        re = new RegExp(pattern, caseSensitive ? 'g' : 'gi');
    }

    /** @type {SearchMatch[]} */
    const matches = [];
    let match;
    let guard = 0;
    const max = Math.max(1, source.length + 1);

    while ((match = re.exec(source)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        matches.push({ start, end });
        guard += 1;
        if (guard > max) break;
        // Avoid zero-width infinite loops
        if (match[0].length === 0) {
            re.lastIndex = start + 1;
        }
    }

    return matches;
}

/**
 * Pick the match index to land on given a caret position.
 * Prefers the first match at/after the caret; otherwise wraps to 0.
 * @param {SearchMatch[]} matches
 * @param {number} caret
 */
export function matchIndexFromCaret(matches, caret) {
    if (!matches.length) return -1;
    const pos = Math.max(0, Number(caret) || 0);
    const idx = matches.findIndex((m) => m.start >= pos);
    return idx >= 0 ? idx : 0;
}

const HIGHLIGHT_CLASS = 'search-hit';
const HIGHLIGHT_CURRENT = 'search-hit--current';

/**
 * @param {ParentNode | null | undefined} root
 */
export function clearSearchHighlights(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const marks = [...root.querySelectorAll(`mark.${HIGHLIGHT_CLASS}`)];
    const parents = new Set();
    for (const mark of marks) {
        const parent = mark.parentNode;
        if (!parent) continue;
        while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
        parent.removeChild(mark);
        parents.add(parent);
    }
    for (const parent of parents) parent.normalize();
}

/**
 * @param {Node} node
 */
function shouldSkipHighlightNode(node) {
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el || typeof el.closest !== 'function') return true;
    if (
        el.closest(
            '[hidden], script, style, noscript, textarea, input, select, button, option, .preview-toc, .contents-view-header, .list-place-picker, .mdlist-actions, .mdlist-filter, .mdlist-edit-btn, .mdlist-add-btn, .lists-empty, .editor-search-bar'
        )
    ) {
        return true;
    }
    return false;
}

/**
 * @param {ParentNode} root
 * @returns {Node[]}
 */
function collectHighlightTextNodes(root) {
    /** @type {Node[]} */
    const nodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
        acceptNode(node) {
            if (node.nodeType === Node.ELEMENT_NODE && node.tagName !== 'BR') {
                return NodeFilter.FILTER_SKIP;
            }
            if (shouldSkipHighlightNode(node)) return NodeFilter.FILTER_REJECT;
            if (node.parentElement?.closest?.(`mark.${HIGHLIGHT_CLASS}`)) {
                return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_ACCEPT;
        },
    });
    while (walker.nextNode()) {
        nodes.push(/** @type {Text} */ (walker.currentNode));
    }
    return nodes;
}

/** Splice original offsets once. Replacement strings (including $& and $1) are literal. */
export function replaceMatches(source, matches, replacement, index = null) {
    const selected = index === null ? matches : matches.slice(index, index + 1);
    let cursor = 0;
    const chunks = [];
    let count = 0;
    for (const { start, end } of selected) {
        if (source.slice(start, end) === replacement) continue;
        chunks.push(source.slice(cursor, start), replacement);
        cursor = end;
        count++;
    }
    chunks.push(source.slice(cursor));
    return { text: chunks.join(''), count, caret: (selected[0]?.start ?? 0) + replacement.length };
}

// Keep inline formatting searchable as a phrase, without merging adjacent
// headings, list items or table cells into a single word.
function previewText(root) {
    clearSearchHighlights(root);
    const parts = [];
    let text = '';
    let previous = null;
    for (const node of collectHighlightTextNodes(root)) {
        const block = node.parentElement.closest('p,li,td,th,h1,h2,h3,h4,h5,h6,pre,div,blockquote,[data-md-line]');
        if (node.nodeName === 'BR') {
            text += '\n';
            continue;
        }
        if (parts.length && previous !== block && !text.endsWith('\n')) text += '\n';
        previous = block;
        const start = text.length;
        text += node.nodeValue;
        parts.push({ node, start, end: text.length });
    }
    return { text, parts };
}

// Limit DOM nodes for common one-letter queries. The count, navigation,
// result picker and replacements always cover the entire document.
function highlightRange(matches, active) {
    const start = Math.max(0, Math.min(active - 500, matches.length - 1000));
    return { first: start, last: Math.min(start + 1000, matches.length) };
}

function markHit(text, index) {
    const mark = document.createElement('mark');
    mark.className = HIGHLIGHT_CLASS;
    mark.dataset.hit = String(index);
    mark.textContent = text;
    return mark;
}

function paintPreview(parts, matches, first, last) {
    // Wrap fragments independently so a cross-format hit never reparents a
    // link or a list control. Work backwards to keep original offsets valid.
    let part = parts.length - 1;
    for (let i = last - 1; i >= first; i--) {
        const match = matches[i];
        while (part >= 0 && parts[part].start >= match.end) part--;
        for (let j = part; j >= 0 && parts[j].end > match.start; j--) {
            const { node, start, end } = parts[j];
            const left = Math.max(start, match.start) - start;
            const right = Math.min(end, match.end) - start;
            if (right <= left) continue;
            if (right < node.length) node.splitText(right);
            const hit = left ? node.splitText(left) : node;
            hit.replaceWith(markHit(hit.data, i));
        }
    }
}

function paintMirror(mirror, text, matches, first, last) {
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (let i = first; i < last; i++) {
        const { start, end } = matches[i];
        fragment.append(text.slice(cursor, start), markHit(text.slice(start, end), i));
        cursor = end;
    }
    fragment.append(text.slice(cursor), '\u200b');
    mirror.replaceChildren(fragment);
}

export function createEditorSearch(options) {
    const { getEls, getViewMode, getHighlightRoot, isActive, canReplace, enterRaw, applyEdit } = options;
    const {
        editor, editorSearchBar: bar, editorSearchInput: find, editorSearchCount: count,
        editorSearchResults: results, editorSearchMirror: mirror, editorSearchCase: matchCase,
        editorSearchWord: word, editorSearchPrev: prev, editorSearchNext: next,
        editorSearchClose: closeButton, editorReplaceToggle: toggleReplace,
        editorReplacePanel: panel, editorReplaceInput: replacement, editorReplaceOnce: once,
        editorReplaceAll: all, editorReplaceStatus: status, btnEditorSearch: trigger,
    } = getEls();
    let matches = [];
    let index = -1;
    let source = '';
    let mode;
    let painted;
    const isOpen = () => !bar.hidden;
    const isRaw = () => getViewMode() === 'raw';

    function hideResults() {
        results.hidden = true;
        results.replaceChildren();
        count.setAttribute('aria-expanded', 'false');
    }

    function syncScroll() {
        if (mirror.hidden) return;
        mirror.scrollTop = editor.scrollTop;
        mirror.scrollLeft = editor.scrollLeft;
    }

    function updateControls() {
        const total = matches.length;
        count.textContent = !find.value ? '' : total ? `${index + 1} / ${total}` : 'No results';
        count.disabled = !total;
        count.setAttribute('aria-label', total ? `Match ${index + 1} of ${total}. Browse matches` : 'No results');
        prev.disabled = next.disabled = total < 2;
        toggleReplace.hidden = !canReplace();
        if (!isRaw() || toggleReplace.hidden) panel.hidden = true;
        toggleReplace.textContent = !isRaw() ? 'Replace in Raw' : 'Replace';
        toggleReplace.setAttribute('aria-expanded', String(!panel.hidden));
        once.disabled = all.disabled = !total || panel.hidden;
        all.title = `Replace all ${total} matches in the file`;
    }

    function highlight(scroll) {
        const raw = isRaw();
        const root = raw ? mirror : getHighlightRoot();
        root.querySelectorAll('mark.' + HIGHLIGHT_CURRENT).forEach(mark => mark.classList.remove(HIGHLIGHT_CURRENT));
        if (index < 0) return;
        const hits = root.querySelectorAll(`mark[data-hit="${index}"]`);
        for (const hit of hits) hit.classList.add(HIGHLIGHT_CURRENT);
        const hit = hits[0];
        if (!scroll || !hit) return;
        if (raw) {
            const { start, end } = matches[index];
            editor.setSelectionRange(start, end);
            editor.scrollTop = Math.max(0, hit.offsetTop - editor.clientHeight * 0.32);
            syncScroll();
        } else {
            const viewport = root.closest('.editor-scroll') || root;
            const delta = hit.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
            viewport.scrollTop += delta - viewport.clientHeight * 0.3;
        }
    }

    function refresh({ scroll = false, caret, reset = false } = {}) {
        if (!isOpen() || !isActive()) return;
        const root = getHighlightRoot();
        const raw = isRaw();
        const preview = raw ? null : previewText(root);
        mode = getViewMode();
        source = raw ? editor.value : preview.text;
        matches = findAllMatches(source, find.value, {
            caseSensitive: matchCase.checked,
            wholeWord: word.checked,
        });
        if (reset || index < 0 || index >= matches.length) index = matches.length ? 0 : -1;
        if (raw && caret != null) index = matchIndexFromCaret(matches, caret);
        hideResults();
        updateControls();
        painted = highlightRange(matches, index);
        mirror.hidden = !raw || !matches.length;
        if (mirror.hidden) mirror.replaceChildren();
        if (raw) {
            clearSearchHighlights(root);
            if (matches.length) {
                paintMirror(mirror, source, matches, painted.first, painted.last);
                syncScroll();
            }
        } else {
            paintPreview(preview.parts, matches, painted.first, painted.last);
        }
        highlight(scroll);
    }

    function go(target) {
        if (!matches.length) return;
        index = (target + matches.length) % matches.length;
        hideResults();
        if (index < painted.first || index >= painted.last || mode !== getViewMode() ||
            (isRaw() && editor.value !== source)) {
            refresh({ scroll: true });
        } else {
            updateControls();
            highlight(true);
        }
    }

    function showResults(page = Math.floor(index / 40)) {
        const first = page * 40;
        const last = Math.min(first + 40, matches.length);
        const fragment = document.createDocumentFragment();
        function pageButton(title, target) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = title;
            button.onclick = () => showResults(target);
            fragment.append(button);
        }
        if (first) pageButton('Earlier matches', page - 1);
        let cursor = 0;
        let line = 1;
        for (let i = first; i < last; i++) {
            const { start, end } = matches[i];
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('aria-current', String(i === index));
            const number = document.createElement('small');
            if (isRaw()) {
                while (cursor < start) if (source[cursor++] === '\n') line++;
            }
            number.textContent = isRaw() ? `Line ${line}` : `#${i + 1}`;
            const snippet = document.createElement('span');
            const hit = document.createElement('mark');
            hit.textContent = source.slice(start, end);
            snippet.append(source.slice(Math.max(0, start - 14), start).split('\n').pop(), hit,
                source.slice(end, end + 65).split('\n')[0]);
            button.append(number, snippet);
            button.onclick = () => go(i);
            fragment.append(button);
        }
        if (last < matches.length) pageButton('More matches', page + 1);
        results.replaceChildren(fragment);
        results.hidden = false;
        count.setAttribute('aria-expanded', 'true');
        const current = results.querySelector('[aria-current=true]');
        results.scrollTop = current ? current.offsetTop - results.clientHeight / 3 : 0;
    }

    function showReplace() {
        if (!canReplace()) return;
        if (!isRaw()) {
            const hit = getHighlightRoot().querySelector('.' + HIGHLIGHT_CURRENT);
            const caret = enterRaw(hit);
            refresh({ caret, scroll: true });
        }
        if (!isRaw()) return;
        panel.hidden = false;
        status.textContent = 'Leave blank to delete matches.';
        hideResults();
        updateControls();
        (find.value ? replacement : find).focus({ preventScroll: true });
        highlight(true);
    }

    function replace(allMatches) {
        if (!isOpen() || !isActive() || !canReplace() || !isRaw() || panel.hidden || index < 0) return;
        if (source !== editor.value || mode !== getViewMode()) {
            refresh({ scroll: true });
            status.textContent = 'File changed. Review the match and try again.';
            return;
        }
        // Reject runaway expansion before allocating the result and history snapshot.
        const growth = (replacement.value.length - find.value.length) * (allMatches ? matches.length : 1);
        if (growth > 16 * 1024 * 1024) {
            status.textContent = 'Replacement too large. Try a shorter replacement or fewer matches.';
            return;
        }
        const result = replaceMatches(source, matches, replacement.value, allMatches ? null : index);
        if (!result.count) {
            status.textContent = 'Text already matches the replacement.';
            if (!allMatches) go(index + 1);
            return;
        }
        source = result.text;
        applyEdit(result.text, result.caret);
        refresh({ caret: result.caret, scroll: !allMatches });
        status.textContent = `Replaced ${result.count} ${result.count === 1 ? 'match' : 'matches'}. Undo to restore.`;
    }

    function open({ focus = true, seedSelection = true, replaceMode = false } = {}) {
        if (!isActive()) return;
        const caret = editor.selectionStart;
        if (seedSelection && isRaw() && !isOpen()) {
            const selected = editor.value.slice(caret, editor.selectionEnd);
            if (selected && selected.length <= 2000) find.value = selected;
        }
        bar.hidden = false;
        bar.setAttribute('aria-hidden', 'false');
        trigger.setAttribute('aria-expanded', 'true');
        refresh({ caret, reset: true, scroll: true });
        if (replaceMode && canReplace()) showReplace();
        else if (focus) {
            find.focus({ preventScroll: true });
            find.select();
        }
    }

    function close({ restoreFocus = true } = {}) {
        hideResults();
        bar.hidden = panel.hidden = mirror.hidden = true;
        bar.setAttribute('aria-hidden', 'true');
        trigger.setAttribute('aria-expanded', 'false');
        toggleReplace.setAttribute('aria-expanded', 'false');
        clearSearchHighlights(getHighlightRoot());
        mirror.replaceChildren();
        replacement.value = status.textContent = source = '';
        matches = [];
        index = -1;
        if (restoreFocus && isRaw()) editor.focus({ preventScroll: true });
    }

    function bind() {
        trigger.onclick = () => isOpen() ? close() : open();
        let origin = 0;
        find.onfocus = () => { origin = editor.selectionStart; };
        find.oninput = () => {
            status.textContent = '';
            refresh({ caret: origin, reset: true, scroll: true });
        };
        replacement.oninput = () => { status.textContent = ''; };
        for (const field of [word, matchCase]) {
            field.onchange = () => {
                status.textContent = '';
                refresh({ caret: editor.selectionStart, reset: true, scroll: true });
            };
        }
        count.onclick = () => results.hidden ? showResults() : hideResults();
        prev.onclick = () => go(index - 1);
        next.onclick = () => go(index + 1);
        closeButton.onclick = () => close();
        toggleReplace.onclick = () => {
            if (panel.hidden) showReplace();
            else {
                panel.hidden = true;
                updateControls();
                find.focus({ preventScroll: true });
            }
        };
        once.onclick = () => replace(false);
        all.onclick = () => replace(true);
        if (typeof ResizeObserver !== 'undefined') {
            new ResizeObserver(() => {
                // Match the text area even on systems with a fixed-width scrollbar.
                if (editor.clientWidth) mirror.style.width = (editor.clientWidth + 2 * editor.clientLeft) + 'px';
                syncScroll();
            }).observe(editor);
        }
        editor.addEventListener('scroll', syncScroll);
        editor.addEventListener('input', () => {
            if (!isOpen()) return;
            status.textContent = '';
            refresh({ caret: editor.selectionStart });
        });
        document.addEventListener('pointerdown', event => {
            if (!results.hidden && !bar.contains(event.target)) hideResults();
        });
        window.addEventListener('keydown', event => {
            if (!isActive() || event.isComposing || document.querySelector('dialog[open]')) return;
            const key = event.key?.toLowerCase();
            const meta = event.metaKey || event.ctrlKey;
            const replaceKey = (event.ctrlKey && key === 'h') || (event.metaKey && event.altKey && key === 'f');
            if ((meta && key === 'f') || replaceKey) {
                event.preventDefault();
                open({ replaceMode: replaceKey });
                return;
            }
            if (!isOpen()) return;
            if (key === 'escape') {
                event.preventDefault();
                if (results.hidden) close();
                else hideResults();
            } else if (key === 'enter' && (event.target === find || event.target === replacement)) {
                event.preventDefault();
                if (event.altKey) {
                    const field = event.target;
                    field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end');
                    field.dispatchEvent(new Event('input'));
                    return;
                }
                if (event.target === find) go(index + (event.shiftKey ? -1 : 1));
                else replace(false);
            } else if (key === 'f3' || (meta && key === 'g')) {
                event.preventDefault();
                go(index + (event.shiftKey ? -1 : 1));
            }
        });
    }
    return {
        open, close, bind, isOpen, refresh,
        sync() {
            if (!isOpen() || !isActive()) return;
            if (isRaw() && source !== editor.value) {
                status.textContent = '';
                refresh({ caret: editor.selectionStart });
            } else updateControls();
        },
        revealCurrent: () => refresh({ scroll: true }),
    };
}
