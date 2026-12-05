import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import Modal from './Modal';
import ImageCaption from './ImageCaption';
import ImageWithSkeleton from './ImageWithSkeleton';
import { MAX_CAPTION_TAG_LENGTH, normalizeCaptionTag, readImageCaptions, updateImageCaptions } from '../utils/imageCaption';
import { captionOptionKey, captionTagsFromImages, mergeCaptionTagOptions } from '../utils/captionTagOptions';
import { useCaptionTagOptions } from '../lib/useCaptionTagOptions';

export default function ImageCaptionEditor({ image, images = [], onSave, onClose, batchIndex = null, onPrevious }) {
    const captionInputRef = useRef(null);
    const [drafts, setDrafts] = useState({});
    // Modal captures the opener before focusing the first image's caption.
    const [hasNavigated, setHasNavigated] = useState(false);
    const isBatch = batchIndex !== null;

    return (
        <Modal
            isOpen
            onClose={onClose}
            labelledBy="image-caption-title"
            initialFocusRef={isBatch ? captionInputRef : undefined}
            fitVisualViewport
            className={isBatch
                ? 'glass-card h-full w-full overflow-hidden p-2 sm:p-5 bg-surface'
                : 'glass-card w-full max-w-md max-h-full overflow-y-auto overscroll-contain p-4 sm:p-6 bg-surface'}
            containerClassName={isBatch
                ? 'journal-batch-caption-modal items-stretch justify-center'
                : 'items-start sm:items-center justify-center overflow-y-auto p-4'}
            backdropClassName="bg-black/80"
        >
            <ImageCaptionForm
                key={batchIndex ?? 'single'}
                image={image}
                images={images}
                initialDraft={drafts[batchIndex]}
                captionInputRef={captionInputRef}
                focusOnMount={hasNavigated}
                batchIndex={batchIndex}
                onPrevious={(draft) => {
                    // Keep even incomplete drafts when revisiting an earlier photo.
                    setDrafts((current) => ({ ...current, [batchIndex]: draft }));
                    setHasNavigated(true);
                    onPrevious();
                }}
                onSave={(updatedImage) => {
                    setHasNavigated(true);
                    setDrafts((current) => {
                        const next = { ...current };
                        delete next[batchIndex];
                        return next;
                    });
                    onSave(updatedImage);
                }}
                onClose={onClose}
            />
        </Modal>
    );
}

// Reset the form for each photo while keeping the modal and its return focus intact.
function ImageCaptionForm({ image, images, initialDraft, captionInputRef, focusOnMount, batchIndex, onPrevious, onSave, onClose }) {
    const initial = initialDraft || readImageCaptions(image);
    const [caption, setCaption] = useState(initial.caption);
    const [taggedCaptions, setTaggedCaptions] = useState(() => initial.taggedCaptions.map((item, id) => ({ ...item, id })));
    const isBatch = batchIndex !== null;
    const nextId = useRef(initial.taggedCaptions.length);
    const savedTags = useCaptionTagOptions(taggedCaptions.length > 0);
    const suggestions = mergeCaptionTagOptions(['Meal'], savedTags.tags, captionTagsFromImages(images),
        captionTagsFromImages([image, { taggedCaptions }]));
    const incomplete = taggedCaptions.some((item) => !normalizeCaptionTag(item.tag) || !item.caption.trim());
    const hasDraft = Boolean(caption.trim() || taggedCaptions.length);

    useLayoutEffect(() => {
        if (isBatch && focusOnMount) captionInputRef.current?.focus({ preventScroll: true });
    }, [isBatch, focusOnMount, captionInputRef]);

    const submit = (event) => {
        event.preventDefault();
        if (incomplete) return;
        const normalizedTags = taggedCaptions.map((item) => ({ ...item,
            tag: suggestions.find((tag) => captionOptionKey(tag) === captionOptionKey(item.tag)) || normalizeCaptionTag(item.tag) }));
        onSave(updateImageCaptions(image, caption, normalizedTags));
        savedTags.remember(normalizedTags.map(({ tag }) => tag));
    };
    const updateTaggedCaption = (id, changes) => {
        setTaggedCaptions((current) => current.map((item) => item.id === id ? { ...item, ...changes } : item));
    };
    const addTaggedCaption = () => {
        const id = nextId.current++;
        setTaggedCaptions((current) => [...current, { id, tag: current.length ? '' : 'Meal', caption: '', isNew: true }]);
    };

    return (
        <form onSubmit={submit} className={isBatch ? 'flex h-full min-h-0 flex-col gap-2 sm:gap-4' : 'space-y-4'} onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.requestSubmit();
            }
        }}>
            {isBatch ? <div className="flex shrink-0 items-center justify-between gap-2">
                <button type="button" disabled={batchIndex === 0}
                    onClick={() => onPrevious({ caption, taggedCaptions })}
                    aria-label="Back to previous image"
                    className="glass-button flex min-h-11 items-center gap-1 px-3 text-text disabled:cursor-not-allowed disabled:opacity-40">
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Back
                </button>
                <div className="min-w-0 text-center">
                    <h3 id="image-caption-title" aria-label="Quick batch image caption" className="text-sm font-bold text-text sm:text-lg">Quick captions</h3>
                    <p className="text-xs text-text-muted sm:text-sm" role="status">Image {batchIndex + 1} of {images.length}</p>
                </div>
                <button type="button" onClick={onClose} aria-label="Cancel batch image caption"
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-muted hover:bg-white/10 hover:text-text">
                    <X className="h-5 w-5" aria-hidden="true" />
                </button>
            </div> : <div>
                <h3 id="image-caption-title" className="text-xl font-bold text-text">Image captions</h3>
                <p className="mt-1 text-sm text-text-muted">Add a description, tagged details, or both.</p>
            </div>}
            <div className={isBatch ? 'flex min-h-0 flex-1 flex-col gap-3 overflow-hidden md:flex-row md:gap-5' : ''}>
                {isBatch && <ImageWithSkeleton
                    src={image.url}
                    alt={`Image ${batchIndex + 1} of ${images.length}`}
                    className="min-h-0 min-w-0 flex-1 rounded-xl border border-border bg-black/30"
                    imgClassName="h-full w-full object-contain"
                />}
                <div className={isBatch ? 'min-h-0 max-h-[max(55%,7.25rem)] shrink-0 space-y-4 overflow-y-auto overscroll-contain p-1 md:max-h-full md:w-96' : 'space-y-4'}>
                    <div>
                        <label htmlFor="image-caption-text" className="mb-1.5 block text-sm font-medium text-text">Normal caption</label>
                        <textarea ref={captionInputRef} id="image-caption-text" value={caption} onChange={(event) => setCaption(event.target.value)}
                            placeholder="Describe this photo (optional)…" rows={isBatch ? 2 : 3}
                            spellCheck autoCorrect="on" autoCapitalize="sentences"
                            className={`glass-input w-full text-base ${isBatch ? 'min-h-20 resize-none' : 'min-h-24 resize-y'}`} />
                    </div>
                    {taggedCaptions.length > 0 && savedTags.status === 'loading' && <p role="status" className="text-xs text-text-muted">Loading saved caption tags… You can still choose a tag or create one.</p>}
                    {taggedCaptions.length > 0 && savedTags.status === 'error' && <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                        <p role="status" className="min-w-0 flex-1">Some saved tags could not be loaded. You can still create a tag.</p>
                        <button type="button" onClick={savedTags.retry} className="glass-button min-h-11 px-3">Retry tags</button>
                    </div>}
                    {taggedCaptions.map((item, index) => {
                        const isMeal = normalizeCaptionTag(item.tag).toLowerCase() === 'meal';
                        return (
                            <fieldset key={item.id} className="min-w-0 space-y-3 rounded-xl border border-border p-3">
                                <legend className="px-1 text-sm font-semibold text-text">Tagged caption {index + 1}</legend>
                                <div>
                                    <div className="mb-1 flex items-center justify-between gap-2">
                                        <label htmlFor={`image-caption-tag-${item.id}`} className="text-sm font-medium text-text">Caption tag</label>
                                        <button type="button" aria-label={`Remove tagged caption ${index + 1}`}
                                            onClick={() => setTaggedCaptions((current) => current.filter((row) => row.id !== item.id))}
                                            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-muted hover:bg-white/10 hover:text-red-400">
                                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                                        </button>
                                    </div>
                                    <div className="relative">
                                    <select id={`image-caption-tag-${item.id}`}
                                        value={item.creating ? 'create' : item.tag ? `tag:${captionOptionKey(item.tag)}` : ''}
                                        onChange={(event) => updateTaggedCaption(item.id, event.target.value === 'create'
                                            ? { tag: '', creating: true }
                                            : { tag: suggestions.find((tag) => `tag:${captionOptionKey(tag)}` === event.target.value) || '', creating: false })}
                                        required autoFocus={item.isNew} aria-describedby={`image-caption-tag-help-${item.id}`}
                                        className="glass-input h-12 w-full min-w-0 appearance-none pr-10 text-base">
                                        <option value="" disabled>Choose a caption tag</option>
                                        {suggestions.map((label) => <option key={captionOptionKey(label)} value={`tag:${captionOptionKey(label)}`}>{label}</option>)}
                                        <option value="create">Create new tag…</option>
                                    </select>
                                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden="true" />
                                    </div>
                                    {item.creating && <div className="mt-3">
                                        <label htmlFor={`image-caption-new-tag-${item.id}`} className="mb-1.5 block text-sm font-medium text-text">New caption tag</label>
                                        <input id={`image-caption-new-tag-${item.id}`} value={item.tag}
                                            onChange={(event) => updateTaggedCaption(item.id, { tag: event.target.value })}
                                            maxLength={MAX_CAPTION_TAG_LENGTH} required placeholder="e.g. Place, Book, Dessert"
                                            autoComplete="off" autoCapitalize="words" autoFocus
                                            className="glass-input w-full min-h-11 text-base" />
                                    </div>}
                                    <p id={`image-caption-tag-help-${item.id}`} className="mt-1.5 text-xs text-text-muted">Choose a saved tag, or create your own.</p>
                                </div>
                                <div>
                                    <label htmlFor={`image-caption-value-${item.id}`} className="mb-1.5 block text-sm font-medium text-text">{isMeal ? 'Meal name' : 'Caption text'}</label>
                                    <textarea id={`image-caption-value-${item.id}`} value={item.caption} onChange={(event) => updateTaggedCaption(item.id, { caption: event.target.value })}
                                        placeholder={isMeal ? 'Chicken curry' : 'Add the details for this tag…'} rows={2}
                                        required spellCheck autoCorrect="on" autoCapitalize="sentences"
                                        className="glass-input w-full min-h-20 resize-y text-base" />
                                </div>
                            </fieldset>
                        );
                    })}
                    <button type="button" onClick={addTaggedCaption} className="glass-button flex min-h-11 w-full items-center justify-center gap-2 px-3 text-text">
                        <Plus className="h-4 w-4" aria-hidden="true" /> Add tagged caption
                    </button>
                    {hasDraft && !isBatch && (
                        <div className="rounded-xl border border-border bg-white/5 p-3 text-text">
                            <p className="mb-2 text-xs text-text-muted">Preview</p>
                            <ImageCaption image={{ caption, taggedCaptions }} />
                        </div>
                    )}
                    {incomplete && <p className="text-sm text-text-muted" role="status">Give each tagged caption a tag and some text, or remove it.</p>}
                    {isBatch && hasDraft && <button type="button" onClick={() => { setCaption(''); setTaggedCaptions([]); }} className="min-h-11 w-full px-2 text-sm text-text-muted hover:text-red-400">Remove all captions</button>}
                </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border pt-2 sm:pt-3">
                {!isBatch && hasDraft && <button type="button" onClick={() => { setCaption(''); setTaggedCaptions([]); }} className="min-h-11 px-2 text-sm text-text-muted hover:text-red-400">Remove all captions</button>}
                <div className={`ml-auto flex gap-2 ${isBatch ? 'w-full sm:w-auto' : ''}`}>
                    {!isBatch && <button type="button" onClick={onClose} className="glass-button min-h-11 px-3 text-text">Cancel</button>}
                    <button type="submit" disabled={incomplete} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-5 font-bold text-[#fff] transition-colors hover:bg-primary-dark disabled:opacity-50 disabled:cursor-not-allowed">
                        {isBatch ? (batchIndex === images.length - 1 ? 'Done' : 'Next') : 'Save captions'}
                        {isBatch && batchIndex < images.length - 1 && <ChevronRight className="h-4 w-4" aria-hidden="true" />}
                    </button>
                </div>
                {isBatch && <p className="hidden w-full text-xs text-text-muted sm:block">{batchIndex === images.length - 1 ? 'Done keeps this caption and closes.' : 'Next keeps this caption.'} Closing cancels unconfirmed changes.</p>}
            </div>
        </form>
    );
}
