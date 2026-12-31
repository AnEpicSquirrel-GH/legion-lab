'use strict';

/* ────────────────────────────────────────────────────────────────
   REFRESH ROSTER (dev mode only for now)
   Searches Nexon again for every character on the roster and updates
   what Nexon shares: level, class, world and sprite. Gear, symbols and
   Inner Ability are never touched. Characters that fail are left as they
   were and listed with the reason.
──────────────────────────────────────────────────────────────── */
(function refreshRosterModal() {
  const CONCURRENCY = 4;
  const RETRY_DELAY_MS = 1000;

  const overlay   = document.getElementById('refreshOverlay');
  const openBtn   = document.getElementById('openRefreshBtn');
  const closeBtn  = document.getElementById('refreshCloseBtn');
  const statusEl  = document.getElementById('refreshStatus');
  const failedEl  = document.getElementById('refreshFailed');
  const updatedEl = document.getElementById('refreshUpdated');
  if (!overlay || !openBtn) return;

  let running = false;

  const norm = (s) => (s || '').trim().toLowerCase();
  const canonicalClass = (cls) => CLASS_NAME_ALIAS[cls] || cls;

  /** One search. Returns { result } or { error, retry }. */
  async function searchOnce(name, region) {
    const { result, debug } = await lookupCharacter(name, region, { debug: true });
    // Nexon can answer with a different character; never copy that one's data.
    if (result && norm(result.name) === norm(name)) return { result };
    if (result || debug.status === 200) return { error: 'Not found in Nexon\'s rankings', retry: false };
    return { error: 'Search did not respond, try again later', retry: true };
  }

  /** Searches for a character, retrying once when the search itself failed. */
  async function searchCharacter(name, world) {
    // Without a world the region is unknown, so try both.
    const regions = world ? [world] : ['north-america', 'europe'];
    let failure = null;
    for (const region of regions) {
      let res = await searchOnce(name, region);
      if (res.retry) {
        await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
        res = await searchOnce(name, region);
      }
      if (res.result) return res;
      if (!failure || res.retry) failure = res;
    }
    return failure;
  }

  /** Copies Nexon's data onto a character. Returns { changes } or { error }. */
  function applyResult(char, result) {
    const world = result.world || char.world;
    const duplicate = chars.some(c => c !== char && norm(c.name) === norm(char.name) && norm(c.world) === norm(world));
    if (duplicate && norm(world) !== norm(char.world)) {
      return { error: 'Nexon only lists the one in ' + world + ', which is already on your roster' };
    }

    const changes = [];
    if (result.level != null && result.level !== Number(char.level)) {
      changes.push('Lv. ' + (char.level ?? '?') + ' → ' + result.level);
      char.level = result.level;
    }
    const cls = canonicalClass(result.cls);
    if (CLASS_CATEGORY[cls] && cls !== canonicalClass(char.cls)) {
      changes.push((char.cls || 'No class') + ' → ' + cls);
      char.cls = cls;
    }
    if (world !== char.world) {
      changes.push((char.world || 'No world') + ' → ' + world);
      char.world = world;
    }
    if (isSafeImageUrl(result.imageUrl) && result.imageUrl !== char.imageUrl) {
      changes.push('new image');
      char.imageUrl = result.imageUrl;
    }
    return { changes };
  }

  function showList(el, title, rows) {
    el.textContent = '';
    el.classList.toggle('hidden', rows.length === 0);
    if (!rows.length) return;
    const heading = document.createElement('h3');
    heading.textContent = title + ' (' + rows.length + ')';
    const list = document.createElement('ul');
    rows.forEach(({ name, detail }) => {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = name;
      li.append(strong, ' ' + detail);
      list.appendChild(li);
    });
    el.append(heading, list);
  }

  async function refreshRoster() {
    // Hold the character objects, not indices: the roster can change while searching.
    const jobs = chars.map(char => ({ char, name: (char.name || '').trim(), world: char.world, outcome: null }));
    showList(failedEl, '', []);
    showList(updatedEl, '', []);
    if (!jobs.length) {
      statusEl.textContent = 'Your roster is empty.';
      return;
    }

    running = true;
    let next = 0;
    let done = 0;
    const showProgress = () => { statusEl.textContent = 'Searching Nexon… ' + done + ' of ' + jobs.length; };
    showProgress();

    async function worker() {
      while (next < jobs.length) {
        const job = jobs[next++];
        try {
          job.outcome = job.name ? await searchCharacter(job.name, job.world) : { error: 'Has no name to search for' };
        } catch (e) {
          console.warn('Legion Lab: refresh failed for', job.name, e);
          job.outcome = { error: 'Search failed' };
        }
        done++;
        showProgress();
      }
    }

    try {
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));

      const failed = [];
      const updated = [];
      let unchanged = 0;
      jobs.forEach(({ char, name, world, outcome }) => {
        // Skip characters removed or edited while the search was running.
        if (!chars.includes(char) || (char.name || '').trim() !== name || char.world !== world) return;
        const applied = outcome.result ? applyResult(char, outcome.result) : outcome;
        if (applied.error) failed.push({ name: name || '(no name)', detail: applied.error });
        else if (applied.changes.length) updated.push({ name, detail: applied.changes.join(', ') });
        else unchanged++;
      });

      if (updated.length) {
        save();
        render();
      }
      statusEl.textContent = 'Done. ' + updated.length + ' updated, ' + unchanged + ' already up to date, ' + failed.length + ' failed.';
      showList(failedEl, 'Could not refresh, left as they were', failed);
      showList(updatedEl, 'Updated', updated);
    } finally {
      running = false;
    }
  }

  const close = () => overlay.classList.add('hidden');
  openBtn.addEventListener('click', () => {
    overlay.classList.remove('hidden');
    if (!running) refreshRoster();
  });
  closeBtn.addEventListener('click', close);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
})();
