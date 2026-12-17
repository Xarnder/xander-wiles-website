import imageCompression from "browser-image-compression";
import { extractImageTakenAt } from './imageTakenAt.js';
import { isDng, readProRaw, renderProRaw } from './proRaw.js';

const MAX_EDGE = 1920;
export const MAX_ENTRY_IMAGES = 16;

export async function preparePhoto(file, report) {
    if (isDng(file)) {
        report('Converting ProRAW');
        const preview = await readProRaw(file);
        const rendered = await renderProRaw(preview, MAX_EDGE);
        return { takenAt: preview.takenAt, compressed: await compressImage(rendered, report) };
    }
    const takenAt = await extractImageTakenAt(file);
    return { takenAt, compressed: await compressImage(file, report) };
}

async function compressImage(file, report) {
    let blob = file;

    if (/\.hei[cf]$/i.test(file.name) || /^image\/hei[cf]$/i.test(file.type)) {
        report('Converting');
        try {
            const { default: heic2any } = await import('heic2any');
            const convertedBlob = await heic2any({
                blob: file,
                toType: "image/jpeg",
                quality: 0.8
            });
            // heic2any can return an array; handle both cases
            blob = Array.isArray(convertedBlob) ? convertedBlob[0] : convertedBlob;
        } catch (e) {
            console.error("HEIC conversion failed:", e);
            throw new Error("Could not read this iPhone photo format.");
        }
    }

    report('Compressing');
    // Browsers without a WebP encoder silently produce a much larger PNG.
    const supportsWebP = document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp');
    const fileType = supportsWebP ? 'image/webp' : 'image/jpeg';
    const compressed = await imageCompression(blob, {
        maxSizeMB: 0.2,
        maxWidthOrHeight: MAX_EDGE,
        useWebWorker: true,
        fileType,
        initialQuality: 0.8
    });
    const name = (file.name || 'photo').replace(/\.[^/.]+$/, '') + (supportsWebP ? '.webp' : '.jpg');
    return new File([compressed], name, { type: fileType });
}
