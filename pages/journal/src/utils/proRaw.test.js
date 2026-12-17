import test from 'node:test';
import assert from 'node:assert/strict';
import { isDng, isPhotoFile, readProRaw } from './proRaw.js';

// TIFF metadata like an iPhone's first directory. A large gap stands in for
// ProRAW processing metadata between the header and the rendered JPEG.
function sample({ littleEndian = false, length = 4, signature = 0xff } = {}) {
    const offset = 300000;
    const bytes = new Uint8Array(offset + 4);
    const view = new DataView(bytes.buffer);
    const short = (at, value) => view.setUint16(at, value, littleEndian);
    const long = (at, value) => view.setUint32(at, value, littleEndian);
    short(0, littleEndian ? 0x4949 : 0x4d4d);
    short(2, 42);
    long(4, 8);
    const fields = [[256, 4032], [257, 3024], [273, offset], [274, 6], [279, length]];
    short(8, fields.length);
    fields.forEach(([tag, value], index) => {
        const at = 10 + 12 * index;
        short(at, tag);
        short(at + 2, tag === 274 ? 3 : 4);
        long(at + 4, 1);
        (tag === 274 ? short : long)(at + 8, value);
    });
    bytes.set([signature, 0xd8, 0xff, 0xd9], offset);
    return new File([bytes], 'IMG_1234.DNG');
}

test('accepts ProRAW by filename or MIME type, including untyped drops', () => {
    assert.ok(isPhotoFile(sample()));
    assert.ok(isDng(new File([], 'photo', { type: 'image/x-adobe-dng' })));
    assert.ok(isDng(new File([], 'photo.dng', { type: 'application/octet-stream' })));
    assert.equal(isDng(new File([], 'photo.jpg', { type: 'image/jpeg' })), false);
    assert.equal(isPhotoFile(new File([], 'photo.dng.txt')), false);
});

test('reads the JPEG past the header without buffering the complete DNG', async () => {
    for (const littleEndian of [false, true]) {
        const file = sample({ littleEndian });
        file.arrayBuffer = () => assert.fail('read entire RAW file');
        const { jpeg, width, height, orientation } = await readProRaw(file);
        assert.deepEqual([width, height, orientation], [4032, 3024, 6]);
        assert.equal(jpeg.type, 'image/jpeg');
        assert.equal(jpeg.size, 4);
    }
});

test('rejects truncated or unsupported previews before decoding', async () => {
    await assert.rejects(readProRaw(sample({ length: 1000 })), /invalid ProRAW/);
    await assert.rejects(readProRaw(sample({ signature: 0 })), /Unsupported ProRAW/);
    await assert.rejects(readProRaw(new File([], 'empty.dng')));
});
