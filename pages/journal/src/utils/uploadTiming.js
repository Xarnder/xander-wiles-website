// Give the latest successful photo half the weight so the estimate adapts
// to changing network speeds without jumping to each individual duration.
export function updatePhotoDuration(previousMs, durationMs) {
    if (durationMs <= 0) return previousMs;
    return previousMs ? (previousMs + durationMs) / 2 : durationMs;
}

export function uploadEstimate({ index, total, photoMs }, elapsedMs) {
    if (index === total) return { fraction: 1, eta: '' };
    if (!photoMs) return { fraction: index / total, eta: 'Estimating…' };

    // Leave the end of each step for confirmation from storage.
    const current = Math.min(elapsedMs / photoMs, 0.9);
    const fraction = (index + current) / total;
    const seconds = Math.ceil(((total - index) * photoMs - elapsedMs) / 1000);
    if (elapsedMs > photoMs * 1.5) return { fraction, eta: 'Recalculating…' };
    if (seconds <= 0) return { fraction, eta: 'Finishing…' };
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    const time = [minutes && `${minutes}m`, rest && `${rest}s`].filter(Boolean).join(' ');
    return { fraction, eta: `~${time} left` };
}
