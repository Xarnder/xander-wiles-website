import { safeImageUrl } from './recommendations-model.mjs';

// The existing Watch Later OMDb integration; IMDb IDs disambiguate CSV titles.
const OMDB_KEY = '6fda8b50';
const cache = new Map();
export async function getMediaMetadata(title, { imdbId, type, year } = {}) {
    const params = new URLSearchParams({ apikey: OMDB_KEY });
    if (/^tt\d{7,10}$/.test(imdbId || '')) params.set('i', imdbId);
    else {
        params.set('t', title);
        if (type) params.set('type', type === 'tv' ? 'series' : 'movie');
        if (year) params.set('y', year);
    }
    const key = params.toString();
    if (cache.has(key)) return cache.get(key);
    try {
        const response = await fetch(`https://www.omdbapi.com/?${params}`, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error('Metadata unavailable');
        const data = await response.json();
        if (data.Response !== 'True') throw new Error('Title not found');
        const result = {
            imdbScore: data.imdbRating || 'N/A',
            rtScore: data.Ratings?.find(r => r.Source === 'Rotten Tomatoes')?.Value || 'N/A',
            omdbPoster: safeImageUrl(data.Poster),
        };
        cache.set(key, result);
        return result;
    } catch {
        // A failed lookup must never discard a title or block an import.
        return { imdbScore: 'N/A', rtScore: 'N/A', omdbPoster: '' };
    }
}
