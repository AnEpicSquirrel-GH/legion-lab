'use strict';

/* ────────────────────────────────────────────────────────────────
   IMPORT
──────────────────────────────────────────────────────────────── */
(function setupImport() {

  let importFiles = [];
  let reviewRows  = [];

  const overlay     = document.getElementById('importOverlay');
  const ocrProg     = document.getElementById('ocrProgress');
  const reviewWrap  = document.getElementById('importReviewWrap');
  const reviewBody  = document.getElementById('importReviewBody');
  const reviewTitle = document.getElementById('importReviewTitle');

  /* ── Open / Close ── */
  document.getElementById('openImportBtn').addEventListener('click', () => {
    overlay.classList.remove('hidden');
    resetImport();
  });
  document.getElementById('importCancelBtn').addEventListener('click', closeImport);
  overlay.addEventListener('click', e => { if (e.target === overlay) closeImport(); });
  function closeImport() { overlay.classList.add('hidden'); }

  function resetImport() {
    reviewRows.forEach(r => { if (r.thumb) URL.revokeObjectURL(r.thumb); });
    importFiles = []; reviewRows = [];
    document.getElementById('importThumbs').innerHTML = '';
    document.getElementById('importDropLabel').textContent = 'Drop screenshots here or click to browse';
    document.getElementById('importNameArea').value = '';
    ocrProg.textContent = '';
    const lookupStatus = document.getElementById('importLookupStatus');
    if (lookupStatus) { lookupStatus.textContent = ''; lookupStatus.style.color = ''; }
    reviewWrap.classList.add('hidden');
    const defaultTab = 'names';
    document.querySelectorAll('.import-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === defaultTab));
    document.querySelectorAll('.import-pane').forEach(p => p.classList.toggle('hidden', p.id !== 'import-pane-' + defaultTab));
  }

  /* ── Tab switching ── */
  const importModal = document.getElementById('importOverlay');
  document.querySelectorAll('.import-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      importModal.querySelectorAll('.import-tab-btn').forEach(b => b.classList.remove('active'));
      importModal.querySelectorAll('.import-pane').forEach(p => p.classList.add('hidden'));
      btn.classList.add('active');
      importModal.querySelector('#import-pane-' + btn.dataset.tab).classList.remove('hidden');
    });
  });

  /* ── File input / drag-drop ── */
  const fileInput = document.getElementById('importFileInput');
  const dropzone  = document.getElementById('importDropzone');

  dropzone.addEventListener('click', e => { if (e.target !== fileInput) fileInput.click(); });
  fileInput.addEventListener('change', () => { addFiles(Array.from(fileInput.files)); fileInput.value = ''; });
  dropzone.addEventListener('dragover',  e => { e.preventDefault(); dropzone.classList.add('drag-over'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
  dropzone.addEventListener('drop', e => {
    e.preventDefault(); dropzone.classList.remove('drag-over');
    addFiles(Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/')));
  });

  function addFiles(files) {
    const thumbs = document.getElementById('importThumbs');
    files.forEach(f => {
      if (importFiles.find(x => x.name === f.name && x.size === f.size)) return;
      importFiles.push(f);
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:relative;width:80px;height:60px;flex-shrink:0';
      const img = document.createElement('img');
      img.style.cssText = 'width:80px;height:60px;object-fit:cover;border-radius:4px;border:1px solid var(--border)';
      img.src = URL.createObjectURL(f);
      const rm = document.createElement('button');
      rm.textContent = '✕';
      rm.style.cssText = 'position:absolute;top:2px;right:2px;background:rgba(0,0,0,.75);color:#fff;border:none;border-radius:3px;font-size:9px;cursor:pointer;padding:1px 4px;line-height:1.4';
      rm.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); importFiles = importFiles.filter(x => x !== f); wrap.remove(); updateDropLabel(); });
      wrap.append(img, rm);
      thumbs.appendChild(wrap);
    });
    updateDropLabel();
  }

  function updateDropLabel() {
    document.getElementById('importDropLabel').textContent =
      importFiles.length ? `${importFiles.length} image(s) selected — drop more to add` : 'Drop screenshots here or click to browse';
  }

  /* ── Match OCR text to an item label for a slot (fuzzy by tokens). ── */
  function matchOCRTextToItem(slot, text) {
    if (!text || typeof SLOT_ITEMS === 'undefined') return 'None';
    const raw = text.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!raw) return 'None';
    const tokens = raw.split(/\s+/).filter(t => t.length > 1);
    const items = SLOT_ITEMS[slot];
    if (!items || !items.length) return 'None';
    let best = null;
    let bestScore = 0;
    for (const it of items) {
      const label = (it.label || '').toLowerCase();
      if (!label) continue;
      let score = 0;
      if (label === raw) { score = 100; }
      else if (label.includes(raw) || raw.includes(label)) { score = 50; }
      else {
        const labelTokens = label.split(/\s+/);
        for (const t of tokens) {
          if (labelTokens.some(lt => lt.includes(t) || t.includes(lt))) score += 10;
          if (label.includes(t)) score += 5;
        }
      }
      if (score > bestScore) { bestScore = score; best = it.label; }
    }
    return best || 'None';
  }

  /* ── Equipment screenshot: OCR full image, assign words to slots by bbox, match to items. ── */
  async function processEquipmentScreenshot(file, worker) {
    const bmp = await createImageBitmap(file);
    const w = bmp.width, h = bmp.height;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
    const words = await ScreenshotOCR.recognizeWords(worker, blob, '3');
    const regions = typeof getEquipmentScreenshotRegions === 'function' ? getEquipmentScreenshotRegions() : [];
    const slotText = {};
    regions.forEach(r => { slotText[r.slot] = []; });
    if (words.length) {
      for (const word of words) {
        const b = word.bbox;
        if (!b || b.x0 == null) continue;
        const cx = (b.x0 + b.x1) / 2 / w;
        const cy = (b.y0 + b.y1) / 2 / h;
        const text = (word.text || '').trim();
        if (!text || text.length < 2) continue;
        for (const r of regions) {
          if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) {
            slotText[r.slot].push(text);
            break;
          }
        }
      }
    }
    const gear = {};
    SLOTS.forEach(s => { gear[s] = { item: 'None', stars: 0 }; });
    regions.forEach(r => {
      const text = slotText[r.slot].join(' ');
      const item = matchOCRTextToItem(r.slot, text);
      if (item !== 'None') gear[r.slot] = { item, stars: 0 };
    });
    return { name: 'Imported', level: null, cls: '', world: null, gear };
  }

  /* ── OCR processing ── */
  document.getElementById('importOCRBtn').addEventListener('click', async () => {
    if (!importFiles.length) { ocrProg.textContent = 'Add at least one screenshot first.'; return; }
    const btn = document.getElementById('importOCRBtn');
    btn.disabled = true;
    const files = [...importFiles];
    try {
      const { rows, debug } = await ScreenshotOCR.readCharacterScreens(files, text => { ocrProg.textContent = text; });
      lastImportDebug = debug;
      if (localStorage.getItem('ll_import_debug') === '1') console.log('[Import] screenshots', debug);
      if (!rows.length) {
        ocrProg.textContent = 'No characters found. Use a screenshot that shows the Level, Job and Name columns of the "Manage Characters" window.';
        return;
      }
      const unique = mergeScreenshots(rows);
      const doubtful = unique.filter(r => r.doubt).length;
      ocrProg.textContent = `Done. ${unique.length} character(s) read` +
        (doubtful ? `, ${doubtful} name(s) marked ⚠ to compare with the picture.` : '.');
      showReview(dedupeRows(unique));
    } catch (err) {
      ocrProg.textContent = `❌ ${err.message || 'Could not read the screenshots'}`;
    } finally {
      btn.disabled = false;
    }
  });

  /** The same character can appear in two overlapping screenshots, and be read slightly differently in each. */
  function mergeScreenshots(rows) {
    const key = r => ScreenshotOCR.fold(r.name).replace(/[il1]/g, 'l').replace(/0/g, 'o');
    const kept = [];
    /* One picture may show the world where another does not. */
    const worlds = new Set(rows.map(r => r.world).filter(Boolean));
    if (worlds.size === 1) rows.forEach(r => { r.world = [...worlds][0]; });
    rows.forEach(r => {
      const twin = r.name && kept.find(k => k.image !== r.image && k.cls === r.cls && k.level === r.level && key(k) === key(r));
      if (!twin) { kept.push(r); return; }
      if (twin.doubt && !r.doubt) kept[kept.indexOf(twin)] = r;
    });
    return kept;
  }

  /* ── Search: look up names from Nexon (one name per line), cache, 5s cooldown, parallel lookups ── */
  const importLookupBtn = document.getElementById('importLookupBtn');
  const importLookupRegion = document.getElementById('importLookupRegion');
  const importLookupStatus = document.getElementById('importLookupStatus');
  const importLookupCache = new Map(); // key: region:normalizedName, value: result object or null
  let lastImportSearchEndTime = 0;
  const IMPORT_SEARCH_COOLDOWN_MS = 5000;
  const IMPORT_LOOKUP_CONCURRENCY = 4;

  async function runWithConcurrency(items, fn, updateStatus) {
    const results = [];
    let next = 0;
    async function worker() {
      while (next < items.length) {
        const i = next++;
        const item = items[i];
        if (updateStatus) updateStatus(i + 1, items.length, item.name);
        try {
          results[i] = await fn(item);
        } catch (e) {
          results[i] = null;
        }
      }
    }
    const workers = Array(Math.min(IMPORT_LOOKUP_CONCURRENCY, items.length)).fill(0).map(() => worker());
    await Promise.all(workers);
    return results;
  }

  if (importLookupBtn && importLookupStatus) {
    importLookupBtn.addEventListener('click', async () => {
      const raw = document.getElementById('importNameArea').value.trim();
      const names = raw.split('\n').map(l => l.trim()).filter(Boolean);
      if (!names.length) {
        importLookupStatus.textContent = 'Enter at least one name (one per line).';
        importLookupStatus.style.color = 'var(--danger)';
        return;
      }
      const now = Date.now();
      if (lastImportSearchEndTime && (now - lastImportSearchEndTime < IMPORT_SEARCH_COOLDOWN_MS)) {
        const wait = Math.ceil((IMPORT_SEARCH_COOLDOWN_MS - (now - lastImportSearchEndTime)) / 1000);
        importLookupStatus.textContent = 'Please wait ' + wait + ' second(s) before searching again.';
        importLookupStatus.style.color = 'var(--danger)';
        return;
      }
      const region = (importLookupRegion && importLookupRegion.value) ? importLookupRegion.value : 'gms';
      importLookupBtn.disabled = true;

      const results = new Array(names.length);
      const toFetch = [];
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const cacheKey = region + ':' + name.toLowerCase();
        const cached = importLookupCache.get(cacheKey);
        if (cached !== undefined) {
          results[i] = cached === null
            ? { name, level: null, cls: null, world: null, imageUrl: null }
            : { name: cached.name || name, level: cached.level ?? null, cls: cached.cls || null, world: cached.world || null, imageUrl: cached.imageUrl || null };
        } else {
          toFetch.push({ index: i, name });
        }
      }

      if (toFetch.length === 0) {
        importLookupStatus.textContent = `Done — ${names.length} row(s) from cache. Wait 5s before searching again.`;
        importLookupStatus.style.color = 'var(--text-muted)';
        importLookupBtn.disabled = false;
        showReview(dedupeRows(results));
        return;
      }

      importLookupStatus.textContent = `Looking up 1–${Math.min(IMPORT_LOOKUP_CONCURRENCY, toFetch.length)} of ${toFetch.length} new…`;
      importLookupStatus.style.color = 'var(--accent)';

      const lookupCharacterFn = typeof lookupCharacter === 'function' ? lookupCharacter : () => null;
      async function doOneLookup(index, name, retriesLeft = 1) {
        const cacheKey = region + ':' + name.toLowerCase();
        const emptyRow = () => ({ name, level: null, cls: null, world: null, imageUrl: null });
        for (let attempt = 0; attempt <= retriesLeft; attempt++) {
          try {
            const raw = await lookupCharacterFn(name, region);
            const result = (raw && typeof raw === 'object' && raw.result !== undefined) ? raw.result : raw;
            if (result && typeof result === 'object') {
              const row = { name: result.name || name, level: result.level ?? null, cls: result.cls || null, world: result.world || null, imageUrl: result.imageUrl || null };
              const hasData = row.level != null || row.cls || row.world || row.imageUrl;
              if (hasData) {
                importLookupCache.set(cacheKey, row);
                return { index, row };
              }
            }
            importLookupCache.set(cacheKey, null);
            if (attempt < retriesLeft) await new Promise(r => setTimeout(r, 1000));
          } catch (_) {
            if (attempt < retriesLeft) await new Promise(r => setTimeout(r, 1000));
          }
        }
        return { index, row: emptyRow() };
      }
      const fetchedResults = await runWithConcurrency(
        toFetch,
        (item) => doOneLookup(item.index, item.name),
        (done, total) => {
          importLookupStatus.textContent = `Looking up ${done}/${total}…`;
        }
      );

      let fetched = 0;
      let failed = 0;
      fetchedResults.forEach((r, j) => {
        if (r && r.row) {
          results[toFetch[j].index] = r.row;
          const hasData = r.row.level != null || r.row.cls || r.row.world || r.row.imageUrl;
          if (hasData) fetched++; else failed++;
        }
      });

      lastImportSearchEndTime = Date.now();
      let statusText = `Done — ${results.length} row(s), ${fetched} with data.`;
      if (failed > 0) statusText += ` ${failed} lookup(s) had no data — click Search again to retry.`;
      statusText += ' Wait 5s before searching again.';
      importLookupStatus.textContent = statusText;
      importLookupStatus.style.color = 'var(--text-muted)';
      importLookupBtn.disabled = false;
      showReview(dedupeRows(results));
    });
  }

  let lastImportDebug = null;

  function nameMatchesExisting(parsedName) {
    const n = (parsedName || '').trim().toLowerCase();
    if (!n) return false;
    return chars.some(c => (c.name || '').trim().toLowerCase() === n);
  }

  function dedupeRows(rows) {
    const seen = new Set();
    return rows.filter(r => {
      const key = (r.name || '').trim().toLowerCase();
      if (!key) return true;   // a name that could not be read; the user fills it in
      if (seen.has(key)) return false;
      seen.add(key); return true;
    }).map(r => ({
      ...r,
      name:       (r.name || '').trim(),
      exists:     nameMatchesExisting(r.name),
      _checked:   !nameMatchesExisting(r.name),
      preset:     r.preset    || null,
      accPresets: Array.isArray(r.accPresets) ? r.accPresets : (r.accPreset ? [r.accPreset] : []),
      stars:      r.stars ?? null,
    }));
  }

  function showReview(rows) {
    reviewRows = [...rows].sort((a, b) => (a.exists === b.exists ? 0 : a.exists ? 1 : -1));
    const newCount = reviewRows.filter(r => !r.exists).length;
    reviewTitle.textContent = `${rows.length} character(s) found — ${newCount} new`;
    reviewWrap.classList.remove('hidden');
    renderReviewTable();
  }

  function renderReviewTable() {
    reviewBody.innerHTML = '';
    reviewRows.forEach((row) => {
      const tr = document.createElement('tr');
      if (row.exists) tr.classList.add('row-exists');

      const cbTd = document.createElement('td');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'import-row-select-cb';
      cb.checked = row._checked;
      cb.disabled = row.exists;
      cb.addEventListener('change', () => { row._checked = cb.checked; });
      cbTd.appendChild(cb);

      const nameTd = document.createElement('td');
      const nameIn = document.createElement('input');
      nameIn.type = 'text'; nameIn.value = row.name;
      nameIn.addEventListener('change', () => row.name = nameIn.value.trim());
      nameTd.appendChild(nameIn);
      if (row.thumb) {
        const thumb = document.createElement('img');
        thumb.className = 'import-name-thumb';
        thumb.src = row.thumb;
        thumb.alt = 'Name in the screenshot';
        nameTd.appendChild(thumb);
      }
      if (row.doubt) {
        nameIn.classList.add('import-name-doubt');
        nameIn.title = row.doubt;
        const warn = document.createElement('div');
        warn.className = 'import-name-warning';
        warn.textContent = '⚠ Check name';
        warn.title = row.doubt;
        nameTd.appendChild(warn);
      }

      const lvlTd = document.createElement('td');
      const lvlIn = document.createElement('input');
      lvlIn.type = 'number'; lvlIn.min = 1; lvlIn.max = 300;
      lvlIn.value = row.level || ''; lvlIn.placeholder = '—';
      lvlIn.addEventListener('change', () => row.level = parseInt(lvlIn.value) || null);
      lvlTd.appendChild(lvlIn);

      const clsTd = document.createElement('td');
      const clsBtn = document.createElement('button');
      clsBtn.type = 'button';
      clsBtn.className = 'inline-picker-trigger' + (row.cls ? '' : ' picker-placeholder');
      clsBtn.setAttribute('data-open-floating-class', '1');
      const clsBtnText = document.createElement('span');
      clsBtnText.className = 'inline-picker-trigger-text';
      clsBtnText.textContent = row.cls || 'Select class…';
      const clsBtnChevron = document.createElement('span');
      clsBtnChevron.className = 'inline-picker-chevron';
      clsBtnChevron.textContent = '▼';
      clsBtn.appendChild(clsBtnText);
      clsBtn.appendChild(clsBtnChevron);
      clsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof window.openFloatingClassPicker === 'function') {
          window.openFloatingClassPicker(clsBtn, row.cls || '', (val) => {
            row.cls = val || '';
            clsBtnText.textContent = val || 'Select class…';
            clsBtn.classList.toggle('picker-placeholder', !val);
          });
        }
      });
      clsTd.appendChild(clsBtn);

      const worldTd = document.createElement('td');
      const worldBtn = document.createElement('button');
      worldBtn.type = 'button';
      worldBtn.className = 'inline-picker-trigger' + (row.world ? '' : ' picker-placeholder');
      worldBtn.setAttribute('data-open-floating-world', '1');
      const worldBtnText = document.createElement('span');
      worldBtnText.className = 'inline-picker-trigger-text';
      worldBtnText.textContent = row.world || 'Select world…';
      const worldBtnChevron = document.createElement('span');
      worldBtnChevron.className = 'inline-picker-chevron';
      worldBtnChevron.textContent = '▼';
      worldBtn.appendChild(worldBtnText);
      worldBtn.appendChild(worldBtnChevron);
      worldBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof window.openFloatingWorldPicker === 'function') {
          window.openFloatingWorldPicker(worldBtn, row.world || '', (val) => {
            row.world = val || '';
            worldBtnText.textContent = val || 'Select world…';
            worldBtn.classList.toggle('picker-placeholder', !val);
          });
        }
      });
      worldTd.appendChild(worldBtn);

      const presetTd = document.createElement('td');
      const gearPresetWrap = document.createElement('div');
      gearPresetWrap.className = 'import-gear-preset-wrap';
      const presetSel = document.createElement('select');
      presetSel.disabled = row.exists;
      const pNone = document.createElement('option');
      pNone.value = ''; pNone.textContent = '— None —';
      presetSel.appendChild(pNone);
      const gearList = typeof getFullGearPresetList === 'function' ? getFullGearPresetList() : GEAR_PRESETS;
      const customGearCount = (typeof getCustomGearPresets === 'function' ? getCustomGearPresets() : []).length;
      gearList.forEach((p, i) => {
        if (i === 0 && customGearCount > 0) {
          const co = document.createElement('option');
          co.disabled = true;
          co.textContent = 'Custom';
          presetSel.appendChild(co);
        }
        if (i === customGearCount && customGearCount > 0) {
          const d = document.createElement('option');
          d.disabled = true;
          d.textContent = 'Default';
          presetSel.appendChild(d);
        }
        const opt = document.createElement('option');
        opt.value = p.name; opt.textContent = p.name;
        if (p.name === row.preset) opt.selected = true;
        presetSel.appendChild(opt);
      });
      presetSel.addEventListener('change', () => { row.preset = presetSel.value || null; });
      const gearPresetChevron = document.createElement('span');
      gearPresetChevron.className = 'import-gear-preset-chevron';
      gearPresetChevron.textContent = '▼';
      gearPresetWrap.appendChild(presetSel);
      gearPresetWrap.appendChild(gearPresetChevron);
      presetTd.appendChild(gearPresetWrap);

      const accPresetTd = document.createElement('td');
      accPresetTd.className = 'import-acc-presets-cell';
      const accOrder = typeof getFullAccessoryPresetOrder === 'function' ? getFullAccessoryPresetOrder() : ACCESSORY_PRESETS.map(x => x.name);
      const customAccCount = (typeof getCustomAccessoryPresets === 'function' ? getCustomAccessoryPresets() : []).length;
      function accSummary(selected) {
        if (!selected || selected.length === 0) return '— None —';
        if (selected.length <= 2) return selected.join(', ');
        return selected[0] + ' +' + (selected.length - 1);
      }
      const accTrigger = document.createElement('button');
      accTrigger.type = 'button';
      accTrigger.className = 'inline-picker-trigger acc-preset-multi-trigger' + (row.exists ? ' picker-placeholder' : '');
      accTrigger.disabled = row.exists;
      const accTriggerText = document.createElement('span');
      accTriggerText.className = 'acc-preset-trigger-text';
      accTriggerText.textContent = accSummary(row.accPresets || []);
      const accTriggerChevron = document.createElement('span');
      accTriggerChevron.className = 'acc-preset-trigger-chevron';
      accTriggerChevron.textContent = '▼';
      accTrigger.appendChild(accTriggerText);
      accTrigger.appendChild(accTriggerChevron);
      const accPanel = document.createElement('div');
      accPanel.className = 'acc-preset-multi-panel hidden';
      accPanel.setAttribute('role', 'listbox');
      accOrder.forEach((name, i) => {
        if (i === 0 && customAccCount > 0) {
          const customDiv = document.createElement('div');
          customDiv.className = 'preset-list-divider preset-list-divider-custom';
          customDiv.textContent = 'Custom';
          accPanel.appendChild(customDiv);
        }
        if (i === customAccCount && customAccCount > 0) {
          const div = document.createElement('div');
          div.className = 'preset-list-divider preset-list-divider-custom';
          div.textContent = 'Default';
          accPanel.appendChild(div);
        }
        const label = document.createElement('label');
        label.className = 'acc-preset-multi-option';
        label.style.cssText = 'display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;padding:4px 8px;white-space:nowrap';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'import-acc-cb';
        cb.value = name;
        cb.checked = (row.accPresets || []).includes(name);
        cb.addEventListener('change', () => {
          row.accPresets = Array.from(accPanel.querySelectorAll('.import-acc-cb:checked')).map(el => el.value);
          accTriggerText.textContent = accSummary(row.accPresets);
          accTrigger.classList.toggle('picker-placeholder', !row.accPresets || row.accPresets.length === 0);
        });
        label.appendChild(cb);
        label.appendChild(document.createTextNode(name));
        accPanel.appendChild(label);
      });
      accPresetTd.appendChild(accTrigger);
      accPresetTd.appendChild(accPanel);
      accPanel._container = accPresetTd;
      accPanel.addEventListener('click', (e) => e.stopPropagation());
      function closeAccPanel(panel, container) {
        panel.classList.add('hidden');
        if (panel.parentElement === document.body) document.body.removeChild(panel);
        if (container && panel.parentElement !== container) container.appendChild(panel);
      }
      accTrigger.addEventListener('click', (e) => {
        e.stopPropagation();
        if (row.exists) return;
        const wasOpen = accPanel.parentElement === document.body;
        document.querySelectorAll('.acc-preset-multi-panel').forEach(p => {
          if (p.parentElement === document.body) closeAccPanel(p, p._container);
        });
        if (wasOpen) return;
        document.body.appendChild(accPanel);
        const rect = accTrigger.getBoundingClientRect();
        accPanel.style.position = 'fixed';
        accPanel.style.left = rect.left + 'px';
        accPanel.style.top = (rect.bottom + 2) + 'px';
        accPanel.style.minWidth = rect.width + 'px';
        accPanel.style.zIndex = '10000';
        accPanel.classList.remove('hidden');
        document.addEventListener('click', function onClose() {
          closeAccPanel(accPanel, accPresetTd);
          document.removeEventListener('click', onClose);
        }, { once: true });
      });

      const starsTd   = document.createElement('td');
      const starsWrap = document.createElement('div');
      starsWrap.className = 'stars-cell';
      [10, 15, 18, 22].forEach(n => {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'sf-quick';
        btn.dataset.sf = String(n); btn.textContent = n;
        if (row.exists) btn.disabled = true;
        starsWrap.appendChild(btn);
      });
      const starsIn = document.createElement('input');
      starsIn.type = 'number'; starsIn.min = 0; starsIn.max = 25;
      starsIn.className = 'form-input stars-type-input';
      starsIn.placeholder = '—'; starsIn.disabled = row.exists;
      starsIn.value = row.stars != null ? row.stars : '';
      starsWrap.appendChild(starsIn);
      if (!row.exists) {
        const sfq = initSfQuick(starsWrap, starsIn);
        sfq.reset(row.stars);
      }
      starsIn.addEventListener('input', () => {
        if (row.exists) return;
        const v = starsIn.value.trim();
        row.stars = v === '' ? null : parseInt(v, 10);
      });
      starsTd.appendChild(starsWrap);

      const statusTd = document.createElement('td');
      statusTd.innerHTML = row.exists
        ? '<span class="badge-exists">Already exists</span>'
        : '<span class="badge-new">New</span>';

      tr.append(cbTd, nameTd, lvlTd, clsTd, worldTd, presetTd, accPresetTd, starsTd, statusTd);
      reviewBody.appendChild(tr);
    });
  }

  document.getElementById('importSelectAll').addEventListener('change', function () {
    reviewBody.querySelectorAll('.import-row-select-cb:not(:disabled)').forEach((cb, i) => {
      cb.checked = this.checked;
      const newRows = reviewRows.filter(r => !r.exists);
      if (newRows[i]) newRows[i]._checked = this.checked;
    });
  });

  const importDebugCheckbox = document.getElementById('importDebugCheckbox');
  const importDebugWrap = document.getElementById('importDebugWrap');
  const importViewDebugBtn = document.getElementById('importViewDebugBtn');
  if (importDebugCheckbox) {
    importDebugCheckbox.checked = localStorage.getItem('ll_import_debug') === '1';
    importDebugCheckbox.addEventListener('change', () => {
      localStorage.setItem('ll_import_debug', importDebugCheckbox.checked ? '1' : '');
    });
  }
  if (importViewDebugBtn && importDebugWrap) {
    importViewDebugBtn.addEventListener('click', () => {
      const wasHidden = importDebugWrap.classList.contains('hidden');
      importDebugWrap.classList.toggle('hidden');
      if (wasHidden) {
        importDebugWrap.textContent = lastImportDebug
          ? JSON.stringify(lastImportDebug, null, 2)
          : 'No debug data. Enable "Log parsing details" and process an image.';
      }
    });
  }
  const importCopyDebugBtn = document.getElementById('importCopyDebugBtn');
  if (importCopyDebugBtn) {
    importCopyDebugBtn.addEventListener('click', async () => {
      if (!lastImportDebug) {
        importCopyDebugBtn.textContent = 'No debug data';
        setTimeout(() => { importCopyDebugBtn.textContent = 'Copy debug to clipboard'; }, 1500);
        return;
      }
      const json = JSON.stringify(lastImportDebug, null, 2);
      try {
        await navigator.clipboard.writeText(json);
        importCopyDebugBtn.textContent = 'Copied!';
        setTimeout(() => { importCopyDebugBtn.textContent = 'Copy debug to clipboard'; }, 2000);
      } catch (e) {
        importCopyDebugBtn.textContent = 'Copy failed';
        setTimeout(() => { importCopyDebugBtn.textContent = 'Copy debug to clipboard'; }, 2000);
      }
    });
  }

  document.getElementById('importConfirmBtn').addEventListener('click', () => {
    const toAdd = reviewRows.filter(r => !r.exists && r._checked && r.name.trim());
    const missingClass = toAdd.filter(r => !(r.cls && r.cls.trim()));
    const unnamed = reviewRows.filter(r => !r.exists && r._checked && !r.name.trim()).length;
    if (unnamed) {
      alert(unnamed + ' selected character(s) have no name. Type the name, or untick the row.');
      return;
    }
    if (missingClass.length) {
      alert('Please select a class for all selected characters.');
      return;
    }
    const limit = typeof MAX_CHARACTERS !== 'undefined' ? MAX_CHARACTERS : 999;
    const slotsLeft = limit - chars.length;
    if (slotsLeft <= 0 && toAdd.length) {
      alert('Character limit (' + limit + ') reached. Remove a character to add more.');
      return;
    }
    if (toAdd.length) {
      const capped = toAdd.slice(0, slotsLeft);
      if (capped.length < toAdd.length) {
        alert('Character limit is ' + limit + '. Only the first ' + capped.length + ' selected character(s) were added.');
      }
      const lastWorld = localStorage.getItem('ll_last_world') || null;
      capped.forEach(r => {
        let gear = {};
        if (r.gear) {
          SLOTS.forEach(s => { gear[s] = r.gear[s] || { item: 'None', stars: 0 }; });
        } else {
          SLOTS.forEach(s => { gear[s] = { item: 'None', stars: 0 }; });
          if (r.accPresets && r.accPresets.length) applyAccessoryPresets(gear, r.accPresets);
          if (r.preset)        applyPreset(gear, r.preset,    r.cls);
          if (r.stars != null) setAllStars(gear, r.stars);
        }
        chars.push({
          id: Date.now().toString(36) + Math.random().toString(36).slice(2),
          name:      r.name.trim(),
          level:     r.level || null,
          cls:       r.cls   || null,
          world:     r.world || lastWorld,
          imageUrl:  r.imageUrl || null,
          viewMode: 'expanded',
          gear,
          innerAbility: {
            line1: { rarity: 'Epic', type: 'All Stats', value: '+15' },
            line2: { rarity: 'Rare', type: 'All Stats', value: '+5' },
            line3: { rarity: 'Rare', type: 'All Stats', value: '+5' },
          },
        });
      });
      if (typeof trackCharactersAdded === 'function') trackCharactersAdded(capped.length);
      save();
      render();
    }
    closeImport();
  });

  /* ── Per-character gear import (hamburger → Import gear from screenshot) ── */
  let gearImportCharIdx = null;
  let gearImportRecognizedGear = null;
  let gearImportSelectedFile = null;

  const gearImportOverlay   = document.getElementById('gearImportOverlay');
  const gearImportCharName  = document.getElementById('gearImportCharName');
  const gearImportDropzone  = document.getElementById('gearImportDropzone');
  const gearImportFileInput = document.getElementById('gearImportFileInput');
  const gearImportDropLabel = document.getElementById('gearImportDropLabel');
  const gearImportProcessBtn = document.getElementById('gearImportProcessBtn');
  const gearImportProgress   = document.getElementById('gearImportProgress');
  const gearImportApplyBtn  = document.getElementById('gearImportApplyBtn');
  const gearImportCancelBtn = document.getElementById('gearImportCancelBtn');
  const gearImportResultsWrap = document.getElementById('gearImportResultsWrap');
  const gearImportResults   = document.getElementById('gearImportResults');

  function closeGearImport() {
    gearImportOverlay.classList.add('hidden');
    gearImportCharIdx = null;
    gearImportRecognizedGear = null;
    gearImportSelectedFile = null;
    gearImportFileInput.value = '';
    gearImportDropLabel.textContent = 'Drop equipment screenshot or click to browse';
    gearImportProcessBtn.disabled = true;
    gearImportApplyBtn.disabled = true;
    gearImportProgress.textContent = '';
    if (gearImportResultsWrap) gearImportResultsWrap.classList.add('hidden');
    if (gearImportResults) gearImportResults.innerHTML = '';
  }

  function setGearImportFile(file) {
    gearImportSelectedFile = file || null;
    if (gearImportResultsWrap) gearImportResultsWrap.classList.add('hidden');
    if (gearImportResults) gearImportResults.innerHTML = '';
    if (file) {
      gearImportDropLabel.textContent = file.name;
      gearImportProcessBtn.disabled = false;
      gearImportRecognizedGear = null;
      gearImportApplyBtn.disabled = true;
    } else {
      gearImportDropLabel.textContent = 'Drop equipment screenshot or click to browse';
      gearImportProcessBtn.disabled = true;
      gearImportApplyBtn.disabled = true;
    }
    gearImportProgress.textContent = '';
  }

  function renderGearImportResults(gear) {
    if (!gear || !gearImportResults) return;
    const slotOrder = typeof EQUIPMENT_SCREENSHOT_SLOTS !== 'undefined' ? EQUIPMENT_SCREENSHOT_SLOTS : (typeof SLOTS !== 'undefined' ? SLOTS : []);
    const lines = [];
    slotOrder.forEach(slot => {
      const entry = gear[slot];
      const item = entry && entry.item && entry.item !== 'None' ? entry.item : null;
      if (item) lines.push({ slot, item });
    });
    const esc = typeof escHtml === 'function' ? escHtml : s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    gearImportResults.innerHTML = lines.length
      ? lines.map(({ slot, item }) => `<div>${esc(slot)}: ${esc(item)}</div>`).join('')
      : '<div style="color:var(--text-muted)">No gear recognised. Try a clearer screenshot or apply and edit manually.</div>';
    if (gearImportResultsWrap) gearImportResultsWrap.classList.remove('hidden');
  }

  window.openGearImportModal = function(idx) {
    if (idx == null || !chars[idx]) return;
    gearImportCharIdx = idx;
    gearImportRecognizedGear = null;
    gearImportSelectedFile = null;
    if (gearImportCharName) gearImportCharName.textContent = 'Character: ' + (chars[idx].name || 'Unnamed');
    gearImportFileInput.value = '';
    gearImportDropLabel.textContent = 'Drop equipment screenshot or click to browse';
    gearImportProcessBtn.disabled = true;
    gearImportApplyBtn.disabled = true;
    gearImportProgress.textContent = '';
    if (gearImportResultsWrap) gearImportResultsWrap.classList.add('hidden');
    if (gearImportResults) gearImportResults.innerHTML = '';
    gearImportOverlay.classList.remove('hidden');
  };

  if (gearImportDropzone) {
    gearImportDropzone.addEventListener('click', e => { if (e.target !== gearImportFileInput) gearImportFileInput.click(); });
    gearImportDropzone.addEventListener('dragover', e => { e.preventDefault(); gearImportDropzone.classList.add('drag-over'); });
    gearImportDropzone.addEventListener('dragleave', () => gearImportDropzone.classList.remove('drag-over'));
    gearImportDropzone.addEventListener('drop', e => {
      e.preventDefault();
      gearImportDropzone.classList.remove('drag-over');
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && f.type.startsWith('image/')) setGearImportFile(f);
    });
  }
  gearImportFileInput.addEventListener('change', () => setGearImportFile(gearImportFileInput.files && gearImportFileInput.files[0]));

  gearImportProcessBtn.addEventListener('click', async () => {
    const file = gearImportSelectedFile || (gearImportFileInput.files && gearImportFileInput.files[0]);
    if (!file) return;
    gearImportProcessBtn.disabled = true;
    gearImportProgress.textContent = 'Loading OCR…';
    try {
      gearImportProgress.textContent = 'Recognising…';
      const worker = await ScreenshotOCR.createWorker();
      const result = await processEquipmentScreenshot(file, worker);
      await worker.terminate();
      gearImportRecognizedGear = result.gear;
      gearImportApplyBtn.disabled = false;
      gearImportProgress.textContent = 'Done — review below and click Apply to use this gear.';
      renderGearImportResults(gearImportRecognizedGear);
    } catch (err) {
      gearImportProgress.textContent = '❌ ' + (err.message || 'Error');
      gearImportProcessBtn.disabled = false;
    }
  });

  gearImportApplyBtn.addEventListener('click', () => {
    if (gearImportCharIdx == null || !gearImportRecognizedGear) return;
    const c = chars[gearImportCharIdx];
    if (!c) { closeGearImport(); return; }
    c.gear = c.gear || {};
    SLOTS.forEach(s => { c.gear[s] = gearImportRecognizedGear[s] || { item: 'None', stars: 0 }; });
    save();
    render();
    closeGearImport();
  });

  if (gearImportCancelBtn) gearImportCancelBtn.addEventListener('click', closeGearImport);
  if (gearImportOverlay) gearImportOverlay.addEventListener('click', e => { if (e.target === gearImportOverlay) closeGearImport(); });
})();

/* ────────────────────────────────────────────────────────────────
   CLASS HOVER TOOLTIP
──────────────────────────────────────────────────────────────── */
(function () {
  const tip = document.getElementById('cls-tooltip');
  let timer = null;

  function showTip(el) {
    const cls   = el.dataset.clsTooltip;
    const level = el.dataset.clsLevel || '';
    if (!cls) return;

    tip.innerHTML = buildClassTooltipHTML(cls, level);

    tip.style.visibility = 'hidden';
    tip.classList.add('visible');

    const elRect  = el.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const margin  = 8;

    let top  = elRect.bottom + 6;
    let left = elRect.left;

    if (left + tipRect.width > window.innerWidth - margin) {
      left = window.innerWidth - tipRect.width - margin;
    }
    if (left < margin) left = margin;
    if (top + tipRect.height > window.innerHeight - margin) {
      top = elRect.top - tipRect.height - 6;
    }

    tip.style.top  = top  + 'px';
    tip.style.left = left + 'px';
    tip.style.visibility = '';
  }

  function hideTip() {
    clearTimeout(timer);
    timer = null;
    tip.classList.remove('visible');
  }

  document.addEventListener('mouseover', e => {
    const el = e.target;
    if (!el.dataset || !el.dataset.clsTooltip) return;
    clearTimeout(timer);
    timer = setTimeout(() => showTip(el), 500);
  });

  document.addEventListener('mouseout', e => {
    const el = e.target;
    if (!el.dataset || !el.dataset.clsTooltip) return;
    hideTip();
  });
})();
