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

/** Gear views a character can swap through. */
function getGearViews(char) {
  return hasBonusPotential(char) ? ['starforce', 'potential', 'bonus'] : ['starforce', 'potential'];
}

/** The character's current gear view. Bonus falls back to Potential after a move to a Heroic world. */
function getGearView(char) {
  if (char.gearView === 'bonus') return hasBonusPotential(char) ? 'bonus' : 'potential';
  return char.gearView === 'potential' ? 'potential' : 'starforce';
}

function getNextGearView(char) {
  const views = getGearViews(char);
  return views[(views.indexOf(getGearView(char)) + 1) % views.length];
}

/** Shows the character's gear view: classes, button and cells. */
function applyGearView(section, char) {
  const view = getGearView(char);
  const on = view !== 'starforce';
  section.classList.toggle('potential-view', on);
  section.classList.toggle('bonus-view', view === 'bonus');
  const btn = section.querySelector('.gear-view-btn');
  btn.title = 'Show ' + { starforce: 'Starforce', potential: 'Potential', bonus: 'Bonus Potential' }[getNextGearView(char)];
  btn.setAttribute('aria-label', btn.title);
  if (on) SLOTS.forEach(slot => syncPotentialCells(section, slot));
}

/** The view the "all" button offers: the opposite of the majority. Bonus Potential counts as Potential. */
function getGearViewAllTarget() {
  const inPotential = chars.filter(c => getGearView(c) !== 'starforce').length;
  return inPotential > chars.length / 2 ? 'starforce' : 'potential';
}

function updateGearViewAllBtn() {
  document.getElementById('gearViewAllBtn').textContent =
    getGearViewAllTarget() === 'potential' ? 'All Potential' : 'All Starforce';
}

/** Redraws the lines of one slot (expanded, compact and collapsed). Does nothing in the Starforce view. */
function syncPotentialCells(section, slot) {
  if (!section.classList.contains('potential-view')) return;
  const char = chars[sectionIdx(section)];
  const kind = getGearView(char) === 'bonus' ? 'bonus' : 'main';
  section.querySelectorAll(`.pot-cell[data-slot="${slot}"]`).forEach(cell => {
    cell.innerHTML = '';
    const potential = getPotential(char, slot, kind);
    if (!potential) {
      const none = document.createElement('div');
      none.className = 'pot-none';
      const item = char.gear[slot]?.item;
      none.textContent = !item || item === 'None' ? 'No item' : 'No ' + POTENTIAL_KINDS[kind].title;
      cell.appendChild(none);
      return;
    }
    const mini = cell.classList.contains('pot-mini');
    cell.appendChild(buildPotentialTable(kind, potential, (line, i) => {
      const btn = buildPotentialLineBtn(section, slot, kind, potential, line, i + 1);
      if (mini) shrinkPotentialLine(btn, line, `${slot}: ${char.gear[slot].item}`);
      return btn;
    }));
  });
}

/** Collapsed rows: stat above value in a third of the cell. The item name is only in the title. */
function shrinkPotentialLine(btn, line, itemText) {
  btn.title = itemText + '\n' + btn.title;
  btn.textContent = line ? '' : '–';
  if (!line) return;
  const name = document.createElement('div');
  name.textContent = POTENTIAL_TINY[line.type] || (POTENTIAL_SHORT[line.type] || line.type).split(' ')[0];
  const value = document.createElement('div');
  value.textContent = line.value.replace(' sec', 's').replace(' for ', '/');
  btn.append(name, value);
}

/** Header and three rows, as in Inner Ability. */
function buildPotentialTable(kind, potential, buildRow) {
  const table = document.createElement('div');
  table.className = 'pot-table';
  const header = document.createElement('div');
  header.className = 'ia-header';
  header.textContent = POTENTIAL_KINDS[kind].title;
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

function buildPotentialLineBtn(section, slot, kind, potential, line, lineNum) {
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
    btn.title = locked ? 'Set Line 1 first' : 'Click to set ' + POTENTIAL_KINDS[kind].title;
    if (locked) {
      btn.classList.add('ia-locked');
      return btn;
    }
  }
  btn.addEventListener('click', e => {
    e.stopPropagation();
    openPotentialPanel(section, slot, kind, lineNum, btn);
  });
  return btn;
}

// ── Picker ───────────────────────────────────────────────────────

/** Opens the rarity → line → value picker. Nothing is saved until a value is picked. */
function openPotentialPanel(section, slot, kind, lineNum, btn) {
  const wasOpen = btn.classList.contains('pot-open');
  closeIAPanel();
  document.querySelectorAll('.pot-open').forEach(el => el.classList.remove('pot-open'));
  if (wasOpen) return;
  btn.classList.add('pot-open');

  const char = chars[sectionIdx(section)];
  const potential = getPotential(char, slot, kind);
  const current = potential.lines[lineNum - 1];
  let rarity = current?.rarity ?? null;
  let type = current?.type ?? null;

  const panel = document.createElement('div');
  panel.className = 'ia-panel pot-panel';
  document.body.appendChild(panel);

  function commit(line) {
    setPotentialLine(char, slot, kind, lineNum, line);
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
      const options = getPotentialOptionsForLine(char, slot, kind, lineNum, rarity);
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
  hidePotentialTooltip();
  if (!char) return;
  const kinds = hasBonusPotential(char) ? ['main', 'bonus'] : ['main'];

  const tip = document.createElement('div');
  tip.className = 'pot-tooltip';
  kinds.forEach(kind => {
    const potential = getPotential(char, slot, kind);
    if (!potential) return;
    tip.appendChild(buildPotentialTable(kind, potential, line => {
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
  });
  if (!tip.hasChildNodes()) return;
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
