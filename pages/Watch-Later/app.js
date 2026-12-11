import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithRedirect, signInWithPopup, getRedirectResult, onAuthStateChanged, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { getFirestore, collection, addDoc, setDoc, onSnapshot, query, where, doc, updateDoc, deleteDoc, getDocs, writeBatch } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

import { firebaseConfig } from './firebase-config.js';
import { isOwner, watchLaterRedirect, youtubeId, youtubeSearchUrl } from './recommendations-model.mjs';
import { createPrivateEditor } from './private-editor.mjs';
import { cleanTitle, getVideoData } from './youtube-title.mjs';
import { mountCompactMobile } from './compact-mobile.mjs';
import { POSTER_PLACEHOLDER, setPosterImage } from './poster-images.mjs';
import { getMediaMetadata } from './media-metadata.mjs';
import { appendReleaseBadge, releaseFields } from './release-status.mjs';
import { createTierPager, keepTierInView, lastTierPage, TIER_PAGE_SIZE } from './tier-pagination.mjs';
import { mountCsvImport } from './csv-import.mjs';


const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

// Set persistence to Local to ensure PWA and Safari keep the user logged in across sessions
setPersistence(auth, browserLocalPersistence)
    .then(() => {
        console.log("Auth Persistence set to local");
    })
    .catch((error) => {
        console.error("Auth Persistence Error:", error);
    });

// GLOBAL ERROR HANDLER
window.onerror = function (msg, url, line, col, error) {
    console.error(`Error: ${msg} at ${line}:${col}`);
    return false;
};




// Environment constants from window (set in index.html)
const isStandalone = window.isStandalone;
const isIOS = window.isIOS;
const isMobile = window.isMobile;




// Check for redirect result on page load
async function handlePendingAuth() {
    try {
        const result = await getRedirectResult(auth);
        if (result) {
            console.log("[Auth] Redirect Login Success:", result.user.displayName);
        }
    } catch (error) {
        console.warn("[Auth] Redirect result error:", error.code, error.message);
    }
}

handlePendingAuth();








// DOM Elements
const googleLoginBtn = document.getElementById('google-login-btn');
const loginOverlay = document.getElementById('login-overlay');
const logoutBtn = document.getElementById('logout-btn');
const inputSection = document.getElementById('input-section');
const tierContainer = document.getElementById('tier-container');
const trailerInput = document.getElementById('trailer-link');
const movieTitleInput = document.getElementById('movie-title-input');
const typeToggle = document.getElementById('type-toggle');
const watchWithInput = document.getElementById('watch-with');
const addBtn = document.getElementById('add-btn');
const modeSelector = document.getElementById('mode-selector');

// Batch Elements
const toggleBatchBtn = document.getElementById('toggle-batch');
const modeLabel = document.getElementById('mode-label');
const singleInputRow = document.getElementById('single-input-row');
const batchInputRow = document.getElementById('batch-input-row');
const batchLinksArea = document.getElementById('batch-links');
const progressSection = document.getElementById('progress-section');
const progressBar = document.getElementById('progress-bar');
const progressStatus = document.getElementById('progress-status');

// Tier Management Elements
const editTiersBtn = document.getElementById('edit-tiers-btn');
const tierManagerSection = document.getElementById('tier-manager');
const closeManagerBtn = document.getElementById('close-manager-btn');
const tierEditList = document.getElementById('tier-edit-list');
const addTierBtn = document.getElementById('add-tier-btn');
const autoColorBtn = document.getElementById('auto-color-btn');
const initialTierSelect = document.getElementById('initial-tier-select');

// People Management Elements
const editPeopleBtn = document.getElementById('edit-people-btn');
const peopleManagerSection = document.getElementById('people-manager');
const closePeopleBtn = document.getElementById('close-people-btn');
const peopleEditList = document.getElementById('people-edit-list');
const addPersonBtn = document.getElementById('add-person-btn');
const peopleTogglesContainer = document.getElementById('people-toggles');

// Edit Modal Elements
const editModal = document.getElementById('edit-modal');
const closeEditModalBtn = document.getElementById('close-edit-modal');
const editTitleInput = document.getElementById('edit-title');
const editPeopleTogglesContainer = document.getElementById('edit-people-toggles');
const editYoutubeLink = document.getElementById('edit-youtube-link');
const saveEditBtn = document.getElementById('save-edit-btn');
const deleteEntryBtn = document.getElementById('delete-entry-btn');
const editTypeSelect = document.getElementById('edit-type-select');
const editStatusSelect = document.getElementById('edit-status-select');
const batchStatusSelect = document.getElementById('batch-status-select');
const statusToggle = document.getElementById('status-toggle');
const genreInput = document.getElementById('genre-input');
const editGenreInput = document.getElementById('edit-genre-input');
const editImdbScore = document.getElementById('edit-imdb-score');
const editRtScore = document.getElementById('edit-rt-score');

// Inline disclosures use the page/modal scroll instead of a nested touch scroller.
let cachedGenres = [];
const genreSelectors = [];

function getUniqueGenres() {
    return [...new Set(cachedWatches.map(w => (w.genre || '').trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b));
}

function createGenreSelector(input) {
    if (!input) return null;
    const section = input.closest('.genre-selector');
    const options = section.querySelector('.genre-options');
    const selection = section.querySelector('.genre-selection');

    function syncSelection() {
        selection.textContent = input.value.trim() || 'None selected';
        options.querySelectorAll('button').forEach(button => {
            button.setAttribute('aria-pressed', String(button.textContent === input.value.trim()));
        });
    }

    function refresh() {
        options.replaceChildren();
        cachedGenres.forEach(genre => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'genre-option';
            button.textContent = genre;
            // Click fires after a completed tap, allowing swipes to scroll normally.
            button.addEventListener('click', () => {
                input.value = genre;
                input.dispatchEvent(new Event('change', { bubbles: true }));
            });
            options.appendChild(button);
        });
        if (!cachedGenres.length) {
            const empty = document.createElement('p');
            empty.textContent = 'No saved genres yet. Enter one below.';
            options.appendChild(empty);
        }
        syncSelection();
    }

    section.addEventListener('toggle', () => {
        if (section.open) refresh();
    });
    input.addEventListener('input', syncSelection);
    input.addEventListener('change', syncSelection);
    section.querySelector('.genre-clear').addEventListener('click', () => {
        input.value = '';
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    refresh();
    return {
        refresh,
        close() { section.open = false; syncSelection(); },
        isOpen: () => section.open
    };
}

function updateGenreDatalist() {
    cachedGenres = getUniqueGenres();
    genreSelectors.forEach(selector => selector.refresh());
}

[genreInput, editGenreInput].forEach(input => {
    const selector = createGenreSelector(input);
    if (selector) genreSelectors.push(selector);
});

function closeAllGenreSelectors() {
    genreSelectors.forEach(selector => selector.close());
}

// Quick Sort Elements
const quickSortBtn = document.getElementById('quick-sort-btn');
const quickSortTierModal = document.getElementById('quick-sort-tier-modal');
const quickSortTierList = document.getElementById('quick-sort-tier-list');
const prevQuickSortBtn = document.getElementById('prev-quick-sort-btn');
const nextQuickSortBtn = document.getElementById('next-quick-sort-btn');
const enableShortcutsToggle = document.getElementById('enable-shortcuts-toggle');
const backfillScoresBtn = document.getElementById('backfill-scores-btn');
const fixTitlesBtn = document.getElementById('fix-titles-btn');

// Debug Console Elements
const debugConsole = document.getElementById('debug-console');
const debugHeader = document.getElementById('debug-header');
const debugLog = document.getElementById('debug-log');

if (debugHeader) {
    debugHeader.addEventListener('click', () => {
        debugConsole.classList.toggle('collapsed');
    });
}

// Settings Elements
const openSettingsBtn = document.getElementById('open-settings-btn');
const settingsModal = document.getElementById('settings-modal');
const closeSettingsModalBtn = document.getElementById('close-settings-modal');
const debugMenuToggle = document.getElementById('debug-menu-toggle');
const editTiersBtnModal = document.getElementById('edit-tiers-btn-modal');
const quickSortBtnModal = document.getElementById('quick-sort-btn-modal');
const exportJsonBtn = document.getElementById('export-json-btn');
const exportCsvBtn = document.getElementById('export-csv-btn');
const restoreBtn = document.getElementById('restore-btn');
const restoreFileInput = document.getElementById('restore-file-input');

if (openSettingsBtn) {
    openSettingsBtn.addEventListener('click', () => {
        settingsModal.classList.remove('hidden');
    });
}

if (closeSettingsModalBtn) {
    closeSettingsModalBtn.addEventListener('click', () => {
        settingsModal.classList.add('hidden');
    });
}

if (debugMenuToggle) {
    // Check local storage for initial state
    const isDebugEnabled = localStorage.getItem('watchLater_debugEnabled') === 'true';
    debugMenuToggle.checked = isDebugEnabled;
    if (isDebugEnabled && debugConsole) {
        debugConsole.classList.remove('hidden');
    }
    
    debugMenuToggle.addEventListener('change', (e) => {
        if (e.target.checked) {
            if (debugConsole) debugConsole.classList.remove('hidden');
            localStorage.setItem('watchLater_debugEnabled', 'true');
        } else {
            if (debugConsole) debugConsole.classList.add('hidden');
            localStorage.setItem('watchLater_debugEnabled', 'false');
        }
    });
}

function logDebug(message, isError = false) {
    if (!debugLog) return;
    const entry = document.createElement('div');
    entry.className = `debug-entry ${isError ? 'error' : ''}`;
    
    const time = new Date().toLocaleTimeString();
    entry.innerText = `[${time}] ${message}`;
    
    debugLog.prepend(entry);
}
let currentUser = null;
let privateSubscriptions = [];
let authRevision = 0;
let isBatchMode = false;
let userTiers = []; // Store current tiers
let userPeople = []; // Store current people
let selectedPeople = new Set(); // Track currently selected people in UI
let editingItemId = null; // Track which item is being edited
let editingItemPeople = new Set(); // Track people for the item being edited
let appMode = 'watch'; // edit, organize, watch, select

let isQuickSortMode = false;
let isTitleFixMode = false;
let quickSortItems = [];
let quickSortIndex = -1;
const QUICK_SORT_TIER_KEYS = "qwertyuiopasdfghjklzxcvbnm";

let sortables = []; // Store SortableJS instances
let tierSortable = null; // Store SortableJS instance for tiers
let selectedCardIds = new Set(); // Track selected cards for multi-select

const tierPages = new Map();
const tierPagers = new Map();
let previousTierFilters;
let cachedWatches = []; // Store raw watch data
let typeFilter = 'movie';
let watchStatusFilter = 'all'; // all, first-watch, rewatch
let peopleFilters = new Set(); // Set of person names
let genreFilters = new Set(); // Set of genre names
let watchedFilter = 'false'; // 'false', 'true', 'all'
let searchQuery = ""; // Track search query
let compactControls = null;

// Mode Toggle Logic
toggleBatchBtn.addEventListener('click', (e) => {
    e.preventDefault();
    isBatchMode = !isBatchMode;
    if (isBatchMode) {
        modeLabel.innerText = "Batch Import";
        toggleBatchBtn.innerText = "Switch to Single Link";
        singleInputRow.classList.add('hidden');
        batchInputRow.classList.remove('hidden');
    } else {
        modeLabel.innerText = "Add Single Link";
        toggleBatchBtn.innerText = "Switch to Batch Mode";
        singleInputRow.classList.remove('hidden');
        batchInputRow.classList.add('hidden');
    }
});

document.querySelector('.legacy-batch').addEventListener('toggle', event => {
    if (!event.currentTarget.open) return;
    if (!isBatchMode) toggleBatchBtn.click();
    inputSection.classList.remove('collapsed');
    typeToggle.value = typeFilter;
});

// Tier Manager Toggle
if (editTiersBtn) editTiersBtn.addEventListener('click', () => tierManagerSection.classList.toggle('hidden'));
if (editTiersBtnModal) {
    editTiersBtnModal.addEventListener('click', () => {
        settingsModal.classList.add('hidden');
        tierManagerSection.classList.toggle('hidden');
    });
}
if (closeManagerBtn) closeManagerBtn.addEventListener('click', () => tierManagerSection.classList.add('hidden'));

// People Manager Toggle
if (editPeopleBtn) editPeopleBtn.addEventListener('click', () => peopleManagerSection.classList.toggle('hidden'));
if (closePeopleBtn) closePeopleBtn.addEventListener('click', () => peopleManagerSection.classList.add('hidden'));

// Input Section Expand/Collapse Toggle
const toggleInputExpandBtn = document.getElementById('toggle-input-expand');
if (toggleInputExpandBtn) {
    toggleInputExpandBtn.addEventListener('click', () => {
        inputSection.classList.toggle('collapsed');
    });
}

// Mode Selector Logic

const modeBtns = document.querySelectorAll('.mode-btn');

const batchBar = document.getElementById('batch-actions-bar');
const selectionCount = document.getElementById('selection-count');
const batchMoveBtn = document.getElementById('batch-move-btn');
const batchPeopleBtn = document.getElementById('batch-people-btn');
const batchDeleteBtn = document.getElementById('batch-delete-btn');
const batchCancelBtn = document.getElementById('batch-cancel-btn');

const batchMoveModal = document.getElementById('batch-move-modal');
const batchPeopleModal = document.getElementById('batch-people-modal');
const batchMoveList = document.getElementById('batch-move-list');
const batchPeopleToggles = document.getElementById('batch-people-toggles');
const saveBatchPeopleBtn = document.getElementById('save-batch-people-btn');

const modeDescriptions = {
    watch: 'Tap a title to open YouTube. Press and hold to edit.',
    edit: 'Open a title to edit its details.',
    organize: 'Drag titles between tiers.',
    select: 'Select titles for bulk actions.',
    'reorder-tiers': 'Drag tiers to change their order.',
};
function syncModeIndicator() {
    modeBtns.forEach(button => {
        const active = button.dataset.mode === appMode;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    });
    const activeButton = [...modeBtns].find(button => button.dataset.mode === appMode);
    const status = document.getElementById('current-mode-status');
    status.querySelector('strong').textContent = `${activeButton.textContent} mode`;
    status.querySelector('span').textContent = modeDescriptions[appMode];
    document.body.classList.remove('mode-edit', 'mode-organize', 'mode-watch', 'mode-select', 'mode-reorder-tiers');
    document.body.classList.add(`mode-${appMode}`);
    compactControls?.syncMode();
}
modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        appMode = btn.dataset.mode;
        syncModeIndicator();

        if (appMode !== 'select') {
            clearSelection();
        }

        updateSortableState();

        // Show/hide filter bar based on mode
        const filterBar = document.getElementById('filter-bar');
        if (appMode === 'watch' || appMode === 'edit') {
            filterBar.classList.remove('hidden');
        } else {
            filterBar.classList.add('hidden');
        }
    });
});

// Filter Bar Logic
const mediaTypeSwitch = document.getElementById('media-type-switch');
const mediaTypeButtons = mediaTypeSwitch.querySelectorAll('button');
const peopleFilterPillsContainer = document.getElementById('people-filter-pills');
const genreFilterPillsContainer = document.getElementById('genre-filter-pills');
const openRenameGenreModalBtn = document.getElementById('open-rename-genre-modal-btn');
const renameGenreModal = document.getElementById('rename-genre-modal');
const renameGenreSelect = document.getElementById('rename-genre-select');
const renameGenreNewNameInput = document.getElementById('rename-genre-new-name');
const confirmRenameGenreBtn = document.getElementById('confirm-rename-genre-btn');
const deleteGenreBtn = document.getElementById('delete-genre-btn');
const closeRenameGenreModalBtn = document.getElementById('close-rename-genre-modal-btn');

mediaTypeButtons.forEach(button => {
    button.addEventListener('click', () => {
        if (typeFilter === button.dataset.type) return;
        typeFilter = button.dataset.type;
        mediaTypeButtons.forEach(control => control.setAttribute('aria-pressed', String(control === button)));
        clearSelection();
        renderAllCards();
    });
});

const statusFilterPills = document.querySelectorAll('#status-filter-pills .filter-pill');
statusFilterPills.forEach(pill => {
    pill.addEventListener('click', () => {
        statusFilterPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        watchStatusFilter = pill.dataset.status;
        renderAllCards();
    });
});

const searchInput = document.getElementById('search-input');
if (searchInput) {
    searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value.toLowerCase();
        renderAllCards();
    });
}

const toggleFiltersBtn = document.getElementById('toggle-filters-btn');
const filterBar = document.getElementById('filter-bar');
if (toggleFiltersBtn) {
    toggleFiltersBtn.addEventListener('click', () => {
        filterBar.classList.toggle('collapsed');
        toggleFiltersBtn.innerText = filterBar.classList.contains('collapsed') ? 'Filters' : 'Close';
    });
}

const watchedFilterPills = document.querySelectorAll('#watched-filter-pills .filter-pill');
watchedFilterPills.forEach(pill => {
    pill.addEventListener('click', () => {
        watchedFilterPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        watchedFilter = pill.dataset.watched;
        renderAllCards();
    });
});

const selectAllBtn = document.getElementById('batch-select-all-btn');
const deselectAllBtn = document.getElementById('batch-deselect-all-btn');

if (selectAllBtn) {
    selectAllBtn.addEventListener('click', () => {
        const visibleCards = document.querySelectorAll('.media-card');
        visibleCards.forEach(card => {
            const id = card.dataset.id;
            selectedCardIds.add(id);
            card.classList.add('selected');
        });
        updateBatchBar();
    });
}

if (deselectAllBtn) {
    deselectAllBtn.addEventListener('click', () => {
        clearSelection();
    });
}

function renderFilterPeople() {
    const focused = peopleFilterPillsContainer.contains(document.activeElement) ? document.activeElement.dataset.filterValue : null;
    peopleFilterPillsContainer.innerHTML = "";
    userPeople.forEach(person => {
        const pill = document.createElement('button');
        pill.className = `filter-pill ${peopleFilters.has(person.name) ? 'active' : ''}`;
        pill.innerText = person.name;
        pill.dataset.filterValue = person.name;
        pill.setAttribute('aria-pressed', String(peopleFilters.has(person.name)));
        pill.onclick = () => {
            if (peopleFilters.has(person.name)) {
                peopleFilters.delete(person.name);
            } else {
                peopleFilters.add(person.name);
            }
            renderFilterPeople();
            renderAllCards();
        };
        peopleFilterPillsContainer.appendChild(pill);
        if (focused === person.name) pill.focus({ preventScroll: true });
    });
}

function renderFilterGenres() {
    if (!genreFilterPillsContainer) return;
    const focused = genreFilterPillsContainer.contains(document.activeElement) ? document.activeElement.dataset.filterValue : null;
    genreFilterPillsContainer.innerHTML = "";

    // Get unique genres from cachedWatches
    const genres = new Set();
    cachedWatches.forEach(w => {
        if (w.genre) genres.add(w.genre.trim());
    });

    const sortedGenres = Array.from(genres).sort();

    sortedGenres.forEach(genre => {
        const pill = document.createElement('button');
        pill.className = `filter-pill ${genreFilters.has(genre) ? 'active' : ''}`;
        pill.innerText = genre;
        pill.dataset.filterValue = genre;
        pill.setAttribute('aria-pressed', String(genreFilters.has(genre)));
        pill.onclick = () => {
            if (genreFilters.has(genre)) {
                genreFilters.delete(genre);
            } else {
                genreFilters.add(genre);
            }
            renderFilterGenres();
            renderAllCards();
        };
        genreFilterPillsContainer.appendChild(pill);
        if (focused === genre) pill.focus({ preventScroll: true });
    });
}

if (openRenameGenreModalBtn) {
    openRenameGenreModalBtn.addEventListener('click', () => {
        // Get unique genres
        const genres = new Set();
        cachedWatches.forEach(w => {
            if (w.genre) genres.add(w.genre.trim());
        });

        if (genres.size === 0) return showAlert("Rename Genre", "No genres found to rename.");

        const sortedGenres = Array.from(genres).sort();
        renameGenreSelect.replaceChildren(...sortedGenres.map(genre => new Option(genre, genre)));
        renameGenreNewNameInput.value = sortedGenres[0];
        renameGenreModal.classList.remove('hidden');
    });
}

if (closeRenameGenreModalBtn) {
    closeRenameGenreModalBtn.addEventListener('click', () => {
        renameGenreModal.classList.add('hidden');
    });
}

if (confirmRenameGenreBtn) {
    confirmRenameGenreBtn.addEventListener('click', async () => {
        const oldName = renameGenreSelect.value;
        const newName = renameGenreNewNameInput.value.trim();

        if (!newName || newName === oldName) {
            renameGenreModal.classList.add('hidden');
            return;
        }

        const itemsToUpdate = cachedWatches.filter(w => w.genre && w.genre.trim() === oldName);

        try {
            confirmRenameGenreBtn.disabled = true;
            confirmRenameGenreBtn.innerText = "Updating...";

            const promises = itemsToUpdate.map(item =>
                updateDoc(doc(db, "watches", item.id), { genre: newName })
            );
            await Promise.all(promises);

            renameGenreModal.classList.add('hidden');
            showSuccess(`Renamed ${itemsToUpdate.length} items`);
        } catch (err) {
            console.error("Rename Genre Error:", err);
            alert("Error renaming items.");
        } finally {
            confirmRenameGenreBtn.disabled = false;
            confirmRenameGenreBtn.innerText = "Rename All";
        }
    });
}

if (deleteGenreBtn) {
    deleteGenreBtn.addEventListener('click', () => {
        const genreName = renameGenreSelect.value;
        if (!genreName) return;

        showConfirm("Delete Genre?", `This will remove the genre "${genreName}" from ALL entries. Are you sure?`, async () => {
            const itemsToUpdate = cachedWatches.filter(w => w.genre && w.genre.trim() === genreName);
            try {
                deleteGenreBtn.disabled = true;
                deleteGenreBtn.innerText = "Deleting...";

                const promises = itemsToUpdate.map(item =>
                    updateDoc(doc(db, "watches", item.id), { genre: "" })
                );
                await Promise.all(promises);

                renameGenreModal.classList.add('hidden');
                showSuccess(`Cleared genre for ${itemsToUpdate.length} items`);
            } catch (err) {
                console.error("Delete Genre Error:", err);
                showAlert("Error", "Error clearing genre.");
            } finally {
                deleteGenreBtn.disabled = false;
                deleteGenreBtn.innerText = "Delete";
            }
        });
    });
}

function showSuccess(message) {
    const overlay = document.getElementById('success-overlay');
    const msgEl = document.getElementById('success-msg');
    if (!overlay || !msgEl) return;

    msgEl.innerText = message;
    overlay.classList.remove('hidden');

    setTimeout(() => {
        overlay.classList.add('hidden');
    }, 3000);
}

function showPrompt(title, defaultValue = "", placeholder = "") {
    if (!promptModal) return prompt(title, defaultValue); // Fallback
    promptTitleEl.innerText = title;
    promptInputEl.value = defaultValue;
    promptInputEl.placeholder = placeholder;
    promptModal.classList.remove('hidden');
    setTimeout(() => promptInputEl.focus(), 100);

    return new Promise(resolve => {
        promptConfirmBtn.onclick = () => {
            promptModal.classList.add('hidden');
            resolve(promptInputEl.value);
        };
        promptCancelBtn.onclick = () => {
            promptModal.classList.add('hidden');
            resolve(null);
        };
        // Also allow Enter key
        promptInputEl.onkeydown = (e) => {
            if (e.key === 'Enter') {
                promptModal.classList.add('hidden');
                resolve(promptInputEl.value);
            }
            if (e.key === 'Escape') {
                promptModal.classList.add('hidden');
                resolve(null);
            }
        };
    });
}

function showAlert(title, message) {
    if (!alertModal) return alert(message); // Fallback
    alertTitleEl.innerText = title;
    alertMsgEl.innerText = message;
    alertModal.classList.remove('hidden');

    return new Promise(resolve => {
        alertOkBtn.onclick = () => {
            alertModal.classList.add('hidden');
            resolve();
        };
    });
}

function updateSortableState() {
    sortables.forEach(s => {
        s.option("disabled", appMode !== 'organize');
    });

    if (tierSortable) {
        tierSortable.option("disabled", appMode !== 'reorder-tiers');
    }
}

function clearSelection() {
    selectedCardIds.clear();
    document.querySelectorAll('.media-card.selected').forEach(c => c.classList.remove('selected'));
    updateBatchBar();
}

function updateBatchBar() {
    if (selectedCardIds.size > 0 && appMode === 'select') {
        batchBar.classList.remove('hidden');
        selectionCount.innerText = `${selectedCardIds.size} selected`;
    } else {
        batchBar.classList.add('hidden');
    }
}

// Batch Actions
batchCancelBtn.addEventListener('click', clearSelection);

const batchWatchedBtn = document.getElementById('batch-watched-btn');
batchWatchedBtn.addEventListener('click', async () => {
    const selected = new Set(selectedCardIds);
    const pending = cachedWatches.filter(item => selected.has(item.id) && !item.watched);
    const watchedAt = Date.now();
    batchWatchedBtn.disabled = true;
    try {
        for (let offset = 0; offset < pending.length; offset += 500) {
            const batch = writeBatch(db);
            for (const item of pending.slice(offset, offset + 500)) {
                batch.update(doc(db, 'watches', item.id), { watched: true, watchedAt });
            }
            await batch.commit();
        }
        for (const id of selected) selectedCardIds.delete(id);
        for (const card of document.querySelectorAll('.media-card.selected')) {
            if (selected.has(card.dataset.id)) card.classList.remove('selected');
        }
        updateBatchBar();
        showSuccess(pending.length ? 'Marked as watched' : 'Already watched');
    } catch (error) {
        console.error('Failed to mark selection as watched', error);
        showAlert('Error', 'Could not finish marking the selection as watched. Please try again.');
    } finally {
        batchWatchedBtn.disabled = false;
    }
});

batchMoveBtn.addEventListener('click', (e) => {
    e.preventDefault();
    batchMoveList.innerHTML = userTiers.map(t => `
        <button type="button" onclick="executeBatchMove('${t.id}')" style="background:rgba(255,255,255,0.1); border:1px solid var(--border);">${t.name}</button>
    `).join('');
    batchMoveModal.classList.remove('hidden');
});

window.executeBatchMove = async (tierId) => {
    for (const id of selectedCardIds) {
        await updateDoc(doc(db, "watches", id), { tier: tierId });
    }
    batchMoveModal.classList.add('hidden');
    clearSelection();
};

batchPeopleBtn.addEventListener('click', () => {
    renderBatchPeopleToggles();
    if (batchTypeSelect) batchTypeSelect.value = 'no-change';
    batchPeopleModal.classList.remove('hidden');
});

batchDeleteBtn.addEventListener('click', () => {
    if (selectedCardIds.size === 0) return;

    showConfirm(
        "Batch Delete?",
        `Are you sure you want to delete ${selectedCardIds.size} selected items? This action cannot be undone.`,
        async () => {
            try {
                const batch = writeBatch(db);
                selectedCardIds.forEach(id => {
                    batch.delete(doc(db, "watches", id));
                });
                await batch.commit();
                clearSelection();
            } catch (err) {
                console.error("Batch Delete Error:", err);
                showAlert("Error", "Failed to delete some items.");
            }
        }
    );
});

let batchSelectedPeople = new Set();
function renderBatchPeopleToggles() {
    batchPeopleToggles.innerHTML = "";
    userPeople.forEach(person => {
        const pill = document.createElement('div');
        pill.className = `person-pill ${batchSelectedPeople.has(person.name) ? 'active' : ''}`;
        pill.innerText = person.name;
        pill.onclick = () => {
            if (batchSelectedPeople.has(person.name)) {
                batchSelectedPeople.delete(person.name);
            } else {
                batchSelectedPeople.add(person.name);
            }
            renderBatchPeopleToggles();
        };
        batchPeopleToggles.appendChild(pill);
    });
}

saveBatchPeopleBtn.addEventListener('click', async () => {
    const peopleStr = Array.from(batchSelectedPeople).join(', ');
    const newType = batchTypeSelect.value;
    const newStatus = batchStatusSelect.value;

    for (const id of selectedCardIds) {
        const updates = { watchWith: peopleStr };
        if (newType !== 'no-change') {
            updates.type = newType;
        }
        if (newStatus !== 'no-change') {
            updates.watchStatus = newStatus;
        }
        await updateDoc(doc(db, "watches", id), updates);
    }
    batchPeopleModal.classList.add('hidden');
    batchSelectedPeople.clear();
    if (batchStatusSelect) batchStatusSelect.value = 'no-change';
    clearSelection();
});

document.querySelectorAll('.close-modal-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const modal = btn.closest('.modal-overlay');
        if (modal) modal.classList.add('hidden');
        
        // Reset specific states if needed
        isQuickSortMode = false;
        isTitleFixMode = false;
    });
});

// Confirmation Modal Logic
const confirmModal = document.getElementById('confirm-modal');
const confirmTitle = document.getElementById('confirm-title');
const confirmMessage = document.getElementById('confirm-msg');
const confirmYesBtn = document.getElementById('confirm-yes-btn');
const confirmNoBtn = document.getElementById('confirm-no-btn');
const alertModal = document.getElementById('alert-modal');
const alertTitleEl = document.getElementById('alert-title');
const alertMsgEl = document.getElementById('alert-msg');
const alertOkBtn = document.getElementById('alert-ok-btn');
const promptModal = document.getElementById('prompt-modal');
const promptTitleEl = document.getElementById('prompt-title');
const promptInputEl = document.getElementById('prompt-input');
const promptConfirmBtn = document.getElementById('prompt-confirm-btn');
const promptCancelBtn = document.getElementById('prompt-cancel-btn');

function showConfirm(title, message, onConfirm, onCancel) {
    confirmTitle.innerText = title;
    confirmMessage.innerText = message;
    confirmModal.classList.remove('hidden');

    confirmYesBtn.onclick = () => {
        onConfirm();
        confirmModal.classList.add('hidden');
    };

    confirmNoBtn.onclick = () => {
        if (onCancel) onCancel();
        confirmModal.classList.add('hidden');
    };
}

// Edit Modal Logic
closeEditModalBtn.addEventListener('click', () => {
    closeAllGenreSelectors();
    editModal.classList.add('hidden');
    isQuickSortMode = false;
    isTitleFixMode = false;
});

// Quick Sort Logic
if (quickSortBtn) {
    quickSortBtn.addEventListener('click', () => {
        quickSortTierList.innerHTML = userTiers.map(t => `
            <button type="button" onclick="startQuickSort('${t.id}')" style="background:${t.color || 'var(--glass)'}; color:${getContrastColor(t.color || '#cccccc')}; border:1px solid var(--border); width: 100%;">${t.name}</button>
        `).join('');
        quickSortTierModal.classList.remove('hidden');
    });
}

if (quickSortBtnModal) {
    quickSortBtnModal.addEventListener('click', () => {
        settingsModal.classList.add('hidden');
        quickSortBtn.click();
    });
}

window.startQuickSort = (tierId) => {
    quickSortTierModal.classList.add('hidden');
    quickSortItems = cachedWatches.filter(w => w.tier === tierId);

    if (quickSortItems.length === 0) {
        showAlert("Quick Sort", "No items in this tier to sort!");
        return;
    }

    isQuickSortMode = true;
    isTitleFixMode = false;
    quickSortIndex = 0;
    openEditModal(quickSortItems[quickSortIndex].id, quickSortItems[quickSortIndex]);
};

async function saveCurrentQuickSortItem() {
    if (!editingItemId) return;
    const newTitle = editTitleInput.value;
    const newPeople = Array.from(editingItemPeople).join(', ');
    const newType = editTypeSelect.value;
    const newStatus = editStatusSelect.value;
    const newGenre = editGenreInput.value;
    let newImdbScore = editImdbScore ? editImdbScore.value : "N/A";
    let newRtScore = editRtScore ? editRtScore.value : "N/A";

    try {
        if (isTitleFixMode) {
            logDebug(`Title Fix Mode: Fetching updated OMDb scores for "${newTitle}"...`);
            const scores = await getMovieScores(newTitle);
            newImdbScore = scores.imdbScore;
            newRtScore = scores.rtScore;
            // Optionally update thumb if found and old one was missing, but keeping simple for now
        }

        await updateDoc(doc(db, "watches", editingItemId), {
            movieTitle: newTitle,
            watchWith: newPeople,
            type: newType,
            watchStatus: newStatus,
            genre: newGenre,
            imdbScore: newImdbScore,
            rtScore: newRtScore
        });

        // Update local cache immediately to ensure navigation finds up-to-date data
        const localIdx = cachedWatches.findIndex(w => w.id === editingItemId);
        if (localIdx !== -1) {
            cachedWatches[localIdx] = {
                ...cachedWatches[localIdx],
                movieTitle: newTitle,
                watchWith: newPeople,
                type: newType,
                watchStatus: newStatus,
                genre: newGenre,
                imdbScore: newImdbScore,
                rtScore: newRtScore
            };
        }
        
        console.log("Quick Sort: Item saved");
    } catch (err) {
        console.error("Quick Sort Save Error:", err);
    }
}

async function saveAndNavigate(direction) {
    await saveCurrentQuickSortItem();

    quickSortIndex += direction;

    if (quickSortIndex < 0) {
        quickSortIndex = 0;
        showAlert("Quick Sort", "This is the first item.");
    } else if (quickSortIndex >= quickSortItems.length) {
        isQuickSortMode = false;
        editModal.classList.add('hidden');
        showAlert("Quick Sort", "Finished Quick Sort for this tier!");
    } else {
        const itemRef = quickSortItems[quickSortIndex];
        // Fetch latest data from cache to avoid overwriting with stale data when navigating back/forth
        const latestData = cachedWatches.find(w => w.id === itemRef.id) || itemRef;
        openEditModal(itemRef.id, latestData);
    }
}

if (prevQuickSortBtn) {
    prevQuickSortBtn.addEventListener('click', () => saveAndNavigate(-1));
}

if (nextQuickSortBtn) {
    nextQuickSortBtn.addEventListener('click', () => saveAndNavigate(1));
}

async function moveCurrentToTier(tierId) {
    if (!editingItemId) return;
    const newTitle = editTitleInput.value;
    const newPeople = Array.from(editingItemPeople).join(', ');
    const newType = editTypeSelect.value;
    const newStatus = editStatusSelect.value;
    const newGenre = editGenreInput.value;
    const newImdbScore = editImdbScore ? editImdbScore.value : "N/A";
    const newRtScore = editRtScore ? editRtScore.value : "N/A";

    try {
        await updateDoc(doc(db, "watches", editingItemId), {
            movieTitle: newTitle,
            watchWith: newPeople,
            type: newType,
            watchStatus: newStatus,
            tier: tierId,
            genre: newGenre,
            imdbScore: newImdbScore,
            rtScore: newRtScore
        });
        console.log(`Quick Sort: Item moved to tier ${tierId} and saved`);

        // Move to next
        quickSortIndex++;
        if (quickSortIndex >= quickSortItems.length) {
            isQuickSortMode = false;
            editModal.classList.add('hidden');
            showAlert("Quick Sort", "Finished Quick Sort for this tier!");
        } else {
            const nextItem = quickSortItems[quickSortIndex];
            openEditModal(nextItem.id, nextItem);
        }
    } catch (err) {
        console.error("Quick Sort Move Error:", err);
    }
}

saveEditBtn.addEventListener('click', async () => {
    if (!editingItemId) return;
    const newTitle = editTitleInput.value;
    const newPeople = Array.from(editingItemPeople).join(', ');
    const newType = editTypeSelect.value;
    const newStatus = editStatusSelect.value;
    const newGenre = editGenreInput.value;
    const newImdbScore = editImdbScore ? editImdbScore.value : "N/A";
    const newRtScore = editRtScore ? editRtScore.value : "N/A";
    const isWatched = document.getElementById('edit-watched-toggle').checked;
    const item = cachedWatches.find(w => w.id === editingItemId);
    const wasWatched = item ? !!item.watched : false;

    try {
        const updates = {
            movieTitle: newTitle,
            watchWith: newPeople,
            type: newType,
            watchStatus: newStatus,
            genre: newGenre,
            imdbScore: newImdbScore,
            rtScore: newRtScore,
            watched: isWatched
        };

        if (isWatched && !wasWatched) {
            updates.watchedAt = Date.now();
        } else if (!isWatched) {
            updates.watchedAt = null;
        }

        await updateDoc(doc(db, "watches", editingItemId), updates);
        editModal.classList.add('hidden');
    } catch (err) {
        console.error("Save Edit Error:", err);
    }
});

deleteEntryBtn.addEventListener('click', () => {
    if (editingItemId) deleteEntry(editingItemId);
});

window.deleteEntry = async (id) => {
    const wasInQuickSort = isQuickSortMode;
    editModal.classList.add('hidden');

    showConfirm("Delete Entry?", "Are you sure you want to remove this movie/show from your list?", async () => {
        try {
            await deleteDoc(doc(db, "watches", id));

            // If we were in Quick Sort, continue to next item
            if (wasInQuickSort) {
                isQuickSortMode = true; // Ensure state is preserved
                quickSortIndex++;
                if (quickSortIndex < quickSortItems.length) {
                    const nextItem = quickSortItems[quickSortIndex];
                    openEditModal(nextItem.id, nextItem);
                } else {
                    isQuickSortMode = false;
                    showAlert("Quick Sort", "Finished Quick Sort for this tier!");
                }
            }
        } catch (e) {
            console.error("Delete error:", e);
        }
    }, () => {
        // If they cancel, show the edit modal again
        if (wasInQuickSort) isQuickSortMode = true;
        editModal.classList.remove('hidden');
    });
};

// Delete Tier
window.deleteTier = async (tierId) => {
    showConfirm("Delete Tier?", "This will remove the tier and move its items to the fallback tier. Continue?", async () => {
        try {
            const itemsToMigrate = query(collection(db, "watches"), where("uid", "==", currentUser.uid), where("tier", "==", tierId));
            const snapshot = await getDocs(itemsToMigrate);

            // Find a fallback tier (first one that isn't this one)
            const fallbackTier = userTiers.find(t => t.id !== tierId) || { id: 'default' };

            const batch = writeBatch(db);
            snapshot.forEach(itemDoc => {
                batch.update(itemDoc.ref, { tier: fallbackTier.id });
            });

            await batch.commit();
            await deleteDoc(doc(db, "tiers", tierId));
        } catch (e) {
            console.error("Error deleting tier:", e);
        }
    });
};

// Delete Person
window.deletePerson = async (id) => {
    showConfirm("Delete Person?", "This will remove them from your people list. Continue?", async () => {
        try {
            await deleteDoc(doc(db, "people", id));
            showSuccess("Person removed");
        } catch (e) {
            console.error("Delete error:", e);
        }
    });
};

// Edit Person (Rename)
const renamePersonModal = document.getElementById('rename-person-modal');
const renamePersonOldNameInput = document.getElementById('rename-person-old-name');
const renamePersonNewNameInput = document.getElementById('rename-person-new-name');
const confirmRenamePersonBtn = document.getElementById('confirm-rename-person-btn');
const closeRenamePersonModalBtn = document.getElementById('close-rename-person-modal-btn');

let currentRenamingPersonId = null;

window.editPerson = async (oldName, personId) => {
    currentRenamingPersonId = personId;
    renamePersonOldNameInput.value = oldName;
    renamePersonNewNameInput.value = oldName;
    renamePersonModal.classList.remove('hidden');
    setTimeout(() => renamePersonNewNameInput.focus(), 100);
};

if (closeRenamePersonModalBtn) {
    closeRenamePersonModalBtn.addEventListener('click', () => {
        renamePersonModal.classList.add('hidden');
    });
}

if (confirmRenamePersonBtn) {
    confirmRenamePersonBtn.addEventListener('click', async () => {
        const oldName = renamePersonOldNameInput.value;
        const newName = renamePersonNewNameInput.value.trim();

        if (!newName || newName === oldName || !currentRenamingPersonId) {
            renamePersonModal.classList.add('hidden');
            return;
        }

        try {
            confirmRenamePersonBtn.disabled = true;
            confirmRenamePersonBtn.innerText = "Updating...";

            // 1. Update person document
            await updateDoc(doc(db, "people", currentRenamingPersonId), {
                name: newName
            });

            // 2. Update all watches that mention this person
            const itemsToUpdate = cachedWatches.filter(w => w.watchWith && w.watchWith.includes(oldName));
            const promises = itemsToUpdate.map(item => {
                const updatedPeople = item.watchWith.split(', ')
                    .map(p => p.trim() === oldName ? newName : p)
                    .join(', ');
                return updateDoc(doc(db, "watches", item.id), { watchWith: updatedPeople });
            });
            await Promise.all(promises);

            renamePersonModal.classList.add('hidden');
            showSuccess(`Renamed to ${newName}`);
        } catch (err) {
            console.error("Rename Person Error:", err);
            showAlert("Error", "Error renaming person.");
        } finally {
            confirmRenamePersonBtn.disabled = false;
            confirmRenamePersonBtn.innerText = "Update Everywhere";
        }
    });
}

if (googleLoginBtn) googleLoginBtn.addEventListener('click', async (e) => {
    e.preventDefault();


    const originalText = googleLoginBtn.innerText;
    // DO NOT use redirect in Standalone/PWA mode, it breaks the Firebase auth state
    const useRedirect = isMobile && !isStandalone && !isIOS;

    googleLoginBtn.innerText = useRedirect ? "Redirecting..." : "Logging in...";
    googleLoginBtn.disabled = true;

    // Show mini-loader
    const loginLoader = document.querySelector('.login-loader');
    if (loginLoader) loginLoader.classList.remove('hidden');



    try {
        if (useRedirect) {
            await signInWithRedirect(auth, provider);
        } else {
            const result = await signInWithPopup(auth, provider);
        }
    } catch (error) {
        showAlert("Login Failed", error.message);
    } finally {
        // Only reset UI if we didn't redirect away
        if (!useRedirect) {
            googleLoginBtn.innerText = originalText;
            googleLoginBtn.disabled = false;
            if (loginLoader) loginLoader.classList.add('hidden');
        }
    }
});



logoutBtn.addEventListener('click', () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
    compactControls?.closePanels();
    compactControls?.syncFilters(0, 0, false);
    document.getElementById('owner-navigation').hidden = !isOwner(user);
    document.getElementById('private-add-toolbar').hidden = !isOwner(user);
    document.getElementById('recommendation-editor')?.close();
    const revision = ++authRevision;
    privateSubscriptions.forEach(unsubscribe => unsubscribe());
    privateSubscriptions = [];
    cachedWatches = [];
    tierPages.clear();
    tierPagers.clear();
    userTiers = [];
    userPeople = [];
    selectedPeople.clear();
    selectedCardIds.clear();
    editingItemPeople.clear();
    peopleFilters.clear();
    genreFilters.clear();
    editingItemId = null;
    quickSortItems = [];
    isQuickSortMode = false;
    isTitleFixMode = false;
    if (currentRenderId !== null) cancelAnimationFrame(currentRenderId);
    currentRenderId = null;
    tierContainer.replaceChildren();
    document.querySelectorAll('.modal-overlay').forEach(modal => modal.classList.add('hidden'));
    updateGenreDatalist();
    renderPeopleToggles();
    renderFilterPeople();
    try {
        console.log(`[Auth] State change: ${user ? 'Logged In' : 'Logged Out'}`);
        if (isOwner(user)) {
            currentUser = user;
            csvImport.syncOwner();
            mediaTypeSwitch.hidden = false;

            // Immediate UI Transition
            if (loginOverlay) loginOverlay.classList.add('hidden');
            const userInfo = document.getElementById('user-info');
            const userName = document.getElementById('user-name');
            const filterBar = document.getElementById('filter-bar');

            if (userInfo) userInfo.classList.remove('hidden');
            if (userName) userName.innerText = user.displayName || user.email || "User";
            if (inputSection) inputSection.classList.remove('hidden');
            if (tierContainer) tierContainer.classList.remove('hidden');
            if (modeSelector) modeSelector.classList.remove('hidden');
            if (filterBar) filterBar.classList.remove('hidden');
            appMode = 'watch';
            syncModeIndicator();
            updateSortableState();

            console.log("[Auth] UI transition complete, loading data...");

            // Data Initialization (in background to avoid blocking UI)
            await initializeTiers(user.uid).catch(e => console.error("[Auth] Tiers Init Error:", e));
            if (revision !== authRevision) return;
            await initializePeople(user.uid).catch(e => console.error("[Auth] People Init Error:", e));
            if (revision !== authRevision) return;
            loadData();
        } else {
            currentUser = null;
            csvImport.syncOwner();
            mediaTypeSwitch.hidden = true;
            if (loginOverlay) loginOverlay.classList.remove('hidden');
            if (document.getElementById('user-info')) document.getElementById('user-info').classList.add('hidden');
            if (inputSection) inputSection.classList.add('hidden');
            if (tierContainer) tierContainer.classList.add('hidden');
            if (modeSelector) modeSelector.classList.add('hidden');
            if (document.getElementById('filter-bar')) document.getElementById('filter-bar').classList.add('hidden');
            document.body.classList.remove('mode-edit', 'mode-organize', 'mode-watch', 'mode-select');
            window.location.replace(watchLaterRedirect({ user, page: 'private' }));

        }
    } catch (err) {
        console.error("[Auth] Critical error in onAuthStateChanged:", err);
    }
});

// Helper: Extract YouTube Thumbnail
function getThumbnail(url) {
    const videoId = getVideoId(url);
    if (videoId) {
        return `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`;
    }
    console.warn("Could not extract Video ID for thumbnail:", url);
    return POSTER_PLACEHOLDER;
}

// Helper: Extract YouTube Video ID
function getVideoId(url) {
    if (!url) return null;
    // Robust regex for various YT formats: watch?v=, youtu.be/, shorts/, live/, embed/, etc.
    const regex = /(?:v=|be\/|embed\/|shorts\/|live\/|v\/)([a-zA-Z0-9_-]{11})/;
    const match = url.match(regex);
    return match ? match[1] : null;
}

// Check for duplicates
function findDuplicate(url) {
    const id = getVideoId(url);
    if (!id) return null;
    return cachedWatches.find(w => getVideoId(w.url) === id);
}

// Duplicate Prompt Logic
const duplicateModal = document.getElementById('duplicate-modal');
const duplicateTitle = document.getElementById('duplicate-title');
const duplicateMessage = document.getElementById('duplicate-message');
const duplicateAnywayBtn = document.getElementById('duplicate-anyway-btn');
const duplicateSkipBtn = document.getElementById('duplicate-skip-btn');

function showDuplicatePrompt(title, message, onAnyway, onSkip) {
    duplicateTitle.innerText = title;
    duplicateMessage.innerText = message;
    duplicateModal.classList.remove('hidden');

    duplicateAnywayBtn.onclick = () => {
        onAnyway();
        duplicateModal.classList.add('hidden');
    };

    duplicateSkipBtn.onclick = () => {
        if (onSkip) onSkip();
        duplicateModal.classList.add('hidden');
    };
}

function aggressiveCleanTitle(title) {
    if (!title) return "";
    let cleaned = title;
    
    // Remove "In Theaters [Date]" or "Releasing [Date]"
    cleaned = cleaned.replace(/in theaters.*?(\d{4}|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)/gi, '');
    cleaned = cleaned.replace(/releasing.*?(\d{4}|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)/gi, '');
    cleaned = cleaned.replace(/\bNetflix\b/gi, '');
    cleaned = cleaned.replace(/\bAmazon Prime Video\b/gi, '');
    cleaned = cleaned.replace(/\bDisney\b/gi, '');
    
    // Remove dates like "May 22, 2026" or "28June2019"
    cleaned = cleaned.replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:,\s*)?(?:\d{4})?\b/gi, '');
    cleaned = cleaned.replace(/\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{4})?\b/gi, '');
    cleaned = cleaned.replace(/\b\d{1,2}(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\d{4}\b/gi, '');

    // Remove standalone years
    cleaned = cleaned.replace(/\b(19|20)\d{2}\b/g, '');

    // Collapse whitespace
    cleaned = cleaned.replace(/\s+/g, ' ').trim();

    // Clean any trailing non-word characters (like hyphens or colons)
    cleaned = cleaned.replace(/[^a-zA-Z0-9]+$/, '');

    return cleaned;
}

// Helper: Get contrast color (black/white) based on background hex
function getContrastColor(hexColor) {
    if (!hexColor) return '#ffffff';
    // Remove # if present
    const hex = hexColor.replace('#', '');

    // Handle short hex (e.g. #333)
    let r, g, b;
    if (hex.length === 3) {
        r = parseInt(hex.charAt(0) + hex.charAt(0), 16);
        g = parseInt(hex.charAt(1) + hex.charAt(1), 16);
        b = parseInt(hex.charAt(2) + hex.charAt(2), 16);
    } else {
        r = parseInt(hex.substr(0, 2), 16);
        g = parseInt(hex.substr(2, 2), 16);
        b = parseInt(hex.substr(4, 2), 16);
    }

    // Calculate brightness using the YIQ formula
    const brightness = (r * 299 + g * 587 + b * 114) / 1000;
    return brightness > 128 ? '#000000' : '#ffffff';
}

// Helper: Format time ago
function timeAgo(timestamp) {
    if (!timestamp) return "";
    const seconds = Math.floor((Date.now() - timestamp) / 1000);

    let interval = seconds / 31536000;
    if (interval > 1) return Math.floor(interval) + "y";

    interval = seconds / 2592000;
    if (interval > 1) return Math.floor(interval) + "mo";

    interval = seconds / 86400;
    if (interval > 1) return Math.floor(interval) + "d";

    interval = seconds / 3600;
    if (interval > 1) return Math.floor(interval) + "h";

    interval = seconds / 60;
    if (interval > 1) return Math.floor(interval) + "m";

    return "now";
}

// Helper: HSL to Hex
function hslToHex(h, s, l) {
    l /= 100;
    const a = s * Math.min(l, 1 - l) / 100;
    const f = n => {
        const k = (n + h / 30) % 12;
        const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
        return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
}

// Add Item(s)
addBtn.addEventListener('click', async () => {
    if (isBatchMode) {
        await handleBatchAdd();
    } else {
        await handleSingleAdd();
    }
});

let lastExtractedUrl = "";
trailerInput.addEventListener('input', async (e) => {
    const url = e.target.value.trim();
    if (!url || url === lastExtractedUrl) return;

    // Quick check if it looks like a YouTube URL
    const regex = /(?:v=|\/)([0-9A-Za-z_-]{11})/;
    if (regex.test(url)) {
        lastExtractedUrl = url;
        await autoExtractTitle(url);
    }
});

async function autoExtractTitle(url) {
    if (!movieTitleInput) return;
    movieTitleInput.value = "";
    movieTitleInput.placeholder = "Extracting title...";

    const rawTitle = await getVideoData(url);
    if (rawTitle) {
        const cleanedTitle = cleanTitle(rawTitle);
        movieTitleInput.value = cleanedTitle;
    } else {
        movieTitleInput.placeholder = "Could not extract title. Enter manually.";
    }
}

// Progress Helpers
function showProgress(status, percent = null) {
    if (!progressSection) return;
    progressSection.classList.remove('hidden');
    progressStatus.innerText = status;

    if (percent === null) {
        progressBar.classList.add('indeterminate');
        progressBar.style.width = '100%';
    } else {
        progressBar.classList.remove('indeterminate');
        progressBar.style.width = `${percent}%`;
    }
}

function hideProgress() {
    if (!progressSection) return;
    progressSection.classList.add('hidden');
}

async function handleSingleAdd() {
    const url = trailerInput.value;
    if (!url) return showAlert("Input Required", "Paste a link first!");

    const existing = findDuplicate(url);
    if (existing) {
        showDuplicatePrompt(
            "Duplicate Detected",
            `"${existing.movieTitle}" is already in your list. Would you like to add it anyway?`,
            () => proceedWithSingleAdd(url),
            () => { trailerInput.value = ""; }
        );
        return;
    }

    await proceedWithSingleAdd(url);
}

const getMovieScores = getMediaMetadata;

if (backfillScoresBtn) {
    backfillScoresBtn.addEventListener('click', async () => {
        showConfirm("Backfill Scores?", "This will fetch scores from OMDb for all existing items that don't have them yet. It might take a minute.", async () => {
            const itemsToUpdate = cachedWatches.filter(w => !w.imdbScore && !w.rtScore);
            if (itemsToUpdate.length === 0) {
                showAlert("Done", "All items already have scores!");
                return;
            }
            showProgress("Backfilling Scores...", 0);
            let count = 0;
            let successCount = 0;
            let failCount = 0;

            // Expand debug console so they can watch
            if (debugConsole && debugConsole.classList.contains('collapsed')) {
                debugConsole.classList.remove('collapsed');
            }

            for (const item of itemsToUpdate) {
                count++;
                const percent = Math.round((count / itemsToUpdate.length) * 100);
                showProgress(`Fetching ${count}/${itemsToUpdate.length}: ${item.movieTitle}...`, percent);
                
                const scores = await getMovieScores(item.movieTitle);
                
                if (scores.imdbScore === "N/A" && scores.rtScore === "N/A") {
                    failCount++;
                } else {
                    successCount++;
                }
                
                // Update Firestore
                await updateDoc(doc(db, "watches", item.id), {
                    imdbScore: scores.imdbScore,
                    rtScore: scores.rtScore,
                    thumb: scores.omdbPoster ? scores.omdbPoster : item.thumb
                });

                // Update cache directly to avoid flash
                item.imdbScore = scores.imdbScore;
                item.rtScore = scores.rtScore;
                if (scores.omdbPoster) item.thumb = scores.omdbPoster;

                // Small delay to prevent OMDb API rate limits
                await new Promise(r => setTimeout(r, 200));
            }
            hideProgress();
            renderAllCards(); // Re-render to show badges
            showSuccess(`Backfilled ${count} items! (${successCount} succeeded, ${failCount} failed)`);
        });
    });
}

if (fixTitlesBtn) {
    fixTitlesBtn.addEventListener('click', () => {
        quickSortItems = cachedWatches.filter(w => !w.imdbScore || w.imdbScore === "N/A");
        
        if (quickSortItems.length === 0) {
            showAlert("Fix Titles", "All items already have valid OMDb scores!");
            return;
        }
        
        isQuickSortMode = true;
        isTitleFixMode = true;
        quickSortIndex = 0;
        openEditModal(quickSortItems[quickSortIndex].id, quickSortItems[quickSortIndex]);
    });
}

const fixThumbnailsBtn = document.getElementById('fix-thumbnails-btn');
if (fixThumbnailsBtn) {
    fixThumbnailsBtn.addEventListener('click', async () => {
        showConfirm("Fix Thumbnails?", "This will check all items and attempt to fix missing or placeholder YouTube thumbnails. Continue?", async () => {
            const itemsToFix = cachedWatches.filter(w => 
                !w.thumb || 
                w.thumb.includes('placeholder') || 
                w.thumb.includes('undefined')
            );

            if (itemsToFix.length === 0) {
                showAlert("Done", "All thumbnails look correct!");
                return;
            }

            showProgress("Fixing Thumbnails...", 0);
            let fixedCount = 0;

            for (let i = 0; i < itemsToFix.length; i++) {
                const item = itemsToFix[i];
                const percent = Math.round(((i + 1) / itemsToFix.length) * 100);
                showProgress(`Processing ${i + 1}/${itemsToFix.length}: ${item.movieTitle}...`, percent);

                const newThumb = getThumbnail(item.url);
                
                // Only update if we actually got a real YouTube thumb (not placeholder)
                if (newThumb && !newThumb.includes('placeholder')) {
                    await updateDoc(doc(db, "watches", item.id), {
                        thumb: newThumb
                    });
                    // Update cache
                    item.thumb = newThumb;
                    fixedCount++;
                }
            }

            hideProgress();
            renderAllCards();
            showSuccess(`Successfully fixed ${fixedCount} thumbnails!`);
        });
    });
}

async function proceedWithSingleAdd(url) {
    addBtn.disabled = true;
    addBtn.innerText = "Processing...";
    
    let finalTitle = movieTitleInput.value.trim();
    
    if (!finalTitle) {
        showProgress("Extracting Video Title...");
        const rawTitle = await getVideoData(url);
        finalTitle = cleanTitle(rawTitle);
    }
 
    showProgress("Fetching OMDb Scores...");
    const scores = await getMovieScores(finalTitle);
 
    await saveItem({
        url,
        thumb: scores.omdbPoster ? scores.omdbPoster : getThumbnail(url),
        movieTitle: finalTitle,
        type: typeToggle.value,
        watchStatus: statusToggle.value,
        genre: genreInput.value,
        imdbScore: scores.imdbScore,
        rtScore: scores.rtScore,
        watchWith: Array.from(selectedPeople).join(', '),
        tier: initialTierSelect.value || (userTiers.length > 0 ? userTiers[userTiers.length - 1].id : 'default')
    });
 
    trailerInput.value = "";
    movieTitleInput.value = "";
    lastExtractedUrl = "";
    genreInput.value = "";
    closeAllGenreSelectors();
    selectedPeople.clear();
    renderPeopleToggles();
    addBtn.disabled = false;
    addBtn.innerText = "Add to List";
    hideProgress();
    showSuccess(`${finalTitle} added to list!`);

    // Auto-focus back to input
    trailerInput.focus();
}

async function handleBatchAdd() {
    const text = batchLinksArea.value;
    if (!text) return showAlert("Input Required", "Paste some links first!");

    // Regex to find YouTube Video IDs
    const regex = /(?:v=|\/)([0-9A-Za-z_-]{11})/g;
    const matches = [...text.matchAll(regex)];
    const videoIds = [...new Set(matches.map(m => m[1]))];

    if (videoIds.length === 0) return showAlert("Error", "No valid YouTube links found!");

    const duplicates = [];
    const uniqueVideoIds = [];

    videoIds.forEach(id => {
        const url = `https://www.youtube.com/watch?v=${id}`;
        if (findDuplicate(url)) {
            duplicates.push(id);
        } else {
            uniqueVideoIds.push(id);
        }
    });

    if (duplicates.length > 0) {
        showDuplicatePrompt(
            "Duplicates Detected",
            `${duplicates.length} of these links are already in your list. Would you like to add them anyway?`,
            () => proceedWithBatchAdd(videoIds), // Add ALL
            () => {
                if (uniqueVideoIds.length > 0) {
                    proceedWithBatchAdd(uniqueVideoIds); // Add only unique
                } else {
                    batchLinksArea.value = "";
                    showSuccess("No new items added.");
                }
            }
        );
        return;
    }

    await proceedWithBatchAdd(uniqueVideoIds);
}

async function proceedWithBatchAdd(videoIds) {
    addBtn.disabled = true;
    showProgress("Starting batch import...", 0);

    let count = 0;
    for (const id of videoIds) {
        count++;
        const percent = Math.round((count / videoIds.length) * 100);
        showProgress(`Processing ${count} / ${videoIds.length}...`, percent);

        const url = `https://www.youtube.com/watch?v=${id}`;
        const rawTitle = await getVideoData(url);
        const cleanedTitle = cleanTitle(rawTitle);

        showProgress(`Fetching OMDb Scores for ${cleanedTitle}...`, percent);
        const scores = await getMovieScores(cleanedTitle);

        await saveItem({
            url,
            thumb: scores.omdbPoster ? scores.omdbPoster : `https://img.youtube.com/vi/${id}/mqdefault.jpg`,
            movieTitle: cleanedTitle,
            type: 'movie', // Default for batch
            watchStatus: statusToggle.value,
            imdbScore: scores.imdbScore,
            rtScore: scores.rtScore,
            watchWith: Array.from(selectedPeople).join(', '),
            tier: initialTierSelect.value || (userTiers.length > 0 ? userTiers[userTiers.length - 1].id : 'default')
        });

        // Small delay to prevent OMDb API rate limits
        await new Promise(r => setTimeout(r, 200));
    }

    batchLinksArea.value = "";
    selectedPeople.clear();
    renderPeopleToggles();

    showSuccess(`Successfully added ${videoIds.length} items!`);
    hideProgress();

    addBtn.disabled = false;
    addBtn.innerText = "Add to List";
}

async function saveItem(data) {
    const newItem = {
        uid: currentUser.uid,
        tier: data.tier || (userTiers.length > 0 ? userTiers[0].id : 'default'),
        timestamp: Date.now(),
        ...data
    };

    try {
        await addDoc(collection(db, "watches"), newItem);
        console.log("Item saved to Firestore");
    } catch (err) {
        console.error("Firestore Save Error:", err);
    }
}

// Load & Sync Data
function loadData() {
    if (!currentUser) return;

    // Sync Tiers
    const tiersQ = query(collection(db, "tiers"), where("uid", "==", currentUser.uid));
    privateSubscriptions.push(onSnapshot(tiersQ, (snapshot) => {
        userTiers = [];
        snapshot.forEach(doc => userTiers.push({ id: doc.id, ...doc.data() }));
        userTiers.sort((a, b) => a.order - b.order);

        renderTiers();
        renderTierManager();
        updateTierSelect();
        renderAllCards(); // RE-RENDER CARDS when tiers change (fix for disappearing cards on rename)
    }, (err) => {
        console.error("[Firestore] Tiers listener error:", err);
    }));

    // Sync People
    const peopleQ = query(collection(db, "people"), where("uid", "==", currentUser.uid));
    privateSubscriptions.push(onSnapshot(peopleQ, (snapshot) => {
        userPeople = [];
        snapshot.forEach(doc => userPeople.push({ id: doc.id, ...doc.data() }));
        userPeople.sort((a, b) => a.name.localeCompare(b.name));

        renderPeopleToggles();
        renderPeopleManager();
        renderFilterPeople();
    }, (err) => {
        console.error("[Firestore] People listener error:", err);
    }));

    // Sync Watches
    const watchesQ = query(collection(db, "watches"), where("uid", "==", currentUser.uid));
    privateSubscriptions.push(onSnapshot(watchesQ, (watchSnapshot) => {
        cachedWatches = [];
        watchSnapshot.forEach((doc) => {
            cachedWatches.push({ id: doc.id, ...doc.data() });
        });
        updateGenreDatalist();
        renderAllCards();
    }, (err) => {
        console.error("[Firestore] Watches listener error:", err);
    }));
}

let currentRenderId = null;

function renderAllCards(pagedTier) {
    // If a data or filter render is already pending, finish updating the whole board.
    const onlyTierId = currentRenderId === null ? pagedTier?.dataset.tier : undefined;
    if (currentRenderId !== null) {
        cancelAnimationFrame(currentRenderId);
        currentRenderId = null;
    }
    // Lists will be cleared at the end of rendering to prevent screen flashing

    const watchesOfType = cachedWatches.filter(watch => (watch.type || 'movie') === typeFilter);
    const filtered = watchesOfType.filter(watch => {

        // Watch Status filter
        if (watchStatusFilter !== 'all' && (watch.watchStatus || 'first-watch') !== watchStatusFilter) return false;

        // People filter (ANY match)
        if (peopleFilters.size > 0) {
            const watchPeople = watch.watchWith ? watch.watchWith.split(', ').filter(s => s) : [];
            const hasMatch = Array.from(peopleFilters).some(p => watchPeople.includes(p));
            if (!hasMatch) return false;
        }

        // Genre filter (ANY match)
        if (genreFilters.size > 0) {
            if (!watch.genre || !genreFilters.has(watch.genre.trim())) return false;
        }

        // Search filter
        if (searchQuery && !watch.movieTitle.toLowerCase().includes(searchQuery)) {
            return false;
        }

        // Watched filter
        if (watchedFilter !== 'all') {
            const isWatched = watchedFilter === 'true';
            if (!!watch.watched !== isWatched) return false;
        }

        return true;
    });

    // Sort items: Put recently watched at the top if we are in "Watched" view
    if (watchedFilter === 'true') {
        filtered.sort((a, b) => (b.watchedAt || 0) - (a.watchedAt || 0));
    } else {
        // Explicit positions first, retaining newest-first order for legacy entries.
        filtered.sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999) ||
            (a.rank != null && b.rank != null
                ? (a.movieTitle || '').localeCompare(b.movieTitle || '')
                : (b.timestamp || 0) - (a.timestamp || 0)));
    }

    const tierFilters = JSON.stringify([watchStatusFilter, watchedFilter, searchQuery, [...peopleFilters], [...genreFilters]]);
    if (tierFilters !== previousTierFilters) {
        tierPages.clear();
        previousTierFilters = tierFilters;
    }

    const watchesByTier = new Map(userTiers.map(tier => [tier.id, []]));
    const firstTier = userTiers[0]?.id;
    for (const watch of filtered) {
        const tierId = watchesByTier.has(watch.tier) ? watch.tier : firstTier;
        watchesByTier.get(tierId)?.push(watch);
    }

    const pageEntries = [];
    const fragments = new Map();
    for (const [tierId, entries] of watchesByTier) {
        if (onlyTierId !== undefined && tierId !== onlyTierId) continue;
        fragments.set(tierId, document.createDocumentFragment());
        const key = `${typeFilter}:${tierId}`;
        const lastPage = lastTierPage(entries.length);
        const page = Math.max(0, Math.min(tierPages.get(key) ?? 0, lastPage));
        tierPages.set(key, page);
        const start = page * TIER_PAGE_SIZE;
        for (const watch of entries.slice(start, start + TIER_PAGE_SIZE)) {
            pageEntries.push({ tierId, watch });
        }
    }

    let index = 0;
    const CHUNK_SIZE = 50;

    function renderChunk() {
        const end = Math.min(index + CHUNK_SIZE, pageEntries.length);
        for (; index < end; index++) {
            const { tierId, watch } = pageEntries[index];
            const card = renderCard(watch.id, watch, false);
            if (card) fragments.get(tierId).appendChild(card);
        }

        if (index < pageEntries.length) {
            currentRenderId = requestAnimationFrame(renderChunk);
        } else {
            currentRenderId = null;

            const replaceLists = () => {
                for (const [tierId, fragment] of fragments) {
                    document.getElementById(`list-${tierId}`)?.replaceChildren(fragment);
                }
            };
            if (pagedTier) keepTierInView(pagedTier, replaceLists);
            else replaceLists();

            // Update genre pills to match selection state
            renderFilterGenres();

            // Update Tier Labels with Counts
            const isFiltered = filtered.length !== watchesOfType.length;

            userTiers.forEach(tier => {
                const totalInTier = watchesOfType.filter(w => (watchesByTier.has(w.tier) ? w.tier : firstTier) === tier.id).length;
                const filteredInTier = watchesByTier.get(tier.id).length;

                const { count, pager, showAll } = tierPagers.get(tier.id);
                const countText = filteredInTier < totalInTier ? `${filteredInTier} of ${totalInTier}` : totalInTier;
                count.textContent = `(${countText})`;
                const page = tierPages.get(`${typeFilter}:${tier.id}`);
                pager.update(page, lastTierPage(filteredInTier));
                showAll.hidden = totalInTier <= TIER_PAGE_SIZE || filteredInTier > TIER_PAGE_SIZE;
                if (!pager.element.hidden && document.activeElement === showAll) {
                    pager.element.querySelector('[aria-label="Next page"]').focus();
                }
            });

            // Handle Empty States
            userTiers.forEach(tier => {
                const list = document.getElementById(`list-${tier.id}`);
                if (list && list.children.length === 0) {
                    const empty = document.createElement('div');
                    empty.className = 'empty-state';
                    empty.innerText = searchQuery ? 'No matches found in this tier' : 'No items in this tier';
                    list.appendChild(empty);
                }
            });

            // Update global count stats
            const totalCountEl = document.getElementById('total-count');
            const totalCountMobileEl = document.getElementById('total-count-mobile');
            
            let statsText = "";
            if (isFiltered) {
                statsText = `Showing ${filtered.length} of ${watchesOfType.length} items`;
            } else {
                statsText = `Total: ${watchesOfType.length} items`;
            }

            if (totalCountEl) totalCountEl.innerText = statsText;
            if (totalCountMobileEl) totalCountMobileEl.innerText = statsText;
            compactControls?.syncFilters(filtered.length, watchesOfType.length,
                watchStatusFilter !== 'all' || watchedFilter !== 'all' || peopleFilters.size > 0 || genreFilters.size > 0 || !!searchQuery);
        }
    }
    
    // Start chunked rendering
    currentRenderId = requestAnimationFrame(renderChunk);
}

function renderTiers() {
    // Destroy old sortables
    sortables.forEach(s => s.destroy());
    sortables = [];

    tierContainer.innerHTML = "";
    tierPagers.clear();
    const usedTierColors = new Set();
    userTiers.forEach((tier, index) => {
        const tierDiv = document.createElement('div');
        tierDiv.className = 'tier';
        tierDiv.dataset.tier = tier.id;

        const bgColor = tier.color || '#cccccc';
        const textColor = getContrastColor(bgColor);
        // Keep saved colours; give default/duplicate colours distinct mobile accents.
        const savedColor = tier.color?.toLowerCase();
        const accent = savedColor && savedColor !== '#1e1e24' && !usedTierColors.has(savedColor)
            ? savedColor : hslToHex((260 + index * 137.508) % 360, 70, 74);
        usedTierColors.add(accent);
        tierDiv.style.setProperty('--compact-tier-accent', getContrastColor(accent) === '#000000'
            ? accent : `color-mix(in srgb, ${accent} 40%, #ffffff)`);

        tierDiv.innerHTML = `
            <div class="tier-label" style="--private-tier-color:${bgColor}; --private-tier-text:${textColor};"><span class="tier-name">${tier.name}</span><span class="tier-count"></span></div>
            <div class="tier-list" id="list-${tier.id}"></div>
        `;
        const pager = createTierPager(tier.name, (direction) => {
            const key = `${typeFilter}:${tier.id}`;
            tierPages.set(key, (tierPages.get(key) ?? 0) + direction);
            renderAllCards(tierDiv);
        });
        pager.update(0, 0);
        const showAll = document.createElement('button');
        showAll.type = 'button';
        showAll.className = 'tier-show-all';
        showAll.textContent = 'Show all';
        showAll.setAttribute('aria-label', `Clear Watchlist filters and show all ${tier.name} titles`);
        showAll.hidden = true;
        showAll.addEventListener('click', resetFilters);

        const label = tierDiv.querySelector('.tier-label');
        label.append(pager.element, showAll);
        tierPagers.set(tier.id, { count: label.querySelector('.tier-count'), pager, showAll });
        tierContainer.appendChild(tierDiv);

        // Init Sortable for this new list
        initSortable(tierDiv.querySelector('.tier-list'));
    });

    initTierSortable();
}

function initTierSortable() {
    if (tierSortable) tierSortable.destroy();

    tierSortable = new Sortable(tierContainer, {
        animation: 150,
        filter: '.tier-pagination, .tier-show-all',
        preventOnFilter: false,
        handle: '.tier-label', // Allow dragging by the label
        disabled: appMode !== 'reorder-tiers',
        onEnd: async () => {
            const tiers = Array.from(tierContainer.querySelectorAll('.tier'));
            const batch = writeBatch(db);

            tiers.forEach((el, index) => {
                const id = el.dataset.tier;
                batch.update(doc(db, "tiers", id), { order: index });
            });

            try {
                await batch.commit();
                console.log("Tier order updated");
            } catch (err) {
                console.error("Tier Order Sync Error:", err);
            }
        }
    });
}

function renderTierManager() {
    tierEditList.innerHTML = "";
    userTiers.forEach(tier => {
        const row = document.createElement('div');
        row.className = 'tier-edit-row';
        row.innerHTML = `
            <input type="text" value="${tier.name}" onchange="updateTier('${tier.id}', {name: this.value})">
            <input type="color" value="${tier.color || '#cccccc'}" onchange="updateTier('${tier.id}', {color: this.value})">
            <button class="delete-btn" onclick="deleteTier('${tier.id}')">&times;</button>
        `;
        tierEditList.appendChild(row);
    });
}

function updateTierSelect() {
    initialTierSelect.innerHTML = userTiers.map(t => `<option value="${t.id}">${t.name}</option>`).join('');
    // Select last one by default (usually C)
    if (userTiers.length > 0) initialTierSelect.value = userTiers[userTiers.length - 1].id;
}

function renderPeopleManager() {
    peopleEditList.innerHTML = "";
    userPeople.forEach(person => {
        const row = document.createElement('div');
        row.className = 'people-edit-row';
        row.innerHTML = `
            <input type="text" value="${person.name}" onchange="updatePerson('${person.id}', this.value)">
            <button class="delete-btn" onclick="deletePerson('${person.id}')">&times;</button>
        `;
        peopleEditList.appendChild(row);
    });
}

function renderPeopleToggles() {
    peopleTogglesContainer.innerHTML = "";
    userPeople.forEach(person => {
        const pill = document.createElement('div');
        pill.className = `person-pill ${selectedPeople.has(person.name) ? 'active' : ''}`;
        pill.tabIndex = 0;
        pill.setAttribute('role', 'button');
        pill.setAttribute('aria-pressed', String(selectedPeople.has(person.name)));
        pill.innerText = person.name;
        pill.onclick = () => {
            if (selectedPeople.has(person.name)) {
                selectedPeople.delete(person.name);
            } else {
                selectedPeople.add(person.name);
            }
            renderPeopleToggles();
            [...peopleTogglesContainer.children].find(button => button.innerText === person.name)?.focus();
        };
        pill.onkeydown = event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pill.click(); }
        };
        peopleTogglesContainer.appendChild(pill);
    });

    if (userPeople.length === 0) {
        peopleTogglesContainer.innerHTML = `<div style="font-size:10px; color:#666;">No people added yet. Click "People" to add.</div>`;
    }
}

async function initializeTiers(uid) {
    const q = query(collection(db, "tiers"), where("uid", "==", uid));
    const snap = await getDocs(q);

    if (snap.empty) {
        console.log("[Init] Initializing default tiers...");
        const defaults = [
            { name: 'S', color: '#ff7f7f', order: 0 },
            { name: 'A', color: '#ffbf7f', order: 1 },
            { name: 'B', color: '#ffff7f', order: 2 },
            { name: 'C', color: '#7fff7f', order: 3 }
        ];
        for (const t of defaults) {
            if (currentUser?.uid !== uid) return;
            await addDoc(collection(db, "tiers"), { ...t, uid });
        }
    }
}

async function initializePeople(uid) {
    const q = query(collection(db, "people"), where("uid", "==", uid));
    const snap = await getDocs(q);

    if (snap.empty) {
        console.log("[Init] Initializing default people...");
        const defaults = ["Sarah", "Dad", "Mom"];
        for (const name of defaults) {
            if (currentUser?.uid !== uid) return;
            await addDoc(collection(db, "people"), { name, uid });
        }
    }
}

window.updatePerson = async (id, newName) => {
    await updateDoc(doc(db, "people", id), { name: newName });
};

addTierBtn.addEventListener('click', async () => {
    if (userTiers.length >= 24) {
        showAlert("Limit Reached", "Maximum limit of 24 tiers reached. Please delete a tier to add a new one.");
        return;
    }
    const name = await showPrompt("New Tier", "", "Enter tier name...");
    if (!name) return;

    try {
        await addDoc(collection(db, "tiers"), {
            uid: currentUser.uid,
            name: name,
            order: userTiers.length,
            color: '#1e1e24'
        });
        showSuccess("Tier created");
    } catch (e) {
        console.error("Error adding tier:", e);
    }
});

addPersonBtn.addEventListener('click', async () => {
    const name = await showPrompt("New Person", "", "Enter person's name...");
    if (!name) return;

    try {
        await addDoc(collection(db, "people"), {
            uid: currentUser.uid,
            name: name
        });
        showSuccess("Person added");
    } catch (e) {
        console.error("Error adding person:", e);
    }
});

window.updateTier = async (id, data) => {
    await updateDoc(doc(db, "tiers", id), data);
};

if (autoColorBtn) autoColorBtn.addEventListener('click', async () => {
    if (userTiers.length === 0) return;

    const batch = writeBatch(db);
    userTiers.forEach((tier, index) => {
        const hue = (index / userTiers.length) * 360;
        const hex = hslToHex(hue, 70, 60); // 70% saturation, 60% lightness for vibrant colors
        batch.update(doc(db, "tiers", tier.id), { color: hex });
    });

    try {
        await batch.commit();
        console.log("Tier colors updated to spectrum");
    } catch (err) {
        console.error("Auto Color Sync Error:", err);
    }
});

function renderCard(id, data, autoAppend = true) {
    let list = document.getElementById(`list-${data.tier}`);

    // Fallback: If the assigned tier list doesn't exist, put it in the first available tier
    if (!list && userTiers.length > 0) {
        list = document.getElementById(`list-${userTiers[0].id}`);
    }

    if (!list && autoAppend) return null; // Tier might not be loaded yet or no tiers exist

    const card = document.createElement('div');
    card.className = `media-card ${selectedCardIds.has(id) ? 'selected' : ''}`;
    card.dataset.id = id;
    card.tabIndex = 0;
    card.setAttribute('aria-label', data.movieTitle || 'Movie');

    const displayTitle = data.movieTitle || 'Movie';

    card.innerHTML = `
        <img alt="">
        ${data.watched && data.watchedAt ? `<span class="watched-at-tag">Watched ${timeAgo(data.watchedAt)} ago</span>` : ''}
        <span class="badge">${(data.type || 'movie').toUpperCase()}</span>
        ${data.watched ? '<span class="badge watched-badge">WATCHED</span>' : ''}
        <div class="card-info">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 5px;">
                <h4 class="card-title" style="flex: 1;"></h4>
                <span class="card-added-time" style="font-size: 9px; opacity: 0.5; white-space: nowrap; margin-top: 2px;">${timeAgo(data.timestamp)}</span>
            </div>
            <span class="card-year"></span>
            <div class="watch-tags"></div>
            <div class="card-secondary-meta" style="display: flex; justify-content: space-between; align-items: flex-end; margin-top: 4px;">
                <p style="margin:0; font-size:10px; color:#aaa;"></p>
                <span class="card-genre"></span>
            </div>
        </div>
        <div class="card-actions">
            <button class="action-btn copy-link-btn" title="Copy YouTube search link">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 14px; height: 14px;">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
            </button>
            <button class="action-btn mark-watched-btn" title="${data.watched ? 'Mark Unwatched' : 'Mark as Watched'}" onclick="event.stopPropagation(); markAsWatched('${id}')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 14px; height: 14px;">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                    <polyline points="22 4 12 14.01 9 11.01"></polyline>
                </svg>
            </button>
            <button class="action-btn edit-card-btn" title="Edit Entry" onclick="event.stopPropagation(); openEditModal('${id}')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 14px; height: 14px;">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                </svg>
            </button>
            <button class="action-btn delete-card-btn" title="Quick Delete" onclick="event.stopPropagation(); deleteEntry('${id}')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 14px; height: 14px;">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    <line x1="10" y1="11" x2="10" y2="17"></line>
                    <line x1="14" y1="11" x2="14" y2="17"></line>
                </svg>
            </button>
        </div>
    `;
    card.querySelector('.card-title').textContent = displayTitle;
    appendReleaseBadge(card.querySelector('.card-info'), data);
    card.querySelector('.card-secondary-meta p').textContent = data.watchWith ? 'With: ' + data.watchWith : 'Solo';
    card.querySelector('.card-genre').textContent = data.genre || '';
    const tags = card.querySelector('.watch-tags');
    for (const [type, label, value] of [
        ['genre', '', data.genre],
        ['imdb', 'IMDb ', data.imdbScore],
        ['rt', 'RT ', data.rtScore],
    ]) {
        if (value == null || !String(value).trim() || value === 'N/A') continue;
        const tag = document.createElement('span');
        tag.className = `tag-${type}`;
        tag.textContent = label + value;
        tags.append(tag);
        if (label) {
            const badge = tag.cloneNode(true);
            badge.className = label === 'IMDb ' ? 'badge imdb-badge' : 'badge rt-badge';
            card.append(badge);
        }
    }
    if (data.watchStatus === 'rewatch' || data.watchStatus === 'new-episodes') {
        const status = document.createElement('span');
        status.className = `tag-${data.watchStatus}`;
        status.textContent = data.watchStatus === 'rewatch' ? 'Rewatch' : 'New episodes coming';
        tags.append(status);
    }
    card.querySelector('.copy-link-btn').onclick = event => { event.stopPropagation(); window.copyToClipboard(youtubeSearchUrl(data)); };
    card.querySelector('.card-year').textContent = data.year || '';
    setPosterImage(card.querySelector('img'), data.thumb, `${displayTitle} poster`);
    card.addEventListener('keydown', event => {
        if (event.target === card && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault(); card.click();
        }
    });

    let press;
    let suppressClick = false;
    function cancelPress() {
        clearTimeout(press?.timer);
        press = null;
    }
    card.addEventListener('pointerdown', event => {
        cancelPress();
        suppressClick = true;
        if (!event.isPrimary || event.button !== 0 || appMode !== 'watch' || event.target.closest('.card-actions')) return;
        suppressClick = false;
        press = { id: event.pointerId, x: event.clientX, y: event.clientY };
        card.setPointerCapture?.(event.pointerId);
        press.timer = setTimeout(() => {
            cancelPress();
            suppressClick = true;
            if (appMode === 'watch' && card.isConnected) openEditModal(id, data);
        }, 550);
    });
    card.addEventListener('pointermove', event => {
        if (press && press.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) {
            suppressClick = true;
            cancelPress();
        }
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        card.addEventListener(type, event => {
            if (press && press.id === event.pointerId) {
                if (type !== 'pointerup') suppressClick = true;
                cancelPress();
            }
        });
    }
    card.addEventListener('contextmenu', event => {
        if (appMode === 'watch' && !event.target.closest('.card-actions')) event.preventDefault();
    });

    card.onclick = (e) => {
        if (e.target.closest('.card-actions')) return;
        if (appMode === 'organize') return;
        if (appMode === 'select') {
            if (selectedCardIds.has(id)) {
                selectedCardIds.delete(id);
                card.classList.remove('selected');
            } else {
                selectedCardIds.add(id);
                card.classList.add('selected');
            }
            updateBatchBar();
            return;
        }
        if (appMode === 'watch') {
            if (suppressClick && e.detail !== 0) return;
            const video = youtubeId(data.url);
            window.open(video ? `https://www.youtube.com/watch?v=${video}` : youtubeSearchUrl(data), '_blank', 'noopener,noreferrer');
        } else {
            // Edit Mode or others
            openEditModal(id, data);
        }
    };

    if (autoAppend && list) {
        list.appendChild(card);
    }
    return card;
}

window.copyToClipboard = (text) => {
    navigator.clipboard.writeText(text).then(() => {
        // Optional: toast or visual feedback
        console.log("Copied to clipboard");
    }).catch(err => {
        console.error("Failed to copy:", err);
    });
};

window.markAsWatched = async (id) => {
    const item = cachedWatches.find(w => w.id === id);
    if (!item) return;

    try {
        const newWatched = !item.watched;
        const updates = { watched: newWatched };
        if (newWatched) {
            updates.watchedAt = Date.now();
        } else {
            updates.watchedAt = null;
        }
        await updateDoc(doc(db, "watches", id), updates);
        showSuccess(newWatched ? "Marked as Watched" : "Marked Unwatched");
    } catch (err) {
        console.error("Mark Watched Error:", err);
    }
};

function resetFilters() {
    watchStatusFilter = 'all';
    watchedFilter = 'all';
    searchQuery = '';
    peopleFilters.clear();
    genreFilters.clear();
    searchInput.value = '';
    statusFilterPills.forEach(pill => pill.classList.toggle('active', pill.dataset.status === 'all'));
    watchedFilterPills.forEach(pill => pill.classList.toggle('active', pill.dataset.watched === 'all'));
    renderFilterPeople();
    renderAllCards();
}

const sharedPrivateEditor = createPrivateEditor({
    getUser: () => currentUser, getItems: () => cachedWatches,
    getTiers: () => userTiers, getPeople: () => userPeople,
    getScores: getMovieScores,
    save: (id, data, creating) => creating
        ? setDoc(doc(db, 'watches', id), { ...data, uid: currentUser.uid, timestamp: Date.now() })
        : updateDoc(doc(db, 'watches', id), data),
    remove: id => deleteDoc(doc(db, 'watches', id)),
    onBulkImport: () => compactControls.openImport(),
});
document.getElementById('open-add-title').onclick = () => sharedPrivateEditor.open(null, typeFilter);
compactControls = mountCompactMobile({
    getMode: () => appMode,
    setMode: mode => [...modeBtns].find(button => button.dataset.mode === mode)?.click(),
    addTitle: () => sharedPrivateEditor.open(null, typeFilter),
    prepareImport: () => {
        if (!isBatchMode) toggleBatchBtn.click();
        inputSection.classList.remove('collapsed');
        typeToggle.value = typeFilter;
    },
    resetFilters,
});

window.openEditModal = function(id, data) {
    if (!isQuickSortMode && !isTitleFixMode) {
        const item = data || cachedWatches.find(w => w.id === id);
        if (item) sharedPrivateEditor.open(item);
        return;
    }
    if (!data) data = cachedWatches.find(w => w.id === id);
    if (!data) return;

    editingItemId = id;
    let displayTitle = data.movieTitle || "";
    
    if (isTitleFixMode) {
        displayTitle = aggressiveCleanTitle(displayTitle);
    }
    
    editTitleInput.value = displayTitle;
    editYoutubeLink.href = data.url;
    if (editGenreInput) editGenreInput.value = data.genre || "";
    closeAllGenreSelectors();
    if (editImdbScore) editImdbScore.value = data.imdbScore && data.imdbScore !== "N/A" ? data.imdbScore : "";
    if (editRtScore) editRtScore.value = data.rtScore && data.rtScore !== "N/A" ? data.rtScore : "";

    const watchedToggle = document.getElementById('edit-watched-toggle');
    if (watchedToggle) watchedToggle.checked = !!data.watched;

    const editThumb = document.getElementById('edit-thumb');
    if (editThumb) setPosterImage(editThumb, data.thumb, `${displayTitle || 'Title'} poster`);

    if (editTypeSelect) editTypeSelect.value = data.type || 'movie';
    if (editStatusSelect) editStatusSelect.value = data.watchStatus || 'first-watch';

    // Date Added display
    const dateAddedEl = document.getElementById('edit-date-added');
    if (dateAddedEl && data.timestamp) {
        const date = new Date(data.timestamp);
        dateAddedEl.innerText = `Added on: ${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } else if (dateAddedEl) {
        dateAddedEl.innerText = "Added on: Unknown";
    }

    // Date Watched display
    const dateWatchedEl = document.getElementById('edit-date-watched');
    if (dateWatchedEl) {
        if (data.watched && data.watchedAt) {
            const date = new Date(data.watchedAt);
            dateWatchedEl.innerText = `Watched on: ${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
            dateWatchedEl.classList.remove('hidden');
        } else {
            dateWatchedEl.classList.add('hidden');
        }
    }

    // Parse existing people
    editingItemPeople = new Set(data.watchWith ? data.watchWith.split(', ').filter(s => s) : []);
    renderEditPeopleToggles();

    editModal.classList.remove('hidden');

    // Quick Sort Navigation visibility
    if (isQuickSortMode) {
        prevQuickSortBtn.classList.remove('hidden');
        nextQuickSortBtn.classList.remove('hidden');

        // Key Guide
        const keyGuide = document.getElementById('quick-sort-key-guide');
        const keyGuideList = document.getElementById('key-guide-list');
        if (keyGuide && keyGuideList) {
            keyGuide.classList.remove('hidden');
            keyGuideList.innerHTML = userTiers.map((t, i) => `
                <div class="key-hint">
                    <span style="background: rgba(255,255,255,0.1); padding: 2px 6px; border-radius: 4px; font-family: monospace; border: 1px solid var(--border);">${QUICK_SORT_TIER_KEYS[i].toUpperCase()}</span>
                    <span style="color: ${t.color || '#fff'}; margin-left: 4px;">${t.name}</span>
                </div>
            `).join('');
        }

        // Update title to show progress
        const titleEl = editModal.querySelector('h3');
        if (titleEl) titleEl.innerText = `Quick Sort (${quickSortIndex + 1}/${quickSortItems.length})`;
    } else {
        prevQuickSortBtn.classList.add('hidden');
        nextQuickSortBtn.classList.add('hidden');
        const keyGuide = document.getElementById('quick-sort-key-guide');
        if (keyGuide) keyGuide.classList.add('hidden');
        const titleEl = editModal.querySelector('h3');
        if (titleEl) titleEl.innerText = `Edit Entry`;
    }

    // Focus title input if not in Quick Sort mode
    if (!isQuickSortMode) {
        setTimeout(() => editTitleInput.focus(), 100);
    }
}

function renderEditPeopleToggles() {
    editPeopleTogglesContainer.innerHTML = "";
    userPeople.forEach(person => {
        const pill = document.createElement('div');
        pill.className = `person-pill ${editingItemPeople.has(person.name) ? 'active' : ''}`;
        pill.innerText = person.name;
        pill.onclick = () => {
            if (editingItemPeople.has(person.name)) {
                editingItemPeople.delete(person.name);
            } else {
                editingItemPeople.add(person.name);
            }
            renderEditPeopleToggles();
        };
        editPeopleTogglesContainer.appendChild(pill);
    });
}


// Initialize Drag & Drop
function initSortable(el) {
    const s = new Sortable(el, {
        group: 'tiers',
        animation: 150,
        disabled: appMode !== 'organize',
        onEnd: async (evt) => {
            const id = evt.item.dataset.id;
            const newTier = evt.to.parentElement.dataset.tier;
            console.log(`Moving ${id} to Tier ${newTier}`);

            try {
                const itemRef = doc(db, "watches", id);
                await updateDoc(itemRef, { tier: newTier });
            } catch (err) {
                console.error("Move Error:", err);
            }
        }
    });
    sortables.push(s);
}



// Global Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
    if (document.getElementById('recommendation-editor')?.open) return;
    const genrePickerOpen = genreSelectors.some(cb => cb.isOpen());

    // 1. ESC to close modals
    if (e.key === 'Escape') {
        if (genrePickerOpen) {
            closeAllGenreSelectors();
            return;
        }
        const openModals = document.querySelectorAll('.modal-overlay:not(.hidden)');
        openModals.forEach(m => m.classList.add('hidden'));

        // Also close managers
        if (tierManagerSection) tierManagerSection.classList.add('hidden');
        if (peopleManagerSection) peopleManagerSection.classList.add('hidden');
        
        isQuickSortMode = false;
        isTitleFixMode = false;
    }

    // 2. / or Cmd/Ctrl + F to focus search
    if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key === 'f')) {
        if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
            e.preventDefault();
            if (window.matchMedia('(max-width: 768px)').matches) compactControls.openFilters();
            if (searchInput) searchInput.focus();
        }
    }

    // 3. Enter in Add section or Modals
    if (e.key === 'Enter') {
        if (document.activeElement === trailerInput) {
            addBtn.click();
        } else if (isQuickSortMode && !editModal.classList.contains('hidden')) {
            // In Quick Sort, Enter should save and go to next
            e.preventDefault();
            saveAndNavigate(1);
        } else if (document.activeElement === editTitleInput || document.activeElement === editGenreInput) {
            saveEditBtn.click();
        }
    }

    // 4. Quick Sort Navigation Arrows
    if (isQuickSortMode && !editModal.classList.contains('hidden') && !genrePickerOpen) {
        const isTextInput = document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA';
        const isSelect = document.activeElement.tagName === 'SELECT';
        const shortcutsEnabled = enableShortcutsToggle ? enableShortcutsToggle.checked : true;

        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            // Allow navigation from Title or Genre input if using ArrowDown, or ArrowRight if not at end of text (but simplified: just allow it if user wants it)
            const shouldNavigate = (!isTextInput && !isSelect) ||
                (document.activeElement === editTitleInput && (e.key === 'ArrowDown' || e.key === 'ArrowRight')) ||
                (document.activeElement === editGenreInput && (e.key === 'ArrowDown' || e.key === 'ArrowRight'));

            if (shouldNavigate) {
                e.preventDefault();
                saveAndNavigate(1);
            }
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
            const shouldNavigate = (!isTextInput && !isSelect) ||
                (document.activeElement === editTitleInput && (e.key === 'ArrowUp' || e.key === 'ArrowLeft')) ||
                (document.activeElement === editGenreInput && (e.key === 'ArrowUp' || e.key === 'ArrowLeft'));

            if (shouldNavigate) {
                e.preventDefault();
                saveAndNavigate(-1);
            }
        }

        // 5. Tier Shortcuts (q, w, e, r...)
        if (shortcutsEnabled && !isTextInput && !isSelect) {
            const key = e.key.toLowerCase();
            const keyIndex = QUICK_SORT_TIER_KEYS.indexOf(key);
            if (keyIndex !== -1 && keyIndex < userTiers.length) {
                e.preventDefault();
                moveCurrentToTier(userTiers[keyIndex].id);
            }
        }
    }
});

// --- Backup and Restore Logic ---

function downloadFile(content, fileName, contentType) {
    const file = new Blob([content], { type: contentType });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(a.href);
}

function escapeCSV(str) {
    if (str === null || str === undefined) return '';
    const stringVal = String(str);
    if (stringVal.includes(',') || stringVal.includes('"') || stringVal.includes('\n') || stringVal.includes('\r')) {
        return `"${stringVal.replace(/"/g, '""')}"`;
    }
    return stringVal;
}

function parseCSV(text) {
    const lines = [];
    let row = [""];
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        const next = text[i + 1];

        if (c === '"') {
            if (inQuotes && next === '"') {
                row[row.length - 1] += '"';
                i++; // Skip next quote
            } else {
                inQuotes = !inQuotes;
            }
        } else if (c === ',' && !inQuotes) {
            row.push("");
        } else if ((c === '\r' || c === '\n') && !inQuotes) {
            if (c === '\r' && next === '\n') {
                i++;
            }
            lines.push(row);
            row = [""];
        } else {
            row[row.length - 1] += c;
        }
    }
    if (row.length > 1 || row[0] !== "") {
        lines.push(row);
    }
    return lines;
}

function exportJSON() {
    if (!currentUser) return showAlert("Error", "You must be logged in to export data.");
    if (cachedWatches.length === 0 && userTiers.length === 0 && userPeople.length === 0) {
        return showAlert("Export", "No data to export.");
    }

    try {
        const backupData = {
            version: 1,
            tiers: userTiers.map(t => ({ name: t.name, color: t.color, order: t.order })),
            people: userPeople.map(p => ({ name: p.name })),
            watches: cachedWatches.map(w => {
                const tierObj = userTiers.find(t => t.id === w.tier);
                return {
                    movieTitle: w.movieTitle || "",
                    url: w.url || "",
                    thumb: w.thumb || "",
                    type: w.type || "movie",
                    watchStatus: w.watchStatus || "first-watch",
                    genre: w.genre || "",
                    imdbScore: w.imdbScore || "N/A",
                    rtScore: w.rtScore || "N/A",
                    watchWith: w.watchWith || "",
                    watched: !!w.watched,
                    watchedAt: w.watchedAt || null,
                    ...(w.notReleased === true ? releaseFields(true, w.releaseDate) : {}),
                    timestamp: w.timestamp || Date.now(),
                    tierName: tierObj ? tierObj.name : "C"
                };
            })
        };

        const jsonStr = JSON.stringify(backupData, null, 2);
        downloadFile(jsonStr, "watch_later_backup.json", "application/json");
        showSuccess("JSON backup downloaded!");
    } catch (err) {
        console.error("Export JSON Error:", err);
        showAlert("Error", "Failed to export JSON: " + err.message);
    }
}

function exportCSV() {
    if (!currentUser) return showAlert("Error", "You must be logged in to export data.");
    if (cachedWatches.length === 0) {
        return showAlert("Export", "No cards to export.");
    }

    try {
        const headers = [
            "Title",
            "URL",
            "Type",
            "Tier",
            "Status",
            "Genre",
            "IMDb Score",
            "RT Score",
            "Watched With",
            "Watched",
            "Watched At",
            "Date Added"
        ];

        const rows = cachedWatches.map(w => {
            const tierObj = userTiers.find(t => t.id === w.tier);
            return [
                w.movieTitle || "",
                w.url || "",
                w.type || "movie",
                tierObj ? tierObj.name : "C",
                w.watchStatus || "first-watch",
                w.genre || "",
                w.imdbScore || "N/A",
                w.rtScore || "N/A",
                w.watchWith || "",
                !!w.watched,
                w.watchedAt || "",
                w.timestamp || ""
            ].map(escapeCSV).join(",");
        });

        const csvContent = [headers.join(",")].concat(rows).join("\n");
        downloadFile(csvContent, "watch_later_backup.csv", "text/csv");
        showSuccess("CSV backup downloaded!");
    } catch (err) {
        console.error("Export CSV Error:", err);
        showAlert("Error", "Failed to export CSV: " + err.message);
    }
}

async function handleFileImport(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
        const text = evt.target.result;
        let importedData = null;

        try {
            if (file.name.endsWith('.json') || text.trim().startsWith('{')) {
                importedData = JSON.parse(text);
            } else {
                const lines = parseCSV(text);
                if (lines.length < 2) {
                    return showAlert("Error", "Invalid CSV file or empty backup.");
                }
                
                const headers = lines[0].map(h => h.trim().toLowerCase());
                const colIndex = {
                    title: headers.indexOf("title"),
                    url: headers.indexOf("url"),
                    type: headers.indexOf("type"),
                    tier: headers.indexOf("tier"),
                    status: headers.indexOf("status"),
                    genre: headers.indexOf("genre"),
                    imdb: headers.indexOf("imdb score"),
                    rt: headers.indexOf("rt score"),
                    watchedWith: headers.indexOf("watched with"),
                    watched: headers.indexOf("watched"),
                    watchedAt: headers.indexOf("watched at"),
                    dateAdded: headers.indexOf("date added")
                };

                if (colIndex.url === -1 && colIndex.title === -1) {
                    return showAlert("Error", "CSV file is missing 'URL' or 'Title' column headers.");
                }

                const watches = [];
                for (let i = 1; i < lines.length; i++) {
                    const row = lines[i];
                    if (row.length === 1 && row[0] === "") continue;

                    const getVal = (idx, fallback = "") => (idx !== -1 && idx < row.length) ? row[idx].trim() : fallback;

                    const title = getVal(colIndex.title, "Untitled");
                    const url = getVal(colIndex.url, "");
                    if (!url && (!title || title === "Untitled")) continue;

                    const isWatchedStr = getVal(colIndex.watched).toLowerCase();
                    const isWatched = isWatchedStr === 'true' || isWatchedStr === 'yes' || isWatchedStr === '1';

                    const watchedAtVal = getVal(colIndex.watchedAt);
                    const watchedAt = watchedAtVal ? Number(watchedAtVal) : (isWatched ? Date.now() : null);

                    const dateAddedVal = getVal(colIndex.dateAdded);
                    const timestamp = dateAddedVal ? Number(dateAddedVal) : Date.now();

                    watches.push({
                        movieTitle: title,
                        url: url,
                        type: getVal(colIndex.type, "movie"),
                        tierName: getVal(colIndex.tier, "C"),
                        watchStatus: getVal(colIndex.status, "first-watch"),
                        genre: getVal(colIndex.genre, ""),
                        imdbScore: getVal(colIndex.imdb, "N/A"),
                        rtScore: getVal(colIndex.rt, "N/A"),
                        watchWith: getVal(colIndex.watchedWith, ""),
                        watched: isWatched,
                        watchedAt: watchedAt,
                        timestamp: timestamp
                    });
                }
                importedData = { watches };
            }

            if (!importedData || !Array.isArray(importedData.watches)) {
                return showAlert("Error", "Invalid backup file structure.");
            }

            const totalItems = importedData.watches.length;
            showConfirm(
                "Restore Backup?",
                `This will restore new items from your backup file. A total of ${totalItems} items were found in the file. Proceed?`,
                async () => {
                    if (settingsModal) settingsModal.classList.add('hidden');
                    await executeRestore(importedData);
                }
            );

        } catch (err) {
            console.error("Import Parsing Error:", err);
            showAlert("Error", "Failed to parse file: " + err.message);
        }
    };
    reader.readAsText(file);
}

async function executeRestore(data) {
    showProgress("Initializing restore...", 0);

    try {
        const requiredTiers = new Set();
        const requiredPeople = new Set();
        const watchesToRestore = [];

        const nameToTierId = {};
        userTiers.forEach(t => {
            nameToTierId[t.name.toLowerCase()] = t.id;
        });

        const existingPeopleNames = new Set(userPeople.map(p => p.name.toLowerCase()));

        const existingUrls = new Set(cachedWatches.filter(w => w.url).map(w => w.url.trim().toLowerCase()));
        const existingTitles = new Set(cachedWatches.filter(w => !w.url && w.movieTitle).map(w => w.movieTitle.trim().toLowerCase()));

        data.watches.forEach(w => {
            const urlKey = w.url ? w.url.trim().toLowerCase() : "";
            const titleKey = w.movieTitle ? w.movieTitle.trim().toLowerCase() : "";

            if (urlKey && existingUrls.has(urlKey)) return;
            if (!urlKey && titleKey && existingTitles.has(titleKey)) return;

            watchesToRestore.push(w);

            if (w.tierName) {
                requiredTiers.add(w.tierName.trim());
            }
            if (w.watchWith) {
                w.watchWith.split(',').forEach(p => {
                    const name = p.trim();
                    if (name) requiredPeople.add(name);
                });
            }
        });

        if (Array.isArray(data.tiers)) {
            data.tiers.forEach(t => {
                if (t.name) requiredTiers.add(t.name.trim());
            });
        }
        if (Array.isArray(data.people)) {
            data.people.forEach(p => {
                if (p.name) requiredPeople.add(p.name.trim());
            });
        }

        const itemsCount = watchesToRestore.length;
        if (itemsCount === 0) {
            hideProgress();
            return showAlert("Restore Complete", "All items in the backup already exist in your list. No new items were added.");
        }

        logDebug(`Restore: Found ${itemsCount} new items to add.`);

        // Create missing tiers
        let tierOrder = userTiers.length;
        for (const tierName of requiredTiers) {
            const key = tierName.toLowerCase();
            if (!nameToTierId[key]) {
                showProgress(`Creating tier: ${tierName}...`);
                const docRef = await addDoc(collection(db, "tiers"), {
                    uid: currentUser.uid,
                    name: tierName,
                    order: tierOrder++,
                    color: '#1e1e24'
                });
                nameToTierId[key] = docRef.id;
            }
        }

        // Create missing people
        for (const personName of requiredPeople) {
            const key = personName.toLowerCase();
            if (!existingPeopleNames.has(key)) {
                showProgress(`Adding person: ${personName}...`);
                await addDoc(collection(db, "people"), {
                    uid: currentUser.uid,
                    name: personName
                });
                existingPeopleNames.add(key);
            }
        }

        await new Promise(r => setTimeout(r, 200));

        let processed = 0;
        for (const w of watchesToRestore) {
            processed++;
            const percent = Math.round((processed / itemsCount) * 100);
            showProgress(`Restoring cards: ${processed} of ${itemsCount}...`, percent);

            const tierNameKey = w.tierName ? w.tierName.trim().toLowerCase() : "";
            let resolvedTierId = nameToTierId[tierNameKey];
            if (!resolvedTierId) {
                resolvedTierId = userTiers.length > 0 ? userTiers[0].id : "default";
            }

            const itemDoc = {
                uid: currentUser.uid,
                url: w.url || "",
                thumb: w.thumb || getThumbnail(w.url || ""),
                movieTitle: w.movieTitle || "Untitled",
                type: w.type || "movie",
                watchStatus: w.watchStatus || "first-watch",
                genre: w.genre || "",
                imdbScore: w.imdbScore || "N/A",
                rtScore: w.rtScore || "N/A",
                watchWith: w.watchWith || "",
                watched: !!w.watched,
                watchedAt: w.watchedAt || null,
                timestamp: w.timestamp || Date.now(),
                ...(w.notReleased === true ? releaseFields(true, w.releaseDate) : {}),
                tier: resolvedTierId
            };

            await addDoc(collection(db, "watches"), itemDoc);
        }

        hideProgress();
        showSuccess(`Successfully restored ${itemsCount} items!`);

    } catch (err) {
        console.error("Execute Restore Error:", err);
        hideProgress();
        showAlert("Error", "Restore failed: " + err.message);
    }
}

if (exportJsonBtn) {
    exportJsonBtn.addEventListener('click', exportJSON);
}

if (exportCsvBtn) {
    exportCsvBtn.addEventListener('click', exportCSV);
}

if (restoreBtn && restoreFileInput) {
    restoreBtn.addEventListener('click', () => {
        restoreFileInput.value = '';
        restoreFileInput.click();
    });
    restoreFileInput.addEventListener('change', handleFileImport);
}

const csvImport = mountCsvImport({ db, getUser: () => currentUser, defaultDestination: () => 'private' });
