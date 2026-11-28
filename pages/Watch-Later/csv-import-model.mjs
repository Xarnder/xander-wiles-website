import { recommendationPayload, safeImageUrl, youtubeSearchUrl } from './recommendations-model.mjs';

export const MAX_CSV_BYTES = 5 * 1024 * 1024;
export const MAX_CSV_ROWS = 1000;

// RFC 4180 fields, including escaped quotes, embedded newlines and a UTF-8 BOM.
export function parseCSV(text) {
    if (text.length > MAX_CSV_BYTES) throw new Error('Choose a CSV smaller than 5 MB.');
    text = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], value = '', quoted = false, closed = false;
    const field = () => { row.push(value); value = ''; closed = false; };
    const finish = () => {
        field();
        if (row.some(cell => cell.trim())) rows.push(row);
        row = [];
        if (rows.length > MAX_CSV_ROWS + 1) throw new Error('Import up to 1,000 titles at a time.');
    };
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (quoted) {
            if (char === '"' && text[i + 1] === '"') { value += '"'; i++; }
            else if (char === '"') { quoted = false; closed = true; }
            else value += char;
        } else if (char === ',') field();
        else if (char === '\n' || char === '\r') {
            if (char === '\r' && text[i + 1] === '\n') i++;
            finish();
        } else if (char === '"' && !value && !closed) quoted = true;
        else if (char === '"' || (closed && char.trim())) throw new Error('The CSV contains a misplaced quote. Export it again and retry.');
        else if (!closed) value += char;
    }
    if (quoted) throw new Error('The CSV ends inside a quoted field. Export it again and retry.');
    if (row.length || value || closed) finish();
    return rows;
}

const normalized = value => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const headerKey = value => normalized(value).replace(/[^a-z0-9]/g, '');
export const mediaKey = item => JSON.stringify([normalized(item.title || item.movieTitle), item.year || '', item.type || 'movie']);
export function sameMedia(a, b) {
    if (a.imdbId && b.imdbId) return a.imdbId === b.imdbId;
    return normalized(a.title || a.movieTitle) === normalized(b.title || b.movieTitle)
        && (a.type || 'movie') === (b.type || 'movie')
        && (!a.year || !b.year || String(a.year) === String(b.year));
}

export function readMediaCSV(text) {
    const [headers, ...rows] = parseCSV(text);
    if (!headers) throw new Error('This CSV is empty.');
    const keys = headers.map(headerKey);
    if (new Set(keys).size !== keys.length) throw new Error('The CSV contains duplicate column headings.');
    const index = (...names) => names.map(headerKey).map(name => keys.indexOf(name)).find(i => i >= 0) ?? -1;
    const titleIndex = index('Title', 'Movie Title', 'Name', 'Original Title');
    if (titleIndex < 0) throw new Error('Include a Title column (IMDb exports are supported).');
    const items = [], errors = [];
    rows.forEach((row, i) => {
        const get = (...names) => String(row[index(...names)] || '').trim();
        const title = (row[titleIndex] || '').trim();
        const rawType = headerKey(get('Title Type', 'Type', 'Media Type'));
        let type = 'movie';
        if (/^(tv|television|series|miniseries|tvepisode|tvseries|tvminiseries|tvshow|tvshort|tvspecial|episode)$/.test(rawType)) type = 'tv';
        else if (rawType && !['movie', 'film', 'feature', 'featurefilm', 'tvmovie', 'short', 'video', 'documentary'].includes(rawType)) {
            errors.push(`Row ${i + 2}: unsupported title type “${get('Title Type', 'Type', 'Media Type')}”.`); return;
        }
        const year = get('Year', 'Release Year').match(/^\d{4}/)?.[0] || '';
        const imdbId = get('Const', 'IMDb ID', 'tconst').match(/^tt\d{7,10}$/)?.[0]
            || get('URL', 'IMDb URL').match(/^https?:\/\/(?:www\.)?imdb\.com\/title\/(tt\d{7,10})(?:\/|$)/)?.[1] || '';
        const item = { title, type, year, imdbId, genre: get('Genres', 'Genre'), note: get('Description', 'Notes', 'Note') };
        try {
            if (row.length !== headers.length) throw new Error('The number of columns does not match the headings.');
            // Apply the same constraints as the public editor before allowing any writes.
            recommendationPayload({ ...item, tier: 'A', rank: 0 }, { requireTrailer: false });
            items.push(item);
        } catch (error) { errors.push(`Row ${i + 2}: ${error.message}`); }
    });
    if (!rows.length) throw new Error('The CSV has headings but no titles.');
    return { items, errors, total: rows.length };
}

export function planImport(items, existing, destination) {
    const wanted = destination === 'private' ? null : destination;
    const selected = [], seen = [...existing];
    let duplicates = 0, otherType = 0;
    for (const item of items) {
        if (wanted && item.type !== wanted) { otherType++; continue; }
        if (seen.some(entry => sameMedia(entry, item))) { duplicates++; continue; }
        selected.push(item); seen.push(item);
    }
    return { selected, duplicates, otherType };
}

export function importPayload(item, { destination, tier, rank, uid, metadata = {} }) {
    const imageUrl = safeImageUrl(metadata.omdbPoster);
    const common = { ...item, tier, rank, imageUrl, trailerUrl: '' };
    if (destination !== 'private') return recommendationPayload(common, { requireTrailer: false });
    return {
        uid, movieTitle: item.title, type: item.type, year: item.year, genre: item.genre,
        note: item.note, imdbId: item.imdbId, tier, rank, imageUrl, thumb: imageUrl,
        url: youtubeSearchUrl(item), watchStatus: 'first-watch', watchWith: '',
        watched: false, watchedAt: null, timestamp: Date.now(),
        imdbScore: metadata.imdbScore || 'N/A', rtScore: metadata.rtScore || 'N/A',
    };
}
