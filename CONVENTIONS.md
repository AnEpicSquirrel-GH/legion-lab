# Legion Lab – Conventions

Keep the codebase maintainable and avoid bloating the wrong files.

## Where code lives

| Concern | File(s) | Do |
|--------|--------|-----|
| **Markup only** | `index.html` | Structure, IDs, modals. **No** inline `<script>` or new behavior. |
| **Data & rules** | `js/data.js` | Slots, items, sets, `ITEM_META`, `itemHasStars`, `isOzRing`, presets. |
| **Display & DOM** | `js/render.js` | Building sections, chips, slots, set tooltips, display order. |
| **Styles** | `style.css` | All visual styling. **No** `style=""` attributes in HTML: the security policy blocks them. |
| **State** | `js/state.js` | `chars`, `save()`, `load()`, migration. |
| **User actions** | `js/actions.js` | Toggle, delete, edit, drag-and-drop. |
| **Screenshot reading** | `js/screenshot-ocr.js` | Image to text only, no DOM. Library in `js/vendor/tesseract`. |
| **Modals & wiring** | `js/modal.js`, `js/app.js` | Open/close modals, event listeners, init. |
| **Potential** | `js/potential.js`, `js/potential-ui.js` | Lines, values and rules in the first; view, picker and tooltip in the second. |
| **Refresh Roster** | `js/refresh-roster.js` | Re-search every character on Nexon and update level, class, world, sprite. |

## Rules of thumb

- **New item/slot rules** (e.g. “this slot can’t have stars”) → `data.js` and `itemHasStars` / `ITEM_META`.
- **New UI or text** (e.g. tooltip text, order of stats) → `render.js` or `style.css`.
- **New modal or top-level control** → add markup in `index.html`, behavior in `js/` (modal in `modal.js` or `app.js`).
- **User-controlled content in DOM** → escape with `escHtml()` before `innerHTML`. User-supplied image URLs → validate with `isSafeImageUrl()` (https/http only).
