// PokeRogue egg gacha rig (personal). MAIN world on pokerogue.net, separate from the Daily bot.
// How the game makes an egg (src/data/egg.ts, v1.12): the tier is a Math.random roll, then a 24-character seed, also
// from Math.random, decides species, shiny, variant and egg move. The hatch (hidden ability, IVs, nature) is seeded by
// the egg id, which is itself a Math.random draw. So an egg is a pure function of the Math.random stream at pull time.
// While armed, each pulled egg is tried on seeded Math.random streams until it matches the targets; each failed try is
// undone (egg list, tier pity, new-species pity, pull stats) so the save looks like one ordinary pull.
(() => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const EGG_SEED = 1073741824;     // src/data/egg.ts
  const GACHA_EGG_HA_RATE = 192;   // src/data/balance/rates.ts
  const TIERS = ['Common', 'Rare', 'Epic', 'Legendary'];
  const STATS = ['eggsPulled', 'rareEggsPulled', 'epicEggsPulled', 'legendaryEggsPulled', 'manaphyEggsPulled'];
  const cfg = { armed: false, tier: 0, shiny: false, variant: 0, ha: false, eggMove: false, fresh: false, newShiny: false, names: '', perfect: 0, seconds: 20, friendX: 1 };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem('zrig')) || {}); } catch { /* */ }
  cfg.armed = false;   // never armed by itself after a reload
  const save = () => { try { localStorage.setItem('zrig', JSON.stringify({ ...cfg, armed: false })); } catch { /* */ } };

  let bs = null, registry = null;
  // the Daily bot's scene when it has one (it hooks SceneManager.update too), else our own hook; polled, since the bot
  // may only connect on Start (Nov 1: the panel sat on "loading…" with the bot running)
  async function scene() {
    while (typeof Phaser === 'undefined') await sleep(300);
    const SM = Phaser.Scenes.SceneManager.prototype, orig = SM.update; let sm = null;
    SM.update = function (...a) { sm = this; if (SM.update === hook) SM.update = orig; return orig.apply(this, a); };
    const hook = SM.update;
    for (;;) {
      if (window.__z?.bs) return (bs = window.__z.bs);
      const s = sm?.scenes.find(x => x.getPlayerParty);
      if (s) return (bs = s);
      await sleep(300);
    }
  }
  // species registry: an export of a loaded game module (same lookup as the Daily bot's runner.js)
  async function loadRegistry() {
    const urls = [...new Set(performance.getEntriesByType('resource').map(e => e.name).filter(u => u.startsWith(location.origin) && /\/assets\/[^/]+\.js$/.test(u)))]
      .sort((x, y) => /\/rates-/.test(y) - /\/rates-/.test(x));
    for (const u of urls) {
      try { const r = Object.values(await import(u)).find(v => v && typeof v.getAllStarters === 'function' && typeof v.getSpecies === 'function'); if (r) return r; } catch { /* */ }
    }
    return null;
  }
  const spName = id => { try { return registry?.getSpecies(id)?.name || `#${id}`; } catch { return `#${id}`; } };

  const mulberry32 = a => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // one egg from stream n, made by the game's own pullEggs(1); undo() reverts everything that egg changed
  function tryEgg(h, orig, n) {
    const gd = bs.gameData, RND = Phaser.Math.RND, rs = RND.state(), mr = Math.random;
    const snap = { len: gd.eggs.length, eggPity: [...gd.eggPity], unlockPity: [...gd.unlockPity], stats: STATS.map(k => gd.gameStats[k]) };
    let egg;
    Math.random = mulberry32(n);
    try { egg = orig.call(h, 1)[0]; } finally { Math.random = mr; RND.state(rs); }
    const undo = () => { gd.eggs.length = snap.len; snap.eggPity.forEach((v, i) => (gd.eggPity[i] = v)); snap.unlockPity.forEach((v, i) => (gd.unlockPity[i] = v)); STATS.forEach((k, i) => (gd.gameStats[k] = snap.stats[i])); };
    return { egg, undo };
  }
  // the hatch's first seeded draw for a gacha egg is the hidden-ability check (Egg.generatePlayerPokemon)
  const hatchHA = egg => { let ha = false; bs.executeWithSeedOffset(() => { ha = Phaser.Math.RND.integerInRange(0, GACHA_EGG_HA_RATE - 1) === 0; }, egg.id, EGG_SEED.toString()); return ha; };
  const perfectIvs = egg => { let p; try { p = egg.generatePlayerPokemon(); return p.ivs.filter(v => v === 31).length; } catch { return -1; } finally { try { p?.destroy(); } catch { /* */ } } };

  function matches(egg, minTier) {
    const gd = bs.gameData, names = cfg.names.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (minTier >= 0 && egg.tier < Math.max(cfg.tier, minTier)) return false;   // -1: candy egg, tier fixed by species
    // variant 3 (Nov 6): only species with no rare/epic sprites, whose standard shiny is already their best (Zi: "i dont want
    // to pull mons with epic shinies"); no species names loaded = no match, so it never pulls one blind
    if (cfg.shiny && cfg.variant === 3 && registry?.getSpecies(egg.species)?.hasVariants() !== false) return false;
    if (cfg.shiny && (!egg.isShiny || egg.variantTier < cfg.variant % 3)) return false;
    if (cfg.eggMove && egg.eggMoveIndex !== 3) return false;
    if (names.length && !names.includes(spName(egg.species).toLowerCase())) return false;
    if (cfg.fresh && (gd.dexData[egg.species]?.caughtAttr || gd.eggs.some(e => e !== egg && e.species === egg.species))) return false;
    // a shiny (in its variant) not caught yet and not already waiting in the egg list; dexData is keyed by the starter
    // species, which a catch of any evolution also marks (game-data.ts setPokemonSpeciesCaught recurses to prevolutions)
    if (cfg.newShiny) {
      const a = gd.dexData[egg.species]?.caughtAttr ?? 0n, vb = [16n, 32n, 64n][egg.variantTier];   // DexAttr variant bits
      if (!egg.isShiny || (a & 2n && a & vb) || gd.eggs.some(e => e !== egg && e.species === egg.species && e.isShiny && e.variantTier === egg.variantTier)) return false;
    }
    if (cfg.ha && !(registry?.getSpecies(egg.species)?.abilityHidden && hatchHA(egg))) return false;
    if (cfg.perfect && perfectIvs(egg) < cfg.perfect) return false;
    return true;
  }

  function rig(h) {
    if (h.__rig) return; h.__rig = true;
    const orig = h.pullEggs;
    h.pullEggs = function (count) {
      if (!cfg.armed) return orig.call(this, count);
      // the 10- and 25-pull guarantee (Rare+ / Epic+ on the last egg if none came earlier) is kept
      // one time budget for the whole pull, not per egg: pullEggs is synchronous, so the tab is frozen while it searches
      // (Nov 3: a 10-pull with an unmatchable target froze it for minutes and Chrome offered to reload)
      const g = count === 25 ? 2 : count === 10 ? 1 : 0, eggs = [], lines = [], t0 = performance.now();
      pulling = true;
      try { for (let i = 0; i < count; i++) {
        const need = i === count - 1 && !eggs.some(e => e.tier >= g) ? g : 0;
        let n = (Math.random() * 2 ** 32) >>> 0, tries = 0, hit = false, r;
        for (;;) {
          r = tryEgg(this, orig, n++); tries++;
          if (matches(r.egg, need)) { hit = true; break; }
          // out of time: settle for the guarantee only, so the pull is never worse than a normal one
          if (performance.now() - t0 > cfg.seconds * 1000 && r.egg.tier >= need) break;
          r.undo();
        }
        eggs.push(r.egg);
        lines.push(line(r.egg, hit, tries));
      } } finally { pulling = false; }
      log(lines);
      return eggs;
    };
  }
  const line = (egg, hit, tries) => `${hit ? '✓' : '✗'} ${TIERS[egg.tier]} ${spName(egg.species)}${egg.isShiny ? ` ✦shiny (${['standard', 'rare', 'epic'][egg.variantTier]})` : ''}${egg.eggMoveIndex === 3 ? ' · rare egg move' : ''}${registry?.getSpecies(egg.species)?.abilityHidden && hatchHA(egg) ? ' · hidden ability' : ''} · ${tries.toLocaleString()} tries`;

  // ---- candy eggs (Nov 6): the starter screen's "buy egg" runs new Egg({ species, sourceType: SAME_SPECIES_EGG }), then
  // egg.addEggToGameData(). The constructor rolls the whole egg in globalScene.executeWithSeedOffset(generate, 0,
  // randomString(24)) and generate only writes the egg's own fields, so while armed the add re-runs that generate on
  // fresh seeds until the egg matches. Each same-species roll moves the species' shiny/variant pity, so it's put back
  // before every retry (a miss keeps the last roll: an ordinary candy egg).
  const SAME_SPECIES_EGG = 3;   // EggSourceType
  let pulling = false, last = null;
  const seedStr = () => Array.from({ length: 24 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[(Math.random() * 62) | 0]).join('');
  function rigCandy(proto) {
    if (proto.__rig) return; proto.__rig = true;
    const seeded = bs.executeWithSeedOffset;
    bs.executeWithSeedOffset = function (fn, offset, seed, ...rest) {
      if (cfg.armed && !pulling && offset === 0 && typeof seed === 'string' && seed.length === 24) {
        last = { fn, pity: new Map(Object.entries(bs.gameData.starterData).map(([k, v]) => [k, v.pity && [...v.pity]])) };
      }
      return seeded.call(this, fn, offset, seed, ...rest);
    };
    const add = proto.addEggToGameData;
    proto.addEggToGameData = function () {
      if (cfg.armed && !pulling && this.sourceType === SAME_SPECIES_EGG && last) {
        const { fn, pity } = last, t0 = performance.now();
        let tries = 1, hit;
        last = null;
        while (!(hit = matches(this, -1)) && performance.now() - t0 < cfg.seconds * 1000) {
          const sd = bs.gameData.starterData[this.species], p = pity.get(String(this.species));
          if (sd && p) sd.pity = [...p];
          seeded.call(bs, fn, 0, seedStr()); tries++;
        }
        log([`candy egg: ${line(this, hit, tries)}`]);
      }
      return add.call(this);
    };
  }

  // candy farming (Nov 6, for Eternatus candy eggs): every positive friendship gain (battle win, Rare Candy, ...) runs
  // through Pokemon.addFriendship (src/field/pokemon.ts), which also feeds starter candy progress, so scale it there.
  // Battle win = 3 (x3 in Classic) and Eternatus needs 600 per candy, so x1 is ~67 wins per candy.
  function rigFriendship(proto) {
    if (proto.__rig) return; proto.__rig = true;
    const add = proto.addFriendship;
    proto.addFriendship = function (n, ...rest) { return add.call(this, n > 0 ? n * Math.max(1, cfg.friendX || 1) : n, ...rest); };
  }

  // ---- panel
  const css = document.createElement('style');
  // a rail in the grey band left of the game, like the Field Guide's (Zi, Nov 2): the green tab folds it and turns gold
  // while armed, so the state shows even folded; open, the body grows up from the band's bottom (over the game's edge
  // when the band is narrow)
  css.textContent = `#zrig{position:fixed;left:4px;bottom:6px;z-index:99999;display:grid;pointer-events:none;gap:6px;justify-items:start;color:#efe8f2;font:12px/1.45 system-ui,sans-serif;box-sizing:border-box}
#zrig .zfold{all:unset;pointer-events:auto;cursor:pointer;background:#c6f19d;color:#0f1f10;font:700 12px/1 Georgia,serif;padding:8px 12px}#zrig.on .zfold{background:#ffd84d}
#zrig .zfold:focus-visible{outline:2px solid #c6f19d;outline-offset:2px}#zrig.folded .zbody{display:none}
#zrig .zbody{pointer-events:auto;width:100%;box-sizing:border-box;background:#0f1f10;padding:10px 12px;box-shadow:0 4px 16px rgba(0,0,0,.35);max-height:calc(100vh - 60px);overflow:auto}
#zrig b{font-weight:600}#zrig label{display:flex;align-items:center;gap:6px;margin:3px 0}#zrig select,#zrig input[type=text],#zrig input[type=number]{font:inherit;background:#182d19;color:inherit;border:1px solid #3d5a47;padding:1px 4px}
#zrig input[type=text]{flex:1;min-width:0}#zrig input[type=number]{width:52px}#zrig .arm{display:flex;flex-wrap:wrap;gap:4px;justify-content:space-between;align-items:center}#zrig label{flex-wrap:wrap}#zrig label:has(>input[type=checkbox]){flex-wrap:nowrap}#zrig select{max-width:100%;min-width:0}#zrig .arm button{font:inherit;color:inherit;background:#2a442b;border:1px solid #3d5a47;padding:2px 10px;cursor:pointer}
#zrig.on .arm button{background:#5a4318;border-color:#d9a441}#zrig .st{color:#a9b3a9;margin-top:4px;white-space:pre-wrap}#zrig ol{margin:4px 0 0;padding-left:16px;max-height:9em;overflow:auto}#zrig details summary{cursor:pointer;color:#a9b3a9}`;
  document.head.appendChild(css);
  const el = document.createElement('div');
  el.id = 'zrig';
  el.innerHTML = `<button type="button" class="zfold" aria-expanded="true" aria-controls="zrig-body">Gacha rig</button><div class="zbody" id="zrig-body"><div class="arm"><b>Egg gacha</b><button type="button">Arm</button></div>
<details><summary>Targets</summary>
<label>Tier at least <select data-k="tier">${TIERS.map((t, i) => `<option value="${i}">${t}</option>`).join('')}</select></label>
<label><input type="checkbox" data-k="shiny"> Shiny, variant <select data-k="variant"><option value="0">any</option><option value="1">rare+</option><option value="2">epic</option><option value="3">no-epic mons</option></select></label>
<label><input type="checkbox" data-k="ha"> Hidden ability</label>
<label><input type="checkbox" data-k="eggMove"> Rare egg move</label>
<label><input type="checkbox" data-k="fresh"> Species I don't have</label>
<label><input type="checkbox" data-k="newShiny"> Shiny I don't have (that variant)</label>
<label>Perfect IVs at least <input type="number" min="0" max="6" data-k="perfect"></label>
<label>Only <input type="text" data-k="names" placeholder="species, comma separated"></label>
<label>Give up after <input type="number" min="1" max="120" data-k="seconds"> s per pull</label>
</details><label>Friendship gain × <input type="number" min="1" max="1000" data-k="friendX"></label><div class="st">loading…</div><ol></ol></div>`;
  document.body.appendChild(el);
  const st = el.querySelector('.st'), ol = el.querySelector('ol'), btn = el.querySelector('.arm button');
  el.querySelectorAll('[data-k]').forEach(i => {
    const k = i.dataset.k;
    if (i.type === 'checkbox') i.checked = !!cfg[k]; else i.value = cfg[k];
    // blur after each change: the game is played by keyboard, and a focused control keeps taking the keys (Nov 2: arrow
    // keys moved the tier from Legendary to Epic)
    i.addEventListener('change', () => { cfg[k] = i.type === 'checkbox' ? i.checked : i.type === 'text' ? i.value : +i.value; save(); i.blur(); });
  });
  const fold = el.querySelector('.zfold');
  const paint = () => { el.classList.toggle('on', cfg.armed); btn.textContent = cfg.armed ? 'Armed' : 'Arm'; fold.textContent = cfg.armed ? 'Gacha rig · Armed' : 'Gacha rig'; };
  const setFold = f => { el.classList.toggle('folded', f); fold.setAttribute('aria-expanded', String(!f)); try { localStorage.setItem('zrigFolded', f ? '1' : ''); } catch { /* */ } };
  fold.addEventListener('click', () => { fold.blur(); setFold(!el.classList.contains('folded')); });
  // a click mustn't leave focus on a button, or the game's Space / Enter presses it
  el.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  try { setFold(localStorage.getItem('zrigFolded') === '1'); } catch { setFold(false); }
  // mouse clicks only (detail 0 = Space/Enter on the focused button): Nov 2 the game's Space/Enter presses toggled it off,
  // so the first real pull went through unrigged while the button read "Armed"
  btn.addEventListener('click', e => { btn.blur(); if (!e.detail) return; cfg.armed = !cfg.armed; paint(); });
  function log(lines) { ol.innerHTML = lines.map(l => `<li>${l.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</li>`).join(''); }
  paint();

  (async () => {
    await scene();
    while (!bs?.ui?.handlers?.some(h => typeof h.pullEggs === 'function')) await sleep(500);
    bs.ui.handlers.filter(h => typeof h.pullEggs === 'function').forEach(rig);
    // the Egg class isn't exported anywhere reachable; the saved eggs are instances of it
    (async () => { while (!bs.gameData?.eggs?.length) await sleep(2000); rigCandy(Object.getPrototypeOf(bs.gameData.eggs[0])); })();
    // the Pokemon class isn't exported either; a party member's prototype chain has it
    (async () => {
      while (!bs.getPlayerParty?.()?.length) await sleep(2000);
      let p = Object.getPrototypeOf(bs.getPlayerParty()[0]);
      while (p && !Object.prototype.hasOwnProperty.call(p, 'addFriendship')) p = Object.getPrototypeOf(p);
      if (p) rigFriendship(p);
    })();
    st.textContent = 'ready (loading species names…)';
    registry = window.__z?.registry || await loadRegistry();
    st.textContent = registry ? 'ready: arm, then pull as usual' : 'ready (no species names: name/HA targets off)';
  })().catch(e => { st.textContent = `failed: ${e?.message || e}`; });
  // open width: the band when it's wide enough, else 260px over the game's edge (Zi's MacBook band: ~107px)
  const place = () => { const c = document.querySelector('canvas')?.getBoundingClientRect(), band = c ? Math.floor(c.left - 8) : 0; el.style.width = band >= 140 ? `${Math.min(300, band)}px` : '260px'; };
  addEventListener('resize', place); setInterval(place, 1000); place();
})();
