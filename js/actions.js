'use strict';

/* ────────────────────────────────────────────────────────────────
   CHARACTER ACTIONS
──────────────────────────────────────────────────────────────── */

/**
 * Toggles a character's view mode through the cycle: expanded → compact → collapsed → expanded.
 * Updates the DOM without re-rendering by applying/removing CSS classes and inline styles.
 * @param {number} idx - Index of the character in the chars array
 */
function toggleChar(idx) {
  // Cycle through: expanded -> compact -> collapsed -> expanded
  const current = chars[idx].viewMode || 'expanded';
  const modes = ['expanded', 'compact', 'collapsed'];
  const currentIndex = modes.indexOf(current);
  const nextIndex = (currentIndex + 1) % modes.length;
  const previousMode = chars[idx].viewMode;
  chars[idx].viewMode = modes[nextIndex];
  
  save();
  const section = document.querySelector(`#char-list .char-section[data-idx="${idx}"]`);
  if (section) {
    // Clear inline styles from compact mode if switching away from it
    if (previousMode === 'compact') {
      section.querySelectorAll('.compact-chip, .compact-star-wrap').forEach(el => {
        el.style.background = '';
        el.style.color = '';
      });
      section.querySelectorAll('.gear-slot').forEach(slot => {
        slot.style.background = '';
      });
    }
    
    section.classList.remove('expanded', 'compact', 'collapsed');
    section.classList.add(chars[idx].viewMode);
    
    // Re-apply inline styles when switching TO compact mode
    if (chars[idx].viewMode === 'compact') {
      const char = chars[idx];
      section.querySelectorAll('.compact-chip').forEach(chip => {
        const slot = chip.dataset.slot;
        const gd = char.gear[slot] || { item: 'None', stars: 0 };
        const gearSet = typeof getSetForItem !== 'undefined' ? getSetForItem(gd.item, slot) : null;
        if (gearSet?.color) {
          chip.style.color = gearSet.color;
          chip.style.background = gearSet.color + '1A';
        } else {
          chip.style.background = '#373737';
        }
      });
      section.querySelectorAll('.compact-star-wrap').forEach(wrap => {
        const slot = wrap.dataset.slot;
        const gd = char.gear[slot] || { item: 'None', stars: 0 };
        const gearSet = typeof getSetForItem !== 'undefined' ? getSetForItem(gd.item, slot) : null;
        if (gearSet?.color) {
          wrap.style.background = gearSet.color + '1A';
        } else {
          wrap.style.background = '#373737';
        }
      });
    }
    
    const btn = section.querySelector('.toggle-btn');
    if (btn) {
      const titles = { expanded: 'Compact', compact: 'Collapse', collapsed: 'Expand' };
      btn.title = titles[chars[idx].viewMode] || 'Toggle';
    }
  }
  if (typeof updateToggleBtn === 'function') updateToggleBtn();
}

/**
 * Toggles all characters to the next view mode in the cycle.
 * Determines the most common current mode and cycles all characters to the next mode.
 * Optimized to avoid full re-render by manipulating CSS classes and inline styles.
 */
function toggleAll() {
  // Cycle through all three modes: expanded -> compact -> collapsed -> expanded
  // Determine the most common mode, or default to expanded
  const modeCounts = { expanded: 0, compact: 0, collapsed: 0 };
  chars.forEach(c => {
    const mode = c.viewMode || 'expanded';
    modeCounts[mode]++;
  });
  
  // Find the most common mode
  let currentMode = 'expanded';
  let maxCount = 0;
  for (const [mode, count] of Object.entries(modeCounts)) {
    if (count > maxCount) {
      maxCount = count;
      currentMode = mode;
    }
  }
  
  // Cycle to next mode
  const modes = ['expanded', 'compact', 'collapsed'];
  const currentIndex = modes.indexOf(currentMode);
  const nextIndex = (currentIndex + 1) % modes.length;
  const targetMode = modes[nextIndex];
  
  chars.forEach(c => { c.viewMode = targetMode; });
  save();
  
  document.querySelectorAll('#char-list .char-section').forEach((section, i) => {
    const idx = parseInt(section.dataset.idx, 10);
    if (isNaN(idx)) return;
    
    // Clear inline styles from compact mode if switching away from it
    if (currentMode === 'compact') {
      section.querySelectorAll('.compact-chip, .compact-star-wrap').forEach(el => {
        el.style.background = '';
        el.style.color = '';
      });
      section.querySelectorAll('.gear-slot').forEach(slot => {
        slot.style.background = '';
      });
    }
    
    section.classList.remove('expanded', 'compact', 'collapsed');
    section.classList.add(chars[idx].viewMode);
    
    // Re-apply inline styles when switching TO compact mode
    if (targetMode === 'compact') {
      const char = chars[idx];
      section.querySelectorAll('.compact-chip').forEach(chip => {
        const slot = chip.dataset.slot;
        const gd = char.gear[slot] || { item: 'None', stars: 0 };
        const gearSet = typeof getSetForItem !== 'undefined' ? getSetForItem(gd.item, slot) : null;
        if (gearSet?.color) {
          chip.style.color = gearSet.color;
          chip.style.background = gearSet.color + '1A';
        } else {
          chip.style.background = '#373737';
        }
      });
      section.querySelectorAll('.compact-star-wrap').forEach(wrap => {
        const slot = wrap.dataset.slot;
        const gd = char.gear[slot] || { item: 'None', stars: 0 };
        const gearSet = typeof getSetForItem !== 'undefined' ? getSetForItem(gd.item, slot) : null;
        if (gearSet?.color) {
          wrap.style.background = gearSet.color + '1A';
        } else {
          wrap.style.background = '#373737';
        }
      });
    }
    
    const btn = section.querySelector('.toggle-btn');
    if (btn) {
      const titles = { expanded: 'Compact', compact: 'Collapse', collapsed: 'Expand' };
      btn.title = titles[chars[idx].viewMode] || 'Toggle';
    }
  });
  if (typeof updateToggleBtn === 'function') updateToggleBtn();
}

/** Swaps one character's gear to the next view: Starforce, Potential, then Bonus Potential on Interactive worlds. */
function toggleGearView(idx) {
  const char = chars[idx];
  char.gearView = getNextGearView(char);
  save();
  closeIAPanel();
  hidePotentialTooltip();
  const section = document.querySelector(`#char-list .char-section[data-idx="${idx}"]`);
  if (section) applyGearView(section, char);
  updateGearViewAllBtn();
}

/** Switches every character to the view most of them are not in: Starforce or Potential. */
function toggleAllGearViews() {
  const target = getGearViewAllTarget();
  chars.forEach(c => { c.gearView = target; });
  save();
  closeIAPanel();
  hidePotentialTooltip();
  document.querySelectorAll('#char-list .char-section').forEach(section => {
    applyGearView(section, chars[sectionIdx(section)]);
  });
  updateGearViewAllBtn();
}

function deleteChar(idx) {
  if (typeof window.openDeleteConfirmModal === 'function') {
    window.openDeleteConfirmModal([idx]);
  } else {
    if (!confirm(`Remove "${chars[idx].name}" from your list?`)) return;
    chars.splice(idx, 1);
    save();
    render();
  }
}

function editChar(idx) {
  const c = chars[idx];
  editingIdx = idx;
  openModal({
    name:     c.name,
    level:    c.level ?? '',
    cls:      c.cls   ?? '',
    world:    c.world ?? '',
    imageUrl: c.imageUrl ?? '',
  });
  document.getElementById('modalTitle').textContent = 'Edit Character';
  document.getElementById('confirmAddBtn').textContent = 'Save Changes';
}

/* Small transient status label near a character row (best-effort) */
function showTempStatus(idx, msg, cls, ms = 3000) {
  const sec = document.querySelector(`.char-section[data-idx="${idx}"]`);
  if (!sec) return;
  let lbl = sec.querySelector('.refresh-lbl');
  if (!lbl) {
    lbl = document.createElement('span');
    lbl.className = 'refresh-lbl';
    lbl.style.cssText = 'font-size:10px;margin-left:4px;';
    const nameEl = sec.querySelector('.char-name');
    if (nameEl) nameEl.parentElement.appendChild(lbl);
  }
  lbl.textContent = msg;
  lbl.style.color = cls === 'ok' ? 'var(--success)' : cls === 'err' ? 'var(--danger)' : 'var(--accent)';
  clearTimeout(lbl._t);
  lbl._t = setTimeout(() => { lbl.textContent = ''; }, ms);
}

/* ────────────────────────────────────────────────────────────────
   DRAG & DROP
──────────────────────────────────────────────────────────────── */
let _dndTarget = null;  // the one row currently showing a drop indicator

function _dndClearIndicators() {
  if (_dndTarget) _dndTarget.classList.remove('drop-before', 'drop-after');
  _dndTarget = null;
}

function _dndShowIndicator(section, before) {
  const cls = before ? 'drop-before' : 'drop-after';
  if (_dndTarget === section && section.classList.contains(cls)) return;
  _dndClearIndicators();
  section.classList.add(cls);
  _dndTarget = section;
}

function _dndDropBefore(section, clientY) {
  const rect = section.getBoundingClientRect();
  return clientY < rect.top + rect.height / 2;
}

/**
 * Moves a character to a new position by moving its existing row, instead of rebuilding the list.
 * Rows look up their index with sectionIdx(), so only the rows between the two positions are renumbered.
 * @param {number} from - Current index in chars
 * @param {number} to - Index in chars after the move
 */
function moveChar(from, to) {
  if (from === to) return;
  const list = document.getElementById('char-list');
  const rows = [...list.querySelectorAll('.char-section')];

  // Open menus and panels hold the old index
  document.querySelectorAll('.gear-sel-panel, .handle-menu').forEach(el => el.remove());
  if (typeof closeIAPanel === 'function') closeIAPanel();

  const [movedChar] = chars.splice(from, 1);
  chars.splice(to, 0, movedChar);
  save();

  list.insertBefore(rows[from], to > from ? rows[to].nextSibling : rows[to]);
  const [movedRow] = rows.splice(from, 1);
  rows.splice(to, 0, movedRow);
  for (let i = Math.min(from, to); i <= Math.max(from, to); i++) setRowIndex(rows[i], i);
}

function setupDnD(section) {
  const handle = section.querySelector('.drag-handle');
  if (handle) {
    handle.draggable = true;
    handle.addEventListener('dragstart', (e) => {
      dragSrcIdx = sectionIdx(section);
      e.dataTransfer.effectAllowed = 'move';
      setTimeout(() => section.style.opacity = '.4', 0);
    });
    handle.addEventListener('dragend', () => {
      section.style.opacity = '';
      _dndClearIndicators();
      dragSrcIdx = null;
    });
  }

  section.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragSrcIdx === null || dragSrcIdx === sectionIdx(section)) return;
    _dndShowIndicator(section, _dndDropBefore(section, e.clientY));
  });

  section.addEventListener('dragleave', (e) => {
    if (_dndTarget === section && !section.contains(e.relatedTarget)) _dndClearIndicators();
  });

  section.addEventListener('drop', (e) => {
    e.preventDefault();
    _dndClearIndicators();
    const idx = sectionIdx(section);
    if (dragSrcIdx === null || dragSrcIdx === idx) return;

    const adj = dragSrcIdx < idx ? idx - 1 : idx;
    moveChar(dragSrcIdx, _dndDropBefore(section, e.clientY) ? adj : adj + 1);
    dragSrcIdx = null;
  });
}
