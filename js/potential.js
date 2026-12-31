'use strict';

/* ────────────────────────────────────────────────────────────────
   POTENTIAL & BONUS POTENTIAL DATA AND RULES

   Sources (checked 2026-12-31):
     Lines and values: https://strategywiki.org/wiki/MapleStory/Potential_System
     Item levels and items that can't have potential: per-item pages on
     https://maplestorywiki.net

   How the game works:
     • Line 1 is always at the item's own rank ("prime").
     • Lines 2 and 3 are at the item's rank or one rank below.
       Below Rare there is one more pool, called Normal here.
     • The value of a line depends only on its rank and the item's level.
   Because of the last point only { rarity, id } is saved per line. The value
   is looked up for the item that is equipped now.
──────────────────────────────────────────────────────────────── */

const POTENTIAL_RARITIES = {
  Legendary: { color: IA_RARITIES.Legendary.color, below: 'Unique' },
  Unique:    { color: IA_RARITIES.Unique.color,    below: 'Epic' },
  Epic:      { color: IA_RARITIES.Epic.color,      below: 'Rare' },
  Rare:      { color: IA_RARITIES.Rare.color,      below: 'Normal' },
  Normal:    { color: '#737b87',                   below: null },
};
const POTENTIAL_ITEM_RARITIES = ['Legendary', 'Unique', 'Epic', 'Rare'];

/** Most lines of one kind that a single item can have. */
const POTENTIAL_LIMITS = {
  boss: 2, ignoreDef: 2, drop: 2, ignoreDamage: 2, invincibleChance: 2,
  invincibleTime: 1, decent: 1,
};

// ── Item levels ──────────────────────────────────────────────────
// SETS[tier].level is approximate for some items, and levels decide the values here.
const POTENTIAL_TIER_LEVEL = {
  Frozen: 100, Pensalir: 140, Dawn: 140, PrincessNo: 140, ReinforcedGollux: 140, SuperiorGollux: 150,
  Fafnir: 150, Sweetwater: 160, Absolab: 160, Arcane: 200, Pitched: 200, Brilliant: 250, Eternal: 250,
};
const POTENTIAL_ITEM_LEVEL = {
  // Weapon, armor
  'Liberated Kaiserium': 150, 'Chaos Vellum Helmet': 140,
  'Nova Boots': 110, 'Nova Cloak': 110, 'Nova Belt': 110,
  'Enraged Zakum Cape': 150, 'Tyrant Cloak': 150, 'Royal Black Metal Shoulder': 120,
  'Enraged Zakum Belt': 150, 'Elite Heliseum Belt': 80,
  // Shields
  'Deimos Warrior Shield': 130, 'Deimos Sage Shield': 130, 'Deimos Shadow Shield': 130,
  'Utgard Katara': 140, 'Ruin Force Shield': 100,
  // Accessories
  'Dea Sidus Earrings': 130, "Will o' the Wisps": 130, 'Estella Earrings': 160,
  'Condensed Power Crystal': 110, 'Berserked': 160,
  'Aquatic Letter Eye Accessory': 100, 'Black Bean Mark': 135, 'Papulatus Mark': 145, 'Magic Eyepatch': 160,
  'Chaos Horntail Necklace': 120, 'Mechanator Pendant': 120, 'Source of Suffering': 160,
  'Silver Blossom Ring': 110, "Noble Ifia's Ring": 120, 'Guardian Angel Ring': 160, 'Dawn Guardian Angel Ring': 160,
  // Event rings
  'Awake Ring': 120, 'Chaos Ring': 120, 'Cosmos Ring': 50, 'Eternal Flame Ring': 120,
  'Glory Guard Ring Guardian': 120, 'Glory Guard Ring Justicar': 120, 'Master Ring SS': 120,
  'Synergy Ring': 120, 'Tenebris Expedition Ring': 120, 'Vengeful Ring': 120,
  // Badges and hearts
  'Ghost Ship Exorcist Badge': 150, 'Sengoku High Badge': 160, "Inspector's Mapae": 160,
  'Lidium Heart': 30, 'Wondroid Heart': 50, 'Fairy Heart': 100, 'Glimmering Wondroid Heart': 120,
  'Black Heart': 120, 'Plasma Heart': 130, 'Outlaw Heart': 150, 'Total Control': 200,
};

function getPotentialItemLevel(slot, item) {
  if (Object.hasOwn(POTENTIAL_ITEM_LEVEL, item)) return POTENTIAL_ITEM_LEVEL[item];
  const tier = ITEM_TIER[item];
  if (slot === 'Emblem') return tier === 'Pensalir' ? 60 : tier === 'Pitched' ? 200 : 100;  // Silver, Mitra's Rage, Gold
  if (slot === 'Secondary Weapon' && (!tier || tier === 'Pensalir')) {
    return item.startsWith("Princess No's") ? 140 : 100;  // class-specific secondaries are not in ITEM_TIER
  }
  return POTENTIAL_TIER_LEVEL[tier] ?? 140;
}

// ── Which items can have potential ───────────────────────────────
const POTENTIAL_SLOTS_NONE = new Set(['Medal', 'Pocket', 'Totem', 'Offset Totem']);
const POTENTIAL_BADGES = new Set(['Ghost Ship Exorcist Badge', 'Sengoku High Badge', "Inspector's Mapae"]);
const POTENTIAL_RINGS_NONE = new Set(['Abyss Hunter Ring', 'Adventure Deep Dark Critical Ring', 'Grand Adventure Ring', 'Sylph Ring']);

/** Items whose potential can't be changed in the game. */
const POTENTIAL_FIXED = {
  'Black Heart': [
    { rarity: 'Unique', id: 'boss30', type: 'Boss Damage', value: '+30%', limit: null },
    { rarity: 'Unique', id: 'ied30', type: 'Ignore Enemy DEF', value: '+30%', limit: null },
  ],
};

function itemCanHavePotential(slot, item) {
  if (!item || item === 'None') return false;
  if (POTENTIAL_SLOTS_NONE.has(slot)) return false;
  if (slot === 'Badge') return POTENTIAL_BADGES.has(item);
  return !isOzRing(item) && !POTENTIAL_RINGS_NONE.has(item);
}

// ── Line pools ───────────────────────────────────────────────────
/** Which group of lines a slot draws from. */
function getPotentialGroup(slot, cls) {
  if (slot === 'Secondary Weapon') {
    if (cls === 'Zero') return 'weapon';
    // Demon shields and Angelic Buster's soul rings
    return ['Demon Slayer', 'Demon Avenger', 'Angelic Buster'].includes(cls) ? 'aegis' : 'secondary';
  }
  if (/^(Ring|Pendant) \d$/.test(slot)) return 'accessory';
  return {
    'Weapon': 'weapon', 'Emblem': 'emblem', 'Hat': 'hat', 'Top/Overall': 'top', 'Bottom': 'bottom',
    'Gloves': 'gloves', 'Shoes': 'shoes', 'Cape': 'cape', 'Belt': 'cape', 'Shoulder': 'cape',
    'Face Accessory': 'accessory', 'Eye Accessory': 'accessory', 'Earring': 'accessory',
    'Badge': 'heart', 'Android Heart': 'heart',
  }[slot] ?? null;
}

const POTENTIAL_ATTACKERS = ['weapon', 'secondary', 'aegis', 'emblem'];
const POTENTIAL_BOSSING   = ['weapon', 'secondary', 'aegis'];
const POTENTIAL_ARMOR     = ['hat', 'top', 'bottom', 'gloves', 'shoes', 'cape'];
const POTENTIAL_WEARABLE  = [...POTENTIAL_ARMOR, 'accessory', 'heart'];
const POTENTIAL_STATS     = ['STR', 'DEX', 'INT', 'LUK'];
const POTENTIAL_PCT_LV    = [0, 31, 71, 151];

/** Values that start at the given item levels. */
const potAt = (levels, values, fmt) => values.map((v, i) => [levels[i], fmt(v)]);
/** Values for item levels 0, 11, 21, … 111 and 151. */
const potBy10 = (first, step, last, fmt) => [
  ...Array.from({ length: 12 }, (_, i) => [i ? i * 10 + 1 : 0, fmt(first + step * i)]),
  ...(last == null ? [] : [[151, fmt(last)]]),
];
const potPct  = v => `+${v}%`;
const potFlat = v => `+${v}`;

/** Empty pools by rarity, and a function that adds a line: groups null = every group. */
function createPotentialPools() {
  const pools = { Legendary: [], Unique: [], Epic: [], Rare: [], Normal: [] };
  const add = (rarity, id, type, groups, values, limit = null) =>
    pools[rarity].push({ id, type, groups, values: Array.isArray(values) ? values : [[0, values]], limit });
  return { pools, add };
}

/** Pools by rarity: array of { id, type, groups, values: [[minItemLevel, text], …], limit }. */
const POTENTIAL_LINES = (() => {
  const ATTACKERS = POTENTIAL_ATTACKERS, ARMOR = POTENTIAL_ARMOR, WEARABLE = POTENTIAL_WEARABLE, STATS = POTENTIAL_STATS;
  const GUARDING  = [...ARMOR, 'secondary', 'aegis'];
  const NOT_AEGIS = [...WEARABLE, 'weapon', 'secondary', 'emblem'];
  const at = potAt, by10 = potBy10, pct = potPct, flat = potFlat, PCT_LV = POTENTIAL_PCT_LV;
  const { pools, add } = createPotentialPools();

  // [main stats and attack %, All Stats %, Max HP/MP and DEF %]; the last has no extra step at 151
  const PERCENT = {
    Legendary: [[6, 9, 12, 13], [3, 6, 9, 10], [6, 9, 12]],
    Unique:    [[3, 6, 9, 10],  [2, 4, 6, 7],  [3, 6, 9]],
    Epic:      [[2, 4, 6, 7],   [1, 2, 3, 4],  [2, 4, 6, 7]],
    Rare:      [[1, 2, 3, 4],   null,          [1, 2, 3, 4]],
  };
  Object.entries(PERCENT).forEach(([rarity, [main, all, hp]]) => {
    const mainValues = at(PCT_LV, main, pct);
    const critRate = rarity === 'Epic' ? '+8%' : rarity === 'Rare' ? '+4%' : mainValues;

    // Best line of each slot first
    if (rarity === 'Legendary') {
      add(rarity, 'cd2', 'Skill Cooldown', ['hat'], [[120, '-2 sec']]);
      add(rarity, 'cd1', 'Skill Cooldown', ['hat'], [[70, '-1 sec']]);
      add(rarity, 'critDmg', 'Critical Damage', ['gloves'], at([50, 61, 81], [5, 6, 8], pct));
      add(rarity, 'drop', 'Item Drop Rate', ['accessory'], at(PCT_LV, [10, 15, 20], pct), 'drop');
      add(rarity, 'meso', 'Mesos Obtained', ['accessory'], at(PCT_LV, [10, 15, 20], pct));
    }
    const BOSSING = POTENTIAL_BOSSING;
    if (rarity === 'Legendary') {
      add(rarity, 'boss40', 'Boss Damage', BOSSING, [[100, '+40%']], 'boss');
      add(rarity, 'boss35', 'Boss Damage', BOSSING, [[100, '+35%']], 'boss');
      add(rarity, 'ied40', 'Ignore Enemy DEF', ATTACKERS, [[100, '+40%']], 'ignoreDef');
      add(rarity, 'ied35', 'Ignore Enemy DEF', ATTACKERS, [[50, '+35%']], 'ignoreDef');
    } else if (rarity === 'Unique') {
      add(rarity, 'boss30', 'Boss Damage', BOSSING, [[100, '+30%']], 'boss');
      add(rarity, 'ied30', 'Ignore Enemy DEF', ATTACKERS, [[50, '+30%']], 'ignoreDef');
    } else {
      add(rarity, 'ied15', 'Ignore Enemy DEF', ATTACKERS, [[rarity === 'Epic' ? 50 : 30, '+15%']], 'ignoreDef');
    }

    add(rarity, 'att%', 'Attack', ATTACKERS, mainValues);
    add(rarity, 'matt%', 'Magic Attack', ATTACKERS, mainValues);
    add(rarity, 'dmg%', 'Damage', ATTACKERS, mainValues);
    add(rarity, 'critRate', 'Critical Rate', ATTACKERS, critRate);
    STATS.forEach(s => add(rarity, s + '%', s, null, mainValues));
    if (all) add(rarity, 'all%', 'All Stats', null, at(PCT_LV, all, pct));
    // Weapons only get Max HP/MP % from the Epic pool
    const hpValues = at(PCT_LV, hp, pct);
    add(rarity, 'hp%', 'Max HP', rarity === 'Epic' ? null : WEARABLE, hpValues);
    add(rarity, 'mp%', 'Max MP', rarity === 'Epic' ? NOT_AEGIS : WEARABLE, hpValues);
    add(rarity, 'def%', 'DEF', WEARABLE, hpValues);
  });

  // Flat stats
  const flatPool = (rarity, stat, hpFirst, hpLast, move) => {
    STATS.forEach(s => add(rarity, s, s, null, at([0, 21, 41, 51, 71, 91, 151], stat, flat)));
    const att = at([0, 21, 41, 61, 81, 91, 151], stat, flat);
    add(rarity, 'att', 'Attack', ATTACKERS, att);
    add(rarity, 'matt', 'Magic Attack', ATTACKERS, att);
    const hp = by10(hpFirst, hpFirst, hpLast, flat);
    add(rarity, 'hp', 'Max HP', null, hp);
    add(rarity, 'mp', 'Max MP', NOT_AEGIS, hp);
    add(rarity, 'def', 'DEF', WEARABLE, hp);
    add(rarity, 'speed', 'Speed', ['shoes'], at([0, 31, 71, 111], move, flat));
    add(rarity, 'jump', 'Jump', ['shoes'], at([0, 31, 71, 111], move, flat));
  };
  add('Rare', 'all', 'All Stats', null, at([0, 21, 41, 61, 81, 151], [1, 2, 3, 4, 5, 6], flat));
  flatPool('Rare', [2, 4, 6, 8, 10, 12, 13], 10, 125, [2, 4, 6, 8]);
  flatPool('Normal', [1, 2, 3, 4, 5, 6], 5, null, [1, 2, 3, 4]);

  // Per character level
  add('Legendary', 'attLv', 'Attack per 10 Levels', ATTACKERS, [[30, '+1']]);
  add('Legendary', 'mattLv', 'Magic Attack per 10 Levels', ATTACKERS, [[30, '+1']]);
  STATS.forEach(s => add('Unique', s + 'Lv', `${s} per 10 Levels`, ['gloves'], [[30, '+1']]));

  // Decent skills
  const decent = (rarity, skill, group, level) => add(rarity, 'decent', 'Decent Skill', [group], [[level, skill]], 'decent');
  decent('Legendary', 'Advanced Bless', 'hat', 120);
  decent('Legendary', 'Speed Infusion', 'gloves', 120);
  decent('Legendary', 'Combat Orders', 'shoes', 70);
  decent('Unique', 'Mystic Door', 'hat', 70);
  decent('Unique', 'Sharp Eyes', 'gloves', 120);
  decent('Unique', 'Hyper Body', 'bottom', 70);
  decent('Unique', 'Haste', 'shoes', 70);

  // Survival
  [['Legendary', 3], ['Unique', 2], ['Epic', 1]].forEach(([r, s]) =>
    add(r, 'invTime', 'Invincibility Time', ['top'], `+${s} sec`, 'invincibleTime'));
  [['Legendary', 4], ['Unique', 2]].forEach(([r, c]) =>
    add(r, 'invChance', 'Invincible When Hit', ['top'], at([0, 41, 81], [5, 6, 7], v => `${c}% for ${v} sec`), 'invincibleChance'));
  [['Legendary', 10], ['Unique', 5]].forEach(([r, c]) => {
    add(r, 'guard40', 'Ignore Damage Taken', GUARDING, [[40, `${c}% for 40%`]], 'ignoreDamage');
    add(r, 'guard20', 'Ignore Damage Taken', GUARDING, [[20, `${c}% for 20%`]], 'ignoreDamage');
  });
  add('Epic', 'guardC', 'Ignore Damage Taken', GUARDING, by10(7, 4, 53, v => `30% for ${v}`));
  add('Epic', 'guardB', 'Ignore Damage Taken', GUARDING, by10(5, 3, 39, v => `20% for ${v}`));
  add('Epic', 'guardA', 'Ignore Damage Taken', GUARDING, by10(3, 2, 26, v => `20% for ${v}`));
  [['Legendary', 'bottom'], ['Unique', 'top']].forEach(([r, group]) => {
    const chance = [10, 10, 20, 20, 30];
    [['reflectB', [30, 50, 50, 70, 70]], ['reflectA', [20, 35, 35, 50, 50]]].forEach(([id, dmg]) =>
      add(r, id, 'Reflect Damage', [group], at([0, 31, 51, 70, 101], dmg.map((d, i) => `${chance[i]}% for ${d}%`), v => v)));
  });
  add('Legendary', 'heal', 'HP Recovery Items and Skills', WEARABLE, at(PCT_LV, [20, 30, 40], pct));
  add('Unique', 'heal', 'HP Recovery Items and Skills', WEARABLE, at(PCT_LV, [10, 20, 30], pct));

  // Recovery and MP cost
  add('Legendary', 'mpCostB', 'MP Cost', ['accessory'], at([0, 51, 101, 151], [10, 20, 30, 35], v => `-${v}%`));
  add('Legendary', 'mpCostA', 'MP Cost', ['accessory'], at([0, 51, 101, 151], [5, 10, 15, 17], v => `-${v}%`));
  add('Epic', 'killHp', 'HP per Kill', ['gloves'], by10(40, 5, 97, v => `15% for ${v}`));
  add('Epic', 'killMp', 'MP per Kill', ['gloves'], by10(40, 5, 97, v => `15% for ${v}`));
  add('Rare', 'regenHp', 'HP Every 4 Sec', ['accessory'], by10(2, 2, 25, flat));
  add('Rare', 'regenMp', 'MP Every 4 Sec', ['accessory'], by10(2, 2, 25, flat));
  // MP from cash cubes stops growing at item level 101
  const upTo101 = values => values.filter(([lv]) => lv !== 111);
  const hit = (r, cashHp, cashHpLast, cashMp, cashMpStep, cashMpLast, base, step, last) => {
    add(r, 'hitHpB', 'HP per Hit', ATTACKERS, by10(cashHp, cashHp, cashHpLast, v => `20% for ${v}`));
    add(r, 'hitHpA', 'HP per Hit', ATTACKERS, by10(base, step, last, v => `3% for ${v}`));
    add(r, 'hitMpB', 'MP per Hit', ATTACKERS, upTo101(by10(cashMp, cashMpStep, cashMpLast, v => `20% for ${v}`)));
    add(r, 'hitMpA', 'MP per Hit', ATTACKERS, by10(base, step, last, v => `3% for ${v}`));
  };
  hit('Epic', 30, 375, 30, 15, 187, 20, 3, 54);
  hit('Rare', 20, 250, 20, 10, null, 10, 2, 33);

  // Auto Steal
  [['Legendary', [[60, 7], [40, 5], [20, 3]]], ['Unique', [[40, 2], [20, 1]]]].forEach(([r, list]) =>
    list.forEach(([level, v]) => add(r, 'steal' + v, 'Auto Steal', ['gloves'], [[level, pct(v)]])));

  // Status effects
  const status = (id, type, levels) => add('Rare', id, type, ATTACKERS, levels.map((lv, i) => [lv, `Lv. ${i + 1}`]));
  status('poison', 'Poison on Hit', [10, 21, 41, 61, 81, 101]);
  status('dark', 'Darkness on Hit', [10, 51, 101]);
  status('slow', 'Slow on Hit', [10, 71]);
  status('stun', 'Stun on Hit', [10, 71]);
  status('freeze', 'Freeze on Hit', [10, 71]);
  status('seal', 'Seal on Hit', [10, 71]);
  ['Angry', 'Happy', 'In love', 'Moved', 'Rage'].forEach(e => add('Normal', 'emote' + e, 'Expression When Hit', ['hat'], e));

  return pools;
})();

/** Bonus Potential pools, same shape as POTENTIAL_LINES. Weapons share one set of lines, everything else another. */
const BONUS_POTENTIAL_LINES = (() => {
  const W = POTENTIAL_ATTACKERS, A = POTENTIAL_WEARABLE;
  const at = potAt, pct = potPct, flat = potFlat;
  const { pools, add } = createPotentialPools();
  const LV5 = [0, 21, 51, 91, 151];

  // Percentages. w: weapons at 0/31/71/151. The rest: other items.
  const PERCENT = {
    Legendary: { w: [6, 9, 12, 13], wAll: [3, 6, 9, 10], stat: [3, 4, 5, 7, 8], all: [2, 3, 4, 5, 6], hp: [3, 5, 7, 10, 11] },
    Unique:    { w: [3, 6, 9, 10],  wAll: [2, 4, 6, 7],  stat: [2, 3, 4, 5, 6], all: [1, 2, 3, 4, 5], hp: [2, 3, 5, 7, 8] },
    Epic:      { w: [2, 4, 6, 7],   wAll: [1, 2, 3, 4],  stat: [1, 2, 3, 4, 5], all: [1, 2, 3],       hp: [1, 2, 3, 5, 6] },
    Rare:      { w: [1, 2, 3, 4],   wAll: null,          stat: [1, 2, 3],       all: null,            hp: [1, 2, 3] },
  };
  const levelsFor = v => (v.length === 3 ? [0, 91, 151] : LV5);
  Object.entries(PERCENT).forEach(([r, p]) => {
    if (r === 'Legendary') {
      add(r, 'cd1', 'Skill Cooldown', ['hat'], [[100, '-1 sec']]);
      add(r, 'critDmg', 'Critical Damage', ['gloves'], at([0, 21, 91], [1, 2, 3], pct));
      add(r, 'critDmg1', 'Critical Damage', [...POTENTIAL_ARMOR, 'secondary', 'aegis'], '+1%');
      add(r, 'drop', 'Item Drop Rate', A, at(LV5, [2, 3, 4, 5], pct), 'drop');
      add(r, 'meso', 'Mesos Obtained', A, at(LV5, [2, 3, 4, 5], pct));
    }
    const boss = { Legendary: 18, Unique: 12 }[r];
    if (boss) add(r, 'boss', 'Boss Damage', POTENTIAL_BOSSING, [[50, pct(boss)]], 'boss');
    const ied = { Legendary: 5, Unique: 4, Epic: 3 }[r];
    if (ied) add(r, 'ied', 'Ignore Enemy DEF', W, [[50, pct(ied)]], 'ignoreDef');

    const w = at(POTENTIAL_PCT_LV, p.w, pct);
    add(r, 'att%', 'Attack', W, w);
    add(r, 'matt%', 'Magic Attack', W, w);
    add(r, 'dmg%', 'Damage', W, w);
    add(r, 'critRate', 'Critical Rate', W, r === 'Rare' ? at([0, 31, 71, 111], p.w, pct) : w);
    POTENTIAL_STATS.forEach(s => {
      add(r, s + '%', s, W, w);
      add(r, s + '%', s, A, at(levelsFor(p.stat), p.stat, pct));
    });
    if (p.all) {
      add(r, 'all%', 'All Stats', W, at(POTENTIAL_PCT_LV, p.wAll, pct));
      add(r, 'all%', 'All Stats', A, at(levelsFor(p.all), p.all, pct));
    }
    const hp = at(levelsFor(p.hp), p.hp, pct);
    add(r, 'hp%', 'Max HP', null, hp);
    add(r, 'mp%', 'Max MP', null, hp);
    add(r, 'def%', 'DEF', A, r === 'Epic' ? at(POTENTIAL_PCT_LV, [1, 2, 4, 5], pct) : hp);
  });

  // Flat stats. Weapons only have them in the two lowest pools.
  const flats = (r, groups, statLv, stat, attLv, att, hp, def, move) => {
    add(r, 'att', 'Attack', groups, at(attLv, att, flat));
    add(r, 'matt', 'Magic Attack', groups, at(attLv, att, flat));
    POTENTIAL_STATS.forEach(s => add(r, s, s, groups, at(statLv, stat, flat)));
    add(r, 'hp', 'Max HP', groups, hp);
    add(r, 'mp', 'Max MP', groups, hp);
    add(r, 'def', 'DEF', groups, def);
    if (move) {
      add(r, 'speed', 'Speed', groups, move);
      add(r, 'jump', 'Jump', groups, move);
    }
  };
  const LV7 = [0, 21, 41, 51, 71, 91, 151], LV7_ATT = [0, 21, 41, 61, 81, 91, 151];
  flats('Legendary', A, LV7, [8, 10, 12, 14, 16, 18, 19], LV5, [8, 10, 12, 14, 15],
    potBy10(25, 25, 310, flat), at(LV5, [20, 50, 100, 200, 250], flat));
  flats('Unique', A, [0, 21, 51, 71, 91, 151], [8, 10, 12, 14, 16, 17], LV5, [6, 8, 10, 12, 13],
    potBy10(20, 20, 250, flat), at(LV5, [15, 30, 80, 150, 185], flat));
  flats('Epic', A, LV7, [4, 6, 8, 10, 12, 14, 15], LV5, [4, 6, 8, 11, 12],
    potBy10(15, 15, 185, flat), at(LV5, [15, 20, 60, 120, 150], flat), at([0, 31, 111], [4, 6, 8], flat));

  const rareHp = at(LV5, [10, 15, 50, 100, 125], flat);
  const rareMove = at([0, 21, 51, 81, 111], [2, 3, 4, 5, 6], flat);
  flats('Rare', A, [0, 21, 51, 71, 91, 151], [2, 4, 6, 8, 10, 11], LV7_ATT, [1, 2, 4, 6, 8, 10, 11], rareHp, rareHp, rareMove);
  flats('Rare', W, LV7, [2, 4, 6, 8, 10, 12, 13], LV7_ATT, [2, 4, 6, 8, 10, 12, 13], rareHp, rareHp, rareMove);
  add('Rare', 'all', 'All Stats', A, at([0, 51, 91], [1, 2, 3], flat));
  add('Rare', 'all', 'All Stats', W, at([0, 21, 41, 61, 81, 151], [1, 2, 3, 4, 5, 6], flat));

  const normalHp = potBy10(5, 5, null, flat);
  const normalMove = at([0, 31, 71, 111], [1, 2, 3, 4], flat);
  flats('Normal', A, LV7, [1, 2, 3, 4, 5, 6], [0, 51, 101], [1, 2, 3], normalHp, normalHp, normalMove);
  flats('Normal', W, LV7, [1, 2, 3, 4, 5, 6], LV7_ATT, [1, 2, 3, 4, 5, 6], normalHp, normalHp, normalMove);

  // Per character level
  add('Legendary', 'attLv', 'Attack per 10 Levels', W, [[30, '+1']]);
  add('Legendary', 'mattLv', 'Magic Attack per 10 Levels', W, [[30, '+1']]);
  POTENTIAL_STATS.forEach(s => {
    add('Legendary', s + 'Lv', `${s} per 10 Levels`, null, [[30, '+2']]);
    add('Unique', s + 'Lv', `${s} per 10 Levels`, null, [[30, '+1']]);
  });

  // Recovery and MP cost
  add('Legendary', 'heal', 'HP Recovery Items and Skills', A, at(LV5, [10, 15, 20, 30], pct));
  add('Unique', 'heal', 'HP Recovery Items and Skills', A, at(LV5, [5, 10, 15, 20], pct));
  add('Legendary', 'mpCost', 'MP Cost', ['accessory'], at(LV5, [3, 5, 7, 10], v => `-${v}%`));
  [['hitHp', 'HP per Hit'], ['hitMp', 'MP per Hit']].forEach(([id, type]) => {
    add('Unique', id, type, W, potBy10(40, 5, 97, v => `15% for ${v}`));
    add('Epic', id, type, W, potBy10(20, 3, 54, v => `3% for ${v}`));
  });

  return pools;
})();

/** The two kinds of potential: header text, where a character's lines are saved, and the pools. */
const POTENTIAL_KINDS = {
  main:  { title: 'Potential',       store: 'potentials',      lines: POTENTIAL_LINES },
  bonus: { title: 'Bonus Potential', store: 'bonusPotentials', lines: BONUS_POTENTIAL_LINES },
};

/** Bonus Potential only exists on Interactive worlds. */
const INTERACTIVE_WORLDS = new Set(['Scania', 'Bera', 'Luna']);
function hasBonusPotential(char) {
  return INTERACTIVE_WORLDS.has(char.world);
}

/** Short names for the 100px wide lines. Types not listed are short enough. */
const POTENTIAL_SHORT = {
  'Magic Attack': 'M Attack', 'Critical Damage': 'Crit Dam', 'Critical Rate': 'Crit Rate', 'Boss Damage': 'Boss Dam',
  'Ignore Enemy DEF': 'Ignore DEF', 'Skill Cooldown': 'Cooldown', 'Item Drop Rate': 'Drop Rate', 'Mesos Obtained': 'Mesos',
  'HP Recovery Items and Skills': 'Recovery', 'Decent Skill': 'Decent', 'Invincibility Time': 'Invincible',
  'Invincible When Hit': 'Invinc', 'Ignore Damage Taken': 'Guard', 'Reflect Damage': 'Reflect', 'Expression When Hit': 'Face',
  'HP Every 4 Sec': 'HP / 4 sec', 'MP Every 4 Sec': 'MP / 4 sec', 'Attack per 10 Levels': 'Att / 10 Lv',
  'Magic Attack per 10 Levels': 'M Att / 10 Lv', 'STR per 10 Levels': 'STR / 10 Lv', 'DEX per 10 Levels': 'DEX / 10 Lv',
  'INT per 10 Levels': 'INT / 10 Lv', 'LUK per 10 Levels': 'LUK / 10 Lv',
  'Poison on Hit': 'Poison', 'Darkness on Hit': 'Darkness', 'Slow on Hit': 'Slow', 'Stun on Hit': 'Stun',
  'Freeze on Hit': 'Freeze', 'Seal on Hit': 'Seal',
};

/** Tiny names for collapsed rows. Types not listed use the first word of the short name. */
const POTENTIAL_TINY = {
  'Attack': 'ATT', 'Magic Attack': 'MATT', 'Damage': 'Dmg', 'Critical Damage': 'CDmg', 'Critical Rate': 'CRate',
  'Boss Damage': 'Boss', 'Ignore Enemy DEF': 'IED', 'Skill Cooldown': 'CD', 'All Stats': 'All', 'Max HP': 'HP', 'Max MP': 'MP',
  'Item Drop Rate': 'Drop', 'Mesos Obtained': 'Meso', 'HP Recovery Items and Skills': 'Heal', 'MP Cost': 'Cost',
  'Attack per 10 Levels': 'ATT/lv', 'Magic Attack per 10 Levels': 'MA/lv',
  'STR per 10 Levels': 'STR/lv', 'DEX per 10 Levels': 'DEX/lv', 'INT per 10 Levels': 'INT/lv', 'LUK per 10 Levels': 'LUK/lv',
};

/** Lines a slot can roll at one rarity: [{ id, type, value, limit }]. */
function getPotentialOptions(kind, rarity, slot, cls, level) {
  const group = getPotentialGroup(slot, cls);
  if (!group || !Object.hasOwn(POTENTIAL_RARITIES, rarity)) return [];
  const options = [];
  POTENTIAL_KINDS[kind].lines[rarity].forEach(({ id, type, groups, values, limit }) => {
    if (groups && !groups.includes(group)) return;
    const reached = values.filter(([min]) => level >= min);
    if (reached.length) options.push({ id, type, value: reached[reached.length - 1][1], limit });
  });
  return options;
}

/** Rarities a line can have. Lines 2 and 3 depend on line 1. */
function getPotentialRarities(lineNum, firstRarity) {
  if (lineNum === 1) return POTENTIAL_ITEM_RARITIES;
  if (!POTENTIAL_ITEM_RARITIES.includes(firstRarity)) return [];
  return [firstRarity, POTENTIAL_RARITIES[firstRarity].below];
}

/** Zero's two swords share one potential, saved under Weapon. */
function getPotentialSlotKey(char, slot) {
  return char.cls === 'Zero' && slot === 'Secondary Weapon' ? 'Weapon' : slot;
}

/**
 * One kind of potential of the item in a slot.
 * Saved lines that the item can't have (wrong level, class or a damaged save) come back as null.
 * @returns {{ level: number, fixed: boolean, firstRarity: string|null, lines: Array }|null} null when the item can't have potential.
 *   Each line is null or { rarity, id, type, value, limit }.
 */
function getPotential(char, slot, kind) {
  const item = char.gear?.[slot]?.item;
  if (!itemCanHavePotential(slot, item)) return null;
  const level = getPotentialItemLevel(slot, item);

  if (Object.hasOwn(POTENTIAL_FIXED, item)) return kind === 'bonus' ? null : { level, fixed: true, firstRarity: null, lines: POTENTIAL_FIXED[item] };

  const saved = char[POTENTIAL_KINDS[kind].store]?.[getPotentialSlotKey(char, slot)];
  const firstRarity = saved?.line1?.rarity ?? null;
  const lines = [null, null, null];
  for (let i = 0; i < 3; i++) {
    const line = saved?.['line' + (i + 1)];
    if (!line || !getPotentialRarities(i + 1, firstRarity).includes(line.rarity)) continue;
    const option = getPotentialOptions(kind, line.rarity, slot, char.cls, level).find(o => o.id === line.id);
    if (option) lines[i] = { rarity: line.rarity, ...option };
  }
  return { level, fixed: false, firstRarity, lines };
}

/** Options for one line, without those that would break a per-item limit. */
function getPotentialOptionsForLine(char, slot, kind, lineNum, rarity) {
  const potential = getPotential(char, slot, kind);
  if (!potential || potential.fixed) return [];
  const used = {};
  potential.lines.forEach((line, i) => {
    if (line?.limit && i !== lineNum - 1) used[line.limit] = (used[line.limit] || 0) + 1;
  });
  return getPotentialOptions(kind, rarity, slot, char.cls, potential.level)
    .filter(o => !o.limit || (used[o.limit] || 0) < POTENTIAL_LIMITS[o.limit]);
}

/**
 * Sets one line, or clears it when line is null. Does not save.
 * Lines 2 and 3 are cleared when a new line 1 rarity rules them out.
 */
function setPotentialLine(char, slot, kind, lineNum, line) {
  const store = POTENTIAL_KINDS[kind].store;
  if (!char[store] || typeof char[store] !== 'object' || Array.isArray(char[store])) char[store] = {};
  const key = getPotentialSlotKey(char, slot);
  if (lineNum === 1 && !line) {
    delete char[store][key];
    return;
  }
  const saved = { ...char[store][key] };
  if (line) saved['line' + lineNum] = { rarity: line.rarity, id: line.id };
  else delete saved['line' + lineNum];
  ['line2', 'line3'].forEach(k => {
    if (saved[k] && !getPotentialRarities(2, saved.line1?.rarity).includes(saved[k].rarity)) delete saved[k];
  });
  char[store][key] = saved;
}

function formatPotentialLine(line, short = false) {
  return `${(short && POTENTIAL_SHORT[line.type]) || line.type} ${line.value}`;
}
