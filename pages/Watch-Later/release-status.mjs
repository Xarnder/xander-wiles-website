function validDate(value) {
    if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function releaseFields(notReleased, releaseDate = '') {
    if (!notReleased) return { notReleased: false, releaseDate: '' };
    if (releaseDate && !validDate(releaseDate)) throw new Error('Select a valid release date.');
    return { notReleased: true, releaseDate };
}

function localDate(now) {
    const year = String(now.getFullYear()).padStart(4, '0');
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export function isUnreleased(item, now = new Date()) {
    return item?.notReleased === true && (!item.releaseDate || localDate(now) < item.releaseDate);
}

let refreshTimer;
function refreshReleaseBadges() {
    clearTimeout(refreshTimer);
    refreshTimer = undefined;
    const now = new Date();
    const today = localDate(now);
    let hasUpcomingDate = false;
    for (const badge of document.querySelectorAll('.release-badge[data-release-date]')) {
        if (badge.dataset.releaseDate <= today) badge.remove();
        else hasUpcomingDate = true;
    }
    if (hasUpcomingDate) scheduleRefresh(now);
}

function scheduleRefresh(now) {
    if (refreshTimer !== undefined) return;
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    refreshTimer = setTimeout(refreshReleaseBadges, tomorrow - now);
}

export function appendReleaseBadge(container, item) {
    const now = new Date();
    if (!isUnreleased(item, now)) return;
    const badge = document.createElement('span');
    badge.className = 'release-badge';
    badge.textContent = 'Not Released Yet';
    if (item.releaseDate) {
        badge.dataset.releaseDate = item.releaseDate;
        scheduleRefresh(now);
    }
    container.append(badge);
}
