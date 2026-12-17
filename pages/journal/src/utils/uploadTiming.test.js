import test from 'node:test';
import assert from 'node:assert/strict';
import { updatePhotoDuration, uploadEstimate } from './uploadTiming.js';

test('waits for a timed photo and then weights the latest result most heavily', () => {
    assert.deepEqual(uploadEstimate({ index: 0, total: 16, photoMs: null }, 500), {
        fraction: 0, eta: 'Estimating…'
    });
    const first = updatePhotoDuration(null, 4000);
    assert.equal(first, 4000);
    const second = updatePhotoDuration(first, 2000);
    assert.equal(second, 3000);
    assert.equal(updatePhotoDuration(second, 1000), 2000);
    assert.equal(updatePhotoDuration(second, 0), second);
});

test('counts down across a full batch and includes time spent on the current photo', () => {
    const batch = { index: 1, total: 16, photoMs: 5000 };
    assert.equal(uploadEstimate(batch, 0).eta, '~1m 15s left');
    assert.deepEqual(uploadEstimate(batch, 2500), { fraction: 1.5 / 16, eta: '~1m 13s left' });
    assert.equal(uploadEstimate({ ...batch, index: 4 }, 0).eta, '~1m left');
});

test('a slow final photo stays below completion until the saving stage', () => {
    const last = { index: 3, total: 4, photoMs: 2000 };
    assert.equal(uploadEstimate(last, 2000).eta, 'Finishing…');
    const delayed = uploadEstimate(last, 10000);
    assert.equal(delayed.eta, 'Recalculating…');
    assert.ok(delayed.fraction < 1);
    assert.deepEqual(uploadEstimate({ index: 4, total: 4 }, 0), { fraction: 1, eta: '' });
});
