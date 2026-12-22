import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { lookup } from 'node:dns';
import { isIP } from 'node:net';
import { Parser } from 'htmlparser2';
import ipaddr from 'ipaddr.js';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const project = process.env.PUBLIC_PROMPT_FIREBASE_PROJECT_ID || 'xanders-prompt-manager';

export function storeUrl(value, base) {
    if (typeof value !== 'string' || !value.trim() || value.length > 8192) throw Error('Invalid URL');
    const url = new URL(value, base);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
        !url.hostname.includes('.') || isIP(url.hostname) || url.hostname.startsWith('[')) {
        throw Error('Invalid store address');
    }
    return url;
}

// Check the address used by the socket itself, including on each redirect.
function publicLookup(host, options, callback) {
    lookup(host, { family: 4 }, (err, address) => {
        if (err) return callback(err);
        if (ipaddr.parse(address).range() !== 'unicast') return callback(Error('Non-public address'));
        callback(null, address, 4);
    });
}

async function readProduct(url, signal, redirects = 0) {
    const get = url.protocol === 'https:' ? httpsGet : httpGet;
    const response = await new Promise((resolve, reject) => {
        get(url, {
            agent: false, family: 4, lookup: publicLookup, signal,
            headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'ProductPreview/1.0' }
        }, resolve).on('error', reject);
    });
    try {
        if ([301, 302, 303, 307, 308].includes(response.statusCode) && redirects < 4) {
            return readProduct(storeUrl(response.headers.location, url), signal, redirects + 1);
        }
        if (response.statusCode !== 200 || !/^(text\/html|application\/xhtml\+xml)\b/i.test(response.headers['content-type'])) {
            throw Error('No product page');
        }
        const chunks = [];
        let remaining = 3 * 1024 * 1024;
        for await (const chunk of response) {
            chunks.push(chunk.subarray(0, remaining));
            remaining -= chunk.length;
            if (remaining <= 0) break;
        }
        return extractProduct(Buffer.concat(chunks).toString('utf8'), url);
    } finally {
        response.destroy();
    }
}

function findProduct(value, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 12) return;
    if ([].concat(value['@type']).some(type => /(^|\/)Product(Group)?$/i.test(type))) return value;
    const children = Array.isArray(value) ? value : [value.mainEntity, value['@graph'], value.item];
    for (const child of children) {
        const product = findProduct(child, depth + 1);
        if (product) return product;
    }
}

function amount(value) {
    const raw = String(value ?? '').trim().replace(/^[€£$¥]\s*/, '').replace(/\s/g, '');
    const normalized = /,\d{1,2}$/.test(raw) ? raw.replaceAll('.', '').replace(',', '.') : raw.replaceAll(',', '');
    if (!/^\d{1,12}(\.\d+)?$/.test(normalized)) return null;
    return Number(Number(normalized).toFixed(2));
}

export function extractProduct(html, url) {
    const meta = new Map();
    let product, script, inTitle = false, pageTitle = '';
    new Parser({
        onopentag(tag, attrs) {
            if (tag === 'title') inTitle = true;
            if (tag === 'script' && attrs.type?.toLowerCase().includes('ld+json')) script = '';
            if (tag !== 'meta' && tag !== 'link') return;
            const key = (attrs.property || attrs.name || attrs.itemprop)?.toLowerCase();
            const value = (attrs.content || attrs.href)?.trim();
            if (key && value && !meta.has(key)) meta.set(key, value);
        },
        ontext(text) {
            if (inTitle) pageTitle += text;
            if (script !== undefined) script += text;
        },
        onclosetag(tag) {
            if (tag === 'title') inTitle = false;
            if (tag === 'script' && script !== undefined) {
                try { product ??= findProduct(JSON.parse(script)); } catch { /* Try the next metadata block. */ }
                script = undefined;
            }
        }
    }).end(html);

    const first = value => Array.isArray(value) ? value[0] : value;
    const offer = first(product?.offers) || first(first(product?.hasVariant)?.offers);
    const spec = first(offer?.priceSpecification);
    const price = [offer?.price, offer?.lowPrice, spec?.price, meta.get('product:price:amount'),
        meta.get('og:price:amount'), meta.get('price'), meta.get('twitter:data1')]
        .map(amount).find(value => value !== null) ?? null;
    const currency = offer?.priceCurrency || spec?.priceCurrency || meta.get('product:price:currency') ||
        meta.get('og:price:currency') || meta.get('pricecurrency');
    const title = [product?.name, meta.get('og:title'), meta.get('twitter:title'), pageTitle]
        .find(value => typeof value === 'string' && value.trim())?.trim().slice(0, 500) || '';
    const image = first(product?.image);
    let imageUrl = '';
    for (const source of [image?.url, image?.contentUrl, image, meta.get('og:image:secure_url'),
        meta.get('og:image'), meta.get('og:image:url'), meta.get('twitter:image'), meta.get('image')]) {
        if (!source) continue;
        try { imageUrl = storeUrl(source, url).href; break; } catch { /* Try the next source. */ }
    }
    return { title, imageUrl, price, currency: typeof currency === 'string' && /^[a-z]{3}$/i.test(currency) ? currency.toUpperCase() : '' };
}

export default async function productPreview(req, res) {
    const send = (status, body) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST') return send(405, {});
    try {
        const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
        const { payload } = await jwtVerify(token, keys, {
            algorithms: ['RS256'], issuer: 'https://securetoken.google.com/' + project,
            audience: project, requiredClaims: ['exp', 'iat', 'sub']
        });
        if (!payload.sub) return send(401, {});
    } catch {
        return send(401, {});
    }
    let url;
    try {
        url = storeUrl(req.body?.url);
    } catch {
        return send(400, {});
    }
    try {
        return send(200, await readProduct(url, AbortSignal.timeout(8000)));
    } catch {
        return send(502, {});
    }
}
