import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { extractProduct, storeUrl } from '../../api/product-preview.js';

const page = 'https://store.example/products/desk';

test('reads a Product in a JSON-LD graph and resolves its relative image', () => {
    const html = `<title>Store</title><script type="application/ld+json">invalid</script>
        <script type="application/ld+json">{"@graph":[{"@type":"WebSite"},
        {"@type":"Product","name":"Oak desk","image":[{"url":"../desk.png"}],
        "offers":[{"price":"1,250.99","priceCurrency":"USD"}]}]}</script>`;
    assert.deepEqual(extractProduct(html, page), {
        title: 'Oak desk', imageUrl: 'https://store.example/desk.png', price: 1250.99, currency: 'USD'
    });
});

test('uses social metadata, decodes entities and handles decimal commas', () => {
    const html = `<meta content="Desk &amp; chair" property="og:title">
        <meta property="og:image" content="//img.example/p.jpg">
        <meta property="product:price:amount" content="1.299,95">
        <meta property="product:price:currency" content="eur">`;
    assert.deepEqual(extractProduct(html, page), {
        title: 'Desk & chair', imageUrl: 'https://img.example/p.jpg', price: 1299.95, currency: 'EUR'
    });
});

test('distinguishes missing prices from free products and ignores non-web images', () => {
    const html = '<title>Chair</title><meta property="og:image" content="data:image/png,abc">';
    assert.deepEqual(extractProduct(html, page), { title: 'Chair', imageUrl: '', price: null, currency: '' });
    assert.equal(extractProduct(html + '<meta itemprop="price" content="0">', page).price, 0);
});

test('limits store and redirect addresses to ordinary web URLs', () => {
    for (const url of ['file:///etc/', 'http://127.0.0.1', 'http://[::1]', 'http://localhost',
        'https://secret@shop.example', 'https://shop.example:9000']) {
        assert.throws(() => storeUrl(url, page));
    }
    assert.equal(storeUrl('/shop', page).href, 'https://store.example/shop');
});

test('rejects unauthenticated lookups', async () => {
    let status;
    await handler({ method: 'POST', headers: {}, body: { url: page } },
        { writeHead(code) { status = code; }, end() {} });
    assert.equal(status, 401);
});
