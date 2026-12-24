import { compareVersions, describeChange } from './conflict-diff.js';

const titles = { mine: 'My version', drive: 'Drive' };
const sides = Object.keys(titles);

function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function rangeLabel(start, end) {
    return end === start + 1 ? `Line ${end}` : `Lines ${start + 1}–${end}`;
}

// Both views reuse the same spans. Only the condensed comparison substitutes
// visible symbols for changed whitespace.
function describe(diff, gap) {
    return gap.detail ??= describeChange(diff, gap);
}

function appendText(host, parts, condensed) {
    for (const { text, changed, movedTo } of parts) {
        if (movedTo !== undefined) {
            const mark = element('mark', 'compare-moved', text);
            mark.title = `Same text on line ${movedTo + 1} in the other version`;
            host.append(mark);
        } else if (changed) {
            const mark = element('mark', 'compare-edit', text);
            if (!text.trim() && condensed) {
                mark.textContent = text.replaceAll(' ', '·').replaceAll('\t', '⇥').replaceAll('\n', '↵\n') || 'Blank line';
            }
            host.append(mark);
        } else if (condensed && text.length > 360) {
            // Keep small edits in long paragraphs close together on phones.
            host.append(text.slice(0, 140), element('span', 'compare-ellipsis', ' … '), text.slice(-140));
        } else host.append(text);
    }
}

function changeCard(diff, gap, index) {
    const detail = describe(diff, gap);
    const card = element('article', 'compare-card');
    card.append(element('h3', '', `${index + 1} · ${detail.kind}`));
    // Shared context helps locate an insertion even when it has no counterpart.
    const previous = diff.changes[index - 1]?.mineEnd ?? 0;
    for (let i = gap.mine - 1; i >= previous; i--) {
        if (diff.mine[i].trim()) {
            const context = diff.mine[i];
            card.append(element('div', 'compare-context', context.length > 160 ? '…' + context.slice(-160) : context));
            break;
        }
    }
    const pair = element('div', 'compare-pair');
    for (const side of sides) {
        const start = gap[side];
        const end = gap[side + 'End'];
        if (start === end) continue;
        const panel = element('section', 'compare-side');
        panel.dataset.side = side;
        const caption = element('h4', '', titles[side]);
        caption.append(element('span', '', rangeLabel(start, end)));
        const body = element('pre', 'compare-passage');
        appendText(body, detail[side], true);
        panel.append(caption, body);
        const firstMove = detail[side].find(part => part.movedTo !== undefined);
        if (firstMove) {
            const other = side === 'mine' ? 'Drive' : 'my version';
            panel.append(element('div', 'compare-location', `Same text in ${other} at line ${firstMove.movedTo + 1}`));
        }
        pair.append(panel);
    }
    card.append(pair);
    return card;
}

// The complete document remains selectable as plain text. An empty anchor
// indicates a gap when the passage exists only on the opposite side.
function fullVersion(diff, side, anchors) {
    const page = element('pre', 'compare-document');
    page.dataset.side = side;
    const lines = diff[side];
    let cursor = 0;
    function unchanged(end) {
        if (cursor >= end) return;
        page.append(lines.slice(cursor, end).join('\n') + (end < lines.length ? '\n' : ''));
    }
    for (const gap of diff.changes) {
        unchanged(gap[side]);
        const anchor = element('span', 'compare-anchor');
        anchors.push(anchor);
        page.append(anchor);
        cursor = gap[side + 'End'];
        if (cursor > gap[side]) {
            appendText(anchor, describe(diff, gap)[side], false);
            if (cursor < lines.length) page.append('\n');
        } else {
            anchor.classList.add('is-absent');
            anchor.title = 'Text only in the other version';
        }
    }
    unchanged(lines.length);
    return page;
}

/** @returns {Promise<'keep-mine'|'use-drive'|null>} */
export async function promptConflictReview({ localText, driveText, fileName }) {
    const dialog = document.getElementById('conflict-review-dialog');
    if (!dialog || dialog.open) return null;
    const diff = compareVersions(localText, driveText);
    const content = dialog.querySelector('#compare-content');
    const count = dialog.querySelector('#compare-count');
    const prev = dialog.querySelector('#compare-prev');
    const next = dialog.querySelector('#compare-next');
    const buttons = dialog.querySelectorAll('[data-view]');
    const total = diff.changes.length;
    let current = 0;
    let view = 'changes';
    let anchors = [];
    let offset = 0;
    let lastScroll = 0;
    const pageSize = 50;
    dialog.querySelector('#compare-name').textContent = fileName || 'Compare versions';

    function select(index) {
        anchors[current - offset]?.classList.remove('is-current');
        current = index;
        anchors[current - offset]?.classList.add('is-current');
        count.textContent = total ? `Change ${index + 1} of ${total}` : 'The text matches';
        prev.disabled = index === 0;
        next.disabled = index + 1 >= total;
    }

    function pageButton(index, label) {
        const button = element('button', 'btn btn-ghost compare-page', label);
        button.type = 'button';
        button.onclick = () => jump(index);
        return button;
    }

    function render() {
        anchors = [];
        offset = 0;
        for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.view === view));
        if (view === 'changes') {
            // Page the cards so a large rewrite does not mount thousands of panels.
            offset = Math.floor(current / pageSize) * pageSize;
            for (let i = offset; i < Math.min(offset + pageSize, total); i++) {
                anchors.push(changeCard(diff, diff.changes[i], i));
            }
            content.replaceChildren(...anchors);
            if (offset) content.prepend(pageButton(offset - 1, 'Earlier changes'));
            if (offset + anchors.length < total) content.append(pageButton(offset + anchors.length, 'More changes'));
            if (!total) content.append(element('p', 'compare-context', 'Both versions contain the same text.'));
        } else {
            content.replaceChildren(fullVersion(diff, view, anchors));
        }
    }

    function jump(index) {
        if (!anchors[index - offset] && total) {
            current = index;
            render();
        }
        select(index);
        const anchor = anchors[index - offset];
        const target = view === 'changes' ? anchor : anchor?.querySelector('mark') || anchor;
        content.scrollTop = target ? target.offsetTop - (view === 'changes' ? 12 : content.clientHeight / 4) : 0;
        lastScroll = content.scrollTop;
    }

    // Editor shortcuts such as undo must not edit the note behind this dialog.
    dialog.onkeydown = event => event.stopPropagation();
    // When reading by hand, keep the navigation and version switches near
    // the current passage. Programmatic jumps already selected their target.
    content.onscroll = () => {
        if (Math.abs(content.scrollTop - lastScroll) < 2 || !anchors.length) return;
        lastScroll = content.scrollTop;
        if (lastScroll + content.clientHeight >= content.scrollHeight - 1) {
            select(offset + anchors.length - 1);
            return;
        }
        let lo = 0;
        let hi = anchors.length;
        const top = lastScroll + content.clientHeight / 3;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (anchors[mid].offsetTop <= top) lo = mid + 1;
            else hi = mid;
        }
        select(offset + Math.max(0, lo - 1));
    };
    for (const button of buttons) {
        button.onclick = () => {
            if (view === button.dataset.view) return;
            view = button.dataset.view;
            render();
            jump(current);
        };
    }
    prev.onclick = () => jump(current - 1);
    next.onclick = () => jump(current + 1);
    dialog.returnValue = 'cancel';
    try {
        dialog.showModal();
        render();
        jump(0);
        await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
        const choice = dialog.returnValue;
        return choice === 'keep-mine' || choice === 'use-drive' ? choice : null;
    } finally {
        if (dialog.open) dialog.close();
        for (const button of buttons) button.onclick = null;
        prev.onclick = next.onclick = content.onscroll = dialog.onkeydown = null;
        content.replaceChildren();
    }
}
