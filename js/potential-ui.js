'use strict';

/* ────────────────────────────────────────────────────────────────
   POTENTIAL VIEW, PICKER & TOOLTIP
   Looks like Inner Ability on purpose: shares its .ia-header, .ia-line-btn and .ia-panel styles.
──────────────────────────────────────────────────────────────── */

/** Placeholder for one item's lines. Filled by syncPotentialCells only while the Potential view is on. */
function buildPotentialCell(slot) {
  const cell = document.createElement('div');
  cell.className = 'pot-cell';
  cell.dataset.slot = slot;
  return cell;
}

/** Shows the gear view saved on the character: class, button and cells. */
function applyGearView(section, char) {
  const on = char.gearView === 'potential';
  section.classList.toggle('potential-view', on);
  const btn = section.querySelector('.gear-view-btn');
  btn.title = on ? 'Show Starforce' : 'Show Potential';
  btn.setAttribute('aria-label', btn.title);
  if (on) SLOTS.forEach(slot => syncPotentialCells(section, slot));
}

/** Redraws the lines of one slot (expanded and compact). Does nothing in the Starforce view. */
function syncPotentialCells(section, slot) {
  if (!section.classList.contains('potential-view')) return;
  const char = chars[sectionIdx(section)];
  section.querySelectorAll(`.pot-cell[data-slot="${slot}"]`).forEach(cell => {
    cell.innerHTML = '';
    const potential = getPotential(char, slot);
    if (!potential) {
      const none = document.createElement('div');
      none.className = 'pot-none';
      const item = char.gear[slot]?.item;
      none.textContent = !item || item === 'None' ? 'No item' : 'No Potential';
      cell.appendChild(none);
      return;
    }
    cell.appendChild(buildPotentialTable(potential, (line, i) => buildPotentialLineBtn(section, slot, potential, line, i + 1)));
  });
}

/** Header and three rows, as in Inner Ability. */
function buildPotentialTable(potential, buildRow) {
  const table = document.createElement('div');
  table.className = 'pot-table';
  const header = document.createElement('div');
  header.className = 'ia-header';
  header.textContent = 'Potential';
  table.appendChild(header);
  for (let i = 0; i < 3; i++) table.appendChild(buildRow(potential.lines[i] ?? null, i));
  return table;
}

function stylePotentialRow(row, line) {
  row.classList.add('ia-configured');
  row.style.backgroundColor = POTENTIAL_RARITIES[line.rarity].color;
  row.style.color = '#fff';
  row.style.fontWeight = '700';
}

function buildPotentialLineBtn(section, slot, potential, line, lineNum) {
  const btn = document.createElement('div');
  btn.className = 'ia-line-btn';
  if (line) {
    stylePotentialRow(btn, line);
    btn.textContent = formatPotentialLine(line, true);
    btn.title = `${line.rarity}: ${formatPotentialLine(line)}`;
  }
  if (potential.fixed) {
    btn.classList.add('pot-fixed');
    btn.title = (line ? btn.title + '\n' : '') + "This item's Potential can't be changed";
    if (!line) btn.textContent = '—';
    return btn;
  }
  if (!line) {
    const locked = lineNum > 1 && !potential.firstRarity;
    btn.textContent = locked ? 'Set Line 1' : 'Line ' + lineNum;
    btn.title = locked ? 'Set Line 1 first' : 'Click to set Potential';
    if (locked) {
      btn.classList.add('ia-locked');
      return btn;
    }
  }
  btn.addEventListener('click', e => {
    e.stopPropagation();
    openPotentialPanel(section, slot, lineNum, btn);
  });
  return btn;
}

// ── Picker ───────────────────────────────────────────────────────

/** Opens the rarity → line → value picker. Nothing is saved until a value is picked. */
function openPotentialPanel(section, slot, lineNum, btn) {
  const wasOpen = btn.classList.contains('pot-open');
  closeIAPanel();
  document.querySelectorAll('.pot-open').forEach(el => el.classList.remove('pot-open'));
  if (wasOpen) return;
  btn.classList.add('pot-open');

  const char = chars[sectionIdx(section)];
  const potential = getPotential(char, slot);
  const current = potential.lines[lineNum - 1];
  let rarity = current?.rarity ?? null;
  let type = current?.type ?? null;

  const panel = document.createElement('div');
  panel.className = 'ia-panel pot-panel';
  document.body.appendChild(panel);

  function commit(line) {
    setPotentialLine(char, slot, lineNum, line);
    save();
    closePotentialPanel();
    syncPotentialCells(section, slot);
    if (char.cls === 'Zero') ['Weapon', 'Secondary Weapon'].forEach(s => syncPotentialCells(section, s));
  }

  function addSection() {
    const el = document.createElement('div');
    el.className = 'ia-panel-section';
    panel.appendChild(el);
    return el;
  }
  function addOption(parent, text, active, onPick) {
    const opt = document.createElement('div');
    opt.className = 'ia-panel-opt' + (active ? ' ia-active' : '');
    opt.textContent = text;
    opt.addEventListener('click', onPick);
    parent.appendChild(opt);
    return opt;
  }

  function draw() {
    const scrollTop = panel.children[1]?.scrollTop ?? 0;
    panel.innerHTML = '';

    const raritySection = addSection();
    getPotentialRarities(lineNum, potential.firstRarity).forEach(r => {
      addOption(raritySection, r, r === rarity, () => {
        if (r !== rarity) type = null;
        rarity = r;
        draw();
      }).style.color = POTENTIAL_RARITIES[r].color;
    });
    if (current) addOption(raritySection, 'Clear', false, () => commit(null)).classList.add('pot-clear');

    if (rarity) {
      const options = getPotentialOptionsForLine(char, slot, lineNum, rarity);
      const typeSection = addSection();
      [...new Set(options.map(o => o.type))].forEach(t => {
        addOption(typeSection, t, t === type, () => { type = t; draw(); });
      });
      const values = options.filter(o => o.type === type);
      if (values.length) {
        const valueSection = addSection();
        values.forEach(o => {
          const active = current?.rarity === rarity && current.id === o.id;
          addOption(valueSection, o.value, active, () => commit({ rarity, id: o.id }));
        });
      }
      typeSection.scrollTop = scrollTop;
    }

    // Beside the line, kept inside the window
    const rect = btn.getBoundingClientRect();
    const margin = 8;
    let left = rect.right + 4;
    if (left + panel.offsetWidth > window.innerWidth - margin) left = rect.left - panel.offsetWidth - 4;
    panel.style.left = Math.max(margin, left) + 'px';
    panel.style.top = Math.max(margin, Math.min(rect.top, window.innerHeight - panel.offsetHeight - margin)) + 'px';
  }
  draw();
}

function closePotentialPanel() {
  document.querySelector('.pot-panel')?.remove();
  document.querySelectorAll('.pot-open').forEach(el => el.classList.remove('pot-open'));
}

// Capture phase: runs before a click redraws the panel and detaches its target
document.addEventListener('click', e => {
  if (!e.target.closest('.pot-panel') && !e.target.closest('.pot-open')) closePotentialPanel();
}, true);

// ── Tooltip on the item icon (Starforce view) ────────────────────

let potentialTooltipEl = null;

function attachPotentialTooltip(iconWrap, slot) {
  iconWrap.addEventListener('mouseenter', () => showPotentialTooltip(iconWrap, slot));
  iconWrap.addEventListener('mouseleave', hidePotentialTooltip);
}

function showPotentialTooltip(iconWrap, slot) {
  const section = iconWrap.closest('.char-section');
  const char = section && chars[sectionIdx(section)];
  const potential = char && getPotential(char, slot);
  hidePotentialTooltip();
  if (!potential) return;

  const tip = document.createElement('div');
  tip.className = 'pot-tooltip';
  tip.appendChild(buildPotentialTable(potential, line => {
    const row = document.createElement('div');
    row.className = 'ia-line-btn';
    if (line) {
      stylePotentialRow(row, line);
      row.textContent = formatPotentialLine(line);
    } else {
      row.classList.add('pot-unset');
      row.textContent = potential.fixed ? '—' : 'Not set';
    }
    return row;
  }));
  document.body.appendChild(tip);
  potentialTooltipEl = tip;

  const rect = iconWrap.getBoundingClientRect();
  const margin = 8;
  let left = rect.right + 6;
  if (left + tip.offsetWidth > window.innerWidth - margin) left = rect.left - tip.offsetWidth - 6;
  const top = rect.top + (rect.height - tip.offsetHeight) / 2;
  tip.style.left = Math.max(margin, left) + 'px';
  tip.style.top = Math.max(margin, Math.min(top, window.innerHeight - tip.offsetHeight - margin)) + 'px';
}

function hidePotentialTooltip() {
  potentialTooltipEl?.remove();
  potentialTooltipEl = null;
}
