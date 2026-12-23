import { insertionLines, protectedBoundaries } from './ai-insertions.js';

// Compare actual row midpoints so wrapped lines still have only two drop edges.
export function nearestBoundary(rows, y) {
    let lo = 0;
    let hi = rows.length;
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        const { top, bottom } = rows[mid].getBoundingClientRect();
        if (y < (top + bottom) / 2) hi = mid;
        else lo = mid + 1;
    }
    const row = rows[lo] ?? rows[lo - 1];
    const line = Number(row?.dataset.line);
    if (!line) return null;
    const rect = row.getBoundingClientRect();
    return lo === rows.length ? { line, y: rect.bottom } : { line: line - 1, y: rect.top };
}

export function chooseAiPosition(content, initial, onConfirm, confirmLabel = 'Continue to AI') {
    const lines = insertionLines(content);
    const protectedLines = protectedBoundaries(lines);
    const dialog = document.getElementById('ai-place-dialog');
    const form = dialog.querySelector('form');
    const input = form.querySelector('input');
    const gap = form.querySelector('.ai-gap');
    const marker = gap.querySelector('.ai-marker');
    const label = marker.querySelector('span');
    const guide = gap.querySelector('.ai-drop-line');
    const badge = guide.querySelector('span');
    marker.setAttribute('aria-valuemax', String(lines.length));
    const [above, below] = gap.querySelectorAll('.ai-context');
    const announcement = gap.querySelector('.sr-only');
    gap.style.setProperty('--line-digits', Math.max(2, String(lines.length).length) + 'ch');
    const [start, up, down, end] = form.querySelectorAll('.ai-gap-steps button');
    const error = form.querySelector('[role=status]');
    const submit = form.querySelector('[type=submit]');
    submit.textContent = confirmLabel;
    input.max = String(lines.length);
    form.querySelector('label span').textContent = `of ${lines.length}`;

    // Limit DOM work when stepping through very large notes.
    const contextLines = 60;
    function contextRows(pane, from, to) {
        const rows = document.createDocumentFragment();
        if (from === to) {
            const hint = document.createElement('div');
            hint.className = 'ai-context-edge';
            hint.textContent = pane === above ? 'Start of note' : 'End of note';
            rows.append(hint);
        }
        for (let i = from; i < to; i++) {
            const row = document.createElement('div');
            row.className = 'ai-source-line';
            row.dataset.line = String(i + 1);
            const number = document.createElement('span');
            number.textContent = String(i + 1);
            const text = document.createElement('code');
            text.textContent = lines[i].replace(/[\r\n]+$/, '');
            row.append(number, text);
            rows.append(row);
        }
        return rows;
    }

    function alignContext() {
        // Keep both adjacent lines visible even when a long paragraph wraps.
        above.scrollTop = above.scrollHeight;
        below.scrollTop = 0;
    }
    const resize = new ResizeObserver(alignContext);
    resize.observe(above);
    resize.observe(below);

    function paint() {
        const n = input.valueAsNumber;
        const valid = input.validity.valid;
        if (valid) {
            above.replaceChildren(contextRows(above, Math.max(0, n - contextLines), n));
            below.replaceChildren(contextRows(below, n, Math.min(lines.length, n + contextLines)));
            announcement.textContent = n ? `After line ${n} of ${lines.length}` : 'Start of note';
        }
        gap.classList.toggle('is-invalid', !valid);
        start.disabled = up.disabled = n === 0;
        end.disabled = down.disabled = n === lines.length;
        error.textContent = !valid ? `Choose a whole number from 0 to ${lines.length}.`
            : protectedLines.has(n) ? 'Move outside the fenced code or list block.' : '';
        submit.disabled = Boolean(error.textContent);
        input.setAttribute('aria-invalid', String(submit.disabled));
        marker.setAttribute('aria-valuenow', String(valid ? n : 0));
        marker.setAttribute('aria-valuetext', valid ? announcement.textContent : error.textContent);
        marker.setAttribute('aria-disabled', String(!valid));
        label.textContent = !valid ? 'Enter a line number' : submit.disabled
            ? 'Drag to another position' : 'Drag to place new lines';
        alignContext();
    }
    function move(n) {
        cancelDrag();
        input.value = String(Math.max(0, Math.min(lines.length, n || 0)));
        paint();
    }
    // Keep the original gap in layout. The guide is an overlay until pointerup.
    let drag = null;
    let frame = 0;
    const events = new AbortController();
    const options = { signal: events.signal };

    function scrollContext(pane, delta) {
        // Extend only the far end. Prepending must preserve the visible rows.
        if (pane === above && pane.scrollTop < 24) {
            const first = Number(pane.firstElementChild.dataset.line);
            if (first > 1) {
                const offset = pane.scrollHeight - pane.scrollTop;
                pane.prepend(contextRows(pane, Math.max(0, first - 1 - contextLines), first - 1));
                pane.scrollTop = pane.scrollHeight - offset;
            }
        } else if (pane === below && pane.scrollHeight - pane.scrollTop - pane.clientHeight < 24) {
            const last = Number(pane.lastElementChild.dataset.line);
            if (last < lines.length) {
                pane.append(contextRows(pane, last, Math.min(lines.length, last + contextLines)));
            }
        }
        const previous = pane.scrollTop;
        pane.scrollTop += delta;
        return previous !== pane.scrollTop;
    }

    function previewDrop(time) {
        frame = 0;
        const { x, y } = drag;
        const bounds = gap.getBoundingClientRect();
        const origin = marker.getBoundingClientRect();
        guide.hidden = true;
        drag.target = null;
        if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom ||
            (y >= origin.top && y <= origin.bottom)) return;

        const pane = y < origin.top ? above : below;
        const rect = pane.getBoundingClientRect();
        const distance = pane === above ? y - rect.top : rect.bottom - y;
        const edge = Math.min(44, rect.height / 3);
        if (time !== undefined) {
            const elapsed = Math.min(32, time - (drag.lastFrame ?? time - 16));
            drag.lastFrame = time;
            if (distance < edge && distance >= 0) {
                const pixels = Math.ceil(0.55 * elapsed * (1 - distance / edge));
                if (scrollContext(pane, pane === above ? -pixels : pixels)) {
                    frame = requestAnimationFrame(previewDrop);
                }
            }
        }

        const target = nearestBoundary(pane.children, y);
        if (!target || target.line === input.valueAsNumber) return;
        const blocked = protectedLines.has(target.line);
        if (!blocked) drag.target = target.line;
        const top = Math.max(0, Math.min(gap.clientHeight - 2, target.y - bounds.top - gap.clientTop));
        guide.style.top = top + 'px';
        guide.classList.toggle('is-blocked', blocked);
        guide.classList.toggle('is-near-top', top < 40);
        guide.classList.toggle('is-left-touch', x < bounds.left + bounds.width / 2);
        badge.textContent = blocked ? 'Protected block' : target.line ? `After line ${target.line}` : 'Start of note';
        guide.hidden = false;
    }

    function cancelDrag() {
        if (!drag) return;
        const { id, aboveOffset, belowOffset } = drag;
        drag = null;
        cancelAnimationFrame(frame);
        frame = 0;
        if (marker.hasPointerCapture(id)) marker.releasePointerCapture(id);
        guide.hidden = true;
        gap.classList.remove('is-dragging');
        above.scrollTop = above.scrollHeight - aboveOffset;
        below.scrollTop = belowOffset;
    }

    marker.addEventListener('pointerdown', event => {
        if (drag || !event.isPrimary || event.button !== 0 || !input.validity.valid) return;
        event.preventDefault();
        marker.setPointerCapture(event.pointerId);
        drag = {
            id: event.pointerId, target: null,
            aboveOffset: above.scrollHeight - above.scrollTop, belowOffset: below.scrollTop,
        };
        gap.classList.add('is-dragging');
    }, options);
    marker.addEventListener('pointermove', event => {
        if (event.pointerId !== drag?.id) return;
        drag.x = event.clientX;
        drag.y = event.clientY;
        if (!frame) frame = requestAnimationFrame(previewDrop);
    }, options);
    marker.addEventListener('pointerup', event => {
        if (event.pointerId !== drag?.id) return;
        drag.x = event.clientX;
        drag.y = event.clientY;
        cancelAnimationFrame(frame);
        previewDrop();
        const { target } = drag;
        cancelDrag();
        if (target !== null) move(target);
    }, options);
    marker.addEventListener('lostpointercapture', cancelDrag, options);
    marker.addEventListener('pointercancel', cancelDrag, options);
    window.addEventListener('blur', cancelDrag, options);
    dialog.addEventListener('cancel', event => {
        if (!drag) return;
        event.preventDefault();
        cancelDrag();
    }, options);
    marker.addEventListener('keydown', event => {
        if (drag) return;
        const steps = { ArrowUp: up, ArrowDown: down, Home: start, End: end };
        if (!Object.hasOwn(steps, event.key)) return;
        event.preventDefault();
        steps[event.key].click();
    }, options);

    start.onclick = () => move(0);
    up.onclick = () => move(input.valueAsNumber - 1);
    down.onclick = () => move(input.valueAsNumber + 1);
    end.onclick = () => move(lines.length);
    input.oninput = () => { cancelDrag(); paint(); };
    input.onfocus = () => input.select();
    form.querySelector('.dialog-actions button').onclick = () => dialog.close();
    form.onsubmit = event => {
        event.preventDefault();
        if (drag) return;
        paint();
        if (submit.disabled) return;
        dialog.close();
        onConfirm(input.valueAsNumber);
    };
    // Mobile browsers can shrink only the visual viewport when the keyboard opens.
    const viewport = window.visualViewport;
    function fitViewport() {
        if (!viewport) return;
        dialog.classList.toggle('is-compact', viewport.height < 490);
        dialog.style.setProperty('--picker-height', viewport.height + 'px');
        dialog.style.setProperty('--picker-top', viewport.offsetTop + 'px');
    }
    viewport?.addEventListener('resize', fitViewport);
    viewport?.addEventListener('scroll', fitViewport);
    fitViewport();
    // Release the note snapshot and its line array once the picker closes.
    dialog.onclose = () => {
        cancelDrag();
        events.abort();
        viewport?.removeEventListener('resize', fitViewport);
        viewport?.removeEventListener('scroll', fitViewport);
        for (const button of form.querySelectorAll('button')) button.onclick = null;
        form.onsubmit = input.oninput = input.onfocus = dialog.onclose = null;
        resize.disconnect();
        above.replaceChildren();
        below.replaceChildren();
    };
    submit.disabled = false;
    dialog.showModal();
    form.querySelector('.ai-place-body').scrollTop = 0;
    move(initial);
}
