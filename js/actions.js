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

const DRAG_START_PX = 5;           // less movement than this is a click, which opens the row menu
const DRAG_SCROLL_EDGE_PX = 90;    // the page scrolls while the pointer is this close to the top or bottom
const DRAG_SCROLL_MAX_SPEED = 2.4; // pixels per millisecond, right at the edge

let endRowDrag = null;  // set while a row is held

/** Lets the row's handle drag it. The other rows shift to preview the order that letting go would give. */
function setupDnD(section) {
  const handle = section.querySelector('.drag-handle');
  handle.addEventListener('pointerdown', (down) => {
    if (down.button !== 0 || !down.isPrimary || endRowDrag) return;
    handle.setPointerCapture(down.pointerId);
    const stop = new AbortController();
    const on = (type, fn) => document.addEventListener(type, fn, { signal: stop.signal });
    let drag = null;

    on('pointermove', (e) => {
      if (e.pointerId !== down.pointerId) return;
      if (!drag && Math.abs(e.clientY - down.clientY) >= DRAG_START_PX) drag = startRowDrag(section, down);
      if (drag) drag.pointerY = e.clientY;
    });
    const finish = (commit) => {
      stop.abort();
      if (!drag) return;
      endRowDrag(commit);
      swallowNextClick();
    };
    on('pointerup', (e) => { if (e.pointerId === down.pointerId) finish(true); });
    on('pointercancel', (e) => { if (e.pointerId === down.pointerId) finish(false); });
    on('keydown', (e) => { if (e.key === 'Escape' && drag) finish(false); });
  });
}

/** Letting go also sends a click, which would open the row menu. After Escape that click comes later, on release. */
function swallowNextClick() {
  const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
  const stop = new AbortController();
  window.addEventListener('click', swallow, { capture: true, once: true, signal: stop.signal });
  window.addEventListener('pointerdown', () => stop.abort(), { capture: true, signal: stop.signal });
}

function startRowDrag(section, down) {
  const list = document.getElementById('char-list');
  const rows = [...list.querySelectorAll('.char-section')];
  const from = sectionIdx(section);
  const scroller = document.scrollingElement;
  const startScroll = scroller.scrollTop;
  // Measured once: shifting rows with transforms does not change the layout
  const boxes = rows.map(row => ({ top: row.offsetTop, bottom: row.offsetTop + row.offsetHeight }));
  const held = boxes[from];
  const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
  const shift = held.bottom - held.top + gap;
  const drag = { pointerY: down.clientY };
  let to = from;
  let frame = 0;
  let lastTime = performance.now();

  list.classList.add('dragging');
  list.style.overflowAnchor = 'none'; // the browser must not scroll to follow rows that change place
  section.classList.add('held');

  /** A row gives way once the held row's leading edge passes its middle. */
  function findTarget(offset) {
    let target = from;
    if (offset > 0) while (target < rows.length - 1 && held.bottom + offset > (boxes[target + 1].top + boxes[target + 1].bottom) / 2) target++;
    else while (target > 0 && held.top + offset < (boxes[target - 1].top + boxes[target - 1].bottom) / 2) target--;
    return target;
  }

  function shiftOf(i, target) {
    if (i > from && i <= target) return -shift;
    if (i < from && i >= target) return shift;
    return 0;
  }

  function showTarget(target) {
    if (target === to) return;
    for (let i = Math.min(from, to, target); i <= Math.max(from, to, target); i++) {
      const y = shiftOf(i, target);
      if (i !== from && y !== shiftOf(i, to)) rows[i].style.transform = y ? `translateY(${y}px)` : '';
    }
    to = target;
  }

  function autoScroll(elapsed) {
    const y = drag.pointerY;
    const below = y - (window.innerHeight - DRAG_SCROLL_EDGE_PX);
    const above = DRAG_SCROLL_EDGE_PX - y;
    // Only in the direction of the drag, so picking up a row near the edge doesn't scroll
    const depth = below > 0 && y > down.clientY ? below : above > 0 && y < down.clientY ? -above : 0;
    if (!depth) return;
    const strength = Math.min(1, Math.abs(depth) / DRAG_SCROLL_EDGE_PX);
    const step = Math.max(1, strength * strength * DRAG_SCROLL_MAX_SPEED * elapsed);
    scroller.scrollBy({ top: Math.sign(depth) * step, behavior: 'instant' });
  }

  function update() {
    const wanted = drag.pointerY - down.clientY + scroller.scrollTop - startScroll;
    const offset = Math.max(boxes[0].top - held.top, Math.min(boxes[rows.length - 1].bottom - held.bottom, wanted));
    section.style.transform = `translateY(${offset}px)`;
    showTarget(findTarget(offset));
  }

  function tick(now) {
    autoScroll(Math.min(50, Math.max(0, now - lastTime)));
    lastTime = now;
    update();
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);

  endRowDrag = (commit) => {
    cancelAnimationFrame(frame);
    endRowDrag = null;
    if (commit) update();
    const before = section.getBoundingClientRect().top;
    list.classList.remove('dragging');
    rows.forEach(row => { row.style.transform = ''; });
    // The list may have been rebuilt during the drag, for example by Refresh Roster
    if (commit && section.isConnected) moveChar(from, to);
    const after = section.getBoundingClientRect().top;

    const settle = section.animate([{ transform: `translateY(${before - after}px)` }, { transform: 'none' }], { duration: 150, easing: 'ease-out' });
    settle.onfinish = settle.oncancel = () => section.classList.remove('held');
    requestAnimationFrame(() => { list.style.overflowAnchor = ''; });
  };
  return drag;
}
