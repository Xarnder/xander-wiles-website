import { DEFAULT_AI_PROVIDER } from './config.js';
import { chooseAiPosition } from './ai-position.js';
import { buildAiProviderRequest } from './ai-prompts.js';
/**
 * AI tab. Finder / Pinned can drop a note into the composer as context or as the only file to edit.
 * An edit is reviewed as the previous text beside the proposal, with changed lines highlighted.
 */

import { annotateDiff, applyAiProposal, formatDiffCounts, formatAiCost, previewAiCost } from './ai.js';
import { recordAiCall, renderAiUsage } from './ai-usage.js';
import { displayNoteTitle, revealAiError } from './ui.js';
import { addAiHistoryTurn, commitAiSession, createAiHistorySession, createAiSaveAttempt } from './ai-history.js';
import { promptAiNoteSwitch } from './ai-note-switch.js';

const TASK_COPY = {
    expand: {
        instructionLabel: 'Direction (optional)',
        instructionPlaceholder: 'Example: add a concrete next step',
        instructionRequired: false,
    },
    header: {
        instructionLabel: 'Direction (optional)',
        instructionPlaceholder: 'Example: sound like a project brief',
        instructionRequired: false,
    },
    summarize: {
        instructionLabel: 'Focus (optional)',
        instructionPlaceholder: 'Example: keep only the decisions',
        instructionRequired: false,
    },
    revise: {
        instructionLabel: 'Message',
        instructionPlaceholder: 'Describe what to add or change in the selected note',
        instructionRequired: true,
    },
};

/** @type {ReturnType<typeof readEls> | null} */
let nodes = null;
/** @type {null | {
 *   getDocument: Function,
 *   getToken: Function,
 *   onAcceptFile: (file: { fileId: string, fileName: string, markdown: string }) => Promise<boolean>,
 *   onSave: (note: { id: string, name: string, markdown: string }) => Promise<{ id: string, markdown: string }>,
 *   onSaved: (note: { id: string, name: string, original: string, markdown: string }) => void,
 *   onGoFinder: Function,
 * }} */
let deps = null;
/** @type {Array<{ id: string, name: string, content: string, role: 'context' | 'add' | 'edit' }>} */
let attachments = [];
/** @type {null | {
 *   kind: 'edit' | 'reply',
 *   task: string,
 *   fileId: string,
 *   fileName: string,
 *   original: string,
 *   selection: string,
 *   proposal: string,
 *   markdown: string,
 * }} */
let pending = null;
let lastEdit = null;
let accepting = false;
let saving = false;
let running = false;
let task = 'revise';
let lastInstruction = '';
let requestStartedAt = null;
let requestTimer = null;
let historySession = null;
let saveAttempt = null;
let changingNote = false;
let insertionTarget = null;

function positionChanged() {
    if (!insertionTarget) return false;
    const file = targetFile();
    return file?.id !== insertionTarget.id || file.content !== insertionTarget.content ||
        (insertionTarget.requireOpen && deps.getDocument().fileId !== file.id);
}

function sessionLocked() {
    return running || accepting || saving || changingNote || Boolean(saveAttempt);
}

export function isAiBusy() {
    return running || accepting || saving || changingNote;
}

/** Preserve unaccepted proposals and saves whose history still needs confirmation. */
function unsavedAiNote() {
    if (saveAttempt) {
        const note = saveAttempt.record.note;
        return { fileId: note?.id || pending?.fileId, fileName: note?.name || pending?.fileName };
    }
    return pending?.kind === 'edit' ? pending : lastEdit;
}

/** Call before fetching or opening a replacement file, while the original session is still intact. */
export async function confirmAiNoteChange(file) {
    if (isAiBusy()) return false;
    const previous = unsavedAiNote();
    if (!previous || (file?.id && previous.fileId === file.id)) return true;
    changingNote = true;
    syncAiPanel();
    try {
        return await promptAiNoteSwitch(nodes?.switchDialog, {
            previousName: previous.fileName,
            nextName: file?.name,
            onSave: saveAiSession,
        });
    } finally {
        changingNote = false;
        syncAiPanel();
    }
}

export function clearAiSession() {
    if (nodes) resetAiSession();
}

function readEls() {
    return {
        contentPane: document.querySelector('.ai-content-scroll'),
        timer: document.getElementById('ai-wait-timer'),
        reset: document.getElementById('ai-reset'),
        resetDialog: document.getElementById('ai-reset-dialog'),
        resetStatus: document.getElementById('ai-reset-status'),
        resetSlider: document.getElementById('ai-reset-slider'),
        resetCancel: document.getElementById('ai-reset-cancel'),
        switchDialog: document.getElementById('ai-switch-note-dialog'),
        help: document.querySelector('.ai-help'),
        provider: document.getElementById('ai-provider'),
        compactBullets: document.getElementById('ai-compact-bullets'),
        nestedBullets: document.getElementById('ai-nested-bullets'),
        explainBetter: document.getElementById('ai-explain-better'),
        includeDateTags: document.getElementById('ai-include-date-tags'),
        empty: document.getElementById('ai-empty'),
        active: document.getElementById('ai-active'),
        title: document.getElementById('ai-file-title'),
        attachments: document.getElementById('ai-attachments'),
        position: document.getElementById('ai-position'),
        changePosition: document.getElementById('ai-position-change'),
        clearPosition: document.getElementById('ai-position-clear'),
        modeControls: document.getElementById('ai-mode-controls'),
        useOpen: document.getElementById('ai-use-open'),
        thread: document.getElementById('ai-thread'),
        copyMessage: document.getElementById('ai-copy-message'),
        selectionField: document.getElementById('ai-selection-field'),
        selection: document.getElementById('ai-selection'),
        instructionLabel: document.getElementById('ai-instruction-label'),
        instruction: document.getElementById('ai-instruction'),
        run: document.getElementById('ai-run'),
        save: document.getElementById('ai-save'),
        preview: document.getElementById('ai-cost-preview'),
        promptPreview: document.getElementById('ai-prompt-preview'),
        promptDetails: document.getElementById('ai-prompt-details'),
        status: document.getElementById('ai-status'),
        error: document.getElementById('ai-error'),
        cost: document.getElementById('ai-cost'),
        resultWrap: document.getElementById('ai-result-wrap'),
        reply: document.getElementById('ai-reply'),
        diff: document.getElementById('ai-diff'),
        discard: document.getElementById('ai-discard'),
        goFinder: document.getElementById('ai-go-edit'),
        tasks: document.querySelectorAll('[data-ai-task]'),
    };
}

/** The current draft always wins; an empty draft repeats the last sent instruction. */
export function chooseAiInstruction(draft, previous) {
    return String(draft ?? '').trim() || String(previous ?? '').trim();
}

function paintSendAction() {
    if (!nodes?.run) return;
    const hasPrevious = Boolean(lastInstruction);
    const hasDraft = Boolean(nodes.instruction?.value.trim());
    nodes.run.textContent = running ? 'Sending to AI…'
        : hasPrevious && hasDraft ? 'Send new message'
        : hasPrevious ? 'Send Again' : 'Send';
    nodes.run.title = hasDraft ? 'Send the message currently in the input box.'
        : hasPrevious ? 'Input is empty: resend the last sent message.' : 'Send your message.';
}

export function formatAiWaitTime(milliseconds) {
    const seconds = Math.max(0, Math.floor(milliseconds / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function paintRequestTime(label = 'Waiting for AI') {
    if (!nodes?.timer || requestStartedAt === null) return;
    nodes.timer.hidden = false;
    nodes.timer.textContent = `${label} · ${formatAiWaitTime(Date.now() - requestStartedAt)}`;
}

function startRequestTimer() {
    clearInterval(requestTimer);
    requestStartedAt = Date.now();
    paintRequestTime();
    requestTimer = setInterval(() => paintRequestTime(), 1000);
}

function finishRequestTimer(receivedResponse) {
    clearInterval(requestTimer);
    requestTimer = null;
    paintRequestTime(receivedResponse ? 'Response received in' : 'Request ended after');
}

function setStatus(message, kind = '') {
    if (!nodes?.status) return;
    if (kind !== 'error' && nodes.help) nodes.help.open = false;
    if (nodes.error) {
        nodes.error.hidden = !message || kind !== 'error';
        nodes.error.textContent = kind === 'error' ? message : '';
    }
    if (!message) {
        nodes.status.hidden = true;
        nodes.status.textContent = '';
        nodes.status.classList.remove('is-error', 'is-ok');
        return;
    }
    nodes.status.hidden = false;
    nodes.status.textContent = message;
    nodes.status.classList.toggle('is-error', kind === 'error');
    nodes.status.classList.toggle('is-ok', kind === 'ok');
    if (kind === 'error') revealAiError(nodes.status);
}

function paintTask() {
    if (!nodes) return;
    const copy = TASK_COPY[task] || TASK_COPY.revise;
    for (const btn of nodes.tasks) {
        const active = btn.dataset.aiTask === task;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
    }
    if (nodes.selectionField) nodes.selectionField.hidden = task !== 'expand';
    if (nodes.instructionLabel) nodes.instructionLabel.textContent = 'Input text box';
    if (nodes.instruction) nodes.instruction.placeholder = copy.instructionPlaceholder;
}

function clearProposal() {
    pending = null;
    if (nodes?.resultWrap) nodes.resultWrap.hidden = true;
    if (nodes?.reply) {
        nodes.reply.hidden = true;
        nodes.reply.textContent = '';
    }
    if (nodes?.diff) {
        nodes.diff.hidden = true;
        nodes.diff.replaceChildren();
    }
    hideCost();
}

function hideCost() {
    if (!nodes?.cost) return;
    nodes.cost.hidden = true;
    nodes.cost.textContent = '';
}

function showCost(usage) {
    if (!nodes?.cost) return;
    const text = formatAiCost(usage);
    nodes.cost.hidden = !text;
    nodes.cost.textContent = text ? `${usage.provider === 'openai' ? 'OpenAI' : 'Gemini'} · ${text}` : '';
}

function buildCurrentAiRequest() {
    const editing = editAttachment();
    const contexts = attachments.filter(file => file.role === 'context');
    const asking = contexts.length > 0 && !editing;
    const addOnly = !asking && (editing?.role || 'add') === 'add';
    const sentTask = asking ? 'context' : addOnly ? 'revise' : task;
    return {
        provider: nodes.provider?.value || DEFAULT_AI_PROVIDER,
        addOnly,
        ...(addOnly && insertionTarget ? { afterLine: insertionTarget.afterLine } : {}),
        compactBullets: nodes.compactBullets?.checked !== false,
        nestedBullets: nodes.nestedBullets?.checked !== false,
        explainBetter: nodes.explainBetter?.checked !== false,
        includeDateTags: nodes.includeDateTags?.checked !== false,
        task: sentTask,
        markdown: asking ? '' : targetFile()?.content || '',
        selection: sentTask === 'expand' ? nodes.selection?.value || '' : '',
        instruction: chooseAiInstruction(nodes.instruction?.value, lastInstruction),
        contextFiles: contexts.map(file => ({ name: file.name, markdown: file.content })),
    };
}

function refreshPromptPreview() {
    if (!nodes?.promptPreview || !nodes.promptDetails?.open || !deps) return;
    const request = buildCurrentAiRequest();
    nodes.promptPreview.textContent = JSON.stringify({
        editorApi: { endpoint: '/api/markdown-gemini', body: request },
        providerApi: {
            endpoint: request.provider === 'openai' ? 'https://api.openai.com/v1/responses' : 'https://generativelanguage.googleapis.com/v1beta/interactions',
            body: buildAiProviderRequest(request),
        },
    }, null, 2);
}

/** Let the AI pane scroll; the message field itself always fits all of its text. */
function resizeAiInstruction() {
    const input = nodes?.instruction;
    if (!input?.getClientRects().length) return;
    const pane = nodes.contentPane;
    const scrollTop = pane?.scrollTop;
    input.style.height = 'auto';
    const borders = input.offsetHeight - input.clientHeight;
    input.style.height = `${input.scrollHeight + borders}px`;
    // A newly visible pane scrollbar can narrow the field and wrap one more line.
    if (input.scrollHeight > input.clientHeight) input.style.height = `${input.scrollHeight + borders}px`;
    input.scrollTop = 0;
    // Temporarily shrinking for measurement must not jump the surrounding pane.
    if (pane) pane.scrollTop = scrollTop;
}

function refreshCostPreview() {
    resizeAiInstruction();
    refreshPromptPreview();
    if (!nodes?.preview || !deps) return;
    const doc = deps.getDocument();
    const editing = editAttachment();
    const contexts = attachments.filter((file) => file.role === 'context');
    const asking = contexts.length > 0 && !editing;
    const source = asking ? null : editing || (doc?.fileId ? doc : null);
    const text = previewAiCost({
        provider: nodes.provider?.value,
        addOnly: !asking && (editing?.role || 'add') === 'add',
        task: asking ? 'context' : task,
        markdown: source?.content || '',
        selection: nodes.selection?.value || '',
        instruction: chooseAiInstruction(nodes.instruction?.value, lastInstruction),
        contextFiles: contexts.map((file) => ({ name: file.name, markdown: file.content })),
    });
    nodes.preview.hidden = !text;
    nodes.preview.textContent = text;
}

function editAttachment() {
    return attachments.find((file) => file.role !== 'context') || null;
}

/** Remember a Raw selection so Expand can use it after the user opens the AI tab. */
export function captureAiSelection(text) {
    if (sessionLocked()) return;
    const value = String(text || '').trim();
    if (!value || !nodes?.selection) return;
    nodes.selection.value = value;
}

/**
 * @param {{ id: string, name?: string, content: string, role?: 'context' | 'add' | 'edit' }} file
 * @param {number} [afterLine] Fixed gap in the open note for Add only.
 */
export async function attachAiFile(file, afterLine) {
    const id = String(file?.id || '');
    if (!id || !(await confirmAiNoteChange(file))) return false;
    // Opening the same note again must not discard its pending proposal or unfinished save.
    if (unsavedAiNote()?.fileId === id) return afterLine === undefined;
    if (sessionLocked()) return false;
    const content = String(file?.content ?? '');
    const role = file.role === 'context' ? 'context' : file.role === 'edit' ? 'edit' : 'add';
    if (role !== 'context' || insertionTarget?.id === id) {
        insertionTarget = afterLine === undefined ? null : { id, content, afterLine, requireOpen: true };
    }
    if (role !== 'context') {
        for (const existing of attachments) {
            if (existing.role !== 'context' && existing.id !== id) existing.role = 'context';
        }
    }
    const current = attachments.find((entry) => entry.id === id);
    if (current) {
        current.name = file.name || current.name;
        current.content = content;
        current.role = role;
    } else {
        attachments.push({
            id,
            name: file.name || 'note.md',
            content,
            role,
        });
    }
    if (attachments.length > 4) attachments = attachments.slice(-4);
    task = role !== 'context' ? 'revise' : task;
    clearProposal();
    paintTask();
    syncAiPanel();
    nodes?.instruction?.focus();
    return true;
}

function setAttachmentRole(id, role) {
    if (sessionLocked()) return;
    const file = attachments.find((entry) => entry.id === id);
    if (!file) return;
    if (role !== 'add' || id !== insertionTarget?.id) insertionTarget = null;
    if (role !== 'context') {
        for (const entry of attachments) entry.role = entry.id === id ? role : 'context';
        task = 'revise';
        paintTask();
    } else {
        file.role = 'context';
    }
    clearProposal();
    syncAiPanel();
}

function removeAttachment(id) {
    if (sessionLocked()) return;
    if (insertionTarget?.id === id) insertionTarget = null;
    attachments = attachments.filter((entry) => entry.id !== id);
    if (pending?.fileId === id) clearProposal();
    syncAiPanel();
}

function buildModeToggle(file) {
        const modes = document.createElement('div');
        modes.className = 'ai-chip-modes';
        modes.setAttribute('role', 'radiogroup');
        modes.setAttribute('aria-label', `How to use ${file.name}`);

        for (const role of ['context', 'add', 'edit']) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ai-chip-mode';
            btn.textContent = role === 'context' ? 'Context' : role === 'add' ? 'Add only' : 'Subtract and add';
            const active = file.role === role;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('role', 'radio');
            btn.setAttribute('aria-checked', active ? 'true' : 'false');
            btn.addEventListener('click', () => {
                if (sessionLocked()) return;
                if (attachments.some(entry => entry.id === file.id)) setAttachmentRole(file.id, role);
                else attachAiFile({ ...file, role });
            });
            modes.append(btn);
        }

    return modes;
}

function renderAttachments() {
    const host = nodes?.attachments;
    if (!host) return;
    host.replaceChildren();
    const doc = deps?.getDocument();
    const primary = editAttachment() || attachments[0] || (doc?.fileId ? {
        id: doc.fileId, name: doc.fileName, content: doc.content || '', role: 'add',
    } : null);
    nodes.modeControls?.replaceChildren();
    if (primary) nodes.modeControls?.append(buildModeToggle(primary));
    host.hidden = attachments.length === 0;
    for (const file of attachments) {
        const chip = document.createElement('div');
        chip.className = 'ai-chip';

        const name = document.createElement('p');
        name.className = 'ai-chip-name';
        name.textContent = displayNoteTitle(file.name);
        name.title = file.name;

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'ai-chip-remove';
        remove.textContent = 'Remove';
        remove.addEventListener('click', () => removeAttachment(file.id));

        if (file.id === primary?.id) chip.append(name, remove);
        else chip.append(name, buildModeToggle(file), remove);
        host.append(chip);
    }
}

function showSentMessage(text) {
    if (!nodes?.thread || !text) return;
    const title = document.createElement('h3');
    title.className = 'ai-sent-title';
    title.textContent = 'Message sent:';
    const message = document.createElement('p');
    message.className = 'ai-sent-message';
    message.textContent = text;
    nodes.thread.replaceChildren(title, message);
    nodes.thread.hidden = false;
}

/** Scroll only the AI content pane, leaving the PWA shell and Send dock in place. */
export function scrollAiReviewIntoView(review) {
    const pane = review?.closest('.ai-content-scroll');
    if (!pane) return;
    // Wait for the result and the finished-request controls to settle before measuring.
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!review.isConnected || review.closest('[hidden]')) return;
        const top = pane.scrollTop + review.getBoundingClientRect().top
            - pane.getBoundingClientRect().top - pane.clientTop - 8;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        pane.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? 'auto' : 'smooth' });
    }));
}

const AI_DIFF_JUMP_LIMIT = 4;

function renderDiff(before, after) {
    const host = nodes?.diff;
    if (!host) return;
    return fillAiDiff(host, before, after);
}

/**
 * Paint the review: counts and the first changed lines, then the numbered preview.
 * @param {HTMLElement} host
 * @param {string} before
 * @param {string} after
 * @returns {boolean}
 */
export function fillAiDiff(host, before, after) {
    host.replaceChildren();
    const summary = annotateDiff(before, after);
    if (!summary.changes.length) {
        host.hidden = true;
        return false;
    }

    const intro = document.createElement('div');
    intro.className = 'ai-diff-summary';

    const counts = document.createElement('p');
    counts.className = 'ai-diff-counts';
    counts.textContent = formatDiffCounts(summary);
    intro.append(counts);

    const jumps = document.createElement('div');
    jumps.className = 'ai-diff-jumps';
    const jumpLabel = document.createElement('p');
    jumpLabel.className = 'ai-diff-jump-label';
    const shown = summary.changes.slice(0, AI_DIFF_JUMP_LIMIT);
    jumpLabel.textContent =
        summary.changes.length > shown.length
            ? `First ${shown.length} changed lines`
            : 'Changed lines';
    jumps.append(jumpLabel);
    for (let index = 0; index < shown.length; index += 1) {
        const change = shown[index];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ai-diff-jump ai-diff-jump--${change.type}`;
        btn.dataset.aiJump = String(index);

        const line = document.createElement('span');
        line.className = 'ai-diff-jump-line';
        line.textContent = `Line ${change.line}`;

        const kind = document.createElement('span');
        kind.className = 'ai-diff-jump-kind';
        kind.textContent = change.type === 'del' ? 'removed' : 'added';

        const snippet = document.createElement('span');
        snippet.className = 'ai-diff-jump-text';
        snippet.textContent = diffSnippet(change.text);

        btn.append(line, kind, snippet);
        btn.addEventListener('click', () => focusDiffChange(host, index));
        jumps.append(btn);
    }
    intro.append(jumps);

    const legend = document.createElement('p');
    legend.className = 'ai-diff-legend';
    for (const [cls, label] of [
        ['ai-diff-swatch--del', 'Removed'],
        ['ai-diff-swatch--add', 'Added'],
    ]) {
        const swatch = document.createElement('span');
        swatch.className = `ai-diff-swatch ${cls}`;
        swatch.textContent = label;
        legend.append(swatch);
    }

    const scroll = document.createElement('div');
    scroll.className = 'ai-diff-scroll';
    const head = document.createElement('div');
    head.className = 'ai-diff-head';
    for (const label of ['Previous', 'Proposed']) {
        const span = document.createElement('span');
        span.textContent = label;
        head.append(span);
    }
    scroll.append(head);

    let changeIndex = 0;
    for (const op of summary.ops) {
        const row = document.createElement('div');
        row.className = 'ai-diff-row';
        if (op.type === 'equal') {
            row.append(
                diffCell('equal', op.text, op.beforeLine),
                diffCell('equal', op.text, op.afterLine)
            );
        } else if (op.type === 'del') {
            row.dataset.aiChange = String(changeIndex);
            changeIndex += 1;
            row.append(diffCell('del', op.text, op.beforeLine), diffCell('pad', '', null));
        } else {
            row.dataset.aiChange = String(changeIndex);
            changeIndex += 1;
            row.append(diffCell('pad', '', null), diffCell('add', op.text, op.afterLine));
        }
        scroll.append(row);
    }

    host.append(intro, legend, scroll);
    host.hidden = false;
    return true;
}

/**
 * @param {HTMLElement} host
 * @param {number} index
 */
function focusDiffChange(host, index) {
    const row = host.querySelector(`[data-ai-change="${index}"]`);
    if (!(row instanceof HTMLElement)) return;
    host.querySelectorAll('.ai-diff-row.is-ai-jump').forEach((node) => {
        node.classList.remove('is-ai-jump');
    });
    row.classList.add('is-ai-jump');
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/**
 * @param {string} text
 */
function diffSnippet(text) {
    const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!flat) return '(blank line)';
    return flat.length > 72 ? `${flat.slice(0, 71)}…` : flat;
}

/**
 * @param {'equal' | 'add' | 'del' | 'pad'} kind
 * @param {string} text
 * @param {number | null | undefined} lineNo
 */
function diffCell(kind, text, lineNo) {
    const cell = document.createElement('div');
    cell.className = `ai-diff-cell ai-diff-cell--${kind}`;
    const line = document.createElement('span');
    line.className = 'ai-diff-line';
    line.textContent = lineNo ? String(lineNo) : '';
    const mark = document.createElement('span');
    mark.className = 'ai-diff-mark';
    mark.textContent = kind === 'del' ? '−' : kind === 'add' ? '+' : '';
    const body = document.createElement('span');
    body.className = 'ai-diff-text';
    body.textContent = text;
    cell.append(line, mark, body);
    return cell;
}

function refreshResetStatus() {
    const doc = deps?.getDocument();
    if (lastEdit && doc?.fileId === lastEdit.fileId && doc.savedContent === lastEdit.markdown) {
        lastEdit.saved = true;
    }
    if (!nodes?.resetStatus) return;
    nodes.resetStatus.textContent = pending?.kind === 'edit'
        ? 'Last AI edits: not saved — this proposal has not been accepted. Reset will discard it.'
        : !lastEdit ? 'No AI edits to save in this session.'
        : lastEdit.saved ? 'Last AI edits: saved to Drive.'
        : doc?.fileId === lastEdit.fileId && doc.status === 'saving'
            ? 'Last AI edits: saving to Drive. Reset will not interrupt the save.'
            : 'Last AI edits: not confirmed saved to Drive. Reset keeps accepted edits in the document; save the note to keep them in Drive.';
    if (saveAttempt) nodes.resetStatus.textContent += saveAttempt.file
        ? ' A recovery snapshot is in AI history, but the history save is not yet confirmed. Retry Save to finish.'
        : ' AI history has not been confirmed saved. Retry Save to keep this session before resetting.';
}

function resetAiSession(afterSave = false) {
    if (running || accepting || ((saving || changingNote) && !afterSave)) return;
    attachments = [];
    insertionTarget = null;
    clearProposal();
    lastEdit = null;
    lastInstruction = '';
    historySession = null;
    saveAttempt = null;
    requestStartedAt = null;
    if (nodes.timer) nodes.timer.hidden = true;
    nodes.thread?.replaceChildren();
    if (nodes.thread) nodes.thread.hidden = true;
    if (nodes.instruction) nodes.instruction.value = '';
    if (nodes.selection) nodes.selection.value = '';
    if (nodes.promptDetails) nodes.promptDetails.open = false;
    if (nodes.promptPreview) nodes.promptPreview.textContent = '';
    task = 'revise';
    paintTask();
    setStatus('AI session reset.');
    nodes.resetDialog.close();
    syncAiPanel();
    if (nodes.contentPane) nodes.contentPane.scrollTop = 0;
}

/** Shared by the sticky Save action and the save-before-switching dialog. */
async function saveAiSession(onStage = () => {}) {
    if (running || accepting || saving || !historySession) return false;
    if (pending && positionChanged()) {
        setStatus('The note changed. Discard the proposal and choose a new position.', 'error');
        return false;
    }
    saving = true;
    syncAiPanel();
    try {
        if (!saveAttempt) {
            const edit = pending?.kind === 'edit' ? pending : lastEdit;
            const note = edit ? { id: edit.fileId, name: edit.fileName, original: edit.original, markdown: edit.markdown } : null;
            saveAttempt = createAiSaveAttempt(historySession, note);
        }
        // Keep the destination before commitAiSession clears the AI session on success.
        const savedNote = saveAttempt.record.note;
        await commitAiSession(saveAttempt, {
            async saveNote(note) {
                if (pending?.kind === 'edit' && !(await acceptProposal())) {
                    throw new Error('The proposal could not be applied. Your history snapshot is safe; resolve the note change or reset this session.');
                }
                return deps.onSave(note);
            },
            reset: () => resetAiSession(true),
            onStage: message => {
                if (nodes.timer) { nodes.timer.hidden = false; nodes.timer.textContent = message; }
                onStage(message);
            },
        });
        if (nodes.timer) {
            nodes.timer.hidden = false;
            nodes.timer.textContent = 'Saved to AI history · Session reset';
        }
        setStatus('Saved and verified. View this session in Settings → AI → AI history.', 'ok');
        return { note: savedNote };
    } catch (err) {
        const saved = saveAttempt?.receipt ? 'The note is saved, but AI history still needs confirmation. ' : '';
        const message = `${saved}${err?.message || 'Could not save the note.'} The session has not been reset.`;
        setStatus(`${message} Retry Save, or use Reset to leave this session.`, 'error');
        if (nodes.timer) nodes.timer.textContent = 'Save incomplete · Session kept';
        throw new Error(message);
    } finally {
        saving = false;
        syncAiPanel();
    }
}

export function syncAiPanel() {
    if (!nodes || !deps) return;
    const busySession = running || accepting || saving;
    refreshResetStatus();
    if (nodes.copyMessage) {
        nodes.copyMessage.hidden = !lastInstruction;
        nodes.copyMessage.disabled = sessionLocked();
    }
    if (nodes.reset) nodes.reset.disabled = isAiBusy();
    const doc = deps.getDocument();
    const open = Boolean(doc?.fileId);
    const ready = attachments.length > 0 || open;
    if (nodes.empty) nodes.empty.hidden = ready;
    if (nodes.active) nodes.active.hidden = !ready;
    if (nodes.title) {
        const editing = editAttachment();
        const named =
            editing?.name ||
            (attachments.length === 1 ? attachments[0].name : '') ||
            doc?.fileName ||
            '';
        const title = named ? `Opened note: ${named}` : '';
        nodes.title.textContent = title;
        nodes.title.hidden = !title;
        nodes.title.title = named || title;
    }
    renderAttachments();
    if (nodes.position) {
        const n = insertionTarget?.afterLine;
        nodes.position.hidden = !positionFile() || Boolean(pending && !insertionTarget);
        nodes.changePosition.hidden = Boolean(pending);
        nodes.changePosition.textContent = insertionTarget ? 'Change position' : 'Choose position';
        nodes.clearPosition.hidden = !insertionTarget || Boolean(pending);
        nodes.position.querySelector('span').textContent = positionChanged()
            ? (pending ? 'Note changed. Discard this proposal and choose a new position.'
                : 'Note changed. Choose a new position or let AI choose.')
            : !insertionTarget ? 'AI chooses where to insert'
            : n === 0 ? 'Insert at the start of the note' : `Insert after line ${n}`;
    }
    const editingRole = editAttachment()?.role || 'add';
    if (nodes.tasks[0]?.parentElement) nodes.tasks[0].parentElement.hidden = editingRole !== 'edit';
    if (nodes.selectionField && editingRole !== 'edit') nodes.selectionField.hidden = true;
    if (nodes.useOpen) {
        const already = Boolean(doc?.fileId && attachments.some((file) => file.id === doc.fileId));
        nodes.useOpen.hidden = !open || already;
    }
    if (pending && editAttachment() && pending.fileId !== editAttachment().id) clearProposal();
    const target = editAttachment();
    const blocked =
        positionChanged() || sessionLocked() ||
        (target &&
            doc?.fileId === target.id &&
            (doc.status === 'saving' || doc.status === 'conflict'));
    const hasResponse = Boolean(pending || lastEdit || saveAttempt || historySession?.turns.some(turn => turn.response));
    nodes.run?.closest('.ai-send-dock')?.classList.toggle('has-response', hasResponse);
    if (nodes.run) {
        nodes.run.disabled = Boolean(blocked) || (!target && !attachments.length && !open);
        nodes.run.classList.toggle('is-loading', running);
        nodes.run.setAttribute('aria-busy', String(running));
        paintSendAction();
    }
    if (nodes.save) {
        nodes.save.hidden = !hasResponse;
        const busy = saving || doc?.status === 'saving';
        nodes.save.disabled = isAiBusy() || busy || !hasResponse || Boolean(pending && positionChanged());
        nodes.save.textContent = busy ? 'Saving…' : 'Save';
        nodes.save.setAttribute('aria-busy', String(busy));
        nodes.save.title = 'Save and verify the note and AI history, reset AI, then open the saved changes in Preview.';
    }
    if (nodes.instruction) {
        nodes.instruction.disabled = sessionLocked();
        nodes.instruction.setAttribute('aria-busy', String(busySession));
    }
    if (nodes.selection) nodes.selection.disabled = sessionLocked();
    if (nodes.discard) nodes.discard.disabled = sessionLocked();
    if (nodes.contentPane) {
        nodes.contentPane.inert = busySession;
        nodes.contentPane.classList.toggle('is-processing', busySession);
        nodes.contentPane.setAttribute('aria-busy', String(busySession));
        for (const control of nodes.contentPane.querySelectorAll('button, select, input')) {
            if (control === nodes.reset || control === nodes.discard) continue;
            control.disabled = sessionLocked();
        }
    }
    refreshCostPreview();
}

/**
 * @param {{
 *   getDocument: () => { fileId?: string, fileName?: string, content?: string, status?: string },
 *   getToken: () => Promise<string | null>,
 *   onAcceptFile: (file: { fileId: string, fileName: string, markdown: string }) => Promise<boolean>,
 *   onSave: (note: { id: string, name: string, markdown: string }) => Promise<{ id: string, markdown: string }>,
 *   onSaved: (note: { id: string, name: string, original: string, markdown: string }) => void,
 *   onGoFinder: () => void,
 * }} options
 */
export function initAiPanel(options) {
    deps = options;
    nodes = readEls();
    if (!nodes.run || nodes.run.dataset.bound === '1') {
        syncAiPanel();
        return;
    }
    nodes.run.dataset.bound = '1';
    if (nodes.instruction && typeof ResizeObserver !== 'undefined') {
        let previousWidth = 0;
        let resizeFrame = 0;
        const observer = new ResizeObserver(([entry]) => {
            const width = entry.contentRect.width;
            if (width === previousWidth) return;
            previousWidth = width;
            // Resize outside the observer callback to avoid Safari layout-loop warnings.
            cancelAnimationFrame(resizeFrame);
            resizeFrame = requestAnimationFrame(resizeAiInstruction);
        });
        observer.observe(nodes.instruction);
    } else {
        window.addEventListener('resize', resizeAiInstruction);
    }
    document.fonts?.ready.then(resizeAiInstruction);
    nodes.changePosition?.addEventListener('click', changeInsertionPosition);
    nodes.clearPosition?.addEventListener('click', () => {
        if (sessionLocked() || pending) return;
        insertionTarget = null;
        syncAiPanel();
    });
    nodes.promptDetails?.addEventListener('toggle', refreshPromptPreview);
    if (nodes.explainBetter) {
        try { nodes.explainBetter.checked = localStorage.getItem('md-editor:ai-explain-better') !== '0'; } catch { /* Enabled by default. */ }
        nodes.explainBetter.addEventListener('change', () => {
            refreshPromptPreview();
            try { localStorage.setItem('md-editor:ai-explain-better', nodes.explainBetter.checked ? '1' : '0'); } catch { /* Session preference still works. */ }
        });
    }
    if (nodes.nestedBullets) {
        try { nodes.nestedBullets.checked = localStorage.getItem('md-editor:ai-nested-bullets') !== '0'; } catch { /* Enabled by default. */ }
        nodes.nestedBullets.addEventListener('change', () => {
            refreshPromptPreview();
            try { localStorage.setItem('md-editor:ai-nested-bullets', nodes.nestedBullets.checked ? '1' : '0'); } catch { /* Session preference still works. */ }
        });
    }
    if (nodes.includeDateTags) {
        try { nodes.includeDateTags.checked = localStorage.getItem('md-editor:ai-include-date-tags') !== '0'; } catch { /* Enabled by default. */ }
        nodes.includeDateTags.addEventListener('change', () => {
            refreshPromptPreview();
            try { localStorage.setItem('md-editor:ai-include-date-tags', nodes.includeDateTags.checked ? '1' : '0'); } catch { /* Session preference still works. */ }
        });
    }
    if (nodes.compactBullets) {
        try { nodes.compactBullets.checked = localStorage.getItem('md-editor:ai-compact-bullets') !== '0'; } catch { /* Default stays enabled. */ }
        nodes.compactBullets.addEventListener('change', () => {
            refreshPromptPreview();
            try { localStorage.setItem('md-editor:ai-compact-bullets', nodes.compactBullets.checked ? '1' : '0'); } catch { /* Works for this session. */ }
        });
    }
    nodes.save?.addEventListener('click', async () => {
        if (nodes.save.disabled) return;
        let result;
        try { result = await saveAiSession(); } catch { return; } // Save already reports its error.
        // Only the main Save navigates; Save and reset in the switch dialog continues to its requested note.
        if (result?.note) {
            try { await deps.onSaved?.(result.note); } catch (err) {
                setStatus(`The note and AI history were saved, but Preview could not open: ${err?.message || 'Try opening the note in Edit.'}`, 'error');
            }
        }
    });
    if (nodes.help) nodes.help.open = false;
    nodes.reset?.addEventListener('click', () => {
        refreshResetStatus();
        nodes.resetSlider.value = '0';
        nodes.resetDialog.showModal();
    });
    nodes.resetCancel?.addEventListener('click', () => nodes.resetDialog.close());
    nodes.resetSlider?.addEventListener('change', () => {
        if (Number(nodes.resetSlider.value) === 100) resetAiSession();
        nodes.resetSlider.value = '0';
    });
    nodes.provider?.addEventListener('change', () => {
        hideCost();
        refreshCostPreview();
    });
    paintTask();

    for (const btn of nodes.tasks) {
        btn.addEventListener('click', () => {
            if (sessionLocked()) return;
            task = btn.dataset.aiTask || 'revise';
            clearProposal();
            setStatus('');
            paintTask();
            syncAiPanel();
        });
    }

    nodes.goFinder?.addEventListener('click', () => deps?.onGoFinder());
    nodes.useOpen?.addEventListener('click', () => {
        const doc = deps?.getDocument();
        if (!doc?.fileId) return;
        attachAiFile({
            id: doc.fileId,
            name: doc.fileName,
            content: doc.content || '',
            role: 'add',
        });
    });
    nodes.discard?.addEventListener('click', () => {
        if (sessionLocked()) return;
        const turn = historySession?.turns.at(-1);
        if (turn) turn.outcome = 'discarded';
        clearProposal();
        setStatus('Proposal discarded. The note was not changed.', 'ok');
        syncAiPanel();
    });
    const refreshPreview = () => {
        paintSendAction();
        refreshCostPreview();
    };
    nodes.copyMessage?.addEventListener('click', () => {
        if (sessionLocked() || !lastInstruction || !nodes.instruction) return;
        nodes.instruction.value = lastInstruction;
        refreshPreview();
        nodes.instruction.focus({ preventScroll: true });
        nodes.instruction.setSelectionRange(lastInstruction.length, lastInstruction.length);
        nodes.instruction.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    });
    nodes.instruction?.addEventListener('input', refreshPreview);
    nodes.selection?.addEventListener('input', refreshPreview);
    nodes.run.addEventListener('click', () => {
        runProposal().catch((err) => {
            setStatus(err?.message || 'AI request failed', 'error');
            syncAiPanel();
        });
    });
    syncAiPanel();
}

function targetFile() {
    const edit = editAttachment();
    const doc = deps?.getDocument();
    if (edit) return doc?.fileId === edit.id ? { ...edit, content: doc.content || '' } : edit;
    if (!doc?.fileId) return null;
    return {
        id: doc.fileId,
        name: doc.fileName || 'note.md',
        content: doc.content || '',
        role: 'add',
    };
}

// Context-only sessions have no edit target, even when a note is open in Edit.
function positionFile() {
    if (attachments.length && !editAttachment()) return null;
    const file = targetFile();
    return file?.role === 'add' ? file : null;
}

function changeInsertionPosition() {
    const file = positionFile();
    if (!file || sessionLocked() || pending) return;
    const { id, content } = file;
    const requireOpen = deps.getDocument().fileId === id;
    chooseAiPosition(content, insertionTarget?.afterLine ?? 0, afterLine => {
        const live = positionFile();
        if (sessionLocked() || pending || live?.id !== id || live.content !== content ||
            (requireOpen && deps.getDocument().fileId !== id)) {
            setStatus('The note changed. Choose the insertion position again.', 'error');
            syncAiPanel();
            return;
        }
        // Only update placement. Keep the draft, its selection and all attachments intact.
        insertionTarget = { id, content, afterLine, requireOpen };
        syncAiPanel();
        nodes.instruction?.focus();
    }, 'Use position');
}

async function runProposal() {
    if (!deps || !nodes || sessionLocked()) return;
    const doc = deps.getDocument();
    const editing = editAttachment();
    const contexts = attachments.filter((file) => file.role === 'context');
    const asking = contexts.length > 0 && !editing;
    if (!asking && !editing && !doc?.fileId) {
        setStatus('Open a note from Finder or Pinned first.', 'error');
        return;
    }
    if (editing && doc?.fileId === editing.id && doc.status === 'conflict') {
        setStatus('This note changed elsewhere. Resolve it in Edit, then try again.', 'error');
        return;
    }
    if (editing && doc?.fileId === editing.id && doc.status === 'saving') {
        setStatus('Wait for the current save to finish.', 'error');
        return;
    }

    const copy = TASK_COPY[task] || TASK_COPY.revise;
    const instruction = chooseAiInstruction(nodes.instruction?.value, lastInstruction);
    const selection = nodes.selection?.value ?? '';
    const addOnly = !asking && (editing?.role || 'add') === 'add';
    const sentTask = asking ? 'context' : addOnly ? 'revise' : task;
    if ((asking || addOnly || copy.instructionRequired) && !instruction) {
        setStatus(asking ? 'Ask something about the attached note.' : 'Say what should change.', 'error');
        return;
    }
    if (sentTask === 'expand' && !selection.trim()) {
        setStatus('Paste the passage to expand, or select it in Raw first.', 'error');
        return;
    }

    const source = asking ? contexts[0] : targetFile();
    if (!source) {
        setStatus('Choose a note to edit.', 'error');
        return;
    }

    if (positionChanged()) {
        syncAiPanel();
        return;
    }
    const requestBody = buildCurrentAiRequest();
    running = true;
    let receivedResponse = false;
    let historyTurn = null;
    startRequestTimer();
    setStatus('Preparing AI request…');
    syncAiPanel();
    try {
        const token = await deps.getToken();
        if (!token) {
            setStatus('Sign in again to use AI.', 'error');
            return;
        }

        lastInstruction = instruction;
        const previousTurn = historySession?.turns.at(-1);
        if (pending && previousTurn) previousTurn.outcome = 'superseded';
        clearProposal();
        setStatus(asking ? 'Reading the note…' : 'Editing the note…');
        syncAiPanel();
        showSentMessage(instruction || `${sentTask.charAt(0).toUpperCase()}${sentTask.slice(1)} (no additional instructions)`);
        if (nodes.instruction) nodes.instruction.value = '';
        refreshCostPreview();

        const provider = requestBody.provider;
        historySession ||= createAiHistorySession();
        const files = (asking ? contexts : [source, ...contexts]).map(file => ({
            id: file.id, name: file.name, role: file.role || 'add', markdown: file.content,
        }));
        historyTurn = addAiHistoryTurn(historySession, requestBody, files);
        let response;
        try {
            response = await fetch('/api/markdown-gemini', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(requestBody),
            });
        } catch {
            throw new Error('Could not reach the AI service.');
        }

        const payload = await response.json().catch(() => ({}));
        historyTurn.response = payload;
        if (!response.ok) {
            if (payload.usage) {
                recordAiCall({ ...payload.usage, provider, at: Date.now(), task: sentTask, fileName: source.name });
                renderAiUsage();
                showCost({ ...payload.usage, provider });
            }
            if (response.status === 404) {
                throw new Error(
                    'AI service is not running on this server. Deploy the API on Vercel, or run npm run dev locally.'
                );
            }
            throw new Error(payload.error || `AI request failed (${response.status})`);
        }

        receivedResponse = true;
        const usage = { ...payload.usage, provider };
        recordAiCall({
            ...usage,
            at: Date.now(),
            task: sentTask,
            fileName: source.name,
        });
        renderAiUsage();

        if (sentTask === 'context') {
            const reply = String(payload.reply || '').trim();
            if (!reply) throw new Error('The AI provider returned an empty answer.');
            if (nodes.reply) {
                nodes.reply.hidden = false;
                nodes.reply.textContent = reply;
            }
            if (nodes.resultWrap) nodes.resultWrap.hidden = false;
            pending = {
                kind: 'reply',
                task: 'context',
                fileId: source.id,
                fileName: source.name,
                original: source.content,
                selection: '',
                proposal: reply,
                markdown: '',
            };
            historyTurn.outcome = 'reply';
            setStatus('Answered from the attached note. The file was not changed.', 'ok');
            showCost(usage);
            syncAiPanel();
            return;
        }

        const live = targetFile();
        if (positionChanged() || !live || live.id !== source.id || live.content !== source.content) {
            historyTurn.outcome = 'stale';
            setStatus('That note changed. Send again.', 'error');
            showCost(usage);
            syncAiPanel();
            return;
        }

        const applied = applyAiProposal({
            task: sentTask,
            addOnly,
            afterLine: requestBody.afterLine,
            compactBullets: requestBody.compactBullets,
            original: source.content,
            selection,
            proposal: payload.markdown,
            additions: payload.additions,
        });
        if (!applied.ok) {
            historyTurn.outcome = 'invalid';
            historyTurn.error = applied.error;
            if (nodes.instruction) nodes.instruction.value = instruction;
            setStatus(applied.error, 'error');
            showCost(usage);
            syncAiPanel();
            return;
        }

        const hasChanges = renderDiff(source.content, applied.markdown);
        historyTurn.proposedMarkdown = applied.markdown;
        historyTurn.outcome = hasChanges ? 'proposal' : 'unchanged';
        if (!hasChanges) {
            setStatus('The model returned the same text.', 'ok');
            showCost(usage);
            syncAiPanel();
            return;
        }
        if (nodes.resultWrap) nodes.resultWrap.hidden = false;
        pending = {
            kind: 'edit',
            addOnly,
            task: sentTask,
            fileId: source.id,
            fileName: source.name,
            original: source.content,
            selection,
            proposal: payload.markdown,
            additions: payload.additions,
            markdown: applied.markdown,
        };
        setStatus('Removed lines are struck through. Added lines are highlighted. Save applies and saves this note. Discard leaves it unchanged.', 'ok');
        showCost(usage);
        syncAiPanel();
        scrollAiReviewIntoView(nodes.resultWrap);
    } catch (err) {
        if (historyTurn) { historyTurn.outcome = 'error'; historyTurn.error = err?.message || 'AI request failed'; }
        if (nodes.instruction && !nodes.instruction.value.trim()) nodes.instruction.value = instruction;
        throw err;
    } finally {
        if (historyTurn) historyTurn.elapsedMs = Date.now() - requestStartedAt;
        running = false;
        finishRequestTimer(receivedResponse);
        syncAiPanel();
    }
}

async function acceptProposal() {
    if (!deps || accepting || pending?.kind !== 'edit') return;
    const live = targetFile();
    if (positionChanged() || !live || live.id !== pending.fileId || live.content !== pending.original) {
        setStatus('That note changed. Send again.', 'error');
        clearProposal();
        syncAiPanel();
        return;
    }
    // Use the validated text the user reviewed, including its date tags.
    const proposal = pending;
    accepting = true;
    syncAiPanel();
    let ok;
    try {
        ok = await deps.onAcceptFile({
            fileId: proposal.fileId,
            fileName: proposal.fileName,
            markdown: proposal.markdown,
            original: proposal.original,
        });
    } finally {
        accepting = false;
        syncAiPanel();
    }
    if (!ok) return;
    insertionTarget = null;
    lastEdit = { fileId: proposal.fileId, fileName: proposal.fileName, original: proposal.original, markdown: proposal.markdown, saved: false };
    const chip = attachments.find((file) => file.id === proposal.fileId);
    if (chip) chip.content = proposal.markdown;
    clearProposal();
    setStatus('Applying changes and saving to Drive…', 'ok');
    syncAiPanel();
    return true;
}
