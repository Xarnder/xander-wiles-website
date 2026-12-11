export const TIER_PAGE_SIZE = 30;

export function lastTierPage(total) {
    return Math.max(0, Math.ceil(total / TIER_PAGE_SIZE) - 1);
}

export function createTierPager(tierName, changePage) {
    const element = document.createElement('div');
    element.className = 'tier-pagination';
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', `${tierName} pagination`);

    function arrow(label, symbol, direction) {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-label', label);
        button.textContent = symbol;
        button.addEventListener('click', () => {
            if (button.getAttribute('aria-disabled') !== 'true') changePage(direction);
        });
        return button;
    }

    const previous = arrow('Previous page', '‹', -1);
    const next = arrow('Next page', '›', 1);
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    element.append(previous, status, next);

    return {
        element,
        update(page, lastPage) {
            element.hidden = lastPage === 0;
            previous.setAttribute('aria-disabled', String(page === 0));
            next.setAttribute('aria-disabled', String(page === lastPage));
            const text = `${page + 1} / ${lastPage + 1}`;
            if (status.textContent !== text) status.textContent = text;
        },
    };
}
