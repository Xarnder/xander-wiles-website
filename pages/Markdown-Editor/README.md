# Google Drive Markdown Editor

Personal, phone-friendly editor for `.md` files in your Google Drive.  
Live path: `/pages/Markdown-Editor/`

## What it does

1. Sign in with Google (OAuth access token via Google Identity Services)
2. Browse Drive folders in-app (open folder, list markdown, navigate Up)
3. **Create** new notes and folders in the current location — tap **+ Note** for markdown; long-press (or right-click / Shift+Enter) to choose **Markdown**, **Text (.txt)**, or **CSV**. Text files open in a plain Raw editor (undo, search, autosave) and are saved exactly as typed — never parsed or reformatted as markdown
4. **Rename** notes and folders from the list (or Rename while editing)
5. Open a `.md` / `text/markdown` file
6. Edit in a plain textarea (**Standard** mode), or use **Custom** / **Mixed** modes for structured `mdlist` blocks
7. Save back to the **same** Drive file
8. Shows loading / dirty / saving / saved / error status
9. Keeps a local draft on this device if the tab is killed (restore prompt on reopen)
10. **Autosaves** to Drive after **10 seconds** of inactivity (slim countdown bar under the mode switcher)
11. **Undo / Redo** survive autosave — Edit toolbar buttons (mobile) plus ⌘/Ctrl+Z and ⌘/Ctrl+Shift+Z / Ctrl+Y
12. **Version history** — Edit ⋮ → Version history lists Drive revisions; Preview (read-only) or Restore (uploads that text as a **new** current version; older revisions stay available)
13. **Large-change guard** — big deletes/replacements delay autosave, then pin the *previous* Drive revision **after** a successful save (Drive cannot pin the live head). Pin failure never blocks saving.
14. **Conflict check** — if Drive’s file *text* changed elsewhere, Save opens a full-screen comparison. Browse highlighted changes or switch between My version and Drive to read either file. Keep my version saves your text over Drive, Use Drive version replaces your local draft, and Close leaves the conflict unresolved. Version bumps from our own pins are ignored.
15. **Named versions** — Edit ⋮ → Name this version… protects the current revision with a label in History
16. **Pinned / Finder / Settings** keep the open file in memory and save in the background. Tapping **Save** (default) shows a “Saving in progress” lock until Drive finishes; autosave never blocks the screen. You can turn the lock off in Settings after a warning. The unsaved-file prompt still appears when opening a different file or signing out.

**Undo vs History:** Undo/Redo cover mistakes in the current tab. Version history covers earlier cloud uploads after reload or after a bad autosave.

### Select multiple list items

In **Preview** or **List**, tap the multi-select icon immediately right of **Edit** on a list. Tap rows or their checkboxes, or use **Select all**. The selection footer stays visible while the note scrolls:

- **Indent / Outdent** moves each selected Markdown item one level from its current depth. Items already at the limit stay put; unselected rows keep their indentation.
- **Date** adds today's `{{date:YYYY-MM-DD}}` tag to selected items without replacing existing dates.
- **Copy** copies only the selected items in note order, preserving Markdown nesting and task checkboxes.
- **Done** or Escape exits selection. Switching lists starts a fresh selection. Changes use the normal save, autosave, and undo flow.

Custom ranked lists support Date and Copy; their flat structure has no indentation. Pure reader mode hides editing controls, including multi-select.

### Default AI provider

The AI tab opens with ChatGPT (OpenAI) by default. Choose ChatGPT or Google Gemini under **Settings → AI → Default AI provider**. The choice is saved on this device and syncs with your other settings when Drive settings sync is enabled. Changing providers inside the AI tab applies only to that visit.

### AI writing format

**Explain this better** is enabled by default in AI → **Help and tips**. It asks the AI to develop rough ideas into clear explanations with relevant detail before adding them, preserving the intended meaning and respecting exact-wording or brevity requests. Its prompt includes a walking-tree example. The preference is remembered on this device and is independent of bullet formatting, spacing, and date tags.

AI → **Help and tips** has a default-on **Write additions as one main bullet with nested detail bullets** preference. Its prompt includes standard Markdown examples using two spaces per indent level. It applies to new content, preserves the existing note structure, and allows explicit requests or tasks requiring a different format. In Add only mode the list is generated inside the insertion text, keeping the original note read-only. Turning the preference off removes these formatting instructions; the choice is remembered on this device. **Full API prompt preview** shows the same instructions sent to either provider. Date tags and compact bullet spacing remain independent preferences.

## Custom lists (`mdlist`)

You can embed ranked lists inside a `.md` file using a fenced JSON block:

````markdown
<!-- For LLMs / coding agents: You may add items to this custom ranked list. Do not change the fenced mdlist JSON format — keep version, id, title, and items (unique scores; optional tags). Look carefully at the existing structure before editing. -->
```mdlist
{
  "version": 1,
  "id": "ideas",
  "title": "Ideas",
  "items": [
    { "id": "i1", "text": "Ship custom lists", "score": 8, "tags": ["product"] },
    { "id": "i2", "text": "Add tags later", "score": 5, "tags": ["meta"] }
  ]
}
```
````

Each valid list is saved with that HTML comment immediately above the fence so Cursor / Codex / other agents can extend the list without breaking the schema. The comment is hidden in Preview / Mixed rendering.

### Hidden date tags

Insert metadata dates that stay in the file source but stay out of Preview by default:

```markdown
{{date:2026-08-03}}
Meeting notes for {{date:3 Aug 2026}}
```

| Surface | Behavior |
|---------|----------|
| **Raw** | Always shows the `{{date:…}}` tag |
| **Preview / List prose** | Hidden unless **Show dates** is on in the Edit ⋮ menu |
| **Fill missing list dates…** | Stamps undated list items (normal + custom) with the file’s created date or a custom date you enter |
| **Insert date** | Adds today’s tag (`{{date:YYYY-MM-DD}}`) at the caret (Raw) or end of file |
| **New list items** | Custom (`mdlist`) and normal markdown list items automatically get today’s tag appended |

Inner values are smart-parsed (ISO, day/month/year, named months, `today` / `yesterday` / `tomorrow`).

| Mode | Behavior |
|------|----------|
| **Custom** | Interactive list UI only (add/delete items, scores, tags, drag reorder) |
| **Mixed** | List UI for `mdlist` blocks + rendered markdown elsewhere (Edit per section) |
| **Edit** | Full-file textarea (raw markdown, including fences) |
| **Preview** | Full-file rendered markdown (headings, lists, links, code, tables, tasks, …) |

Rules locked for v1:

- Scores are finite numbers, **unique within a list**, shown in the UI
- Display order is **by score (highest first)**; drag/up/down reassigns scores to match
- Tags are a string array; optional tag filter is view-only (Save keeps all items)
- Mode choice is remembered per file in `localStorage`
- Invalid blocks: best-effort repair when safe; otherwise warn and edit in Standard

## Images (tap to load, data-first)

Images show in Finder and Pinned as plain icons. Nothing image-related is requested until you tap. (The Drive API itself has no usage fee — these limits protect mobile data and quota.)

| Step | What it fetches | Hard cap |
|------|-----------------|----------|
| Finder list | Nothing extra — the folder listing never asks for `thumbnailLink` | — |
| Tap an image row | One metadata call + a ~320px thumbnail from Google’s image CDN, cached on this device | 512 KB |
| Tap the thumbnail | Full screen with a **screen-sized copy** (≤ 2048px) from the CDN — not the original | 4 MB |
| Zoom in past the copy’s detail (or tap **Full resolution**) | The original from Drive, once per viewing, after the pinch ends. Asks first over 10 MB or when the size is unknown; declining stops further zoom prompts | Reported size + 5%, never > 30 MB |
| ⋮ → Download | Same checks as Load original (no 30 MB view limit when Drive reports the size) | Reported size + 5% |
| Tap again later | Device cache (thumbnails always; full-screen copies/originals within a 60 MB LRU budget) | free |

**Viewer gestures:** pinch to zoom (up to 8×), drag to pan when zoomed, double-tap to zoom in / back to fit, tap to hide or show the controls, swipe down to close. Desktop: wheel or trackpad pinch to zoom toward the cursor, double-click, `+` / `-` / `0`, Esc.

**Next / previous:** the arrow buttons in the bottom bar (either side of **Full resolution**), a sideways swipe (when not zoomed), or ← / → step through the other images in the same Finder / Pinned group (“3 / 12” under the name). Each image shows its thumbnail first (often already cached), then its screen copy — but only after you stay on it for about half a second, so flicking past images costs at most their thumbnails. Stepping away cancels anything the previous image was still loading. Nothing is prefetched.

**Settings → Drive image data today** (top of Settings) shows the real numbers (“12 MB of 50 MB”), a bar, % used, time until the midnight reset, and this hour’s counts per kind. It turns amber at 70%, red at 90% and at the limit, and updates live while open — including from image loads in other tabs.

Every download is streamed and cut off the moment it passes its cap, has a timeout, and is never retried automatically. Only one image loads at a time. Per device: at most 60 thumbnails, 30 screen copies, and 10 originals per hour, and 50 MB of image data per day (asks before allowing 25 MB more). Image caches are cleared on sign-out; the usage limits are not.

## Auth approach & Drive scope

| Item | Choice |
|------|--------|
| Auth | **Google Identity Services** token client (`google.accounts.oauth2.initTokenClient`) — **not** Firebase |
| Scope | `https://www.googleapis.com/auth/drive` |
| Why this scope | Needed for an **in-app folder browser** over existing files. `drive.file` alone cannot list arbitrary My Drive trees. This is a personal, testing-mode OAuth app. |
| Token storage | Access token cached in **localStorage** until expiry (~1h); silent GIS refresh on reopen; full consent only when needed |
| Allowlist | None in-app — rely on OAuth **Testing** mode + test users |

No client secret is used in the browser. Never commit secrets.

## Google Cloud setup

**Full beginner walkthrough (recommended):** see **[`GOOGLE-CLOUD-SETUP.md`](./GOOGLE-CLOUD-SETUP.md)** — step-by-step Google Cloud + Drive API + OAuth + env vars.  
**You do not need Firebase for this app.**

Short version:

1. Create a **new** Google Cloud project (suggested id: `markdown-editor-xander`).
2. Enable **Google Drive API**.
3. Configure **OAuth consent screen**:
   - User type: External
   - Publishing status: **Testing**
   - Add your Google account as a **test user**
   - Scopes: add `https://www.googleapis.com/auth/drive` (or it will be requested at runtime)
4. Create credentials → **OAuth client ID** → Application type **Web application**.
5. Authorized **JavaScript origins** (add all you use):
   - `http://localhost:3000`
   - `https://xanderwiles.com`
   - `https://www.xanderwiles.com` (if used)
6. Copy the **Client ID** (public). Do **not** put a client secret in this app.

## Env vars

| Variable | Where |
|----------|--------|
| `PUBLIC_MARKDOWN_EDITOR_GOOGLE_CLIENT_ID` | `.env.local` (local) and Vercel project env (production) |

Also listed in repo root `.env.example`.

Local preview with injected env:

```bash
# from repo root
echo 'PUBLIC_MARKDOWN_EDITOR_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com' >> .env.local
npm run build
npm run preview
# open http://localhost:3000/pages/Markdown-Editor/
```

`npm run dev` serves source files **without** env injection. For auth testing, prefer `build` + `preview`.

## PWA

- `site.webmanifest` + Apple meta tags for Add to Home Screen
- `sw.js` caches the **app shell** only (HTML/CSS/JS). Drive API traffic is never cached.

On launch, the editor waits for session and settings restoration, then opens Pinned if you have shortcuts or loads the last accessible Finder folder. A slow startup offers **Reload app** after 15 seconds. Service worker updates take effect on the next page load without interrupting your current session.

## Out of scope (MVP)

Create new files, markdown preview, autosave, conflict merge UI, offline sync, homepage card, Journal integration.

## Manual test checklist

1. Sign in on phone Safari / home-screen app
2. Browse to a folder with `.md` files
3. Open → edit → Save → refresh → reopen → content matches
4. Unsaved navigation / sign-out shows confirm
5. Airplane mode Save shows error and keeps text
6. Kill tab with dirty text → reopen file → restore draft prompt
7. Paste an `mdlist` fence → Custom/Mixed → reorder, score, tags → Save → reopen
8. Duplicate score is rejected; tag filter hides items but Save keeps them
9. Invalid JSON fence warns; Standard still editable

## Mac + Google Drive for Desktop

Drive for Desktop often puts Mac folders under **Computers** in [drive.google.com](https://drive.google.com), which is **not** the same tree as **My Drive**.

**Google’s Drive API has no official “Computers” browser**, so support is best-effort (looking for orphan computer root folders). It often works in practice — as in your account — but can fail for some setups.

### If Computers doesn’t show what you need

1. Open [drive.google.com](https://drive.google.com) while signed into the same account.
2. Left sidebar → **Computers** → open your Mac.
3. Select the folder (or `.md` files) you want.
4. Right-click → **Organise** → **Move** → a folder under **My Drive**.
5. In this app, use **My Drive**.

### In-app options

- **Computers** tab: best-effort list of computer roots, then normal folder browsing inside.
- **Find and replace** in the editor menu searches visible Preview text or the full Raw source. Tap the match count for a list of passages. Use Enter / Shift+Enter to navigate and Alt+Enter to insert a newline. Replace opens Raw so you can review exactly which Markdown will change. Replacements are literal, an empty replacement deletes matches, and Replace all is one undo step.
- **Find .md**: account-wide name search.
- Lists always show **markdown files above folders**.
