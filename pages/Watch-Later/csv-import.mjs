import { collection, query, where, getDocs, doc, setDoc, runTransaction, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
import { isOwner, TIERS, PUBLIC_COLLECTION } from './recommendations-model.mjs';
import { getMediaMetadata } from './media-metadata.mjs';
import { MAX_CSV_BYTES, readMediaCSV, planImport, importPayload, mediaKey } from './csv-import-model.mjs';

export function mountCsvImport({ db, getUser, defaultDestination }) {
    document.body.insertAdjacentHTML('beforeend', `<dialog id="csv-import-dialog" class="watch-editor csv-import" aria-labelledby="csv-import-title">
        <form id="csv-import-form">
            <div class="dialog-heading"><div><p class="eyebrow">OWNER IMPORT</p><h2 id="csv-import-title">Import a CSV</h2></div>
                <button id="csv-close" type="button" class="close-button" aria-label="Close CSV import">×</button></div>
            <p class="form-intro">Choose a section and tier, then review your titles before importing. Posters are found automatically.</p>
            <label>Section<select id="csv-destination"><option value="movie">Film recommendations · public</option><option value="tv">TV recommendations · public</option><option value="private">Personal watch later · private</option></select></label>
            <p id="csv-visibility" class="csv-visibility"></p>
            <label>Tier<select id="csv-tier" required></select></label>
            <label>CSV file<input id="csv-file" type="file" accept=".csv,text/csv" required aria-describedby="csv-file-help"></label>
            <small id="csv-file-help">IMDb exports or a CSV with Title, Year, Genres and Title Type. Up to 1,000 titles / 5 MB. YouTube links are optional: titles open a YouTube search.</small>
            <p id="csv-status" role="status" aria-live="polite">Choose a CSV to preview.</p>
            <div id="csv-preview" class="csv-preview" hidden></div>
            <details id="csv-issues" hidden><summary>Rows that need attention</summary><ul></ul></details>
            <p id="csv-error" class="error-message" role="alert" hidden></p>
            <progress id="csv-progress" max="1" value="0" hidden aria-label="Import progress"></progress>
            <div class="form-actions"><button id="csv-stop" type="button" hidden>Stop import</button><button id="csv-submit" type="submit" class="primary-button" disabled>Import titles</button></div>
        </form></dialog>`);
    const $ = id => document.getElementById(id);
    const dialog = $('csv-import-dialog'), form = $('csv-import-form');
    let parsed = null, existing = [], busy = false, stop = false, revision = 0, prepared = false;
    const controls = [];
    for (const parent of [document.querySelector('#owner-toolbar, #private-add-toolbar'), document.querySelector('#recommendation-form .form-actions')]) {
        if (!parent) continue;
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'csv-open quiet-button'; button.textContent = 'Import CSV';
        button.onclick = open; parent.append(button); controls.push(button);
    }
    function error(message = '') { $('csv-error').hidden = !message; $('csv-error').textContent = message; }
    function assertOwner(uid) {
        if (!isOwner(getUser()) || getUser().uid !== uid) throw new Error('Sign in as the owner again before importing.');
    }
    function setBusy(value) {
        busy = value;
        for (const id of ['csv-destination', 'csv-tier', 'csv-file', 'csv-close']) $(id).disabled = value;
        $('csv-submit').disabled = value || !prepared;
        $('csv-stop').hidden = !value;
        $('csv-stop').disabled = false;
    }
    async function readDestination(destination, uid) {
        // Private records are read only after the owner explicitly selects this destination.
        const ref = collection(db, destination === 'private' ? 'watches' : PUBLIC_COLLECTION);
        const snapshot = await getDocs(destination === 'private' ? query(ref, where('uid', '==', uid)) : ref);
        const tiers = destination === 'private'
            ? (await getDocs(query(collection(db, 'tiers'), where('uid', '==', uid)))).docs
                .map(record => ({ ...record.data(), id: record.id })).sort((a, b) => (a.order || 0) - (b.order || 0))
            : TIERS;
        return { existing: snapshot.docs.map(record => ({ ...record.data(), id: record.id })), tiers };
    }
    function preview() {
        $('csv-preview').replaceChildren();
        $('csv-preview').hidden = !parsed;
        $('csv-issues').hidden = !parsed?.errors.length;
        $('csv-issues').querySelector('ul').replaceChildren(...(parsed?.errors || []).map(message => {
            const li = document.createElement('li'); li.textContent = message; return li;
        }));
        const plan = planImport(parsed?.items || [], existing, $('csv-destination').value);
        $('csv-submit').disabled = busy || !prepared || !plan.selected.length || !$('csv-tier').value;
        $('csv-submit').textContent = `Import ${plan.selected.length} ${plan.selected.length === 1 ? 'title' : 'titles'}`;
        if (!parsed) return;
        $('csv-status').textContent = `${plan.selected.length} ready · ${plan.duplicates} duplicates skipped · ${plan.otherType} in another media section · ${parsed.errors.length} invalid rows`;
        for (const item of plan.selected.slice(0, 30)) {
            const line = document.createElement('p');
            line.textContent = [item.title, item.year, item.type === 'tv' ? 'TV' : 'Film'].filter(Boolean).join(' · ');
            $('csv-preview').append(line);
        }
        if (plan.selected.length > 30) {
            const more = document.createElement('p'); more.textContent = `And ${plan.selected.length - 30} more titles…`; $('csv-preview').append(more);
        }
    }
    async function prepare() {
        const attempt = ++revision, uid = getUser()?.uid, destination = $('csv-destination').value;
        prepared = false; error(); $('csv-submit').disabled = true;
        $('csv-progress').hidden = true;
        $('csv-tier').replaceChildren();
        $('csv-visibility').textContent = destination === 'private'
            ? 'Only you can see these titles. Movies and TV shows keep their own sections.'
            : 'These recommendations will be visible to everyone. Only matching films or TV shows from the CSV will be imported.';
        $('csv-status').textContent = 'Loading this section…';
        try {
            assertOwner(uid);
            const data = await readDestination(destination, uid);
            if (attempt !== revision || !dialog.open) return;
            assertOwner(uid); existing = data.existing;
            for (const tier of data.tiers) $('csv-tier').add(new Option(destination === 'private' ? tier.name : `${tier.id} · ${tier.name}`, tier.id));
            if (destination !== 'private') $('csv-tier').value = 'A';
            if (!data.tiers.length) throw new Error('Open your private watch list first to set up its tiers, then import again.');
            prepared = true; $('csv-status').textContent = 'Choose a CSV to preview.'; preview();
        } catch (cause) {
            if (attempt !== revision) return;
            error(cause.code ? 'Couldn’t load this section. Close the dialog and try again.' : cause.message);
        }
    }
    function open() {
        if (!isOwner(getUser()) || busy) return;
        document.getElementById('recommendation-editor')?.close();
        parsed = null; existing = []; form.reset(); error();
        $('csv-progress').hidden = true; $('csv-preview').hidden = true; $('csv-issues').hidden = true;
        $('csv-destination').value = defaultDestination();
        dialog.showModal(); $('csv-destination').focus(); prepare();
    }
    $('csv-file').addEventListener('change', async () => {
        const file = $('csv-file').files[0]; parsed = null; error(); preview();
        $('csv-progress').hidden = true;
        if (!file) { $('csv-status').textContent = 'Choose a CSV to preview.'; return; }
        try {
            if (file.size > MAX_CSV_BYTES) throw new Error('Choose a CSV smaller than 5 MB.');
            const text = await file.text();
            if (!dialog.open || $('csv-file').files[0] !== file || !isOwner(getUser())) return;
            parsed = readMediaCSV(text); preview();
        } catch (cause) { error(cause.message); }
    });
    $('csv-destination').addEventListener('change', prepare);
    $('csv-tier').addEventListener('change', preview);
    $('csv-close').onclick = () => dialog.close();
    dialog.addEventListener('close', () => { revision++; parsed = null; existing = []; prepared = false; });
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    $('csv-stop').onclick = () => { stop = true; $('csv-stop').disabled = true; $('csv-status').textContent = 'Stopping when the current request finishes…'; };
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (busy || !prepared || !parsed || !isOwner(getUser())) return;
        const uid = getUser().uid, destination = $('csv-destination').value, tier = $('csv-tier').value;
        setBusy(true); error(); stop = false;
        let saved = 0, noPoster = 0, skipped = 0, total = 0, failure = '';
        try {
            // Refresh duplicates and tier existence immediately before writing.
            const fresh = await readDestination(destination, uid);
            assertOwner(uid);
            if (!fresh.tiers.some(entry => entry.id === tier)) throw new Error('That tier no longer exists. Choose another tier.');
            existing = fresh.existing;
            const plan = planImport(parsed.items, existing, destination); total = plan.selected.length;
            let rank = existing.filter(item => item.tier === tier).reduce((max, item) => Math.max(max, Number(item.rank) || 0), -1) + 1;
            if (rank + total > 10000) throw new Error('This tier has reached its position limit. Choose another tier.');
            $('csv-progress').hidden = false; $('csv-progress').max = total || 1; $('csv-progress').value = 0;
            for (const item of plan.selected) {
                if (stop) break;
                assertOwner(uid);
                $('csv-status').textContent = `Finding poster and importing ${saved + skipped + 1} of ${total}: ${item.title}`;
                const metadata = await getMediaMetadata(item.title, item);
                assertOwner(uid);
                if (stop) break;
                const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${destination === 'private' ? uid : 'public'}:${mediaKey(item)}`));
                const id = 'csv-' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
                const ref = doc(db, destination === 'private' ? 'watches' : PUBLIC_COLLECTION, id);
                const payload = importPayload(item, { destination, tier, rank, uid, metadata });
                let created = false;
                if (destination === 'private') {
                    // Private rules cannot read a missing document. Use the UID-scoped
                    // preflight and a stable ID so retries cannot create extra copies.
                    if (!existing.some(entry => entry.id === id)) {
                        assertOwner(uid);
                        await setDoc(ref, payload);
                        created = true;
                    }
                } else {
                    created = await runTransaction(db, async transaction => {
                        const prior = await transaction.get(ref);
                        assertOwner(uid);
                        if (prior.exists()) return false;
                        transaction.set(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
                        return true;
                    });
                }
                existing.push({ ...payload, id }); rank++;
                if (created) { saved++; if (!metadata.omdbPoster) noPoster++; } else skipped++;
                $('csv-progress').value = saved + skipped;
            }
        } catch (cause) {
            failure = cause.code ? 'The import stopped because a save failed. Check your connection and owner sign-in, then retry; saved titles will be skipped.' : cause.message;
        } finally {
            setBusy(false);
            if (dialog.open && isOwner(getUser()) && getUser().uid === uid) {
                preview();
                $('csv-status').textContent = `${stop || failure ? 'Stopped. ' : ''}${saved} of ${total} new titles imported${skipped ? `; ${skipped} already saved` : ''}.${noPoster ? ` ${noPoster} saved with a placeholder because a poster was unavailable.` : ''} ${saved ? 'Your chosen section has been updated.' : ''}`;
                error(failure);
            }
        }
    });
    return {
        syncOwner() {
            controls.forEach(button => { button.hidden = !isOwner(getUser()); });
            if (!isOwner(getUser())) { stop = true; revision++; dialog.close(); parsed = null; existing = []; prepared = false; }
        },
    };
}
