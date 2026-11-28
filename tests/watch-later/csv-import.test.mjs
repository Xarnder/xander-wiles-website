import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, readMediaCSV, planImport, importPayload, sameMedia } from '../../pages/Watch-Later/csv-import-model.mjs';
import { youtubeSearchUrl, isYoutubeSearch, recommendationPayload } from '../../pages/Watch-Later/recommendations-model.mjs';
import { getMediaMetadata } from '../../pages/Watch-Later/media-metadata.mjs';

test('IMDb CSV handles BOM, CRLF, commas, escaped quotes, multiline notes and mixed TV types', () => {
    const csv = '\uFEFFPosition,Const,Title,Title Type,Year,Genres,Description,YouTube Trailer URL\r\n'
        + '1,tt1234567,"Crazy, Stupid, Love.",Movie,2011,"Comedy, Drama","First line\nSecond ""quoted"" line",https://youtube.com/results?search_query=test\r\n'
        + '2,tt2345678,A series,TV Mini Series,2020–2024,Drama,,\r\n'
        + '3,tt3456789,An episode,TV Episode,2022,,,\r\n';
    const result = readMediaCSV(csv);
    assert.equal(result.total, 3); assert.equal(result.errors.length, 0);
    assert.equal(result.items[0].title, 'Crazy, Stupid, Love.');
    assert.equal(result.items[0].note, 'First line\nSecond "quoted" line');
    assert.equal(result.items[1].year, '2020');
    assert.deepEqual(result.items.map(item => item.type), ['movie', 'tv', 'tv']);
    assert.equal(planImport(result.items, [], 'movie').selected.length, 1);
    assert.equal(planImport(result.items, [], 'tv').selected.length, 2);
    assert.equal(planImport(result.items, [], 'private').selected.length, 3);
});

test('bad CSV and oversized imports fail before writing; malformed rows are reported', () => {
    for (const csv of ['', 'Name,Title\n', 'URL\nhttps://example.com', 'Title,Title\nA,B', 'Title\n"unfinished', 'Title\n"closed"oops']) {
        assert.throws(() => readMediaCSV(csv));
    }
    assert.throws(() => parseCSV('Title\n' + 'a\n'.repeat(1001)), /1,000/);
    assert.throws(() => parseCSV('x'.repeat(5 * 1024 * 1024 + 1)), /5 MB/);
    const result = readMediaCSV('Title,Type\n,Movie\nGood,Movie\nWrong,Video Game\nExtra,Movie,column');
    assert.equal(result.items.length, 1); assert.equal(result.errors.length, 3);
});

test('duplicates are skipped across tiers while distinct years and media types remain', () => {
    const items = readMediaCSV('Title,Year,Type\n Dune ,2021,Movie\nDUNE,2021,Movie\nDune,1984,Movie\nDune,2021,TV Series').items;
    const plan = planImport(items, [{ movieTitle: 'Dune', year: '2021', type: 'movie', tier: 'elsewhere' }], 'private');
    assert.equal(plan.duplicates, 2); assert.equal(plan.selected.length, 2);
    assert.equal(sameMedia({ title: 'Localized name', imdbId: 'tt1234567' }, { title: 'Original', imdbId: 'tt1234567' }), true);
});

test('public imports use the rule-compatible allowlist and private imports remain scoped', () => {
    const item = readMediaCSV('Title,Year,Const,Description\nA film,2020,tt1234567,A note').items[0];
    const options = { tier: 'A', rank: 2, uid: 'owner', metadata: { omdbPoster: 'https://example.com/poster.jpg', imdbScore: '8.0' } };
    const publicRecord = importPayload({ ...item, watchWith: 'Private friend' }, { ...options, destination: 'movie' });
    assert.equal(publicRecord.imageUrl, options.metadata.omdbPoster); assert.equal(publicRecord.trailerUrl, '');
    assert.equal(publicRecord.uid, undefined); assert.equal(publicRecord.watchWith, undefined); assert.equal(publicRecord.imdbId, undefined);
    assert.deepEqual(recommendationPayload(publicRecord, { requireTrailer: false }), publicRecord);
    const personal = importPayload(item, { ...options, destination: 'private' });
    assert.equal(personal.uid, 'owner'); assert.equal(personal.imdbId, 'tt1234567');
    assert.equal(personal.watched, false); assert.equal(personal.thumb, options.metadata.omdbPoster);
    assert.equal(new URL(personal.url).searchParams.get('search_query'), 'A film 2020 movie');
});

test('YouTube searches safely encode names and search URLs normalize without rule changes', () => {
    const item = { title: 'A & B / "quotes"', year: '2022', type: 'tv' };
    const url = youtubeSearchUrl(item);
    assert.equal(new URL(url).searchParams.get('search_query'), 'A & B / "quotes" 2022 TV show');
    assert.equal(isYoutubeSearch(url), true);
    assert.equal(isYoutubeSearch('https://youtube.com.evil.com/results?search_query=test'), false);
    assert.equal(recommendationPayload({ ...item, tier: 'S', rank: 0, trailerUrl: url }).trailerUrl, '');
});

test('metadata uses IMDb IDs, falls back to type/year search, caches success and tolerates outages', async () => {
    const original = globalThis.fetch, requests = [];
    globalThis.fetch = async url => {
        requests.push(new URL(url));
        return { ok: true, json: async () => ({ Response: 'True', Poster: 'https://example.com/a.jpg', imdbRating: '8.0' }) };
    };
    try {
        const result = await getMediaMetadata('Example', { imdbId: 'tt7654321', type: 'tv' });
        assert.equal(requests[0].searchParams.get('i'), 'tt7654321');
        assert.equal(requests[0].searchParams.has('t'), false); assert.equal(result.omdbPoster, 'https://example.com/a.jpg');
        await getMediaMetadata('Example', { imdbId: 'tt7654321' }); assert.equal(requests.length, 1);
        await getMediaMetadata('Example', { type: 'tv', year: '2025' });
        assert.equal(requests[1].searchParams.get('type'), 'series'); assert.equal(requests[1].searchParams.get('y'), '2025');
        globalThis.fetch = async () => { throw new Error('offline'); };
        assert.equal((await getMediaMetadata('Missing')).omdbPoster, '');
    } finally { globalThis.fetch = original; }
});
