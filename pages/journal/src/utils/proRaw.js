import { takenAtFromExif } from './imageTakenAt.js';

export function isDng(file) {
    return /\.dng$/i.test(file.name) || /^(?:image|application)\/(?:x-)?(?:(?:adobe-)?dng|apple-proraw)$/i.test(file.type);
}

export function isPhotoFile(file) {
    return file.type.startsWith('image/') || /\.hei[cf]$/i.test(file.name) || isDng(file);
}

// Apple's Camera stores its rendered JPEG in the first TIFF directory.
// Read only the metadata and the indicated JPEG, never the RAW tiles or gain map.
export async function readProRaw(file) {
    const exifr = await import('exifr');
    const header = await file.slice(0, 256 * 1024).arrayBuffer();
    const tags = await (exifr.parse || exifr.default.parse)(header, {
        pick: ['StripOffsets', 'StripByteCounts', 'ImageWidth', 'ImageHeight',
            'Orientation', 'DateTimeOriginal', 'CreateDate'],
        translateValues: false,
        reviveValues: false
    });
    const { StripOffsets: start, StripByteCounts: length, ImageWidth: width,
        ImageHeight: height, Orientation: orientation = 1 } = tags || {};

    if (![start, length, width, height, orientation].every(Number.isSafeInteger)
        || start < 8 || length < 4 || start + length > file.size
        || width <= 0 || height <= 0 || orientation < 1 || orientation > 8) {
        throw new Error('Missing or invalid ProRAW preview');
    }
    const jpeg = file.slice(start, start + length, 'image/jpeg');
    const signature = new Uint8Array(await jpeg.slice(0, 3).arrayBuffer());
    if (signature[0] !== 0xff || signature[1] !== 0xd8 || signature[2] !== 0xff) {
        throw new Error('Unsupported ProRAW preview format');
    }
    return { jpeg, width, height, orientation, takenAt: takenAtFromExif(tags) };
}

// The orientation is stored in the DNG, outside the embedded JPEG.
export async function renderProRaw({ jpeg, width, height, orientation }, maxEdge) {
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const bitmap = await createImageBitmap(jpeg, {
        resizeWidth: w, resizeHeight: h, resizeQuality: 'high'
    });
    const canvas = document.createElement('canvas');
    canvas.width = orientation >= 5 ? h : w;
    canvas.height = orientation >= 5 ? w : h;
    try {
        const context = canvas.getContext('2d');
        const transforms = {
            1: [1, 0, 0, 1, 0, 0],
            2: [-1, 0, 0, 1, w, 0],
            3: [-1, 0, 0, -1, w, h],
            4: [1, 0, 0, -1, 0, h],
            5: [0, 1, 1, 0, 0, 0],
            6: [0, 1, -1, 0, h, 0],
            7: [0, -1, -1, 0, h, w],
            8: [0, -1, 1, 0, 0, w]
        };
        context.setTransform(...transforms[orientation]);
        context.drawImage(bitmap, 0, 0, w, h);
        // Lossless intermediate prevents a second JPEG generation before compression.
        return await new Promise((resolve, reject) => {
            canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not render ProRAW')), 'image/png');
        });
    } finally {
        bitmap.close();
        canvas.width = canvas.height = 0;
    }
}
