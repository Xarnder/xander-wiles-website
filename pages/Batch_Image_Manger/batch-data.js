/* CSV parsing shared by import and regression tests; no dependency or network access. */
(function (root) {
    function parseCSV(text) {
        const rows = [];
        let row = [], cell = '', quoted = false, closed = false;
        text = String(text).replace(/^\uFEFF/, '');
        function finishCell() { row.push(cell); cell = ''; closed = false; }
        function finishRow() { finishCell(); if (row.some(value => value.trim())) rows.push(row); row = []; }
        for (let i = 0; i < text.length; i++) {
            const char = text[i];
            if (quoted) {
                if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
                else if (char === '"') { quoted = false; closed = true; }
                else cell += char;
            } else if (char === '"') {
                if (cell.trim() || closed) throw new Error('Unexpected quote in a CSV field.');
                cell = ''; quoted = true;
            } else if (char === ',') finishCell();
            else if (char === '\n' || char === '\r') { if (char === '\r' && text[i + 1] === '\n') i++; finishRow(); }
            else if (closed && char.trim()) throw new Error('Unexpected text after a quoted CSV field.');
            else if (!closed) cell += char;
        }
        if (quoted) throw new Error('A quoted CSV field was not closed.');
        finishRow();
        return rows;
    }
    const api = { parseCSV };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.BatchImageData = api;
})(typeof window !== 'undefined' ? window : globalThis);
