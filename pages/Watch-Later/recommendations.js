import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js';
import {
    getAuth,
    GoogleAuthProvider,
    signInWithPopup,
    signInWithRedirect,
    getRedirectResult,
    onAuthStateChanged,
    signOut,
    setPersistence,
    browserLocalPersistence,
} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js';
import {
    getFirestore,
    collection,
    onSnapshot,
    doc,
    setDoc,
    updateDoc,
    deleteDoc,
    serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';
import {
    TIERS,
    PUBLIC_COLLECTION,
    isOwner,
    watchLaterRedirect,
    safeImageUrl,
    youtubeId,
    youtubeSearchUrl,
    recommendationPayload,
    filterRecommendations,
} from './recommendations-model.mjs';

import { mountMediaEditor, bindTitleAutofill, populateGenrePicker, populateReleaseFields, readReleaseFields } from './media-editor.mjs';
import { mountDiscoverMobile } from './discover-mobile.mjs';
import { applyEditorFieldOrder } from './editor-preferences.mjs';
import { setPosterImage } from './poster-images.mjs';
import { getMediaMetadata } from './media-metadata.mjs';
import { mountCsvImport } from './csv-import.mjs';
import { appendReleaseBadge } from './release-status.mjs';
import { createTierPager, keepTierInView, lastTierPage, TIER_PAGE_SIZE } from './tier-pagination.mjs';
mountMediaEditor();

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = (id) => document.getElementById(id);
const board = $('tier-board');
const editor = $('recommendation-editor');
const form = $('recommendation-form');
const removeDialog = $('remove-dialog');
const signInButton = $('owner-sign-in');
let user = null;
let authResolved = false;
let items = [];
let type = 'movie';
let search = '';
const tierPages = new Map();
let editingId = null;
let editingItem = null;
let unsubscribe = null;
let loaded = false;
let failed = false;
let saving = false;
let toastTimer;
const compact = mountDiscoverMobile({
    canEdit: () => isOwner(user),
    addTitle: () => openEditor(),
    editTitle: item => openEditor(item),
    resetSearch: () => { tierPages.clear(); search = ''; $('search').value = ''; render(); },
});

const csvImport = mountCsvImport({ db, getUser: () => user, defaultDestination: () => type });

const persistence = setPersistence(auth, browserLocalPersistence).catch(() => {
    $('account-status').textContent =
        'Sign-in will last for this session only.';
});
getRedirectResult(auth).catch(() => {
    $('account-status').textContent =
        'Sign-in could not be completed. Please try again.';
});

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function toast(message) {
    $('toast').textContent = message;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        $('toast').hidden = true;
    }, 4500);
}

function showState(title, description, loading = false) {
    const state = $('collection-state');
    state.replaceChildren(element('h3', '', title), element('p', '', description));
    if (loading) {
        const spinner = element('span', 'loading-ring');
        spinner.setAttribute('aria-hidden', 'true');
        state.prepend(spinner);
    }
    state.hidden = false;
}

function card(item) {
    const article = element('article', 'recommendation-card');
    const cover = element('div', 'cover');
    const videoId = youtubeId(item.trailerUrl);
    const imageUrl =
        safeImageUrl(item.imageUrl) ||
        (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '');
    const img = element('img');
    setPosterImage(img, imageUrl);
    cover.append(img);
    cover.append(
        element(
            'span',
            'media-type',
            item.type === 'movie' ? 'MOVIE' : 'TV SHOW',
        ),
    );
    const open = element('button', 'compact-cover-action mobile-only');
    open.type = 'button';
    open.setAttribute('aria-label', `Open ${item.title}`);
    open.addEventListener('click', () => compact.openTitle(item, open));
    cover.append(open);
    const body = element('div', 'card-body');
    body.append(element('h3', '', item.title));
    appendReleaseBadge(body, item);
    if (item.year) body.append(element('span', 'card-year', item.year));
    const meta = [item.year, item.genre].filter(Boolean).join(' · ');
    if (meta) body.append(element('p', 'card-meta', meta));
    if (item.note) body.append(element('p', 'card-note', item.note));
    const actions = element('div', 'card-actions');
    const link = element('a', 'trailer-link', 'Search YouTube');
    link.href = youtubeSearchUrl(item);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `Search YouTube for ${item.title} and choose a video (opens in a new tab)`);
    actions.append(link);
    if (isOwner(user)) {
        const edit = element('button', 'edit-pick', 'Edit pick');
        edit.type = 'button';
        edit.setAttribute('aria-label', `Edit ${item.title}`);
        edit.addEventListener('click', () => openEditor(item));
        actions.append(edit);
    }
    body.append(actions);
    article.append(cover, body);
    return article;
}

function render() {
    if (!loaded || failed) return;
    const picksOfType = items.filter(item => item.type === type);
    const visible = filterRecommendations(picksOfType, { search });
    compact.syncCount(visible.length, picksOfType.length, !!search.trim());
    $('collection-count').textContent =
        `${visible.length} ${visible.length === 1 ? 'pick' : 'picks'}${visible.length !== picksOfType.length ? ` / ${picksOfType.length} total` : ''}`;
    $('collection-state').hidden = true;
    if (!items.length) {
        showState(
            'The collection is taking shape.',
            isOwner(user)
                ? 'Add your first recommendation above. It will appear here for everyone to explore.'
                : 'Xander hasn’t published any recommendations yet. Check back for the first picks.',
        );
    } else if (!visible.length) {
        showState(
            'No picks found just yet.',
            'Try another search or switch between Movies and TV Shows.',
        );
    }
    const fragment = document.createDocumentFragment();
    TIERS.forEach((tier) => {
        const entries = visible.filter((item) => item.tier === tier.id);
        const row = element('section', 'tier-row');
        row.dataset.tier = tier.id;
        row.setAttribute('aria-labelledby', `tier-${tier.id}`);
        const label = element('div', 'tier-label');
        const chip = element('span', 'tier-chip', tier.id);
        chip.setAttribute('aria-label', `Tier ${tier.id}`);
        const heading = element('h3', '', tier.name);
        heading.id = `tier-${tier.id}`;
        label.append(
            chip,
            heading,
            element('p', '', tier.description),
            element(
                'small',
                '',
                `${entries.length} ${entries.length === 1 ? 'pick' : 'picks'}`,
            ),
        );
        const list = element('div', 'tier-items');
        const pageKey = `${type}:${tier.id}`;
        const lastPage = lastTierPage(entries.length);
        let page = Math.min(tierPages.get(pageKey) ?? 0, lastPage);
        tierPages.set(pageKey, page);

        function renderPage() {
            const start = page * TIER_PAGE_SIZE;
            list.replaceChildren(...entries.slice(start, start + TIER_PAGE_SIZE).map(card));
            pager.update(page, lastPage);
        }

        const pager = createTierPager(tier.name, (direction) => {
            page += direction;
            tierPages.set(pageKey, page);
            keepTierInView(row, renderPage);
        });
        label.append(pager.element);
        renderPage();
        if (!entries.length)
            list.append(
                element(
                    'p',
                    'empty-tier',
                    search
                        ? 'No matching picks in this tier.'
                        : 'Room for the next good recommendation.',
                ),
            );
        row.append(label, list);
        fragment.append(row);
    });
    board.replaceChildren(fragment);
}

function subscribe() {
    unsubscribe?.();
    failed = false;
    loaded = false;
    board.replaceChildren();
    board.setAttribute('aria-busy', 'true');
    $('retry').hidden = true;
    $('collection-count').textContent = 'Loading collection…';
    compact.setStatus('Loading collection…');
    showState(
        'Opening the collection…',
        'The next good watch is worth a moment.',
        true,
    );
    // Public browsing only subscribes to recommendations. Private imports are explicit owner actions.
    unsubscribe = onSnapshot(
        collection(db, PUBLIC_COLLECTION),
        (snapshot) => {
            items = snapshot.docs.flatMap((record) => {
                try {
                    const data = record.data();
                    const artwork = safeImageUrl(data.imageUrl);
                    return [
                        {
                            // Existing recommendations without trailers remain visible.
                            // Bad legacy artwork must not hide an otherwise valid title.
                            ...recommendationPayload({ ...data, imageUrl: artwork.length <= 2048 ? artwork : '' }, { requireTrailer: false }),
                            id: record.id,
                        },
                    ];
                } catch {
                    return [];
                } // A malformed public document must not break the whole board.
            });
            loaded = true;
            failed = false;
            board.setAttribute('aria-busy', 'false');
            render();
        },
        (error) => {
            console.error('Public collection could not load:', error.code);
            failed = true;
            items = [];
            board.replaceChildren();
            board.setAttribute('aria-busy', 'false');
            $('collection-count').textContent = 'Collection unavailable';
            compact.setStatus('Collection unavailable');
            showState(
                'The collection couldn’t load.',
                'Please try again in a moment.',
            );
            $('retry').hidden = false;
        },
    );
}

function openEditor(item = null) {
    if (!isOwner(user) || saving) return;
    editingId = item?.id || doc(collection(db, PUBLIC_COLLECTION)).id;
    editingItem = item;
    form.reset();
    $('editor-optional-fields').open = !!item;
    $('form-error').hidden = true;
    $('remove-recommendation').hidden = !item;
    $('editor-title').textContent = item
        ? 'Edit title'
        : 'Add a title';
    $('publish').textContent = item
        ? 'Save title'
        : 'Save title';
    const initial = item || {
        tier: 'A',
        type,
        rank: Math.min(
            9999,
            items.reduce((max, entry) => Math.max(max, entry.rank), -1) + 1,
        ),
    };
    for (const key of [
        'title',
        'type',
        'tier',
        'note',
        'genre',
        'year',
        'trailerUrl',
        'imageUrl',
        'rank',
    ]) {
        form.elements.namedItem(key).value = initial[key] ?? '';
    }
    populateReleaseFields(editor, item);
    populateGenrePicker(editor, items.map(item => item.genre));
    const firstField = applyEditorFieldOrder(editor);
    editor.showModal();
    (item ? form.elements.namedItem('title') : firstField).focus();
}

function setSaving(value) {
    saving = value;
    form.querySelectorAll('button, input, select, textarea').forEach(
        (control) => {
            control.disabled = value;
        },
    );
    removeDialog.querySelectorAll('button').forEach((control) => {
        control.disabled = value;
    });
}

bindTitleAutofill(editor, () => isOwner(user) && !saving);

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!isOwner(user) || saving) return;
    $('form-error').hidden = true;
    try {
        const values = new FormData(form);
        values.delete('notReleased');
        values.delete('releaseDate');
        const payload = recommendationPayload(
            { ...Object.fromEntries(values), ...readReleaseFields(form, editingItem) },
            { requireTrailer: false },
        );
        const duplicate = items.find(item => item.id !== editingId &&
            (payload.trailerUrl ? item.trailerUrl === payload.trailerUrl : item.title.toLowerCase() === payload.title.toLowerCase()));
        if (duplicate && !window.confirm(`“${duplicate.title}” is already in your recommendations. Save another copy?`)) return;
        setSaving(true);
        const ownerId = user.uid;
        if (!payload.imageUrl) {
            const metadata = await getMediaMetadata(payload.title, payload);
            payload.imageUrl = metadata.omdbPoster;
        }
        if (!isOwner(user) || user.uid !== ownerId) return;
        const ref = doc(db, PUBLIC_COLLECTION, editingId);
        if (editingItem) {
            await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
        } else {
            // Stable document ID makes a retry safe if a connection drops during publishing.
            await setDoc(ref, {
                ...payload,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
        }
        editor.close();
        toast('Recommendation published. Everyone can see it now.');
    } catch (error) {
        $('form-error').textContent = error.code
            ? error.code === 'permission-denied'
                ? 'Publishing was denied. Sign in as the owner and check that the Watch Later access rules are deployed.'
                : 'Couldn’t save your recommendation. Your changes are still here; please try again.'
            : error.message;
        $('form-error').hidden = false;
    } finally {
        setSaving(false);
    }
});

$('remove-recommendation').addEventListener('click', () => {
    if (!isOwner(user) || !editingItem || saving) return;
    $('remove-description').textContent =
        `“${editingItem.title}” will disappear from the public collection. Your private watch list is unaffected.`;
    $('remove-error').hidden = true;
    removeDialog.showModal();
    $('cancel-remove').focus();
});
$('confirm-remove').addEventListener('click', async () => {
    if (!isOwner(user) || saving || !editingItem) return;
    setSaving(true);
    try {
        await deleteDoc(doc(db, PUBLIC_COLLECTION, editingId));
        removeDialog.close();
        editor.close();
        toast('Recommendation removed from the public collection.');
    } catch {
        $('remove-error').textContent =
            'Couldn’t remove this recommendation. Please try again.';
        $('remove-error').hidden = false;
    } finally {
        setSaving(false);
    }
});
$('cancel-remove').addEventListener('click', () => removeDialog.close());
$('close-editor').addEventListener('click', () => editor.close());
[editor, removeDialog].forEach((dialog) =>
    dialog.addEventListener('cancel', (event) => {
        if (saving) event.preventDefault();
    }),
);
$('add-recommendation').addEventListener('click', () => openEditor());
$('retry').addEventListener('click', subscribe);
$('search').addEventListener('input', (event) => {
    tierPages.clear();
    search = event.target.value;
    render();
});
const mediaTypeButtons = $('media-type-switch').querySelectorAll('button');
mediaTypeButtons.forEach((button) =>
    button.addEventListener('click', () => {
        type = button.dataset.type;
        $('collection-title').textContent = type === 'movie' ? 'Movie tier list' : 'TV show tier list';
        mediaTypeButtons.forEach((control) => {
            control.setAttribute('aria-pressed', String(control === button));
        });
        render();
    }),
);

signInButton.addEventListener('click', async () => {
    signInButton.disabled = true;
    $('account-status').textContent = 'Opening Google sign-in…';
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
        await persistence;
        await signInWithPopup(auth, provider);
    } catch (error) {
        if (error.code === 'auth/popup-blocked') {
            try {
                await signInWithRedirect(auth, provider);
            } catch {
                $('account-status').textContent =
                    'Google sign-in is unavailable. Please try again.';
            }
        } else {
            $('account-status').textContent =
                error.code === 'auth/popup-closed-by-user'
                    ? 'Sign-in cancelled. You can keep browsing.'
                    : 'Google sign-in is unavailable. Please try again.';
        }
    } finally {
        signInButton.disabled = false;
    }
});
$('sign-out').addEventListener('click', async () => {
    try {
        await signOut(auth);
    } catch {
        $('account-status').textContent =
            'Couldn’t sign out. Please try again.';
    }
});
onAuthStateChanged(auth, (nextUser) => {
    const destination = watchLaterRedirect({
        user: nextUser, page: 'public', search: window.location.search,
        signedInNow: authResolved && !isOwner(user) && isOwner(nextUser),
    });
    authResolved = true;
    user = nextUser;
    csvImport.syncOwner();
    if (destination) { window.location.replace(destination); return; }
    const owner = isOwner(user);
    $('owner-toolbar').hidden = !owner;
    $('owner-navigation').hidden = !owner;
    $('private-watch-link').hidden = !owner;
    signInButton.hidden = !!user;
    $('sign-out').hidden = !user;
    $('account-status').textContent = owner
        ? 'Signed in as owner'
        : user
          ? 'You’re browsing as a visitor. Only Xander can edit this collection.'
          : '';
    compact.syncOwner();
    if (!owner) {
        editor.close();
        removeDialog.close();
    }
    render();
    if (failed) subscribe();
});

subscribe();
