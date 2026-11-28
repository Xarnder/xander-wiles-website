const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCSV } = require('../../pages/Batch_Image_Manger/batch-data.js');

test('CSV mapping accepts BOM, CRLF, quoted commas, escaped quotes, and multiline fields', () => {
    assert.deepEqual(parseCSV('\uFEFFID,Name,Category\r\n1,"Beach, dusk","Trips/Coast"\r\n2,"Say ""hello""","One\nTwo"\r\n\r\n'), [
        ['ID', 'Name', 'Category'], ['1', 'Beach, dusk', 'Trips/Coast'], ['2', 'Say "hello"', 'One\nTwo']
    ]);
});

test('malformed quotes cannot silently remap a batch', () => {
    assert.throws(() => parseCSV('ID,Name,Category\n1,"unclosed,Folder'), /not closed/);
    assert.throws(() => parseCSV('ID,Name,Category\n1,broken"quote,Folder'), /Unexpected quote/);
    assert.throws(() => parseCSV('ID,Name,Category\n1,"name"junk,Folder'), /Unexpected text/);
    assert.deepEqual(parseCSV(' \n\r\n'), []);
});
