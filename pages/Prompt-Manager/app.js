// Import the functions you need from the SDKs you need
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import {
    getAuth,
    GoogleAuthProvider,
    signInWithPopup,
    signOut,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import {
    initializeFirestore,
    collection,
    addDoc,
    onSnapshot,
    query,
    orderBy,
    serverTimestamp,
    doc,
    updateDoc,
    deleteDoc,
    writeBatch,
    getDocs
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";

// Safety shim for browser environments
if (typeof process === 'undefined') {
    var process = { env: {} };
}

// TODO: Replace this object with your exact config from the Firebase Console
const firebaseConfig = {
    apiKey: process.env.PUBLIC_PROMPT_FIREBASE_API_KEY || "AIzaSyAbvX0d2UKFxykkv_ZIMqKIauHIWGukK28",
    authDomain: process.env.PUBLIC_PROMPT_FIREBASE_AUTH_DOMAIN || "xanders-prompt-manager.firebaseapp.com",
    projectId: process.env.PUBLIC_PROMPT_FIREBASE_PROJECT_ID || "xanders-prompt-manager",
    storageBucket: process.env.PUBLIC_PROMPT_FIREBASE_STORAGE_BUCKET || "xanders-prompt-manager.firebasestorage.app",
    messagingSenderId: process.env.PUBLIC_PROMPT_FIREBASE_MESSAGING_SENDER_ID || "428925411386",
    appId: process.env.PUBLIC_PROMPT_FIREBASE_APP_ID || "1:428925411386:web:5308be7aa6aae62c515503"
};
// Initialize Firebase
let app, auth, db;
try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    // Use initializeFirestore with long polling to fix connection errors (404/400 on Write/channel)
    db = initializeFirestore(app, {
        experimentalForceLongPolling: true,
        useFetchStreams: false // Also helps in some browser environments
    });
    console.log("✅ Firebase initialized successfully with stable connection settings.");
} catch (error) {
    console.error("❌ Error initializing Firebase. Did you add your config?", error);
}

// DOM Elements
const authSection = document.getElementById('auth-section');
const appSection = document.getElementById('app-section');
const loginBtn = document.getElementById('login-btn');
const userPfp = document.getElementById('user-pfp');
const userName = document.getElementById('user-name');
const addPromptForm = document.getElementById('add-prompt-form');
const promptsFeed = document.getElementById('prompts-feed');
const addPromptModal = document.getElementById('add-prompt-modal');
const openModalBtn = document.getElementById('open-modal-btn');
const closeModalBtn = document.getElementById('close-modal-btn');
const modalTitle = document.getElementById('modal-title');
const submitPromptBtn = document.getElementById('submit-prompt-btn');
const modalDeleteBtn = document.getElementById('modal-delete-btn');
const modalCategorySelect = document.getElementById('modal-category-select');
const toggleNewCategoryBtn = document.getElementById('toggle-new-category-btn');
const manualCategoryInputs = document.getElementById('manual-category-inputs');
const categoryBgColor = document.getElementById('category-bg-color');
const categoryTextColor = document.getElementById('category-text-color');
const promptCategory = document.getElementById('prompt-category');
const categoryError = document.getElementById('category-error');
const categoryPreviewContainer = document.getElementById('category-preview-container');
const categoryPreviewTag = document.getElementById('category-preview-tag');
const dynamicBlocksContainer = document.getElementById('dynamic-blocks-container');
const addTextBlockBtn = document.getElementById('add-text-block-btn');
const addCodeBlockBtn = document.getElementById('add-code-block-btn');
const addNegativePromptBtn = document.getElementById('add-negative-prompt-btn');
const addRememberBlockBtn = document.getElementById('add-remember-block-btn');
const loginLoader = document.getElementById('login-loader-container');
const autoArchiveSelect = document.getElementById('auto-archive-select');
const autoArchiveDisplay = document.getElementById('auto-archive-display');
const autoArchiveCustomInputs = document.getElementById('auto-archive-custom-inputs');
const autoArchiveValueInput = document.getElementById('auto-archive-value');
const autoArchiveUnitSelect = document.getElementById('auto-archive-unit');

// Filter & Search DOM Elements
const searchInput = document.getElementById('search-prompts');
const categoryPills = document.getElementById('category-pills');
const clearSearchBtn = document.getElementById('clear-search-btn');
const importFile = document.getElementById('import-file');
const promptCountDisplay = document.getElementById('prompt-count-display');
const toastContainer = document.getElementById('toast-container');

// Mobile Menu Elements
const burgerMenuBtn = document.getElementById('burger-menu-btn');
const mobileMenu = document.getElementById('mobile-menu');
const closeMobileMenu = document.getElementById('close-mobile-menu');
const mobileExportBtn = document.getElementById('mobile-export-btn');
const mobileImportBtn = document.getElementById('mobile-import-btn');
const mobileLogoutBtn = document.getElementById('mobile-logout-btn');
const mobileCategoryColorsBtn = document.getElementById('mobile-category-colors-btn');

// --- Category Colors Modal Elements ---
const categoryColorsModal = document.getElementById('category-colors-modal');
const closeCategoryColorsModalBtn = document.getElementById('close-category-colors-modal');
const categoryColorSelect = document.getElementById('category-color-select');
const bulkCategoryBg = document.getElementById('bulk-category-bg');
const bulkCategoryText = document.getElementById('bulk-category-text');
const updateCategoryColorsBtn = document.getElementById('update-category-colors-btn');
const mobileReorderBtn = document.getElementById('mobile-reorder-btn');
const modeRadios = document.querySelectorAll('input[name="mode-select"]');
const sortSelect = document.getElementById('sort-prompts');

// Reorder Modal Elements
const reorderModal = document.getElementById('reorder-modal');
const reorderList = document.getElementById('reorder-list');
const closeReorderModalBtn = document.getElementById('close-reorder-modal-btn');
const cancelReorderBtn = document.getElementById('cancel-reorder-btn');
const saveReorderBtn = document.getElementById('save-reorder-btn');
const mobileCategorySelect = document.getElementById('mobile-category-select');
const mobileSearchBtn = document.getElementById('mobile-search-btn');
const searchWrapper = document.getElementById('search-wrapper');

let sortableInstance = null;

// Counter DOM Elements
const charCount = document.getElementById('char-count');
const tokenCount = document.getElementById('token-count');
const promptContentArea = document.getElementById('prompt-content');
const promptCodeArea = document.getElementById('prompt-code');
const promptCodeTitleInput = document.getElementById('prompt-code-title');
const promptCodeContainer = document.getElementById('prompt-code-container');
const removePrimaryCodeBtn = document.getElementById('remove-primary-code-btn');

// Metadata Modal Elements
const modalMetadata = document.getElementById('modal-metadata');
const createdAtText = document.getElementById('created-at-text');
const lastEditedText = document.getElementById('last-edited-text');
const lastUsedText = document.getElementById('last-used-text');

// Delete Modal DOM Elements
const deleteConfirmModal = document.getElementById('delete-confirm-modal');
const closeDeleteModalBtn = document.getElementById('close-delete-modal-btn');
const cancelDeleteBtn = document.getElementById('cancel-delete-btn');
const confirmDeleteBtn = document.getElementById('confirm-delete-btn');

// Import Modal Elements
const importStatusModal = document.getElementById('import-status-modal');
const importAddedText = document.getElementById('import-added-text')?.querySelector('span');
const importSkippedText = document.getElementById('import-skipped-text')?.querySelector('span');
const closeImportModalBtn = document.getElementById('close-import-modal-btn');
const importDoneBtn = document.getElementById('import-done-btn');

// Export Modal Elements
const exportOptionsModal = document.getElementById('export-options-modal');
const closeExportOptionsModalBtn = document.getElementById('close-export-modal-btn');
const cancelExportBtn = document.getElementById('cancel-export-btn');
const confirmExportBtn = document.getElementById('confirm-export-btn');
const exportFormatSelect = document.getElementById('export-format');
const exportScopeSelect = document.getElementById('export-scope');
const exportCategorySelect = document.getElementById('export-category');
const headerExportBtn = document.getElementById('header-export-btn');

// History Modal Elements
const historyModal = document.getElementById('input-history-modal');
const historyList = document.getElementById('history-list');
const closeHistoryModalBtn = document.getElementById('close-history-modal-btn');

// History Delete Modal Elements
const historyDeleteModal = document.getElementById('history-delete-confirm-modal');
const closeHistoryDeleteModalBtn = document.getElementById('close-history-delete-modal-btn');
const cancelHistoryDeleteBtn = document.getElementById('cancel-history-delete-btn');
const confirmHistoryDeleteBtn = document.getElementById('confirm-history-delete-btn');

// State for Editing/Deleting
let isEditing = false;
let currentPromptId = null;
let promptIdToDelete = null;
let historyIdToDelete = null;
let historyItemElementToDelete = null;

let allPromptsData = []; // Store the full list for local filtering
let knownCategories = {}; // Maps category name to {bg, text}
let currentMode = 'prompt';
const modeLabels = { prompt: 'Prompt', command: 'Command', link: 'Link', product: 'Product' };
const isLinkMode = mode => mode === 'link' || mode === 'product';
const priceInput = document.getElementById('product-price');
const productDetails = document.getElementById('product-details');
const productStatus = document.getElementById('product-status');
const productImage = document.getElementById('product-image');
const currencyInput = document.getElementById('product-currency');
const imagePreview = document.getElementById('product-preview');
const imageError = document.getElementById('image-error');
const titleInput = document.getElementById('prompt-title');
const productInputs = { title: titleInput, imageUrl: productImage, price: priceInput, currency: currencyInput };
const manuallyEdited = new Set();
const suggestedFields = new Set();
let lookupController;
let lookupTimer;
const productSorts = document.getElementById('product-sorts');
const reorderTarget = document.getElementById('reorder-target');
const categoryRanks = new Map();
let selectedCategory = 'all'; // Default filter category
let currentSort = 'custom'; // Default sort criteria
let pendingMoves = {}; // Track scheduled reorders: { id: { timeout, startTime, barContainer } }

const inlineCopyIconSVG = `<svg viewBox="0 0 24 24" class="inline-copy-icon"><path fill="currentColor" d="M16 1H4C2.9 1 2 1.9 2 3v14h2V3h12V1zm3 4H8C6.9 5 6 5.9 6 7v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>`;

function blockTitleMarkup(title, searchTerm, extraClass = '') {
    if (!title) return '';
    const classes = extraClass ? `extra-block-label ${extraClass}` : 'extra-block-label';
    return `<span class="${classes}">${highlightSearch(escapeHTML(title), searchTerm)}</span>`;
}

function collectAdditionalBlocks() {
    const additionalBlocks = [];
    dynamicBlocksContainer.querySelectorAll('.dynamic-block-item').forEach(block => {
        const entry = {
            type: block.dataset.type,
            content: block.querySelector('textarea').value
        };
        const title = block.querySelector('.block-title-input')?.value.trim() || '';
        if (title) entry.title = title;
        additionalBlocks.push(entry);
    });
    return additionalBlocks;
}

function fillBlockVariables(rawContent, container, collectedValues) {
    if (!rawContent) return '';
    const inputs = container ? container.querySelectorAll('.prompt-input') : [];
    let inputIdx = 0;
    return rawContent.replace(/_{3,}|{{(.*?)}}/g, (match, p1) => {
        const val = inputs[inputIdx++]?.textContent || '';
        const trimmedVal = val.trim();
        if (trimmedVal) {
            if (collectedValues) collectedValues.push(trimmedVal);
            return trimmedVal;
        }
        return resolveVariablePlaceholder(p1);
    });
}

const historyIconSVG = `
    <svg xmlns="http://www.w3.org/2000/svg" shape-rendering="geometricPrecision" text-rendering="geometricPrecision" image-rendering="optimizeQuality" fill-rule="evenodd" clip-rule="evenodd" viewBox="0 0 512 512.584" class="history-icon-svg">
        <path fill="currentColor" fill-rule="nonzero" d="M216.773 155.955c0-10.956 8.883-19.839 19.839-19.839 10.957 0 19.84 8.883 19.84 19.839v120.763l82.657 36.334c10.013 4.409 14.56 16.104 10.151 26.117-4.409 10.014-16.104 14.56-26.117 10.152l-93.509-41.105c-7.514-2.824-12.861-10.077-12.861-18.576V155.955zM9.217 153.551a21.428 21.428 0 01-.832-5.931l.161-73.416c0-11.838 9.597-21.435 21.435-21.435 11.837 0 21.434 9.597 21.434 21.435l-.062 27.86a254.75 254.75 0 0144.093-45.53c16.773-13.472 35.563-25.045 56.182-34.24C216.231-6.518 286.347-6.44 347.474 16.978c61.173 23.435 113.425 70.235 142.233 134.828 28.812 64.598 28.733 134.717 5.313 195.845-22.547 58.856-66.726 109.447-127.57 138.854l-.759.37-.495.24-.265.125a258.922 258.922 0 01-23.987 10.066c-46.959 16.986-97.357 19.764-144.937 8.557-46.364-10.918-90.11-35.071-125.474-72.238-26.203-27.538-45.267-59.347-57.102-93.082A255.833 255.833 0 011.056 232.619c.955-10.564 10.3-18.353 20.863-17.397 10.563.955 18.353 10.299 17.397 20.863-2.812 30.836 1.015 62.169 11.417 91.805 10.047 28.639 26.294 55.709 48.667 79.223 29.987 31.513 67.06 51.99 106.344 61.241 40.482 9.536 83.286 7.197 123.097-7.201 14.161-5.123 28.013-11.813 41.303-20.069a227.878 227.878 0 0036.794-28.486c.446-.422.904-.819 1.378-1.191 22.471-22.072 39.645-48.595 50.703-77.462 19.94-52.041 20.044-111.651-4.408-166.475-24.455-54.83-68.849-94.573-120.844-114.491-52.041-19.937-111.647-20.041-166.475 4.411-17.48 7.796-33.452 17.64-47.747 29.122a215.822 215.822 0 00-37.712 39.038l17.096-.966c11.837-.648 21.963 8.421 22.61 20.258.648 11.837-8.42 21.963-20.258 22.611l-69.723 3.942c-11.018.603-20.551-7.215-22.341-17.844z"/></svg>
`;

// Auth Provider
const provider = new GoogleAuthProvider();

// Login Logic
loginBtn.addEventListener('click', async () => {
    try {
        console.log("Attempting Google Login...");
        loginBtn.classList.add('hidden');
        loginLoader.classList.remove('hidden');
        await signInWithPopup(auth, provider);
        console.log("✅ Login successful");
    } catch (error) {
        console.error("❌ Login failed:", error.message);
        loginBtn.classList.remove('hidden');
        loginLoader.classList.add('hidden');
    }
});

function hideLoadingOverlay() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay && !overlay.classList.contains('hidden')) {
        console.log("[DEBUG] Hiding Loading Overlay");
        overlay.classList.add('hidden');
        document.body.classList.remove('loading');
        // Optional: remove from DOM after transition
        setTimeout(() => {
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        }, 1000);
    }
}

// Mobile Menu Toggle Logic
const toggleMobileMenu = (show) => {
    mobileMenu.classList.toggle('hidden', !show);
};

burgerMenuBtn.addEventListener('click', () => toggleMobileMenu(true));
closeMobileMenu.addEventListener('click', () => toggleMobileMenu(false));
mobileMenu.addEventListener('click', (e) => {
    if (e.target === mobileMenu) toggleMobileMenu(false);
});

mobileExportBtn.addEventListener('click', () => {
    toggleMobileMenu(false);
    openExportModal();
});
headerExportBtn?.addEventListener('click', openExportModal);
mobileImportBtn.addEventListener('click', () => {
    toggleMobileMenu(false);
    importFile.click();
});
mobileLogoutBtn.addEventListener('click', () => {
    toggleMobileMenu(false);
    signOut(auth);
});

mobileReorderBtn.addEventListener('click', () => {
    toggleMobileMenu(false);
    openReorderModal();
});

mobileCategoryColorsBtn.addEventListener('click', () => {
    toggleMobileMenu(false);
    openCategoryColorsModal();
});

// Mode Toggle logic
modeRadios.forEach(radio => {
    radio.addEventListener('change', () => {
        if (radio.checked) {
            currentMode = radio.value;
            handleModeChange();
        }
    });
});

function handleModeChange() {
    console.log(`🔄 Switched to ${currentMode} mode`);
    
    document.body.classList.toggle('command-mode-active', currentMode === 'command');
    document.body.classList.toggle('link-mode-active', isLinkMode(currentMode));
    openModalBtn.textContent = '+ New ' + modeLabels[currentMode];
    searchInput.placeholder = {
        prompt: 'Search titles and prompt text (Ctrl+K)...',
        command: 'Search titles, commands, and notes...',
        link: 'Search names and links...',
        product: 'Search products and links...'
    }[currentMode];

    productSorts.hidden = productSorts.disabled = currentMode !== 'product';
    if (productSorts.disabled && isProductSort(currentSort)) {
        currentSort = sortSelect.value = 'custom';
    }

    // Reset filters and search
    searchInput.value = '';
    selectedCategory = 'all';
    
    // Re-load categories and filter view
    loadModeSpecificCategories();
    applyFilters();
}

// Textarea auto-resize.
// A large paste used to set the field to its full scroll height (often tens of
// thousands of pixels) inside a fixed, blurred modal. Focusing the title then
// opened the iOS keyboard and WebKit tried to scroll that giant layer into
// view, which froze the PWA until it was force-quit. Cap the box and let the
// field scroll internally. Skip layout measurement once the text is obviously
// taller than the cap — reading scrollHeight on a huge value is itself enough
// to hang iOS Safari.
const textareaResizeState = new WeakMap();
let textareaResizeFrame = 0;
let textareaResizePending = new Set();

function textareaHeightCap(el) {
    const id = el && el.id;
    if (id === 'prompt-title' || id === 'prompt-category') return 120;
    const viewport = window.visualViewport?.height || window.innerHeight || 800;
    return Math.max(140, Math.min(320, Math.round(viewport * 0.42)));
}

function minTextareaHeight(el) {
    const rows = Number(el.getAttribute('rows')) || 2;
    return rows * 24 + 32;
}

function estimateContentHeight(el) {
    const value = el.value;
    const width = el.clientWidth || 280;
    // Slightly narrow so a paste that will overflow the cap never pays for a
    // full iOS text layout just to discover that.
    const wrapAt = Math.max(20, Math.floor((width - 28) / 8));
    let lines = 1;
    let column = 0;
    for (let i = 0; i < value.length; i++) {
        if (value.charCodeAt(i) === 10) {
            lines++;
            column = 0;
        } else if (++column >= wrapAt) {
            lines++;
            column = 0;
        }
    }
    return lines * 24 + 32;
}

function applyTextareaHeight(el) {
    // Skip while the field or the modal is display:none. Measuring then caches
    // a bogus height, and iOS will reuse it after the keyboard opens.
    if (!el || !el.isConnected || el.closest('.hidden')) return;
    const cap = textareaHeightCap(el);
    const length = el.value.length;
    const cached = textareaResizeState.get(el);
    if (cached && cached.length === length) {
        const needed = cached.tallerThanCap ? Infinity : cached.needed;
        const next = Math.min(needed, cap);
        const overflow = needed > cap + 2 ? 'auto' : 'hidden';
        if (el.style.height !== `${next}px`) el.style.height = `${next}px`;
        if (el.style.overflowY !== overflow) el.style.overflowY = overflow;
        return;
    }

    if (length > 0 && estimateContentHeight(el) > cap) {
        el.style.height = `${cap}px`;
        el.style.overflowY = 'auto';
        textareaResizeState.set(el, { length, tallerThanCap: true });
        return;
    }

    const minimum = minTextareaHeight(el);
    // Reset before reading scrollHeight. `auto` (not 0) so a focused field
    // does not collapse under the iOS caret while we measure.
    el.style.overflowY = 'hidden';
    el.style.height = 'auto';
    const needed = Math.max(el.scrollHeight, minimum);
    const next = Math.min(needed, cap);
    const overflow = needed > cap + 2 ? 'auto' : 'hidden';
    el.style.height = `${next}px`;
    el.style.overflowY = overflow;
    textareaResizeState.set(el, { length, tallerThanCap: false, needed });
}

function autoResizeTextarea(el) {
    if (!el) return;
    textareaResizePending.add(el);
    if (textareaResizeFrame) return;
    textareaResizeFrame = requestAnimationFrame(() => {
        textareaResizeFrame = 0;
        const batch = textareaResizePending;
        textareaResizePending = new Set();
        batch.forEach(applyTextareaHeight);
    });
}

function resizeOpenModalTextareas() {
    autoResizeTextarea(document.getElementById('prompt-title'));
    autoResizeTextarea(document.getElementById('prompt-category'));
    autoResizeTextarea(promptContentArea);
    autoResizeTextarea(promptCodeArea);
    dynamicBlocksContainer.querySelectorAll('textarea').forEach(autoResizeTextarea);
}

// iOS spellcheck / writing tools run over the whole paste when the field
// blurs (for example, when the title is focused) and can deadlock WebContent.
function relaxLargeTextField(el) {
    if (!el) return;
    el.spellcheck = false;
    el.autocapitalize = 'off';
    el.autocomplete = 'off';
    el.setAttribute('autocorrect', 'off');
    el.setAttribute('spellcheck', 'false');
    el.setAttribute('writingsuggestions', 'false');
}

relaxLargeTextField(promptContentArea);
relaxLargeTextField(promptCodeArea);

[
    document.getElementById('prompt-title'),
    document.getElementById('prompt-category'),
    promptContentArea,
    promptCodeArea
].forEach(el => {
    el.addEventListener('input', () => autoResizeTextarea(el));
});

let addModalViewportFrame = 0;
let lastModalViewportKey = '';

function syncAddModalViewport() {
    if (!addPromptModal || addPromptModal.classList.contains('hidden')) return;
    const content = addPromptModal.querySelector('.modal-content');
    const vv = window.visualViewport;
    if (!vv || !content) return;
    if (!window.matchMedia('(hover: none) and (pointer: coarse)').matches) return;
    const top = Math.round(vv.offsetTop);
    const height = Math.max(220, Math.round(vv.height));
    const key = `${top}x${height}`;
    if (key === lastModalViewportKey) return;
    lastModalViewportKey = key;
    addPromptModal.style.top = `${top}px`;
    addPromptModal.style.height = `${height}px`;
    content.style.maxHeight = `${height - 12}px`;
    resizeOpenModalTextareas();
}

function requestAddModalViewportSync() {
    if (addPromptModal.classList.contains('hidden') || addModalViewportFrame) return;
    addModalViewportFrame = requestAnimationFrame(() => {
        addModalViewportFrame = 0;
        syncAddModalViewport();
    });
}

function watchAddModalViewport() {
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    lastModalViewportKey = '';
    requestAddModalViewportSync();
}

function releaseAddModalViewport() {
    if (addModalViewportFrame) {
        cancelAnimationFrame(addModalViewportFrame);
        addModalViewportFrame = 0;
    }
    lastModalViewportKey = '';
    addPromptModal.style.top = '';
    addPromptModal.style.height = '';
    const content = addPromptModal.querySelector('.modal-content');
    if (content) content.style.maxHeight = '';
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
}

if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', requestAddModalViewportSync);
    window.visualViewport.addEventListener('scroll', requestAddModalViewportSync);
}

function productUrl(value) {
    try {
        const url = new URL(value);
        if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
    } catch { /* Incomplete URL */ }
    return '';
}

function formatProductPrice(data) {
    const currency = /^[a-z]{3}$/i.test(data.currency || '') ? data.currency : 'USD';
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(data.price);
}

function previewImage() {
    const src = productUrl(productImage.value);
    imageError.classList.add('hidden');
    imagePreview.classList.add('hidden');
    if (src) imagePreview.src = src;
    else imagePreview.removeAttribute('src');
}

imagePreview.onload = () => imagePreview.classList.remove('hidden');
imagePreview.onerror = () => imageError.classList.toggle('hidden', !productImage.value);

function fillProductDetails(data) {
    priceInput.value = data.price ?? '';
    currencyInput.value = data.currency || 'USD';
    productImage.value = productUrl(data.imageUrl);
    previewImage();
}

function cancelLookup() {
    clearTimeout(lookupTimer);
    lookupController?.abort();
    productStatus.textContent = '';
}

for (const field of Object.values(productInputs)) {
    field.addEventListener('input', () => {
        if (currentMode !== 'product') return;
        manuallyEdited.add(field);
        suggestedFields.delete(field);
        if (field === productImage) previewImage();
    });
}

async function lookupProduct(url) {
    lookupController = new AbortController();
    const { signal } = lookupController;
    productStatus.textContent = 'Looking up product details…';
    try {
        const token = await auth.currentUser.getIdToken();
        if (signal.aborted) return;
        const response = await fetch('/api/product-preview', {
            method: 'POST', signal,
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: JSON.stringify({ url })
        });
        if (!response.ok) throw Error('Lookup unavailable');
        const details = await response.json();
        if (signal.aborted) return;
        let filled = 0;
        for (const [key, field] of Object.entries(productInputs)) {
            if (manuallyEdited.has(field) || details[key] == null || details[key] === '') continue;
            if (key === 'currency' && (manuallyEdited.has(priceInput) || details.price == null)) continue;
            suggestedFields.add(field);
            field.value = details[key];
            if (key !== 'currency') filled++;
        }
        autoResizeTextarea(titleInput);
        previewImage();
        scheduleDraftSave();
        productStatus.textContent = filled ? 'Check the details below. You can edit any field.' :
            'No new details found. You can enter them manually.';
    } catch {
        if (!signal.aborted) productStatus.textContent = 'Couldn’t load product details. You can enter them manually.';
    }
}

promptContentArea.addEventListener('input', event => {
    if (currentMode !== 'product') return;
    cancelLookup();
    // Drop previous suggestions when the link changes, keeping user edits.
    for (const field of suggestedFields) {
        if (field === currencyInput && manuallyEdited.has(priceInput)) continue;
        field.value = field === currencyInput ? 'USD' : '';
    }
    suggestedFields.clear();
    previewImage();
    const url = productUrl(promptContentArea.value.trim());
    if (url) lookupTimer = setTimeout(() => lookupProduct(url), event.inputType === 'insertFromPaste' ? 0 : 650);
});

// Central function to adjust modal fields based on mode
function updateModalUI(mode, isEdit = false) {
    const isNew = !isEdit;
    cancelLookup();
    manuallyEdited.clear();
    suggestedFields.clear();
    productDetails.disabled = mode !== 'product';
    productDetails.classList.toggle('hidden', productDetails.disabled);
    const linkGroup = document.getElementById('main-content-group');
    if (mode === 'product') addPromptForm.prepend(linkGroup);
    else productDetails.before(linkGroup);
    
    if (mode === 'command') {
        modalTitle.textContent = isNew ? "Add New Command" : (isEditing ? "Edit Command" : "Duplicate Command");
        submitPromptBtn.textContent = isNew ? "Add Command" : (isEditing ? "Update Command" : "Add Command");
        document.getElementById('prompt-title').placeholder = "Command Title";
        document.getElementById('prompt-content').required = false;
        document.getElementById('prompt-content').placeholder = "Optional notes...";
        promptCodeContainer.classList.remove('hidden'); 
        document.getElementById('prompt-code').placeholder = "Main command...";
        document.getElementById('prompt-code').required = true;
    } else if (isLinkMode(mode)) {
        const label = modeLabels[mode];
        modalTitle.textContent = `${isNew ? 'Add New' : (isEditing ? 'Edit' : 'Duplicate')} ${label}`;
        submitPromptBtn.textContent = `${isEditing ? 'Update' : 'Add'} ${label}`;
        document.getElementById('prompt-title').placeholder = mode === 'product' ? 'Product name' : 'Link Display Name (e.g. My Website)';
        document.getElementById('prompt-content').required = true;
        promptContentArea.placeholder = mode === 'product' ? 'Paste a product link to fill in details…' : 'URL (https://...)';
        promptCodeContainer.classList.add('hidden');
        document.getElementById('prompt-code').placeholder = "Optional notes...";
        document.getElementById('prompt-code').required = false;
    } else {
        modalTitle.textContent = isNew ? "Add New Prompt" : (isEditing ? "Edit Prompt" : "Duplicate Prompt");
        submitPromptBtn.textContent = isNew ? "Add Prompt" : (isEditing ? "Update Prompt" : "Add Prompt");
        document.getElementById('prompt-title').placeholder = "Prompt Title";
        document.getElementById('prompt-content').required = true;
        document.getElementById('prompt-content').placeholder = "Main Prompt Content...";
        document.getElementById('prompt-code').placeholder = "Optional Code Snippets...";
        document.getElementById('prompt-code').required = false;
    }
}

// Modal Logic
openModalBtn.addEventListener('click', () => {
    isEditing = false;
    currentPromptId = null;
    submitPromptBtn.disabled = false;
    
    addPromptForm.reset();
    categoryError.classList.add('hidden');
    dynamicBlocksContainer.replaceChildren();
    modalDeleteBtn.classList.add('hidden');
    modalMetadata.classList.add('hidden');
    manualCategoryInputs.classList.add('hidden');
    promptCodeContainer.classList.add('hidden');
    updateModalUI(currentMode, false);

    addPromptModal.classList.remove('hidden');
    watchAddModalViewport();
    
    // Reset Auto-Archive
    if (autoArchiveSelect) autoArchiveSelect.value = 'none';
    if (autoArchiveCustomInputs) autoArchiveCustomInputs.classList.add('hidden');
    if (autoArchiveValueInput) autoArchiveValueInput.value = 1;
    if (autoArchiveUnitSelect) autoArchiveUnitSelect.value = 'days';
    if (autoArchiveDisplay) {
        autoArchiveDisplay.classList.add('hidden');
        autoArchiveDisplay.textContent = '';
    }
    
    // Draft restoration check
    if (currentMode === 'product') fillProductDetails({});
    checkAndRestoreDraft();
    updateCategoryTagPreview();

    setTimeout(() => {
        const titleEl = document.getElementById('prompt-title');
        (currentMode === 'product' && !promptContentArea.value ? promptContentArea : titleEl).focus();
        autoResizeTextarea(titleEl);
        autoResizeTextarea(document.getElementById('prompt-category'));
        autoResizeTextarea(document.getElementById('prompt-content'));
        autoResizeTextarea(document.getElementById('prompt-code'));
    }, 100);
});

// Dynamic Blocks Modal Logic
const addDynamicBlock = (type, content = '', title = '') => {
    const blockId = Date.now() + Math.random().toString(36).substr(2, 9);
    const blockDiv = document.createElement('div');
    blockDiv.className = 'dynamic-block-item';
    blockDiv.dataset.type = type;
 
    let blockLabel = '';
    let placeholder = '';
    if (type === 'code') {
        blockLabel = 'Additional Code Snippet';
        placeholder = 'Enter code...';
    } else if (type === 'remember') {
        blockLabel = 'Things to Remember (Internal Note)';
        placeholder = 'Enter notes...';
    } else if (title === 'Negative Prompt') {
        blockLabel = 'Negative Prompt';
        placeholder = 'What to avoid...';
    } else {
        blockLabel = 'Additional Text Block';
        placeholder = 'Enter text...';
    }

    const titleField = (type === 'text' || type === 'code')
        ? `<input type="text" class="block-title-input" placeholder="Optional title (not copied)" value="${escapeHTML(title)}" autocomplete="off">`
        : '';

    blockDiv.innerHTML = `
        <div class="dynamic-block-header">
            <label>${blockLabel}</label>
            <button type="button" class="remove-block-btn" data-id="${blockId}">Remove</button>
        </div>
        ${titleField}
        <textarea class="dynamic-content ${type === 'code' ? 'code-textarea' : ''}" placeholder="${placeholder}" rows="${type === 'code' ? 3 : 2}" spellcheck="false" autocorrect="off" autocapitalize="off" autocomplete="off" writingsuggestions="false">${escapeHTML(content)}</textarea>
    `;

    dynamicBlocksContainer.appendChild(blockDiv);
    
    const textarea = blockDiv.querySelector('textarea');
    relaxLargeTextField(textarea);
    textarea.addEventListener('input', () => autoResizeTextarea(textarea));
    autoResizeTextarea(textarea);

    blockDiv.querySelector('.remove-block-btn').addEventListener('click', () => {
        blockDiv.remove();
        if (!isEditing) saveDraft();
        updateCounters();
    });
};

removePrimaryCodeBtn.addEventListener('click', () => {
    promptCodeContainer.classList.add('hidden');
    promptCodeArea.value = '';
    if (promptCodeTitleInput) promptCodeTitleInput.value = '';
    if (!isEditing) saveDraft();
    updateCounters();
});

addTextBlockBtn.addEventListener('click', () => addDynamicBlock('text'));
addCodeBlockBtn.addEventListener('click', () => {
    if (promptCodeContainer.classList.contains('hidden')) {
        promptCodeContainer.classList.remove('hidden');
        promptCodeArea.focus();
        autoResizeTextarea(promptCodeArea);
    } else {
        addDynamicBlock('code');
    }
});
addRememberBlockBtn.addEventListener('click', () => addDynamicBlock('remember'));
addNegativePromptBtn.addEventListener('click', () => {
    addDynamicBlock('text', '', 'Negative Prompt');
    const blocks = dynamicBlocksContainer.querySelectorAll('.dynamic-block-item');
    const textarea = blocks[blocks.length - 1]?.querySelector('textarea');
    if (textarea) textarea.focus();
    if (!isEditing) saveDraft();
});

function closeAddPromptModal() {
    cancelLookup();
    flushDraftSave();
    addPromptModal.classList.add('hidden');
    releaseAddModalViewport();
}

closeModalBtn.addEventListener('click', () => {
    // Keep the draft. It is only cleared after a successful save.
    closeAddPromptModal();
});


// Delete Modal Control
const closeDeleteModal = () => {
    deleteConfirmModal.classList.add('hidden');
    promptIdToDelete = null;
};

closeDeleteModalBtn.addEventListener('click', closeDeleteModal);
cancelDeleteBtn.addEventListener('click', closeDeleteModal);
deleteConfirmModal.addEventListener('click', (e) => {
    if (e.target === deleteConfirmModal) closeDeleteModal();
});

confirmDeleteBtn.addEventListener('click', async () => {
    if (!promptIdToDelete) return;
    try {
        await deleteDoc(doc(db, "prompts", promptIdToDelete));
        console.log("✅ Prompt deleted successfully");
        closeDeleteModal();
    } catch (error) {
        console.error("❌ Error deleting prompt:", error);
    }
});

// Import Modal Control
const closeImportModal = () => {
    importStatusModal.classList.add('hidden');
};

closeImportModalBtn.addEventListener('click', closeImportModal);
importDoneBtn.addEventListener('click', closeImportModal);
importStatusModal.addEventListener('click', (e) => {
    if (e.target === importStatusModal) closeImportModal();
});

// Reorder Modal Logic
function populateReorderList() {
    reorderList.replaceChildren();
    const entries = reorderTarget.value === 'categories'
        ? Object.keys(knownCategories).sort(compareCategories).map(name => [name, name])
        : sortData(promptsInMode(), 'custom').map(item => [item.id, item.data.title]);
    for (const [id, title] of entries) {
        const li = document.createElement('li');
        li.className = 'reorder-item';
        li.dataset.id = id;
        li.innerHTML = `
            <span class="reorder-item-title">${escapeHTML(title)}</span>
            <span class="drag-handle">☰</span>
        `;
        reorderList.appendChild(li);
    }
}

reorderTarget.addEventListener('change', populateReorderList);

const openReorderModal = () => {
    reorderTarget.classList.toggle('hidden', currentMode !== 'product');
    reorderTarget.value = 'products';
    populateReorderList();

    // Initialize Sortable
    if (!sortableInstance) {
        sortableInstance = new Sortable(reorderList, {
            animation: 150,
            handle: '.reorder-item', // Dragging anywhere on the item
            ghostClass: 'sortable-ghost',
            chosenClass: 'sortable-chosen',
            dragClass: 'sortable-drag',
            forceFallback: true // Better touch support
        });
    }

    reorderModal.classList.remove('hidden');
};

const closeReorderModal = () => {
    reorderModal.classList.add('hidden');
};

closeReorderModalBtn.addEventListener('click', closeReorderModal);
cancelReorderBtn.addEventListener('click', closeReorderModal);
reorderModal.addEventListener('click', (e) => {
    if (e.target === reorderModal) closeReorderModal();
});

saveReorderBtn.addEventListener('click', async () => {
    const items = reorderList.querySelectorAll('.reorder-item');
    const batch = writeBatch(db);
    
    const categories = reorderTarget.value === 'categories';
    if (categories) {
        const ranks = new Map(Array.from(items, (li, index) => [li.dataset.id, index]));
        for (const { id, data } of promptsInMode()) {
            const categoryOrder = ranks.get(data.category);
            if (categoryOrder !== undefined && categoryOrder !== data.categoryOrder) {
                batch.update(doc(db, 'prompts', id), { categoryOrder });
            }
        }
    } else {
        items.forEach((li, index) => {
            batch.update(doc(db, 'prompts', li.dataset.id), { sortOrder: index });
        });
    }

    try {
        saveReorderBtn.disabled = true;
        saveReorderBtn.textContent = 'Saving...';
        await batch.commit();
        currentSort = sortSelect.value = categories ? 'category-custom' : 'custom';
        applyFilters();
        console.log("✅ Custom order saved successfully");
        closeReorderModal();
    } catch (err) {
        console.error("❌ Failed to save custom order:", err);
        alert("Failed to save order. Please try again.");
    } finally {
        saveReorderBtn.disabled = false;
        saveReorderBtn.textContent = 'Save Order';
    }
});

// Search & Filter Events
searchInput.addEventListener('input', () => {
    clearSearchBtn.classList.toggle('hidden', !searchInput.value);
    if (!searchInput.value.trim()) {
        applyFilters();
        return;
    }
    startPromptSearch({ immediate: false });
});

clearSearchBtn.addEventListener('click', () => {
    searchInput.value = '';
    applyFilters();
    clearSearchBtn.classList.add('hidden');
    searchInput.focus();
});

// Category filter event listener removed (now handled by button clicks)

// Sort Dropdown Event
sortSelect.addEventListener('change', () => {
    currentSort = sortSelect.value;
    console.log(`🔢 Sort changed to: ${currentSort}`);
    applyFilters();
});

// Mobile Mobile Search Toggle
mobileSearchBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const group = mobileSearchBtn.closest('.search-group');
    group.classList.add('active');
    searchInput.focus();
});

// Close mobile search when clicking outside
document.addEventListener('click', (e) => {
    const isSearchGroup = e.target.closest('.search-group');
    if (!isSearchGroup && window.innerWidth <= 600) {
        document.querySelector('.search-group')?.classList.remove('active');
    }
});

// Mobile Category Dropdown Event
mobileCategorySelect.addEventListener('change', () => {
    selectedCategory = mobileCategorySelect.value;
    updateActivePill();
    applyFilters();
});

// Function to update the category tag preview in the modal
function updateCategoryTagPreview() {
    if (!categoryPreviewContainer || !categoryPreviewTag) return;

    let categoryName = "";
    let bg = "#0a0514";
    let text = "#ffffff";

    // Check if manual category inputs are visible
    const isManualVisible = !manualCategoryInputs.classList.contains('hidden');

    if (isManualVisible) {
        categoryName = promptCategory.value.trim();
        bg = categoryBgColor.value;
        text = categoryTextColor.value;
    } else {
        const selected = modalCategorySelect.value;
        if (selected) {
            categoryName = selected;
            if (knownCategories[selected]) {
                bg = knownCategories[selected].bg || "#0a0514";
                text = knownCategories[selected].text || "#ffffff";
            }
        }
    }

    if (categoryName) {
        categoryPreviewTag.textContent = categoryName;
        categoryPreviewTag.style.background = bg;
        categoryPreviewTag.style.color = text;
        categoryPreviewTag.style.borderColor = `${bg}55`;
        categoryPreviewContainer.classList.remove('hidden');
    } else {
        categoryPreviewContainer.classList.add('hidden');
    }
}

// Category Modal Selection Interactivity
modalCategorySelect.addEventListener('change', () => {
    const selected = modalCategorySelect.value;
    if (selected && knownCategories[selected]) {
        // Sync the hidden inputs with known values
        promptCategory.value = selected;
        categoryBgColor.value = knownCategories[selected].bg;
        categoryTextColor.value = knownCategories[selected].text;
        
        // Hide manual inputs if user just selected an existing one
        manualCategoryInputs.classList.add('hidden');
    } else {
        // Option to clear if "No Category" selected
        promptCategory.value = "";
    }
    updateCategoryTagPreview();
});

toggleNewCategoryBtn.addEventListener('click', () => {
    manualCategoryInputs.classList.toggle('hidden');
    if (!manualCategoryInputs.classList.contains('hidden')) {
        promptCategory.focus();
        autoResizeTextarea(promptCategory);
    } else {
        // If hidden, clear errors and restore button
        categoryError.classList.add('hidden');
        submitPromptBtn.disabled = false;
    }
    updateCategoryTagPreview();
});

// Category Duplicate Validation
promptCategory.addEventListener('input', () => {
    const val = promptCategory.value.trim();
    if (val && Object.keys(knownCategories).includes(val)) {
        categoryError.classList.remove('hidden');
        submitPromptBtn.disabled = true;
    } else {
        categoryError.classList.add('hidden');
        submitPromptBtn.disabled = false;
    }
    updateCategoryTagPreview();
});

categoryBgColor.addEventListener('input', updateCategoryTagPreview);
categoryBgColor.addEventListener('change', updateCategoryTagPreview);
categoryTextColor.addEventListener('input', updateCategoryTagPreview);
categoryTextColor.addEventListener('change', updateCategoryTagPreview);

// Real-time Counters
const updateCounters = () => {
    const totalChars = promptContentArea.value.length + (promptCodeArea.value?.length || 0);
    const estTokens = Math.ceil(totalChars / 4);
    charCount.textContent = `${totalChars} chars`;
    tokenCount.textContent = `${estTokens} tokens`;
};

promptContentArea.addEventListener('input', updateCounters);
promptCodeArea.addEventListener('input', updateCounters);

// Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
    // Cmd+K or Ctrl+K to search
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        searchInput.focus();
    }
    
    // Esc to close modals
    if (e.key === 'Escape') {
        if (!addPromptModal.classList.contains('hidden')) closeAddPromptModal();
        deleteConfirmModal.classList.add('hidden');
    }
    
    // Cmd+Enter or Ctrl+Enter to save in modal
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !addPromptModal.classList.contains('hidden')) {
        e.preventDefault();
        addPromptForm.requestSubmit();
    }
});

// --- Export & Import Logic ---

function openExportModal() {
    // Populate category dropdown
    exportCategorySelect.innerHTML = '<option value="all">All Categories</option>';
    
    // Get unique categories across all prompts
    const categories = [...new Set(allPromptsData.map(item => item.data.category).filter(cat => cat))];
    categories.sort().forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        exportCategorySelect.appendChild(opt);
    });

    // Set default scope label
    const label = modeLabels[currentMode] + 's';
    exportScopeSelect.options[0].textContent = `Current View (${label})`;

    exportOptionsModal.classList.remove('hidden');
}

function closeExportModal() {
    exportOptionsModal.classList.add('hidden');
}

closeExportOptionsModalBtn.addEventListener('click', closeExportModal);
cancelExportBtn.addEventListener('click', closeExportModal);
exportOptionsModal.addEventListener('click', (e) => {
    if (e.target === exportOptionsModal) closeExportModal();
});

confirmExportBtn.addEventListener('click', () => {
    const format = exportFormatSelect.value;
    const scope = exportScopeSelect.value;
    const category = exportCategorySelect.value;
    
    handleExport(format, scope, category);
    closeExportModal();
});

function handleExport(format = 'json', scope = 'all', categoryFilter = 'all') {
    if (allPromptsData.length === 0) {
        alert("No prompts to export!");
        return;
    }

    // Filter data
    let filteredData = allPromptsData;
    
    if (scope === 'current') {
        filteredData = filteredData.filter(item => (item.data.mode || 'prompt') === currentMode);
    }
    
    if (categoryFilter !== 'all') {
        filteredData = filteredData.filter(item => item.data.category === categoryFilter);
    }

    if (filteredData.length === 0) {
        alert("No data found matching your export criteria.");
        return;
    }

    // Prepare data
    const exportData = filteredData.map(item => ({
        mode: item.data.mode || 'prompt',
        ...(item.data.mode === 'product' && {
            price: item.data.price ?? null,
            currency: item.data.currency || 'USD',
            imageUrl: item.data.imageUrl || '',
            categoryOrder: item.data.categoryOrder ?? null
        }),
        title: item.data.title,
        category: item.data.category || '',
        content: item.data.content,
        codeSnippet: item.data.codeSnippet || '',
        codeSnippetTitle: item.data.codeSnippetTitle || '',
        isPinned: item.data.isPinned || false,
        additionalBlocks: item.data.additionalBlocks || []
    }));

    let blob;
    let filename = `prompts_export_${new Date().toISOString().slice(0, 10)}`;

    if (format === 'csv') {
        const csvContent = convertToCSV(exportData);
        blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        filename += '.csv';
    } else {
        blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
        filename += '.json';
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    showToast(`Successfully exported ${filteredData.length} items to ${format.toUpperCase()}`);
};

function convertToCSV(data) {
    if (data.length === 0) return '';

    // Define headers
    const headers = ['Mode', 'Title', 'Category', 'Main Content', 'Code Snippet', 'Code Title', 'Pinned', 'Additional Blocks', 'Price', 'Currency', 'Image URL'];
    
    const rows = data.map(item => {
        const blocksStr = item.additionalBlocks.map(b => {
            const label = b.title ? `(${b.title}) ` : '';
            return `[${b.type}] ${label}${b.content}`;
        }).join(' | ');
        
        return [
            item.mode,
            item.title,
            item.category,
            item.content,
            item.codeSnippet,
            item.codeSnippetTitle || '',
            item.isPinned ? 'Yes' : 'No',
            blocksStr,
            item.price ?? '',
            item.currency || '',
            item.imageUrl || ''
        ].map(val => {
            // Escape double quotes and wrap in quotes if contains comma/newline
            let s = String(val).replace(/"/g, '""');
            if (s.includes(',') || s.includes('\n') || s.includes('"')) {
                s = `"${s}"`;
            }
            return s;
        });
    });

    return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
}


importFile.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
        try {
            const importedList = JSON.parse(event.target.result);
            if (!Array.isArray(importedList)) throw new Error("Invalid format");

            let importedCount = 0;
            let skippedCount = 0;

            for (const prompt of importedList) {
                // Check for exact duplicate
                const isDuplicate = allPromptsData.some(existing => 
                    (existing.data.mode || 'prompt') === (prompt.mode || 'prompt') &&
                    existing.data.title === prompt.title &&
                    (existing.data.category || '') === (prompt.category || '') &&
                    existing.data.content === prompt.content &&
                    (existing.data.codeSnippet || '') === (prompt.codeSnippet || '')
                );

                if (!isDuplicate) {
                    await addDoc(collection(db, "prompts"), {
                        ...prompt,
                        userId: auth.currentUser.uid,
                        createdAt: serverTimestamp()
                    });
                    importedCount++;
                } else {
                    skippedCount++;
                }
            }

            // Show Modern Import Modal
            importAddedText.textContent = importedCount;
            importSkippedText.textContent = skippedCount;
            importStatusModal.classList.remove('hidden');

            importFile.value = ''; // Reset input
        } catch (err) {
            console.error("❌ Import failed:", err);
            alert("Failed to import. Please ensure the file is a valid JSON backup.");
        }
    };
    reader.readAsText(file);
});

// Auth State Observer
onAuthStateChanged(auth, (user) => {
    if (user) {
        console.log(`👤 User logged in: ${user.displayName}`);
        authSection.classList.add('hidden');
        appSection.classList.remove('hidden');
        loginBtn.classList.remove('hidden');
        loginLoader.classList.add('hidden');

        userName.textContent = user.displayName;
        userPfp.src = user.photoURL;

        // Load prompts once user is verified
        loadPrompts();
    } else {
        console.log("👤 User is signed out.");
        authSection.classList.remove('hidden');
        appSection.classList.add('hidden');
        loginBtn.classList.remove('hidden');
        loginLoader.classList.add('hidden');
        hideLoadingOverlay();
    }
});

// Add Prompt Logic
addPromptForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    cancelLookup();
    console.log("Adding/Updating prompt in database...");

    const title = document.getElementById('prompt-title').value;
    const category = document.getElementById('prompt-category').value;
    const categoryBgColor = document.getElementById('category-bg-color').value;
    const categoryTextColor = document.getElementById('category-text-color').value;
    const content = currentMode === 'product' ? promptContentArea.value.trim() : promptContentArea.value;
    if (currentMode === 'product' && !productUrl(content)) {
        productStatus.textContent = 'Enter a product URL starting with https:// or http://.';
        promptContentArea.focus();
        return;
    }
    const productFields = currentMode === 'product' ? {
        price: priceInput.value === '' ? null : priceInput.valueAsNumber,
        currency: currencyInput.value.toUpperCase(),
        imageUrl: productUrl(productImage.value),
        categoryOrder: categoryRanks.get(category) ?? null
    } : {};
    const code = document.getElementById('prompt-code').value;
    const codeTitle = promptCodeTitleInput ? promptCodeTitleInput.value.trim() : '';
    const additionalBlocks = collectAdditionalBlocks();

    // Auto-Archive Logic
    const autoArchiveDuration = autoArchiveSelect ? autoArchiveSelect.value : 'none';
    let autoArchiveAt = null;
    let autoArchiveValue = null;
    let autoArchiveUnit = null;
    
    if (autoArchiveDuration === 'custom') {
        autoArchiveValue = parseInt(autoArchiveValueInput.value) || 1;
        autoArchiveUnit = autoArchiveUnitSelect.value;
        const now = new Date();
        if (autoArchiveUnit === 'days') now.setDate(now.getDate() + autoArchiveValue);
        else if (autoArchiveUnit === 'weeks') now.setDate(now.getDate() + autoArchiveValue * 7);
        else if (autoArchiveUnit === 'months') now.setMonth(now.getMonth() + autoArchiveValue);
        else if (autoArchiveUnit === 'years') now.setFullYear(now.getFullYear() + autoArchiveValue);
        autoArchiveAt = now;
    }

    try {
        if (isEditing && currentPromptId) {
            // Update Existing Doc
            const updatePayload = {
                title: title,
                category: category,
                categoryBgColor: categoryBgColor,
                categoryTextColor: categoryTextColor,
                content: content,
                codeSnippet: code,
                codeSnippetTitle: codeTitle,
                additionalBlocks: additionalBlocks,
                mode: currentMode,
                ...productFields,
                lastEdited: serverTimestamp()
            };
            
            // Only update autoArchive if user interacted with dropdown
            if (autoArchiveDuration !== 'none' || !autoArchiveDisplay.classList.contains('hidden')) {
                 updatePayload.autoArchiveDuration = autoArchiveDuration;
                 updatePayload.autoArchiveValue = autoArchiveValue;
                 updatePayload.autoArchiveUnit = autoArchiveUnit;
                 updatePayload.autoArchiveAt = autoArchiveAt;
            }

            await updateDoc(doc(db, "prompts", currentPromptId), updatePayload);
            console.log("✅ Prompt updated successfully!");
        } else {
            // Add New Doc
            await addDoc(collection(db, "prompts"), {
                title: title,
                category: category,
                categoryBgColor: categoryBgColor,
                categoryTextColor: categoryTextColor,
                content: content,
                codeSnippet: code,
                codeSnippetTitle: codeTitle,
                additionalBlocks: additionalBlocks,
                mode: currentMode,
                ...productFields,
                userId: auth.currentUser.uid,
                createdAt: serverTimestamp(),
                isArchived: false,
                autoArchiveDuration: autoArchiveDuration,
                autoArchiveValue: autoArchiveValue,
                autoArchiveUnit: autoArchiveUnit,
                autoArchiveAt: autoArchiveAt
            });
            console.log("✅ Prompt added successfully!");
        }
        addPromptForm.reset(); // Clear the form
        addPromptModal.classList.add('hidden'); // Close the modal
        releaseAddModalViewport();
        clearDraft(); // Clear draft on successful save. Cancels any pending write.
    } catch (error) {
        console.error("❌ Error adding/updating document: ", error);

        // Detailed debug warning for Production mode rules
        if (error.message.includes("Missing or insufficient permissions")) {
            console.warn("🔧 FIRESTORE RULES ERROR: Since you are in Production mode, you need to update your Firestore rules to allow read/write. Go to Firebase Console > Firestore > Rules and set them to allow read, write: if request.auth != null;");
        }
    }
});

// Load and Display Prompts Real-time
function loadPrompts() {
    if (!auth.currentUser) return;

    console.log("Fetching prompts from Firestore...");

    // Simplified query: Firestore requires a composite index for dual ordering. 
    // We'll sort by createdAt here and handle 'Pin' sorting in JS to avoid index errors.
    const q = query(collection(db, "prompts"), orderBy("createdAt", "desc"));

    onSnapshot(q, (snapshot) => {
        allPromptsData = [];
        knownCategories = {}; // Reset known categories to allow cleanup of unused tags
        const categories = new Set();

        snapshot.forEach((doc) => {
            const data = doc.data();
            if (data.userId === auth.currentUser.uid) {
                allPromptsData.push({
                    id: doc.id,
                    data: data
                });
            }
        });

        loadModeSpecificCategories();
        applyFilters();
        console.log("✅ Data sync complete.");
        setTimeout(hideLoadingOverlay, 500);
    }, (error) => {
        console.error("❌ Error fetching prompts: ", error);
        hideLoadingOverlay();
    });
}

function compareCategories(a, b) {
    const rankA = categoryRanks.get(a) ?? Infinity;
    const rankB = categoryRanks.get(b) ?? Infinity;
    return rankA === rankB ? a.localeCompare(b) : rankA - rankB;
}

function loadModeSpecificCategories() {
    categoryRanks.clear();
    knownCategories = {};
    const categoriesSet = new Set();
    
    allPromptsData.forEach(item => {
        const itemMode = item.data.mode || 'prompt';
        if (itemMode === currentMode && item.data.category) {
            categoriesSet.add(item.data.category);
            if (currentMode === 'product' && Number.isInteger(item.data.categoryOrder)) {
                categoryRanks.set(item.data.category, item.data.categoryOrder);
            }
            knownCategories[item.data.category] = {
                bg: item.data.categoryBgColor || item.data.categoryColor || '#0a0514',
                text: item.data.categoryTextColor || '#ffffff'
            };
        }
    });
    
    if (selectedCategory !== 'all' && !categoriesSet.has(selectedCategory)) {
        selectedCategory = 'all';
    }
    updateCategoryFilter(categoriesSet);
    updateModalCategoryDropdown();
}

// Update the category filter buttons with unique categories
function updateCategoryFilter(categories) {
    categoryPills.innerHTML = '';

    // Create "All" button
    const allBtn = document.createElement('button');
    allBtn.className = `category-pill ${selectedCategory === 'all' ? 'active' : ''}`;
    allBtn.textContent = 'All Categories';
    allBtn.onclick = () => {
        selectedCategory = 'all';
        updateActivePill();
        applyFilters();
    };
    categoryPills.appendChild(allBtn);

    const sortedCategories = Array.from(categories).sort(compareCategories);
    sortedCategories.forEach(cat => {
        const btn = document.createElement('button');
        btn.className = `category-pill ${selectedCategory === cat ? 'active' : ''}`;
        btn.textContent = cat;
        
        // Apply category colors from knownCategories
        const colors = knownCategories[cat];
        if (colors) {
            btn.style.setProperty('--pill-bg', colors.bg);
            btn.style.setProperty('--pill-text', colors.text);
        }

        btn.onclick = () => {
            selectedCategory = cat;
            updateActivePill();
            applyFilters();
        };
        categoryPills.appendChild(btn);
    });

    // Populate Mobile Select
    mobileCategorySelect.innerHTML = '<option value="all">All Categories</option>';
    sortedCategories.forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        if (selectedCategory === cat) opt.selected = true;
        mobileCategorySelect.appendChild(opt);
    });
}

function updateActivePill() {
    // Sync Mobile Select value
    if (mobileCategorySelect) {
        mobileCategorySelect.value = selectedCategory;
    }

    const pills = categoryPills.querySelectorAll('.category-pill');
    pills.forEach(pill => {
        const pillText = pill.textContent;
        const normalizedPillText = pillText === 'All Categories' ? 'all' : pillText;
        
        if (normalizedPillText === selectedCategory) {
            pill.classList.add('active');
        } else {
            pill.classList.remove('active');
        }
    });
}

// Update the category select within the Add/Edit Modal
function updateModalCategoryDropdown() {
    const currentVal = modalCategorySelect.value;
    modalCategorySelect.innerHTML = '<option value="">No Category</option>';

    const sortedNames = Object.keys(knownCategories).sort(compareCategories);
    sortedNames.forEach(name => {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name;
        modalCategorySelect.appendChild(option);
    });

    if (knownCategories[currentVal]) {
        modalCategorySelect.value = currentVal;
    }
}

function modeNoun(plural = true) {
    return modeLabels[currentMode].toLowerCase() + (plural ? 's' : '');
}

function promptsInMode() {
    return allPromptsData.filter(item => (item.data.mode || 'prompt') === currentMode);
}

function promptsInView() {
    return promptsInMode().filter(item => selectedCategory === 'all' || item.data.category === selectedCategory);
}

function updatePromptCount(shown, total, searching) {
    if (!promptCountDisplay) return;
    const label = modeNoun(true);
    if (searching) {
        const where = selectedCategory !== 'all' ? ` in "${selectedCategory}"` : '';
        promptCountDisplay.textContent = `Found ${shown} of ${total} ${label}${where}`;
        return;
    }
    if (selectedCategory !== 'all') {
        promptCountDisplay.textContent = `Showing ${shown} of ${total} ${label} in "${selectedCategory}"`;
        return;
    }
    promptCountDisplay.textContent = `Total ${label.charAt(0).toUpperCase() + label.slice(1)}: ${total}`;
}

function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseSearchQuery(raw) {
    const trimmed = String(raw || '').trim().toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
    if (!trimmed) return [];
    const terms = [];
    const re = /"([^"]+)"|(\S+)/g;
    let match;
    while ((match = re.exec(trimmed))) {
        const term = (match[1] || match[2] || '').trim();
        if (term) terms.push(term);
    }
    // A pasted sentence is an excerpt, not a bag of unrelated words.
    if (terms.length > 8) return [trimmed.replace(/\s+/g, ' ')];
    return terms;
}

function findTerm(haystack, term) {
    if (!haystack || !term) return null;
    const direct = haystack.indexOf(term);
    if (direct >= 0) return { index: direct, length: term.length };
    if (!/\s/.test(term)) return null;
    const pattern = term.trim().split(/\s+/).map(escapeRegExp).join('\\s+');
    const found = new RegExp(pattern).exec(haystack);
    if (!found) return null;
    return { index: found.index, length: found[0].length };
}

function collectSearchFields(data) {
    const fields = [];
    if (data.content) {
        const label = data.mode === 'command' ? 'Notes' : (isLinkMode(data.mode) ? 'Link' : 'Prompt');
        fields.push({ label, text: String(data.content) });
    }
    if (data.codeSnippetTitle) fields.push({ label: 'Code title', text: String(data.codeSnippetTitle) });
    if (data.codeSnippet) fields.push({ label: data.mode === 'command' ? 'Command' : 'Code', text: String(data.codeSnippet) });
    const blocks = Array.isArray(data.additionalBlocks) ? data.additionalBlocks : [];
    blocks.forEach(block => {
        if (!block) return;
        const label = block.title || (block.type === 'remember' ? 'Notes' : block.type === 'code' ? 'Code' : 'Text');
        if (block.content) fields.push({ label, text: String(block.content) });
        else if (block.title) fields.push({ label: 'Block title', text: String(block.title) });
    });
    if (data.category) fields.push({ label: 'Category', text: String(data.category) });
    return fields;
}

function searchIndexStamp(data) {
    const blocks = Array.isArray(data.additionalBlocks) ? data.additionalBlocks : [];
    const content = String(data.content || '');
    const code = String(data.codeSnippet || '');
    let blockSize = 0;
    blocks.forEach(block => {
        blockSize += String(block?.title || '').length + String(block?.content || '').length;
    });
    return [
        data.title || '',
        data.category || '',
        data.codeSnippetTitle || '',
        content.length,
        content.slice(0, 32),
        content.slice(-32),
        code.length,
        blocks.length,
        blockSize
    ].join('\0');
}

function ensureSearchIndex(item) {
    const data = item.data || {};
    const stamp = searchIndexStamp(data);
    if (item._searchIndex && item._searchIndex.stamp === stamp) return item._searchIndex;
    const fields = collectSearchFields(data);
    item._searchIndex = {
        stamp,
        title: String(data.title || '').toLowerCase().replace(/[’‘]/g, "'"),
        category: String(data.category || '').toLowerCase(),
        body: fields.map(field => field.text).join('\n').toLowerCase().replace(/[’‘]/g, "'")
    };
    return item._searchIndex;
}

function scoreSearch(index, terms) {
    let score = 0;
    for (const term of terms) {
        const titleHit = findTerm(index.title, term);
        const categoryHit = findTerm(index.category, term);
        const bodyHit = findTerm(index.body, term);
        if (!titleHit && !categoryHit && !bodyHit) return null;
        if (titleHit) score += 120 - Math.min(titleHit.index, 80);
        else if (categoryHit) score += 36;
        if (bodyHit) score += titleHit ? 10 : 22;
        if (titleHit && titleHit.index === 0) score += 24;
    }
    return score;
}

function excerptAt(text, index, length) {
    const radius = 72;
    const start = Math.max(0, index - radius);
    const end = Math.min(text.length, index + length + radius);
    let slice = text.slice(start, end).replace(/\s+/g, ' ').trim();
    if (start > 0) slice = `…${slice}`;
    if (end < text.length) slice = `${slice}…`;
    return slice;
}

function buildSearchSnippet(data, terms) {
    const title = String(data.title || '').toLowerCase();
    const needed = terms.filter(term => !findTerm(title, term));
    const needles = needed.length ? needed : [];
    if (!needles.length) return null;
    const fields = collectSearchFields(data);
    for (const term of needles) {
        for (const field of fields) {
            const hit = findTerm(field.text.toLowerCase().replace(/[’‘]/g, "'"), term);
            if (!hit) continue;
            return { label: field.label, text: excerptAt(field.text, hit.index, hit.length) };
        }
    }
    return null;
}

let promptSearchGeneration = 0;
let promptSearchTimer = 0;
let lastSearchProgress = 0;

function setSearchProgress(percent, label) {
    const wrap = document.getElementById('search-progress');
    const bar = document.getElementById('search-progress-bar');
    const text = document.getElementById('search-progress-label');
    const track = wrap?.querySelector('.search-progress-track');
    if (!wrap || !bar) return;
    wrap.classList.remove('hidden');
    wrap.setAttribute('aria-hidden', 'false');
    const clamped = Math.max(0, Math.min(100, percent));
    if (clamped < lastSearchProgress) {
        bar.style.transition = 'none';
        bar.style.width = '0%';
        bar.getBoundingClientRect();
        bar.style.transition = '';
    }
    lastSearchProgress = clamped;
    bar.style.width = `${clamped}%`;
    if (track) track.setAttribute('aria-valuenow', String(Math.round(clamped)));
    if (text && label != null) text.textContent = label;
}

function hideSearchProgress() {
    lastSearchProgress = 0;
    const wrap = document.getElementById('search-progress');
    const bar = document.getElementById('search-progress-bar');
    const text = document.getElementById('search-progress-label');
    if (bar) bar.style.width = '0%';
    if (text) text.textContent = '';
    wrap?.classList.add('hidden');
    wrap?.setAttribute('aria-hidden', 'true');
}

function cancelPromptSearch() {
    clearTimeout(promptSearchTimer);
    promptSearchGeneration += 1;
    hideSearchProgress();
}

function startPromptSearch({ immediate = false } = {}) {
    clearTimeout(promptSearchTimer);
    const generation = ++promptSearchGeneration;
    const run = () => executePromptSearch(generation);
    if (immediate) {
        run();
        return;
    }
    setSearchProgress(6, 'Searching titles and prompt text…');
    promptSearchTimer = setTimeout(run, 160);
}

function renderLibrary() {
    const pool = promptsInView();
    updatePromptCount(pool.length, promptsInMode().length, false);
    renderPrompts(sortData(pool), '');
}

function renderSearchMatches(items, searchTerm, generation) {
    if (generation !== promptSearchGeneration) return;
    promptsFeed.innerHTML = '';
    if (!items.length) {
        const noun = modeNoun(true);
        promptsFeed.innerHTML = `<div class="glass-card text-center"><p style="color: var(--text-muted);">No ${noun} found in titles, categories, or text.</p></div>`;
        setSearchProgress(100, 'No matches');
        return;
    }

    const active = [];
    const archived = [];
    items.forEach(item => (isPromptArchived(item) ? archived : active).push(item));
    const ordered = active.concat(archived);
    let cursor = 0;
    let showedActive = false;
    let showedArchived = false;
    const batchSize = 4;

    const draw = () => {
        if (generation !== promptSearchGeneration) return;
        const slice = ordered.slice(cursor, cursor + batchSize);
        slice.forEach(item => {
            const archivedItem = isPromptArchived(item);
            if (!archivedItem && !showedActive && archived.length) {
                addSectionHeader('Search results');
                showedActive = true;
            }
            if (archivedItem && !showedArchived) {
                addSectionHeader('Archived');
                showedArchived = true;
            }
            createPromptCard(item, searchTerm);
        });
        cursor += slice.length;
        const pct = 78 + Math.round((cursor / ordered.length) * 22);
        setSearchProgress(pct, `Showing ${cursor} of ${ordered.length}`);
        if (cursor < ordered.length) {
            setTimeout(draw, 0);
            return;
        }
        setSearchProgress(100, `${ordered.length} match${ordered.length === 1 ? '' : 'es'}`);
    };
    draw();
}

// Scan in slices so a large library can update the progress bar instead of
// freezing the page on every keystroke. Each prompt is indexed once.
function executePromptSearch(generation) {
    const searchTerm = searchInput.value;
    const terms = parseSearchQuery(searchTerm);
    if (generation !== promptSearchGeneration) return;
    if (!terms.length) {
        hideSearchProgress();
        renderLibrary();
        return;
    }

    const pool = promptsInView();
    const total = pool.length;
    const matches = [];
    let index = 0;
    const scanChunk = 30;
    if (promptCountDisplay) promptCountDisplay.textContent = 'Searching…';
    setSearchProgress(8, total ? `Searching 0 of ${total}` : 'Searching…');

    const scan = () => {
        if (generation !== promptSearchGeneration) return;
        const end = Math.min(index + scanChunk, total);
        for (; index < end; index++) {
            const item = pool[index];
            const indexed = ensureSearchIndex(item);
            const score = scoreSearch(indexed, terms);
            if (score == null) continue;
            const pinnedBoost = item.data.isPinned ? 12 : 0;
            matches.push({
                item,
                score: score + pinnedBoost,
                snippet: buildSearchSnippet(item.data || {}, terms)
            });
        }
        const scanPct = total ? 8 + Math.round((index / total) * 68) : 76;
        setSearchProgress(scanPct, total ? `Searching ${index} of ${total}` : 'Searching…');
        if (index < total) {
            setTimeout(scan, 0);
            return;
        }

        const useRelevance = currentSort === 'custom';
        let finalItems;
        if (useRelevance) {
            matches.sort((a, b) => {
                if (b.score !== a.score) return b.score - a.score;
                return String(a.item.data.title || '').localeCompare(String(b.item.data.title || ''));
            });
            finalItems = matches.map(match => match.item);
        } else {
            finalItems = sortData(matches.map(match => match.item));
        }
        const best = matches.reduce((max, match) => Math.max(max, match.score), 1);
        const byId = new Map(matches.map(match => [match.item.id, match]));
        const matchedIds = new Set();
        finalItems.forEach(item => {
            const match = byId.get(item.id);
            matchedIds.add(item.id);
            item._match = {
                snippet: match?.snippet || null,
                pct: Math.max(8, Math.round(((match?.score || 0) / best) * 100))
            };
        });
        pool.forEach(item => {
            if (!matchedIds.has(item.id)) delete item._match;
        });
        updatePromptCount(finalItems.length, pool.length, true);
        renderSearchMatches(finalItems, searchTerm, generation);
    };
    // Yield so the progress bar can paint before the next slice of a large library.
    setTimeout(scan, 0);
}

// Apply category and sort. A typed query searches titles and the full text.
function applyFilters() {
    if (searchInput.value.trim()) {
        startPromptSearch({ immediate: true });
        return;
    }
    cancelPromptSearch();
    renderLibrary();
}

// Sorting Helper Function
function isProductSort(sort) {
    return sort.startsWith('price-') || sort.startsWith('category-');
}

function sortData(prompts, sort = currentSort) {
    const sorted = [...prompts]; // Clone to avoid mutating the original array

    sorted.sort((a, b) => {
        // Explicit wishlist ordering includes pinned and recently used products.
        if (isProductSort(sort)) {
            if (sort.startsWith('price-')) {
                const hasA = Number.isFinite(a.data.price);
                const hasB = Number.isFinite(b.data.price);
                if (!hasA || !hasB) return Number(hasB) - Number(hasA);
                return (a.data.price - b.data.price) * (sort === 'price-asc' ? 1 : -1);
            }
            const left = a.data.category;
            const right = b.data.category;
            if (!left || !right) return Number(Boolean(right)) - Number(Boolean(left));
            if (sort === 'category-custom') return compareCategories(left, right);
            return left.localeCompare(right) * (sort === 'category-asc' ? 1 : -1);
        }

        if ((b.data.isPinned || false) !== (a.data.isPinned || false)) {
            return (b.data.isPinned || false) - (a.data.isPinned || false);
        }

        switch (sort) {
            case 'alpha-asc':
                return a.data.title.localeCompare(b.data.title);
            case 'alpha-desc':
                return b.data.title.localeCompare(a.data.title);
            case 'created-desc':
                return (b.data.createdAt?.toMillis() || 0) - (a.data.createdAt?.toMillis() || 0);
            case 'created-asc':
                return (a.data.createdAt?.toMillis() || 0) - (b.data.createdAt?.toMillis() || 0);
            case 'edited-desc':
                const editedB = b.data.lastEdited?.toMillis() || b.data.createdAt?.toMillis() || 0;
                const editedA = a.data.lastEdited?.toMillis() || a.data.createdAt?.toMillis() || 0;
                return editedB - editedA;
            case 'edited-asc':
                const eA = a.data.lastEdited?.toMillis() || a.data.createdAt?.toMillis() || 0;
                const eB = b.data.lastEdited?.toMillis() || b.data.createdAt?.toMillis() || 0;
                return eA - eB;
            case 'used-desc':
                return (b.data.lastUsed?.toMillis() || 0) - (a.data.lastUsed?.toMillis() || 0);
            case 'used-asc':
                return (a.data.lastUsed?.toMillis() || 0) - (b.data.lastUsed?.toMillis() || 0);
            case 'custom':
            default:
                // Custom Order (Manual)
                const orderA = a.data.sortOrder !== undefined ? a.data.sortOrder : 999999;
                const orderB = b.data.sortOrder !== undefined ? b.data.sortOrder : 999999;
                if (orderA !== orderB) return orderA - orderB;
                // Fallback to newest if no order
                return (b.data.createdAt?.toMillis() || 0) - (a.data.createdAt?.toMillis() || 0);
        }
    });

    return sorted;
}

// Helper to create a section header in the feed
function addSectionHeader(text, icon = '') {
    const header = document.createElement('div');
    header.className = 'feed-section-header';
    header.innerHTML = `
        <div class="header-line"></div>
        <div class="header-content">
            ${icon}
            <span class="header-text">${text}</span>
        </div>
        <div class="header-line"></div>
    `;
    promptsFeed.appendChild(header);
}

// Helper to check if prompt is archived
function isPromptArchived(p) {
    if (p.data.isArchived) return true;
    if (p.data.autoArchiveAt) {
        const timestamp = p.data.autoArchiveAt.toMillis ? p.data.autoArchiveAt.toMillis() : new Date(p.data.autoArchiveAt).getTime();
        if (timestamp <= Date.now()) return true;
    }
    return false;
}

// Render the final list with sections
function renderPrompts(prompts, searchTerm = '') {
    promptsFeed.innerHTML = '';

    if (prompts.length === 0) {
        const message = `No ${modeNoun()} found matching your criteria.`;
        promptsFeed.innerHTML = `<div class="glass-card text-center"><p style="color: var(--text-muted);">${message}</p></div>`;
        return;
    }

    // --- Partitioning Logic ---
    
    // Separate archived and active prompts
    const archivedPrompts = prompts.filter(isPromptArchived);
    const activePrompts = prompts.filter(p => !isPromptArchived(p));
    
    // 1. Most Recent (Top 4 used, regardless of pin status, but must have been used)
    const recent = isProductSort(currentSort) ? [] : activePrompts
        .filter(p => p.data.lastUsed)
        .sort((a, b) => (b.data.lastUsed?.toMillis() || 0) - (a.data.lastUsed?.toMillis() || 0))
        .slice(0, 4);
    
    const recentIds = new Set(recent.map(r => r.id));

    // 2. Pinned (Remaining pinned items)
    const remainingAfterRecent = activePrompts.filter(p => !recentIds.has(p.id));
    const pinned = isProductSort(currentSort) ? [] : remainingAfterRecent.filter(p => p.data.isPinned);
    
    const pinnedIds = new Set(pinned.map(p => p.id));

    // 3. Others (Everything else)
    const others = remainingAfterRecent.filter(p => !pinnedIds.has(p.id));

    // --- Rendering ---
    
    // Most Recent Section
    if (recent.length > 0) {
        addSectionHeader("Most Recent", `
            <svg viewBox="0 0 512 512" class="section-icon">
                <path d="M256 0C114.6 0 0 114.6 0 256s114.6 256 256 256 256-114.6 256-256S397.4 0 256 0zm0 472c-119.1 0-216-96.9-216-216S136.9 40 256 40s216 96.9 216 216-96.9 216-216 216zm110-262h-90v-90c0-11-9-20-20-20s-20 9-20 20v110c0 11 9 20 20 20h110c11 0 20-9 20-20s-9-20-20-20z" fill="currentColor"/>
            </svg>
        `);
        recent.forEach(item => createPromptCard(item, searchTerm));
    }

    // Pinned Section
    if (pinned.length > 0) {
        addSectionHeader("Pinned", `
            <svg viewBox="0 0 122.879 122.867" class="section-icon">
                <path d="M83.88,0.451L122.427,39c0.603,0.601,0.603,1.585,0,2.188l-13.128,13.125 c-0.602,0.604-1.586,0.604-2.187,0l-3.732-3.73l-17.303,17.3c3.882,14.621,0.095,30.857-11.37,42.32 c-0.266,0.268-0.535,0.529-0.808,0.787c-1.004,0.955-0.843,0.949-1.813-0.021L47.597,86.48L0,122.867l36.399-47.584L11.874,50.76 c-0.978-0.98-0.896-0.826,0.066-1.837c0.24-0.251,0.485-0.503,0.734-0.753C24.137,36.707,40.376,32.917,54.996,36.8l17.301-17.3 l-3.733-3.732c-0.601-0.601-0.601-1.585,0-2.188L81.691,0.451C82.295-0.15,83.279-0.15,83.88,0.451L83.88,0.451z" fill="currentColor"/>
            </svg>
        `);
        pinned.forEach(item => createPromptCard(item, searchTerm));
    }

    // All Prompts Section
    if (others.length > 0) {
        // Only show header if there was recent or pinned items, to avoid redundancy when collection is small
        if (recent.length > 0 || pinned.length > 0) {
            const label = 'All ' + modeLabels[currentMode] + 's';
            addSectionHeader(label);
        }
        others.forEach(item => createPromptCard(item, searchTerm));
    }
    
    // Archived Section
    if (archivedPrompts.length > 0) {
        addSectionHeader("Archived", `
            <svg viewBox="0 0 24 24" class="section-icon" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="21 8 21 21 3 21 3 8"></polyline>
                <rect x="1" y="3" width="22" height="5"></rect>
                <line x1="10" y1="12" x2="14" y2="12"></line>
            </svg>
        `);
        archivedPrompts.forEach(item => createPromptCard(item, searchTerm));
    }
}

// Logic to create and append a single prompt card
function createPromptCard(item, searchTerm = '') {

    const {
        id,
        data
    } = item;
    const isPinned = data.isPinned || false;
    const card = document.createElement('div');
    card.className = 'glass-card';
    card.dataset.id = id;

    // Restore countdown bar if a move is pending for this card
    if (pendingMoves[id]) {
        const elapsed = Date.now() - pendingMoves[id].startTime;
        const remaining = 2000 - elapsed;
        
        if (remaining > 0) {
            const barContainer = document.createElement('div');
            barContainer.className = 'countdown-bar-container';
            const bar = document.createElement('div');
            bar.className = 'countdown-bar';
            bar.style.animationDuration = `${remaining}ms`;
            barContainer.appendChild(bar);
            card.appendChild(barContainer);
            
            // Update the pending move's bar reference to this new element
            pendingMoves[id].barContainer = barContainer;
        } else {
            // Already expired, but re-render happened before timeout fired
            delete pendingMoves[id];
        }
    }

    let codeHTML = data.codeSnippet ? `<div class="prompt-code-block">${renderContentWithInputs(data.codeSnippet, searchTerm)}</div>` : '';
    
    let additionalBlocksHTML = '';
    if (data.additionalBlocks && data.additionalBlocks.length > 0) {
        data.additionalBlocks.forEach(block => {
            if (block.type === 'code') {
                additionalBlocksHTML += `
                    <div class="prompt-code-block additional-block">
                        ${blockTitleMarkup(block.title, searchTerm, 'code-block-label')}
                        <button type="button" class="code-copy-btn" title="Copy Code">
                            ${inlineCopyIconSVG}
                        </button>
                        <div class="code-content">${renderContentWithInputs(block.content, searchTerm)}</div>
                    </div>`;
            } else if (block.type === 'remember') {
                additionalBlocksHTML += `
                    <div class="prompt-remember-note">
                        <span class="remember-label">${block.title ? highlightSearch(escapeHTML(block.title), searchTerm) : 'Things to Remember'}</span>
                        <div class="remember-content">${highlightSearch(escapeHTML(block.content), searchTerm)}</div>
                    </div>`;
            } else {
                additionalBlocksHTML += `
                    <div class="prompt-extra-text additional-block">
                        <div class="extra-block-toolbar">
                            ${blockTitleMarkup(block.title, searchTerm)}
                            <button type="button" class="block-copy-btn" title="Copy this block">
                                ${inlineCopyIconSVG}
                            </button>
                        </div>
                        <div class="extra-block-content">${renderContentWithInputs(block.content, searchTerm)}</div>
                    </div>`;
            }
        });
    }
    
    // Handle dual colors with fallbacks for older data
    let bg = data.categoryBgColor || data.categoryColor || '#0a0514';
    let text = data.categoryTextColor || '#ffffff';
    // If it was the old single-color format, we use it as 33% opacity background
    let finalBg = (data.categoryColor && !data.categoryBgColor) ? `${bg}33` : bg;
    
    let tagHTML = data.category ? `<span class="prompt-tag" style="background: ${finalBg}; color: ${text}; border-color: ${bg}55;">${highlightSearch(escapeHTML(data.category), searchTerm, 1)}</span>` : '';

    const searchHit = searchTerm && item._match;
    let searchHitHTML = '';
    if (searchHit) {
        const snippet = searchHit.snippet?.text
            ? `<p class="search-hit"><span class="search-hit-label">${escapeHTML(searchHit.snippet.label || 'Text')}</span> <span class="search-hit-text">${highlightSearch(escapeHTML(searchHit.snippet.text), searchTerm, 1)}</span></p>`
            : '';
        searchHitHTML = `${snippet}<div class="search-score" title="Match strength ${searchHit.pct || 0}%"><span style="width:${searchHit.pct || 0}%"></span></div>`;
    }

    const isCommand = (data.mode === 'command');
    const isLink = isLinkMode(data.mode);
    const priceTag = data.mode === 'product' && Number.isFinite(data.price)
        ? `<span class="prompt-tag product-price">${formatProductPrice(data)}</span>`
        : '';

    const createdDate = toJsDate(data.createdAt);
    const lastUsedDate = toJsDate(data.lastUsed);
    const addedAge = createdDate ? formatCompactAge(createdDate) : '—';
    const usedAge = lastUsedDate ? formatCompactAge(lastUsedDate) : 'never';
    const addedTitle = createdDate ? `Added ${createdDate.toLocaleString()}` : 'Added date unknown';
    const usedTitle = lastUsedDate ? `Last used ${lastUsedDate.toLocaleString()}` : 'Never used';
    const timeMetaHTML = `
        <div class="card-time-meta">
            <span class="time-meta-item" title="${addedTitle}"><span class="time-meta-label">Added</span> <span class="time-meta-value">${addedAge}</span></span>
            <span class="time-meta-sep" aria-hidden="true">·</span>
            <span class="time-meta-item" title="${usedTitle}"><span class="time-meta-label">Used</span> <span class="time-meta-value">${usedAge}</span></span>
        </div>`;
    
    let contentHTML = '';
    // Check if prompt has variables
    const varRegex = /_{3,}|{{(.*?)}}/;
    const hasVariables = (data.content && varRegex.test(data.content)) || 
                         (data.codeSnippet && varRegex.test(data.codeSnippet)) ||
                         (data.additionalBlocks && data.additionalBlocks.some(b => b.type !== 'remember' && varRegex.test(b.content)));

    const variableIconHTML = hasVariables ? `
        <div class="variable-status-icon" title="Contains Variables">
            <svg viewBox="0 0 115.16 122.88" fill="currentColor">
                <path d="M0,69.1V53.79c4.65-0.04,8.13-1.42,10.49-4.12C12.82,46.96,14,40.87,14,31.41c0-7.22,0.26-12.56,0.81-16.03 c0.52-3.47,1.81-6.39,3.86-8.73c2.05-2.35,4.69-4.03,7.92-5.08C29.81,0.52,34.4,0,40.33,0h3.38v15.31c-6.2,0-9.9,0.63-11.12,1.92 c-1.22,1.27-1.88,3.77-1.96,7.48c-0.26,10.21-0.59,16.86-0.98,19.93c-0.41,3.05-1.35,5.98-2.81,8.77 c-1.46,2.79-4.19,5.47-8.18,8.03c3.8,2.31,6.54,5.06,8.24,8.24c1.72,3.21,2.75,7.81,3.03,13.83l0.96,18.63 c0.39,1.79,1.31,3.14,2.77,4.06c1.46,0.92,4.82,1.37,10.06,1.37v15.31h-3.34c-6.83,0-12.08-0.78-15.81-2.33 c-3.71-1.55-6.39-4.1-8.07-7.63c-1.66-3.55-2.49-9.27-2.49-17.14c0-8.7-0.31-14.26-0.89-16.71c-0.59-2.42-1.74-4.65-3.45-6.67 C7.94,70.36,4.73,69.27,0,69.1L0,69.1z M115.16,69.1c-4.65,0.04-8.14,1.42-10.49,4.17c-2.33,2.73-3.51,8.77-3.51,18.15 c0,7.26-0.26,12.61-0.76,16.1c-0.52,3.47-1.79,6.39-3.84,8.72c-2.05,2.36-4.71,4.03-7.94,5.08c-3.25,1.05-7.83,1.57-13.76,1.57 h-3.4v-15.31c5.95,0,9.6-0.61,10.93-1.85c1.35-1.24,2.07-3.75,2.16-7.55c0.26-10.93,0.65-17.93,1.18-21.03 c0.55-3.1,1.59-5.98,3.21-8.66c1.59-2.7,4.12-5.04,7.57-7.05c-3.64-2.38-6.19-4.73-7.63-7.02c-1.44-2.31-2.42-4.8-2.92-7.5 c-0.5-2.7-0.89-7.74-1.16-15.09c-0.24-7.35-0.55-11.56-0.9-12.61c-0.33-1.07-1.16-1.98-2.46-2.75c-1.31-0.76-4.62-1.16-9.97-1.16V0 h3.38c6.83,0,12.08,0.79,15.79,2.33c3.71,1.55,6.39,4.1,8.05,7.63c1.66,3.56,2.49,9.27,2.49,17.14c0,9.05,0.33,14.74,0.98,17.08 c0.68,2.36,1.83,4.49,3.53,6.43c1.68,1.94,4.84,2.99,9.49,3.16V69.1L115.16,69.1z"/>
            </svg>
        </div>` : '';
    if (isLink && data.content) {
        contentHTML = `<p class="prompt-text-display link-display" style="margin-top: 10px; line-height: 1.5; color: #06d6a0; font-weight: 500; word-break: break-all;"><a href="${escapeHTML(data.content)}" target="_blank" rel="noopener noreferrer" style="color: inherit; text-decoration: none;">${highlightSearch(escapeHTML(data.content), searchTerm)}</a></p>`;
    } else if (data.content && !isLink) {
        contentHTML = `<p class="prompt-text-display ${isCommand ? 'command-notes' : ''}" style="margin-top: 10px; line-height: 1.5; color: var(--text-muted);">${renderContentWithInputs(data.content, searchTerm)}</p>`;
    }

    card.innerHTML = `
        ${variableIconHTML}
        <div class="card-header-main">
            <div class="card-title-wrapper">
                <h3>${highlightSearch(escapeHTML(data.title || ''), searchTerm, 1)}</h3>
                ${searchHitHTML}
                <div class="card-tag-container">
                    ${priceTag}
                    ${tagHTML}
                    ${timeMetaHTML}
                </div>
            </div>
            <div class="card-header-actions">
                <button class="archive-btn action-btn ${isPromptArchived(item) ? 'archived' : ''}" title="${isPromptArchived(item) ? 'Unarchive' : 'Archive'}">
                    <svg viewBox="0 0 24 24" class="archive-icon-svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="21 8 21 21 3 21 3 8"></polyline>
                        <rect x="1" y="3" width="22" height="5"></rect>
                        <line x1="10" y1="12" x2="14" y2="12"></line>
                    </svg>
                </button>
                <button class="pin-btn action-btn ${isPinned ? 'pinned' : ''}" title="${isPinned ? 'Unpin' : 'Pin'}">
                    <svg viewBox="0 0 122.879 122.867" class="pin-icon-svg">
                        <path d="M83.88,0.451L122.427,39c0.603,0.601,0.603,1.585,0,2.188l-13.128,13.125 c-0.602,0.604-1.586,0.604-2.187,0l-3.732-3.73l-17.303,17.3c3.882,14.621,0.095,30.857-11.37,42.32 c-0.266,0.268-0.535,0.529-0.808,0.787c-1.004,0.955-0.843,0.949-1.813-0.021L47.597,86.48L0,122.867l36.399-47.584L11.874,50.76 c-0.978-0.98-0.896-0.826,0.066-1.837c0.24-0.251,0.485-0.503,0.734-0.753C24.137,36.707,40.376,32.917,54.996,36.8l17.301-17.3 l-3.733-3.732c-0.601-0.601-0.601-1.585,0-2.188L81.691,0.451C82.295-0.15,83.279-0.15,83.88,0.451L83.88,0.451z" fill="currentColor"/>
                    </svg>
                </button>
                <button class="expand-btn action-btn" title="Toggle Content">
                    <svg viewBox="0 0 512 336.36" class="caret-icon" style="width: 14px; height: 14px;">
                        <path d="M42.47.01 469.5 0C492.96 0 512 19.04 512 42.5c0 11.07-4.23 21.15-11.17 28.72L294.18 320.97c-14.93 18.06-41.7 20.58-59.76 5.65-1.8-1.49-3.46-3.12-4.97-4.83L10.43 70.39C-4.97 52.71-3.1 25.86 14.58 10.47 22.63 3.46 32.57.02 42.47.01z" fill="currentColor"/>
                    </svg>
                </button>
                <button class="copy-btn action-btn" title="${isLink ? 'Copy Link' : 'Copy Text'}">
                    <svg viewBox="0 0 115.77 122.88" class="copy-icon-svg">
                        <path d="M89.62,13.96v7.73h12.19h0.01v0.02c3.85,0.01,7.34,1.57,9.86,4.1c2.5,2.51,4.06,5.98,4.07,9.82h0.02v0.02 v73.27v0.01h-0.02c-0.01,3.84-1.57,7.33-4.1,9.86c-2.51,2.5-5.98,4.06-9.82,4.07v0.02h-0.02h-61.7H40.1v-0.02 c-3.84-0.01-7.34-1.57-9.86-4.1c-2.5-2.51-4.06-5.98-4.07-9.82h-0.02v-0.02V92.51H13.96h-0.01v-0.02c-3.84-0.01-7.34-1.57-9.86-4.1 c-2.5-2.51-4.06-5.98-4.07-9.82H0v-0.02V13.96v-0.01h0.02c0.01-3.85,1.58-7.34,4.1-9.86c2.51-2.5,5.98-4.06,9.82-4.07V0h0.02h61.7 h0.01v0.02c3.85,0.01,7.34,1.57,9.86,4.1c2.5,2.51,4.06,5.98,4.07,9.82h0.02V13.96L89.62,13.96z M79.04,21.69v-7.73v-0.02h0.02 c0-0.91-0.39-1.75-1.01-2.37c-0.61-0.61-1.46-1-2.37-1v0.02h-0.01h-61.7h-0.02v-0.02c-0.91,0-1.75,0.39-2.37,1.01 c-0.61,0.61-1,1.46-1,2.37h0.02v0.01v64.59v0.02h-0.02c0,0.91,0.39,1.75,1.01,2.37c0.61,0.61,1.46,1,2.37,1v-0.02h0.01h12.19V35.65 v-0.01h0.02c0.01-3.85,1.58-7.34,4.1-9.86c2.51-2.5,5.98-4.06,9.82-4.07v-0.02h0.02H79.04L79.04,21.69z M105.18,108.92V35.65v-0.02 h0.02c0-0.91-0.39-1.75-1.01-2.37c-0.61-0.61-1.46-1-2.37-1v0.02h-0.01h-61.7h-0.02v-0.02c-0.91,0-1.75,0.39-2.37,1.01 c-0.61,0.61-1,1.46-1,2.37h0.02v0.01v73.27v0.02h-0.02c0,0.91,0.39,1.75,1.01,2.37c0.61,0.61,1.46,1,2.37,1v-0.02h0.01h61.7h0.02 v0.02c0.91,0,1.75-0.39,2.37-1.01c0.61-0.61,1-1.46,1-2.37h-0.02V108.92L105.18,108.92z" fill="currentColor"/>
                    </svg>
                </button>
                <button class="duplicate-btn action-btn" title="Duplicate ${modeLabels[data.mode] || 'Prompt'}">
                    <svg viewBox="0 0 20 20" class="duplicate-icon-svg" style="width: 18px; height: 18px;">
                        <path fill="currentColor" d="M6 6V2c0-1.1.9-2 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-4v4a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V8c0-1.1.9-2 2-2h4zm2 0h4a2 2 0 0 1 2 2v4h4V2H8v4zM2 8v10h10V8H2zm4 4v-2h2v2h2v2H8v2H6v-2H4v-2h2z"/>
                    </svg>
                </button>
                ${(!isLink && hasVariables) ? `
                <button class="history-btn outline-btn action-btn" title="Input History">
                    ${historyIconSVG}
                </button>` : ''}
                ${isLink ? `
                <button class="action-btn visit-btn" title="Visit Link">
                    <svg viewBox="0 0 122.88 115.71" class="shortcut-icon-svg">
                        <path d="M116.56,3.69l-3.84,53.76l-17.69-15c-19.5,8.72-29.96,23.99-30.51,43.77c-17.95-26.98-7.46-50.4,12.46-65.97 L64.96,3L116.56,3.69L116.56,3.69z M28.3,0h14.56v19.67H32.67c-4.17,0-7.96,1.71-10.72,4.47c-2.75,2.75-4.46,6.55-4.46,10.72 l-0.03,46c0.03,4.16,1.75,7.95,4.5,10.71c2.76,2.76,6.56,4.48,10.71,4.48h58.02c4.15,0,7.95-1.72,10.71-4.48 c2.76-2.76,4.48-6.55,4.48-10.71v-6.96h17.01v11.33c0,7.77-3.2,17.04-8.32,22.16c-5.12,5.12-12.21,8.32-19.98,8.32H28.3 c-7.77,0-14.86-3.2-19.98-8.32C3.19,102.26,0,95.18,0,87.41l0.03-59.1C0,20.52,3.19,13.43,8.31,8.31C13.43,3.19,20.51,0,28.3,0 L28.3,0z" fill="currentColor"/>
                    </svg>
                </button>` : ''}
                <button class="action-btn edit-btn" title="Edit ${modeLabels[data.mode] || 'Prompt'}">
                    <svg viewBox="0 0 121.48 122.88" class="edit-icon-svg">
                        <path d="M96.84,2.22l22.42,22.42c2.96,2.96,2.96,7.8,0,10.76l-12.4,12.4L73.68,14.62l12.4-12.4 C89.04-0.74,93.88-0.74,96.84,2.22L96.84,2.22z M70.18,52.19L70.18,52.19l0,0.01c0.92,0.92,1.38,2.14,1.38,3.34 c0,1.2-0.46,2.41-1.38,3.34v0.01l-0.01,0.01L40.09,88.99l0,0h-0.01c-0.26,0.26-0.55,0.48-0.84,0.67h-0.01 c-0.3,0.19-0.61,0.34-0.93,0.45c-1.66,0.58-3.59,0.2-4.91-1.12h-0.01l0,0v-0.01c-0.26-0.26-0.48-0.55-0.67-0.84v-0.01 c-0.19-0.3-0.34-0.61-0.45-0.93c-0.58-1.66-0.2-3.59,1.11-4.91v-0.01l30.09-30.09l0,0h0.01c0.92-0.92,2.14-1.38,3.34-1.38 c1.2,0,2.41,0.46,3.34,1.38L70.18,52.19L70.18,52.19L70.18,52.19z M45.48,109.11c-8.98,2.78-17.95,5.55-26.93,8.33 C-2.55,123.97-2.46,128.32,3.3,108l9.07-32v0l-0.03-0.03L67.4,20.9l33.18,33.18l-55.07,55.07L45.48,109.11L45.48,109.11z M18.03,81.66l21.79,21.79c-5.9,1.82-11.8,3.64-17.69,5.45c-13.86,4.27-13.8,7.13-10.03-6.22L18.03,81.66L18.03,81.66z" fill="currentColor"/>
                    </svg>
                </button>
            </div>
        </div>
        <div class="prompt-body">
            ${contentHTML}
            ${data.codeSnippet ? `
                <div class="prompt-code-block">
                    ${blockTitleMarkup(data.codeSnippetTitle, searchTerm, 'code-block-label')}
                    <button type="button" class="code-copy-btn" title="Copy Code">
                        ${inlineCopyIconSVG}
                    </button>
                    <div class="code-content">${renderContentWithInputs(data.codeSnippet, searchTerm)}</div>
                </div>` : ''}
            ${additionalBlocksHTML}
            <div class="card-body-footer">
                <button class="collapse-btn-bottom" title="Collapse Content">Collapse</button>
            </div>
        </div>
    `;
    attachVariableMirrors(card);
    if (data.isPinned) card.classList.add('pinned-card');
    if (isPromptArchived(item)) card.classList.add('archived-card');
    
    // Highlight if added within the last 24 hours
    if (data.createdAt) {
        const createdDate = data.createdAt.toMillis ? data.createdAt.toMillis() : new Date(data.createdAt).getTime();
        const now = Date.now();
        const oneDayMs = 24 * 60 * 60 * 1000;
        
        if (now - createdDate < oneDayMs) {
            card.classList.add('newly-added-card');
        }
    }

    // Highlight if recently copied (last 12 hours)
    const twelveHoursMs = 12 * 60 * 60 * 1000;
    const copiedItems = JSON.parse(localStorage.getItem('recentlyCopiedItems') || '{}');
    const lastCopied = copiedItems[id];
    if (lastCopied && (Date.now() - lastCopied < twelveHoursMs)) {
        card.classList.add('recently-copied');
    }

    // --- Handlers ---
    
    // Expansion Toggle Logic
    const toggleExpansion = (forceState) => {
        const isExpanding = forceState !== undefined ? forceState : !card.classList.contains('expanded');
        
        if (window.innerWidth > 800) {
            const myOffset = card.offsetTop;
            // Slightly more robust check for cards in the same row
            const allCardsInRow = Array.from(promptsFeed.querySelectorAll('.glass-card'))
                .filter(c => Math.abs(c.offsetTop - myOffset) < 30);
            
            let targetHeight = 0;
            if (isExpanding) {
                // Temporarily expand the trigger card to measure its natural content height
                const body = card.querySelector('.prompt-body');
                const wasExpanded = card.classList.contains('expanded');
                card.classList.add('expanded');
                body.style.maxHeight = 'none';
                targetHeight = body.scrollHeight;
                body.style.maxHeight = ''; // Reset for the animation
                if (!wasExpanded) card.classList.remove('expanded'); // Reset state if we were just measuring
            }

            allCardsInRow.forEach(c => {
                const body = c.querySelector('.prompt-body');
                if (isExpanding) {
                    c.classList.add('expanded');
                    // Apply fixed height only if it's the trigger or needed to match the row
                    body.style.maxHeight = (targetHeight + 20) + 'px'; // +20 for better padding
                } else {
                    c.classList.remove('expanded');
                    body.style.maxHeight = '';
                }
            });
        } else {
            card.classList.toggle('expanded', isExpanding);
            const body = card.querySelector('.prompt-body');
            body.style.maxHeight = isExpanding ? '2000px' : ''; 
        }
    };

    // Code Block Copy Logic
    card.querySelectorAll('.code-copy-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const codeContainer = btn.parentElement.querySelector('.code-content');
            const inputs = codeContainer ? codeContainer.querySelectorAll('.prompt-input') : [];
            
            if (inputs.length > 0) {
                // Find which block this is to get the raw content for accurate reconstruction
                let rawContent = "";
                const isMainCode = !btn.parentElement.classList.contains('additional-block');
                
                if (isMainCode) {
                    rawContent = data.codeSnippet;
                } else {
                    const codeBlockEls = Array.from(card.querySelectorAll('.prompt-code-block.additional-block'));
                    const blockIdx = codeBlockEls.indexOf(btn.parentElement);
                    const codeBlocksData = data.additionalBlocks.filter(b => b.type === 'code');
                    rawContent = codeBlocksData[blockIdx]?.content || "";
                }
                
                let idx = 0;
                const processed = rawContent.replace(/_{3,}|{{(.*?)}}/g, (match, p1) => {
                    const val = inputs[idx++]?.textContent || '';
                    const trimmedVal = val.trim();
                    if (trimmedVal) return trimmedVal;
                    return resolveVariablePlaceholder(p1);
                });
                copyToClipboard(processed, btn);
            } else {
                copyToClipboard(codeContainer.innerText, btn);
            }
        });
    });

    card.querySelectorAll('.block-copy-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const blockEl = btn.closest('.additional-block');
            const textBlockEls = Array.from(card.querySelectorAll('.prompt-extra-text.additional-block'));
            const blockIdx = textBlockEls.indexOf(blockEl);
            const textBlocks = (data.additionalBlocks || []).filter(b => b.type !== 'code' && b.type !== 'remember');
            const rawContent = textBlocks[blockIdx]?.content || '';
            const contentEl = blockEl.querySelector('.extra-block-content');
            const collected = [];
            const processed = fillBlockVariables(rawContent, contentEl, collected);
            if (collected.length > 0) saveInputHistory(id, collected);
            copyToClipboard(processed, btn);
        });
    });
    
    const expandBtn = card.querySelector('.expand-btn');
    expandBtn.addEventListener('click', () => toggleExpansion());
    
    const bottomCollapseBtn = card.querySelector('.collapse-btn-bottom');
    bottomCollapseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleExpansion(false);
        // After collapsing, scroll back to the top of this card if it's off-screen
        const rect = card.getBoundingClientRect();
        if (rect.top < 0) {
            card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    });
    
    // 0. Pin Logic
    const pinBtn = card.querySelector('.pin-btn');
    pinBtn.addEventListener('click', async () => {
        const newPinnedState = !data.isPinned;
        try {
            await updateDoc(doc(db, "prompts", id), {
                isPinned: newPinnedState
            });
        } catch (err) {
            console.error("❌ Failed to toggle pin:", err);
        }
    });

    // Archive Logic
    const archiveBtn = card.querySelector('.archive-btn');
    if (archiveBtn) {
        archiveBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            try {
                const currentlyArchived = isPromptArchived(item);
                await updateDoc(doc(db, "prompts", id), {
                    isArchived: !currentlyArchived,
                    autoArchiveAt: null, // Clear auto-archive when manually unarchived or archived
                    autoArchiveDuration: 'none'
                });
            } catch (err) {
                console.error("❌ Failed to toggle archive:", err);
            }
        });
    }

    // History Logic
    const historyBtn = card.querySelector('.history-btn');
    if (historyBtn) {
        historyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openHistoryModal(id);
        });
    }

    card.querySelector('.visit-btn')?.addEventListener('click', () => {
        card.querySelector('.link-display a')?.click();
    });

    // Copy Logic
    const copyBtn = card.querySelector('.copy-btn');
    copyBtn.addEventListener('click', () => {
        let fullPromptText = isLink ? data.content : "";
        const allInputValues = [];
        // 1. Handle Main Content (data.content)
        if (data.content && !isLink) {
            const mainContentEl = card.querySelector('.prompt-text-display:not(.additional-block)');
            if (mainContentEl) {
                const inputs = mainContentEl.querySelectorAll('.prompt-input');
                let inputIndex = 0;
                const processed = data.content.replace(/_{3,}|{{(.*?)}}/g, (match, p1) => {
                    const val = inputs[inputIndex++]?.textContent || '';
                    const trimmedVal = val.trim();
                    if (trimmedVal) {
                        allInputValues.push(trimmedVal);
                        return trimmedVal;
                    }
                    return resolveVariablePlaceholder(p1);
                });
                fullPromptText = processed;
            } else {
                fullPromptText = data.content;
            }
        }

        // 2. Handle Main Code Snippet (data.codeSnippet)
        if (data.codeSnippet) {
            const codeBlock = card.querySelector('.prompt-code-block:not(.additional-block) .code-content');
            let processedCode = data.codeSnippet;
            if (codeBlock) {
                const codeInputs = codeBlock.querySelectorAll('.prompt-input');
                let inputIdx = 0;
                processedCode = data.codeSnippet.replace(/_{3,}|{{(.*?)}}/g, (match, p1) => {
                    const val = codeInputs[inputIdx++]?.textContent || '';
                    const trimmedVal = val.trim();
                    if (trimmedVal) {
                        allInputValues.push(trimmedVal);
                        return trimmedVal;
                    }
                    return resolveVariablePlaceholder(p1);
                });
            }
            fullPromptText += (fullPromptText ? "\n\n" : "") + processedCode;
        }

        // 3. Handle Additional Blocks (Filter out 'remember' blocks)
        if (data.additionalBlocks && data.additionalBlocks.length > 0) {
            const additionalBlockEls = card.querySelectorAll('.additional-block');
            let blockElIdx = 0;

            data.additionalBlocks.forEach(block => {
                if (block.type === 'remember') return; // Do not copy internal notes

                const blockEl = additionalBlockEls[blockElIdx++];
                if (!blockEl) return;

                let blockContent = block.content;
                const inputContainer = block.type === 'code'
                    ? blockEl.querySelector('.code-content')
                    : (blockEl.querySelector('.extra-block-content') || blockEl);

                if (inputContainer) {
                    const inputs = inputContainer.querySelectorAll('.prompt-input');
                    let inputIdx = 0;
                    blockContent = block.content.replace(/_{3,}|{{(.*?)}}/g, (match, p1) => {
                        const val = inputs[inputIdx++]?.textContent || '';
                        const trimmedVal = val.trim();
                        if (trimmedVal) {
                            allInputValues.push(trimmedVal);
                            return trimmedVal;
                        }
                        return resolveVariablePlaceholder(p1);
                    });
                }
                fullPromptText += (fullPromptText ? "\n\n" : "") + blockContent;
            });
        }

        // Save to history if we have any inputs
        if (allInputValues.length > 0) {
            saveInputHistory(id, allInputValues);
        }

        copyToClipboard(fullPromptText, copyBtn);

        // --- Delayed Reordering Logic ---
        
        // 1. Clear any existing pending move for this card
        if (pendingMoves[id]) {
            clearTimeout(pendingMoves[id].timeout);
            if (pendingMoves[id].barContainer) pendingMoves[id].barContainer.remove();
        }

        // 2. Create the visual countdown bar
        const barContainer = document.createElement('div');
        barContainer.className = 'countdown-bar-container';
        const bar = document.createElement('div');
        bar.className = 'countdown-bar';
        bar.style.animationDuration = '2000ms';
        barContainer.appendChild(bar);
        card.appendChild(barContainer);

        // 3. Schedule the Firestore update
        pendingMoves[id] = {
            startTime: Date.now(),
            barContainer: barContainer,
            timeout: setTimeout(async () => {
                try {
                    await updateDoc(doc(db, "prompts", id), {
                        lastUsed: serverTimestamp()
                    });
                    // Note: Firestore update will trigger onSnapshot -> re-render
                    // We don't need to manually remove the bar as re-render will clear it
                    // but we should cleanup the state
                    delete pendingMoves[id];
                } catch (err) {
                    console.error("❌ Failed to update last used:", err);
                    // Cleanup on error too
                    if (pendingMoves[id]?.barContainer) pendingMoves[id].barContainer.remove();
                    delete pendingMoves[id];
                }
            }, 2000)
        };
    });

    // Duplicate Logic
    const duplicateBtn = card.querySelector('.duplicate-btn');
    if (duplicateBtn) {
        duplicateBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            isEditing = false;
            currentPromptId = null;
            
            const itemMode = data.mode || 'prompt';
            updateModalUI(itemMode, true);
            if (itemMode === 'product') fillProductDetails(data);
            
            // pre-fill from data
            document.getElementById('prompt-title').value = data.title + " (Copy)";
            modalCategorySelect.value = data.category || "";
            document.getElementById('prompt-category').value = data.category || '';
            document.getElementById('category-bg-color').value = data.categoryBgColor || data.categoryColor || '#0a0514';
            document.getElementById('category-text-color').value = data.categoryTextColor || '#ffffff';
            document.getElementById('prompt-content').value = data.content;
            document.getElementById('prompt-code').value = data.codeSnippet || '';
            if (promptCodeTitleInput) promptCodeTitleInput.value = data.codeSnippetTitle || '';
            
            if (data.codeSnippet) {
                promptCodeContainer.classList.remove('hidden');
            } else {
                promptCodeContainer.classList.add('hidden');
            }
            
            dynamicBlocksContainer.innerHTML = '';
            if (data.additionalBlocks && data.additionalBlocks.length > 0) {
                data.additionalBlocks.forEach(block => {
                    addDynamicBlock(block.type, block.content, block.title || '');
                });
            }
            
            modalDeleteBtn.classList.add('hidden');
            modalMetadata.classList.add('hidden');
            updateCounters();
            updateCategoryTagPreview();
            addPromptModal.classList.remove('hidden');
            watchAddModalViewport();
            
            setTimeout(() => {
                const titleEl = document.getElementById('prompt-title');
                titleEl.focus();
                autoResizeTextarea(titleEl);
                autoResizeTextarea(document.getElementById('prompt-category'));
                autoResizeTextarea(document.getElementById('prompt-content'));
                autoResizeTextarea(document.getElementById('prompt-code'));
                dynamicBlocksContainer.querySelectorAll('textarea').forEach(tx => autoResizeTextarea(tx));
            }, 100);
        });
    }

    // Edit Logic
    const editBtn = card.querySelector('.edit-btn');
    editBtn.addEventListener('click', () => {
        isEditing = true;
        currentPromptId = id;
        const itemMode = data.mode || 'prompt';
        updateModalUI(itemMode, true);
        if (itemMode === 'product') fillProductDetails(data);

        document.getElementById('prompt-title').value = data.title;
        
        // Sync category components
        modalCategorySelect.value = data.category || "";
        manualCategoryInputs.classList.add('hidden');
        categoryError.classList.add('hidden');
        submitPromptBtn.disabled = false;
        
        document.getElementById('prompt-category').value = data.category || '';
        document.getElementById('category-bg-color').value = data.categoryBgColor || data.categoryColor || '#0a0514';
        document.getElementById('category-text-color').value = data.categoryTextColor || '#ffffff';
        updateCategoryTagPreview();
        document.getElementById('prompt-content').value = data.content;
        document.getElementById('prompt-code').value = data.codeSnippet || '';
        if (promptCodeTitleInput) promptCodeTitleInput.value = data.codeSnippetTitle || '';
        
        if (data.codeSnippet) {
            promptCodeContainer.classList.remove('hidden');
        } else {
            promptCodeContainer.classList.add('hidden');
        }
        
        // Auto-Archive setting
        if (autoArchiveSelect) {
            let duration = data.autoArchiveDuration || 'none';
            let value = data.autoArchiveValue || 1;
            let unit = data.autoArchiveUnit || 'days';
            
            // Backward compatibility for '1day', '1week', '1month'
            if (duration === '1day') {
                duration = 'custom';
                value = 1;
                unit = 'days';
            } else if (duration === '1week') {
                duration = 'custom';
                value = 1;
                unit = 'weeks';
            } else if (duration === '1month') {
                duration = 'custom';
                value = 1;
                unit = 'months';
            }

            autoArchiveSelect.value = duration;
            if (duration === 'custom') {
                if (autoArchiveValueInput) autoArchiveValueInput.value = value;
                if (autoArchiveUnitSelect) autoArchiveUnitSelect.value = unit;
                if (autoArchiveCustomInputs) autoArchiveCustomInputs.classList.remove('hidden');
                
                if (data.autoArchiveAt) {
                    const dateObj = data.autoArchiveAt.toDate ? data.autoArchiveAt.toDate() : new Date(data.autoArchiveAt);
                    autoArchiveDisplay.textContent = `Auto-archives on ${dateObj.toLocaleDateString()} at ${dateObj.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}`;
                    autoArchiveDisplay.classList.remove('hidden');
                } else {
                    autoArchiveDisplay.classList.add('hidden');
                    autoArchiveDisplay.textContent = '';
                }
            } else {
                if (autoArchiveCustomInputs) autoArchiveCustomInputs.classList.add('hidden');
                autoArchiveDisplay.classList.add('hidden');
                autoArchiveDisplay.textContent = '';
            }
        }
        
        // Render Dynamic Blocks in Modal
        dynamicBlocksContainer.innerHTML = '';
        if (data.additionalBlocks && data.additionalBlocks.length > 0) {
            data.additionalBlocks.forEach(block => {
                addDynamicBlock(block.type, block.content, block.title || '');
            });
        }

        updateCounters(); 
        
        // Show Delete button in Edit mode
        modalDeleteBtn.classList.remove('hidden');

        // Show Metadata
        modalMetadata.classList.remove('hidden');
        createdAtText.innerHTML = `Created: <span>${data.createdAt ? timeAgo(data.createdAt.toDate()) : 'Recently'}</span>`;
        lastEditedText.innerHTML = `Last Edited: <span>${data.lastEdited ? timeAgo(data.lastEdited.toDate()) : 'Never'}</span>`;
        lastUsedText.innerHTML = `Last Used: <span>${data.lastUsed ? timeAgo(data.lastUsed.toDate()) : 'Never'}</span>`;

        addPromptModal.classList.remove('hidden');
        watchAddModalViewport();
        setTimeout(() => {
            const titleEl = document.getElementById('prompt-title');
            titleEl.focus();
            autoResizeTextarea(titleEl);
            autoResizeTextarea(document.getElementById('prompt-category'));
            autoResizeTextarea(document.getElementById('prompt-content'));
            autoResizeTextarea(document.getElementById('prompt-code'));
            
            // Also resize all dynamically added blocks
            dynamicBlocksContainer.querySelectorAll('textarea').forEach(tx => {
                autoResizeTextarea(tx);
            });
        }, 100);
    });

    if (data.mode === 'product' && productUrl(data.imageUrl)) {
        const photo = new Image();
        photo.className = 'product-photo';
        photo.alt = '';
        photo.loading = 'lazy';
        photo.referrerPolicy = 'no-referrer';
        photo.onerror = () => photo.remove();
        photo.src = data.imageUrl;
        card.querySelector('.card-header-main').prepend(photo);
    }
    promptsFeed.appendChild(card);
}


// Global modal delete logic
modalDeleteBtn.addEventListener('click', () => {
    if (!currentPromptId) return;
    promptIdToDelete = currentPromptId;
    deleteConfirmModal.classList.remove('hidden');
});

// Clipboard Functionality
async function copyToClipboard(text, button) {
    try {
        await navigator.clipboard.writeText(text);

        // Visual Feedback
        button.classList.add('copied');

        setTimeout(() => {
            button.classList.remove('copied');
        }, 2000);

        console.log("✅ Text copied to clipboard");

        // Set recent copy status
        if (button) {
            const card = button.closest('.glass-card');
            if (card && card.dataset.id) {
                const id = card.dataset.id;
                const copiedItems = JSON.parse(localStorage.getItem('recentlyCopiedItems') || '{}');
                copiedItems[id] = Date.now();
                localStorage.setItem('recentlyCopiedItems', JSON.stringify(copiedItems));
                card.classList.add('recently-copied');
            }
        }
    } catch (err) {
        console.error("❌ Failed to copy: ", err);

        // Fallback for older browsers/iOS
        const textArea = document.createElement("textarea");
        textArea.value = text;
        document.body.appendChild(textArea);
        textArea.select();
        try {
            document.execCommand('copy');
            button.textContent = 'Copied!';
            button.classList.add('copied');
            setTimeout(() => {
                button.textContent = 'Copy';
                button.classList.remove('copied');
            }, 2000);

            // Set recent copy status
            if (button) {
                const card = button.closest('.glass-card');
                if (card && card.dataset.id) {
                    const id = card.dataset.id;
                    const copiedItems = JSON.parse(localStorage.getItem('recentlyCopiedItems') || '{}');
                    copiedItems[id] = Date.now();
                    localStorage.setItem('recentlyCopiedItems', JSON.stringify(copiedItems));
                    card.classList.add('recently-copied');
                }
            }
        } catch (copyErr) {
            console.error("❌ Fallback copy failed", copyErr);
        }
        document.body.removeChild(textArea);
    }

    showToast("Copied to clipboard!");
}

// Helper to show a toast message
function showToast(message) {
    if (!toastContainer) return;

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `
        <span>${message}</span>
    `;

    toastContainer.appendChild(toast);

    // Trigger reflow for animation
    setTimeout(() => toast.classList.add('show'), 10);

    // Remove after 3 seconds
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// Security utility to prevent XSS injection
function escapeHTML(str) {
    return str.replace(/[&<>'"]/g,
        tag => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            "'": '&#39;',
            '"': '&quot;'
        }[tag] || tag)
    );
}

// Helper to highlight search terms
function highlightSearch(text, searchTerm, minLength = 2) {
    const terms = parseSearchQuery(searchTerm)
        .filter(term => term.length >= minLength)
        .sort((a, b) => b.length - a.length);
    if (!text || !terms.length) return text;
    const pattern = terms.map(escapeRegExp).join('|');
    return text.replace(new RegExp(pattern, 'gi'), '<mark class="search-highlight">$&</mark>');
}

// --- Category Colors Modal Logic ---
function openCategoryColorsModal() {
    categoryColorSelect.innerHTML = '<option value="" disabled selected>Choose a category...</option>';
    
    // Get unique categories for current mode
    const categories = [...new Set(allPromptsData
        .filter(item => (item.data.mode || 'prompt') === currentMode)
        .map(item => item.data.category)
        .filter(cat => cat && cat.trim() !== ''))];
    
    categories.sort().forEach(cat => {
        const option = document.createElement('option');
        option.value = cat;
        option.textContent = cat;
        categoryColorSelect.appendChild(option);
    });
    
    categoryColorsModal.classList.remove('hidden');
}

categoryColorSelect.addEventListener('change', () => {
    const selectedCat = categoryColorSelect.value;
    // Find first item with this category to get current colors
    const match = allPromptsData.find(item => 
        item.data.category === selectedCat && 
        (item.data.mode || 'prompt') === currentMode
    );
    
    if (match) {
        bulkCategoryBg.value = match.data.categoryBgColor || match.data.categoryColor || '#0a0514';
        bulkCategoryText.value = match.data.categoryTextColor || '#ffffff';
    }
});

if (closeCategoryColorsModalBtn) {
    closeCategoryColorsModalBtn.addEventListener('click', () => {
        categoryColorsModal.classList.add('hidden');
    });
}

// Close category colors modal on background click
if (categoryColorsModal) {
    categoryColorsModal.addEventListener('click', (e) => {
        if (e.target === categoryColorsModal) {
            categoryColorsModal.classList.add('hidden');
        }
    });
}

if (updateCategoryColorsBtn) {
    updateCategoryColorsBtn.addEventListener('click', async () => {
        const categoryName = categoryColorSelect.value;
        const newBg = bulkCategoryBg.value;
        const newText = bulkCategoryText.value;
        
        if (!categoryName) {
            alert("Please select a category first.");
            return;
        }
        
        updateCategoryColorsBtn.disabled = true;
        const originalText = updateCategoryColorsBtn.textContent;
        updateCategoryColorsBtn.textContent = "Updating...";
        
        try {
            const batch = writeBatch(db);
            const matches = allPromptsData.filter(item => 
                item.data.category === categoryName && 
                (item.data.mode || 'prompt') === currentMode
            );
            
            matches.forEach(item => {
                const docRef = doc(db, "prompts", item.id);
                batch.update(docRef, {
                    categoryBgColor: newBg,
                    categoryTextColor: newText
                });
            });
            
            await batch.commit();
            console.log(`✅ Updated colors for ${matches.length} entries in ${categoryName}`);
            
            categoryColorsModal.classList.add('hidden');
        } catch (err) {
            console.error("❌ Failed to update category colors:", err);
            alert("Failed to update colors. Check console for details.");
        } finally {
            updateCategoryColorsBtn.disabled = false;
            updateCategoryColorsBtn.textContent = originalText;
        }
    });
}

function resolveVariablePlaceholder(p1) {
    if (!p1) return '___';
    let unescapedP1 = p1.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#039;/g, "'");
    if (unescapedP1.includes('||')) {
        const options = unescapedP1.split('||').map(o => o.trim());
        return options[Math.floor(Math.random() * options.length)];
    }
    return p1.trim();
}

function variableMarkup(token) {
    if (/^_{3,}$/.test(token)) {
        return `<span contenteditable="plaintext-only" class="prompt-input" data-placeholder="..."></span>`;
    }
    const named = token.match(/^{{(.*)}}$/);
    if (!named) return null;
    const p1 = named[1];
    if (p1.includes('||')) {
        const options = p1.split('||').map(opt => opt.trim());
        const placeholder = options[0];
        const optionsHtml = options.map(opt => `<span class="suggestion-item">${opt}</span>`).join('');
        return `<span class="prompt-variable-wrapper" contenteditable="false">` +
            `<span contenteditable="plaintext-only" class="prompt-input has-suggestions" data-placeholder="${placeholder}"></span>` +
            `<span class="suggestions-toggle" contenteditable="false" title="Show suggestions">▾</span>` +
            `<span class="suggestions-menu hidden" contenteditable="false">${optionsHtml}</span></span>`;
    }
    return `<span contenteditable="plaintext-only" class="prompt-input" data-placeholder="${p1}"></span>`;
}

// Turn ___ or {{Name}} into inputs. Highlight only the plain text so a search
// hit inside a variable name cannot break the placeholder markup.
function renderContentWithInputs(content, searchTerm = '') {
    const escaped = escapeHTML(content || '');
    return escaped.split(/(\_{3,}|{{.*?}})/g).map(part => {
        if (!part) return '';
        const variable = variableMarkup(part);
        if (variable) return variable;
        return highlightSearch(part, searchTerm);
    }).join('');
}

function variableMirrorLabel(input, occurrence, total) {
    const placeholder = (input.dataset.placeholder || '').trim();
    const base = !placeholder || placeholder === '...' ? 'Blank' : placeholder;
    return total > 1 ? `${base} ${occurrence}` : base;
}

function mirrorFieldHTML(input, index, label) {
    const suggestionItems = input.closest('.prompt-variable-wrapper')?.querySelectorAll('.suggestion-item');
    if (suggestionItems && suggestionItems.length) {
        const optionsHtml = [...suggestionItems]
            .map(opt => `<span class="suggestion-item">${escapeHTML(opt.textContent)}</span>`)
            .join('');
        return `
            <div class="variable-mirror-row">
                <span class="variable-mirror-label">${escapeHTML(label)}</span>
                <div class="variable-mirror-field">
                    <span class="prompt-variable-wrapper" contenteditable="false">
                        <span contenteditable="plaintext-only" class="variable-mirror-input has-suggestions" data-variable-index="${index}" data-placeholder="Type here"></span>
                        <span class="suggestions-toggle" contenteditable="false" title="Show suggestions">▾</span>
                        <span class="suggestions-menu hidden" contenteditable="false">${optionsHtml}</span>
                    </span>
                </div>
            </div>`;
    }

    return `
        <div class="variable-mirror-row">
            <span class="variable-mirror-label">${escapeHTML(label)}</span>
            <span contenteditable="plaintext-only" class="variable-mirror-input" data-variable-index="${index}" data-placeholder="Type here"></span>
        </div>`;
}

function syncVariableMirrors(card) {
    card.querySelectorAll('.variable-mirror-input').forEach(mirror => {
        const inline = card.querySelector(`.prompt-input[data-variable-index="${mirror.dataset.variableIndex}"]`);
        if (inline) mirror.textContent = inline.textContent;
    });
}

function attachVariableMirrors(card) {
    const body = card.querySelector('.prompt-body');
    if (!body) return;

    const inlineInputs = [...body.querySelectorAll('.prompt-input')];
    if (!inlineInputs.length) return;

    const rawLabels = inlineInputs.map(input => {
        const placeholder = (input.dataset.placeholder || '').trim();
        return !placeholder || placeholder === '...' ? 'Blank' : placeholder;
    });
    const totals = {};
    rawLabels.forEach(label => {
        totals[label] = (totals[label] || 0) + 1;
    });
    const seen = {};

    const rows = inlineInputs.map((input, index) => {
        input.dataset.variableIndex = String(index);
        const base = rawLabels[index];
        seen[base] = (seen[base] || 0) + 1;
        return mirrorFieldHTML(input, index, variableMirrorLabel(input, seen[base], totals[base]));
    }).join('');

    const bar = document.createElement('div');
    bar.className = 'variable-mirror-bar';
    bar.innerHTML = `<div class="variable-mirror-heading">Fill in variables</div>${rows}`;
    body.insertBefore(bar, body.firstChild);

    card.addEventListener('input', (e) => {
        const field = e.target.closest?.('.prompt-input, .variable-mirror-input');
        if (!field || !card.contains(field)) return;
        const index = field.dataset.variableIndex;
        if (index == null || index === '') return;

        const isMirror = field.classList.contains('variable-mirror-input');
        const partner = card.querySelector(
            isMirror
                ? `.prompt-input[data-variable-index="${CSS.escape(index)}"]`
                : `.variable-mirror-input[data-variable-index="${CSS.escape(index)}"]`
        );
        if (!partner || partner === field || partner.textContent === field.textContent) return;
        partner.textContent = field.textContent;
    });
}

// Logic for "Time Ago" formatting
function timeAgo(date) {
    const now = new Date();
    const seconds = Math.floor((now - date) / 1000);

    if (seconds < 60) return "just now";
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} min${minutes > 1 ? 's' : ''} ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} day${days > 1 ? 's' : ''} ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} month${months > 1 ? 's' : ''} ago`;
    const years = Math.floor(months / 12);
    return `${years} year${years > 1 ? 's' : ''} ago`;
}

function toJsDate(value) {
    if (!value) return null;
    if (typeof value.toDate === 'function') return value.toDate();
    if (typeof value.toMillis === 'function') return new Date(value.toMillis());
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Compact age like "2m 3w 2d" (months, weeks, days). Sub-day uses h/min. */
function formatCompactAge(date) {
    const ms = Date.now() - date.getTime();
    if (ms < 0) return '0d';

    const minuteMs = 60 * 1000;
    const hourMs = 60 * minuteMs;
    const dayMs = 24 * hourMs;

    if (ms < dayMs) {
        if (ms < minuteMs) return 'now';
        if (ms < hourMs) return `${Math.max(1, Math.floor(ms / minuteMs))}min`;
        return `${Math.max(1, Math.floor(ms / hourMs))}h`;
    }

    let remainingDays = Math.floor(ms / dayMs);
    const months = Math.floor(remainingDays / 30);
    remainingDays %= 30;
    const weeks = Math.floor(remainingDays / 7);
    const days = remainingDays % 7;

    const parts = [];
    if (months > 0) parts.push(`${months}m`);
    if (weeks > 0) parts.push(`${weeks}w`);
    if (days > 0 || parts.length === 0) parts.push(`${days}d`);
    return parts.join(' ');
}

// --- Input History Logic ---
async function saveInputHistory(promptId, inputs) {
    if (!auth.currentUser) return;
    try {
        await addDoc(collection(db, "prompts", promptId, "history"), {
            inputs: inputs,
            timestamp: serverTimestamp()
        });
        console.log("✅ Input history saved.");
    } catch (err) {
        console.error("❌ Failed to save history:", err);
    }
}

async function openHistoryModal(promptId) {
    currentPromptId = promptId; // Fix: Set currentPromptId so delete works
    historyList.innerHTML = '<div class="text-center"><p>Loading history...</p></div>';
    historyModal.classList.remove('hidden');

    try {
        // Fetch historical entries ordered by timestamp
        const q = query(collection(db, "prompts", promptId, "history"), orderBy("timestamp", "desc"));
        const snapshot = await getDocs(q);
        
        historyList.innerHTML = '';
        if (snapshot.empty) {
            historyList.innerHTML = '<div class="text-center"><p style="color: var(--text-muted);">No history found for this prompt.</p></div>';
            return;
        }

        snapshot.forEach(docSnap => {
            const data = docSnap.data();
            const dateStr = data.timestamp ? timeAgo(data.timestamp.toDate()) : 'Recently';
            const preview = data.inputs.join('\n');
            
            const item = document.createElement('div');
            item.className = 'history-item';
            item.innerHTML = `
                <div class="history-item-info">
                    <span class="history-item-date">${dateStr}</span>
                    <span class="history-item-preview" title="${escapeHTML(preview)}">${escapeHTML(preview)}</span>
                </div>
                <div class="history-item-actions">
                    <button class="history-restore-btn">Restore</button>
                    <button class="history-delete-btn" title="Delete Entry">&times;</button>
                </div>
            `;
            
            item.querySelector('.history-restore-btn').onclick = () => {
                restoreHistory(promptId, data.inputs);
                historyModal.classList.add('hidden');
                showToast("Inputs restored!");
            };
            
            item.querySelector('.history-delete-btn').onclick = (e) => {
                e.stopPropagation();
                historyIdToDelete = docSnap.id;
                historyItemElementToDelete = item;
                historyDeleteModal.classList.remove('hidden');
            };
            
            historyList.appendChild(item);
        });
    } catch (err) {
        console.error("❌ Error fetching history:", err);
        historyList.innerHTML = '<div class="text-center"><p style="color: #f72585;">Error loading history.</p></div>';
    }
}

function restoreHistory(promptId, inputsArr) {
    // Find the card in the feed using data-id
    const card = document.querySelector(`.glass-card[data-id="${promptId}"]`);
    if (!card) return;

    const inputs = card.querySelectorAll('.prompt-body .prompt-input');
    inputs.forEach((input, index) => {
        if (inputsArr[index] !== undefined) {
            input.textContent = inputsArr[index];
        }
    });
    syncVariableMirrors(card);
}

// History Modal Close Handlers
if (closeHistoryModalBtn) {
    closeHistoryModalBtn.onclick = () => historyModal.classList.add('hidden');
}
if (historyModal) {
    historyModal.onclick = (e) => {
        if (e.target === historyModal) historyModal.classList.add('hidden');
    };
}

// History Delete Modal Logic
const closeHistoryDeleteModal = () => {
    historyDeleteModal.classList.add('hidden');
    historyIdToDelete = null;
    historyItemElementToDelete = null;
};

if (closeHistoryDeleteModalBtn) closeHistoryDeleteModalBtn.onclick = closeHistoryDeleteModal;
if (cancelHistoryDeleteBtn) cancelHistoryDeleteBtn.onclick = closeHistoryDeleteModal;
if (confirmHistoryDeleteBtn) {
    confirmHistoryDeleteBtn.onclick = async () => {
        if (!historyIdToDelete || !currentPromptId) return;
        
        try {
            await deleteDoc(doc(db, "prompts", currentPromptId, "history", historyIdToDelete));
            if (historyItemElementToDelete) historyItemElementToDelete.remove();
            if (historyList.children.length === 0) {
                historyList.innerHTML = '<div class="text-center"><p style="color: var(--text-muted);">No history found for this prompt.</p></div>';
            }
            closeHistoryDeleteModal();
            showToast("History entry deleted.");
        } catch (err) {
            console.error("❌ Failed to delete history entry:", err);
            showToast("Failed to delete entry.");
        }
    };
}

if (historyDeleteModal) {
    historyDeleteModal.onclick = (e) => {
        if (e.target === historyDeleteModal) closeHistoryDeleteModal();
    };
}

// --- Draft System ---
let draftTimer = 0;
let lastDraftJSON = '';
let lastDraftKey = '';

function saveDraft() {
    if (isEditing) return; // Don't auto-save while editing existing entries to avoid mess
    clearTimeout(draftTimer);
    draftTimer = 0;

    const draftData = {
        title: document.getElementById('prompt-title').value,
        category: document.getElementById('prompt-category').value,
        bg: document.getElementById('category-bg-color').value,
        text: document.getElementById('category-text-color').value,
        content: document.getElementById('prompt-content').value,
        ...(currentMode === 'product' && {
            price: priceInput.value,
            currency: currencyInput.value,
            imageUrl: productImage.value,
            editedFields: Object.keys(productInputs).filter(key => manuallyEdited.has(productInputs[key])),
            suggestedFields: Object.keys(productInputs).filter(key => suggestedFields.has(productInputs[key]))
        }),
        code: document.getElementById('prompt-code').value,
        codeTitle: promptCodeTitleInput ? promptCodeTitleInput.value : '',
        blocks: collectAdditionalBlocks()
    };

    const key = `prompt_draft_${currentMode}`;
    let payload;
    try {
        payload = JSON.stringify(draftData);
    } catch (err) {
        console.warn('Could not serialize prompt draft', err);
        return;
    }
    if (payload === lastDraftJSON && key === lastDraftKey) return;

    try {
        // Synchronous, and slow on iOS once the prompt is large. Callers debounce
        // this so typing the title does not rewrite the whole paste on every key.
        localStorage.setItem(key, payload);
        lastDraftJSON = payload;
        lastDraftKey = key;
    } catch (err) {
        console.warn('Could not store prompt draft', err);
    }
}

function scheduleDraftSave() {
    if (isEditing) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraft, 600);
}

function flushDraftSave() {
    if (!draftTimer) return;
    clearTimeout(draftTimer);
    saveDraft();
}

function checkAndRestoreDraft() {
    if (isEditing) return;
    
    const draft = localStorage.getItem(`prompt_draft_${currentMode}`);
    if (!draft) return;

    let data;
    try {
        data = JSON.parse(draft);
    } catch (err) {
        console.warn('Ignoring unreadable prompt draft', err);
        clearDraft();
        return;
    }
    if (!data || typeof data !== 'object') {
        clearDraft();
        return;
    }
    // Simple check if draft is empty
    if (!data.imageUrl && !data.price && !data.title && !data.content && !data.code && !data.codeTitle && (!data.blocks || data.blocks.length === 0)) return;
    
    // Auto-restore but maybe we should ask? For now let's just do it.
    document.getElementById('prompt-title').value = data.title;
    document.getElementById('prompt-category').value = data.category;
    document.getElementById('category-bg-color').value = data.bg;
    document.getElementById('category-text-color').value = data.text;
    
    if (data.category) {
        if (knownCategories[data.category]) {
            modalCategorySelect.value = data.category;
            manualCategoryInputs.classList.add('hidden');
        } else {
            modalCategorySelect.value = "";
            manualCategoryInputs.classList.remove('hidden');
        }
    } else {
        modalCategorySelect.value = "";
        manualCategoryInputs.classList.add('hidden');
    }
    
    document.getElementById('prompt-content').value = data.content;
    if (currentMode === 'product') {
        fillProductDetails(data);
        for (const [key, field] of Object.entries(productInputs)) {
            if (data.editedFields?.includes(key)) manuallyEdited.add(field);
            if (data.suggestedFields?.includes(key)) suggestedFields.add(field);
        }
    }
    document.getElementById('prompt-code').value = data.code;
    if (promptCodeTitleInput) promptCodeTitleInput.value = data.codeTitle || '';
    
    if (data.code || data.codeTitle) promptCodeContainer.classList.remove('hidden');
    
    dynamicBlocksContainer.innerHTML = '';
    (data.blocks || []).forEach(b => addDynamicBlock(b.type, b.content, b.title || ''));
    
    updateCounters();
    updateCategoryTagPreview();
    showToast("Restored your draft.");
}

function clearDraft() {
    clearTimeout(draftTimer);
    draftTimer = 0;
    lastDraftJSON = '';
    lastDraftKey = '';
    try {
        localStorage.removeItem(`prompt_draft_${currentMode}`);
    } catch (err) {
        console.warn('Could not clear prompt draft', err);
    }
}

// Listen for inputs to save draft. Debounced so a large paste is not written
// again on every character of the title.
[
    'prompt-title', 'prompt-category', 'prompt-content', 'product-price', 'product-image', 'product-currency', 'prompt-code', 'prompt-code-title'
].forEach(id => {
    document.getElementById(id).addEventListener('input', () => {
        scheduleDraftSave();
    });
});

// Dynamic blocks also need to trigger draft save
dynamicBlocksContainer.addEventListener('input', () => {
    scheduleDraftSave();
});

window.addEventListener('pagehide', flushDraftSave);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushDraftSave();
});

// --- Scroll to Top FAB ---
const scrollBtn = document.createElement('button');
scrollBtn.id = 'scroll-to-top';
scrollBtn.className = 'fab-btn hidden';
scrollBtn.innerHTML = `
    <svg viewBox="0 0 512 512" style="width: 24px; height: 24px;">
        <path fill="currentColor" d="M256 217.9L383 345c9.4 9.4 24.6 9.4 33.9 0 9.4-9.4 9.4-24.6 0-33.9l-144-144c-9.4-9.4-24.6-9.4-33.9 0l-144 144c-9.4 9.4-9.4 24.6 0 33.9 9.4 9.4 24.6 9.4 33.9 0l127.1-127.1z"/>
    </svg>
`;
document.body.appendChild(scrollBtn);

window.addEventListener('scroll', () => {
    if (window.scrollY > 300) {
        scrollBtn.classList.remove('hidden');
    } else {
        scrollBtn.classList.add('hidden');
    }
});

scrollBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
});

// --- Keyboard Shortcut Legend ---
const shortcutModal = document.createElement('div');
shortcutModal.id = 'shortcut-modal';
shortcutModal.className = 'modal-overlay hidden';
shortcutModal.innerHTML = `
    <div class="modal-content glass-card slim-modal">
        <div class="modal-header">
            <h3>Help & Shortcuts</h3>
            <button class="close-btn" id="close-shortcut-modal">&times;</button>
        </div>
        <div class="shortcut-list">
            <div class="shortcut-item"><kbd>Ctrl</kbd> + <kbd>K</kbd> <span>Focus Search</span></div>
            <div class="shortcut-item"><kbd>Shift</kbd> + <kbd>N</kbd> <span>New Entry</span></div>
            <div class="shortcut-item"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> <span>Save Modal</span></div>
            <div class="shortcut-item"><kbd>Esc</kbd> <span>Close Modal</span></div>
            <div class="shortcut-item"><kbd>?</kbd> <span>Open this Help menu</span></div>
        </div>

        <div class="help-section">
            <h4>Search</h4>
            <p class="help-description">
                Search looks through the title, category, prompt, code, and notes. Several words narrow the list. Quotes match an exact phrase. The bar shows how far the scan has got, and each result includes an excerpt when the words are in the text.
            </p>
        </div>

        <div class="help-section">
            <h4>Interactive Variables</h4>
            <p class="help-description">
                Add dynamic placeholders to your prompts or commands. They become editable fields in the text, and the same fields appear at the top when you expand the card. Typing in either place updates the other immediately. Each variable gets its own pair.
            </p>
            
            <div class="variable-type">
                <strong>Named Variables</strong>
                <p>Creates a field with the name as the placeholder.</p>
                <span class="variable-example">Write a story about {{Main Character}}.</span>
            </div>
            
            <div class="variable-type">
                <strong>Anonymous Variables</strong>
                <p>Use 3 or more underscores for a simple blank field.</p>
                <span class="variable-example">Improve this code: ___</span>
            </div>

            <div class="variable-type">
                <strong>Variables with Suggestions</strong>
                <p>Provide multiple options separated by <code>||</code>. Choose from a dropdown list or type a custom input. If left empty, copying the prompt randomly picks one of the suggestions.</p>
                <span class="variable-example">Write a story about a {{Robot||Wizard||Dragon}}.</span>
            </div>
        </div>

        <div class="help-section">
            <h4>Extra Blocks</h4>
            <p class="help-description">
                Text and code blocks can have an optional title. The title shows on the card and is left out of every copy. Expand a prompt to copy an extra block on its own. Negative Prompt adds a titled text field in one click.
            </p>
        </div>
    </div>
`;
document.body.appendChild(shortcutModal);

document.getElementById('close-shortcut-modal').onclick = () => shortcutModal.classList.add('hidden');
shortcutModal.onclick = (e) => { if (e.target === shortcutModal) shortcutModal.classList.add('hidden'); };

// Help Buttons
const headerHelpBtn = document.getElementById('header-help-btn');
const mobileHelpBtn = document.getElementById('mobile-help-btn');

const openHelp = () => {
    toggleMobileMenu(false);
    shortcutModal.classList.remove('hidden');
};

headerHelpBtn?.addEventListener('click', openHelp);
mobileHelpBtn?.addEventListener('click', openHelp);


// Add shortcut for New Prompt
window.addEventListener('keydown', (e) => {
    if (e.shiftKey && e.key === 'N' && addPromptModal.classList.contains('hidden')) {
        e.preventDefault();
        openModalBtn.click();
    }
    if (e.key === '?' && !e.ctrlKey && !e.metaKey && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        shortcutModal.classList.remove('hidden');
    }
});

// Dynamic Custom Auto-Archive Display Update Logic
function updateAutoArchiveDisplay() {
    if (!autoArchiveSelect) return;
    const isCustom = autoArchiveSelect.value === 'custom';
    if (!isCustom) {
        if (autoArchiveDisplay) {
            autoArchiveDisplay.classList.add('hidden');
            autoArchiveDisplay.textContent = '';
        }
        if (autoArchiveCustomInputs) autoArchiveCustomInputs.classList.add('hidden');
        return;
    }

    if (autoArchiveCustomInputs) autoArchiveCustomInputs.classList.remove('hidden');
    const val = parseInt(autoArchiveValueInput?.value) || 1;
    const unit = autoArchiveUnitSelect?.value || 'days';
    
    const now = new Date();
    if (unit === 'days') now.setDate(now.getDate() + val);
    else if (unit === 'weeks') now.setDate(now.getDate() + val * 7);
    else if (unit === 'months') now.setMonth(now.getMonth() + val);
    else if (unit === 'years') now.setFullYear(now.getFullYear() + val);
    
    if (autoArchiveDisplay) {
        autoArchiveDisplay.textContent = `Auto-archives on ${now.toLocaleDateString()} at ${now.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}`;
        autoArchiveDisplay.classList.remove('hidden');
    }
}

// Attach Auto-Archive Listeners
if (autoArchiveSelect) autoArchiveSelect.addEventListener('change', updateAutoArchiveDisplay);
if (autoArchiveValueInput) autoArchiveValueInput.addEventListener('input', updateAutoArchiveDisplay);
if (autoArchiveUnitSelect) autoArchiveUnitSelect.addEventListener('change', updateAutoArchiveDisplay);

// --- Variable Suggestions Event Delegation ---
document.addEventListener('click', (e) => {
    // Toggle menu visibility
    const toggle = e.target.closest('.suggestions-toggle');
    if (toggle) {
        e.stopPropagation();
        const wrapper = toggle.closest('.prompt-variable-wrapper');
        const menu = wrapper.querySelector('.suggestions-menu');
        
        // Close all other menus
        document.querySelectorAll('.suggestions-menu:not(.hidden)').forEach(m => {
            if (m !== menu) m.classList.add('hidden');
        });

        menu.classList.toggle('hidden');
        return;
    }
    
    // Select an option
    const suggestionItem = e.target.closest('.suggestion-item');
    if (suggestionItem) {
        e.stopPropagation();
        const wrapper = suggestionItem.closest('.prompt-variable-wrapper');
        const input = wrapper.querySelector('.prompt-input, .variable-mirror-input');
        
        input.textContent = suggestionItem.textContent;
        // Trigger input event for any auto-resize or counters if applicable
        input.dispatchEvent(new Event('input', { bubbles: true }));
        
        wrapper.querySelector('.suggestions-menu').classList.add('hidden');
        return;
    }
    
    // Close menus if clicking outside
    document.querySelectorAll('.suggestions-menu:not(.hidden)').forEach(m => {
        m.classList.add('hidden');
    });
});