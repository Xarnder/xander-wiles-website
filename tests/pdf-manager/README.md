# PDF Manager merge checks

This is a static HTML/CSS/JavaScript app; no build is required. Start the repository server with `npm run dev`, then run:

```sh
node --test tests/pdf-manager/merge.browser.cjs
```

The tests need Playwright (with Chromium) and `pdf-lib@1.17.1`. To use dependencies installed outside the repository, set `PDF_MANAGER_PLAYWRIGHT` and `PDF_MANAGER_PDF_LIB` to their module paths. `PDF_MANAGER_BROWSER` optionally selects a browser executable, and `PDF_MANAGER_URL` overrides `http://localhost:3000/pages/PDF-Manger/`.

Coverage includes multiple upload batches, duplicate filenames, file ordering/removal, 100-document merging, page text/dimensions/rotation, filled forms, queue locking, invalid and encrypted PDFs, retry after failure, single-file culling and keyboard shortcuts, and mobile layout. Downloads are opened and their pages inspected. A mobile screenshot is written to `/tmp/pdf-manager-mobile.png` (override with `PDF_MANAGER_SCREENSHOT`).

`fixtures/locked.pdf` is a synthetic blank PDF encrypted with the test-only password `test-password`, generated using pypdf. It contains no user data.
