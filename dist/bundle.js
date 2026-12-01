/*
 * G03 《三分钟兽潮》 — 原型 v5.1 + 点触移动切片 (SLICE-ORDER)
 * Classic script (non-module), Canvas 2D, 540x960 logical arena.
 * Vendors: vendor/zzfx.js (ZzFX + ZzFXM, MIT), vendor/tween.js (TWEEN, MIT), vendor/spring.js (pmndrs/maath damp, MIT).
 */
(function () {
  'use strict';

  // =========================================================================
  // 1. CONSTANTS & CONFIGURATION
  // =========================================================================
  var W = 540;
  var H = 960;
  var FIXED_DT = 1 / 60;
  var MATCH_DURATION = 180;
  var MAX_ENEMIES = 150;
  var META_KEY = 'g03_meta_v1';
  var CODEX_LEGACY_KEY = 'g03_codex_v1';
  var PROFILE_KEY = 'g03_profile_v1';
  var ONBOARDING_KEY = 'g03_onboarding_v1_seen'; // ROUND54: account-level first-entry onboarding flag
  var DODGE_BANK_ADD = 10;
  var DODGE_BANK_MAX = 30;
  var DODGE_RUN_CAP = 20;
  // Rare rule-rewriting buff simulation constants (ROUND5 §2.1)
  var RARE_BUFF_WEIGHT = 0.22;
  var RARE_BUFF_MIN_DRAFT = 2; // 0-indexed: active from 3rd draft onward (first 2 drafts weight = 0)
  var RARE_COLOR = '#FFD23C';
  var GREED_FULL_MAP_PICKUP_RADIUS = 1200; // Covers entire 540x960 arena (diagonal ~1101.5px)
  var RECYCLE_GEM_BONUS = 15;
  var BANK_EXPAND_MAX = 60;      // In-run simulation constant only (rb_bank)
  var BANK_EXPAND_RUN_CAP = 40;  // In-run simulation constant only (rb_bank)

  // Ad Guardrails Final Spec (FULLDEMO-ORDER §1 & FINISH-ORDER B)
  var AD_REVIVE_MIN_SURVIVE_SEC = 60;
  var AD_DAILY_REVIVE_MAX = 5;
  var AD_DAILY_CHARGE_MAX = 3;
  var AD_DAILY_DOUBLE_MAX = 5;
  var AD_CHARGE_COOLDOWN_SEC = 60;
  var AD_GLOBAL_COOLDOWN_SEC = 90;
  var AD_CHARGE_COOLDOWN_MS = AD_CHARGE_COOLDOWN_SEC * 1000;
  var AD_GLOBAL_COOLDOWN_MS = AD_GLOBAL_COOLDOWN_SEC * 1000;
  var AD_REVIVE_FREE_DODGE_SEC = 3.0;
  var AD_NEWBIE_REVIVE_MIN_RUN = 4; // Runs 1-3 exempt (no revive offer)
  var AD_NEWBIE_CHARGE_MIN_RUN = 4; // Runs 1-3 exempt (start charge entry hidden)
  var AD_NEWBIE_DOUBLE_MIN_RUN = 2; // Run 1 exempt (double starts from Run 2)

  // Visual Balance §2.6 Unified VFX Pipeline & 4-Color Semantic Floating Text
  var ENEMY_HIT_FLASH_SEC = 0.030; // Strictly <= 2 rendered frames at 60fps (1*dt < 0.030 < 2*dt, FINISH2-ORDER #7)
  var DMG_MERGE_WINDOW_SEC = 0.30;
  var DMG_NUM_COLORS = {
    normal: '#FFF6E8', // 1) Normal damage (warm white)
    crit:   '#FF8A1F', // 2) Critical hit (flame orange-gold)
    heal:   '#3CF0B0', // 3) Healing (mint green)
    pickup: '#FFD23C'  // 4) Special pickup (gold)
  };
  var VFX_LEVEL_ORDER = ['full', 'reduced', 'off'];
  var VFX_LEVEL_LABELS = { full: '特效：全', reduced: '特效：减', off: '特效：关' };
  var EDGE_PULSE_MIN_INTERVAL_SEC = 0.36; // <= 2.78 Hz (strictly <= 3/s WCAG redline, zero full-screen flash)

  var BASE_PLAYER = {
    maxHp: 100,
    moveSpeed: 235,
    radius: 14,
    pickupRadius: 46,
    invulnDur: 0.40
  };

  // Player Active Dash parameters (ROUND51-ORDER §1 & §2)
  var DASH_CONFIG = {
    duration: 0.22,          // Constant-velocity dash window (s)
    distance: 130,           // Target displacement (~130px)
    baseCooldown: 2.0,       // Base cooldown (s), starts after dash ends
    galeMulPerStack: 0.75,   // dash_gale: -25%/stack multiplicative (2 stacks = 0.5625)
    surgeDur: 1.5,           // dash_surge: post-dash fire-rate boost duration (s)
    surgeBonusPerStack: 0.15,// dash_surge: +15% fire rate per stack
    openingHintDur: 4.2,     // First-run opening dash subtitle duration (s)
    ringCircumference: 2 * Math.PI * 20.5
  };

  // Dash slow-mo teaching lesson (ROUND 5.6b): the run-1 teaching encirclement
  // becomes an interactive breakdown — time dilates to 0.25x while the ring
  // closes, the dash button pulses with an anchored prompt, and only an actual
  // dash through the ring line marks the lesson learned (profile.teach.*).
  // Presentation-only: the dilation rides the EXISTING juice slow-mo window
  // (refreshed from the lesson state machine, same prorated feed path as the
  // celebration slow-mo), stepSimulation(FIXED_DT) is never touched, so the
  // fixed-step Golden replay and the balance harness (both stepFrames-driven)
  // are structurally unaffected.
  var TEACH_DASH_SLOWMO_SCALE = 0.25; // ~0.25x while the lesson prompt is live
  var TEACH_DASH_MAX_ATTEMPTS = 3;    // Re-arms on the next runs' 0:35, then never nags again

  // =========================================================================
  // ROUND 5.7 — Daily challenge + share card + Codex B (user rulings
  // 2026-11-29 14:21 / 16:09, 2026-11-30 00:32). Pure offline: the local
  // date string seeds the run (same spawns / draft sequence for everyone
  // that day), one rule rotates daily from the pool below. Rules ONLY
  // apply while state.daily.active is true; every modifier is the
  // identity in normal mode (Golden / calibration safe).
  // ROUND 5.7b — Daily difficulty plan D (user ruling 2026-11-30 11:46):
  // the daily run's monster tier follows the player's own progress —
  // the highest R tier they have unlocked (same runIndex semantics as
  // normal mode: lifetime run 1 -> R1, run 2 -> R2, run 3+ -> R3) —
  // instead of the fixed Run-2 tier 5.7 shipped with. Seed + day rule
  // stay identical for everyone; only the tier parameters are personal.
  // An opt-in HARD layer (menu toggle, default off, chosen pre-run)
  // stacks ONE extra rule on top of the day rule: drawn deterministically
  // from the date seed out of the pool minus the day rule, so every hard
  // player that day faces the same stack. Hard runs score x1.8 and keep
  // their own best (profile.daily.hardBest*). The +10s first-settlement
  // reward is unchanged and stays independent of winning and of hard.
  // =========================================================================
  var DAILY_HARD_SCORE_MUL = 1.8;     // ROUND 5.7b: hard-layer score multiplier
  var DAILY_REWARD_SEC = 10;          // first settled daily run per day -> +10s dodge bank (30s cap truncates)
  var DAILY_TASK_REWARD_SEC = 2;      // ROUND 5.10b (3A): per daily task newly completed at a settlement -> +2s dodge bank (3 tasks = +6s/day max by construction, 30s cap truncates)
  var DAILY_SCORE_CLEAR = 1000;       // score: clear
  var DAILY_SCORE_PER_KILL = 10;      // score: per kill
  var DAILY_SCORE_PER_SEC = 5;        // score: per survival second
  var DAILY_SCORE_BOSS = 500;         // score: boss kill bonus
  var DAILY_RULES = [
    { id: 'swarm',  name: '兽潮涌动', desc: '怪潮更密：刷怪目标 +30%，成包更快', mods: { densityMul: 1.30, packIntMul: 0.75 } },
    { id: 'glass',  name: '玻璃大炮', desc: '伤害 +30%，生命上限 -30%', mods: { dmgMul: 1.30, maxHpMul: 0.70 } },
    { id: 'magnet', name: '晶片磁暴', desc: '拾取半径 ×2.2，晶片自己飞过来', mods: { pickupMul: 2.20 } },
    { id: 'haste',  name: '疾风律动', desc: '移速 +15%，射速 +15%', mods: { moveSpeedMul: 1.15, fireRateMul: 1.15 } },
    { id: 'greed',  name: '贪婪契约', desc: '结算晶片 ×1.5，但受到的伤害 +20%', mods: { enemyDmgMul: 1.20, payoutMul: 1.50 } },
    { id: 'regen',  name: '生生不息', desc: '每秒回复 1.2 生命，但怪潮血量 +15%', mods: { regenBonus: 1.2, enemyHpMul: 1.15 } }
  ];
  var DAILY_RULE_BY_ID = {};
  for (var dri = 0; dri < DAILY_RULES.length; dri++) DAILY_RULE_BY_ID[DAILY_RULES[dri].id] = DAILY_RULES[dri];

  // Codex B: discovery-count milestones award TITLES + share-card frames.
  // Cosmetic only — never any in-run stat (Codex C was rejected by ruling).
  // ROUND 5.9: re-spaced to 7 tiers aligned with the paced discovery curve
  // (10/25/45/65/80/92/101; research verify.md: "主体 80" = ~92/101 by run
  // ~80, full completion lands at runs 100-120). cm1-cm5 keep their ids and
  // titles; every new threshold is <= the old one, so no existing holder
  // ever loses a title — checkCodexMilestones simply tops up cm6/cm7.
  var CODEX_MILESTONES = [
    { id: 'cm1', at: 10, title: '见习猎手', frame: '#B0793F', frameName: '青铜框' },
    { id: 'cm2', at: 25, title: '熟练猎手', frame: '#9FB6C3', frameName: '白银框' },
    { id: 'cm3', at: 45, title: '兽潮克星', frame: '#FFD23C', frameName: '黄金框' },
    { id: 'cm4', at: 65, title: '收藏大家', frame: '#3CF0B0', frameName: '翡翠框' },
    { id: 'cm5', at: 80, title: '传奇猎手', frame: '#FF3D68', frameName: '绯红框' },
    { id: 'cm6', at: 92, title: '潮汐君主', frame: '#7C5CFF', frameName: '紫晶框' },
    // The full-completion threshold is set after the collection is registered.
    { id: 'cm7', at: 0, title: '兽潮编年史', frame: '#FFE9A8', frameName: '编年史框' }
  ];

  // =========================================================================
  // ROUND 5.9 — COLLECTION PACING (user-approved 2026-11-30; research
  // g03-freshness-collection-20261130 §4 + verify.md 口径修正）
  // The draft/discovery pool (69 items: 23 weapons + 23 buffs + 7 rares +
  // 16 affixes) is fed in 3 segments instead of opening fully on day one:
  // seg1 41 items (59%) from the start, seg2 +17 (25%) after 3 normal-mode
  // clears, seg3 +11 (16%) after any character clears R3 in normal mode.
  // Legacy buff<->weapon pairs always share a segment. Pacing NEVER touches
  // numbers: it only filters WHICH items may appear and nudges draft
  // weights for undiscovered items (pity valve). It is active only on
  // natural runs (forcedRunIndex === null) that are not debug-suppressed;
  // forced/calibration/Golden runs keep the full pool byte-identically.
  // =========================================================================
  var POOL_SEGMENTS = {
    weapon: {
      w_bee: 1, w_duet: 1, w_popcorn: 1, w_cloudline: 1, w_jumpvolt: 1, w_bbq: 1,
      w_halfmoon: 1, w_satellite: 1, w_reaper: 1, w_nailturret: 1, w_moneytree: 1,
      w_tesla: 1, w_mines: 1, w_sidekick: 1,
      w_scatter: 2, w_rollcall: 2, w_mortar: 2, w_spring: 2, w_vacuum: 2, w_barracks: 2,
      w_oneline: 3, w_bombtower: 3, w_wall: 3
    },
    buff: {
      power_core: 1, big_bullet: 1, rapid_mod: 1, splitter: 1, giant: 1,
      light_frame: 1, dash_gale: 1, magnet_field: 1, armor_plate: 1, shockwave: 1,
      orbit_blade: 1, turret_deploy: 1, arc_slash: 1, sapling_plant: 1,
      rb_greed: 1, rb_second: 1, rb_bank: 1,
      gale_burst: 2, accel_coil: 2, mag_sprint: 2, blast_core: 2, pierce_tip: 2,
      regen_armor: 2, rb_chain: 2,
      crit_lens: 3, overclock: 3, dash_surge: 3, rb_quad: 3, rb_mirror: 3, rb_recycle: 3
    },
    affix: {
      af_scorch: 1, af_rapid: 1, af_heavy: 1, af_pierce: 1, af_first: 1,
      af_reap: 1, af_ember: 1, af_long: 1, af_hunter: 1, af_split: 1,
      af_overload: 2, af_execute: 2, af_giant: 2, af_eagle: 2,
      af_shatter: 3, af_echo: 3
    }
  };
  function poolSegmentOf(kind, id) {
    var table = POOL_SEGMENTS[kind];
    return (table && table[id]) || 1;
  }
  var SEG2_CLEAR_GATE = 3; // normal-mode clears required for segment 2
  function getUnlockedSegment() {
    var c = (profile && profile.collection) || null;
    if (!c) return 1;
    if (c.r3Chars && Object.keys(c.r3Chars).length > 0) return 3;
    if ((c.clears || 0) >= SEG2_CLEAR_GATE) return 2;
    return 1;
  }
  function segmentGateText(seg) {
    return seg === 2 ? '累计通关 3 次后开放' : '任一角色通关 R3 后开放';
  }
  // Pity valve (directed tail): an undiscovered rare in an unlocked segment
  // gains draft weight per consecutive settled run it was not obtained:
  // x(1 + 0.25 x misses), capped at x4. Undiscovered resonance pairs give
  // their two families' buffs a slight x1.15 draft weight. Weights only —
  // no stat table is ever modified by pacing.
  var PITY_WEIGHT_PER_MISS = 0.25;
  var PITY_WEIGHT_CAP_MUL = 4;
  var RESONANCE_PITY_MUL = 1.15;
  function getRarePityMul(buffId) {
    if (!profile.pity || !profile.pity.rareMiss) return 1;
    var miss = profile.pity.rareMiss[buffId] || 0;
    if (miss <= 0) return 1;
    return Math.min(PITY_WEIGHT_CAP_MUL, 1 + PITY_WEIGHT_PER_MISS * miss);
  }
  // Daily tasks (ROUND 5.9, advanced from batch 3): 3 small tasks per day,
  // date-hash drawn, identical for every player that day. Hard line: every
  // task must be completable inside ONE ordinary run played normally —
  // progress is the best single-run value of the day, settled runs of any
  // mode count. NO reward numbers ship in this round: the reward form is
  // packaged for the design desk in the delivery report (never invented).
  var DAILY_TASK_POOL = [
    { id: 'kills120', name: '单局击杀 120 只怪', target: 120, metric: 'kills' },
    { id: 'survive120', name: '单局存活 120 秒', target: 120, metric: 'time' },
    { id: 'gems150', name: '单局拾取 150 颗晶片', target: 150, metric: 'gems' },
    { id: 'resonance1', name: '单局触发 1 次共鸣', target: 1, metric: 'resonance' },
    { id: 'drafts8', name: '单局进行 8 次草案', target: 8, metric: 'drafts' },
    { id: 'win1', name: '通关任意一局', target: 1, metric: 'win' }
  ];
  var DAILY_TASK_BY_ID = {};
  for (var dti = 0; dti < DAILY_TASK_POOL.length; dti++) DAILY_TASK_BY_ID[DAILY_TASK_POOL[dti].id] = DAILY_TASK_POOL[dti];
  function getDailyTaskIdsFor(dateStr) {
    var pool = DAILY_TASK_POOL.map(function (t) { return t.id; });
    var out = [];
    var h = hashDateSeed('g03-daily-tasks-' + dateStr);
    while (out.length < 3 && pool.length > 0) {
      h = (Math.imul(h, 1103515245) + 12345) >>> 0;
      out.push(pool.splice(dateHashIndex(h, pool.length), 1)[0]);
    }
    return out;
  }
  function ensureDailyTasks() {
    var today = dailyTodayStr();
    if (!profile.dailyTasks || profile.dailyTasks.date !== today) {
      profile.dailyTasks = { date: today, ids: getDailyTaskIdsFor(today), best: {}, done: {} };
    }
    if (!Array.isArray(profile.dailyTasks.ids) || profile.dailyTasks.ids.length !== 3) {
      profile.dailyTasks.ids = getDailyTaskIdsFor(today);
    }
    if (!profile.dailyTasks.best) profile.dailyTasks.best = {};
    if (!profile.dailyTasks.done) profile.dailyTasks.done = {};
    return profile.dailyTasks;
  }
  var CODEX_MILESTONE_BY_ID = {};
  for (var cmi = 0; cmi < CODEX_MILESTONES.length; cmi++) CODEX_MILESTONE_BY_ID[CODEX_MILESTONES[cmi].id] = CODEX_MILESTONES[cmi];

  function localDateStr(d) {
    var dt = d || new Date();
    var m = dt.getMonth() + 1;
    var day = dt.getDate();
    return dt.getFullYear() + '-' + (m < 10 ? '0' + m : '' + m) + '-' + (day < 10 ? '0' + day : '' + day);
  }
  var dailyDateOverride = null; // debug/smoke only; null in production
  function dailyTodayStr() {
    return dailyDateOverride || localDateStr(new Date());
  }
  function hashDateSeed(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) || 1;
  }
  function dateHashIndex(hash, length) {
    // MurmurHash3's 32-bit finalizer avalanches even the bits used by small pools.
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
    hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
    return ((hash ^ (hash >>> 16)) >>> 0) % length;
  }
  // ROUND 5.7b: the personal daily tier — the highest R tier this
  // account has unlocked, in normal-mode runIndex semantics (lifetime
  // runs started + 1, clamped to the R1..R3 ladder). Daily runs never
  // advance the ladder themselves (startRun does not save a meta count
  // for them), so this reads the same value all day.
  function getDailyTierRunIndex() {
    var n = loadMetaRunCount() + 1;
    return n < 1 ? 1 : (n > 3 ? 3 : n);
  }
  // ROUND 5.7b: the hard layer's extra rule for a date — deterministic
  // from the date seed over the pool WITHOUT the day rule, so it is the
  // same for every hard player that day and never duplicates the day
  // rule (stacking a rule with itself is not a legal draw).
  function getDailyHardRuleFor(dateStr, dayRuleId) {
    var pool = [];
    for (var hi = 0; hi < DAILY_RULES.length; hi++) {
      if (DAILY_RULES[hi].id !== dayRuleId) pool.push(DAILY_RULES[hi]);
    }
    var hseed = hashDateSeed('g03-daily-hard-' + dateStr);
    return pool[dateHashIndex(hseed, pool.length)];
  }
  function getDailyInfoFor(dateStr) {
    var seed = hashDateSeed('g03-daily-' + dateStr);
    var rule = DAILY_RULES[dateHashIndex(seed, DAILY_RULES.length)];
    var hardRule = getDailyHardRuleFor(dateStr, rule.id);
    var bossId = BOSS_IDS[dateHashIndex(hashDateSeed('g03-daily-boss-id-' + dateStr), BOSS_IDS.length)];
    var bossFormId = bossId === 'colossus'
      ? BOSS_FORMS[dateHashIndex(hashDateSeed('g03-daily-boss-' + dateStr), BOSS_FORMS.length)].id : '';
    return {
      dateStr: dateStr, seed: seed, ruleId: rule.id, ruleName: rule.name, ruleDesc: rule.desc,
      tierRunIndex: getDailyTierRunIndex(),
      hardRuleId: hardRule.id, hardRuleName: hardRule.name, hardRuleDesc: hardRule.desc,
      hardScoreMul: DAILY_HARD_SCORE_MUL,
      bossId: bossId, bossFormId: bossFormId, bossFormName: describeBoss(bossId, bossFormId).formName
    };
  }
  // ROUND 5.7b: combine two rule mod sets for the hard stack — every
  // multiplicative field multiplies, the one additive field (regenBonus)
  // adds. Fields a rule does not carry stay absent (identity at hooks).
  var RULE_MOD_MUL_FIELDS = ['densityMul', 'packIntMul', 'dmgMul', 'maxHpMul', 'pickupMul',
    'moveSpeedMul', 'fireRateMul', 'enemyDmgMul', 'enemyHpMul', 'payoutMul'];
  function mergeRuleMods(baseMods, extraMods) {
    var out = {};
    var fi, f;
    for (fi = 0; fi < RULE_MOD_MUL_FIELDS.length; fi++) {
      f = RULE_MOD_MUL_FIELDS[fi];
      if (baseMods && baseMods[f]) out[f] = baseMods[f];
      if (extraMods && extraMods[f]) out[f] = (out[f] || 1) * extraMods[f];
    }
    var regen = (baseMods && baseMods.regenBonus ? baseMods.regenBonus : 0) +
      (extraMods && extraMods.regenBonus ? extraMods.regenBonus : 0);
    if (regen) out.regenBonus = regen;
    return out;
  }
  function getDailyMods() {
    if (!state.daily || !state.daily.active) return null;
    var rule = DAILY_RULE_BY_ID[state.daily.ruleId];
    if (!rule) return null;
    // ROUND 5.7b: hard runs stack the day's hard rule over the day rule
    if (state.daily.hard && state.daily.hardRuleId) {
      var hardRule = DAILY_RULE_BY_ID[state.daily.hardRuleId];
      if (hardRule) return mergeRuleMods(rule.mods, hardRule.mods);
    }
    return rule.mods;
  }

  // =========================================================================
  // ROUND 5.8: PER-RUN MUTATOR (normal mode) — same DAILY_RULES pool and the
  // same five hook points as the daily rule, so a normal run also tastes
  // different every time. Draws come from Math.random (meta layer): they
  // never consume simRng, so Golden / calibration determinism is untouched.
  // The settlement of a normal run pre-draws the NEXT run's mutator into
  // profile.mutator.nextId (preview == actual draw); startRun consumes it.
  // profile.mutator.lastId is the previous normal run's mutator and is
  // always excluded, so two consecutive normal runs never share a flavor.
  // Forced (harness) runs never draw — except under the debug-only
  // multi-seed spot-check flag, which exists so the check can report the
  // mutator distribution under production-like conditions.
  // =========================================================================
  var debugForcedMutator = false; // debug/smoke only; never set in production
  var lastForcedMutatorId = '';
  // ROUND 5.8 (coordinator fix): debug-only suppression of the natural-run
  // mutator draw. The legacy smoke sections assert exact stat values on
  // natural runs (e.g. mastery 18c) — a premise the per-run mutator
  // legitimately breaks (a 'glass' draw scales dmg/hp). The harness sets
  // this flag (persisted via localStorage so it survives page reloads);
  // production never sets it, and forced/calibration runs never read it.
  var debugMutatorSuppressed = false; // debug/smoke only; never set in production
  function isMutatorSuppressed() {
    if (debugMutatorSuppressed) return true;
    try {
      return !!(window.localStorage && window.localStorage.getItem('g03_debug_no_mutator') === '1');
    } catch (e) { return false; }
  }
  // ROUND 5.9: same treatment for collection pacing (segment filter + pity
  // weights). Legacy smoke sections that pin exact values on natural runs
  // suppress pacing alongside the mutator; production never sets this, and
  // forced/calibration runs never read it (they keep the full pool anyway).
  var debugPacingSuppressed = false; // debug/smoke only; never set in production
  function isPacingSuppressed() {
    if (debugPacingSuppressed) return true;
    try {
      return !!(window.localStorage && window.localStorage.getItem('g03_debug_no_pacing') === '1');
    } catch (e) { return false; }
  }
  // ROUND 5.8b (user ruling 2026-11-30, plan B — first-run protection):
  // targetRunIndex is the run index OF THE RUN THE DRAW IS FOR, never the
  // index of the run doing the drawing. When the target is the account's
  // first-ever run (runIndex=1), 'glass' （玻璃大炮， maxHp x0.70) is removed
  // from the pool: the 5.8 multi-seed hard gate measured glass at R1 with a
  // 45% clear rate vs >=87% for every other rule (non-glass R1 = 96%, the
  // tier baseline) — a first-session wall, not a flavor. The rule's own
  // numbers are untouched, no calibration value changes, daily runs never
  // come through here (their rule is date-derived). Callers that pass no
  // target (the debug forced-draw path) keep the pre-5.8b behavior exactly,
  // so a forced 'glass' remains available to tests.
  // ROUND 5.10b (user ruling 2026-11-30, 2A — first-run protection widened):
  // 'greed' （贪婪契约， enemyDmg x1.20) joins 'glass' in the first-run
  // exclusion: the 5.9 enlarged retest (AUDIT-59) measured greed at R1 at
  // 82.0% vs the 93.0% same-seed baseline (-11pp, p~0.02), and in
  // production R1 IS the first-ever run, so the measured pit is exactly
  // the first session. Same shape as the glass precedent: the rule's own
  // numbers (x1.20 / payout x1.50) are untouched, no calibration value
  // changes, runIndex>=2 draws and daily runs are unaffected.
  var FIRST_RUN_EXCLUDED_MUTATORS = ['glass', 'greed'];
  function isFirstRunExcludedMutator(id) {
    return FIRST_RUN_EXCLUDED_MUTATORS.indexOf(id) >= 0;
  }
  function drawMutatorRule(excludeId, targetRunIndex) {
    var pool = [];
    for (var mi = 0; mi < DAILY_RULES.length; mi++) {
      if (DAILY_RULES[mi].id === excludeId) continue;
      if (targetRunIndex === 1 && isFirstRunExcludedMutator(DAILY_RULES[mi].id)) continue;
      pool.push(DAILY_RULES[mi]);
    }
    if (!pool.length) pool = DAILY_RULES;
    return pool[Math.floor(Math.random() * pool.length)].id;
  }
  function getMutatorMods() {
    if (!state.runMutator || !state.runMutator.ruleId) return null;
    if (state.daily && state.daily.active) return null; // daily carries its own rule
    var rule = DAILY_RULE_BY_ID[state.runMutator.ruleId];
    return rule ? rule.mods : null;
  }
  // The single modifier source for every rule hook point: the daily rule in
  // daily runs, the per-run mutator in normal runs, null (identity) else.
  function getActiveRuleMods() {
    return getDailyMods() || getMutatorMods();
  }

  // =========================================================================
  // ROUND 5.10: BOSS FORMS — the Void Colossus rolls one of three forms per
  // run. The forms are BEHAVIOR variants over one shared base stat table
  // (HP / contact damage / speed / radius are never touched per form):
  //   summon  — the pre-5.10 boss, byte-for-byte: phase-1 periodic summon,
  //             phase-2 charge + ring barrage. Also the default for every
  //             forced / calibration / Golden path.
  //   charge  — the charge becomes the all-fight signature: phase 1 already
  //             runs the telegraphed charge cycle (no summon), phase 2
  //             shortens the cycle and every charge is a double dash (the
  //             second dash gets its own short telegraph). No ring barrage.
  //   barrage — the ring barrage becomes the all-fight signature: phase 1
  //             already fires rings on the existing per-tier table (Run 1
  //             borrows the Run 2 row), phase 2 fires a same-parameter echo
  //             ring 0.45s after each main ring. No summon, no charge.
  // Natural Colossus draws use Math.random and exclude the latest natural
  // Colossus form. Daily Colossus draws use their original date hash.
  // =========================================================================
  var BOSS_FORMS = [
    { id: 'summon', name: '召唤形态', desc: '周期召唤潮涌仔围攻，各个击破' },
    { id: 'charge', name: '冲锋形态', desc: '蓄力冲锋连踏，盯住预警线侧身' },
    { id: 'barrage', name: '弹幕形态', desc: '环形弹幕连发，贴着弹缝穿行' }
  ];
  var BOSS_FORM_BY_ID = {};
  for (var bfi = 0; bfi < BOSS_FORMS.length; bfi++) BOSS_FORM_BY_ID[BOSS_FORMS[bfi].id] = BOSS_FORMS[bfi];
  // Own-key validation (Codex round-510 Medium): a plain truthiness lookup
  // would accept inherited keys like 'constructor' / '__proto__' from a
  // hand-edited profile or debug call and latch a bogus form id. Same
  // hasOwnProperty discipline as CODEX_MILESTONE_BY_ID below.
  function isBossFormId(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(BOSS_FORM_BY_ID, id);
  }
  var debugForcedBossForm = ''; // debug/smoke/calibration only; '' = no force
  var debugForcedBossId = '';
  var debugBossFormSuppressed = false; // debug/smoke only; never set in production
  function isBossFormSuppressed() {
    if (debugBossFormSuppressed) return true;
    try {
      return !!(window.localStorage && window.localStorage.getItem('g03_debug_no_bossform') === '1');
    } catch (e) { return false; }
  }
  function drawBossForm(excludeId) {
    var pool = [];
    for (var fi2 = 0; fi2 < BOSS_FORMS.length; fi2++) {
      if (BOSS_FORMS[fi2].id === excludeId) continue;
      pool.push(BOSS_FORMS[fi2]);
    }
    if (!pool.length) pool = BOSS_FORMS;
    return pool[Math.floor(Math.random() * pool.length)].id;
  }
  var BOSS_IDS = ['colossus', 'loom_spider', 'furnace_snail', 'step_owl', 'shade_lizard', 'wind_antelope'];
  var BOSS_HP_BY_TIER = [1150, 820, 1300];
  var BOSS_BY_ID = {
    colossus: {
      id: 'colossus', name: '虚空巨像', codexId: 'boss',
      iconKey: 'enemy_boss', spriteKey: 'enemy_boss', spriteKeyP2: 'enemy_boss_p2',
      color: '#FF3D68', stroke: '#FFE26A', phase2Color: '#FF2EF5', hpByTier: BOSS_HP_BY_TIER
    },
    loom_spider: {
      id: 'loom_spider', name: '织隙蛛', codexId: 'loom_spider',
      iconKey: 'enemy_loom_spider', spriteKey: 'enemy_loom_spider', spriteKeyP2: 'enemy_loom_spider_p2',
      weaveSpriteKey: 'enemy_loom_spider_weave', weaveSpriteKeyP2: 'enemy_loom_spider_p2_weave',
      counterTip: '看到织线就横切，双线时走斜角',
      codexDesc: '断纬 → 交织',
      color: '#77CDE5', stroke: '#BAF4FF', phase2Color: '#BAF4FF', hpByTier: BOSS_HP_BY_TIER,
      bandDamageByTier: [7, 7, 10], bandIntervalByTier: [6.4, 6.4, 5.0],
      firstWeaveDelay: 3.2, phase2WeaveDelay: 2.0, weaveDuration: 1.0
    },
    furnace_snail: {
      id: 'furnace_snail', name: '锁炉螺', codexId: 'furnace_snail',
      iconKey: 'enemy_furnace_snail', spriteKey: 'enemy_furnace_snail', spriteKeyP2: 'enemy_furnace_snail_p2',
      counterTip: '炉响先退，露芯再打',
      codexDesc: '扣炉 → 吹灰 → 敞炉 · 漏压时出圈可延长敞炉',
      color: '#B56458', stroke: '#F6CA65', phase2Color: '#FFF1CB', hpByTier: BOSS_HP_BY_TIER,
      ashDamageByTier: [7, 7, 10], ashRadius: 140, initialOpen: 2.0, latchDuration: 0.70,
      closedDuration: 2.0, ashWindup: 0.70, openByPhase: [3.7, 2.3], leakBonus: 0.70, closedDamageMul: 0.80
    },
    step_owl: {
      id: 'step_owl', name: '听步鸮', codexId: 'step_owl',
      iconKey: 'enemy_step_owl', spriteKey: 'enemy_step_owl', spriteKeyP2: 'enemy_step_owl_p2',
      codexSpriteKey: 'enemy_step_owl',
      counterTip: '听步时点脚下，落拍再走',
      codexDesc: '2:40 终局登场 · 听步 → 双听 · 耳羽合拢时先停步，二阶段两次落拍。',
      color: '#655480', stroke: '#CF9CF5', phase2Color: '#F2DFEA', hpByTier: BOSS_HP_BY_TIER,
      beatDamageByTier: [7, 7, 10], groupIntervalByTier: [6.4, 6.4, 5.0],
      firstListenDelay: 3.2, restartDelay: 2.0,
      windup: 1.0, sampleWindow: 0.20, gap: 0.45, stepBudget: 24
    },
    shade_lizard: {
      id: 'shade_lizard', name: '照壁蜥', codexId: 'shade_lizard',
      iconKey: 'enemy_shade_lizard', spriteKey: 'enemy_shade_lizard', spriteKeyP2: 'enemy_shade_lizard_p2',
      codexSpriteKey: 'enemy_shade_lizard',
      counterTip: '沿屏绕到影里，双眼齐亮时找重影',
      codexDesc: '2:40 终局登场 · 开眼 → 返照。鳞屏后可避落照。二阶段躲进两片阴影的交叠处。',
      color: '#C78352', stroke: '#FFF0B7', phase2Color: '#F28B52', hpByTier: BOSS_HP_BY_TIER,
      gazeDamageByTier: [7, 7, 10], groupIntervalByTier: [6.4, 6.4, 5.0],
      firstGazeDelay: 3.2, restartDelay: 2.0,
      windupByPhase: [1.20, 1.40],
      screenHalfLen: 52, screenOffset: 64, minEyeDist: 148,
      altBack: 96, altSide: 56, candidateRadii: [72, 104],
      safetyMargin: 6, readBuffer: 0.25, verifySpeedCap: 368
    },
    wind_antelope: {
      id: 'wind_antelope', name: '折风羚', codexId: 'wind_antelope',
      iconKey: 'enemy_wind_antelope', spriteKey: 'enemy_wind_antelope', spriteKeyP2: 'enemy_wind_antelope_p2',
      codexSpriteKey: 'enemy_wind_antelope',
      counterTip: '朝白箭方向走，针进开口就安全',
      codexDesc: '2:40 终局登场 · 顺旗 → 折旗。蹄落前把朝向针对准白箭，走着或停住都可以。二阶段白箭转到起手朝向的横侧。',
      color: '#5E948C', stroke: '#FFF1CD', phase2Color: '#F6CA65', hpByTier: BOSS_HP_BY_TIER,
      stampDamageByTier: [7, 7, 10], groupIntervalByTier: [6.4, 6.4, 5.0],
      firstStampDelay: 3.2, restartDelay: 2.0,
      windupByPhase: [1.0, 1.2],
      toleranceDeg: 35,
      cosTol: Math.cos(35 * Math.PI / 180),
      cosVerify: Math.cos(30 * Math.PI / 180),
      candidateRadii: [80, 112],
      candidateAngles: [0, 22.5 * Math.PI / 180, -22.5 * Math.PI / 180],
      readBuffer: 0.25, verifySpeedCap: 357
    }
  };

  function isBossId(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(BOSS_BY_ID, id);
  }

  function describeBoss(bossId, formId) {
    var boss = isBossId(bossId) ? BOSS_BY_ID[bossId] : BOSS_BY_ID.colossus;
    var form = boss.id === 'colossus'
      ? (isBossFormId(formId) ? BOSS_FORM_BY_ID[formId] : BOSS_FORM_BY_ID.summon) : null;
    return {
      bossId: boss.id, formId: form ? form.id : '', name: boss.name, formName: form ? form.name : '',
      iconKey: boss.iconKey,
      label: form ? boss.name + ' · ' + form.name : boss.name,
      counterTip: form ? form.desc : boss.counterTip
    };
  }

  function isBossPair(bossId, formId) {
    return isBossId(bossId) && (bossId === 'colossus' ? isBossFormId(formId) : formId === '');
  }

  function readNextBossPreview(data) {
    var bossId = data.boss.nextId;
    var formId = data.bossForm.nextId;
    if (!isBossPair(bossId, formId) || bossId === data.boss.lastId) return null;
    if (bossId === 'colossus' && formId === data.bossForm.lastId) return null;
    return { bossId: bossId, formId: formId };
  }

  function drawBoss(excludeId, excludeColossusForm) {
    var pool = BOSS_IDS.filter(function (id) { return id !== excludeId; });
    var bossId = pool[Math.floor(Math.random() * pool.length)];
    return { bossId: bossId, formId: bossId === 'colossus' ? drawBossForm(excludeColossusForm) : '' };
  }

  function writeNextBossPreview(data, preview) {
    data.boss.nextId = preview ? preview.bossId : '';
    data.bossForm.nextId = preview ? preview.formId : '';
  }

  // =========================================================================
  // ROUND 5.12a: PER-RUN MONSTER ROSTER (freshness package F1, plan 11.95
  // item 2). Normal monsters stop marching in on one memorizable timetable:
  // every run draws a curated subset ("roster") of the pool, grouped by act,
  // and each member's debut is re-timed semi-randomly inside its act window.
  //   - Act pools come from the base debut table (act 1 <60s, act 2 60-120s,
  //     act 3 >=120s). Act 1 always fields its full eligible set (the early
  //     game IS the tutorial skeleton); act 2 draws 3-5, act 3 draws 2-4, so
  //     a fully-eligible run fields 8-12 types. Draws are clamped by the
  //     pre-existing minRun eligibility of the run's tier (a Run 1 account
  //     simply has fewer eligible types; the roster can never invent one).
  //   - The draw is a pure function of a roster seed on its own mulberry32
  //     stream: it never consumes simRng, so a run's sim trajectory stays a
  //     function of the run seed alone. Natural runs derive the roster from
  //     the run seed itself; daily runs derive it from the date seed (the
  //     same roster for every player that day, like the daily rule/form);
  //     forced (harness) runs draw NOTHING by default — the full roster on
  //     the base timetable, byte-identical to pre-5.12a — unless the debug
  //     roster-seed hook is set (calibration uses it to verify tiers under
  //     controlled rosters).
  //   - state.roster = { seed, size, types[], debutAt{type:sec} } is the
  //     data interface the F4 difference-display order will consume
  //     (menu / briefing / settlement read it from the run state).
  // Elite (event + natural) and the boss are NOT roster members: their
  // logic is untouched.
  // =========================================================================
  var ROSTER_ACTS = [
    { start: 0, end: 60 },
    { start: 60, end: 120 },
    { start: 120, end: 181 }
  ];
  var ROSTER_POOL = ['chaser', 'dog', 'charger',
    'shieldbearer', 'spitter', 'kiter', 'orbiter', 'splitter', 'blinker', 'runner', 'priest',
    'broodmother', 'bomber', 'miner', 'burrower', 'anchor'];
  var ROSTER_POOL_SET = {};
  for (var rpi = 0; rpi < ROSTER_POOL.length; rpi++) ROSTER_POOL_SET[ROSTER_POOL[rpi]] = true;
  function rosterActOf(type) {
    var d = ENEMY_DEFS[type].debut;
    return d < 60 ? 0 : (d < 120 ? 1 : 2);
  }
  var debugRosterSeed = null; // debug/calibration only; null = forced runs keep the full roster
  function buildRoster(seed, runIndex) {
    var rng = createMulberry32((seed >>> 0) ^ 0x512A05EE);
    var byAct = [[], [], []];
    for (var i = 0; i < ROSTER_POOL.length; i++) {
      var t = ROSTER_POOL[i];
      if (runIndex >= ENEMY_DEFS[t].minRun) byAct[rosterActOf(t)].push(t);
    }
    var picked = [];
    var ai, j, tmp;
    // Act 1: full eligible set, always.
    for (ai = 0; ai < byAct[0].length; ai++) picked.push(byAct[0][ai]);
    // Act 2 draws 3-5, act 3 draws 2-4 (clamped by eligibility).
    var quotas = [0, 3 + Math.floor(rng() * 3), 2 + Math.floor(rng() * 3)];
    for (ai = 1; ai <= 2; ai++) {
      var pool = byAct[ai].slice();
      // Fisher-Yates on the roster stream
      for (j = pool.length - 1; j > 0; j--) {
        var k = Math.floor(rng() * (j + 1));
        tmp = pool[j]; pool[j] = pool[k]; pool[k] = tmp;
      }
      var take = Math.min(quotas[ai], pool.length);
      for (j = 0; j < take; j++) picked.push(pool[j]);
    }
    // Semi-random debut re-timing inside each act window (+-10s jitter,
    // clamped so a type never debuts outside its own act).
    var debutAt = {};
    for (ai = 0; ai < picked.length; ai++) {
      var pt = picked[ai];
      var act = ROSTER_ACTS[rosterActOf(pt)];
      var base = ENEMY_DEFS[pt].debut;
      if (base <= 0) { debutAt[pt] = 0; continue; }
      var jit = Math.round((rng() * 2 - 1) * 10);
      debutAt[pt] = Math.max(act.start, Math.min(act.end - 8, base + jit));
    }
    picked.sort(function (a, b) { return debutAt[a] - debutAt[b]; });
    return { seed: seed >>> 0, size: picked.length, types: picked, debutAt: debutAt };
  }
  // Effective debut second for this run; -1 = roster-excluded this run.
  // Non-roster types (elite/boss) and roster-less runs use the base table.
  function rosterDebutAt(type) {
    var def = ENEMY_DEFS[type];
    if (!def) return -1;
    if (!state.roster || !ROSTER_POOL_SET[type]) return def.debut;
    var v = state.roster.debutAt[type];
    return (typeof v === 'number') ? v : -1;
  }
  var TEACH_DASH_TIMEOUT_SEC = 5;     // Sim-seconds before an unresolved lesson quietly ends
  var TEACH_DASH_CROSS_WINDOW_SEC = 2.0; // Dash may precede the ring-line crossing by this much
  var DODGE_FLOAT_MIN_INTERVAL_SEC = 0.5; // 「闪避！」 floater rate limit (sim time)

  // Tap-to-move tuning parameters (SLICE-ORDER / CONTROL-ORDER v2 §1)
  var TAP_CTRL = {
    vmaxBase: 400,         // Base max speed (px/s), scaled proportionally by (stats.moveSpeed / BASE_PLAYER.moveSpeed)
    vmaxCap: 420,          // Cap so <=3-frame reversal holds at brake*1.5 = 9000 px/s²
    accel: 4000,           // px/s² (0 -> 400 in 0.10s)
    brake: 6000,           // px/s²
    reverseMul: 1.5,       // Reversal acceleration = brake * 1.5 = 9000 px/s²
    slowRadius: 140,       // Arrive deceleration radius (px)
    microRadius: 48,       // Micro-control zone (<48px speed reduction)
    microFactor: 0.55,     // Fine dodge speed multiplier inside microRadius
    arriveRadius: 10,      // Arrive stop radius (px)
    stopTapRadius: 28,     // Tap within 28px of player = emergency stop
    dragOffsetY: -64,      // Hold-drag vertical offset (px) to prevent finger occlusion
    dragStartDist: 6,      // Movement threshold (px) to apply hold-drag vertical offset
    swallowMs: 250         // Post-draft resume input swallow window (ms)
  };

  // Draft anti-misclick guard parameters (ROUND3-ORDER)
  var DRAFT_GUARD = {
    armDelayMs: 800,       // Mandatory arming delay from draft popup (monotonic ms)
    enterAnimMs: 240,      // Card entrance animation duration (ms)
    enterStaggerMs: 45     // Per-card entrance stagger (ms)
  };

  var BASE_WEAPON = {
    damage: 12,
    fireRate: 2.2,
    projSpeed: 560,
    projectiles: 1,
    projSize: 5,
    pierce: 0,
    critChance: 0.05,
    critMul: 2.0,
    knockback: 60
  };

  // Exact crop coordinates on assets-ref/heroes-lineup.webp (1920x1280) for Character Detail Card & Selection Thumbs
  var HERO_PORTRAIT_CROPS = {
    flame: { sx: 20,   sy: 460, sw: 660, sh: 750 },
    gale:  { sx: 700,  sy: 110, sw: 445, sh: 1100 },
    maul:  { sx: 1065, sy: 75,  sw: 840, sh: 1145 }
  };

  var CHARACTERS = {
    flame: {
      id: 'flame',
      name: '烈焰',
      tag: '火力型',
      color: '#FF5A3C',
      coreColor: '#FFE0B2',
      roleLine: '正面弹幕压制核心，凭高额基础伤害与射速滚起前期清屏雪球。',
      posTrait: '伤害 +20% · 射速 +10%',
      negTrait: '移速 -5%',
      initWeaponId: 'w_bee',
      initWeaponStacks: 2,
      initWeaponDesc: '脉冲发射器 + 初始武器【蜂刺轮炮】×2（连射预热 · 词缀每局随机）',
      dmgMul: 1.20,
      fireRateMul: 1.10,
      speedMul: 0.95,
      pickupMul: 1.0,
      hpBonus: 0,
      initGiant: 0
    },
    gale: {
      id: 'gale',
      name: '疾风',
      tag: '速度型',
      color: '#FFE02E',
      coreColor: '#FFF8B8',
      roleLine: '高机动风筝吸晶大师，大拾取圈抢先升阶，穿插拉扯躲弹幕最稳。',
      posTrait: '移速 +18% · 拾取半径 +35%',
      negTrait: '基础伤害 -10%',
      initWeaponId: 'w_satellite',
      initWeaponDesc: '脉冲发射器 + 初始武器【卫星小刀】×1（移速外扩 · 词缀每局随机）',
      dmgMul: 0.90,
      fireRateMul: 1.0,
      speedMul: 1.18,
      pickupMul: 1.35,
      hpBonus: 0,
      initGiant: 0
    },
    maul: {
      id: 'maul',
      name: '重锤',
      tag: '体型型',
      color: '#27E6C5',
      coreColor: '#C8FFF5',
      roleLine: '近战巨人体格支柱，开局自带撞伤与高血量，轻松走巨人碾压路线。',
      posTrait: '初始自带巨人 ×1（18 撞伤）· 生命上限 +15（115 HP）',
      negTrait: '移速 -8%',
      initWeaponId: 'w_halfmoon',
      initWeaponDesc: '脉冲发射器 + 初始武器【半月斩】×1（回斩 ×1.6 伤 · 词缀每局随机）+ 巨人 ×1',
      dmgMul: 1.0,
      fireRateMul: 1.0,
      speedMul: 0.92,
      pickupMul: 1.0,
      hpBonus: 15,
      initGiant: 1
    }
  };

  // =========================================================================
  // 1B. WEAPONS DATA TABLE (23 Weapons, Single Source of Truth, ROUND4 §1.1)
  // =========================================================================
  var WEAPON_MAX_DISTINCT = 6;
  var WEAPON_MAX_STACKS = 3;
  var WEAPON_AFFIX_DMG_CAP = 0.60;

  var WEAPON_FAMILIES = {
    gun:    { id: 'gun',    name: '枪械', color: '#3CC8FF', glyph: '⌖' },
    melee:  { id: 'melee',  name: '近战', color: '#8BD450', glyph: '☽' },
    build:  { id: 'build',  name: '建筑', color: '#E8A33D', glyph: '▲' },
    summon: { id: 'summon', name: '召唤', color: '#B98CFF', glyph: '◈' }
  };

  // Mechanism Occupancy Table (WEAPONS-ORDER §2 — every weapon owns 1 unique signature keyword)
  var WEAPON_OCCUPANCY = [
    '预热', '交替叠伤', '二次分裂', '穿透递增', '电弧充电', '点燃火区', '落地开花', '标记接力', '光束聚焦',
    '回斩', '轨道外扩', '斩杀线',
    '扎根成长', '结果被啃', '优先劈精英', '轨迹布雷连环爆', '远程溅射盲区', '弹飞坠落', '聚怪吸附', '殉爆', '周期产兵', '诱饵墙',
    '最远补刀'
  ];

  // Legacy-4 Buff <-> Weapon ID Mapping (ROUND4 §1.6: internal buff ids preserved)
  var LEGACY_BUFF_TO_WEAPON = {
    arc_slash: 'w_halfmoon',
    orbit_blade: 'w_satellite',
    turret_deploy: 'w_nailturret',
    sapling_plant: 'w_moneytree'
  };
  var WEAPON_TO_LEGACY_BUFF = {
    w_halfmoon: 'arc_slash',
    w_satellite: 'orbit_blade',
    w_nailturret: 'turret_deploy',
    w_moneytree: 'sapling_plant'
  };

  var WEAPONS = [
    // Gun (9)
    {
      id: 'w_bee', name: '蜂刺轮炮', family: 'gun', signee: '预热',
      baseInterval: 0.83, dmgCoef: 0.55, affixCoef: 0.60,
      appliesFlags: { projectile: true, ranged: true, deploy: false, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '✳', color: '#FFD23C',
      shortMech: '连射预热：持续开火越打越快，停火 1s 后衰减',
      desc: '轮炮连射预热加速，火力越打越密'
    },
    {
      id: 'w_duet', name: '鸳鸯铳', family: 'gun', signee: '交替叠伤',
      baseInterval: 0.45, dmgCoef: 0.80, affixCoef: 0.65,
      appliesFlags: { projectile: true, ranged: true, deploy: false, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '⇄', color: '#3CC8FF',
      shortMech: '双口左右交替开火，不断档叠伤上限 +60%',
      desc: '双管交替连射，不断档越打越痛'
    },
    {
      id: 'w_popcorn', name: '爆米花喷子', family: 'gun', signee: '二次分裂',
      baseInterval: 0.90, dmgCoef: 0.45, affixCoef: 0.85,
      appliesFlags: { projectile: true, ranged: true, deploy: false, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '✹', color: '#FF9E2C',
      shortMech: '3 弹丸扇形，命中概率二次分裂小弹',
      desc: '扇形喷射弹丸，命中爆开二次小弹'
    },
    {
      id: 'w_cloudline', name: '穿云线', family: 'gun', signee: '穿透递增',
      baseInterval: 1.10, dmgCoef: 1.30, affixCoef: 1.15,
      appliesFlags: { projectile: true, ranged: true, deploy: false, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '⇶', color: '#6BE0FF',
      shortMech: '无限穿透不衰减，每穿 1 敌伤害 +12%',
      desc: '高速狙击射线，穿透越多伤害越高'
    },
    {
      id: 'w_jumpvolt', name: '跳跳电', family: 'gun', signee: '电弧充电',
      baseInterval: 0.80, dmgCoef: 0.70, affixCoef: 0.85,
      appliesFlags: { projectile: false, ranged: true, deploy: false, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '⚡', color: '#5AD2FF',
      shortMech: '电弧连跳并感电，击杀充电满 5 跳 5 目标',
      desc: '弹跳电弧感电敌人，击杀充能增跳'
    },
    {
      id: 'w_bbq', name: '烧烤架', family: 'gun', signee: '点燃火区',
      baseInterval: 1.20, dmgCoef: 0.70, affixCoef: 1.10,
      appliesFlags: { projectile: true, ranged: true, deploy: false, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '♨', color: '#FF6B3C',
      shortMech: '抛射火弹点燃目标，落地留火区持续灼烧',
      desc: '投掷烈焰弹点燃敌群并留火区'
    },
    {
      id: 'w_scatter', name: '天女散花', family: 'gun', signee: '落地开花',
      baseInterval: 1.40, dmgCoef: 0.80, affixCoef: 1.15,
      appliesFlags: { projectile: true, ranged: true, deploy: false, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '✿', color: '#FF8A5C',
      shortMech: '榴弹抛向最密怪群，落地爆开 5 颗小炸弹',
      desc: '集束榴弹轰炸密群，落地开花连爆'
    },
    {
      id: 'w_rollcall', name: '点名册', family: 'gun', signee: '标记接力',
      baseInterval: 0.60, dmgCoef: 0.75, affixCoef: 0.80,
      appliesFlags: { projectile: true, ranged: true, deploy: false, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '⌖', color: '#FF5A78',
      shortMech: '自动标记最强怪并专射，击杀接力下一目标',
      desc: '锁定最强怪标记集火，击杀自动接力'
    },
    {
      id: 'w_oneline', name: '一根线', family: 'gun', signee: '光束聚焦',
      baseInterval: 0.10, dmgCoef: 0.16, affixCoef: 0.60,
      appliesFlags: { projectile: false, ranged: true, deploy: false, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '━', color: '#47F0FF',
      shortMech: '持续光束锁单体，聚焦越久升温伤害越高',
      desc: '持续光束聚焦单体，升温叠加高伤'
    },
    // Melee (3)
    {
      id: 'w_halfmoon', name: '半月斩', family: 'melee', signee: '回斩',
      baseInterval: 1.35, dmgCoef: 1.10, affixCoef: 1.00,
      appliesFlags: { projectile: false, ranged: false, deploy: false, melee: true, summon: false },
      implemented: true, legacyBuffId: 'arc_slash', glyph: '☽', color: '#8BD450',
      shortMech: '回斩：140° 去程+回程两段，回程伤害 ×1.6',
      desc: '双段半月横扫，回程金弧 ×1.6 爆发'
    },
    {
      id: 'w_satellite', name: '卫星小刀', family: 'melee', signee: '轨道外扩',
      baseInterval: 0.22, dmgCoef: 0.85, affixCoef: 0.65,
      appliesFlags: { projectile: false, ranged: false, deploy: false, melee: true, summon: false },
      implemented: true, legacyBuffId: 'orbit_blade', glyph: '✴', color: '#B98CFF',
      shortMech: '轨道外扩：移速越快轨道外扩（40→85px）',
      desc: '绕身旋刃随移速外扩，动静皆可割伤'
    },
    {
      id: 'w_reaper', name: '割草机', family: 'melee', signee: '斩杀线',
      baseInterval: 1.60, dmgCoef: 1.10, affixCoef: 1.15,
      appliesFlags: { projectile: false, ranged: false, deploy: false, melee: true, summon: false },
      implemented: true, legacyBuffId: null, glyph: '⚔', color: '#78E870',
      shortMech: '回旋巨镰往返收割，普通怪 <15% 血直接斩杀',
      desc: '抛出回旋巨镰，低血普通怪直接斩杀'
    },
    // Build (10)
    {
      id: 'w_nailturret', name: '钉头炮台', family: 'build', signee: '扎根成长',
      baseInterval: 0.625, dmgCoef: 0.60, affixCoef: 0.85,
      appliesFlags: { projectile: false, ranged: true, deploy: true, melee: false, summon: false },
      implemented: true, legacyBuffId: 'turret_deploy', glyph: '▲', color: '#E8A33D',
      shortMech: '扎根成长：每存活 5s 伤害 +12%（上限 +60%）',
      desc: '部署自动射击，存活越久扎根越猛'
    },
    {
      id: 'w_moneytree', name: '摇钱树', family: 'build', signee: '结果被啃',
      baseInterval: 8.00, dmgCoef: 0.00, affixCoef: 1.00,
      appliesFlags: { projectile: false, ranged: true, deploy: true, melee: false, summon: false },
      implemented: true, legacyBuffId: 'sapling_plant', glyph: '♣', color: '#3CF0B0',
      shortMech: '结果被啃：成熟产 3 晶片果，怪会转火啃树',
      desc: '成熟定期结晶片果，有血量需留意保护'
    },
    {
      id: 'w_tesla', name: '避雷针', family: 'build', signee: '优先劈精英',
      baseInterval: 2.20, dmgCoef: 1.50, affixCoef: 1.15,
      appliesFlags: { projectile: false, ranged: true, deploy: true, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '☈', color: '#6BE0FF',
      shortMech: '每 2.2s 落雷优先劈精英/Boss 并感电 1.5s',
      desc: '高塔周期落雷，优先重击精英与终局首领'
    },
    {
      id: 'w_mines', name: '踩踩乐', family: 'build', signee: '轨迹布雷连环爆',
      baseInterval: 1.20, dmgCoef: 1.00, affixCoef: 1.10,
      appliesFlags: { projectile: false, ranged: true, deploy: true, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '✹', color: '#FF8C24',
      shortMech: '沿移速轨迹自动布雷，触发引发连环爆',
      desc: '沿脚印自动布雷，引爆连锁清怪'
    },
    {
      id: 'w_mortar', name: '大喇叭', family: 'build', signee: '远程溅射盲区',
      baseInterval: 1.80, dmgCoef: 1.30, affixCoef: 1.15,
      appliesFlags: { projectile: false, ranged: true, deploy: true, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '◎', color: '#E8A33D',
      shortMech: '只轰 180–420px 密群（近身盲区不攻击）',
      desc: '远程大范围炮击，有近身盲区需走位'
    },
    {
      id: 'w_spring', name: '蹦蹦床', family: 'build', signee: '弹飞坠落',
      baseInterval: 1.00, dmgCoef: 0.90, affixCoef: 1.00,
      appliesFlags: { projectile: false, ranged: true, deploy: true, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '⇪', color: '#FFD23C',
      shortMech: '小怪踩中弹飞失衡并造成落地伤与击退',
      desc: '弹簧垫弹飞小怪失衡，落地砸伤击退'
    },
    {
      id: 'w_vacuum', name: '吸尘器', family: 'build', signee: '聚怪吸附',
      baseInterval: 5.00, dmgCoef: 0.40, affixCoef: 1.15,
      appliesFlags: { projectile: false, ranged: true, deploy: true, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '◌', color: '#6BE0FF',
      shortMech: '每 5s 飓风脉冲吸附 170px 内怪成团',
      desc: '周期飓风把怪吸成一团，绝配范围清场'
    },
    {
      id: 'w_bombtower', name: '同归于尽', family: 'build', signee: '殉爆',
      baseInterval: 1.00, dmgCoef: 0.60, affixCoef: 1.00,
      appliesFlags: { projectile: false, ranged: true, deploy: true, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '☢', color: '#FF5436',
      shortMech: '平时投小弹，被打爆时巨额殉爆清场',
      desc: '吸引火力并在被毁瞬间触发巨爆'
    },
    {
      id: 'w_barracks', name: '小弟工坊', family: 'build', signee: '周期产兵',
      baseInterval: 4.00, dmgCoef: 0.50, affixCoef: 1.15,
      appliesFlags: { projectile: false, ranged: true, deploy: true, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '⊞', color: '#E8A33D',
      shortMech: '每 4s 产小机器人自动冲锋最近怪',
      desc: '持续制造冲锋小机器人替你贴脸换血'
    },
    {
      id: 'w_wall', name: '挡道墙', family: 'build', signee: '诱饵墙',
      baseInterval: 8.00, dmgCoef: 0.00, affixCoef: 1.00,
      appliesFlags: { projectile: false, ranged: true, deploy: true, melee: false, summon: false },
      implemented: true, legacyBuffId: null, glyph: '▥', color: '#C9A87C',
      shortMech: '高血墙体优先吸引怪啃咬，天然挡路诱饵',
      desc: '高血量路障吸引仇恨，拖住怪潮'
    },
    // Summon (1)
    {
      id: 'w_sidekick', name: '跟屁虫', family: 'summon', signee: '最远补刀',
      baseInterval: 0.70, dmgCoef: 0.65, affixCoef: 0.85,
      appliesFlags: { projectile: true, ranged: true, deploy: false, melee: false, summon: true },
      implemented: true, legacyBuffId: null, glyph: '✦', color: '#B98CFF',
      shortMech: '无人机伴飞，专打 520px 内最远怪补刀',
      desc: '伴飞无人机专点最远目标，与主机分工'
    }
  ];

  var WEAPON_BY_ID = {};
  var WEAPON_BY_NAME = {};
  for (var wi = 0; wi < WEAPONS.length; wi++) {
    WEAPON_BY_ID[WEAPONS[wi].id] = WEAPONS[wi];
    WEAPON_BY_NAME[WEAPONS[wi].name] = WEAPONS[wi];
  }

  // =========================================================================
  // 1C. AFFIXES DATA TABLE (16 Affixes, ROUND4 §1.4)
  // =========================================================================
  var AFFIXES = [
    { id: 'af_scorch',   name: '燎原', kind: 'synergy', val: 0.35, appliesTo: 'all',        shortDesc: '对燃烧敌人 +35%×系数伤' },
    { id: 'af_overload', name: '过载', kind: 'synergy', val: 0.35, appliesTo: 'all',        shortDesc: '对感电敌人 +35%×系数伤' },
    { id: 'af_execute',  name: '处刑', kind: 'synergy', val: 0.40, appliesTo: 'all',        shortDesc: '对标记敌人 +40%×系数伤' },
    { id: 'af_shatter',  name: '碎衡', kind: 'synergy', val: 0.30, appliesTo: 'all',        shortDesc: '对失衡敌人 +30%×系数伤' },
    { id: 'af_hunter',   name: '猎英', kind: 'synergy', val: 0.30, appliesTo: 'all',        shortDesc: '对精英 +30%×系数伤' },
    { id: 'af_giant',    name: '屠巨', kind: 'synergy', val: 0.40, appliesTo: 'all',        shortDesc: '对 Boss +40%×系数伤' },
    { id: 'af_first',    name: '先手', kind: 'synergy', val: 0.30, appliesTo: 'all',        shortDesc: '对满血敌人 +30%×系数伤' },
    { id: 'af_reap',     name: '收割', kind: 'synergy', val: 0.30, appliesTo: 'all',        shortDesc: '对 <30% 血敌人 +30%×系数伤' },
    { id: 'af_split',    name: '连珠', kind: 'rule',    val: 1,    appliesTo: 'projectile', shortDesc: '弹道 +1 · 单发伤 -15%' },
    { id: 'af_rapid',    name: '疾射', kind: 'rule',    val: 0.20, appliesTo: 'all',        shortDesc: '射速 +20% · 伤害 -10%' },
    { id: 'af_heavy',    name: '重锤', kind: 'rule',    val: 0.25, appliesTo: 'all',        shortDesc: '伤害 +25% · 射速 -12%' },
    { id: 'af_pierce',   name: '贯穿', kind: 'rule',    val: 1,    appliesTo: 'projectile', shortDesc: '穿透 +1 · 射速 -10%' },
    { id: 'af_ember',    name: '余烬', kind: 'rule',    val: 0.10, appliesTo: 'all',        shortDesc: '击杀 10% 概率小爆炸' },
    { id: 'af_long',     name: '长程', kind: 'rule',    val: 0.25, appliesTo: 'ranged',     shortDesc: '索敌/射程 +25% · 伤害 -8%' },
    { id: 'af_echo',     name: '共鸣', kind: 'rule',    val: 0.12, appliesTo: 'all',        shortDesc: '本武器 +12% · 其余武器 +5%' },
    { id: 'af_eagle',    name: '鹰眼', kind: 'rule',    val: 0.20, appliesTo: 'all',        shortDesc: '本武器暴击率 +20%' }
  ];

  var AFFIX_BY_ID = {};
  for (var ai0 = 0; ai0 < AFFIXES.length; ai0++) {
    AFFIX_BY_ID[AFFIXES[ai0].id] = AFFIXES[ai0];
  }

  var FAMILIES = {
    attack:     { id: 'attack',     name: '攻击',     color: '#FF5A3C', glyph: '✦' },
    firerate:   { id: 'firerate',   name: '射速',     color: '#FFD23C', glyph: '⚡' },
    projectile: { id: 'projectile', name: '弹道',     color: '#3CC8FF', glyph: '❖' },
    giant:      { id: 'giant',      name: '巨人近战', color: '#8BD450', glyph: '◈' },
    speed:      { id: 'speed',      name: '移速',     color: '#2EE6C8', glyph: '➤' },
    vital:      { id: 'vital',      name: '拾取生命', color: '#FF7AB0', glyph: '♥' },
    control:    { id: 'control',    name: '控制特殊', color: '#B98CFF', glyph: '✴' },
    build:      { id: 'build',      name: '建造',     color: '#E8A33D', glyph: '▲' }
  };

  var FAMILY_ORDER = ['attack', 'firerate', 'projectile', 'giant', 'speed', 'vital', 'control', 'build'];
  var AWAKENING_STACK_THRESHOLD = 3;

  // 8 Family Awakenings (ROUND4-ORDER §4.1: triggers once per family per run when family total stacks >= 3)
  var AWAKENINGS = {
    attack: {
      id: 'attack', name: '溢流',
      shortEffect: '击杀过剩伤害 60% 传递 120px 内最近怪',
      effect: '击杀过剩伤害的 60% 传递给 120px 内最近的另一只怪'
    },
    firerate: {
      id: 'firerate', name: '暴走',
      shortEffect: '连射 2.5s 暴走 4s：全武器伤 +25% 弹道发光',
      effect: '连续开火 2.5s 进入暴走 4s：全武器伤害 +25%、弹道发光；停火重置计时，出暴走 3s 后可再触发'
    },
    projectile: {
      id: 'projectile', name: '母弹',
      shortEffect: '每第 8 发枪弹飞行中分裂 3 发（60%伤）',
      effect: '每第 8 发弹道（基础枪+枪械武器）飞行中分裂为 3 发（各 60% 伤、小散角）'
    },
    giant: {
      id: 'giant', name: '地颤',
      shortEffect: '踩地与接触命中失衡 0.6s · 波纹半径 +30%',
      effect: '踩地波纹与接触命中附带失衡 0.6s；波纹半径 +30%'
    },
    speed: {
      id: 'speed', name: '残影',
      shortEffect: '高速移满 1s 每 1.2s 留残影嘲讽 1s（上限 2）',
      effect: '以 ≥90% 最高速移动满 1s 后，每 1.2s 留 1 个残影（上限 2），残影吸引怪仇恨 1s'
    },
    vital: {
      id: 'vital', name: '溢盾',
      shortEffect: '回复溢出转护盾（上限 30）· 有盾移速 +10%',
      effect: '回复溢出量转为护盾（上限 30）；护盾 >0 时移速 +10%'
    },
    control: {
      id: 'control', name: '回响',
      shortEffect: '击退命中 25% 触发 70px 回响波（30%伤+击退）',
      effect: '击退命中 25% 概率触发回响冲击波（半径 70、30% 伤 + 击退）'
    },
    build: {
      id: 'build', name: '联防',
      shortEffect: '建造层/建筑武器各 +10% 建筑伤 · 重部署 -30%',
      effect: '每点建造家族层数与每件建筑武器各使全部建筑伤害 +10%；建筑重部署时间 −30%'
    }
  };

  var RESONANCE_STACK_THRESHOLD = 2;
  // 9 Dual-Family Resonances (ROUND5-ORDER §1.1: triggers once per resonance per run when BOTH families have total stacks >= 2)
  var RESONANCES = [
    {
      id: 'res_overdrive', name: '狂暴引擎', pair: ['attack', 'firerate'], glyph: '⚡',
      shortEffect: '击杀叠狂暴+3%攻速(10层)，≥5层+15%伤',
      effect: '击杀叠「狂暴」层：每层攻速 +3%（上限 10 层），3 秒无击杀清零；狂暴 ≥5 层时伤害 +15%'
    },
    {
      id: 'res_phantom', name: '幻影弹幕', pair: ['projectile', 'firerate'], glyph: '❖',
      shortEffect: '每第6发弹道分裂1发追踪幻影弹(60%伤)',
      effect: '每发射 6 发弹道，第 6 发额外分裂 1 发幻影弹（自动追踪最近敌人，60% 伤）'
    },
    {
      id: 'res_execution', name: '连锁处刑', pair: ['attack', 'control'], glyph: '✸',
      shortEffect: '失衡暴击向周围90px溅射50%伤害',
      effect: '对失衡敌人的暴击向其周围 90px 内敌人溅射该次暴击伤害的 50%'
    },
    {
      id: 'res_mountain', name: '不动如山', pair: ['giant', 'vital'], glyph: '◈',
      shortEffect: '踩地命中每敌回0.4HP · 波纹+生命层×6px',
      effect: '巨人踩地波纹命中敌人回血：每命中 1 敌 +0.4 HP（每秒上限 4 HP）；波纹半径按 vital 总层数 ×6px 扩大'
    },
    {
      id: 'res_magnetstorm', name: '磁暴线圈', pair: ['control', 'build'], glyph: '✴',
      shortEffect: '拾取宝石使120px内敌人感电1.5s',
      effect: '拾取宝石时以玩家为中心 120px 内敌人感电 1.5s（触发间隔 ≥0.5s）'
    },
    {
      id: 'res_tailwind', name: '疾风弹道', pair: ['speed', 'projectile'], glyph: '➤',
      shortEffect: '正向移速加成同比例转为弹速与射程',
      effect: '玩家移速加成按同比例转化为弹道速度与射程加成（仅正向）'
    },
    {
      id: 'res_sapper', name: '工兵加速', pair: ['build', 'speed'], glyph: '▲',
      shortEffect: '近身建筑100px内获2s加速(速率+40%)',
      effect: '玩家进入建筑 100px 内时该建筑获 2 秒「加速」：攻速/产兵速率 +40%'
    },
    {
      id: 'res_bloodfury', name: '血怒', pair: ['vital', 'attack'], glyph: '♥',
      shortEffect: '血<40%时每层攻击+3%伤且击杀回0.3HP',
      effect: '生命 <40% 时：attack 总层数每层额外 +3% 伤害，且击杀回 0.3 HP；生命 ≥40% 不生效'
    },
    {
      id: 'res_tempo', name: '共振节拍', pair: ['firerate', 'control'], glyph: '◉',
      shortEffect: '冲击波间隔随射速缩短 · 命中标记2s',
      effect: '冲击波发生器触发间隔按总射速加成同比例缩短；冲击波命中的敌人被标记 2s'
    }
  ];

  var RESONANCE_BY_ID = {};
  for (var ri0 = 0; ri0 < RESONANCES.length; ri0++) {
    RESONANCE_BY_ID[RESONANCES[ri0].id] = RESONANCES[ri0];
  }

  function createEmptyResonances() {
    var m = {};
    for (var i = 0; i < RESONANCES.length; i++) {
      m[RESONANCES[i].id] = false;
    }
    return m;
  }

  function createEmptyResonanceFx() {
    return {
      overdriveStacks: 0,
      overdrivePeak: 0,
      overdriveTimer: 0,
      phantomShotCount: 0,
      phantomShots: 0,
      chainExecutions: 0,
      stompHealed: 0,
      stompHealBudget: 4.0,
      stompHealLog: [],
      magnetShockProcs: 0,
      magnetShockCd: 0,
      tailwindRate: 1.0,
      sapperHasteProcs: 0,
      bloodfuryHeals: 0,
      bloodfuryDmgMul: 1.0,
      tempoMarks: 0,
      tempoTimer: 0,
      tempoInterval: 3.2
    };
  }

  var WEAPON_SPRITE_KEY = {
    w_bee: 'wpn_bee',
    w_duet: 'wpn_duet',
    w_popcorn: 'wpn_popcorn',
    w_cloudline: 'wpn_cloudline',
    w_jumpvolt: 'wpn_jumpvolt',
    w_bbq: 'wpn_bbq',
    w_scatter: 'wpn_scatter',
    w_rollcall: 'wpn_rollcall',
    w_oneline: 'wpn_oneline',
    w_halfmoon: null,
    w_satellite: 'wpn_orbit_blade',
    w_reaper: 'wpn_reaper',
    w_nailturret: 'dep_turret',
    w_moneytree: 'dep_tree_3',
    w_tesla: 'dep_tesla',
    w_mines: 'dep_mine',
    w_mortar: 'dep_mortar',
    w_spring: 'dep_spring',
    w_vacuum: 'dep_vacuum',
    w_bombtower: 'dep_bombtower',
    w_barracks: 'dep_barracks',
    w_wall: 'dep_wall',
    w_sidekick: 'wpn_sidekick'
  };

  // 23 Buffs / 8 Families / 2 Tiers (intuitive | complex)
  var BUFFS = [
    // Attack (#FF5A3C)
    {
      id: 'power_core', name: '威力核心', family: 'attack', tier: 'intuitive', max: 8, glyph: '✦',
      firepower: true,
      desc: '直接拔高单发伤害，配合多弹道与溅射放大清屏效率',
      deltaText: function (s, st) {
        var cur = Math.round(st.damage);
        var nxt = Math.round(st.damage * 1.25);
        return '单发伤害 ' + cur + ' → ' + nxt + ' (+25%)';
      }
    },
    {
      id: 'big_bullet', name: '膨胀弹头', family: 'attack', tier: 'intuitive', max: 5, glyph: '●',
      desc: '能量弹体积肉眼暴涨并提伤，大幅提高命中覆盖面',
      deltaText: function (s, st) {
        return '弹体半径 ' + st.projSize.toFixed(1) + ' → ' + (st.projSize * 1.4).toFixed(1) + ' · 伤害 +15%';
      }
    },
    {
      id: 'blast_core', name: '爆裂核心', family: 'attack', tier: 'complex', max: 3, glyph: '✸',
      desc: '击杀触发范围爆裂溅射，怪越密越能连锁撕开包围网',
      deltaText: function (s) {
        var r0 = s === 0 ? 0 : 48 + (s - 1) * 12;
        var r1 = 48 + s * 12;
        var p0 = s === 0 ? 0 : 50 + (s - 1) * 25;
        var p1 = 50 + s * 25;
        return '溅射半径 ' + r0 + ' → ' + r1 + ' (' + p0 + '% → ' + p1 + '%伤)';
      }
    },
    {
      id: 'crit_lens', name: '弱点透镜', family: 'attack', tier: 'complex', max: 4, glyph: '◎',
      desc: '大幅拉高暴击率并强化暴击倍率，高频爆发橙字秒杀硬怪',
      deltaText: function (s, st) {
        var c0 = Math.round(st.critChance * 100);
        var c1 = Math.min(95, c0 + 20);
        var m0 = st.critMul.toFixed(1);
        var m1 = (s === 0 ? 2.5 : st.critMul + 0.25).toFixed(2);
        return '暴击率 ' + c0 + '% → ' + c1 + '% · 倍率 ×' + m0 + ' → ×' + m1;
      }
    },
    // FireRate (#FFD23C)
    {
      id: 'rapid_mod', name: '急速模块', family: 'firerate', tier: 'intuitive', max: 8, glyph: '⚡',
      firepower: true,
      desc: '明显加快发射频率，让火力与击退压制连成一条线',
      deltaText: function (s, st) {
        return '射速 ' + st.fireRate.toFixed(2) + '/s → ' + (st.fireRate * 1.25).toFixed(2) + '/s (+25%)';
      }
    },
    {
      id: 'gale_burst', name: '疾风连射', family: 'firerate', tier: 'intuitive', max: 5, glyph: '»',
      desc: '同时兼顾火力与拉扯走位，风筝流的核心节奏件',
      deltaText: function (s, st) {
        return '射速 ' + st.fireRate.toFixed(2) + ' → ' + (st.fireRate * 1.18).toFixed(2) + ' · 移速 +8%';
      }
    },
    {
      id: 'overclock', name: '过载核心', family: 'firerate', tier: 'complex', max: 4, glyph: '⚙',
      desc: '以少量单发伤害换取暴走射速，配合穿透与暴击收益爆炸',
      deltaText: function (s, st) {
        return '射速 ' + st.fireRate.toFixed(2) + ' → ' + (st.fireRate * 1.45).toFixed(2) + ' · 伤害 -10%';
      }
    },
    {
      id: 'dash_surge', name: '破风余势', family: 'firerate', tier: 'complex', max: 3, glyph: '✶',
      desc: '主动冲刺结束后 1.5s 内攻速暴涨（每层 +15%），穿阵瞬间倾泻火力',
      deltaText: function (s) {
        var p0 = s * 15;
        var p1 = (s + 1) * 15;
        return '冲刺后 1.5s 攻速 +' + p0 + '% → +' + p1 + '%';
      }
    },
    // Projectile (#3CC8FF)
    {
      id: 'splitter', name: '分流器', family: 'projectile', tier: 'intuitive', max: 4, glyph: '❖',
      firepower: true,
      desc: '齐射弹道直接 +1，前期最直观的扇形弹幕质变核心',
      deltaText: function (s, st) {
        return '弹道数 ' + st.projectiles + ' → ' + (st.projectiles + 1);
      }
    },
    {
      id: 'pierce_tip', name: '穿透尖端', family: 'projectile', tier: 'complex', max: 3, glyph: '⇶',
      desc: '能量弹可贯通多个虚空块，面对高密度怪潮输出成倍放大',
      deltaText: function (s, st) {
        return '穿透数 ' + st.pierce + ' → ' + (st.pierce + 1);
      }
    },
    {
      id: 'accel_coil', name: '加速线圈', family: 'projectile', tier: 'intuitive', max: 4, glyph: '⇢',
      desc: '大幅提升弹道飞行速度，精准拦截高速疾行犬与远距喷吐者',
      deltaText: function (s, st) {
        return '弹速 ' + Math.round(st.projSpeed) + ' → ' + Math.round(st.projSpeed * 1.25) + ' (+25%)';
      }
    },
    // Giant / Melee (#8BD450)
    {
      id: 'giant', name: '巨人', family: 'giant', tier: 'intuitive', max: 5, glyph: '◈',
      desc: '近战冲撞核心：体型扩大+高额接触撞伤与击退，3阶起带踩地波纹',
      deltaText: function (s, st) {
        var c0 = st.contactDmg;
        var c1 = (s + 1) * 18;
        return '巨人 ' + s + '阶 → ' + (s + 1) + '阶 · 撞伤 ' + c0 + ' → ' + c1;
      }
    },
    {
      id: 'arc_slash', name: '半月斩', family: 'giant', tier: 'complex', max: 3, glyph: '☽',
      weaponId: 'w_halfmoon',
      desc: '双段半月横扫，回程金弧 ×1.6 爆发',
      deltaText: function (s, st) {
        var d1 = Math.round(st.damage * 1.10 * (1 + s * 0.30));
        return '半月斩 ' + s + ' → ' + (s + 1) + '层 · 回程 ×1.6 (约 ' + Math.round(d1 * 1.6) + '伤)';
      }
    },
    // Speed (#2EE6C8)
    {
      id: 'light_frame', name: '轻盈底盘', family: 'speed', tier: 'intuitive', max: 5, glyph: '➤',
      desc: '显著提升机动性，轻松躲开冲锋角兽与洋红弹幕',
      deltaText: function (s, st) {
        return '移速 ' + Math.round(st.moveSpeed) + ' → ' + Math.round(st.moveSpeed * 1.12) + ' (+12%)';
      }
    },
    {
      id: 'mag_sprint', name: '磁力疾行', family: 'speed', tier: 'intuitive', max: 5, glyph: '↝',
      desc: '边跑边大范围吸晶片，加快全期升级节奏',
      deltaText: function (s, st) {
        return '移速 ' + Math.round(st.moveSpeed) + ' → ' + Math.round(st.moveSpeed * 1.08) + ' · 拾取 +25%';
      }
    },
    {
      id: 'dash_gale', name: '回旋气流', family: 'speed', tier: 'intuitive', max: 2, glyph: '↺',
      desc: '主动冲刺冷却每层 −25%（乘算），高频穿插撕开合围',
      deltaText: function (s) {
        var c0 = DASH_CONFIG.baseCooldown * Math.pow(DASH_CONFIG.galeMulPerStack, s);
        var c1 = DASH_CONFIG.baseCooldown * Math.pow(DASH_CONFIG.galeMulPerStack, s + 1);
        return '冲刺冷却 ' + c0.toFixed(2) + 's → ' + c1.toFixed(2) + 's (−25%)';
      }
    },
    // Vital / Pickup (#FF7AB0)
    {
      id: 'magnet_field', name: '磁吸场', family: 'vital', tier: 'intuitive', max: 4, glyph: '🧲',
      desc: '拾取吸附范围暴增，无需贴脸冒险就能滚起经验雪球',
      deltaText: function (s, st) {
        return '拾取半径 ' + Math.round(st.pickupRadius) + ' → ' + Math.round(st.pickupRadius * 1.5) + ' (+50%)';
      }
    },
    {
      id: 'armor_plate', name: '装甲板', family: 'vital', tier: 'intuitive', max: 5, glyph: '♥',
      desc: '直接拔高生命上限并立即回血，近战拼血与后期容错支柱',
      deltaText: function (s, st, g) {
        return '生命上限 ' + Math.round(g.player.maxHp) + ' → ' + Math.round(g.player.maxHp + 25) + ' (并回复25)';
      }
    },
    {
      id: 'regen_armor', name: '再生装甲', family: 'vital', tier: 'complex', max: 4, glyph: '✚',
      desc: '持续生命回复对抗后期高压消耗，近战巨人站撸必备',
      deltaText: function (s, st) {
        return '回血 ' + st.regen.toFixed(1) + '/s → ' + (st.regen + 0.8).toFixed(1) + '/s · 上限 +15';
      }
    },
    // Control / Special (#B98CFF)
    {
      id: 'shockwave', name: '冲击波发生器', family: 'control', tier: 'intuitive', max: 4, glyph: '◉',
      desc: '大幅强化全手段击退，被四面合围时硬生生撕开生路',
      deltaText: function (s, st) {
        return '击退力 ' + Math.round(st.knockback) + ' → ' + Math.round(st.knockback * 1.8) + ' (+80%)';
      }
    },
    {
      id: 'orbit_blade', name: '卫星小刀', family: 'control', tier: 'intuitive', max: 3, glyph: '✴',
      weaponId: 'w_satellite',
      desc: '绕身旋刃随移速外扩（40→85px），动静皆可割伤',
      deltaText: function (s, st) {
        return '小刀数 ' + st.orbit + ' → ' + (st.orbit + 1) + ' 把 · 伤害 +30%/层';
      }
    },
    // Build / Deploy (#E8A33D)
    {
      id: 'turret_deploy', name: '钉头炮台', family: 'build', tier: 'intuitive', max: 3, glyph: '▲',
      weaponId: 'w_nailturret',
      desc: '扎根成长：每存活 5s 伤害 +12%（上限 +60%）',
      deltaText: function (s) {
        return '炮台槽位 ' + s + ' → ' + (s + 1) + ' 座 · 伤害 +30%/层';
      }
    },
    {
      id: 'sapling_plant', name: '摇钱树', family: 'build', tier: 'complex', max: 3, glyph: '♣',
      weaponId: 'w_moneytree',
      desc: '成熟定期结 3 晶片果，怪会转火啃树需保护',
      deltaText: function (s) {
        return '摇钱树 ' + s + ' → ' + (s + 1) + ' 株 · 血量 +25%/层';
      }
    }
  ];

  var BUFF_BY_ID = {};
  var BUFF_BY_NAME = {};

  // 7 Rare Rule-Rewriting Buffs (ROUND5-ORDER §2.1: tier 'rare', family 'rare' excluded from 8 families, max 1, weight ×0.22 from 3rd draft)
  var RARE_BUFFS = [
    {
      id: 'rb_quad', name: '四叶草案', family: 'rare', tier: 'rare', max: 1, glyph: '✤',
      shortRule: '本局草案选项 3→4 张（多出 buff 槽）',
      desc: '本局草案选项 3→4 张（第 4 张服从布防与槽位规则，武器槽不变）',
      deltaText: function () { return '草案选项数 3 → 4 张（额外 buff 槽）'; }
    },
    {
      id: 'rb_greed', name: '贪婪磁场', family: 'rare', tier: 'rare', max: 1, glyph: '◎',
      shortRule: '全图自动吸宝石 · 代价移速 -10%',
      desc: '拾取半径变为全图（宝石自动飞向玩家）；代价：移速 −10%',
      deltaText: function (s, st) {
        return '拾取半径 ' + Math.round(st.pickupRadius) + ' → 全图(' + GREED_FULL_MAP_PICKUP_RADIUS + ') · 移速 -10%';
      }
    },
    {
      id: 'rb_chain', name: '连锁律令', family: 'rare', tier: 'rare', max: 1, glyph: '✹',
      shortRule: '击杀 25% 触发 20% 最大生命连锁爆',
      desc: '击杀 25% 概率引发连锁爆炸（半径 70，伤=目标最大生命 20%，深度 ≤3）',
      deltaText: function () { return '击杀 25% 连锁爆（r=70 · 20%最大生命 · 深度≤3）'; }
    },
    {
      id: 'rb_bank', name: '金库扩容', family: 'rare', tier: 'rare', max: 1, glyph: '◆',
      shortRule: '局内避障上限 30→60s · 可用 20→40s',
      desc: '局内避障银行上限 30→60s、单局可用上限 20→40s（局内生效）',
      deltaText: function () { return '避障上限 30s→60s · 单局可用 20s→40s'; }
    },
    {
      id: 'rb_second', name: '第二心脏', family: 'rare', tier: 'rare', max: 1, glyph: '♡',
      shortRule: '死亡原地复活 50% 血 + 2s 无敌（1次）',
      desc: '死亡时原地复活一次（50% HP + 2 秒无敌），每局一次，与广告复活独立',
      deltaText: function () { return '致命伤害原地复苏（50% HP + 2s 无敌 · 1次/局）'; }
    },
    {
      id: 'rb_mirror', name: '镜像草案', family: 'rare', tier: 'rare', max: 1, glyph: '⇄',
      shortRule: '每次草案额外赠随机未满层 buff +1',
      desc: '每次草案额外赠送：随机一张已持有未满层 buff +1 层（免费不占槽）',
      deltaText: function () { return '每次草案额外赠随机已持未满层 buff +1 层'; }
    },
    {
      id: 'rb_recycle', name: '回收协议', family: 'rare', tier: 'rare', max: 1, glyph: '↻',
      shortRule: '满层 buff 再被抽中自动折算 +15 宝石',
      desc: '满层 buff 再被抽中展示时自动折算 +15 宝石（草案照常进行）',
      deltaText: function () { return '满层 buff 抽中展示时自动折算 +15 宝石'; }
    }
  ];

  var REGULAR_BUFFS_COUNT = BUFFS.length;
  var RARE_BUFF_BY_ID = {};
  for (var rbi = 0; rbi < RARE_BUFFS.length; rbi++) {
    RARE_BUFF_BY_ID[RARE_BUFFS[rbi].id] = RARE_BUFFS[rbi];
    BUFFS.push(RARE_BUFFS[rbi]);
  }
  for (var bi = 0; bi < BUFFS.length; bi++) {
    BUFF_BY_ID[BUFFS[bi].id] = BUFFS[bi];
    BUFF_BY_NAME[BUFFS[bi].name] = BUFFS[bi];
  }

  function createEmptyRareFx() {
    return {
      chainBlasts: 0,
      chainMaxDepth: 0,
      secondHeartUsed: false,
      mirrorGrants: 0,
      lastMirrorBuffId: null,
      recycleProcs: 0,
      recycleGems: 0
    };
  }

  function getBuffDisplayMeta(def) {
    if (def && (def.tier === 'rare' || def.family === 'rare')) {
      return { id: 'rare', name: '稀有·规则', color: RARE_COLOR, glyph: def.glyph || '✤' };
    }
    return (def && FAMILIES[def.family]) ? FAMILIES[def.family] : FAMILIES.attack;
  }

  function isInRunBankExpanded() {
    return (typeof state !== 'undefined' && state &&
      (state.phase === 'playing' || state.phase === 'draft' || state.phase === 'revive') &&
      state.buffs && (state.buffs.rb_bank || 0) > 0);
  }

  function getInRunDodgeBankMax() {
    return isInRunBankExpanded() ? BANK_EXPAND_MAX : DODGE_BANK_MAX;
  }

  function getInRunDodgeRunCap() {
    return isInRunBankExpanded() ? BANK_EXPAND_RUN_CAP : DODGE_RUN_CAP;
  }

  function clampOutOfRunDodgeBank() {
    if (typeof profile !== 'undefined' && profile && typeof profile.dodgeBank === 'number' && profile.dodgeBank > DODGE_BANK_MAX) {
      profile.dodgeBank = DODGE_BANK_MAX;
    }
  }

  // Enemy definitions (§3, Round 2 tuned final values)
  var ENEMY_DEFS = {
    chaser:   { type: 'chaser',   name: '潮涌仔',   debut: 0,   minRun: 1, hp: 10, speed: 56,  dmg: 7,  radius: 12, xp: 1, kbRes: 1.0,  color: '#EAD8BC', stroke: '#3A2C1D' },
    dog:      { type: 'dog',      name: '疾行犬',   debut: 20,  minRun: 1, hp: 7,  speed: 140, dmg: 7,  radius: 10, xp: 1, kbRes: 1.0,  color: '#FFE042', stroke: '#4A3600' },
    charger:  { type: 'charger',  name: '冲锋角兽', debut: 42,  minRun: 1, hp: 34, speed: 78,  dmg: 9,  dashDmg: 13, radius: 16, xp: 2, kbRes: 0.5, color: '#FF8C24', stroke: '#4A1D00' },
    spitter:  { type: 'spitter',  name: '喷吐者',   debut: 65,  minRun: 1, hp: 26, speed: 84,  dmg: 7,  radius: 13, xp: 2, kbRes: 0.9,  color: '#B85CFF', stroke: '#2D0D4A' },
    splitter: { type: 'splitter', name: '分裂史莱姆', debut: 88, minRun: 1, hp: 30, speed: 48, dmg: 9,  radius: 17, xp: 1, kbRes: 0.85, color: '#47E87A', stroke: '#0D4722' },
    priest:   { type: 'priest',   name: '祭司怪',   debut: 110, minRun: 3, hp: 38, speed: 60,  dmg: 6,  radius: 14, xp: 3, kbRes: 0.85, color: '#FF3B5C', stroke: '#470614' },
    bomber:   { type: 'bomber',   name: '自爆滚球', debut: 132, minRun: 3, hp: 14, speed: 118, dmg: 9,  radius: 12, xp: 1, kbRes: 1.0,  color: '#FF5436', stroke: '#3B0F08' },
    elite:    { type: 'elite',    name: '精英首领', debut: 150, minRun: 3, hp: 153, speed: 84, dmg: 13, radius: 24, xp: 5, kbRes: 0.3,  color: '#FFD23C', stroke: '#FFF6D0' },
    boss:     { type: 'boss',     name: '虚空巨像', debut: 160, minRun: 1, hp: 1150, speed: 40, dmg: 22, radius: 52, xp: 20, kbRes: 0.05, color: '#FF3D68', stroke: '#FFE26A' },
    // ROUND 5.5: six behavior-distinct additions (see REPORT-ROUND5 §5.5 signature table)
    shieldbearer: { type: 'shieldbearer', name: '壳甲卫',   debut: 60,  minRun: 1, hp: 46, speed: 46,  dmg: 9,  radius: 15, xp: 2, kbRes: 0.6,  color: '#8FB4D9', stroke: '#16283D' }, // ROUND 5.6: debut 55 -> 60, act-2 batch head (three-act structure)
    orbiter:      { type: 'orbiter',      name: '环轨蜂',   debut: 78,  minRun: 1, hp: 12, speed: 118, dmg: 6,  radius: 10, xp: 1, kbRes: 1.0,  color: '#D9D9DE', stroke: '#3A3A44' },
    blinker:      { type: 'blinker',      name: '闪烁猎手', debut: 100, minRun: 2, hp: 24, speed: 96,  dmg: 10, radius: 12, xp: 2, kbRes: 0.9,  color: '#B9B0FF', stroke: '#241D5C' },
    broodmother:  { type: 'broodmother',  name: '滋生母体', debut: 120, minRun: 2, hp: 55, speed: 34,  dmg: 6,  radius: 18, xp: 3, kbRes: 0.7,  color: '#A9C46B', stroke: '#2E4210' }, // ROUND 5.6: debut 118 -> 120, act-3 batch head
    burrower:     { type: 'burrower',     name: '潜地兽',   debut: 140, minRun: 3, hp: 28, speed: 84,  dmg: 11, radius: 13, xp: 2, kbRes: 0.85, color: '#C08A4E', stroke: '#38200C' },
    anchor:       { type: 'anchor',       name: '重力锚',   debut: 150, minRun: 3, hp: 95, speed: 27,  dmg: 12, radius: 20, xp: 4, kbRes: 0.25, color: '#8E8875', stroke: '#23201A' },
    // ROUND 5.12a: three attack-pattern additions (freshness package F1, plan
    // section 11.95 + the pattern-monster swap ruling). Stats sit inside the
    // bands of their debut-window peers — no new power tier is created.
    kiter:        { type: 'kiter',        name: '风筝射手', debut: 78,  minRun: 1, hp: 22, speed: 105, dmg: 7,  radius: 13, xp: 2, kbRes: 0.9,  color: '#3FD9C0', stroke: '#0B3D36' },
    runner:       { type: 'runner',       name: '衔宝兽',   debut: 100, minRun: 2, hp: 18, speed: 200, dmg: 6,  radius: 13, xp: 2, kbRes: 1.0,  color: '#FFC93C', stroke: '#5C3A05' },
    miner:        { type: 'miner',        name: '布雷魔偶', debut: 132, minRun: 3, hp: 40, speed: 52,  dmg: 10, radius: 15, xp: 3, kbRes: 0.7,  color: '#5B6B7F', stroke: '#141A24' }
  };

  var DEBUT_ORDER = ['dog', 'charger', 'shieldbearer', 'spitter', 'kiter', 'orbiter', 'splitter', 'blinker', 'runner', 'priest', 'broodmother', 'bomber', 'miner', 'burrower', 'anchor', 'elite', 'boss'];

  // Density bands (§4, Round 2 tuned cadence within §4 bands)
  var DENSITY_BANDS = [
    // ROUND 5.6 (enemy-only knob): the 5.3 juice audit found the opening
    // 0-15s the sparsest stretch of the run (~1/9 of peak kill rate), so the
    // first band gets a small density lift (min 8 -> 10, packInt 1.45 -> 1.30).
    { tEnd: 20,  min: 10,  max: 12,  packInt: 1.30 },
    { tEnd: 40,  min: 14,  max: 18,  packInt: 0.95 },
    { tEnd: 100, min: 28,  max: 52,  packInt: 1.02 },
    { tEnd: 155, min: 60,  max: 95,  packInt: 0.90 },
    { tEnd: 999, min: 110, max: 140, packInt: 0.65 }
  ];

  // =========================================================================
  // 2. SEEDED RNG (mulberry32, §11.3)
  // =========================================================================
  function createMulberry32(seed) {
    var a = (seed >>> 0) || 0x12345678;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var initialSeedExplicit = false; // ROUND 5.8: true only when ?seed= was given
  function parseInitialSeed() {
    try {
      var params = new URLSearchParams(window.location.search);
      var s = params.get('seed');
      if (s !== null && s !== '') {
        var n = parseInt(s, 10);
        if (!isNaN(n)) { initialSeedExplicit = true; return n >>> 0; }
      }
    } catch (e) {}
    return 20261128;
  }

  // =========================================================================
  // 3. AUDIO ENGINE — ZzFX + ZzFXM (MIT, §7.4 & §11.1)
  // =========================================================================
  // 140 BPM, A minor pentatonic (A C D E G), Am-F-C-G, 16-bar seamless loop (27.4286s).
  // 5 synchronized ZzFXM stems: L0 (skeleton), L1 (rhythm), L2 (drive + LP filter),
  // L3 (high square arp), Boss (double-kick + 4-bar riser).
  var AudioEngine = (function () {
    var BPM = 140;
    var BAR_SEC = (4 * 60) / BPM; // 1.7142857s exact
    var LOOP_BARS = 16;
    var LOOP_SEC = BAR_SEC * LOOP_BARS; // 27.4285714s exact
    var MAX_VOICES = 24;
    var MAX_L2_CONCURRENT = 6;
    var L3_MIN_INTERVAL_MS = 40;

    // ZzFX parameter arrays for SFX (zero hand-coded raw oscillators!)
    // [vol, rand, freq, atk, sus, rel, shape, curve, slide, dSlide, jump, jTime, rep, noise, mod, crush, delay, susVol, decay, trem, filter]
    var SFX_PARAMS = {
      // L1 Priority (always audible, ducks L2/L3 & BGM)
      levelUp:       [0.85, 0, 523, 0.01, 0.08, 0.28, 1, 1.2, 0, 0, 196, 0.07, 0.08, 0, 0, 0, 0.04, 0.8, 0.04],
      eliteWarn:     [0.90, 0, 660, 0.01, 0.10, 0.24, 2, 1.5, 0, 0, 220, 0.09, 0.14, 0, 0, 0, 0.05, 0.85, 0.05],
      bossWarn:      [0.95, 0, 110, 0.03, 0.30, 0.45, 2, 1.8, -1.5, 0, 0, 0, 0, 0.25, 0, 0.1, 0.08, 0.85, 0.08, 0, -450],
      loomPluck:     [0.72, 0, 392, 0.002, 0.045, 0.15, 1, 1.6, -1.4, 0, 196, 0.024, 0, 0.02, 0, 0, 0.022, 0.68],
      owlWhistle:    [0.54, 0, 610, 0.012, 0.038, 0.115, 0, 1.7, -1.6, -0.4, 0, 0, 0, 0.04, 13, 0, 0.008, 0.8],
      lizardScrape:  [0.56, 0, 265, 0.008, 0.035, 0.11, 3, 1.6, 2.4, 0, 0, 0, 0, 0.42, 0, 0.08, 0.012, 0.72, 0.02, 0, 900],
      antelopeSnap:  [0.64, 0, 320, 0.002, 0.024, 0.095, 3, 2.2, -3.5, 0, 140, 0.018, 0, 0.55, 0, 0, 0.01, 0.65, 0.015, 0, 1100],
      furnaceLatch:  [0.60, 0, 190, 0.002, 0.028, 0.09, 3, 1.8, -1.1, 0, 285, 0.015, 0, 0.08],
      furnaceAsh:    [0.46, 0, 90, 0.018, 0.045, 0.17, 3, 1.2, -0.6, 0, 0, 0, 0, 0.78],
      furnaceLeak:   [0.38, 0, 465, 0.002, 0.03, 0.10, 1, 1.7, 0, 0, 115, 0.025, 0, 0.05],
      chest:         [0.88, 0, 587, 0.01, 0.08, 0.30, 0, 1.0, 0, 0, 293, 0.06, 0.09, 0, 0, 0, 0.06, 0.85, 0.04],
      codexUnlock:   [0.72, 0, 740, 0.01, 0.06, 0.20, 0, 1.0, 0, 0, 220, 0.05, 0, 0, 0, 0, 0.04, 0.80, 0.03],
      dash:          [0.65, 0, 520, 0.005, 0.04, 0.14, 0, 0.7, 14.0, 0, 0, 0, 0, 0.22, 0, 0, 0.01, 0.70, 0.02],

      // 8 Family Buff Pick Signatures (distinct frequency bands!)
      buff_attack:     [0.85, 0, 240, 0.01, 0.09, 0.22, 2, 1.4, 3.5, 0, 120, 0.06, 0, 0.1, 0, 0, 0.03, 0.85, 0.04],
      buff_firerate:   [0.80, 0, 540, 0.01, 0.05, 0.18, 5, 0.5, 6.0, 0, 180, 0.04, 0.05, 0, 0, 0, 0.02, 0.8, 0.03],
      buff_projectile: [0.80, 0, 880, 0.01, 0.06, 0.22, 0, 1.0, 2.0, 0, 320, 0.05, 0.06, 0, 0, 0, 0.04, 0.85, 0.03],
      buff_giant:      [0.95, 0, 88,  0.02, 0.16, 0.30, 1, 1.8, -2.5, 0, 0, 0, 0, 0.15, 0, 0.08, 0.02, 0.9, 0.06, 0, -320],
      buff_speed:      [0.78, 0, 620, 0.01, 0.07, 0.18, 0, 0.8, 12.0, 0, 0, 0, 0, 0.18, 0, 0, 0.02, 0.75, 0.03],
      buff_vital:      [0.82, 0, 440, 0.02, 0.10, 0.28, 0, 1.1, 0, 0, 220, 0.08, 0, 0, 0, 0, 0.05, 0.85, 0.04],
      buff_control:    [0.82, 0, 340, 0.01, 0.12, 0.24, 1, 1.2, -3.0, 4, 170, 0.07, 0, 0, 18, 0, 0.04, 0.8, 0.05],
      buff_build:      [0.86, 0, 190, 0.01, 0.06, 0.18, 3, 1.4, -4.0, 0, 260, 0.06, 0, 0.2, 0, 0.1, 0.02, 0.85, 0.04],

      // 8 Family Awakening L1 Signature Fanfares (ROUND4 §4.1)
      awaken_attack:     [0.92, 0, 260, 0.01, 0.12, 0.34, 2, 1.5, 4.5, 0, 180, 0.07, 0.09, 0.12, 0, 0, 0.05, 0.9, 0.05],
      awaken_firerate:   [0.88, 0, 580, 0.01, 0.09, 0.30, 5, 0.5, 8.0, 0, 240, 0.05, 0.07, 0, 0, 0, 0.04, 0.88, 0.04],
      awaken_projectile: [0.88, 0, 920, 0.01, 0.10, 0.32, 0, 1.0, 3.0, 0, 380, 0.06, 0.08, 0, 0, 0, 0.05, 0.9, 0.04],
      awaken_giant:      [0.96, 0, 96,  0.02, 0.22, 0.42, 1, 1.8, -2.0, 0, 96,  0.10, 0.12, 0.18, 0, 0.08, 0.04, 0.92, 0.07, 0, -340],
      awaken_speed:      [0.86, 0, 680, 0.01, 0.10, 0.30, 0, 0.9, 14.0, 0, 260, 0.06, 0.08, 0.15, 0, 0, 0.04, 0.85, 0.04],
      awaken_vital:      [0.88, 0, 480, 0.02, 0.14, 0.38, 0, 1.1, 0, 0, 240, 0.08, 0.10, 0, 0, 0, 0.06, 0.9, 0.05],
      awaken_control:    [0.90, 0, 380, 0.01, 0.16, 0.36, 1, 1.2, -2.0, 5, 220, 0.08, 0.10, 0, 22, 0, 0.06, 0.88, 0.06],
      awaken_build:      [0.92, 0, 210, 0.01, 0.11, 0.30, 3, 1.4, -3.0, 0, 310, 0.07, 0.09, 0.2, 0, 0.08, 0.04, 0.9, 0.05],

      // 9 Dual-Family Resonance L1 Fanfares (ROUND5 §1.1)
      res_overdrive:     [0.94, 0, 310, 0.01, 0.14, 0.38, 2, 1.5, 6.0, 0, 260, 0.06, 0.09, 0.12, 0, 0, 0.05, 0.92, 0.05],
      res_phantom:       [0.90, 0, 760, 0.01, 0.11, 0.36, 0, 1.0, 4.5, 0, 360, 0.05, 0.08, 0, 0, 0, 0.05, 0.90, 0.04],
      res_execution:     [0.94, 0, 320, 0.01, 0.15, 0.38, 1, 1.4, 3.0, 4, 240, 0.07, 0.09, 0.10, 14, 0, 0.05, 0.90, 0.05],
      res_mountain:      [0.96, 0, 128, 0.02, 0.20, 0.44, 0, 1.6, -1.5, 0, 192, 0.09, 0.12, 0.14, 0, 0.06, 0.05, 0.92, 0.06, 0, -320],
      res_magnetstorm:   [0.92, 0, 420, 0.01, 0.14, 0.36, 3, 1.3, 2.5, 4, 280, 0.07, 0.09, 0.18, 24, 0.06, 0.05, 0.90, 0.05],
      res_tailwind:      [0.88, 0, 820, 0.01, 0.11, 0.34, 0, 0.9, 12.0, 0, 320, 0.06, 0.08, 0.10, 0, 0, 0.05, 0.88, 0.04],
      res_sapper:        [0.92, 0, 290, 0.01, 0.12, 0.34, 3, 1.2, 8.0, 0, 290, 0.06, 0.08, 0.16, 0, 0.06, 0.04, 0.90, 0.05],
      res_bloodfury:     [0.94, 0, 240, 0.01, 0.16, 0.40, 2, 1.5, 2.5, 0, 240, 0.08, 0.10, 0.12, 0, 0, 0.06, 0.92, 0.05],
      res_tempo:         [0.92, 0, 490, 0.01, 0.14, 0.36, 5, 0.8, 5.0, 4, 245, 0.06, 0.08, 0, 18, 0, 0.05, 0.90, 0.05],

      // Rare Rule-Rewriting Buff L1 Fanfares (ROUND5 §2.1)
      buff_rare:         [0.94, 0, 587, 0.01, 0.14, 0.40, 0, 1.1, 3.0, 0, 293, 0.07, 0.09, 0, 0, 0, 0.06, 0.92, 0.05],
      rare_second_proc:  [0.96, 0, 440, 0.01, 0.16, 0.44, 0, 1.2, 4.0, 0, 220, 0.08, 0.10, 0, 0, 0, 0.06, 0.92, 0.05],

      // L2 Priority (kills with combo pitch ladder, explosions, stomp, slash)
      kill:          [0.58, 0, 330, 0.004, 0.025, 0.10, 1, 1.2, 5.5, 0, 90, 0.02, 0, 0.12, 0, 0, 0, 0.75, 0.02],
      explosion:     [0.92, 0, 95,  0.01, 0.14, 0.34, 4, 1.8, -2.0, 0, 0, 0, 0, 0.75, 0, 0.15, 0, 0.85, 0.08, 0, -520],
      giantStomp:    [0.72, 0, 74,  0.01, 0.07, 0.18, 0, 1.6, -3.5, 0, 0, 0, 0, 0.22, 0, 0, 0, 0.8, 0.04, 0, -280],
      slash:         [0.56, 0, 420, 0.005, 0.04, 0.12, 2, 0.9, -11.0, 0, 0, 0, 0, 0.32, 0, 0, 0, 0.75, 0.03],
      reaperExecute: [0.68, 0, 880, 0.002, 0.035, 0.16, 2, 1.1, -18.0, 0, 260, 0.02, 0, 0.16, 0, 0, 0.02, 0.85, 0.03],
      teslaStrike:   [0.64, 0, 1280, 0.002, 0.03, 0.14, 4, 1.5, -16.0, 0, -240, 0.018, 0, 0.52, 42, 0.10, 0, 0.80, 0.03],

      // L3 Priority (restrained: min interval 40ms + ±10% pitch rand)
      playerShoot:   [0.34, 0, 560, 0.003, 0.018, 0.06, 1, 1.0, -7.5, 0, 0, 0, 0, 0.04, 0, 0, 0, 0.7, 0.015],
      beeShoot:      [0.30, 0, 680, 0.002, 0.014, 0.045, 2, 0.9, -5.0, 0, 0, 0, 0, 0.08, 0, 0, 0, 0.72, 0.012],
      duetShoot:     [0.30, 0, 610, 0.002, 0.015, 0.048, 1, 0.9, -6.5, 0, 0, 0, 0, 0.06, 0, 0, 0, 0.72, 0.012],
      popcornShoot:  [0.38, 0, 220, 0.003, 0.022, 0.075, 4, 1.3, -4.5, 0, 0, 0, 0, 0.42, 0, 0.06, 0, 0.76, 0.02],
      cloudlineShoot:[0.36, 0, 1120, 0.001, 0.016, 0.085, 2, 0.7, -14.0, 0, 0, 0, 0, 0.14, 0, 0, 0, 0.78, 0.015],
      voltShoot:     [0.34, 0, 840, 0.002, 0.025, 0.072, 2, 1.4, -3.0, 0, 180, 0.015, 0, 0.28, 35, 0.08, 0, 0.75, 0.015],
      bbqShoot:      [0.34, 0, 290, 0.006, 0.030, 0.095, 4, 1.1, 3.2, 0, 0, 0, 0, 0.55, 0, 0, 0, 0.72, 0.025],
      scatterShoot:  [0.36, 0, 185, 0.004, 0.028, 0.085, 0, 1.5, -5.5, 0, 0, 0, 0, 0.25, 0, 0.05, 0, 0.80, 0.02],
      rollcallShoot: [0.34, 0, 740, 0.001, 0.012, 0.055, 5, 0.6, -9.0, 0, 140, 0.012, 0, 0.08, 0, 0, 0, 0.74, 0.012],
      onelineBeam:   [0.22, 0, 520, 0.005, 0.040, 0.065, 0, 0.8, 1.5, 0, 0, 0, 0, 0.04, 18, 0, 0, 0.70, 0.018],
      reaperThrow:   [0.38, 0, 340, 0.004, 0.035, 0.11, 1, 1.2, -6.5, 2.5, 0, 0, 0, 0.24, 14, 0, 0, 0.76, 0.022],
      sidekickShoot: [0.32, 0, 980, 0.002, 0.014, 0.052, 0, 0.8, 7.5, 0, 220, 0.014, 0, 0.03, 0, 0, 0, 0.74, 0.012],
      minePlant:     [0.28, 0, 460, 0.002, 0.012, 0.040, 5, 0.5, 4.0, 0, 140, 0.015, 0, 0.06, 0, 0, 0, 0.70, 0.012],
      mineExplode:   [0.44, 0, 145, 0.003, 0.045, 0.14, 4, 1.6, -4.5, 0, 0, 0, 0, 0.62, 0, 0.08, 0, 0.82, 0.035, 0, -420],
      mortarFire:    [0.42, 0, 130, 0.005, 0.055, 0.12, 2, 1.5, -3.2, 0, 60, 0.025, 0, 0.28, 0, 0.04, 0, 0.80, 0.03, 0, -360],
      springBoing:   [0.38, 0, 240, 0.003, 0.035, 0.12, 0, 0.9, 16.0, -3.0, 110, 0.02, 0, 0.04, 16, 0, 0, 0.78, 0.02],
      vacuumPull:    [0.32, 0, 195, 0.012, 0.095, 0.15, 1, 1.1, 2.8, 0, 0, 0, 0, 0.34, 24, 0, 0, 0.74, 0.03],
      bombtowerShoot:[0.34, 0, 260, 0.003, 0.020, 0.072, 3, 1.3, -6.0, 0, 0, 0, 0, 0.22, 0, 0.05, 0, 0.76, 0.02],
      barracksSpawn: [0.34, 0, 410, 0.003, 0.022, 0.078, 5, 0.6, 5.5, 0, 180, 0.022, 0, 0.12, 0, 0.04, 0, 0.76, 0.018],
      wallDeploy:    [0.40, 0, 115, 0.004, 0.040, 0.11, 3, 1.6, -5.0, 0, 0, 0, 0, 0.32, 0, 0.08, 0, 0.82, 0.028, 0, -340],
      wallHit:       [0.28, 0, 210, 0.002, 0.016, 0.055, 3, 1.3, -4.0, 0, 0, 0, 0, 0.25, 0, 0.06, 0, 0.70, 0.015],
      turretShoot:   [0.32, 0, 310, 0.003, 0.015, 0.055, 5, 0.4, -4.0, 0, 0, 0, 0, 0.10, 0, 0.05, 0, 0.7, 0.015],
      hit:           [0.26, 0, 920, 0.002, 0.01,  0.04, 0, 1.0, -9.0, 0, 0, 0, 0, 0.15, 0, 0, 0, 0.6, 0.01],
      pickup:        [0.34, 0, 1180, 0.002, 0.018, 0.065, 0, 1.0, 4.0, 0, 260, 0.02, 0, 0, 0, 0, 0, 0.75, 0.01],
      enemyShoot:    [0.40, 0, 280, 0.006, 0.04,  0.11, 2, 1.5, -5.5, 0, -60, 0.03, 0, 0.05, 22, 0, 0, 0.75, 0.02],
      telegraphCharger: [0.46, 0, 195, 0.01, 0.09, 0.12, 2, 1.3, 4.5, 0, 0, 0, 0, 0.18, 0, 0, 0, 0.8, 0.03],
      telegraphBomber:  [0.44, 0, 860, 0.004, 0.025, 0.05, 5, 0.5, 3.0, 0, 0, 0, 0.05, 0, 0, 0, 0, 0.8, 0.01],
      playerHurt:    [0.58, 0, 150, 0.005, 0.05,  0.14, 3, 1.5, -6.0, 0, 0, 0, 0, 0.35, 0, 0.1, 0, 0.8, 0.03]
    };

    // ZzFXM Song Instruments (A minor pentatonic at 140 BPM; note 12 = base freq)
    var BGM_INSTRUMENTS = [
      // 0: Sub-pulse root bass (A1 = 55 Hz at note 12)
      [0.72, 0, 55,  0.004, 0.08, 0.11, 1, 1.3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.82, 0.03, 0, -420],
      // 1: Sparse urgent pentatonic pluck (A3 = 220 Hz at note 12)
      [0.42, 0, 220, 0.003, 0.04, 0.14, 0, 1.1, 0, 0, 0, 0, 0, 0, 0, 0, 0.03, 0.65, 0.04],
      // 2: Punchy 4-on-floor Kick (note 12 = 135 Hz sweep down)
      [0.92, 0, 135, 0.002, 0.02, 0.12, 0, 1.6, -15, 0, 0, 0, 0, 0.04, 0, 0, 0, 0.85, 0.02, 0, -320],
      // 3: Crisp off-beat Hi-Hat
      [0.30, 0, 1800, 0.002, 0.008, 0.042, 4, 1.0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0, 0.6, 0.01, 0, 3200],
      // 4: Driving 16th-note Saw Bassline (A1 = 55 Hz at note 12)
      [0.54, 0, 55,  0.003, 0.04, 0.07, 2, 1.2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.78, 0.02, 0, -900],
      // 5: Snappy Snare
      [0.58, 0, 210, 0.002, 0.02, 0.11, 4, 1.2, -5, 0, 0, 0, 0, 0.85, 0, 0, 0, 0.72, 0.03, 0, 900],
      // 6: High-octave urgent Square Arp (A4 = 440 Hz at note 12)
      [0.32, 0, 440, 0.003, 0.035, 0.085, 5, 0.35, 0, 0, 0, 0, 0, 0, 0, 0, 0.02, 0.70, 0.02],
      // 7: Boss 4-bar tension riser (sustained rising noise/saw sweep)
      [0.45, 0, 180, 0.25, 0.65, 0.45, 2, 1.4, 2.2, 0.2, 0, 0, 0, 0.35, 0, 0, 0, 0.85, 0.05]
    ];

    // Chord roots in semitones relative to A1=12: Am=12(A1), F=8(F1), C=15(C2), G=10(G1)
    // A minor pentatonic notes relative to A3=12: A3=12, C4=15, D4=17, E4=19, G4=22, A4=24, C5=27, D5=29, E5=31
    function buildLayerPatterns() {
      var roots = [12, 8, 15, 10]; // Am, F, C, G
      var l0Pats = [], l1Pats = [], l2Pats = [], l3Pats = [], bossPats = [];
      var seq = [];

      // 4 melodic motif variations across 16 bars (bars 0-3, 4-7, 8-11, 12-15)
      var pluckMotifs = [
        [12, 0, 0, 15, 0, 0, 19, 0, 17, 0, 0, 15, 0, 0, 19, 0],
        [15, 0, 0, 19, 0, 0, 22, 0, 19, 0, 0, 17, 0, 0, 15, 0],
        [19, 0, 0, 22, 0, 0, 24, 0, 22, 0, 0, 19, 0, 0, 17, 0],
        [24, 0, 19, 0, 22, 0, 19, 0, 17, 0, 15, 0, 19, 0, 17, 0]
      ];

      var arpPatterns = [
        [12, 15, 19, 24, 19, 15, 22, 19, 12, 15, 19, 24, 27, 24, 22, 19],
        [15, 19, 22, 24, 22, 19, 15, 17, 15, 19, 24, 27, 24, 22, 19, 17],
        [15, 19, 22, 27, 24, 22, 19, 17, 15, 19, 24, 27, 31, 27, 24, 22],
        [17, 19, 22, 24, 27, 24, 22, 19, 24, 22, 19, 17, 22, 19, 17, 15]
      ];

      for (var bar = 0; bar < LOOP_BARS; bar++) {
        var ci = bar % 4;
        var sec = Math.floor(bar / 4); // 0..3
        var r = roots[ci];
        var rHi = r + 12;
        seq.push(bar);

        // L0: Root 8th pulse + sparse pentatonic pluck
        var chPulse = [0, -0.08];
        for (var s = 0; s < 16; s++) {
          chPulse.push(s % 2 === 0 ? (s % 4 === 0 ? r : rHi) : 0);
        }
        var mIdx = (ci + sec) % 4;
        var chPluck = [1, 0.14].concat(pluckMotifs[mIdx]);
        l0Pats.push([chPulse, chPluck]);

        // L1: Four-on-floor kick + offbeat hi-hat
        var chKick = [2, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 0, 0];
        var chHat = [3, 0.22, 0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, (bar % 2 === 1 ? 12 : 0)];
        l1Pats.push([chKick, chHat]);

        // L2: Driving 16th syncopated bassline + snare on 2 & 4
        var chBass = [4, -0.15];
        var bassMask = [1, 0, 1, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1];
        for (var b = 0; b < 16; b++) {
          if (!bassMask[b]) chBass.push(0);
          else chBass.push(b % 4 === 3 ? rHi : (b === 14 ? r + 7 : r));
        }
        var chSnare = [5, -0.1, 0, 0, 0, 0, 12, 0, 0, 0, 0, 0, 0, 0, 12, 0, 0, (bar % 4 === 3 ? 12 : 0)];
        l2Pats.push([chBass, chSnare]);

        // L3: High-octave urgent square arp
        var aPat = arpPatterns[ci].slice();
        if (sec >= 2) {
          // Shift phrase up in bars 8-15 for full 16-bar song arc
          for (var ai = 0; ai < 16; ai++) aPat[ai] += (ai % 4 === 3 ? 3 : 0);
        }
        var chArp = [6, 0.18].concat(aPat);
        l3Pats.push([chArp]);

        // Boss overlay: Double-kick subdivision + every-4-bar tension riser
        var chDKick = [2, 0, 12, 0, 12, 0, 12, 0, 12, 0, 12, 0, 12, 0, 12, 12, 12, 0];
        var chRiser = [7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        if (bar % 4 === 3) {
          chRiser[2 + 8] = 12; // 2nd half of every 4th bar rises into next bar
        }
        bossPats.push([chDKick, chRiser]);
      }

      return {
        seq: seq,
        l0: l0Pats,
        l1: l1Pats,
        l2: l2Pats,
        l3: l3Pats,
        boss: bossPats
      };
    }

    var ctx = null;
    var masterGain = null;
    var bgmBus = null;
    var bgmDuckGain = null;
    var sfxL1Bus = null;
    var sfxL23Bus = null;
    var l2Filter = null;

    var sfxBuffers = {};
    var bgmBuffers = null; // { l0, l1, l2, l3, boss }
    var bgmSources = null;
    var bgmLayerGains = null;
    var bgmStartTime = 0;

    var initialized = false;
    var bgmPlaying = false;
    var muted = false;
    var bossMode = false;
    var rawIntensity = 0.12;
    var smoothedIntensity = 0.12;
    var quantizedIntensity = 0.12;
    var lastScheduledBar = -1;
    var schedulerTimer = null;

    var activeSfxEndTimes = []; // { endMs, tier }
    var peakVoices = 0;
    var lastL3Time = {};
    var comboCount = 0;
    var lastKillMs = 0;

    var soundCounts = { l1: 0, l2: 0, l3: 0 };

    function nowPerfMs() {
      return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    }

    function pruneVoices(nowMs) {
      var w = 0;
      for (var i = 0; i < activeSfxEndTimes.length; i++) {
        if (activeSfxEndTimes[i].endMs > nowMs) {
          activeSfxEndTimes[w++] = activeSfxEndTimes[i];
        }
      }
      activeSfxEndTimes.length = w;
    }

    function countActiveBgmVoices() {
      if (!bgmPlaying || muted) return 0;
      var c = 1; // L0
      if (bossMode) return 5;
      if (quantizedIntensity >= 0.25) c++;
      if (quantizedIntensity >= 0.50) c++;
      if (quantizedIntensity >= 0.75) c++;
      return c;
    }

    function currentVoices() {
      pruneVoices(nowPerfMs());
      return Math.min(MAX_VOICES, countActiveBgmVoices() + activeSfxEndTimes.length);
    }

    function countL2Voices(nowMs) {
      pruneVoices(nowMs);
      var c = 0;
      for (var i = 0; i < activeSfxEndTimes.length; i++) {
        if (activeSfxEndTimes[i].tier === 2) c++;
      }
      return c;
    }

    function initGraph() {
      if (initialized) return;
      initialized = true;
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = window.ZZFX ? window.ZZFX.ensureContext() : new AC();
        if (!ctx) return;

        // Master bus: DynamicsCompressor + Hard Limiter (§7.4)
        masterGain = ctx.createGain();
        masterGain.gain.value = muted ? 0 : 0.92;

        var compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -12;
        compressor.knee.value = 18;
        compressor.ratio.value = 8;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.15;

        var limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -1.5;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.001;
        limiter.release.value = 0.05;

        masterGain.connect(compressor);
        compressor.connect(limiter);
        limiter.connect(ctx.destination);

        // BGM bus (0.32 target gain + duck gain)
        bgmBus = ctx.createGain();
        bgmBus.gain.value = 0.32;
        bgmDuckGain = ctx.createGain();
        bgmDuckGain.gain.value = 1.0;
        bgmBus.connect(bgmDuckGain);
        bgmDuckGain.connect(masterGain);

        // SFX buses: L1 always clear, L2/L3 ducks under L1
        sfxL1Bus = ctx.createGain();
        sfxL1Bus.gain.value = 0.95;
        sfxL1Bus.connect(masterGain);

        sfxL23Bus = ctx.createGain();
        sfxL23Bus.gain.value = 0.85;
        sfxL23Bus.connect(masterGain);

        // L2 lowpass filter (opens with intensity)
        l2Filter = ctx.createBiquadFilter();
        l2Filter.type = 'lowpass';
        l2Filter.frequency.value = 900;
        l2Filter.Q.value = 1.2;
        l2Filter.connect(bgmBus);

        // Pre-bake SFX AudioBuffers ONCE via ZzFX (noise buffers reused!)
        if (typeof window.zzfxG === 'function') {
          var sr = window.zzfxR || 44100;
          var keys = Object.keys(SFX_PARAMS);
          for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            var samples = window.zzfxG.apply(null, SFX_PARAMS[k]);
            if (samples && samples.length > 0) {
              var buf = ctx.createBuffer(1, samples.length, sr);
              buf.getChannelData(0).set(samples);
              sfxBuffers[k] = buf;
            }
          }
        }
      } catch (e) {
        ctx = null;
      }
    }

    function ensureBgmBuffers() {
      if (bgmBuffers || !ctx || typeof window.zzfxM !== 'function') return;
      try {
        var sr = window.zzfxR || 44100;
        var pats = buildLayerPatterns();
        var names = ['l0', 'l1', 'l2', 'l3', 'boss'];
        bgmBuffers = {};
        for (var i = 0; i < names.length; i++) {
          var key = names[i];
          var stereo = window.zzfxM(BGM_INSTRUMENTS, pats[key], pats.seq, BPM);
          var len = Math.max(stereo[0].length, stereo[1].length);
          var buf = ctx.createBuffer(2, len, sr);
          var chL = buf.getChannelData(0);
          var chR = buf.getChannelData(1);
          for (var s = 0; s < len; s++) {
            chL[s] = stereo[0][s] || 0;
            chR[s] = stereo[1][s] || 0;
          }
          bgmBuffers[key] = buf;
        }
      } catch (e) {
        bgmBuffers = null;
      }
    }

    function stopBgmNodes() {
      if (bgmSources) {
        var keys = Object.keys(bgmSources);
        for (var i = 0; i < keys.length; i++) {
          try { bgmSources[keys[i]].stop(); } catch (e) {}
          try { bgmSources[keys[i]].disconnect(); } catch (e) {}
        }
        bgmSources = null;
      }
      if (bgmLayerGains) {
        var gkeys = Object.keys(bgmLayerGains);
        for (var j = 0; j < gkeys.length; j++) {
          try { bgmLayerGains[gkeys[j]].disconnect(); } catch (e) {}
        }
        bgmLayerGains = null;
      }
    }

    function applyLayerMixAt(whenSec, rampSec) {
      if (!bgmLayerGains || !ctx) return;
      var q = quantizedIntensity;
      var g0 = 1.0;
      var g1 = (bossMode || q >= 0.25) ? 1.0 : 0.0;
      var g2 = (bossMode || q >= 0.50) ? 1.0 : 0.0;
      var g3 = (bossMode || q >= 0.75) ? 0.92 : 0.0;
      var gBoss = bossMode ? 0.95 : 0.0;

      var targets = { l0: g0, l1: g1, l2: g2, l3: g3, boss: gBoss };
      var keys = ['l0', 'l1', 'l2', 'l3', 'boss'];
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var gn = bgmLayerGains[k].gain;
        try {
          gn.cancelScheduledValues(whenSec);
          gn.setValueAtTime(gn.value, whenSec);
          gn.linearRampToValueAtTime(targets[k], whenSec + rampSec);
        } catch (e) {}
      }

      // L2 lowpass opens smoothly with intensity, fully open on Boss
      if (l2Filter) {
        var cutoff = bossMode ? 12000 : (650 + Math.pow(Math.max(0, Math.min(1, q)), 1.3) * 6200);
        try {
          l2Filter.frequency.cancelScheduledValues(whenSec);
          l2Filter.frequency.setValueAtTime(l2Filter.frequency.value, whenSec);
          l2Filter.frequency.linearRampToValueAtTime(cutoff, whenSec + rampSec);
        } catch (e) {}
      }
    }

    function lookaheadTick() {
      if (!bgmPlaying) return;
      // Smooth intensity
      smoothedIntensity += (rawIntensity - smoothedIntensity) * 0.14;

      if (!ctx || !bgmLayerGains) {
        quantizedIntensity = smoothedIntensity;
        return;
      }

      var now = ctx.currentTime;
      var elapsed = Math.max(0, now - bgmStartTime);
      var currentBar = Math.floor(elapsed / BAR_SEC);
      var nextBar = currentBar + 1;
      var nextBarTime = bgmStartTime + nextBar * BAR_SEC;

      // Lookahead window: 150ms ahead of next bar boundary (§7.4)
      if (nextBarTime - now <= 0.16 && nextBar > lastScheduledBar) {
        lastScheduledBar = nextBar;
        quantizedIntensity = Math.round(smoothedIntensity * 20) / 20;
        applyLayerMixAt(nextBarTime, 0.38);
      }
    }

    function startBgm() {
      initGraph();
      if (ctx && ctx.state === 'suspended') {
        try { ctx.resume(); } catch (e) {}
      }
      bgmPlaying = true;
      bossMode = false;
      rawIntensity = 0.12;
      smoothedIntensity = 0.12;
      quantizedIntensity = 0.12;
      lastScheduledBar = -1;

      ensureBgmBuffers();
      stopBgmNodes();

      if (ctx && bgmBuffers) {
        bgmSources = {};
        bgmLayerGains = {};
        bgmStartTime = ctx.currentTime + 0.04;
        var keys = ['l0', 'l1', 'l2', 'l3', 'boss'];
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i];
          var src = ctx.createBufferSource();
          src.buffer = bgmBuffers[k];
          src.loop = true;
          src.loopStart = 0;
          src.loopEnd = LOOP_SEC;

          var g = ctx.createGain();
          g.gain.value = (k === 'l0') ? 1.0 : 0.0;
          src.connect(g);
          if (k === 'l2' && l2Filter) g.connect(l2Filter);
          else g.connect(bgmBus);

          src.start(bgmStartTime);
          bgmSources[k] = src;
          bgmLayerGains[k] = g;
        }
      }

      if (!schedulerTimer) {
        schedulerTimer = setInterval(lookaheadTick, 25); // 25ms lookahead poll
      }
      updatePeak();
    }

    function duckBgm(dbDown, recoverSec) {
      if (!ctx || !bgmDuckGain) return;
      var t = ctx.currentTime;
      var target = Math.pow(10, dbDown / 20); // -6dB ≈ 0.501
      try {
        bgmDuckGain.gain.cancelScheduledValues(t);
        bgmDuckGain.gain.setValueAtTime(bgmDuckGain.gain.value, t);
        bgmDuckGain.gain.linearRampToValueAtTime(target, t + 0.015);
        bgmDuckGain.gain.linearRampToValueAtTime(1.0, t + 0.015 + recoverSec);
      } catch (e) {}
    }

    function duckSfxLower() {
      if (!ctx || !sfxL23Bus) return;
      var t = ctx.currentTime;
      try {
        sfxL23Bus.gain.cancelScheduledValues(t);
        sfxL23Bus.gain.setValueAtTime(sfxL23Bus.gain.value, t);
        sfxL23Bus.gain.linearRampToValueAtTime(0.32, t + 0.012);
        sfxL23Bus.gain.linearRampToValueAtTime(0.85, t + 0.24);
      } catch (e) {}
    }

    function updatePeak() {
      var v = currentVoices();
      if (v > peakVoices) peakVoices = v;
    }

    function playSfx(name, tier, opts) {
      opts = opts || {};
      var nowMs = nowPerfMs();
      pruneVoices(nowMs);

      // Tier 3 throttling: min 40ms per sound id, refuse if voice budget tight
      if (tier === 3) {
        var lastT = lastL3Time[name] || 0;
        if (nowMs - lastT < L3_MIN_INTERVAL_MS) return false;
        if (currentVoices() >= MAX_VOICES - 4) return false; // reserve 4 slots for L1/L2
        lastL3Time[name] = nowMs;
      }

      // Tier 2 throttling: max 6 concurrent L2 voices, reserve 2 slots for L1
      if (tier === 2) {
        if (countL2Voices(nowMs) >= MAX_L2_CONCURRENT) return false;
        if (currentVoices() >= MAX_VOICES - 2) return false;
      }

      // Tier 1: ALWAYS plays! Steal oldest L3 voice if needed so voices never exceed 24
      if (tier === 1) {
        if (currentVoices() >= MAX_VOICES) {
          for (var si = 0; si < activeSfxEndTimes.length; si++) {
            if (activeSfxEndTimes[si].tier === 3) {
              activeSfxEndTimes.splice(si, 1);
              break;
            }
          }
        }
        duckSfxLower();
        duckBgm(-4.5, 0.20);
      }

      // Increment priority counter
      if (tier === 1) soundCounts.l1++;
      else if (tier === 2) soundCounts.l2++;
      else soundCounts.l3++;

      // Combo pitch ladder for kills (§7.4: 2s window, ascending semitones, resets on pause)
      var rate = opts.rate || 1.0;
      if (name === 'kill') {
        if (nowMs - lastKillMs <= 2000) {
          comboCount = Math.min(12, comboCount + 1);
        } else {
          comboCount = 0;
        }
        lastKillMs = nowMs;
        rate *= Math.pow(2, comboCount / 12);
      } else if (tier === 3) {
        // ±10% pitch randomization for L3 anti-machinegun discipline
        var rVal = (typeof opts.rand === 'number') ? opts.rand : Math.random();
        rate *= (0.90 + rVal * 0.20);
      }

      // Explosion / Boss duck BGM -6dB, 150ms recover
      if (name === 'explosion' || name === 'bossWarn') {
        duckBgm(-6, 0.15);
      }

      var estDurMs = 120;
      if (ctx && !muted && sfxBuffers[name]) {
        try {
          var buf = sfxBuffers[name];
          estDurMs = Math.min(450, Math.max(45, (buf.duration / rate) * 1000));
          var src = ctx.createBufferSource();
          src.buffer = buf;
          src.playbackRate.value = rate;

          var gn = ctx.createGain();
          gn.gain.value = (opts.vol !== undefined) ? opts.vol : 1.0;
          src.connect(gn);
          gn.connect(tier === 1 ? sfxL1Bus : sfxL23Bus);
          src.start();
        } catch (e) {}
      } else {
        estDurMs = tier === 1 ? 260 : (tier === 2 ? 140 : 65);
      }

      activeSfxEndTimes.push({ endMs: nowMs + estDurMs, tier: tier });
      updatePeak();
      return true;
    }

    function updateIntensity(timeSec, enemyCount, hpRatio) {
      var timeProg = Math.max(0, Math.min(1, timeSec / MATCH_DURATION));
      var densProg = Math.max(0, Math.min(1, enemyCount / MAX_ENEMIES));
      var dmgProg = Math.max(0, Math.min(1, 1 - hpRatio));
      rawIntensity = Math.max(0.05, Math.min(1, timeProg * 0.5 + densProg * 0.3 + dmgProg * 0.2));

      var shouldBoss = timeSec >= 155; // 2:35 Boss preset (§7.4)
      if (shouldBoss !== bossMode) {
        bossMode = shouldBoss;
        if (ctx && bgmLayerGains) {
          applyLayerMixAt(ctx.currentTime + 0.02, 0.35);
        }
      }
    }

    function syncFromTimeJump(timeSec, enemyCount, hpRatio) {
      updateIntensity(timeSec, enemyCount, hpRatio);
      smoothedIntensity = rawIntensity;
      quantizedIntensity = rawIntensity;
      if (ctx && bgmLayerGains) {
        applyLayerMixAt(ctx.currentTime + 0.02, 0.25);
      }
    }

    function setMuted(m) {
      muted = !!m;
      if (ctx && masterGain) {
        try {
          masterGain.gain.setValueAtTime(muted ? 0 : 0.92, ctx.currentTime);
        } catch (e) {}
      }
      return muted;
    }

    function resetRunCounters() {
      soundCounts.l1 = 0;
      soundCounts.l2 = 0;
      soundCounts.l3 = 0;
      peakVoices = 0;
      comboCount = 0;
      lastKillMs = 0;
      activeSfxEndTimes.length = 0;
      lastL3Time = {};
    }

    return {
      BPM: BPM,
      LOOP_SEC: LOOP_SEC,
      BAR_SEC: BAR_SEC,
      startBgm: startBgm,
      playSfx: playSfx,
      updateIntensity: updateIntensity,
      syncFromTimeJump: syncFromTimeJump,
      setMuted: setMuted,
      isMuted: function () { return muted; },
      resetRunCounters: resetRunCounters,
      getSoundCounts: function () {
        return { l1: soundCounts.l1, l2: soundCounts.l2, l3: soundCounts.l3 };
      },
      getState: function () {
        var v = currentVoices();
        if (v > peakVoices) peakVoices = v;
        return {
          bgmPlaying: bgmPlaying,
          intensity: Number(smoothedIntensity.toFixed(3)),
          muted: muted,
          bossMode: bossMode,
          voices: v,
          peakVoices: peakVoices
        };
      }
    };
  })();

  // =========================================================================
  // 4. SPATIAL HASH GRID (Kontra-inspired zero-alloc flat buckets, §11.2)
  // =========================================================================
  var GRID_CELL = 60;
  var GRID_COLS = Math.ceil(W / GRID_CELL); // 9
  var GRID_ROWS = Math.ceil(H / GRID_CELL); // 16
  var GRID_TOTAL = GRID_COLS * GRID_ROWS;   // 144
  var GRID_CAP = 32;
  var gridBuckets = new Int16Array(GRID_TOTAL * GRID_CAP);
  var gridCounts = new Uint16Array(GRID_TOTAL);

  function gridClear() {
    gridCounts.fill(0);
  }

  function gridInsert(idx, x, y) {
    var cx = Math.floor(x / GRID_CELL);
    var cy = Math.floor(y / GRID_CELL);
    if (cx < 0) cx = 0; else if (cx >= GRID_COLS) cx = GRID_COLS - 1;
    if (cy < 0) cy = 0; else if (cy >= GRID_ROWS) cy = GRID_ROWS - 1;
    var cell = cy * GRID_COLS + cx;
    var cnt = gridCounts[cell];
    if (cnt < GRID_CAP) {
      gridBuckets[cell * GRID_CAP + cnt] = idx;
      gridCounts[cell] = cnt + 1;
    }
  }

  // =========================================================================
  // 5. OBJECT POOLS (Pre-allocated, swap-remove, zero hot-loop allocs, §1)
  // =========================================================================
  function createPool(cap, factory) {
    var items = new Array(cap);
    for (var i = 0; i < cap; i++) items[i] = factory();
    return {
      items: items,
      count: 0,
      cap: cap,
      alloc: function () {
        if (this.count >= this.cap) return null;
        return this.items[this.count++];
      },
      freeAt: function (idx) {
        var last = --this.count;
        if (idx !== last) {
          var tmp = this.items[idx];
          this.items[idx] = this.items[last];
          this.items[last] = tmp;
        }
      },
      clear: function () {
        this.count = 0;
      }
    };
  }

  var enemyPool = createPool(220, function () {
    return {
      id: 0, type: 'chaser', baseType: 'chaser',
      x: 0, y: 0, vx: 0, vy: 0,
      hp: 10, maxHp: 10, speed: 52, speedMul: 1, dmg: 8, radius: 12, xp: 1, kbRes: 1,
      flankPhase: 0, flankDir: 1,
      flashTimer: 0,
      // AI state
      aiState: 0, aiTimer: 0, aiCooldown: 0,
      dashDirX: 0, dashDirY: 0,
      // Special flags
      isMini: false, isElite: false, affix: '', shieldHp: 0,
      buffedByPriest: false,
      fuseActive: false, fuseTimer: 0,
      bossId: '', bossForm: '', spider: null, snail: null, owl: null, lizard: null, antelope: null,
      bossPhase: 1, bossSummonTimer: 0, bossRingTimer: 0, bossChargeTimer: 0,
      // Status layer (ROUND4 §1.2)
      burnTimer: 0, burnDps: 0, burnTickAccum: 0, burnWeaponId: null,
      shockTimer: 0,
      markTimer: 0,
      unbalanceTimer: 0,
      // Spring pad airborne launch state (ROUND4 §3 w_spring)
      airTimer: 0, airDur: 0.45, airLandDmg: 0, airLandCrit: false, airKbX: 0, airKbY: 0,
      // Hit cooldowns (for giant contact, orbit blades, tree/building bite, wall block)
      giantHitCd: 0, orbitHitCd: 0, slashHitCd: 0, treeBiteCd: 0, wallBlockCd: 0,
      color: '#EAD8BC', stroke: '#3A2C1D'
    };
  });

  var spawnWarnPool = createPool(120, function () {
    return {
      x: 0, y: 0, edgeX: 0, edgeY: 0,
      type: 'chaser', timer: 0, duration: 0.38,
      isElite: false, isBoss: false, color: '#FF5A3C'
    };
  });

  var pBulletPool = createPool(480, function () {
    return {
      x: 0, y: 0, vx: 0, vy: 0,
      damage: 12, baseDmg: 12, radius: 5, pierceLeft: 0, knockback: 60,
      life: 1.5, crit: false, critChance: 0.05, isTurret: false,
      weaponId: 'base_gun',
      kind: 'bolt', // 'bolt' | 'duet' | 'popcorn' | 'cloudline' | 'bbq_lob' | 'scatter_main' | 'scatter_mini' | 'rollcall'
      color: '#FFF2A8',
      isMiniPopcorn: false,
      isMotherBullet: false,
      motherSplitTimer: 0,
      isMotherChild: false,
      isPhantom: false,
      isFrenzy: false,
      piercedCount: 0,
      burnDps: 0,
      miniDmg: 0,
      lobStartX: 0, lobStartY: 0,
      lobEndX: 0, lobEndY: 0,
      lobTime: 0, lobDur: 0.4, lobArcH: 40,
      hitIds0: -1, hitIds1: -1, hitIds2: -1, hitIds3: -1, hitCount: 0,
      hitExtra: []
    };
  });

  var fireZonePool = createPool(24, function () {
    return {
      x: 0, y: 0, radius: 46,
      life: 2.5, maxLife: 2.5,
      burnDps: 3, weaponId: 'w_bbq',
      tickCd: 0
    };
  });

  var lightningArcPool = createPool(24, function () {
    return {
      points: [],
      life: 0.20, maxLife: 0.20,
      isSuper: false
    };
  });

  var eBulletPool = createPool(180, function () {
    return {
      x: 0, y: 0, vx: 0, vy: 0,
      damage: 8, radius: 6, life: 3.5
    };
  });

  var gemPool = createPool(360, function () {
    return {
      x: 0, y: 0, vx: 0, vy: 0,
      value: 1, kind: 'xp', // 'xp' | 'fruit' | 'chest'
      magnetized: false, magSpeed: 0, phase: 0
    };
  });

  var particlePool = createPool(460, function () {
    return {
      x: 0, y: 0, vx: 0, vy: 0,
      size: 4, life: 0.3, maxLife: 0.3,
      color: '#FFD23C', shape: 0
    };
  });

  var dmgNumPool = createPool(180, function () {
    return {
      x: 0, y: 0, vy: -45,
      text: '', crit: false, color: '#FFF6E8',
      life: 0.55, maxLife: 0.55,
      targetId: -1, amount: 0, kind: 'normal', lastMergeTime: -10
    };
  });

  var deployPool = createPool(36, function () {
    return {
      kind: 'turret', // 'turret' | 'tree' | 'tesla' | 'mortar' | 'vacuum' | 'bombtower' | 'barracks' | 'wall'
      x: 0, y: 0,
      life: 30, maxLife: 30, fireTimer: 0,
      plantedAt: 0, stage: 0, fruitTimer: 0,
      hp: 90, maxHp: 90, hitFlash: 0,
      rootLayers: 0,
      hasteTimer: 0,
      pulseTimer: 0, pulseDur: 0.80,
      radius: 16,
      popScale: 1
    };
  });

  // Stage C dedicated hard-capped entity pools (ROUND4 §0.4 & §3)
  var reaperPool = createPool(12, function () {
    return {
      x: 0, y: 0,
      dirX: 1, dirY: 0, perpX: 0, perpY: 1,
      reach: 190, side: 1,
      time: 0, dur: 0.85, rot: 0,
      dmg: 12, critChance: 0.05, knockback: 60,
      returned: false,
      hitIds: []
    };
  });

  var minePool = createPool(12, function () {
    return {
      x: 0, y: 0,
      plantedAt: 0,
      armTimer: 0,
      triggerDelay: -1, // <0 = armed & waiting; >=0 = staggered chain detonation countdown
      radius: 52,
      dmg: 12, critChance: 0.05, knockback: 70,
      popScale: 1
    };
  });

  var springPool = createPool(3, function () {
    return {
      x: 0, y: 0,
      plantedAt: 0,
      cooldown: 0,
      radius: 20,
      bounceAnim: 0,
      popScale: 1
    };
  });

  var minionPool = createPool(5, function () {
    return {
      x: 0, y: 0, vx: 0, vy: 0,
      hp: 36, maxHp: 36,
      radius: 10,
      hitCd: 0,
      hitFlash: 0,
      faceX: 1,
      popScale: 1
    };
  });

  var ringFxPool = createPool(64, function () {
    return {
      x: 0, y: 0, r: 10, maxR: 80,
      life: 0.3, maxLife: 0.3,
      color: '#FFD23C', lineWidth: 4,
      kind: 'ring', // 'ring' | 'slash' | 'slash_return'
      angle: 0, arcSpan: 2.1
    };
  });

  var trailPool = createPool(36, function () {
    return { x: 0, y: 0, r: 12, life: 0.22, maxLife: 0.22, color: '#2EE6C8' };
  });

  // ROUND 5.12a: miner ground-strike telegraphs. A hazard is a painted
  // warning circle with a readable countdown; it detonates once, damages
  // ONLY the player (never enemies/buildings — friendly fire is the
  // bomber's identity, not the miner's), and is rendered ABOVE the enemy
  // layer so the swarm can never bury it (the swap ruling's readability
  // hard requirement).
  var hazardPool = createPool(8, function () {
    return { x: 0, y: 0, r: 64, timer: 0, total: 1.15, dmg: 12 };
  });

  // ROUND 5.6b: dash gold afterimages — RENDER-ONLY snapshots of the hero
  // sprite left behind while dashing. Deliberately a plain array outside the
  // sim entity pools: nothing in the simulation (targeting, collisions, RNG)
  // ever reads it, so it cannot perturb deterministic replays.
  var dashGhosts = [];

  // Speed awakening (残影) decoy shadow pool — hard-capped at 2 per ROUND4 §0.4 & §4.1
  var decoyPool = createPool(2, function () {
    return { x: 0, y: 0, life: 1.0, maxLife: 1.0, radius: 14, faceX: 1, character: 'flame' };
  });

  // =========================================================================
  // 6. DOM REFERENCES & TWEEN GROUP (§11.2)
  // =========================================================================
  var canvas = document.getElementById('game-canvas');
  var ctx2d = canvas.getContext('2d');
  var stageWrap = document.getElementById('stage-wrap');

  var elHudLevel = document.getElementById('hud-level');
  var elHudSize = document.getElementById('hud-size');
  var elHudTimer = document.getElementById('hud-timer');
  var elHudKills = document.getElementById('hud-kills');
  var elVfxBtn = document.getElementById('vfx-btn');
  var elMuteBtn = document.getElementById('mute-btn');
  var elStartVfxBtn = document.getElementById('start-vfx-btn');
  var elHpFill = document.getElementById('hp-fill');
  var elHpLabel = document.getElementById('hp-label');
  var elXpFill = document.getElementById('xp-fill');
  var elXpLabel = document.getElementById('xp-label');
  var elBossBarWrap = document.getElementById('boss-bar-wrap');
  var elBossFill = document.getElementById('boss-fill');
  var elBossLabel = document.getElementById('boss-label');
  var elHudBuffs = document.getElementById('hud-buffs');
  var elDodgeBtn = document.getElementById('dodge-btn');
  var elActionCluster = document.getElementById('action-cluster');
  var elDashBtn = document.getElementById('dash-btn');
  var elDashCdSweep = document.getElementById('dash-cd-sweep');
  var elDashLabel = document.getElementById('dash-label');
  var elDashOpeningHint = document.getElementById('dash-opening-hint');
  var elTeachDashHint = document.getElementById('teach-dash-hint');
  var elStartDashSideBtn = document.getElementById('start-dash-side-btn');
  var elOnboardingOverlay = document.getElementById('onboarding-overlay');
  var elOnboardingOkBtn = document.getElementById('onboarding-ok-btn');
  var elOnboardingBadgeDash = document.getElementById('onboarding-badge-dash');
  var elOnboardingBadgeDodge = document.getElementById('onboarding-badge-dodge');
  var elStartOnboardingBtn = document.getElementById('start-onboarding-btn');

  var elStartOverlay = document.getElementById('start-overlay');
  var elRunBadge = document.getElementById('run-badge');
  var elStartLegacyPill = document.getElementById('start-legacy-pill');
  var elStartAdDodgeBtn = document.getElementById('start-ad-dodge-btn');
  var elStartBtn = document.getElementById('start-btn');
  var elDailyBtn = document.getElementById('daily-btn');       // ROUND 5.7
  var elDailyInfo = document.getElementById('daily-info');     // ROUND 5.7
  var elDailyHardBtn = document.getElementById('daily-hard-btn'); // ROUND 5.7b
  var elDailyTasks = document.getElementById('daily-tasks');   // ROUND 5.9
  var elEndDailySlot = document.getElementById('end-daily-slot'); // ROUND 5.7
  var elEndMutatorSlot = document.getElementById('end-mutator-slot'); // ROUND 5.8
  var elActChip = document.getElementById('act-chip'); // ROUND 5.8
  var elMutatorChip = document.getElementById('mutator-chip'); // ROUND 5.8
  var elRunBrief = document.getElementById('run-brief'); // ROUND 5.8
  var elRunBriefMain = document.getElementById('run-brief-main');
  var elRunBriefDesc = document.getElementById('run-brief-desc');
  var elRunBriefSub = document.getElementById('run-brief-sub');
  var elRunBriefBoss = document.getElementById('run-brief-boss'); // ROUND 5.10
  var elEndShareBtn = document.getElementById('end-share-btn');   // ROUND 5.7
  var elShareOverlay = document.getElementById('share-overlay');  // ROUND 5.7
  var elShareImg = document.getElementById('share-img');          // ROUND 5.7
  var elShareCloseBtn = document.getElementById('share-close-btn'); // ROUND 5.7
  var elCodexMilestones = document.getElementById('codex-milestones'); // ROUND 5.7 Codex B
  var elCharCards = document.querySelectorAll('.char-card');

  var elCharDetailOverlay = document.getElementById('char-detail-overlay');
  var elCharDetailPanel = document.getElementById('char-detail-panel');
  var elCharDetailPortrait = document.getElementById('char-detail-portrait');
  var elDetailCharName = document.getElementById('detail-char-name');
  var elDetailCharTag = document.getElementById('detail-char-tag');
  var elDetailCharRole = document.getElementById('detail-char-role');
  var elDetailCharPos = document.getElementById('detail-char-pos');
  var elDetailCharNeg = document.getElementById('detail-char-neg');
  var elDetailCharWeapon = document.getElementById('detail-char-weapon');
  var elDetailCharMastery = document.getElementById('detail-char-mastery');
  var elCharBackBtn = document.getElementById('char-back-btn');
  var elCharConfirmBtn = document.getElementById('char-confirm-btn');

  var elStartCodexBtn = document.getElementById('start-codex-btn');
  var elCodexRedDot = document.getElementById('codex-red-dot');
  var elCodexOverlay = document.getElementById('codex-overlay');
  var elCodexPanel = document.getElementById('codex-panel');
  var elCodexProgressLine = document.getElementById('codex-progress-line');
  var elCodexCloseBtn = document.getElementById('codex-close-btn');
  var elCodexTabs = document.getElementById('codex-tabs');
  var elCodexBody = document.getElementById('codex-body');

  var elDraftOverlay = document.getElementById('draft-overlay');
  var elDraftTitle = document.getElementById('draft-title');
  var elDraftSub = document.getElementById('draft-sub');
  var elDraftTeachLine = document.getElementById('draft-teach-line'); // ROUND 5.6c T-03
  var elTeachToast = document.getElementById('teach-toast'); // ROUND 5.6c shared teach toast
  var elXpBarWrap = document.getElementById('xp-bar-wrap'); // ROUND 5.6c T-02 flash target
  var elDraftCards = document.getElementById('draft-cards');

  var DRAFT_RING_CIRCUMFERENCE = 2 * Math.PI * 14;
  var draftGuard = {
    active: false,
    openedAtMs: 0,
    expectedAnimEndMs: 0,
    animEndAtMs: 0,
    animDone: false,
    animRafReady: false,
    animPendingCount: 0,
    fallbackFrameSeq: 0,
    fallbackSamples: [],
    clickableAtMs: 0,
    swallowedClicks: 0,
    armedPressCard: null,
    cardEls: [],
    ringCircles: [],
    headerBannerEl: null,
    headerRingProgressEl: null,
    headerCountdownTextEl: null
  };

  var elEndOverlay = document.getElementById('end-overlay');
  var elEndPanel = document.getElementById('end-panel');
  var elEndTitle = document.getElementById('end-title');
  var elEndSubtitle = document.getElementById('end-subtitle');
  var elResTime = document.getElementById('res-time');
  var elResKills = document.getElementById('res-kills');
  var elResLevel = document.getElementById('res-level');
  var elResGems = document.getElementById('res-gems');
  var elResGemsBadge = document.getElementById('res-gems-badge');
  var elResTotalGems = document.getElementById('res-total-gems');
  var elEndDiscoveriesSlot = document.getElementById('end-discoveries-slot');
  var elLegacyStatus = document.getElementById('legacy-status');

  var elQualBanner = document.getElementById('qual-banner');
  var elQualBannerIcon = document.getElementById('qual-banner-icon');
  var elQualBannerLabel = document.getElementById('qual-banner-label');
  var elQualBannerName = document.getElementById('qual-banner-name');
  var elQualBannerSub = document.getElementById('qual-banner-sub'); // ROUND 5.6c one-time teach sub-line
  var codexLastFocus = null;
  var elLegacyOptions = document.getElementById('legacy-options');
  var elLegacySkipBtn = document.getElementById('legacy-skip-btn');
  // ROUND 5.10d: picker page + settlement one-line summary + teach hint + save reset
  var elLegacyOverlay = document.getElementById('legacy-overlay');
  var elLegacyChangeBtn = document.getElementById('legacy-change-btn');
  var elLegacyCloseBtn = document.getElementById('legacy-close-btn');
  var elLegacyTeachHint = document.getElementById('legacy-teach-hint');
  var elStartResetBtn = document.getElementById('start-reset-btn');
  var elEndDoubleBtn = document.getElementById('end-double-btn');
  var elRestartSameCharBtn = document.getElementById('restart-same-char-btn');
  var elRestartBtn = document.getElementById('restart-btn');

  var elReviveOverlay = document.getElementById('revive-overlay');
  var elReviveAdBtn = document.getElementById('revive-ad-btn');
  var elReviveDeclineBtn = document.getElementById('revive-decline-btn');

  var elAdOverlay = document.getElementById('ad-overlay');
  var elAdPlacementTag = document.getElementById('ad-placement-tag');
  var elAdCloseBtn = document.getElementById('ad-close-btn');
  var elAdCanvas = document.getElementById('ad-canvas');
  var elAdBrandTitle = document.getElementById('ad-brand-title');
  var elAdBrandSlogan = document.getElementById('ad-brand-slogan');
  var elAdProgressFill = document.getElementById('ad-progress-fill');
  var elAdCountdownText = document.getElementById('ad-countdown-text');
  var elAdAbandonBtn = document.getElementById('ad-abandon-btn');

  var tweenGroup = new window.TWEEN.Group();
  var tweenClockMs = 0;

  // =========================================================================
  // 7. GAME STATE
  // =========================================================================
  var nextEnemyUid = 1;
  var initialSeed = parseInitialSeed();
  var simRng = createMulberry32(initialSeed);
  var fxRng = createMulberry32(initialSeed ^ 0x9E3779B9);

  // =========================================================================
  // 6B. PERSISTENT PROFILE LAYER (g03_profile_v1 — strictly separate from run state)
  // =========================================================================
  var MONSTER_IDS = ['chaser', 'dog', 'charger', 'spitter', 'splitter', 'priest', 'bomber', 'elite', 'boss', 'shieldbearer', 'orbiter', 'blinker', 'broodmother', 'burrower', 'anchor', 'kiter', 'runner', 'miner'];
  for (var bossCodexIndex = 1; bossCodexIndex < BOSS_IDS.length; bossCodexIndex++) {
    MONSTER_IDS.push(BOSS_BY_ID[BOSS_IDS[bossCodexIndex]].codexId);
  }
  CODEX_MILESTONE_BY_ID.cm7.at = MONSTER_IDS.length + WEAPONS.length + REGULAR_BUFFS_COUNT +
    RARE_BUFFS.length + AFFIXES.length + FAMILY_ORDER.length + RESONANCES.length;
  var CHAR_IDS = ['flame', 'gale', 'maul'];
  var adDebugTimeOffsetMs = 0;

  function getAdNowMs() {
    return Date.now() + adDebugTimeOffsetMs;
  }

  function getLocalDateKey(tsMs) {
    var d = new Date(tsMs !== undefined ? tsMs : getAdNowMs());
    var y = d.getFullYear();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  function createEmptyAdGuard() {
    return {
      date: getLocalDateKey(),
      reviveCount: 0,
      chargeCount: 0,
      doubleCount: 0,
      lastAdTs: 0,
      lastChargeTs: 0
    };
  }

  function createEmptyProfile() {
    var monsters = {};
    for (var mi = 0; mi < MONSTER_IDS.length; mi++) {
      monsters[MONSTER_IDS[mi]] = { seen: false, kills: 0 };
    }
    var buffsMap = {};
    for (var bi2 = 0; bi2 < BUFFS.length; bi2++) {
      buffsMap[BUFFS[bi2].id] = { got: false, picks: 0 };
    }
    var weaponsMap = {};
    for (var wi2 = 0; wi2 < WEAPONS.length; wi2++) {
      weaponsMap[WEAPONS[wi2].id] = { got: false, picks: 0 };
    }
    var affixesMap = {};
    for (var afi2 = 0; afi2 < AFFIXES.length; afi2++) {
      affixesMap[AFFIXES[afi2].id] = { seen: false };
    }
    var charsMap = {};
    for (var ci2 = 0; ci2 < CHAR_IDS.length; ci2++) {
      charsMap[CHAR_IDS[ci2]] = { used: false, wins: 0 };
    }
    var awakeningsMap = {};
    for (var awi = 0; awi < FAMILY_ORDER.length; awi++) {
      awakeningsMap[FAMILY_ORDER[awi]] = false;
    }
    var resonancesMap = {};
    for (var ri = 0; ri < RESONANCES.length; ri++) {
      resonancesMap[RESONANCES[ri].id] = false;
    }
    return {
      version: 1,
      runs: 0,
      completedRuns: 0,
      teach: { dashShown: 0, dashLearned: false, dashRuns: 0, // ROUND 5.6b: shared teaching namespace; dashRuns = natural runs started while unlearned (arming budget)
        // ROUND 5.6c curriculum flags (account-level, teach-once): T-01..T-12
        gem: false, gemGot: false, draft: false, family: false, familyGain: false,
        awaken: false, resonance: false, resonanceFire: false, elite: false,
        boss: false, bank: false, rare: false, codex: 0,
        legacy: false }, // ROUND 5.10d: settlement legacy-picker teaching, taught once
      totalGems: 0,
      dodgeBank: 0,
      // ROUND 5.7: daily challenge record + Codex B milestone titles
      // ROUND 5.7b: hardBest* = the hard layer's own best track, kept
      // separate from bestScore so x1.8 scores never pollute the plain
      // daily record (streak / reward dates stay shared across tracks)
      daily: { lastPlayDate: '', lastRewardDate: '', bestScore: 0, bestDate: '', streak: 0, hardBestScore: 0, hardBestDate: '' },
      // ROUND 5.8: per-run mutator persistence — lastId = previous normal
      // run's mutator (always excluded from the next draw), nextId = the
      // settlement preview draw the next normal run must consume
      mutator: { lastId: '', nextId: '' },
      // Identity rotates each normal run. Form history tracks Colossus runs.
      boss: { lastId: '', nextId: '' },
      bossForm: { lastId: '', nextId: '' },
      // ROUND 5.9: collection pacing state — clears/r3Chars count NORMAL
      // mode wins only; segAnnounced = highest segment whose opening has
      // been presented at settlement (announcements never repeat).
      collection: { clears: 0, r3Chars: {}, segAnnounced: 1 },
      // ROUND 5.9: pity valve counters — consecutive settled natural runs
      // each undiscovered unlocked rare buff was not obtained.
      pity: { rareMiss: {} },
      // ROUND 5.9: daily tasks (3/day, best single-run progress per task)
      dailyTasks: { date: '', ids: [], best: {}, done: {} },
      codexMilestones: [],
      vfxLevel: 'full',
      dashSide: 'right',
      lastChar: null,
      legacy: null,
      mastery: { flame: 0, gale: 0, maul: 0 },
      adGuard: createEmptyAdGuard(),
      codex: {
        monsters: monsters,
        buffs: buffsMap,
        weapons: weaponsMap,
        affixes: affixesMap,
        awakenings: awakeningsMap,
        resonances: resonancesMap,
        characters: charsMap,
        hasNew: false
      }
    };
  }

  function normalizeProfile(rawObj) {
    var base = createEmptyProfile();
    if (!rawObj || typeof rawObj !== 'object') return base;
    if (typeof rawObj.runs === 'number' && rawObj.runs >= 0) base.runs = Math.floor(rawObj.runs);
    if (typeof rawObj.totalGems === 'number' && rawObj.totalGems >= 0) base.totalGems = Math.floor(rawObj.totalGems);
    if (typeof rawObj.dodgeBank === 'number' && rawObj.dodgeBank >= 0) {
      base.dodgeBank = clamp(Number(rawObj.dodgeBank), 0, DODGE_BANK_MAX);
    }
    if (rawObj.vfxLevel === 'full' || rawObj.vfxLevel === 'reduced' || rawObj.vfxLevel === 'off') {
      base.vfxLevel = rawObj.vfxLevel;
    }
    if (rawObj.dashSide === 'left' || rawObj.dashSide === 'right') {
      base.dashSide = rawObj.dashSide;
    }
    if (typeof rawObj.lastChar === 'string' && CHARACTERS[rawObj.lastChar]) {
      base.lastChar = rawObj.lastChar;
    }
    if (rawObj.legacy && typeof rawObj.legacy === 'object' && typeof rawObj.legacy.id === 'string') {
      if ((rawObj.legacy.kind === 'weapon' || WEAPON_BY_ID[rawObj.legacy.id]) && WEAPON_BY_ID[rawObj.legacy.id]) {
        var legW = WEAPON_BY_ID[rawObj.legacy.id];
        var legAf = (typeof rawObj.legacy.affix === 'string' && AFFIX_BY_ID[rawObj.legacy.affix]) ? rawObj.legacy.affix : null;
        base.legacy = { id: legW.id, name: legW.name, kind: 'weapon', affix: legAf };
      } else if (BUFF_BY_ID[rawObj.legacy.id]) {
        base.legacy = { id: rawObj.legacy.id, name: BUFF_BY_ID[rawObj.legacy.id].name, kind: rawObj.legacy.kind || 'buff' };
      }
    }
    if (rawObj.mastery && typeof rawObj.mastery === 'object') {
      for (var i = 0; i < CHAR_IDS.length; i++) {
        var cid = CHAR_IDS[i];
        var mv = Number(rawObj.mastery[cid]);
        if (isFinite(mv) && mv >= 0) base.mastery[cid] = Math.floor(mv);
      }
    }
    // ROUND 5.7: daily record + earned Codex B milestone ids (validated)
    if (rawObj.daily && typeof rawObj.daily === 'object') {
      if (typeof rawObj.daily.lastPlayDate === 'string') base.daily.lastPlayDate = rawObj.daily.lastPlayDate;
      if (typeof rawObj.daily.lastRewardDate === 'string') base.daily.lastRewardDate = rawObj.daily.lastRewardDate;
      if (typeof rawObj.daily.bestDate === 'string') base.daily.bestDate = rawObj.daily.bestDate;
      if (typeof rawObj.daily.bestScore === 'number' && isFinite(rawObj.daily.bestScore) && rawObj.daily.bestScore >= 0) {
        base.daily.bestScore = Math.floor(rawObj.daily.bestScore);
      }
      if (typeof rawObj.daily.streak === 'number' && isFinite(rawObj.daily.streak) && rawObj.daily.streak >= 0) {
        base.daily.streak = Math.floor(rawObj.daily.streak);
      }
      // ROUND 5.7b: hard-layer best track (absent in pre-5.7b saves -> 0/'')
      if (typeof rawObj.daily.hardBestScore === 'number' && isFinite(rawObj.daily.hardBestScore) && rawObj.daily.hardBestScore >= 0) {
        base.daily.hardBestScore = Math.floor(rawObj.daily.hardBestScore);
      }
      if (typeof rawObj.daily.hardBestDate === 'string') base.daily.hardBestDate = rawObj.daily.hardBestDate;
    }
    // ROUND 5.8: mutator persistence (ids validated against the rule pool)
    if (rawObj.mutator && typeof rawObj.mutator === 'object') {
      if (typeof rawObj.mutator.lastId === 'string' && DAILY_RULE_BY_ID[rawObj.mutator.lastId]) {
        base.mutator.lastId = rawObj.mutator.lastId;
      }
      if (typeof rawObj.mutator.nextId === 'string' && DAILY_RULE_BY_ID[rawObj.mutator.nextId]) {
        base.mutator.nextId = rawObj.mutator.nextId;
      }
    }
    // ROUND 5.10: boss form persistence (ids validated against the form pool)
    if (rawObj.bossForm && typeof rawObj.bossForm === 'object') {
      if (isBossFormId(rawObj.bossForm.lastId)) {
        base.bossForm.lastId = rawObj.bossForm.lastId;
      }
      if (isBossFormId(rawObj.bossForm.nextId)) {
        base.bossForm.nextId = rawObj.bossForm.nextId;
      }
    }
    if (!Object.prototype.hasOwnProperty.call(rawObj, 'boss')) {
      // Carry forward a valid preview that was already shown before F2.
      if (base.bossForm.nextId) base.boss.nextId = 'colossus';
    } else if (rawObj.boss && typeof rawObj.boss === 'object') {
      if (isBossId(rawObj.boss.lastId)) base.boss.lastId = rawObj.boss.lastId;
      if (isBossId(rawObj.boss.nextId)) base.boss.nextId = rawObj.boss.nextId;
      if (base.boss.nextId && base.boss.nextId !== 'colossus' && rawObj.bossForm &&
          Object.prototype.hasOwnProperty.call(rawObj.bossForm, 'nextId') && rawObj.bossForm.nextId !== '') {
        base.boss.nextId = '';
      }
    }
    if (!readNextBossPreview(base)) writeNextBossPreview(base, null);
    if (Array.isArray(rawObj.codexMilestones)) {
      for (var cmx = 0; cmx < rawObj.codexMilestones.length; cmx++) {
        var cmId = rawObj.codexMilestones[cmx];
        if (typeof cmId === 'string' && Object.prototype.hasOwnProperty.call(CODEX_MILESTONE_BY_ID, cmId) && base.codexMilestones.indexOf(cmId) === -1) {
          base.codexMilestones.push(cmId);
        }
      }
    }
    if (rawObj.teach && typeof rawObj.teach === 'object') {
      if (typeof rawObj.teach.dashShown === 'number' && isFinite(rawObj.teach.dashShown) && rawObj.teach.dashShown >= 0) {
        base.teach.dashShown = Math.min(99, Math.floor(rawObj.teach.dashShown));
      }
      if (typeof rawObj.teach.dashLearned === 'boolean') base.teach.dashLearned = rawObj.teach.dashLearned;
      if (typeof rawObj.teach.dashRuns === 'number' && isFinite(rawObj.teach.dashRuns) && rawObj.teach.dashRuns >= 0) {
        base.teach.dashRuns = Math.min(99, Math.floor(rawObj.teach.dashRuns));
      }
      // ROUND 5.6c curriculum flags
      var teachBoolKeys = ['gem', 'gemGot', 'draft', 'family', 'familyGain', 'awaken', 'resonance', 'resonanceFire', 'elite', 'boss', 'bank', 'rare', 'legacy'];
      for (var tbk = 0; tbk < teachBoolKeys.length; tbk++) {
        if (typeof rawObj.teach[teachBoolKeys[tbk]] === 'boolean') base.teach[teachBoolKeys[tbk]] = rawObj.teach[teachBoolKeys[tbk]];
      }
      if (typeof rawObj.teach.codex === 'number' && isFinite(rawObj.teach.codex) && rawObj.teach.codex >= 0) {
        base.teach.codex = Math.min(3, Math.floor(rawObj.teach.codex));
      }
    }
    // Migrate completedRuns (FINISH2-ORDER #2):
    // - Explicit completedRuns preserved directly.
    // - Legacy g03_profile_v1 without completedRuns: derive from settlement evidence (mastery sum) bounded by runs.
    // - Pure legacy g03_meta_v1 without mastery object: fall back to runs.
    if (typeof rawObj.completedRuns === 'number' && isFinite(rawObj.completedRuns) && rawObj.completedRuns >= 0) {
      base.completedRuns = Math.floor(rawObj.completedRuns);
    } else if (rawObj.mastery && typeof rawObj.mastery === 'object') {
      var masterySum = 0;
      for (var mi2 = 0; mi2 < CHAR_IDS.length; mi2++) {
        masterySum += (base.mastery[CHAR_IDS[mi2]] || 0);
      }
      base.completedRuns = base.runs > 0 ? Math.min(base.runs, masterySum) : masterySum;
    } else {
      base.completedRuns = base.runs;
    }
    // ROUND 5.6b (Codex #2): legacy saves predate the teach namespace — seed
    // the arming budget from settled runs so veterans past their first three
    // runs are never nagged, while a save with 1-2 settled runs keeps its
    // remaining opportunities.
    if (!(rawObj.teach && typeof rawObj.teach === 'object')) {
      base.teach.dashRuns = Math.min(TEACH_DASH_MAX_ATTEMPTS, base.completedRuns || 0);
    }
    // ROUND 5.6c (report §4.6): veteran accounts predating the curriculum
    // (their save has no 'gem' teach key) with >= 3 settled runs are preset
    // fully taught — they demonstrably already know how to play, so the
    // first-run lessons must not nag them after the update. Saves written by
    // 5.6c+ always carry the 'gem' key and are never preset.
    if (!(rawObj.teach && typeof rawObj.teach === 'object' && ('gem' in rawObj.teach)) && base.completedRuns >= 3) {
      base.teach.gem = true;
      base.teach.gemGot = true;
      base.teach.draft = true;
      base.teach.family = true;
      base.teach.familyGain = true;
      base.teach.awaken = true;
      base.teach.resonance = true;
      base.teach.resonanceFire = true;
      base.teach.elite = true;
      base.teach.boss = true;
      base.teach.bank = true;
      base.teach.rare = true;
      base.teach.codex = 3;
      if (!(rawObj.teach && typeof rawObj.teach === 'object' && ('legacy' in rawObj.teach))) base.teach.legacy = true;
    }
    // ROUND 5.10d (5.6c precedent): saves predating the legacy teaching key
    // whose owners already settled >= 3 runs demonstrably know the legacy
    // slot — preset taught so the hint never nags veterans after the update.
    if (!(rawObj.teach && typeof rawObj.teach === 'object' && ('legacy' in rawObj.teach)) && base.completedRuns >= 3) {
      base.teach.legacy = true;
    }
    if (rawObj.codex && typeof rawObj.codex === 'object') {
      var rc = rawObj.codex;
      if (rc.monsters && typeof rc.monsters === 'object') {
        for (var m = 0; m < MONSTER_IDS.length; m++) {
          var mid = MONSTER_IDS[m];
          if (rc.monsters[mid]) {
            base.codex.monsters[mid].seen = !!rc.monsters[mid].seen;
            base.codex.monsters[mid].kills = Math.max(0, Math.floor(Number(rc.monsters[mid].kills) || 0));
          }
        }
      }
      if (rc.buffs && typeof rc.buffs === 'object') {
        for (var b = 0; b < BUFFS.length; b++) {
          var bid = BUFFS[b].id;
          if (rc.buffs[bid]) {
            base.codex.buffs[bid].got = !!rc.buffs[bid].got;
            base.codex.buffs[bid].picks = Math.max(0, Math.floor(Number(rc.buffs[bid].picks) || 0));
          }
        }
      }
      if (rc.weapons && typeof rc.weapons === 'object') {
        for (var w = 0; w < WEAPONS.length; w++) {
          var wk = WEAPONS[w].id;
          if (rc.weapons[wk]) {
            base.codex.weapons[wk].got = !!rc.weapons[wk].got;
            base.codex.weapons[wk].picks = Math.max(0, Math.floor(Number(rc.weapons[wk].picks) || 0));
          }
        }
      }
      if (rc.affixes && typeof rc.affixes === 'object') {
        for (var afi = 0; afi < AFFIXES.length; afi++) {
          var afk = AFFIXES[afi].id;
          if (rc.affixes[afk]) {
            base.codex.affixes[afk].seen = !!(typeof rc.affixes[afk] === 'object' ? rc.affixes[afk].seen : rc.affixes[afk]);
          }
        }
      }
      if (rc.awakenings && typeof rc.awakenings === 'object') {
        for (var awi2 = 0; awi2 < FAMILY_ORDER.length; awi2++) {
          var awf = FAMILY_ORDER[awi2];
          if (rc.awakenings[awf] !== undefined) {
            base.codex.awakenings[awf] = !!(typeof rc.awakenings[awf] === 'object' ? rc.awakenings[awf].done : rc.awakenings[awf]);
          }
        }
      }
      if (rc.resonances && typeof rc.resonances === 'object') {
        for (var ri2 = 0; ri2 < RESONANCES.length; ri2++) {
          var rid2 = RESONANCES[ri2].id;
          var rv2 = rc.resonances[rid2];
          if (rv2 === true) {
            base.codex.resonances[rid2] = true;
          } else if (rv2 && typeof rv2 === 'object' && !Array.isArray(rv2)) {
            base.codex.resonances[rid2] = !!rv2.seen;
          } else {
            base.codex.resonances[rid2] = false;
          }
        }
      }
      if (rc.characters && typeof rc.characters === 'object') {
        for (var c = 0; c < CHAR_IDS.length; c++) {
          var chId = CHAR_IDS[c];
          if (rc.characters[chId]) {
            base.codex.characters[chId].used = !!rc.characters[chId].used;
            base.codex.characters[chId].wins = Math.max(0, Math.floor(Number(rc.characters[chId].wins) || 0));
          }
        }
      }
      base.codex.hasNew = !!rc.hasNew;
    }
    if (rawObj.adGuard && typeof rawObj.adGuard === 'object') {
      var ag = rawObj.adGuard;
      var today = getLocalDateKey();
      if (typeof ag.date === 'string' && ag.date === today) {
        base.adGuard.date = ag.date;
        base.adGuard.reviveCount = Math.max(0, Math.floor(Number(ag.reviveCount) || 0));
        base.adGuard.chargeCount = Math.max(0, Math.floor(Number(ag.chargeCount) || 0));
        base.adGuard.doubleCount = Math.max(0, Math.floor(Number(ag.doubleCount) || 0));
      } else {
        base.adGuard.date = today;
      }
      if (typeof ag.lastAdTs === 'number' && isFinite(ag.lastAdTs) && ag.lastAdTs >= 0) {
        base.adGuard.lastAdTs = ag.lastAdTs;
      }
      if (typeof ag.lastChargeTs === 'number' && isFinite(ag.lastChargeTs) && ag.lastChargeTs >= 0) {
        base.adGuard.lastChargeTs = ag.lastChargeTs;
      }
    }
    // ROUND 5.9: collection pacing state. Explicit fields are preserved;
    // saves predating 5.9 are migrated from codex evidence (characters'
    // wins are the only historical clear record): clears = total wins;
    // r3Chars is seeded with the most-winning character when the account
    // is deep enough that an R3 win is a practical certainty (completed
    // runs >= 3 AND total wins >= 3) — an approximation, recorded here and
    // in the delivery report; accounts below that simply earn seg3 live.
    if (rawObj.collection && typeof rawObj.collection === 'object') {
      var col = rawObj.collection;
      if (typeof col.clears === 'number' && isFinite(col.clears) && col.clears >= 0) {
        base.collection.clears = Math.floor(col.clears);
      }
      if (col.r3Chars && typeof col.r3Chars === 'object') {
        for (var r3k = 0; r3k < CHAR_IDS.length; r3k++) {
          if (col.r3Chars[CHAR_IDS[r3k]]) base.collection.r3Chars[CHAR_IDS[r3k]] = true;
        }
      }
      if (typeof col.segAnnounced === 'number' && isFinite(col.segAnnounced)) {
        base.collection.segAnnounced = Math.min(3, Math.max(1, Math.floor(col.segAnnounced)));
      }
    } else {
      var migWins = 0;
      var migBestChar = null;
      var migBestWins = 0;
      for (var mci = 0; mci < CHAR_IDS.length; mci++) {
        var mcw = (base.codex.characters[CHAR_IDS[mci]] && base.codex.characters[CHAR_IDS[mci]].wins) || 0;
        migWins += mcw;
        if (mcw > migBestWins) { migBestWins = mcw; migBestChar = CHAR_IDS[mci]; }
      }
      base.collection.clears = migWins;
      if (migBestChar && base.completedRuns >= 3 && migWins >= 3) {
        base.collection.r3Chars[migBestChar] = true;
      }
      // A migrated account already sits at its unlocked segment; never
      // announce an "opening" for segments it effectively always had.
      base.collection.segAnnounced = 1;
      if (base.collection.clears >= SEG2_CLEAR_GATE) base.collection.segAnnounced = 2;
      if (Object.keys(base.collection.r3Chars).length > 0) base.collection.segAnnounced = 3;
    }
    if (rawObj.pity && typeof rawObj.pity === 'object' && rawObj.pity.rareMiss && typeof rawObj.pity.rareMiss === 'object') {
      for (var pmi = 0; pmi < RARE_BUFFS.length; pmi++) {
        var pmv = rawObj.pity.rareMiss[RARE_BUFFS[pmi].id];
        if (typeof pmv === 'number' && isFinite(pmv) && pmv > 0) {
          base.pity.rareMiss[RARE_BUFFS[pmi].id] = Math.min(99, Math.floor(pmv));
        }
      }
    }
    if (rawObj.dailyTasks && typeof rawObj.dailyTasks === 'object') {
      var rdt = rawObj.dailyTasks;
      if (typeof rdt.date === 'string') base.dailyTasks.date = rdt.date;
      if (Array.isArray(rdt.ids)) {
        for (var dtk = 0; dtk < rdt.ids.length; dtk++) {
          if (typeof rdt.ids[dtk] === 'string' && DAILY_TASK_BY_ID[rdt.ids[dtk]] && base.dailyTasks.ids.indexOf(rdt.ids[dtk]) === -1) {
            base.dailyTasks.ids.push(rdt.ids[dtk]);
          }
        }
      }
      if (rdt.best && typeof rdt.best === 'object') {
        for (var dtb in rdt.best) {
          if (DAILY_TASK_BY_ID[dtb] && typeof rdt.best[dtb] === 'number' && isFinite(rdt.best[dtb]) && rdt.best[dtb] > 0) {
            base.dailyTasks.best[dtb] = Math.floor(rdt.best[dtb]);
          }
        }
      }
      if (rdt.done && typeof rdt.done === 'object') {
        for (var dtd in rdt.done) {
          if (DAILY_TASK_BY_ID[dtd] && rdt.done[dtd]) base.dailyTasks.done[dtd] = true;
        }
      }
    }
    return base;
  }

  function loadProfile() {
    var prof = null;
    try {
      var raw = window.localStorage.getItem(PROFILE_KEY);
      if (raw) {
        prof = normalizeProfile(JSON.parse(raw));
        return prof;
      }
    } catch (e) {}

    // Migrate from legacy g03_meta_v1 & g03_codex_v1 if present
    prof = createEmptyProfile();
    var migrated = false;
    try {
      var metaRaw = window.localStorage.getItem(META_KEY);
      if (metaRaw) {
        var metaObj = JSON.parse(metaRaw);
        if (metaObj && typeof metaObj.runs === 'number' && metaObj.runs >= 0) {
          prof.runs = Math.floor(metaObj.runs);
          prof.completedRuns = prof.runs;
          migrated = true;
        }
      }
    } catch (e) {}
    try {
      var codexRaw = window.localStorage.getItem(CODEX_LEGACY_KEY);
      if (codexRaw) {
        var codexObj = JSON.parse(codexRaw);
        if (codexObj && typeof codexObj === 'object') {
          prof = normalizeProfile({ runs: prof.runs, completedRuns: prof.completedRuns, codex: codexObj });
          migrated = true;
        }
      }
    } catch (e) {}
    if (migrated) saveProfile(prof);
    return prof;
  }

  function saveProfile(prof) {
    var target = prof || profile;
    try {
      var toSave = target;
      if (target && typeof target.dodgeBank === 'number' && target.dodgeBank > DODGE_BANK_MAX) {
        toSave = Object.assign({}, target, { dodgeBank: DODGE_BANK_MAX });
      }
      window.localStorage.setItem(PROFILE_KEY, JSON.stringify(toSave));
      window.localStorage.setItem(META_KEY, JSON.stringify({ runs: target.runs }));
    } catch (e) {}
  }

  var profile = loadProfile();

  function loadMetaRunCount() {
    return profile.runs || 0;
  }

  function saveMetaRunCount(n) {
    profile.runs = Math.max(0, Math.floor(Number(n) || 0));
    saveProfile(profile);
  }

  // =========================================================================
  // 6C. REWARDED AD LAYER (Mock Video Ad — WeChat RewardedVideoAd interface)
  // =========================================================================
  var MOCK_ADS = [
    {
      brand: '清凉泡泡汽水',
      slogan: '零糖零虚空 · 畅饮一口满血回弹（原创虚构占位广告）',
      bg: '#162028',
      accent: '#3CF0B0',
      accent2: '#FFD23C',
      art: 'soda'
    },
    {
      brand: '铁砧牌星际机油',
      slogan: '极速润滑每一座自动炮台 · 齿轮永不卡顿（原创虚构占位广告）',
      bg: '#241812',
      accent: '#FF8C24',
      accent2: '#FFE066',
      art: 'oil'
    },
    {
      brand: '极光便携护盾伞',
      slogan: '一撑挡住洋红弹幕 · 虚空暴雨轻松逛街（原创虚构占位广告）',
      bg: '#1D1429',
      accent: '#3CC8FF',
      accent2: '#FF7AB0',
      art: 'shield'
    }
  ];

  var adRuntime = {
    open: false,
    placementId: null,
    durationSec: 5.0,
    elapsedSec: 0,
    completedReady: false,
    resolver: null,
    timerId: null,
    lastTickMs: 0,
    adIdx: 0
  };

  function drawMockAdFrame(adDef, prog, elapsed) {
    if (!elAdCanvas) return;
    var ac = elAdCanvas.getContext('2d');
    if (!ac) return;
    var aw = elAdCanvas.width;
    var ah = elAdCanvas.height;
    ac.imageSmoothingEnabled = false;
    ac.fillStyle = adDef.bg;
    ac.fillRect(0, 0, aw, ah);

    // Chunky pixel-art starfield backdrop (4px blocks)
    ac.fillStyle = 'rgba(255,255,255,0.16)';
    for (var s = 0; s < 18; s++) {
      var sx = ((s * 67 + Math.floor(elapsed * 26)) % (aw - 8));
      var sy = (s * 43) % (ah - 16) + 8;
      ac.fillRect(Math.floor(sx / 4) * 4, Math.floor(sy / 4) * 4, 4, 4);
    }

    // Ground platform strip
    ac.fillStyle = '#0D0906';
    ac.fillRect(0, ah - 32, aw, 32);
    ac.fillStyle = adDef.accent;
    ac.fillRect(0, ah - 32, aw, 4);

    // Animated chunky pixel mascot/product icon in center (6px pixel blocks)
    var bob = Math.round(Math.sin(elapsed * 5.2) * 2) * 4;
    var cx = Math.floor(aw * 0.5);
    var cy = Math.floor(ah * 0.48) + bob;
    var P = 6;

    function px(gx, gy, w, h, col) {
      ac.fillStyle = col;
      ac.fillRect(cx + gx * P, cy + gy * P, w * P, h * P);
    }

    if (adDef.art === 'soda') {
      // Pixel soda can + rising bubbles
      px(-5, -7, 10, 14, '#090604');
      px(-4, -6, 8, 12, adDef.accent);
      px(-3, -7, 6, 1, '#D8E6EE');
      px(-4, -2, 8, 4, adDef.accent2);
      px(-2, -1, 4, 2, '#090604');
      px(-3, -5, 1, 8, '#C8FFF0');
      var bOff = Math.floor(elapsed * 6) % 5;
      px(-7, -4 - bOff, 2, 2, '#99FFE0');
      px(6, -2 - ((bOff + 2) % 5), 2, 2, '#FFE880');
      px(0, -10 - (bOff % 3), 2, 2, '#FFFFFF');
    } else if (adDef.art === 'oil') {
      // Pixel oil can + spinning pixel gear
      px(-6, -4, 12, 10, '#090604');
      px(-5, -3, 10, 8, adDef.accent);
      px(-3, -6, 6, 2, '#C8D4DE');
      px(5, -6, 3, 2, '#C8D4DE');
      px(7, -8, 2, 2, adDef.accent2);
      px(-3, -1, 6, 4, adDef.accent2);
      px(-1, 0, 2, 2, '#090604');
      // Drop
      var dropY = (Math.floor(elapsed * 8) % 6);
      px(8, -5 + dropY, 2, 2, '#FFE066');
    } else {
      // Pixel energy umbrella shield blocking magenta bolts
      px(-9, -6, 18, 3, '#090604');
      px(-8, -5, 16, 2, adDef.accent);
      px(-6, -8, 12, 3, adDef.accent);
      px(-3, -10, 6, 2, '#C8F4FF');
      px(-1, -3, 2, 10, '#FFD23C');
      px(-3, 6, 4, 2, '#FFD23C');
      var boltX = -15 + ((Math.floor(elapsed * 14)) % 10);
      px(boltX, -11, 2, 2, '#FF2EF5');
      px(-boltX - 2, -9, 2, 2, '#FF2EF5');
    }

    // Label banner inside canvas
    ac.fillStyle = 'rgba(10, 7, 5, 0.78)';
    ac.fillRect(10, 10, 120, 24);
    ac.strokeStyle = adDef.accent;
    ac.lineWidth = 2;
    ac.strokeRect(10, 10, 120, 24);
    ac.fillStyle = '#FFF6E8';
    ac.font = "800 12px 'Baloo 2','PingFang SC',sans-serif";
    ac.fillText('虚构像素广告', 20, 26);
  }

  function finishRewardedAd(completed) {
    if (!adRuntime.open) return;
    if (adRuntime.timerId) {
      clearInterval(adRuntime.timerId);
      adRuntime.timerId = null;
    }
    var resolve = adRuntime.resolver;
    adRuntime.open = false;
    adRuntime.resolver = null;
    adRuntime.placementId = null;
    state.adPaused = false;
    if (elAdOverlay) elAdOverlay.classList.add('hidden');
    updateAdGuardUi();
    syncActionClusterVisibility();
    if (resolve) resolve({ completed: !!completed });
  }

  function updateMockAdUi() {
    if (!adRuntime.open) return;
    var dur = Math.max(0.05, adRuntime.durationSec);
    var rem = Math.max(0, dur - adRuntime.elapsedSec);
    var pct = clamp((adRuntime.elapsedSec / dur) * 100, 0, 100);
    if (elAdProgressFill) elAdProgressFill.style.width = pct.toFixed(1) + '%';

    var adDef = MOCK_ADS[adRuntime.adIdx % MOCK_ADS.length];
    drawMockAdFrame(adDef, pct / 100, adRuntime.elapsedSec);

    if (rem <= 0.001) {
      adRuntime.completedReady = true;
      if (elAdCloseBtn) {
        elAdCloseBtn.disabled = false;
        elAdCloseBtn.textContent = '关闭领奖 ✕';
      }
      if (elAdCountdownText) elAdCountdownText.textContent = '奖励已就绪 · 点击右上角关闭领取';
      if (elAdAbandonBtn) elAdAbandonBtn.style.visibility = 'hidden';
    } else {
      adRuntime.completedReady = false;
      if (elAdCloseBtn) {
        elAdCloseBtn.disabled = true;
        elAdCloseBtn.textContent = '等待 ' + Math.ceil(rem) + 's';
      }
      if (elAdCountdownText) elAdCountdownText.textContent = '观看倒计时：' + rem.toFixed(1) + 's';
      if (elAdAbandonBtn) elAdAbandonBtn.style.visibility = 'visible';
    }
  }

  // Unified Rewarded Video Ad Interface (FULLDEMO-ORDER §1)
  function showRewardedAd(placementId) {
    if (adRuntime.open) {
      return Promise.resolve({ completed: false });
    }
    return new Promise(function (resolve) {
      adRuntime.open = true;
      adRuntime.placementId = String(placementId || 'ad_generic');
      adRuntime.elapsedSec = 0;
      adRuntime.completedReady = false;
      adRuntime.resolver = resolve;
      adRuntime.lastTickMs = performance.now();
      adRuntime.adIdx = (adRuntime.adIdx + 1) % MOCK_ADS.length;

      // Record global ad open timestamp immediately at unified entry (FINISH2-ORDER #1):
      // both completed and abandoned ads enforce the strict 90,000ms global cooldown.
      var agOpen = ensureAdGuardToday();
      agOpen.lastAdTs = getAdNowMs();
      saveProfile(profile);
      updateAdGuardUi();

      // Freeze simulation & pointer input while ad modal is open
      state.adPaused = true;
      clearAllInputAndStop(false);

      var adDef = MOCK_ADS[adRuntime.adIdx];
      var tagMap = {
        ad_dodge: '激励视频 · 自动避障 +' + DODGE_BANK_ADD + 's',
        ad_double: '激励视频 · 结算双倍晶片',
        ad_revive: '激励视频 · 原地复苏（附赠3s避障）'
      };
      if (elAdPlacementTag) elAdPlacementTag.textContent = tagMap[adRuntime.placementId] || '模拟激励视频 · 虚构赞助';
      if (elAdBrandTitle) elAdBrandTitle.textContent = adDef.brand;
      if (elAdBrandSlogan) elAdBrandSlogan.textContent = adDef.slogan;
      if (elAdOverlay) elAdOverlay.classList.remove('hidden');
      syncActionClusterVisibility();

      updateMockAdUi();
      adRuntime.timerId = setInterval(function () {
        if (!adRuntime.open) return;
        var now = performance.now();
        var dt = Math.min(0.2, Math.max(0.01, (now - adRuntime.lastTickMs) / 1000));
        adRuntime.lastTickMs = now;
        adRuntime.elapsedSec = Math.min(adRuntime.durationSec, adRuntime.elapsedSec + dt);
        updateMockAdUi();
      }, 50);
    });
  }

  function ensureAdGuardToday() {
    if (!profile.adGuard || typeof profile.adGuard !== 'object') {
      profile.adGuard = createEmptyAdGuard();
    }
    var today = getLocalDateKey();
    if (profile.adGuard.date !== today) {
      profile.adGuard.date = today;
      profile.adGuard.reviveCount = 0;
      profile.adGuard.chargeCount = 0;
      profile.adGuard.doubleCount = 0;
      saveProfile(profile);
    }
    return profile.adGuard;
  }

  function getUpcomingRunNumber() {
    return state.forcedRunIndex !== null ? state.forcedRunIndex : ((profile.runs || 0) + 1);
  }

  // Newbie ad exemptions derive strictly from completed (settled) runs (FINISH2-ORDER #2):
  // Run 1/2/3 in progress corresponds to completedRuns === 0/1/2.
  // Difficulty tier state.runIndex retains launch-count semantics unchanged.
  function getExemptionUpcomingRun() {
    return (profile.completedRuns || 0) + 1;
  }

  function getGlobalAdCooldownRemMs() {
    var ag = ensureAdGuardToday();
    if (!ag.lastAdTs || ag.lastAdTs <= 0) return 0;
    var elapsedMs = getAdNowMs() - ag.lastAdTs;
    return elapsedMs >= AD_GLOBAL_COOLDOWN_MS ? 0 : (AD_GLOBAL_COOLDOWN_MS - elapsedMs);
  }

  function getGlobalAdCooldownRem() {
    return getGlobalAdCooldownRemMs() / 1000;
  }

  function getChargeCooldownRemMs() {
    var ag = ensureAdGuardToday();
    if (!ag.lastChargeTs || ag.lastChargeTs <= 0) return 0;
    var elapsedMs = getAdNowMs() - ag.lastChargeTs;
    return elapsedMs >= AD_CHARGE_COOLDOWN_MS ? 0 : (AD_CHARGE_COOLDOWN_MS - elapsedMs);
  }

  function getChargeCooldownRem() {
    return getChargeCooldownRemMs() / 1000;
  }

  function canOfferRevive() {
    var ag = ensureAdGuardToday();
    if (state.exemptionRunIndex < AD_NEWBIE_REVIVE_MIN_RUN) return false;
    if (state.time < AD_REVIVE_MIN_SURVIVE_SEC) return false;
    if (state.revivesUsed >= 1) return false;
    if (ag.reviveCount >= AD_DAILY_REVIVE_MAX) return false;
    return true;
  }

  function recordAdCompleted(placementId) {
    var ag = ensureAdGuardToday();
    var now = getAdNowMs();
    // Note: ag.lastAdTs is already written on ad open inside showRewardedAd().
    if (!ag.lastAdTs || ag.lastAdTs <= 0) ag.lastAdTs = now;
    if (placementId === 'ad_dodge') {
      ag.chargeCount += 1;
      ag.lastChargeTs = now;
    } else if (placementId === 'ad_revive') {
      ag.reviveCount += 1;
    } else if (placementId === 'ad_double') {
      ag.doubleCount += 1;
    }
    saveProfile(profile);
    updateAdGuardUi();
  }

  function creditDodgeBank(addSec) {
    var bankMax = getInRunDodgeBankMax();
    var before = profile.dodgeBank;
    profile.dodgeBank = clamp(Number((profile.dodgeBank + addSec).toFixed(2)), 0, bankMax);
    saveProfile(profile);
    updateDodgeUi();
    var credited = Number((profile.dodgeBank - before).toFixed(2));
    // ROUND 5.6c T-11: the first bank credit ever explains the term once
    if (credited > 0) queueTeachToast('bank', '避障银行：存着的秒数能自动躲怪', 2.5);
    return credited;
  }

  function updateAdGuardUi() {
    var ag = ensureAdGuardToday();
    var gRemMs = getGlobalAdCooldownRemMs();
    var cRemMs = getChargeCooldownRemMs();
    var bank = Math.max(0, profile.dodgeBank);
    var startBank = Math.min(DODGE_BANK_MAX, bank);
    var startBankDisp = Math.ceil(startBank);
    var isFull = startBank >= DODGE_BANK_MAX - 0.01;

    // 1) Start screen charge entry (hidden for newbie completedRuns 0-2 -> upcoming 1-3; daily <=3; charge >=60s; global >=90s strict)
    if (elStartAdDodgeBtn) {
      var exUpRun = getExemptionUpcomingRun();
      if (exUpRun < AD_NEWBIE_CHARGE_MIN_RUN) {
        elStartAdDodgeBtn.classList.add('hidden');
        elStartAdDodgeBtn.disabled = true;
      } else {
        elStartAdDodgeBtn.classList.remove('hidden');
        var waitMs = Math.max(gRemMs, cRemMs);
        if (ag.chargeCount >= AD_DAILY_CHARGE_MAX) {
          elStartAdDodgeBtn.disabled = true;
          elStartAdDodgeBtn.textContent = '今日充能已达上限（' + ag.chargeCount + '/' + AD_DAILY_CHARGE_MAX + ' · 库存 ' + startBankDisp + 's/' + DODGE_BANK_MAX + 's）';
        } else if (waitMs > 0) {
          elStartAdDodgeBtn.disabled = true;
          elStartAdDodgeBtn.textContent = '充能冷却中（还剩 ' + Math.ceil(waitMs / 1000) + 's · 库存 ' + startBankDisp + 's/' + DODGE_BANK_MAX + 's）';
        } else if (isFull) {
          elStartAdDodgeBtn.disabled = false;
          elStartAdDodgeBtn.textContent = '避障银行已满（' + DODGE_BANK_MAX + 's / ' + DODGE_BANK_MAX + 's）';
        } else {
          elStartAdDodgeBtn.disabled = false;
          elStartAdDodgeBtn.textContent = '看广告攒避障 +' + DODGE_BANK_ADD + 's（库存 ' + startBankDisp + 's / ' + DODGE_BANK_MAX + 's）';
        }
      }
    }

    // 2) In-game HUD dodge button (spend-only; bank 0 = greyed disabled, NEVER triggers ad)
    if (elDodgeBtn) {
      var runDodgeCap = getInRunDodgeRunCap();
      var capReached = state.dodge.usedThisRun >= runDodgeCap - 0.001;
      elDodgeBtn.classList.remove('active', 'need-ad');
      if (state.dodge.freeBonusTimer > 0.001) {
        elDodgeBtn.disabled = false;
        elDodgeBtn.classList.add('active');
        elDodgeBtn.textContent = '赠送避障 ' + Math.ceil(state.dodge.freeBonusTimer) + 's';
      } else if (capReached) {
        elDodgeBtn.disabled = true;
        elDodgeBtn.textContent = '本局避障已达上限（' + runDodgeCap + 's）';
      } else if (bank <= 0.001) {
        elDodgeBtn.disabled = true;
        elDodgeBtn.textContent = '避障 0s · 回主页充能';
      } else if (state.dodge.active) {
        elDodgeBtn.disabled = false;
        elDodgeBtn.classList.add('active');
        elDodgeBtn.textContent = '避障中 ' + Math.ceil(bank) + 's';
      } else {
        elDodgeBtn.disabled = false;
        elDodgeBtn.textContent = '避障 ' + Math.ceil(bank) + 's';
      }
    }

    // 3) Revive modal button (subject to daily cap 5 & strict global 90,000ms cooldown)
    if (elReviveAdBtn && state.phase === 'revive') {
      if (ag.reviveCount >= AD_DAILY_REVIVE_MAX) {
        elReviveAdBtn.disabled = true;
        elReviveAdBtn.textContent = '今日复活已达上限（' + ag.reviveCount + '/' + AD_DAILY_REVIVE_MAX + '）';
      } else if (gRemMs > 0) {
        elReviveAdBtn.disabled = true;
        elReviveAdBtn.textContent = '广告冷却中（还剩 ' + Math.ceil(gRemMs / 1000) + 's）';
      } else {
        elReviveAdBtn.disabled = false;
        elReviveAdBtn.textContent = '看广告复活（本局 1 次 · 今日余 ' + (AD_DAILY_REVIVE_MAX - ag.reviveCount) + ' 次）';
      }
    }

    // 4) Settlement double button (hidden on 1st completed run; per-run 1 + daily <=5 + strict global 90,000ms cooldown)
    if (elEndDoubleBtn && (state.phase === 'dead' || state.phase === 'won')) {
      if (state.exemptionRunIndex < AD_NEWBIE_DOUBLE_MIN_RUN) {
        elEndDoubleBtn.classList.add('hidden');
        elEndDoubleBtn.disabled = true;
      } else {
        elEndDoubleBtn.classList.remove('hidden');
        if (state.doubleAdUsed) {
          elEndDoubleBtn.disabled = true;
          elEndDoubleBtn.textContent = '已领取双倍晶片 ✓';
        } else if (ag.doubleCount >= AD_DAILY_DOUBLE_MAX) {
          elEndDoubleBtn.disabled = true;
          elEndDoubleBtn.textContent = '今日双倍已达上限（' + ag.doubleCount + '/' + AD_DAILY_DOUBLE_MAX + '）';
        } else if (gRemMs > 0) {
          elEndDoubleBtn.disabled = true;
          elEndDoubleBtn.textContent = '广告冷却中（还剩 ' + Math.ceil(gRemMs / 1000) + 's）';
        } else {
          elEndDoubleBtn.disabled = false;
          elEndDoubleBtn.textContent = '看广告 · 双倍晶片奖励 (+' + state.endGemsBase + ')';
        }
      }
    }
  }

  function updateDodgeUi() {
    updateAdGuardUi();
  }

  function triggerStartDodgeAd() {
    if (adRuntime.open) return Promise.resolve({ completed: false });
    var ag = ensureAdGuardToday();
    if (getExemptionUpcomingRun() < AD_NEWBIE_CHARGE_MIN_RUN) {
      updateAdGuardUi();
      return Promise.resolve({ completed: false });
    }
    if (ag.chargeCount >= AD_DAILY_CHARGE_MAX || getGlobalAdCooldownRemMs() > 0 || getChargeCooldownRemMs() > 0) {
      updateAdGuardUi();
      return Promise.resolve({ completed: false });
    }
    return showRewardedAd('ad_dodge').then(function (res) {
      if (res && res.completed) {
        recordAdCompleted('ad_dodge');
        creditDodgeBank(DODGE_BANK_ADD);
      }
      updateAdGuardUi();
      return res;
    });
  }

  function toggleInGameDodge() {
    if (state.phase !== 'playing' || state.adPaused) return false;
    var runDodgeCap = getInRunDodgeRunCap();
    if (state.dodge.usedThisRun >= runDodgeCap - 0.001) {
      state.dodge.active = false;
      updateDodgeUi();
      return false;
    }
    // Spend-only in-game: bank 0 disables button and NEVER pops an ad (FINISH-ORDER B.2)
    if (profile.dodgeBank <= 0.001) {
      state.dodge.active = false;
      updateDodgeUi();
      return false;
    }
    state.dodge.active = !state.dodge.active;
    saveProfile(profile);
    updateDodgeUi();
    // ROUND 5.6c T-11 (alt trigger): first dodge-button use explains the bank once
    if (state.dodge.active) queueTeachToast('bank', '避障银行：存着的秒数能自动躲怪', 2.5);
    return state.dodge.active;
  }

  function computeAutoDodgeVector() {
    var p = state.player;
    var ax = 0;
    var ay = 0;

    // 1) Avoid close enemies (weighted stronger for bombers/chargers/very close mobs)
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      var dx = p.x - e.x;
      var dy = p.y - e.y;
      var dist = Math.hypot(dx, dy) || 0.001;
      var safeR = (e.type === 'bomber' && e.fuseActive) ? 128 : (e.radius + p.radius + 78);
      if (dist < safeR) {
        var w = Math.pow((safeR - dist) / safeR, 1.45) * (e.type === 'bomber' && e.fuseActive ? 3.2 : 2.1);
        ax += (dx / dist) * w;
        ay += (dy / dist) * w;
      }
      var pulse = e.snail && e.snail.pulse;
      if (pulse && e.unbalanceTimer <= 0 &&
          Math.hypot(p.x - pulse.x, p.y - pulse.y) <= pulse.radius + p.radius + 24) {
        var exitX = pulse.exitX - p.x;
        var exitY = pulse.exitY - p.y;
        var exitDist = Math.hypot(exitX, exitY) || 1;
        ax += 3.2 * exitX / exitDist;
        ay += 3.2 * exitY / exitDist;
      }
      // Sidestep imminent charger/boss dash line
      if ((e.type === 'charger' || e.baseType === 'charger' || e.type === 'boss') && (e.aiState === 1 || e.aiState === 2)) {
        var relX = p.x - e.x;
        var relY = p.y - e.y;
        var along = relX * e.dashDirX + relY * e.dashDirY;
        if (along > -10 && along < 240) {
          var perp = relX * (-e.dashDirY) + relY * e.dashDirX;
          if (Math.abs(perp) < e.radius + p.radius + 42) {
            var sign = perp >= 0 ? 1 : -1;
            ax += (-e.dashDirY) * sign * 2.8;
            ay += (e.dashDirX) * sign * 2.8;
          }
        }
      }
    }

    // 2) Sidestep incoming enemy bullets (predict 0.45s ahead)
    for (var j = 0; j < eBulletPool.count; j++) {
      var b = eBulletPool.items[j];
      var bSpd = Math.hypot(b.vx, b.vy) || 1;
      var bnx = b.vx / bSpd;
      var bny = b.vy / bSpd;
      var rx = p.x - b.x;
      var ry = p.y - b.y;
      var proj = rx * bnx + ry * bny;
      if (proj > -12 && proj < bSpd * 0.55) {
        var lat = rx * (-bny) + ry * bnx;
        var latAbs = Math.abs(lat);
        var dangerLat = p.radius + b.radius + 36;
        if (latAbs < dangerLat) {
          var side = lat >= 0 ? 1 : -1;
          var bw = ((dangerLat - latAbs) / dangerLat) * 3.0;
          ax += (-bny) * side * bw;
          ay += (bnx) * side * bw;
        }
      }
    }

    // 3) Soft wall repulsion so auto-dodge never traps player in a corner
    if (p.x < 54) ax += (54 - p.x) / 30;
    else if (p.x > W - 54) ax -= (p.x - (W - 54)) / 30;
    if (p.y < 118) ay += (118 - p.y) / 30;
    else if (p.y > H - 54) ay -= (p.y - (H - 54)) / 30;

    return { x: ax, y: ay };
  }

  var state = {
    phase: 'ready', // ready | playing | draft | revive | dead | won
    adPaused: false,
    runIndex: Math.max(1, loadMetaRunCount() + 1),
    forcedRunIndex: null,
    // ROUND 5.7: daily challenge run state (inactive in normal mode)
    daily: { active: false, dateStr: '', ruleId: '', seed: 0, score: 0, scoreBase: 0, rewardSec: -1, rewardState: '', isBest: false,
      // ROUND 5.7b: personal tier + opt-in hard layer for this run
      tier: 0, hard: false, hardRuleId: '', isHardBest: false,
      bossId: '', bossFormId: '' },
    // ROUND 5.9: collection pacing snapshot for this run. poolSegment =
    // highest pool segment available to this run's drafts (3 = full pool;
    // forced/calibration/Golden runs always snapshot 3). pacingFx = the
    // weight-level pacing effects (pity / resonance weighting) apply.
    // segAtStart/segOpened drive the settlement segment-open announcement.
    poolSegment: 3,
    pacingFx: false,
    segAtStart: 1,
    segOpened: 0,
    tasksNewDone: [],
    // ROUND 5.10b (3A): dodge-bank seconds ACTUALLY credited at this run's
    // settlement for newly completed daily tasks (0 = none / capped out)
    taskRewardSec: 0,
    // ROUND 5.8: per-run mutator (normal mode) + next-run preview + opening briefing
    runMutator: { ruleId: '' },
    nextMutatorPreviewId: '',
    runBrief: { pending: false, mutId: '', prevMutId: '', expiresAtMs: 0, visible: false,
      bossId: '', formId: '', prevBossId: '', prevFormId: '', daily: false },
    bossId: 'colossus',
    naturalBossDraw: false,
    bossForm: { formId: 'summon' },
    nextBossPreview: null,
    // ROUND 5.12a: this run's monster roster (null = full roster on the
    // base timetable: forced/calibration/Golden runs without the debug
    // roster seed) + per-run pattern-monster event counters (telemetry for
    // calibration profiles; read via __g03 state()/debug.monsterEvents()).
    roster: null,
    rosterSeed: 0,
    monsterFx: { runnerSpawned: 0, runnerKilled: 0, runnerEscaped: 0, minerStrikes: 0, minerHits: 0 },
    bossKilled: false,
    lastSettlement: null, // ROUND 5.7: snapshot for the share card (both modes)
    exemptionRunIndex: Math.max(1, (profile.completedRuns || 0) + 1),
    runSettled: false,
    character: 'flame',
    seed: initialSeed,
    seedPinned: initialSeedExplicit, // ROUND 5.8: pinned seed wins over per-run randomization
    time: 0,
    timeScale: 1,
    level: 1,
    xp: 0,
    xpNext: 16,
    kills: 0,
    runGemsCollected: 0,
    endGemsBase: 0,
    endGemsFinal: 0,
    doubleAdUsed: false,
    revivesUsed: 0,
    runObtainedIds: [],
    runObtainedWeapons: [],
    runDiscoveries: [],
    legacyApplied: null,
    runCodex: {
      seen: {},
      kills: {},
      buffsGot: {},
      buffPicks: {},
      weaponsGot: {},
      weaponPicks: {},
      affixesSeen: {},
      awakenings: {},
      resonances: {}
    },
    codexBanner: {
      queue: [],
      text: '',
      timer: 0,
      dur: 0.95
    },
    dodge: {
      active: false,
      usedThisRun: 0,
      freeBonusTimer: 0,
      saveAccum: 0
    },
    dash: {
      dashing: false,
      timer: 0,
      cooldownLeft: 0,
      cooldownMax: DASH_CONFIG.baseCooldown,
      dirX: 0,
      dirY: -1,
      surgeTimer: 0,
      surgeActive: false,
      countThisRun: 0,
      openingHintTimer: 0,
      openingHintShown: false,
      pressedUntilMs: 0,
      readyPulseUntilMs: 0,
      lastDodgeFloatT: -10, // ROUND 5.6b: sim time of the last 「闪避！」 floater (rate limit)
      dodgeFloatCount: 0,   // ROUND 5.6b: floaters emitted this run (smoke readout)
      ghostsSpawned: 0      // ROUND 5.6b: gold afterimages emitted this run (smoke readout)
    },
    // ROUND 5.6b: dash slow-mo teaching lesson state (per-run; profile flags in profile.teach)
    teachDash: {
      armed: false,        // Computed at startRun: natural run + unlearned + attempts left
      phase: 'idle',       // idle | prompt | done
      slowmo: false,       // True while the 0.25x feed dilation is engaged
      cx: 0, cy: 0, ringR: 0, // Teaching ring geometry (copied from the encirclement)
      startedAt: 0,        // Sim time the lesson began
      dashUsed: false,     // Player dashed at least once during the lesson
      dashEndAt: -1,       // Sim time the lesson dash ended (-1 while still dashing)
      wasInside: false,    // Latched once the player is inside the ring line
      prevDist: 0,         // Player distance last step (crossing-step detection)
      invulnFloatShown: false, // 「无敌！」 floater emitted (this lesson)
      resolved: ''         // '' | 'dash' | 'walk' | 'timeout' | 'ended'
    },
    // ROUND 5.6c: curriculum teaching runtime (per-run; account flags live in
    // profile.teach). gemMarks holds presentation-only refs to the first 3 xp
    // gems of the account's first run (never serialized into sim snapshots).
    teachFx: {
      toastQueue: [],       // [{id, text, dur}] pending one-time hints
      toastActiveId: '',    // currently displayed toast id ('' = none)
      toastExpiresAtMs: 0,  // wall-clock expiry of the active toast
      toastPending: {},     // id -> true once queued (dedupe before display)
      gemMarks: [],         // [{g, t0}] first-run highlighted gems (live refs)
      gemMarksMade: 0,      // cumulative marks this run (cap is on the count, not live refs)
      gemToastQueued: false,
      eliteObserved: false, // T-09 observer latch (this run)
      settlementTeachCounted: false // T-12 once-per-settlement guard
    },
    onboarding: { open: false, mode: null }, // ROUND54: first-entry guide layer (holds sim while open)
    drafts: 0,
    pendingDrafts: 0,
    draftOptions: [],
    draftRecycled: [],
    forcedOptionId: null,
    lastPick: null,

    player: {
      x: W * 0.5,
      y: H * 0.52,
      vx: 0,
      vy: 0,
      faceX: 0,
      faceY: -1,
      faceAngle: -Math.PI * 0.5,
      __damp: {},
      hp: 100,
      maxHp: 100,
      shield: 0,
      radius: 14,
      invuln: 0,
      fireCd: 0,
      beeFireCd: 0.42,
      beeHeat: 0,
      beeIdleTimer: 0,
      beeBarrelAngle: 0,
      beeAimAngle: 0,
      duetFireCd: 0.25,
      duetLastSide: 0,
      duetStacks: 0,
      duetIdleTimer: 0,
      duetAimAngle: -Math.PI * 0.5,
      popcornFireCd: 0.35,
      popcornAimAngle: -Math.PI * 0.5,
      cloudlineFireCd: 0.45,
      cloudlineAimAngle: -Math.PI * 0.5,
      voltFireCd: 0.30,
      voltCharge: 0,
      voltAimAngle: -Math.PI * 0.5,
      bbqFireCd: 0.45,
      bbqAimAngle: -Math.PI * 0.5,
      scatterFireCd: 0.50,
      scatterAimAngle: -Math.PI * 0.5,
      rollcallFireCd: 0.25,
      rollcallTargetId: -1,
      rollcallAimAngle: -Math.PI * 0.5,
      onelineTickCd: 0.10,
      onelineTargetId: -1,
      onelineFocus: 0,
      onelineAimAngle: -Math.PI * 0.5,
      onelineActive: false,
      onelineEndX: 0,
      onelineEndY: 0,
      onelineSfxCd: 0,
      slashCd: 0,
      orbitAngle: 0,
      orbitRadius: 40,
      stompDist: 0,
      trailTimer: 0,
      ghostTimer: 0, // ROUND 5.6b: dash gold-afterimage emitter timer
      turretRespawnTimer: 0,
      treeRespawnTimer: 0,
      // Stage C weapon state (reaper, sidekick, mines, springs, building respawn timers)
      reaperFireCd: 0.35,
      reaperSide: 1,
      reaperAimAngle: -Math.PI * 0.5,
      sidekickX: W * 0.5 + 32,
      sidekickY: H * 0.52 - 20,
      sidekickAngle: 0,
      sidekickFireCd: 0.25,
      sidekickAimAngle: -Math.PI * 0.5,
      sidekickInit: false,
      mineLayCd: 1.20,
      springDeployCd: 4.0,
      buildRespawn: { tesla: 0, mortar: 0, vacuum: 0, bombtower: 0, barracks: 0, wall: 0 },
      // Tweened visual feedback properties (§11.2)
      animScaleX: 1,
      animScaleY: 1,
      animJumpY: 0,
      animFlash: 0,
      animFlashColor: '#FFFFFF'
    },

    buffs: {},
    weapons: {},
    awakenings: {},
    awakeningFx: {
      frenzyActive: false,
      frenzyTimer: 0,
      frenzyCooldown: 0,
      frenzyFireAccum: 0,
      frenzySinceLastShot: 99,
      frenzyFiredEver: false,
      motherShotCount: 0,
      motherSplits: 0,
      speedHighTime: 0,
      speedDecoyCd: 0,
      overflowCount: 0,
      echoTriggers: 0
    },
    resonances: createEmptyResonances(),
    resonanceFx: createEmptyResonanceFx(),
    rareFx: createEmptyRareFx(),
    pendingSlashes: [],
    weaponFx: {
      heat: 0,
      sidekickTargetDist: 0,
      dmgByWeapon: {},
      halfmoonReturnHits: 0,
      turretRootBonus: 0,
      turretLastShotDmg: 0,
      moneytreeHp: 0,
      moneytreeFruits: 0,
      satelliteRadius: 40,
      duetStacks: 0,
      voltCharge: 0,
      onelineFocus: 0,
      markedTargetId: -1,
      markedHp: 0,
      markedMaxHp: 0,
      bbqBurnDmg: 0,
      reaperExecutes: 0,
      teslaEliteStrikes: 0,
      mortarShots: 0,
      springLaunches: 0,
      bombtowerBlasts: 0,
      bombtowerBlastDmg: 0,
      minionsAlive: 0,
      wallBlocks: 0,
      wallHpLost: 0,
      wallHp: 0
    },
    stats: {
      damage: 12,
      fireRate: 2.2,
      projectiles: 1,
      projSpeed: 560,
      projSize: 5,
      moveSpeed: 235,
      pickupRadius: 46,
      regen: 0,
      critChance: 0.05,
      critMul: 2.0,
      knockback: 60,
      pierce: 0,
      splash: 0,
      orbit: 0,
      contactDmg: 0,
      slash: 0
    },

    deployStats: {
      turretShots: 0
    },

    director: {
      paused: false,
      packTimer: 0.25,
      debutDone: {},
      debutMixReadyAt: {},
      eliteSpawned: false,
      bossSpawned: false,
      actShown: 0,        // ROUND 5.6: highest act banner already fired (1..3)
      eliteEventDone: false, // ROUND 5.6: 1:30 elite event materialized
      eliteEventQueued: false, // ROUND 5.6: event elite warning queued, awaiting materialization
      bossWarned: false,  // ROUND 5.6: boss -3s pre-warning fired
      pendingBossPoint: null,
      encirclementDone: false,
      encirclementCount: 0,
      encirclementTime: -1,
      encirclementCx: 0, // ROUND 5.6b: teaching ring geometry for the dash lesson
      encirclementCy: 0,
      encirclementR: 0,
      bannerText: '',
      bannerSub: '',
      bannerColor: '#FFD23C',
      bannerColor2: null,
      bannerTimer: 0,
      bannerScale: 1,
      bannerUseDom: false
    },

    qualBanner: {
      active: false,
      icon: '',
      name: '',
      label: '',
      color: '#FFD23C',
      timer: 0,
      maxDur: 1.15,
      expiresAtMs: 0,
      count: 0,
      lastEvent: null
    },

    // ROUND 5.6: three-act structure — current act + arena palette lerp state.
    // Palette targets are background-only (floor fill / grid tint / faint color
    // wash); entities are never recolored, so family colors stay readable.
    acts: {
      current: 1,
      // current lerped values: floor [r,g,b], grid [r,g,b], wash [r,g,b,alpha]
      floor: [22, 17, 12],
      grid: [255, 224, 180],
      wash: [0, 0, 0, 0],
      // palette transition state: snapshot + progress over ACT_LERP_SEC
      lerpFrom: null,
      lerpT: 1,
      paletteAct: 1,
      // ROUND 5.8: act banner queued while a draft covers the screen;
      // replayed in full by syncPresentationTimers once combat is visible
      pendingBanner: 0,
      // ROUND 5.8 (Codex recheck): an act banner already on screen when a
      // non-act banner takes the slot is stashed here with its remaining
      // time and restored once the interrupting banner expires
      stashedActBanner: null
    },

    // ROUND 5.6: boss event-ification telemetry (warning / entrance slam /
    // signature summon count / named HP bar visibility).
    bossEvent: {
      warnedAt: -1,
      entranceAt: -1,
      entranceSlam: false,
      summons: 0,
      charges: 0,
      rings: 0,
      bandStrikes: 0,
      bandHits: 0,
      ashStrikes: 0,
      ashHits: 0,
      ashHpLost: 0,
      ashSkips: 0,
      pressureLeaks: 0,
      owlStrikes: 0,
      owlHits: 0,
      owlHpLost: 0,
      owlCancels: 0,
      lizardCasts: 0,
      lizardStrikes: 0,
      lizardHits: 0,
      lizardHpLost: 0,
      lizardFallbacks: 0,
      lizardSkips: 0,
      lizardCancels: 0,
      lizardLastCancelReason: '',
      antelopeCasts: 0,
      antelopeStrikes: 0,
      antelopeHits: 0,
      antelopeHpLost: 0,
      antelopeSingleP2: 0,
      antelopeSkips: 0,
      antelopeCancels: 0,
      antelopeLastCancelReason: '',
      barVisible: false,
      phase2SlowMo: 0 // ROUND 5.11: phase-2 moment slow-mo engagements
    },

    // Juice: trauma² screen shake + hitstop/slow-mo + edge pulse (§11.2, §2.6 zero full-screen flash, ROUND52 §2)
    juice: {
      trauma: 0,
      shakeX: 0,
      shakeY: 0,
      hitstop: 0,
      slowMoTimer: 0,
      slowMoScale: 1,
      slowMoStartMs: 0,
      slowMoExpiresAtMs: 0,
      lastFrameFeedMs: 0,
      edgeAlpha: 0,
      edgeColor: '#FFD23C',
      edgeColor2: null,
      lastEdgePulseTime: -10
    },

    // FX telemetry counters
    fx: {
      particles: 0,
      dmgNums: 0,
      dmgNumMerges: 0,
      dmgColorsSeen: {},
      edgePulseCount: 0,
      shakes: 0,
      levelUps: 0,
      spawnFx: 0,
      buffFx: 0,
      banners: 0,
      lastBanner: null,
      weaponFlyCount: 0,
      lastWeaponFly: null,
      weaponBurstCount: 0,
      lastWeaponBurst: null,
      weaponRepeatPickCount: 0,
      weaponBounceCount: 0,
      weaponBounceId: null,
      weaponBounceUntilMs: 0,
      lastWeaponBounce: null,
      lastWeaponFloatText: '',
      qualCelebrations: 0,
      lastQualCelebration: null
    },

    // Input state (Tap-to-move core + WASD/Arrows)
    input: {
      mode: 'tap',
      keys: {},
      pointerId: null,
      pointerDown: false,
      isHoldingDrag: false,
      emergencyStopGesture: false,
      downX: 0,
      downY: 0,
      targetActive: false,
      targetX: 0,
      targetY: 0,
      lastTapDirX: 0,
      lastTapDirY: -1,
      hasLastTapDir: false,
      markerPulse: 0,
      markerPop: 0,
      stopFlashX: 0,
      stopFlashY: 0,
      stopFlashTimer: 0,
      swallowUntilMs: 0
    },

    // Perf telemetry
    perf: {
      fps: 60,
      frameMs: 16.6,
      smoothDt: 16.6
    },

    hudDirty: true
  };

  function xpForLevel(lvl) {
    return 16 + (lvl - 1) * 7;
  }

  function getSizeSteps() {
    return state.buffs.giant || 0;
  }

  function getDominantFamily() {
    var totals = {};
    var bestFam = null;
    var bestCount = 0;
    var keys = Object.keys(state.buffs);
    for (var i = 0; i < keys.length; i++) {
      var id = keys[i];
      var cnt = state.buffs[id] || 0;
      if (cnt <= 0) continue;
      var def = BUFF_BY_ID[id];
      if (!def || !FAMILIES[def.family]) continue;
      totals[def.family] = (totals[def.family] || 0) + cnt;
      if (totals[def.family] > bestCount) {
        bestCount = totals[def.family];
        bestFam = def.family;
      }
    }
    return bestFam;
  }

  function recalcStats(healDelta) {
    var ch = CHARACTERS[state.character] || CHARACTERS.flame;
    var b = state.buffs;
    var dailyMods = getActiveRuleMods(); // ROUND 5.7 daily rule / ROUND 5.8 run mutator; null = identity
    var giantStacks = b.giant || 0;
    var masteryLv = getCharMasteryLevel(state.character);
    var masteryMul = 1 + masteryLv * 0.01; // +1% dmg & +1% maxHp per run, hard cap +10% (§4)

    var dmg = BASE_WEAPON.damage * ch.dmgMul * masteryMul;
    dmg *= Math.pow(1.25, b.power_core || 0);
    dmg *= Math.pow(1.15, b.big_bullet || 0);
    dmg *= Math.pow(0.90, b.overclock || 0);

    var fr = BASE_WEAPON.fireRate * ch.fireRateMul;
    fr *= Math.pow(1.25, b.rapid_mod || 0);
    fr *= Math.pow(1.18, b.gale_burst || 0);
    fr *= Math.pow(1.45, b.overclock || 0);

    var projs = BASE_WEAPON.projectiles + (b.splitter || 0);
    var pSpeed = BASE_WEAPON.projSpeed * Math.pow(1.25, b.accel_coil || 0);
    var pSize = BASE_WEAPON.projSize * Math.pow(1.40, b.big_bullet || 0);
    var pierce = BASE_WEAPON.pierce + (b.pierce_tip || 0);

    var critChance = Math.min(0.95, BASE_WEAPON.critChance + (b.crit_lens || 0) * 0.20);
    var critMul = (b.crit_lens || 0) > 0 ? (2.5 + ((b.crit_lens || 0) - 1) * 0.25) : BASE_WEAPON.critMul;

    var spd = BASE_PLAYER.moveSpeed * ch.speedMul;
    spd *= Math.pow(1.08, b.gale_burst || 0);
    spd *= Math.pow(1.12, b.light_frame || 0);
    spd *= Math.pow(1.08, b.mag_sprint || 0);
    spd *= Math.max(0.75, 1 - 0.03 * giantStacks);

    var pickup = BASE_PLAYER.pickupRadius * ch.pickupMul;
    pickup *= Math.pow(1.25, b.mag_sprint || 0);
    pickup *= Math.pow(1.50, b.magnet_field || 0);
    pickup *= (1 + 0.15 * giantStacks);

    var kb = BASE_WEAPON.knockback;
    kb *= Math.pow(1.80, b.shockwave || 0);
    kb *= (1 + 0.35 * giantStacks);

    var baseHpRaw = BASE_PLAYER.maxHp + ch.hpBonus + (b.armor_plate || 0) * 25 + (b.regen_armor || 0) * 15;
    var newMaxHp = Math.round(baseHpRaw * masteryMul * (dailyMods && dailyMods.maxHpMul ? dailyMods.maxHpMul : 1));
    var oldMaxHp = state.player.maxHp;
    state.player.maxHp = newMaxHp;
    if (healDelta && healDelta > 0) {
      var missingHp = Math.max(0, newMaxHp - state.player.hp);
      var ovHeal = Math.max(0, healDelta - missingHp);
      state.player.hp = Math.min(newMaxHp, state.player.hp + healDelta);
      if (state.awakenings.vital && ovHeal > 0) {
        state.player.shield = Math.min(30, (state.player.shield || 0) + ovHeal);
      }
    } else if (newMaxHp > oldMaxHp) {
      state.player.hp = Math.min(newMaxHp, state.player.hp + (newMaxHp - oldMaxHp));
    }

    // Vital awakening (溢盾): +10% move speed while shield > 0 (ROUND4 §4.1)
    if (state.awakenings.vital && state.player.shield > 0) {
      spd *= 1.10;
    }

    // Rare rule rb_greed (贪婪磁场): full-map pickup radius, moveSpeed -10% (ROUND5 §2.1)
    if ((b.rb_greed || 0) > 0) {
      spd *= 0.90;
      pickup = Math.max(pickup, GREED_FULL_MAP_PICKUP_RADIUS);
    }

    // Resonance res_overdrive (狂暴引擎): +3% fireRate per stack (cap 10), >=5 stacks -> +15% dmg (ROUND5 §1.1)
    if (state.resonances.res_overdrive && state.resonanceFx.overdriveStacks > 0) {
      fr *= (1 + 0.03 * state.resonanceFx.overdriveStacks);
      if (state.resonanceFx.overdriveStacks >= 5) {
        dmg *= 1.15;
      }
    }

    // Dash buff dash_surge (破风余势): +15% fireRate per stack for 1.5s after dash ends (ROUND51 §2)
    if (state.dash && state.dash.surgeActive && (b.dash_surge || 0) > 0) {
      fr *= (1 + (b.dash_surge || 0) * DASH_CONFIG.surgeBonusPerStack);
    }

    // Resonance res_bloodfury (血怒): HP < 40% -> +3% dmg per attack total stack; HP >= 40% inactive (ROUND5 §1.1)
    var bfMul = 1.0;
    if (state.resonances.res_bloodfury && state.player.maxHp > 0 && state.player.hp < state.player.maxHp * 0.40) {
      var atkFamStacks = computeFamilyStacks().attack || 0;
      bfMul = 1 + 0.03 * atkFamStacks;
      dmg *= bfMul;
    }
    state.resonanceFx.bloodfuryDmgMul = Number(bfMul.toFixed(3));

    // Resonance res_tailwind (疾风弹道): positive move speed bonus converts proportionally to projSpeed & range (ROUND5 §1.1)
    var tailwindMul = state.resonances.res_tailwind ? Math.max(1.0, spd / BASE_PLAYER.moveSpeed) : 1.0;
    pSpeed *= tailwindMul;
    state.resonanceFx.tailwindRate = Number(tailwindMul.toFixed(3));

    // Resonance res_tempo (共振节拍): update effective shockwave pulse interval
    var tempoFrRatio = Math.max(1.0, fr / BASE_WEAPON.fireRate);
    state.resonanceFx.tempoInterval = Number((3.2 / tempoFrRatio).toFixed(3));

    // ROUND 5.7/5.8 rule player-side modifiers (daily rule or run mutator)
    if (dailyMods) {
      if (dailyMods.dmgMul) dmg *= dailyMods.dmgMul;
      if (dailyMods.fireRateMul) fr *= dailyMods.fireRateMul;
      if (dailyMods.moveSpeedMul) spd *= dailyMods.moveSpeedMul;
      if (dailyMods.pickupMul) pickup *= dailyMods.pickupMul;
    }

    var prevPlayerRadius = state.player.radius;
    state.player.radius = Number((BASE_PLAYER.radius * Math.pow(1.22, giantStacks)).toFixed(2));
    if (Math.abs(state.player.radius - prevPlayerRadius) > 1e-6 &&
        (state.phase === 'playing' || state.phase === 'draft')) {
      onLizardPlayerRadiusChanged();
      onAntelopePlayerRadiusChanged();
    }

    var st = state.stats;
    st.damage = Number(dmg.toFixed(2));
    st.fireRate = Number(fr.toFixed(3));
    st.projectiles = projs;
    st.projSpeed = Number(pSpeed.toFixed(1));
    st.projSize = Number(pSize.toFixed(2));
    st.moveSpeed = Number(spd.toFixed(2));
    st.pickupRadius = Number(pickup.toFixed(2));
    st.regen = Number(((b.regen_armor || 0) * 0.8 + (dailyMods && dailyMods.regenBonus ? dailyMods.regenBonus : 0)).toFixed(2));
    st.critChance = Number(critChance.toFixed(3));
    st.critMul = Number(critMul.toFixed(2));
    st.knockback = Number(kb.toFixed(1));
    st.pierce = pierce;
    st.splash = b.blast_core || 0;
    st.orbit = b.orbit_blade || 0;
    st.contactDmg = giantStacks * 18;
    st.slash = b.arc_slash || 0;

    state.hudDirty = true;
  }

  // =========================================================================
  // 7B. WEAPON OWNERSHIP, AFFIX ENGINE & STATUS HELPERS (ROUND4 §1.2-§1.4)
  // =========================================================================
  function getDistinctWeaponCount() {
    var keys = Object.keys(state.weapons);
    var c = 0;
    for (var i = 0; i < keys.length; i++) {
      if (state.weapons[keys[i]] && state.weapons[keys[i]].stacks > 0) c++;
    }
    return c;
  }

  function hasMeleeWeapon() {
    var keys = Object.keys(state.weapons);
    for (var i = 0; i < keys.length; i++) {
      var wid = keys[i];
      if (state.weapons[wid] && state.weapons[wid].stacks > 0 && WEAPON_BY_ID[wid] && WEAPON_BY_ID[wid].family === 'melee') {
        return true;
      }
    }
    return false;
  }

  function getEligibleAffixesForWeapon(weaponId) {
    var w = WEAPON_BY_ID[weaponId];
    if (!w) return [];
    var out = [];
    for (var i = 0; i < AFFIXES.length; i++) {
      var af = AFFIXES[i];
      if (poolSegmentOf('affix', af.id) > state.poolSegment) continue; // ROUND 5.9 segment gate
      if (af.appliesTo === 'all') {
        out.push(af);
      } else if (af.appliesTo === 'projectile' && w.appliesFlags && w.appliesFlags.projectile) {
        out.push(af);
      } else if (af.appliesTo === 'ranged' && w.appliesFlags && w.appliesFlags.ranged) {
        out.push(af);
      }
    }
    return out;
  }

  function rollWeaponAffix(weaponId) {
    var pool = getEligibleAffixesForWeapon(weaponId);
    if (pool.length === 0) return null;
    var idx = Math.floor(simRng() * pool.length);
    var af = pool[idx];
    if (af) recordAffixSeen(af.id);
    return af ? af.id : null;
  }

  function getWeaponStackDmgMul(stacks) {
    var s = Math.max(1, stacks || 1);
    return 1 + (s - 1) * 0.30; // +30% per stack above 1 (cap 3 stacks = 1.60x)
  }

  function getWeaponBuildHpMul(stacks) {
    var s = Math.max(1, stacks || 1);
    return 1 + (s - 1) * 0.25; // +25% build HP per stack above 1
  }

  function getWeaponAffixMods(weaponId) {
    var wState = state.weapons[weaponId];
    var afId = wState ? wState.affix : null;
    var rawStaticDmgBonus = 0;
    var fireRateMul = 1.0;
    var extraProj = 0;
    var extraPierce = 0;
    var rangeMul = 1.0;
    var extraCrit = 0;
    var hasEmber = false;

    if (afId === 'af_split') {
      extraProj = 1;
      rawStaticDmgBonus -= 0.15;
    } else if (afId === 'af_rapid') {
      fireRateMul = 1.20;
      rawStaticDmgBonus -= 0.10;
    } else if (afId === 'af_heavy') {
      rawStaticDmgBonus += 0.25;
      fireRateMul = 0.88;
    } else if (afId === 'af_pierce') {
      extraPierce = 1;
      fireRateMul = 0.90;
    } else if (afId === 'af_ember') {
      hasEmber = true;
    } else if (afId === 'af_long') {
      rangeMul = 1.25;
      rawStaticDmgBonus -= 0.08;
    } else if (afId === 'af_echo') {
      rawStaticDmgBonus += 0.12;
    } else if (afId === 'af_eagle') {
      extraCrit = 0.20;
    }

    // Other owned weapons with af_echo grant +5% dmg to this weapon (only applies to the 23 weapons)
    if (WEAPON_BY_ID[weaponId]) {
      var wKeys = Object.keys(state.weapons);
      for (var i = 0; i < wKeys.length; i++) {
        var otherId = wKeys[i];
        if (otherId === weaponId) continue;
        var ow = state.weapons[otherId];
        if (ow && ow.stacks > 0 && ow.affix === 'af_echo') {
          rawStaticDmgBonus += 0.05;
        }
      }
    }

    var cappedStaticBonus = Math.min(WEAPON_AFFIX_DMG_CAP, rawStaticDmgBonus);
    // Resonance res_tailwind & res_overdrive weapon multipliers (ROUND5 §1.1)
    var wDefForRes = WEAPON_BY_ID[weaponId];
    if (state.resonances.res_tailwind && wDefForRes && (wDefForRes.family === 'gun' || wDefForRes.family === 'summon')) {
      rangeMul *= getTailwindRangeMul();
    }
    if (state.resonances.res_overdrive && state.resonanceFx.overdriveStacks > 0 && (!wDefForRes || wDefForRes.family !== 'build')) {
      fireRateMul *= getOverdriveFireRateMul();
    }
    if (state.dash && state.dash.surgeActive && (state.buffs.dash_surge || 0) > 0 && (!wDefForRes || wDefForRes.family !== 'build')) {
      fireRateMul *= (1 + (state.buffs.dash_surge || 0) * DASH_CONFIG.surgeBonusPerStack);
    }
    return {
      affixId: afId,
      rawStaticDmgBonus: rawStaticDmgBonus,
      staticDmgMul: Math.max(0.25, 1 + cappedStaticBonus),
      fireRateMul: fireRateMul,
      extraProj: extraProj,
      extraPierce: extraPierce,
      rangeMul: rangeMul,
      extraCrit: extraCrit,
      hasEmber: hasEmber
    };
  }

  function evalSynergyAffixMultiplier(weaponId, enemy) {
    var wDef = WEAPON_BY_ID[weaponId];
    var wState = state.weapons[weaponId];
    if (!wDef || !wState || !wState.affix || !enemy) return 1.0;
    var af = AFFIX_BY_ID[wState.affix];
    if (!af || af.kind !== 'synergy') return 1.0;

    var matched = false;
    if (af.id === 'af_scorch') matched = enemy.burnTimer > 0;
    else if (af.id === 'af_overload') matched = enemy.shockTimer > 0;
    else if (af.id === 'af_execute') matched = enemy.markTimer > 0;
    else if (af.id === 'af_shatter') matched = enemy.unbalanceTimer > 0;
    else if (af.id === 'af_hunter') matched = !!enemy.isElite;
    else if (af.id === 'af_giant') matched = enemy.type === 'boss';
    else if (af.id === 'af_first') matched = enemy.hp >= enemy.maxHp - 0.01;
    else if (af.id === 'af_reap') matched = enemy.hp < enemy.maxHp * 0.30;

    if (!matched) return 1.0;

    var mods = getWeaponAffixMods(weaponId);
    var synBonus = af.val * (wDef.affixCoef || 1.0);
    var cappedStatic = Math.min(WEAPON_AFFIX_DMG_CAP, mods.rawStaticDmgBonus);
    var cappedTotal = Math.min(WEAPON_AFFIX_DMG_CAP, mods.rawStaticDmgBonus + synBonus);
    return Math.max(0.25, 1 + cappedTotal) / Math.max(0.25, 1 + cappedStatic);
  }

  function grantWeaponInternal(weaponId, opts) {
    opts = opts || {};
    var wDef = WEAPON_BY_ID[weaponId];
    if (!wDef) return false;
    var existing = state.weapons[weaponId];
    if (existing && existing.stacks > 0) {
      if (existing.stacks >= WEAPON_MAX_STACKS) return false;
      existing.stacks += 1;
      if (wDef.legacyBuffId) {
        state.buffs[wDef.legacyBuffId] = existing.stacks;
      }
      recordWeaponObtained(weaponId, !!opts.isFromRunPick);
      if (wDef.legacyBuffId) recordBuffObtained(wDef.legacyBuffId, !!opts.isFromRunPick);
      return true;
    }

    if (!opts.ignoreDistinctCap && getDistinctWeaponCount() >= WEAPON_MAX_DISTINCT) {
      return false;
    }

    var affix = null;
    if (opts.presetAffix && AFFIX_BY_ID[opts.presetAffix]) {
      affix = opts.presetAffix;
      recordAffixSeen(affix);
    } else {
      affix = rollWeaponAffix(weaponId);
    }

    state.weapons[weaponId] = { stacks: 1, affix: affix };
    if (wDef.legacyBuffId) {
      state.buffs[wDef.legacyBuffId] = 1;
    }
    recordWeaponObtained(weaponId, !!opts.isFromRunPick);
    if (wDef.legacyBuffId) recordBuffObtained(wDef.legacyBuffId, !!opts.isFromRunPick);
    return true;
  }

  function isWeaponEligibleForDraft(weaponId, isForced) {
    var wDef = WEAPON_BY_ID[weaponId];
    if (!wDef) return false;
    if (!isForced && !wDef.implemented) return false;
    var owned = state.weapons[weaponId];
    if (owned && owned.stacks > 0) {
      return owned.stacks < WEAPON_MAX_STACKS;
    }
    return getDistinctWeaponCount() < WEAPON_MAX_DISTINCT;
  }

  function applyEnemyStatus(enemy, statusType, duration, opts) {
    if (!enemy || duration <= 0) return;
    opts = opts || {};
    if (statusType === 'burn') {
      enemy.burnTimer = Math.max(enemy.burnTimer, duration);
      if (typeof opts.dps === 'number' && opts.dps > enemy.burnDps) {
        enemy.burnDps = opts.dps;
      }
      if (opts.weaponId) enemy.burnWeaponId = opts.weaponId;
    } else if (statusType === 'shock') {
      enemy.shockTimer = Math.max(enemy.shockTimer, duration);
    } else if (statusType === 'mark') {
      enemy.markTimer = Math.max(enemy.markTimer, duration);
    } else if (statusType === 'unbalance') {
      enemy.unbalanceTimer = Math.max(enemy.unbalanceTimer, duration);
      if (enemy.owl) cancelOwlGroup(enemy);
      if (enemy.lizard) {
        cancelLizardGaze(enemy, 'unbalance');
        enemy.lizard.nextGroup = Math.max(enemy.lizard.nextGroup, BOSS_BY_ID.shade_lizard.restartDelay);
      }
      if (enemy.antelope) {
        cancelAntelopeStamp(enemy, 'unbalance');
        enemy.antelope.nextGroup = Math.max(enemy.antelope.nextGroup, BOSS_BY_ID.wind_antelope.restartDelay);
      }
    }
  }

  // =========================================================================
  // 7C. FAMILY AWAKENINGS ENGINE (ROUND4-ORDER §4.1)
  // Trigger rule: buff family TOTAL stacks in current run >= 3 (once/family/run, permanent)
  // =========================================================================
  function computeFamilyStacks() {
    var out = {};
    for (var fi = 0; fi < FAMILY_ORDER.length; fi++) {
      out[FAMILY_ORDER[fi]] = 0;
    }
    for (var i = 0; i < BUFFS.length; i++) {
      var b = BUFFS[i];
      var cnt = state.buffs[b.id] || 0;
      if (cnt > 0 && out[b.family] !== undefined) {
        out[b.family] += cnt;
      }
    }
    return out;
  }

  function getBuildAwakeningDmgMul() {
    if (!state.awakenings.build) return 1.0;
    var fStacks = computeFamilyStacks().build || 0;
    var ownedBuilds = 0;
    var wKeys = Object.keys(state.weapons);
    for (var i = 0; i < wKeys.length; i++) {
      var wid = wKeys[i];
      if (state.weapons[wid] && state.weapons[wid].stacks > 0 && WEAPON_BY_ID[wid] && WEAPON_BY_ID[wid].family === 'build') {
        ownedBuilds++;
      }
    }
    return 1 + 0.10 * (fStacks + ownedBuilds);
  }

  function getBuildRedeployMul() {
    return state.awakenings.build ? 0.70 : 1.0;
  }

  function notifyPlayerFired() {
    var afx = state.awakeningFx;
    var gap = afx.frenzySinceLastShot;
    if (state.awakenings.firerate && !afx.frenzyActive && afx.frenzyCooldown <= 0) {
      if (afx.frenzyFiredEver) {
        var fireInterval = 1 / Math.max(0.5, state.stats.fireRate);
        if (gap > fireInterval + 0.10) {
          afx.frenzyFireAccum = 0;
        } else {
          afx.frenzyFireAccum += gap;
        }
      } else {
        afx.frenzyFireAccum = 0;
      }
      if (afx.frenzyFireAccum >= 2.5) {
        afx.frenzyActive = true;
        afx.frenzyTimer = 4.0;
        afx.frenzyFireAccum = 0;
        var p = state.player;
        spawnRingFx(p.x, p.y, 70, '#FFD23C', 0.32, 4, 'ring');
        AudioEngine.playSfx('buff_firerate', 2);
      }
    }
    afx.frenzySinceLastShot = 0;
    afx.frenzyFiredEver = true;
  }

  function healPlayer(amount) {
    if (amount <= 0) return 0;
    var p = state.player;
    var hadShield = p.shield > 0;
    var wasBloodfury = isBloodfuryActive();
    var missing = Math.max(0, p.maxHp - p.hp);
    var healed = Math.min(missing, amount);
    var overflow = Math.max(0, amount - healed);
    if (healed > 0) {
      p.hp = Math.min(p.maxHp, p.hp + healed);
      state.hudDirty = true;
    }
    if (state.awakenings.vital && overflow > 0) {
      var prevShield = p.shield;
      p.shield = Math.min(30, p.shield + overflow);
      if (p.shield !== prevShield) state.hudDirty = true;
    }
    if ((p.shield > 0) !== hadShield || isBloodfuryActive() !== wasBloodfury) {
      recalcStats(0);
    }
    return healed;
  }

  // Single source of truth for weapon mechanic one-liner (shared by Codex, Tier 1 Draft Card, Settlement Discoveries; ROUND52 §1/§4)
  function getWeaponCodexIntro(wDef) {
    if (!wDef) return '';
    return wDef.shortMech || wDef.desc || '';
  }

  function isWeaponCollectedInCodex(weaponId) {
    if (!weaponId) return false;
    var inProfile = !!(profile && profile.codex && profile.codex.weapons && profile.codex.weapons[weaponId] && profile.codex.weapons[weaponId].got);
    var inRun = !!(state.runCodex && state.runCodex.weaponsGot && state.runCodex.weaponsGot[weaponId]);
    return inProfile || inRun;
  }

  function recordRunDiscovery(kind, id) {
    if (!kind || !id) return false;
    for (var i = 0; i < state.runDiscoveries.length; i++) {
      if (state.runDiscoveries[i].kind === kind && state.runDiscoveries[i].id === id) return false;
    }
    state.runDiscoveries.push({ kind: kind, id: id });
    return true;
  }

  function triggerFamilyAwakening(famId) {
    var fam = FAMILIES[famId];
    var aw = AWAKENINGS[famId];
    if (!fam || !aw || state.awakenings[famId]) return false;

    state.awakenings[famId] = true;
    var everBefore = !!(profile.codex && profile.codex.awakenings && profile.codex.awakenings[famId]);
    state.runCodex.awakenings[famId] = true;
    if (!everBefore) {
      if (!profile.codex.awakenings) profile.codex.awakenings = {};
      profile.codex.awakenings[famId] = true;
      profile.codex.hasNew = true;
      saveProfile(profile);
      recordRunDiscovery('awakening', famId);
      if (typeof updateCodexEntryBadge === 'function') updateCodexEntryBadge();
    }

    // ROUND 5.6c T-06: the account's first awakening banner carries the definition once
    var awakenTeachSub = '';
    if (state.forcedRunIndex === null && profile.teach && !profile.teach.awaken) {
      awakenTeachSub = '觉醒＝家族叠满的质变';
      profile.teach.awaken = true;
      saveProfile(profile);
    }
    // Tier 2 Qualitative Celebration Framework (ROUND52 §2: non-modal top slide-in banner <=1.2s + 0.25s 0.3x slow-mo + shockwave ring + L1 SFX)
    celebrateQualitative({
      icon: fam.glyph || '★',
      name: fam.name + '【' + aw.name + '】',
      label: '觉醒',
      sub: awakenTeachSub,
      color: fam.color,
      dur: 1.15,
      slowMoDur: 0.25,
      slowMoScale: 0.3,
      ringRadius: 175,
      sfx: 'awaken_' + famId
    });
    // Persistent HUD marker (and persistent character ring rendered in renderPlayer)
    renderHudBuffs(null);
    state.hudDirty = true;
    return true;
  }

  function checkFamilyAwakenings() {
    var stacks = computeFamilyStacks();
    var triggered = [];
    for (var i = 0; i < FAMILY_ORDER.length; i++) {
      var fid = FAMILY_ORDER[i];
      if (!state.awakenings[fid] && (stacks[fid] || 0) >= AWAKENING_STACK_THRESHOLD) {
        if (triggerFamilyAwakening(fid)) {
          triggered.push(fid);
        }
      }
    }
    return triggered;
  }

  function emitControlEchoWave(cx, cy, echoDmg, excludeId) {
    var r = 70;
    var dmg = Math.max(1, echoDmg);
    var kb = state.stats.knockback * 0.85;
    state.awakeningFx.echoTriggers++;
    spawnRingFx(cx, cy, r, '#B98CFF', 0.24, 3.5, 'ring');
    for (var ei = enemyPool.count - 1; ei >= 0; ei--) {
      var ee = enemyPool.items[ei];
      if (excludeId !== undefined && ee.id === excludeId) continue;
      var dx = ee.x - cx;
      var dy = ee.y - cy;
      var dist = Math.hypot(dx, dy);
      if (dist <= r + ee.radius) {
        var nx = dist > 0.1 ? dx / dist : 1;
        var ny = dist > 0.1 ? dy / dist : 0;
        var eeId = ee.id;
        var echoDead = damageEnemy(ei, dmg, false, nx * kb, ny * kb, { isEcho: true, skipEmber: true });
        if (state.resonances.res_tempo && !echoDead && ei < enemyPool.count && enemyPool.items[ei].id === eeId) {
          applyEnemyStatus(enemyPool.items[ei], 'mark', 2.0);
          state.resonanceFx.tempoMarks++;
        }
      }
    }
  }

  function updateAwakenings(dt) {
    var afx = state.awakeningFx;
    var p = state.player;

    // 1) firerate 暴走: firing continuously 2.5s -> Frenzy 4s (+25% ALL weapons dmg + glowing tracers), 3s cooldown after; stop fire resets build-up
    if (state.awakenings.firerate) {
      if (afx.frenzyActive) {
        afx.frenzyTimer -= dt;
        afx.frenzySinceLastShot += dt; // fix8 (coordinator): keep the shot-gap clock running in every state so gap semantics never depend on the cooldown branch
        if (afx.frenzyTimer <= 0) {
          afx.frenzyActive = false;
          afx.frenzyTimer = 0;
          afx.frenzyCooldown = 3.0;
          afx.frenzyFireAccum = 0;
        }
      } else if (afx.frenzyCooldown > 0) {
        afx.frenzyCooldown = Math.max(0, afx.frenzyCooldown - dt);
        afx.frenzyFireAccum = 0;
        afx.frenzySinceLastShot += dt;
      } else {
        afx.frenzySinceLastShot += dt;
        var fireInterval = 1 / Math.max(0.5, state.stats.fireRate);
        if (afx.frenzySinceLastShot > fireInterval + 0.10) {
          afx.frenzyFireAccum = 0;
        }
      }
    }

    // 2) speed 残影: decay active decoys + spawn decoy every 1.2s (max 2 alive) while moving >=90% max speed for 1s
    for (var di = decoyPool.count - 1; di >= 0; di--) {
      decoyPool.items[di].life -= dt;
      if (decoyPool.items[di].life <= 0) {
        decoyPool.freeAt(di);
      }
    }
    if (state.awakenings.speed) {
      var curSpd = Math.hypot(p.vx, p.vy);
      var vmax = Math.max(1, getEffectiveVmax());
      if (curSpd >= vmax * 0.90 - 0.5) {
        afx.speedHighTime += dt;
        if (afx.speedHighTime >= 1.0) {
          if (afx.speedDecoyCd <= 0) {
            if (decoyPool.count >= 2) {
              var oldestIdx = 0;
              for (var oi = 1; oi < decoyPool.count; oi++) {
                if (decoyPool.items[oi].life < decoyPool.items[oldestIdx].life) oldestIdx = oi;
              }
              decoyPool.freeAt(oldestIdx);
            }
            var dec = decoyPool.alloc();
            if (dec) {
              dec.x = p.x;
              dec.y = p.y;
              dec.life = 1.0;
              dec.maxLife = 1.0;
              dec.radius = p.radius;
              dec.faceX = p.faceX;
              dec.character = state.character;
              spawnRingFx(dec.x, dec.y, 40, '#2EE6C8', 0.25, 3, 'ring');
            }
            afx.speedDecoyCd = 1.2;
          } else {
            afx.speedDecoyCd = Math.max(0, afx.speedDecoyCd - dt);
          }
        }
      } else {
        afx.speedHighTime = 0;
        afx.speedDecoyCd = 0;
      }
    }
  }

  // =========================================================================
  // 7D. DUAL-FAMILY RESONANCES ENGINE (ROUND5-ORDER §1)
  // Trigger rule: BOTH buff families in pair have total stacks >= 2 (once/run, permanent)
  // =========================================================================
  function isBloodfuryActive() {
    return !!(state.resonances.res_bloodfury && state.player.maxHp > 0 && state.player.hp < state.player.maxHp * 0.40);
  }

  function getTailwindRangeMul() {
    return state.resonances.res_tailwind ? Math.max(1.0, state.resonanceFx.tailwindRate || 1.0) : 1.0;
  }

  function getOverdriveFireRateMul() {
    if (!state.resonances.res_overdrive || state.resonanceFx.overdriveStacks <= 0) return 1.0;
    return 1 + 0.03 * state.resonanceFx.overdriveStacks;
  }

  function triggerResonance(resId) {
    var res = RESONANCE_BY_ID[resId];
    if (!res || state.resonances[resId]) return false;
    var famA = FAMILIES[res.pair[0]];
    var famB = FAMILIES[res.pair[1]];
    if (!famA || !famB) return false;

    state.resonances[resId] = true;
    var everBefore = !!(profile.codex && profile.codex.resonances && profile.codex.resonances[resId]);
    if (!state.runCodex.resonances) state.runCodex.resonances = {};
    state.runCodex.resonances[resId] = true;
    if (!everBefore) {
      if (!profile.codex.resonances) profile.codex.resonances = {};
      profile.codex.resonances[resId] = true;
      profile.codex.hasNew = true;
      saveProfile(profile);
      enqueueCodexUnlock('共鸣·【' + res.name + '】');
      if (typeof updateCodexEntryBadge === 'function') updateCodexEntryBadge();
    }

    if (resId === 'res_tempo') {
      // First tempo shockwave fires promptly (~0.35s) so player feels it immediately
      state.resonanceFx.tempoTimer = Math.min(state.resonanceFx.tempoTimer > 0 ? state.resonanceFx.tempoTimer : 0.35, 0.35);
    }

    // Recompute stats immediately (updates tailwindRate, bloodfuryDmgMul, tempoInterval, etc.)
    recalcStats(0);

    // ROUND 5.6c T-08: the account's first resonance firing carries the payoff line once
    var resFireSub = res.shortEffect;
    if (state.forcedRunIndex === null && profile.teach && !profile.teach.resonanceFire) {
      resFireSub = '两家族联动成功！' + (res.shortEffect ? ' · ' + res.shortEffect : '');
      profile.teach.resonanceFire = true;
      saveProfile(profile);
    }
    // Resonance trigger feedback (follows existing awakening pipeline: Banner + L1 SFX + Dual-Color Edge Pulse + HUD)
    showBanner('共鸣 · ' + res.name, resFireSub, famA.color, 1.9, famB.color);
    AudioEngine.playSfx(resId, 1);
    triggerEdgePulse(famA.color, 0.56, 560, famB.color);

    var p = state.player;
    spawnRingFx(p.x, p.y, 175, famA.color, 0.52, 6, 'ring');
    spawnRingFx(p.x, p.y, 132, famB.color, 0.44, 5, 'ring');
    spawnParticles(p.x, p.y, 6, famA.color, 100, 230, 3, 6, { decorative: true });
    spawnParticles(p.x, p.y, 6, famB.color, 100, 230, 3, 6, { decorative: true });

    renderHudBuffs(null);
    state.hudDirty = true;
    return true;
  }

  function checkFamilyResonances() {
    var stacks = computeFamilyStacks();
    var triggered = [];
    for (var i = 0; i < RESONANCES.length; i++) {
      var res = RESONANCES[i];
      if (state.resonances[res.id]) continue;
      var sA = stacks[res.pair[0]] || 0;
      var sB = stacks[res.pair[1]] || 0;
      if (sA >= RESONANCE_STACK_THRESHOLD && sB >= RESONANCE_STACK_THRESHOLD) {
        if (triggerResonance(res.id)) {
          triggered.push(res.id);
        }
      }
    }
    return triggered;
  }

  function onResonanceEnemyKilled() {
    var rfx = state.resonanceFx;
    if (state.resonances.res_overdrive) {
      var prevStacks = rfx.overdriveStacks;
      rfx.overdriveStacks = Math.min(10, rfx.overdriveStacks + 1);
      if (rfx.overdriveStacks > rfx.overdrivePeak) {
        rfx.overdrivePeak = rfx.overdriveStacks;
      }
      rfx.overdriveTimer = 3.0;
      if (rfx.overdriveStacks !== prevStacks) {
        recalcStats(0);
      }
    }
    if (state.resonances.res_bloodfury && state.player.maxHp > 0 && state.player.hp < state.player.maxHp * 0.40) {
      var bfHealed = healPlayer(0.3);
      if (bfHealed > 0) {
        rfx.bloodfuryHeals++;
      }
    }
  }

  function emitChainExecutionSplash(cx, cy, splashDmg, excludeId, weaponId) {
    var r = 90;
    var dmg = Math.max(1, splashDmg);
    var targetIds = [];
    for (var ei = 0; ei < enemyPool.count; ei++) {
      var ee = enemyPool.items[ei];
      if (excludeId !== undefined && ee.id === excludeId) continue;
      var dx = ee.x - cx;
      var dy = ee.y - cy;
      if (dx * dx + dy * dy <= (r + ee.radius) * (r + ee.radius)) {
        targetIds.push(ee.id);
      }
    }
    var hits = 0;
    for (var ti = 0; ti < targetIds.length; ti++) {
      var tid = targetIds[ti];
      var foundIdx = -1;
      for (var fi = 0; fi < enemyPool.count; fi++) {
        if (enemyPool.items[fi].id === tid) {
          foundIdx = fi;
          break;
        }
      }
      if (foundIdx >= 0) {
        hits++;
        damageEnemy(foundIdx, dmg, false, 0, 0, { weaponId: weaponId, isChainExec: true, skipEmber: true });
      }
    }
    if (hits > 0) {
      state.resonanceFx.chainExecutions += hits;
      spawnRingFx(cx, cy, r, '#FF5A3C', 0.24, 4, 'ring');
      spawnRingFx(cx, cy, 62, '#B98CFF', 0.20, 3, 'ring');
      spawnParticles(cx, cy, 5, '#FF5A3C', 50, 150, 2.5, 4.5, { decorative: true });
    }
  }

  function updateResonances(dt) {
    var rfx = state.resonanceFx;
    var p = state.player;

    // 1) res_overdrive: 3s without kill clears stacks
    if (rfx.overdriveStacks > 0) {
      rfx.overdriveTimer -= dt;
      if (rfx.overdriveTimer <= 0) {
        rfx.overdriveTimer = 0;
        rfx.overdriveStacks = 0;
        recalcStats(0);
      }
    }

    // 2) res_mountain: token bucket (4 HP/s continuous refill, cap 4) + rolling 1s heal window <= 4 HP
    rfx.stompHealBudget = Math.min(4.0, (rfx.stompHealBudget || 0) + 4.0 * dt);
    if (rfx.stompHealLog && rfx.stompHealLog.length > 0) {
      var writeIdx = 0;
      for (var sli = 0; sli < rfx.stompHealLog.length; sli++) {
        var healEv = rfx.stompHealLog[sli];
        healEv.age += dt;
        if (healEv.age < 1.0 - 1e-9) {
          rfx.stompHealLog[writeIdx++] = healEv;
        }
      }
      rfx.stompHealLog.length = writeIdx;
    }

    // 3) res_magnetstorm: >= 0.5s proc cooldown
    if (rfx.magnetShockCd > 0) {
      rfx.magnetShockCd = Math.max(0, rfx.magnetShockCd - dt);
    }

    // 4) res_tempo: shockwave generator pulse shortened proportionally by total fireRate bonus, marks hit enemies 2s
    if (state.resonances.res_tempo) {
      var frRatio = Math.max(1.0, state.stats.fireRate / BASE_WEAPON.fireRate);
      var tempoInt = 3.2 / frRatio;
      rfx.tempoInterval = Number(tempoInt.toFixed(3));
      rfx.tempoTimer -= dt;
      if (rfx.tempoTimer <= 0) {
        rfx.tempoTimer = tempoInt;
        var waveR = 130 + (state.buffs.shockwave || 0) * 10;
        spawnRingFx(p.x, p.y, waveR, '#B98CFF', 0.30, 4, 'ring');
        spawnRingFx(p.x, p.y, waveR * 0.72, '#FFD23C', 0.24, 2.5, 'ring');
        emitRadialKnockback(p.x, p.y, waveR, state.stats.knockback * 1.15, 0, { markDur: 2.0, countTempoMark: true });
      }
    }
  }

  function getDraftResonanceHint(famId, famStacks) {
    if (!famId || !FAMILIES[famId]) return null;
    var best = null;
    for (var i = 0; i < RESONANCES.length; i++) {
      var res = RESONANCES[i];
      if (state.resonances[res.id]) continue;
      if (res.pair[0] !== famId && res.pair[1] !== famId) continue;
      var otherFam = res.pair[0] === famId ? res.pair[1] : res.pair[0];
      var curSelf = famStacks[famId] || 0;
      var curOther = famStacks[otherFam] || 0;
      if (curSelf >= RESONANCE_STACK_THRESHOLD) continue; // picking this family does not advance this resonance
      if (curSelf + curOther < 1) continue; // avoid noise when 0 stacks invested in both families
      var remAfter = Math.max(0, RESONANCE_STACK_THRESHOLD - (curSelf + 1)) + Math.max(0, RESONANCE_STACK_THRESHOLD - curOther);
      if (!best || remAfter < best.remAfter) {
        best = {
          res: res,
          remAfter: remAfter,
          willTrigger: remAfter === 0,
          famA: FAMILIES[res.pair[0]],
          famB: FAMILIES[res.pair[1]]
        };
      }
    }
    return best;
  }

  // =========================================================================
  // 8. UNIFIED VFX PIPELINE & JUICE HELPERS (§2.6 Visual Balance + §11.2)
  // =========================================================================
  function getVfxLevel() {
    var lv = profile.vfxLevel;
    return (lv === 'reduced' || lv === 'off') ? lv : 'full';
  }

  function updateVfxToggleUi() {
    var lv = getVfxLevel();
    var label = VFX_LEVEL_LABELS[lv] || '特效：全';
    var btns = [elVfxBtn, elStartVfxBtn];
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!b) continue;
      b.textContent = label;
      b.classList.toggle('vfx-reduced', lv === 'reduced');
      b.classList.toggle('vfx-off', lv === 'off');
    }
  }

  function setVfxLevel(level) {
    if (level !== 'full' && level !== 'reduced' && level !== 'off') return getVfxLevel();
    profile.vfxLevel = level;
    saveProfile(profile);
    // Enforce immediate unified pipeline trim on existing pools
    if (level !== 'full') {
      trailPool.clear();
    }
    if (level === 'off') {
      state.juice.edgeAlpha = 0;
      state.juice.trauma = 0;
      state.juice.shakeX = 0;
      state.juice.shakeY = 0;
      for (var ri = ringFxPool.count - 1; ri >= 0; ri--) {
        if (ringFxPool.items[ri].kind !== 'slash' && ringFxPool.items[ri].kind !== 'slash_return') ringFxPool.freeAt(ri);
      }
    }
    enforceParticleCap();
    updateVfxToggleUi();
    return level;
  }

  function cycleVfxLevel() {
    var cur = getVfxLevel();
    var idx = VFX_LEVEL_ORDER.indexOf(cur);
    return setVfxLevel(VFX_LEVEL_ORDER[(idx + 1) % VFX_LEVEL_ORDER.length]);
  }

  // =========================================================================
  // 8B. PLAYER ACTIVE DASH & THUMB-ARC ACTION CLUSTER (ROUND51-ORDER §1-§3)
  // =========================================================================
  function getDashCooldownDuration() {
    var stacks = (state.buffs && state.buffs.dash_gale) || 0;
    return DASH_CONFIG.baseCooldown * Math.pow(DASH_CONFIG.galeMulPerStack, stacks);
  }

  function getDashSide() {
    return profile.dashSide === 'left' ? 'left' : 'right';
  }

  function updateDashSideUi() {
    var side = getDashSide();
    if (elActionCluster) {
      elActionCluster.classList.toggle('side-left', side === 'left');
      elActionCluster.dataset.side = side;
    }
    if (elStartDashSideBtn) {
      elStartDashSideBtn.textContent = side === 'left' ? '冲刺位：左' : '冲刺位：右';
      elStartDashSideBtn.classList.toggle('is-left', side === 'left');
      elStartDashSideBtn.dataset.dashSide = side;
    }
    if (elDashOpeningHint) {
      elDashOpeningHint.textContent = side === 'left'
        ? '点左下角冲刺可无敌穿过怪群'
        : '点右下角冲刺可无敌穿过怪群';
    }
  }

  function setDashSide(side) {
    var norm = side === 'left' ? 'left' : 'right';
    profile.dashSide = norm;
    saveProfile(profile);
    updateDashSideUi();
    return norm;
  }

  function toggleDashSide() {
    return setDashSide(getDashSide() === 'right' ? 'left' : 'right');
  }

  // =========================================================================
  // 8C. FIRST-ENTRY ONBOARDING (ROUND54: dash + auto-dodge guide, account-first battle entry only)
  // Shown once per account (localStorage g03_onboarding_v1_seen) at the moment the
  // first battle starts; stepSimulation is held while it is open (t stays 0, no
  // spawns), so it never interrupts combat. Manual re-open lives on the start
  // screen (「操作说明」 link). The real action-cluster buttons are spotlighted in
  // place (same geometry as combat); numbered badges are JS-anchored to the real
  // buttons' rects so the annotation cannot drift from the actual controls.
  // =========================================================================
  var onboardingSeenMem = false; // in-memory fallback if storage writes throw (quota)

  function hasSeenOnboarding() {
    if (onboardingSeenMem) return true;
    try {
      return window.localStorage.getItem(ONBOARDING_KEY) === '1';
    } catch (e) {
      return true; // storage unavailable: never trap the player behind the guide
    }
  }

  function markOnboardingSeen() {
    onboardingSeenMem = true;
    try {
      window.localStorage.setItem(ONBOARDING_KEY, '1');
    } catch (e) {}
  }

  function positionOnboardingBadges() {
    if (!elOnboardingOverlay || elOnboardingOverlay.classList.contains('hidden')) return;
    if (!stageWrap || !elDashBtn || !elDodgeBtn) return;
    if (elActionCluster && elActionCluster.classList.contains('hidden')) return; // no badges for hidden controls
    var wrapRect = stageWrap.getBoundingClientRect();
    var pairs = [
      [elOnboardingBadgeDash, elDashBtn],
      [elOnboardingBadgeDodge, elDodgeBtn]
    ];
    for (var i = 0; i < pairs.length; i++) {
      var badge = pairs[i][0];
      var btn = pairs[i][1];
      if (!badge || !btn) continue;
      var r = btn.getBoundingClientRect();
      // Badge sits on the button's top-left corner (mirrors to top-right when the
      // cluster is on the left, so it never covers the button face).
      var bx = (r.left - wrapRect.left) - 9;
      if (getDashSide() === 'left') bx = (r.right - wrapRect.left) - 11;
      badge.style.left = bx.toFixed(1) + 'px';
      badge.style.top = ((r.top - wrapRect.top) - 9).toFixed(1) + 'px';
      badge.style.display = 'block';
    }
  }

  function openOnboarding(mode) {
    if (adRuntime.open) return; // never over an ad: its controls are suppressed (ROUND54 fix2)
    // Phase guards (ROUND54 fix1): 'first' may only open at a fresh run start
    // (t === 0, nothing spawned); 'manual' only on the start screen. No path —
    // real, synthetic, or debug — may open the guide over live combat.
    if (mode === 'first') {
      if (state.phase !== 'playing' || state.time > 0 || enemyPool.count > 0) return;
    } else if (state.phase !== 'ready') {
      return;
    }
    state.onboarding.open = true;
    state.onboarding.mode = mode;
    if (mode === 'first') markOnboardingSeen(); // seen at open: closing can never re-trigger it
    if (elOnboardingOverlay) {
      elOnboardingOverlay.dataset.side = getDashSide();
      elOnboardingOverlay.dataset.mode = mode;
      elOnboardingOverlay.classList.remove('hidden');
    }
    if (elOnboardingOkBtn) {
      elOnboardingOkBtn.textContent = mode === 'first' ? '知道了，开战！' : '知道了';
    }
    if (elActionCluster) elActionCluster.classList.add('onboarding-spotlight');
    syncActionClusterVisibility();
    positionOnboardingBadges();
  }

  function closeOnboarding() {
    if (!state.onboarding.open) return;
    state.onboarding.open = false;
    state.onboarding.mode = null;
    if (elOnboardingOverlay) elOnboardingOverlay.classList.add('hidden');
    if (elActionCluster) elActionCluster.classList.remove('onboarding-spotlight');
    if (elOnboardingBadgeDash) elOnboardingBadgeDash.style.display = 'none';
    if (elOnboardingBadgeDodge) elOnboardingBadgeDodge.style.display = 'none';
    syncActionClusterVisibility();
  }

  function maybeOpenOnboarding() {
    if (!hasSeenOnboarding()) openOnboarding('first');
  }

  function isActionClusterVisible() {
    if (adRuntime.open) return false; // ad suppression outranks every other rule (ROUND54 fix1)
    if (state.onboarding && state.onboarding.open) return true; // ROUND54: cluster anchors the guide layer
    if (state.phase !== 'playing') return false;
    if (elCodexOverlay && !elCodexOverlay.classList.contains('hidden')) return false;
    if (elCharDetailOverlay && !elCharDetailOverlay.classList.contains('hidden')) return false;
    if (elDraftOverlay && !elDraftOverlay.classList.contains('hidden')) return false;
    if (elEndOverlay && !elEndOverlay.classList.contains('hidden')) return false;
    if (elReviveOverlay && !elReviveOverlay.classList.contains('hidden')) return false;
    if (elStartOverlay && !elStartOverlay.classList.contains('hidden')) return false;
    return true;
  }

  function syncActionClusterVisibility() {
    var vis = isActionClusterVisible();
    if (elActionCluster) {
      elActionCluster.classList.toggle('hidden', !vis);
      elActionCluster.dataset.visible = vis ? 'true' : 'false';
    }
    if (elDashOpeningHint) {
      var showHint = vis && state.dash.openingHintTimer > 0.01;
      elDashOpeningHint.classList.toggle('hidden', !showHint);
      elDashOpeningHint.dataset.visible = showHint ? 'true' : 'false';
    }
  }

  // ROUND 5.6b: teaching prompt anchored to the dash button — visible only
  // while the slow-mo lesson is live; the button itself pulses in gold.
  function syncTeachDashUi() {
    var show = state.teachDash.phase === 'prompt';
    if (elTeachDashHint) {
      elTeachDashHint.classList.toggle('hidden', !show);
      elTeachDashHint.dataset.visible = show ? 'true' : 'false';
    }
    if (elDashBtn) {
      elDashBtn.classList.toggle('is-teach-pulse', show);
    }
  }

  function updateDashUi() {
    syncActionClusterVisibility();
    syncTeachDashUi();
    updateDashSideUi();
    var isTeaching = (profile.completedRuns || 0) < 3;
    if (elDashLabel) {
      elDashLabel.classList.toggle('hidden', !isTeaching);
    }
    if (!elDashBtn) return;

    var nowMs = performance.now();
    var d = state.dash;
    var cdMax = Math.max(0.05, d.cooldownMax || getDashCooldownDuration());
    var onCd = !d.dashing && d.cooldownLeft > 0.0005;
    var readyPulse = !d.dashing && !onCd && nowMs < d.readyPulseUntilMs;
    var pressed = nowMs < d.pressedUntilMs;
    var cdProg = d.dashing ? 0 : (onCd ? clamp(1 - d.cooldownLeft / cdMax, 0, 1) : 1);

    elDashBtn.classList.toggle('is-teaching', isTeaching);
    elDashBtn.classList.toggle('is-dashing', !!d.dashing);
    elDashBtn.classList.toggle('is-cooldown', onCd);
    elDashBtn.classList.toggle('is-ready-pulse', readyPulse);
    elDashBtn.classList.toggle('is-pressed', pressed);
    elDashBtn.dataset.dashState = d.dashing ? 'dashing' : (onCd ? 'cooldown' : (readyPulse ? 'ready-pulse' : 'idle'));
    elDashBtn.dataset.cdProgress = cdProg.toFixed(4);
    elDashBtn.dataset.cooldownLeft = d.cooldownLeft.toFixed(3);
    elDashBtn.dataset.cooldownMax = getDashCooldownDuration().toFixed(3);

    if (elDashCdSweep) {
      var offset = DASH_CONFIG.ringCircumference * (1 - cdProg);
      elDashCdSweep.setAttribute('stroke-dashoffset', offset.toFixed(2));
    }
  }

  function isPointInActionCluster(clientX, clientY) {
    if (!isActionClusterVisible()) return false;
    if (elActionCluster && isPointInsideRect(clientX, clientY, elActionCluster.getBoundingClientRect())) return true;
    if (elDashBtn && isPointInsideRect(clientX, clientY, elDashBtn.getBoundingClientRect())) return true;
    if (elDodgeBtn && isPointInsideRect(clientX, clientY, elDodgeBtn.getBoundingClientRect())) return true;
    return false;
  }

  function onDashGaleAcquired() {
    var newMax = getDashCooldownDuration();
    if (state.dash.cooldownLeft > 0) {
      state.dash.cooldownLeft = Math.min(newMax, state.dash.cooldownLeft * DASH_CONFIG.galeMulPerStack);
      state.dash.cooldownMax = newMax;
    } else {
      state.dash.cooldownMax = newMax;
    }
    updateDashUi();
  }

  function triggerDash() {
    if (state.phase !== 'playing' || state.adPaused) return false;
    var d = state.dash;
    if (d.dashing || d.cooldownLeft > 0.0005) return false;

    var p = state.player;
    var inp = state.input;
    // Direction priority (§1): current movement velocity -> character facing -> last tap target dir -> up
    var dirX = 0;
    var dirY = -1;
    var vLen = Math.hypot(p.vx, p.vy);
    if (vLen > 8) {
      dirX = p.vx / vLen;
      dirY = p.vy / vLen;
    } else {
      var fLen = Math.hypot(p.faceX, p.faceY);
      if (fLen > 0.1) {
        dirX = p.faceX / fLen;
        dirY = p.faceY / fLen;
      } else if (inp.hasLastTapDir) {
        dirX = inp.lastTapDirX;
        dirY = inp.lastTapDirY;
      }
    }

    d.dashing = true;
    d.timer = DASH_CONFIG.duration;
    d.dirX = dirX;
    d.dirY = dirY;
    d.countThisRun++;
    d.pressedUntilMs = performance.now() + 130;
    d.readyPulseUntilMs = 0;

    p.faceAngle = Math.atan2(dirY, dirX);
    p.faceX = dirX;
    p.faceY = dirY;
    if (p.__damp) p.__damp.velocity_faceAngle = 0;

    // Invulnerability window: reuse player.invuln with max() so existing hit/revive invuln is NEVER shortened (§1)
    p.invuln = Math.max(p.invuln, DASH_CONFIG.duration);

    // Subtle kinetic stretch & wind ring via unified VFX pipeline (zero simRng, zero fullscreen flash)
    p.animScaleX = 1.18;
    p.animScaleY = 0.86;
    new window.TWEEN.Tween(p, tweenGroup)
      .to({ animScaleX: 1, animScaleY: 1 }, 200)
      .easing(window.TWEEN.Easing.Cubic.Out)
      .start(tweenClockMs);
    spawnRingFx(p.x, p.y, p.radius + 26, '#2EE6C8', 0.22, 3, 'ring');
    AudioEngine.playSfx('dash', 2);

    // ROUND 5.6b: a dash during the teaching lesson arms the pass-through check
    if (state.teachDash.phase === 'prompt') {
      state.teachDash.dashUsed = true;
      state.teachDash.dashEndAt = -1;
    }

    updateDashUi();
    return true;
  }

  // Enemy-count gradient particle budget + VFX intensity level multiplier (§2.6)
  function getParticleBudget(enemyCountOverride) {
    var ec = (typeof enemyCountOverride === 'number') ? enemyCountOverride : enemyPool.count;
    var baseCap, baseKill;
    if (ec < 60) {
      baseCap = 300;
      baseKill = 8;
    } else if (ec <= 110) {
      baseCap = 200;
      baseKill = 5;
    } else {
      baseCap = 120;
      baseKill = 3;
    }
    var lv = getVfxLevel();
    if (lv === 'reduced') {
      return {
        maxActive: Math.floor(baseCap * 0.5),
        killCount: Math.max(1, Math.ceil(baseKill * 0.5)),
        trailsEnabled: false,
        ringsEnabled: true,
        edgePulseEnabled: true,
        shakeMul: 0.5
      };
    }
    if (lv === 'off') {
      return {
        maxActive: Math.max(12, Math.floor(baseCap * 0.1)),
        killCount: 1,
        trailsEnabled: false,
        ringsEnabled: false,
        edgePulseEnabled: false,
        shakeMul: 0
      };
    }
    return {
      maxActive: baseCap,
      killCount: baseKill,
      trailsEnabled: true,
      ringsEnabled: true,
      edgePulseEnabled: true,
      shakeMul: 1.0
    };
  }

  function enforceParticleCap(budget) {
    var b = budget || getParticleBudget();
    while (particlePool.count > b.maxActive) {
      particlePool.freeAt(particlePool.count - 1);
    }
    return b;
  }

  function triggerEdgePulse(color, alpha, durMs, color2) {
    var budget = getParticleBudget();
    if (!budget.edgePulseEnabled) return false;
    // Frequency gate <= 2.78 Hz (strictly <= 3/s WCAG redline; ZERO full-screen fill)
    if (state.time - state.juice.lastEdgePulseTime < EDGE_PULSE_MIN_INTERVAL_SEC) {
      // Allow same-timestamp resonance dual-color upgrade without firing a second pulse
      if (color2 && state.time === state.juice.lastEdgePulseTime && state.juice.edgeAlpha > 0.01) {
        state.juice.edgeColor = color;
        state.juice.edgeColor2 = color2;
      }
      return false;
    }
    state.juice.lastEdgePulseTime = state.time;
    state.fx.edgePulseCount++;
    state.juice.edgeColor = color;
    state.juice.edgeColor2 = color2 || null;
    state.juice.edgeAlpha = alpha * (getVfxLevel() === 'reduced' ? 0.5 : 1.0);
    new window.TWEEN.Tween(state.juice, tweenGroup)
      .to({ edgeAlpha: 0 }, durMs || 420)
      .easing(window.TWEEN.Easing.Cubic.Out)
      .start(tweenClockMs);
    return true;
  }

  function addTrauma(amount) {
    var budget = getParticleBudget();
    state.fx.shakes++;
    if (budget.shakeMul <= 0) return;
    state.juice.trauma = Math.min(1.0, state.juice.trauma + amount * budget.shakeMul);
  }

  function spawnParticles(x, y, count, color, speedMin, speedMax, sizeMin, sizeMax, opts) {
    var budget = enforceParticleCap();
    var lv = getVfxLevel();
    var effCount = count;
    if (opts && opts.isKill) {
      // All kill particle bursts (including Boss/Elite) are strictly capped by tier killCount (8/5/3 in full, scaled in reduced/off; FINISH2-ORDER #3)
      effCount = Math.min(Math.max(0, Math.floor(count)), budget.killCount);
    } else if (lv === 'reduced') {
      effCount = Math.max(1, Math.round(count * 0.5));
    } else if (lv === 'off') {
      // Off mode: retain minimal hit-point feedback only (1-2 sparks)
      if (opts && opts.decorative) return 0;
      effCount = Math.min(2, Math.max(1, Math.round(count * 0.15)));
    }
    var spawned = 0;
    for (var i = 0; i < effCount; i++) {
      if (particlePool.count >= budget.maxActive) break;
      var p = particlePool.alloc();
      if (!p) break;
      var ang = fxRng() * Math.PI * 2;
      var spd = speedMin + fxRng() * (speedMax - speedMin);
      p.x = x;
      p.y = y;
      p.vx = Math.cos(ang) * spd;
      p.vy = Math.sin(ang) * spd;
      p.size = sizeMin + fxRng() * (sizeMax - sizeMin);
      p.maxLife = 0.22 + fxRng() * 0.24; // 0.22-0.46s <= 0.5s (§2.6)
      p.life = p.maxLife;
      p.color = color;
      p.shape = (fxRng() < 0.5) ? 0 : 1;
      state.fx.particles++;
      spawned++;
    }
    return spawned;
  }

  // Floating text locked to 4 semantic colors (DMG_NUM_COLORS) + 0.3s same-target merge window (§2.6)
  function spawnDmgNum(x, y, amount, crit, targetId, kind) {
    var semKind = kind || (crit ? 'crit' : 'normal');
    var color = DMG_NUM_COLORS[semKind] || DMG_NUM_COLORS.normal;
    var tid = (typeof targetId === 'number') ? targetId : -1;

    // Merge hits on same enemy target within DMG_MERGE_WINDOW_SEC (0.30s)
    if (tid > 0 && (semKind === 'normal' || semKind === 'crit')) {
      for (var i = dmgNumPool.count - 1; i >= 0; i--) {
        var existing = dmgNumPool.items[i];
        if (existing.targetId === tid && (state.time - existing.lastMergeTime) <= DMG_MERGE_WINDOW_SEC) {
          existing.amount += amount;
          existing.crit = existing.crit || !!crit;
          existing.kind = existing.crit ? 'crit' : 'normal';
          existing.color = existing.crit ? DMG_NUM_COLORS.crit : DMG_NUM_COLORS.normal;
          existing.text = existing.crit ? (Math.round(existing.amount) + '!') : String(Math.round(existing.amount));
          existing.x = x + (fxRng() - 0.5) * 8;
          existing.y = y - 10;
          existing.maxLife = existing.crit ? 0.65 : 0.45;
          existing.life = existing.maxLife;
          existing.lastMergeTime = state.time;
          state.fx.dmgColorsSeen[existing.color] = (state.fx.dmgColorsSeen[existing.color] || 0) + 1;
          state.fx.dmgNumMerges++;
          return;
        }
      }
    }

    var d = dmgNumPool.alloc();
    if (!d) return;
    d.x = x + (fxRng() - 0.5) * 14;
    d.y = y - 10;
    d.vy = (semKind === 'crit') ? -72 : -48;
    d.amount = amount;
    d.targetId = tid;
    d.kind = semKind;
    d.lastMergeTime = state.time;
    d.crit = (semKind === 'crit');
    d.color = color;
    if (semKind === 'heal') {
      d.text = '+' + Math.round(amount);
    } else if (semKind === 'pickup') {
      d.text = typeof amount === 'string' ? amount : ('+' + Math.round(amount));
    } else {
      d.text = d.crit ? (Math.round(amount) + '!') : String(Math.round(amount));
    }
    d.maxLife = d.crit ? 0.65 : 0.45;
    d.life = d.maxLife;
    state.fx.dmgColorsSeen[d.color] = (state.fx.dmgColorsSeen[d.color] || 0) + 1;
    state.fx.dmgNums++;
  }

  function spawnRingFx(x, y, maxR, color, dur, lineWidth, kind, angle, arcSpan) {
    var budget = getParticleBudget();
    // In 'off' mode, keep essential L0/L1 slash hitbox arc, skip decorative ground rings
    if (!budget.ringsEnabled && kind !== 'slash' && kind !== 'slash_return') return;
    var rf = ringFxPool.alloc();
    if (!rf) return;
    rf.x = x;
    rf.y = y;
    rf.r = (kind === 'slash' || kind === 'slash_return') ? maxR : 10;
    rf.maxR = maxR;
    rf.maxLife = dur || 0.30;
    rf.life = rf.maxLife;
    rf.color = color || '#FFD23C';
    rf.lineWidth = lineWidth || 4;
    rf.kind = kind || 'ring';
    rf.angle = angle || 0;
    rf.arcSpan = arcSpan || 2.1;

    // Ease ring expansion via tween.js (§11.2)
    if (rf.kind === 'ring') {
      new window.TWEEN.Tween(rf, tweenGroup)
        .to({ r: maxR }, Math.round(rf.maxLife * 1000))
        .easing(window.TWEEN.Easing.Cubic.Out)
        .start(tweenClockMs);
    }
  }

  function showBanner(text, sub, color, dur, color2) {
    hideQualBanner();
    state.director.bannerText = text;
    state.director.bannerSub = sub || '';
    state.director.bannerColor = color || '#FFD23C';
    state.director.bannerColor2 = color2 || null;
    state.director.bannerTimer = dur || 1.0;
    state.director.bannerScale = 0.6;
    state.director.bannerUseDom = false;
    state.fx.banners = (state.fx.banners || 0) + 1;
    state.fx.lastBanner = { text: text, sub: sub || '', color: color || '#FFD23C', color2: color2 || null, time: Number(state.time.toFixed(3)) };
    new window.TWEEN.Tween(state.director, tweenGroup)
      .to({ bannerScale: 1.0 }, 180)
      .easing(window.TWEEN.Easing.Back.Out)
      .start(tweenClockMs);
  }

  function clearSlowMo() {
    state.juice.slowMoStartMs = 0;
    state.juice.slowMoExpiresAtMs = 0;
    state.juice.slowMoTimer = 0;
    state.juice.slowMoScale = 1;
  }

  function hideQualBanner() {
    if (state.qualBanner.active) state.qualBanner.lastEndMs = performance.now(); // ROUND 5.6c toast grace
    state.qualBanner.active = false;
    state.qualBanner.timer = 0;
    state.qualBanner.expiresAtMs = 0;
    if (state.director.bannerUseDom) {
      state.director.bannerTimer = 0;
    }
    if (elQualBanner) {
      elQualBanner.classList.remove('is-showing', 'is-fading');
      elQualBanner.classList.add('hidden');
      elQualBanner.dataset.visible = 'false';
    }
    if (elQualBannerSub) {
      elQualBannerSub.textContent = '';
      elQualBannerSub.classList.add('hidden');
    }
    state.qualBanner.sub = '';
  }

  // =========================================================================
  // ROUND 5.6c: curriculum teach toasts — a single shared non-modal bar.
  // Rules (report §3/§4): one concept at a time, account teaches once
  // (profile.teach flag lands when the toast is actually displayed), and a
  // toast YIELDS to act/celebration/director banners — while any banner is
  // up the queue waits, then shows 1s after the banner clears (never stacks
  // text on the same frame). Presentation only: no sim state is touched.
  // =========================================================================
  function teachToastBannerBusy() {
    if (state.qualBanner && state.qualBanner.active) return true;
    if (state.director && state.director.bannerTimer > 0.02) return true;
    return false;
  }

  function queueTeachToast(id, text, durSec) {
    if (!id || !text) return false;
    if (!profile.teach) return false;
    if (state.forcedRunIndex !== null) return false; // recheck fix: forced/debug runs never queue teaching (central gate for every toast path)
    if (profile.teach[id]) return false; // already taught
    var fx = state.teachFx;
    if (!fx || fx.toastPending[id] || fx.toastActiveId === id) return false;
    fx.toastPending[id] = true;
    fx.toastQueue.push({ id: id, text: text, dur: clamp(typeof durSec === 'number' ? durSec : 2.5, 0.8, 3.0) });
    return true;
  }

  function showTeachToast(item, nowMs) {
    var fx = state.teachFx;
    fx.toastActiveId = item.id;
    fx.toastExpiresAtMs = nowMs + item.dur * 1000;
    // The account flag lands at display time: this concept is now taught.
    if (profile.teach && !profile.teach[item.id]) {
      profile.teach[item.id] = true;
      saveProfile(profile);
    }
    if (elTeachToast) {
      elTeachToast.textContent = item.text;
      elTeachToast.dataset.teachId = item.id;
      elTeachToast.dataset.visible = 'true';
      elTeachToast.classList.remove('hidden', 'is-showing');
      void elTeachToast.offsetWidth;
      elTeachToast.classList.add('is-showing');
    }
  }

  function hideTeachToast() {
    var fx = state.teachFx;
    if (fx) {
      fx.toastActiveId = '';
      fx.toastExpiresAtMs = 0;
    }
    if (elTeachToast) {
      elTeachToast.classList.remove('is-showing');
      elTeachToast.classList.add('hidden');
      elTeachToast.dataset.visible = 'false';
      elTeachToast.dataset.teachId = '';
    }
  }

  // Drop every queued/pending toast and hide the active one WITHOUT
  // consuming flags (a toast that never displayed has not taught yet; the
  // next natural trigger re-queues it). Run boundaries call this.
  function clearTeachToasts() {
    var fx = state.teachFx;
    if (!fx) return;
    fx.toastQueue.length = 0;
    fx.toastPending = Object.create(null);
    hideTeachToast();
  }

  function updateTeachToasts(nowMs) {
    var fx = state.teachFx;
    if (!fx) return;
    var now = typeof nowMs === 'number' ? nowMs : performance.now();
    // Toasts live only in combat / menu phases — never over the draft,
    // revive, or settlement screens (review fix: no cross-phase leaks).
    var phaseOk = state.phase === 'playing' || state.phase === 'ready';
    if (fx.toastActiveId) {
      // A banner starting mid-toast ends the toast early: teaching text
      // never stacks on top of a banner (review fix).
      if (now >= fx.toastExpiresAtMs || !phaseOk || teachToastBannerBusy()) hideTeachToast();
      else return; // one at a time
    }
    if (!fx.toastQueue.length) return;
    if (!phaseOk) return; // held, not consumed, outside combat/menu
    if (teachToastBannerBusy()) return; // yield: banners own the top strip
    // 1s grace after the last banner cleared before the next toast shows.
    var lastBannerEndMs = Math.max(state.qualBanner.lastEndMs || 0, state.director.bannerEndMs || 0);
    if (lastBannerEndMs > 0 && now - lastBannerEndMs < 1000) return;
    var item = fx.toastQueue.shift();
    showTeachToast(item, now);
  }

  function updateQualBannerUi(nowMs) {
    var qb = state.qualBanner;
    if (!elQualBanner) return;
    var now = typeof nowMs === 'number' ? nowMs : performance.now();
    var remSec = (qb.active && qb.expiresAtMs > 0) ? Math.max(0, (qb.expiresAtMs - now) / 1000) : 0;
    if (!qb.active || remSec <= 0) {
      if (qb.active) {
        hideQualBanner();
      } else if (!elQualBanner.classList.contains('hidden')) {
        elQualBanner.classList.remove('is-showing', 'is-fading');
        elQualBanner.classList.add('hidden');
        elQualBanner.dataset.visible = 'false';
      }
      return;
    }
    if (state.phase !== 'playing') {
      if (!elQualBanner.classList.contains('hidden')) {
        elQualBanner.classList.remove('is-showing', 'is-fading');
        elQualBanner.classList.add('hidden');
        elQualBanner.dataset.visible = 'false';
      }
      return;
    }
    var wasHidden = elQualBanner.classList.contains('hidden');
    elQualBanner.classList.remove('hidden');
    elQualBanner.dataset.visible = 'true';
    if (wasHidden) {
      elQualBanner.classList.remove('is-showing', 'is-fading');
      void elQualBanner.offsetWidth;
    }
    elQualBanner.classList.toggle('is-fading', remSec <= 0.18);
    elQualBanner.classList.toggle('is-showing', remSec > 0.18);
  }

  // Evaluate wall-clock presentation deadlines regardless of phase (playing / draft / adPaused / end).
  function syncPresentationTimers(nowMs) {
    var now = typeof nowMs === 'number' ? nowMs : performance.now();
    if (state.juice.slowMoExpiresAtMs > 0) {
      var slowRemMs = state.juice.slowMoExpiresAtMs - now;
      if (slowRemMs <= 0) {
        state.juice.slowMoTimer = 0;
        // Bounds (slowMoStartMs/slowMoExpiresAtMs) are deliberately NOT cleared
        // here: mainLoop prorates the straddling frame from them and clears the
        // window itself after the feed computation (ROUND52 fix3+fix4;
        // getEffectiveTimeScale is a pure readout and never clears). For frames
        // after expiry the overlap formula yields 0, so stale bounds are inert;
        // state() reporting is gated on slowMoTimer > 0.
      } else {
        state.juice.slowMoTimer = slowRemMs / 1000;
      }
    } else if (state.juice.slowMoTimer > 0 || state.juice.slowMoScale !== 1 || state.juice.slowMoStartMs > 0) {
      clearSlowMo();
    }

    // ROUND 5.8: the ACT banner countdown burns ONLY while combat is
    // visible. In ANY non-playing phase (draft overlay, revive prompt,
    // ad pause — every modal layer), the deadline shifts forward by the
    // frame delta: no overlay can consume an act banner unseen (the act
    // 2/3 defect: z-22 banner expiring by wall clock behind the z-25
    // draft overlay; revive-prompt widening = Codex 5.8 Medium fix).
    // Scoped to act banners (coordinator fix): awakening/evolution
    // banners keep the ROUND 5.2 wall-clock contract verified by smoke
    // W13a (a draft pause dismisses them; nothing leaks past the draft).
    if (state.qualBanner.active && state.qualBanner.actBanner && state.qualBanner.expiresAtMs > 0 &&
        (state.phase !== 'playing' || state.adPaused)) {
      var bFreezeDelta = now - (bannerFreezeLastMs || now);
      if (bFreezeDelta > 0) state.qualBanner.expiresAtMs += bFreezeDelta;
    }
    bannerFreezeLastMs = now;

    if (state.qualBanner.active) {
      var qbRemMs = state.qualBanner.expiresAtMs - now;
      if (qbRemMs <= 0) {
        hideQualBanner();
      } else {
        state.qualBanner.timer = qbRemMs / 1000;
        if (state.director.bannerUseDom) {
          state.director.bannerTimer = state.qualBanner.timer;
        }
        updateQualBannerUi(now);
      }
    } else if (elQualBanner && !elQualBanner.classList.contains('hidden')) {
      hideQualBanner();
    }

    // ROUND 5.8: replay a queued act banner in full the moment combat is
    // visible again (draft closed / ad pause over).
    if (state.acts.pendingBanner && state.phase === 'playing' && !state.adPaused) {
      var pendingAct = state.acts.pendingBanner;
      state.acts.pendingBanner = 0;
      fireActBanner(pendingAct);
    }

    // ROUND 5.8 (Codex recheck Medium): restore a stashed act banner once
    // the banner that interrupted it has expired and combat is visible.
    if (!state.qualBanner.active && state.acts.stashedActBanner && state.phase === 'playing' && !state.adPaused) {
      var stash = state.acts.stashedActBanner;
      state.acts.stashedActBanner = null;
      celebrateQualitative({
        icon: stash.icon, name: stash.name, label: stash.label, sub: stash.sub,
        color: stash.color, dur: stash.remainingMs / 1000, durCap: 1.6,
        slowMoDur: 0, actBanner: true
      });
    }
    syncRunChips();
    syncRunBrief(now);
  }

  // ROUND 5.8: resident in-run chips — act marker (left, whole act) and
  // mutator marker (right, whole run), kept apart so neither is missed.
  var bannerFreezeLastMs = 0;
  var chipCache = { actText: '', mutText: '' };
  function syncRunChips() {
    var inRun = state.phase === 'playing' || state.phase === 'draft' || state.adPaused ||
      state.phase === 'revive' || state.phase === 'prompt';
    if (elActChip) {
      if (inRun) {
        var actDef = ACT_DEFS[state.acts.current - 1] || ACT_DEFS[0];
        var actText = actDef.label + ' · ' + actDef.name;
        if (chipCache.actText !== actText) {
          chipCache.actText = actText;
          elActChip.textContent = actText;
          elActChip.dataset.act = String(state.acts.current);
        }
        elActChip.classList.remove('hidden');
      } else {
        elActChip.classList.add('hidden');
      }
    }
    if (elMutatorChip) {
      var mutRule = (inRun && !state.daily.active && state.runMutator.ruleId)
        ? DAILY_RULE_BY_ID[state.runMutator.ruleId] : null;
      if (mutRule) {
        var mutText = '变异 · ' + mutRule.name;
        if (chipCache.mutText !== mutText) {
          chipCache.mutText = mutText;
          elMutatorChip.textContent = mutText;
          elMutatorChip.dataset.mutator = mutRule.id;
        }
        elMutatorChip.classList.remove('hidden');
      } else if (inRun && state.daily.active) {
        // ROUND 5.7b: daily runs carry their own resident chip in the
        // same slot — personal tier always, 加码 marker on hard runs
        var dailyChipText = '每日 · R' + state.runIndex + ' 档' + (state.daily.hard ? ' · 加码' : '');
        if (chipCache.mutText !== dailyChipText) {
          chipCache.mutText = dailyChipText;
          elMutatorChip.textContent = dailyChipText;
          elMutatorChip.dataset.mutator = state.daily.hard ? 'daily-hard' : 'daily';
        }
        elMutatorChip.classList.remove('hidden');
      } else {
        elMutatorChip.classList.add('hidden');
      }
    }
  }

  // ROUND 5.8: opening briefing card — shows this run's mutator (plus the
  // 上局 → 本局 contrast line) for ~3.2s of VISIBLE combat time; overlays
  // (onboarding / draft / ad pause) freeze its clock instead of eating it.
  var runBriefLastMs = 0;
  function hideRunBrief() {
    state.runBrief.visible = false;
    state.runBrief.expiresAtMs = 0;
    if (elRunBrief) {
      elRunBrief.classList.remove('is-showing');
      elRunBrief.classList.add('hidden');
      elRunBrief.dataset.visible = 'false';
    }
  }
  function syncRunBrief(now) {
    var rb = state.runBrief;
    if (!elRunBrief) { runBriefLastMs = now; return; }
    if (rb.pending) {
      if (state.phase === 'playing' && !state.adPaused && !(state.onboarding && state.onboarding.open)) {
        var rule = rb.daily ? DAILY_RULE_BY_ID[state.daily.ruleId] : DAILY_RULE_BY_ID[rb.mutId];
        var briefBoss = rb.bossId ? describeBoss(rb.bossId, rb.formId) : null;
        rb.pending = false;
        if (rule || briefBoss) {
          elRunBriefMain.textContent = rule ? (rb.daily ? '今日规则：' : '本局变异：') + rule.name : '';
          elRunBriefDesc.textContent = rule ? rule.desc : '';
          var prev = rule && rb.prevMutId ? DAILY_RULE_BY_ID[rb.prevMutId] : null;
          var changedRule = prev && prev.id !== rule.id;
          elRunBriefSub.textContent = changedRule ? '上局：' + prev.name + ' → 本局：' + rule.name : '';
          elRunBriefSub.classList.toggle('hidden', !changedRule);
          if (elRunBriefBoss && briefBoss) {
            var bossLine = 'Boss：' + briefBoss.label + ' — ' + briefBoss.counterTip;
            if (rb.prevBossId && (rb.prevBossId !== rb.bossId || rb.prevFormId !== rb.formId)) {
              bossLine += '（上局：' + describeBoss(rb.prevBossId, rb.prevFormId).label + '）';
            }
            elRunBriefBoss.textContent = bossLine;
            elRunBriefBoss.style.whiteSpace = !briefBoss.formId || (rb.prevBossId && !rb.prevFormId) ? 'normal' : '';
            elRunBriefBoss.classList.remove('hidden');
          }
          elRunBrief.classList.remove('hidden');
          void elRunBrief.offsetWidth;
          elRunBrief.classList.add('is-showing');
          elRunBrief.dataset.visible = 'true';
          rb.expiresAtMs = now + 3200;
          rb.visible = true;
        }
      }
      runBriefLastMs = now;
      return;
    }
    if (rb.visible) {
      var briefFrozen = state.phase === 'draft' || state.adPaused ||
        (state.onboarding && state.onboarding.open);
      if (briefFrozen) {
        var rbDelta = now - (runBriefLastMs || now);
        if (rbDelta > 0) rb.expiresAtMs += rbDelta;
      } else if (state.phase !== 'playing' || now >= rb.expiresAtMs) {
        hideRunBrief();
      }
    }
    runBriefLastMs = now;
  }

  // Reusable Tier 2 Qualitative-Change Celebration Framework (ROUND52 §2)
  // Entry point: celebrateQualitative({ icon, name, label }) — reusable unchanged by future weapon evolution
  // Strictly non-modal: top slide-in banner (<=1.2s) + 0.25s 0.3x slow-mo via existing juice time-dilation + shockwave ring
  function celebrateQualitative(opts) {
    opts = opts || {};
    var nowMs = performance.now();
    var icon = opts.icon || '★';
    var name = String(opts.name || '');
    var label = String(opts.label || '觉醒');
    var sub = String(opts.sub || ''); // ROUND 5.6c: optional one-time teaching sub-line
    var color = opts.color || '#FFD23C';
    // ROUND 5.8: act banners may raise the duration cap (acts 2/3 show 1.6s)
    var durCap = (typeof opts.durCap === 'number' && opts.durCap > 1.2) ? opts.durCap : 1.2;
    var dur = clamp(typeof opts.dur === 'number' ? opts.dur : 1.15, 0.4, durCap);
    var slowMoDur = typeof opts.slowMoDur === 'number' ? Math.max(0, opts.slowMoDur) : 0.25;
    var slowMoScale = typeof opts.slowMoScale === 'number' ? clamp(opts.slowMoScale, 0.1, 1.0) : 0.3;
    var ringRadius = typeof opts.ringRadius === 'number' ? opts.ringRadius : 175;
    var fullText = label + ' · ' + name;

    // ROUND 5.8 (Codex recheck Medium): an act banner already on screen
    // (typically frozen behind a draft) must not be destroyed when a
    // draft pick fires an awakening/evolution banner into the same slot —
    // stash its remaining time; syncPresentationTimers restores it after
    // the interrupting banner expires. A newer act banner supersedes it.
    if (state.qualBanner.active && state.qualBanner.actBanner && !opts.actBanner) {
      var stashRemMs = state.qualBanner.expiresAtMs - nowMs;
      if (stashRemMs > 150) {
        state.acts.stashedActBanner = {
          icon: state.qualBanner.icon, name: state.qualBanner.name,
          label: state.qualBanner.label, sub: state.qualBanner.sub,
          color: state.qualBanner.color, remainingMs: stashRemMs
        };
      }
    } else if (opts.actBanner) {
      state.acts.stashedActBanner = null;
    }

    // 1) Non-modal top slide-in banner (wall-clock auto-dismiss <= 1.2s)
    state.qualBanner.active = true;
    state.qualBanner.actBanner = !!opts.actBanner; // ROUND 5.8: freeze/queue scope flag
    state.qualBanner.icon = icon;
    state.qualBanner.name = name;
    state.qualBanner.label = label;
    state.qualBanner.color = color;
    state.qualBanner.timer = dur;
    state.qualBanner.maxDur = dur;
    state.qualBanner.expiresAtMs = nowMs + dur * 1000;
    state.qualBanner.count = (state.qualBanner.count || 0) + 1;
    state.qualBanner.sub = sub;
    state.qualBanner.lastEvent = {
      icon: icon,
      name: name,
      label: label,
      sub: sub,
      color: color,
      dur: dur,
      slowMoDur: slowMoDur,
      slowMoScale: slowMoScale,
      time: Number(state.time.toFixed(3))
    };

    if (elQualBanner) {
      elQualBanner.style.setProperty('--qual-color', color);
      elQualBanner.style.setProperty('--qual-glow', color);
      if (elQualBannerIcon) elQualBannerIcon.textContent = icon;
      if (elQualBannerLabel) elQualBannerLabel.textContent = label;
      if (elQualBannerName) elQualBannerName.textContent = name;
      if (elQualBannerSub) {
        elQualBannerSub.textContent = sub;
        elQualBannerSub.classList.toggle('hidden', !sub);
      }
      elQualBanner.dataset.label = label;
      elQualBanner.dataset.name = name;
      if (state.phase === 'playing') {
        elQualBanner.dataset.visible = 'true';
        elQualBanner.classList.remove('hidden', 'is-fading', 'is-showing');
        void elQualBanner.offsetWidth;
        elQualBanner.classList.add('is-showing');
      } else {
        elQualBanner.dataset.visible = 'false';
        elQualBanner.classList.remove('is-showing', 'is-fading');
        elQualBanner.classList.add('hidden');
      }
    }

    // Keep unified director banner telemetry in sync while suppressing duplicate canvas center banner
    state.director.bannerText = fullText;
    state.director.bannerSub = '';
    state.director.bannerColor = color;
    state.director.bannerColor2 = null;
    state.director.bannerTimer = dur;
    state.director.bannerScale = 1.0;
    state.director.bannerUseDom = true;
    state.fx.banners = (state.fx.banners || 0) + 1;
    state.fx.lastBanner = { text: fullText, sub: '', color: color, color2: null, time: Number(state.time.toFixed(3)) };

    // 2) Slow-mo (0.25s at 0.3x wall-clock window [start, expiry]) via existing state.juice time-dilation pipeline
    if (slowMoDur > 0 && slowMoScale < 1) {
      var slowMoDeadline = nowMs + slowMoDur * 1000;
      state.juice.slowMoStartMs = nowMs;
      if (state.juice.slowMoExpiresAtMs > nowMs) {
        state.juice.slowMoExpiresAtMs = Math.max(state.juice.slowMoExpiresAtMs, slowMoDeadline);
        state.juice.slowMoScale = Math.min(state.juice.slowMoScale, slowMoScale);
      } else {
        state.juice.slowMoExpiresAtMs = slowMoDeadline;
        state.juice.slowMoScale = slowMoScale;
      }
      state.juice.slowMoTimer = Math.max(0, (state.juice.slowMoExpiresAtMs - nowMs) / 1000);
    }

    // 3) Shockwave ring + sanctioned VFX sparks + gated thin edge pulse (ZERO full-screen flash)
    var p = state.player;
    spawnRingFx(p.x, p.y, ringRadius, color, 0.48, 6, 'ring');
    spawnParticles(p.x, p.y, 12, color, 100, 230, 3, 6, { decorative: true });
    triggerEdgePulse(color, 0.48, 520);

    // 4) Optional L1 SFX impact
    if (opts.sfx) {
      AudioEngine.playSfx(opts.sfx, 1);
    }

    state.fx.qualCelebrations = (state.fx.qualCelebrations || 0) + 1;
    state.fx.lastQualCelebration = state.qualBanner.lastEvent;
    return state.qualBanner.lastEvent;
  }

  function triggerWeaponRepeatFeedback(weaponDef) {
    var p = state.player;
    var wObj = state.weapons[weaponDef.id];
    var curStacks = wObj ? wObj.stacks : 1;
    var floatTxt = weaponDef.name + ' +1';
    state.fx.weaponRepeatPickCount = (state.fx.weaponRepeatPickCount || 0) + 1;
    state.fx.weaponBounceCount = (state.fx.weaponBounceCount || 0) + 1;
    state.fx.weaponBounceId = weaponDef.id;
    state.fx.weaponBounceUntilMs = performance.now() + 360;
    state.fx.lastWeaponBounce = { id: weaponDef.id, stacks: curStacks, time: Number(state.time.toFixed(3)) };
    state.fx.lastWeaponFloatText = floatTxt;
    // Tier 3: strictly NO banner/popup/flash — only weapon-bar icon bounce + single float text
    spawnDmgNum(p.x, p.y - p.radius - 12, floatTxt, false, -1, 'pickup');
    renderHudBuffs(weaponDef.id);
  }

  function triggerWeaponEvent(weaponDef, tierCtx) {
    var wFam = WEAPON_FAMILIES[weaponDef.family] || WEAPON_FAMILIES.gun;
    var audioFam = weaponDef.family === 'gun' ? 'projectile' : (weaponDef.family === 'melee' ? 'giant' : (weaponDef.family === 'build' ? 'build' : 'control'));
    var isFirstCollect = !!(tierCtx && tierCtx.isFirstCollect);
    var isRepeatPick = !!(tierCtx && tierCtx.isRepeatPick);
    state.fx.buffFx++;
    state.lastPick = { id: weaponDef.id, family: weaponDef.family };

    var p = state.player;
    if (isRepeatPick) {
      // Tier 3: Repeat weapon pick (stacking) — quiet, zero banner/popup/flash, bounce + float text only
      triggerWeaponRepeatFeedback(weaponDef);
    } else {
      AudioEngine.playSfx('buff_' + audioFam, 1);

      p.animFlash = 1.0;
      p.animFlashColor = isFirstCollect ? '#FFE066' : wFam.color;
      new window.TWEEN.Tween(p, tweenGroup)
        .to({ animFlash: 0 }, 340)
        .easing(window.TWEEN.Easing.Cubic.Out)
        .start(tweenClockMs);

      p.animScaleX = 1.28;
      p.animScaleY = 0.78;
      p.animJumpY = -14;
      new window.TWEEN.Tween(p, tweenGroup)
        .to({ animScaleX: 1, animScaleY: 1, animJumpY: 0 }, 320)
        .easing(window.TWEEN.Easing.Back.Out)
        .start(tweenClockMs);

      if (isFirstCollect) {
        // Tier 1: Lifetime-first weapon pick — one light burst via existing particle pipeline + fly-to-weapon-bar
        var burstSpawned = spawnParticles(p.x, p.y, 14, '#FFE066', 95, 235, 3, 6, { decorative: true });
        spawnRingFx(p.x, p.y, 130, wFam.color, 0.42, 5.5, 'ring');
        triggerEdgePulse(wFam.color, 0.52, 380);
        state.fx.weaponBurstCount = (state.fx.weaponBurstCount || 0) + 1;
        state.fx.lastWeaponBurst = { id: weaponDef.id, particles: burstSpawned, time: Number(state.time.toFixed(3)) };
      } else {
        triggerEdgePulse(wFam.color, 0.62, 400);
        spawnRingFx(p.x, p.y, 120, wFam.color, 0.40, 5, 'ring');
        spawnParticles(p.x, p.y, 10, wFam.color, 85, 200, 3, 5, { decorative: true });
      }

      renderHudBuffs(weaponDef.id);
      launchFlyingBuffIcon(weaponDef, wFam.color, { isFirstWeapon: isFirstCollect, isWeapon: true });
    }

    // Live 1s weapon demonstration
    if (weaponDef.id === 'w_bee') {
      fireBeeVolley(true);
    } else if (weaponDef.id === 'w_duet') {
      fireDuetShot(true);
    } else if (weaponDef.id === 'w_popcorn') {
      firePopcornVolley(true);
    } else if (weaponDef.id === 'w_cloudline') {
      fireCloudlineShot(true);
    } else if (weaponDef.id === 'w_jumpvolt') {
      fireJumpvoltArc(true);
    } else if (weaponDef.id === 'w_bbq') {
      fireBbqGlob(true);
    } else if (weaponDef.id === 'w_scatter') {
      fireScatterGrenade(true);
    } else if (weaponDef.id === 'w_rollcall') {
      fireRollcallShot(true);
    } else if (weaponDef.id === 'w_oneline') {
      fireOnelineShowcase();
    } else if (weaponDef.id === 'w_halfmoon') {
      performArcSlash(true);
    } else if (weaponDef.id === 'w_nailturret') {
      spawnTurretAtPlayer();
    } else if (weaponDef.id === 'w_moneytree') {
      spawnTreeAtPlayer();
    } else if (weaponDef.id === 'w_satellite') {
      spawnRingFx(p.x, p.y, p.orbitRadius + 10, '#B98CFF', 0.35, 4, 'ring');
    } else {
      onStageCWeaponGained(weaponDef.id, true);
    }
  }

  // Buff Pick 4-Piece Event + 1-Second Live Demo (§7.2, all eased with tween.js)
  function triggerBuffEvent(buffDef, tierCtx) {
    var isRare = buffDef.tier === 'rare' || buffDef.family === 'rare';
    var fam = getBuffDisplayMeta(buffDef);
    var legWeaponId = LEGACY_BUFF_TO_WEAPON[buffDef.id] || null;
    var legWeaponDef = legWeaponId ? WEAPON_BY_ID[legWeaponId] : null;
    var isFirstWeapon = !!(legWeaponDef && tierCtx && tierCtx.isFirstCollect);
    var isRepeatWeapon = !!(legWeaponDef && tierCtx && tierCtx.isRepeatPick);
    state.fx.buffFx++;
    state.lastPick = { id: buffDef.id, family: buffDef.family };

    var p = state.player;
    if (isRepeatWeapon) {
      // Tier 3 for legacy-weaponized buffs (w_halfmoon / w_satellite / w_nailturret / w_moneytree)
      triggerWeaponRepeatFeedback(legWeaponDef);
    } else {
      // 1) Family-specific L1 ZzFX audio signature (rare rules use dedicated golden L1 fanfare)
      AudioEngine.playSfx(isRare ? 'buff_rare' : ('buff_' + buffDef.family), 1);

      // 2) Character kinetic reaction via tween.js (jump / pop / flash tailored to type)
      p.animFlash = 1.0;
      p.animFlashColor = isFirstWeapon ? '#FFE066' : fam.color;
      new window.TWEEN.Tween(p, tweenGroup)
        .to({ animFlash: 0 }, 340)
        .easing(window.TWEEN.Easing.Cubic.Out)
        .start(tweenClockMs);

      if (buffDef.id === 'giant') {
        p.animScaleX = 1.48;
        p.animScaleY = 1.48;
        new window.TWEEN.Tween(p, tweenGroup)
          .to({ animScaleX: 1, animScaleY: 1 }, 420)
          .easing(window.TWEEN.Easing.Elastic.Out)
          .start(tweenClockMs);
        addTrauma(0.28);
      } else {
        p.animScaleX = 1.28;
        p.animScaleY = 0.78;
        p.animJumpY = -14;
        new window.TWEEN.Tween(p, tweenGroup)
          .to({ animScaleX: 1, animScaleY: 1, animJumpY: 0 }, 320)
          .easing(window.TWEEN.Easing.Back.Out)
          .start(tweenClockMs);
      }

      // 3) Family-colored screen-edge pulse + expanding ground ripple (unified VFX pipeline, zero full-screen flash)
      if (isRare) {
        showBanner('稀有规则 · ' + buffDef.name, buffDef.shortRule || buffDef.desc, RARE_COLOR, 1.9, '#FF9E2C');
        triggerEdgePulse(RARE_COLOR, 0.62, 520, '#FF9E2C');
        spawnRingFx(p.x, p.y, 170, RARE_COLOR, 0.50, 6, 'ring');
        spawnRingFx(p.x, p.y, 120, '#FF9E2C', 0.40, 4, 'ring');
        spawnParticles(p.x, p.y, 12, RARE_COLOR, 100, 230, 3, 6, { decorative: true });
      } else if (isFirstWeapon) {
        var legBurst = spawnParticles(p.x, p.y, 14, '#FFE066', 95, 235, 3, 6, { decorative: true });
        spawnRingFx(p.x, p.y, 130, fam.color, 0.42, 5.5, 'ring');
        triggerEdgePulse(fam.color, 0.52, 380);
        state.fx.weaponBurstCount = (state.fx.weaponBurstCount || 0) + 1;
        state.fx.lastWeaponBurst = { id: legWeaponDef.id, particles: legBurst, time: Number(state.time.toFixed(3)) };
      } else {
        triggerEdgePulse(fam.color, 0.72, 420);
        spawnRingFx(p.x, p.y, 125, fam.color, 0.42, 6, 'ring');
        spawnParticles(p.x, p.y, 12, fam.color, 90, 220, 3, 6, { decorative: true });
      }

      // 4) Flying buff icon into HUD stack bar + HUD badge bounce (tween.js)
      renderHudBuffs(buffDef.id);
      launchFlyingBuffIcon(legWeaponDef || buffDef, fam.color, legWeaponDef ? { isFirstWeapon: isFirstWeapon, isWeapon: true } : null);
    }

    // 5) Live demonstration within 1s (immediate showcase!)
    if (isRare) {
      if (buffDef.id === 'rb_greed') {
        spawnRingFx(p.x, p.y, 240, RARE_COLOR, 0.45, 3.5, 'ring');
      } else if (buffDef.id === 'rb_bank') {
        updateDodgeUi();
      }
    } else if (buffDef.family === 'attack' || buffDef.family === 'firerate' || buffDef.family === 'projectile') {
      firePlayerVolley(true);
    } else if (buffDef.id === 'giant') {
      emitGiantStomp(true);
    } else if (buffDef.id === 'arc_slash') {
      performArcSlash(true);
    } else if (buffDef.id === 'turret_deploy') {
      spawnTurretAtPlayer();
    } else if (buffDef.id === 'sapling_plant') {
      spawnTreeAtPlayer();
    } else if (buffDef.id === 'orbit_blade') {
      spawnRingFx(p.x, p.y, p.radius + 54, '#B98CFF', 0.35, 4, 'ring');
    } else if (buffDef.id === 'shockwave') {
      emitRadialKnockback(p.x, p.y, 130, state.stats.knockback * 1.4, 0, state.resonances.res_tempo ? { markDur: 2.0, countTempoMark: true } : null);
    } else if (buffDef.family === 'speed' || buffDef.family === 'vital') {
      spawnRingFx(p.x, p.y, state.stats.pickupRadius, fam.color, 0.36, 3, 'ring');
    }
  }

  function launchFlyingBuffIcon(buffDef, color, opts) {
    opts = opts || {};
    var isFirstW = !!opts.isFirstWeapon;
    if (opts.isWeapon || isFirstW) {
      state.fx.weaponFlyCount = (state.fx.weaponFlyCount || 0) + 1;
      state.fx.lastWeaponFly = { id: buffDef.id, firstCollect: isFirstW, time: Number(state.time.toFixed(3)) };
    }
    if (!stageWrap || !elHudBuffs) return;
    try {
      var wrapRect = stageWrap.getBoundingClientRect();
      if (wrapRect.width <= 0) return;

      var icon = document.createElement('div');
      icon.className = 'fly-buff-icon' + (isFirstW ? ' is-first-weapon' : '');
      icon.dataset.flyId = buffDef.id;
      if (opts.isWeapon || isFirstW) icon.dataset.weaponFly = 'true';
      if (isFirstW) icon.dataset.firstWeaponFly = 'true';
      icon.style.setProperty('--fam-color', color);
      icon.textContent = buffDef.glyph || '✦';
      stageWrap.appendChild(icon);

      var startX = wrapRect.width * 0.5;
      var startY = wrapRect.height * 0.48;
      var targetEl = elHudBuffs.querySelector('[data-weapon-id="' + buffDef.id + '"]') ||
        elHudBuffs.querySelector('[data-buff-id="' + buffDef.id + '"]');
      var endX = wrapRect.width * 0.25;
      var endY = 92;
      if (targetEl) {
        var tr = targetEl.getBoundingClientRect();
        endX = (tr.left - wrapRect.left) + tr.width * 0.5;
        endY = (tr.top - wrapRect.top) + tr.height * 0.5;
      }

      var anim = { x: startX, y: startY, scale: isFirstW ? 1.38 : 1.25, opacity: 1 };
      icon.style.left = startX + 'px';
      icon.style.top = startY + 'px';
      icon.style.transform = 'translate(-50%, -50%) scale(' + anim.scale.toFixed(2) + ')';

      new window.TWEEN.Tween(anim, tweenGroup)
        .to({ x: endX, y: endY, scale: 0.45, opacity: 0.85 }, isFirstW ? 420 : 380)
        .easing(window.TWEEN.Easing.Quadratic.InOut)
        .onUpdate(function () {
          icon.style.left = anim.x.toFixed(1) + 'px';
          icon.style.top = anim.y.toFixed(1) + 'px';
          icon.style.transform = 'translate(-50%, -50%) scale(' + anim.scale.toFixed(2) + ')';
          icon.style.opacity = anim.opacity.toFixed(2);
        })
        .onComplete(function () {
          if (icon.parentNode) icon.parentNode.removeChild(icon);
          if (targetEl) {
            var pop = { s: 1.42 };
            new window.TWEEN.Tween(pop, tweenGroup)
              .to({ s: 1.0 }, 280)
              .easing(window.TWEEN.Easing.Back.Out)
              .onUpdate(function () {
                targetEl.style.transform = 'scale(' + pop.s.toFixed(3) + ')';
              })
              .start(tweenClockMs);
          }
        })
        .start(tweenClockMs);
    } catch (e) {}
  }

  // =========================================================================
  // 9. DEPLOYABLES (Turrets & Sapling Trees, §6 & Assertion 14)
  // =========================================================================
  function spawnTurretAtPlayer() {
    // Enforce cap = 3 active turrets
    var activeTurrets = 0;
    var oldestIdx = -1;
    var minLife = 9999;
    for (var i = 0; i < deployPool.count; i++) {
      var d = deployPool.items[i];
      if (d.kind === 'turret') {
        activeTurrets++;
        if (d.life < minLife) {
          minLife = d.life;
          oldestIdx = i;
        }
      }
    }
    if (activeTurrets >= 3 && oldestIdx >= 0) {
      deployPool.freeAt(oldestIdx);
    }

    var t = deployPool.alloc();
    if (!t) return;
    var ang = simRng() * Math.PI * 2;
    var tStacks = (state.weapons.w_nailturret && state.weapons.w_nailturret.stacks) || state.buffs.turret_deploy || 1;
    t.kind = 'turret';
    t.x = clamp(state.player.x + Math.cos(ang) * 24, 24, W - 24);
    t.y = clamp(state.player.y + Math.sin(ang) * 24, 86, H - 24);
    t.life = 30;
    t.maxLife = 30;
    t.fireTimer = 0.05; // fires almost immediately for 1s live demo
    t.plantedAt = state.time;
    t.stage = 0;
    t.fruitTimer = 0;
    t.maxHp = Math.round(80 * getWeaponBuildHpMul(tStacks));
    t.hp = t.maxHp;
    t.hitFlash = 0;
    t.rootLayers = 0;
    t.hasteTimer = 0;
    t.popScale = 0.3;

    new window.TWEEN.Tween(t, tweenGroup)
      .to({ popScale: 1.0 }, 260)
      .easing(window.TWEEN.Easing.Back.Out)
      .start(tweenClockMs);

    addTrauma(0.22);
    spawnRingFx(t.x, t.y, 48, '#E8A33D', 0.28, 4, 'ring');
    spawnParticles(t.x, t.y, 8, '#E8A33D', 60, 150, 3, 5, { decorative: true });
  }

  function spawnTreeAtPlayer() {
    var activeTrees = 0;
    for (var i = 0; i < deployPool.count; i++) {
      if (deployPool.items[i].kind === 'tree') activeTrees++;
    }
    if (activeTrees >= 3) return;

    var tr = deployPool.alloc();
    if (!tr) return;
    var ang = simRng() * Math.PI * 2;
    var trStacks = (state.weapons.w_moneytree && state.weapons.w_moneytree.stacks) || state.buffs.sapling_plant || 1;
    tr.kind = 'tree';
    tr.x = clamp(state.player.x + Math.cos(ang) * 28, 28, W - 28);
    tr.y = clamp(state.player.y + Math.sin(ang) * 28, 92, H - 28);
    tr.life = 9999;
    tr.maxLife = 9999;
    tr.plantedAt = state.time;
    tr.stage = 0;
    tr.fruitTimer = 0;
    tr.maxHp = Math.round(90 * getWeaponBuildHpMul(trStacks));
    tr.hp = tr.maxHp;
    tr.hitFlash = 0;
    tr.rootLayers = 0;
    tr.hasteTimer = 0;
    tr.popScale = 0.3;

    new window.TWEEN.Tween(tr, tweenGroup)
      .to({ popScale: 1.0 }, 300)
      .easing(window.TWEEN.Easing.Back.Out)
      .start(tweenClockMs);

    updateMoneytreeHpField();
    addTrauma(0.16);
    spawnRingFx(tr.x, tr.y, 44, '#8BD450', 0.28, 3, 'ring');
    spawnParticles(tr.x, tr.y, 8, '#3CF0B0', 50, 130, 3, 5, { decorative: true });
  }

  function updateMoneytreeHpField() {
    var totalHp = 0;
    for (var i = 0; i < deployPool.count; i++) {
      var d = deployPool.items[i];
      if (d.kind === 'tree' && d.hp > 0) totalHp += d.hp;
    }
    state.weaponFx.moneytreeHp = Math.max(0, Math.round(totalHp));
  }

  function updateDeployables(dt) {
    var turretStacks = (state.weapons.w_nailturret && state.weapons.w_nailturret.stacks) || state.buffs.turret_deploy || 0;
    var treeStacks = (state.weapons.w_moneytree && state.weapons.w_moneytree.stacks) || state.buffs.sapling_plant || 0;
    var turretMods = getWeaponAffixMods('w_nailturret');
    var treeMods = getWeaponAffixMods('w_moneytree');
    var activeTurrets = 0;
    var activeTrees = 0;
    var maxRootBonus = 0;
    var stageCActive = {};

    for (var i = deployPool.count - 1; i >= 0; i--) {
      var d = deployPool.items[i];
      if (d.hitFlash > 0) d.hitFlash = Math.max(0, d.hitFlash - dt);

      // Resonance res_sapper (工兵加速): player within 100px grants 2s haste (+40% fire/spawn rate)
      if (state.resonances.res_sapper) {
        var spDx = state.player.x - d.x;
        var spDy = state.player.y - d.y;
        if (spDx * spDx + spDy * spDy <= 100 * 100) {
          if (d.hasteTimer <= 0) {
            state.resonanceFx.sapperHasteProcs++;
            spawnRingFx(d.x, d.y, 28, '#2EE6C8', 0.24, 3, 'ring');
          }
          d.hasteTimer = 2.0;
        } else if (d.hasteTimer > 0) {
          d.hasteTimer = Math.max(0, d.hasteTimer - dt);
        }
      } else if (d.hasteTimer > 0) {
        d.hasteTimer = Math.max(0, d.hasteTimer - dt);
      }
      var sapperMul = d.hasteTimer > 0 ? 1.40 : 1.0;

      if (d.kind === 'turret') {
        activeTurrets++;
        d.life -= dt;
        if (d.life <= 0) {
          spawnParticles(d.x, d.y, 6, '#E8A33D', 40, 100, 2, 4, { decorative: true });
          deployPool.freeAt(i);
          activeTurrets--;
          continue;
        }
        // Rooting growth: +12% dmg per 5s alive, cap +60% (5 layers, ROUND4 §1.6)
        var aliveSec = Math.max(0, state.time - d.plantedAt);
        d.rootLayers = Math.min(5, Math.floor(aliveSec / 5));
        var rootBonus = d.rootLayers * 0.12;
        if (rootBonus > maxRootBonus) maxRootBonus = rootBonus;

        d.fireTimer -= dt * sapperMul;
        if (d.fireTimer <= 0) {
          var tRange = 380 * turretMods.rangeMul;
          var target = findNearestEnemy(d.x, d.y, tRange);
          if (target) {
            d.fireTimer = (1 / 1.6) / turretMods.fireRateMul; // 1.6 shots/s * affix fireRateMul
            var dx = target.x - d.x;
            var dy = target.y - d.y;
            var dist = Math.hypot(dx, dy) || 1;
            var tDmg = state.stats.damage * 0.60 * getWeaponStackDmgMul(turretStacks) * (1 + rootBonus) * turretMods.staticDmgMul;
            state.weaponFx.turretLastShotDmg = Number((tDmg * getBuildAwakeningDmgMul()).toFixed(2));
            spawnPlayerBullet(
              d.x, d.y,
              (dx / dist) * (state.stats.projSpeed * 0.92),
              (dy / dist) * (state.stats.projSpeed * 0.92),
              tDmg,
              Math.max(4.5, state.stats.projSize * 0.85),
              state.stats.pierce + turretMods.extraPierce,
              state.stats.knockback * 0.65,
              true,
              { weaponId: 'w_nailturret', critChance: turretMods.extraCrit }
            );
            state.deployStats.turretShots++;
            AudioEngine.playSfx('turretShoot', 3, { rand: fxRng() });
          } else {
            d.fireTimer = 0.12;
          }
        }
      } else if (d.kind === 'tree') {
        if (d.hp <= 0) {
          spawnRingFx(d.x, d.y, 38, '#FF8C24', 0.25, 3, 'ring');
          spawnParticles(d.x, d.y, 6, '#8BD450', 40, 110, 2, 4, { decorative: true });
          deployPool.freeAt(i);
          continue;
        }
        activeTrees++;
        var age = Math.max(0, state.time - d.plantedAt);
        var newStage = Math.min(3, Math.floor(age / 10)); // 3 stages, 10s each (§6)
        if (newStage > d.stage) {
          d.stage = newStage;
          d.popScale = 1.35;
          new window.TWEEN.Tween(d, tweenGroup)
            .to({ popScale: 1.0 }, 260)
            .easing(window.TWEEN.Easing.Back.Out)
            .start(tweenClockMs);
          spawnRingFx(d.x, d.y, 34 + d.stage * 8, '#3CF0B0', 0.25, 3, 'ring');
        }
        if (d.stage >= 3) {
          d.fruitTimer += dt * treeMods.fireRateMul * sapperMul;
          if (d.fruitTimer >= 8.0) { // Mature: drops 1 crystal fruit (= 3 XP) every 8s
            d.fruitTimer -= 8.0;
            var fa = simRng() * Math.PI * 2;
            spawnGem(
              clamp(d.x + Math.cos(fa) * 22, 16, W - 16),
              clamp(d.y + Math.sin(fa) * 22, 80, H - 16),
              3,
              'fruit'
            );
            state.weaponFx.moneytreeFruits++;
            spawnParticles(d.x, d.y - 8, 6, '#3CF0B0', 40, 110, 2, 4, { decorative: true });
          }
        }
      } else if (d.kind === 'tesla' || d.kind === 'mortar' || d.kind === 'vacuum' || d.kind === 'bombtower' || d.kind === 'barracks' || d.kind === 'wall') {
        var bWid = STAGE_C_BUILD_WEAPON_ID[d.kind];
        var bOw = state.weapons[bWid];
        var bStacks = bOw ? bOw.stacks : 1;
        var bMods = getWeaponAffixMods(bWid);

        if (d.hp <= 0) {
          var deadX = d.x;
          var deadY = d.y;
          var deadKind = d.kind;
          deployPool.freeAt(i);
          if (deadKind === 'bombtower') {
            triggerBombtowerExplosion(deadX, deadY, bStacks, bMods);
          } else {
            spawnRingFx(deadX, deadY, 38, '#E8A33D', 0.25, 3, 'ring');
            spawnParticles(deadX, deadY, 6, '#E8A33D', 40, 110, 2, 4, { decorative: true });
          }
          continue;
        }

        stageCActive[d.kind] = (stageCActive[d.kind] || 0) + 1;

        if (d.kind === 'tesla') {
          d.fireTimer -= dt * sapperMul;
          if (d.fireTimer <= 0) {
            var teslaRange = 260 * bMods.rangeMul;
            var tRes = findTeslaTarget(d.x, d.y, teslaRange);
            if (tRes && tRes.enemy) {
              d.fireTimer = 2.20 / bMods.fireRateMul;
              var te = tRes.enemy;
              var teId = te.id;
              var tx = te.x;
              var ty = te.y;
              var teslaBase = state.stats.damage * 1.50 * getWeaponStackDmgMul(bStacks) * bMods.staticDmgMul;
              var teslaCritCh = clamp(state.stats.critChance + bMods.extraCrit, 0, 0.95);
              var teslaCrit = teslaCritCh > 0 && simRng() < teslaCritCh;
              var teslaDmg = teslaCrit ? teslaBase * state.stats.critMul : teslaBase;
              if (te.isElite || te.type === 'boss') {
                state.weaponFx.teslaEliteStrikes++;
              }
              var teDead = damageEnemy(tRes.idx, teslaDmg, teslaCrit, 0, 0, { weaponId: 'w_tesla' });
              if (!teDead && tRes.idx < enemyPool.count && enemyPool.items[tRes.idx].id === teId) {
                applyEnemyStatus(enemyPool.items[tRes.idx], 'shock', 1.5, { weaponId: 'w_tesla' });
              }
              spawnLightningArc([
                { x: tx, y: Math.max(24, ty - 150) },
                { x: tx, y: ty }
              ], !!(te.isElite || te.type === 'boss'));
              spawnLightningArc([
                { x: d.x, y: d.y - 16 },
                { x: tx, y: ty }
              ], false);
              spawnRingFx(tx, ty, 32, '#6BE0FF', 0.24, 3.5, 'ring');
              spawnParticles(tx, ty, 5, '#6BE0FF', 50, 140, 2.5, 4.5, { decorative: true });
              AudioEngine.playSfx('teslaStrike', 2);
            } else {
              d.fireTimer = 0.14;
            }
          }
        } else if (d.kind === 'mortar') {
          d.fireTimer -= dt * sapperMul;
          if (d.fireTimer <= 0) {
            var mortarMaxR = 420 * bMods.rangeMul;
            var mTarget = findMortarClusterTarget(d.x, d.y, 180, mortarMaxR, 64);
            if (mTarget) {
              d.fireTimer = 1.80 / bMods.fireRateMul;
              var mx = mTarget.x;
              var my = mTarget.y;
              var mDist = Math.hypot(mx - d.x, my - d.y);
              var mDur = clamp(mDist / 380, 0.34, 0.68);
              var mDmg = state.stats.damage * 1.30 * getWeaponStackDmgMul(bStacks) * bMods.staticDmgMul;
              var mCritCh = clamp(state.stats.critChance + bMods.extraCrit, 0, 0.95);
              spawnPlayerBullet(
                d.x, d.y - 10,
                (mx - d.x) / mDur, (my - (d.y - 10)) / mDur,
                mDmg, 7.5, 0, state.stats.knockback * 1.15,
                false,
                {
                  weaponId: 'w_mortar',
                  kind: 'mortar_shell',
                  color: '#E8A33D',
                  critChance: mCritCh,
                  lobStartX: d.x, lobStartY: d.y - 10,
                  lobEndX: mx, lobEndY: my,
                  lobDur: mDur, lobArcH: 74,
                  life: mDur + 0.6
                }
              );
              state.weaponFx.mortarShots++;
              d.popScale = 1.24;
              new window.TWEEN.Tween(d, tweenGroup)
                .to({ popScale: 1.0 }, 200)
                .easing(window.TWEEN.Easing.Back.Out)
                .start(tweenClockMs);
              AudioEngine.playSfx('mortarFire', 3, { rand: fxRng() });
            } else {
              d.fireTimer = 0.14;
            }
          }
        } else if (d.kind === 'vacuum') {
          var vacR = 170 * bMods.rangeMul;
          if (d.pulseTimer > 0) {
            d.pulseTimer -= dt;
            for (var vi = 0; vi < enemyPool.count; vi++) {
              var ve = enemyPool.items[vi];
              var vdx = d.x - ve.x;
              var vdy = d.y - ve.y;
              var vDist = Math.hypot(vdx, vdy);
              if (vDist > 14 && vDist <= vacR + ve.radius) {
                var pullMul = (ve.isElite || ve.type === 'boss') ? 0.30 : 1.0;
                var pullStep = Math.min(vDist - 12, 175 * pullMul * dt);
                ve.x += (vdx / vDist) * pullStep;
                ve.y += (vdy / vDist) * pullStep;
              }
            }
            if (d.pulseTimer <= 0) {
              d.pulseTimer = 0;
              var vacBase = state.stats.damage * 0.40 * getWeaponStackDmgMul(bStacks) * bMods.staticDmgMul;
              var vacCritCh = clamp(state.stats.critChance + bMods.extraCrit, 0, 0.95);
              for (var vi2 = enemyPool.count - 1; vi2 >= 0; vi2--) {
                var ve2 = enemyPool.items[vi2];
                var vdx2 = ve2.x - d.x;
                var vdy2 = ve2.y - d.y;
                if (vdx2 * vdx2 + vdy2 * vdy2 <= (vacR + ve2.radius) * (vacR + ve2.radius)) {
                  var vacCrit = vacCritCh > 0 && simRng() < vacCritCh;
                  var vacDmg = vacCrit ? vacBase * state.stats.critMul : vacBase;
                  damageEnemy(vi2, vacDmg, vacCrit, 0, 0, { weaponId: 'w_vacuum' });
                }
              }
              spawnRingFx(d.x, d.y, vacR * 0.65, '#6BE0FF', 0.26, 3.5, 'ring');
              spawnParticles(d.x, d.y, 6, '#6BE0FF', 45, 130, 2.5, 4.5, { decorative: true });
            }
          } else {
            d.fireTimer -= dt * sapperMul;
            if (d.fireTimer <= 0) {
              d.fireTimer = 5.00 / bMods.fireRateMul;
              d.pulseDur = 0.80;
              d.pulseTimer = 0.80;
              spawnRingFx(d.x, d.y, vacR, '#6BE0FF', 0.40, 2.5, 'ring');
              AudioEngine.playSfx('vacuumPull', 3, { rand: fxRng() });
            }
          }
        } else if (d.kind === 'bombtower') {
          d.fireTimer -= dt * sapperMul;
          if (d.fireTimer <= 0) {
            var btRange = 300 * bMods.rangeMul;
            var btTarget = findNearestEnemy(d.x, d.y, btRange);
            if (btTarget) {
              d.fireTimer = 1.00 / bMods.fireRateMul;
              var btx = btTarget.x;
              var bty = btTarget.y;
              var btDist = Math.hypot(btx - d.x, bty - d.y);
              var btDur = clamp(btDist / 380, 0.24, 0.52);
              var btDmg = state.stats.damage * 0.60 * getWeaponStackDmgMul(bStacks) * bMods.staticDmgMul;
              var btCritCh = clamp(state.stats.critChance + bMods.extraCrit, 0, 0.95);
              spawnPlayerBullet(
                d.x, d.y - 8,
                (btx - d.x) / btDur, (bty - (d.y - 8)) / btDur,
                btDmg, 5.5, 0, state.stats.knockback * 0.70,
                false,
                {
                  weaponId: 'w_bombtower',
                  kind: 'bombtower_bomb',
                  color: '#FF5436',
                  critChance: btCritCh,
                  lobStartX: d.x, lobStartY: d.y - 8,
                  lobEndX: btx, lobEndY: bty,
                  lobDur: btDur, lobArcH: 38,
                  life: btDur + 0.5
                }
              );
              AudioEngine.playSfx('bombtowerShoot', 3, { rand: fxRng() });
            } else {
              d.fireTimer = 0.14;
            }
          }
        } else if (d.kind === 'barracks') {
          var minionCap = Math.min(5, 3 + Math.max(0, bStacks - 1));
          if (minionPool.count < minionCap) {
            d.fireTimer -= dt * sapperMul;
            if (d.fireTimer <= 0) {
              d.fireTimer = 4.00 / bMods.fireRateMul;
              spawnMinionFromBarracks(d.x, d.y, bStacks);
            }
          } else if (d.fireTimer > 0) {
            d.fireTimer = Math.max(0, d.fireTimer - dt * sapperMul);
          }
        }
      }
    }

    state.weaponFx.turretRootBonus = Number(maxRootBonus.toFixed(2));
    updateMoneytreeHpField();
    updateWallHpField();

    // Auto-redeploy expired turrets if player owns stacks (every 4s * build redeploy mul)
    var redeployMul = getBuildRedeployMul();
    if (turretStacks > activeTurrets) {
      state.player.turretRespawnTimer += dt;
      if (state.player.turretRespawnTimer >= 4.0 * redeployMul) {
        state.player.turretRespawnTimer = 0;
        spawnTurretAtPlayer();
      }
    } else {
      state.player.turretRespawnTimer = 0;
    }

    // Auto-redeploy destroyed moneytrees after 6s (* build redeploy mul) if player owns stacks (ROUND4 §3 & §4.1)
    if (treeStacks > activeTrees) {
      state.player.treeRespawnTimer += dt;
      if (state.player.treeRespawnTimer >= 6.0 * redeployMul) {
        state.player.treeRespawnTimer = 0;
        spawnTreeAtPlayer();
      }
    } else {
      state.player.treeRespawnTimer = 0;
    }

    // Auto-redeploy destroyed Stage C buildings after 6s (wall: 8s) * build redeploy mul (ROUND4 §3 & §4.1)
    var respMap = state.player.buildRespawn;
    for (var sbi = 0; sbi < STAGE_C_BUILD_KINDS.length; sbi++) {
      var bk = STAGE_C_BUILD_KINDS[sbi];
      var bWid2 = STAGE_C_BUILD_WEAPON_ID[bk];
      var ownedB = state.weapons[bWid2] && state.weapons[bWid2].stacks > 0;
      if (ownedB && !stageCActive[bk]) {
        respMap[bk] = (respMap[bk] || 0) + dt;
        var respDelay = ((bk === 'wall') ? 8.0 : 6.0) * redeployMul;
        if (respMap[bk] >= respDelay) {
          respMap[bk] = 0;
          spawnStageCBuilding(bk);
        }
      } else {
        respMap[bk] = 0;
      }
    }
  }

  // =========================================================================
  // 9B. STAGE C BUILDINGS, MINES, SPRINGS & MINIONS (ROUND4 §3)
  // =========================================================================
  var STAGE_C_BUILD_KINDS = ['tesla', 'mortar', 'vacuum', 'bombtower', 'barracks', 'wall'];
  var STAGE_C_BUILD_WEAPON_ID = {
    tesla: 'w_tesla',
    mortar: 'w_mortar',
    vacuum: 'w_vacuum',
    bombtower: 'w_bombtower',
    barracks: 'w_barracks',
    wall: 'w_wall'
  };
  var STAGE_C_BUILD_BASE_HP = {
    tesla: 100,
    mortar: 100,
    vacuum: 100,
    bombtower: 75,
    barracks: 110,
    wall: 260
  };
  var teslaCandBuf = [];

  function updateWallHpField() {
    var totalHp = 0;
    for (var i = 0; i < deployPool.count; i++) {
      var d = deployPool.items[i];
      if (d.kind === 'wall' && d.hp > 0) totalHp += d.hp;
    }
    state.weaponFx.wallHp = Math.max(0, Math.round(totalHp));
  }

  function findTeslaTarget(ox, oy, maxRange) {
    var r2 = maxRange * maxRange;
    var bestElite = null;
    var bestEliteIdx = -1;
    var bestElitePri = -1;
    var bestEliteD2 = 1e12;
    teslaCandBuf.length = 0;

    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      var dx = e.x - ox;
      var dy = e.y - oy;
      var d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      if (e.isElite || e.type === 'boss') {
        var pri = e.type === 'boss' ? 2 : 1;
        if (pri > bestElitePri || (pri === bestElitePri && (d2 < bestEliteD2 || (d2 === bestEliteD2 && bestElite && e.id < bestElite.id)))) {
          bestElitePri = pri;
          bestEliteD2 = d2;
          bestElite = e;
          bestEliteIdx = i;
        }
      } else {
        teslaCandBuf.push(i);
      }
    }
    if (bestElite) return { enemy: bestElite, idx: bestEliteIdx };
    if (teslaCandBuf.length > 0) {
      var pickIdx = teslaCandBuf[Math.floor(simRng() * teslaCandBuf.length)];
      return { enemy: enemyPool.items[pickIdx], idx: pickIdx };
    }
    return null;
  }

  function findMortarClusterTarget(ox, oy, minRange, maxRange, clusterR) {
    var minR2 = minRange * minRange;
    var maxR2 = maxRange * maxRange;
    var clR2 = clusterR * clusterR;
    var best = null;
    var bestCount = -1;
    var bestDist2 = 1e12;

    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      var dx = e.x - ox;
      var dy = e.y - oy;
      var d2 = dx * dx + dy * dy;
      if (d2 < minR2 || d2 > maxR2) continue;
      var cnt = 0;
      for (var j = 0; j < enemyPool.count; j++) {
        var o = enemyPool.items[j];
        var odx = o.x - e.x;
        var ody = o.y - e.y;
        if (odx * odx + ody * ody <= clR2) cnt++;
      }
      if (cnt > bestCount || (cnt === bestCount && (d2 < bestDist2 || (d2 === bestDist2 && best && e.id < best.id)))) {
        bestCount = cnt;
        bestDist2 = d2;
        best = e;
      }
    }
    return best;
  }

  function spawnStageCBuilding(kind) {
    var wid = STAGE_C_BUILD_WEAPON_ID[kind];
    if (!wid) return null;
    var wOw = state.weapons[wid];
    var stacks = (wOw && wOw.stacks) ? wOw.stacks : 1;
    var hpMul = getWeaponBuildHpMul(stacks);
    var newMaxHp = Math.round((STAGE_C_BUILD_BASE_HP[kind] || 100) * hpMul);

    // If an active building of this kind already exists, scale its HP up (+25%/stack)
    for (var ei = 0; ei < deployPool.count; ei++) {
      var ex = deployPool.items[ei];
      if (ex.kind === kind && ex.hp > 0) {
        var delta = Math.max(0, newMaxHp - ex.maxHp);
        ex.maxHp = newMaxHp;
        ex.hp = Math.min(newMaxHp, ex.hp + delta);
        ex.popScale = 1.25;
        new window.TWEEN.Tween(ex, tweenGroup)
          .to({ popScale: 1.0 }, 240)
          .easing(window.TWEEN.Easing.Back.Out)
          .start(tweenClockMs);
        if (kind === 'wall') updateWallHpField();
        return ex;
      }
    }

    var d = deployPool.alloc();
    if (!d) return null;
    var p = state.player;
    var offDist = (kind === 'wall') ? 36 : 26;
    var ang;
    if (kind === 'wall') {
      var ne = findNearestEnemy(p.x, p.y, 400);
      ang = ne ? Math.atan2(ne.y - p.y, ne.x - p.x) : Math.atan2(p.faceY, p.faceX);
    } else {
      ang = simRng() * Math.PI * 2;
    }

    d.kind = kind;
    d.x = clamp(p.x + Math.cos(ang) * offDist, 28, W - 28);
    d.y = clamp(p.y + Math.sin(ang) * offDist, 92, H - 28);
    d.life = 9999;
    d.maxLife = 9999;
    d.plantedAt = state.time;
    d.stage = 0;
    d.fruitTimer = 0;
    d.maxHp = newMaxHp;
    d.hp = newMaxHp;
    d.hitFlash = 0;
    d.rootLayers = 0;
    d.hasteTimer = 0;
    d.pulseTimer = 0;
    d.pulseDur = 0.80;
    d.radius = (kind === 'wall') ? 22 : 16;
    d.popScale = 0.3;

    if (kind === 'tesla') d.fireTimer = 0.25;
    else if (kind === 'mortar') d.fireTimer = 0.25;
    else if (kind === 'vacuum') d.fireTimer = 0.30;
    else if (kind === 'bombtower') d.fireTimer = 0.25;
    else if (kind === 'barracks') d.fireTimer = 0.20;
    else d.fireTimer = 0;

    new window.TWEEN.Tween(d, tweenGroup)
      .to({ popScale: 1.0 }, 260)
      .easing(window.TWEEN.Easing.Back.Out)
      .start(tweenClockMs);

    if (kind === 'wall') {
      updateWallHpField();
      AudioEngine.playSfx('wallDeploy', 3, { rand: fxRng() });
    }
    addTrauma(0.16);
    spawnRingFx(d.x, d.y, 44, '#E8A33D', 0.28, 3.5, 'ring');
    spawnParticles(d.x, d.y, 6, '#E8A33D', 50, 130, 2.5, 4.5, { decorative: true });
    return d;
  }

  function triggerBombtowerExplosion(bx, by, stacks, mods) {
    var radius = 90 * (mods ? mods.rangeMul : 1.0);
    var baseDmg = state.stats.damage * 3.0 * getWeaponStackDmgMul(stacks) * (mods ? mods.staticDmgMul : 1.0);
    var critCh = clamp(state.stats.critChance + (mods ? mods.extraCrit : 0), 0, 0.95);

    state.weaponFx.bombtowerBlasts++;
    spawnRingFx(bx, by, radius, '#FF5436', 0.38, 7, 'ring');
    spawnRingFx(bx, by, radius * 0.60, '#FFD23C', 0.26, 4.5, 'ring');
    spawnParticles(bx, by, getParticleBudget().killCount, '#FF7A36', 80, 250, 4, 7.5, { isKill: true });
    addTrauma(0.48);
    AudioEngine.playSfx('explosion', 2);

    // Documented deviation (ROUND4 §3): player takes knockback ONLY, NO damage!
    var p = state.player;
    var pdx = p.x - bx;
    var pdy = p.y - by;
    var pDist = Math.hypot(pdx, pdy);
    if (pDist <= radius + p.radius) {
      var pnx = pDist > 0.1 ? pdx / pDist : 1;
      var pny = pDist > 0.1 ? pdy / pDist : 0;
      p.vx += pnx * 240;
      p.vy += pny * 240;
    }

    // Damages ENEMIES ONLY
    var beforeDmg = state.weaponFx.dmgByWeapon.w_bombtower || 0;
    for (var i = enemyPool.count - 1; i >= 0; i--) {
      var e = enemyPool.items[i];
      var dx = e.x - bx;
      var dy = e.y - by;
      var dist = Math.hypot(dx, dy);
      if (dist <= radius + e.radius) {
        var nx = dist > 0.1 ? dx / dist : 1;
        var ny = dist > 0.1 ? dy / dist : 0;
        var isCrit = critCh > 0 && simRng() < critCh;
        var dmg = isCrit ? baseDmg * state.stats.critMul : baseDmg;
        damageEnemy(i, dmg, isCrit, nx * 240, ny * 240, { weaponId: 'w_bombtower' });
      }
    }
    var afterDmg = state.weaponFx.dmgByWeapon.w_bombtower || 0;
    state.weaponFx.bombtowerBlastDmg = Number(((state.weaponFx.bombtowerBlastDmg || 0) + Math.max(0, afterDmg - beforeDmg)).toFixed(2));
  }

  function spawnMineAtPlayer(atExactOffset) {
    var wMine = state.weapons.w_mines;
    if (!wMine || wMine.stacks <= 0) return null;
    // HARD CAP 12 mines: remove oldest before planting new one
    if (minePool.count >= 12) {
      var oldestIdx = 0;
      var minTime = minePool.items[0].plantedAt;
      for (var mi = 1; mi < minePool.count; mi++) {
        if (minePool.items[mi].plantedAt < minTime) {
          minTime = minePool.items[mi].plantedAt;
          oldestIdx = mi;
        }
      }
      minePool.freeAt(oldestIdx);
    }

    var m = minePool.alloc();
    if (!m) return null;
    var p = state.player;
    var mods = getWeaponAffixMods('w_mines');
    var pSpd = Math.hypot(p.vx, p.vy);
    var mx, my;
    if (pSpd > 25) {
      // Along player's movement trail (slightly behind travel direction)
      mx = p.x - (p.vx / pSpd) * 16;
      my = p.y - (p.vy / pSpd) * 16;
    } else if (atExactOffset) {
      mx = p.x + 18;
      my = p.y;
    } else {
      var ang = simRng() * Math.PI * 2;
      mx = p.x + Math.cos(ang) * (14 + simRng() * 14);
      my = p.y + Math.sin(ang) * (14 + simRng() * 14);
    }

    m.x = clamp(mx, 20, W - 20);
    m.y = clamp(my, 82, H - 20);
    m.plantedAt = state.time + minePool.count * 0.0001;
    m.armTimer = 0.08;
    m.triggerDelay = -1;
    m.radius = 52 * mods.rangeMul;
    m.dmg = state.stats.damage * 1.00 * getWeaponStackDmgMul(wMine.stacks) * mods.staticDmgMul;
    m.critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    m.knockback = state.stats.knockback * 1.05;
    m.popScale = 0.35;

    new window.TWEEN.Tween(m, tweenGroup)
      .to({ popScale: 1.0 }, 180)
      .easing(window.TWEEN.Easing.Back.Out)
      .start(tweenClockMs);

    AudioEngine.playSfx('minePlant', 3, { rand: fxRng() });
    return m;
  }

  function detonateMineAt(idx) {
    if (idx < 0 || idx >= minePool.count) return;
    var m = minePool.items[idx];
    var mx = m.x;
    var my = m.y;
    var rad = m.radius;
    var baseDmg = m.dmg;
    var critCh = m.critChance;
    var kb = m.knockback;
    minePool.freeAt(idx);

    // Chain explosions: stagger nearby armed mines by 0.15s (ROUND4 §3)
    var chainR = rad * 1.55;
    var chainR2 = chainR * chainR;
    for (var ci = 0; ci < minePool.count; ci++) {
      var om = minePool.items[ci];
      if (om.triggerDelay < 0) {
        var cdx = om.x - mx;
        var cdy = om.y - my;
        if (cdx * cdx + cdy * cdy <= chainR2) {
          om.triggerDelay = 0.15;
        }
      }
    }

    // Damage enemies within radius 52
    for (var ei = enemyPool.count - 1; ei >= 0; ei--) {
      var e = enemyPool.items[ei];
      var dx = e.x - mx;
      var dy = e.y - my;
      var dist = Math.hypot(dx, dy);
      if (dist <= rad + e.radius) {
        var nx = dist > 0.1 ? dx / dist : 1;
        var ny = dist > 0.1 ? dy / dist : 0;
        var isCrit = critCh > 0 && simRng() < critCh;
        var dmg = isCrit ? baseDmg * state.stats.critMul : baseDmg;
        damageEnemy(ei, dmg, isCrit, nx * kb, ny * kb, { weaponId: 'w_mines' });
      }
    }

    spawnRingFx(mx, my, rad, '#FF8C24', 0.26, 4.5, 'ring');
    spawnParticles(mx, my, 5, '#FFD23C', 50, 150, 2.5, 4.5, { decorative: true });
    AudioEngine.playSfx('mineExplode', 3, { rand: fxRng() });
  }

  function updateMinesWeapon(dt) {
    var wMine = state.weapons.w_mines;
    if (wMine && wMine.stacks > 0) {
      var mods = getWeaponAffixMods('w_mines');
      state.player.mineLayCd -= dt;
      if (state.player.mineLayCd <= 0) {
        state.player.mineLayCd = 1.20 / mods.fireRateMul;
        spawnMineAtPlayer(false);
      }
    }
    if (minePool.count <= 0) return;

    // 1) Process staggered chain countdowns
    for (var i = minePool.count - 1; i >= 0; i--) {
      var m = minePool.items[i];
      if (m.armTimer > 0) m.armTimer = Math.max(0, m.armTimer - dt);
      if (m.triggerDelay >= 0) {
        m.triggerDelay -= dt;
        if (m.triggerDelay <= 0) {
          detonateMineAt(i);
          continue;
        }
      }
    }

    // 2) Enemy proximity triggers armed idle mines
    for (var j = minePool.count - 1; j >= 0; j--) {
      var m2 = minePool.items[j];
      if (m2.armTimer > 0 || m2.triggerDelay >= 0) continue;
      var triggered = false;
      var mcx = clamp(Math.floor(m2.x / GRID_CELL), 0, GRID_COLS - 1);
      var mcy = clamp(Math.floor(m2.y / GRID_CELL), 0, GRID_ROWS - 1);
      for (var gy = Math.max(0, mcy - 1); gy <= Math.min(GRID_ROWS - 1, mcy + 1) && !triggered; gy++) {
        for (var gx = Math.max(0, mcx - 1); gx <= Math.min(GRID_COLS - 1, mcx + 1) && !triggered; gx++) {
          var cell = gy * GRID_COLS + gx;
          var cnt = gridCounts[cell];
          var base = cell * GRID_CAP;
          for (var k = 0; k < cnt; k++) {
            var eIdx = gridBuckets[base + k];
            if (eIdx >= enemyPool.count) continue;
            var e = enemyPool.items[eIdx];
            var dx = e.x - m2.x;
            var dy = e.y - m2.y;
            var trigR = 24 + e.radius;
            if (dx * dx + dy * dy <= trigR * trigR) {
              triggered = true;
              break;
            }
          }
        }
      }
      if (triggered) {
        detonateMineAt(j);
      }
    }
  }

  function spawnSpringAtPlayer() {
    // HARD CAP 3 spring pads
    if (springPool.count >= 3) {
      var oldestIdx = 0;
      var minTime = springPool.items[0].plantedAt;
      for (var si = 1; si < springPool.count; si++) {
        if (springPool.items[si].plantedAt < minTime) {
          minTime = springPool.items[si].plantedAt;
          oldestIdx = si;
        }
      }
      springPool.freeAt(oldestIdx);
    }
    var sp = springPool.alloc();
    if (!sp) return null;
    var p = state.player;
    var ne = findNearestEnemy(p.x, p.y, 320);
    var ang = ne ? Math.atan2(ne.y - p.y, ne.x - p.x) : Math.atan2(p.faceY, p.faceX);
    sp.x = clamp(p.x + Math.cos(ang) * 24, 24, W - 24);
    sp.y = clamp(p.y + Math.sin(ang) * 24, 86, H - 24);
    sp.plantedAt = state.time + springPool.count * 0.0001;
    sp.cooldown = 0;
    sp.radius = 22;
    sp.bounceAnim = 0;
    sp.popScale = 0.35;

    new window.TWEEN.Tween(sp, tweenGroup)
      .to({ popScale: 1.0 }, 240)
      .easing(window.TWEEN.Easing.Back.Out)
      .start(tweenClockMs);

    spawnRingFx(sp.x, sp.y, 34, '#FFD23C', 0.25, 3, 'ring');
    return sp;
  }

  function updateSpringsWeapon(dt) {
    var wSpr = state.weapons.w_spring;
    if (wSpr && wSpr.stacks > 0 && springPool.count < 3) {
      state.player.springDeployCd -= dt;
      if (state.player.springDeployCd <= 0) {
        state.player.springDeployCd = 5.0;
        var p = state.player;
        var tooClose = false;
        for (var ci = 0; ci < springPool.count; ci++) {
          if (Math.hypot(springPool.items[ci].x - p.x, springPool.items[ci].y - p.y) < 75) {
            tooClose = true;
            break;
          }
        }
        if (!tooClose) spawnSpringAtPlayer();
      }
    }
    if (springPool.count <= 0) return;

    var stacks = (wSpr && wSpr.stacks) ? wSpr.stacks : 1;
    var mods = getWeaponAffixMods('w_spring');
    var fallBase = state.stats.damage * 0.90 * getWeaponStackDmgMul(stacks) * mods.staticDmgMul;
    var critCh = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    var p2 = state.player;

    for (var i = 0; i < springPool.count; i++) {
      var pad = springPool.items[i];
      if (pad.cooldown > 0) pad.cooldown = Math.max(0, pad.cooldown - dt);
      if (pad.bounceAnim > 0) pad.bounceAnim = Math.max(0, pad.bounceAnim - dt * 4.5);
      if (pad.cooldown > 0) continue;

      var pcx = clamp(Math.floor(pad.x / GRID_CELL), 0, GRID_COLS - 1);
      var pcy = clamp(Math.floor(pad.y / GRID_CELL), 0, GRID_ROWS - 1);
      var launchedAny = false;
      for (var gy = Math.max(0, pcy - 1); gy <= Math.min(GRID_ROWS - 1, pcy + 1) && !launchedAny; gy++) {
        for (var gx = Math.max(0, pcx - 1); gx <= Math.min(GRID_COLS - 1, pcx + 1) && !launchedAny; gx++) {
          var cell = gy * GRID_COLS + gx;
          var cnt = gridCounts[cell];
          var base = cell * GRID_CAP;
          for (var k = 0; k < cnt; k++) {
            var eIdx = gridBuckets[base + k];
            if (eIdx >= enemyPool.count) continue;
            var e = enemyPool.items[eIdx];
            if (e.airTimer > 0) continue;
            var dx = e.x - pad.x;
            var dy = e.y - pad.y;
            var trigR = pad.radius + e.radius;
            if (dx * dx + dy * dy <= trigR * trigR) {
              launchedAny = true;
              pad.cooldown = 1.00 / mods.fireRateMul;
              pad.bounceAnim = 1.0;

              var kdx = e.x - p2.x;
              var kdy = e.y - p2.y;
              var kd = Math.hypot(kdx, kdy);
              var nx = kd > 0.1 ? kdx / kd : 1;
              var ny = kd > 0.1 ? kdy / kd : 0;

              if (e.isElite || e.type === 'boss') {
                // Elites / Boss: knockback ONLY (no launch, no unbalance)
                e.vx += nx * 240 * e.kbRes;
                e.vy += ny * 240 * e.kbRes;
              } else {
                // Small / normal enemy: launch (unbalance status) + fall damage on landing + knockback
                applyEnemyStatus(e, 'unbalance', 1.15, { weaponId: 'w_spring' });
                var isCrit = critCh > 0 && simRng() < critCh;
                e.airDur = 0.42;
                e.airTimer = 0.42;
                e.airLandDmg = isCrit ? fallBase * state.stats.critMul : fallBase;
                e.airLandCrit = isCrit;
                e.airKbX = nx * 210;
                e.airKbY = ny * 210;
                e.vx += nx * 130 * e.kbRes;
                e.vy += ny * 130 * e.kbRes;
                state.weaponFx.springLaunches++;
              }
              spawnRingFx(pad.x, pad.y, 38, '#FFD23C', 0.24, 3.5, 'ring');
              spawnParticles(pad.x, pad.y, 4, '#FFD23C', 45, 130, 2, 4, { decorative: true });
              AudioEngine.playSfx('springBoing', 3, { rand: fxRng() });
              break;
            }
          }
        }
      }
    }
  }

  function spawnMinionFromBarracks(bx, by, stacks) {
    // HARD CAP 5 robot minions total
    if (minionPool.count >= 5) return null;
    var m = minionPool.alloc();
    if (!m) return null;
    var ang = simRng() * Math.PI * 2;
    var maxHp = Math.round(36 * getWeaponBuildHpMul(stacks));
    m.x = clamp(bx + Math.cos(ang) * 18, 16, W - 16);
    m.y = clamp(by + Math.sin(ang) * 18, 78, H - 16);
    m.vx = 0;
    m.vy = 0;
    m.maxHp = maxHp;
    m.hp = maxHp;
    m.radius = 10;
    m.hitCd = 0;
    m.hitFlash = 0;
    m.faceX = 1;
    m.popScale = 0.35;

    new window.TWEEN.Tween(m, tweenGroup)
      .to({ popScale: 1.0 }, 200)
      .easing(window.TWEEN.Easing.Back.Out)
      .start(tweenClockMs);

    state.weaponFx.minionsAlive = minionPool.count;
    spawnParticles(m.x, m.y, 4, '#E8A33D', 35, 95, 2, 3.5, { decorative: true });
    AudioEngine.playSfx('barracksSpawn', 3, { rand: fxRng() });
    return m;
  }

  function updateMinions(dt) {
    if (minionPool.count <= 0) {
      state.weaponFx.minionsAlive = 0;
      return;
    }
    var wBar = state.weapons.w_barracks;
    var stacks = (wBar && wBar.stacks) ? wBar.stacks : 1;
    var mods = getWeaponAffixMods('w_barracks');
    var baseDmg = state.stats.damage * 0.50 * getWeaponStackDmgMul(stacks) * mods.staticDmgMul;
    var critCh = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    var seekRange = 620 * mods.rangeMul;

    for (var i = minionPool.count - 1; i >= 0; i--) {
      var m = minionPool.items[i];
      if (m.hitCd > 0) m.hitCd = Math.max(0, m.hitCd - dt);
      if (m.hitFlash > 0) m.hitFlash = Math.max(0, m.hitFlash - dt);
      if (m.hp <= 0) {
        spawnParticles(m.x, m.y, 5, '#E8A33D', 45, 130, 2, 4, { decorative: true });
        minionPool.freeAt(i);
        continue;
      }

      var target = findNearestEnemy(m.x, m.y, seekRange);
      if (target) {
        var dx = target.x - m.x;
        var dy = target.y - m.y;
        var dist = Math.hypot(dx, dy) || 1;
        var spd = 195;
        m.vx = (dx / dist) * spd;
        m.vy = (dy / dist) * spd;
        if (Math.abs(dx) > 1) m.faceX = dx >= 0 ? 1 : -1;
      } else {
        // Orbit/follow player loosely when no enemies present
        var pdx = state.player.x - m.x;
        var pdy = state.player.y - m.y;
        var pDist = Math.hypot(pdx, pdy) || 1;
        if (pDist > 52) {
          m.vx = (pdx / pDist) * 140;
          m.vy = (pdy / pDist) * 140;
          m.faceX = pdx >= 0 ? 1 : -1;
        } else {
          m.vx *= 0.85;
          m.vy *= 0.85;
        }
      }

      m.x = clamp(m.x + m.vx * dt, 14, W - 14);
      m.y = clamp(m.y + m.vy * dt, 76, H - 14);

      // Contact attack against nearest overlapping enemy via spatial grid
      if (m.hitCd <= 0 && enemyPool.count > 0) {
        var mcx = clamp(Math.floor(m.x / GRID_CELL), 0, GRID_COLS - 1);
        var mcy = clamp(Math.floor(m.y / GRID_CELL), 0, GRID_ROWS - 1);
        var attacked = false;
        for (var gy = Math.max(0, mcy - 1); gy <= Math.min(GRID_ROWS - 1, mcy + 1) && !attacked; gy++) {
          for (var gx = Math.max(0, mcx - 1); gx <= Math.min(GRID_COLS - 1, mcx + 1) && !attacked; gx++) {
            var cell = gy * GRID_COLS + gx;
            var cnt = gridCounts[cell];
            var base = cell * GRID_CAP;
            for (var k = 0; k < cnt; k++) {
              var eIdx = gridBuckets[base + k];
              if (eIdx >= enemyPool.count) continue;
              var e = enemyPool.items[eIdx];
              var edx = e.x - m.x;
              var edy = e.y - m.y;
              var hitR = m.radius + e.radius + 3;
              if (edx * edx + edy * edy <= hitR * hitR) {
                attacked = true;
                m.hitCd = 0.55 / mods.fireRateMul;
                var ed = Math.hypot(edx, edy) || 1;
                var isCrit = critCh > 0 && simRng() < critCh;
                var dmg = isCrit ? baseDmg * state.stats.critMul : baseDmg;
                var enemyRetaliate = Math.max(4, Math.round(e.dmg * 0.55));
                damageEnemy(eIdx, dmg, isCrit, (edx / ed) * 90, (edy / ed) * 90, { weaponId: 'w_barracks' });
                m.hp = Math.max(0, m.hp - enemyRetaliate);
                m.hitFlash = 0.12;
                spawnParticles(m.x, m.y, 3, '#6BE0FF', 30, 90, 2, 3.5, { decorative: true });
                break;
              }
            }
          }
        }
      }
    }
    state.weaponFx.minionsAlive = minionPool.count;
  }

  function onStageCWeaponGained(weaponId, isShowcase) {
    if (weaponId === 'w_tesla') spawnStageCBuilding('tesla');
    else if (weaponId === 'w_mortar') spawnStageCBuilding('mortar');
    else if (weaponId === 'w_vacuum') spawnStageCBuilding('vacuum');
    else if (weaponId === 'w_bombtower') spawnStageCBuilding('bombtower');
    else if (weaponId === 'w_barracks') spawnStageCBuilding('barracks');
    else if (weaponId === 'w_wall') spawnStageCBuilding('wall');
    else if (weaponId === 'w_mines') spawnMineAtPlayer(true);
    else if (weaponId === 'w_spring') spawnSpringAtPlayer();
    else if (weaponId === 'w_reaper' && isShowcase) fireReaperScythe(true);
    else if (weaponId === 'w_sidekick') {
      state.player.sidekickInit = true;
      state.player.sidekickX = clamp(state.player.x + 32, 20, W - 20);
      state.player.sidekickY = clamp(state.player.y - 20, 82, H - 20);
      if (isShowcase) fireSidekickBolt(true);
    }
  }

  // =========================================================================
  // 10. ENEMY SPAWNING & DIRECTOR (§3, §4)
  // =========================================================================
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function pickEdgePoint(minDistFromPlayer, forcedSide) {
    var px = state.player.x;
    var py = state.player.y;
    var bestX = 0, bestY = 0, bestEdgeX = 0, bestEdgeY = 0, bestDist = -1;

    for (var tries = 0; tries < 24; tries++) {
      var side = (forcedSide !== undefined && forcedSide !== null) ? forcedSide : Math.floor(simRng() * 4);
      var x, y, ex, ey;
      if (side === 0) { // top
        x = 24 + simRng() * (W - 48);
        y = -18;
        ex = x; ey = 8;
      } else if (side === 1) { // right
        x = W + 18;
        y = clamp(py + (simRng() - 0.5) * 560, 84, H - 24);
        ex = W - 8; ey = y;
      } else if (side === 2) { // bottom
        x = 24 + simRng() * (W - 48);
        y = H + 18;
        ex = x; ey = H - 8;
      } else { // left
        x = -18;
        y = clamp(py + (simRng() - 0.5) * 560, 84, H - 24);
        ex = 8; ey = y;
      }
      var d = Math.hypot(x - px, y - py);
      if (d >= minDistFromPlayer) {
        return { x: x, y: y, edgeX: ex, edgeY: ey, side: side };
      }
      if (d > bestDist) {
        bestDist = d;
        bestX = x; bestY = y; bestEdgeX = ex; bestEdgeY = ey;
      }
    }
    return { x: bestX, y: bestY, edgeX: bestEdgeX, edgeY: bestEdgeY, side: 0 };
  }

  function queueEnemySpawn(type, x, y, edgeX, edgeY, isElite, isBoss, eventElite) {
    if (enemyPool.count + spawnWarnPool.count >= MAX_ENEMIES && !isBoss && !isElite) return false;
    var sw = spawnWarnPool.alloc();
    if (!sw) return false;
    var def = ENEMY_DEFS[type] || ENEMY_DEFS.chaser;
    sw.x = x;
    sw.y = y;
    sw.edgeX = edgeX;
    sw.edgeY = edgeY;
    sw.type = type;
    sw.duration = isBoss ? 0.50 : 0.36;
    sw.timer = sw.duration;
    sw.isElite = !!isElite;
    sw.isBoss = !!isBoss;
    sw.eventElite = !!eventElite; // ROUND 5.6: 1:30 elite-event marker
    sw.color = isBoss ? BOSS_BY_ID[state.bossId].color : (isElite ? '#FFD23C' : def.color);
    state.fx.spawnFx++;
    return true;
  }

  function spawnEnemyImmediate(type, x, y, opts) {
    opts = opts || {};
    if (enemyPool.count >= MAX_ENEMIES && type !== 'boss' && !opts.forceCap) {
      return null;
    }
    var e = enemyPool.alloc();
    if (!e) return null;

    var def = ENEMY_DEFS[type] || ENEMY_DEFS.chaser;
    var hpMul = 1 + (Math.min(state.time, MATCH_DURATION) / MATCH_DURATION) * 0.6;
    // ROUND 5.7/5.8 rule 'regen': hardier swarm (daily rule or run mutator)
    var dailyModsH = getActiveRuleMods();
    if (dailyModsH && dailyModsH.enemyHpMul) hpMul *= dailyModsH.enemyHpMul;
    // Round 5 calibration (coordinator, enemy-only knob): Run 2 density alone fed
    // bot XP and could not pull the 95% clear rate back into band, so Run 2 gets
    // enemy HP scaling instead (ramp on newly spawned non-elite/non-boss enemies;
    // the cap was widened in steps across rounds — current value and history in
    // the cal notes directly below). Run 1 gets its own smaller ramp (5.1);
    // Run 3 gets its own ramp further below (5.5 cal6).
    if (state.runIndex === 2 && state.time > 90 && type !== 'elite' && type !== 'boss') {
      // 5.5 cal4: ramp cap 0.85 -> 1.05. The debut-cap fix removed the R2
      // debut bursts and both Run 2 groups floated over band (90/95 at
      // density 1.14); density could not be the compensating lever (it feeds
      // the dash bot — cal3), so the HP ramp does the extra work.
      // 5.5 cal5: cap 1.05 -> 1.20 — cal4 landed no-dash at 85% but the dash
      // group still sat at 90%; one more ramp step is the remaining lever
      // that taxes the dash bot's throughput without feeding it density.
      // 5.6 cal-A: cap 1.20 -> 1.45 — the 1:30 elite event's extra draft
      // (existing elite chest path) plus the denser first band lifted the
      // dash group to 95% and the legacy group to 100% (no-dash held 80%);
      // the ramp is the established Run 2 lever (5.1 cal2 showed damage/
      // speed overshoot the dash group on this run).
      // 5.6 cal-E: cap REVERTED 1.45 -> 1.20. Across cal-A/B/D the raised
      // ramp read no-dash Run 2 at 95/90/95 vs 80% at 1.20 (three builds,
      // consistent direction — the sponge feeds this bot's AoE throughput),
      // while its apparent wins on legacy/dash were single-build reshuffles.
      // The 5.6 compensation for Run 2 lives in the speed step (cal-B) and
      // the event-elite gate (cal-D) instead.
      // 5.12a cal3 (calibration micro-order): cap 1.20 -> 1.40. The cal1/cal2
      // contact steps plateaued under the frozen tiers harness (95 -> 85 ->
      // 85, second step netted zero flips), so the sponge is re-measured
      // here: the cal-E evidence came from the retired three-group harness,
      // never from this strong-bot table. If this reads >= 85 the cap goes
      // back to 1.20 and the plateau is escalated as-is.
      hpMul *= 1 + Math.min(1.40, (state.time - 90) / 90 * 1.40);
    }
    if (state.runIndex === 3 && state.time > 90 && type !== 'elite' && type !== 'boss') {
      // 5.5 cal6: Run 3 measured 90% (band 50–85) on the re-review-fixed
      // build — the strict debut clamp removed its late burst pressure.
      // A spawn-side HP ramp (+35% cap @180s, same mechanism as Run 2's)
      // taxes the late game without feeding the XP economy.
      // 5.6 cal-A: cap 0.35 -> 0.60 — same lift as Run 2 (elite-event draft
      // + first-band XP) floated both Run 3 groups to 90%.
      hpMul *= 1 + Math.min(0.60, (state.time - 90) / 90 * 0.60);
    }
    // Round 5.1 calibration (coordinator, enemy-only knob): the dash round's two
    // pool buffs count toward family stacks, so bots incidentally reach family
    // awakenings/resonances more often and every tier lifted (even the no-dash
    // control group hit 100% on Run 1). Compensation is HP-sponge based (slows
    // kill throughput and gem income without feeding XP): Run 1 gets a late ramp
    // (+0% @90s to +45% @180s), non-elite/non-boss. (Run 3's 5.1-era ramp was
    // reverted in 5.1 cal4; a new Run 3 ramp arrived in 5.5 cal6, above.)
    // Run 1's early tutorial game (0-90s) is untouched.
    if (state.runIndex === 1 && state.time > 90 && type !== 'elite' && type !== 'boss') {
      // 5.5 cal4 tried ramp cap 0.45 -> 0.60: it flipped the no-dash group's
      // last death seed to a win (95% -> 100%) without touching the dash
      // group — reverted in cal5, which moves the speed knob instead.
      hpMul *= 1 + Math.min(0.45, (state.time - 90) / 90 * 0.45);
    }
    // (Round 5.1 cal4: a Run 3 HP ramp here coincided with a no-dash spike to
    // 95% and was reverted; Run 3 pressure stayed on the contact-damage knob
    // until 5.5 cal6 re-added a spawn-side Run 3 ramp — see the cal6 block.)

    e.id = nextEnemyUid++;
    e.type = type;
    e.baseType = opts.baseType || type;
    e.x = x;
    e.y = y;
    e.vx = 0;
    e.vy = 0;
    e.isMini = !!opts.isMini;
    e.isElite = (type === 'elite');
    e.eventElite = false; // ROUND 5.6: reset on every spawn (pool reuse); elite branch re-sets it
    e.affix = '';
    e.shieldHp = 0;
    e.buffedByPriest = false;
    e.flashTimer = 0;
    e.aiState = 0;
    e.aiTimer = 0;
    e.aiCooldown = 1.0 + simRng() * 1.2;
    e.dashDirX = 0;
    e.dashDirY = 0;
    e.fuseActive = false;
    e.fuseTimer = 0;
    e.burnTimer = 0;
    e.burnDps = 0;
    e.burnTickAccum = 0;
    e.burnWeaponId = null;
    e.shockTimer = 0;
    e.markTimer = 0;
    e.unbalanceTimer = 0;
    e.airTimer = 0;
    e.airDur = 0.45;
    e.airLandDmg = 0;
    e.airLandCrit = false;
    e.airKbX = 0;
    e.airKbY = 0;
    e.giantHitCd = 0;
    e.orbitHitCd = 0;
    e.slashHitCd = 0;
    e.treeBiteCd = 0;
    e.wallBlockCd = 0;
    e.flankPhase = simRng() * Math.PI * 2;
    e.flankDir = simRng() < 0.5 ? -1 : 1;
    e.speedMul = 0.85 + simRng() * 0.30; // ±15% speed variance (§4)
    // ROUND 5.5 per-type AI fields (constants only — no simRng, Golden-neutral)
    // Facing starts toward the player (Codex fix: a shieldbearer must not spend
    // its first frame facing right, or a same-frame hit is blocked from behind).
    var spDx = state.player.x - e.x;
    var spDy = state.player.y - e.y;
    var spD = Math.hypot(spDx, spDy) || 1;
    e.faceX = spDx / spD;
    e.faceY = spDy / spD;
    e.burrowed = false;
    e.enteredArena = false;
    e.bossId = '';
    e.bossForm = '';
    e.spider = null;
    e.snail = null;
    e.owl = null;
    e.lizard = null;
    e.antelope = null;
    e.broodTimer = 2.5;
    e.orbitR = 135;
    e.shieldBlocks = 0;

    if (e.isMini) {
      e.hp = Math.round(4 * hpMul);
      e.maxHp = e.hp;
      e.speed = 105;
      e.dmg = 7;
      e.radius = 7;
      e.xp = 1;
      e.kbRes = 1.1;
      e.color = '#6DF798';
      e.stroke = '#0D4722';
    } else if (type === 'elite') {
      var baseChoices = ['charger', 'spitter', 'chaser', 'shieldbearer', 'orbiter']; // ROUND 5.5: +2 elite bases
      var bt = opts.baseType || baseChoices[Math.floor(simRng() * baseChoices.length)];
      var bDef = ENEMY_DEFS[bt];
      e.baseType = bt;
      e.affix = simRng() < 0.5 ? 'shield' : 'haste';
      e.hp = Math.round(bDef.hp * 6 * 0.75); // §3: ×6 × 0.75, no hpMul
      e.eventElite = !!opts.eventElite; // unconditional: pool objects are reused
      if (e.eventElite) {
        // ROUND 5.6: 1:30 event elite is an enhanced elite — larger silhouette
        // (radius x1.85 vs x1.6 of base def) and extra HP on later runs
        // (Run 1 stays at the standard elite strength: tutorial-run courtesy).
        // 5.6 cal-D: Run 2 event-elite HP 1.2 -> 1.7. The event's extra draft
        // is the 5.6 lift itself; on Run 2 the two non-dash groups sat one
        // seed over band under cal-B while dash Run 2 had margin (75%) — a
        // tankier Run 2 event gate taxes exactly the facetank groups that
        // farm the draft fastest, at the moment the lift is handed out.
        var evMul = state.runIndex === 1 ? 1.0 : (state.runIndex === 2 ? 1.7 : 1.3);
        e.hp = Math.round(e.hp * evMul);
      }
      e.maxHp = e.hp;
      e.shieldHp = e.affix === 'shield' ? Math.round(e.maxHp * 0.35) : 0;
      e.speed = bDef.speed * (e.affix === 'haste' ? 1.28 : 1.0);
      e.dmg = Math.round(bDef.dmg * 1.25);
      e.radius = Math.round(bDef.radius * (opts.eventElite ? 1.85 : 1.6));
      e.xp = 6;
      e.kbRes = 0.25;
      e.color = bDef.color;
      e.stroke = '#FFD23C';
    } else if (type === 'boss') {
      // 5.5 cal7: Run 1 boss 930 -> 1150. Both Run 1 groups sat at 20/20 on
      // the final build while every other tier was in band; Run 1 deaths
      // historically land in the Boss phase (death medians 158–168s), so a
      // longer Boss fight is the pressure that reaches the marginal seeds —
      // it feeds no XP and dash cannot shorten it.
      // 5.6 cal-C (REVERTED in cal-D): Run 2 boss 820 -> 950 backfired —
      // no-dash Run 2 went 90% -> 95% (the marginal seed's cal-B death was
      // at the 162s entrance, before boss HP could matter; the longer fight
      // only reshuffled trajectories). Boss HP is back to 820; cal-D moves
      // the pressure to the 1:30 event elite instead (see elite branch).
      e.bossId = state.bossId;
      var bossDef = BOSS_BY_ID[e.bossId];
      var tier = Math.min(3, state.runIndex) - 1;
      var bossHp = bossDef.hpByTier[tier];
      e.hp = bossHp;
      e.maxHp = bossHp;
      e.speed = def.speed;
      e.dmg = def.dmg;
      e.radius = def.radius;
      e.xp = def.xp;
      e.kbRes = def.kbRes;
      e.bossPhase = 1;
      e.bossSummonTimer = 2.0;
      e.bossRingTimer = 3.2;
      e.bossChargeTimer = 4.0;
      // ROUND 5.10: the run's latched boss form + form-mechanic state
      // (chargeStage: 0 = next dash is the first, 1 = the chained second
      // dash of the charge form's phase-2 double dash; ringEchoTimer:
      // barrage form's phase-2 echo ring countdown, -1 = idle)
      e.bossForm = state.bossForm.formId;
      e.chargeStage = 0;
      e.ringEchoTimer = -1;
      if (e.bossId === 'loom_spider') {
        e.spider = { nextWeave: bossDef.firstWeaveDelay, nextHorizontal: true, bands: null };
      } else if (e.bossId === 'furnace_snail') {
        e.snail = { move: 'open', remaining: bossDef.initialOpen, pulse: null, paused: false, resetAt: state.time };
      } else if (e.bossId === 'step_owl') {
        e.owl = { move: 'idle', beat: 0, remaining: 0, distance: 0, samples: 0,
          nextGroup: bossDef.firstListenDelay, resetAt: state.time };
      } else if (e.bossId === 'shade_lizard') {
        e.lizard = { move: 'idle', remaining: 0, duration: 0, nextGroup: bossDef.firstGazeDelay,
          resetAt: state.time, cast: null, flashTimer: 0, lastCancelReason: '' };
      } else if (e.bossId === 'wind_antelope') {
        e.antelope = { move: 'idle', remaining: 0, duration: 0, nextGroup: bossDef.firstStampDelay,
          cursor: 0, resetAt: state.time, cast: null, flashTimer: 0, lastCancelReason: '' };
      }
      e.color = bossDef.color;
      e.stroke = bossDef.stroke;
      // ROUND 5.6: entrance slam — ground-impact ring + dust burst + a short
      // shake inside the existing trauma budget (the debut beat already used
      // 0.55 at warning time; slam adds 0.45, trauma^2 falloff keeps it tame).
      state.bossEvent.entranceAt = state.time;
      state.bossEvent.entranceSlam = true;
      spawnRingFx(e.x, e.y, 200, bossDef.color, 0.5, 6, 'ring');
      spawnRingFx(e.x, e.y, 120, bossDef.stroke, 0.38, 4, 'ring');
      spawnParticles(e.x, e.y, 16, '#C9A06B', 90, 260, 3, 6, { decorative: true });
      addTrauma(0.45);
    } else {
      e.hp = Math.round(def.hp * hpMul);
      e.maxHp = e.hp;
      e.speed = def.speed;
      e.dmg = def.dmg;
      e.radius = def.radius;
      e.xp = def.xp;
      e.kbRes = def.kbRes;
      e.color = def.color;
      e.stroke = def.stroke;
    }

    // ROUND 5.12a per-type AI fields (constants only — no simRng, so forced
    // determinism is untouched; both fields are generic pool fields whose
    // meaning each behavior branch owns)
    if (type === 'runner') {
      // It flees immediately, so materialize it on the playable side of the edge.
      e.x = clamp(e.x, 14, W - 14);
      e.y = clamp(e.y, 76, H - 14);
      e.enteredArena = true;
      e.aiTimer = 12.0; // escape countdown, including time spent stunned
      e.slideDir = 0; // wall-slide latch (runner corner escape), pooled reset
      state.monsterFx.runnerSpawned++;
    }
    if (type === 'miner') {
      e.aiCooldown = 1.8; // first ground strike paints shortly after walk-in
    }

    // Round 5 calibration (coordinator, enemy-only knob, cont.): the Run 2 HP ramp
    // alone cut bot kills but produced no extra deaths (bots die to contact, not to
    // sponge), so Run 2 also scales spawned-enemy contact damage late-game
    // (x1.25 after 120s, x1.4 after 160s; boss excluded, its tuning is separate).
    // Round 5.1 calibration (coordinator, enemy-only knob): Run 3 dash-enabled
    // bots reached 90% (dash gap is widest under dense packs), so Run 3 non-boss
    // contact damage scales x1.40 after 120s to tax imperfect escapes. (Density
    // hikes were tried first and backfired — extra kills fed bot XP and raised
    // clear rates — so density stays at the round-5 values and damage carries.)
    // Uses state.runIndex >= 3 intentionally (Run 3+ tier scope, matching the
    // density knob and boss tables).
    if (state.runIndex >= 3 && type !== 'boss' && state.time > 120) {
      e.dmg = Math.round(e.dmg * 1.55);
      // 5.6 cal-B: speed x1.12 joins the damage step — cal-A's HP ramp
      // landed no-dash Run 3 (80%) but the dash group stayed at 90%; speed
      // taxes the kiting/dashing bot's contact rate. No-dash sits mid-band
      // (target range 60-75%), so a shared step is affordable.
      // 5.12a cal1 (calibration micro-order, user-ruled 2026-12-01): the six
      // correctness fixes floated Run 3 to 90.0% (baseline 80, +10.0 at the
      // band edge) — specialist floods closed + runner chest economy paying
      // out as designed. One shared late-contact step: dmg 1.40 -> 1.55,
      // speed 1.12 -> 1.20. Fixes are NOT rolled back; monster-side only.
      e.speed = Math.round(e.speed * 1.20);
    }
    // Round 5.1 calibration (cont.): Run 1 contact damage x1.45 + speed x1.12
    // after 130s — HP sponge alone does not create deaths (round 5 lesson), and
    // Run 1's no-dash control group must stay <=95% without touching the
    // tutorial early game. (cal4 sat exactly at the edge: the dash seed set
    // produced one death, the no-dash set none; this nudge is the final step.)
    if (state.runIndex === 1 && type !== 'boss' && state.time > 130) {
      // 5.5 cal3: contact damage 1.45 -> 1.55 — the fixed build's dash-enabled
      // Run 1 group measured 20/20 (band ceiling 95%); the no-dash group sat
      // at 95% and must not be pushed under, so the step stays small and late.
      // 5.5 cal5: speed 1.12 -> 1.18 joins it — speed is what converts late
      // pressure into contacts on a kiting bot (5.1 lesson); the HP ramp
      // route was tried in cal4 and only reshuffled the no-dash seeds.
      // 5.5 cal8: dmg 1.55 -> 1.70, speed 1.18 -> 1.24. cal7's Boss-HP step
      // fixed the no-dash group (95%) but the dash group still ran 20/20 —
      // it kills the Boss early and dashes the rings. The no-dash group has
      // band headroom (floor 80%), so one more shared late-contact step is
      // affordable if it costs both groups a seed or two.
      // 5.6 cal-A: dmg 1.70 -> 1.85, speed 1.24 -> 1.30 — the 5.6 lift
      // (elite-event draft + first-band XP) put BOTH Run 1 groups at 20/20;
      // a cal8-sized step on the same late-contact knob is the counter.
      // 5.6 cal-B: speed 1.30 -> 1.38 — cal-A landed the no-dash group (95%)
      // but the dash group still ran 20/20 (it dashes through the contact
      // damage); speed is the lever that converts to contacts between
      // dashes (cal5 lesson). No-dash has floor headroom (80%).
      e.dmg = Math.round(e.dmg * 1.85);
      e.speed = Math.round(e.speed * 1.38);
    }
    if (state.runIndex === 2 && type !== 'boss') {
      // 5.12a cal1 (calibration micro-order, user-ruled 2026-12-01): Run 2
      // floated to 95.0% vs baseline 70 (+25pp, out of band, easy side)
      // after the six correctness fixes (see the Run 3 cal1 note above).
      // Late-contact steps raised one notch: dmg 1.25 -> 1.40 (>120s),
      // 1.40 -> 1.55 (>160s), speed below 1.16 -> 1.26. HP ramp and density
      // stay put (house lessons: sponge unreliable here, density feeds XP).
      // cal1 result: R2 95.0 -> 85.0 (still +15 vs baseline 70, out of
      // band); R3 converged into band on its own cal1 step and is frozen.
      // cal2: one more notch on the same Run 2 levers — dmg 1.40 -> 1.50
      // (>120s), 1.55 -> 1.70 (>160s), speed below 1.26 -> 1.34.
      if (state.time > 160) e.dmg = Math.round(e.dmg * 1.70);
      else if (state.time > 120) e.dmg = Math.round(e.dmg * 1.50);
      // Speed joins the same late-game window: kiting bots otherwise convert the
      // HP/damage pressure into zero extra contacts (0.4s invuln caps intake rate).
      // (Round 5.1: damage/speed were pushed higher in cal2 and overshot the
      // dash-enabled group below band — dash bots dive into packs — so they sit
      // at round-5 levels and the HP ramp above does the extra work.)
      // 5.6 cal-B: speed 1.10 -> 1.16 — under cal-A (ramp 1.45) the three
      // Run 2 groups read 95/95/90, ALL over band; the 5.1 overshoot risk is
      // inverted now (every group has ceiling pressure, floors are 15-25
      // points away), so a moderate speed step is the shared lever.
      // 5.12a cal1: speed 1.16 -> 1.26 (see the cal1 note at the dmg step).
      // 5.12a cal2: speed 1.26 -> 1.34 (same note, second notch).
      if (state.time > 120) e.speed = Math.round(e.speed * 1.34);
    }

    recordMonsterSeen(type === 'boss' ? BOSS_BY_ID[e.bossId].codexId : type);
    // Immediately trim live particles whenever enemy density crosses into a tighter tier (FINISH2-ORDER #3)
    enforceParticleCap();
    return e;
  }

  // =========================================================================
  // 10B. CODEX TRACKING, SERIAL UNLOCK BANNER & PROFILE FLUSH (§4 / CODEX-ORDER)
  // =========================================================================
  var CHAPTER_1_MONSTERS = ['chaser', 'dog', 'charger', 'spitter', 'splitter'];
  var CHAPTER_2_MONSTERS = ['priest', 'bomber', 'elite', 'boss'];
  // ROUND 5.6c （图鉴 A): chapter completion titles — display-only honors,
  // zero numeric effect. Shown in the codex chapter bar and settlement.
  var CODEX_CHAPTER_TITLES = { 1: '初识兽潮', 2: '兽潮猎手' };

  function enqueueCodexUnlock(label) {
    if (!label) return;
    var text = '图鉴解锁：' + label;
    if (state.codexBanner.text === text) return;
    if (state.codexBanner.queue.indexOf(text) >= 0) return;
    state.codexBanner.queue.push(text);
  }

  function getMonsterCodexDef(id) {
    for (var i = 1; i < BOSS_IDS.length; i++) {
      var boss = BOSS_BY_ID[BOSS_IDS[i]];
      if (boss.codexId === id) return boss;
    }
    return ENEMY_DEFS[id];
  }

  function recordMonsterSeen(id) {
    var def = getMonsterCodexDef(id);
    if (!def) return;
    var persisted = profile.codex.monsters[id] && profile.codex.monsters[id].seen;
    if (!persisted && !state.runCodex.seen[id]) {
      state.runCodex.seen[id] = true;
      enqueueCodexUnlock(def.name);
    }
  }

  function recordMonsterKill(id) {
    if (!getMonsterCodexDef(id)) return;
    state.runCodex.kills[id] = (state.runCodex.kills[id] || 0) + 1;
  }

  function recordBuffObtained(id, isFromRunPick) {
    var def = BUFF_BY_ID[id];
    if (!def) return;
    if (state.runObtainedIds.indexOf(id) < 0) {
      state.runObtainedIds.push(id);
    }
    if (!profile.codex.buffs[id]) {
      profile.codex.buffs[id] = { got: false, picks: 0 };
    }
    var persisted = profile.codex.buffs[id] && profile.codex.buffs[id].got;
    if (!persisted && !state.runCodex.buffsGot[id]) {
      state.runCodex.buffsGot[id] = true;
      if (isFromRunPick) enqueueCodexUnlock(def.tier === 'rare' ? ('稀有规则·' + def.name) : def.name);
      if (def.tier === 'rare') {
        profile.codex.buffs[id].got = true;
        profile.codex.hasNew = true;
        saveProfile(profile);
        if (typeof updateCodexEntryBadge === 'function') updateCodexEntryBadge();
      }
    }
    if (isFromRunPick) {
      state.runCodex.buffPicks[id] = (state.runCodex.buffPicks[id] || 0) + 1;
    }
  }

  function recordWeaponObtained(weaponId, isFromRunPick) {
    var wDef = WEAPON_BY_ID[weaponId];
    if (!wDef) return;
    if (state.runObtainedWeapons.indexOf(weaponId) < 0) {
      state.runObtainedWeapons.push(weaponId);
    }
    var persisted = profile.codex.weapons[weaponId] && profile.codex.weapons[weaponId].got;
    if (!persisted && !state.runCodex.weaponsGot[weaponId]) {
      state.runCodex.weaponsGot[weaponId] = true;
      recordRunDiscovery('weapon', weaponId);
    }
    if (isFromRunPick) {
      state.runCodex.weaponPicks[weaponId] = (state.runCodex.weaponPicks[weaponId] || 0) + 1;
    }
  }

  function recordAffixSeen(affixId) {
    if (!AFFIX_BY_ID[affixId]) return;
    state.runCodex.affixesSeen[affixId] = true;
  }

  function updateCodexBanner(dt) {
    var cb = state.codexBanner;
    if (cb.timer > 0) {
      cb.timer = Math.max(0, cb.timer - dt);
      if (cb.timer <= 0) cb.text = '';
    }
    if (cb.timer <= 0 && cb.queue.length > 0 && state.director.bannerTimer <= 0) {
      cb.text = cb.queue.shift();
      cb.timer = cb.dur;
      AudioEngine.playSfx('codexUnlock', 1);
    }
  }

  function flushRunCodexToProfile(outcome) {
    var hasAnyNew = false;
    for (var i = 0; i < MONSTER_IDS.length; i++) {
      var mid = MONSTER_IDS[i];
      var mObj = profile.codex.monsters[mid];
      if (state.runCodex.seen[mid]) {
        if (!mObj.seen) hasAnyNew = true;
        mObj.seen = true;
      }
      if (state.runCodex.kills[mid]) {
        mObj.kills += state.runCodex.kills[mid];
        mObj.seen = true;
      }
    }
    for (var j = 0; j < BUFFS.length; j++) {
      var bid = BUFFS[j].id;
      var bObj = profile.codex.buffs[bid];
      if (state.runCodex.buffsGot[bid]) {
        if (!bObj.got) hasAnyNew = true;
        bObj.got = true;
      }
      if (state.runCodex.buffPicks[bid]) {
        bObj.picks += state.runCodex.buffPicks[bid];
        bObj.got = true;
      }
    }
    for (var w = 0; w < WEAPONS.length; w++) {
      var wid = WEAPONS[w].id;
      var wObj = profile.codex.weapons[wid] || (profile.codex.weapons[wid] = { got: false, picks: 0 });
      if (state.runCodex.weaponsGot[wid]) {
        if (!wObj.got) hasAnyNew = true;
        wObj.got = true;
      }
      if (state.runCodex.weaponPicks[wid]) {
        wObj.picks += state.runCodex.weaponPicks[wid];
        wObj.got = true;
      }
    }
    for (var afi = 0; afi < AFFIXES.length; afi++) {
      var afid = AFFIXES[afi].id;
      var afObj = profile.codex.affixes[afid] || (profile.codex.affixes[afid] = { seen: false });
      if (state.runCodex.affixesSeen[afid]) {
        if (!afObj.seen) hasAnyNew = true;
        afObj.seen = true;
      }
    }
    if (!profile.codex.awakenings) profile.codex.awakenings = {};
    for (var awfi = 0; awfi < FAMILY_ORDER.length; awfi++) {
      var awfid = FAMILY_ORDER[awfi];
      if (state.runCodex.awakenings && state.runCodex.awakenings[awfid]) {
        if (!profile.codex.awakenings[awfid]) hasAnyNew = true;
        profile.codex.awakenings[awfid] = true;
      }
    }
    if (!profile.codex.resonances) profile.codex.resonances = {};
    for (var rfi = 0; rfi < RESONANCES.length; rfi++) {
      var rfid = RESONANCES[rfi].id;
      if (state.runCodex.resonances && state.runCodex.resonances[rfid]) {
        if (!profile.codex.resonances[rfid]) hasAnyNew = true;
        profile.codex.resonances[rfid] = true;
      }
    }
    if (profile.codex.characters[state.character]) {
      profile.codex.characters[state.character].used = true;
      if (outcome === 'won') {
        profile.codex.characters[state.character].wins += 1;
      }
    }
    if (hasAnyNew) profile.codex.hasNew = true;
  }

  function getCodexSummary() {
    var monsters = {};
    var monstersSeen = 0;
    for (var i = 0; i < MONSTER_IDS.length; i++) {
      var mid = MONSTER_IDS[i];
      var pM = profile.codex.monsters[mid] || { seen: false, kills: 0 };
      var seen = !!(pM.seen || state.runCodex.seen[mid]);
      // Settlement transfers the run's kills into the profile before rendering.
      var kills = pM.kills + (state.runSettled ? 0 : (state.runCodex.kills[mid] || 0));
      monsters[mid] = { seen: seen, kills: kills };
      if (seen) monstersSeen++;
    }

    var buffs = {};
    var buffsGot = 0;
    var rareBuffs = {};
    var rareBuffsGot = 0;
    for (var j = 0; j < BUFFS.length; j++) {
      var bItem = BUFFS[j];
      var bid = bItem.id;
      var pB = profile.codex.buffs[bid] || { got: false, picks: 0 };
      var got = !!(pB.got || state.runCodex.buffsGot[bid]);
      var picks = pB.picks + (state.runCodex.buffPicks[bid] || 0);
      buffs[bid] = { got: got, picks: picks };
      if (bItem.tier === 'rare') {
        rareBuffs[bid] = { got: got, picks: picks };
        if (got) rareBuffsGot++;
      } else if (got) {
        buffsGot++;
      }
    }

    var weapons = {};
    var weaponsGot = 0;
    for (var w = 0; w < WEAPONS.length; w++) {
      var wid = WEAPONS[w].id;
      var pW = (profile.codex.weapons && profile.codex.weapons[wid]) || { got: false, picks: 0 };
      var wGot = !!(pW.got || state.runCodex.weaponsGot[wid]);
      var wPicks = pW.picks + (state.runCodex.weaponPicks[wid] || 0);
      weapons[wid] = { got: wGot, picks: wPicks };
      if (wGot) weaponsGot++;
    }

    var affixes = {};
    var affixesSeen = 0;
    for (var afi = 0; afi < AFFIXES.length; afi++) {
      var afid = AFFIXES[afi].id;
      var pAf = (profile.codex.affixes && profile.codex.affixes[afid]) || { seen: false };
      var afSeen = !!(pAf.seen || state.runCodex.affixesSeen[afid]);
      affixes[afid] = { seen: afSeen };
      if (afSeen) affixesSeen++;
    }

    var awakenings = {};
    var awakeningsDone = 0;
    for (var awi = 0; awi < FAMILY_ORDER.length; awi++) {
      var awf = FAMILY_ORDER[awi];
      var awDone = !!((profile.codex.awakenings && profile.codex.awakenings[awf]) || (state.runCodex.awakenings && state.runCodex.awakenings[awf]));
      awakenings[awf] = awDone;
      if (awDone) awakeningsDone++;
    }

    var resonances = {};
    var resonancesSeen = 0;
    for (var rsi = 0; rsi < RESONANCES.length; rsi++) {
      var rsid = RESONANCES[rsi].id;
      var rsDone = !!((profile.codex.resonances && profile.codex.resonances[rsid]) || (state.runCodex.resonances && state.runCodex.resonances[rsid]));
      resonances[rsid] = rsDone;
      if (rsDone) resonancesSeen++;
    }

    var ch1 = true;
    for (var c1 = 0; c1 < CHAPTER_1_MONSTERS.length; c1++) {
      if (!monsters[CHAPTER_1_MONSTERS[c1]].seen) { ch1 = false; break; }
    }
    var ch2 = true;
    for (var c2 = 0; c2 < CHAPTER_2_MONSTERS.length; c2++) {
      if (!monsters[CHAPTER_2_MONSTERS[c2]].seen) { ch2 = false; break; }
    }

    return {
      monstersSeen: monstersSeen,
      monstersTotal: MONSTER_IDS.length,
      buffsGot: buffsGot,
      buffsTotal: REGULAR_BUFFS_COUNT,
      rareBuffsGot: rareBuffsGot,
      rareBuffsTotal: RARE_BUFFS.length,
      weaponsGot: weaponsGot,
      weaponsTotal: WEAPONS.length,
      affixesSeen: affixesSeen,
      affixesTotal: AFFIXES.length,
      awakeningsDone: awakeningsDone,
      awakeningsTotal: FAMILY_ORDER.length,
      resonancesSeen: resonancesSeen,
      resonancesTotal: RESONANCES.length,
      chapters: { 1: ch1, 2: ch2 },
      monsters: monsters,
      buffs: buffs,
      rareBuffs: rareBuffs,
      weapons: weapons,
      affixes: affixes,
      awakenings: awakenings,
      resonances: resonances,
      characters: JSON.parse(JSON.stringify(profile.codex.characters))
    };
  }

  function getDensityBand(t) {
    for (var i = 0; i < DENSITY_BANDS.length; i++) {
      if (t < DENSITY_BANDS[i].tEnd) return DENSITY_BANDS[i];
    }
    return DENSITY_BANDS[DENSITY_BANDS.length - 1];
  }

  // ROUND 5.11: single source for "a boss is on the field right now" (the
  // HUD boss bar scans the pool the same way). Pool items are live enemies
  // only, so a type match is an alive boss. Pure readout — no RNG, no state.
  function isBossAlive() {
    for (var i = 0; i < enemyPool.count; i++) {
      if (enemyPool.items[i].type === 'boss') return true;
    }
    return false;
  }

  function triggerDebut(type) {
    var def = ENEMY_DEFS[type];
    if (!def) return;
    if (state.runIndex < def.minRun) return;
    if (state.director.debutDone[type]) return;
    state.director.debutDone[type] = true;
    state.director.debutMixReadyAt[type] = state.time + 20; // Delay mixing ≥20s (§3)

    if (type === 'elite') {
      state.director.eliteSpawned = true;
      var ptE = pickEdgePoint(260);
      queueEnemySpawn('elite', ptE.x, ptE.y, ptE.edgeX, ptE.edgeY, true, false);
      AudioEngine.playSfx('eliteWarn', 1);
      addTrauma(0.35);
      showBanner('精英首领入场', '击败必掉金色宝箱（额外三选一）', '#FFD23C', 1.3);
      return;
    }

    if (type === 'boss') {
      state.director.bossSpawned = true;
      var ptB = pickEdgePoint(280, 0);
      if (!queueEnemySpawn('boss', ptB.x, ptB.y, ptB.edgeX, ptB.edgeY, false, true)) {
        state.director.pendingBossPoint = ptB;
      }
      AudioEngine.playSfx('bossWarn', 1);
      addTrauma(0.55);
      var boss = describeBoss(state.bossId, state.bossForm.formId);
      var entranceTip = boss.formName
        ? (state.runIndex === 1 ? '首局弱化 · ' + boss.formName : boss.formName + ' · 两阶段强敌')
        : boss.counterTip;
      showBanner('警告 · ' + boss.name + '降临', entranceTip + ' · 击杀即胜', BOSS_BY_ID[boss.bossId].color, 1.5);
      return;
    }

    // Standard debut beat: 3–5 units from ONE side + 1s banner (§3)
    var count = (type === 'dog' || type === 'orbiter') ? 5 : (type === 'priest' || type === 'blinker' || type === 'kiter') ? 3 : (type === 'broodmother' || type === 'anchor' || type === 'miner') ? 2 : (type === 'runner') ? 1 : 4;
    // ROUND 5.5 fix (Codex final review): the 5.5 specialists' debut beat must
    // respect their per-run specialist caps — the caps are part of the Run 2
    // calibration, and a 3-blinker debut burst silently overrode the R2 cap of 1.
    // ROUND 5.12a: the three pattern monsters join the clamped set (the
    // runner's single-beast debut is meaningless over its cap of 1).
    if (type === 'blinker' || type === 'broodmother' || type === 'burrower' || type === 'anchor' ||
        type === 'kiter' || type === 'runner' || type === 'miner') {
      // Re-review: no "at least one" floor — when ambient spawns already fill
      // the cap, the debut burst is correctly skipped entirely.
      count = Math.max(0, Math.min(count, getSpecialistCap(type) - countActiveType(type)));
    }
    var debutSide = (type === 'dog') ? (simRng() < 0.5 ? 1 : 3) : null;
    var anchor = pickEdgePoint(245, debutSide);
    for (var i = 0; i < count; i++) {
      var offX = (anchor.side === 0 || anchor.side === 2) ? (i - (count - 1) * 0.5) * 30 : 0;
      var offY = (anchor.side === 1 || anchor.side === 3) ? (i - (count - 1) * 0.5) * 30 : 0;
      var sx = clamp(anchor.x + offX, -22, W + 22);
      var sy = clamp(anchor.y + offY, -22, H + 22);
      var ex = clamp(anchor.edgeX + offX, 8, W - 8);
      var ey = clamp(anchor.edgeY + offY, 8, H - 8);
      queueEnemySpawn(type, sx, sy, ex, ey, false, false);
    }
    showBanner('新威胁 · ' + def.name, '', def.color, 1.0);
  }

  function getSpecialistCap(type) {
    var r = state.runIndex;
    if (type === 'dog') return r === 1 ? 8 : (r === 2 ? 9 : 10);
    if (type === 'charger') return r === 1 ? 2 : (r === 2 ? 3 : 3);
    if (type === 'spitter') return r === 1 ? 2 : (r === 2 ? 3 : 3);
    if (type === 'splitter') return r === 1 ? 4 : (r === 2 ? 5 : 6);
    if (type === 'priest') return r >= 3 ? 2 : 0;
    if (type === 'bomber') return r >= 3 ? 3 : 0;
    if (type === 'shieldbearer') return r === 1 ? 2 : 3;
    if (type === 'orbiter') return r === 1 ? 6 : (r === 2 ? 7 : 8);
    if (type === 'blinker') return r >= 2 ? (r === 2 ? 1 : 3) : 0; // 5.5 cal: R2 cap 2->1, blink ambush is the dash-check the no-dash group cannot answer
    if (type === 'broodmother') return r >= 2 ? (r === 2 ? 1 : 2) : 0;
    if (type === 'burrower') return r >= 3 ? 3 : 0;
    if (type === 'anchor') return r >= 3 ? 2 : 0;
    // ROUND 5.12a pattern monsters (peer-band caps: kiter mirrors spitter,
    // miner mirrors anchor, the runner is a single roaming prize)
    if (type === 'kiter') return r === 1 ? 2 : 3;
    if (type === 'runner') return r >= 2 ? 1 : 0;
    if (type === 'miner') return r >= 3 ? 2 : 0;
    return 150;
  }

  function countActiveType(type) {
    var c = 0;
    for (var i = 0; i < enemyPool.count; i++) {
      if (enemyPool.items[i].type === type) c++;
    }
    for (var j = 0; j < spawnWarnPool.count; j++) {
      if (spawnWarnPool.items[j].type === type) c++;
    }
    return c;
  }

  function pickMixEnemyType() {
    var t = state.time;
    var candidates = [{ type: 'chaser', w: 58 }];
    var mixReady = state.director.debutMixReadyAt;

    if (state.director.debutDone.dog && t >= (mixReady.dog || 40) && countActiveType('dog') < getSpecialistCap('dog')) {
      candidates.push({ type: 'dog', w: state.runIndex === 1 ? 14 : 18 });
    }
    if (state.director.debutDone.charger && t >= (mixReady.charger || 62) && countActiveType('charger') < getSpecialistCap('charger')) {
      // Round 5.1 calibration (enemy-only knob): Run 1 bots took zero deaths in
      // 40 runs — chasers alone never catch a kiting bot. From 120s, Run 1's
      // charger/spitter mix weights rise to the standard tiers' values (6 -> 12
      // declared, capped by specialist caps) so late Run 1 has gap-closers and
      // ranged pressure; the tutorial's first 120s mix is untouched.
      candidates.push({ type: 'charger', w: state.runIndex === 1 ? (t > 120 ? 12 : 6) : 10 });
    }
    if (state.director.debutDone.spitter && t >= (mixReady.spitter || 85) && countActiveType('spitter') < getSpecialistCap('spitter')) {
      candidates.push({ type: 'spitter', w: state.runIndex === 1 ? (t > 120 ? 12 : 6) : 10 });
    }
    // ROUND 5.12a: kiter — the second ranged pressure, one step under spitter
    if (state.director.debutDone.kiter && t >= (mixReady.kiter || 98) && countActiveType('kiter') < getSpecialistCap('kiter')) {
      candidates.push({ type: 'kiter', w: 8 });
    }
    if (state.director.debutDone.splitter && t >= (mixReady.splitter || 108) && countActiveType('splitter') < getSpecialistCap('splitter')) {
      candidates.push({ type: 'splitter', w: 10 });
    }
    // ROUND 5.5 mix-ins (weights are enemy-side calibration knobs)
    if (state.director.debutDone.shieldbearer && t >= (mixReady.shieldbearer || 75) && countActiveType('shieldbearer') < getSpecialistCap('shieldbearer')) {
      candidates.push({ type: 'shieldbearer', w: 8 });
    }
    if (state.director.debutDone.orbiter && t >= (mixReady.orbiter || 98) && countActiveType('orbiter') < getSpecialistCap('orbiter')) {
      candidates.push({ type: 'orbiter', w: 10 });
    }
    if (state.runIndex >= 2) {
      if (state.director.debutDone.blinker && t >= (mixReady.blinker || 120) && countActiveType('blinker') < getSpecialistCap('blinker')) {
        candidates.push({ type: 'blinker', w: 7 });
      }
      if (state.director.debutDone.broodmother && t >= (mixReady.broodmother || 138) && countActiveType('broodmother') < getSpecialistCap('broodmother')) {
        candidates.push({ type: 'broodmother', w: 5 });
      }
      // ROUND 5.12a: runner — rare single prize beast (cap 1 does the pacing)
      if (state.director.debutDone.runner && t >= (mixReady.runner || 120) && countActiveType('runner') < getSpecialistCap('runner')) {
        candidates.push({ type: 'runner', w: 4 });
      }
    }
    if (state.runIndex >= 3) {
      if (state.director.debutDone.priest && t >= (mixReady.priest || 130) && countActiveType('priest') < getSpecialistCap('priest')) {
        candidates.push({ type: 'priest', w: 6 });
      }
      if (state.director.debutDone.bomber && t >= (mixReady.bomber || 152) && countActiveType('bomber') < getSpecialistCap('bomber')) {
        candidates.push({ type: 'bomber', w: 9 });
      }
      // ROUND 5.12a: miner — ground-denial pressure, anchor-band weight
      if (state.director.debutDone.miner && t >= (mixReady.miner || 152) && countActiveType('miner') < getSpecialistCap('miner')) {
        candidates.push({ type: 'miner', w: 6 });
      }
      if (state.director.debutDone.burrower && t >= (mixReady.burrower || 160) && countActiveType('burrower') < getSpecialistCap('burrower')) {
        candidates.push({ type: 'burrower', w: 7 });
      }
      if (state.director.debutDone.anchor && t >= (mixReady.anchor || 170) && countActiveType('anchor') < getSpecialistCap('anchor')) {
        candidates.push({ type: 'anchor', w: 5 });
      }
    }

    var total = 0;
    for (var i = 0; i < candidates.length; i++) total += candidates[i].w;
    var r = simRng() * total;
    for (var j = 0; j < candidates.length; j++) {
      r -= candidates[j].w;
      if (r <= 0) return candidates[j].type;
    }
    return 'chaser';
  }

  // Teaching encirclement event (ROUND51-ORDER §4): runIndex=1 only, t≈35s once,
  // ring of 10 normal chasers at r≈170px with walkable escape gaps + standard spawn telegraphs.
  function triggerTeachingEncirclement() {
    if (state.director.encirclementDone) return;
    state.director.encirclementDone = true;
    state.director.encirclementTime = state.time;
    var p = state.player;
    var ringR = 170;
    // Clamp the ring center so the entire ring fits the arena, preserving angular spacing & escape gaps near edges/corners
    var cx = clamp(p.x, ringR + 18, W - ringR - 18);
    var cy = clamp(p.y, ringR + 82, H - ringR - 18);
    var baseAng = simRng() * Math.PI * 2;
    var spawned = 0;
    for (var slot = 0; slot < 12; slot++) {
      // Leave two opposite walkable escape gaps (slots 5 and 11) in addition to 64px inter-chaser spacing
      if (slot === 5 || slot === 11) continue;
      var ang = baseAng + (slot * Math.PI * 2) / 12;
      var sx = clamp(cx + Math.cos(ang) * ringR, 18, W - 18);
      var sy = clamp(cy + Math.sin(ang) * ringR, 82, H - 18);
      if (queueEnemySpawn('chaser', sx, sy, sx, sy, false, false)) {
        spawned++;
      }
    }
    state.director.encirclementCount = spawned;
    state.director.encirclementCx = cx;
    state.director.encirclementCy = cy;
    state.director.encirclementR = ringR;
    // ROUND 5.6b: on armed runs the same ring hosts the slow-mo dash lesson.
    if (state.teachDash.armed && state.teachDash.phase === 'idle') {
      if (!beginTeachDashLesson(cx, cy, ringR)) {
        // Begin gate declined (player outside the line): refund this run's
        // arming slot so a decline costs no attempt at all (Codex re-check).
        if (profile.teach && (profile.teach.dashRuns || 0) > 0) {
          profile.teach.dashRuns -= 1;
          saveProfile(profile);
        }
        state.teachDash.armed = false;
      }
    }
  }

  // ROUND 5.6b: keep the shared juice slow-mo window alive at the teaching
  // scale while the lesson is live (refreshed per sim step; the window's own
  // prorated feed + expiry machinery does the rest, exactly like the
  // celebration slow-mo — one mechanism, one reported scale).
  function refreshTeachSlowMoWindow() {
    var nowMs = performance.now();
    var j = state.juice;
    var deadline = nowMs + 300;
    if (j.slowMoExpiresAtMs > nowMs) {
      j.slowMoExpiresAtMs = Math.max(j.slowMoExpiresAtMs, deadline);
      j.slowMoScale = Math.min(j.slowMoScale, TEACH_DASH_SLOWMO_SCALE);
    } else {
      j.slowMoStartMs = nowMs;
      j.slowMoExpiresAtMs = deadline;
      j.slowMoScale = TEACH_DASH_SLOWMO_SCALE;
    }
    j.slowMoTimer = Math.max(0, (j.slowMoExpiresAtMs - nowMs) / 1000);
  }

  // ROUND 5.6b: begin the dash slow-mo lesson. The presentation counter
  // (profile.teach.dashShown) increments at presentation time; the learned
  // flag is set only by an actual dash through the ring line (updateTeachDash).
  function beginTeachDashLesson(cx, cy, ringR) {
    var td = state.teachDash;
    var p = state.player;
    var startDist = Math.hypot(p.x - cx, p.y - cy);
    // Begin gate (Codex 5.6b #4): present only with the player strictly
    // inside the ring line — a corner-clamped center can otherwise start the
    // player outside ringR+24 with no walk-out resolution available.
    // Declining costs no attempt: dashShown is untouched and the ring plays
    // as the classic teaching encirclement.
    if (startDist >= ringR) return false;
    td.phase = 'prompt';
    td.slowmo = true;
    td.cx = cx;
    td.cy = cy;
    td.ringR = ringR;
    td.startedAt = state.time;
    td.dashUsed = false;
    td.dashEndAt = -1;
    td.invulnFloatShown = false;
    td.resolved = '';
    td.wasInside = true;
    td.prevDist = startDist;
    if (!profile.teach) profile.teach = { dashShown: 0, dashLearned: false, dashRuns: 0 };
    profile.teach.dashShown = Math.min(99, (profile.teach.dashShown || 0) + 1);
    saveProfile(profile);
    refreshTeachSlowMoWindow();
    syncTeachDashUi();
    return true;
  }

  function resolveTeachDashLesson(kind) {
    var td = state.teachDash;
    if (td.phase !== 'prompt') return;
    td.phase = 'done';
    td.slowmo = false;
    td.resolved = kind;
    if (kind === 'dash') {
      if (!profile.teach) profile.teach = { dashShown: 0, dashLearned: false, dashRuns: 0 };
      profile.teach.dashLearned = true;
      saveProfile(profile);
      var p = state.player;
      td.invulnFloatShown = true;
      spawnDmgNum(p.x, p.y - p.radius - 20, '无敌！', false, -1, 'pickup');
      spawnRingFx(p.x, p.y, p.radius + 34, '#FFD23C', 0.3, 3, 'ring');
      celebrateQualitative({
        icon: '➤',
        name: '无敌穿梭',
        label: '冲刺教学',
        color: '#FFD23C',
        dur: 1.0,
        slowMoDur: 0,
        ringRadius: 120
      });
    }
    syncTeachDashUi();
  }

  // ROUND 5.6b: lesson progression — runs inside stepSimulation after the
  // director (post-movement positions). Pure reads + presentation writes:
  // no simRng, no spawns, no damage-path changes.
  function updateTeachDash(dt) {
    var td = state.teachDash;
    if (td.phase !== 'prompt') return;
    refreshTeachSlowMoWindow();
    var p = state.player;
    var dist = Math.hypot(p.x - td.cx, p.y - td.cy);
    if (dist < td.ringR) td.wasInside = true;
    if (td.dashUsed && !state.dash.dashing && td.dashEndAt < 0) {
      td.dashEndAt = state.time;
    }
    var dashWindowOpen = td.dashUsed &&
      (state.dash.dashing || (td.dashEndAt > 0 && state.time - td.dashEndAt <= TEACH_DASH_CROSS_WINDOW_SEC));
    // Success requires the crossing STEP itself to happen inside the dash
    // window (Codex 5.6b #3): walking across the line first and dashing
    // afterwards in the open band must not mark the lesson learned.
    var crossedThisStep = td.prevDist < td.ringR && dist >= td.ringR;
    if (crossedThisStep && dashWindowOpen) {
      resolveTeachDashLesson('dash');
      return;
    }
    if (td.wasInside && dist >= td.ringR + 24) {
      resolveTeachDashLesson('walk');
      return;
    }
    td.prevDist = dist;
    if (state.time - td.startedAt > TEACH_DASH_TIMEOUT_SEC) {
      resolveTeachDashLesson('timeout');
    }
  }

  // =========================================================================
  // ROUND 5.6: THREE-ACT STRUCTURE + BOSS EVENT-IFICATION
  // Acts: 0-60s / 60-120s / 120-180s. Act heads fire the Tier-2 qualitative
  // celebration banner (non-modal, <=1.2s, slowMoDur 0 so simulation timing
  // is untouched). The arena palette (floor / grid / faint wash) lerps over
  // ~1.6s per act — background layer only, entities are never recolored.
  // =========================================================================
  var ACT_DEFS = [
    { at: 0,   label: '第一幕', name: '兽潮初起', icon: 'Ⅰ', color: '#FFD23C' },
    { at: 60,  label: '第二幕', name: '暗潮涌动', icon: 'Ⅱ', color: '#6BE0FF' },
    { at: 120, label: '第三幕', name: '决战',     icon: 'Ⅲ', color: '#FF5A3C' }
  ];
  // Palette targets: floor colors are pre-blended with each act's tint wash
  // (act2: cool slate wash 0.12 over #0D1417; act3: ember wash 0.12 over
  // #1A0D0A). There is deliberately NO separate full-screen wash rect — the
  // zero-full-screen-flash red line (§2.6, smoke 19c) forbids runtime
  // full-screen semi-transparent fills, so the tint is baked into the floor.
  var ACT_PALETTES = [
    { floor: [22, 17, 12], grid: [255, 224, 180], wash: [0, 0, 0, 0] },
    { floor: [16, 29, 34], grid: [170, 220, 235], wash: [0, 0, 0, 0] },
    { floor: [42, 17, 13], grid: [255, 190, 160], wash: [0, 0, 0, 0] }
  ];

  function actIndexForTime(t) {
    return t >= 120 ? 3 : (t >= 60 ? 2 : 1);
  }

  function fireActBanner(actIdx) {
    var def = ACT_DEFS[actIdx - 1];
    if (!def) return;
    state.acts.current = actIdx;
    // ROUND 5.8: if a draft is covering the screen, QUEUE the act banner —
    // syncPresentationTimers replays it in full the moment combat is
    // visible again, instead of letting the overlay eat it unseen.
    if (state.phase === 'draft') {
      state.acts.pendingBanner = actIdx;
      return;
    }
    // Acts 2/3 get a longer hold (1.6s) plus a restrained slow-mo beat so
    // the act change registers mid-combat; act 1 keeps its original form.
    var lateAct = actIdx > 1;
    celebrateQualitative({
      icon: def.icon,
      name: def.name,
      label: def.label,
      color: def.color,
      dur: lateAct ? 1.6 : 1.2,
      durCap: lateAct ? 1.6 : 1.2,
      slowMoDur: lateAct ? 0.35 : 0,
      slowMoScale: 0.35,
      ringRadius: 150,
      actBanner: true
    });
  }

  // Advance the arena palette toward the current act's target (~1.6s sweep).
  // True proportional interpolation over 1.6s from a snapshot taken at the
  // act change (a fixed-step rate limiter would finish small deltas in
  // ~0.25s — the transition must read as a gradual sweep, smoke W16b).
  function updateActPalette(dt) {
    var a = state.acts;
    var target = ACT_PALETTES[a.current - 1] || ACT_PALETTES[0];
    if (a.paletteAct !== a.current) {
      a.lerpFrom = { floor: a.floor.slice(), grid: a.grid.slice(), wash: a.wash.slice() };
      a.lerpT = 0;
      a.paletteAct = a.current;
    }
    if (a.lerpT < 1 && a.lerpFrom) {
      a.lerpT = Math.min(1, a.lerpT + dt / 1.6);
      var k = a.lerpT;
      for (var i = 0; i < 3; i++) {
        a.floor[i] = a.lerpFrom.floor[i] + (target.floor[i] - a.lerpFrom.floor[i]) * k;
        a.grid[i] = a.lerpFrom.grid[i] + (target.grid[i] - a.lerpFrom.grid[i]) * k;
        a.wash[i] = a.lerpFrom.wash[i] + (target.wash[i] - a.lerpFrom.wash[i]) * k;
      }
      a.wash[3] = a.lerpFrom.wash[3] + (target.wash[3] - a.lerpFrom.wash[3]) * k;
      if (a.lerpT >= 1) a.lerpFrom = null;
    }
  }

  function rgbString(arr) {
    return 'rgb(' + Math.round(arr[0]) + ',' + Math.round(arr[1]) + ',' + Math.round(arr[2]) + ')';
  }

  // ROUND 5.6: 1:30 elite event — one enhanced elite (bigger silhouette, gold
  // nameplate, tougher on later runs), reward stays on the standard elite
  // chest-drop path. Independent of the 150s debut elite (Run 3+).
  function triggerEliteEvent() {
    if (state.director.eliteEventDone || state.director.eliteEventQueued) return;
    var ptE = pickEdgePoint(260);
    if (!queueEnemySpawn('elite', ptE.x, ptE.y, ptE.edgeX, ptE.edgeY, true, false, true)) {
      return; // spawn-warning pool full this frame — updateDirector retries next frame
    }
    // Codex 5.6 finding: the event counts as DONE only when the elite
    // actually materializes (see the spawn-warning expiry loop) — if the
    // enemy pool is exhausted at expiry, the queued flag clears and the
    // event re-triggers instead of being silently consumed.
    state.director.eliteEventQueued = true;
    AudioEngine.playSfx('eliteWarn', 1);
    addTrauma(0.35);
    showBanner('精英事件 · 强化精英现身', '击败必掉金色宝箱（额外三选一）', '#FF9A3C', 1.3);
  }

  function updateDirector(dt) {
    if (state.director.paused) return;
    var t = state.time;

    // ROUND 5.6: act transitions (act 1 banner shortly after combat starts;
    // onboarding freezes the sim at t=0, so it fires right after dismissal)
    var actNow = actIndexForTime(t);
    if (state.director.actShown < actNow && (actNow > 1 || t >= 0.5)) {
      state.director.actShown = actNow;
      fireActBanner(actNow);
    }
    if (state.acts.current !== actNow) state.acts.current = actNow;

    // ROUND 5.6: 1:30 elite event — only inside its window [90, 150): if the
    // clock arrives past 150 (debug time jump), the beat is skipped rather
    // than colliding with the boss warning/entrance set-piece.
    if (!state.director.eliteEventDone && t >= 90) {
      if (t < 150) {
        triggerEliteEvent();
      } else if (!state.director.eliteEventQueued) {
        state.director.eliteEventDone = true;
      }
    }

    // ROUND 5.6: boss pre-warning (banner + the bossWarn signature sound).
    // The boss body materializes 0.5s after its debut queue (the standard
    // spawn-warning pipeline), so the warning fires at debut-2.5 and the
    // entrance slam lands exactly 3.0s after the banner, as announced
    // (Codex 5.6 finding: at debut-3 the slam trailed the countdown by 0.5s).
    if (!state.director.bossWarned && !state.director.bossSpawned &&
        state.runIndex >= ENEMY_DEFS.boss.minRun && t >= ENEMY_DEFS.boss.debut - 2.5) {
      state.director.bossWarned = true;
      state.bossEvent.warnedAt = t;
      AudioEngine.playSfx('bossWarn', 1);
      // ROUND 5.6c T-10: the account's first boss warning carries the goal line once
      // ROUND 5.10: the warning names the rolled form + its counterplay line
      var formSub = state.bossForm.formId === 'charge' ? '它会蓄力冲锋，盯住预警' :
        (state.bossForm.formId === 'barrage' ? '它会放射弹幕，贴缝穿行' : '留意脚下冲击环');
      var warningBoss = describeBoss(state.bossId, state.bossForm.formId);
      if (!warningBoss.formName) formSub = warningBoss.counterTip;
      var bossTeachSub = '3 秒后入场 · ' + formSub;
      if (state.forcedRunIndex === null && profile.teach && !profile.teach.boss) {
        bossTeachSub = '3 秒后入场 · 最后一只，打死通关！';
        profile.teach.boss = true;
        saveProfile(profile);
      }
      var warningName = warningBoss.name + (warningBoss.formName ? '（' + warningBoss.formName + '）' : '');
      showBanner('警告 · ' + warningName + '即将降临', bossTeachSub, BOSS_BY_ID[warningBoss.bossId].color, 1.4);
    }

    // Teaching encirclement at t≈35s on Run 1 (§4); ROUND 5.6b: also on
    // later runs while the dash lesson is armed (same ring, lesson hosts).
    if ((state.runIndex === 1 || state.teachDash.armed) && !state.director.encirclementDone && t >= 35.0 && t <= 42.0) {
      triggerTeachingEncirclement();
    }

    // Trigger debut beats on schedule. ROUND 5.12a: under a latched roster,
    // members debut at their re-timed act-window second and non-members
    // never debut (which also keeps them out of the mix — pickMixEnemyType
    // gates on debutDone). Roster-less runs use the base table verbatim.
    for (var i = 0; i < DEBUT_ORDER.length; i++) {
      var type = DEBUT_ORDER[i];
      var def = ENEMY_DEFS[type];
      var debutAt = rosterDebutAt(type);
      if (debutAt >= 0 && state.runIndex >= def.minRun && t >= debutAt && !state.director.debutDone[type]) {
        triggerDebut(type);
      }
    }

    // Update pending spawn warnings
    for (var w = spawnWarnPool.count - 1; w >= 0; w--) {
      var sw = spawnWarnPool.items[w];
      sw.timer -= dt;
      if (sw.timer <= 0) {
        var spawnedEv = spawnEnemyImmediate(sw.type, sw.x, sw.y, { forceCap: sw.isBoss || sw.isElite, eventElite: sw.eventElite });
        if (sw.isBoss && !spawnedEv) {
          sw.timer = 0;
          continue;
        }
        if (sw.eventElite) {
          // ROUND 5.6 (Codex fix): the elite event completes only on actual
          // materialization; on pool exhaustion the queued flag clears so
          // updateDirector re-triggers the event instead of losing it.
          if (spawnedEv) state.director.eliteEventDone = true;
          else state.director.eliteEventQueued = false;
        }
        spawnWarnPool.freeAt(w);
      }
    }
    var pendingBoss = state.director.pendingBossPoint;
    if (pendingBoss && queueEnemySpawn('boss', pendingBoss.x, pendingBoss.y, pendingBoss.edgeX, pendingBoss.edgeY, false, true)) {
      state.director.pendingBossPoint = null;
    }

    // Density-band pack spawning (§4) + Run-specific enemy-only knobs + Legacy density compensation (×1.10)
    var band = getDensityBand(t);
    var totalPresent = enemyPool.count + spawnWarnPool.count;
    var targetMin = band.min;
    var targetMax = band.max;
    // Round 4 calibration (coordinator, enemy-only knobs): full weapon/affix/awakening
    // power pushed all clear rates out of band, so the old Run1/Run2 relief factors are
    // removed and Run 2 / Run 3+ get density pressure instead.
    // Round 5 calibration (coordinator, enemy-only knobs): resonances + rare buffs
    // lifted Run 2 to 95% and Run 3 to 75%; pressure raised to pull both back mid-band.
    if (state.runIndex === 2 && t > 140) {
      // Round 5.5 calibration (coordinator, enemy-only knob): 5.5's R2-debut
      // specialists (blinker/broodmother) pushed the no-dash Run 2 group to
      // 60% (band 70-85) while the dash group sat at the 85% ceiling, so the
      // shared lever had to be one dash negates anyway: density 1.18 -> 1.14
      // (a full step to 1.10 overshot: no-dash 85% / dash 90%).
      // 5.5 cal3: tried back at 1.18 — no-dash fell to 85% but the dash group
      // ROSE to 100%: density feeds the dash bot's XP economy (round-5 lesson).
      // Density stays 1.14; the replacement pressure is the Run 2 HP ramp in
      // spawnEnemyImmediate (cal4), which taxes kill throughput instead.
      targetMin = Math.round(band.min * 1.14);
      targetMax = Math.round(band.max * 1.14);
    } else if (state.runIndex >= 3) {
      targetMin = Math.round(band.min * 1.16);
      targetMax = Math.round(band.max * 1.16);
    }
    if (state.legacyApplied) {
      targetMin = Math.round(targetMin * 1.10);
      targetMax = Math.min(MAX_ENEMIES, Math.round(targetMax * 1.10));
    }
    // ROUND 5.7/5.8 rule 'swarm': denser packs, faster cadence (daily rule or run mutator)
    var dailyModsD = getActiveRuleMods();
    if (dailyModsD && dailyModsD.densityMul) {
      targetMin = Math.round(targetMin * dailyModsD.densityMul);
      targetMax = Math.min(MAX_ENEMIES, Math.round(targetMax * dailyModsD.densityMul));
    }

    // ROUND 5.11 (ruling C, light A): while the boss is alive the ambient
    // pack director yields — density targets halve so the boss itself stays
    // readable in its own window (final band 110-140 -> ~55-70 before the
    // run-index/legacy/rule multipliers above compound). ONLY this branch:
    // boss summons queue directly from the boss AI and never pass through
    // this block, debut beats and the elite event run on their own paths,
    // and with no boss on the field the targets above are byte-identical
    // to the pre-5.11 chain.
    if (isBossAlive()) {
      targetMin = Math.round(targetMin * 0.5);
      targetMax = Math.round(targetMax * 0.5);
    }

    state.director.packTimer -= dt;
    var urgentCatchup = totalPresent < targetMin;
    if (state.director.packTimer <= 0 || (urgentCatchup && state.director.packTimer < band.packInt * 0.45)) {
      if (totalPresent < targetMax) {
        var packSize = 3 + Math.floor(simRng() * 3); // 3-5 per pack (§4)
        if (t >= 100 && totalPresent < targetMin) packSize = Math.min(8, packSize + 2);
        var anchor = pickEdgePoint(242);
        var packType = pickMixEnemyType();
        for (var p = 0; p < packSize; p++) {
          if (enemyPool.count + spawnWarnPool.count >= targetMax) break;
          // Mix chasers with specialty enemy inside packs for readable formations
          var unitType = (p === 0 || packType === 'chaser' || packType === 'dog') ? packType : (simRng() < 0.55 ? packType : 'chaser');
          if ((unitType === 'kiter' || unitType === 'runner' || unitType === 'miner') &&
              countActiveType(unitType) >= getSpecialistCap(unitType)) unitType = 'chaser';
          var jitter = (p - (packSize - 1) * 0.5) * 24 + (simRng() - 0.5) * 10;
          var sx = anchor.x + ((anchor.side === 0 || anchor.side === 2) ? jitter : (simRng() - 0.5) * 10);
          var sy = anchor.y + ((anchor.side === 1 || anchor.side === 3) ? jitter : (simRng() - 0.5) * 10);
          sx = clamp(sx, -24, W + 24);
          sy = clamp(sy, -24, H + 24);
          var ex = clamp(anchor.edgeX + ((anchor.side === 0 || anchor.side === 2) ? jitter : 0), 8, W - 8);
          var ey = clamp(anchor.edgeY + ((anchor.side === 1 || anchor.side === 3) ? jitter : 0), 8, H - 8);
          queueEnemySpawn(unitType, sx, sy, ex, ey, false, false);
        }
      }
      var intMul = 1.0; // Round 4 calibration: Run 1 pack-interval relief (was 1.11) removed
      state.director.packTimer = band.packInt * intMul * (urgentCatchup ? 0.55 : 1.0) *
        (dailyModsD && dailyModsD.packIntMul ? dailyModsD.packIntMul : 1);
    }

    // ROUND 5.6c T-09: the first elite the account ever sees earns one hint
    // bar (queued; the toast system yields to the elite-event banner itself).
    if (!state.teachFx.eliteObserved && state.forcedRunIndex === null &&
        profile.teach && !profile.teach.elite) {
      for (var tei = 0; tei < enemyPool.count; tei++) {
        if (enemyPool.items[tei].isElite) {
          state.teachFx.eliteObserved = true;
          queueTeachToast('elite', '精英怪！打死必掉宝箱', 2.5);
          break;
        }
      }
    }

    if (state.director.bannerTimer > 0 && !state.director.bannerUseDom) {
      state.director.bannerTimer = Math.max(0, state.director.bannerTimer - dt);
      // ROUND 5.6c: teach toasts wait 1s after the last banner clears.
      if (state.director.bannerTimer <= 0) state.director.bannerEndMs = performance.now();
    }
    updateCodexBanner(dt);
  }

  // =========================================================================
  // 11. COMBAT, WEAPONS, MELEE (GIANT / SLASH / ORBIT) & GEMS
  // =========================================================================
  function findNearestEnemy(x, y, maxRange) {
    var best = null;
    var bestD2 = maxRange ? maxRange * maxRange : 1e12;
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      if (e.burrowed) continue; // ROUND 5.5 fix: burrowed = untargetable for every weapon/turret/minion query
      var dx = e.x - x;
      var dy = e.y - y;
      var d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = e;
      }
    }
    return best;
  }

  function getPlayerBulletColor() {
    var fam = getDominantFamily();
    if (fam === 'attack') return '#FF8859';
    if (fam === 'firerate') return '#FFE066';
    if (fam === 'projectile') return '#6BE0FF';
    if (fam === 'giant') return '#A4F066';
    return '#FFF2A8'; // Warm yellow-white default; NEVER magenta!
  }

  function spawnPlayerBullet(x, y, vx, vy, dmg, radius, pierce, kb, isTurret, opts) {
    var b = pBulletPool.alloc();
    if (!b) return null;
    opts = opts || {};
    var weaponId = opts.weaponId || (isTurret ? 'w_nailturret' : 'base_gun');
    var critChance = (typeof opts.critChance === 'number')
      ? clamp(opts.critChance, 0, 0.95)
      : (isTurret ? 0 : state.stats.critChance);
    var isCrit = opts.forceNoCrit ? false : (critChance > 0 && simRng() < critChance);
    b.x = x;
    b.y = y;
    b.vx = vx;
    b.vy = vy;
    b.baseDmg = dmg;
    b.damage = isCrit ? dmg * state.stats.critMul : dmg;
    b.radius = radius;
    b.pierceLeft = pierce;
    b.knockback = kb;
    b.life = (typeof opts.life === 'number') ? opts.life : 1.6;
    b.crit = isCrit;
    b.critChance = critChance;
    b.isTurret = !!isTurret;
    b.weaponId = weaponId;
    b.kind = opts.kind || 'bolt';
    b.color = opts.color || (isTurret ? '#F5A623' : getPlayerBulletColor());
    b.isMiniPopcorn = !!opts.isMiniPopcorn;
    b.isMotherBullet = false;
    b.motherSplitTimer = 0;
    b.isMotherChild = !!opts.isMotherChild;
    b.isPhantom = !!opts.isPhantom;
    b.isFrenzy = !!(state.awakenings.firerate && state.awakeningFx.frenzyActive);
    b.piercedCount = 0;
    b.burnDps = opts.burnDps || 0;
    b.miniDmg = opts.miniDmg || 0;
    b.lobStartX = opts.lobStartX || x;
    b.lobStartY = opts.lobStartY || y;
    b.lobEndX = opts.lobEndX || x;
    b.lobEndY = opts.lobEndY || y;
    b.lobTime = 0;
    b.lobDur = opts.lobDur || 0.4;
    b.lobArcH = opts.lobArcH || 40;
    b.hitIds0 = -1; b.hitIds1 = -1; b.hitIds2 = -1; b.hitIds3 = -1;
    b.hitCount = 0;
    b.hitExtra.length = 0;
    if (opts.hitHistory && opts.hitHistory.hitCount > 0) {
      var hh = opts.hitHistory;
      b.hitCount = hh.hitCount;
      b.hitIds0 = hh.hitIds0;
      b.hitIds1 = hh.hitIds1;
      b.hitIds2 = hh.hitIds2;
      b.hitIds3 = hh.hitIds3;
      if (hh.hitExtra && hh.hitExtra.length > 0) {
        for (var hi = 0; hi < hh.hitExtra.length; hi++) {
          b.hitExtra.push(hh.hitExtra[hi]);
        }
      }
    }
    if (typeof opts.ignoreEnemyId === 'number' && opts.ignoreEnemyId >= 0) {
      if (!bulletAlreadyHit(b, opts.ignoreEnemyId)) {
        recordBulletHit(b, opts.ignoreEnemyId);
      }
    }

    // Projectile awakening (母弹): every 8th projectile (base gun + gun weapons) splits mid-flight into 3 at 60% dmg (ROUND4 §4.1)
    var isGunProj = (weaponId === 'base_gun') || (WEAPON_BY_ID[weaponId] && WEAPON_BY_ID[weaponId].family === 'gun');
    if (state.awakenings.projectile && isGunProj && !b.isMotherChild && !b.isPhantom && !b.isMiniPopcorn && !isTurret && b.kind !== 'scatter_mini') {
      state.awakeningFx.motherShotCount++;
      if (state.awakeningFx.motherShotCount % 8 === 0) {
        b.isMotherBullet = true;
        b.motherSplitTimer = 0.22;
        b.radius = Math.max(b.radius * 1.25, 6);
      }
    }

    // Resonance res_phantom (幻影弹幕): every 6th projectile spawns 1 extra homing phantom shot at 60% dmg (ROUND5 §1.1)
    if (state.resonances.res_phantom && isGunProj && !b.isMotherChild && !b.isPhantom && !b.isMiniPopcorn && !isTurret && b.kind !== 'scatter_mini') {
      state.resonanceFx.phantomShotCount++;
      if (state.resonanceFx.phantomShotCount % 6 === 0) {
        var phTarget = findNearestEnemy(x, y, 480);
        var phAng = phTarget ? Math.atan2(phTarget.y - y, phTarget.x - x) : (Math.atan2(vy, vx) + 0.20);
        var phSpd = Math.max(460, Math.hypot(vx, vy) * 0.95);
        var phBullet = spawnPlayerBullet(
          x, y,
          Math.cos(phAng) * phSpd, Math.sin(phAng) * phSpd,
          dmg * 0.60,
          Math.max(4, radius * 0.90),
          0,
          kb * 0.60,
          false,
          {
            weaponId: weaponId,
            kind: 'phantom',
            color: '#6BE0FF',
            critChance: critChance,
            life: 1.5,
            isPhantom: true
          }
        );
        if (phBullet) {
          state.resonanceFx.phantomShots++;
          spawnRingFx(x, y, 18, '#6BE0FF', 0.18, 2.5, 'ring');
        }
      }
    }
    return b;
  }

  function firePlayerVolley(isShowcase) {
    var p = state.player;
    var target = findNearestEnemy(p.x, p.y, 330 * getTailwindRangeMul());
    var baseAng;
    if (target) {
      baseAng = Math.atan2(target.y - p.y, target.x - p.x);
    } else if (isShowcase) {
      baseAng = Math.atan2(p.faceY, p.faceX);
    } else {
      return false;
    }

    var n = state.stats.projectiles;
    var spread = n > 1 ? Math.min(0.65, 0.14 * (n - 1)) : 0;
    for (var i = 0; i < n; i++) {
      var frac = n > 1 ? (i / (n - 1) - 0.5) : 0;
      var ang = baseAng + frac * spread;
      var spd = state.stats.projSpeed;
      spawnPlayerBullet(
        p.x + Math.cos(ang) * (p.radius + 4),
        p.y + Math.sin(ang) * (p.radius + 4),
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        state.stats.damage,
        state.stats.projSize,
        state.stats.pierce,
        state.stats.knockback,
        false,
        { weaponId: 'base_gun' }
      );
    }
    if (!isShowcase) notifyPlayerFired();
    AudioEngine.playSfx('playerShoot', 3, { rand: fxRng() });
    return true;
  }

  // w_bee 蜂刺轮炮: sustained fire ramps heat 0->1 over 2.5s (interval 0.83s->0.22s), idle >1s decays
  function fireBeeVolley(isShowcase) {
    var wBee = state.weapons.w_bee;
    if (!wBee || wBee.stacks <= 0) return false;
    var p = state.player;
    var mods = getWeaponAffixMods('w_bee');
    var range = 340 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    var baseAng;
    if (target) {
      baseAng = Math.atan2(target.y - p.y, target.x - p.x);
    } else if (isShowcase) {
      baseAng = Math.atan2(p.faceY, p.faceX);
    } else {
      return false;
    }
    p.beeAimAngle = baseAng;

    var count = 1 + mods.extraProj;
    var spread = count > 1 ? 0.14 : 0;
    var heat = p.beeHeat;
    // Heat-driven bolt color: warm yellow -> amber -> fiery orange (NEVER magenta!)
    var boltCol = heat >= 0.72 ? '#FF5A3C' : (heat >= 0.35 ? '#FF9E2C' : '#FFE066');
    var boltDmg = state.stats.damage * 0.55 * getWeaponStackDmgMul(wBee.stacks) * mods.staticDmgMul;
    var boltSpd = state.stats.projSpeed * (1.05 + heat * 0.15);
    var critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);

    var mountOffX = Math.cos(baseAng + Math.PI * 0.45) * (p.radius * 0.75);
    var mountOffY = Math.sin(baseAng + Math.PI * 0.45) * (p.radius * 0.75);
    var muzzleX = p.x + mountOffX + Math.cos(baseAng) * 10;
    var muzzleY = p.y + mountOffY + Math.sin(baseAng) * 10;

    for (var i = 0; i < count; i++) {
      var frac = count > 1 ? (i / (count - 1) - 0.5) : 0;
      var jitter = (simRng() - 0.5) * (0.04 + heat * 0.04);
      var ang = baseAng + frac * spread + jitter;
      spawnPlayerBullet(
        muzzleX,
        muzzleY,
        Math.cos(ang) * boltSpd,
        Math.sin(ang) * boltSpd,
        boltDmg,
        4.2 + heat * 1.1,
        mods.extraPierce,
        state.stats.knockback * 0.55,
        false,
        { weaponId: 'w_bee', color: boltCol, critChance: critChance }
      );
    }
    if (!isShowcase) notifyPlayerFired();
    AudioEngine.playSfx('beeShoot', 3, { rand: fxRng(), rate: 0.85 + heat * 0.65 });
    return true;
  }

  function updateBeeWeapon(dt) {
    var wBee = state.weapons.w_bee;
    var p = state.player;
    if (!wBee || wBee.stacks <= 0) {
      p.beeHeat = 0;
      state.weaponFx.heat = 0;
      return;
    }
    var mods = getWeaponAffixMods('w_bee');
    var range = 340 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    if (target) {
      p.beeIdleTimer = 0;
      p.beeAimAngle = Math.atan2(target.y - p.y, target.x - p.x);
      // Ramp heat 0 -> 1 over 2.5s sustained firing
      p.beeHeat = Math.min(1, p.beeHeat + dt / 2.5);
      p.beeBarrelAngle += dt * (4.0 + p.beeHeat * 24.0);
      p.beeFireCd -= dt;
      if (p.beeFireCd <= 0) {
        if (fireBeeVolley(false)) {
          // Interval ramps smoothly from 0.83s -> 0.22s as heat goes 0 -> 1
          var baseInt = 0.83 - (0.83 - 0.22) * p.beeHeat;
          p.beeFireCd = baseInt / mods.fireRateMul;
        }
      }
    } else {
      p.beeIdleTimer += dt;
      // Decay heat after 1.0s idle
      if (p.beeIdleTimer >= 1.0) {
        p.beeHeat = Math.max(0, p.beeHeat - dt * 0.50);
      }
      p.beeBarrelAngle += dt * (p.beeHeat * 10.0);
      if (p.beeFireCd > 0) p.beeFireCd = Math.max(0, p.beeFireCd - dt);
    }
    state.weaponFx.heat = Number(p.beeHeat.toFixed(3));
  }

  // =========================================================================
  // 11B. STAGE B GUN-FAMILY WEAPON MODULES (8 Weapons, ROUND4 §2)
  // =========================================================================
  function findEnemyIndexById(enemyId) {
    if (enemyId < 0) return -1;
    for (var i = 0; i < enemyPool.count; i++) {
      if (enemyPool.items[i].id === enemyId) return i;
    }
    return -1;
  }

  function getEnemyStrengthRank(e) {
    if (e.type === 'boss') return 3;
    if (e.isElite) return 2;
    return 1;
  }

  // Deterministic strongest living enemy selector (boss > elite > normal, maxHp, hp, nearest, id)
  function findStrongestLivingEnemy() {
    var best = null;
    var bestRank = -1;
    var bestMaxHp = -1;
    var bestHp = -1;
    var bestDist2 = 1e15;
    var p = state.player;
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      var rank = getEnemyStrengthRank(e);
      var dx = e.x - p.x;
      var dy = e.y - p.y;
      var d2 = dx * dx + dy * dy;
      var better = false;
      if (rank !== bestRank) {
        better = rank > bestRank;
      } else if (e.maxHp !== bestMaxHp) {
        better = e.maxHp > bestMaxHp;
      } else if (e.hp !== bestHp) {
        better = e.hp > bestHp;
      } else if (d2 !== bestDist2) {
        better = d2 < bestDist2;
      } else if (best && e.id < best.id) {
        better = true;
      }
      if (better) {
        best = e;
        bestRank = rank;
        bestMaxHp = e.maxHp;
        bestHp = e.hp;
        bestDist2 = d2;
      }
    }
    return best;
  }

  // Deterministic densest cluster selector within maxRange (no Math.random)
  function findDensestClusterTarget(cx, cy, maxRange, clusterRadius) {
    var r2 = maxRange * maxRange;
    var cr2 = clusterRadius * clusterRadius;
    var best = null;
    var bestCnt = -1;
    var bestDist2 = 1e15;
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      var dx = e.x - cx;
      var dy = e.y - cy;
      var d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      var cnt = 0;
      for (var j = 0; j < enemyPool.count; j++) {
        var o = enemyPool.items[j];
        var odx = o.x - e.x;
        var ody = o.y - e.y;
        if (odx * odx + ody * ody <= cr2) cnt++;
      }
      if (cnt > bestCnt || (cnt === bestCnt && d2 < bestDist2) || (cnt === bestCnt && d2 === bestDist2 && best && e.id < best.id)) {
        best = e;
        bestCnt = cnt;
        bestDist2 = d2;
      }
    }
    return best;
  }

  function spawnFireZone(x, y, radius, duration, burnDps, weaponId) {
    var z = fireZonePool.alloc();
    if (!z) {
      // Replace oldest zone cleanly if pool full
      fireZonePool.freeAt(0);
      z = fireZonePool.alloc();
    }
    if (!z) return null;
    z.x = clamp(x, 16, W - 16);
    z.y = clamp(y, 76, H - 16);
    z.radius = radius || 46;
    z.life = duration || 2.5;
    z.maxLife = z.life;
    z.burnDps = burnDps || 3;
    z.weaponId = weaponId || 'w_bbq';
    z.tickCd = 0;
    return z;
  }

  function updateFireZones(dt) {
    for (var i = fireZonePool.count - 1; i >= 0; i--) {
      var z = fireZonePool.items[i];
      z.life -= dt;
      if (z.life <= 0) {
        fireZonePool.freeAt(i);
        continue;
      }
      z.tickCd -= dt;
      if (z.tickCd <= 0) {
        z.tickCd = 0.20;
        for (var ei = enemyPool.count - 1; ei >= 0; ei--) {
          var e = enemyPool.items[ei];
          var dx = e.x - z.x;
          var dy = e.y - z.y;
          var rr = z.radius + e.radius;
          if (dx * dx + dy * dy <= rr * rr) {
            applyEnemyStatus(e, 'burn', 3.0, { dps: z.burnDps, weaponId: z.weaponId });
          }
        }
      }
    }
  }

  function spawnLightningArc(pts, isSuper) {
    var arc = lightningArcPool.alloc();
    if (!arc) {
      lightningArcPool.freeAt(0);
      arc = lightningArcPool.alloc();
    }
    if (!arc) return;
    arc.points = pts;
    arc.life = isSuper ? 0.26 : 0.19;
    arc.maxLife = arc.life;
    arc.isSuper = !!isSuper;
  }

  function updateLightningArcs(dt) {
    for (var i = lightningArcPool.count - 1; i >= 0; i--) {
      var arc = lightningArcPool.items[i];
      arc.life -= dt;
      if (arc.life <= 0) {
        lightningArcPool.freeAt(i);
      }
    }
  }

  // 1) w_duet 鸳鸯铳: alternating L/R muzzles, +4%/shot (cap +60% = 15 stacks), reset on same-side double-fire or 2s idle
  function fireDuetShot(isShowcase, forcedSide) {
    var wDuet = state.weapons.w_duet;
    if (!wDuet || wDuet.stacks <= 0) return false;
    var p = state.player;
    var mods = getWeaponAffixMods('w_duet');
    var range = 350 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    var baseAng;
    if (target) {
      baseAng = Math.atan2(target.y - p.y, target.x - p.x);
    } else if (isShowcase) {
      baseAng = Math.atan2(p.faceY, p.faceX);
    } else {
      return false;
    }
    p.duetAimAngle = baseAng;

    var side = (forcedSide === -1 || forcedSide === 1)
      ? forcedSide
      : (p.duetLastSide === -1 ? 1 : -1);

    if (p.duetLastSide !== 0) {
      if (side !== p.duetLastSide) {
        p.duetStacks = Math.min(15, p.duetStacks + 1);
      } else {
        // Same-side double-fire resets stack
        p.duetStacks = 0;
      }
    }
    p.duetLastSide = side;
    state.weaponFx.duetStacks = p.duetStacks;

    var stackMul = 1 + p.duetStacks * 0.04; // up to 1.60 (+60%)
    var dmg = state.stats.damage * 0.80 * getWeaponStackDmgMul(wDuet.stacks) * mods.staticDmgMul * stackMul;
    var spd = state.stats.projSpeed * 1.15;
    var critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    var count = 1 + mods.extraProj;
    var spread = count > 1 ? 0.11 : 0;

    var perpX = -Math.sin(baseAng) * side * (p.radius * 0.72 + 5);
    var perpY = Math.cos(baseAng) * side * (p.radius * 0.72 + 5);
    var muzzleX = p.x + perpX + Math.cos(baseAng) * 10;
    var muzzleY = p.y + perpY + Math.sin(baseAng) * 10;
    var boltCol = side < 0 ? '#3CC8FF' : '#FFD23C'; // Left cyan / Right gold, never magenta

    for (var i = 0; i < count; i++) {
      var frac = count > 1 ? (i / (count - 1) - 0.5) : 0;
      var ang = baseAng + frac * spread;
      spawnPlayerBullet(
        muzzleX, muzzleY,
        Math.cos(ang) * spd, Math.sin(ang) * spd,
        dmg, 4.6, mods.extraPierce, state.stats.knockback * 0.65,
        false,
        { weaponId: 'w_duet', kind: 'duet', color: boltCol, critChance: critChance }
      );
    }
    if (!isShowcase) notifyPlayerFired();
    AudioEngine.playSfx('duetShoot', 3, { rand: fxRng(), rate: side < 0 ? 0.94 : 1.12 });
    return true;
  }

  function updateDuetWeapon(dt) {
    var wDuet = state.weapons.w_duet;
    var p = state.player;
    if (!wDuet || wDuet.stacks <= 0) {
      p.duetStacks = 0;
      p.duetLastSide = 0;
      state.weaponFx.duetStacks = 0;
      return;
    }
    var mods = getWeaponAffixMods('w_duet');
    var range = 350 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    if (target) {
      p.duetIdleTimer = 0;
      p.duetAimAngle = Math.atan2(target.y - p.y, target.x - p.x);
      p.duetFireCd -= dt;
      if (p.duetFireCd <= 0) {
        if (fireDuetShot(false)) {
          p.duetFireCd = 0.45 / mods.fireRateMul;
        }
      }
    } else {
      p.duetIdleTimer += dt;
      if (p.duetIdleTimer >= 2.0) {
        p.duetStacks = 0;
        p.duetLastSide = 0;
      }
      if (p.duetFireCd > 0) p.duetFireCd = Math.max(0, p.duetFireCd - dt);
    }
    state.weaponFx.duetStacks = p.duetStacks;
  }

  // 2) w_popcorn 爆米花喷子: 3-pellet spread, on-hit 25% split into 2 mini pellets at 40% dmg (interval 0.9s, dmgCoef 0.45)
  function firePopcornVolley(isShowcase) {
    var wPop = state.weapons.w_popcorn;
    if (!wPop || wPop.stacks <= 0) return false;
    var p = state.player;
    var mods = getWeaponAffixMods('w_popcorn');
    var range = 290 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    var baseAng;
    if (target) {
      baseAng = Math.atan2(target.y - p.y, target.x - p.x);
    } else if (isShowcase) {
      baseAng = Math.atan2(p.faceY, p.faceX);
    } else {
      return false;
    }
    p.popcornAimAngle = baseAng;

    var count = 3 + mods.extraProj;
    var spread = 0.42 + mods.extraProj * 0.10;
    var dmg = state.stats.damage * 0.45 * getWeaponStackDmgMul(wPop.stacks) * mods.staticDmgMul;
    var spd = state.stats.projSpeed * 0.92;
    var critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    var muzzleX = p.x + Math.cos(baseAng) * (p.radius + 8);
    var muzzleY = p.y + Math.sin(baseAng) * (p.radius + 8);

    for (var i = 0; i < count; i++) {
      var frac = count > 1 ? (i / (count - 1) - 0.5) : 0;
      var ang = baseAng + frac * spread;
      spawnPlayerBullet(
        muzzleX, muzzleY,
        Math.cos(ang) * spd, Math.sin(ang) * spd,
        dmg, 5.2, mods.extraPierce, state.stats.knockback * 0.85,
        false,
        { weaponId: 'w_popcorn', kind: 'popcorn', color: '#FF9E2C', critChance: critChance, life: 0.72 * mods.rangeMul }
      );
    }
    if (!isShowcase) notifyPlayerFired();
    AudioEngine.playSfx('popcornShoot', 3, { rand: fxRng() });
    return true;
  }

  function updatePopcornWeapon(dt) {
    var wPop = state.weapons.w_popcorn;
    var p = state.player;
    if (!wPop || wPop.stacks <= 0) return;
    var mods = getWeaponAffixMods('w_popcorn');
    var range = 290 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    if (target) {
      p.popcornAimAngle = Math.atan2(target.y - p.y, target.x - p.x);
      p.popcornFireCd -= dt;
      if (p.popcornFireCd <= 0) {
        if (firePopcornVolley(false)) {
          p.popcornFireCd = 0.90 / mods.fireRateMul;
        }
      }
    } else if (p.popcornFireCd > 0) {
      p.popcornFireCd = Math.max(0, p.popcornFireCd - dt);
    }
  }

  // 3) w_cloudline 穿云线: unlimited pierce no falloff, +12% dmg per enemy pierced (interval 1.1s, dmgCoef 1.30)
  function fireCloudlineShot(isShowcase) {
    var wCloud = state.weapons.w_cloudline;
    if (!wCloud || wCloud.stacks <= 0) return false;
    var p = state.player;
    var mods = getWeaponAffixMods('w_cloudline');
    var range = 480 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    var baseAng;
    if (target) {
      baseAng = Math.atan2(target.y - p.y, target.x - p.x);
    } else if (isShowcase) {
      baseAng = Math.atan2(p.faceY, p.faceX);
    } else {
      return false;
    }
    p.cloudlineAimAngle = baseAng;

    var count = 1 + mods.extraProj;
    var spread = count > 1 ? 0.08 : 0;
    var dmg = state.stats.damage * 1.30 * getWeaponStackDmgMul(wCloud.stacks) * mods.staticDmgMul;
    var spd = state.stats.projSpeed * 1.75;
    var critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    var muzzleX = p.x + Math.cos(baseAng) * (p.radius + 10);
    var muzzleY = p.y + Math.sin(baseAng) * (p.radius + 10);

    for (var i = 0; i < count; i++) {
      var frac = count > 1 ? (i / (count - 1) - 0.5) : 0;
      var ang = baseAng + frac * spread;
      spawnPlayerBullet(
        muzzleX, muzzleY,
        Math.cos(ang) * spd, Math.sin(ang) * spd,
        dmg, 5.0, 9999, state.stats.knockback * 0.55,
        false,
        { weaponId: 'w_cloudline', kind: 'cloudline', color: '#6BE0FF', critChance: critChance, life: 1.25 }
      );
    }
    if (!isShowcase) notifyPlayerFired();
    AudioEngine.playSfx('cloudlineShoot', 3, { rand: fxRng() });
    return true;
  }

  function updateCloudlineWeapon(dt) {
    var wCloud = state.weapons.w_cloudline;
    var p = state.player;
    if (!wCloud || wCloud.stacks <= 0) return;
    var mods = getWeaponAffixMods('w_cloudline');
    var range = 480 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    if (target) {
      p.cloudlineAimAngle = Math.atan2(target.y - p.y, target.x - p.x);
      p.cloudlineFireCd -= dt;
      if (p.cloudlineFireCd <= 0) {
        if (fireCloudlineShot(false)) {
          p.cloudlineFireCd = 1.10 / mods.fireRateMul;
        }
      }
    } else if (p.cloudlineFireCd > 0) {
      p.cloudlineFireCd = Math.max(0, p.cloudlineFireCd - dt);
    }
  }

  // 4) w_jumpvolt 跳跳电: chain lightning 3 targets (x0.85 falloff/jump), shock 2s, kills charge +1, at 5 jumps 5 & consumes
  function fireJumpvoltArc(isShowcase) {
    var wVolt = state.weapons.w_jumpvolt;
    if (!wVolt || wVolt.stacks <= 0) return false;
    var p = state.player;
    var mods = getWeaponAffixMods('w_jumpvolt');
    var range = 340 * mods.rangeMul;
    var jumpRange = 155 * mods.rangeMul;
    var first = findNearestEnemy(p.x, p.y, range);
    if (!first) {
      if (isShowcase) {
        var sAng = Math.atan2(p.faceY, p.faceX);
        p.voltAimAngle = sAng;
        spawnLightningArc([
          { x: p.x + Math.cos(sAng) * (p.radius + 8), y: p.y + Math.sin(sAng) * (p.radius + 8) },
          { x: p.x + Math.cos(sAng) * 115, y: p.y + Math.sin(sAng) * 115 }
        ], false);
        AudioEngine.playSfx('voltShoot', 3, { rand: fxRng() });
        return true;
      }
      return false;
    }

    p.voltAimAngle = Math.atan2(first.y - p.y, first.x - p.x);
    var isSuper = p.voltCharge >= 5;
    var maxJumps = isSuper ? 5 : 3;
    if (isSuper) p.voltCharge = 0;

    var baseDmg = state.stats.damage * 0.70 * getWeaponStackDmgMul(wVolt.stacks) * mods.staticDmgMul;
    var critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    var muzzleX = p.x + Math.cos(p.voltAimAngle) * (p.radius + 8);
    var muzzleY = p.y + Math.sin(p.voltAimAngle) * (p.radius + 8);
    var arcPts = [{ x: muzzleX, y: muzzleY }];
    var hitIds = {};
    var curTargetId = first.id;

    for (var j = 0; j < maxJumps; j++) {
      var eIdx = findEnemyIndexById(curTargetId);
      if (eIdx < 0) break;
      var e = enemyPool.items[eIdx];
      var tx = e.x;
      var ty = e.y;
      hitIds[e.id] = true;
      arcPts.push({ x: tx, y: ty });

      var jumpBase = baseDmg * Math.pow(0.85, j);
      var isCrit = critChance > 0 && simRng() < critChance;
      var jumpDmg = isCrit ? jumpBase * state.stats.critMul : jumpBase;
      var dx = tx - p.x;
      var dy = ty - p.y;
      var d = Math.hypot(dx, dy) || 1;
      var killed = damageEnemy(eIdx, jumpDmg, isCrit, (dx / d) * state.stats.knockback * 0.35, (dy / d) * state.stats.knockback * 0.35, { weaponId: 'w_jumpvolt' });
      if (killed) {
        p.voltCharge = Math.min(5, p.voltCharge + 1);
      } else if (eIdx < enemyPool.count && enemyPool.items[eIdx].id === curTargetId) {
        applyEnemyStatus(enemyPool.items[eIdx], 'shock', 2.0, { weaponId: 'w_jumpvolt' });
      }

      if (j + 1 >= maxJumps) break;
      // Deterministically find nearest un-hit enemy within jumpRange
      var nextBest = null;
      var nextBestD2 = jumpRange * jumpRange;
      for (var k = 0; k < enemyPool.count; k++) {
        var cand = enemyPool.items[k];
        if (hitIds[cand.id]) continue;
        var cdx = cand.x - tx;
        var cdy = cand.y - ty;
        var cd2 = cdx * cdx + cdy * cdy;
        if (cd2 < nextBestD2 || (cd2 === nextBestD2 && nextBest && cand.id < nextBest.id)) {
          nextBestD2 = cd2;
          nextBest = cand;
        }
      }
      if (!nextBest) break;
      curTargetId = nextBest.id;
    }

    spawnLightningArc(arcPts, isSuper);
    if (isSuper) {
      spawnRingFx(arcPts[1].x, arcPts[1].y, 44, '#5AD2FF', 0.22, 3, 'ring');
    }
    state.weaponFx.voltCharge = p.voltCharge;
    if (!isShowcase) notifyPlayerFired();
    AudioEngine.playSfx('voltShoot', 3, { rand: fxRng(), rate: isSuper ? 1.28 : 1.0 });
    return true;
  }

  function updateJumpvoltWeapon(dt) {
    var wVolt = state.weapons.w_jumpvolt;
    var p = state.player;
    if (!wVolt || wVolt.stacks <= 0) {
      p.voltCharge = 0;
      state.weaponFx.voltCharge = 0;
      return;
    }
    var mods = getWeaponAffixMods('w_jumpvolt');
    var range = 340 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    if (target) {
      p.voltAimAngle = Math.atan2(target.y - p.y, target.x - p.x);
      p.voltFireCd -= dt;
      if (p.voltFireCd <= 0) {
        if (fireJumpvoltArc(false)) {
          p.voltFireCd = 0.80 / mods.fireRateMul;
        }
      }
    } else if (p.voltFireCd > 0) {
      p.voltFireCd = Math.max(0, p.voltFireCd - dt);
    }
    state.weaponFx.voltCharge = p.voltCharge;
  }

  // 5) w_bbq 烧烤架: lobbed fire glob -> direct hit (dmgCoef 0.70) + burn 3s (30% weapon dmg/s) + fire zone 2.5s (r=46)
  function fireBbqGlob(isShowcase) {
    var wBbq = state.weapons.w_bbq;
    if (!wBbq || wBbq.stacks <= 0) return false;
    var p = state.player;
    var mods = getWeaponAffixMods('w_bbq');
    var range = 340 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    var tx, ty, baseAng;
    if (target) {
      tx = target.x;
      ty = target.y;
      baseAng = Math.atan2(ty - p.y, tx - p.x);
    } else if (isShowcase) {
      baseAng = Math.atan2(p.faceY, p.faceX);
      tx = clamp(p.x + Math.cos(baseAng) * 140, 24, W - 24);
      ty = clamp(p.y + Math.sin(baseAng) * 140, 82, H - 24);
    } else {
      return false;
    }
    p.bbqAimAngle = baseAng;

    var count = 1 + mods.extraProj;
    var dmg = state.stats.damage * 0.70 * getWeaponStackDmgMul(wBbq.stacks) * mods.staticDmgMul;
    var burnDps = dmg * 0.30; // 30% weapon dmg/s DoT via Stage-A status layer
    var critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    var muzzleX = p.x + Math.cos(baseAng) * (p.radius + 8);
    var muzzleY = p.y + Math.sin(baseAng) * (p.radius + 8);

    for (var i = 0; i < count; i++) {
      var offIdx = count > 1 ? (i - (count - 1) * 0.5) : 0;
      var perpX = -Math.sin(baseAng) * offIdx * 36;
      var perpY = Math.cos(baseAng) * offIdx * 36;
      var endX = clamp(tx + perpX, 20, W - 20);
      var endY = clamp(ty + perpY, 80, H - 20);
      var dist = Math.hypot(endX - muzzleX, endY - muzzleY);
      var lobDur = clamp(dist / 360, 0.26, 0.62);
      spawnPlayerBullet(
        muzzleX, muzzleY,
        (endX - muzzleX) / lobDur, (endY - muzzleY) / lobDur,
        dmg, 7.0, mods.extraPierce, state.stats.knockback * 0.50,
        false,
        {
          weaponId: 'w_bbq',
          kind: 'bbq_lob',
          color: '#FF6B3C',
          critChance: critChance,
          burnDps: burnDps,
          lobStartX: muzzleX, lobStartY: muzzleY,
          lobEndX: endX, lobEndY: endY,
          lobDur: lobDur, lobArcH: 44,
          life: lobDur + 1.5
        }
      );
    }
    if (!isShowcase) notifyPlayerFired();
    AudioEngine.playSfx('bbqShoot', 3, { rand: fxRng() });
    return true;
  }

  function updateBbqWeapon(dt) {
    var wBbq = state.weapons.w_bbq;
    var p = state.player;
    if (!wBbq || wBbq.stacks <= 0) return;
    var mods = getWeaponAffixMods('w_bbq');
    var range = 340 * mods.rangeMul;
    var target = findNearestEnemy(p.x, p.y, range);
    if (target) {
      p.bbqAimAngle = Math.atan2(target.y - p.y, target.x - p.x);
      p.bbqFireCd -= dt;
      if (p.bbqFireCd <= 0) {
        if (fireBbqGlob(false)) {
          p.bbqFireCd = 1.20 / mods.fireRateMul;
        }
      }
    } else if (p.bbqFireCd > 0) {
      p.bbqFireCd = Math.max(0, p.bbqFireCd - dt);
    }
  }

  // 6) w_scatter 天女散花: grenade lobbed at densest cluster (dmgCoef 0.80), bursts into 5 mini bombs (dmgCoef 0.45)
  function fireScatterGrenade(isShowcase) {
    var wScat = state.weapons.w_scatter;
    if (!wScat || wScat.stacks <= 0) return false;
    var p = state.player;
    var mods = getWeaponAffixMods('w_scatter');
    var range = 360 * mods.rangeMul;
    var target = findDensestClusterTarget(p.x, p.y, range, 75);
    var tx, ty, baseAng;
    if (target) {
      tx = target.x;
      ty = target.y;
      baseAng = Math.atan2(ty - p.y, tx - p.x);
    } else if (isShowcase) {
      baseAng = Math.atan2(p.faceY, p.faceX);
      tx = clamp(p.x + Math.cos(baseAng) * 150, 24, W - 24);
      ty = clamp(p.y + Math.sin(baseAng) * 150, 82, H - 24);
    } else {
      return false;
    }
    p.scatterAimAngle = baseAng;

    var count = 1 + mods.extraProj;
    var stackMul = getWeaponStackDmgMul(wScat.stacks);
    var mainDmg = state.stats.damage * 0.80 * stackMul * mods.staticDmgMul;
    var miniDmg = state.stats.damage * 0.45 * stackMul * mods.staticDmgMul;
    var critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    var muzzleX = p.x + Math.cos(baseAng) * (p.radius + 8);
    var muzzleY = p.y + Math.sin(baseAng) * (p.radius + 8);

    for (var i = 0; i < count; i++) {
      var offIdx = count > 1 ? (i - (count - 1) * 0.5) : 0;
      var perpX = -Math.sin(baseAng) * offIdx * 42;
      var perpY = Math.cos(baseAng) * offIdx * 42;
      var endX = clamp(tx + perpX, 24, W - 24);
      var endY = clamp(ty + perpY, 82, H - 24);
      var dist = Math.hypot(endX - muzzleX, endY - muzzleY);
      var lobDur = clamp(dist / 340, 0.30, 0.68);
      spawnPlayerBullet(
        muzzleX, muzzleY,
        (endX - muzzleX) / lobDur, (endY - muzzleY) / lobDur,
        mainDmg, 7.5, mods.extraPierce, state.stats.knockback * 0.90,
        false,
        {
          weaponId: 'w_scatter',
          kind: 'scatter_main',
          color: '#FF8A5C',
          critChance: critChance,
          miniDmg: miniDmg,
          lobStartX: muzzleX, lobStartY: muzzleY,
          lobEndX: endX, lobEndY: endY,
          lobDur: lobDur, lobArcH: 58,
          life: lobDur + 1.0
        }
      );
    }
    if (!isShowcase) notifyPlayerFired();
    AudioEngine.playSfx('scatterShoot', 3, { rand: fxRng() });
    return true;
  }

  function updateScatterWeapon(dt) {
    var wScat = state.weapons.w_scatter;
    var p = state.player;
    if (!wScat || wScat.stacks <= 0) return;
    var mods = getWeaponAffixMods('w_scatter');
    var range = 360 * mods.rangeMul;
    var target = findDensestClusterTarget(p.x, p.y, range, 75);
    if (target) {
      p.scatterAimAngle = Math.atan2(target.y - p.y, target.x - p.x);
      p.scatterFireCd -= dt;
      if (p.scatterFireCd <= 0) {
        if (fireScatterGrenade(false)) {
          p.scatterFireCd = 1.40 / mods.fireRateMul;
        }
      }
    } else if (p.scatterFireCd > 0) {
      p.scatterFireCd = Math.max(0, p.scatterFireCd - dt);
    }
  }

  // 7) w_rollcall 点名册: auto-marks strongest living enemy (mark status), fires only at marked target, relays on death
  function ensureRollcallMark() {
    var p = state.player;
    var idx = findEnemyIndexById(p.rollcallTargetId);
    var target = idx >= 0 ? enemyPool.items[idx] : null;
    if (!target) {
      target = findStrongestLivingEnemy();
      p.rollcallTargetId = target ? target.id : -1;
    }
    if (target) {
      applyEnemyStatus(target, 'mark', 1.5, { weaponId: 'w_rollcall' });
      state.weaponFx.markedTargetId = target.id;
      state.weaponFx.markedHp = Number(Math.max(0, target.hp).toFixed(1));
      state.weaponFx.markedMaxHp = Number(target.maxHp.toFixed(1));
    } else {
      state.weaponFx.markedTargetId = -1;
      state.weaponFx.markedHp = 0;
      state.weaponFx.markedMaxHp = 0;
    }
    return target;
  }

  function fireRollcallShot(isShowcase) {
    var wRc = state.weapons.w_rollcall;
    if (!wRc || wRc.stacks <= 0) return false;
    var p = state.player;
    var mods = getWeaponAffixMods('w_rollcall');
    var range = 540 * mods.rangeMul;
    var target = ensureRollcallMark();
    var baseAng;
    if (target) {
      var dist = Math.hypot(target.x - p.x, target.y - p.y);
      if (dist > range && !isShowcase) return false;
      baseAng = Math.atan2(target.y - p.y, target.x - p.x);
    } else if (isShowcase) {
      baseAng = Math.atan2(p.faceY, p.faceX);
    } else {
      return false;
    }
    p.rollcallAimAngle = baseAng;

    var count = 1 + mods.extraProj;
    var spread = count > 1 ? 0.08 : 0;
    var dmg = state.stats.damage * 0.75 * getWeaponStackDmgMul(wRc.stacks) * mods.staticDmgMul;
    var spd = state.stats.projSpeed * 1.25;
    var critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    var muzzleX = p.x + Math.cos(baseAng) * (p.radius + 9);
    var muzzleY = p.y + Math.sin(baseAng) * (p.radius + 9);

    for (var i = 0; i < count; i++) {
      var frac = count > 1 ? (i / (count - 1) - 0.5) : 0;
      var ang = baseAng + frac * spread;
      spawnPlayerBullet(
        muzzleX, muzzleY,
        Math.cos(ang) * spd, Math.sin(ang) * spd,
        dmg, 4.8, mods.extraPierce, state.stats.knockback * 0.60,
        false,
        { weaponId: 'w_rollcall', kind: 'rollcall', color: '#FF5A78', critChance: critChance, life: 1.5 }
      );
    }
    if (!isShowcase) notifyPlayerFired();
    AudioEngine.playSfx('rollcallShoot', 3, { rand: fxRng() });
    return true;
  }

  function updateRollcallWeapon(dt) {
    var wRc = state.weapons.w_rollcall;
    var p = state.player;
    if (!wRc || wRc.stacks <= 0) {
      p.rollcallTargetId = -1;
      state.weaponFx.markedTargetId = -1;
      state.weaponFx.markedHp = 0;
      state.weaponFx.markedMaxHp = 0;
      return;
    }
    var mods = getWeaponAffixMods('w_rollcall');
    var range = 540 * mods.rangeMul;
    var target = ensureRollcallMark();
    if (target) {
      var dist = Math.hypot(target.x - p.x, target.y - p.y);
      p.rollcallAimAngle = Math.atan2(target.y - p.y, target.x - p.x);
      if (dist <= range) {
        p.rollcallFireCd -= dt;
        if (p.rollcallFireCd <= 0) {
          if (fireRollcallShot(false)) {
            p.rollcallFireCd = 0.60 / mods.fireRateMul;
          }
        }
      } else if (p.rollcallFireCd > 0) {
        p.rollcallFireCd = Math.max(0, p.rollcallFireCd - dt);
      }
    } else if (p.rollcallFireCd > 0) {
      p.rollcallFireCd = Math.max(0, p.rollcallFireCd - dt);
    }
  }

  // 8) w_oneline 一根线: continuous beam on one target, focus +20%/s (cap +150%), resets on switch/death, 10 ticks/s, dmgCoef 0.16
  function fireOnelineShowcase() {
    var p = state.player;
    var ang = Math.atan2(p.faceY, p.faceX);
    p.onelineAimAngle = ang;
    spawnRingFx(p.x + Math.cos(ang) * 48, p.y + Math.sin(ang) * 48, 28, '#47F0FF', 0.24, 3, 'ring');
    AudioEngine.playSfx('onelineBeam', 3, { rand: fxRng(), rate: 1.0 });
  }

  function updateOnelineWeapon(dt) {
    var wOne = state.weapons.w_oneline;
    var p = state.player;
    if (!wOne || wOne.stacks <= 0) {
      p.onelineActive = false;
      p.onelineFocus = 0;
      p.onelineTargetId = -1;
      state.weaponFx.onelineFocus = 0;
      return;
    }
    var mods = getWeaponAffixMods('w_oneline');
    var range = 360 * mods.rangeMul;

    var tIdx = findEnemyIndexById(p.onelineTargetId);
    var target = null;
    if (tIdx >= 0) {
      var cand = enemyPool.items[tIdx];
      if (Math.hypot(cand.x - p.x, cand.y - p.y) <= range) {
        target = cand;
      } else {
        // Left range -> target lost, reset focus
        p.onelineFocus = 0;
        p.onelineTargetId = -1;
      }
    } else if (p.onelineTargetId >= 0) {
      // Previous target died -> reset focus
      p.onelineFocus = 0;
      p.onelineTargetId = -1;
    }

    if (!target) {
      var nextT = findNearestEnemy(p.x, p.y, range);
      if (nextT) {
        p.onelineTargetId = nextT.id;
        p.onelineFocus = 0;
        tIdx = findEnemyIndexById(nextT.id);
        target = tIdx >= 0 ? enemyPool.items[tIdx] : null;
      }
    }

    if (target && tIdx >= 0) {
      p.onelineActive = true;
      p.onelineFocus = Math.min(1.50, p.onelineFocus + dt * 0.20); // +20%/s, cap +150%
      p.onelineAimAngle = Math.atan2(target.y - p.y, target.x - p.x);
      p.onelineEndX = target.x;
      p.onelineEndY = target.y;

      p.onelineSfxCd -= dt;
      if (p.onelineSfxCd <= 0) {
        p.onelineSfxCd = 0.18;
        AudioEngine.playSfx('onelineBeam', 3, { rand: fxRng(), rate: 0.90 + (p.onelineFocus / 1.50) * 0.55 });
      }

      p.onelineTickCd -= dt;
      if (p.onelineTickCd <= 0) {
        notifyPlayerFired();
        p.onelineTickCd = 0.10 / mods.fireRateMul; // 10 ticks/s base
        var tickBase = state.stats.damage * 0.16 * getWeaponStackDmgMul(wOne.stacks) * mods.staticDmgMul * (1 + p.onelineFocus);
        var critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
        var isCrit = critChance > 0 && simRng() < critChance;
        var tickDmg = isCrit ? tickBase * state.stats.critMul : tickBase;
        var dx = target.x - p.x;
        var dy = target.y - p.y;
        var d = Math.hypot(dx, dy) || 1;
        var killed = damageEnemy(tIdx, tickDmg, isCrit, (dx / d) * state.stats.knockback * 0.10, (dy / d) * state.stats.knockback * 0.10, { weaponId: 'w_oneline' });
        if (killed) {
          p.onelineFocus = 0;
          p.onelineTargetId = -1;
          p.onelineActive = false;
        }
      }
    } else {
      p.onelineActive = false;
      p.onelineFocus = 0;
      p.onelineTargetId = -1;
      if (p.onelineTickCd > 0) p.onelineTickCd = Math.max(0, p.onelineTickCd - dt);
    }
    state.weaponFx.onelineFocus = Number(p.onelineFocus.toFixed(3));
  }

  function updateStageBGunWeapons(dt) {
    updateDuetWeapon(dt);
    updatePopcornWeapon(dt);
    updateCloudlineWeapon(dt);
    updateJumpvoltWeapon(dt);
    updateBbqWeapon(dt);
    updateScatterWeapon(dt);
    updateRollcallWeapon(dt);
    updateOnelineWeapon(dt);
  }

  // =========================================================================
  // 12B. STAGE C WEAPON MODULES (w_reaper Melee + w_sidekick Summon, ROUND4 §3)
  // =========================================================================
  function fireReaperScythe(isShowcase) {
    var wReap = state.weapons.w_reaper;
    if (!wReap || wReap.stacks <= 0) return false;
    var p = state.player;
    var mods = getWeaponAffixMods('w_reaper');
    var reach = 190 + (wReap.stacks - 1) * 20;
    var target = findNearestEnemy(p.x, p.y, reach + 90);
    var dirX, dirY;
    if (target) {
      var d = Math.hypot(target.x - p.x, target.y - p.y) || 1;
      dirX = (target.x - p.x) / d;
      dirY = (target.y - p.y) / d;
    } else if (isShowcase) {
      dirX = p.faceX;
      dirY = p.faceY;
    } else {
      return false;
    }

    var sc = reaperPool.alloc();
    if (!sc) return false;
    p.reaperAimAngle = Math.atan2(dirY, dirX);
    p.reaperSide = -p.reaperSide;
    sc.x = p.x;
    sc.y = p.y;
    sc.dirX = dirX;
    sc.dirY = dirY;
    sc.perpX = -dirY;
    sc.perpY = dirX;
    sc.reach = reach;
    sc.side = p.reaperSide || 1;
    sc.time = 0;
    sc.dur = 0.85;
    sc.rot = 0;
    sc.dmg = state.stats.damage * 1.10 * getWeaponStackDmgMul(wReap.stacks) * mods.staticDmgMul;
    sc.critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    sc.knockback = state.stats.knockback * 0.90;
    sc.returned = false;
    sc.hitIds.length = 0;

    AudioEngine.playSfx('reaperThrow', 3, { rand: fxRng() });
    return true;
  }

  function updateReaperWeapon(dt) {
    var wReap = state.weapons.w_reaper;
    var p = state.player;
    if (wReap && wReap.stacks > 0) {
      var mods = getWeaponAffixMods('w_reaper');
      p.reaperFireCd -= dt;
      if (p.reaperFireCd <= 0) {
        if (fireReaperScythe(false)) {
          p.reaperFireCd = 1.60 / mods.fireRateMul;
        } else {
          p.reaperFireCd = 0.10;
        }
      }
    }

    if (reaperPool.count <= 0) return;

    for (var i = reaperPool.count - 1; i >= 0; i--) {
      var sc = reaperPool.items[i];
      sc.time += dt;
      sc.rot += dt * 18.0;
      var u = sc.time / Math.max(0.1, sc.dur);
      if (u >= 1.0) {
        reaperPool.freeAt(i);
        continue;
      }

      if (u >= 0.5 && !sc.returned) {
        sc.returned = true;
        sc.hitIds.length = 0; // Allow slicing enemies again on return arc
      }

      // Boomerang arc out-and-back relative to player
      var fwd = Math.sin(u * Math.PI);
      var lat = Math.sin(u * Math.PI * 2) * 30 * sc.side;
      sc.x = p.x + sc.dirX * sc.reach * fwd + sc.perpX * lat;
      sc.y = p.y + sc.dirY * sc.reach * fwd + sc.perpY * lat;

      var scx = clamp(Math.floor(sc.x / GRID_CELL), 0, GRID_COLS - 1);
      var scy = clamp(Math.floor(sc.y / GRID_CELL), 0, GRID_ROWS - 1);
      for (var gy = Math.max(0, scy - 1); gy <= Math.min(GRID_ROWS - 1, scy + 1); gy++) {
        for (var gx = Math.max(0, scx - 1); gx <= Math.min(GRID_COLS - 1, scx + 1); gx++) {
          var cell = gy * GRID_COLS + gx;
          var cnt = gridCounts[cell];
          var base = cell * GRID_CAP;
          for (var k = 0; k < cnt; k++) {
            var eIdx = gridBuckets[base + k];
            if (eIdx >= enemyPool.count) continue;
            var e = enemyPool.items[eIdx];
            if (sc.hitIds.indexOf(e.id) >= 0) continue;

            var dx = e.x - sc.x;
            var dy = e.y - sc.y;
            var hitR = 28 + e.radius;
            if (dx * dx + dy * dy <= hitR * hitR) {
              sc.hitIds.push(e.id);
              var eId = e.id;
              var ex = e.x;
              var ey = e.y;
              var dist = Math.hypot(dx, dy) || 1;
              var nx = dx / dist;
              var ny = dy / dist;
              var isNormal = !e.isElite && e.type !== 'boss';
              var wasBelow15 = isNormal && e.hp < e.maxHp * 0.15;

              if (wasBelow15) {
                var execAmt = Math.max(sc.dmg, e.hp + e.shieldHp + 1);
                damageEnemy(eIdx, execAmt, true, nx * sc.knockback, ny * sc.knockback, { weaponId: 'w_reaper' });
                state.weaponFx.reaperExecutes++;
                spawnRingFx(ex, ey, 34, '#78E870', 0.24, 4, 'ring');
                spawnParticles(ex, ey, 5, '#78E870', 55, 160, 2.5, 4.5, { decorative: true });
                AudioEngine.playSfx('reaperExecute', 2);
              } else {
                var isCrit = sc.critChance > 0 && simRng() < sc.critChance;
                var hitDmg = isCrit ? sc.dmg * state.stats.critMul : sc.dmg;
                var killed = damageEnemy(eIdx, hitDmg, isCrit, nx * sc.knockback, ny * sc.knockback, { weaponId: 'w_reaper' });
                if (!killed && isNormal && eIdx < enemyPool.count && enemyPool.items[eIdx].id === eId) {
                  var eAfter = enemyPool.items[eIdx];
                  if (eAfter.hp > 0 && eAfter.hp < eAfter.maxHp * 0.15) {
                    var finAmt = eAfter.hp + eAfter.shieldHp + 1;
                    damageEnemy(eIdx, finAmt, true, nx * sc.knockback, ny * sc.knockback, { weaponId: 'w_reaper' });
                    state.weaponFx.reaperExecutes++;
                    spawnRingFx(ex, ey, 34, '#78E870', 0.24, 4, 'ring');
                    spawnParticles(ex, ey, 5, '#78E870', 55, 160, 2.5, 4.5, { decorative: true });
                    AudioEngine.playSfx('reaperExecute', 2);
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  function findFarthestEnemyFromPlayer(maxRange) {
    var p = state.player;
    var maxR2 = maxRange * maxRange;
    var best = null;
    var bestD2 = -1;
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      var dx = e.x - p.x;
      var dy = e.y - p.y;
      var d2 = dx * dx + dy * dy;
      if (d2 <= maxR2) {
        if (d2 > bestD2 || (d2 === bestD2 && best && e.id < best.id)) {
          bestD2 = d2;
          best = e;
        }
      }
    }
    return best ? { enemy: best, dist: Math.sqrt(bestD2) } : null;
  }

  function fireSidekickBolt(isShowcase) {
    var wSk = state.weapons.w_sidekick;
    if (!wSk || wSk.stacks <= 0) return false;
    var p = state.player;
    var mods = getWeaponAffixMods('w_sidekick');
    var range = 520 * mods.rangeMul;
    var res = findFarthestEnemyFromPlayer(range);
    var baseAng;
    if (res && res.enemy) {
      baseAng = Math.atan2(res.enemy.y - p.sidekickY, res.enemy.x - p.sidekickX);
      state.weaponFx.sidekickTargetDist = Number(res.dist.toFixed(1));
    } else if (isShowcase) {
      baseAng = Math.atan2(p.faceY, p.faceX);
    } else {
      return false;
    }
    p.sidekickAimAngle = baseAng;

    var count = 1 + mods.extraProj;
    var spread = count > 1 ? 0.12 : 0;
    var dmg = state.stats.damage * 0.65 * getWeaponStackDmgMul(wSk.stacks) * mods.staticDmgMul;
    var spd = state.stats.projSpeed * 1.15;
    var critCh = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);

    for (var i = 0; i < count; i++) {
      var frac = count > 1 ? (i / (count - 1) - 0.5) : 0;
      var ang = baseAng + frac * spread;
      spawnPlayerBullet(
        p.sidekickX, p.sidekickY,
        Math.cos(ang) * spd, Math.sin(ang) * spd,
        dmg, 4.8, mods.extraPierce, state.stats.knockback * 0.55,
        false,
        { weaponId: 'w_sidekick', kind: 'sidekick', color: '#B98CFF', critChance: critCh, life: 1.6 }
      );
    }
    AudioEngine.playSfx('sidekickShoot', 3, { rand: fxRng() });
    return true;
  }

  function updateSidekickWeapon(dt) {
    var wSk = state.weapons.w_sidekick;
    var p = state.player;
    if (!wSk || wSk.stacks <= 0) {
      state.weaponFx.sidekickTargetDist = 0;
      return;
    }
    if (!p.sidekickInit) {
      p.sidekickInit = true;
      p.sidekickX = p.x + 32;
      p.sidekickY = p.y - 20;
    }
    p.sidekickAngle += dt * 1.65;
    var goalX = clamp(p.x + Math.cos(p.sidekickAngle) * 34, 18, W - 18);
    var goalY = clamp(p.y + Math.sin(p.sidekickAngle) * 28 - 10, 78, H - 18);
    var follow = Math.min(1, dt * 10);
    p.sidekickX += (goalX - p.sidekickX) * follow;
    p.sidekickY += (goalY - p.sidekickY) * follow;

    var mods = getWeaponAffixMods('w_sidekick');
    var range = 520 * mods.rangeMul;
    var res = findFarthestEnemyFromPlayer(range);
    if (res && res.enemy) {
      state.weaponFx.sidekickTargetDist = Number(res.dist.toFixed(1));
      p.sidekickAimAngle = Math.atan2(res.enemy.y - p.sidekickY, res.enemy.x - p.sidekickX);
      p.sidekickFireCd -= dt;
      if (p.sidekickFireCd <= 0) {
        if (fireSidekickBolt(false)) {
          p.sidekickFireCd = 0.70 / mods.fireRateMul;
        }
      }
    } else {
      state.weaponFx.sidekickTargetDist = 0;
      if (p.sidekickFireCd > 0) p.sidekickFireCd = Math.max(0, p.sidekickFireCd - dt);
    }
  }

  function updateStageCWeapons(dt) {
    updateReaperWeapon(dt);
    updateSidekickWeapon(dt);
    updateMinesWeapon(dt);
    updateSpringsWeapon(dt);
    updateMinions(dt);
  }

  function emitRadialKnockback(cx, cy, radius, kbForce, dmg, opts) {
    opts = opts || {};
    var hitCount = 0;
    for (var i = enemyPool.count - 1; i >= 0; i--) {
      var e = enemyPool.items[i];
      var dx = e.x - cx;
      var dy = e.y - cy;
      var d2 = dx * dx + dy * dy;
      if (d2 <= (radius + e.radius) * (radius + e.radius)) {
        hitCount++;
        var dist = Math.sqrt(d2);
        var nx = dist > 0.001 ? dx / dist : 1;
        var ny = dist > 0.001 ? dy / dist : 0;
        var eId = e.id;
        e.vx += nx * kbForce * e.kbRes;
        e.vy += ny * kbForce * e.kbRes;
        var died = false;
        if (dmg > 0) {
          died = damageEnemy(i, dmg, false, nx * kbForce * 0.5, ny * kbForce * 0.5);
        }
        if (!died && i < enemyPool.count && enemyPool.items[i].id === eId) {
          if (opts.unbalanceDur > 0) {
            applyEnemyStatus(enemyPool.items[i], 'unbalance', opts.unbalanceDur);
          }
          if (opts.markDur > 0) {
            applyEnemyStatus(enemyPool.items[i], 'mark', opts.markDur);
            if (opts.countTempoMark) {
              state.resonanceFx.tempoMarks++;
            }
          }
        }
      }
    }
    return hitCount;
  }

  function emitGiantStomp(isDemo) {
    var steps = getSizeSteps();
    if (steps <= 0) return;
    var p = state.player;
    var vitalStacks = state.resonances.res_mountain ? (computeFamilyStacks().vital || 0) : 0;
    var stompR = (p.radius + 72 + steps * 8) * (state.awakenings.giant ? 1.30 : 1.0) + vitalStacks * 6;
    var stompDmg = Math.max(14, state.stats.contactDmg * 0.90);
    spawnRingFx(p.x, p.y, stompR, '#8BD450', 0.34, 5, 'ring');
    if (state.resonances.res_mountain) {
      spawnRingFx(p.x, p.y, stompR * 0.85, '#FF7AB0', 0.30, 3, 'ring');
    }
    addTrauma(isDemo ? 0.24 : 0.16);
    AudioEngine.playSfx('giantStomp', 2);
    var stompHits = emitRadialKnockback(p.x, p.y, stompR, state.stats.knockback * 1.85, stompDmg, state.awakenings.giant ? { unbalanceDur: 0.6 } : null);
    // Resonance res_mountain (不动如山): +0.4 HP per enemy hit by stomp ripple (token bucket 4 HP/s, cap 4, rolling 1s <= 4)
    if (state.resonances.res_mountain && stompHits > 0) {
      var rfx = state.resonanceFx;
      if (!rfx.stompHealLog) rfx.stompHealLog = [];
      var usedInRollingSec = 0;
      for (var hi = 0; hi < rfx.stompHealLog.length; hi++) {
        usedInRollingSec += rfx.stompHealLog[hi].amt;
      }
      var windowRem = Math.max(0, 4.0 - usedInRollingSec);
      var capRem = Math.min(Math.max(0, rfx.stompHealBudget), windowRem);
      var reqHeal = Math.min(capRem, stompHits * 0.4);
      if (reqHeal > 0) {
        var didHeal = healPlayer(reqHeal);
        if (didHeal > 0) {
          rfx.stompHealBudget = Math.max(0, rfx.stompHealBudget - didHeal);
          rfx.stompHealLog.push({ age: 0, amt: didHeal });
          rfx.stompHealed = Number((rfx.stompHealed + didHeal).toFixed(2));
        }
      }
    }
  }

  function executeHalfmoonPass(baseAng, range, halfArc, dmg, isCrit, dirX, dirY, kbForce, isReturn) {
    var p = state.player;
    spawnRingFx(
      p.x, p.y, range,
      isReturn ? '#FFD23C' : '#A8F564',
      0.24,
      isReturn ? 17 : 15,
      isReturn ? 'slash_return' : 'slash',
      baseAng,
      halfArc * 2
    );
    AudioEngine.playSfx('slash', 2, isReturn ? { rate: 1.24 } : undefined);

    for (var i = enemyPool.count - 1; i >= 0; i--) {
      var e = enemyPool.items[i];
      var dx = e.x - p.x;
      var dy = e.y - p.y;
      var dist = Math.hypot(dx, dy);
      if (dist <= range + e.radius) {
        var ang = Math.atan2(dy, dx);
        var diff = Math.abs(Math.atan2(Math.sin(ang - baseAng), Math.cos(ang - baseAng)));
        if (diff <= halfArc + 0.18) {
          var nx = dist > 0.1 ? dx / dist : dirX;
          var ny = dist > 0.1 ? dy / dist : dirY;
          if (isReturn) state.weaponFx.halfmoonReturnHits++;
          damageEnemy(i, dmg, isCrit, nx * kbForce, ny * kbForce, { weaponId: 'w_halfmoon' });
        }
      }
    }
  }

  function getHalfmoonRange(stacks) {
    return 62 + state.player.radius * 0.55 + Math.max(0, (stacks || 1) - 1) * 12;
  }

  function performArcSlash(isDemo) {
    var stacks = (state.weapons.w_halfmoon && state.weapons.w_halfmoon.stacks) || state.stats.slash || 0;
    if (stacks <= 0) return;
    var p = state.player;
    var mods = getWeaponAffixMods('w_halfmoon');
    var range = getHalfmoonRange(stacks);
    var dirX = p.faceX;
    var dirY = p.faceY;
    var nearest = findNearestEnemy(p.x, p.y, range + 32);
    if (nearest) {
      var nd = Math.hypot(nearest.x - p.x, nearest.y - p.y) || 1;
      dirX = (nearest.x - p.x) / nd;
      dirY = (nearest.y - p.y) / nd;
    }
    var baseAng = Math.atan2(dirY, dirX);
    var halfArc = (Math.PI * 140 / 180) * 0.5;
    var outBaseDmg = state.stats.damage * 1.10 * getWeaponStackDmgMul(stacks) * mods.staticDmgMul;
    var critChance = clamp(state.stats.critChance + mods.extraCrit, 0, 0.95);
    var outCrit = simRng() < critChance;
    var outDmg = outCrit ? outBaseDmg * state.stats.critMul : outBaseDmg;
    var kbForce = state.stats.knockback * 0.95;

    if (isDemo) addTrauma(0.14);
    executeHalfmoonPass(baseAng, range, halfArc, outDmg, outCrit, dirX, dirY, kbForce, false);

    // Schedule Halfmoon Return Pass (回斩: x1.6 dmg, distinct golden return color, deterministic sim timer)
    state.pendingSlashes.push({
      timer: 0.18,
      baseAng: baseAng,
      range: range + 4,
      halfArc: halfArc,
      baseDmg: outBaseDmg * 1.60,
      critChance: critChance,
      dirX: dirX,
      dirY: dirY,
      kbForce: state.stats.knockback * 1.35
    });
  }

  function updatePendingSlashes(dt) {
    for (var i = state.pendingSlashes.length - 1; i >= 0; i--) {
      var ps = state.pendingSlashes[i];
      ps.timer -= dt;
      if (ps.timer <= 0) {
        state.pendingSlashes.splice(i, 1);
        var retCrit = simRng() < ps.critChance;
        var retDmg = retCrit ? ps.baseDmg * state.stats.critMul : ps.baseDmg;
        executeHalfmoonPass(ps.baseAng, ps.range, ps.halfArc, retDmg, retCrit, ps.dirX, ps.dirY, ps.kbForce, true);
      }
    }
  }

  function spawnGem(x, y, value, kind) {
    var g = gemPool.alloc();
    if (!g) return;
    g.x = clamp(x, 12, W - 12);
    g.y = clamp(y, 76, H - 12);
    g.vx = (simRng() - 0.5) * 45;
    g.vy = (simRng() - 0.5) * 45;
    g.value = value || 1;
    g.kind = kind || 'xp';
    g.magnetized = false;
    g.magSpeed = 0;
    g.phase = fxRng() * Math.PI * 2;
    // ROUND 5.6c T-01: mark the first 3 xp gems of the account's first
    // natural run for enlarged presentation. Render-layer only: the mark is
    // a side reference, never part of the sim state or its snapshots.
    // Cap counts gems marked over the whole run (not live refs — picked-up
    // marks must not free slots for a 4th/5th mark), and marking continues
    // until the first pickup lands the lesson (gemGot), independent of when
    // the toast happened to display (review fix).
    if (g.kind === 'xp' && state.teachFx && state.teachFx.gemMarksMade < 3 &&
        state.forcedRunIndex === null && profile.teach && !profile.teach.gemGot &&
        (profile.completedRuns || 0) === 0 && state.runIndex === 1) {
      state.teachFx.gemMarksMade++;
      state.teachFx.gemMarks.push({ g: g, t0: state.time, first: state.teachFx.gemMarksMade === 1 });
      if (!state.teachFx.gemToastQueued) {
        state.teachFx.gemToastQueued = true;
        queueTeachToast('gem', '晶片！走过去吃掉，集满就升级', 3);
      }
    }
  }

  function triggerBomberExplosion(bx, by, radius, damage) {
    spawnRingFx(bx, by, radius, '#FF5436', 0.36, 7, 'ring');
    spawnParticles(bx, by, getParticleBudget().killCount, '#FF7A36', 80, 260, 4, 8, { isKill: true });
    addTrauma(0.55);
    AudioEngine.playSfx('explosion', 2);

    // Damages player if inside
    var p = state.player;
    if (Math.hypot(p.x - bx, p.y - by) <= radius + p.radius) {
      hurtPlayer(damage);
    }

    // Also damages nearby living deployables (wall/bombtower/tree/buildings)
    for (var di = 0; di < deployPool.count; di++) {
      var dep = deployPool.items[di];
      if (dep.hp <= 0 || dep.kind === 'turret') continue;
      if (Math.hypot(dep.x - bx, dep.y - by) <= radius + (dep.radius || 16)) {
        var bLost = Math.min(dep.hp, damage);
        dep.hp = Math.max(0, dep.hp - damage);
        dep.hitFlash = 0.14;
        if (dep.kind === 'wall') {
          state.weaponFx.wallHpLost += bLost;
          updateWallHpField();
        } else if (dep.kind === 'tree') {
          updateMoneytreeHpField();
        }
      }
    }

    // Friendly fire: ALSO damages nearby enemies (§3: 敌我通炸)!
    for (var i = enemyPool.count - 1; i >= 0; i--) {
      var e = enemyPool.items[i];
      var dx = e.x - bx;
      var dy = e.y - by;
      var dist = Math.hypot(dx, dy);
      if (dist <= radius + e.radius) {
        var nx = dist > 0.1 ? dx / dist : 1;
        var ny = dist > 0.1 ? dy / dist : 0;
        damageEnemy(i, damage * 1.4, false, nx * 160, ny * 160);
      }
    }
  }

  function removeDefeatedEnemy(idx, codexId) {
    var e = enemyPool.items[idx];
    enemyPool.freeAt(idx);
    state.kills++;
    recordMonsterKill(codexId);
    onResonanceEnemyKilled();
    state.hudDirty = true;

    // Kill particles use the current enemy-count budget.
    var killBudget = getParticleBudget();
    spawnParticles(e.x, e.y, killBudget.killCount, e.color, 70, e.type === 'boss' ? 240 : 185, 3, e.type === 'boss' ? 6.5 : 5.5, { isKill: true });
    AudioEngine.playSfx('kill', 2);
    return killBudget;
  }

  function defeatBoss(idx) {
    var e = enemyPool.items[idx];
    var ex = e.x, ey = e.y;
    var defeatedBoss = BOSS_BY_ID[e.bossId];
    if (e.snail) e.snail.pulse = null;
    if (e.owl) cancelOwlGroup(e);
    if (e.lizard) cancelLizardGaze(e, 'defeat');
    if (e.antelope) cancelAntelopeStamp(e, 'defeat');
    removeDefeatedEnemy(idx, defeatedBoss.codexId);
    addTrauma(0.85);
    state.juice.hitstop = Math.max(state.juice.hitstop, 0.14);
    spawnRingFx(ex, ey, 165, defeatedBoss.color, 0.48, 7, 'ring');
    spawnRingFx(ex, ey, 108, defeatedBoss.id === 'colossus' ? '#FFD23C' : defeatedBoss.stroke, 0.36, 5, 'ring');
    triggerEdgePulse(defeatedBoss.color, 0.60, 440);
    AudioEngine.playSfx('explosion', 2);
    // 20 XP crystal shower + immediate victory (§3)
    for (var bg = 0; bg < 20; bg++) {
      spawnGem(ex + (simRng() - 0.5) * 90, ey + (simRng() - 0.5) * 90, 1, 'xp');
    }
    state.bossKilled = true; // ROUND 5.7: daily score boss bonus
    enterEndPhase('won');
    return true;
  }

  function damageEnemy(idx, amount, isCrit, kbX, kbY, meta) {
    if (idx < 0 || idx >= enemyPool.count) return false;
    var e = enemyPool.items[idx];
    var weaponId = (meta && meta.weaponId) ? meta.weaponId : null;
    var isDerivedHit = !!(meta && (meta.isOverflow || meta.isEcho || meta.isChainExec || meta.isChainBlast));
    var chainDepth = (meta && typeof meta.chainDepth === 'number') ? meta.chainDepth : 0;
    var wasUnbalanced = e.unbalanceTimer > 0;

    // ROUND 5.5: burrower underground phase is fully untargetable (no damage,
    // no flash, no status) — every damage path funnels through here.
    if (e.burrowed) return false;

    // ROUND 5.5: shieldbearer frontal block. The bearer always faces the player;
    // a hit whose travel direction runs against that facing (dot < -0.45) lands
    // on the shield: chip damage only, no knockback, no control echo. Hits with
    // no travel vector (DoT ticks) are judged by the player->enemy direction.
    var shieldBlocked = false;
    if (e.type === 'shieldbearer' || (e.isElite && e.baseType === 'shieldbearer')) {
      var tvx, tvy;
      if ((kbX || kbY) && Math.hypot(kbX || 0, kbY || 0) > 0.1) {
        var kbN = Math.hypot(kbX || 0, kbY || 0);
        tvx = (kbX || 0) / kbN;
        tvy = (kbY || 0) / kbN;
      } else {
        var pdx0 = e.x - state.player.x;
        var pdy0 = e.y - state.player.y;
        var pd0 = Math.hypot(pdx0, pdy0) || 1;
        tvx = pdx0 / pd0;
        tvy = pdy0 / pd0;
      }
      shieldBlocked = (tvx * e.faceX + tvy * e.faceY) < -0.45;
    }

    // Unified status, affix synergy & awakening damage resolution (ROUND4 §1.2, §1.4 & §4.1)
    var finalAmt = amount;
    if (e.markTimer > 0) {
      finalAmt *= 1.10; // Marked enemies take +10% damage
    }
    if (weaponId && WEAPON_BY_ID[weaponId]) {
      finalAmt *= evalSynergyAffixMultiplier(weaponId, e);
    }
    // firerate 暴走: +25% damage for ALL weapons while in Frenzy
    if (state.awakenings.firerate && state.awakeningFx.frenzyActive && weaponId && !isDerivedHit) {
      finalAmt *= 1.25;
    }
    // build 联防: +10% building damage per build-family stack and per owned building weapon
    if (state.awakenings.build && weaponId && WEAPON_BY_ID[weaponId] && WEAPON_BY_ID[weaponId].family === 'build' && !isDerivedHit) {
      finalAmt *= getBuildAwakeningDmgMul();
    }

    var targetId = e.id;
    var hitX = e.x;
    var hitY = e.y;
    e.flashTimer = ENEMY_HIT_FLASH_SEC; // Strictly <= 2 rendered frames at 60fps (§2.6 / FINISH2-ORDER #7)

    var kbMag = (kbX || kbY) ? Math.hypot(kbX || 0, kbY || 0) : 0;
    if (shieldBlocked) kbMag = 0; // shield eats the shove: no knockback, no echo
    if (!shieldBlocked && (kbX || kbY)) {
      e.vx += (kbX || 0) * e.kbRes;
      e.vy += (kbY || 0) * e.kbRes;
    }

    // control 回响: knockback hits have 25% chance (simRng) to emit an echo shockwave (r=70, 30% dmg + knockback)
    var triggerEcho = !!(
      state.awakenings.control &&
      kbMag > 1 &&
      !isDerivedHit &&
      !(meta && meta.isStatusTick) &&
      simRng() < 0.25
    );

    if (shieldBlocked) {
      finalAmt = Math.min(finalAmt, 1);
      e.shieldBlocks++;
      spawnParticles(e.x + e.faceX * e.radius, e.y + e.faceY * e.radius, 3, '#DCEBF7', 40, 110, 2, 3, { decorative: true });
      AudioEngine.playSfx('wallHit', 3, { rand: fxRng() });
    }

    finalAmt *= furnaceDamageMul(e);
    var rem = finalAmt;
    if (e.shieldHp > 0) {
      var absorbed = Math.min(e.shieldHp, rem);
      e.shieldHp -= absorbed;
      rem -= absorbed;
    }
    e.hp -= rem;
    var overkill = e.hp < 0 ? (-e.hp) : 0;

    if (weaponId) {
      state.weaponFx.dmgByWeapon[weaponId] = Number(((state.weaponFx.dmgByWeapon[weaponId] || 0) + finalAmt).toFixed(2));
      if (meta && meta.isStatusTick && weaponId === 'w_bbq') {
        state.weaponFx.bbqBurnDmg = Number(((state.weaponFx.bbqBurnDmg || 0) + finalAmt).toFixed(2));
      }
    }

    spawnDmgNum(e.x, e.y - e.radius * 0.5, finalAmt, isCrit, e.id);

    if (e.type === 'charger' || e.type === 'elite' || e.type === 'boss') {
      if (finalAmt >= 14 || isCrit) addTrauma(0.11);
    }

    if (e.hp > 0) {
      if ((e.snail || e.owl) && e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) enterBossPhase2(e);
      if (e.lizard && e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) {
        if (e.unbalanceTimer <= 0) enterBossPhase2(e);
        else cancelLizardGaze(e, 'phase2');
      }
      if (e.antelope && e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) {
        if (e.unbalanceTimer <= 0) enterBossPhase2(e);
        else cancelAntelopeStamp(e, 'phase2');
      }
      AudioEngine.playSfx('hit', 3, { rand: fxRng() });
      if (state.resonances.res_execution && isCrit && wasUnbalanced && !isDerivedHit && !(meta && meta.isStatusTick)) {
        emitChainExecutionSplash(hitX, hitY, finalAmt * 0.50, targetId, weaponId);
      }
      if (triggerEcho) {
        emitControlEchoWave(hitX, hitY, finalAmt * 0.30, targetId);
      }
      return false;
    }

    if (e.type === 'boss') return defeatBoss(idx);
    var ex = e.x, ey = e.y, etype = e.type, exp = e.xp, wasMini = e.isMini, emaxHp = e.maxHp;
    var killBudget = removeDefeatedEnemy(idx, etype);

    // Tank-grade death shake + Boss/Elite non-particle ring/pulse ceremony (§7.1, §2.6)
    if (etype === 'charger') addTrauma(0.32);
    else if (etype === 'elite') {
      addTrauma(0.48);
      state.juice.hitstop = Math.max(state.juice.hitstop, 0.08);
      spawnRingFx(ex, ey, 92, '#FFD23C', 0.36, 5, 'ring');
      triggerEdgePulse('#FFD23C', 0.45, 360);
    }

    // Drops
    if (etype === 'elite') {
      spawnGem(ex, ey, 5, 'chest'); // 100% chest drop (§3)
    } else {
      for (var g = 0; g < exp; g++) {
        spawnGem(ex + (simRng() - 0.5) * 14, ey + (simRng() - 0.5) * 14, 1, 'xp');
      }
      // ROUND 5.12a: the prize beast pays the elite-tier chest ON TOP of its
      // xp gems — the chase has a price or nobody runs it.
      if (etype === 'runner') {
        state.monsterFx.runnerKilled++;
        spawnGem(ex, ey, 5, 'chest');
        spawnRingFx(ex, ey, 44, '#FFC93C', 0.30, 4, 'ring');
      }
    }

    // Splitter spawns 2 mini-slimes (respects 150 cap, 1 generation only, §3)
    if (etype === 'splitter' && !wasMini) {
      for (var m = 0; m < 2; m++) {
        var ang = simRng() * Math.PI * 2;
        spawnEnemyImmediate('splitter', clamp(ex + Math.cos(ang) * 14, 10, W - 10), clamp(ey + Math.sin(ang) * 14, 72, H - 10), { isMini: true });
      }
    }

    // attack 溢流: on kill, 60% of overkill damage transfers to nearest other enemy within 120px (ROUND4 §4.1)
    if (state.awakenings.attack && overkill > 0.01 && !isDerivedHit) {
      var ovNearIdx = -1;
      var ovBestD2 = 120 * 120;
      var ovBestId = 1e12;
      for (var oi2 = 0; oi2 < enemyPool.count; oi2++) {
        var oe2 = enemyPool.items[oi2];
        var odx2 = oe2.x - ex;
        var ody2 = oe2.y - ey;
        var od2 = odx2 * odx2 + ody2 * ody2;
        if (od2 <= ovBestD2 && (od2 < ovBestD2 - 0.001 || oe2.id < ovBestId)) {
          ovBestD2 = od2;
          ovBestId = oe2.id;
          ovNearIdx = oi2;
        }
      }
      if (ovNearIdx >= 0) {
        var ovTarget = enemyPool.items[ovNearIdx];
        var ovTransfer = overkill * 0.60;
        state.awakeningFx.overflowCount++;
        spawnRingFx(ovTarget.x, ovTarget.y, 26, '#FF5A3C', 0.22, 3, 'ring');
        spawnParticles(ovTarget.x, ovTarget.y, 3, '#FF5A3C', 40, 100, 2, 4, { decorative: true });
        damageEnemy(ovNearIdx, ovTransfer, false, 0, 0, { isOverflow: true, skipEmber: true });
      }
    }

    // Resonance res_execution (连锁处刑) on killing crit vs unbalanced enemy
    if (state.resonances.res_execution && isCrit && wasUnbalanced && !isDerivedHit && !(meta && meta.isStatusTick)) {
      emitChainExecutionSplash(hitX, hitY, finalAmt * 0.50, targetId, weaponId);
    }

    // control 回响 on killing knockback hit
    if (triggerEcho) {
      emitControlEchoWave(hitX, hitY, finalAmt * 0.30, targetId);
    }

    // Affix af_ember (余烬): 10% chance on weapon kill -> small explosion (r=40, 50% weapon dmg)
    if (weaponId && WEAPON_BY_ID[weaponId] && !(meta && meta.skipEmber)) {
      var wOw = state.weapons[weaponId];
      if (wOw && wOw.affix === 'af_ember' && simRng() < 0.10) {
        var emR = 40;
        var emDmg = Math.max(1, finalAmt * 0.50);
        spawnRingFx(ex, ey, emR, '#FF8C24', 0.22, 3, 'ring');
        spawnParticles(ex, ey, Math.min(4, killBudget.killCount), '#FF8C24', 50, 140, 2, 4, { decorative: true });
        for (var ei2 = enemyPool.count - 1; ei2 >= 0; ei2--) {
          var ee = enemyPool.items[ei2];
          var edx = ee.x - ex;
          var edy = ee.y - ey;
          var ed = Math.hypot(edx, edy);
          if (ed <= emR + ee.radius) {
            var enx = ed > 0.1 ? edx / ed : 1;
            var eny = ed > 0.1 ? edy / ed : 0;
            damageEnemy(ei2, emDmg, false, enx * 60, eny * 60, { weaponId: weaponId, skipEmber: true });
          }
        }
      }
    }

    // Rare rule rb_chain (连锁律令): 25% chance (simRng) on kill -> chain explosion (r=70, dmg=20% victim maxHp), chain kills re-trigger up to depth <=3 (ROUND5 §2.1)
    if ((state.buffs.rb_chain || 0) > 0 && chainDepth < 3 && simRng() < 0.25) {
      var nextDepth = chainDepth + 1;
      var chainR = 70;
      var chainDmg = Math.max(1, emaxHp * 0.20);
      state.rareFx.chainBlasts++;
      if (nextDepth > state.rareFx.chainMaxDepth) {
        state.rareFx.chainMaxDepth = nextDepth;
      }
      spawnRingFx(ex, ey, chainR, RARE_COLOR, 0.28, 4.5, 'ring');
      spawnRingFx(ex, ey, chainR * 0.62, '#FF8C24', 0.22, 2.5, 'ring');
      spawnParticles(ex, ey, Math.min(4, killBudget.killCount), RARE_COLOR, 60, 160, 2.5, 4.5, { decorative: true });
      AudioEngine.playSfx('explosion', 2);
      var chainTargets = [];
      for (var cti = 0; cti < enemyPool.count; cti++) {
        var cte = enemyPool.items[cti];
        var ctdx = cte.x - ex;
        var ctdy = cte.y - ey;
        var ctd = Math.hypot(ctdx, ctdy);
        if (ctd <= chainR + cte.radius) {
          chainTargets.push({
            id: cte.id,
            nx: ctd > 0.1 ? ctdx / ctd : 1,
            ny: ctd > 0.1 ? ctdy / ctd : 0
          });
        }
      }
      for (var cti2 = 0; cti2 < chainTargets.length; cti2++) {
        var cTid = chainTargets[cti2].id;
        var cFoundIdx = -1;
        for (var cfi = 0; cfi < enemyPool.count; cfi++) {
          if (enemyPool.items[cfi].id === cTid) {
            cFoundIdx = cfi;
            break;
          }
        }
        if (cFoundIdx >= 0) {
          damageEnemy(cFoundIdx, chainDmg, false, chainTargets[cti2].nx * 85, chainTargets[cti2].ny * 85, {
            isChainBlast: true,
            chainDepth: nextDepth,
            skipEmber: true
          });
        }
      }
    }

    // Blast Core splash on kill (§6)
    if (state.stats.splash > 0) {
      var spR = 48 + (state.stats.splash - 1) * 12;
      var spMul = 0.50 + (state.stats.splash - 1) * 0.25;
      var spDmg = state.stats.damage * spMul;
      spawnRingFx(ex, ey, spR, '#FF5A3C', 0.24, 4, 'ring');
      for (var si = enemyPool.count - 1; si >= 0; si--) {
        var se = enemyPool.items[si];
        var sdx = se.x - ex;
        var sdy = se.y - ey;
        var sd = Math.hypot(sdx, sdy);
        if (sd <= spR + se.radius) {
          if (se.burrowed) continue; // ROUND 5.5 re-review: splash bypassed damageEnemy's burrowed guard
          var snx = sd > 0.1 ? sdx / sd : 1;
          var sny = sd > 0.1 ? sdy / sd : 0;
          var splashDamage = spDmg * furnaceDamageMul(se);
          se.hp -= splashDamage;
          se.flashTimer = ENEMY_HIT_FLASH_SEC;
          se.vx += snx * state.stats.knockback * 0.9 * se.kbRes;
          se.vy += sny * state.stats.knockback * 0.9 * se.kbRes;
          spawnDmgNum(se.x, se.y - se.radius * 0.5, splashDamage, false, se.id);
          if (se.snail || se.owl || se.lizard || se.antelope) {
            if (se.hp <= 0) return defeatBoss(si);
            if (se.bossPhase === 1 && se.hp <= se.maxHp * 0.70) {
              if ((!se.lizard && !se.antelope) || se.unbalanceTimer <= 0) enterBossPhase2(se);
              else if (se.lizard) cancelLizardGaze(se, 'phase2');
              else if (se.antelope) cancelAntelopeStamp(se, 'phase2');
            }
          }
          if (se.hp <= 0) {
            // Avoid deep recursive stack: drop gem & free cleanly
            var sx2 = se.x, sy2 = se.y, sc2 = se.color, sxp = se.xp, st2 = se.type;
            if (st2 !== 'boss') {
              enemyPool.freeAt(si);
              state.kills++;
              recordMonsterKill(st2);
              onResonanceEnemyKilled();
              spawnParticles(sx2, sy2, killBudget.killCount, sc2, 60, 160, 2.5, 5, { isKill: true });
              if (st2 === 'elite') spawnGem(sx2, sy2, 5, 'chest');
              else spawnGem(sx2, sy2, sxp, 'xp');
            }
          }
        }
      }
    }

    return true;
  }

  // ROUND 5.6b: when a hit is negated by the dash i-frames, say so — the
  // invulnerability used to be invisible, which is exactly what the user
  // reported ("冲撞无敌帧不明显"). Rate-limited to one floater per 0.5 sim-s.
  // Presentation only (fxRng-fed dmg-num pool); the damage path is unchanged.
  function spawnDodgeFloater() {
    var d = state.dash;
    if (state.time - d.lastDodgeFloatT < DODGE_FLOAT_MIN_INTERVAL_SEC) return;
    d.lastDodgeFloatT = state.time;
    d.dodgeFloatCount++;
    var p = state.player;
    spawnDmgNum(p.x, p.y - p.radius - 16, '闪避！', false, -1, 'pickup');
  }

  function hurtPlayer(amount) {
    if (state.phase !== 'playing') return;
    // ROUND 5.7/5.8 rule 'greed': all enemy-sourced damage +20% (daily rule or run mutator)
    var dailyModsP = getActiveRuleMods();
    if (dailyModsP && dailyModsP.enemyDmgMul) amount *= dailyModsP.enemyDmgMul;
    if (state.player.invuln > 0) {
      // ROUND 5.6b: hits swallowed by the active dash get visible feedback
      if (state.dash.dashing) spawnDodgeFloater();
      return;
    }
    var hadShield = state.player.shield > 0;
    var wasBloodfury = isBloodfuryActive();
    var remDmg = amount;
    if (state.player.shield > 0) {
      var absorbed = Math.min(state.player.shield, remDmg);
      state.player.shield = Math.max(0, state.player.shield - absorbed);
      remDmg -= absorbed;
      spawnRingFx(state.player.x, state.player.y, state.player.radius + 18, '#FF7AB0', 0.22, 3, 'ring');
    }
    var hpBefore = state.player.hp;
    if (remDmg > 0) {
      state.player.hp = Math.max(0, state.player.hp - remDmg);
    }
    var hpLost = hpBefore - state.player.hp;
    if ((state.player.shield > 0) !== hadShield || isBloodfuryActive() !== wasBloodfury) {
      recalcStats(0);
    }
    state.player.invuln = BASE_PLAYER.invulnDur;
    state.player.animFlash = 1.0;
    state.player.animFlashColor = remDmg > 0 ? '#FF3B3B' : '#FF7AB0';
    new window.TWEEN.Tween(state.player, tweenGroup)
      .to({ animFlash: 0 }, 240)
      .easing(window.TWEEN.Easing.Cubic.Out)
      .start(tweenClockMs);

    addTrauma(remDmg > 0 ? 0.32 : 0.14);
    AudioEngine.playSfx('playerHurt', 3, { rand: fxRng() });
    state.hudDirty = true;

    if (state.player.hp <= 0) {
      if ((state.buffs.rb_second || 0) > 0 && !state.rareFx.secondHeartUsed) {
        triggerSecondHeartRevive();
        return hpLost;
      }
      if (canOfferRevive()) {
        openRevivePrompt();
      } else {
        enterEndPhase('dead');
      }
    }
    return hpLost;
  }

  // Rare rule rb_second (第二心脏): revive once per run at 50% HP + 2s invuln, strictly independent of ad revive (ROUND5 §2.1)
  function triggerSecondHeartRevive() {
    // ROUND 5.6b (Codex re-check #5): second-heart revive is still a death —
    // end an active lesson like the other two revive/death paths do.
    if (state.teachDash.phase === 'prompt') resolveTeachDashLesson('ended');
    cancelFurnacePulses();
    cancelOwlGroup(findStepOwl());
    var lizSecond = findShadeLizard();
    if (lizSecond) {
      cancelLizardGaze(lizSecond, 'revive');
      lizSecond.lizard.nextGroup = Math.max(lizSecond.lizard.nextGroup, BOSS_BY_ID.shade_lizard.restartDelay);
    }
    var antSecond = findWindAntelope();
    if (antSecond) {
      cancelAntelopeStamp(antSecond, 'revive');
      antSecond.antelope.nextGroup = Math.max(antSecond.antelope.nextGroup, BOSS_BY_ID.wind_antelope.restartDelay);
    }
    state.rareFx.secondHeartUsed = true;
    var p = state.player;
    p.hp = Math.max(1, Math.ceil(p.maxHp * 0.50));
    p.invuln = 2.0;
    recalcStats(0);
    spawnRingFx(p.x, p.y, 145, RARE_COLOR, 0.48, 6, 'ring');
    spawnRingFx(p.x, p.y, 96, '#FF7AB0', 0.36, 4, 'ring');
    spawnParticles(p.x, p.y, 12, RARE_COLOR, 90, 210, 3, 6, { decorative: true });
    triggerEdgePulse(RARE_COLOR, 0.54, 460, '#FF7AB0');
    addTrauma(0.35);
    AudioEngine.playSfx('rare_second_proc', 1);
    showBanner('第二心脏 · 复苏', '原地复活 50% 生命 · 2 秒无敌', RARE_COLOR, 1.6, '#FF7AB0');
    renderHudBuffs(null);
    state.hudDirty = true;
    updateHudDom();
  }

  function openRevivePrompt() {
    cancelFurnacePulses();
    cancelOwlGroup(findStepOwl());
    var lizPrompt = findShadeLizard();
    if (lizPrompt) {
      cancelLizardGaze(lizPrompt, 'revive');
      lizPrompt.lizard.nextGroup = Math.max(lizPrompt.lizard.nextGroup, BOSS_BY_ID.shade_lizard.restartDelay);
    }
    var antPrompt = findWindAntelope();
    if (antPrompt) {
      cancelAntelopeStamp(antPrompt, 'revive');
      antPrompt.antelope.nextGroup = Math.max(antPrompt.antelope.nextGroup, BOSS_BY_ID.wind_antelope.restartDelay);
    }
    // ROUND 5.6b (Codex #5): the teaching moment ends with the player's
    // death — a revived run resumes without the lesson (no stale dash window
    // or slow-mo carried into the altered encounter).
    if (state.teachDash.phase === 'prompt') resolveTeachDashLesson('ended');
    state.phase = 'revive';
    state.dodge.active = false;
    clearAllInputAndStop(false);
    elDraftOverlay.classList.add('hidden');
    if (elReviveOverlay) elReviveOverlay.classList.remove('hidden');
    updateAdGuardUi();
    updateHudDom();
  }

  function executeRevive() {
    state.revivesUsed = 1;
    var p = state.player;
    p.hp = Math.max(1, Math.ceil(p.maxHp * 0.5));
    recalcStats(0);
    p.invuln = 3.0; // 3s invulnerability
    state.dodge.freeBonusTimer = AD_REVIVE_FREE_DODGE_SEC; // 3s free auto-dodge (does NOT consume bank!)

    // Clear normal enemies within radius 120 (keep boss & elite)
    for (var i = enemyPool.count - 1; i >= 0; i--) {
      var e = enemyPool.items[i];
      if (e.type === 'boss' || e.type === 'elite') continue;
      if (Math.hypot(e.x - p.x, e.y - p.y) <= 120 + e.radius) {
        spawnParticles(e.x, e.y, getParticleBudget().killCount, e.color, 60, 180, 3, 5, { isKill: true });
        enemyPool.freeAt(i);
      }
    }
    // Clear enemy bullets within radius 150 for fair wake-up
    for (var j = eBulletPool.count - 1; j >= 0; j--) {
      var b = eBulletPool.items[j];
      if (Math.hypot(b.x - p.x, b.y - p.y) <= 150) {
        eBulletPool.freeAt(j);
      }
    }

    if (elReviveOverlay) elReviveOverlay.classList.add('hidden');
    state.phase = 'playing';
    clearAllInputAndStop(false);
    state.input.swallowUntilMs = performance.now() + TAP_CTRL.swallowMs;
    spawnRingFx(p.x, p.y, 130, '#3CF0B0', 0.42, 6, 'ring');
    addTrauma(0.30);
    AudioEngine.playSfx('levelUp', 1);
    showBanner('紧急复活成功', '生命回复 50% · 3 秒无敌 + 3 秒免费避障', '#3CF0B0', 1.3);
    state.hudDirty = true;
    updateHudDom();
    updateAdGuardUi();
  }

  function declineRevive() {
    if (state.phase !== 'revive') return false;
    if (elReviveOverlay) elReviveOverlay.classList.add('hidden');
    enterEndPhase('dead');
    return true;
  }

  function grantXpInternal(amount) {
    if (state.phase !== 'playing' && state.phase !== 'draft') return;
    state.xp += amount;
    while (state.xp >= state.xpNext) {
      state.xp -= state.xpNext;
      state.level++;
      state.xpNext = xpForLevel(state.level);
      state.pendingDrafts++;
      state.fx.levelUps++;
      state.juice.hitstop = Math.max(state.juice.hitstop, 0.12); // ~120ms level-up freeze feel (§7.1)
      // Zero full-screen flash (§2.6): use restrained border pulse gated <= 3 Hz
      triggerEdgePulse('#3CF0B0', 0.55, 360);
      spawnRingFx(state.player.x, state.player.y, 140, '#3CF0B0', 0.36, 5, 'ring');
      AudioEngine.playSfx('levelUp', 1);
    }
    state.hudDirty = true;
    if (state.phase === 'playing' && state.pendingDrafts > 0) {
      openDraftScreen(false);
    }
  }

  // =========================================================================
  // 12. DRAFT GENERATION & SELECTION (§6 & ROUND4 §1.5)
  // =========================================================================
  function generateDraftOptions() {
    var isEarly = state.drafts < 2; // First 2 drafts: intuitive only + splitter ×3 (buff slots only)
    var wantWeaponSlot = state.drafts >= 1; // From 2nd draft onward: 1 weapon card (random slot) while pool non-empty
    var allowRarePool = state.drafts >= RARE_BUFF_MIN_DRAFT; // Rare buffs enter pool from 3rd draft onward (weight = 0 in first 2 drafts)
    var hasQuad = (state.buffs.rb_quad || 0) > 0;
    var hasRecycle = (state.buffs.rb_recycle || 0) > 0;
    var totalSlots = hasQuad ? 4 : 3;
    var forcedId = state.forcedOptionId;
    state.forcedOptionId = null;

    var eligibleBuffs = [];
    for (var i = 0; i < BUFFS.length; i++) {
      var b = BUFFS[i];
      var stacks = state.buffs[b.id] || 0;
      if (b.tier === 'rare') {
        if (stacks >= b.max) continue;
        if (!allowRarePool && b.id !== forcedId) continue;
        if (poolSegmentOf('buff', b.id) > state.poolSegment && b.id !== forcedId) continue; // ROUND 5.9 segment gate
        eligibleBuffs.push(b);
        continue;
      }
      var isMaxed = stacks >= b.max;
      if (isMaxed && !hasRecycle) continue;
      if (LEGACY_BUFF_TO_WEAPON[b.id]) {
        var legOk = isWeaponEligibleForDraft(LEGACY_BUFF_TO_WEAPON[b.id], b.id === forcedId);
        if (!legOk && !(hasRecycle && isMaxed)) continue;
      }
      if (isEarly && b.tier === 'complex' && b.id !== forcedId) continue;
      if (poolSegmentOf('buff', b.id) > state.poolSegment && b.id !== forcedId) continue; // ROUND 5.9 segment gate
      eligibleBuffs.push(b);
    }

    var eligibleStandaloneWeapons = [];
    for (var wi = 0; wi < WEAPONS.length; wi++) {
      var w = WEAPONS[wi];
      if (!w.implemented || w.legacyBuffId) continue;
      if (poolSegmentOf('weapon', w.id) > state.poolSegment) continue; // ROUND 5.9 segment gate
      if (!isWeaponEligibleForDraft(w.id, false)) continue;
      eligibleStandaloneWeapons.push(w);
    }

    var weaponPick = null;
    var buffPicks = [];

    function hasBuffPick(id) {
      for (var k = 0; k < buffPicks.length; k++) if (buffPicks[k].id === id) return true;
      return false;
    }

    function conflictsWithWeaponPick(buffId) {
      if (!weaponPick) return false;
      if (weaponPick.buffDef && weaponPick.buffDef.id === buffId) return true;
      if (LEGACY_BUFF_TO_WEAPON[buffId] && LEGACY_BUFF_TO_WEAPON[buffId] === weaponPick.weaponDef.id) return true;
      return false;
    }

    // 1) Forced option from debug.forceOption(id) — accepts both buff ids and weapon ids
    if (forcedId) {
      if (WEAPON_BY_ID[forcedId]) {
        if (isWeaponEligibleForDraft(forcedId, true)) {
          var fwDef = WEAPON_BY_ID[forcedId];
          weaponPick = {
            kind: 'weapon',
            id: fwDef.id,
            weaponDef: fwDef,
            buffDef: fwDef.legacyBuffId ? BUFF_BY_ID[fwDef.legacyBuffId] : null
          };
        }
      } else if (BUFF_BY_ID[forcedId]) {
        var fbForced = BUFF_BY_ID[forcedId];
        var fLegW = LEGACY_BUFF_TO_WEAPON[fbForced.id];
        var fCurStacks = state.buffs[fbForced.id] || 0;
        var fIsMaxed = fCurStacks >= fbForced.max;
        var fRecycled = !!(hasRecycle && fbForced.tier !== 'rare' && fIsMaxed);
        var fOk = fRecycled
          ? true
          : (fLegW ? isWeaponEligibleForDraft(fLegW, true) : !fIsMaxed);
        if (fOk) {
          buffPicks.push({
            kind: 'buff',
            id: fbForced.id,
            buffDef: fbForced,
            weaponDef: fLegW ? WEAPON_BY_ID[fLegW] : null,
            recycled: fRecycled
          });
        }
      }
    }

    // 2) Weapon slot from 2nd draft onward (if not already forced a weapon and standalone weapon pool non-empty)
    if (!weaponPick && wantWeaponSlot && eligibleStandaloneWeapons.length > 0) {
      var wPool = [];
      var wTotal = 0;
      var giantHeavy = (state.buffs.giant || 0) >= 2;
      for (var swi = 0; swi < eligibleStandaloneWeapons.length; swi++) {
        var sw = eligibleStandaloneWeapons[swi];
        var swWeight = (giantHeavy && sw.family === 'melee') ? 1.5 : 1.0;
        wPool.push({ w: sw, weight: swWeight });
        wTotal += swWeight;
      }
      var wRoll = simRng() * wTotal;
      for (var swj = 0; swj < wPool.length; swj++) {
        wRoll -= wPool[swj].weight;
        if (wRoll <= 0) {
          weaponPick = { kind: 'weapon', id: wPool[swj].w.id, weaponDef: wPool[swj].w, buffDef: null };
          break;
        }
      }
    }

    var targetBuffCount = weaponPick ? (totalSlots - 1) : totalSlots;

    // 3) Guarantee at least 1 firepower item ({splitter, rapid_mod, power_core}) in buff slots (§6)
    var fpIds = ['splitter', 'rapid_mod', 'power_core'];
    var hasFp = false;
    for (var p = 0; p < buffPicks.length; p++) {
      if (fpIds.indexOf(buffPicks[p].id) >= 0) hasFp = true;
    }
    if (!hasFp && buffPicks.length < targetBuffCount) {
      var fpPool = [];
      for (var fi = 0; fi < fpIds.length; fi++) {
        var fb = BUFF_BY_ID[fpIds[fi]];
        if (fb && (state.buffs[fb.id] || 0) < fb.max && !hasBuffPick(fb.id)) {
          var fw = (fb.id === 'splitter' && isEarly) ? 3 : 1;
          fpPool.push({ buff: fb, w: fw });
        }
      }
      if (fpPool.length > 0) {
        var fTot = 0;
        for (var j = 0; j < fpPool.length; j++) fTot += fpPool[j].w;
        var fr = simRng() * fTot;
        for (var j2 = 0; j2 < fpPool.length; j2++) {
          fr -= fpPool[j2].w;
          if (fr <= 0) {
            buffPicks.push({ kind: 'buff', id: fpPool[j2].buff.id, buffDef: fpPool[j2].buff, weaponDef: null, recycled: false });
            break;
          }
        }
      }
    }

    // 4) Fill remaining buff slots up to targetBuffCount (weapon slot logic untouched; rb_quad adds 1 extra buff slot)
    // ROUND 5.9: families appearing in any UNDISCOVERED resonance pair —
    // their buffs get the slight pity weight while pacing effects apply.
    var resPityFams = {};
    if (state.pacingFx) {
      for (var rpi = 0; rpi < RESONANCES.length; rpi++) {
        var rpDef = RESONANCES[rpi];
        if (!(profile.codex.resonances && profile.codex.resonances[rpDef.id])) {
          resPityFams[rpDef.pair[0]] = true;
          resPityFams[rpDef.pair[1]] = true;
        }
      }
    }
    var meleeOwned = hasMeleeWeapon();
    var giantCount = state.buffs.giant || 0;
    var safety = 0;
    while (buffPicks.length < targetBuffCount && safety < 50) {
      safety++;
      var pool = [];
      var wSum = 0;
      for (var ei = 0; ei < eligibleBuffs.length; ei++) {
        var eb = eligibleBuffs[ei];
        if (hasBuffPick(eb.id) || conflictsWithWeaponPick(eb.id)) continue;
        if (eb.tier === 'rare' && !allowRarePool) continue;
        var weight = eb.tier === 'rare' ? RARE_BUFF_WEIGHT * (state.pacingFx ? getRarePityMul(eb.id) : 1) : 1;
        if (eb.tier !== 'rare') {
          if (eb.id === 'splitter' && isEarly) weight = 3; // §6: splitter ×3 in first two rounds
          if (state.pacingFx && resPityFams[eb.family]) weight *= RESONANCE_PITY_MUL; // ROUND 5.9 resonance pity
          // Bidirectional melee <-> giant x1.5 weighting (WEAPONS-ORDER §3.5 / ROUND4 §1.5)
          if (meleeOwned && (eb.family === 'giant' || eb.id === 'shockwave')) {
            weight *= 1.5;
          }
          if (giantCount >= 2 && (eb.id === 'arc_slash' || eb.id === 'orbit_blade')) {
            weight *= 1.5;
          } else if (giantCount > 0 && eb.id === 'giant') {
            weight *= 1.4;
          }
        }
        pool.push({ buff: eb, w: weight });
        wSum += weight;
      }
      if (pool.length === 0) break;
      if (hasRecycle && !weaponPick && buffPicks.length === targetBuffCount - 1) {
        var allRecycledSoFar = buffPicks.length > 0;
        for (var rci = 0; rci < buffPicks.length; rci++) {
          if (!buffPicks[rci].recycled) {
            allRecycledSoFar = false;
            break;
          }
        }
        if (allRecycledSoFar) {
          var nonRecPool = [];
          var nonRecSum = 0;
          for (var nri = 0; nri < pool.length; nri++) {
            var nrb = pool[nri].buff;
            if (nrb.tier === 'rare' || (state.buffs[nrb.id] || 0) < nrb.max) {
              nonRecPool.push(pool[nri]);
              nonRecSum += pool[nri].w;
            }
          }
          if (nonRecPool.length > 0) {
            pool = nonRecPool;
            wSum = nonRecSum;
          }
        }
      }
      var roll = simRng() * wSum;
      for (var pi = 0; pi < pool.length; pi++) {
        roll -= pool[pi].w;
        if (roll <= 0) {
          var chosenB = pool[pi].buff;
          var legWId = LEGACY_BUFF_TO_WEAPON[chosenB.id];
          var isRecycled = !!(hasRecycle && chosenB.tier !== 'rare' && (state.buffs[chosenB.id] || 0) >= chosenB.max);
          buffPicks.push({
            kind: 'buff',
            id: chosenB.id,
            buffDef: chosenB,
            weaponDef: legWId ? WEAPON_BY_ID[legWId] : null,
            recycled: isRecycled
          });
          break;
        }
      }
    }

    // 5) Insert weaponPick at a random slot (0..picks.length) via simRng (ROUND4 §1.5)
    var picks = buffPicks.slice();
    if (weaponPick) {
      var slotIdx = Math.floor(simRng() * (picks.length + 1));
      picks.splice(slotIdx, 0, weaponPick);
    }

    return picks;
  }

  function initDraftGuardUi() {
    if (!document.getElementById('g03-draft-guard-style')) {
      var style = document.createElement('style');
      style.id = 'g03-draft-guard-style';
      style.textContent =
        '@keyframes g03DraftCardEnter {' +
          '0% { transform: translateY(20px) scale(0.95); }' +
          '100% { transform: translateY(0) scale(1); }' +
        '}' +
        '.draft-card { position: relative; }' +
        '.draft-card.draft-card-entering {' +
          'animation-name: g03DraftCardEnter;' +
          'animation-timing-function: cubic-bezier(0.2, 0.85, 0.3, 1);' +
          'animation-fill-mode: both;' +
          'transition: none;' +
        '}' +
        '.draft-card.draft-card-arming {' +
          'filter: grayscale(0.88) brightness(0.72);' +
          'opacity: 0.72;' +
          'border-color: #6b635a;' +
          'box-shadow: 0 3px 0 #090604;' +
          'cursor: not-allowed;' +
        '}' +
        '.draft-card.draft-card-arming:hover,' +
        '.draft-card.draft-card-arming:focus-visible,' +
        '.draft-card.draft-card-arming:active {' +
          'background: var(--surface);' +
          'transform: none;' +
          'box-shadow: 0 3px 0 #090604;' +
        '}' +
        '.draft-arm-slot {' +
          'height: 36px;' +
          'margin-top: 6px;' +
          'display: flex;' +
          'align-items: center;' +
          'justify-content: center;' +
        '}' +
        '.draft-arm-banner {' +
          'display: inline-flex;' +
          'align-items: center;' +
          'justify-content: center;' +
          'gap: 7px;' +
          'padding: 3px 11px 3px 7px;' +
          'border-radius: 999px;' +
          'background: rgba(20, 15, 10, 0.92);' +
          'border: 2px solid #8a785f;' +
          'color: #ffd23c;' +
          'font-family: var(--font-num);' +
          'font-size: 12px;' +
          'font-weight: 800;' +
        '}' +
        '.draft-arm-banner.hidden { display: none; }' +
        '.draft-arm-ring {' +
          'width: 24px;' +
          'height: 24px;' +
          'display: inline-flex;' +
          'align-items: center;' +
          'justify-content: center;' +
          'flex-shrink: 0;' +
        '}' +
        '.draft-arm-ring svg { width: 24px; height: 24px; transform: rotate(-90deg); display: block; }' +
        '.draft-arm-ring-track { fill: none; stroke: rgba(255, 255, 255, 0.2); stroke-width: 4; }' +
        '.draft-arm-ring-progress { fill: none; stroke: #ffd23c; stroke-width: 4; stroke-linecap: round; }' +
        '.card-arm-ring-badge {' +
          'position: absolute;' +
          'right: 10px;' +
          'bottom: 9px;' +
          'width: 26px;' +
          'height: 26px;' +
          'border-radius: 50%;' +
          'background: rgba(14, 10, 7, 0.88);' +
          'border: 1.5px solid #8a785f;' +
          'display: inline-flex;' +
          'align-items: center;' +
          'justify-content: center;' +
          'pointer-events: none;' +
        '}' +
        '.card-arm-ring-badge.hidden { display: none; }';
      document.head.appendChild(style);
    }

    if (elDraftOverlay && !draftGuard.headerBannerEl) {
      var headerEl = elDraftOverlay.querySelector('.draft-header');
      if (headerEl) {
        var slot = document.createElement('div');
        slot.className = 'draft-arm-slot';
        var banner = document.createElement('div');
        banner.id = 'draft-arm-banner';
        banner.className = 'draft-arm-banner hidden';
        banner.dataset.visible = 'false';
        banner.innerHTML =
          '<span class="draft-arm-ring" aria-hidden="true">' +
            '<svg viewBox="0 0 36 36">' +
              '<circle class="draft-arm-ring-track" cx="18" cy="18" r="14"></circle>' +
              '<circle class="draft-arm-ring-progress" cx="18" cy="18" r="14" stroke-dasharray="' + DRAFT_RING_CIRCUMFERENCE.toFixed(2) + '" stroke-dashoffset="0"></circle>' +
            '</svg>' +
          '</span>' +
          '<span class="draft-arm-countdown-text">防误触 0.8s</span>';
        slot.appendChild(banner);
        headerEl.appendChild(slot);
        draftGuard.headerBannerEl = banner;
        draftGuard.headerRingProgressEl = banner.querySelector('.draft-arm-ring-progress');
        draftGuard.headerCountdownTextEl = banner.querySelector('.draft-arm-countdown-text');
      }
    }
  }

  function getDraftClickableAtMs() {
    var armEnd = draftGuard.openedAtMs + DRAFT_GUARD.armDelayMs;
    var animGate = draftGuard.animDone ? draftGuard.animEndAtMs : draftGuard.expectedAnimEndMs;
    return Math.max(armEnd, animGate);
  }

  function isIdentityTransform(transformStr) {
    if (!transformStr || transformStr === 'none') return true;
    var m2 = transformStr.match(/^matrix\(\s*([^)]+)\s*\)$/);
    if (m2) {
      var p2 = m2[1].split(',').map(function (s) { return parseFloat(s.trim()); });
      if (p2.length !== 6) return false;
      for (var i2 = 0; i2 < 6; i2++) {
        if (!isFinite(p2[i2])) return false;
      }
      return Math.abs(p2[0] - 1) <= 1e-4 &&
        Math.abs(p2[1]) <= 1e-4 &&
        Math.abs(p2[2]) <= 1e-4 &&
        Math.abs(p2[3] - 1) <= 1e-4 &&
        Math.abs(p2[4]) <= 1e-3 &&
        Math.abs(p2[5]) <= 1e-3;
    }
    var m3 = transformStr.match(/^matrix3d\(\s*([^)]+)\s*\)$/);
    if (m3) {
      var p3 = m3[1].split(',').map(function (s) { return parseFloat(s.trim()); });
      if (p3.length !== 16) return false;
      var id3 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
      for (var i3 = 0; i3 < 16; i3++) {
        if (!isFinite(p3[i3])) return false;
        var tol = (i3 === 12 || i3 === 13 || i3 === 14) ? 1e-3 : 1e-4;
        if (Math.abs(p3[i3] - id3[i3]) > tol) return false;
      }
      return true;
    }
    return false;
  }

  function verifyDraftEnterAnimationsDone(now) {
    if (draftGuard.animDone) return true;
    if (!draftGuard.animRafReady) return false;
    if (!draftGuard.cardEls || draftGuard.cardEls.length === 0) return false;
    if (!elDraftOverlay || elDraftOverlay.classList.contains('hidden')) return false;

    var allCardsVerified = true;

    for (var i = 0; i < draftGuard.cardEls.length; i++) {
      var btn = draftGuard.cardEls[i];
      if (!btn || !btn.isConnected) return false;
      if (btn.dataset.enterAnimDone === 'true') continue;

      var hasAnimApi = typeof btn.getAnimations === 'function';
      var animNotInRunningList = false;
      var hasFinishedEnter = false;

      if (hasAnimApi) {
        var anims = null;
        try {
          anims = btn.getAnimations();
        } catch (err) {
          hasAnimApi = false;
        }
        if (hasAnimApi && Array.isArray(anims)) {
          for (var ai = 0; ai < anims.length; ai++) {
            var an = anims[ai];
            if (!an) continue;
            if (an.pending || (an.playState !== 'finished' && an.playState !== 'idle')) {
              return false;
            }
            if ((!an.animationName || an.animationName === 'g03DraftCardEnter') && an.playState === 'finished') {
              hasFinishedEnter = true;
            }
          }
          animNotInRunningList = true;
        } else {
          hasAnimApi = false;
        }
      }

      if (!hasFinishedEnter) {
        var cs = window.getComputedStyle ? window.getComputedStyle(btn) : null;
        if (!cs) return false;
        var op = parseFloat(cs.opacity);
        var isArmingStyled = btn.classList.contains('draft-card-arming');
        // During arming, .draft-card-arming intentionally styles opacity: 0.72 until armed becomes true
        var opacityAtTerminal = isFinite(op) && (
          Math.abs(op - 1) <= 0.005 ||
          (isArmingStyled && Math.abs(op - 0.72) <= 0.005)
        );
        var transformAtTerminal = isIdentityTransform(cs.transform);
        var rawAnimName = (cs.animationName || '').trim();
        var animNames = rawAnimName ? rawAnimName.split(',').map(function (s) { return s.trim(); }) : [];
        var hasNamedAnim = animNames.some(function (n) { return n && n !== 'none'; });
        var hasPositiveTiming = (cs.animationDuration || '').split(',').some(function (v) { return (parseFloat(v) || 0) > 0; }) ||
          (cs.animationDelay || '').split(',').some(function (v) { return (parseFloat(v) || 0) > 0; });
        var animNameEmptyOrNone = !hasNamedAnim || !hasPositiveTiming;

        if (hasAnimApi) {
          if (!(opacityAtTerminal && transformAtTerminal && (animNameEmptyOrNone || animNotInRunningList))) {
            return false;
          }
        } else if (opacityAtTerminal && transformAtTerminal && animNameEmptyOrNone) {
          draftGuard.fallbackSamples[i] = null;
        } else {
          // Fallback sub-branch (getAnimations unavailable, animation still declared):
          // 已播完动画的 computed 动画名/时长恒为声明值（animation-fill-mode: both），不构成未终态证据；
          // 仅在此子分支豁免 animationName，且必须同时满足 4 项合取条件：
          // 1) 已过该卡自身排期终点（必要条件，单独绝不判完成）；
          // 2) computed opacity 终态；3) computed transform 恒等；
          // 4) 同一卡的 (opacity, transform) 跨至少 2 帧再次采样不变。
          var cardIdx = parseInt(btn.dataset.index, 10);
          if (!isFinite(cardIdx) || cardIdx < 0) cardIdx = i;
          var cardScheduleEndMs = draftGuard.openedAtMs + DRAFT_GUARD.enterAnimMs + cardIdx * DRAFT_GUARD.enterStaggerMs;
          var pastCardScheduleEnd = now >= cardScheduleEndMs;

          if (!(pastCardScheduleEnd && opacityAtTerminal && transformAtTerminal)) {
            draftGuard.fallbackSamples[i] = null;
            allCardsVerified = false;
            continue;
          }

          var curFrame = draftGuard.fallbackFrameSeq;
          var rawTransform = (cs.transform || '').trim();
          var prevSample = draftGuard.fallbackSamples[i];
          if (!prevSample ||
              Math.abs(op - prevSample.op) > 1e-6 ||
              rawTransform !== prevSample.transform) {
            draftGuard.fallbackSamples[i] = {
              op: op,
              transform: rawTransform,
              firstFrame: curFrame,
              lastFrame: curFrame,
              stableFrames: 0
            };
            allCardsVerified = false;
            continue;
          }

          if (curFrame > prevSample.lastFrame) {
            prevSample.lastFrame = curFrame;
            prevSample.stableFrames++;
          }
          if ((curFrame - prevSample.firstFrame) < 2 || prevSample.stableFrames < 2) {
            allCardsVerified = false;
            continue;
          }
        }
      }
    }

    if (!allCardsVerified) return false;

    for (var j = 0; j < draftGuard.cardEls.length; j++) {
      var doneBtn = draftGuard.cardEls[j];
      if (doneBtn) {
        doneBtn.dataset.enterAnimDone = 'true';
        doneBtn.classList.remove('draft-card-entering');
      }
    }
    draftGuard.fallbackSamples = [];
    draftGuard.animPendingCount = 0;
    draftGuard.animDone = true;
    draftGuard.animEndAtMs = now;
    draftGuard.clickableAtMs = getDraftClickableAtMs();
    return true;
  }

  function isDraftInteractive(nowMs) {
    if (state.phase !== 'draft' || !draftGuard.active) return false;
    var now = typeof nowMs === 'number' ? nowMs : performance.now();
    if (!draftGuard.animDone) {
      if (!verifyDraftEnterAnimationsDone(now)) return false;
    }
    return now >= draftGuard.clickableAtMs;
  }

  function getDraftRemainingMs(nowMs) {
    if (state.phase !== 'draft' || !draftGuard.active) return 0;
    var now = typeof nowMs === 'number' ? nowMs : performance.now();
    return Math.max(0, getDraftClickableAtMs() - now);
  }

  function getDraftArmProgress(nowMs) {
    if (state.phase !== 'draft' || !draftGuard.active) return 1;
    var now = typeof nowMs === 'number' ? nowMs : performance.now();
    var total = Math.max(1, getDraftClickableAtMs() - draftGuard.openedAtMs);
    var elapsed = Math.max(0, now - draftGuard.openedAtMs);
    var raw = clamp(elapsed / total, 0, 1);
    if (!draftGuard.animDone && raw >= 1) return 0.99;
    return raw;
  }

  function resetDraftGuard() {
    draftGuard.active = false;
    draftGuard.openedAtMs = 0;
    draftGuard.expectedAnimEndMs = 0;
    draftGuard.animEndAtMs = 0;
    draftGuard.animDone = false;
    draftGuard.animRafReady = false;
    draftGuard.animPendingCount = 0;
    draftGuard.fallbackFrameSeq = 0;
    draftGuard.fallbackSamples = [];
    draftGuard.clickableAtMs = 0;
    draftGuard.armedPressCard = null;
    draftGuard.cardEls = [];
    draftGuard.ringCircles = [];
    if (elDraftOverlay) {
      elDraftOverlay.classList.remove('draft-arming');
      elDraftOverlay.dataset.draftArmed = 'false';
    }
    if (draftGuard.headerBannerEl) {
      draftGuard.headerBannerEl.classList.add('hidden');
      draftGuard.headerBannerEl.dataset.visible = 'false';
    }
  }

  function updateDraftGuardUi(nowMs) {
    if (state.phase !== 'draft' || !draftGuard.active) return;
    var now = typeof nowMs === 'number' ? nowMs : performance.now();
    var armed = isDraftInteractive(now);
    var remMs = getDraftRemainingMs(now);
    var progress = getDraftArmProgress(now);
    var dashOffset = (DRAFT_RING_CIRCUMFERENCE * progress).toFixed(2);

    if (elDraftOverlay) {
      elDraftOverlay.classList.toggle('draft-arming', !armed);
      elDraftOverlay.dataset.draftArmed = armed ? 'true' : 'false';
    }

    for (var i = 0; i < draftGuard.cardEls.length; i++) {
      var btn = draftGuard.cardEls[i];
      if (!btn) continue;
      var isRecycledBtn = btn.dataset.recycled === 'true';
      btn.classList.toggle('draft-card-arming', !armed);
      btn.setAttribute('aria-disabled', (!armed || isRecycledBtn) ? 'true' : 'false');
      btn.dataset.armed = armed ? 'true' : 'false';
      btn.dataset.selectable = isRecycledBtn ? 'false' : 'true';
      if (isRecycledBtn) {
        btn.disabled = true;
      }
      var badge = btn.querySelector('.card-arm-ring-badge');
      if (badge) {
        badge.classList.toggle('hidden', armed);
        badge.dataset.visible = armed ? 'false' : 'true';
        badge.dataset.progress = progress.toFixed(4);
        badge.dataset.remainingMs = remMs.toFixed(0);
      }
      var circle = draftGuard.ringCircles[i];
      if (circle) {
        circle.setAttribute('stroke-dashoffset', dashOffset);
      }
    }

    if (draftGuard.headerBannerEl) {
      draftGuard.headerBannerEl.classList.toggle('hidden', armed);
      draftGuard.headerBannerEl.dataset.visible = armed ? 'false' : 'true';
      draftGuard.headerBannerEl.dataset.progress = progress.toFixed(4);
      draftGuard.headerBannerEl.dataset.remainingMs = remMs.toFixed(0);
      if (draftGuard.headerRingProgressEl) {
        draftGuard.headerRingProgressEl.setAttribute('stroke-dashoffset', dashOffset);
      }
      if (draftGuard.headerCountdownTextEl) {
        draftGuard.headerCountdownTextEl.textContent = '防误触 ' + (remMs / 1000).toFixed(2) + 's';
      }
    }
  }

  function isPointInsideRect(x, y, rect) {
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  function hasValidPointerCoords(ev) {
    if (!ev) return false;
    if (typeof ev.clientX !== 'number' || typeof ev.clientY !== 'number') return false;
    if (!isFinite(ev.clientX) || !isFinite(ev.clientY)) return false;
    if (ev.clientX === 0 && ev.clientY === 0) return false;
    return true;
  }

  function openDraftScreen(isChest) {
    var picks = generateDraftOptions();
    if (picks.length === 0) {
      state.pendingDrafts = Math.max(0, state.pendingDrafts - 1);
      return;
    }
    initDraftGuardUi();
    state.phase = 'draft';
    state.draftOptions = picks.map(function (b) { return b.id; });
    state.draftRecycled = picks.map(function (b) { return !!b.recycled; });
    state.input.keys = {};
    clearAllInputAndStop(false);

    var openedNow = performance.now();
    var totalAnimDur = DRAFT_GUARD.enterAnimMs + Math.max(0, picks.length - 1) * DRAFT_GUARD.enterStaggerMs;
    draftGuard.active = true;
    draftGuard.openedAtMs = openedNow;
    draftGuard.expectedAnimEndMs = openedNow + totalAnimDur;
    draftGuard.animEndAtMs = 0;
    draftGuard.animDone = false;
    draftGuard.animRafReady = false;
    draftGuard.animPendingCount = picks.length;
    draftGuard.fallbackFrameSeq = 0;
    draftGuard.fallbackSamples = [];
    draftGuard.clickableAtMs = Math.max(openedNow + DRAFT_GUARD.armDelayMs, draftGuard.expectedAnimEndMs);
    draftGuard.armedPressCard = null;
    draftGuard.cardEls = [];
    draftGuard.ringCircles = [];

    var draftPickLabel = picks.length >= 4 ? '四选一' : '三选一';
    elDraftTitle.textContent = isChest ? ('宝箱奖励 · 额外' + draftPickLabel) : ('兽能升级 Lv.' + state.level + ' · ' + draftPickLabel);
    elDraftSub.textContent = state.drafts < 2 ? '前期核心强化（点选立即实演）' : '全流派强化与稀有规则已解锁（点选立即实演）';
    // ROUND 5.6c T-03: one-time teaching title line on the account's first draft
    if (elDraftTeachLine) {
      var showDraftTeach = !!(profile.teach && !profile.teach.draft && state.forcedRunIndex === null);
      elDraftTeachLine.classList.toggle('hidden', !showDraftTeach);
      elDraftTeachLine.dataset.visible = showDraftTeach ? 'true' : 'false';
      if (showDraftTeach) {
        profile.teach.draft = true;
        saveProfile(profile);
      }
    }
    elDraftCards.innerHTML = '';
    elDraftCards.classList.toggle('is-quad', picks.length >= 4);
    var famStacksForDraft = computeFamilyStacks();

    // Rare rule rb_recycle (回收协议): only when a maxed buff is actually drawn & displayed, auto-convert +15 gems without changing draft card count (ROUND5 §2.1)
    if ((state.buffs.rb_recycle || 0) > 0) {
      var recycledThisDraft = 0;
      for (var rpi = 0; rpi < picks.length; rpi++) {
        if (picks[rpi].recycled) {
          recycledThisDraft++;
          state.runGemsCollected += RECYCLE_GEM_BONUS;
          state.rareFx.recycleProcs++;
          state.rareFx.recycleGems += RECYCLE_GEM_BONUS;
        }
      }
      if (recycledThisDraft > 0) {
        var totalRecGems = recycledThisDraft * RECYCLE_GEM_BONUS;
        spawnDmgNum(state.player.x, state.player.y - state.player.radius - 10, '已折算 +' + totalRecGems + ' 宝石', false, -1, 'pickup');
        AudioEngine.playSfx('pickup', 2);
        state.hudDirty = true;
      }
      if (picks.length > 0 && recycledThisDraft >= picks.length) {
        // Absolute safety: if every single drawn card is recycled (all buffs/weapons maxed),
        // complete full draft accounting (same as pickDraft except no card/stacks granted) so progression/gates stay in sync.
        // The picks.length > 0 guard is load-bearing (Codex re-review #3): at 0 >= 0 an empty
        // draw would otherwise advance drafts/pendingDrafts and trigger the mirror grant for free.
        completeDraftAccounting(null);
        return;
      }
    }

    // ROUND 5.6c: one-time in-draft teaching notes (T-04 family / rare / T-07 resonance definition)
    var teachFamilyNoteUsed = false;
    var teachRareNoteUsed = false;
    var teachResDefUsed = false;
    for (var i = 0; i < picks.length; i++) {
      (function (idx, pick) {
        var isRecycled = !!pick.recycled;
        var isWeaponCard = !!pick.weaponDef && !isRecycled;
        var wDef = pick.weaponDef;
        var buff = pick.buffDef;
        var isRareCard = !isWeaponCard && !!(buff && (buff.tier === 'rare' || buff.family === 'rare'));
        var fam = isWeaponCard
          ? (WEAPON_FAMILIES[wDef.family] || WEAPON_FAMILIES.gun)
          : getBuffDisplayMeta(buff);
        var curStacks = isWeaponCard
          ? ((state.weapons[wDef.id] && state.weapons[wDef.id].stacks) || 0)
          : (state.buffs[buff.id] || 0);
        var maxStacks = isWeaponCard ? WEAPON_MAX_STACKS : buff.max;
        var cardGlyph = isWeaponCard ? wDef.glyph : buff.glyph;
        var cardName = isWeaponCard ? wDef.name : buff.name;
        var famProgHtml = '';
        var resHintHtml = '';
        var hintBuff = isRareCard ? null : (buff || (wDef && wDef.legacyBuffId ? BUFF_BY_ID[wDef.legacyBuffId] : null));
        if (hintBuff && FAMILIES[hintBuff.family] && !isRecycled) {
          var bfId = hintBuff.family;
          var bfStacks = famStacksForDraft[bfId] || 0;
          var bfAw = !!state.awakenings[bfId];
          var bfText = bfAw ? '★已觉醒' : (Math.min(bfStacks, AWAKENING_STACK_THRESHOLD) + '/' + AWAKENING_STACK_THRESHOLD);
          var bfCls = 'card-family-prog' + (bfAw ? ' is-awakened' : (bfStacks === AWAKENING_STACK_THRESHOLD - 1 ? ' is-ready' : ''));
          if (buff && FAMILIES[buff.family]) {
            famProgHtml = '<span class="' + bfCls + '" data-family-prog="' + bfId + '">' + bfText + '</span>';
          }
          var rHint = getDraftResonanceHint(bfId, famStacksForDraft);
          if (rHint) {
            var rHintText = rHint.willTrigger
              ? ('✦ 选它触发共鸣 · ' + rHint.res.name)
              : ('距共鸣还差 ' + rHint.remAfter + ' 层 · ' + rHint.res.name);
            // ROUND 5.6c T-07: the first time a resonance hint is ever
            // shown, it carries the definition instead of the progress text.
            var resTeachDef = false;
            if (!teachResDefUsed && profile.teach && !profile.teach.resonance && state.forcedRunIndex === null) {
              rHintText = '共鸣：两家族各叠 2 层，自动联动';
              resTeachDef = true;
              teachResDefUsed = true;
            }
            resHintHtml =
              '<div class="card-resonance-hint' + (rHint.willTrigger ? ' is-trigger' : '') + '"' +
                ' data-resonance-hint="' + (rHint.willTrigger ? 'trigger' : 'progress') + '"' +
                ' data-resonance-id="' + rHint.res.id + '"' +
                (resTeachDef ? ' data-teach-def="resonance"' : '') +
                ' style="--res-col-a:' + rHint.famA.color + ';--res-col-b:' + rHint.famB.color + ';">' +
                rHintText +
              '</div>';
          }
        }

        var isFirstWeaponCard = isWeaponCard && !isWeaponCollectedInCodex(wDef.id);
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'draft-card' +
          (isWeaponCard ? ' draft-card-weapon' : '') +
          (isFirstWeaponCard ? ' draft-card-first-collect' : '') +
          (isRareCard ? ' draft-card-rare' : '') +
          (isRecycled ? ' draft-card-recycled' : '') +
          ' draft-card-arming draft-card-entering';
        btn.dataset.index = String(idx);
        btn.dataset.buffId = pick.id;
        if (isWeaponCard) {
          btn.dataset.weaponId = wDef.id;
          btn.dataset.firstCollect = isFirstWeaponCard ? 'true' : 'false';
          btn.dataset.collected = isFirstWeaponCard ? 'false' : 'true';
        }
        if (isRareCard) btn.dataset.rareBuff = 'true';
        if (isRecycled) {
          btn.dataset.recycled = 'true';
          btn.dataset.selectable = 'false';
          btn.disabled = true;
        } else {
          btn.dataset.selectable = 'true';
        }
        btn.dataset.armed = 'false';
        btn.setAttribute('aria-disabled', 'true');
        btn.style.setProperty('--fam-color', fam.color);
        btn.style.animationDuration = DRAFT_GUARD.enterAnimMs + 'ms';
        btn.style.animationDelay = (idx * DRAFT_GUARD.enterStaggerMs) + 'ms';

        var bodyHtml;
        if (isWeaponCard) {
          var ownedW = state.weapons[wDef.id];
          var afObj = (ownedW && ownedW.affix && AFFIX_BY_ID[ownedW.affix]) ? AFFIX_BY_ID[ownedW.affix] : null;
          var affixLine = afObj
            ? ('已持词缀：【' + afObj.name + '】' + afObj.shortDesc)
            : '词缀：获得时随机';
          var wDelta = curStacks > 0
            ? ('叠层 ' + curStacks + ' → ' + (curStacks + 1) + ' (伤害 +30%' + (wDef.family === 'build' ? ' · 建筑血 +25%' : '') + ')')
            : (isFirstWeaponCard ? '新武器 · 点选点亮图鉴' : ('已收藏武器 · ' + wDef.signee));
          var tierBadgeHtml = isFirstWeaponCard
            ? '<span class="card-first-badge" data-first-badge="true">首次收集</span>'
            : '<span class="card-collected-note" data-collected-note="true">已收集</span>';
          var firstIntroHtml = isFirstWeaponCard
            ? ('<div class="card-first-intro" data-first-intro="true">' + getWeaponCodexIntro(wDef) + '</div>')
            : '';
          bodyHtml =
            '<div class="card-top">' +
              '<div class="card-name-wrap">' +
                '<span class="card-icon">' + cardGlyph + '</span>' +
                '<span class="card-name">' + cardName + '</span>' +
              '</div>' +
              '<div class="card-badges">' +
                tierBadgeHtml +
                '<span class="card-weapon-badge">武器</span>' +
                '<span class="card-family-tag">' + fam.name + '</span>' +
                famProgHtml +
                '<span class="card-stack">层数 ' + curStacks + '/' + maxStacks + '</span>' +
              '</div>' +
            '</div>' +
            firstIntroHtml +
            '<div class="card-delta">' + wDelta + '</div>' +
            '<div class="card-affix-line">' + affixLine + '</div>' +
            '<div class="card-desc">' + wDef.desc + '</div>' +
            resHintHtml;
        } else if (isRareCard) {
          bodyHtml =
            '<div class="card-top">' +
              '<div class="card-name-wrap">' +
                '<span class="card-icon">' + cardGlyph + '</span>' +
                '<span class="card-name">' + cardName + '</span>' +
              '</div>' +
              '<div class="card-badges">' +
                '<span class="card-rare-badge">稀有·规则</span>' +
                '<span class="card-stack">不可叠 0/1</span>' +
              '</div>' +
            '</div>' +
            '<div class="card-delta card-rare-rule">' + (buff.shortRule || buff.deltaText(curStacks, state.stats, state)) + '</div>' +
            '<div class="card-desc">' + buff.desc + '</div>';
        } else {
          var deltaStr = isRecycled
            ? ('已满层 ' + curStacks + '/' + maxStacks + ' · 已折算 +' + RECYCLE_GEM_BONUS + ' 宝石（不可选，请选其余强化）')
            : buff.deltaText(curStacks, state.stats, state);
          bodyHtml =
            '<div class="card-top">' +
              '<div class="card-name-wrap">' +
                '<span class="card-icon">' + cardGlyph + '</span>' +
                '<span class="card-name">' + cardName + '</span>' +
              '</div>' +
              '<div class="card-badges">' +
                '<span class="card-family-tag">' + fam.name + '</span>' +
                (isRecycled ? '<span class="card-recycle-badge">已折算 +' + RECYCLE_GEM_BONUS + '</span>' : famProgHtml) +
                '<span class="card-stack">层数 ' + curStacks + '/' + maxStacks + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="card-delta">' + deltaStr + '</div>' +
            '<div class="card-desc">' + buff.desc + '</div>' +
            resHintHtml;
        }

        // ROUND 5.6c: one-time concept notes pinned to the first eligible card
        if (isRareCard) {
          if (!teachRareNoteUsed && profile.teach && !profile.teach.rare && state.forcedRunIndex === null) {
            bodyHtml += '<div class="card-teach-note is-rare" data-teach-note="rare">稀有：能改规则，难得一见</div>';
            teachRareNoteUsed = true;
          }
        } else if (!isRecycled && !teachFamilyNoteUsed && profile.teach && !profile.teach.family && state.forcedRunIndex === null) {
          bodyHtml += '<div class="card-teach-note" data-teach-note="family">同家族叠层，越叠越强</div>';
          teachFamilyNoteUsed = true;
        }

        btn.innerHTML = bodyHtml +
          '<span class="card-arm-ring-badge" data-visible="true" data-progress="0" data-remaining-ms="' + DRAFT_GUARD.armDelayMs + '" aria-hidden="true">' +
            '<span class="draft-arm-ring">' +
              '<svg viewBox="0 0 36 36">' +
                '<circle class="draft-arm-ring-track" cx="18" cy="18" r="14"></circle>' +
                '<circle class="draft-arm-ring-progress" cx="18" cy="18" r="14" stroke-dasharray="' + DRAFT_RING_CIRCUMFERENCE.toFixed(2) + '" stroke-dashoffset="0"></circle>' +
              '</svg>' +
            '</span>' +
          '</span>';

        var animCompletedForCard = false;
        btn.dataset.enterAnimDone = 'false';
        var onCardEnterAnimComplete = function (ev) {
          if (animCompletedForCard || !ev || ev.animationName !== 'g03DraftCardEnter') return;
          animCompletedForCard = true;
          btn.dataset.enterAnimDone = 'true';
          btn.classList.remove('draft-card-entering');
          if (!draftGuard.active || draftGuard.openedAtMs !== openedNow) return;
          draftGuard.animPendingCount = Math.max(0, draftGuard.animPendingCount - 1);
          if (draftGuard.animPendingCount === 0 && !draftGuard.animDone) {
            draftGuard.animDone = true;
            draftGuard.animEndAtMs = performance.now();
            draftGuard.clickableAtMs = getDraftClickableAtMs();
            updateDraftGuardUi(draftGuard.animEndAtMs);
          }
        };
        btn.addEventListener('animationend', onCardEnterAnimComplete);
        btn.addEventListener('animationcancel', onCardEnterAnimComplete);

        btn.addEventListener('pointerdown', function (ev) {
          ev.stopPropagation();
          if (isRecycled) {
            if (draftGuard.armedPressCard === btn) draftGuard.armedPressCard = null;
            if (ev.cancelable) ev.preventDefault();
            return;
          }
          var now = performance.now();
          var hasCoords = hasValidPointerCoords(ev);
          var inCard = hasCoords && isPointInsideRect(ev.clientX, ev.clientY, btn.getBoundingClientRect());
          var targetInsideCard = ev.target === btn || btn.contains(ev.target);
          if (!isDraftInteractive(now) || !inCard || !targetInsideCard) {
            if (draftGuard.armedPressCard === btn) draftGuard.armedPressCard = null;
            draftGuard.swallowedClicks++;
            if (ev.cancelable) ev.preventDefault();
            return;
          }
          draftGuard.armedPressCard = btn;
        });

        btn.addEventListener('pointercancel', function () {
          if (draftGuard.armedPressCard === btn) draftGuard.armedPressCard = null;
        });

        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          if (isRecycled) {
            draftGuard.armedPressCard = null;
            if (ev.cancelable) ev.preventDefault();
            return;
          }
          var now = performance.now();
          var hasCoords = hasValidPointerCoords(ev);
          var validDetail = typeof ev.detail === 'number' && ev.detail > 0;
          var inCard = hasCoords && isPointInsideRect(ev.clientX, ev.clientY, btn.getBoundingClientRect());
          var targetInsideCard = ev.target === btn || btn.contains(ev.target);
          var pressOk = draftGuard.armedPressCard === btn;
          draftGuard.armedPressCard = null;
          if (!isDraftInteractive(now) || !validDetail || !inCard || !targetInsideCard || !pressOk) {
            draftGuard.swallowedClicks++;
            if (ev.cancelable) ev.preventDefault();
            return;
          }
          applyDraftPick(idx);
        });
        elDraftCards.appendChild(btn);
        draftGuard.cardEls.push(btn);
        draftGuard.ringCircles.push(btn.querySelector('.draft-arm-ring-progress'));
      })(i, picks[i]);
    }

    // ROUND 5.6c: teaching notes shown on this draft screen are now taught.
    if (teachFamilyNoteUsed || teachRareNoteUsed || teachResDefUsed) {
      if (teachFamilyNoteUsed) profile.teach.family = true;
      if (teachRareNoteUsed) profile.teach.rare = true;
      if (teachResDefUsed) profile.teach.resonance = true;
      saveProfile(profile);
    }

    elDraftOverlay.classList.remove('hidden');
    syncActionClusterVisibility();
    updateQualBannerUi();
    window.requestAnimationFrame(function () {
      if (draftGuard.active && draftGuard.openedAtMs === openedNow) {
        draftGuard.animRafReady = true;
      }
    });
    updateDraftGuardUi(openedNow);
  }

  // Rare rule rb_mirror (镜像草案): grant +1 stack to a random owned non-max buff via simRng (free, never exceeds max, ROUND5 §2.1)
  function applyMirrorDraftBonus() {
    var pool = [];
    for (var i = 0; i < BUFFS.length; i++) {
      var b = BUFFS[i];
      if (b.tier === 'rare') continue;
      var cur = state.buffs[b.id] || 0;
      if (cur <= 0 || cur >= b.max) continue;
      var legW = LEGACY_BUFF_TO_WEAPON[b.id];
      if (legW) {
        var wSt = state.weapons[legW];
        if (!wSt || wSt.stacks <= 0 || wSt.stacks >= WEAPON_MAX_STACKS) continue;
      }
      pool.push(b);
    }
    if (pool.length === 0) return null;
    var chosen = pool[Math.floor(simRng() * pool.length)];
    var legWId = LEGACY_BUFF_TO_WEAPON[chosen.id];
    if (legWId) {
      var okW = grantWeaponInternal(legWId, { isFromRunPick: false, ignoreDistinctCap: true });
      if (!okW) return null;
      if (chosen.id === 'turret_deploy') spawnTurretAtPlayer();
      else if (chosen.id === 'sapling_plant') spawnTreeAtPlayer();
    } else {
      var curB = state.buffs[chosen.id] || 0;
      if (curB >= chosen.max) return null;
      state.buffs[chosen.id] = Math.min(chosen.max, curB + 1);
      recordBuffObtained(chosen.id, false);
    }
    var mHeal = 0;
    if (chosen.id === 'armor_plate') mHeal = 25;
    else if (chosen.id === 'regen_armor') mHeal = 15;
    recalcStats(mHeal);
    if (mHeal > 0) {
      spawnDmgNum(state.player.x, state.player.y - state.player.radius - 6, mHeal, false, -1, 'heal');
    }
    state.rareFx.mirrorGrants++;
    state.rareFx.lastMirrorBuffId = chosen.id;
    spawnDmgNum(state.player.x, state.player.y - state.player.radius - 20, '镜像 +1 ' + chosen.name, false, -1, 'pickup');
    spawnRingFx(state.player.x, state.player.y, 82, RARE_COLOR, 0.30, 3.5, 'ring');
    return chosen;
  }

  function completeDraftAccounting(opts) {
    opts = opts || {};
    var healDelta = opts.healDelta || 0;
    var pickedId = opts.pickedId || null;
    var weaponDef = opts.weaponDef || null;
    var buff = opts.buff || null;

    state.drafts++;
    state.pendingDrafts = Math.max(0, state.pendingDrafts - 1);

    recalcStats(healDelta);
    if (healDelta > 0) {
      spawnDmgNum(state.player.x, state.player.y - state.player.radius - 6, healDelta, false, -1, 'heal');
    }
    if (pickedId === 'rb_bank') {
      updateDodgeUi();
    } else if (pickedId === 'dash_gale') {
      onDashGaleAcquired();
    }

    // Rare rule rb_mirror (镜像草案): grant +1 stack to a random owned non-max buff after draft completion
    if ((state.buffs.rb_mirror || 0) > 0) {
      applyMirrorDraftBonus();
    }

    elDraftOverlay.classList.add('hidden');
    resetDraftGuard();
    state.draftOptions = [];
    state.draftRecycled = [];
    state.phase = 'playing';
    state.input.keys = {};
    clearAllInputAndStop(false);
    state.input.swallowUntilMs = performance.now() + TAP_CTRL.swallowMs;

    // Trigger 4-piece event + 1s live demo (§7.2) or Tier 1/3 presentation (ROUND52) when a card was picked
    if (weaponDef) {
      triggerWeaponEvent(weaponDef, opts.weaponTierCtx || null);
    } else if (buff) {
      triggerBuffEvent(buff, opts.weaponTierCtx || null);
    }
    // Check family awakenings (total family stacks >= 3 -> once per family per run, ROUND4 §4.1)
    checkFamilyAwakenings();
    // Check dual-family resonances (both families total stacks >= 2 -> once per resonance per run, ROUND5 §1.1)
    checkFamilyResonances();
    renderHudBuffs(null);
    updateHudDom();

    // If another level-up/chest draft is queued, open it cleanly on next tick
    if (state.pendingDrafts > 0) {
      openDraftScreen(false);
    }
  }

  function applyDraftPick(index, opts) {
    if (state.phase !== 'draft') return false;
    if (index < 0 || index >= state.draftOptions.length) return false;
    if (state.draftRecycled && state.draftRecycled[index]) return false;
    var bypassArming = !!(opts && opts.bypassArming);
    if (!bypassArming && !isDraftInteractive(performance.now())) {
      draftGuard.swallowedClicks++;
      return false;
    }
    var id = state.draftOptions[index];
    var weaponDef = WEAPON_BY_ID[id] || null;
    var buff = BUFF_BY_ID[id] || null;
    if (!weaponDef && !buff) return false;

    var resolvedWDef = weaponDef || (LEGACY_BUFF_TO_WEAPON[id] ? WEAPON_BY_ID[LEGACY_BUFF_TO_WEAPON[id]] : null);
    var prevWeaponStacks = resolvedWDef ? ((state.weapons[resolvedWDef.id] && state.weapons[resolvedWDef.id].stacks) || 0) : 0;
    var wasFirstWeapon = resolvedWDef ? !isWeaponCollectedInCodex(resolvedWDef.id) : false;

    var prevStacks = buff ? (state.buffs[id] || 0) : 0;
    if (weaponDef) {
      grantWeaponInternal(weaponDef.id, { isFromRunPick: true, ignoreDistinctCap: false });
    } else if (LEGACY_BUFF_TO_WEAPON[id]) {
      grantWeaponInternal(LEGACY_BUFF_TO_WEAPON[id], { isFromRunPick: true, ignoreDistinctCap: false });
    } else {
      state.buffs[id] = Math.min(buff.max, prevStacks + 1);
      recordBuffObtained(id, true);
    }

    var healDelta = 0;
    if (id === 'armor_plate' && prevStacks < buff.max) healDelta = 25;
    else if (id === 'regen_armor' && prevStacks < buff.max) healDelta = 15;

    // ROUND 5.6c T-04: the pick that follows the family note makes the HUD
    // stack gain explicit once (feedback floater, presentation only).
    if (state.forcedRunIndex === null && profile.teach && profile.teach.family && !profile.teach.familyGain) {
      profile.teach.familyGain = true;
      saveProfile(profile);
      spawnDmgNum(state.player.x, state.player.y - state.player.radius - 6, '家族层数+1', false, -1, 'pickup');
    }

    completeDraftAccounting({
      pickedId: id,
      weaponDef: weaponDef,
      buff: buff,
      healDelta: healDelta,
      weaponTierCtx: resolvedWDef ? {
        weaponId: resolvedWDef.id,
        isFirstCollect: wasFirstWeapon,
        isRepeatPick: prevWeaponStacks > 0,
        newStacks: (state.weapons[resolvedWDef.id] && state.weapons[resolvedWDef.id].stacks) || (prevWeaponStacks + 1)
      } : null
    });
    return true;
  }

  // =========================================================================
  // 13. FIXED-TIMESTEP SIMULATION (§1) + TAP-TO-MOVE CORE (SLICE-ORDER)
  // =========================================================================
  function getEffectiveVmax() {
    var ratio = state.stats.moveSpeed / BASE_PLAYER.moveSpeed;
    return Math.min(TAP_CTRL.vmaxCap, TAP_CTRL.vmaxBase * ratio);
  }

  function clampTargetX(x) {
    var pad = state.player.radius + 4;
    return clamp(x, pad, W - pad);
  }

  function clampTargetY(y) {
    var pad = state.player.radius + 4;
    return clamp(y, pad, H - pad);
  }

  function clearTargetAndStopOnly(showStopFlash) {
    state.input.targetActive = false;
    state.input.targetX = 0;
    state.input.targetY = 0;
    state.player.vx = 0;
    state.player.vy = 0;
    if (state.player.__damp) {
      state.player.__damp.velocity_vx = 0;
      state.player.__damp.velocity_vy = 0;
    }
    if (showStopFlash) {
      state.input.stopFlashX = state.player.x;
      state.input.stopFlashY = state.player.y;
      state.input.stopFlashTimer = 0.24;
    }
  }

  function clearAllInputAndStop(showStopFlash) {
    state.input.pointerId = null;
    state.input.pointerDown = false;
    state.input.isHoldingDrag = false;
    state.input.emergencyStopGesture = false;
    clearTargetAndStopOnly(showStopFlash);
  }

  function setMoveTarget(wx, wy, snapFacing) {
    if (state.phase === 'draft') return;
    var tx = clampTargetX(wx);
    var ty = clampTargetY(wy);
    var p = state.player;
    state.input.targetActive = true;
    state.input.targetX = tx;
    state.input.targetY = ty;
    var tdx = tx - p.x;
    var tdy = ty - p.y;
    var tLen = Math.hypot(tdx, tdy);
    if (tLen > 1) {
      state.input.lastTapDirX = tdx / tLen;
      state.input.lastTapDirY = tdy / tLen;
      state.input.hasLastTapDir = true;
    }
    if (snapFacing) {
      state.input.markerPop = 1.0;
      if (tLen > 1) {
        var ang = Math.atan2(tdy, tdx);
        p.faceAngle = ang;
        p.faceX = Math.cos(ang);
        p.faceY = Math.sin(ang);
        if (p.__damp) p.__damp.velocity_faceAngle = 0;
      }
    }
  }

  function tapTargetSpeed(dist, vmax) {
    if (dist >= TAP_CTRL.slowRadius) return vmax;
    var ramp = (dist - TAP_CTRL.arriveRadius) / (TAP_CTRL.slowRadius - TAP_CTRL.arriveRadius);
    var speed = vmax * clamp(ramp, 0.12, 1);
    if (dist < TAP_CTRL.microRadius) speed *= TAP_CTRL.microFactor;
    return speed;
  }

  function steerPlayerVelocity(p, desiredVx, desiredVy, hasCommand, dt) {
    // Steering velocity smoothing via vendor/spring.js (pmndrs/maath damp)
    // bounded by physical accel (4000) / brake (6000) / reverse (x1.5 = 9000)
    var curSpeedSq = p.vx * p.vx + p.vy * p.vy;
    var desSpeedSq = desiredVx * desiredVx + desiredVy * desiredVy;
    var dot = p.vx * desiredVx + p.vy * desiredVy;
    var isReversing = (curSpeedSq > 16 && desSpeedSq > 16 && dot < 0);
    var isBraking = (!hasCommand || desSpeedSq < curSpeedSq * 0.96);

    var maxRate = isReversing
      ? (TAP_CTRL.brake * TAP_CTRL.reverseMul)
      : (isBraking ? TAP_CTRL.brake : TAP_CTRL.accel);
    var smoothTime = isReversing ? 0.022 : (isBraking ? 0.030 : 0.045);

    if (isReversing && p.__damp) {
      if ((p.__damp.velocity_vx || 0) * (desiredVx - p.vx) < 0) p.__damp.velocity_vx = 0;
      if ((p.__damp.velocity_vy || 0) * (desiredVy - p.vy) < 0) p.__damp.velocity_vy = 0;
    }

    var prevVx = p.vx;
    var prevVy = p.vy;
    if (window.SPRING && window.SPRING.damp) {
      window.SPRING.damp(p, 'vx', desiredVx, smoothTime, dt);
      window.SPRING.damp(p, 'vy', desiredVy, smoothTime, dt);
    } else {
      p.vx = desiredVx;
      p.vy = desiredVy;
    }

    var dvx = p.vx - prevVx;
    var dvy = p.vy - prevVy;
    var dvLen = Math.hypot(dvx, dvy);
    var maxDv = maxRate * dt;
    if (dvLen > maxDv && dvLen > 0.0001) {
      var scale = maxDv / dvLen;
      p.vx = prevVx + dvx * scale;
      p.vy = prevVy + dvy * scale;
      if (p.__damp) {
        p.__damp.velocity_vx = clamp(p.__damp.velocity_vx || 0, -maxRate, maxRate);
        p.__damp.velocity_vy = clamp(p.__damp.velocity_vy || 0, -maxRate, maxRate);
      }
    }

    if (!hasCommand && Math.hypot(p.vx, p.vy) < 4) {
      p.vx = 0;
      p.vy = 0;
      if (p.__damp) {
        p.__damp.velocity_vx = 0;
        p.__damp.velocity_vy = 0;
      }
    }
    return isReversing;
  }

  function updatePlayerMovement(dt) {
    var p = state.player;
    var inp = state.input;

    inp.markerPulse += dt * 5.4;
    if (inp.markerPop > 0) inp.markerPop = Math.max(0, inp.markerPop - dt * 5.0);
    if (inp.stopFlashTimer > 0) inp.stopFlashTimer = Math.max(0, inp.stopFlashTimer - dt);

    // Active Dash override (ROUND51-ORDER §1): constant-velocity burst, invuln preserved,
    // arena clamped, target preserved so normal tap/drag resumes seamlessly upon finish.
    if (state.dash.dashing) {
      var d = state.dash;
      var stepDt = Math.min(dt, d.timer);
      var dashSpeed = DASH_CONFIG.distance / DASH_CONFIG.duration;
      // Ensure invuln lasts through the final sub-frame without shortening longer existing invuln
      p.invuln = Math.max(p.invuln, d.timer);
      p.vx = d.dirX * dashSpeed;
      p.vy = d.dirY * dashSpeed;
      if (p.__damp) {
        p.__damp.velocity_vx = 0;
        p.__damp.velocity_vy = 0;
      }
      p.x = clamp(p.x + p.vx * stepDt, p.radius + 4, W - p.radius - 4);
      p.y = clamp(p.y + p.vy * stepDt, p.radius + 4, H - p.radius - 4);

      if (getParticleBudget().trailsEnabled) {
        p.trailTimer -= dt;
        if (p.trailTimer <= 0) {
          p.trailTimer = 0.032;
          var dtr = trailPool.alloc();
          if (dtr) {
            dtr.x = p.x; dtr.y = p.y; dtr.r = p.radius * 0.92;
            dtr.maxLife = 0.18; dtr.life = 0.18;
            dtr.color = '#2EE6C8';
          }
        }
      }

      // ROUND 5.6b: gold afterimage ghosts — the dash must be VISIBLE as a
      // state, not just a displacement. Snapshots of the hero sprite in solid
      // gold, render-only (see dashGhosts declaration).
      p.ghostTimer -= dt;
      if (p.ghostTimer <= 0) {
        p.ghostTimer = 0.03;
        if (dashGhosts.length < 10 && getVfxLevel() !== 'off') {
          dashGhosts.push({
            x: p.x, y: p.y,
            charId: state.character,
            flip: p.faceX < -0.15 ? -1 : 1,
            scaleMul: p.radius / BASE_PLAYER.radius,
            life: 0.26, maxLife: 0.26
          });
          state.dash.ghostsSpawned++;
        }
      }

      d.timer -= dt;
      if (d.timer <= 0) {
        d.dashing = false;
        d.timer = 0;
        var nextCd = getDashCooldownDuration();
        d.cooldownMax = nextCd;
        d.cooldownLeft = nextCd;

        var kNow = inp.keys;
        var hasKeyNow = !!(kNow.KeyA || kNow.ArrowLeft || kNow.KeyD || kNow.ArrowRight || kNow.KeyW || kNow.ArrowUp || kNow.KeyS || kNow.ArrowDown);
        if (!hasKeyNow && !inp.targetActive) {
          p.vx = 0;
          p.vy = 0;
        } else {
          var vCap = getEffectiveVmax();
          p.vx = d.dirX * vCap;
          p.vy = d.dirY * vCap;
        }

        // dash_surge (破风余势): +15% fireRate/stack for 1.5s after dash ends
        var surgeStacks = state.buffs.dash_surge || 0;
        if (surgeStacks > 0) {
          d.surgeTimer = DASH_CONFIG.surgeDur;
          d.surgeActive = true;
          recalcStats(0);
          spawnDmgNum(p.x, p.y - p.radius - 16, '破风 +' + Math.round(surgeStacks * 15) + '%攻速', false, -1, 'pickup');
          spawnRingFx(p.x, p.y, p.radius + 32, '#FFD23C', 0.28, 3, 'ring');
          renderHudBuffs('dash_surge');
        }
        updateDashUi();
      }
      return;
    }

    // Keyboard WASD / Arrow keys (retained for desktop play/debug)
    var k = inp.keys;
    var kx = 0, ky = 0;
    if (k.KeyA || k.ArrowLeft) kx -= 1;
    if (k.KeyD || k.ArrowRight) kx += 1;
    if (k.KeyW || k.ArrowUp) ky -= 1;
    if (k.KeyS || k.ArrowDown) ky += 1;

    var vmax = getEffectiveVmax();
    var desiredVx = 0;
    var desiredVy = 0;
    var hasCommand = false;

    // Auto-dodge consumption & bank/run-cap enforcement (Placement A + Revive 3s free bonus)
    var dodgeActive = false;
    if (state.dodge.freeBonusTimer > 0) {
      var prevBonusCeil = Math.ceil(state.dodge.freeBonusTimer);
      state.dodge.freeBonusTimer = Math.max(0, state.dodge.freeBonusTimer - dt);
      dodgeActive = true;
      if (Math.ceil(state.dodge.freeBonusTimer) !== prevBonusCeil || state.dodge.freeBonusTimer <= 0) {
        updateDodgeUi();
      }
    } else if (state.dodge.active) {
      var runDodgeCap = getInRunDodgeRunCap();
      if (state.dodge.usedThisRun >= runDodgeCap - 0.0001 || profile.dodgeBank <= 0.0001) {
        state.dodge.active = false;
        saveProfile(profile);
        updateDodgeUi();
      } else {
        var stepUse = Math.min(dt, profile.dodgeBank, runDodgeCap - state.dodge.usedThisRun);
        profile.dodgeBank = Math.max(0, profile.dodgeBank - stepUse);
        state.dodge.usedThisRun = Math.min(runDodgeCap, state.dodge.usedThisRun + stepUse);
        state.dodge.saveAccum += stepUse;
        dodgeActive = true;

        if (state.dodge.usedThisRun >= runDodgeCap - 0.0001) {
          state.dodge.usedThisRun = runDodgeCap;
          state.dodge.active = false;
          saveProfile(profile);
          showBanner('本局避障已达上限（' + runDodgeCap + 's）', '下局可继续使用库存余额', '#FFD23C', 1.2);
          updateDodgeUi();
        } else if (profile.dodgeBank <= 0.0001) {
          profile.dodgeBank = 0;
          state.dodge.active = false;
          saveProfile(profile);
          showBanner('避障余额已耗尽', '回主页看广告可充能 +' + DODGE_BANK_ADD + 's', '#FF8C24', 1.2);
          updateDodgeUi();
        } else if (state.dodge.saveAccum >= 0.8) {
          state.dodge.saveAccum = 0;
          saveProfile(profile);
          updateDodgeUi();
        }
      }
    }

    if (kx !== 0 || ky !== 0) {
      inp.targetActive = false;
      var kLen = Math.hypot(kx, ky) || 1;
      desiredVx = (kx / kLen) * vmax;
      desiredVy = (ky / kLen) * vmax;
      hasCommand = true;
    } else if (inp.targetActive) {
      var dx = inp.targetX - p.x;
      var dy = inp.targetY - p.y;
      var dist = Math.hypot(dx, dy);
      if (dist <= TAP_CTRL.arriveRadius) {
        if (!inp.pointerDown && !dodgeActive) {
          // Arrive complete: clear target and stop cleanly
          clearTargetAndStopOnly(false);
          return;
        }
        if (!inp.pointerDown) {
          inp.targetActive = false;
        }
        // Holding pointer within arrive radius: brake cleanly to 0 without dropping target
        desiredVx = 0;
        desiredVy = 0;
      } else {
        var nx = dx / dist;
        var ny = dy / dist;
        var desiredSpeed = tapTargetSpeed(dist, vmax);
        desiredVx = nx * desiredSpeed;
        desiredVy = ny * desiredSpeed;
        hasCommand = true;
      }
    }

    // Auto-dodge steering correction (ONLY movement vector, zero combat/firepower boost!)
    if (dodgeActive) {
      var av = computeAutoDodgeVector();
      var avMag = Math.hypot(av.x, av.y);
      if (hasCommand) {
        if (avMag > 0.08) {
          var cmdSpeed = Math.hypot(desiredVx, desiredVy) || vmax;
          var mixX = (desiredVx / (cmdSpeed || 1)) + av.x * 1.15;
          var mixY = (desiredVy / (cmdSpeed || 1)) + av.y * 1.15;
          var mixLen = Math.hypot(mixX, mixY) || 1;
          desiredVx = (mixX / mixLen) * Math.max(cmdSpeed, vmax * 0.88);
          desiredVy = (mixY / mixLen) * Math.max(cmdSpeed, vmax * 0.88);
        }
      } else {
        // No manual target: safely roam / maintain distance from nearest threats
        if (avMag > 0.05) {
          var avNx = av.x / avMag;
          var avNy = av.y / avMag;
          // Add slight tangential drift so player circles smoothly instead of vibrating
          var driftX = avNx + (-avNy) * 0.25;
          var driftY = avNy + avNx * 0.25;
          var dLen = Math.hypot(driftX, driftY) || 1;
          desiredVx = (driftX / dLen) * vmax * clamp(0.65 + avMag * 0.25, 0.65, 1.0);
          desiredVy = (driftY / dLen) * vmax * clamp(0.65 + avMag * 0.25, 0.65, 1.0);
          hasCommand = true;
        } else {
          // Gentle patrol toward arena center when far from center
          var toCx = W * 0.5 - p.x;
          var toCy = H * 0.52 - p.y;
          var cDist = Math.hypot(toCx, toCy);
          if (cDist > 110) {
            desiredVx = (toCx / cDist) * vmax * 0.45;
            desiredVy = (toCy / cDist) * vmax * 0.45;
            hasCommand = true;
          }
        }
      }
    }

    var isReversing = steerPlayerVelocity(p, desiredVx, desiredVy, hasCommand, dt);

    // Smooth facing angle via vendor/spring.js dampAngle while moving
    if (hasCommand) {
      var targetAng = Math.atan2(desiredVy, desiredVx);
      if (window.SPRING && window.SPRING.dampAngle) {
        window.SPRING.dampAngle(p, 'faceAngle', targetAng, isReversing ? 0.022 : 0.045, dt);
      } else {
        p.faceAngle = targetAng;
      }
      p.faceX = Math.cos(p.faceAngle);
      p.faceY = Math.sin(p.faceAngle);
    }

    var movedDist = Math.hypot(p.vx * dt, p.vy * dt);
    if (movedDist > 0.001) {
      p.x = clamp(p.x + p.vx * dt, p.radius + 4, W - p.radius - 4);
      p.y = clamp(p.y + p.vy * dt, p.radius + 4, H - p.radius - 4);

      // Speed trail when speed stacks >= 2 (§7.2, governed by unified VFX pipeline)
      var spdStacks = (state.buffs.light_frame || 0) + (state.buffs.mag_sprint || 0) + (state.buffs.gale_burst || 0);
      if (getParticleBudget().trailsEnabled && (spdStacks >= 2 || (state.character === 'gale' && spdStacks >= 1))) {
        p.trailTimer -= dt;
        if (p.trailTimer <= 0) {
          p.trailTimer = 0.045;
          var tr = trailPool.alloc();
          if (tr) {
            tr.x = p.x; tr.y = p.y; tr.r = p.radius * 0.85;
            tr.maxLife = 0.22; tr.life = 0.22;
            tr.color = '#2EE6C8';
          }
        }
      }

      // Giant >= 3 stacks: periodic stomp ripple while moving (§2)
      if (getSizeSteps() >= 3) {
        p.stompDist += movedDist;
        if (p.stompDist >= 75) {
          p.stompDist = 0;
          emitGiantStomp(false);
        }
      }
    }
  }

  function getEffectiveTimeScale() {
    // PURE readout (ROUND52 fix4, Codex re-review #2): this getter must not clear
    // the slow-mo window bounds as a side effect — state() calls it between
    // frames, and erasing the bounds there would rob mainLoop of the final
    // straddle frame's prorated overlap. Expired-window cleanup lives in
    // mainLoop, after the feed computation.
    var base = state.timeScale;
    if (state.juice.slowMoExpiresAtMs > 0 && performance.now() < state.juice.slowMoExpiresAtMs) {
      if (state.phase === 'playing' && !state.adPaused) {
        return base * state.juice.slowMoScale;
      }
    }
    return base;
  }

  function stepSimulation(dt) {
    if (state.phase !== 'playing' || state.adPaused || (state.onboarding && state.onboarding.open)) return;

    // Hitstop: brief time-dilation feel on big moments (§11.2)
    if (state.juice.hitstop > 0) {
      state.juice.hitstop = Math.max(0, state.juice.hitstop - dt);
      updateJuiceOnly(dt);
      return;
    }

    state.time += dt;

    // Survival victory at 180s (§2)
    if (state.time >= MATCH_DURATION) {
      state.time = MATCH_DURATION;
      enterEndPhase('won');
      return;
    }

    var p = state.player;
    var st = state.stats;

    // 0) Decay enemy hit-flash timers BEFORE any damage source runs in this frame (FINISH2-ORDER #7)
    // Ensures every damage path (bullets/slash/orbit/contact/splash) renders strictly <= 2 flash frames at 60fps.
    for (var fi = 0; fi < enemyPool.count; fi++) {
      var fe = enemyPool.items[fi];
      if (fe.flashTimer > 0) fe.flashTimer = Math.max(0, fe.flashTimer - dt);
    }

    // Player passive HP regen (overflows into vital shield when vital awakening active, ROUND4 §4.1)
    if (st.regen > 0 && (p.hp < p.maxHp || (state.awakenings.vital && p.shield < 30))) {
      healPlayer(st.regen * dt);
    }
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);

    // Dash cooldown, surge buff timer & first-run opening hint (paused automatically outside playing)
    if (!state.dash.dashing && state.dash.cooldownLeft > 0) {
      state.dash.cooldownLeft = Math.max(0, state.dash.cooldownLeft - dt);
      if (state.dash.cooldownLeft <= 0) {
        state.dash.readyPulseUntilMs = performance.now() + 380;
        updateDashUi();
      }
    }
    if (state.dash.surgeTimer > 0) {
      state.dash.surgeTimer = Math.max(0, state.dash.surgeTimer - dt);
      if (state.dash.surgeTimer <= 0 && state.dash.surgeActive) {
        state.dash.surgeActive = false;
        recalcStats(0);
        renderHudBuffs(null);
      }
    }
    if (state.dash.openingHintTimer > 0) {
      state.dash.openingHintTimer = Math.max(0, state.dash.openingHintTimer - dt);
      if (state.dash.openingHintTimer <= 0) {
        updateDashUi();
      }
    }

    // 1) Player movement (Tap-to-move Arrive + spring steering + WASD)
    var owlEnemy = findStepOwl();
    var stepOwl = owlEnemy && owlEnemy.owl;
    var owlId = owlEnemy && owlEnemy.id;
    var sampleFootstep = stepOwl && owlIsSampling(stepOwl);
    if (sampleFootstep) {
      var beforeX = p.x, beforeY = p.y;
    }
    updatePlayerMovement(dt);
    if (sampleFootstep && owlEnemy.id === owlId && owlEnemy.owl === stepOwl && stepOwl.move === 'listen') {
      stepOwl.distance += Math.hypot(p.x - beforeX, p.y - beforeY);
      stepOwl.samples++;
    }

    // 2) Spawn director
    updateDirector(dt);

    // 2a) ROUND 5.6b: dash teaching lesson progression (post-movement reads)
    updateTeachDash(dt);

    // 2b) ROUND 5.6: arena palette lerp toward the current act
    updateActPalette(dt);

    // 3) Auto-fire base weapon (脉冲发射器)
    p.fireCd -= dt;
    if (p.fireCd <= 0 && enemyPool.count > 0) {
      if (firePlayerVolley(false)) {
        p.fireCd = 1 / st.fireRate;
      }
    }

    // 3b) Independent weapon modules: w_bee + Stage B 8 gun-family weapons
    updateBeeWeapon(dt);
    updateStageBGunWeapons(dt);
    updateFireZones(dt);
    updateLightningArcs(dt);

    // 3c) Family awakenings & dual-family resonances runtime updates
    updateAwakenings(dt);
    updateResonances(dt);

    // 4) Halfmoon Slash melee weapon (w_halfmoon / arc_slash, ROUND4 §1.6)
    if (st.slash > 0) {
      var hmMods = getWeaponAffixMods('w_halfmoon');
      if (p.slashCd > 0) p.slashCd -= dt;
      if (p.slashCd <= 0 && findNearestEnemy(p.x, p.y, getHalfmoonRange(st.slash) + 18)) {
        p.slashCd = (1.35 / (1 + (st.slash - 1) * 0.12)) / hmMods.fireRateMul;
        performArcSlash(false);
      }
    }
    if (state.pendingSlashes.length > 0) {
      updatePendingSlashes(dt);
    }

    // 5) Rebuild Spatial Hash Grid for enemies
    gridClear();
    for (var gi = 0; gi < enemyPool.count; gi++) {
      var ge = enemyPool.items[gi];
      ge.buffedByPriest = false;
      gridInsert(gi, ge.x, ge.y);
    }

    // 6) Priest aura pass (radius 120 buffs nearby allies +30% speed/dmg, §3)
    for (var pi = 0; pi < enemyPool.count; pi++) {
      var pe = enemyPool.items[pi];
      if (pe.type !== 'priest') continue;
      for (var pj = 0; pj < enemyPool.count; pj++) {
        if (pi === pj) continue;
        var ally = enemyPool.items[pj];
        var adx = ally.x - pe.x;
        var ady = ally.y - pe.y;
        if (adx * adx + ady * ady <= 120 * 120) {
          ally.buffedByPriest = true;
        }
      }
    }

    // 7) Update Deployables (Nailturret, Moneytree, Stage C Buildings) & Stage C Weapons
    updateDeployables(dt);
    updateStageCWeapons(dt);

    // 8) Update Satellite Knives (w_satellite / orbit_blade, ROUND4 §1.6: radius maps player speed 40->85px)
    if (st.orbit > 0) {
      var satStacks = (state.weapons.w_satellite && state.weapons.w_satellite.stacks) || st.orbit;
      var satMods = getWeaponAffixMods('w_satellite');
      p.orbitAngle += dt * 4.6 * satMods.fireRateMul;
      var pSpd = Math.hypot(p.vx, p.vy);
      var vmax = Math.max(1, getEffectiveVmax());
      var speedFrac = clamp(pSpd / vmax, 0, 1);
      var targetOrbR = Math.max(40 + 45 * speedFrac, p.radius + 14);
      p.orbitRadius += (targetOrbR - p.orbitRadius) * Math.min(1, dt * 8.5);
      var orbR = p.orbitRadius;
      state.weaponFx.satelliteRadius = Number(orbR.toFixed(1));
      var orbBaseDmg = st.damage * 0.85 * getWeaponStackDmgMul(satStacks) * satMods.staticDmgMul;
      var satCritChance = clamp(st.critChance + satMods.extraCrit, 0, 0.95);
      var satHitCd = 0.22 / satMods.fireRateMul;

      for (var oi = 0; oi < st.orbit; oi++) {
        var oa = p.orbitAngle + (oi * Math.PI * 2) / st.orbit;
        var ox = p.x + Math.cos(oa) * orbR;
        var oy = p.y + Math.sin(oa) * orbR;
        // Check nearby enemies via spatial grid
        var ocx = clamp(Math.floor(ox / GRID_CELL), 0, GRID_COLS - 1);
        var ocy = clamp(Math.floor(oy / GRID_CELL), 0, GRID_ROWS - 1);
        for (var gy = Math.max(0, ocy - 1); gy <= Math.min(GRID_ROWS - 1, ocy + 1); gy++) {
          for (var gx = Math.max(0, ocx - 1); gx <= Math.min(GRID_COLS - 1, ocx + 1); gx++) {
            var cell = gy * GRID_COLS + gx;
            var cnt = gridCounts[cell];
            var base = cell * GRID_CAP;
            for (var k = 0; k < cnt; k++) {
              var eIdx = gridBuckets[base + k];
              if (eIdx >= enemyPool.count) continue;
              var oe = enemyPool.items[eIdx];
              if (oe.orbitHitCd > 0) continue;
              var odx = oe.x - ox;
              var ody = oe.y - oy;
              var hitR = 15 + oe.radius;
              if (odx * odx + ody * ody <= hitR * hitR) {
                oe.orbitHitCd = satHitCd;
                var od = Math.hypot(oe.x - p.x, oe.y - p.y) || 1;
                var satCrit = satCritChance > 0 && simRng() < satCritChance;
                var satDmg = satCrit ? orbBaseDmg * st.critMul : orbBaseDmg;
                damageEnemy(eIdx, satDmg, satCrit, ((oe.x - p.x) / od) * st.knockback * 1.15, ((oe.y - p.y) / od) * st.knockback * 1.15, { weaponId: 'w_satellite' });
              }
            }
          }
        }
      }
    }

    // 9) Update Enemies (AI, flanking, separation, giant contact, player collision)
    var lizardEnemy = findShadeLizard();
    var lizardId = lizardEnemy && lizardEnemy.id;
    var antelopeEnemy = findWindAntelope();
    var antelopeId = antelopeEnemy && antelopeEnemy.id;
    var secondHeartBefore = !!state.rareFx.secondHeartUsed;
    updateEnemies(dt);
    resolveFurnacePulses();
    resolveOwlBeat(owlEnemy, owlId);
    resolveShadeLizardGaze(lizardEnemy, lizardId, secondHeartBefore);
    resolveWindAntelopeStamp(antelopeEnemy, antelopeId, secondHeartBefore);

    // 9b) ROUND 5.12a: miner ground-strike telegraphs tick & detonate
    updateGroundHazards(dt);

    // 10) Update Player Bullets (spatial grid collision)
    updatePlayerBullets(dt);

    // 11) Update Enemy Bullets (Magenta only)
    updateEnemyBullets(dt);

    // 12) Update Gems (magnetized acceleration, no teleporting, §7.1)
    updateGems(dt);

    // 13) Update VFX & Audio Intensity
    updateJuiceOnly(dt);
    AudioEngine.updateIntensity(state.time, enemyPool.count, p.hp / p.maxHp);
  }

  function findNearestLivingBuilding(kind, x, y, maxRange) {
    var best = null;
    var bestD2 = maxRange * maxRange;
    for (var i = 0; i < deployPool.count; i++) {
      var d = deployPool.items[i];
      if (d.kind !== kind || d.hp <= 0) continue;
      var dx = d.x - x;
      var dy = d.y - y;
      var d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = d;
      }
    }
    return best;
  }

  // ROUND 5.12a: miner ground strikes — a telegraphed circle painted on the
  // player's current ground; when its countdown ends it detonates once.
  // Player-only damage (the bomber owns friendly fire); dash i-frames and
  // the post-hit invulnerability window are honored by hurtPlayer itself.
  function spawnGroundHazard(x, y, dt) {
    var hz = hazardPool.alloc();
    if (!hz) return false;
    hz.x = clamp(x, 44, W - 44);
    hz.y = clamp(y, 100, H - 44);
    hz.r = 64;
    hz.total = 1.15;
    hz.timer = hz.total + dt; // Offset the hazard tick in this same update.
    hz.dmg = 12;
    return true;
  }

  function updateGroundHazards(dt) {
    var p = state.player;
    for (var i = hazardPool.count - 1; i >= 0; i--) {
      var hz = hazardPool.items[i];
      hz.timer -= dt;
      if (hz.timer > 0) continue;
      var hx = hz.x, hy = hz.y, hr = hz.r, hd = hz.dmg;
      hazardPool.freeAt(i);
      state.monsterFx.minerStrikes++;
      spawnRingFx(hx, hy, hr, '#FF4030', 0.30, 6, 'ring');
      spawnParticles(hx, hy, 8, '#FF7A36', 60, 200, 3, 6, { decorative: true });
      AudioEngine.playSfx('explosion', 3, { rand: fxRng() });
      addTrauma(0.12);
      if (Math.hypot(p.x - hx, p.y - hy) <= hr + p.radius * 0.5) {
        if (p.invuln <= 0) state.monsterFx.minerHits++;
        hurtPlayer(hd);
      }
    }
  }

  function enterBossPhase2(e) {
    e.bossPhase = 2;
    var bossDef = BOSS_BY_ID[e.bossId];
    var title = '巨像暴走 · 二阶段';
    var sub = e.bossForm === 'charge' ? '连环冲锋启动' : (e.bossForm === 'barrage' ? '双环弹幕启动' :
      (state.runIndex === 1 ? '冲锋突袭启动' : '冲锋 + 环形洋红弹幕'));
    if (e.spider) {
      e.spider.bands = null;
      e.spider.nextWeave = bossDef.phase2WeaveDelay;
      title = '织隙蛛 · 二阶段';
      sub = '双线交织 · 向斜角走';
    } else if (e.snail) {
      openFurnace(e, bossDef.initialOpen);
      e.snail.resetAt = state.time;
      title = '炉体漏压';
      sub = '出圈后趁亮芯回攻';
    } else if (e.owl) {
      cancelOwlGroup(e);
      e.owl.nextGroup = bossDef.restartDelay;
      e.owl.resetAt = state.time;
      title = '双听';
      sub = '停两拍，中间换位';
    } else if (e.lizard) {
      cancelLizardGaze(e, 'phase2');
      e.lizard.nextGroup = bossDef.restartDelay;
      e.lizard.resetAt = state.time;
      title = '双眼返照';
      sub = '走进两影重叠处';
    } else if (e.antelope) {
      cancelAntelopeStamp(e, 'phase2');
      e.antelope.nextGroup = bossDef.restartDelay;
      e.antelope.resetAt = state.time;
      title = '折旗';
      sub = '改朝白箭走';
    }
    addTrauma(0.40);
    spawnRingFx(e.x, e.y, 140, bossDef.phase2Color, 0.42, 6, 'ring');
    showBanner(title, sub, bossDef.phase2Color, 1.5);
    // 5.11 phase change: extend the existing wall-clock slow-mo window.
    var now = performance.now();
    var juice = state.juice;
    var deadline = now + 250;
    juice.slowMoStartMs = now;
    if (juice.slowMoExpiresAtMs > now) {
      juice.slowMoExpiresAtMs = Math.max(juice.slowMoExpiresAtMs, deadline);
      juice.slowMoScale = Math.min(juice.slowMoScale, 0.3);
    } else {
      juice.slowMoExpiresAtMs = deadline;
      juice.slowMoScale = 0.3;
    }
    juice.slowMoTimer = Math.max(0, (juice.slowMoExpiresAtMs - now) / 1000);
    state.bossEvent.phase2SlowMo++;
  }

  function updateSpiderWeave(e, dt, p) {
    var spider = e.spider;
    spider.nextWeave -= dt;
    if (spider.bands) {
      spider.bands.remaining -= dt;
      return;
    }
    if (spider.nextWeave > 1e-9) return;

    var cfg = BOSS_BY_ID[e.bossId];
    var crossed = e.bossPhase === 2;
    spider.bands = {
      x: crossed || !spider.nextHorizontal ? p.x : null,
      y: crossed || spider.nextHorizontal ? p.y : null,
      halfWidth: e.radius * 0.5,
      remaining: cfg.weaveDuration
    };
    if (!crossed) spider.nextHorizontal = !spider.nextHorizontal;
    spider.nextWeave += cfg.bandIntervalByTier[Math.min(3, state.runIndex) - 1];
    AudioEngine.playSfx('loomPluck', 1);
  }

  function strikeSpiderBands(e, p) {
    var bands = e.spider.bands;
    if (!bands || bands.remaining > 1e-9) return;
    e.spider.bands = null;
    state.bossEvent.bandStrikes++;
    var reach = bands.halfWidth + p.radius;
    if ((bands.x !== null && Math.abs(p.x - bands.x) <= reach) ||
        (bands.y !== null && Math.abs(p.y - bands.y) <= reach)) {
      state.bossEvent.bandHits++;
      hurtPlayer(BOSS_BY_ID[e.bossId].bandDamageByTier[Math.min(3, state.runIndex) - 1]);
    }
  }

  function furnaceIsClosed(e) {
    return e.snail && e.unbalanceTimer <= 0 && !e.snail.paused &&
      (e.snail.move === 'closed' || e.snail.move === 'ash');
  }

  function furnaceDamageMul(e) {
    return furnaceIsClosed(e) ? BOSS_BY_ID[e.bossId].closedDamageMul : 1;
  }

  function openFurnace(e, duration) {
    e.snail.move = 'open';
    e.snail.remaining = duration;
    e.snail.pulse = null;
    state.hudDirty = true;
  }

  // Test actual point targets with the regular steering, including arrival
  // braking and the player's current velocity. Each ray ends at a legal edge.
  function findFurnaceExit(p, x, y, radius, duration) {
    var pad = p.radius + 4;
    var reach = radius + p.radius;
    var vmax = getEffectiveVmax();
    var away = Math.atan2(p.y - y, p.x - x);
    var frameCount = Math.round(duration / FIXED_DT);
    for (var i = 0; i < 24; i++) {
      var angle = away + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 12;
      var dx = Math.cos(angle), dy = Math.sin(angle);
      var edgeX = Math.abs(dx) < 1e-9 ? Infinity : ((dx > 0 ? W - pad : pad) - p.x) / dx;
      var edgeY = Math.abs(dy) < 1e-9 ? Infinity : ((dy > 0 ? H - pad : pad) - p.y) / dy;
      var edgeDistance = Math.min(edgeX, edgeY);
      if (edgeDistance <= TAP_CTRL.stopTapRadius || !isFinite(edgeDistance)) continue;
      var tx = p.x + dx * edgeDistance, ty = p.y + dy * edgeDistance;
      var probe = { x: p.x, y: p.y, vx: p.vx, vy: p.vy, __damp: Object.assign({}, p.__damp) };
      for (var frame = 0; frame < frameCount; frame++) {
        var rx = tx - probe.x, ry = ty - probe.y;
        var dist = Math.hypot(rx, ry);
        if (dist <= TAP_CTRL.arriveRadius) break;
        var speed = tapTargetSpeed(dist, vmax);
        steerPlayerVelocity(probe, (rx / dist) * speed, (ry / dist) * speed, true, FIXED_DT);
        probe.x = clamp(probe.x + probe.vx * FIXED_DT, pad, W - pad);
        probe.y = clamp(probe.y + probe.vy * FIXED_DT, pad, H - pad);
      }
      if (Math.hypot(probe.x - x, probe.y - y) > reach + 1e-9) return { x: tx, y: ty };
    }
    return null;
  }

  function updateFurnace(e, dt, p) {
    var snail = e.snail;
    if (snail.resetAt === state.time) return;
    snail.remaining = Math.max(0, snail.remaining - dt);
    if (snail.remaining > 1e-9) return;
    var cfg = BOSS_BY_ID[e.bossId];
    if (snail.move === 'open') {
      snail.move = 'latch';
      snail.remaining = cfg.latchDuration;
      AudioEngine.playSfx('furnaceLatch', 1);
    } else if (snail.move === 'latch') {
      snail.move = 'closed';
      snail.remaining = cfg.closedDuration - cfg.ashWindup;
    } else if (snail.move === 'closed') {
      var exit = findFurnaceExit(p, e.x, e.y, cfg.ashRadius, cfg.ashWindup);
      if (!exit) {
        state.bossEvent.ashSkips++;
        openFurnace(e, cfg.openByPhase[e.bossPhase - 1]);
        return;
      }
      snail.move = 'ash';
      snail.remaining = cfg.ashWindup;
      snail.pulse = { uid: e.id, x: e.x, y: e.y, radius: cfg.ashRadius, exitX: exit.x, exitY: exit.y };
    }
    state.hudDirty = true;
  }

  function resolveFurnacePulses() {
    if (state.bossId !== 'furnace_snail') return;
    var p = state.player;
    for (var i = 0; i < enemyPool.count && state.phase === 'playing'; i++) {
      var e = enemyPool.items[i];
      var snail = e.snail;
      var pulse = snail && snail.pulse;
      if (!pulse || pulse.uid !== e.id || e.hp <= 0 || snail.paused || e.unbalanceTimer > 0 || snail.remaining > 1e-9) continue;
      var cfg = BOSS_BY_ID[e.bossId];
      var hit = Math.hypot(p.x - pulse.x, p.y - pulse.y) <= pulse.radius + p.radius + 1e-9;
      var leak = e.bossPhase === 2 && !hit;
      openFurnace(e, cfg.openByPhase[e.bossPhase - 1] + (leak ? cfg.leakBonus : 0));
      AudioEngine.playSfx('furnaceAsh', 1);
      state.bossEvent.ashStrikes++;
      if (leak) {
        state.bossEvent.pressureLeaks++;
        AudioEngine.playSfx('furnaceLeak', 1);
      }
      if (hit) {
        state.bossEvent.ashHits++;
        state.bossEvent.ashHpLost += hurtPlayer(cfg.ashDamageByTier[Math.min(3, state.runIndex) - 1]) || 0;
      }
    }
  }

  function cancelFurnacePulses() {
    if (state.bossId !== 'furnace_snail') return;
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      if (e.snail && e.snail.pulse) openFurnace(e, BOSS_BY_ID[e.bossId].openByPhase[e.bossPhase - 1]);
    }
  }

  function findStepOwl() {
    if (state.bossId !== 'step_owl' || state.bossEvent.entranceAt < 0) return null;
    for (var i = enemyPool.count - 1; i >= 0; i--) {
      if (enemyPool.items[i].owl) return enemyPool.items[i];
    }
    return null;
  }

  function owlIsSampling(owl) {
    return owl.move === 'listen' && owl.remaining <= BOSS_BY_ID.step_owl.sampleWindow + 1e-9;
  }

  function owlExceededBudget(owl) {
    return owl.distance > BOSS_BY_ID.step_owl.stepBudget + 1e-9;
  }

  function setOwlBeat(owl, move, beat, remaining) {
    owl.move = move;
    owl.beat = beat;
    owl.remaining = remaining;
    owl.distance = 0;
    owl.samples = 0;
    state.hudDirty = true;
    if (move === 'listen') AudioEngine.playSfx('owlWhistle', 1);
  }

  function cancelOwlGroup(e) {
    var owl = e && e.owl;
    if (!owl || owl.move === 'idle') return;
    state.bossEvent.owlCancels++;
    owl.nextGroup = Math.max(owl.nextGroup, BOSS_BY_ID.step_owl.restartDelay);
    setOwlBeat(owl, 'idle', 0, 0);
  }

  function updateStepOwl(e, dt) {
    var owl = e.owl;
    if (owl.resetAt === state.time) return;
    var cfg = BOSS_BY_ID.step_owl;
    owl.nextGroup -= dt;
    if (owl.move === 'idle') {
      if (owl.nextGroup > 1e-9) return;
      owl.nextGroup = cfg.groupIntervalByTier[Math.min(3, state.runIndex) - 1];
      setOwlBeat(owl, 'listen', 1, cfg.windup);
    } else {
      var wasSampling = owlIsSampling(owl);
      owl.remaining = Math.max(0, owl.remaining - dt);
      if (owl.move === 'gap' && owl.remaining <= 1e-9) setOwlBeat(owl, 'listen', 2, cfg.windup);
      if (wasSampling !== owlIsSampling(owl)) state.hudDirty = true;
    }
  }

  function resolveOwlBeat(e, id) {
    if (!e || state.phase !== 'playing' || e.id !== id || e.hp <= 0 || !e.owl) return;
    var owl = e.owl;
    if (owl.move !== 'listen' || owl.remaining > 1e-9 || e.unbalanceTimer > 0 || findStepOwl() !== e) return;
    if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) {
      enterBossPhase2(e);
      return;
    }
    var cfg = BOSS_BY_ID.step_owl;
    var hit = owlExceededBudget(owl);
    // Consume the beat before damage can end the run or trigger a revive.
    if (e.bossPhase === 2 && owl.beat === 1) setOwlBeat(owl, 'gap', 2, cfg.gap);
    else setOwlBeat(owl, 'idle', 0, 0);
    state.bossEvent.owlStrikes++;
    if (hit) {
      state.bossEvent.owlHits++;
      state.bossEvent.owlHpLost += hurtPlayer(cfg.beatDamageByTier[Math.min(3, state.runIndex) - 1]) || 0;
    }
  }

  var SHADE_LIZARD_DIRS = [
    [0, -1],
    [Math.SQRT1_2, -Math.SQRT1_2],
    [1, 0],
    [Math.SQRT1_2, Math.SQRT1_2],
    [0, 1],
    [-Math.SQRT1_2, Math.SQRT1_2],
    [-1, 0],
    [-Math.SQRT1_2, -Math.SQRT1_2]
  ];

  function findShadeLizard() {
    if (state.bossId !== 'shade_lizard' || state.bossEvent.entranceAt < 0) return null;
    for (var i = enemyPool.count - 1; i >= 0; i--) {
      if (enemyPool.items[i].lizard) return enemyPool.items[i];
    }
    return null;
  }

  function inShadeArena(pt) {
    return pt.x >= 0 && pt.x <= W && pt.y >= 0 && pt.y <= H;
  }

  function buildShadeSource(O, A, B) {
    var cx = (A.x + B.x) * 0.5, cy = (A.y + B.y) * 0.5;
    var ux = B.x - A.x, uy = B.y - A.y;
    var uLen = Math.hypot(ux, uy);
    if (uLen < 1e-6) return null;
    var nsx = -uy / uLen, nsy = ux / uLen;
    var dotS = nsx * (cx - O.x) + nsy * (cy - O.y);
    if (Math.abs(dotS) < 1e-6) return null;
    if (dotS < 0) { nsx = -nsx; nsy = -nsy; }

    var rax = A.x - O.x, ray = A.y - O.y;
    var raLen = Math.hypot(rax, ray);
    if (raLen < 1e-6) return null;
    var nax = -ray / raLen, nay = rax / raLen;
    if (nax * (B.x - A.x) + nay * (B.y - A.y) < 0) { nax = -nax; nay = -nay; }

    var rbx = B.x - O.x, rby = B.y - O.y;
    var rbLen = Math.hypot(rbx, rby);
    if (rbLen < 1e-6) return null;
    var nbx = -rby / rbLen, nby = rbx / rbLen;
    if (nbx * (A.x - B.x) + nby * (A.y - B.y) < 0) { nbx = -nbx; nby = -nby; }

    return {
      x: O.x,
      y: O.y,
      planes: [
        { nx: nsx, ny: nsy, d: nsx * cx + nsy * cy },
        { nx: nax, ny: nay, d: nax * A.x + nay * A.y },
        { nx: nbx, ny: nby, d: nbx * B.x + nby * B.y }
      ]
    };
  }

  function shadeSourceClearance(src, px, py) {
    var pls = src.planes;
    var d0 = pls[0].nx * px + pls[0].ny * py - pls[0].d;
    var d1 = pls[1].nx * px + pls[1].ny * py - pls[1].d;
    var d2 = pls[2].nx * px + pls[2].ny * py - pls[2].d;
    return Math.min(d0, d1, d2);
  }

  function shadeSourcesMinClearance(sources, px, py) {
    var best = Infinity;
    for (var i = 0; i < sources.length; i++) {
      var c = shadeSourceClearance(sources[i], px, py);
      if (c < best) best = c;
    }
    return best;
  }

  function shadeLizardOcclusionCount(cast, px, py, radius) {
    if (!cast || !cast.sources) return 0;
    var count = 0;
    for (var i = 0; i < cast.sources.length; i++) {
      if (shadeSourceClearance(cast.sources[i], px, py) >= radius - 1e-9) count++;
    }
    return count;
  }

  function clipPolyHalfPlane(poly, nx, ny, rhs) {
    if (!poly || poly.length === 0) return [];
    var out = [];
    var n = poly.length;
    var prev = poly[n - 1];
    var prevVal = nx * prev.x + ny * prev.y - rhs;
    for (var i = 0; i < n; i++) {
      var cur = poly[i];
      var curVal = nx * cur.x + ny * cur.y - rhs;
      var curIn = curVal >= -1e-9;
      var prevIn = prevVal >= -1e-9;
      if (curIn !== prevIn) {
        var denom = prevVal - curVal;
        var t = Math.abs(denom) > 1e-12 ? prevVal / denom : 0;
        out.push({ x: prev.x + (cur.x - prev.x) * t, y: prev.y + (cur.y - prev.y) * t });
      }
      if (curIn) out.push(cur);
      prev = cur;
      prevVal = curVal;
    }
    return out;
  }

  function clipPolyBySource(rect, src, offset) {
    var poly = rect;
    for (var i = 0; i < src.planes.length && poly.length > 0; i++) {
      var pl = src.planes[i];
      poly = clipPolyHalfPlane(poly, pl.nx, pl.ny, pl.d + offset);
    }
    return poly;
  }

  function shadeStepBlocked(prevX, prevY, curX, curY, e, bossContactR, hazards, allowBossStationary) {
    var moved = Math.hypot(curX - prevX, curY - prevY) > 1e-6;
    var prevBossD = Math.hypot(prevX - e.x, prevY - e.y);
    var curBossD = Math.hypot(curX - e.x, curY - e.y);
    if (prevBossD >= bossContactR) {
      if (curBossD < bossContactR - 1e-6) return true;
    } else if ((!allowBossStationary || moved) && curBossD <= prevBossD + 1e-4) {
      return true;
    }
    for (var hk = 0; hk < hazards.length; hk++) {
      var hz = hazards[hk];
      var prevHzD = Math.hypot(prevX - hz.x, prevY - hz.y);
      var curHzD = Math.hypot(curX - hz.x, curY - hz.y);
      if (prevHzD > hz.reach + 1e-6) {
        if (curHzD <= hz.reach + 1e-6) return true;
      } else if (curHzD <= prevHzD + 1e-4) {
        return true;
      }
    }
    return false;
  }

  function verifyShadeSpotReachable(e, p, sources, S, duration, cfg) {
    var pad = p.radius + 4;
    if (S.x < pad - 1e-9 || S.x > W - pad + 1e-9 || S.y < pad - 1e-9 || S.y > H - pad + 1e-9) return null;
    var reqClear = p.radius + cfg.safetyMargin;
    if (shadeSourcesMinClearance(sources, S.x, S.y) < reqClear - 1e-9) return null;

    var bossContactR = e.radius + p.radius - 1.5;
    if (Math.hypot(S.x - e.x, S.y - e.y) < bossContactR + 1e-6) return null;

    var hazards = [];
    for (var hi = 0; hi < hazardPool.count; hi++) {
      var hz = hazardPool.items[hi];
      var reach = hz.r + p.radius * 0.5;
      if (Math.hypot(S.x - hz.x, S.y - hz.y) <= reach + 1e-6) return null;
      hazards.push({ x: hz.x, y: hz.y, reach: reach });
    }

    var vmax = Math.min(getEffectiveVmax(), cfg.verifySpeedCap);
    var totalFrames = Math.round(duration / FIXED_DT);
    var readFrames = Math.round(cfg.readBuffer / FIXED_DT);
    var probe = { x: p.x, y: p.y, vx: p.vx, vy: p.vy, __damp: Object.assign({}, p.__damp) };

    var inp = state.input;
    var k = inp.keys;
    var kx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    var ky = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
    var readTargetActive = inp.targetActive && kx === 0 && ky === 0;
    var readTx = inp.targetX, readTy = inp.targetY, readPointerDown = inp.pointerDown;
    var dashRem = state.dash.dashing ? state.dash.timer : 0;
    var dashDirX = state.dash.dirX, dashDirY = state.dash.dirY;
    var dashSpeed = DASH_CONFIG.distance / DASH_CONFIG.duration;

    for (var rf = 0; rf < readFrames; rf++) {
      var prevRx = probe.x, prevRy = probe.y;
      if (dashRem > 0) {
        var stepDt = Math.min(FIXED_DT, dashRem);
        probe.vx = dashDirX * dashSpeed;
        probe.vy = dashDirY * dashSpeed;
        probe.__damp.velocity_vx = 0;
        probe.__damp.velocity_vy = 0;
        probe.x = clamp(probe.x + probe.vx * stepDt, pad, W - pad);
        probe.y = clamp(probe.y + probe.vy * stepDt, pad, H - pad);
        dashRem -= FIXED_DT;
        if (dashRem <= 0) {
          if (kx === 0 && ky === 0 && !readTargetActive) { probe.vx = 0; probe.vy = 0; }
          else { probe.vx = dashDirX * vmax; probe.vy = dashDirY * vmax; }
        }
      } else {
        var rvx = 0, rvy = 0, rHas = false;
        var arrivedStop = false;
        if (kx !== 0 || ky !== 0) {
          var kLen = Math.hypot(kx, ky) || 1;
          rvx = (kx / kLen) * vmax;
          rvy = (ky / kLen) * vmax;
          rHas = true;
        } else if (readTargetActive) {
          var rdx = readTx - probe.x, rdy = readTy - probe.y;
          var rDist = Math.hypot(rdx, rdy);
          if (rDist <= TAP_CTRL.arriveRadius) {
            if (!readPointerDown) {
              readTargetActive = false;
              probe.vx = 0; probe.vy = 0;
              probe.__damp.velocity_vx = 0; probe.__damp.velocity_vy = 0;
              arrivedStop = true;
            }
          } else {
            var rSpd = tapTargetSpeed(rDist, vmax);
            rvx = (rdx / rDist) * rSpd;
            rvy = (rdy / rDist) * rSpd;
            rHas = true;
          }
        }
        if (!arrivedStop) {
          steerPlayerVelocity(probe, rvx, rvy, rHas, FIXED_DT);
          if (Math.hypot(probe.vx * FIXED_DT, probe.vy * FIXED_DT) > 0.001) {
            probe.x = clamp(probe.x + probe.vx * FIXED_DT, pad, W - pad);
            probe.y = clamp(probe.y + probe.vy * FIXED_DT, pad, H - pad);
          }
        }
      }
      if (shadeStepBlocked(prevRx, prevRy, probe.x, probe.y, e, bossContactR, hazards, true)) return null;
    }

    var tx = clamp(S.x, pad, W - pad);
    var ty = clamp(S.y, pad, H - pad);
    var tapDist = Math.hypot(tx - probe.x, ty - probe.y);
    var tapUsed = tapDist > TAP_CTRL.stopTapRadius;
    if (!tapUsed) {
      probe.vx = 0; probe.vy = 0;
      probe.__damp.velocity_vx = 0; probe.__damp.velocity_vy = 0;
    } else {
      var moving = true;
      for (var mf = readFrames; mf < totalFrames && moving; mf++) {
        var prevMx = probe.x, prevMy = probe.y;
        var mdx = tx - probe.x, mdy = ty - probe.y;
        var mDist = Math.hypot(mdx, mdy);
        if (mDist <= TAP_CTRL.arriveRadius) {
          probe.vx = 0; probe.vy = 0;
          probe.__damp.velocity_vx = 0; probe.__damp.velocity_vy = 0;
          moving = false;
          break;
        }
        var mSpd = tapTargetSpeed(mDist, vmax);
        steerPlayerVelocity(probe, (mdx / mDist) * mSpd, (mdy / mDist) * mSpd, true, FIXED_DT);
        if (Math.hypot(probe.vx * FIXED_DT, probe.vy * FIXED_DT) > 0.001) {
          probe.x = clamp(probe.x + probe.vx * FIXED_DT, pad, W - pad);
          probe.y = clamp(probe.y + probe.vy * FIXED_DT, pad, H - pad);
        }
        if (shadeStepBlocked(prevMx, prevMy, probe.x, probe.y, e, bossContactR, hazards, false)) return null;
      }
    }

    if (Math.hypot(probe.x - e.x, probe.y - e.y) < bossContactR - 1e-6) return null;
    for (var hl = 0; hl < hazards.length; hl++) {
      if (Math.hypot(probe.x - hazards[hl].x, probe.y - hazards[hl].y) <= hazards[hl].reach + 1e-6) return null;
    }
    if (shadeSourcesMinClearance(sources, probe.x, probe.y) < reqClear - 1e-9) return null;
    return { tap: tapUsed ? { x: tx, y: ty } : null, arrived: { x: probe.x, y: probe.y } };
  }

  function findShadeLizardCandidate(e, p, dual, duration, cfg) {
    var O0 = { x: e.x, y: e.y };
    if (!inShadeArena(O0)) return null;
    var pad = p.radius + 4;
    var arenaRect = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
    var playRect = [{ x: pad, y: pad }, { x: W - pad, y: pad }, { x: W - pad, y: H - pad }, { x: pad, y: H - pad }];
    var fallbackInShade = null;

    for (var ri = 0; ri < cfg.candidateRadii.length; ri++) {
      var ringR = cfg.candidateRadii[ri];
      for (var di = 0; di < SHADE_LIZARD_DIRS.length; di++) {
        var dir = SHADE_LIZARD_DIRS[di];
        var S = { x: p.x + ringR * dir[0], y: p.y + ringR * dir[1] };
        if (S.x < pad - 1e-9 || S.x > W - pad + 1e-9 || S.y < pad - 1e-9 || S.y > H - pad + 1e-9) continue;
        var dx = S.x - O0.x, dy = S.y - O0.y;
        var distOS = Math.hypot(dx, dy);
        if (distOS < cfg.minEyeDist - 1e-9) continue;
        var nx = dx / distOS, ny = dy / distOS;
        var tx = -ny, ty = nx;
        var C = { x: S.x - cfg.screenOffset * nx, y: S.y - cfg.screenOffset * ny };
        var A = { x: C.x - cfg.screenHalfLen * tx, y: C.y - cfg.screenHalfLen * ty };
        var B = { x: C.x + cfg.screenHalfLen * tx, y: C.y + cfg.screenHalfLen * ty };
        if (!inShadeArena(A) || !inShadeArena(B)) continue;
        var src0 = buildShadeSource(O0, A, B);
        if (!src0) continue;

        var sides = dual ? [1, -1] : [0];
        for (var si = 0; si < sides.length; si++) {
          var side = sides[si];
          var sources = [src0];
          var altEye = null;
          if (dual) {
            altEye = {
              x: C.x - cfg.altBack * nx + side * cfg.altSide * tx,
              y: C.y - cfg.altBack * ny + side * cfg.altSide * ty
            };
            if (!inShadeArena(altEye)) continue;
            var src1 = buildShadeSource(altEye, A, B);
            if (!src1) continue;
            sources = [src0, src1];
          }
          var reach = verifyShadeSpotReachable(e, p, sources, S, duration, cfg);
          if (!reach) continue;

          var startLit = shadeSourcesMinClearance(sources, p.x, p.y) < p.radius - 1e-9;
          var buildCast = function () {
            var enriched = sources.map(function (src) {
              return {
                x: src.x, y: src.y, planes: src.planes,
                rawPoly: clipPolyBySource(arenaRect, src, 0),
                safePoly: clipPolyBySource(playRect, src, p.radius)
              };
            });
            var safePoly = enriched[0].safePoly;
            if (enriched.length > 1) safePoly = clipPolyBySource(safePoly, enriched[1], p.radius);
            return {
              uid: e.id,
              phase: e.bossPhase,
              dual: dual,
              fallback: false,
              duration: duration,
              radius: p.radius,
              startLit: startLit,
              eye: { x: O0.x, y: O0.y },
              altEye: altEye,
              screen: { cx: C.x, cy: C.y, ax: A.x, ay: A.y, bx: B.x, by: B.y, nx: nx, ny: ny, tx: tx, ty: ty },
              spot: { x: S.x, y: S.y, ring: ringR, dir: di },
              tap: reach.tap,
              sources: enriched,
              safePoly: safePoly
            };
          };
          if (startLit) return buildCast();
          if (!fallbackInShade) fallbackInShade = buildCast();
        }
      }
    }
    return fallbackInShade;
  }

  function selectShadeLizardCast(e, p) {
    var cfg = BOSS_BY_ID.shade_lizard;
    if (e.bossPhase === 2) {
      var dualCast = findShadeLizardCandidate(e, p, true, cfg.windupByPhase[1], cfg);
      if (dualCast) return dualCast;
      var singleCast = findShadeLizardCandidate(e, p, false, cfg.windupByPhase[0], cfg);
      if (singleCast) {
        singleCast.fallback = true;
        return singleCast;
      }
      return null;
    }
    return findShadeLizardCandidate(e, p, false, cfg.windupByPhase[0], cfg);
  }

  function cancelLizardGaze(e, reason) {
    var liz = e && e.lizard;
    if (!liz || liz.move === 'idle') return;
    state.bossEvent.lizardCancels++;
    state.bossEvent.lizardLastCancelReason = reason || '';
    liz.lastCancelReason = reason || '';
    liz.move = 'idle';
    liz.remaining = 0;
    liz.duration = 0;
    liz.cast = null;
    state.hudDirty = true;
  }

  function onLizardPlayerRadiusChanged() {
    var lizEnt = findShadeLizard();
    if (!lizEnt || !lizEnt.lizard) return;
    cancelLizardGaze(lizEnt, 'radius');
    lizEnt.lizard.nextGroup = Math.max(lizEnt.lizard.nextGroup, BOSS_BY_ID.shade_lizard.restartDelay);
  }

  function updateShadeLizard(e, dt, p) {
    var liz = e.lizard;
    if (liz.resetAt === state.time) return;
    var cfg = BOSS_BY_ID.shade_lizard;
    liz.nextGroup -= dt;
    if (liz.move === 'idle') {
      if (liz.nextGroup > 1e-9) return;
      liz.nextGroup = cfg.groupIntervalByTier[Math.min(3, state.runIndex) - 1];
      var cast = selectShadeLizardCast(e, p);
      if (!cast) {
        state.bossEvent.lizardSkips++;
        return;
      }
      liz.cast = cast;
      liz.move = 'gaze';
      liz.duration = cast.duration;
      liz.remaining = cast.duration;
      state.bossEvent.lizardCasts++;
      if (cast.fallback) state.bossEvent.lizardFallbacks++;
      state.hudDirty = true;
      AudioEngine.playSfx('lizardScrape', 1);
    } else {
      liz.remaining = Math.max(0, liz.remaining - dt);
    }
  }

  function resolveShadeLizardGaze(e, id, secondHeartBefore) {
    if (!e || state.phase !== 'playing' || e.id !== id || e.hp <= 0 || !e.lizard) return;
    if (!!state.rareFx.secondHeartUsed !== !!secondHeartBefore) return;
    var liz = e.lizard;
    var cast = liz.cast;
    if (liz.move !== 'gaze' || !cast || cast.uid !== e.id || liz.remaining > 1e-9 ||
        e.unbalanceTimer > 0 || findShadeLizard() !== e) return;
    if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) {
      enterBossPhase2(e);
      return;
    }
    var p = state.player;
    if (Math.abs(p.radius - cast.radius) > 1e-6) {
      cancelLizardGaze(e, 'radius');
      liz.nextGroup = Math.max(liz.nextGroup, BOSS_BY_ID.shade_lizard.restartDelay);
      return;
    }
    var cfg = BOSS_BY_ID.shade_lizard;
    var shaded = shadeLizardOcclusionCount(cast, p.x, p.y, p.radius);
    var hit = shaded < cast.sources.length;
    var eye = cast.eye, altEye = cast.altEye;
    // Consume the gaze before damage can end the run or trigger a revive.
    liz.move = 'idle';
    liz.remaining = 0;
    liz.duration = 0;
    liz.cast = null;
    liz.flashTimer = 0.18;
    state.hudDirty = true;
    spawnRingFx(eye.x, eye.y, 76, cfg.stroke, 0.22, 4, 'ring');
    if (altEye) spawnRingFx(altEye.x, altEye.y, 64, cfg.phase2Color, 0.22, 4, 'ring');
    state.bossEvent.lizardStrikes++;
    if (hit) {
      state.bossEvent.lizardHits++;
      state.bossEvent.lizardHpLost += hurtPlayer(cfg.gazeDamageByTier[Math.min(3, state.runIndex) - 1]) || 0;
    }
  }

  function snapshotShadeLizard(e) {
    var liz = e && e.lizard;
    if (!liz) return null;
    var cast = liz.cast;
    var p = state.player;
    var remFrames = liz.move === 'gaze' ? Math.max(0, Math.round(liz.remaining / FIXED_DT)) : 0;
    return {
      move: liz.move,
      phase: cast ? cast.phase : e.bossPhase,
      remaining: liz.remaining,
      remainingFrames: remFrames,
      duration: liz.duration,
      nextGroup: liz.nextGroup,
      dual: !!(cast && cast.dual),
      fallback: !!(cast && cast.fallback),
      lastCancelReason: liz.lastCancelReason || '',
      shadedSources: cast ? shadeLizardOcclusionCount(cast, p.x, p.y, p.radius) : 0,
      requiredSources: cast ? cast.sources.length : 0,
      cast: cast ? {
        uid: cast.uid,
        phase: cast.phase,
        dual: cast.dual,
        fallback: cast.fallback,
        duration: cast.duration,
        radius: cast.radius,
        startLit: cast.startLit,
        eye: { x: cast.eye.x, y: cast.eye.y },
        altEye: cast.altEye ? { x: cast.altEye.x, y: cast.altEye.y } : null,
        screen: Object.assign({}, cast.screen),
        spot: Object.assign({}, cast.spot),
        tap: cast.tap ? { x: cast.tap.x, y: cast.tap.y } : null,
        safePoly: cast.safePoly.map(function (pt) { return { x: pt.x, y: pt.y }; }),
        sources: cast.sources.map(function (src) {
          return {
            x: src.x, y: src.y,
            planes: src.planes.map(function (pl) { return { nx: pl.nx, ny: pl.ny, d: pl.d }; }),
            safePoly: src.safePoly.map(function (pt) { return { x: pt.x, y: pt.y }; })
          };
        })
      } : null
    };
  }

  var ANTELOPE_DIRS = [
    { key: 'N', label: '↑', x: 0, y: -1, angle: -Math.PI * 0.5 },
    { key: 'E', label: '→', x: 1, y: 0, angle: 0 },
    { key: 'S', label: '↓', x: 0, y: 1, angle: Math.PI * 0.5 },
    { key: 'W', label: '←', x: -1, y: 0, angle: Math.PI }
  ];

  function findWindAntelope() {
    if (state.bossId !== 'wind_antelope' || state.bossEvent.entranceAt < 0) return null;
    for (var i = enemyPool.count - 1; i >= 0; i--) {
      if (enemyPool.items[i].antelope) return enemyPool.items[i];
    }
    return null;
  }

  function windAntelopePlayerFace(p) {
    var fl = Math.hypot(p.faceX, p.faceY);
    if (fl > 1e-6) return { x: p.faceX / fl, y: p.faceY / fl };
    return { x: 0, y: -1 };
  }

  function windAntelopeIsAligned(cast, p) {
    if (!cast || !cast.arrows || !cast.arrows.length) return false;
    var f = windAntelopePlayerFace(p);
    var cosTol = BOSS_BY_ID.wind_antelope.cosTol;
    for (var i = 0; i < cast.arrows.length; i++) {
      var a = cast.arrows[i];
      if (f.x * a.x + f.y * a.y >= cosTol - 1e-9) return true;
    }
    return false;
  }

  function simulateAntelopeReadBuffer(p, cfg) {
    var pad = p.radius + 4;
    var vmax = Math.min(getEffectiveVmax(), cfg.verifySpeedCap);
    var readFrames = Math.round(cfg.readBuffer / FIXED_DT);
    var probe = {
      x: p.x, y: p.y, vx: p.vx, vy: p.vy,
      faceAngle: p.faceAngle, faceX: p.faceX, faceY: p.faceY,
      __damp: Object.assign({}, p.__damp)
    };
    var inp = state.input;
    var k = inp.keys;
    var kx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    var ky = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
    var readTargetActive = inp.targetActive && kx === 0 && ky === 0;
    var readTx = inp.targetX, readTy = inp.targetY, readPointerDown = inp.pointerDown;
    var dashRem = state.dash.dashing ? state.dash.timer : 0;
    var dashDirX = state.dash.dirX, dashDirY = state.dash.dirY;
    var dashSpeed = DASH_CONFIG.distance / DASH_CONFIG.duration;

    for (var rf = 0; rf < readFrames; rf++) {
      if (dashRem > 0) {
        var stepDt = Math.min(FIXED_DT, dashRem);
        probe.vx = dashDirX * dashSpeed;
        probe.vy = dashDirY * dashSpeed;
        probe.__damp.velocity_vx = 0;
        probe.__damp.velocity_vy = 0;
        probe.x = clamp(probe.x + probe.vx * stepDt, pad, W - pad);
        probe.y = clamp(probe.y + probe.vy * stepDt, pad, H - pad);
        dashRem -= FIXED_DT;
        if (dashRem <= 0) {
          if (kx === 0 && ky === 0 && !readTargetActive) { probe.vx = 0; probe.vy = 0; }
          else { probe.vx = dashDirX * vmax; probe.vy = dashDirY * vmax; }
        }
        continue;
      }
      var rvx = 0, rvy = 0, rHas = false;
      if (kx !== 0 || ky !== 0) {
        var kLen = Math.hypot(kx, ky) || 1;
        rvx = (kx / kLen) * vmax;
        rvy = (ky / kLen) * vmax;
        rHas = true;
      } else if (readTargetActive) {
        var rdx = readTx - probe.x, rdy = readTy - probe.y;
        var rDist = Math.hypot(rdx, rdy);
        if (rDist <= TAP_CTRL.arriveRadius) {
          if (!readPointerDown) {
            readTargetActive = false;
            probe.vx = 0; probe.vy = 0;
            probe.__damp.velocity_vx = 0; probe.__damp.velocity_vy = 0;
            continue;
          }
        } else {
          var rSpd = tapTargetSpeed(rDist, vmax);
          rvx = (rdx / rDist) * rSpd;
          rvy = (rdy / rDist) * rSpd;
          rHas = true;
        }
      }
      var rRev = steerPlayerVelocity(probe, rvx, rvy, rHas, FIXED_DT);
      if (rHas) {
        var rAng = Math.atan2(rvy, rvx);
        if (window.SPRING && window.SPRING.dampAngle) {
          window.SPRING.dampAngle(probe, 'faceAngle', rAng, rRev ? 0.022 : 0.045, FIXED_DT);
        } else {
          probe.faceAngle = rAng;
        }
        probe.faceX = Math.cos(probe.faceAngle);
        probe.faceY = Math.sin(probe.faceAngle);
      }
      if (Math.hypot(probe.vx * FIXED_DT, probe.vy * FIXED_DT) > 0.001) {
        probe.x = clamp(probe.x + probe.vx * FIXED_DT, pad, W - pad);
        probe.y = clamp(probe.y + probe.vy * FIXED_DT, pad, H - pad);
      }
    }
    return probe;
  }

  function verifyAntelopeDirReachable(e, p, postRead, hazards, dir, duration, cfg) {
    var pad = p.radius + 4;
    var bossContactR = e.radius + p.radius - 1.5;
    var vmax = Math.min(getEffectiveVmax(), cfg.verifySpeedCap);
    var totalFrames = Math.round(duration / FIXED_DT);
    var readFrames = Math.round(cfg.readBuffer / FIXED_DT);

    for (var ri = 0; ri < cfg.candidateRadii.length; ri++) {
      var distCand = cfg.candidateRadii[ri];
      for (var ai = 0; ai < cfg.candidateAngles.length; ai++) {
        var candAng = dir.angle + cfg.candidateAngles[ai];
        var tx = clamp(p.x + Math.cos(candAng) * distCand, pad, W - pad);
        var ty = clamp(p.y + Math.sin(candAng) * distCand, pad, H - pad);
        var sim = {
          x: postRead.x, y: postRead.y, vx: postRead.vx, vy: postRead.vy,
          faceAngle: postRead.faceAngle, faceX: postRead.faceX, faceY: postRead.faceY,
          __damp: Object.assign({}, postRead.__damp)
        };
        var tapDx = tx - sim.x, tapDy = ty - sim.y;
        var tapDist = Math.hypot(tapDx, tapDy);
        var tapUsed = tapDist > TAP_CTRL.stopTapRadius;
        var alignedOnce = false;
        var blocked = false;

        if (!tapUsed) {
          sim.vx = 0; sim.vy = 0;
          sim.__damp.velocity_vx = 0; sim.__damp.velocity_vy = 0;
          if (sim.faceX * dir.x + sim.faceY * dir.y >= cfg.cosVerify - 1e-9) alignedOnce = true;
        } else {
          var snapAng = Math.atan2(tapDy, tapDx);
          sim.faceAngle = snapAng;
          sim.faceX = Math.cos(snapAng);
          sim.faceY = Math.sin(snapAng);
          sim.__damp.velocity_faceAngle = 0;
          if (sim.faceX * dir.x + sim.faceY * dir.y >= cfg.cosVerify - 1e-9) alignedOnce = true;

          for (var mf = readFrames; mf < totalFrames; mf++) {
            var prevBossD = Math.hypot(sim.x - e.x, sim.y - e.y);
            var prevHzD = null;
            if (hazards.length > 0) {
              prevHzD = [];
              for (var hj = 0; hj < hazards.length; hj++) {
                prevHzD.push(Math.hypot(sim.x - hazards[hj].x, sim.y - hazards[hj].y));
              }
            }
            var mdx = tx - sim.x, mdy = ty - sim.y;
            var mDist = Math.hypot(mdx, mdy);
            if (mDist <= TAP_CTRL.arriveRadius) {
              sim.vx = 0; sim.vy = 0;
              sim.__damp.velocity_vx = 0; sim.__damp.velocity_vy = 0;
              break;
            }
            var mSpd = tapTargetSpeed(mDist, vmax);
            var desVx = (mdx / mDist) * mSpd;
            var desVy = (mdy / mDist) * mSpd;
            var mRev = steerPlayerVelocity(sim, desVx, desVy, true, FIXED_DT);
            var mAng = Math.atan2(desVy, desVx);
            if (window.SPRING && window.SPRING.dampAngle) {
              window.SPRING.dampAngle(sim, 'faceAngle', mAng, mRev ? 0.022 : 0.045, FIXED_DT);
            } else {
              sim.faceAngle = mAng;
            }
            sim.faceX = Math.cos(sim.faceAngle);
            sim.faceY = Math.sin(sim.faceAngle);
            if (Math.hypot(sim.vx * FIXED_DT, sim.vy * FIXED_DT) > 0.001) {
              sim.x = clamp(sim.x + sim.vx * FIXED_DT, pad, W - pad);
              sim.y = clamp(sim.y + sim.vy * FIXED_DT, pad, H - pad);
            }
            var curBossD = Math.hypot(sim.x - e.x, sim.y - e.y);
            if (prevBossD >= bossContactR) {
              if (curBossD < bossContactR - 1e-6) { blocked = true; break; }
            } else if (curBossD <= prevBossD + 1e-4) {
              blocked = true; break;
            }
            if (prevHzD) {
              for (var hk = 0; hk < hazards.length; hk++) {
                var curHzD = Math.hypot(sim.x - hazards[hk].x, sim.y - hazards[hk].y);
                if (prevHzD[hk] >= hazards[hk].reach) {
                  if (curHzD < hazards[hk].reach - 1e-6) { blocked = true; break; }
                } else if (curHzD <= prevHzD[hk] + 1e-4) {
                  blocked = true; break;
                }
              }
              if (blocked) break;
            }
            if (sim.faceX * dir.x + sim.faceY * dir.y >= cfg.cosVerify - 1e-9) alignedOnce = true;
          }
        }

        if (blocked) continue;
        if (Math.hypot(sim.x - e.x, sim.y - e.y) < bossContactR - 1e-6) continue;
        var hzHit = false;
        for (var hl = 0; hl < hazards.length; hl++) {
          if (Math.hypot(sim.x - hazards[hl].x, sim.y - hazards[hl].y) <= hazards[hl].reach + 1e-6) {
            hzHit = true; break;
          }
        }
        if (hzHit) continue;
        if (!alignedOnce) continue;
        if (sim.faceX * dir.x + sim.faceY * dir.y < cfg.cosVerify - 1e-9) continue;
        return { tap: tapUsed ? { x: tx, y: ty } : null, arrived: { x: sim.x, y: sim.y } };
      }
    }
    return null;
  }

  function selectWindAntelopeCast(e, p) {
    var cfg = BOSS_BY_ID.wind_antelope;
    var ant = e.antelope;
    var f = windAntelopePlayerFace(p);
    var postRead = simulateAntelopeReadBuffer(p, cfg);
    var hazards = [];
    for (var hi = 0; hi < hazardPool.count; hi++) {
      var hz = hazardPool.items[hi];
      hazards.push({ x: hz.x, y: hz.y, reach: hz.r + p.radius * 0.5 });
    }
    if (e.bossPhase === 2) {
      var durP2 = cfg.windupByPhase[1];
      var oldAxis = Math.abs(f.x) >= Math.abs(f.y) ? 'H' : 'V';
      // Check perpendicular axis in fixed N, E, S, W order
      var perpIndices = oldAxis === 'H' ? [0, 2] : [1, 3];
      var arrows = [];
      for (var pi = 0; pi < perpIndices.length; pi++) {
        var d2 = ANTELOPE_DIRS[perpIndices[pi]];
        var reach2 = verifyAntelopeDirReachable(e, p, postRead, hazards, d2, durP2, cfg);
        if (reach2) {
          arrows.push({ key: d2.key, label: d2.label, x: d2.x, y: d2.y, angle: d2.angle, tap: reach2.tap });
        }
      }
      if (!arrows.length) return null;
      return {
        uid: e.id, phase: 2, duration: durP2, radius: p.radius,
        oldAxis: oldAxis, startFace: { x: f.x, y: f.y }, arrows: arrows
      };
    }
    var durP1 = cfg.windupByPhase[0];
    for (var k = 0; k < 4; k++) {
      var dirIdx = (ant.cursor + k) % 4;
      var d1 = ANTELOPE_DIRS[dirIdx];
      var reach1 = verifyAntelopeDirReachable(e, p, postRead, hazards, d1, durP1, cfg);
      if (reach1) {
        ant.cursor = (dirIdx + 1) % 4;
        return {
          uid: e.id, phase: 1, duration: durP1, radius: p.radius,
          oldAxis: '', startFace: { x: f.x, y: f.y },
          arrows: [{ key: d1.key, label: d1.label, x: d1.x, y: d1.y, angle: d1.angle, tap: reach1.tap }]
        };
      }
    }
    return null;
  }

  function cancelAntelopeStamp(e, reason) {
    var ant = e && e.antelope;
    if (!ant || ant.move === 'idle') return;
    state.bossEvent.antelopeCancels++;
    state.bossEvent.antelopeLastCancelReason = reason || '';
    ant.lastCancelReason = reason || '';
    ant.move = 'idle';
    ant.remaining = 0;
    ant.duration = 0;
    ant.cast = null;
    state.hudDirty = true;
  }

  function onAntelopePlayerRadiusChanged() {
    var antEnt = findWindAntelope();
    if (!antEnt || !antEnt.antelope) return;
    cancelAntelopeStamp(antEnt, 'radius');
    antEnt.antelope.nextGroup = Math.max(antEnt.antelope.nextGroup, BOSS_BY_ID.wind_antelope.restartDelay);
  }

  function updateWindAntelope(e, dt, p) {
    var ant = e.antelope;
    if (ant.resetAt === state.time) return;
    var cfg = BOSS_BY_ID.wind_antelope;
    ant.nextGroup -= dt;
    if (ant.move === 'idle') {
      if (ant.nextGroup > 1e-9) return;
      ant.nextGroup = cfg.groupIntervalByTier[Math.min(3, state.runIndex) - 1];
      var cast = selectWindAntelopeCast(e, p);
      if (!cast) {
        state.bossEvent.antelopeSkips++;
        return;
      }
      ant.cast = cast;
      ant.move = 'stamp';
      ant.duration = cast.duration;
      ant.remaining = cast.duration;
      state.bossEvent.antelopeCasts++;
      if (cast.phase === 2 && cast.arrows.length === 1) state.bossEvent.antelopeSingleP2++;
      state.hudDirty = true;
      AudioEngine.playSfx('antelopeSnap', 1);
    } else {
      ant.remaining = Math.max(0, ant.remaining - dt);
    }
  }

  function resolveWindAntelopeStamp(e, id, secondHeartBefore) {
    if (!e || state.phase !== 'playing' || e.id !== id || e.hp <= 0 || !e.antelope) return;
    if (!!state.rareFx.secondHeartUsed !== !!secondHeartBefore) return;
    var ant = e.antelope;
    var cast = ant.cast;
    if (ant.move !== 'stamp' || !cast || cast.uid !== e.id || ant.remaining > 1e-9 ||
        e.unbalanceTimer > 0 || findWindAntelope() !== e) return;
    if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) {
      enterBossPhase2(e);
      return;
    }
    var p = state.player;
    if (Math.abs(p.radius - cast.radius) > 1e-6) {
      cancelAntelopeStamp(e, 'radius');
      ant.nextGroup = Math.max(ant.nextGroup, BOSS_BY_ID.wind_antelope.restartDelay);
      return;
    }
    var cfg = BOSS_BY_ID.wind_antelope;
    var hit = !windAntelopeIsAligned(cast, p);
    // Consume the stamp before damage can end the run or trigger a revive.
    ant.move = 'idle';
    ant.remaining = 0;
    ant.duration = 0;
    ant.cast = null;
    ant.flashTimer = 0.18;
    state.hudDirty = true;
    spawnRingFx(e.x, e.y, 92, cfg.stroke, 0.22, 4, 'ring');
    if (cast.phase === 2) spawnRingFx(e.x, e.y, 68, cfg.phase2Color, 0.22, 3, 'ring');
    state.bossEvent.antelopeStrikes++;
    if (hit) {
      state.bossEvent.antelopeHits++;
      state.bossEvent.antelopeHpLost += hurtPlayer(cfg.stampDamageByTier[Math.min(3, state.runIndex) - 1]) || 0;
    }
  }

  function snapshotWindAntelope(e) {
    var ant = e && e.antelope;
    if (!ant) return null;
    var cast = ant.cast;
    var p = state.player;
    var f = windAntelopePlayerFace(p);
    var cfg = BOSS_BY_ID.wind_antelope;
    var remFrames = ant.move === 'stamp' ? Math.max(0, Math.round(ant.remaining / FIXED_DT)) : 0;
    return {
      move: ant.move,
      phase: cast ? cast.phase : e.bossPhase,
      remaining: ant.remaining,
      remainingFrames: remFrames,
      duration: ant.duration,
      nextGroup: ant.nextGroup,
      cursor: ant.cursor,
      oldAxis: cast ? cast.oldAxis : '',
      aligned: cast ? windAntelopeIsAligned(cast, p) : false,
      face: { x: Number(f.x.toFixed(4)), y: Number(f.y.toFixed(4)) },
      compass: cast ? antelopeCompassCenter(p) : null,
      arrows: cast ? cast.arrows.map(function (a) {
        return {
          key: a.key, label: a.label, x: a.x, y: a.y, angle: a.angle,
          matched: (f.x * a.x + f.y * a.y) >= cfg.cosTol - 1e-9,
          tap: a.tap ? { x: a.tap.x, y: a.tap.y } : null
        };
      }) : [],
      lastCancelReason: ant.lastCancelReason || '',
      cast: cast ? {
        uid: cast.uid,
        phase: cast.phase,
        duration: cast.duration,
        radius: cast.radius,
        oldAxis: cast.oldAxis,
        startFace: { x: cast.startFace.x, y: cast.startFace.y },
        arrows: cast.arrows.map(function (a) {
          return { key: a.key, label: a.label, x: a.x, y: a.y, angle: a.angle, tap: a.tap ? { x: a.tap.x, y: a.tap.y } : null };
        })
      } : null
    };
  }

  function updateEnemies(dt) {
    var p = state.player;
    var st = state.stats;
    var giantSteps = getSizeSteps();
    var anyTreeAlive = false;
    var anyWallAlive = false;
    var anyBombTowerAlive = false;
    var anyStandingBuildAlive = false;
    for (var ti0 = 0; ti0 < deployPool.count; ti0++) {
      var dep0 = deployPool.items[ti0];
      if (dep0.hp <= 0) continue;
      if (dep0.kind === 'tree') anyTreeAlive = true;
      else if (dep0.kind === 'wall') anyWallAlive = true;
      else if (dep0.kind === 'bombtower') anyBombTowerAlive = true;
      else if (dep0.kind === 'tesla' || dep0.kind === 'mortar' || dep0.kind === 'vacuum' || dep0.kind === 'barracks') {
        anyStandingBuildAlive = true;
      }
    }
    var wallRangeMul = anyWallAlive ? getWeaponAffixMods('w_wall').rangeMul : 1.0;

    for (var i = enemyPool.count - 1; i >= 0; i--) {
      var e = enemyPool.items[i];
      if (e.giantHitCd > 0) e.giantHitCd = Math.max(0, e.giantHitCd - dt);
      if (e.orbitHitCd > 0) e.orbitHitCd = Math.max(0, e.orbitHitCd - dt);
      if (e.slashHitCd > 0) e.slashHitCd = Math.max(0, e.slashHitCd - dt);
      if (e.treeBiteCd > 0) e.treeBiteCd = Math.max(0, e.treeBiteCd - dt);
      if (e.wallBlockCd > 0) e.wallBlockCd = Math.max(0, e.wallBlockCd - dt);

      // Spring pad airborne launch landing damage (ROUND4 §3 w_spring)
      if (e.airTimer > 0) {
        e.airTimer -= dt;
        if (e.airTimer <= 0) {
          e.airTimer = 0;
          var landX = e.x;
          var landY = e.y;
          var landDmg = e.airLandDmg;
          var landCrit = e.airLandCrit;
          var landKbX = e.airKbX;
          var landKbY = e.airKbY;
          e.airLandDmg = 0;
          spawnRingFx(landX, landY, 24, '#FFD23C', 0.20, 3, 'ring');
          spawnParticles(landX, landY, 4, '#E8A33D', 35, 100, 2, 3.5, { decorative: true });
          if (landDmg > 0) {
            var landDead = damageEnemy(i, landDmg, landCrit, landKbX, landKbY, { weaponId: 'w_spring' });
            if (landDead) continue;
          }
        }
      }

      // Status layer tick (ROUND4 §1.2)
      if (e.burnTimer > 0) {
        e.burnTimer = Math.max(0, e.burnTimer - dt);
        e.burnTickAccum += dt;
        if (e.burnTickAccum >= 0.50) {
          e.burnTickAccum -= 0.50;
          var burnDmg = Math.max(1, e.burnDps * 0.50);
          var burnedDead = damageEnemy(i, burnDmg, false, 0, 0, { weaponId: e.burnWeaponId || null, isStatusTick: true });
          if (burnedDead) continue;
        }
        if (e.burnTimer <= 0) {
          e.burnDps = 0;
          e.burnTickAccum = 0;
        }
      }
      if (e.shockTimer > 0) e.shockTimer = Math.max(0, e.shockTimer - dt);
      if (e.markTimer > 0) e.markTimer = Math.max(0, e.markTimer - dt);
      var isUnbalanced = false;
      if (e.unbalanceTimer > 0) {
        e.unbalanceTimer = Math.max(0, e.unbalanceTimer - dt);
        isUnbalanced = true;
      }
      if (e.snail) {
        if (e.unbalanceTimer < 1e-9) e.unbalanceTimer = 0;
        if (e.snail.paused !== isUnbalanced) state.hudDirty = true;
        e.snail.paused = isUnbalanced;
        if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) enterBossPhase2(e);
      }
      if (e.owl) {
        if (e.unbalanceTimer < 1e-9) e.unbalanceTimer = 0;
        if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70 && state.phase === 'playing') enterBossPhase2(e);
      }
      if (e.lizard) {
        if (e.unbalanceTimer < 1e-9) e.unbalanceTimer = 0;
        if (e.lizard.flashTimer > 0) e.lizard.flashTimer = Math.max(0, e.lizard.flashTimer - dt);
      }
      if (e.antelope) {
        if (e.unbalanceTimer < 1e-9) e.unbalanceTimer = 0;
        if (e.antelope.flashTimer > 0) e.antelope.flashTimer = Math.max(0, e.antelope.flashTimer - dt);
      }

      if (e.type === 'runner') {
        e.aiTimer -= dt;
        if (e.aiTimer <= 0) {
          var escX = e.x, escY = e.y;
          enemyPool.freeAt(i);
          state.monsterFx.runnerEscaped++;
          spawnParticles(escX, escY, 8, '#FFC93C', 40, 130, 2, 4, { decorative: true });
          spawnRingFx(escX, escY, 30, '#FFC93C', 0.25, 3, 'ring');
          AudioEngine.playSfx('dash', 3, { rand: fxRng() });
          continue;
        }
      }

      // Target selection: Speed Decoy (残影) / Wall taunt priority > Moneytree > Bombtower > Player (ROUND4 §1.6, §3 & §4.1)
      var targetX = p.x;
      var targetY = p.y;
      var targetBuilding = null;
      var targetDecoy = null;
      var distToPlayer = Math.hypot(p.x - e.x, p.y - e.y) || 0.001;
      if (decoyPool.count > 0 && e.type !== 'priest') {
        var bestDecD2 = 240 * 240;
        for (var dci = 0; dci < decoyPool.count; dci++) {
          var dc = decoyPool.items[dci];
          var dcdx = dc.x - e.x;
          var dcdy = dc.y - e.y;
          var dcd2 = dcdx * dcdx + dcdy * dcdy;
          if (dcd2 < bestDecD2) {
            bestDecD2 = dcd2;
            targetDecoy = dc;
          }
        }
        if (targetDecoy) {
          targetX = targetDecoy.x;
          targetY = targetDecoy.y;
        }
      }
      if (!targetDecoy && anyWallAlive && e.type !== 'priest') {
        var nearWall = findNearestLivingBuilding('wall', e.x, e.y, 260 * wallRangeMul);
        if (nearWall) {
          targetBuilding = nearWall;
          targetX = nearWall.x;
          targetY = nearWall.y;
        }
      }
      if (!targetDecoy && !targetBuilding && anyTreeAlive && e.type !== 'boss' && e.type !== 'priest') {
        var nearTree = findNearestLivingBuilding('tree', e.x, e.y, Math.max(175, distToPlayer * 0.95));
        if (nearTree) {
          targetBuilding = nearTree;
          targetX = nearTree.x;
          targetY = nearTree.y;
        }
      }
      if (!targetDecoy && !targetBuilding && anyBombTowerAlive && e.type !== 'boss' && e.type !== 'priest') {
        var nearBomb = findNearestLivingBuilding('bombtower', e.x, e.y, Math.max(175, distToPlayer * 0.95));
        if (nearBomb) {
          targetBuilding = nearBomb;
          targetX = nearBomb.x;
          targetY = nearBomb.y;
        }
      }

      var dx = targetX - e.x;
      var dy = targetY - e.y;
      var dist = Math.hypot(dx, dy) || 0.001;
      var nx = dx / dist;
      var ny = dy / dist;

      var auraMul = e.buffedByPriest ? 1.30 : 1.0;
      var spd = e.speed * e.speedMul * auraMul;
      var behavior = e.isElite ? e.baseType : e.type;

      // Decay knockback velocity smoothly
      e.vx *= Math.pow(0.06, dt);
      e.vy *= Math.pow(0.06, dt);

      var moveX = 0, moveY = 0;

      if (isUnbalanced) {
        // Unbalanced / stunned: halts voluntary movement and AI actions (ROUND4 §1.2)
        moveX = 0;
        moveY = 0;
      } else if (e.spider) {
        if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) {
          enterBossPhase2(e);
        } else {
          updateSpiderWeave(e, dt, p);
        }
        if (!e.spider.bands) {
          moveX = nx * spd;
          moveY = ny * spd;
        }
      } else if (e.snail) {
        if (state.phase === 'playing') updateFurnace(e, dt, p);
        if (e.snail.move !== 'ash') {
          moveX = nx * spd;
          moveY = ny * spd;
        }
      } else if (e.owl) {
        if (state.phase === 'playing') updateStepOwl(e, dt);
        if (e.owl.move !== 'listen') {
          moveX = nx * spd;
          moveY = ny * spd;
        }
      } else if (e.lizard) {
        if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70 && state.phase === 'playing') {
          enterBossPhase2(e);
        } else if (state.phase === 'playing') {
          updateShadeLizard(e, dt, p);
        }
        if (e.lizard.move !== 'gaze') {
          moveX = nx * spd;
          moveY = ny * spd;
        }
      } else if (e.antelope) {
        if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70 && state.phase === 'playing') {
          enterBossPhase2(e);
        } else if (state.phase === 'playing') {
          updateWindAntelope(e, dt, p);
        }
        if (e.antelope.move !== 'stamp') {
          moveX = nx * spd;
          moveY = ny * spd;
        }
      } else if (e.type === 'boss') {
        // Colossus form mechanics.
        var bForm = e.bossForm || 'summon';
        if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) enterBossPhase2(e);

        if (e.aiState === 1) {
          // Telegraphing charge (0.7s; the charge form's chained second
          // dash telegraphs 0.35s — the first dash already announced it
          // and the boss stands still through both telegraphs)
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 2;
            e.aiTimer = 0.48;
            state.bossEvent.charges++;
          }
        } else if (e.aiState === 2) {
          // Charging dash
          moveX = e.dashDirX * 390;
          moveY = e.dashDirY * 390;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            if (bForm === 'charge' && e.bossPhase === 2 && e.chargeStage === 0) {
              // ROUND 5.10: charge form phase 2 — chain a second dash:
              // re-aim at the player and telegraph again, shorter.
              e.chargeStage = 1;
              e.aiState = 1;
              e.aiTimer = 0.35;
              e.dashDirX = nx;
              e.dashDirY = ny;
              AudioEngine.playSfx('telegraphCharger', 3, { rand: fxRng() });
            } else {
              e.aiState = 0;
              e.chargeStage = 0;
              e.bossChargeTimer = (bForm === 'charge' && e.bossPhase === 2) ? 3.4 : 4.6;
            }
          }
        } else {
          // Normal boss pursuit
          moveX = nx * spd;
          moveY = ny * spd;

          if (bForm === 'charge') {
            // ROUND 5.10: charge form — the telegraphed charge cycle runs
            // in BOTH phases (phase 1 at the summon form's phase-2
            // cadence); no summon, no ring barrage.
            e.bossChargeTimer -= dt;
            if (e.bossChargeTimer <= 0) {
              e.aiState = 1;
              e.aiTimer = 0.70;
              e.dashDirX = nx;
              e.dashDirY = ny;
              AudioEngine.playSfx('telegraphCharger', 3, { rand: fxRng() });
            }
          } else if (bForm === 'barrage') {
            // ROUND 5.10: barrage form — ring barrage in BOTH phases on
            // the existing per-tier parameter table (Run 1 borrows the
            // Run 2 row: 8 @ 195, dmg 7, 6.4s; Run 3+: 12 @ 235, dmg 10,
            // 5.0s); phase 2 adds a same-parameter echo ring 0.45s after
            // each main ring. No summon, no charge.
            var ringRow = state.runIndex >= 3 ? [12, 235, 10, 5.0] : [8, 195, 7, 6.4];
            // Echo countdown runs BEFORE the main-ring check so the tick
            // that arms the echo does not also drain it (Codex round-510
            // Low: the echo otherwise fires one simulation tick early).
            if (e.ringEchoTimer > 0) {
              e.ringEchoTimer -= dt;
              if (e.ringEchoTimer <= 0) {
                e.ringEchoTimer = -1;
                fireBossRing(e.x, e.y, ringRow[0], ringRow[1], ringRow[2]);
              }
            }
            e.bossRingTimer -= dt;
            if (e.bossRingTimer <= 0) {
              e.bossRingTimer = ringRow[3];
              fireBossRing(e.x, e.y, ringRow[0], ringRow[1], ringRow[2]);
              if (e.bossPhase === 2) e.ringEchoTimer = 0.45;
            }
          } else if (e.bossPhase === 1) {
            e.bossSummonTimer -= dt;
            if (e.bossSummonTimer <= 0) {
              e.bossSummonTimer = 4.0;
              // ROUND 5.6: signature-mechanic telemetry (periodic summon) —
              // counted only when at least one summon actually queued
              // (Codex 5.6 finding: the counter previously incremented even
              // if every queue attempt failed on a full warning pool).
              var anySummon = false;
              for (var s = 0; s < 3; s++) {
                var sa = simRng() * Math.PI * 2;
                var sx = clamp(e.x + Math.cos(sa) * (e.radius + 26), 16, W - 16);
                var sy = clamp(e.y + Math.sin(sa) * (e.radius + 26), 80, H - 16);
                if (queueEnemySpawn('chaser', sx, sy, sx, sy, false, false)) anySummon = true;
              }
              if (anySummon) state.bossEvent.summons++;
            }
          } else {
            // Phase 2: Charge + Ring barrage (no ring barrage on Run 1!)
            e.bossChargeTimer -= dt;
            if (e.bossChargeTimer <= 0) {
              e.aiState = 1;
              e.aiTimer = 0.70;
              e.dashDirX = nx;
              e.dashDirY = ny;
              AudioEngine.playSfx('telegraphCharger', 3, { rand: fxRng() });
            }
            if (state.runIndex >= 2) {
              e.bossRingTimer -= dt;
              if (e.bossRingTimer <= 0) {
                var isR2 = state.runIndex === 2;
                e.bossRingTimer = isR2 ? 6.4 : 5.0;
                fireBossRing(e.x, e.y, isR2 ? 8 : 12, isR2 ? 195 : 235, isR2 ? 7 : 10);
              }
            }
          }
        }
      } else if (behavior === 'charger') {
        // Charger: approach → 0.6s 3-piece telegraph → 460px/s dash for 0.42s → 3s CD (§3)
        if (e.aiState === 1) {
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 2;
            e.aiTimer = 0.42;
          }
        } else if (e.aiState === 2) {
          moveX = e.dashDirX * 460 * auraMul;
          moveY = e.dashDirY * 460 * auraMul;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 0;
            e.aiCooldown = 3.6;
          }
        } else {
          e.aiCooldown -= dt;
          if (dist < 250 && e.aiCooldown <= 0) {
            e.aiState = 1;
            e.aiTimer = 0.65;
            e.dashDirX = nx;
            e.dashDirY = ny;
            AudioEngine.playSfx('telegraphCharger', 3, { rand: fxRng() });
          } else {
            var flankC = Math.sin(state.time * 1.5 + e.flankPhase) * 0.22 * e.flankDir;
            moveX = (nx - ny * flankC) * spd;
            moveY = (ny + nx * flankC) * spd;
          }
        }
      } else if (behavior === 'spitter') {
        // Keeps ~260px distance, backs off if close, fires magenta orb every 2.7s
        if (dist > 275) {
          moveX = nx * spd;
          moveY = ny * spd;
        } else if (dist < 200) {
          moveX = -nx * spd * 0.85;
          moveY = -ny * spd * 0.85;
        } else {
          // Strafe gently
          moveX = -ny * spd * 0.45 * e.flankDir;
          moveY = nx * spd * 0.45 * e.flankDir;
        }
        e.aiCooldown -= dt;
        if (e.aiCooldown <= 0.35 && e.aiState === 0 && dist < 440) {
          e.aiState = 1; // Mouth telegraph
        }
        if (e.aiCooldown <= 0 && dist < 460) {
          e.aiCooldown = 2.7 / auraMul;
          e.aiState = 0;
          spawnEnemyBullet(e.x, e.y, nx * 225, ny * 225, Math.round(7 * auraMul));
          AudioEngine.playSfx('enemyShoot', 3, { rand: fxRng() });
        }
      } else if (behavior === 'dog') {
        // Fast zig-zag weave (§3)
        var zig = Math.sin(state.time * 9.0 + e.flankPhase) * 0.55;
        moveX = (nx - ny * zig) * spd;
        moveY = (ny + nx * zig) * spd;
      } else if (behavior === 'priest') {
        // Flees when player is close, otherwise orbits at mid-distance (§3)
        if (dist < 175) {
          moveX = -nx * spd * 1.15;
          moveY = -ny * spd * 1.15;
        } else if (dist > 260) {
          moveX = nx * spd;
          moveY = ny * spd;
        } else {
          moveX = -ny * spd * 0.6 * e.flankDir;
          moveY = nx * spd * 0.6 * e.flankDir;
        }
      } else if (behavior === 'bomber') {
        // Ignites within 70px → 0.8s flashing speed boost + beep → explodes (§3)
        if (!e.fuseActive && dist <= 70) {
          e.fuseActive = true;
          e.fuseTimer = 0.80;
          AudioEngine.playSfx('telegraphBomber', 3, { rand: fxRng() });
        }
        if (e.fuseActive) {
          e.fuseTimer -= dt;
          moveX = nx * spd * 1.35;
          moveY = ny * spd * 1.35;
          if (e.fuseTimer <= 0) {
            var bx = e.x, by = e.y;
            enemyPool.freeAt(i);
            triggerBomberExplosion(bx, by, 85, 20);
            continue;
          }
        } else {
          var flankB = Math.sin(state.time * 1.8 + e.flankPhase) * 0.25 * e.flankDir;
          moveX = (nx - ny * flankB) * spd;
          moveY = (ny + nx * flankB) * spd;
        }
      } else if (behavior === 'shieldbearer') {
        // Shieldbearer (ROUND 5.5): slow frontal advance, always faces the player
        // (facing feeds the frontal-block test in damageEnemy).
        e.faceX = nx;
        e.faceY = ny;
        var flankS = Math.sin(state.time * 1.2 + e.flankPhase) * 0.10 * e.flankDir;
        moveX = (nx - ny * flankS) * spd;
        moveY = (ny + nx * flankS) * spd;
      } else if (behavior === 'orbiter') {
        // Orbiter (ROUND 5.5): cuts into a ~135px orbit around the player, the
        // radius tightens 14px/s, then a radial sting dive, then it re-opens.
        if (e.aiState === 2) {
          // Sting dive
          moveX = nx * spd * 2.4;
          moveY = ny * spd * 2.4;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) { e.aiState = 0; e.orbitR = 135; }
        } else if (dist > e.orbitR + 26) {
          e.aiState = 0;
          var flankO = Math.sin(state.time * 2.0 + e.flankPhase) * 0.18 * e.flankDir;
          moveX = (nx - ny * flankO) * spd;
          moveY = (ny + nx * flankO) * spd;
        } else {
          e.aiState = 1;
          e.orbitR = Math.max(58, e.orbitR - 14 * dt);
          var radCorr = clamp((dist - e.orbitR) * 3.2, -spd * 0.72, spd * 0.72);
          moveX = (ny * spd * 0.92 * e.flankDir) + nx * radCorr;
          moveY = (-nx * spd * 0.92 * e.flankDir) + ny * radCorr;
          if (e.orbitR <= 58.5 && dist < 78) {
            e.aiState = 2;
            e.aiTimer = 0.34;
            AudioEngine.playSfx('telegraphBomber', 3, { rand: fxRng() });
          }
        }
      } else if (behavior === 'blinker') {
        // Blinker (ROUND 5.5): chase -> 0.45s flicker telegraph -> teleport to
        // 85px BEHIND the player -> 0.35s recovery -> chase (4.5s cooldown).
        if (e.aiState === 1) {
          moveX = 0;
          moveY = 0;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            spawnParticles(e.x, e.y, 6, '#B9B0FF', 30, 90, 2, 3, { decorative: true });
            e.x = clamp(p.x + nx * 85, 18, W - 18);
            e.y = clamp(p.y + ny * 85, 84, H - 18);
            // Codex fix: near a wall the clamp can drop the blinker on top of
            // the player, dealing contact damage during its 0.35s recovery —
            // enforce a minimum landing separation, pushed back inside after.
            var blDx = e.x - p.x;
            var blDy = e.y - p.y;
            var blD = Math.hypot(blDx, blDy);
            if (blD < 46) {
              if (blD < 0.01) { blDx = -nx; blDy = -ny; blD = 1; }
              e.x = clamp(p.x + (blDx / blD) * 46, 18, W - 18);
              e.y = clamp(p.y + (blDy / blD) * 46, 84, H - 18);
              // Re-review: with the player hugging a wall, that clamp can undo
              // the separation again — mirror to the far side of the player.
              if (Math.hypot(e.x - p.x, e.y - p.y) < 46) {
                e.x = clamp(p.x - (blDx / blD) * 46, 18, W - 18);
                e.y = clamp(p.y - (blDy / blD) * 46, 84, H - 18);
              }
            }
            spawnParticles(e.x, e.y, 6, '#B9B0FF', 30, 90, 2, 3, { decorative: true });
            AudioEngine.playSfx('dash', 3, { rand: fxRng() });
            e.aiState = 2;
            e.aiTimer = 0.35;
          }
        } else if (e.aiState === 2) {
          moveX = 0;
          moveY = 0;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) { e.aiState = 0; e.aiCooldown = 4.5; }
        } else {
          e.aiCooldown -= dt;
          var flankK = Math.sin(state.time * 1.6 + e.flankPhase) * 0.20 * e.flankDir;
          moveX = (nx - ny * flankK) * spd;
          moveY = (ny + nx * flankK) * spd;
          if (dist < 320 && dist > 42 && e.aiCooldown <= 0) {
            e.aiState = 1;
            e.aiTimer = 0.45;
            AudioEngine.playSfx('telegraphCharger', 3, { rand: fxRng() });
          }
        }
      } else if (behavior === 'broodmother') {
        // Broodmother (ROUND 5.5): keeps ~300px like a priest, and every 5s
        // births 2 chasers at her sides — kill her first or drown in the brood.
        if (dist < 240) {
          moveX = -nx * spd * 1.1;
          moveY = -ny * spd * 1.1;
        } else if (dist > 340) {
          moveX = nx * spd;
          moveY = ny * spd;
        } else {
          moveX = -ny * spd * 0.5 * e.flankDir;
          moveY = nx * spd * 0.5 * e.flankDir;
        }
        e.broodTimer -= dt;
        if (e.broodTimer <= 0) {
          e.broodTimer = 5.0;
          if (enemyPool.count + spawnWarnPool.count < MAX_ENEMIES - 4) {
            queueEnemySpawn('chaser', e.x - 22, e.y + 6, e.x - 22, e.y + 6, false, false);
            queueEnemySpawn('chaser', e.x + 22, e.y + 6, e.x + 22, e.y + 6, false, false);
            spawnParticles(e.x, e.y + 8, 5, '#A9C46B', 25, 70, 2, 3, { decorative: true });
            AudioEngine.playSfx('pickup', 3, { rand: fxRng() });
          }
        }
      } else if (behavior === 'burrower') {
        // Burrower (ROUND 5.5): surface chase -> dig-in -> underground approach
        // (untargetable, dirt mound tracks the player) -> eruption telegraph ->
        // burst-out AoE. Cycle driven by aiCooldown (surface) / aiTimer (phases).
        if (e.aiState === 1) {
          moveX = 0;
          moveY = 0;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 2;
            e.burrowed = true;
            e.aiTimer = 1.15;
            spawnParticles(e.x, e.y, 7, '#C08A4E', 30, 90, 2, 3.5, { decorative: true });
            AudioEngine.playSfx('pickup', 3, { rand: fxRng() });
          }
        } else if (e.aiState === 2) {
          moveX = nx * 150;
          moveY = ny * 150;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 3;
            // burrowed stays TRUE through the 0.45s eruption telegraph (Codex
            // fix): the warning window must not deal contact damage or eat the
            // player's invulnerability before the telegraphed burst lands.
            e.aiTimer = 0.45;
          }
        } else if (e.aiState === 3) {
          moveX = 0;
          moveY = 0;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            spawnParticles(e.x, e.y, 10, '#C08A4E', 45, 130, 2, 4, { decorative: true });
            AudioEngine.playSfx('explosion', 2, { rand: fxRng() });
            addTrauma(0.10);
            if (dist < 62) hurtPlayer(Math.round(e.dmg * auraMul));
            e.burrowed = false;
            e.aiState = 0;
            e.aiCooldown = 2.4;
          }
        } else {
          e.aiCooldown -= dt;
          var flankU = Math.sin(state.time * 1.5 + e.flankPhase) * 0.22 * e.flankDir;
          moveX = (nx - ny * flankU) * spd;
          moveY = (ny + nx * flankU) * spd;
          if (e.aiCooldown <= 0 && dist < 300) {
            e.aiState = 1;
            e.aiTimer = 0.40;
          }
        }
      } else if (behavior === 'anchor') {
        // Anchor (ROUND 5.5): glacial advance + gravity well — inside 200px the
        // player is dragged toward the anchor (stronger up close). The drag is a
        // positional drift the movement spring fights, never a control lockout;
        // dashing overrides it.
        moveX = nx * spd;
        moveY = ny * spd;
        if (dist < 200 && !state.dash.dashing) {
          var pull = 16 + (1 - dist / 200) * 58;
          p.x = clamp(p.x - nx * pull * dt, p.radius + 4, W - p.radius - 4);
          p.y = clamp(p.y - ny * pull * dt, p.radius + 4, H - p.radius - 4);
        }
      } else if (behavior === 'kiter') {
        // Kiter (ROUND 5.12a): holds a 240-280px band and strafes while its
        // shot cools down; backpedals when rushed (cornering it against a
        // wall is the intended answer). Aimed bolt every 2.4s — the second
        // ranged pressure next to the spitter, at a closer, denser band.
        if (dist > 280) {
          moveX = nx * spd;
          moveY = ny * spd;
        } else if (dist < 240) {
          moveX = -nx * spd * 1.1;
          moveY = -ny * spd * 1.1;
        } else {
          moveX = -ny * spd * 0.5 * e.flankDir;
          moveY = nx * spd * 0.5 * e.flankDir;
        }
        e.aiCooldown -= dt;
        if (e.aiCooldown <= 0.35 && e.aiState === 0 && dist < 490) {
          // Start the full warning when the drawn sprite first becomes visible.
          e.aiState = 1;
          e.aiCooldown = 0.35;
        } else if (e.aiCooldown <= 0 && e.aiState === 1 && dist < 490) {
          e.aiCooldown = 2.4 / auraMul;
          e.aiState = 0;
          spawnEnemyBullet(e.x, e.y, nx * 240, ny * 240, Math.round(7 * auraMul));
          AudioEngine.playSfx('enemyShoot', 3, { rand: fxRng() });
        }
      } else if (behavior === 'runner') {
        // Runner (ROUND 5.12a): the prize beast. It flees the PLAYER (never
        // the decoy/building target — its whole point is the chase) and
        // vanishes when its 12s escape countdown runs out: no kill, no
        // reward. Killing it pays the elite-tier chest (see damageEnemy).
        var rdx = e.x - p.x;
        var rdy = e.y - p.y;
        var rd = Math.hypot(rdx, rdy) || 0.001;
        var rnx = rdx / rd, rny = rdy / rd;
        // Slide along walls instead of pinning into them. The flee vector
        // is used raw in open space; only AT the arena clamp boundary
        // (x 14..W-14, y 76..H-14, +6px margin) is a component that points
        // into the wall zeroed — wider trigger bands sawtooth against the
        // boundary (measured). Components are zeroed, never overwritten
        // by the other axis (round-2 Codex catch: sequential overwrites
        // could re-aim the vector INTO the second wall). If both are
        // walled (true corner), slide along the wall on the axis the
        // player threatens less, toward the arena's open side.
        var fleeX = rnx, fleeY = rny;
        var wallX = (e.x <= 20 && fleeX < 0) || (e.x >= W - 20 && fleeX > 0);
        var wallY = (e.y <= 82 && fleeY < 0) || (e.y >= H - 20 && fleeY > 0);
        // Keep a slide until open space or its destination wall. Directions
        // 1–4 are +x, -x, +y, -y.
        var arrived = (e.slideDir === 1 && e.x >= W - 20) || (e.slideDir === 2 && e.x <= 20) ||
          (e.slideDir === 3 && e.y >= H - 20) || (e.slideDir === 4 && e.y <= 82);
        if (arrived || (!wallX && !wallY)) e.slideDir = 0;
        if (!e.slideDir && ((wallX && wallY) || (wallX && !fleeY) || (wallY && !fleeX))) {
          // A corner or head-on wall approach leaves no usable component.
          // Slide perpendicular to the player's dominant offset.
          if (Math.abs(rnx) >= Math.abs(rny)) e.slideDir = (e.y < H / 2) ? 3 : 4;
          else e.slideDir = (e.x < W / 2) ? 1 : 2;
        }
        if (e.slideDir === 1) { fleeX = 1; fleeY = 0; }
        else if (e.slideDir === 2) { fleeX = -1; fleeY = 0; }
        else if (e.slideDir === 3) { fleeX = 0; fleeY = 1; }
        else if (e.slideDir === 4) { fleeX = 0; fleeY = -1; }
        else {
          if (wallX) fleeX = 0;
          if (wallY) fleeY = 0;
        }
        var fl2 = Math.hypot(fleeX, fleeY) || 1;
        moveX = (fleeX / fl2) * spd;
        moveY = (fleeY / fl2) * spd;
      } else if (behavior === 'miner') {
        // Miner (ROUND 5.12a): glacial advance; every 3.4s it paints a
        // ground strike near the player's current position. The strike
        // itself lives in the hazard system (telegraph -> detonation).
        var flankM = Math.sin(state.time * 1.1 + e.flankPhase) * 0.15 * e.flankDir;
        moveX = (nx - ny * flankM) * spd;
        moveY = (ny + nx * flankM) * spd;
        e.aiCooldown -= dt;
        if (e.aiCooldown <= 0) {
          e.aiCooldown = 3.4;
          if (dist < 460 && hazardPool.count < 6) {
            var jx = (simRng() - 0.5) * 56;
            var jy = (simRng() - 0.5) * 56;
            if (spawnGroundHazard(p.x + jx, p.y + jy, dt)) {
              AudioEngine.playSfx('telegraphBomber', 3, { rand: fxRng() });
            }
          }
        }
      } else {
        // Chaser / Splitter: flanking pursuit so swarm surrounds player (§4)
        var flankAmt = dist > 65 ? Math.sin(state.time * 1.4 + e.flankPhase) * 0.30 * e.flankDir : 0;
        moveX = (nx - ny * flankAmt) * spd;
        moveY = (ny + nx * flankAmt) * spd;
      }

      // Soft separation from neighbors in same grid cell (prevents single-pixel stacking)
      var sepX = 0, sepY = 0;
      if (e.type !== 'boss') {
        var cx = clamp(Math.floor(e.x / GRID_CELL), 0, GRID_COLS - 1);
        var cy = clamp(Math.floor(e.y / GRID_CELL), 0, GRID_ROWS - 1);
        var cell = cy * GRID_COLS + cx;
        var cnt = gridCounts[cell];
        var base = cell * GRID_CAP;
        var checked = 0;
        for (var sIdx = 0; sIdx < cnt && checked < 6; sIdx++) {
          var otherIdx = gridBuckets[base + sIdx];
          if (otherIdx === i || otherIdx >= enemyPool.count) continue;
          var o = enemyPool.items[otherIdx];
          var sdx = e.x - o.x;
          var sdy = e.y - o.y;
          var minSep = e.radius + o.radius;
          var sd2 = sdx * sdx + sdy * sdy;
          if (sd2 > 0.01 && sd2 < minSep * minSep) {
            var sd = Math.sqrt(sd2);
            var push = (minSep - sd) * 2.4;
            sepX += (sdx / sd) * push;
            sepY += (sdy / sd) * push;
            checked++;
          }
        }
      }

      e.x += (moveX + e.vx + sepX) * dt;
      e.y += (moveY + e.vy + sepY) * dt;

      // Solid pathing block by living w_wall barricade (ROUND4 §3)
      if (anyWallAlive) {
        for (var wi3 = 0; wi3 < deployPool.count; wi3++) {
          var wd = deployPool.items[wi3];
          if (wd.kind !== 'wall' || wd.hp <= 0) continue;
          var wdx = e.x - wd.x;
          var wdy = e.y - wd.y;
          var minW = e.radius + (wd.radius || 22);
          var wd2 = wdx * wdx + wdy * wdy;
          if (wd2 < minW * minW) {
            var wDist = Math.sqrt(wd2) || 0.001;
            e.x = wd.x + (wdx / wDist) * minW;
            e.y = wd.y + (wdy / wDist) * minW;
            if (e.wallBlockCd <= 0) {
              e.wallBlockCd = 0.25;
              state.weaponFx.wallBlocks++;
            }
          }
        }
      }

      // Keep priest / spitter inside arena once entered. The latch matters
      // (Codex fix): a retreat that crosses the boundary must still be clamped
      // back — testing "currently inside" before clamping never re-admits it.
      if (e.type === 'priest' || e.type === 'spitter' || e.type === 'broodmother' || e.type === 'kiter' || e.type === 'runner') {
        if (e.x > 14 && e.x < W - 14 && e.y > 76 && e.y < H - 14) e.enteredArena = true;
        if (e.enteredArena) {
          e.x = clamp(e.x, 14, W - 14);
          e.y = clamp(e.y, 76, H - 14);
        } else {
          // Re-review: before first entry, its own keep-distance AI can push
          // it outward if the player runs at it — bound the drift to an 80px
          // margin outside the arena so it can never wander off unbounded.
          e.x = clamp(e.x, 14 - 80, W - 14 + 80);
          e.y = clamp(e.y, 76 - 80, H - 14 + 80);
        }
      }

      // Giant contact damage body-check (§2: contactDmg +14/stack, 0.45s per-enemy CD)
      var pdx = e.x - p.x;
      var pdy = e.y - p.y;
      var pDist = Math.hypot(pdx, pdy);
      var hitDist = p.radius + e.radius;

      if (giantSteps > 0 && st.contactDmg > 0 && e.giantHitCd <= 0 && pDist <= hitDist + 10) {
        e.giantHitCd = 0.35;
        var gnx = pDist > 0.1 ? pdx / pDist : 1;
        var gny = pDist > 0.1 ? pdy / pDist : 0;
        var gTargetId = e.id;
        var died = damageEnemy(i, st.contactDmg, false, gnx * st.knockback * 2.2, gny * st.knockback * 2.2);
        if (died) continue;
        // Re-validate enemy slot before post-hit status & knockback movement
        if (i >= enemyPool.count || enemyPool.items[i] !== e || enemyPool.items[i].id !== gTargetId) continue;
        // giant 地颤: giant contact hits apply unbalance 0.6s via status layer (ROUND4 §4.1)
        if (state.awakenings.giant) {
          applyEnemyStatus(e, 'unbalance', 0.6);
        }
        // Re-check distance after strong knockback push
        e.x += gnx * 9 * e.kbRes;
        e.y += gny * 9 * e.kbRes;
        pDist = Math.hypot(e.x - p.x, e.y - p.y);
      }

      // Enemy attacking a living targeted building (wall, moneytree, bombtower; ROUND4 §1.6 & §3)
      if (!isUnbalanced && targetBuilding && targetBuilding.hp > 0) {
        var tdx = targetBuilding.x - e.x;
        var tdy = targetBuilding.y - e.y;
        var tDist = Math.hypot(tdx, tdy);
        var bReach = e.radius + (targetBuilding.kind === 'wall' ? 27 : 18);
        if (tDist <= bReach && e.treeBiteCd <= 0) {
          e.treeBiteCd = 0.75;
          var biteDmg = Math.max(1, Math.round(e.dmg * auraMul));
          var actualLost = Math.min(targetBuilding.hp, biteDmg);
          targetBuilding.hp = Math.max(0, targetBuilding.hp - biteDmg);
          targetBuilding.hitFlash = 0.12;
          if (targetBuilding.kind === 'tree') {
            spawnParticles(targetBuilding.x, targetBuilding.y - 4, 3, '#8BD450', 30, 85, 2, 3.5, { decorative: true });
            updateMoneytreeHpField();
          } else if (targetBuilding.kind === 'wall') {
            state.weaponFx.wallHpLost += actualLost;
            updateWallHpField();
            spawnParticles(targetBuilding.x, targetBuilding.y - 2, 3, '#C9A87C', 30, 85, 2, 3.5, { decorative: true });
            AudioEngine.playSfx('wallHit', 3, { rand: fxRng() });
          } else if (targetBuilding.kind === 'bombtower') {
            spawnParticles(targetBuilding.x, targetBuilding.y - 2, 3, '#FF5436', 30, 90, 2, 3.5, { decorative: true });
          }
        }
      } else if (!isUnbalanced && anyStandingBuildAlive && e.treeBiteCd <= 0) {
        // Collateral melee bump against non-taunt standing buildings (tesla/mortar/vacuum/barracks)
        for (var bi3 = 0; bi3 < deployPool.count; bi3++) {
          var bd = deployPool.items[bi3];
          if (bd.hp <= 0 || (bd.kind !== 'tesla' && bd.kind !== 'mortar' && bd.kind !== 'vacuum' && bd.kind !== 'barracks')) continue;
          var bdx2 = bd.x - e.x;
          var bdy2 = bd.y - e.y;
          var bR2 = e.radius + 14;
          if (bdx2 * bdx2 + bdy2 * bdy2 <= bR2 * bR2) {
            e.treeBiteCd = 0.75;
            bd.hp = Math.max(0, bd.hp - Math.max(1, Math.round(e.dmg * auraMul)));
            bd.hitFlash = 0.12;
            spawnParticles(bd.x, bd.y - 2, 3, '#E8A33D', 30, 85, 2, 3.5, { decorative: true });
            break;
          }
        }
      }

      // Enemy contact damage against player (0.4s invuln window, §3)
      if (!isUnbalanced && !e.burrowed && pDist < hitDist - 1.5) {
        var cDmg = (behavior === 'charger' && e.aiState === 2) ? (ENEMY_DEFS.charger.dashDmg || 16) : e.dmg;
        hurtPlayer(Math.round(cDmg * auraMul));
      }
      if (e.spider && !isUnbalanced && state.phase === 'playing') {
        // The player's giant contact can cross the threshold during this enemy update.
        if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) enterBossPhase2(e);
        else strikeSpiderBands(e, p);
      }
    }
  }

  function spawnEnemyBullet(x, y, vx, vy, damage) {
    var b = eBulletPool.alloc();
    if (!b) return;
    b.x = x;
    b.y = y;
    b.vx = vx;
    b.vy = vy;
    b.damage = damage;
    b.radius = 6;
    b.life = 3.8;
  }

  function fireBossRing(x, y, count, speed, damage) {
    state.bossEvent.rings++; // ROUND 5.10 telemetry (both forms read it)
    AudioEngine.playSfx('enemyShoot', 3, { rand: fxRng() });
    var offset = simRng() * 0.4;
    for (var i = 0; i < count; i++) {
      var ang = offset + (i * Math.PI * 2) / count;
      spawnEnemyBullet(x, y, Math.cos(ang) * speed, Math.sin(ang) * speed, damage);
    }
  }

  function bulletAlreadyHit(b, enemyId) {
    if ((b.hitCount > 0 && b.hitIds0 === enemyId) ||
        (b.hitCount > 1 && b.hitIds1 === enemyId) ||
        (b.hitCount > 2 && b.hitIds2 === enemyId) ||
        (b.hitCount > 3 && b.hitIds3 === enemyId)) {
      return true;
    }
    if (b.hitCount > 4 && b.hitExtra.length > 0) {
      for (var i = 0; i < b.hitExtra.length; i++) {
        if (b.hitExtra[i] === enemyId) return true;
      }
    }
    return false;
  }

  function recordBulletHit(b, enemyId) {
    if (b.hitCount === 0) b.hitIds0 = enemyId;
    else if (b.hitCount === 1) b.hitIds1 = enemyId;
    else if (b.hitCount === 2) b.hitIds2 = enemyId;
    else if (b.hitCount === 3) b.hitIds3 = enemyId;
    else b.hitExtra.push(enemyId);
    b.hitCount++;
  }

  function updatePlayerBullets(dt) {
    for (var i = pBulletPool.count - 1; i >= 0; i--) {
      var b = pBulletPool.items[i];

      // Lobbed projectiles (w_bbq fire glob, w_scatter main grenade & mini bombs, w_mortar shell, w_bombtower mini bomb)
      if (b.kind === 'bbq_lob' || b.kind === 'scatter_main' || b.kind === 'scatter_mini' || b.kind === 'mortar_shell' || b.kind === 'bombtower_bomb') {
        b.lobTime += dt;
        var prog = Math.min(1, b.lobTime / Math.max(0.05, b.lobDur));
        b.x = b.lobStartX + (b.lobEndX - b.lobStartX) * prog;
        b.y = b.lobStartY + (b.lobEndY - b.lobStartY) * prog;
        b.life -= dt;

        // projectile 母弹: mid-flight split for lobbed gun projectiles (w_bbq / w_scatter)
        if (b.isMotherBullet && prog >= 0.45 && (b.kind === 'bbq_lob' || b.kind === 'scatter_main')) {
          var lCurX = b.x, lCurY = b.y;
          var lRemX = b.lobEndX - lCurX, lRemY = b.lobEndY - lCurY;
          var lRemDist = Math.hypot(lRemX, lRemY) || 40;
          var lBaseAng = Math.atan2(lRemY, lRemX);
          var lRemDur = Math.max(0.16, b.lobDur * (1 - prog));
          var lKind = b.kind, lWid = b.weaponId, lColor = b.color;
          var lBaseDmg = b.baseDmg * 0.60, lMiniDmg = b.miniDmg * 0.60, lBurnDps = b.burnDps * 0.60;
          var lCrit = b.critChance, lKb = b.knockback * 0.75, lPierce = b.pierceLeft, lRad = b.radius * 0.85;
          pBulletPool.freeAt(i);
          state.awakeningFx.motherSplits++;
          spawnRingFx(lCurX, lCurY, 22, '#3CC8FF', 0.18, 2.5, 'ring');
          var lobOffs = [-0.20, 0, 0.20];
          for (var lsi = 0; lsi < 3; lsi++) {
            var la2 = lBaseAng + lobOffs[lsi];
            var leX = clamp(lCurX + Math.cos(la2) * lRemDist, 20, W - 20);
            var leY = clamp(lCurY + Math.sin(la2) * lRemDist, 80, H - 20);
            spawnPlayerBullet(
              lCurX, lCurY,
              (leX - lCurX) / lRemDur, (leY - lCurY) / lRemDur,
              lBaseDmg, lRad, lPierce, lKb, false,
              {
                weaponId: lWid, kind: lKind, color: lColor,
                critChance: lCrit, burnDps: lBurnDps, miniDmg: lMiniDmg,
                lobStartX: lCurX, lobStartY: lCurY, lobEndX: leX, lobEndY: leY,
                lobDur: lRemDur, lobArcH: 28, life: lRemDur + 0.5,
                isMotherChild: true
              }
            );
          }
          continue;
        }

        if (prog >= 1) {
          var lx = b.lobEndX;
          var ly = b.lobEndY;
          if (b.kind === 'bbq_lob') {
            var bbqHitR = 26;
            for (var bi = enemyPool.count - 1; bi >= 0; bi--) {
              var be = enemyPool.items[bi];
              var bdx = be.x - lx;
              var bdy = be.y - ly;
              var bDist = Math.hypot(bdx, bdy);
              if (bDist <= bbqHitR + be.radius) {
                var beId = be.id;
                var bnx = bDist > 0.1 ? bdx / bDist : 1;
                var bny = bDist > 0.1 ? bdy / bDist : 0;
                var bbqDead = damageEnemy(bi, b.damage, b.crit, bnx * b.knockback, bny * b.knockback, { weaponId: 'w_bbq' });
                if (!bbqDead && bi < enemyPool.count && enemyPool.items[bi].id === beId) {
                  applyEnemyStatus(enemyPool.items[bi], 'burn', 3.0, { dps: b.burnDps, weaponId: 'w_bbq' });
                }
              }
            }
            // Spawn fire zone 2.5s (radius 46) that applies the same burn via Stage-A status layer
            spawnFireZone(lx, ly, 46, 2.5, b.burnDps, 'w_bbq');
            spawnRingFx(lx, ly, 46, '#FF6B3C', 0.28, 3, 'ring');
            spawnParticles(lx, ly, 5, '#FF9E2C', 40, 120, 2.5, 4.5, { decorative: true });

            if (b.pierceLeft > 0) {
              // af_pierce skips the fire glob forward one more hop
              b.pierceLeft--;
              var dirAng = Math.atan2(b.lobEndY - b.lobStartY, b.lobEndX - b.lobStartX);
              b.lobStartX = lx;
              b.lobStartY = ly;
              b.lobEndX = clamp(lx + Math.cos(dirAng) * 68, 20, W - 20);
              b.lobEndY = clamp(ly + Math.sin(dirAng) * 68, 80, H - 20);
              b.lobTime = 0;
              b.lobDur = 0.24;
              b.lobArcH = 26;
            } else {
              pBulletPool.freeAt(i);
            }
          } else if (b.kind === 'scatter_main') {
            var mainR = 42;
            for (var si = enemyPool.count - 1; si >= 0; si--) {
              var se = enemyPool.items[si];
              var sdx = se.x - lx;
              var sdy = se.y - ly;
              var sDist = Math.hypot(sdx, sdy);
              if (sDist <= mainR + se.radius) {
                var snx = sDist > 0.1 ? sdx / sDist : 1;
                var sny = sDist > 0.1 ? sdy / sDist : 0;
                damageEnemy(si, b.damage, b.crit, snx * b.knockback, sny * b.knockback, { weaponId: 'w_scatter' });
              }
            }
            spawnRingFx(lx, ly, mainR, '#FF8A5C', 0.26, 4, 'ring');
            spawnParticles(lx, ly, 6, '#FF8A5C', 55, 160, 3, 5, { decorative: true });
            AudioEngine.playSfx('scatterShoot', 3, { rand: fxRng(), rate: 1.35 });

            // Burst into 5 mini bombs (+extraPierce if af_pierce rolled)
            var miniCount = 5 + Math.max(0, b.pierceLeft);
            var baseFan = simRng() * Math.PI * 2;
            var miniDmgVal = b.miniDmg;
            var miniCrit = b.critChance;
            var miniKb = b.knockback * 0.60;
            pBulletPool.freeAt(i);

            for (var mi = 0; mi < miniCount; mi++) {
              var mAng = baseFan + (mi * Math.PI * 2) / miniCount + (simRng() - 0.5) * 0.22;
              var mDist = 34 + simRng() * 24;
              var mEndX = clamp(lx + Math.cos(mAng) * mDist, 20, W - 20);
              var mEndY = clamp(ly + Math.sin(mAng) * mDist, 80, H - 20);
              var mDur = 0.26 + simRng() * 0.08;
              spawnPlayerBullet(
                lx, ly,
                (mEndX - lx) / mDur, (mEndY - ly) / mDur,
                miniDmgVal, 4.8, 0, miniKb,
                false,
                {
                  weaponId: 'w_scatter',
                  kind: 'scatter_mini',
                  color: '#FFD23C',
                  critChance: miniCrit,
                  lobStartX: lx, lobStartY: ly,
                  lobEndX: mEndX, lobEndY: mEndY,
                  lobDur: mDur, lobArcH: 26,
                  life: mDur + 0.5
                }
              );
            }
          } else if (b.kind === 'mortar_shell') {
            // w_mortar 大喇叭: splash radius 64
            var mortR = 64;
            for (var msi = enemyPool.count - 1; msi >= 0; msi--) {
              var mse = enemyPool.items[msi];
              var msdx = mse.x - lx;
              var msdy = mse.y - ly;
              var msDist = Math.hypot(msdx, msdy);
              if (msDist <= mortR + mse.radius) {
                var msnx = msDist > 0.1 ? msdx / msDist : 1;
                var msny = msDist > 0.1 ? msdy / msDist : 0;
                damageEnemy(msi, b.damage, b.crit, msnx * b.knockback, msny * b.knockback, { weaponId: 'w_mortar' });
              }
            }
            spawnRingFx(lx, ly, mortR, '#E8A33D', 0.30, 5, 'ring');
            spawnRingFx(lx, ly, mortR * 0.55, '#FFD23C', 0.22, 3, 'ring');
            spawnParticles(lx, ly, 6, '#E8A33D', 55, 165, 3, 5, { decorative: true });
            AudioEngine.playSfx('mineExplode', 3, { rand: fxRng(), rate: 0.85 });
            pBulletPool.freeAt(i);
          } else if (b.kind === 'bombtower_bomb') {
            // w_bombtower normal small bomb splash (r=34)
            var btbR = 34;
            for (var bti = enemyPool.count - 1; bti >= 0; bti--) {
              var bte = enemyPool.items[bti];
              var btdx = bte.x - lx;
              var btdy = bte.y - ly;
              var btDist = Math.hypot(btdx, btdy);
              if (btDist <= btbR + bte.radius) {
                var btnx = btDist > 0.1 ? btdx / btDist : 1;
                var btny = btDist > 0.1 ? btdy / btDist : 0;
                damageEnemy(bti, b.damage, b.crit, btnx * b.knockback, btny * b.knockback, { weaponId: 'w_bombtower' });
              }
            }
            spawnRingFx(lx, ly, btbR, '#FF5436', 0.22, 3.5, 'ring');
            spawnParticles(lx, ly, 4, '#FF8C24', 40, 120, 2, 4, { decorative: true });
            pBulletPool.freeAt(i);
          } else {
            // scatter_mini small-radius explosion
            var miniR = 30;
            for (var smi = enemyPool.count - 1; smi >= 0; smi--) {
              var sme = enemyPool.items[smi];
              var smdx = sme.x - lx;
              var smdy = sme.y - ly;
              var smDist = Math.hypot(smdx, smdy);
              if (smDist <= miniR + sme.radius) {
                var smnx = smDist > 0.1 ? smdx / smDist : 1;
                var smny = smDist > 0.1 ? smdy / smDist : 0;
                damageEnemy(smi, b.damage, b.crit, smnx * b.knockback, smny * b.knockback, { weaponId: 'w_scatter' });
              }
            }
            spawnRingFx(lx, ly, miniR, '#FFD23C', 0.20, 2.5, 'ring');
            spawnParticles(lx, ly, 3, '#FFD23C', 35, 110, 2, 3.5, { decorative: true });
            pBulletPool.freeAt(i);
          }
        }
        continue;
      }

      // Resonance res_phantom (幻影弹幕): steer phantom shot smoothly toward nearest living enemy
      if (b.isPhantom) {
        var phT = findNearestEnemy(b.x, b.y, 480);
        if (phT) {
          var curSpdPh = Math.hypot(b.vx, b.vy) || 460;
          var curAngPh = Math.atan2(b.vy, b.vx);
          var tgtAngPh = Math.atan2(phT.y - b.y, phT.x - b.x);
          var diffPh = Math.atan2(Math.sin(tgtAngPh - curAngPh), Math.cos(tgtAngPh - curAngPh));
          var maxTurnPh = 10.5 * dt;
          var newAngPh = curAngPh + clamp(diffPh, -maxTurnPh, maxTurnPh);
          b.vx = Math.cos(newAngPh) * curSpdPh;
          b.vy = Math.sin(newAngPh) * curSpdPh;
        }
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) {
        pBulletPool.freeAt(i);
        continue;
      }

      // projectile 母弹: mid-flight split into 3 projectiles at 60% damage with small spread (ROUND4 §4.1)
      if (b.isMotherBullet) {
        b.motherSplitTimer -= dt;
        if (b.motherSplitTimer <= 0) {
          var mx0 = b.x, my0 = b.y;
          var mAng0 = Math.atan2(b.vy, b.vx);
          var mSpd0 = Math.hypot(b.vx, b.vy) || 480;
          var mBaseDmg0 = b.baseDmg * 0.60;
          var mRad0 = Math.max(3.5, b.radius * 0.80);
          var mPierce0 = b.pierceLeft;
          var mKb0 = b.knockback * 0.80;
          var mWid0 = b.weaponId;
          var mKind0 = b.kind;
          var mCol0 = b.color;
          var mCrit0 = b.critChance;
          var mRemLife0 = b.life;
          var mHitHistory0 = null;
          if (b.hitCount > 0) {
            mHitHistory0 = {
              hitCount: b.hitCount,
              hitIds0: b.hitIds0,
              hitIds1: b.hitIds1,
              hitIds2: b.hitIds2,
              hitIds3: b.hitIds3,
              hitExtra: b.hitExtra.length > 0 ? b.hitExtra.slice() : null
            };
          }
          pBulletPool.freeAt(i);
          state.awakeningFx.motherSplits++;
          spawnRingFx(mx0, my0, 20, '#3CC8FF', 0.18, 2.5, 'ring');
          var spOffs = [-0.16, 0, 0.16];
          for (var msi2 = 0; msi2 < 3; msi2++) {
            var ca = mAng0 + spOffs[msi2];
            spawnPlayerBullet(
              mx0, my0,
              Math.cos(ca) * mSpd0, Math.sin(ca) * mSpd0,
              mBaseDmg0, mRad0, mPierce0, mKb0, false,
              {
                weaponId: mWid0, kind: mKind0, color: mCol0,
                critChance: mCrit0, life: mRemLife0, isMotherChild: true,
                hitHistory: mHitHistory0
              }
            );
          }
          continue;
        }
      }

      var cx = clamp(Math.floor(b.x / GRID_CELL), 0, GRID_COLS - 1);
      var cy = clamp(Math.floor(b.y / GRID_CELL), 0, GRID_ROWS - 1);
      var removed = false;

      for (var gy = Math.max(0, cy - 1); gy <= Math.min(GRID_ROWS - 1, cy + 1) && !removed; gy++) {
        for (var gx = Math.max(0, cx - 1); gx <= Math.min(GRID_COLS - 1, cx + 1) && !removed; gx++) {
          var cell = gy * GRID_COLS + gx;
          var cnt = gridCounts[cell];
          var base = cell * GRID_CAP;
          for (var k = 0; k < cnt; k++) {
            var eIdx = gridBuckets[base + k];
            if (eIdx >= enemyPool.count) continue;
            var e = enemyPool.items[eIdx];
            if (bulletAlreadyHit(b, e.id)) continue;

            var dx = e.x - b.x;
            var dy = e.y - b.y;
            var rr = b.radius + e.radius;
            if (dx * dx + dy * dy <= rr * rr) {
              var hitEnemyId = e.id;
              var hitX = b.x;
              var hitY = b.y;
              var bVx = b.vx;
              var bVy = b.vy;
              var bKind = b.kind;
              var bIsMiniPop = b.isMiniPopcorn;
              var bBaseDmg = b.baseDmg;
              var bCritChance = b.critChance;
              var bKb = b.knockback;

              recordBulletHit(b, hitEnemyId);
              var bSpd = Math.hypot(bVx, bVy) || 1;
              var hitDmg = b.damage;
              if (bKind === 'cloudline') {
                // +12% dmg per enemy pierced (per shot), unlimited pierce no falloff
                hitDmg = b.damage * (1 + 0.12 * b.piercedCount);
                b.piercedCount++;
              }
              damageEnemy(eIdx, hitDmg, b.crit, (bVx / bSpd) * bKb, (bVy / bSpd) * bKb, { weaponId: b.weaponId || 'base_gun' });

              // w_popcorn: on-hit 25% split into 2 mini pellets at 40% dmg (simRng only)
              if (bKind === 'popcorn' && !bIsMiniPop && simRng() < 0.25) {
                var travelAng = Math.atan2(bVy, bVx);
                var miniSpd = 430;
                var miniPopDmg = bBaseDmg * 0.40;
                spawnParticles(hitX, hitY, 3, '#FFF2A8', 40, 120, 2, 3.5, { decorative: true });
                for (var pi2 = 0; pi2 < 2; pi2++) {
                  var pSide = pi2 === 0 ? -1 : 1;
                  var mAng2 = travelAng + pSide * (0.45 + simRng() * 0.30);
                  spawnPlayerBullet(
                    hitX, hitY,
                    Math.cos(mAng2) * miniSpd, Math.sin(mAng2) * miniSpd,
                    miniPopDmg, 3.5, 0, bKb * 0.45,
                    false,
                    {
                      weaponId: 'w_popcorn',
                      kind: 'popcorn',
                      isMiniPopcorn: true,
                      color: '#FFE066',
                      critChance: bCritChance,
                      life: 0.48,
                      ignoreEnemyId: hitEnemyId
                    }
                  );
                }
              }

              if (b.pierceLeft > 0) {
                b.pierceLeft--;
              } else {
                pBulletPool.freeAt(i);
                removed = true;
                break;
              }
            }
          }
        }
      }
    }
  }

  function updateEnemyBullets(dt) {
    var p = state.player;
    for (var i = eBulletPool.count - 1; i >= 0; i--) {
      var b = eBulletPool.items[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) {
        eBulletPool.freeAt(i);
        continue;
      }
      // Wall & Bombtower can intercept enemy magenta plasma orbs
      var blockedByBuild = false;
      if (deployPool.count > 0) {
        for (var di2 = 0; di2 < deployPool.count; di2++) {
          var bd2 = deployPool.items[di2];
          if (bd2.hp <= 0 || (bd2.kind !== 'wall' && bd2.kind !== 'bombtower')) continue;
          var br = (bd2.radius || 18) + b.radius;
          var bdx3 = bd2.x - b.x;
          var bdy3 = bd2.y - b.y;
          if (bdx3 * bdx3 + bdy3 * bdy3 <= br * br) {
            var lost2 = Math.min(bd2.hp, b.damage);
            bd2.hp = Math.max(0, bd2.hp - b.damage);
            bd2.hitFlash = 0.12;
            if (bd2.kind === 'wall') {
              state.weaponFx.wallHpLost += lost2;
              updateWallHpField();
              AudioEngine.playSfx('wallHit', 3, { rand: fxRng() });
            }
            spawnParticles(b.x, b.y, 3, '#E8A33D', 35, 95, 2, 3.5, { decorative: true });
            eBulletPool.freeAt(i);
            blockedByBuild = true;
            break;
          }
        }
      }
      if (blockedByBuild) continue;

      var dx = p.x - b.x;
      var dy = p.y - b.y;
      var rr = p.radius + b.radius - 2;
      if (dx * dx + dy * dy <= rr * rr) {
        eBulletPool.freeAt(i);
        hurtPlayer(b.damage);
      }
    }
  }

  // ROUND 5.6c T-02: the account's first-ever xp gem pickup — XP bar flash +
  // one floater. Presentation only (fxRng floater, DOM class, profile flag).
  function teachOnFirstGemPickup(val) {
    if (state.forcedRunIndex !== null) return;
    if (!profile.teach || profile.teach.gemGot) return;
    profile.teach.gemGot = true;
    saveProfile(profile);
    if (elXpBarWrap) {
      elXpBarWrap.classList.remove('is-flash');
      void elXpBarWrap.offsetWidth;
      elXpBarWrap.classList.add('is-flash');
    }
    spawnDmgNum(state.player.x, state.player.y - state.player.radius - 6, '经验+' + (val || 1), false, -1, 'pickup');
  }

  function updateGems(dt) {
    var p = state.player;
    var pickR = state.stats.pickupRadius;
    var pickR2 = pickR * pickR;

    for (var i = gemPool.count - 1; i >= 0; i--) {
      var g = gemPool.items[i];
      g.phase += dt * 5.2;

      var dx = p.x - g.x;
      var dy = p.y - g.y;
      var d2 = dx * dx + dy * dy;

      if (!g.magnetized && d2 <= pickR2) {
        g.magnetized = true;
        g.magSpeed = 160;
      }

      if (g.magnetized) {
        var dist = Math.sqrt(d2) || 0.001;
        // Accelerating magnetic pull (faster as it gets closer, no teleporting, §7.1)
        g.magSpeed = Math.min(720, g.magSpeed + 1150 * dt);
        var step = g.magSpeed * dt;
        if (step >= dist || dist <= p.radius + 8) {
          var val = g.value;
          var kind = g.kind;
          var gx = g.x, gy = g.y;
          gemPool.freeAt(i);
          // ROUND 5.6c: collecting a marked gem retires its teach mark.
          if (state.teachFx && state.teachFx.gemMarks.length) {
            for (var tmi = state.teachFx.gemMarks.length - 1; tmi >= 0; tmi--) {
              if (state.teachFx.gemMarks[tmi].g === g) state.teachFx.gemMarks.splice(tmi, 1);
            }
          }

          spawnParticles(p.x, p.y, kind === 'chest' ? 10 : 3, kind === 'chest' ? '#FFD23C' : '#3CF0B0', 40, 120, 2, 4, { decorative: true });
          if (kind === 'chest') {
            spawnDmgNum(p.x, p.y - p.radius, '宝箱!', false, -1, 'pickup');
            AudioEngine.playSfx('chest', 1);
            addTrauma(0.26);
            state.pendingDrafts++;
            if (state.phase === 'playing') openDraftScreen(true);
          } else {
            if (kind === 'fruit') spawnDmgNum(p.x, p.y - p.radius, '+' + val, false, -1, 'pickup');
            if (kind === 'xp') teachOnFirstGemPickup(val); // ROUND 5.6c T-02
            state.runGemsCollected += val;
            AudioEngine.playSfx('pickup', 3, { rand: fxRng() });
            // Resonance res_magnetstorm (磁暴线圈): on gem pickup, shock enemies within 120px for 1.5s (cd >= 0.5s)
            if (state.resonances.res_magnetstorm && state.resonanceFx.magnetShockCd <= 0) {
              var shockHits = 0;
              var arcsShown = 0;
              for (var msi3 = 0; msi3 < enemyPool.count; msi3++) {
                var mse3 = enemyPool.items[msi3];
                var msdx3 = mse3.x - p.x;
                var msdy3 = mse3.y - p.y;
                if (msdx3 * msdx3 + msdy3 * msdy3 <= (120 + mse3.radius) * (120 + mse3.radius)) {
                  applyEnemyStatus(mse3, 'shock', 1.5);
                  shockHits++;
                  if (arcsShown < 3) {
                    spawnLightningArc([{ x: p.x, y: p.y }, { x: mse3.x, y: mse3.y }], false);
                    arcsShown++;
                  }
                }
              }
              if (shockHits > 0) {
                state.resonanceFx.magnetShockCd = 0.5;
                state.resonanceFx.magnetShockProcs++;
                spawnRingFx(p.x, p.y, 120, '#B98CFF', 0.28, 3.5, 'ring');
                spawnRingFx(p.x, p.y, 88, '#E8A33D', 0.22, 2.5, 'ring');
              }
            }
            grantXpInternal(val);
          }
          continue;
        }
        g.x += (dx / dist) * step;
        g.y += (dy / dist) * step;
      } else {
        g.x = clamp(g.x + g.vx * dt, 10, W - 10);
        g.y = clamp(g.y + g.vy * dt, 76, H - 10);
        g.vx *= Math.pow(0.05, dt);
        g.vy *= Math.pow(0.05, dt);
      }
    }
  }

  function updateJuiceOnly(dt) {
    // Trauma² screen shake (§11.2; strictly zeroed in 'off' mode, FINISH2-ORDER #4)
    var j = state.juice;
    if (getVfxLevel() === 'off') {
      j.trauma = 0;
      j.shakeX = 0;
      j.shakeY = 0;
    } else if (j.trauma > 0) {
      j.trauma = Math.max(0, j.trauma - dt * 2.2);
      var mag = j.trauma * j.trauma * 16;
      j.shakeX = (fxRng() * 2 - 1) * mag;
      j.shakeY = (fxRng() * 2 - 1) * mag;
    } else {
      j.shakeX = 0;
      j.shakeY = 0;
    }

    // Particles
    for (var i = particlePool.count - 1; i >= 0; i--) {
      var pt = particlePool.items[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        particlePool.freeAt(i);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.pow(0.12, dt);
      pt.vy *= Math.pow(0.12, dt);
    }

    // Enforce particle cap every frame in case density/settings changed (FINISH2-ORDER #3)
    enforceParticleCap();

    // Damage numbers
    for (var d = dmgNumPool.count - 1; d >= 0; d--) {
      var dn = dmgNumPool.items[d];
      dn.life -= dt;
      if (dn.life <= 0) {
        dmgNumPool.freeAt(d);
        continue;
      }
      dn.y += dn.vy * dt;
      dn.vy *= Math.pow(0.25, dt);
    }

    // Ring & slash VFX
    for (var r = ringFxPool.count - 1; r >= 0; r--) {
      var rf = ringFxPool.items[r];
      rf.life -= dt;
      if (rf.life <= 0) ringFxPool.freeAt(r);
    }

    // Speed afterimage trails
    for (var tr = trailPool.count - 1; tr >= 0; tr--) {
      var tl = trailPool.items[tr];
      tl.life -= dt;
      if (tl.life <= 0) trailPool.freeAt(tr);
    }

    // ROUND 5.6b: dash gold afterimages decay (render-only)
    for (var gh = dashGhosts.length - 1; gh >= 0; gh--) {
      dashGhosts[gh].life -= dt;
      if (dashGhosts[gh].life <= 0) dashGhosts.splice(gh, 1);
    }
  }

  // =========================================================================
  // 14. RENDERING — PRE-BAKED PIXEL-ART SPRITES (ART-ORDER, zero hot-loop baking)
  // =========================================================================
  var PixelSprites = (function () {
    var cache = {};

    function makeCanvas(w, h) {
      var cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      return cv;
    }

    function bakeMatrix(rows, palette, pxScale, makeFlash) {
      var h = rows.length;
      var w = rows[0].length;
      var s = Math.max(1, Math.round(pxScale));
      var cv = makeCanvas(w * s, h * s);
      var cx = cv.getContext('2d');
      cx.imageSmoothingEnabled = false;

      var fcv = makeFlash ? makeCanvas(w * s, h * s) : null;
      var fcx = fcv ? fcv.getContext('2d') : null;
      if (fcx) fcx.imageSmoothingEnabled = false;

      for (var y = 0; y < h; y++) {
        var row = rows[y];
        for (var x = 0; x < w; x++) {
          var ch = row.charAt(x);
          if (ch === '.' || ch === ' ') continue;
          var col = palette[ch];
          if (!col) continue;
          cx.fillStyle = col;
          cx.fillRect(x * s, y * s, s, s);
          if (fcx) {
            fcx.fillStyle = (ch === 'k') ? '#D8D8D8' : '#FFFFFF';
            fcx.fillRect(x * s, y * s, s, s);
          }
        }
      }
      return {
        canvas: cv,
        flash: fcv,
        w: w * s,
        h: h * s,
        cols: w,
        rows: h
      };
    }

    function bakeAll() {
      // --- 3 HEROES (calibrated to assets-ref/heroes-lineup.webp) ---
      // 1) Flame (烈焰): Stout orange-red armored gunner + goggles + shoulder rotary cannon + ammo belt
      cache.hero_flame = bakeMatrix([
        '....kkkkkk......',
        '...kOOOOOOk.....',
        '..kOOkGGkOOk....',
        '..kOkkkkkkOOkkkk',
        '.kOOSSkkSSOkRRRk',
        '.kOOSSkkSSOkOORk',
        '..kOkkkkkkOkkkkk',
        '.kkOOROOYROOkk..',
        'kOOROOYROOROOOk.',
        'kOORYROOROOYOOk.',
        'kORROOkkkkOOROk.',
        '.kOOkdOOOOdkOOk.',
        '.kOOkOOOOOOkOOk.',
        '..kkOOk..kOOkk..',
        '..kRRRk..kRRRk..',
        '..kkkk....kkkk..'
      ], {
        k: '#090604', O: '#FF5A3C', R: '#B82B18', S: '#F5C496',
        G: '#FFE08A', Y: '#FFD23C', d: '#6E2614'
      }, 2, true);

      // 2) Gale (疾风): Lean bright-yellow speedster + knit beanie + dark goggles + flowing yellow scarf
      cache.hero_gale = bakeMatrix([
        '....kkkkk.....',
        '...kYYYYYk....',
        '..kYYHHYYYk...',
        '..kYkkkkkYk...',
        '..kSkkWkkSk...',
        '...kSSSSSk....',
        '..kkYYYYYkkkk.',
        '.kYYYYYYYYHHYk',
        '..kYHHYkk..kYk',
        '..kYYYYk....kk',
        '..kYDDYk......',
        '..kYkkYk......',
        '..kYk.kYk.....',
        '..kYk.kYk.....',
        '..kYk.kYk.....',
        '.kYYk.kYYk....',
        '.kkkk.kkkk....'
      ], {
        k: '#090604', Y: '#FFE02E', H: '#FFF7A8', D: '#C7960E',
        S: '#F2C094', W: '#FFFFFF'
      }, 2, true);

      // 3) Maul (重锤): Hulking cyan-teal armored juggernaut + massive pauldrons + gauntlets
      cache.hero_maul = bakeMatrix([
        '.....kkkkkk.......',
        '....kCCCCCCk......',
        '....kCkCCkCk......',
        '.kkkkCTCCCCTkkkk..',
        'kCCCkCCCCCCkCCCCk.',
        'kCHCkCCCCCCkCHCCk.',
        'kCTTCCCCCCCCCTTCCk',
        'kCCkTCCCCCCTkCCCCk',
        'kCCkTTCCCCCTkCCCCk',
        'kCHkTTddddTTkCHCCk',
        'kCTkddBTTBddkCTCCk',
        '.kkkBBBBBBBBkkkkk.',
        '...kBBBBBBBBk.....',
        '...kBBBk.kBBBk....',
        '..kCCCCk.kCCCCk...',
        '..kTTCCk.kTTCCk...',
        '..kkkkk...kkkkk...'
      ], {
        k: '#090604', C: '#27E6C5', H: '#9CFFF0', T: '#139E8A',
        B: '#0E6466', d: '#0B3F42'
      }, 2, true);

      // --- 9 ENEMIES (calibrated to assets-ref/monsters-lineup.webp & boss-elite.webp) ---
      // 1) Chaser (潮涌仔): Cluster of warm pale beige/cream blobs with tiny dot eyes
      cache.enemy_chaser = bakeMatrix([
        '....kkkkk.....',
        '...kHBBBBk....',
        '..kHBBBBBBk...',
        '..kBBkBkBBk...',
        '.kkBBBBBBBkk..',
        'kHBBkBBBBHBBk.',
        'kBBBkBBBkBBBk.',
        'kBBkBBBBkBkBk.',
        'kDDSBBBBBDDDk.',
        '.kkkkDDDBkkkk.',
        '....kkkkk.....'
      ], {
        k: '#140E0A', B: '#E6D6CC', H: '#FFF6EE', D: '#A8958B', S: '#C9B7AD'
      }, 2, true);

      // 2) Dog (疾行犬): Bright yellow lean running jackal with pointed ears & long tail
      cache.enemy_dog = bakeMatrix([
        '........k..k....',
        '.......kYk.kYk..',
        '.......kYYkYYk..',
        '.kk....kYYYYYYk.',
        'kYYkkkkkYYkYYYYk',
        '.kkYYYYYYYYYYYYk',
        '..kYYYYYYYYYkkk.',
        '..kYYkDDkYYk....',
        '.kYYk....kYYk...',
        'kDDk......kDDk..',
        'kkk........kkk..'
      ], {
        k: '#140E0A', Y: '#F2D22E', D: '#A68616'
      }, 2, true);

      // 3) Charger (冲锋角兽): Chunky bright orange horned bull/brute with curved cream horns
      cache.enemy_charger = bakeMatrix([
        '.kk..........kk.',
        'kHHk........kHHk',
        'kHHk.kkkkkk.kHHk',
        '.kHOkOOOOOOkOHk.',
        '..kkOOOOOOOOkk..',
        '.kOOkOOkOOkOOOk.',
        'kOOOkOOkkOOOkOOk',
        'kOOHkOOOOOOkHOOk',
        'kOOOOkkkkkkOOOOk',
        'kOODkOOOOOOkDOOk',
        '.kOOODDDDDDOOOk.',
        '..kOOOOOOOOOOk..',
        '..kOOk....kOOk..',
        '.kDDDk....kDDDk.',
        '.kkkk......kkkk.'
      ], {
        k: '#140E0A', O: '#F2761D', D: '#A6410B', H: '#F2E4B5'
      }, 2, true);

      // 4) Spitter (喷吐者): Tall slender purple creature with huge vertical gaping mouth
      cache.enemy_spitter = bakeMatrix([
        '....kkkkk...',
        '...kPPPPPkk.',
        '...kPkPkPPPk',
        '...kPPkMMMPk',
        '...kPPkMMMPk',
        '...kPPkMMMPk',
        '...kPPkMMMPk',
        '....kPPkkk..',
        '....kPPk....',
        '..kkPPPPkk..',
        '.kPPkPPkPPk.',
        '.kPk.kPPkPk.',
        '.kPk.kDDkPk.',
        '.kk..kPkPk..',
        '.....kPkPk..',
        '.....kPkPk..',
        '.....kk.kk..'
      ], {
        k: '#140E0A', P: '#9E5CD6', D: '#5E2A91', M: '#3D165E'
      }, 2, true);

      cache.enemy_spitter_charge = bakeMatrix([
        '....kkkkk...',
        '...kPPPPPkk.',
        '...kPkPkPPPk',
        '...kPPkMMMPk',
        '...kPPkMGMPk',
        '...kPPkMGMPk',
        '...kPPkMMMPk',
        '....kPPkkk..',
        '....kPPk....',
        '..kkPPPPkk..',
        '.kPPkPPkPPk.',
        '.kPk.kPPkPk.',
        '.kPk.kDDkPk.',
        '.kk..kPkPk..',
        '.....kPkPk..',
        '.....kPkPk..',
        '.....kk.kk..'
      ], {
        k: '#140E0A', P: '#B87BFF', D: '#5E2A91', M: '#FF2EF5', G: '#FFE3FD'
      }, 2, true);

      // 5) Splitter (分裂史莱姆) + Mini: Translucent emerald-jade jelly splitting in two
      cache.enemy_splitter = bakeMatrix([
        '...kkkk..kkkk...',
        '..kGHHGk.kGHHk..',
        '.kGHHGGk.kGHHGk.',
        '.kGHGGGkkkGHGGk.',
        '.kGGGGGGkGGGGTk.',
        '.kGGHGGGGGGBGGk.',
        'kGGGGGGBGGGGGGTk',
        'kGGHGGGGGGGHGGTk',
        'kGGGGGGGGGGGGGTk',
        'kGGGGGBGGGGGTTTk',
        'kGGTTTTTTTTTTTTk',
        '.kHHHHHHHHHHHHk.',
        '..kkkkkkkkkkkk..'
      ], {
        k: '#0B2414', G: '#5CE072', H: '#C2FFBE', T: '#2A8244', B: '#8EF79E'
      }, 2, true);

      cache.enemy_splitter_mini = bakeMatrix([
        '..kkkkkk..',
        '.kGHHGGTk.',
        'kGHGGGGGTk',
        'kGGGGGGGTk',
        'kGGTTTTTTk',
        '.kHHHHHHk.',
        '..kkkkkk..'
      ], {
        k: '#0B2414', G: '#6DF798', H: '#D8FFE4', T: '#2A8244'
      }, 2, true);

      // 6) Priest (祭司怪): Floating deep crimson hooded cloak + bright red halo overhead + orb
      cache.enemy_priest = bakeMatrix([
        '..kkkkkkkkkk..',
        '.kHHHHHHHHHHk.',
        '..kkkkkkkkkk..',
        '.....kkkk.....',
        '....kRRRRk....',
        '...kRRkkRRk...',
        '...kRkkkkRk...',
        '..kRRkkkkRRk..',
        '.kRRDRRRRDDRk.',
        'kRRDRRRRRRDDRk',
        'kRDRRRRRRRRDk.',
        'kRDRRRRRRRRDk.',
        '.kkRRRRRRRRkk.',
        '...kDRRRRDk...',
        '....kkkkkk....',
        '.....kHHk.....',
        '.....kRRk.....',
        '......kk......'
      ], {
        k: '#120709', R: '#99141C', D: '#540A10', H: '#FF4D54'
      }, 2, true);

      // 7) Bomber (自爆滚球): Round red patched iron-plated bomb with sparking fuse
      cache.enemy_bomber = bakeMatrix([
        '..........kFk..',
        '.........kFYFk.',
        '........kFkFk..',
        '.......kFk.....',
        '.....kkMMkk....',
        '...kkRRRRMMk...',
        '..kHHRRMMMRRk..',
        '.kHRRMMMMMRRSk.',
        '.kRRRRMMMRRMMk.',
        '.kRMMRRRRRMMMk.',
        '.kRMMRRRRRMMMk.',
        '.kRDRRRRRRMMDk.',
        '..kDDMMMMDDDk..',
        '...kkMMMMkkk...',
        '.....kkkk......'
      ], {
        k: '#140E0A', R: '#D94641', H: '#FF847A', D: '#87221E',
        M: '#8B94A3', S: '#4E5663', F: '#FFAA22', Y: '#FFF275'
      }, 2, true);

      cache.enemy_bomber_lit = bakeMatrix([
        '.........kYYk..',
        '........kYFFYk.',
        '.........kYYk..',
        '.......kYk.....',
        '.....kkMMkk....',
        '...kkHHHHMMk...',
        '..kHHHHMMMRHk..',
        '.kHHHMMMMMRHHk.',
        '.kHHHHMMMRHMMk.',
        '.kHMMHHHHHMMMk.',
        '.kHMMHHHHHMMMk.',
        '.kHRHHHHHHMMRk.',
        '..kRRMMMMRRRk..',
        '...kkMMMMkkk...',
        '.....kkkk......'
      ], {
        k: '#140E0A', R: '#FF5436', H: '#FFF0B8', M: '#C8D0DC',
        F: '#FF5436', Y: '#FFF899'
      }, 2, true);

      // 8) Elite (精英首领): Horned orange-gold armored minotaur from boss-elite.webp right
      cache.enemy_elite = bakeMatrix([
        '.kk..............kk.',
        'kGGk............kGGk',
        'kGGk............kGGk',
        '.kGGk..kkkkkk..kGGk.',
        '..kGGkkOOOOOOkkGGk..',
        '..kkGGkOOkOOkOGGkk..',
        '.kGGGGkOOGGOOkGGGGk.',
        'kGHHGGkOOOOOOkGGHHGk',
        'kGGGGGkOGGGGOkGGGGSk',
        'kGGGGkOODDDDOOkGGGGk',
        '.kOOkOOOOOOOOOOkOOk.',
        'kOOOkOOGGGGGGOOkOOOk',
        'kGGOkOOOGGGGOOOkOGGk',
        'kOOOkOOODDDDOOOkOOOk',
        '.kkk.kOOk..kOOk.kkk.',
        '.....kOOk..kOOk.....',
        '....kDDDk..kDDDk....',
        '....kkkk....kkkk....'
      ], {
        k: '#120A05', O: '#E86E1A', D: '#963D09', G: '#FFD23C',
        H: '#FFF8C4', S: '#B88412'
      }, 2, true);

      // 9) Boss (虚空巨像): Obsidian basalt golem with glowing lava veins from boss-elite.webp left
      var bossGrid = [
        '........kkkkkkkk........',
        '......kkSSLLLLSSkk......',
        '.....kSSSLSSSSLLSSk.....',
        '.....kSSLSSLLSSSLSk.....',
        '....kSSSEESSSSEESSSk....',
        '....kSSSLSSSSSSLSSSk....',
        '..kkkDDSSLLLLLLSSDDkkk..',
        '.kSSSSDDSSSSSSSSDDSSSSk.',
        'kSSSLSSDDSSSSSSDDSSLSSSk',
        'kSSLLSSkSSSLSSSkSSLLSSSk',
        'kSSDDSSkSSLLSSSkSSDDSSSk',
        'kSSSSSSkSSSLSSSkSSSSSSSk',
        'kSSSLSSkSSLLSSSkSSSLSSSk',
        'kSSLLSSkSSDDSSSkSSLLSSSk',
        'kDDSSDDkSSLSSSLkDDSSDDk.',
        'kSSSLSSkSDLLLDDkSSSLSSk.',
        'kSSLLSSkSSSSSSSkSSLLSSk.',
        'kSSDDSSDDSSSSSDDSSDDSSk.',
        '.kSSSLSSDDSSSDDSSLSSSk..',
        '.kSSLLSSDDDDDDDSSLLSSk..',
        '..kSSDDSSSSSSSSSDDSSk...',
        '...kkDDSSk..kSSDDkk.....',
        '.....kkkk....kkkk.......'
      ];
      cache.enemy_boss = bakeMatrix(bossGrid, {
        k: '#090706', S: '#454340', D: '#2A2927', L: '#FF541C', E: '#FFEA55'
      }, 4, true);

      cache.enemy_boss_p2 = bakeMatrix(bossGrid, {
        k: '#090706', S: '#3C363B', D: '#221E24', L: '#FF2EF5', E: '#FFE3FD'
      }, 4, true);

      // Loom Spider: 26x20, with open gaps between the legs and one white eye.
      var spiderTorso = [
        '.......kkkkkkkkkkkk.......',
        '.....kkSSSSSSSSSSSSkk.....',
        '....kSSSSSSSSSSSSSSSSk....',
        '...kSkSSSKKKKKKKKSSSkSk...',
        '..kSSkSSSLSSSSSSLSSSkSSk..',
        '.kSk.kSSLLLLLLLLLLSSk.kSk.',
        'kSk..kSSSSSSSSSSSSSSk..kSk',
        'kS..kkSSSKKKKKKKKSSSkk..Sk',
        'k...kSSSSSSSSSSSSSSSSk...k',
        '...kSkSSSSSSSSSSSSSSkSk...',
        '.kkSk..kSSSSSSSSSSk..kSkk.',
        'kSSk..kSSSSSSSSSSSSk..kSSk',
        'k....kSkSSKKKKKKSSkSk....k',
        '....kSk.kkSSELSSkk.kSk....',
        '...kSk....kSSSSk....kSk...'
      ];
      var spiderCrossTorso = spiderTorso.slice();
      spiderCrossTorso.splice(2, 7,
        '....kSSSSSSSLLSSSSSSSk....',
        '...kSkSSSKKKLLKKKSSSkSk...',
        '..kSSkSSSLSSLLSSLSSSkSSk..',
        '.kSk.kSSLLLLLLLLLLSSk.kSk.',
        'kSk..kSSSSSSLLSSSSSSk..kSk',
        'kS..kkSSSKKKLLKKKSSSkk..Sk',
        'k...kSSSSSSSLLSSSSSSSk...k'
      );
      var spiderPalette = { k: '#20243A', K: '#323C57', S: '#465777', L: '#BAF4FF', E: '#FFFFFF' };
      cache.enemy_loom_spider = bakeMatrix(spiderTorso.concat([
        '...kk....kSSkkSSk....kk...',
        '........kSSk..kSSk........',
        '........kLk....kLk........',
        '.........k......k.........',
        '..........................'
      ]), spiderPalette, 4, true);
      cache.enemy_loom_spider_weave = bakeMatrix(spiderTorso.concat([
        '...kk....kSk..kSk....kk...',
        '........kSk....kSk........',
        '.......kSLk....kLSk.......',
        '......kLk........kLk......',
        '......kk..........kk......'
      ]), spiderPalette, 4, true);
      cache.enemy_loom_spider_p2 = bakeMatrix(spiderCrossTorso.concat([
        '...kk...kSSk..kSSk...kk...',
        '.......kSSk....kSSk.......',
        '......kSLk......kLSk......',
        '.....kLk..........kLk.....',
        '.....kk............kk.....'
      ]), spiderPalette, 4, true);
      cache.enemy_loom_spider_p2_weave = bakeMatrix(spiderCrossTorso.concat([
        '...kk..kkSSk..kSSkk..kk...',
        '.....kkSSk......kSSkk.....',
        '....kSSLk........kLSSk....',
        '...kLkk............kkLk...',
        '..kkk................kkk..'
      ]), spiderPalette, 4, true);

      // Furnace Snail: spiral shell over a thin foot, with the core hanging
      // in the opening. The second-phase crack breaks the spiral.
      var furnaceShell = [
        '........ddddddd.........',
        '......ddsssssssdd.......',
        '.....dssrrrrrrrssd......',
        '....dsrrddddddrrrsd.....',
        '...dsrrddssssddrrrsd....',
        '...dsrddsrrrrsddrrsd....',
        '..dsrrdsrrddrrsdrrrsd...',
        '..dsrrdsrdllrrsdrrrsd...',
        '..dsrrdsrdrrrdssrrrsd...',
        '..dsrrdsrrddddsrrrrsd...',
        '..dsrrddsssssrrrrrrsd...',
        '...dsrrrddrrrrrrrrsd....',
        '...dssrrrddddrrrrssd....',
        '....ddlllddddrrlldd.....'
      ];
      var furnaceCrack = furnaceShell.slice();
      furnaceCrack.splice(4, 9,
        '...dsrrddssssddrrcrd....',
        '...dsrddsrrrrsdrclsd....',
        '..dsrrdsrrddrrsclrrsd...',
        '..dsrrdsrdllrdclrrrsd...',
        '..dsrrdsrdrrrclrrrrsd...',
        '..dsrrdsrrddrcdrrrrsd...',
        '..dsrrddssslcdrrrrrsd...',
        '...dsrrrddlcdrrrrrsd....',
        '...dssrrrdclrrrrlssd....'
      );
      var furnaceOpen = [
        '....dllld...cc..dld.....',
        '...dllld...cccc..dld....',
        '...ddld...lccccl..dd....',
        '.........llcccl.........',
        '..........lll...........'
      ];
      var furnaceClosed = [
        '......dlddddddldd.......',
        '......dlllddlllld.......',
        '......dlllddlllld.......',
        '......dssrddrssrd.......',
        '.......ddddddddd........'
      ];
      var furnaceOpenP2 = [
        '...dld.....ccc..dld.....',
        '..dlll....lcccc..dld....',
        '..ddd....llcccc...dld...',
        '.........lcccll....dd...',
        '..........lll...........'
      ];
      var furnaceClosedP2 = [
        '.....dlddddddldd........',
        '.....dlllddllldld.......',
        '.....dlllddllldlld......',
        '.....dssrdddsllldd......',
        '......ddddd.ddddd.......'
      ];
      var furnaceFoot = [
        '....ddddddddddddddd.....',
        '..ddbbbbbbbbbbbbbbbddd..',
        '.dddddddddddddddddddddd.'
      ];
      var furnacePalette = { d: '#392933', r: '#B56458', s: '#D18A72', b: '#74525B', c: '#FFF1CB', l: '#F6CA65' };
      cache.enemy_furnace_snail = bakeMatrix(furnaceShell.concat(furnaceOpen, furnaceFoot), furnacePalette, 4, true);
      cache.enemy_furnace_snail_closed = bakeMatrix(furnaceShell.concat(furnaceClosed, furnaceFoot), furnacePalette, 4, true);
      cache.enemy_furnace_snail_p2 = bakeMatrix(furnaceCrack.concat(furnaceOpenP2, furnaceFoot), furnacePalette, 4, true);
      cache.enemy_furnace_snail_p2_closed = bakeMatrix(furnaceCrack.concat(furnaceClosedP2, furnaceFoot), furnacePalette, 4, true);

      // Step Owl. Folded wings and inward ear tufts signal the listening pose.
      var owlEars = [
        '........................',
        '..dd................dd..',
        '..dld..............dld..',
        '..dsld...dddddd...dlsd..',
        '...dssdddssssssdddssd...',
        '...dsllssssssssssllsd...'
      ];
      var owlEarsP2 = [
        '.dd..................dd.',
        '.dld................dld.',
        '.dsl.dd..........dd.lsd.',
        '..dsl.dlddddddddld.lsd..',
        '..ddssdlssssssssldssdd..',
        '...dsllssssssssssllsd...'
      ];
      var owlListeningEars = [
        '........................',
        '....dd............dd....',
        '....dld..........dld....',
        '.....dld.dddddd.dld.....',
        '....ddlsdssssssdsldd....',
        '...dssllssssssssllssd...'
      ];
      var owlListeningEarsP2 = [
        '...dd..............dd...',
        '...dld....dddd....dld...',
        '....dld..dlddld..dld....',
        '....ddlddlsssslddldd....',
        '....ddlsdssssssdsldd....',
        '...dssllssssssssllssd...'
      ];
      var owlFace = [
        '..dssllllllllllllllssd..',
        '..dsllffeeeddeeeffllsd..',
        '..dsffeeeffddffeeeffsd..',
        '..dslfedfeebbeefdeflsd..',
        '..dslfedfeelleefdeflsd..',
        '..dsllfefffddfffefllsd..',
        '..ddssllffsddsffllssdd..'
      ];
      var owlWings = [
        '.dlsdssssssddssssssdsld.',
        '.dlssdsfsssddsssfsdssld.',
        '.dlsssdsfssddssfsdsssld.',
        '.ddlsdsfsfsddsfsfsdsldd.',
        '..dsldsssssddsssssdlsd..',
        '...ddldsssd..dsssdldd...',
        '....ddldsd....dsdldd....'
      ];
      var owlFoldedWings = [
        '...dsdsssss..sssssdsd...',
        '...dlsdssssddssssdsld...',
        '...dlssdsfsddsfsdssld...',
        '...ddsldsssddsssdlsdd...',
        '....ddsldssddssdlsdd....',
        '.....ddslds..sdlsdd.....',
        '......ddld....dldd......'
      ];
      var owlFeet = [
        '.....dsddd....dddsd.....',
        '.....dd.dld..dld.dd.....',
        '........ddd..ddd........',
        '........................'
      ];
      var owlFeetP2 = [
        '.....dsdll....lldsd.....',
        '.....dd.dld..dld.dd.....',
        '........ddd..ddd........',
        '........................'
      ];
      var owlPalette = { d: '#262035', s: '#655480', f: '#F2DFEA', e: '#DEC1E4', l: '#CF9CF5', b: '#FFE8A5' };
      cache.enemy_step_owl = bakeMatrix(owlEars.concat(owlFace, owlWings, owlFeet), owlPalette, 4, true);
      cache.enemy_step_owl_listen = bakeMatrix(owlListeningEars.concat(owlFace, owlFoldedWings, owlFeet), owlPalette, 4, true);
      cache.enemy_step_owl_p2 = bakeMatrix(owlEarsP2.concat(owlFace, owlWings, owlFeetP2), owlPalette, 4, true);
      cache.enemy_step_owl_p2_listen = bakeMatrix(owlListeningEarsP2.concat(owlFace, owlFoldedWings, owlFeetP2), owlPalette, 4, true);

      // Shade Lizard: 27x20, low belly, high 3-plate spine (flipped into 2 copper-red
      // protrusions in P2), stepped long tail, open gaps between 4 feet, lifted square
      // ivory brow-eye in the gaze pose.
      var lizardTopP1 = [
        '...........................',
        '...........................',
        '...........................',
        '.......dddd.dddd.dddd......',
        '......dhhhhdhhhhdhhhhd.....',
        '......dssssdssssdssssd.....',
        '.....ddssssdssssdssssdd....',
        '..ddddsssssssssssssssdd....',
        '.dhhhsssssssssssssssssdd...',
        'dhseedsssssssssssssssssdd..',
        'dssssdssssssssssssssssssdd.',
        'dssssdsssssssssssssssssssd.',
        '.ddddssuuuuuuuuuuuuussddssd'
      ];
      var lizardTopP1Gaze = [
        '...........................',
        '...........................',
        '...........................',
        '..dddd.dddd.dddd.dddd......',
        '.dhhhddhhhhdhhhhdhhhhd.....',
        'dhdeeedssssdssssdssssd.....',
        'dheeeedssssdssssdssssdd....',
        'dhdeeedssssssssssssssdd....',
        '.dssssdsssssssssssssssdd...',
        '..ddddsssssssssssssssssdd..',
        '....ddssssssssssssssssssdd.',
        '....ddsssssssssssssssssssd.',
        '....dssuuuuuuuuuuuuussddssd'
      ];
      var lizardTopP2 = [
        '......ddddd.....ddddd......',
        '.....dwwwwwd...dwwwwwd.....',
        '.....drrrrrd...drrrrrd.....',
        '.....drrerrd...drrerrd.....',
        '.....drrrrrdd.ddrrrrrd.....',
        '.....ddrrrrrdddrrrrrdd.....',
        '.....ddssssdrrrdssssdd.....',
        '..ddddsssssssssssssssdd....',
        '.dhhhsssssssssssssssssdd...',
        'dhseedsssssssssssssssssdd..',
        'dssssdssssssssssssssssssdd.',
        'dssssdsssssssssssssssssssd.',
        '.ddddssuuuuuuuuuuuuussddssd'
      ];
      var lizardTopP2Gaze = [
        '......ddddd.....ddddd......',
        '.....dwwwwwd...dwwwwwd.....',
        '.....drrrrrd...drrrrrd.....',
        '..dddddrrerrd.ddrrerrd.....',
        '.dhhhddrrrrrdd.drrrrrd.....',
        'dhdeeedrrrrrdddrrrrrdd.....',
        'dheeeedssssdrrrdssssdd.....',
        'dhdeeedssssssssssssssdd....',
        '.dssssdsssssssssssssssdd...',
        '..ddddsssssssssssssssssdd..',
        '....ddssssssssssssssssssdd.',
        '....ddsssssssssssssssssssd.',
        '....dssuuuuuuuuuuuuussddssd'
      ];
      var lizardLower = [
        '....dssuuuuuuuuuuuuussd.dsd',
        '....ddduuuuuuuuuuuuuudd.dsd',
        '....dssddssddddssddssd...dd',
        '....dsd..dsd..dsd..dsd.....',
        '...ddsd..dsd..dsd..dsdd....',
        '...ddd...ddd..ddd...ddd....',
        '...........................'
      ];
      var lizardPalette = {
        d: '#302522', s: '#C78352', h: '#DDA06B', u: '#8A5438',
        e: '#FFF0B7', r: '#F28B52', w: '#FFBE85'
      };
      cache.enemy_shade_lizard = bakeMatrix(lizardTopP1.concat(lizardLower), lizardPalette, 4, true);
      cache.enemy_shade_lizard_gaze = bakeMatrix(lizardTopP1Gaze.concat(lizardLower), lizardPalette, 4, true);
      cache.enemy_shade_lizard_p2 = bakeMatrix(lizardTopP2.concat(lizardLower), lizardPalette, 4, true);
      cache.enemy_shade_lizard_p2_gaze = bakeMatrix(lizardTopP2Gaze.concat(lizardLower), lizardPalette, 4, true);

      // Wind Antelope: 25x23, high shoulder, slender legs with open gaps between 4 hooves,
      // tall twin pale-bone horns carrying pennant flags; stamp raises the foreleg and spreads
      // both horn flags; phase two adds outward-angled bright gold forks near the horn tips.
      var antelopeTopP1 = [
        '......dd....dd...........',
        '.....dbbd..dbbd..........',
        '.....dbbd..dbbd..........',
        '.....dbbddd.dbbddd.......',
        '......dbbwbd.dbbwbd......',
        '......dbbbbd.dbbbbd......',
        '......dbbd...dbbd........',
        '.....ddbbddddbbdd........',
        '....dhhhhhsshhhhd........'
      ];
      var antelopeTopP1Stamp = [
        '......dd....dd...........',
        '.....dbbd..dbbd..........',
        '.....dbbdddddbbdddd......',
        '.....dbbwwbbdbbwwwbd.....',
        '......dbbbbddbbbbbbd.....',
        '......dbbdd..dbbbddd.....',
        '......dbbd...dbbd........',
        '.....ddbbddddbbdd........',
        '....dhhhhhsshhhhd........'
      ];
      var antelopeTopP2 = [
        '...dd.dd....dd.dd........',
        '..dggdbbd..dbbdggd.......',
        '...dddbbd..dbbddgd.......',
        '.....dbbddd.dbbddd.......',
        '......dbbwbd.dbbwbd......',
        '......dbbgbd.dbbgbd......',
        '......dbbd...dbbd........',
        '.....ddbbddddbbdd........',
        '....dhhhhhsshhhhd........'
      ];
      var antelopeTopP2Stamp = [
        '...dd.dd....dd.dd........',
        '..dggdbbd..dbbdggd.......',
        '...dddbbdddddbbdddd......',
        '.....dbbwwbbdbbwwwbd.....',
        '......dbbgbddbbbgbbd.....',
        '......dbbdd..dbbbddd.....',
        '......dbbd...dbbd........',
        '.....ddbbddddbbdd........',
        '....dhhhhhsshhhhd........'
      ];
      var antelopeBody = [
        '..dddssshhhhdddd.........',
        '.dhhdwdsshhhhhhddd.......',
        'dhhssssshhhhhhhhhhd......',
        'dssssdshhssssssssssdd..dd',
        '.dddd..dsssssssssssssddbd',
        '.......dssssuuuuuusssddd.',
        '.......duuuuuuuuuuuuud...'
      ];
      var antelopeLegsIdle = [
        '.......dssddsuudddssdd...',
        '.......dsd..dud..dsd.dd..',
        '.......dsd..dud..dsd.dsd.',
        '.......dsd..dud..dsd.dsd.',
        '.......dbd..dbd..dbd.dbd.',
        '.......ddd..ddd..ddd.ddd.',
        '.........................'
      ];
      var antelopeLegsStamp = [
        '....ddddssddsuudddssdd...',
        '...dbddssdd.dud..dsd.dd..',
        '...ddd.ddd..dud..dsd.dsd.',
        '............dud..dsd.dsd.',
        '............dbd..dbd.dbd.',
        '............ddd..ddd.ddd.',
        '.........................'
      ];
      var antelopePalette = {
        d: '#23343A', s: '#5E948C', h: '#84B7AF', u: '#3B6260',
        b: '#FFF1CD', g: '#F6CA65', w: '#FFFFFF'
      };
      cache.enemy_wind_antelope = bakeMatrix(antelopeTopP1.concat(antelopeBody, antelopeLegsIdle), antelopePalette, 4, true);
      cache.enemy_wind_antelope_stamp = bakeMatrix(antelopeTopP1Stamp.concat(antelopeBody, antelopeLegsStamp), antelopePalette, 4, true);
      cache.enemy_wind_antelope_p2 = bakeMatrix(antelopeTopP2.concat(antelopeBody, antelopeLegsIdle), antelopePalette, 4, true);
      cache.enemy_wind_antelope_p2_stamp = bakeMatrix(antelopeTopP2Stamp.concat(antelopeBody, antelopeLegsStamp), antelopePalette, 4, true);

      // --- ROUND 5.5 NEW ENEMIES (original matrices, family-color discipline) ---
      // 10) Shieldbearer (壳甲卫): squat steel-blue tortoise-knight; the pale
      // shield face fills the front so the block direction reads at a glance.
      cache.enemy_shieldbearer = bakeMatrix([
        '.....kkkkkkkk.....',
        '....kSSSSSSSSk....',
        '...kSLLLLLLLLSk...',
        '..kSLLLLLLLLLLSk..',
        '..kSLLkLLLLkLLSk..',
        '..kSLLLLLLLLLLSk..',
        '..kSLLLDDDDLLLSk..',
        '..kSLLLLLLLLLLSk..',
        '...kSLLLLLLLSk....',
        '....kkSSSSkk......',
        '...kSSk..kSSk.....',
        '..kDDDk..kDDDk....',
        '..kkkk....kkkk....'
      ], {
        k: '#10131A', S: '#5B82A8', L: '#DCEBF7', D: '#33506E'
      }, 2, true);

      // 11) Orbiter (环轨蜂): palm-sized silver rotor-wasp, single red eye.
      cache.enemy_orbiter = bakeMatrix([
        '.kk..........kk.',
        'kWWk........kWWk',
        '.kWWkkkkkkkWWk..',
        '..kWkSSSSSSk....',
        '...kSSRRSSSk....',
        '...kSSSSSSSk....',
        '....kSDDDSk.....',
        '.....kSSSk......',
        '....kSk.kSk.....',
        '....kk...kk.....'
      ], {
        k: '#14161C', W: '#BFEFFF', S: '#C9C9D1', D: '#7A7A85', R: '#FF4040'
      }, 2, true);

      // 12) Blinker (闪烁猎手): pale hooded wraith, violet seams, magenta eyes.
      cache.enemy_blinker = bakeMatrix([
        '.....kkkkkk.....',
        '....kWWWWWWk....',
        '...kWWWWWWWWk...',
        '...kWEMMWEMMWk..',
        '...kWWWWWWWWk...',
        '....kWWVVWWk....',
        '...kWWWWWWWWk...',
        '..kVkWWWWWWkVk..',
        '..kVk.WWWWVkVk..',
        '..kk..kWWk..kk..',
        '......kWWk......',
        '......kVVk......',
        '.....kk..kk.....'
      ], {
        k: '#12101F', W: '#D9D4F5', V: '#8A7FFF', E: '#2A2160', M: '#FF2EF5'
      }, 2, true);

      // 13) Broodmother (滋生母体): bloated olive egg-sac, pale eggs showing.
      cache.enemy_broodmother = bakeMatrix([
        '......kkkkkk......',
        '....kkGGGGGGkk....',
        '...kGGkGGGGkGGk...',
        '..kGGGGGGGGGGGGk..',
        '..kGEEkGGGGkEEGk..',
        '.kGGGGGGGGGGGGGGk.',
        '.kGEEGGkDDkGGEEGk.',
        '.kGGGGGGGGGGGGGGk.',
        '..kGEEkGGGGkEEGk..',
        '..kGGGGkDDkGGGGk..',
        '...kkGGGGGGkk.....',
        '....kDk....kDk....',
        '...kDDk....kDDk...',
        '...kkk......kkk...'
      ], {
        k: '#131A08', G: '#9DB45C', D: '#5F7434', E: '#EAF2C0'
      }, 2, true);

      // 14) Burrower (潜地兽): stocky brown mole, cream claws, pink drill nose.
      cache.enemy_burrower = bakeMatrix([
        '.....kkkkkkk......',
        '....kBBBBBBBk.....',
        '...kBBkBBBkBBk....',
        '...kBBBBBBBBBk....',
        '....kBBNNNBBk.....',
        '.kk.kBBNNNBBk.kk..',
        'kCCkBBBBBBBBBkCCk.',
        'kCCkBBDDDDDDBBkCCk',
        '.kk.BBBBBBBBB.kk..',
        '....kBBk.kBBk.....',
        '...kDDDk.kDDDk....',
        '...kkkk...kkkk....'
      ], {
        k: '#170D04', B: '#B07A45', D: '#6B4423', C: '#F2E4B5', N: '#E88CA0'
      }, 2, true);

      // Burrower underground: churned dirt mound with pebbles (only trace shown).
      cache.enemy_burrower_dirt = bakeMatrix([
        '................',
        '................',
        '.....kkkkkk.....',
        '...kkDDDDDDkk...',
        '..kDDBBDDDDBBDk.',
        '.kDDDDDBBDDDDDk.',
        '.kBDDDDDDDDBBDk.',
        '..kkDDDDDDDkk...',
        '....kkkkkkkk....'
      ], {
        k: '#170D04', B: '#B07A45', D: '#6B4423'
      }, 2, true);

      // 15) Anchor (重力锚): squat iron golem, amber gravity core in the chest.
      cache.enemy_anchor = bakeMatrix([
        '......kkkkkk......',
        '.....kIIIIIIk.....',
        '.....kIkIIkIk.....',
        '....kkIIIIIIkk....',
        '..kkIIkIIIIkIIkk..',
        '.kIIIkICCCkIIIk...',
        '.kIIIkICCCkIIIk...',
        '.kDIIkICCCkIIDk...',
        '..kIIIkIIkIIIk....',
        '..kDIIkIIkIIDk....',
        '...kkIIIIIIkk.....',
        '....kIIk.kIIk.....',
        '...kDDDk.kDDDk....',
        '..kDDDDk.kDDDDk...',
        '..kkkkk...kkkkk...'
      ], {
        k: '#0D0B08', I: '#8E8875', D: '#55503F', C: '#FFB03A'
      }, 2, true);

      // 16) Kiter (风筝射手, ROUND 5.12a): teal wing-cloaked archer imp —
      // kite wings out, bow at its right side, amber eyes
      cache.enemy_kiter = bakeMatrix([
        '......kkkk.....',
        '.....kTTTTk....',
        '....kTEETETk...',
        '....kTTTTTTk...',
        '..kkTTTTTTTTkk.',
        '.kWWkTDDDTTkBk.',
        '.kWWkTDDDTTkBk.',
        '..k.kTTTTTTkBk.',
        '....kTDDDTTk.k.',
        '....kTTTTTTk...',
        '.....kD..Dk....',
        '....kDD..DDk...',
        '....kkk...kkk..'
      ], {
        k: '#06231E', T: '#3FD9C0', D: '#1E8A76', W: '#E8FBF5', B: '#B0793F', E: '#FFD23C'
      }, 2, true);

      // 16b) Kiter charge (bow drawn, eyes lit) — the 0.35s shot telegraph
      cache.enemy_kiter_charge = bakeMatrix([
        '......kkkk.....',
        '.....kTTTTk....',
        '....kTEETETk...',
        '....kTTTTTTk...',
        '..kkTTTTTTTTkk.',
        '.kWWkTDDDTTkBk.',
        '.kWWkTDDDTTkBk.',
        '..k.kTTTTTTkBk.',
        '....kTDDDTTk.k.',
        '....kTTTTTTk...',
        '.....kD..Dk....',
        '....kDD..DDk...',
        '....kkk...kkk..'
      ], {
        k: '#06231E', T: '#3FD9C0', D: '#1E8A76', W: '#E8FBF5', B: '#FFD23C', E: '#FFF6C9'
      }, 2, true);

      // 17) Runner (衔宝兽, ROUND 5.12a): fleet gold treasure beast — long
      // legs, magenta gem saddle blazing on its back
      cache.enemy_runner = bakeMatrix([
        '....kk......kk...',
        '...kGGk....kGGk..',
        '...kGEGGGGGGk....',
        '..kGGkMMMMMkGGGk.',
        '..kGGMMMMMMMGGGk.',
        '.kGGGMMMMMGGGGGk.',
        '.kGGGGGGGGGGGk...',
        '..kGGk....kGGk...',
        '.kGGGk....kGGGk..',
        '.kDDDk....kDDDk..',
        '.kkkk......kkkk..'
      ], {
        k: '#140E0A', G: '#FFC93C', M: '#FF2EF5', E: '#3A2403', D: '#8A5E0B'
      }, 2, true);

      // 18) Miner (布雷魔偶, ROUND 5.12a): squat slate golem, warning-orange
      // visor and furnace core — the ground it paints is the real threat
      cache.enemy_miner = bakeMatrix([
        '....kkkkkkk....',
        '...kSSSSSSSk...',
        '..kSSkOOOkSSk..',
        '..kSSSSSSSSSk..',
        '.kSSSkOOOSSSk..',
        '.kDDkSOOOSkDDk.',
        '.kDDkSSSSSkDDk.',
        '..kkSSSSSSSkk..',
        '....kSSkSSk....',
        '...kDDDkDDDk...',
        '...kkkk.kkkk...'
      ], {
        k: '#0B0E14', S: '#5B6B7F', D: '#39434F', O: '#FF6A2A'
      }, 2, true);

      // --- DEPLOYABLES & WEAPONS (calibrated to assets-ref/weapons-lineup.webp) ---
      // Turret (spider-leg orange/steel deployable turret with gears & barrel)
      cache.dep_turret = bakeMatrix([
        '..........kkkk..',
        '.........kMMHMk.',
        '........kMMMk...',
        '..k..kkkkMMk....',
        '.kMkkOOOOOMk....',
        '.kMkOOHHOOk.....',
        'kMMkOOOOOOk.....',
        '.kk.kMMMMk......',
        '..kkkSSSSkkk....',
        '.kOOOkOOOkOOk...',
        '.kMMkMMMMkMMk...',
        'kMMk.kMMk.kMMk..',
        'kkk..kkkk..kkk..'
      ], {
        k: '#0E0906', O: '#E8A33D', H: '#FFE08A', M: '#9BA4B2', S: '#5B6270'
      }, 2, false);

      // Sapling Trees (4 growth stages: 0..3)
      cache.dep_tree_0 = bakeMatrix([
        '....kk..kk....',
        '...kGGkkGGk...',
        '....kGHHGk....',
        '.....kTTk.....',
        '.....kTTk.....',
        '....kkkkkk....'
      ], { k: '#0E1C0D', G: '#8BD450', H: '#D2FF99', T: '#6B4423' }, 2, false);

      cache.dep_tree_1 = bakeMatrix([
        '....kkkkkk....',
        '..kkGGHHGGkk..',
        '.kGGGGGGGGGGk.',
        '.kDDGGGGGGDDk.',
        '...kkTTTTkk...',
        '.....kTTk.....',
        '.....kTTk.....',
        '....kkkkkk....'
      ], { k: '#0E1C0D', G: '#8BD450', H: '#D2FF99', D: '#4E8F2E', T: '#6B4423' }, 2, false);

      cache.dep_tree_2 = bakeMatrix([
        '....kkkkkk....',
        '..kkGHHHHGkk..',
        '.kGGGGGGGGGGk.',
        'kGGGGGGGGGGGGk',
        'kDDGGGGGGGGDDk',
        '.kkDDGGGGDDkk.',
        '....kTTTTk....',
        '....kTTTTk....',
        '...kTTkkTTk...',
        '...kkk..kkk...'
      ], { k: '#0E1C0D', G: '#72DE64', H: '#D2FF99', D: '#388538', T: '#6B4423' }, 2, false);

      cache.dep_tree_3 = bakeMatrix([
        '....kkkkkk....',
        '..kkCHHHHCkk..',
        '.kCCYYCCYYCCk.',
        'kCCCYYCCYYCCCk',
        'kDCCCCCCCCCCDk',
        'kDDCCCYYCCCDDk',
        '.kkDDCCCCDDkk.',
        '....kTTTTk....',
        '....kTTTTk....',
        '...kTTkkTTk...',
        '...kkk..kkk...'
      ], { k: '#091F18', C: '#3CF0B0', H: '#C4FFEA', D: '#1A8C66', Y: '#FFD23C', T: '#6B4423' }, 2, false);

      // Satellite Knife (silver-blue dagger from weapons-lineup.webp top-right)
      cache.wpn_orbit_blade = bakeMatrix([
        '....kkk....',
        '...kWHWk...',
        '...kSWSk...',
        '...kSWSk...',
        '...kSWSk...',
        '...kSWSk...',
        '.kkkBBBkkk.',
        '.kBBBHBBBk.',
        '...kkBkk...',
        '....kBk....',
        '....kkk....'
      ], { k: '#111824', W: '#FFFFFF', H: '#D8ECFF', S: '#8AB0D6', B: '#4C6B8C' }, 2, false);

      // Bee Rotary Cannon (w_bee 蜂刺轮炮: original pixel matrix, gun-blue + honey-gold rotary drum & multi-barrels)
      cache.wpn_bee = bakeMatrix([
        '..kkkk........',
        '.kCYYCk.......',
        'kCYHHYkkkkkkkk',
        'kCYYYYkMHMHMHk',
        'kCYDDYkSSSSSSk',
        'kCYYYYkMHMHMHk',
        'kCYHHYkkkkkkkk',
        '.kCYYCk.......',
        '..kkkk........'
      ], {
        k: '#0E0906', C: '#3CC8FF', Y: '#FFD23C', H: '#FFF6B8',
        D: '#C87814', M: '#A8B6C8', S: '#4C5668'
      }, 2, false);

      // Duet Twin Cannon (w_duet 鸳鸯铳: original pixel matrix, alternating cyan/gold twin barrels)
      cache.wpn_duet = bakeMatrix([
        '..kkkkkkkkkkk',
        '.kBCCkCMWMMCk',
        'kBBBBkCCCCCCk',
        'kBWWBkSSSSSSk',
        'kBBBBkkkkkkkk',
        'kBYYBkYYYYYYk',
        '.kYYBkYMWMMYk',
        '..kSkkkkkkkkk',
        '..kkk........'
      ], {
        k: '#0E0906', C: '#3CC8FF', B: '#1B6FA8', Y: '#FFD23C',
        W: '#FFFFFF', M: '#A8B6C8', S: '#4C5668'
      }, 2, false);

      // Popcorn Scattergun (w_popcorn 爆米花喷子: original pixel matrix, flared blunderbuss & amber kernel drum)
      cache.wpn_popcorn = bakeMatrix([
        '..........kkkk',
        '..kkkkkk.kMMWk',
        '.kBCCCCkkkMMMk',
        'kBCOYOCMMMSSSk',
        'kBCOOYOMMMMMMk',
        'kBCOYOCMMMSSSk',
        '.kBBBBkkkkMMMk',
        '..kSSk...kMMWk',
        '..kkkk....kkkk'
      ], {
        k: '#0E0906', C: '#3CC8FF', B: '#1B6FA8', O: '#FF9E2C',
        Y: '#FFE066', M: '#A8B6C8', S: '#4C5668', W: '#FFFFFF'
      }, 2, false);

      // Cloudline Railgun (w_cloudline 穿云线: original pixel matrix, long slender ice-cyan rail rifle)
      cache.wpn_cloudline = bakeMatrix([
        '..kkkkkkkkkkkkkk',
        '.kBCCCCMMIMMMIMk',
        'kBWWWWIIIIIIIIWk',
        'kBBBBBMSSSSSSSMk',
        'kBCCCCMMIMMMIMMk',
        '.kkBBkkkkkkkkkkk',
        '..kkk...........'
      ], {
        k: '#0E0906', C: '#3CC8FF', B: '#1B6FA8', I: '#6BE0FF',
        W: '#FFFFFF', M: '#A8B6C8', S: '#4C5668'
      }, 2, false);

      // Jumpvolt Arc Rifle (w_jumpvolt 跳跳电: original pixel matrix, twin-pronged electric tesla emitter)
      cache.wpn_jumpvolt = bakeMatrix([
        '.......kkkkkkk',
        '..kkkkkEEWWEkk',
        '.kBCCCMkSSkkkk',
        'kBCEECMMk.....',
        'kBCWWCMMk.....',
        'kBCEECMMk.....',
        '.kBCCCMkSSkkkk',
        '..kkkkkEEWWEkk',
        '.......kkkkkkk'
      ], {
        k: '#0E0906', C: '#3CC8FF', B: '#1B6FA8', E: '#5AD2FF',
        W: '#FFFFFF', M: '#A8B6C8', S: '#4C5668'
      }, 2, false);

      // BBQ Grill-Flamer (w_bbq 烧烤架: original pixel matrix, slatted ember firebox & wide flame spout)
      cache.wpn_bbq = bakeMatrix([
        '..kkkkkkkk....',
        '.kBCSSSSCBkkk.',
        'kBCFYFYFYCMMMk',
        'kBCSSSSSSCMWWk',
        'kBCFYFYFYCMFFk',
        'kBCSSSSSSCMWWk',
        '.kBBBBBBBBMMMk',
        '..kkSSkkSSkkk.',
        '...kkkk..kkk..'
      ], {
        k: '#0E0906', C: '#3CC8FF', B: '#1B6FA8', F: '#FF6B3C',
        Y: '#FFD23C', M: '#A8B6C8', S: '#4C5668', W: '#FFF2A8'
      }, 2, false);

      // Scatter Cluster Launcher (w_scatter 天女散花: original pixel matrix, chunky coral-drum grenade launcher)
      cache.wpn_scatter = bakeMatrix([
        '....kkkkk.....',
        '..kkAAYAAkkkkk',
        '.kBCAASAAkMMWk',
        'kBCCAAYAAkMMMk',
        'kBBCAASAAkSSSk',
        'kBCCAAYAAkMMMk',
        '.kBBAAAAAkMMWk',
        '..kkBBBBkkkkkk',
        '...kSSSk......',
        '...kkkkk......'
      ], {
        k: '#0E0906', C: '#3CC8FF', B: '#1B6FA8', A: '#FF8A5C',
        Y: '#FFD23C', M: '#A8B6C8', S: '#4C5668', W: '#FFFFFF'
      }, 2, false);

      // Rollcall Scoped Carbine (w_rollcall 点名册: original pixel matrix, tactical optical scope & coral lens)
      cache.wpn_rollcall = bakeMatrix([
        '....kkkkkk.....',
        '...kSSMMWRk....',
        '....kkSSkk.....',
        '.kkkkkkkkkkkkkk',
        'kBCCCCMMMMMWMMk',
        'kBBRBSSSSSSSSSk',
        'kBBBBkkkkkkkkkk',
        '.kSSk..........',
        '.kkkk..........'
      ], {
        k: '#0E0906', C: '#3CC8FF', B: '#1B6FA8', R: '#FF5A78',
        W: '#FFFFFF', M: '#A8B6C8', S: '#4C5668'
      }, 2, false);

      // Oneline Focus Beam Rifle (w_oneline 一根线: original pixel matrix, prism emitter lens rifle)
      cache.wpn_oneline = bakeMatrix([
        '...kkkkkkkkk...',
        '.kkBCCCCCCMMkkk',
        'kBCCCLLLLLMMWLk',
        'kBBBBWWWWWWWWLk',
        'kBCCCLLLLLMMWLk',
        '.kkBBBBBBBMMkkk',
        '...kkkkkkkkk...'
      ], {
        k: '#0E0906', C: '#3CC8FF', B: '#1B6FA8', L: '#47F0FF',
        W: '#FFFFFF', M: '#A8B6C8'
      }, 2, false);

      // --- STAGE C WEAPONS, BUILDINGS, DRONE & MINION (original code pixel matrices, ROUND4 §3) ---
      // Reaper Boomerang Scythe (w_reaper 割草机: jade-green curved execution blade + dark steel haft)
      cache.wpn_reaper = bakeMatrix([
        '....kkkkkkkk...',
        '..kkGGWWWWGGkk.',
        '.kGGWWGGGGGGWkk',
        'kGWWGGkkkkGGWWk',
        'kGGkk.....kGGk.',
        '.kk.......kSSk.',
        '.........kSMMk.',
        '........kSSk...',
        '.......kSMMk...',
        '......kOOk.....',
        '.....kOOk......',
        '.....kkk.......'
      ], {
        k: '#0A140B', G: '#78E870', W: '#E8FFE6', S: '#4C5668', M: '#9BA4B2', O: '#E8A33D'
      }, 2, false);

      // Sidekick Companion Drone (w_sidekick 跟屁虫: summon lavender hull + glowing cyan optic + hover pods)
      cache.wpn_sidekick = bakeMatrix([
        '...kkkkkkkk...',
        '.kkVVWWWWVVkk.',
        'kVVVVCCCCVVVVk',
        'kVDVCWCCWCVDVk',
        'kVVVVCCCCVVVVk',
        '.kkVVDDDDVVkk.',
        'kMMk.kkkk.kMMk',
        'kCCk......kCCk',
        '.kk........kk.'
      ], {
        k: '#120C1E', V: '#B98CFF', D: '#6E4BB8', C: '#6BE0FF', W: '#FFFFFF', M: '#9BA4B2'
      }, 2, false);

      // Tesla Spire (w_tesla 避雷针: build amber base + copper coil rings + electric cyan lightning orb)
      cache.dep_tesla = bakeMatrix([
        '.....kkkk.....',
        '....kCWWCk....',
        '....kCCCCk....',
        '.....kMMk.....',
        '...kkOOHHkk...',
        '...kOOOOOOk...',
        '....kkMMkk....',
        '..kkOOHHOOkk..',
        '..kOOOOOOOOk..',
        '....kSSSSk....',
        '..kkOOMMOOk...',
        '.kOSSSSSSSSOk.',
        '.kkkkkkkkkkkk.'
      ], {
        k: '#0E0906', O: '#E8A33D', H: '#FFE08A', C: '#6BE0FF', W: '#FFFFFF', M: '#9BA4B2', S: '#5B6270'
      }, 2, false);

      // Trail Mine (w_mines 踩踩乐: amber octagonal mine + blinking orange trigger dome)
      cache.dep_mine = bakeMatrix([
        '...kkkkkk...',
        '.kkOOHHOOkk.',
        'kOOkFFFFkOOk',
        'kOkFFWWFFkOk',
        'kOOkFFFFkOOk',
        'kSSOOOOOOSSk',
        '.kkSSSSSSkk.',
        '...kkkkkk...'
      ], {
        k: '#0E0906', O: '#E8A33D', H: '#FFE08A', F: '#FF8C24', W: '#FFF2A8', S: '#5B6270'
      }, 2, false);

      // Mortar Megaphone (w_mortar 大喇叭: build amber chassis + big flared megaphone horn pointing skyward)
      cache.dep_mortar = bakeMatrix([
        '....kkkkkkkk..',
        '...kMHHHHHHMk.',
        '..kMOSSSSSSOMk',
        '..kMOOSSSSOOMk',
        '...kMOOOOOOMk.',
        '....kMOHOOMk..',
        '....kMOOOMk...',
        '..kkkSSSSSkkk.',
        '.kOOOOMMMOOOOk',
        '.kOSSSSSSSSOOk',
        'kMMk.kkkk.kMMk',
        'kkk........kkk'
      ], {
        k: '#0E0906', O: '#E8A33D', H: '#FFE08A', M: '#9BA4B2', S: '#4C5668'
      }, 2, false);

      // Spring Pad (w_spring 蹦蹦床: amber coil legs + bright yellow ribbed launch pad with chevron)
      cache.dep_spring = bakeMatrix([
        '.kkkkkkkkkkkk.',
        'kYYYYWYYWYYYYk',
        'kYHHYWWWWYHHYk',
        'kOOOOOOOOOOOOk',
        '.kkkkkkkkkkkk.',
        '..kMk.kk.kMk..',
        '...kMk..kMk...',
        '..kMk....kMk..',
        '.kSSSk..kSSSk.',
        '.kkkk....kkkk.'
      ], {
        k: '#0E0906', O: '#E8A33D', Y: '#FFD23C', H: '#FFF6B8', W: '#FFFFFF', M: '#9BA4B2', S: '#5B6270'
      }, 2, false);

      // Vacuum Turbine (w_vacuum 吸尘器: amber canister body + wide cyan swirl intake funnel)
      cache.dep_vacuum = bakeMatrix([
        '..kkkkkkkkkk..',
        '.kCCWWWWWWCCk.',
        'kCCMMMMMMMMCCk',
        '.kCCSSSSSSCCk.',
        '..kkOOHHOOkk..',
        '..kOOOOOOOOk..',
        '..kOOCWWCOOk..',
        '..kOOCWWCOOk..',
        '..kOOOOOOOOk..',
        '.kSSOOOOOOSSk.',
        '.kkkkkkkkkkkk.'
      ], {
        k: '#0E0906', O: '#E8A33D', H: '#FFE08A', C: '#6BE0FF', W: '#FFFFFF', M: '#9BA4B2', S: '#4C5668'
      }, 2, false);

      // Bombtower (w_bombtower 同归于尽: amber tripod + chunky red-orange warhead + glowing spark fuse)
      cache.dep_bombtower = bakeMatrix([
        '......kWWk....',
        '.....kYOOYk...',
        '....kkSSSSkk..',
        '..kkRRHHHHkk..',
        '.kRRRRRRRRRRk.',
        '.kRRWWRRRDRRk.',
        '.kRRRRRRDDRRk.',
        '..kkRRDDDRkk..',
        '..kOOMMMMOOk..',
        '.kOOkSSSSkOOk.',
        'kOOk.kkkk.kOOk',
        'kkk........kkk'
      ], {
        k: '#0E0906', O: '#E8A33D', R: '#FF5436', H: '#FFA28A', D: '#B52616',
        Y: '#FFD23C', W: '#FFFFFF', M: '#9BA4B2', S: '#4C5668'
      }, 2, false);

      // Barracks Workshop (w_barracks 小弟工坊: amber factory bunker + hangar arch + chimney)
      cache.dep_barracks = bakeMatrix([
        '........kkk...',
        '.......kSSk...',
        '..kkkkkkMMkk..',
        '.kOOHHHHHHOOk.',
        'kOOOOOOOOOOOOk',
        'kOOMMOOOOOOMOk',
        'kOOkkkkkkkkOOk',
        'kOOkSSCCSSkOOk',
        'kOOkSSSSSSkOOk',
        'kOOkSSSSSSkOOk',
        'kSSkSSSSSSkSSk',
        'kkkkkkkkkkkkkk'
      ], {
        k: '#0E0906', O: '#E8A33D', H: '#FFE08A', C: '#6BE0FF', M: '#9BA4B2', S: '#4C5668'
      }, 2, false);

      // Barracks Robot Minion (ent_minion: amber mini-bot with cyan visor, antenna & treads)
      cache.ent_minion = bakeMatrix([
        '....kCk....',
        '....kMk....',
        '..kkOOOkk..',
        '.kOOHHHOOk.',
        'kOkCCWWCCkOk',
        'kOOOOOOOOOk',
        '.kOOMMMOOk.',
        '.kSSk.kSSk.',
        '.kkk...kkk.'
      ], {
        k: '#0E0906', O: '#E8A33D', H: '#FFE08A', C: '#6BE0FF', W: '#FFFFFF', M: '#9BA4B2', S: '#4C5668'
      }, 2, false);

      // Wall Barricade (w_wall 挡道墙: wide fortified amber + sand-tan armored shield wall with rivets)
      cache.dep_wall = bakeMatrix([
        '.kkkkkkkkkkkkkkkk.',
        'kOOHHBBBBBBBBHHOOk',
        'kOOBBTTTTTTTTBBOOk',
        'kOOBBTMTTTTMTBBOOk',
        'kOOBBTTTTTTTTBBOOk',
        'kOOBBTTTTTTTTBBOOk',
        'kOOBBTMTTTTMTBBOOk',
        'kOOHHBBBBBBBBHHOOk',
        'kSSSSOOOOOOOOSSSSk',
        '.kkkkkkkkkkkkkkkk.'
      ], {
        k: '#0E0906', O: '#E8A33D', H: '#FFE08A', T: '#C9A87C', B: '#8F6F4A', M: '#D8E2EE', S: '#4C5668'
      }, 2, false);

      // Enemy Magenta Plasma Orb (9x9 @ 2px = 18x18, strict system magenta #FF2EF5, larger & brighter than player bolts, §2.6)
      cache.proj_enemy = bakeMatrix([
        '...kkk...',
        '.kkMMMkk.',
        '.kMHHHMk.',
        'kMHWWWHMk',
        'kMHWWWHMk',
        'kMHWWWHMk',
        '.kMHHHMk.',
        '.kkMMMkk.',
        '...kkk...'
      ], { k: '#1A0218', M: '#FF2EF5', H: '#FFB5FC', W: '#FFFFFF' }, 2, false);

      // Gems & Chests
      cache.gem_xp = bakeMatrix([
        '...k...',
        '..kCk..',
        '.kCHCk.',
        'kCHWCCk',
        '.kCDDk.',
        '..kDk..',
        '...k...'
      ], { k: '#07241A', C: '#3CF0B0', H: '#B5FFE5', W: '#FFFFFF', D: '#1A9C70' }, 2, false);

      cache.gem_fruit = bakeMatrix([
        '....k....',
        '...kGk...',
        '..kCCHk..',
        '.kCHWCCk.',
        'kCHWCCCCk',
        '.kCCDDDk.',
        '..kDDDk..',
        '...kkk...'
      ], { k: '#07241A', C: '#6EFFC8', H: '#D8FFF0', W: '#FFFFFF', D: '#1FAA78', G: '#FFD23C' }, 2, false);

      cache.gem_chest = bakeMatrix([
        '.kkkkkkkkkk.',
        'kGGHHHHHHGGk',
        'kGGGGGGGGGGk',
        'kkkkkkkkkkkk',
        'kGGkkWWkkGGk',
        'kGGkkYYkkGGk',
        'kDDGGGGGGDDk',
        '.kkkkkkkkkk.'
      ], { k: '#140C05', G: '#FFD23C', H: '#FFF7C2', D: '#B87A14', W: '#FFFFFF', Y: '#FF8C24' }, 2, false);

      // Pre-bake player projectile bolts by family color
      var boltColors = ['#FFF2A8', '#FF8859', '#FFE066', '#6BE0FF', '#A4F066', '#F5A623', '#FF9E2C', '#FF5A3C', '#3CC8FF', '#FF6B3C', '#FF8A5C', '#FF5A78'];
      cache.bolts = {};
      for (var bi = 0; bi < boltColors.length; bi++) {
        var bc = boltColors[bi];
        cache.bolts[bc] = bakeMatrix([
          '..kkk..',
          '.kCCCk.',
          'kCCWCCk',
          'kCWWWCk',
          'kCCWCCk',
          '.kCCCk.',
          '..kkk..'
        ], { k: '#140C08', C: bc, W: '#FFFFFF' }, 2, false);
      }
    }

    function getBolt(color) {
      if (!cache.bolts) bakeAll();
      return cache.bolts[color] || cache.bolts['#FFF2A8'];
    }

    function get(key) {
      if (!cache.hero_flame) bakeAll();
      return cache[key] || null;
    }

    return {
      init: bakeAll,
      get: get,
      getBolt: getBolt
    };
  })();

  function resizeCanvas() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2d.imageSmoothingEnabled = false;
  }

  function render() {
    var c = ctx2d;
    c.save();
    c.imageSmoothingEnabled = false;

    // 1) Arena floor — ROUND 5.6: base color / grid tint / speck tint all lerp
    // per act (act 1 = the original near-black warm #16110C; background only,
    // entities are never recolored so family colors stay readable).
    var pal = state.acts;
    c.fillStyle = rgbString(pal.floor);
    c.fillRect(0, 0, W, H);

    // Subtle pixel-grid arena floor + sparse tactile stone specks
    c.strokeStyle = 'rgba(' + Math.round(pal.grid[0]) + ',' + Math.round(pal.grid[1]) + ',' + Math.round(pal.grid[2]) + ', 0.045)';
    c.lineWidth = 1;
    c.beginPath();
    for (var gx = 60; gx < W; gx += 60) {
      c.moveTo(gx, 0); c.lineTo(gx, H);
    }
    for (var gy = 60; gy < H; gy += 60) {
      c.moveTo(0, gy); c.lineTo(W, gy);
    }
    c.stroke();
    c.fillStyle = 'rgba(' + Math.round(pal.grid[0]) + ',' + Math.round(pal.grid[1]) + ',' + Math.round(pal.grid[2]) + ', 0.05)';
    for (var tx = 30; tx < W; tx += 120) {
      for (var ty = 90; ty < H; ty += 120) {
        c.fillRect(tx, ty, 3, 3);
        c.fillRect(tx + 54, ty + 48, 3, 3);
      }
    }
    // (No act wash rect: the act tint is pre-blended into the floor color
    // above — a runtime full-screen semi-transparent fill would break the
    // zero-full-screen-flash red line audited by smoke 19c.)

    // Apply trauma² camera shake
    c.translate(state.juice.shakeX, state.juice.shakeY);

    // 2) Priest auras & Bomber blast telegraphs (ground layer, L0/L1 essential signals, outline-first §2.6)
    var vfxLvRender = getVfxLevel();
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      if (e.type === 'priest') {
        c.beginPath();
        c.arc(e.x, e.y, 120, 0, Math.PI * 2);
        if (vfxLvRender === 'full') {
          c.fillStyle = 'rgba(255, 59, 92, 0.06)';
          c.fill();
        }
        c.strokeStyle = 'rgba(255, 59, 92, 0.58)';
        c.lineWidth = 2;
        c.setLineDash([7, 5]);
        c.stroke();
        c.setLineDash([]);
      }
      if (e.type === 'anchor') {
        // Gravity well footprint (ROUND 5.5): slate ring, radius = pull range
        c.beginPath();
        c.arc(e.x, e.y, 200, 0, Math.PI * 2);
        if (vfxLvRender === 'full') {
          c.fillStyle = 'rgba(142, 136, 117, 0.05)';
          c.fill();
        }
        c.strokeStyle = 'rgba(190, 182, 158, 0.45)';
        c.lineWidth = 2;
        c.setLineDash([4, 9]);
        c.stroke();
        c.setLineDash([]);
      }
      if (e.type === 'burrower' && e.aiState === 3) {
        // Eruption telegraph (ROUND 5.5): 0.45s warning ring before burst-out
        var bfrac = 1 - Math.max(0, e.aiTimer / 0.45);
        c.beginPath();
        c.arc(e.x, e.y, 62, 0, Math.PI * 2);
        if (vfxLvRender !== 'off') {
          c.fillStyle = 'rgba(255, 140, 40, ' + (0.10 + bfrac * 0.16).toFixed(2) + ')';
          c.fill();
        }
        c.strokeStyle = 'rgba(255, 170, 60, 0.85)';
        c.lineWidth = 2;
        c.stroke();
      }
      if (e.type === 'bomber' && e.fuseActive) {
        var frac = 1 - Math.max(0, e.fuseTimer / 0.80);
        c.beginPath();
        c.arc(e.x, e.y, 85, 0, Math.PI * 2);
        if (vfxLvRender !== 'off') {
          c.fillStyle = 'rgba(255, 84, 54, ' + (0.08 + frac * 0.16).toFixed(2) + ')';
          c.fill();
        }
        c.strokeStyle = '#FF5436';
        c.lineWidth = 2.5;
        c.stroke();
      }
      // Charger / Boss charge trajectory dashed telegraph (§3)
      if ((e.type === 'charger' || e.baseType === 'charger' || e.type === 'boss') && e.aiState === 1) {
        c.save();
        c.strokeStyle = e.type === 'boss' ? '#FF2EF5' : '#FF8C24';
        c.lineWidth = e.type === 'boss' ? 5 : 3;
        c.setLineDash([10, 6]);
        c.beginPath();
        c.moveTo(e.x, e.y);
        c.lineTo(e.x + e.dashDirX * 220, e.y + e.dashDirY * 220);
        c.stroke();
        c.setLineDash([]);
        c.restore();
      }
    }

    // 3) Spawn edge warnings (§4)
    for (var w = 0; w < spawnWarnPool.count; w++) {
      var sw = spawnWarnPool.items[w];
      var prog = 1 - (sw.timer / sw.duration);
      var pulseR = (sw.isBoss ? 18 : (sw.isElite ? 13 : 8)) * (0.75 + Math.sin(prog * Math.PI * 4) * 0.35);
      c.save();
      c.globalAlpha = 0.5 + 0.5 * Math.sin(prog * Math.PI);
      c.fillStyle = sw.color;
      c.beginPath();
      c.arc(sw.edgeX, sw.edgeY, pulseR, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#FFF6E8';
      c.lineWidth = 2;
      c.stroke();
      c.restore();
    }

    // 4) Deployables (Turrets & Sapling Trees)
    renderDeployables(c);

    // 4b) BBQ Fire Zones (w_bbq ground burning zones, radius 46, outline-first, zero full-screen flash)
    for (var fz = 0; fz < fireZonePool.count; fz++) {
      var z = fireZonePool.items[fz];
      var za = Math.min(1, z.life / 0.45);
      c.save();
      c.globalAlpha = za;
      c.beginPath();
      c.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
      if (vfxLvRender !== 'off') {
        c.fillStyle = 'rgba(255, 107, 60, 0.14)';
        c.fill();
      }
      c.strokeStyle = '#FF6B3C';
      c.lineWidth = 2.5;
      c.setLineDash([6, 4]);
      c.stroke();
      c.setLineDash([]);
      // Crisp pixel ember specks inside zone
      if (vfxLvRender !== 'off') {
        for (var fi2 = 0; fi2 < 4; fi2++) {
          var fang = state.time * 3.5 + fi2 * 1.57 + fz;
          var fr = z.radius * (0.35 + 0.35 * ((fi2 % 2) + 0.3));
          var ex2 = Math.round(z.x + Math.cos(fang) * fr);
          var ey2 = Math.round(z.y + Math.sin(fang) * fr - Math.abs(Math.sin(state.time * 10 + fi2)) * 4);
          c.fillStyle = fi2 % 2 === 0 ? '#FFD23C' : '#FF8C24';
          c.fillRect(ex2 - 2, ey2 - 2, 4, 4);
        }
      }
      c.restore();
    }

    // 5) Gems (Mint-green breathing diamonds, golden chests, tree fruits)
    renderGems(c);

    // 6) Ground ring & slash VFX
    for (var r = 0; r < ringFxPool.count; r++) {
      var rf = ringFxPool.items[r];
      var a = Math.max(0, rf.life / rf.maxLife);
      c.save();
      c.globalAlpha = a;
      c.strokeStyle = rf.color;
      c.lineWidth = rf.lineWidth * (0.4 + 0.6 * a);
      if (rf.kind === 'slash' || rf.kind === 'slash_return') {
        // Chunky pixel-stepped crescent slash (outgoing jade-cyan vs return pass golden-amber, ROUND4 §1.6)
        var isRetSlash = rf.kind === 'slash_return';
        var steps = 14;
        var a0 = rf.angle - rf.arcSpan * 0.5;
        var stepAng = rf.arcSpan / steps;
        var blk = Math.max(4, Math.round(rf.lineWidth * 0.65));
        for (var si = 0; si <= steps; si++) {
          var sa = a0 + si * stepAng;
          var taper = Math.sin((si / steps) * Math.PI);
          var sz = Math.max(3, Math.round(blk * (0.45 + 0.75 * taper)));
          var sx = Math.round(rf.x + Math.cos(sa) * rf.r);
          var sy = Math.round(rf.y + Math.sin(sa) * rf.r);
          c.fillStyle = isRetSlash ? '#7D350A' : '#165E4A';
          c.fillRect(sx - sz, sy - sz, sz * 2, sz * 2);
          c.fillStyle = isRetSlash ? '#FF9E2C' : '#3CF0B0';
          c.fillRect(sx - Math.round(sz * 0.7), sy - Math.round(sz * 0.7), Math.round(sz * 1.4), Math.round(sz * 1.4));
          c.fillStyle = isRetSlash ? '#FFF5B8' : '#D4FFF0';
          c.fillRect(sx - Math.round(sz * 0.35), sy - Math.round(sz * 0.35), Math.max(2, Math.round(sz * 0.7)), Math.max(2, Math.round(sz * 0.7)));
        }
      } else {
        c.beginPath();
        c.arc(rf.x, rf.y, rf.r, 0, Math.PI * 2);
        c.stroke();
      }
      c.restore();
    }

    // 6b) Tap-to-move Target Marker & Emergency Stop Flash (SLICE-ORDER)
    renderTapMarker(c);

    // 7) Speed afterimage trails
    for (var tr = 0; tr < trailPool.count; tr++) {
      var tl = trailPool.items[tr];
      c.save();
      c.globalAlpha = (tl.life / tl.maxLife) * 0.35;
      c.fillStyle = tl.color;
      c.beginPath();
      c.arc(tl.x, tl.y, tl.r, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // 8) Enemies
    renderEnemies(c);

    // 8a) Ground strike warnings stay above the enemy layer.
    renderGroundHazards(c);
    renderSpiderBands(c, vfxLvRender);
    renderFurnacePulses(c);
    renderShadeLizardGround(c, vfxLvRender);

    // 8b) Stage C Barracks Robot Minions (ent_minion)
    if (minionPool.count > 0) {
      var minSp = PixelSprites.get('ent_minion');
      for (var mi2 = 0; mi2 < minionPool.count; mi2++) {
        var mn = minionPool.items[mi2];
        c.save();
        c.translate(Math.round(mn.x), Math.round(mn.y));
        c.scale(mn.popScale * (mn.faceX < 0 ? -1 : 1), mn.popScale);
        if (minSp) {
          c.drawImage(minSp.canvas, -Math.round(minSp.w * 0.5), -Math.round(minSp.h * 0.5));
        }
        c.restore();
        if (mn.hitFlash > 0) {
          c.strokeStyle = '#FFFFFF';
          c.lineWidth = 1.5;
          c.strokeRect(Math.round(mn.x - 10), Math.round(mn.y - 8), 20, 16);
        }
        if (mn.hp < mn.maxHp) {
          var mRatio = clamp(mn.hp / Math.max(1, mn.maxHp), 0, 1);
          c.fillStyle = '#090604';
          c.fillRect(Math.round(mn.x - 10), Math.round(mn.y + 10), 20, 4);
          c.fillStyle = mRatio > 0.4 ? '#E8A33D' : '#FF5A3C';
          c.fillRect(Math.round(mn.x - 9), Math.round(mn.y + 11), Math.round(18 * mRatio), 2);
        }
      }
    }

    // 8c) ROUND 5.6b: dash gold afterimages (under the live player)
    if (dashGhosts.length > 0) {
      for (var ghi = 0; ghi < dashGhosts.length; ghi++) {
        var gst = dashGhosts[ghi];
        var gsp = getGoldHeroSprite(gst.charId);
        if (!gsp) continue;
        var gw = Math.round(gsp.w * gst.scaleMul * 1.05);
        var gh2 = Math.round(gsp.h * gst.scaleMul * 1.05);
        c.save();
        c.globalAlpha = 0.5 * (gst.life / gst.maxLife);
        c.translate(Math.round(gst.x), Math.round(gst.y));
        c.scale(gst.flip, 1);
        c.drawImage(gsp.canvas, -Math.round(gw * 0.5), -Math.round(gh2 * 0.56), gw, gh2);
        c.restore();
      }
    }

    // 9) Player + Build-on-body (Giant rings, Dominant family aura, Orbit blades)
    renderPlayer(c);
    renderOwlWarning(c);
    renderLizardFeedback(c);
    renderAntelopeFeedback(c);

    // 9b) Stage C Companion Drone (w_sidekick 跟屁虫) & Boomerang Scythes (w_reaper 割草机)
    if (state.weapons.w_sidekick && state.weapons.w_sidekick.stacks > 0) {
      var skSp = PixelSprites.get('wpn_sidekick');
      var skBob = Math.round(Math.sin(state.time * 7.5) * 2.5);
      var skX = Math.round(state.player.sidekickX);
      var skY = Math.round(state.player.sidekickY + skBob);
      c.save();
      c.fillStyle = 'rgba(0, 0, 0, 0.35)';
      c.fillRect(skX - 7, Math.round(state.player.sidekickY + 10), 14, 3);
      c.translate(skX, skY);
      if (skSp) {
        c.drawImage(skSp.canvas, -Math.round(skSp.w * 0.5), -Math.round(skSp.h * 0.5));
      }
      c.restore();
    }

    if (decoyPool.count > 0) {
      // Speed awakening (残影) decoy shadows (max 2, taunt enemies 1s, ROUND4 §4.1)
      for (var dci2 = 0; dci2 < decoyPool.count; dci2++) {
        var dc2 = decoyPool.items[dci2];
        var dAlpha = clamp(dc2.life / Math.max(0.1, dc2.maxLife), 0, 1);
        var dcSp = PixelSprites.get('hero_' + dc2.character) || PixelSprites.get('hero_flame');
        c.save();
        c.translate(Math.round(dc2.x), Math.round(dc2.y));
        c.globalAlpha = 0.55 * dAlpha;
        c.strokeStyle = '#2EE6C8';
        c.lineWidth = 2;
        c.setLineDash([4, 3]);
        c.beginPath();
        c.arc(0, 0, dc2.radius + 10, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
        c.fillStyle = 'rgba(46, 230, 200, 0.25)';
        c.beginPath();
        c.arc(0, 0, dc2.radius + 4, 0, Math.PI * 2);
        c.fill();
        if (dcSp) {
          c.globalAlpha = 0.60 * dAlpha;
          var dcFlip = dc2.faceX < -0.15 ? -1 : 1;
          c.scale(dcFlip, 1);
          c.drawImage(dcSp.canvas, -Math.round(dcSp.w * 0.5), -Math.round(dcSp.h * 0.56));
        }
        c.restore();
      }
    }

    if (reaperPool.count > 0) {
      var reapSp = PixelSprites.get('wpn_reaper');
      for (var rpi = 0; rpi < reaperPool.count; rpi++) {
        var sc = reaperPool.items[rpi];
        c.save();
        c.translate(Math.round(sc.x), Math.round(sc.y));
        c.rotate(sc.rot);
        // Subtle green kinetic spin ring
        c.strokeStyle = 'rgba(120, 232, 112, 0.55)';
        c.lineWidth = 3;
        c.beginPath();
        c.arc(0, 0, 17, 0, Math.PI * 1.35);
        c.stroke();
        if (reapSp) {
          c.drawImage(reapSp.canvas, -Math.round(reapSp.w * 0.5), -Math.round(reapSp.h * 0.5));
        }
        c.restore();
      }
    }

    // 10) Player Bullets & Beams/Arcs — Distinct shapes/colors per weapon (NEVER magenta!)
    // 10a) w_rollcall subtle targeting sightline to marked target
    if (state.weapons.w_rollcall && state.weapons.w_rollcall.stacks > 0 && state.player.rollcallTargetId >= 0 && vfxLvRender !== 'off') {
      var rcIdx = findEnemyIndexById(state.player.rollcallTargetId);
      if (rcIdx >= 0) {
        var rcTarget = enemyPool.items[rcIdx];
        c.save();
        c.globalAlpha = 0.30;
        c.strokeStyle = '#FF5A78';
        c.lineWidth = 1.5;
        c.setLineDash([5, 5]);
        c.beginPath();
        c.moveTo(state.player.x, state.player.y);
        c.lineTo(rcTarget.x, rcTarget.y);
        c.stroke();
        c.setLineDash([]);
        c.restore();
      }
    }

    // 10b) w_oneline continuous focus beam (width & color intensify with focus 0->1.50)
    if (state.weapons.w_oneline && state.weapons.w_oneline.stacks > 0 && state.player.onelineActive) {
      var op = state.player;
      var focRatio = clamp(op.onelineFocus / 1.50, 0, 1);
      var bAngO = op.onelineAimAngle || 0;
      var bStartX = op.x + Math.cos(bAngO) * (op.radius + 10);
      var bStartY = op.y + Math.sin(bAngO) * (op.radius + 10);
      var outerCol = focRatio >= 0.70 ? '#FFD23C' : (focRatio >= 0.35 ? '#7CFFEE' : '#47F0FF');
      c.save();
      c.lineCap = 'round';
      c.strokeStyle = outerCol;
      c.globalAlpha = 0.65;
      c.lineWidth = 3.5 + focRatio * 4.5;
      c.beginPath();
      c.moveTo(bStartX, bStartY);
      c.lineTo(op.onelineEndX, op.onelineEndY);
      c.stroke();
      c.globalAlpha = 0.95;
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = 1.5 + focRatio * 2.0;
      c.beginPath();
      c.moveTo(bStartX, bStartY);
      c.lineTo(op.onelineEndX, op.onelineEndY);
      c.stroke();
      // Pulsing focal impact dot
      var dotSz = Math.round(5 + focRatio * 5 + Math.sin(state.time * 28) * 1.5);
      c.fillStyle = outerCol;
      c.fillRect(Math.round(op.onelineEndX - dotSz * 0.5), Math.round(op.onelineEndY - dotSz * 0.5), dotSz, dotSz);
      c.fillStyle = '#FFFFFF';
      c.fillRect(Math.round(op.onelineEndX - 2), Math.round(op.onelineEndY - 2), 4, 4);
      c.restore();
    }

    // 10c) w_jumpvolt chain lightning arcs
    for (var la = 0; la < lightningArcPool.count; la++) {
      var arc = lightningArcPool.items[la];
      var aa = Math.max(0, arc.life / arc.maxLife);
      if (arc.points.length < 2) continue;
      c.save();
      c.globalAlpha = aa;
      c.strokeStyle = arc.isSuper ? '#FFD23C' : '#5AD2FF';
      c.lineWidth = arc.isSuper ? 4.5 : 3.0;
      c.beginPath();
      c.moveTo(arc.points[0].x, arc.points[0].y);
      for (var ap = 1; ap < arc.points.length; ap++) {
        var p0 = arc.points[ap - 1];
        var p1 = arc.points[ap];
        var mx = (p0.x + p1.x) * 0.5 + (fxRng() - 0.5) * 14;
        var my = (p0.y + p1.y) * 0.5 + (fxRng() - 0.5) * 14;
        c.lineTo(mx, my);
        c.lineTo(p1.x, p1.y);
      }
      c.stroke();
      c.strokeStyle = '#E8FFFF';
      c.lineWidth = arc.isSuper ? 2.0 : 1.3;
      c.stroke();
      c.restore();
    }

    // 10d) Player projectile pool — distinct shapes per weapon kind
    for (var pb = 0; pb < pBulletPool.count; pb++) {
      var b = pBulletPool.items[pb];
      // firerate 暴走 glowing tracer behind projectiles while in Frenzy
      if (b.isFrenzy && vfxLvRender !== 'off' && (b.vx || b.vy)) {
        var fSpd = Math.hypot(b.vx, b.vy) || 1;
        var fLen = Math.min(24, Math.max(10, fSpd * 0.032));
        var fTx = b.x - (b.vx / fSpd) * fLen;
        var fTy = b.y - (b.vy / fSpd) * fLen;
        c.save();
        c.lineCap = 'round';
        c.strokeStyle = '#FFD23C';
        c.globalAlpha = 0.72;
        c.lineWidth = Math.max(3, b.radius * 0.9);
        c.beginPath();
        c.moveTo(fTx, fTy);
        c.lineTo(b.x, b.y);
        c.stroke();
        c.strokeStyle = '#FFF8CC';
        c.globalAlpha = 0.90;
        c.lineWidth = 1.5;
        c.stroke();
        c.restore();
      }
      // projectile 母弹 distinct cyan aura ring before mid-flight split
      if (b.isMotherBullet) {
        c.save();
        c.strokeStyle = '#3CC8FF';
        c.lineWidth = 2;
        c.globalAlpha = 0.85;
        c.beginPath();
        c.arc(Math.round(b.x), Math.round(b.y), Math.max(8, b.radius + 4), 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }
      if (b.kind === 'duet') {
        var dAng = Math.atan2(b.vy, b.vx);
        c.save();
        c.translate(Math.round(b.x), Math.round(b.y));
        c.rotate(dAng);
        c.fillStyle = '#0E0906';
        c.fillRect(-7, -3, 14, 6);
        c.fillStyle = b.color;
        c.fillRect(-6, -2, 12, 4);
        c.fillStyle = '#FFFFFF';
        c.fillRect(-2, -1, 7, 2);
        c.restore();
      } else if (b.kind === 'popcorn') {
        var pSz = b.isMiniPopcorn ? 7 : 10;
        var pHalf = Math.round(pSz * 0.5);
        c.fillStyle = '#140C08';
        c.fillRect(Math.round(b.x) - pHalf - 1, Math.round(b.y) - pHalf - 1, pSz + 2, pSz + 2);
        c.fillStyle = b.color;
        c.fillRect(Math.round(b.x) - pHalf, Math.round(b.y) - pHalf, pSz, pSz);
        c.fillStyle = '#FFF6C8';
        c.fillRect(Math.round(b.x) - pHalf + 1, Math.round(b.y) - pHalf + 1, Math.max(2, pHalf), Math.max(2, pHalf));
      } else if (b.kind === 'cloudline') {
        var cAng = Math.atan2(b.vy, b.vx);
        c.save();
        c.translate(Math.round(b.x), Math.round(b.y));
        c.rotate(cAng);
        c.fillStyle = '#0A1C28';
        c.fillRect(-16, -3, 28, 6);
        c.fillStyle = '#6BE0FF';
        c.fillRect(-15, -2, 26, 4);
        c.fillStyle = '#FFFFFF';
        c.fillRect(-8, -1, 18, 2);
        c.restore();
      } else if (b.kind === 'rollcall') {
        var rAng = Math.atan2(b.vy, b.vx);
        c.save();
        c.translate(Math.round(b.x), Math.round(b.y));
        c.rotate(rAng);
        c.fillStyle = '#14080A';
        c.fillRect(-7, -3, 15, 6);
        c.fillStyle = '#FF5A78';
        c.fillRect(-6, -2, 11, 4);
        c.fillStyle = '#FFFFFF';
        c.fillRect(3, -1, 4, 2);
        c.restore();
      } else if (b.kind === 'phantom') {
        // Resonance res_phantom: glowing cyan-gold homing phantom dart (never magenta)
        var phAngDraw = Math.atan2(b.vy, b.vx);
        c.save();
        c.translate(Math.round(b.x), Math.round(b.y));
        c.rotate(phAngDraw);
        c.fillStyle = '#0B1A26';
        c.fillRect(-8, -4, 16, 8);
        c.fillStyle = '#3CC8FF';
        c.fillRect(-7, -3, 13, 6);
        c.fillStyle = '#FFD23C';
        c.fillRect(-2, -2, 8, 4);
        c.fillStyle = '#FFFFFF';
        c.fillRect(3, -1, 4, 2);
        c.restore();
      } else if (b.kind === 'sidekick') {
        // Distinct lavender-cyan chevron drone bolt (never magenta #FF2EF5)
        var skAng = Math.atan2(b.vy, b.vx);
        c.save();
        c.translate(Math.round(b.x), Math.round(b.y));
        c.rotate(skAng);
        c.fillStyle = '#120C1E';
        c.fillRect(-7, -4, 15, 8);
        c.fillStyle = '#B98CFF';
        c.fillRect(-6, -3, 12, 6);
        c.fillStyle = '#6BE0FF';
        c.fillRect(-2, -2, 7, 4);
        c.fillStyle = '#FFFFFF';
        c.fillRect(2, -1, 4, 2);
        c.restore();
      } else if (b.kind === 'bbq_lob' || b.kind === 'scatter_main' || b.kind === 'scatter_mini' || b.kind === 'mortar_shell' || b.kind === 'bombtower_bomb') {
        var lProg = clamp(b.lobTime / Math.max(0.05, b.lobDur), 0, 1);
        var arcZ = Math.sin(lProg * Math.PI) * b.lobArcH;
        var drawBx = Math.round(b.x);
        var drawBy = Math.round(b.y - arcZ);
        // Ground shadow
        c.fillStyle = 'rgba(0, 0, 0, 0.42)';
        var shW = (b.kind === 'scatter_mini' || b.kind === 'bombtower_bomb') ? 6 : 10;
        c.fillRect(Math.round(b.x - shW * 0.5), Math.round(b.y - 2), shW, 4);
        if (b.kind === 'bbq_lob') {
          c.fillStyle = '#140905';
          c.fillRect(drawBx - 7, drawBy - 7, 14, 14);
          c.fillStyle = '#FF6B3C';
          c.fillRect(drawBx - 6, drawBy - 6, 12, 12);
          c.fillStyle = '#FFD23C';
          c.fillRect(drawBx - 4, drawBy - 4, 8, 8);
          c.fillStyle = '#FFFFFF';
          c.fillRect(drawBx - 2, drawBy - 2, 4, 4);
        } else if (b.kind === 'scatter_main') {
          c.fillStyle = '#140905';
          c.fillRect(drawBx - 7, drawBy - 7, 14, 14);
          c.fillStyle = '#FF8A5C';
          c.fillRect(drawBx - 6, drawBy - 6, 12, 12);
          c.fillStyle = '#4C5668';
          c.fillRect(drawBx - 2, drawBy - 8, 4, 3);
          c.fillStyle = '#FFF2A8';
          c.fillRect(drawBx - 3, drawBy - 3, 4, 4);
        } else if (b.kind === 'mortar_shell') {
          // Subtle landing target ring for mortar splash (r=64)
          if (vfxLvRender !== 'off') {
            c.save();
            c.globalAlpha = 0.25 + lProg * 0.25;
            c.strokeStyle = '#E8A33D';
            c.lineWidth = 1.5;
            c.setLineDash([4, 4]);
            c.beginPath();
            c.arc(b.lobEndX, b.lobEndY, 16 + (1 - lProg) * 18, 0, Math.PI * 2);
            c.stroke();
            c.setLineDash([]);
            c.restore();
          }
          c.fillStyle = '#0E0906';
          c.fillRect(drawBx - 8, drawBy - 8, 16, 16);
          c.fillStyle = '#E8A33D';
          c.fillRect(drawBx - 7, drawBy - 7, 14, 14);
          c.fillStyle = '#FFD23C';
          c.fillRect(drawBx - 4, drawBy - 4, 8, 8);
          c.fillStyle = '#FFFFFF';
          c.fillRect(drawBx - 2, drawBy - 2, 4, 4);
        } else if (b.kind === 'bombtower_bomb') {
          c.fillStyle = '#0E0906';
          c.fillRect(drawBx - 6, drawBy - 6, 12, 12);
          c.fillStyle = '#FF5436';
          c.fillRect(drawBx - 5, drawBy - 5, 10, 10);
          c.fillStyle = '#FFD23C';
          c.fillRect(drawBx - 2, drawBy - 7, 4, 3);
          c.fillStyle = '#FFF2A8';
          c.fillRect(drawBx - 2, drawBy - 2, 3, 3);
        } else {
          // scatter_mini
          c.fillStyle = '#140905';
          c.fillRect(drawBx - 5, drawBy - 5, 10, 10);
          c.fillStyle = '#FFD23C';
          c.fillRect(drawBx - 4, drawBy - 4, 8, 8);
          c.fillStyle = '#FFFFFF';
          c.fillRect(drawBx - 2, drawBy - 2, 3, 3);
        }
      } else {
        var bSp = PixelSprites.getBolt(b.color);
        var bSz = Math.max(10, Math.round(b.radius * 2.4));
        c.drawImage(bSp.canvas, Math.round(b.x - bSz * 0.5), Math.round(b.y - bSz * 0.5), bSz, bSz);
      }
    }

    // 11) Enemy Bullets — Pre-baked pixel MAGENTA plasma orbs (visually larger & higher prominence than player bolts, §2.6)
    var ebSp = PixelSprites.get('proj_enemy');
    for (var eb = 0; eb < eBulletPool.count; eb++) {
      var ebl = eBulletPool.items[eb];
      var eSz = Math.round(ebl.radius * 3.2); // 19px vs player base 12px (1.58x diameter, 2.5x area)
      c.drawImage(ebSp.canvas, Math.round(ebl.x - eSz * 0.5), Math.round(ebl.y - eSz * 0.5), eSz, eSz);
    }

    // 12) Chunky pixel-block particles (no smooth vector circles)
    for (var pt = 0; pt < particlePool.count; pt++) {
      var part = particlePool.items[pt];
      var pa = Math.max(0, part.life / part.maxLife);
      c.globalAlpha = pa;
      c.fillStyle = part.color;
      var sz = Math.max(2, Math.round(part.size * (0.45 + 0.65 * pa)));
      c.fillRect(Math.round(part.x - sz * 0.5), Math.round(part.y - sz * 0.5), sz, sz);
    }
    c.globalAlpha = 1;

    // 13) Floating Damage Numbers
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (var dn = 0; dn < dmgNumPool.count; dn++) {
      var dnum = dmgNumPool.items[dn];
      var da = Math.max(0, dnum.life / dnum.maxLife);
      c.save();
      c.globalAlpha = da;
      c.font = (dnum.crit ? '800 22px ' : '800 13px ') + "'Baloo 2','ZCOOL KuaiLe',sans-serif";
      c.lineWidth = dnum.crit ? 4 : 3;
      c.strokeStyle = '#0D0805';
      c.strokeText(dnum.text, dnum.x, dnum.y);
      c.fillStyle = dnum.color;
      c.fillText(dnum.text, dnum.x, dnum.y);
      c.restore();
    }

    c.restore(); // End camera shake

    // 14) Boss Top HP Bar (in-canvas, clean below HUD)
    renderBossBar(c);

    // 15) Debut / Boss Banner (non-blocking) & Serial Codex Unlock Toast
    if (state.director.bannerTimer > 0 && state.director.bannerText && !state.director.bannerUseDom) {
      c.save();
      var ba = Math.min(1, state.director.bannerTimer * 2.5);
      c.globalAlpha = ba;
      c.translate(W * 0.5, 162);
      c.scale(state.director.bannerScale, state.director.bannerScale);
      c.fillStyle = 'rgba(20, 14, 10, 0.90)';
      if (state.director.bannerColor2) {
        var bGrad = c.createLinearGradient(-155, 0, 155, 0);
        bGrad.addColorStop(0, state.director.bannerColor);
        bGrad.addColorStop(1, state.director.bannerColor2);
        c.strokeStyle = bGrad;
      } else {
        c.strokeStyle = state.director.bannerColor;
      }
      c.lineWidth = 3;
      roundRect(c, -155, -24, 310, state.director.bannerSub ? 52 : 40, 12);
      c.fill();
      c.stroke();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = "20px 'ZCOOL KuaiLe','Baloo 2',sans-serif";
      c.fillStyle = state.director.bannerColor;
      c.fillText(state.director.bannerText, 0, state.director.bannerSub ? -6 : 0);
      if (state.director.bannerSub) {
        c.font = "12px 'PingFang SC',sans-serif";
        c.fillStyle = '#FFF6E8';
        c.fillText(state.director.bannerSub, 0, 14);
      }
      c.restore();
    } else if (!state.qualBanner.active && state.codexBanner.timer > 0 && state.codexBanner.text) {
      c.save();
      var ca = Math.min(1, state.codexBanner.timer * 3.0);
      c.globalAlpha = ca;
      c.translate(W * 0.5, 134);
      c.fillStyle = 'rgba(18, 28, 24, 0.92)';
      c.strokeStyle = '#3CF0B0';
      c.lineWidth = 2.5;
      roundRect(c, -124, -15, 248, 30, 9);
      c.fill();
      c.stroke();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = "14px 'ZCOOL KuaiLe','Baloo 2',sans-serif";
      c.fillStyle = '#B8FFE5';
      c.fillText(state.codexBanner.text, 0, 0);
      c.restore();
    }

    // 16) Screen-edge Buff/Level/Resonance Pulse (thin border stroke ONLY; ZERO full-screen flash, gated <= 3 Hz, §2.6)
    if (state.juice.edgeAlpha > 0.01 && getParticleBudget().edgePulseEnabled) {
      c.save();
      c.globalAlpha = state.juice.edgeAlpha;
      if (state.juice.edgeColor2) {
        var edgeGrad = c.createLinearGradient(0, 0, W, H);
        edgeGrad.addColorStop(0, state.juice.edgeColor);
        edgeGrad.addColorStop(1, state.juice.edgeColor2);
        c.strokeStyle = edgeGrad;
      } else {
        c.strokeStyle = state.juice.edgeColor;
      }
      c.lineWidth = 14;
      c.strokeRect(4, 4, W - 8, H - 8);
      c.restore();
    }
  }

  function renderTapMarker(c) {
    var inp = state.input;
    var p = state.player;

    if (inp.stopFlashTimer > 0) {
      var sf = inp.stopFlashTimer / 0.24;
      c.save();
      c.globalAlpha = sf * 0.75;
      c.strokeStyle = '#FF5A3C';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(inp.stopFlashX, inp.stopFlashY, p.radius + 6 + (1 - sf) * 14, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }

    if (!inp.targetActive || state.phase !== 'playing') return;

    var tx = inp.targetX;
    var ty = inp.targetY;
    var dist = Math.hypot(tx - p.x, ty - p.y);
    var pulse = Math.sin(inp.markerPulse) * 2.5;
    var popExtra = inp.markerPop * 10;

    c.save();
    // Subtle dashed tether from player toward target
    if (dist > p.radius + 14) {
      c.save();
      c.strokeStyle = 'rgba(255, 210, 60, 0.34)';
      c.lineWidth = 2;
      c.setLineDash([6, 6]);
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(tx, ty);
      c.stroke();
      c.restore();
    }

    // Pop-in ripple ring on fresh tap
    if (inp.markerPop > 0.02) {
      c.save();
      c.globalAlpha = inp.markerPop * 0.65;
      c.strokeStyle = '#3CF0B0';
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(tx, ty, 14 + (1 - inp.markerPop) * 22, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }

    // Target reticle outer ring (high contrast gold with ink border)
    var ringR = 13 + pulse + popExtra * 0.35;
    c.strokeStyle = '#090604';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(tx, ty, ringR, 0, Math.PI * 2);
    c.stroke();

    c.strokeStyle = inp.pointerDown ? '#3CF0B0' : '#FFD23C';
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(tx, ty, ringR, 0, Math.PI * 2);
    c.stroke();

    // Inner diamond core
    c.fillStyle = '#FFF3C4';
    c.strokeStyle = '#090604';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(tx, ty - 5);
    c.lineTo(tx + 5, ty);
    c.lineTo(tx, ty + 5);
    c.lineTo(tx - 5, ty);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function renderDeployables(c) {
    var vfxLv = getVfxLevel();
    // 1) Floor spring pads (w_spring 蹦蹦床, cap 3)
    if (springPool.count > 0) {
      var spSpr = PixelSprites.get('dep_spring');
      for (var si = 0; si < springPool.count; si++) {
        var pad = springPool.items[si];
        var bounceY = 1 + pad.bounceAnim * 0.35;
        var bounceX = 1 - pad.bounceAnim * 0.18;
        c.save();
        c.translate(Math.round(pad.x), Math.round(pad.y));
        c.scale(pad.popScale * bounceX, pad.popScale * bounceY);
        if (pad.cooldown > 0) c.globalAlpha = 0.65;
        if (spSpr) {
          c.drawImage(spSpr.canvas, -Math.round(spSpr.w * 0.5), -Math.round(spSpr.h * 0.5));
        }
        c.restore();
      }
    }

    // 2) Trail mines (w_mines 踩踩乐, cap 12)
    if (minePool.count > 0) {
      var mineSp = PixelSprites.get('dep_mine');
      for (var mi = 0; mi < minePool.count; mi++) {
        var mn = minePool.items[mi];
        c.save();
        c.translate(Math.round(mn.x), Math.round(mn.y));
        c.scale(mn.popScale, mn.popScale);
        if (mineSp) {
          c.drawImage(mineSp.canvas, -Math.round(mineSp.w * 0.5), -Math.round(mineSp.h * 0.5));
        }
        var blinkFast = mn.triggerDelay >= 0;
        var ledOn = blinkFast ? (Math.floor(state.time * 28) % 2 === 0) : (Math.floor(state.time * 4 + mi) % 2 === 0);
        if (ledOn) {
          c.fillStyle = blinkFast ? '#FFFFFF' : '#FFD23C';
          c.fillRect(-2, -2, 4, 4);
        }
        c.restore();
      }
    }

    // 3) Standing buildings (turret, tree, tesla, mortar, vacuum, bombtower, barracks, wall)
    var turretSp = PixelSprites.get('dep_turret');
    for (var i = 0; i < deployPool.count; i++) {
      var d = deployPool.items[i];
      c.save();
      c.translate(Math.round(d.x), Math.round(d.y));
      c.scale(d.popScale, d.popScale);
      // Resonance res_sapper: glowing cyan-amber speed halo on hasted buildings
      if (d.hasteTimer > 0 && vfxLv !== 'off') {
        c.save();
        c.strokeStyle = '#2EE6C8';
        c.lineWidth = 2;
        c.globalAlpha = 0.72 + Math.sin(state.time * 14) * 0.2;
        c.setLineDash([5, 4]);
        c.beginPath();
        c.arc(0, 0, (d.radius || 16) + 7, state.time * 4, state.time * 4 + Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
        c.restore();
      }
      if (d.kind === 'turret') {
        // Pre-baked pixel spider-leg nailturret
        c.drawImage(turretSp.canvas, -Math.round(turretSp.w * 0.5), -Math.round(turretSp.h * 0.5));
        // Remaining lifetime arc
        var lf = Math.max(0, d.life / d.maxLife);
        c.strokeStyle = 'rgba(232,163,61,0.75)';
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(0, 0, 19, -Math.PI * 0.5, -Math.PI * 0.5 + lf * Math.PI * 2);
        c.stroke();
        // Rooting growth layer pips overhead (0..5 layers, +12% dmg/5s, cap +60%, ROUND4 §1.6)
        var rLayers = d.rootLayers || 0;
        var pipY = -Math.round(turretSp.h * 0.5) - 7;
        for (var rp = 0; rp < 5; rp++) {
          var pipX = (rp - 2) * 5 - 1;
          c.fillStyle = '#090604';
          c.fillRect(pipX - 1, pipY - 1, 5, 5);
          c.fillStyle = rp < rLayers ? '#FFD23C' : '#3A2B1D';
          c.fillRect(pipX, pipY, 3, 3);
        }
      } else if (d.kind === 'tree') {
        // Pre-baked pixel moneytree stages 0..3 + HP bar (ROUND4 §1.6)
        var tSp = PixelSprites.get('dep_tree_' + Math.min(3, Math.max(0, d.stage)));
        c.drawImage(tSp.canvas, -Math.round(tSp.w * 0.5), -Math.round(tSp.h * 0.55));
        if (d.hitFlash > 0) {
          c.strokeStyle = '#FF5A3C';
          c.lineWidth = 2;
          c.strokeRect(-Math.round(tSp.w * 0.45), -Math.round(tSp.h * 0.5), Math.round(tSp.w * 0.9), Math.round(tSp.h * 0.9));
        }
        var hpRatio = clamp((d.hp || 0) / Math.max(1, d.maxHp || 90), 0, 1);
        var barW = 24;
        var barY = Math.round(tSp.h * 0.45) + 2;
        c.fillStyle = '#090604';
        c.fillRect(-13, barY - 1, barW + 2, 5);
        c.fillStyle = hpRatio > 0.4 ? '#3CF0B0' : '#FF5A3C';
        c.fillRect(-12, barY, Math.round(barW * hpRatio), 3);
      } else {
        // Stage C buildings: tesla, mortar, vacuum, bombtower, barracks, wall
        if (d.kind === 'mortar' && vfxLv !== 'off') {
          // Subtle 180px blind-zone dashed guide ring
          c.save();
          c.globalAlpha = 0.14;
          c.strokeStyle = '#E8A33D';
          c.lineWidth = 1.5;
          c.setLineDash([6, 6]);
          c.beginPath();
          c.arc(0, 0, 180, 0, Math.PI * 2);
          c.stroke();
          c.setLineDash([]);
          c.restore();
        } else if (d.kind === 'vacuum' && d.pulseTimer > 0 && vfxLv !== 'off') {
          // Contracting vortex suction rings during 0.8s pull pulse
          var vp = clamp(d.pulseTimer / Math.max(0.1, d.pulseDur || 0.8), 0, 1);
          c.save();
          c.globalAlpha = 0.45;
          c.strokeStyle = '#6BE0FF';
          c.lineWidth = 2.5;
          c.beginPath();
          c.arc(0, 0, 18 + vp * 150, 0, Math.PI * 2);
          c.stroke();
          c.globalAlpha = 0.30;
          c.beginPath();
          c.arc(0, 0, 14 + ((vp + 0.5) % 1) * 150, 0, Math.PI * 2);
          c.stroke();
          c.restore();
        }

        var bSp = PixelSprites.get('dep_' + d.kind) || turretSp;
        c.drawImage(bSp.canvas, -Math.round(bSp.w * 0.5), -Math.round(bSp.h * 0.52));

        if (d.hitFlash > 0) {
          c.strokeStyle = '#FF5A3C';
          c.lineWidth = 2;
          c.strokeRect(-Math.round(bSp.w * 0.48), -Math.round(bSp.h * 0.5), Math.round(bSp.w * 0.96), Math.round(bSp.h * 0.96));
        }

        // Render HP bar on damaged buildings (always visible on wall & bombtower like moneytree)
        var showHpBar = (d.hp < d.maxHp) || d.kind === 'wall' || d.kind === 'bombtower';
        if (showHpBar && d.maxHp > 0) {
          var bHpR = clamp((d.hp || 0) / Math.max(1, d.maxHp), 0, 1);
          var bw2 = d.kind === 'wall' ? 32 : 24;
          var by2 = Math.round(bSp.h * 0.48) + 2;
          c.fillStyle = '#090604';
          c.fillRect(-Math.round(bw2 * 0.5) - 1, by2 - 1, bw2 + 2, 5);
          c.fillStyle = bHpR > 0.4 ? (d.kind === 'bombtower' ? '#FF8C24' : '#E8A33D') : '#FF5A3C';
          c.fillRect(-Math.round(bw2 * 0.5), by2, Math.round(bw2 * bHpR), 3);
        }
      }
      c.restore();
    }
  }

  function renderGems(c) {
    var spXp = PixelSprites.get('gem_xp');
    var spFruit = PixelSprites.get('gem_fruit');
    var spChest = PixelSprites.get('gem_chest');
    for (var i = 0; i < gemPool.count; i++) {
      var g = gemPool.items[i];
      var pulse = 1 + Math.sin(g.phase) * 0.14;
      // ROUND 5.6c T-01: first-run teach gems render enlarged with a pulsing
      // halo; the first one grows a bobbing arrow after 3s unpicked.
      var mark = null;
      if (state.teachFx && state.teachFx.gemMarks.length) {
        for (var tmi2 = 0; tmi2 < state.teachFx.gemMarks.length; tmi2++) {
          if (state.teachFx.gemMarks[tmi2].g === g) { mark = state.teachFx.gemMarks[tmi2]; break; }
        }
      }
      if (mark) {
        var haloPulse = Math.sin(g.phase * 1.6);
        pulse = 1.5 * (1 + haloPulse * 0.10);
        c.save();
        c.strokeStyle = 'rgba(60,240,176,' + (0.55 + 0.30 * haloPulse).toFixed(3) + ')';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(g.x, g.y, 13 + haloPulse * 2.5, 0, Math.PI * 2);
        c.stroke();
        c.restore();
        // Arrow rides the OLDEST live mark: once it is picked up, the next
        // unpicked mark inherits the arrow (review fix).
        if (mark === state.teachFx.gemMarks[0] && !g.magnetized && state.time - mark.t0 > 3) {
          var bobY = Math.sin(state.time * 5) * 3;
          c.save();
          c.fillStyle = '#3CF0B0';
          c.beginPath();
          c.moveTo(g.x, g.y - 15 + bobY);
          c.lineTo(g.x - 6, g.y - 25 + bobY);
          c.lineTo(g.x + 6, g.y - 25 + bobY);
          c.closePath();
          c.fill();
          c.restore();
        }
      }
      var sp = g.kind === 'chest' ? spChest : (g.kind === 'fruit' ? spFruit : spXp);
      var dw = Math.round(sp.w * pulse);
      var dh = Math.round(sp.h * pulse);
      c.drawImage(sp.canvas, Math.round(g.x - dw * 0.5), Math.round(g.y - dh * 0.5), dw, dh);
    }
  }

  // ROUND 5.12a: ground-strike telegraphs, rendered as their own pass
  // ABOVE the enemy layer. Warning red #FF4030 is a dedicated hazard color
  // (no monster family uses it as a body color); the pale inner ring
  // shrinks with the countdown so remaining time reads at a glance, and
  // the final 0.3s blinks. This pass is the swap ruling's readability
  // requirement made structural: hazards cannot be buried by the swarm.
  function renderGroundHazards(c) {
    for (var i = 0; i < hazardPool.count; i++) {
      var hz = hazardPool.items[i];
      var frac = hz.total > 0 ? Math.max(0, hz.timer / hz.total) : 0;
      var hx = Math.round(hz.x), hy = Math.round(hz.y);
      var blink = hz.timer <= 0.3 ? (Math.sin(state.time * 30) > 0 ? 1 : 0.55) : 1;
      c.globalAlpha = 0.10 + 0.14 * blink;
      c.fillStyle = '#FF4030';
      c.beginPath();
      c.arc(hx, hy, hz.r, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 0.9 * blink;
      c.strokeStyle = '#FF4030';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(hx, hy, hz.r, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = '#FFE9E6';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(hx, hy, Math.max(2, hz.r * frac), 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.moveTo(hx - hz.r - 5, hy); c.lineTo(hx - hz.r + 7, hy);
      c.moveTo(hx + hz.r - 7, hy); c.lineTo(hx + hz.r + 5, hy);
      c.moveTo(hx, hy - hz.r - 5); c.lineTo(hx, hy - hz.r + 7);
      c.moveTo(hx, hy + hz.r - 7); c.lineTo(hx, hy + hz.r + 5);
      c.stroke();
      c.globalAlpha = 1;
    }
  }

  function renderSpiderBand(c, vertical, center, halfWidth, showFill) {
    var start = center - halfWidth;
    var end = center + halfWidth;
    var length = vertical ? H : W;
    c.save();
    if (vertical) {
      // Work along the band in local coordinates for either orientation.
      c.transform(0, 1, 1, 0, 0, 0);
    }
    if (showFill) {
      c.fillStyle = 'rgba(119, 205, 229, 0.13)';
      c.fillRect(0, start, length, 2 * halfWidth);
    }
    c.beginPath();
    c.moveTo(0, start); c.lineTo(length, start);
    c.moveTo(0, end); c.lineTo(length, end);
    for (var tick = 18; tick < length; tick += 36) {
      c.moveTo(tick, start); c.lineTo(tick, start + 8);
      c.moveTo(tick, end); c.lineTo(tick, end - 8);
    }
    c.strokeStyle = '#20243A';
    c.lineWidth = 6;
    c.stroke();
    c.strokeStyle = BOSS_BY_ID.loom_spider.stroke;
    c.lineWidth = 2;
    c.stroke();
    c.restore();
  }

  function renderSpiderBands(c, vfxLevel) {
    if (state.bossId !== 'loom_spider' || state.phase === 'won' || state.phase === 'dead') return;
    for (var i = 0; i < enemyPool.count; i++) {
      var spider = enemyPool.items[i].spider;
      if (!spider || !spider.bands) continue;
      var bands = spider.bands;
      if (bands.y !== null) renderSpiderBand(c, false, bands.y, bands.halfWidth, vfxLevel !== 'off');
      if (bands.x !== null) renderSpiderBand(c, true, bands.x, bands.halfWidth, vfxLevel !== 'off');
    }
  }

  function renderFurnacePulses(c) {
    if (state.bossId !== 'furnace_snail' || state.phase !== 'playing') return;
    var cfg = BOSS_BY_ID.furnace_snail;
    for (var i = 0; i < enemyPool.count; i++) {
      var snail = enemyPool.items[i].snail;
      var pulse = snail && snail.pulse;
      if (!pulse) continue;
      c.save();
      c.translate(pulse.x, pulse.y);
      c.beginPath();
      for (var tooth = 0; tooth < 96; tooth++) {
        var angle = tooth * Math.PI * 2 / 96;
        var r = pulse.radius - (tooth % 2 ? 7 : 0);
        var x = Math.cos(angle) * r, y = Math.sin(angle) * r;
        if (tooth === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
      c.strokeStyle = '#392933';
      c.lineWidth = 7;
      c.stroke();
      c.strokeStyle = cfg.stroke;
      c.lineWidth = 3;
      c.stroke();

      var tickR = pulse.radius - 10 - (1 - snail.remaining / cfg.ashWindup) * 35;
      c.beginPath();
      for (var tick = 0; tick < 16; tick++) {
        var tickAngle = tick * Math.PI * 2 / 16;
        var tx = Math.cos(tickAngle), ty = Math.sin(tickAngle);
        c.moveTo(tx * tickR, ty * tickR);
        c.lineTo(tx * (tickR - 10), ty * (tickR - 10));
      }
      c.strokeStyle = cfg.phase2Color;
      c.stroke();
      c.restore();
    }
  }

  function traceShadePoly(c, poly) {
    if (!poly || poly.length < 3) return false;
    c.beginPath();
    c.moveTo(poly[0].x, poly[0].y);
    for (var i = 1; i < poly.length; i++) c.lineTo(poly[i].x, poly[i].y);
    c.closePath();
    return true;
  }

  function drawShadeShieldGlyph(c, x, y, mode) {
    c.save();
    c.translate(Math.round(x), Math.round(y));
    c.beginPath();
    c.moveTo(-7, -7);
    c.lineTo(7, -7);
    c.lineTo(7, 1);
    c.lineTo(0, 8);
    c.lineTo(-7, 1);
    c.closePath();
    c.fillStyle = mode === 'solid' ? '#FFF0B7' : '#2A1F1C';
    c.fill();
    if (mode === 'half') {
      c.save();
      c.clip();
      c.fillStyle = '#FFF0B7';
      c.fillRect(-8, -8, 8, 18);
      c.fillStyle = '#302522';
      c.fillRect(-1, -8, 2, 18);
      c.restore();
    }
    c.strokeStyle = '#302522';
    c.lineWidth = 4;
    c.stroke();
    c.strokeStyle = mode === 'hollow' ? '#F28B52' : '#FFF0B7';
    c.lineWidth = 1.6;
    c.stroke();
    c.restore();
  }

  function renderShadeLizardGround(c, vfxLevel) {
    if (state.bossId !== 'shade_lizard' || state.phase !== 'playing') return;
    var e = findShadeLizard();
    var liz = e && e.lizard;
    var cast = liz && liz.move === 'gaze' ? liz.cast : null;
    if (!cast) return;
    var cfg = BOSS_BY_ID.shade_lizard;

    c.save();
    // 1) Optional soft shadow & overlap fills (suppressed when VFX is off)
    if (vfxLevel !== 'off') {
      for (var fi = 0; fi < cast.sources.length; fi++) {
        if (traceShadePoly(c, cast.sources[fi].rawPoly)) {
          c.fillStyle = cast.dual ? 'rgba(28, 22, 20, 0.16)' : 'rgba(28, 22, 20, 0.24)';
          c.fill();
        }
      }
      if (traceShadePoly(c, cast.safePoly)) {
        c.fillStyle = 'rgba(255, 240, 183, 0.13)';
        c.fill();
      }
    }

    // 2) P2 single-shadow contours in dashed line
    if (cast.dual) {
      c.setLineDash([7, 6]);
      for (var di = 0; di < cast.sources.length; di++) {
        if (traceShadePoly(c, cast.sources[di].safePoly)) {
          c.strokeStyle = '#302522';
          c.lineWidth = 4.5;
          c.stroke();
          c.strokeStyle = '#D9B084';
          c.lineWidth = 2;
          c.stroke();
        }
      }
      c.setLineDash([]);
    }

    // 3) Safe player-center boundary (solid light edge) + sparse inward amber ticks outside
    if (traceShadePoly(c, cast.safePoly)) {
      c.strokeStyle = '#302522';
      c.lineWidth = 5;
      c.stroke();
      c.strokeStyle = cfg.stroke;
      c.lineWidth = 2.5;
      c.stroke();

      var pad = cast.radius + 4;
      var poly = cast.safePoly;
      c.beginPath();
      for (var ei = 0; ei < poly.length; ei++) {
        var p0 = poly[ei];
        var p1 = poly[(ei + 1) % poly.length];
        var onBorder =
          (Math.abs(p0.x - pad) < 0.5 && Math.abs(p1.x - pad) < 0.5) ||
          (Math.abs(p0.x - (W - pad)) < 0.5 && Math.abs(p1.x - (W - pad)) < 0.5) ||
          (Math.abs(p0.y - pad) < 0.5 && Math.abs(p1.y - pad) < 0.5) ||
          (Math.abs(p0.y - (H - pad)) < 0.5 && Math.abs(p1.y - (H - pad)) < 0.5);
        if (onBorder) continue;
        var ex = p1.x - p0.x, ey = p1.y - p0.y;
        var eLen = Math.hypot(ex, ey);
        if (eLen < 20) continue;
        // Outward normal from clockwise polygon (into the lit region)
        var onx = ey / eLen, ony = -ex / eLen;
        for (var dist = 22; dist < eLen - 12; dist += 46) {
          var mx = p0.x + (ex / eLen) * dist;
          var my = p0.y + (ey / eLen) * dist;
          c.moveTo(mx + onx * 12, my + ony * 12);
          c.lineTo(mx + onx * 2, my + ony * 2);
        }
      }
      c.strokeStyle = '#302522';
      c.lineWidth = 5;
      c.stroke();
      c.strokeStyle = cfg.phase2Color;
      c.lineWidth = 2.5;
      c.stroke();

      // Small shield glyph inside safe zone
      drawShadeShieldGlyph(c, cast.spot.x, cast.spot.y, 'solid');
    }

    // 4) Fixed brow-eye light marker O0
    var ox = Math.round(cast.eye.x), oy = Math.round(cast.eye.y);
    c.fillStyle = '#302522';
    c.fillRect(ox - 8, oy - 8, 16, 16);
    c.fillStyle = cfg.stroke;
    c.fillRect(ox - 5, oy - 5, 10, 10);
    c.strokeStyle = '#302522';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(ox - 13, oy); c.lineTo(ox - 9, oy);
    c.moveTo(ox + 9, oy); c.lineTo(ox + 13, oy);
    c.moveTo(ox, oy - 13); c.lineTo(ox, oy - 9);
    c.moveTo(ox, oy + 9); c.lineTo(ox, oy + 13);
    c.stroke();
    c.strokeStyle = cfg.stroke;
    c.lineWidth = 2;
    c.stroke();

    // 5) P2 Mirror-eye marker O1: hollow diamond with double ticks
    if (cast.dual && cast.altEye) {
      var ax = Math.round(cast.altEye.x), ay = Math.round(cast.altEye.y);
      c.beginPath();
      c.moveTo(ax, ay - 11);
      c.lineTo(ax + 11, ay);
      c.lineTo(ax, ay + 11);
      c.lineTo(ax - 11, ay);
      c.closePath();
      c.strokeStyle = '#302522';
      c.lineWidth = 5;
      c.stroke();
      c.strokeStyle = cfg.stroke;
      c.lineWidth = 2.2;
      c.stroke();
      c.beginPath();
      c.moveTo(ax - 16, ay - 3); c.lineTo(ax - 12, ay - 3);
      c.moveTo(ax - 16, ay + 3); c.lineTo(ax - 12, ay + 3);
      c.moveTo(ax + 12, ay - 3); c.lineTo(ax + 16, ay - 3);
      c.moveTo(ax + 12, ay + 3); c.lineTo(ax + 16, ay + 3);
      c.strokeStyle = '#302522';
      c.lineWidth = 4;
      c.stroke();
      c.strokeStyle = cfg.phase2Color;
      c.lineWidth = 2;
      c.stroke();
    }

    // 6) Floating scale screen: ground shadow layer + elevated thick plate layer
    var sc = cast.screen;
    var ang = Math.atan2(sc.ty, sc.tx);
    // Ground projection shadow
    c.save();
    c.translate(sc.cx, sc.cy + 9);
    c.rotate(ang);
    c.fillStyle = 'rgba(24, 18, 16, 0.55)';
    c.fillRect(-cfg.screenHalfLen, -4, cfg.screenHalfLen * 2, 8);
    c.restore();
    // Elevated floating scale plate (clear gap above ground shadow)
    c.save();
    c.translate(sc.cx, sc.cy - 5);
    c.rotate(ang);
    c.fillStyle = '#302522';
    c.fillRect(-cfg.screenHalfLen - 2, -7, cfg.screenHalfLen * 2 + 4, 14);
    c.fillStyle = cast.phase === 2 ? cfg.phase2Color : cfg.color;
    c.fillRect(-cfg.screenHalfLen, -5, cfg.screenHalfLen * 2, 10);
    // Three-scale seams
    c.fillStyle = '#302522';
    c.fillRect(-18, -5, 2, 10);
    c.fillRect(16, -5, 2, 10);
    // Sunlit ivory rim facing O0 (+local y is -n, toward O0)
    c.fillStyle = cfg.stroke;
    c.fillRect(-cfg.screenHalfLen, 2, cfg.screenHalfLen * 2, 3);
    c.restore();

    c.restore();
  }

  function renderEnemies(c) {
    var p = state.player;
    // ROUND 5.11 (ruling C, B): while the boss is alive the visual
    // hierarchy flips to the boss — regular enemies fade slightly (sprite
    // body only; telegraphs, markers and status cues stay full strength
    // because those enemies are still lethal) and the boss itself carries
    // a pulsing double ring in the existing elite-ring vocabulary.
    var bossAliveFx = isBossAlive();
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      var hitFlash = e.flashTimer > 0;
      var beh = e.isElite ? e.baseType : e.type;
      var r = e.radius;
      var deemph = bossAliveFx && e.type !== 'boss' && !e.isElite;

      // Pick pre-baked pixel sprite matching assets-ref/*.webp
      var spKey = 'enemy_chaser';
      if (e.type === 'boss') {
        var bossDef = BOSS_BY_ID[e.bossId];
        if (e.spider && e.spider.bands) {
          spKey = e.bossPhase === 2 ? bossDef.weaveSpriteKeyP2 : bossDef.weaveSpriteKey;
        } else {
          spKey = e.bossPhase === 2 ? bossDef.spriteKeyP2 : bossDef.spriteKey;
          if (furnaceIsClosed(e)) spKey += '_closed';
          if (e.owl && e.owl.move === 'listen') spKey += '_listen';
          if (e.lizard && e.lizard.move === 'gaze') spKey += '_gaze';
          if (e.antelope && e.antelope.move === 'stamp') spKey += '_stamp';
        }
      } else if (e.isElite) {
        spKey = 'enemy_elite';
      } else if (e.type === 'splitter' && e.isMini) {
        spKey = 'enemy_splitter_mini';
      } else if (e.type === 'spitter') {
        spKey = e.aiState === 1 ? 'enemy_spitter_charge' : 'enemy_spitter';
      } else if (e.type === 'kiter') {
        spKey = e.aiState === 1 ? 'enemy_kiter_charge' : 'enemy_kiter';
      } else if (e.type === 'bomber') {
        var blink = e.fuseActive && (Math.sin((0.8 - e.fuseTimer) * (22 + (0.8 - e.fuseTimer) * 45)) > 0);
        spKey = blink ? 'enemy_bomber_lit' : 'enemy_bomber';
      } else if (e.type === 'burrower' && e.burrowed) {
        spKey = 'enemy_burrower_dirt'; // underground: only the dirt mound shows
      } else {
        spKey = 'enemy_' + e.type;
      }

      var sp = PixelSprites.get(spKey) || PixelSprites.get('enemy_chaser');
      var img = hitFlash ? sp.flash : sp.canvas;

      var sx = 1;
      var sy = 1;
      var bobY = 0;

      // Splitter imminent-death swell telegraph (§3)
      if (e.type === 'splitter' && !e.isMini && e.hp < e.maxHp * 0.38) {
        var sw = 1.15 + Math.sin(state.time * 24) * 0.12;
        sx *= sw;
        sy *= sw;
      }
      // Charger pawing crouch telegraph
      if (beh === 'charger' && e.aiState === 1) {
        sx *= 1.18;
        sy *= 0.84;
      }
      // Priest levitation bob
      if (beh === 'priest') {
        bobY = Math.round(Math.sin(state.time * 6 + e.flankPhase) * 3);
      }
      // Blinker teleport telegraph flicker (ROUND 5.5)
      if (beh === 'blinker' && e.aiState === 1) {
        var blkFl = 1 + Math.sin(state.time * 42) * 0.10;
        sx *= blkFl;
        sy *= blkFl;
      }
      // Broodmother birth swell (ROUND 5.5)
      if (beh === 'broodmother' && e.broodTimer < 0.45) {
        sx *= 1.07;
        sy *= 1.07;
      }
      // Spring pad airborne launch lift + ground shadow (ROUND4 §3 w_spring)
      if (e.airTimer > 0) {
        var airProg = clamp(1 - e.airTimer / Math.max(0.05, e.airDur || 0.42), 0, 1);
        bobY -= Math.round(Math.sin(airProg * Math.PI) * 38);
        c.fillStyle = 'rgba(0, 0, 0, 0.42)';
        c.fillRect(Math.round(e.x - r * 0.7), Math.round(e.y - 2), Math.round(r * 1.4), 4);
      }

      // Target draw size anchored tightly to logical collision radius (silhouette fidelity)
      var targetScale = (r * 2.25) / Math.max(sp.w, sp.h);
      if (e.type === 'boss') targetScale = (r * 2.15) / sp.w;
      else if (e.isElite) targetScale = (r * 2.35) / sp.w;
      var dw = Math.max(12, Math.round(sp.w * targetScale * sx));
      var dh = Math.max(12, Math.round(sp.h * targetScale * sy));
      var flipX = (p.x < e.x) && (e.type === 'dog' || e.type === 'spitter');

      var drawX = Math.round(e.x);
      var drawY = Math.round(e.y + bobY);

      if (deemph) c.globalAlpha = 0.72;
      if (flipX) {
        c.save();
        c.translate(drawX, drawY);
        c.scale(-1, 1);
        c.drawImage(img, -Math.round(dw * 0.5), -Math.round(dh * 0.5), dw, dh);
        c.restore();
      } else {
        c.drawImage(img, drawX - Math.round(dw * 0.5), drawY - Math.round(dh * 0.5), dw, dh);
      }
      if (deemph) c.globalAlpha = 1;

      var furnace = e.snail;
      var leakOpen = furnace && e.bossPhase === 2 && furnace.move === 'open' && furnace.remaining > bossDef.openByPhase[1];
      if (furnace && e.unbalanceTimer <= 0 && !furnace.paused &&
          (furnace.move === 'latch' || furnace.move === 'ash' || leakOpen)) {
        var latchSpread = leakOpen ? 1.35 : (furnace.move === 'latch'
          ? furnace.remaining / bossDef.latchDuration : 1 - furnace.remaining / bossDef.ashWindup);
        var latchGap = latchSpread * dw * 0.15 + dw * 0.06;
        var latchY = drawY + dh * 0.22;
        c.fillStyle = '#392933';
        c.fillRect(drawX - latchGap - 5, latchY - 2, 10, 11);
        c.fillRect(drawX + latchGap - 5, latchY - 2, 10, 11);
        c.fillStyle = bossDef.stroke;
        c.fillRect(drawX - latchGap - 3, latchY, 6, 7);
        c.fillRect(drawX + latchGap - 3, latchY, 6, 7);
      }

      // ROUND 5.11: boss emphasis — pulsing double ring (outer soft halo +
      // inner crisp ring), phase-tinted like the boss HP bar (15842).
      if (e.type === 'boss') {
        var bossRingCol = e.bossPhase === 2 ? bossDef.phase2Color : bossDef.color;
        var bossPulse = 0.55 + Math.sin(state.time * 4) * 0.18;
        c.strokeStyle = bossRingCol + Math.round(bossPulse * 0.45 * 255).toString(16).padStart(2, '0');
        c.lineWidth = 6;
        c.beginPath();
        c.arc(drawX, drawY, r + 11, 0, Math.PI * 2);
        c.stroke();
        c.strokeStyle = bossRingCol + Math.round(bossPulse * 255).toString(16).padStart(2, '0');
        c.lineWidth = 2;
        c.beginPath();
        c.arc(drawX, drawY, r + 7, 0, Math.PI * 2);
        c.stroke();
      }

      // Priest priority overhead marker (ONLY priest & boss!)
      if (beh === 'priest' && !e.isElite) {
        c.fillStyle = '#FF3B5C';
        c.fillRect(drawX - 4, drawY - Math.round(dh * 0.5) - 10, 8, 3);
        c.fillRect(drawX - 2, drawY - Math.round(dh * 0.5) - 7, 4, 3);
      }

      // Telegraph "!" above charging charger / boss (§3)
      if ((beh === 'charger' || e.type === 'boss') && e.aiState === 1) {
        c.font = "800 20px 'Baloo 2',sans-serif";
        c.textAlign = 'center';
        c.fillStyle = '#FFD23C';
        c.strokeStyle = '#000';
        c.lineWidth = 3;
        c.strokeText('!', drawX, drawY - r - 12);
        c.fillText('!', drawX, drawY - r - 12);
      }

      // Elite affix icon & shield ring (§3)
      if (e.isElite) {
        if (e.shieldHp > 0) {
          c.strokeStyle = '#3CC8FF';
          c.lineWidth = 2.5;
          c.beginPath();
          c.arc(drawX, drawY, r + 6, 0, Math.PI * 2);
          c.stroke();
        }
        c.font = "800 13px 'Baloo 2',sans-serif";
        c.textAlign = 'center';
        c.fillStyle = '#FFD23C';
        c.strokeStyle = '#090604';
        c.lineWidth = 3;
        c.strokeText(e.affix === 'shield' ? '护盾' : '疾行', drawX, drawY - r - 10);
        c.fillText(e.affix === 'shield' ? '护盾' : '疾行', drawX, drawY - r - 10);
      }

      // ROUND 5.6: event-elite nameplate + pulsing gold ring (1:30 elite event)
      if (e.isElite && e.eventElite) {
        c.strokeStyle = 'rgba(255, 154, 60, ' + (0.65 + Math.sin(state.time * 5) * 0.25).toFixed(2) + ')';
        c.lineWidth = 2.5;
        c.setLineDash([6, 4]);
        c.beginPath();
        c.arc(drawX, drawY, r + 10, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
        c.font = "800 13px 'ZCOOL KuaiLe','Baloo 2',sans-serif";
        c.textAlign = 'center';
        c.fillStyle = '#FF9A3C';
        c.strokeStyle = '#090604';
        c.lineWidth = 3;
        c.strokeText('强化精英', drawX, drawY - r - 26);
        c.fillText('强化精英', drawX, drawY - r - 26);
      }

      // Status layer rendering cues (ROUND4 §1.2: burn orange sparks, shock blue arc, mark crosshair, unbalance stars)
      if (e.burnTimer > 0) {
        var bOsc = Math.sin(state.time * 16 + e.id);
        c.fillStyle = '#FF8C24';
        c.fillRect(drawX - Math.round(r * 0.55), drawY - Math.round(r * 0.65) - Math.round(bOsc * 2), 4, 4);
        c.fillStyle = '#FFD23C';
        c.fillRect(drawX + Math.round(r * 0.35), drawY - Math.round(r * 0.5) + Math.round(bOsc * 2), 3, 3);
      }
      if (e.shockTimer > 0) {
        c.strokeStyle = '#3CC8FF';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(drawX - r * 0.6, drawY - r * 0.2);
        c.lineTo(drawX - r * 0.1, drawY - r * 0.55);
        c.lineTo(drawX + r * 0.15, drawY + r * 0.1);
        c.lineTo(drawX + r * 0.6, drawY - r * 0.25);
        c.stroke();
      }
      if (e.markTimer > 0) {
        var mr = r + 5;
        c.strokeStyle = '#FF3D68';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(drawX, drawY, mr, 0, Math.PI * 2);
        c.moveTo(drawX - mr - 3, drawY); c.lineTo(drawX - mr + 3, drawY);
        c.moveTo(drawX + mr - 3, drawY); c.lineTo(drawX + mr + 3, drawY);
        c.moveTo(drawX, drawY - mr - 3); c.lineTo(drawX, drawY - mr + 3);
        c.moveTo(drawX, drawY + mr - 3); c.lineTo(drawX, drawY + mr + 3);
        c.stroke();
      }
      if (e.unbalanceTimer > 0) {
        var uAng = state.time * 8 + e.id;
        for (var ui = 0; ui < 3; ui++) {
          var ua = uAng + (ui * Math.PI * 2) / 3;
          var ux = Math.round(drawX + Math.cos(ua) * (r * 0.65));
          var uy = Math.round(drawY - r - 6 + Math.sin(ua) * 3);
          c.fillStyle = '#090604';
          c.fillRect(ux - 2, uy - 2, 5, 5);
          c.fillStyle = '#FFD23C';
          c.fillRect(ux - 1, uy - 1, 3, 3);
        }
      }
    }
  }

  // ROUND 5.6b: solid-gold silhouette of a hero sprite, baked lazily once per
  // character (source-in fill over the sprite's alpha) for dash afterimages.
  var goldSpriteCache = {};
  function getGoldHeroSprite(charId) {
    if (goldSpriteCache[charId]) return goldSpriteCache[charId];
    var sp = PixelSprites.get('hero_' + charId) || PixelSprites.get('hero_flame');
    if (!sp || !sp.canvas) return null;
    var cv = document.createElement('canvas');
    cv.width = sp.canvas.width;
    cv.height = sp.canvas.height;
    var cx2 = cv.getContext('2d');
    cx2.imageSmoothingEnabled = false;
    cx2.drawImage(sp.canvas, 0, 0);
    cx2.globalCompositeOperation = 'source-in';
    cx2.fillStyle = '#FFD23C';
    cx2.fillRect(0, 0, cv.width, cv.height);
    var out = { canvas: cv, w: sp.w, h: sp.h };
    goldSpriteCache[charId] = out;
    return out;
  }

  function renderPlayer(c) {
    var p = state.player;
    var giantSteps = getSizeSteps();
    var domFam = getDominantFamily();

    c.save();
    c.translate(Math.round(p.x), Math.round(p.y + p.animJumpY));

    // Active Dash gold outline & dash_surge golden aura (ROUND51 §1-§2;
    // ROUND 5.6b: the dashing ring is now a GOLD outline — invulnerability
    // must read as a distinct state, paired with the gold afterimage trail)
    if (state.dash.dashing && state.phase === 'playing') {
      c.save();
      c.strokeStyle = '#FFD23C';
      c.lineWidth = 3;
      c.globalAlpha = 0.95;
      c.beginPath();
      c.arc(0, 0, p.radius + 4, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    } else if (state.dash.surgeActive && getVfxLevel() !== 'off' && state.phase === 'playing') {
      c.save();
      c.strokeStyle = '#FFD23C';
      c.lineWidth = 2;
      c.globalAlpha = 0.58 + Math.sin(state.time * 16) * 0.18;
      c.setLineDash([5, 4]);
      c.beginPath();
      c.arc(0, 0, p.radius + 11, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      c.restore();
    }

    // Auto-dodge readable visual indicator (cyan halo + "避障中"/"赠送避障" tag)
    if ((state.dodge.active || state.dodge.freeBonusTimer > 0) && state.phase === 'playing') {
      var dPulse = 1 + Math.sin(state.time * 10) * 0.1;
      c.save();
      c.strokeStyle = '#2EE6C8';
      c.lineWidth = 3;
      c.setLineDash([6, 4]);
      c.beginPath();
      c.arc(0, 0, (p.radius + 14) * dPulse, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      c.font = "800 11px 'ZCOOL KuaiLe','Baloo 2',sans-serif";
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      var dodgeTag = state.dodge.freeBonusTimer > 0 ? '赠送避障' : '避障中';
      var tagHalfW = state.dodge.freeBonusTimer > 0 ? 26 : 20;
      c.fillStyle = '#0A1F1B';
      c.fillRect(-tagHalfW, p.radius + 13, tagHalfW * 2, 15);
      c.strokeStyle = '#2EE6C8';
      c.lineWidth = 1.5;
      c.strokeRect(-tagHalfW, p.radius + 13, tagHalfW * 2, 15);
      c.fillStyle = '#B8FFF2';
      c.fillText(dodgeTag, 0, p.radius + 21);
      c.restore();
    }

    // Dominant family aura on body (§7.2)
    if (domFam && FAMILIES[domFam]) {
      c.save();
      c.globalAlpha = 0.22;
      c.fillStyle = FAMILIES[domFam].color;
      c.beginPath();
      c.arc(0, 0, p.radius + 11, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // Persistent family-colored ring marker on character while awakened (ROUND4 §4.1)
    var awFams = [];
    for (var awri = 0; awri < FAMILY_ORDER.length; awri++) {
      var awrf = FAMILY_ORDER[awri];
      if (state.awakenings[awrf] && FAMILIES[awrf]) awFams.push(awrf);
    }
    if (awFams.length > 0) {
      c.save();
      var awRingR = p.radius + 8;
      var awBaseAng = state.time * 1.15;
      var segSpan = (Math.PI * 2) / awFams.length;
      c.lineWidth = 2.8;
      for (var awsi = 0; awsi < awFams.length; awsi++) {
        var awCol = FAMILIES[awFams[awsi]].color;
        var a0 = awBaseAng + awsi * segSpan;
        var a1 = a0 + segSpan - (awFams.length > 1 ? 0.14 : 0);
        c.strokeStyle = awCol;
        c.globalAlpha = 0.88;
        c.beginPath();
        c.arc(0, 0, awRingR, a0, a1);
        c.stroke();
        // Small family-colored orbiting diamond pip
        var pipX = Math.cos(a0) * awRingR;
        var pipY = Math.sin(a0) * awRingR;
        c.fillStyle = '#FFFFFF';
        c.fillRect(Math.round(pipX - 2.5), Math.round(pipY - 2.5), 5, 5);
        c.fillStyle = awCol;
        c.fillRect(Math.round(pipX - 1.5), Math.round(pipY - 1.5), 3, 3);
      }
      c.restore();
    }

    // firerate 暴走 active golden halo pulse
    if (state.awakenings.firerate && state.awakeningFx.frenzyActive) {
      c.save();
      c.strokeStyle = '#FFD23C';
      c.lineWidth = 2.5;
      c.globalAlpha = 0.65 + Math.sin(state.time * 16) * 0.20;
      c.beginPath();
      c.arc(0, 0, p.radius + 13, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }

    // vital 溢盾 active shield bubble ring
    if (p.shield > 0) {
      c.save();
      c.strokeStyle = '#FF7AB0';
      c.lineWidth = 2.5;
      c.globalAlpha = 0.78;
      c.beginPath();
      c.arc(0, 0, p.radius + 5.5, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }

    // Resonance res_overdrive (>=5 stacks) fiery attack-speed halo
    if (state.resonances.res_overdrive && state.resonanceFx.overdriveStacks >= 5 && getVfxLevel() !== 'off') {
      c.save();
      c.strokeStyle = '#FF5A3C';
      c.lineWidth = 2;
      c.globalAlpha = 0.60 + Math.sin(state.time * 18) * 0.20;
      c.setLineDash([6, 4]);
      c.beginPath();
      c.arc(0, 0, p.radius + 16, state.time * 5, state.time * 5 + Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      c.restore();
    }

    // Resonance res_bloodfury (<40% HP) crimson-rose battle aura
    if (isBloodfuryActive() && getVfxLevel() !== 'off') {
      c.save();
      c.strokeStyle = '#FF5A3C';
      c.lineWidth = 2.5;
      c.globalAlpha = 0.55 + Math.sin(state.time * 12) * 0.25;
      c.beginPath();
      c.arc(0, 0, p.radius + 9.5, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }

    // Giant stack rings on body: ring count = exact giant stacks (§2, §7.2)
    if (giantSteps > 0) {
      for (var gs = 1; gs <= giantSteps; gs++) {
        c.strokeStyle = gs >= 3 ? '#A8F564' : '#8BD450';
        c.lineWidth = 2;
        c.globalAlpha = 0.65;
        c.beginPath();
        c.arc(0, 0, p.radius + 4 + gs * 4.5, 0, Math.PI * 2);
        c.stroke();
      }
      c.globalAlpha = 1;
    }

    // Satellite knives — pre-baked silver-blue pixel dagger with speed-mapped radius (40->85px, ROUND4 §1.6)
    if (state.stats.orbit > 0) {
      var bladeSp = PixelSprites.get('wpn_orbit_blade');
      var orbR = p.orbitRadius || 40;
      for (var oi = 0; oi < state.stats.orbit; oi++) {
        var oa = p.orbitAngle + (oi * Math.PI * 2) / state.stats.orbit;
        var ox = Math.cos(oa) * orbR;
        var oy = Math.sin(oa) * orbR;
        c.save();
        c.translate(Math.round(ox), Math.round(oy));
        c.rotate(oa + Math.PI * 0.5);
        c.drawImage(bladeSp.canvas, -Math.round(bladeSp.w * 0.5), -Math.round(bladeSp.h * 0.5));
        c.restore();
      }
    }

    // Ground contact shadow (crisp dark pixel ellipse)
    c.fillStyle = 'rgba(0, 0, 0, 0.45)';
    c.fillRect(-Math.round(p.radius * 0.8), Math.round(p.radius * 0.68), Math.round(p.radius * 1.6), 4);

    // Pre-baked pixel hero sprite (scales smoothly with Giant stacks + tween squash/stretch)
    var heroSp = PixelSprites.get('hero_' + state.character) || PixelSprites.get('hero_flame');
    var blinking = p.invuln > 0 && Math.floor(p.invuln * 24) % 2 === 0;
    var useFlash = blinking || p.animFlash > 0.30;
    var heroImg = useFlash ? heroSp.flash : heroSp.canvas;
    var scaleMul = p.radius / BASE_PLAYER.radius;
    var flipHero = p.faceX < -0.15 ? -1 : 1;
    var hw = Math.round(heroSp.w * scaleMul * 1.05);
    var hh = Math.round(heroSp.h * scaleMul * 1.05);

    c.save();
    c.scale(p.animScaleX * flipHero, p.animScaleY);
    c.drawImage(heroImg, -Math.round(hw * 0.5), -Math.round(hh * 0.56), hw, hh);
    c.restore();

    // Mounted w_bee 蜂刺轮炮 sprite + spinning barrel glow driven by heat (0->1)
    if (state.weapons.w_bee && state.weapons.w_bee.stacks > 0) {
      var beeSp = PixelSprites.get('wpn_bee');
      var bAng = p.beeAimAngle || 0;
      var mOffX = Math.cos(bAng + Math.PI * 0.45) * (p.radius * 0.85 + 5);
      var mOffY = Math.sin(bAng + Math.PI * 0.45) * (p.radius * 0.85 + 5);
      c.save();
      c.translate(Math.round(mOffX), Math.round(mOffY));
      c.rotate(bAng);
      if (beeSp) {
        c.drawImage(beeSp.canvas, -Math.round(beeSp.w * 0.35), -Math.round(beeSp.h * 0.5));
      }
      // Visible muzzle spin oscillation + heat glow bar on barrel
      var spinY = Math.round(Math.sin(p.beeBarrelAngle) * 2.5);
      c.fillStyle = p.beeHeat > 0.65 ? '#FF5A3C' : (p.beeHeat > 0.25 ? '#FF9E2C' : '#FFE066');
      c.fillRect(10, spinY - 2, 4 + Math.round(p.beeHeat * 4), 4);
      if (p.beeHeat > 0.05) {
        c.fillStyle = '#090604';
        c.fillRect(-8, -11, 16, 4);
        c.fillStyle = p.beeHeat > 0.7 ? '#FF5A3C' : '#FFD23C';
        c.fillRect(-7, -10, Math.round(14 * p.beeHeat), 2);
      }
      c.restore();
    }

    // Mounted Stage B Gun-Family Weapon Sprites (orbiting perimeter mounts, facing aim angles)
    var stageBGunSpecs = [
      { id: 'w_duet',      sprite: 'wpn_duet',      ang: p.duetAimAngle,      slot: -0.55 },
      { id: 'w_popcorn',   sprite: 'wpn_popcorn',   ang: p.popcornAimAngle,   slot: 2.35 },
      { id: 'w_cloudline', sprite: 'wpn_cloudline', ang: p.cloudlineAimAngle, slot: -2.35 },
      { id: 'w_jumpvolt',  sprite: 'wpn_jumpvolt',  ang: p.voltAimAngle,      slot: 1.55 },
      { id: 'w_bbq',       sprite: 'wpn_bbq',       ang: p.bbqAimAngle,       slot: -1.55 },
      { id: 'w_scatter',   sprite: 'wpn_scatter',   ang: p.scatterAimAngle,   slot: 3.10 },
      { id: 'w_rollcall',  sprite: 'wpn_rollcall',  ang: p.rollcallAimAngle,  slot: 0.75 },
      { id: 'w_oneline',   sprite: 'wpn_oneline',   ang: p.onelineAimAngle,   slot: -0.95 }
    ];
    for (var sgi = 0; sgi < stageBGunSpecs.length; sgi++) {
      var sg = stageBGunSpecs[sgi];
      if (!state.weapons[sg.id] || state.weapons[sg.id].stacks <= 0) continue;
      var sgSp = PixelSprites.get(sg.sprite);
      var sgR = p.radius * 0.92 + 7;
      var sgOffX = Math.cos(sg.slot) * sgR;
      var sgOffY = Math.sin(sg.slot) * sgR;
      c.save();
      c.translate(Math.round(sgOffX), Math.round(sgOffY));
      c.rotate(sg.ang || 0);
      if (sgSp) {
        c.drawImage(sgSp.canvas, -Math.round(sgSp.w * 0.35), -Math.round(sgSp.h * 0.5));
      }
      if (sg.id === 'w_jumpvolt' && p.voltCharge > 0) {
        // 5-charge indicator pips above jumpvolt
        for (var vc = 0; vc < p.voltCharge; vc++) {
          c.fillStyle = p.voltCharge >= 5 ? '#FFD23C' : '#5AD2FF';
          c.fillRect(-7 + vc * 3, -11, 2, 2);
        }
      } else if (sg.id === 'w_duet' && p.duetStacks > 0) {
        c.fillStyle = p.duetLastSide < 0 ? '#3CC8FF' : '#FFD23C';
        c.fillRect(-6, -10, Math.min(14, Math.ceil(p.duetStacks * 0.95)), 2);
      } else if (sg.id === 'w_oneline' && p.onelineFocus > 0.05) {
        c.fillStyle = p.onelineFocus > 1.0 ? '#FFD23C' : '#47F0FF';
        c.fillRect(-6, -9, Math.round(14 * (p.onelineFocus / 1.50)), 2);
      }
      c.restore();
    }

    c.restore();
  }

  function furnaceBarLabel(e) {
    if (e.unbalanceTimer > 0 || e.snail.paused || e.snail.move === 'open') return ' · 炉芯敞开';
    if (e.snail.move === 'latch') return ' · 扣炉';
    return e.snail.move === 'ash' ? ' · 吹灰' : ' · 合壳';
  }

  function renderOwlWarning(c) {
    var e = findStepOwl();
    if (!e || e.owl.move !== 'listen' || state.phase !== 'playing') return;
    var cfg = BOSS_BY_ID.step_owl;
    c.save();
    c.font = "800 21px 'Baloo 2',sans-serif";
    c.textAlign = 'center';
    c.fillStyle = cfg.phase2Color;
    c.strokeStyle = '#100D18';
    c.lineWidth = 4;
    var headX = clamp(Math.round(e.x), 14, W - 14);
    var headY = Math.max(96, Math.round(e.y - e.radius - 12));
    c.strokeText('!', headX, headY);
    c.fillText('!', headX, headY);
    if (owlIsSampling(e.owl)) {
      var p = state.player;
      var side = p.x < W / 2 ? 1 : -1;
      var x = Math.round(p.x + side * (p.radius + 9));
      var y = Math.min(H - 45, Math.round(p.y + p.radius * 0.40));
      if (owlExceededBudget(e.owl)) {
        c.fillStyle = '#FFD3A3';
        c.strokeText('!', x + 5 * side, y + 6);
        c.fillText('!', x + 5 * side, y + 6);
      } else {
        var used = 2 * e.owl.distance / cfg.stepBudget;
        for (var i = 0; i < 2; i++) {
          var tickX = x + 9 * side * i - 3;
          c.fillStyle = '#100D18';
          c.fillRect(tickX - 2, y - 9, 10, 13);
          c.fillStyle = '#5C4678';
          c.fillRect(tickX, y - 7, 6, 9);
          c.fillStyle = cfg.phase2Color;
          var budgetHeight = Math.round(9 * clamp(i + 1 - used, 0, 1));
          c.fillRect(tickX, y + 2 - budgetHeight, 6, budgetHeight);
        }
      }
    }
    c.restore();
  }

  function renderLizardFeedback(c) {
    var e = findShadeLizard();
    var liz = e && e.lizard;
    var cast = liz && liz.move === 'gaze' ? liz.cast : null;
    if (!cast || state.phase !== 'playing') return;
    var cfg = BOSS_BY_ID.shade_lizard;
    c.save();
    // Overhead outlined "!" above the lizard
    c.font = "800 21px 'Baloo 2',sans-serif";
    c.textAlign = 'center';
    c.fillStyle = cfg.stroke;
    c.strokeStyle = '#302522';
    c.lineWidth = 4;
    var headX = clamp(Math.round(e.x), 14, W - 14);
    var headY = Math.max(96, Math.round(e.y - e.radius - 12));
    c.strokeText('!', headX, headY);
    c.fillText('!', headX, headY);

    // Player foot-side shield: hollow -> half-lit (P2 1/2) -> solid (fully shaded)
    var p = state.player;
    var shaded = shadeLizardOcclusionCount(cast, p.x, p.y, p.radius);
    var mode = shaded >= cast.sources.length ? 'solid' : (shaded > 0 ? 'half' : 'hollow');
    var sx = clamp(Math.round(p.x), 14, W - 14);
    var sy = Math.min(H - 22, Math.round(p.y + p.radius + 14));
    drawShadeShieldGlyph(c, sx, sy, mode);
    c.restore();
  }

  function lizardGazeText(liz) {
    return liz && liz.cast && liz.cast.dual ? '进重影' : '进屏后阴影';
  }

  function lizardCountdownFill(liz, cell) {
    if (!liz || liz.move !== 'gaze' || liz.duration <= 0) return 0;
    return clamp(4 * liz.remaining / liz.duration - cell, 0, 1);
  }

  function renderLizardBar(c, boss, x, y) {
    var liz = boss.lizard;
    if (!liz || liz.move !== 'gaze' || state.phase !== 'playing') return;
    var cfg = BOSS_BY_ID.shade_lizard;
    var fillCol = liz.cast && liz.cast.dual ? cfg.phase2Color : cfg.stroke;
    for (var i = 0; i < 4; i++) {
      c.fillStyle = '#4A362F';
      c.fillRect(x + 13 * i, y, 10, 8);
      c.fillStyle = fillCol;
      c.fillRect(x + 13 * i, y, Math.round(10 * lizardCountdownFill(liz, i)), 8);
    }
    c.textAlign = 'left';
    c.font = 'bold 14px sans-serif';
    c.strokeStyle = '#302522';
    c.fillStyle = cfg.stroke;
    c.lineWidth = 3;
    var text = lizardGazeText(liz);
    c.strokeText(text, x + 56, y + 4);
    c.fillText(text, x + 56, y + 4);
  }

  var lizardHudRow = null;
  var lizardHudCountdown = [], lizardHudText = null;
  function updateLizardHud(boss) {
    var liz = boss && boss.lizard;
    if (!liz || liz.move !== 'gaze' || state.phase !== 'playing') {
      if (lizardHudRow) lizardHudRow.style.display = 'none';
      return;
    }
    if (!lizardHudRow) {
      if (!elBossBarWrap.parentNode) return;
      lizardHudRow = document.createElement('div');
      lizardHudRow.id = 'boss-lizard-tell';
      lizardHudRow.style.cssText = 'align-items:center;justify-content:center;gap:4px;padding:3px 5px;' +
        'font:bold 12px/1.25 sans-serif;color:#FFF0B7;background:#302522;border-radius:4px;text-align:center';
      for (var i = 0; i < 4; i++) {
        var cell = document.createElement('span');
        cell.style.cssText = 'width:9px;height:7px;flex:none;border:1px solid #C78352';
        lizardHudRow.appendChild(cell);
        lizardHudCountdown.push(cell);
      }
      lizardHudText = document.createElement('span');
      lizardHudRow.appendChild(lizardHudText);
      elBossBarWrap.parentNode.insertBefore(lizardHudRow, elBossBarWrap.nextSibling);
    }
    lizardHudRow.style.display = 'flex';
    var fillCol = liz.cast && liz.cast.dual ? '#F28B52' : '#FFF0B7';
    for (var k = 0; k < lizardHudCountdown.length; k++) {
      var pct = Math.round(100 * lizardCountdownFill(liz, k));
      lizardHudCountdown[k].style.background = 'linear-gradient(to right,' + fillCol + ' ' + pct + '%,#4A362F ' + pct + '%)';
    }
    lizardHudText.textContent = lizardGazeText(liz);
  }

  function antelopeCompassCenter(p) {
    var compR = 22;
    var cx = clamp(p.x, compR + 12, W - compR - 12);
    var cy = p.y + p.radius + compR + 10;
    if (cy + compR + 10 > H) cy = p.y - p.radius - compR - 10;
    cy = clamp(cy, compR + 12, H - compR - 12);
    return { x: Math.round(cx), y: Math.round(cy), r: compR };
  }

  function renderAntelopeFeedback(c) {
    var e = findWindAntelope();
    var ant = e && e.antelope;
    var cast = ant && ant.move === 'stamp' ? ant.cast : null;
    if (!cast || state.phase !== 'playing') return;
    var cfg = BOSS_BY_ID.wind_antelope;
    c.save();

    // Overhead outlined "!" above the antelope
    c.font = "800 21px 'Baloo 2',sans-serif";
    c.textAlign = 'center';
    c.fillStyle = cfg.stroke;
    c.strokeStyle = '#23343A';
    c.lineWidth = 4;
    var headX = clamp(Math.round(e.x), 14, W - 14);
    var headY = Math.max(96, Math.round(e.y - e.radius - 12));
    c.strokeText('!', headX, headY);
    c.fillText('!', headX, headY);

    // Player foot-side mini compass (world-direction flag arrow(s) + player facing needle)
    var p = state.player;
    var f = windAntelopePlayerFace(p);
    var comp = antelopeCompassCenter(p);
    var cx = comp.x, cy = comp.y, compR = comp.r;
    var tolRad = cfg.toleranceDeg * Math.PI / 180;
    var anyAligned = false;

    // Dark dial backing
    c.fillStyle = 'rgba(35, 52, 58, 0.90)';
    c.beginPath();
    c.arc(cx, cy, compR, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#5E948C';
    c.lineWidth = 1.5;
    c.stroke();

    // P2 old-axis short muted grey tick + X mark
    if (cast.phase === 2 && cast.oldAxis) {
      var ox = cast.oldAxis === 'H' ? 1 : 0;
      var oy = cast.oldAxis === 'H' ? 0 : 1;
      c.strokeStyle = '#23343A';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(cx - ox * (compR - 5), cy - oy * (compR - 5));
      c.lineTo(cx + ox * (compR - 5), cy + oy * (compR - 5));
      c.stroke();
      c.strokeStyle = '#8A9BA0';
      c.lineWidth = 2;
      c.stroke();
      // Small X marks on old axis ends
      for (var sgn = -1; sgn <= 1; sgn += 2) {
        var xx = cx + ox * sgn * (compR - 1);
        var xy = cy + oy * sgn * (compR - 1);
        c.strokeStyle = '#23343A';
        c.lineWidth = 4;
        c.beginPath();
        c.moveTo(xx - 3.5, xy - 3.5); c.lineTo(xx + 3.5, xy + 3.5);
        c.moveTo(xx + 3.5, xy - 3.5); c.lineTo(xx - 3.5, xy + 3.5);
        c.stroke();
        c.strokeStyle = '#9BAEB3';
        c.lineWidth = 1.8;
        c.stroke();
      }
    }

    // Target white flag arrow(s) and ±35° openings in world coordinates
    for (var ai = 0; ai < cast.arrows.length; ai++) {
      var arr = cast.arrows[ai];
      var matched = (f.x * arr.x + f.y * arr.y) >= cfg.cosTol - 1e-9;
      if (matched) anyAligned = true;
      var a0 = arr.angle - tolRad;
      var a1 = arr.angle + tolRad;

      // Opening rim backing
      c.beginPath();
      c.arc(cx, cy, compR, a0, a1);
      c.strokeStyle = '#23343A';
      c.lineWidth = 7;
      c.stroke();
      // Opening rim: hollow when unmatched, solid bright band when matched
      c.beginPath();
      c.arc(cx, cy, compR, a0, a1);
      c.strokeStyle = matched ? (cast.phase === 2 ? cfg.phase2Color : cfg.stroke) : cfg.stroke;
      c.lineWidth = matched ? 5 : 2;
      c.stroke();
      if (!matched) {
        c.beginPath();
        c.arc(cx, cy, compR, a0 + 0.08, a1 - 0.08);
        c.strokeStyle = '#23343A';
        c.lineWidth = 2.2;
        c.stroke();
      }

      // Double white boundary ticks at ±35°
      c.strokeStyle = '#23343A';
      c.lineWidth = 4.5;
      c.beginPath();
      c.moveTo(cx + Math.cos(a0) * (compR - 5), cy + Math.sin(a0) * (compR - 5));
      c.lineTo(cx + Math.cos(a0) * (compR + 4), cy + Math.sin(a0) * (compR + 4));
      c.moveTo(cx + Math.cos(a1) * (compR - 5), cy + Math.sin(a1) * (compR - 5));
      c.lineTo(cx + Math.cos(a1) * (compR + 4), cy + Math.sin(a1) * (compR + 4));
      c.stroke();
      c.strokeStyle = cfg.stroke;
      c.lineWidth = 2;
      c.stroke();

      // Outward world-direction white flag arrowhead (hollow until aligned, then solid)
      var tipX = cx + arr.x * (compR + 11);
      var tipY = cy + arr.y * (compR + 11);
      var baseX = cx + arr.x * (compR + 1);
      var baseY = cy + arr.y * (compR + 1);
      var px = -arr.y, py = arr.x;
      c.beginPath();
      c.moveTo(tipX, tipY);
      c.lineTo(baseX + px * 6.5, baseY + py * 6.5);
      c.lineTo(baseX - px * 6.5, baseY - py * 6.5);
      c.closePath();
      c.fillStyle = matched ? cfg.stroke : '#23343A';
      c.fill();
      c.strokeStyle = '#23343A';
      c.lineWidth = 4;
      c.stroke();
      c.strokeStyle = cfg.stroke;
      c.lineWidth = 2;
      c.stroke();
      if (matched) {
        c.fillStyle = cfg.stroke;
        c.fill();
      }
    }

    // Thick player facing needle
    var nLen = compR - 3;
    c.beginPath();
    c.moveTo(cx, cy);
    c.lineTo(cx + f.x * nLen, cy + f.y * nLen);
    c.strokeStyle = '#23343A';
    c.lineWidth = 6.5;
    c.lineCap = 'round';
    c.stroke();
    c.strokeStyle = anyAligned ? '#6DF798' : cfg.phase2Color;
    c.lineWidth = 3.2;
    c.stroke();
    // Center pivot
    c.fillStyle = '#23343A';
    c.beginPath();
    c.arc(cx, cy, 4.5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = cfg.stroke;
    c.beginPath();
    c.arc(cx, cy, 2.5, 0, Math.PI * 2);
    c.fill();

    // Checkmark badge when aligned
    if (anyAligned) {
      var bx = cx + compR - 2, by = cy - compR + 2;
      c.fillStyle = '#23343A';
      c.beginPath();
      c.arc(bx, by, 7.5, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#6DF798';
      c.lineWidth = 2.2;
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(bx - 3.5, by + 0.2);
      c.lineTo(bx - 0.8, by + 3.0);
      c.lineTo(bx + 4.0, by - 2.8);
      c.stroke();
    }
    c.restore();
  }

  function antelopeStampText(ant) {
    var cast = ant && ant.cast;
    if (!cast) return '朝白箭走';
    var glyphs = '';
    for (var i = 0; i < cast.arrows.length; i++) glyphs += cast.arrows[i].label;
    return glyphs + (cast.phase === 2 ? ' 改朝白箭走' : ' 朝白箭走');
  }

  function antelopeCountdownFill(ant, cell) {
    if (!ant || ant.move !== 'stamp' || ant.duration <= 0) return 0;
    return clamp(4 * ant.remaining / ant.duration - cell, 0, 1);
  }

  function renderAntelopeBar(c, boss, x, y) {
    var ant = boss.antelope;
    if (!ant || ant.move !== 'stamp' || state.phase !== 'playing') return;
    var cfg = BOSS_BY_ID.wind_antelope;
    var fillCol = ant.cast && ant.cast.phase === 2 ? cfg.phase2Color : cfg.stroke;
    for (var i = 0; i < 4; i++) {
      c.fillStyle = '#2E474C';
      c.fillRect(x + 13 * i, y, 10, 8);
      c.fillStyle = fillCol;
      c.fillRect(x + 13 * i, y, Math.round(10 * antelopeCountdownFill(ant, i)), 8);
    }
    c.textAlign = 'left';
    c.font = 'bold 14px sans-serif';
    c.strokeStyle = '#23343A';
    c.fillStyle = cfg.stroke;
    c.lineWidth = 3;
    var text = antelopeStampText(ant);
    c.strokeText(text, x + 56, y + 4);
    c.fillText(text, x + 56, y + 4);
  }

  var antelopeHudRow = null;
  var antelopeHudCountdown = [], antelopeHudText = null;
  function updateAntelopeHud(boss) {
    var ant = boss && boss.antelope;
    if (!ant || ant.move !== 'stamp' || state.phase !== 'playing') {
      if (antelopeHudRow) antelopeHudRow.style.display = 'none';
      return;
    }
    if (!antelopeHudRow) {
      if (!elBossBarWrap.parentNode) return;
      antelopeHudRow = document.createElement('div');
      antelopeHudRow.id = 'boss-antelope-tell';
      antelopeHudRow.style.cssText = 'align-items:center;justify-content:center;gap:4px;padding:3px 5px;' +
        'font:bold 12px/1.25 sans-serif;color:#FFF1CD;background:#23343A;border-radius:4px;text-align:center';
      for (var i = 0; i < 4; i++) {
        var cell = document.createElement('span');
        cell.style.cssText = 'width:9px;height:7px;flex:none;border:1px solid #5E948C';
        antelopeHudRow.appendChild(cell);
        antelopeHudCountdown.push(cell);
      }
      antelopeHudText = document.createElement('span');
      antelopeHudRow.appendChild(antelopeHudText);
      elBossBarWrap.parentNode.insertBefore(antelopeHudRow, elBossBarWrap.nextSibling);
    }
    antelopeHudRow.style.display = 'flex';
    var fillCol = ant.cast && ant.cast.phase === 2 ? '#F6CA65' : '#FFF1CD';
    for (var k = 0; k < antelopeHudCountdown.length; k++) {
      var pct = Math.round(100 * antelopeCountdownFill(ant, k));
      antelopeHudCountdown[k].style.background = 'linear-gradient(to right,' + fillCol + ' ' + pct + '%,#2E474C ' + pct + '%)';
    }
    antelopeHudText.textContent = antelopeStampText(ant);
  }

  function owlBeatText(owl) {
    if (owl.move === 'gap') return '换位';
    var text = owlIsSampling(owl) ? '收步' : '落拍前停步';
    if (state.dodge.active || state.dodge.freeBonusTimer > 0) text += ' · 避障会继续走';
    return text;
  }

  function owlCountdownFill(owl, cell) {
    return owl.move === 'listen' ? clamp(4 * owl.remaining / BOSS_BY_ID.step_owl.windup - cell, 0, 1) : 0;
  }

  function renderOwlBar(c, boss, x, y) {
    var owl = boss.owl;
    if (!owl || owl.move === 'idle' || state.phase !== 'playing') return;
    var cfg = BOSS_BY_ID.step_owl;
    if (boss.bossPhase === 2) {
      c.fillStyle = owl.beat === 1 ? cfg.phase2Color : '#655480';
      c.fillRect(x, y, 9, 8);
      c.fillStyle = cfg.phase2Color;
      c.fillRect(x + 13, y, 9, 8);
      x += 29;
    }
    for (var i = 0; i < 4; i++) {
      c.fillStyle = '#382B4B';
      c.fillRect(x + 13 * i, y, 10, 8);
      c.fillStyle = cfg.stroke;
      c.fillRect(x + 13 * i, y, Math.round(10 * owlCountdownFill(owl, i)), 8);
    }
    c.textAlign = 'left';
    c.font = 'bold 14px sans-serif';
    c.strokeStyle = '#100D18';
    c.fillStyle = cfg.phase2Color;
    c.lineWidth = 3;
    var text = owlBeatText(owl);
    c.strokeText(text, x + 56, y + 4);
    c.fillText(text, x + 56, y + 4);
  }

  var owlHudRow = null;
  var owlHudPips = [], owlHudCountdown = [], owlHudText = null;
  function updateOwlHud(boss) {
    var owl = boss && boss.owl;
    if (!owl || owl.move === 'idle' || state.phase !== 'playing') {
      if (owlHudRow) owlHudRow.style.display = 'none';
      return;
    }
    if (!owlHudRow) {
      if (!elBossBarWrap.parentNode) return;
      owlHudRow = document.createElement('div');
      owlHudRow.id = 'boss-owl-tell';
      owlHudRow.style.cssText = 'align-items:center;justify-content:center;gap:4px;padding:3px 5px;' +
        'font:bold 12px/1.25 sans-serif;color:#F2DFEA;background:#262035;border-radius:4px;text-align:center';
      for (var i = 0; i < 6; i++) {
        var cell = document.createElement('span');
        cell.style.cssText = 'width:9px;height:7px;flex:none;border:1px solid #655480';
        owlHudRow.appendChild(cell);
        if (i < 2) owlHudPips.push(cell);
        else owlHudCountdown.push(cell);
      }
      owlHudPips[1].style.marginRight = '4px';
      owlHudText = document.createElement('span');
      owlHudRow.appendChild(owlHudText);
      elBossBarWrap.parentNode.insertBefore(owlHudRow, elBossBarWrap.nextSibling);
    }
    owlHudRow.style.display = 'flex';
    for (var j = 0; j < owlHudPips.length; j++) {
      owlHudPips[j].style.display = boss.bossPhase === 2 ? '' : 'none';
      owlHudPips[j].style.background = j + 1 < owl.beat ? '#382B4B' : '#F2DFEA';
    }
    for (var k = 0; k < owlHudCountdown.length; k++) {
      var pct = Math.round(100 * owlCountdownFill(owl, k));
      owlHudCountdown[k].style.background = 'linear-gradient(to right,#CF9CF5 ' + pct + '%,#382B4B ' + pct + '%)';
    }
    owlHudText.textContent = owlBeatText(owl);
  }

  function renderBossBar(c) {
    var boss = null;
    for (var i = 0; i < enemyPool.count; i++) {
      if (enemyPool.items[i].type === 'boss') {
        boss = enemyPool.items[i];
        break;
      }
    }
    if (!boss) return;

    var bw = 340, bh = 16;
    var bx = (W - bw) * 0.5;
    var by = 114;
    var ratio = Math.max(0, Math.min(1, boss.hp / boss.maxHp));

    c.save();
    c.fillStyle = '#140C09';
    c.strokeStyle = '#090604';
    c.lineWidth = 3;
    roundRect(c, bx, by, bw, bh, 8);
    c.fill();
    c.stroke();

    var bossDef = BOSS_BY_ID[boss.bossId];
    c.fillStyle = boss.bossPhase === 2 ? bossDef.phase2Color : bossDef.color;
    roundRect(c, bx + 2, by + 2, Math.max(0, (bw - 4) * ratio), bh - 4, 6);
    c.fill();

    c.font = "800 12px 'ZCOOL KuaiLe','Baloo 2',sans-serif";
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#FFF6E8';
    var bossBarName = bossDef.name + (boss.bossId !== 'colossus' ? (boss.bossPhase === 2 ? ' · 二阶段' : ' · 一阶段') : '');
    if (boss.snail) bossBarName += furnaceBarLabel(boss);
    c.fillText(bossBarName + ' ' + Math.ceil(boss.hp) + ' / ' + boss.maxHp, W * 0.5, by + bh * 0.5);
    renderOwlBar(c, boss, bx + 8, by + bh + 7);
    renderLizardBar(c, boss, bx + 8, by + bh + 7);
    renderAntelopeBar(c, boss, bx + 8, by + bh + 7);
    c.restore();
  }

  // =========================================================================
  // 15. HUD & UI MANAGEMENT
  // =========================================================================
  function formatClock(sec) {
    var s = Math.max(0, Math.ceil(sec));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function renderHudBuffs(highlightId) {
    elHudBuffs.innerHTML = '';
    // 0) Persistent markers for awakened families (ROUND4 §4.1)
    for (var awhi = 0; awhi < FAMILY_ORDER.length; awhi++) {
      var awFid = FAMILY_ORDER[awhi];
      if (!state.awakenings[awFid]) continue;
      var awFam = FAMILIES[awFid];
      var awDef = AWAKENINGS[awFid];
      if (!awFam || !awDef) continue;
      var awDiv = document.createElement('div');
      awDiv.className = 'hud-buff-item hud-awaken-item';
      awDiv.dataset.awakenFamily = awFid;
      awDiv.style.setProperty('--fam-color', awFam.color);
      awDiv.innerHTML =
        '<span class="buff-glyph">★</span>' +
        '<span class="buff-name">' + awDef.name + '</span>';
      elHudBuffs.appendChild(awDiv);
    }

    // 0b) Persistent markers for triggered dual-family resonances (ROUND5 §1.2)
    for (var rhi = 0; rhi < RESONANCES.length; rhi++) {
      var resDef = RESONANCES[rhi];
      if (!state.resonances[resDef.id]) continue;
      var rFamA = FAMILIES[resDef.pair[0]];
      var rFamB = FAMILIES[resDef.pair[1]];
      if (!rFamA || !rFamB) continue;
      var resDiv = document.createElement('div');
      resDiv.className = 'hud-buff-item hud-resonance-item';
      resDiv.dataset.resonanceId = resDef.id;
      resDiv.title = resDef.name + '（' + rFamA.name + '+' + rFamB.name + '）：' + resDef.shortEffect;
      resDiv.setAttribute('aria-label', resDiv.title);
      resDiv.style.setProperty('--fam-color', rFamA.color);
      resDiv.style.setProperty('--fam-color-b', rFamB.color);
      resDiv.innerHTML =
        '<span class="res-dual-glyph"><span style="color:' + rFamA.color + ';">' + rFamA.glyph + '</span><span style="color:' + rFamB.color + ';">' + rFamB.glyph + '</span></span>' +
        '<span class="buff-name">' + resDef.name + '</span>';
      elHudBuffs.appendChild(resDiv);
    }

    // 0c) Partitioned HUD icon row for acquired rare rule-rewriting buffs (ROUND5 §2.1, same pipeline as resonances)
    var ownedRares = [];
    for (var rbi2 = 0; rbi2 < RARE_BUFFS.length; rbi2++) {
      var rbDef = RARE_BUFFS[rbi2];
      if ((state.buffs[rbDef.id] || 0) > 0) {
        ownedRares.push(rbDef);
      }
    }
    if (ownedRares.length > 0) {
      var rareRow = document.createElement('div');
      rareRow.className = 'hud-rare-row';
      rareRow.dataset.hudSection = 'rare-rules';
      var rareTag = document.createElement('span');
      rareTag.className = 'hud-rare-row-label';
      rareTag.textContent = '稀有规则';
      rareRow.appendChild(rareTag);
      for (var ori = 0; ori < ownedRares.length; ori++) {
        var oRb = ownedRares[ori];
        var isSpentSecond = (oRb.id === 'rb_second' && !!state.rareFx.secondHeartUsed);
        var rbDiv = document.createElement('div');
        rbDiv.className = 'hud-buff-item hud-rare-item' + (isSpentSecond ? ' is-spent' : '');
        rbDiv.dataset.rareBuffId = oRb.id;
        rbDiv.dataset.buffId = oRb.id;
        rbDiv.title = '稀有·规则 · ' + oRb.name + '：' + (oRb.shortRule || oRb.desc) + (isSpentSecond ? '（已消耗）' : '');
        rbDiv.setAttribute('aria-label', rbDiv.title);
        rbDiv.style.setProperty('--fam-color', RARE_COLOR);
        rbDiv.innerHTML =
          '<span class="buff-glyph">' + oRb.glyph + '</span>' +
          '<span class="buff-name">' + oRb.name + (isSpentSecond ? '·已用' : '') + '</span>';
        rareRow.appendChild(rbDiv);
      }
      elHudBuffs.appendChild(rareRow);
    }

    // 1) Owned weapons with affix mini-tag & stack border tiers (ROUND4 §1.4, ROUND52 §3)
    var wKeys = Object.keys(state.weapons);
    var nowBounceMs = performance.now();
    for (var wi = 0; wi < wKeys.length; wi++) {
      var wid = wKeys[wi];
      var wObj = state.weapons[wid];
      if (!wObj || wObj.stacks <= 0) continue;
      var wDef = WEAPON_BY_ID[wid];
      if (!wDef) continue;
      var wFam = WEAPON_FAMILIES[wDef.family] || WEAPON_FAMILIES.gun;
      var afName = (wObj.affix && AFFIX_BY_ID[wObj.affix]) ? AFFIX_BY_ID[wObj.affix].name : '';
      var stackTier = wObj.stacks >= 3 ? 'gold' : (wObj.stacks >= 2 ? 'silver' : 'normal');
      var isEvolved = !!wObj.evolved; // Framework hook for future weapon evolution (unrendered: always false)
      var isBouncing = (state.fx.weaponBounceId === wid && nowBounceMs < state.fx.weaponBounceUntilMs);
      var wDiv = document.createElement('div');
      wDiv.className = 'hud-buff-item hud-weapon-item weapon-tier-' + stackTier +
        (isEvolved ? ' weapon-tier-evolved' : '') +
        (isBouncing ? ' is-weapon-bounce' : '');
      wDiv.dataset.weaponId = wid;
      wDiv.dataset.stackTier = stackTier;
      wDiv.dataset.stacks = String(wObj.stacks);
      wDiv.dataset.evolved = isEvolved ? 'true' : 'false';
      if (isBouncing) wDiv.dataset.weaponBounce = 'true';
      if (wDef.legacyBuffId) wDiv.dataset.buffId = wDef.legacyBuffId;
      else wDiv.dataset.buffId = wid;
      wDiv.style.setProperty('--fam-color', wFam.color);
      wDiv.innerHTML =
        '<span class="buff-glyph">' + wDef.glyph + '</span>' +
        '<span class="buff-name">' + wDef.name + '</span>' +
        (afName ? '<span class="weapon-affix-tag">' + afName + '</span>' : '') +
        '<span class="buff-stack">×' + wObj.stacks + '</span>';
      elHudBuffs.appendChild(wDiv);
    }

    // 2) Regular (non-weapon, non-rare) buffs
    var keys = Object.keys(state.buffs);
    for (var i = 0; i < keys.length; i++) {
      var id = keys[i];
      if (LEGACY_BUFF_TO_WEAPON[id]) continue; // Already displayed in weapons row above with affix
      var stacks = state.buffs[id] || 0;
      if (stacks <= 0) continue;
      var def = BUFF_BY_ID[id];
      if (!def || def.tier === 'rare' || def.family === 'rare') continue; // Rare rules displayed in partitioned row above
      var fam = FAMILIES[def.family];
      if (!fam) continue;
      var div = document.createElement('div');
      var isSurgeActive = (id === 'dash_surge' && state.dash && state.dash.surgeActive);
      div.className = 'hud-buff-item' + (isSurgeActive ? ' is-dash-surge-active' : '');
      div.dataset.buffId = id;
      if (isSurgeActive) div.dataset.surgeActive = 'true';
      div.style.setProperty('--fam-color', fam.color);
      div.innerHTML =
        '<span class="buff-glyph">' + def.glyph + '</span>' +
        '<span class="buff-name">' + def.name + (isSurgeActive ? '↑' : '') + '</span>' +
        '<span class="buff-stack">×' + stacks + '</span>';
      elHudBuffs.appendChild(div);
    }
  }

  function updateHudDom() {
    var p = state.player;
    var rem = Math.max(0, MATCH_DURATION - state.time);
    elHudLevel.textContent = 'Lv. ' + state.level;
    elHudSize.textContent = '巨人 ' + getSizeSteps() + '阶';
    elHudTimer.textContent = formatClock(rem);
    elHudTimer.classList.toggle('boss-time', state.time >= 155);
    elHudKills.textContent = '清除 ' + state.kills;

    var hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
    elHpFill.style.width = hpPct.toFixed(1) + '%';
    var shVal = Math.floor(p.shield || 0);
    elHpLabel.textContent = shVal > 0
      ? ('生命 ' + Math.ceil(p.hp) + ' / ' + Math.round(p.maxHp) + ' (+盾 ' + shVal + ')')
      : ('生命 ' + Math.ceil(p.hp) + ' / ' + Math.round(p.maxHp));

    var xpPct = Math.max(0, Math.min(100, (state.xp / state.xpNext) * 100));
    elXpFill.style.width = xpPct.toFixed(1) + '%';
    elXpLabel.textContent = '晶片 ' + Math.floor(state.xp) + ' / ' + state.xpNext;

    // ROUND 5.6: boss named HP bar — visible only while a boss is alive
    if (elBossBarWrap && elBossFill && elBossLabel) {
      var bossEnt = null;
      for (var bei = 0; bei < enemyPool.count; bei++) {
        if (enemyPool.items[bei].type === 'boss') { bossEnt = enemyPool.items[bei]; break; }
      }
      if (bossEnt) {
        var bPct = Math.max(0, Math.min(100, (bossEnt.hp / Math.max(1, bossEnt.maxHp)) * 100));
        elBossBarWrap.classList.remove('hidden');
        elBossBarWrap.classList.toggle('phase2', bossEnt.bossPhase === 2);
        elBossFill.style.width = bPct.toFixed(1) + '%';
        var boss = describeBoss(bossEnt.bossId, bossEnt.bossForm);
        var bossDef = BOSS_BY_ID[boss.bossId];
        elBossFill.style.background = boss.bossId !== 'colossus' ? (bossEnt.bossPhase === 2 ? bossDef.phase2Color : bossDef.color) : '';
        elBossLabel.textContent = boss.label + ' · ' + (bossEnt.bossPhase === 2 ? '二阶段' : '一阶段') +
          (bossEnt.snail ? furnaceBarLabel(bossEnt) : '');
        state.bossEvent.barVisible = true;
      } else {
        elBossBarWrap.classList.add('hidden');
        state.bossEvent.barVisible = false;
      }
      updateOwlHud(bossEnt);
      updateLizardHud(bossEnt);
      updateAntelopeHud(bossEnt);
    }

    updateDashUi();
    updateQualBannerUi();
    if (state.fx.weaponBounceId && performance.now() >= state.fx.weaponBounceUntilMs) {
      state.fx.weaponBounceId = null;
      var bouncingEls = elHudBuffs ? elHudBuffs.querySelectorAll('.is-weapon-bounce') : [];
      for (var bi4 = 0; bi4 < bouncingEls.length; bi4++) {
        bouncingEls[bi4].classList.remove('is-weapon-bounce');
        delete bouncingEls[bi4].dataset.weaponBounce;
      }
    }
    state.hudDirty = false;
  }

  function updateRunBadge() {
    var r = state.forcedRunIndex !== null ? state.forcedRunIndex : state.runIndex;
    var label = r === 1 ? '新手热身档（前5种怪 + 终局首领）' : (r === 2 ? '标准挑战档（两阶段终局首领）' : '全阵容高压档（祭司/自爆/精英解锁）');
    elRunBadge.textContent = '第 ' + r + ' 局 · ' + label;
  }

  // =========================================================================
  // ROUND 5.7 — daily challenge helpers, Codex B milestones, share card
  // =========================================================================
  var pendingDaily = false; // set by the menu daily button / debug; consumed by startRun
  // ROUND 5.7b: hard-layer menu toggle (default OFF, chosen pre-run on the
  // daily entry; latched into state.daily.hard when a daily run starts)
  var dailyHardSelected = false;

  function updateDailyMenuUi() {
    if (!elDailyInfo) return;
    var info = getDailyInfoFor(dailyTodayStr());
    var d = profile.daily || { bestScore: 0, streak: 0, lastRewardDate: '', hardBestScore: 0 };
    var rewardTxt = d.lastRewardDate === info.dateStr ? '今日奖励已领' : '首局到结算领避障 +10s';
    elDailyInfo.textContent = '今日规则：' + info.ruleName + ' · ' + info.ruleDesc +
      ' ｜ 今日 Boss：' + describeBoss(info.bossId, info.bossFormId).label +
      ' ｜ 今日难度：按你的进度 R' + info.tierRunIndex + ' 档' +
      ' ｜ 最高分 ' + (d.bestScore || 0) +
      ((d.hardBestScore || 0) > 0 ? ' ｜ 加码最高 ' + d.hardBestScore : '') +
      ' ｜ 连打 ' + (d.streak || 0) + ' 天 ｜ ' + rewardTxt;
    if (elDailyTasks) {
      var mTasks = ensureDailyTasks();
      var mDone = 0;
      var mParts = [];
      for (var mti = 0; mti < mTasks.ids.length; mti++) {
        var mDef = DAILY_TASK_BY_ID[mTasks.ids[mti]];
        if (!mDef) continue;
        var mIsDone = !!mTasks.done[mDef.id];
        if (mIsDone) mDone++;
        mParts.push((mIsDone ? '✓' : '·') + mDef.name + ' ' + Math.min(mDef.target, mTasks.best[mDef.id] || 0) + '/' + mDef.target);
      }
      elDailyTasks.textContent = '每日任务 ' + mDone + '/3（任意模式单局最佳）：' + mParts.join(' ｜ ');
      elDailyTasks.dataset.tasksDone = '' + mDone;
    }
    if (elDailyHardBtn) {
      elDailyHardBtn.textContent = dailyHardSelected
        ? '加码挑战：已开（再叠『' + info.hardRuleName + '』· 分数 ×' + DAILY_HARD_SCORE_MUL + '）'
        : '加码挑战：关（开启再叠『' + info.hardRuleName + '』· 分数 ×' + DAILY_HARD_SCORE_MUL + '）';
      elDailyHardBtn.classList.toggle('on', dailyHardSelected);
      elDailyHardBtn.dataset.hard = dailyHardSelected ? 'on' : 'off';
      elDailyHardBtn.dataset.hardRule = info.hardRuleId;
    }
  }

  function getCodexDiscoveredCount() {
    var s = getCodexSummary();
    return s.monstersSeen + s.weaponsGot + s.buffsGot + s.rareBuffsGot +
      s.affixesSeen + s.awakeningsDone + s.resonancesSeen;
  }
  function getCodexGrandTotal() {
    var s = getCodexSummary();
    return s.monstersTotal + s.weaponsTotal + s.buffsTotal + s.rareBuffsTotal +
      s.affixesTotal + s.awakeningsTotal + s.resonancesTotal;
  }
  // Awards any newly reached milestones; returns the newly earned defs.
  function checkCodexMilestones() {
    if (!Array.isArray(profile.codexMilestones)) profile.codexMilestones = [];
    var count = getCodexDiscoveredCount();
    var earned = [];
    for (var i = 0; i < CODEX_MILESTONES.length; i++) {
      var ms = CODEX_MILESTONES[i];
      if (count >= ms.at && profile.codexMilestones.indexOf(ms.id) === -1) {
        profile.codexMilestones.push(ms.id);
        earned.push(ms);
      }
    }
    return earned;
  }
  function getTopCodexMilestone() {
    var top = null;
    for (var i = 0; i < CODEX_MILESTONES.length; i++) {
      if (profile.codexMilestones && profile.codexMilestones.indexOf(CODEX_MILESTONES[i].id) !== -1) {
        top = CODEX_MILESTONES[i];
      }
    }
    return top;
  }
  function renderCodexMilestones() {
    if (!elCodexMilestones) return;
    var count = getCodexDiscoveredCount();
    var total = getCodexGrandTotal();
    var html = '<span class="codex-ms-label">收集里程碑 ' + count + '/' + total + '</span>';
    for (var i = 0; i < CODEX_MILESTONES.length; i++) {
      var ms = CODEX_MILESTONES[i];
      var got = profile.codexMilestones && profile.codexMilestones.indexOf(ms.id) !== -1;
      html += '<span class="codex-ms-chip' + (got ? ' got' : '') + '" style="--ms-color:' + ms.frame + ';">' +
        (got ? '称号『' + ms.title + '』' : ms.at + ' 项解锁') + '</span>';
    }
    elCodexMilestones.innerHTML = html;
  }

  var SHARE_CARD_LINES = [
    '三分钟，撕开兽潮！',
    '一局三分钟，爽感拉满。',
    '今天的兽潮，你顶得住吗？',
    '点触走位，自动开火，构筑成型！'
  ];
  // Draws the vertical share card (720x960) from the last settlement snapshot.
  // Returns a PNG data URL, or '' when no settlement exists yet.
  function buildShareCardDataUrl() {
    var snap = state.lastSettlement;
    if (!snap) return '';
    var cv = document.createElement('canvas');
    cv.width = 720;
    cv.height = 960;
    var ctx = cv.getContext('2d');
    if (!ctx) return '';
    var top = getTopCodexMilestone();
    var frameColor = top ? top.frame : '#3A2C1C';
    var grad = ctx.createLinearGradient(0, 0, 0, 960);
    grad.addColorStop(0, '#171009');
    grad.addColorStop(1, '#241207');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 720, 960);
    ctx.lineWidth = 18;
    ctx.strokeStyle = frameColor;
    ctx.strokeRect(9, 9, 702, 942);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,210,60,0.5)';
    ctx.strokeRect(30, 30, 660, 900);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFD23C';
    ctx.font = '900 84px "ZCOOL KuaiLe", "Baloo 2", sans-serif';
    ctx.fillText('三分钟兽潮', 360, 140);
    ctx.fillStyle = '#F5E9D0';
    ctx.font = '700 34px sans-serif';
    ctx.fillText(snap.mode === 'daily' ? '每日挑战 · ' + snap.dateStr : '普通模式 · ' + snap.dateStr, 360, 200);
    if (snap.mode === 'daily' && snap.ruleName) {
      ctx.fillStyle = '#3CF0B0';
      ctx.font = '700 36px sans-serif';
      ctx.fillText('今日规则：' + snap.ruleName, 360, 258);
    }
    // ROUND 5.7b: hard-layer marker on the share card
    if (snap.mode === 'daily' && snap.hard) {
      ctx.fillStyle = '#FF3D68';
      ctx.font = '900 32px sans-serif';
      ctx.fillText('⚠ 加码挑战 · 再叠『' + (snap.hardRuleName || '') + '』· 分数 ×' + DAILY_HARD_SCORE_MUL, 360, 304);
    }
    var ch = CHARACTERS[snap.character] || CHARACTERS.flame;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 44px sans-serif';
    ctx.fillText('出战核心：' + ch.name, 360, 348);
    if (snap.mode === 'daily') {
      ctx.fillStyle = '#FFD23C';
      ctx.font = '900 120px "Baloo 2", sans-serif';
      ctx.fillText(String(snap.score), 360, 500);
      ctx.fillStyle = '#F5E9D0';
      ctx.font = '700 32px sans-serif';
      ctx.fillText('挑战得分', 360, 552);
    }
    ctx.font = '700 40px sans-serif';
    ctx.fillStyle = '#F5E9D0';
    ctx.fillText('击杀 ' + snap.kills + ' · 存活 ' + formatClock(snap.time) + ' · Lv.' + snap.level, 360, 640);
    ctx.fillText(snap.won ? (snap.bossKilled ? '★ 击溃' + describeBoss(snap.bossId, snap.bossFormId).name + '！' : '★ 防线守稳 · 胜利') : '防线失守，再接再厉', 360, 706);
    if (top) {
      ctx.fillStyle = top.frame;
      ctx.font = '900 44px sans-serif';
      ctx.fillText('称号『' + top.title + '』', 360, 792);
    }
    ctx.fillStyle = '#C9B892';
    ctx.font = '700 34px sans-serif';
    var line = SHARE_CARD_LINES[dateHashIndex(hashDateSeed(snap.dateStr + snap.mode), SHARE_CARD_LINES.length)];
    ctx.fillText(line, 360, 884);
    return cv.toDataURL('image/png');
  }
  var g03ShareCard = { title: '三分钟兽潮', imageUrl: '' };
  function refreshShareCard() {
    var url = buildShareCardDataUrl();
    if (url) {
      g03ShareCard.imageUrl = url;
      g03ShareCard.title = '三分钟兽潮 · ' + (state.lastSettlement ? state.lastSettlement.dateStr : '');
    }
    if (typeof window !== 'undefined') window.__g03ShareCard = g03ShareCard;
    return url;
  }
  // WeChat share pre-wire: when running inside WeChat, register the share
  // handler so the card image is used as the share thumbnail (imageUrl
  // form). On the web build the card is shown as a downloadable image.
  if (typeof wx !== 'undefined' && wx && typeof wx.onShareAppMessage === 'function') {
    try {
      wx.onShareAppMessage(function () {
        return { title: g03ShareCard.title, imageUrl: g03ShareCard.imageUrl };
      });
    } catch (e) {}
  }

  // Cropped portrait loader from assets-ref/heroes-lineup.webp (ART-ORDER §4 & FULLDEMO-ORDER §3)
  var heroLineupImg = new Image();
  var heroLineupLoaded = false;
  var detailOpenCharId = null;

  function drawCroppedHeroToCanvas(targetCanvas, charId) {
    if (!targetCanvas) return;
    var crop = HERO_PORTRAIT_CROPS[charId] || HERO_PORTRAIT_CROPS.flame;
    var ch = CHARACTERS[charId] || CHARACTERS.flame;
    var cw = targetCanvas.width;
    var chH = targetCanvas.height;
    var ctx = targetCanvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0B0806';
    ctx.fillRect(0, 0, cw, chH);

    if (heroLineupLoaded && heroLineupImg.naturalWidth > 0) {
      var pad = Math.max(2, Math.round(cw * 0.04));
      var availW = cw - pad * 2;
      var availH = chH - pad * 2;
      var scale = Math.min(availW / crop.sw, availH / crop.sh);
      var dw = Math.round(crop.sw * scale);
      var dh = Math.round(crop.sh * scale);
      var dx = Math.round((cw - dw) * 0.5);
      var dy = Math.round((chH - dh) * 0.5);
      ctx.drawImage(heroLineupImg, crop.sx, crop.sy, crop.sw, crop.sh, dx, dy, dw, dh);
      // Cleanly mask corner overlaps between neighboring lineup heroes
      if (charId === 'maul') {
        ctx.fillStyle = '#0B0806';
        ctx.fillRect(dx, dy + Math.round(dh * 0.14), Math.round(dw * 0.11), Math.round(dh * 0.24));
      } else if (charId === 'gale') {
        ctx.fillStyle = '#0B0806';
        ctx.fillRect(dx + Math.round(dw * 0.80), dy + Math.round(dh * 0.32), Math.ceil(dw * 0.22), Math.ceil(dh * 0.68));
      }
    } else {
      // Fallback to pre-baked pixel sprite until webp finishes loading
      var sp = PixelSprites.get('hero_' + charId);
      if (sp) {
        var sc = Math.min((cw - 8) / sp.w, (chH - 8) / sp.h);
        var sw2 = Math.round(sp.w * sc);
        var sh2 = Math.round(sp.h * sc);
        ctx.drawImage(sp.canvas, Math.round((cw - sw2) * 0.5), Math.round((chH - sh2) * 0.5), sw2, sh2);
      } else {
        ctx.fillStyle = ch.color;
        ctx.fillRect(6, 6, cw - 12, chH - 12);
      }
    }
  }

  function renderAllCharThumbs() {
    var thumbs = document.querySelectorAll('.char-thumb-canvas');
    for (var i = 0; i < thumbs.length; i++) {
      var cid = thumbs[i].dataset.thumbChar;
      if (cid) drawCroppedHeroToCanvas(thumbs[i], cid);
    }
    if (detailOpenCharId && elCharDetailPortrait) {
      drawCroppedHeroToCanvas(elCharDetailPortrait, detailOpenCharId);
    }
  }

  heroLineupImg.onload = function () {
    heroLineupLoaded = true;
    renderAllCharThumbs();
  };
  heroLineupImg.src = './assets-ref/heroes-lineup.webp';

  function getCharMasteryLevel(charId) {
    var raw = (profile.mastery && profile.mastery[charId]) || 0;
    return Math.min(10, Math.max(0, Math.floor(raw)));
  }

  function updateMasteryCardsUi() {
    var pills = document.querySelectorAll('.char-mastery-pill');
    for (var i = 0; i < pills.length; i++) {
      var cid = pills[i].dataset.masteryChar;
      if (!cid) continue;
      var lv = getCharMasteryLevel(cid);
      pills[i].textContent = lv > 0 ? ('熟练 ' + lv + '/10 (+' + lv + '%)') : '熟练 0/10';
    }
  }

  function openCharDetailCard(charId) {
    var ch = CHARACTERS[charId];
    if (!ch) return false;
    selectCharacterInternal(charId);
    detailOpenCharId = charId;
    var lv = getCharMasteryLevel(charId);
    var totalRuns = (profile.mastery && profile.mastery[charId]) || 0;
    if (elCharDetailPanel) elCharDetailPanel.style.setProperty('--detail-color', ch.color);
    if (elDetailCharName) elDetailCharName.textContent = ch.name;
    if (elDetailCharTag) elDetailCharTag.textContent = ch.tag;
    if (elDetailCharRole) elDetailCharRole.textContent = ch.roleLine;
    if (elDetailCharPos) elDetailCharPos.textContent = ch.posTrait;
    if (elDetailCharNeg) elDetailCharNeg.textContent = ch.negTrait;
    if (elDetailCharWeapon) elDetailCharWeapon.textContent = ch.initWeaponDesc;
    if (elDetailCharMastery) {
      elDetailCharMastery.textContent =
        '已完成 ' + totalRuns + ' 局（生效 ' + lv + '/10 级）· 永久加成 +' + lv + '% 伤害 / +' + lv + '% 生命上限';
    }
    drawCroppedHeroToCanvas(elCharDetailPortrait, charId);
    if (elCharDetailOverlay) elCharDetailOverlay.classList.remove('hidden');
    return true;
  }

  function closeCharDetailCard() {
    detailOpenCharId = null;
    if (elCharDetailOverlay) elCharDetailOverlay.classList.add('hidden');
  }

  // =========================================================================
  // 15B. CODEX PANEL UI (ROUND4-ORDER §4.2: Monsters / Weapons / Buffs+Awakenings / Affixes)
  // =========================================================================
  var codexActiveTab = 'monsters';
  var CODEX_TABS = ['monsters', 'weapons', 'buffs', 'affixes'];
  var AFFIX_APPLIES_LABELS = {
    all: '全部武器',
    projectile: '弹道武器',
    ranged: '枪械/建筑/召唤'
  };

  function updateCodexEntryBadge() {
    if (!elCodexRedDot) return;
    var hasNew = !!(profile && profile.codex && profile.codex.hasNew);
    elCodexRedDot.classList.toggle('hidden', !hasNew);
  }

  function drawSpriteToCodexCanvas(canvasEl, spriteKey) {
    if (!canvasEl) return;
    var ctx = canvasEl.getContext('2d');
    if (!ctx) return;
    var cw = canvasEl.width;
    var ch = canvasEl.height;
    ctx.clearRect(0, 0, cw, ch);
    ctx.imageSmoothingEnabled = false;
    var sp = spriteKey ? PixelSprites.get(spriteKey) : null;
    if (!sp) return;
    var pad = 2;
    var sc = Math.min((cw - pad * 2) / sp.w, (ch - pad * 2) / sp.h);
    var dw = Math.max(1, Math.round(sp.w * sc));
    var dh = Math.max(1, Math.round(sp.h * sc));
    ctx.drawImage(sp.canvas, Math.round((cw - dw) * 0.5), Math.round((ch - dh) * 0.5), dw, dh);
  }

  function renderCodexPanel(tabId) {
    if (tabId && CODEX_TABS.indexOf(tabId) >= 0) {
      codexActiveTab = tabId;
    }
    var summary = getCodexSummary();
    renderCodexMilestones(); // ROUND 5.7 Codex B

    if (elCodexProgressLine) {
      elCodexProgressLine.textContent =
        '怪 ' + summary.monstersSeen + '/' + summary.monstersTotal +
        ' · 武器 ' + summary.weaponsGot + '/' + summary.weaponsTotal +
        ' · Buff ' + summary.buffsGot + '/' + summary.buffsTotal +
        ' · 词缀 ' + summary.affixesSeen + '/' + summary.affixesTotal +
        ' · 觉醒 ' + summary.awakeningsDone + '/' + summary.awakeningsTotal +
        ' · 共鸣 ' + summary.resonancesSeen + '/' + summary.resonancesTotal +
        ' · 稀有 ' + summary.rareBuffsGot + '/' + summary.rareBuffsTotal +
        ' · 草案池第 ' + getUnlockedSegment() + '/3 段';
    }

    if (elCodexTabs) {
      var tabBtns = elCodexTabs.querySelectorAll('.codex-tab');
      for (var ti = 0; ti < tabBtns.length; ti++) {
        var isAct = tabBtns[ti].dataset.codexTab === codexActiveTab;
        tabBtns[ti].classList.toggle('active', isAct);
        tabBtns[ti].setAttribute('aria-selected', isAct ? 'true' : 'false');
      }
    }

    if (!elCodexBody) return;
    var html = '';

    if (codexActiveTab === 'monsters') {
      html +=
        '<div class="codex-section-bar">' +
          '<span class="codex-section-title">怪物档案 · ' + summary.monstersSeen + '/' + summary.monstersTotal + '</span>' +
          '<span>一章 ' + (summary.chapters[1] ? ('已全见 <span class="codex-title-chip">称号『' + CODEX_CHAPTER_TITLES[1] + '』</span>') : '探索中') + ' · 二章 ' + (summary.chapters[2] ? ('已全见 <span class="codex-title-chip">称号『' + CODEX_CHAPTER_TITLES[2] + '』</span>') : '探索中') + '</span>' +
        '</div>';
      html += '<div class="codex-grid two-col">';
      for (var mi = 0; mi < MONSTER_IDS.length; mi++) {
        var mid = MONSTER_IDS[mi];
        var mDef = getMonsterCodexDef(mid);
        var mEntry = summary.monsters[mid] || { seen: false, kills: 0 };
        var mSprite = mDef.codexSpriteKey || (mEntry.seen && mDef.spriteKeyP2 ? mDef.spriteKeyP2 : (mDef.spriteKey || 'enemy_' + mid));
        var isCh1 = CHAPTER_1_MONSTERS.indexOf(mid) >= 0;
        var mTag = !mEntry.seen ? '未遭遇' : (mid === 'boss' || mDef.codexId ? '首领' : (mid === 'elite' ? '精英' : (isCh1 ? '第1章' : '第2章')));
        var mName = mEntry.seen ? mDef.name : '???';
        var mDesc = '剪影 · 局内遭遇后点亮';
        if (mEntry.seen) {
          mDesc = mDef.codexDesc ? mDef.codexDesc + ' · ' + mDef.counterTip : '登场 t=' + mDef.debut + 's · 血量 ' + mDef.hp;
        }
        // ROUND 5.9: kill-count ladder frames — bronze 10 / silver 100 / gold 500
        var mFrame = mEntry.kills >= 500 ? 'gold' : (mEntry.kills >= 100 ? 'silver' : (mEntry.kills >= 10 ? 'bronze' : ''));
        var mStat = '击杀 ' + mEntry.kills +
          (mFrame === 'gold' ? ' · 金框达成' :
            mFrame === 'silver' ? ' · 银框（还差 ' + (500 - mEntry.kills) + ' 到金框）' :
            mFrame === 'bronze' ? ' · 铜框（还差 ' + (100 - mEntry.kills) + ' 到银框）' :
            ' · 还差 ' + (10 - mEntry.kills) + ' 到铜框');
        html +=
          '<div class="codex-card' + (mEntry.seen ? '' : ' is-silhouette') + (mFrame ? ' kill-frame-' + mFrame : '') + '" data-codex-monster="' + mid + '" data-seen="' + (mEntry.seen ? 'true' : 'false') + '" data-kill-frame="' + mFrame + '" style="--fam-color:' + mDef.color + ';">' +
            '<div class="codex-icon-box"><canvas class="codex-sprite-canvas" width="36" height="36" data-codex-sprite="' + mSprite + '"></canvas></div>' +
            '<div class="codex-card-info">' +
              '<div class="codex-card-head">' +
                '<span class="codex-card-name">' + mName + '</span>' +
                '<span class="codex-tag">' + mTag + '</span>' +
              '</div>' +
              '<div class="codex-card-desc">' + mDesc + '</div>' +
              '<div class="codex-card-stat">' + mStat + '</div>' +
            '</div>' +
          '</div>';
      }
      html += '</div>';
    } else if (codexActiveTab === 'weapons') {
      html +=
        '<div class="codex-section-bar">' +
          '<span class="codex-section-title">武器全表 · ' + summary.weaponsGot + '/' + summary.weaponsTotal + '</span>' +
          '<span>含 4 件经典武器化</span>' +
        '</div>';
      html += '<div class="codex-grid">';
      for (var wi = 0; wi < WEAPONS.length; wi++) {
        var wDef = WEAPONS[wi];
        var wFam = WEAPON_FAMILIES[wDef.family] || WEAPON_FAMILIES.gun;
        var wEntry = summary.weapons[wDef.id] || { got: false, picks: 0 };
        var spKey = WEAPON_SPRITE_KEY[wDef.id] || '';
        var iconInner = spKey
          ? ('<canvas class="codex-sprite-canvas" width="36" height="36" data-codex-sprite="' + spKey + '"></canvas>')
          : (wEntry.got ? wDef.glyph : '?');
        var wName = wEntry.got ? wDef.name : '???';
        var wTags = '<span class="codex-tag">' + wFam.name + '</span>' +
          (wEntry.got ? ('<span class="codex-tag">' + wDef.signee + '</span>') : '');
        var wSeg = poolSegmentOf('weapon', wDef.id);
        var wSegLocked = !wEntry.got && wSeg > getUnlockedSegment();
        var wDesc = wEntry.got ? getWeaponCodexIntro(wDef) :
          (wSegLocked ? ('剪影 · 草案池第 ' + wSeg + ' 段（' + segmentGateText(wSeg) + '）') : '未获得 · 草案中获得后点亮');
        var wStat = wEntry.got ? ('已获次数：' + wEntry.picks) : '已获次数：0';
        html +=
          '<div class="codex-card' + (wEntry.got ? '' : ' is-silhouette') + '" data-codex-weapon="' + wDef.id + '" data-got="' + (wEntry.got ? 'true' : 'false') + '" data-seg="' + wSeg + '" style="--fam-color:' + wFam.color + ';">' +
            '<div class="codex-icon-box">' + iconInner + '</div>' +
            '<div class="codex-card-info">' +
              '<div class="codex-card-head">' +
                '<span class="codex-card-name">' + wName + '</span>' +
                '<span style="display:inline-flex;gap:4px;align-items:center;">' + wTags + '</span>' +
              '</div>' +
              '<div class="codex-card-desc">' + wDesc + '</div>' +
              '<div class="codex-card-stat">' + wStat + '</div>' +
            '</div>' +
          '</div>';
      }
      html += '</div>';
    } else if (codexActiveTab === 'buffs') {
      var persistedAw = (profile && profile.codex && profile.codex.awakenings) ? profile.codex.awakenings : {};
      var persistedAwDone = 0;
      for (var pawi = 0; pawi < FAMILY_ORDER.length; pawi++) {
        if (persistedAw[FAMILY_ORDER[pawi]]) persistedAwDone++;
      }
      html +=
        '<div class="codex-section-bar">' +
          '<span class="codex-section-title">Buff ' + summary.buffsGot + '/' + summary.buffsTotal + ' · 觉醒 ' + persistedAwDone + '/' + FAMILY_ORDER.length + '</span>' +
          '<span>同家族单局总层数 3/3 触发觉醒</span>' +
        '</div>';
      for (var fi = 0; fi < FAMILY_ORDER.length; fi++) {
        var fid = FAMILY_ORDER[fi];
        var fam = FAMILIES[fid];
        var aw = AWAKENINGS[fid];
        var awDone = !!persistedAw[fid];
        html +=
          '<div class="codex-family-group" data-codex-family="' + fid + '" style="--fam-color:' + fam.color + ';">' +
            '<div class="codex-card-head">' +
              '<span class="codex-card-name" style="color:' + fam.color + ';">' + fam.glyph + ' ' + fam.name + '家族</span>' +
              '<span class="codex-tag">' + (awDone ? '历史已达成' : '未达成') + '</span>' +
            '</div>' +
            '<div class="codex-awakening-row' + (awDone ? '' : ' is-unachieved') + '" data-codex-awakening="' + fid + '" data-achieved="' + (awDone ? 'true' : 'false') + '">' +
              '<div class="codex-awakening-head">' +
                '<span class="codex-awakening-title">★ 觉醒 · ' + aw.name + '</span>' +
                '<span class="codex-awakening-status">' + (awDone ? '历史已达成' : '未达成') + '</span>' +
              '</div>' +
              '<div class="codex-awakening-effect">' + aw.effect + '</div>' +
              '<div class="codex-awakening-rule">触发规则：单局内' + fam.name + '家族 Buff 总层数达到 ' + AWAKENING_STACK_THRESHOLD + ' 层（x/3）即永久觉醒（每局每家族 1 次）</div>' +
            '</div>' +
            '<div class="codex-grid two-col">';
        for (var bi = 0; bi < BUFFS.length; bi++) {
          var bDef = BUFFS[bi];
          if (bDef.family !== fid) continue;
          var bEntry = summary.buffs[bDef.id] || { got: false, picks: 0 };
          var bName = bEntry.got ? bDef.name : '???';
          var bSeg = poolSegmentOf('buff', bDef.id);
          var bSegLocked = !bEntry.got && bSeg > getUnlockedSegment();
          var bDesc = bEntry.got ? bDef.desc :
            (bSegLocked ? ('剪影 · 草案池第 ' + bSeg + ' 段（' + segmentGateText(bSeg) + '）') : '剪影 · 草案中选取后点亮');
          var bStat = '已选 ' + bEntry.picks + ' 次';
          html +=
            '<div class="codex-card' + (bEntry.got ? '' : ' is-silhouette') + '" data-codex-buff="' + bDef.id + '" data-got="' + (bEntry.got ? 'true' : 'false') + '" data-seg="' + bSeg + '" style="--fam-color:' + fam.color + ';">' +
              '<div class="codex-icon-box">' + (bEntry.got ? bDef.glyph : '?') + '</div>' +
              '<div class="codex-card-info">' +
                '<div class="codex-card-head">' +
                  '<span class="codex-card-name">' + bName + '</span>' +
                '</div>' +
                '<div class="codex-card-desc">' + bDesc + '</div>' +
                '<div class="codex-card-stat">' + bStat + '</div>' +
              '</div>' +
            '</div>';
        }
        html += '</div></div>';
      }

      // Independent Dual-Family Resonances section inside Buff tab (ROUND5 §1.2; preserves 4-tab layout & W8)
      var persistedRes = (profile && profile.codex && profile.codex.resonances) ? profile.codex.resonances : {};
      var persistedResDone = 0;
      for (var pri = 0; pri < RESONANCES.length; pri++) {
        if (persistedRes[RESONANCES[pri].id] || (summary.resonances && summary.resonances[RESONANCES[pri].id])) {
          persistedResDone++;
        }
      }
      html +=
        '<div class="codex-resonance-section" data-codex-section="resonances">' +
          '<div class="codex-section-bar">' +
            '<span class="codex-section-title">双家族共鸣 · ' + persistedResDone + '/' + RESONANCES.length + '</span>' +
            '<span>双家族总层数各 ≥2 永久触发</span>' +
          '</div>' +
          '<div class="codex-grid">';
      for (var rci = 0; rci < RESONANCES.length; rci++) {
        var rDef = RESONANCES[rci];
        var rSeen = !!(persistedRes[rDef.id] || (summary.resonances && summary.resonances[rDef.id]));
        var rFamA = FAMILIES[rDef.pair[0]];
        var rFamB = FAMILIES[rDef.pair[1]];
        var rCond = rFamA.name + ' ≥2 + ' + rFamB.name + ' ≥2';
        var rName = rSeen ? rDef.name : '???';
        var rDesc = rSeen ? rDef.effect : '剪影 · 单局同时达成双家族条件后点亮';
        var rIcon = rSeen
          ? ('<span style="color:' + rFamA.color + ';">' + rFamA.glyph + '</span><span style="color:' + rFamB.color + ';">' + rFamB.glyph + '</span>')
          : '?';
        html +=
          '<div class="codex-card codex-resonance-card' + (rSeen ? '' : ' is-silhouette') + '" data-codex-resonance="' + rDef.id + '" data-seen="' + (rSeen ? 'true' : 'false') + '" style="--fam-color:' + rFamA.color + ';--fam-color-b:' + rFamB.color + ';">' +
            '<div class="codex-icon-box">' + rIcon + '</div>' +
            '<div class="codex-card-info">' +
              '<div class="codex-card-head">' +
                '<span class="codex-card-name">' + rName + '</span>' +
                '<span class="codex-res-tags">' +
                  '<span class="codex-tag" style="color:' + rFamA.color + ';border-color:' + rFamA.color + ';">' + rFamA.name + '</span>' +
                  '<span class="codex-tag" style="color:' + rFamB.color + ';border-color:' + rFamB.color + ';">' + rFamB.name + '</span>' +
                '</span>' +
              '</div>' +
              '<div class="codex-card-desc">' + rDesc + '</div>' +
              '<div class="codex-card-stat">条件：' + rCond + (rSeen ? ' · 已达成' : ' · 未达成') + '</div>' +
            '</div>' +
          '</div>';
      }
      html += '</div></div>';

      // Independent Rare Rule-Rewriting Buffs section inside Buff tab (ROUND5 §2.1, alongside Resonances)
      html +=
        '<div class="codex-rare-section" data-codex-section="rare-rules">' +
          '<div class="codex-section-bar">' +
            '<span class="codex-section-title">稀有规则 · ' + summary.rareBuffsGot + '/' + summary.rareBuffsTotal + '</span>' +
            '<span>第 3 次草案起入池 · 不可叠 · 不计家族层数</span>' +
          '</div>' +
          '<div class="codex-grid">';
      for (var rci2 = 0; rci2 < RARE_BUFFS.length; rci2++) {
        var rbDef2 = RARE_BUFFS[rci2];
        var rbEntry = (summary.rareBuffs && summary.rareBuffs[rbDef2.id]) || (summary.buffs && summary.buffs[rbDef2.id]) || { got: false, picks: 0 };
        var rbGot = !!rbEntry.got;
        var rbName = rbGot ? rbDef2.name : '???';
        var rbSeg = poolSegmentOf('buff', rbDef2.id);
        var rbSegLocked = !rbGot && rbSeg > getUnlockedSegment();
        var rbDesc = rbGot ? rbDef2.desc :
          (rbSegLocked ? ('剪影 · 草案池第 ' + rbSeg + ' 段（' + segmentGateText(rbSeg) + '）') : '剪影 · 第 3 次草案起局内获得后点亮');
        var rbMiss = (profile.pity && profile.pity.rareMiss && profile.pity.rareMiss[rbDef2.id]) || 0;
        var rbStat = rbGot ? ('已获得 · 累计选取 ' + rbEntry.picks + ' 次') :
          (rbSegLocked ? '未获得 · 稀有规则（不可叠）' :
            ('未获得 · 保底：已连续 ' + rbMiss + ' 局未遇，出现权重递增中'));
        html +=
          '<div class="codex-card codex-rare-card' + (rbGot ? '' : ' is-silhouette') + '" data-codex-rare-buff="' + rbDef2.id + '" data-got="' + (rbGot ? 'true' : 'false') + '" data-seg="' + rbSeg + '" data-pity-miss="' + rbMiss + '" style="--fam-color:' + RARE_COLOR + ';">' +
            '<div class="codex-icon-box">' + (rbGot ? rbDef2.glyph : '?') + '</div>' +
            '<div class="codex-card-info">' +
              '<div class="codex-card-head">' +
                '<span class="codex-card-name">' + rbName + '</span>' +
                '<span class="codex-tag codex-rare-tag">' + (rbGot ? '稀有·规则' : '未获得') + '</span>' +
              '</div>' +
              '<div class="codex-card-desc">' + rbDesc + '</div>' +
              '<div class="codex-card-stat">' + rbStat + '</div>' +
            '</div>' +
          '</div>';
      }
      html += '</div></div>';
    } else if (codexActiveTab === 'affixes') {
      html +=
        '<div class="codex-section-bar">' +
          '<span class="codex-section-title">词缀图鉴 · ' + summary.affixesSeen + '/' + summary.affixesTotal + '</span>' +
          '<span>协同 8 条 · 规则 8 条（增伤封顶 +60%）</span>' +
        '</div>';
      html += '<div class="codex-grid two-col">';
      for (var afi = 0; afi < AFFIXES.length; afi++) {
        var afDef = AFFIXES[afi];
        var afEntry = summary.affixes[afDef.id] || { seen: false };
        var afColor = afDef.kind === 'synergy' ? '#FF9E2C' : '#3CC8FF';
        var afKindLabel = afDef.kind === 'synergy' ? '协同' : '规则';
        var afName = afEntry.seen ? afDef.name : '???';
        var afTag = afEntry.seen ? afKindLabel : '未见';
        var afSeg = poolSegmentOf('affix', afDef.id);
        var afSegLocked = !afEntry.seen && afSeg > getUnlockedSegment();
        var afDesc = afEntry.seen ? afDef.shortDesc :
          (afSegLocked ? ('剪影 · 草案池第 ' + afSeg + ' 段（' + segmentGateText(afSeg) + '）') : '剪影 · 获得带该词缀武器后点亮');
        var afStat = afEntry.seen ? ('适用：' + (AFFIX_APPLIES_LABELS[afDef.appliesTo] || '全部武器')) : '适用：???';
        html +=
          '<div class="codex-card' + (afEntry.seen ? '' : ' is-silhouette') + '" data-codex-affix="' + afDef.id + '" data-seen="' + (afEntry.seen ? 'true' : 'false') + '" data-seg="' + afSeg + '" style="--fam-color:' + afColor + ';">' +
            '<div class="codex-icon-box">' + (afEntry.seen ? (afDef.kind === 'synergy' ? '✦' : '⚙') : '?') + '</div>' +
            '<div class="codex-card-info">' +
              '<div class="codex-card-head">' +
                '<span class="codex-card-name">' + afName + '</span>' +
                '<span class="codex-tag">' + afTag + '</span>' +
              '</div>' +
              '<div class="codex-card-desc">' + afDesc + '</div>' +
              '<div class="codex-card-stat">' + afStat + '</div>' +
            '</div>' +
          '</div>';
      }
      html += '</div>';
    }

    elCodexBody.innerHTML = html;
    var spCanvases = elCodexBody.querySelectorAll('canvas[data-codex-sprite]');
    for (var sci = 0; sci < spCanvases.length; sci++) {
      drawSpriteToCodexCanvas(spCanvases[sci], spCanvases[sci].dataset.codexSprite);
    }
    elCodexBody.scrollTop = 0;
  }

  function openCodexPanel(tabId) {
    if (!elCodexOverlay) return false;
    if (profile && profile.codex && profile.codex.hasNew) {
      profile.codex.hasNew = false;
      saveProfile(profile);
      updateCodexEntryBadge();
    }
    renderCodexPanel(tabId || codexActiveTab || 'monsters');
    elCodexOverlay.classList.remove('hidden');
    syncActionClusterVisibility();
    return true;
  }

  function closeCodexPanel() {
    if (!elCodexOverlay) return false;
    elCodexOverlay.classList.add('hidden');
    syncActionClusterVisibility();
    return true;
  }

  // Deep-link from Settlement Discoveries directly to the matching Codex entry (ROUND52 §4)
  function openCodexAtEntry(kind, id) {
    if (state.phase === 'playing' || state.phase === 'draft') return false;
    if (!kind || !id) return false;
    var tabId = kind === 'weapon' ? 'weapons' : (kind === 'awakening' ? 'buffs' : 'monsters');
    openCodexPanel(tabId);
    if (!elCodexBody) return false;
    var prevFocused = elCodexBody.querySelectorAll('.is-codex-focused');
    for (var fi = 0; fi < prevFocused.length; fi++) {
      prevFocused[fi].classList.remove('is-codex-focused');
      delete prevFocused[fi].dataset.codexFocused;
    }
    var selector = kind === 'weapon'
      ? ('[data-codex-weapon="' + id + '"]')
      : (kind === 'awakening' ? ('[data-codex-awakening="' + id + '"]') : ('[data-codex-monster="' + id + '"]'));
    var targetEl = elCodexBody.querySelector(selector);
    if (targetEl) {
      targetEl.classList.add('is-codex-focused');
      targetEl.dataset.codexFocused = 'true';
      try {
        targetEl.scrollIntoView({ block: 'center', behavior: 'instant' });
      } catch (e) {
        elCodexBody.scrollTop = Math.max(0, targetEl.offsetTop - 60);
      }
      codexLastFocus = { kind: kind, id: id, tab: tabId, found: true };
      return true;
    }
    codexLastFocus = { kind: kind, id: id, tab: tabId, found: false };
    return false;
  }

  // Settlement Discoveries Section (ROUND52 §4: lifetime-first weapons & awakenings; omitted completely when empty)
  function renderSettlementDiscoveries() {
    if (!elEndDiscoveriesSlot) return;
    clearTeachToasts(); // ROUND 5.6c review fix: no toast pops over settlement
    var list = state.runDiscoveries || [];
    if (list.length === 0) {
      elEndDiscoveriesSlot.innerHTML = '';
      elEndDiscoveriesSlot.classList.add('hidden');
      return;
    }
    var itemsHtml = '';
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (item.kind === 'weapon') {
        var wDef = WEAPON_BY_ID[item.id];
        if (!wDef) continue;
        var wFam = WEAPON_FAMILIES[wDef.family] || WEAPON_FAMILIES.gun;
        var spKey = WEAPON_SPRITE_KEY[wDef.id] || '';
        var iconHtml = spKey
          ? ('<canvas width="26" height="26" data-discovery-sprite="' + spKey + '"></canvas>')
          : (wDef.glyph || '✦');
        itemsHtml +=
          '<button type="button" class="discovery-item" data-discovery-kind="weapon" data-discovery-id="' + wDef.id + '" style="--disc-color:' + wFam.color + ';">' +
            '<span class="discovery-icon">' + iconHtml + '</span>' +
            '<span class="discovery-info">' +
              '<span class="discovery-head">' +
                '<span class="discovery-tag">新武器</span>' +
                '<span class="discovery-name">' + wDef.name + '</span>' +
              '</span>' +
              '<span class="discovery-desc">' + getWeaponCodexIntro(wDef) + '</span>' +
            '</span>' +
            '<span class="discovery-arrow" aria-hidden="true">›</span>' +
          '</button>';
      } else if (item.kind === 'awakening') {
        var fam = FAMILIES[item.id];
        var aw = AWAKENINGS[item.id];
        if (!fam || !aw) continue;
        itemsHtml +=
          '<button type="button" class="discovery-item" data-discovery-kind="awakening" data-discovery-id="' + item.id + '" style="--disc-color:' + fam.color + ';">' +
            '<span class="discovery-icon">★</span>' +
            '<span class="discovery-info">' +
              '<span class="discovery-head">' +
                '<span class="discovery-tag">首次觉醒</span>' +
                '<span class="discovery-name">' + fam.name + '【' + aw.name + '】</span>' +
              '</span>' +
              '<span class="discovery-desc">' + aw.shortEffect + '</span>' +
            '</span>' +
            '<span class="discovery-arrow" aria-hidden="true">›</span>' +
          '</button>';
      }
    }
    if (!itemsHtml) {
      elEndDiscoveriesSlot.innerHTML = '';
      elEndDiscoveriesSlot.classList.add('hidden');
      return;
    }
    // ROUND 5.6c （图鉴 A): codex progress line under the discoveries, plus
    // the T-12 one-time explanation (first 3 settlements with discoveries).
    var cdSummary = getCodexSummary();
    var cdSeenTotal = cdSummary.monstersSeen + cdSummary.weaponsGot + cdSummary.buffsGot +
      cdSummary.rareBuffsGot + cdSummary.affixesSeen + cdSummary.awakeningsDone + cdSummary.resonancesSeen;
    var cdGrandTotal = cdSummary.monstersTotal + cdSummary.weaponsTotal + cdSummary.buffsTotal +
      cdSummary.rareBuffsTotal + cdSummary.affixesTotal + cdSummary.awakeningsTotal + cdSummary.resonancesTotal;
    var cdChapterText;
    if (!cdSummary.chapters[1] || !cdSummary.chapters[2]) {
      var cdChNum = !cdSummary.chapters[1] ? 1 : 2;
      var cdChList = cdChNum === 1 ? CHAPTER_1_MONSTERS : CHAPTER_2_MONSTERS;
      var cdRemain = 0;
      for (var cdi = 0; cdi < cdChList.length; cdi++) {
        if (!cdSummary.monsters[cdChList[cdi]] || !cdSummary.monsters[cdChList[cdi]].seen) cdRemain++;
      }
      cdChapterText = '第' + cdChNum + '章还差 ' + cdRemain;
    } else {
      cdChapterText = '两章已集齐';
    }
    var cdTitlesHtml = '';
    if (cdSummary.chapters[1]) cdTitlesHtml += ' <span class="codex-title-chip">称号『' + CODEX_CHAPTER_TITLES[1] + '』</span>';
    if (cdSummary.chapters[2]) cdTitlesHtml += ' <span class="codex-title-chip">称号『' + CODEX_CHAPTER_TITLES[2] + '』</span>';
    var cdTeachHtml = '';
    if (state.forcedRunIndex === null && profile.teach && (profile.teach.codex || 0) < 3 && !state.teachFx.settlementTeachCounted) {
      state.teachFx.settlementTeachCounted = true;
      profile.teach.codex = (profile.teach.codex || 0) + 1;
      saveProfile(profile);
      cdTeachHtml = '<div class="discoveries-teach" data-teach-line="codex">图鉴：你的收藏档案，集齐一章得称号</div>';
    }
    // ROUND 5.9: segment-opening + daily-task lines live in the discoveries
    // section (mode-agnostic), NOT in the daily-challenge slot — the daily
    // slot stays daily-only (W19e invariant).
    var cdPacingHtml = '';
    if (state.segOpened >= 2) {
      cdPacingHtml += '<div class="codex-seg-open" data-seg-opened="' + state.segOpened + '">草案池第 ' + state.segOpened +
        ' 段开放！新武器 / Buff 已加入草案池，去图鉴看看新面孔</div>';
    }
    if (state.forcedRunIndex === null && profile.dailyTasks && profile.dailyTasks.date === dailyTodayStr()) {
      var dtNow2 = profile.dailyTasks;
      var dtDoneCount2 = 0;
      var dtLines2 = [];
      for (var dti3 = 0; dti3 < dtNow2.ids.length; dti3++) {
        var dtDef2 = DAILY_TASK_BY_ID[dtNow2.ids[dti3]];
        if (!dtDef2) continue;
        var dtIsDone2 = !!dtNow2.done[dtDef2.id];
        if (dtIsDone2) dtDoneCount2++;
        var dtJust2 = state.tasksNewDone && state.tasksNewDone.indexOf(dtDef2.id) >= 0;
        dtLines2.push((dtIsDone2 ? '✓ ' : '') + dtDef2.name + '（' + Math.min(dtDef2.target, dtNow2.best[dtDef2.id] || 0) + '/' + dtDef2.target + ')' + (dtJust2 ? ' · 刚完成！' : ''));
      }
      if (dtLines2.length) {
        cdPacingHtml += '<div class="daily-tasks-settle" data-tasks-done="' + dtDoneCount2 + '">每日任务 ' + dtDoneCount2 + '/3：' + dtLines2.join(' ｜ ') + '</div>';
        // ROUND 5.10b (3A): when this settlement newly completed tasks,
        // show the ACTUAL bank credit next to the task line (mirrors the
        // 5.7 daily-reward disclosure, including the capped wording).
        if (state.tasksNewDone && state.tasksNewDone.length) {
          var dtRewardSec = state.taskRewardSec || 0;
          var dtRewardLine = dtRewardSec > 0
            ? '每日任务奖励：避障银行 +' + dtRewardSec + ' 秒已入账'
            : '每日任务奖励：避障银行已满 ' + DODGE_BANK_MAX + ' 秒，本次实际入账 +0 秒';
          cdPacingHtml += '<div class="daily-task-reward" data-task-reward="' + dtRewardSec + '">' + dtRewardLine + '</div>';
        }
      }
    }
    elEndDiscoveriesSlot.innerHTML =
      '<div class="discoveries-section" id="end-discoveries-section" data-discoveries-count="' + list.length + '">' +
        '<div class="discoveries-header">' +
          '<span class="discoveries-title">✦ 本局新发现（' + list.length + '）</span>' +
          '<span class="discoveries-hint">点选直达图鉴详情</span>' +
        '</div>' +
        '<div class="discoveries-list">' + itemsHtml + '</div>' +
        '<div class="discoveries-progress" data-codex-progress="true">图鉴 ' + cdSeenTotal + '/' + cdGrandTotal + ' · ' + cdChapterText + cdTitlesHtml + '</div>' +
        cdTeachHtml +
        cdPacingHtml +
      '</div>';
    elEndDiscoveriesSlot.classList.remove('hidden');

    var dCanvases = elEndDiscoveriesSlot.querySelectorAll('canvas[data-discovery-sprite]');
    for (var dci = 0; dci < dCanvases.length; dci++) {
      drawSpriteToCodexCanvas(dCanvases[dci], dCanvases[dci].dataset.discoverySprite);
    }
    var dBtns = elEndDiscoveriesSlot.querySelectorAll('.discovery-item');
    for (var dbi = 0; dbi < dBtns.length; dbi++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          openCodexAtEntry(btn.dataset.discoveryKind, btn.dataset.discoveryId);
        });
      })(dBtns[dbi]);
    }
  }

  var elStartBossPreview = null;
  function updateStartBossPreview() {
    if (!elStartBtn || !elStartBtn.parentNode) return;
    var next = readNextBossPreview(profile);
    if (!elStartBossPreview) {
      if (!next) return;
      elStartBossPreview = document.createElement('div');
      elStartBossPreview.id = 'start-boss-preview';
      elStartBossPreview.className = 'daily-info';
      elStartBtn.parentNode.insertBefore(elStartBossPreview, elStartBtn.nextSibling);
    }
    elStartBossPreview.classList.toggle('hidden', !next);
    elStartBossPreview.textContent = next ? '下一局 Boss 预告：' + describeBoss(next.bossId, next.formId).label : '';
  }

  function updateStartLegacyUi() {
    updateStartBossPreview();
    if (!elStartLegacyPill) return;
    if (profile.legacy && profile.legacy.kind === 'weapon' && WEAPON_BY_ID[profile.legacy.id]) {
      var wDef = WEAPON_BY_ID[profile.legacy.id];
      var afName = (profile.legacy.affix && AFFIX_BY_ID[profile.legacy.affix]) ? ('【' + AFFIX_BY_ID[profile.legacy.affix].name + '】') : '';
      elStartLegacyPill.textContent = '传承槽已就绪：' + wDef.glyph + ' ' + wDef.name + afName + '（武器带入 ×1 · 敌密 ×1.10）';
      elStartLegacyPill.classList.remove('hidden');
    } else if (profile.legacy && BUFF_BY_ID[profile.legacy.id]) {
      var bDef = BUFF_BY_ID[profile.legacy.id];
      elStartLegacyPill.textContent = '传承槽已就绪：' + bDef.glyph + ' ' + bDef.name + '（开局自动带入 ×1 · 敌密 ×1.10）';
      elStartLegacyPill.classList.remove('hidden');
    } else {
      elStartLegacyPill.classList.add('hidden');
    }
  }

  function selectLegacySlot(itemId) {
    if (itemId === null) {
      if (elLegacySkipBtn) elLegacySkipBtn.classList.add('chosen');
      var chips0 = elLegacyOptions ? elLegacyOptions.querySelectorAll('.legacy-chip') : [];
      for (var c0 = 0; c0 < chips0.length; c0++) chips0[c0].classList.remove('chosen');
      if (elLegacyStatus) {
        var skipAfStr = (profile.legacy && profile.legacy.affix && AFFIX_BY_ID[profile.legacy.affix])
          ? ('【' + AFFIX_BY_ID[profile.legacy.affix].name + '】') : '';
        elLegacyStatus.textContent = profile.legacy
          ? ('本次不覆盖 · 保留原槽：' + profile.legacy.name + skipAfStr)
          : '本次不传承 · 传承槽为空';
      }
      return true;
    }

    var wDef = WEAPON_BY_ID[itemId];
    if (!wDef && LEGACY_BUFF_TO_WEAPON[itemId]) {
      wDef = WEAPON_BY_ID[LEGACY_BUFF_TO_WEAPON[itemId]];
    }
    if (wDef) {
      var curW = state.weapons[wDef.id];
      var carryAffix = (curW && curW.affix && AFFIX_BY_ID[curW.affix]) ? curW.affix : null;
      var afLabel = carryAffix ? ('【' + AFFIX_BY_ID[carryAffix].name + '】') : '';
      profile.legacy = { id: wDef.id, name: wDef.name, kind: 'weapon', affix: carryAffix };
      saveProfile(profile);
      updateStartLegacyUi();
      if (elLegacySkipBtn) elLegacySkipBtn.classList.remove('chosen');
      var wChips = elLegacyOptions ? elLegacyOptions.querySelectorAll('.legacy-chip') : [];
      for (var wi = 0; wi < wChips.length; wi++) {
        wChips[wi].classList.toggle('chosen', wChips[wi].dataset.legacyId === wDef.id);
      }
      if (elLegacyStatus) {
        elLegacyStatus.textContent = '已存入传承槽：' + wDef.name + afLabel + '（下局原样带入）';
      }
      return true;
    }

    var def = BUFF_BY_ID[itemId];
    if (!def) return false;
    profile.legacy = { id: def.id, name: def.name, kind: 'buff' };
    saveProfile(profile);
    updateStartLegacyUi();
    if (elLegacySkipBtn) elLegacySkipBtn.classList.remove('chosen');
    var chips = elLegacyOptions ? elLegacyOptions.querySelectorAll('.legacy-chip') : [];
    for (var ci = 0; ci < chips.length; ci++) {
      chips[ci].classList.toggle('chosen', chips[ci].dataset.legacyId === def.id);
    }
    if (elLegacyStatus) {
      elLegacyStatus.textContent = '已存入传承槽：' + def.name + '（下局自动带入 ×1）';
    }
    return true;
  }

  // ROUND 5.10d teaching: the first settlement where the account actually
  // holds legacy candidates explains the slot once (non-modal hint inside
  // the settlement section; flag lands at display, teach-once per account).
  // Called ONLY from the settlement render path — picker re-renders must
  // never consume or hide the hint (Codex 5.10d #4).
  function renderLegacyTeachHint() {
    if (!elLegacyTeachHint) return;
    var hasCandidates = (state.runObtainedWeapons && state.runObtainedWeapons.length > 0) ||
      (state.runObtainedIds && state.runObtainedIds.length > 0);
    var showLegacyTeach = hasCandidates && !!profile.teach && !profile.teach.legacy && state.forcedRunIndex === null;
    elLegacyTeachHint.classList.toggle('hidden', !showLegacyTeach);
    if (showLegacyTeach) {
      profile.teach.legacy = true;
      saveProfile(profile);
    }
  }

  function openLegacyPicker() {
    renderLegacySelector();
    if (elLegacyOverlay) elLegacyOverlay.classList.remove('hidden');
  }

  function closeLegacyPicker() {
    if (elLegacyOverlay) elLegacyOverlay.classList.add('hidden');
  }

  function renderLegacySelector() {
    if (!elLegacyOptions) return;
    elLegacyOptions.innerHTML = '';
    if (elLegacySkipBtn) elLegacySkipBtn.classList.remove('chosen');
    if (elLegacyStatus) {
      var curAfStr = (profile.legacy && profile.legacy.affix && AFFIX_BY_ID[profile.legacy.affix])
        ? ('【' + AFFIX_BY_ID[profile.legacy.affix].name + '】') : '';
      elLegacyStatus.textContent = profile.legacy
        ? ('当前传承槽：' + profile.legacy.name + curAfStr)
        : '当前传承槽：空';
    }
    var hasWeapons = state.runObtainedWeapons && state.runObtainedWeapons.length > 0;
    var hasBuffs = state.runObtainedIds && state.runObtainedIds.length > 0;
    if (!hasWeapons && !hasBuffs) {
      var empty = document.createElement('div');
      empty.className = 'legacy-empty';
      empty.textContent = '本局尚未获得可传承强化（获得任意武器或强化后可传承）';
      elLegacyOptions.appendChild(empty);
      return;
    }
    // Render weapons gained this run (with their rolled affix). ROUND 5.10d:
    // each picker row carries the draft card's one-line effect text
    // (wDef.desc — the same field the draft cards render) plus a badge on
    // the row that is the current legacy slot.
    if (hasWeapons) {
      for (var wi = 0; wi < state.runObtainedWeapons.length; wi++) {
        (function (wid) {
          var wDef = WEAPON_BY_ID[wid];
          if (!wDef) return;
          var wFam = WEAPON_FAMILIES[wDef.family] || WEAPON_FAMILIES.gun;
          var wSt = state.weapons[wid];
          var afTxt = (wSt && wSt.affix && AFFIX_BY_ID[wSt.affix]) ? ('·' + AFFIX_BY_ID[wSt.affix].name) : '';
          // Current-slot mark must match the saved roll exactly (id AND
          // affix): a different affix roll is not the stored legacy.
          var isCurW = !!(profile.legacy && profile.legacy.kind === 'weapon' && profile.legacy.id === wDef.id &&
            (profile.legacy.affix || null) === ((wSt && wSt.affix) || null));
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'legacy-chip legacy-chip-weapon' + (isCurW ? ' chosen' : '');
          btn.dataset.legacyId = wDef.id;
          btn.dataset.legacyKind = 'weapon';
          if (isCurW) btn.dataset.legacyCurrent = 'true';
          btn.style.setProperty('--fam-color', wFam.color);
          btn.innerHTML =
            '<span class="legacy-chip-main">' + wDef.glyph + ' ' + wDef.name + afTxt +
              (isCurW ? '<span class="legacy-cur-badge">当前传承</span>' : '') + '</span>' +
            '<span class="legacy-chip-desc">' + (wDef.desc || '') + '</span>';
          btn.addEventListener('click', function () {
            if (selectLegacySlot(wDef.id)) closeLegacyPicker();
          });
          elLegacyOptions.appendChild(btn);
        })(state.runObtainedWeapons[wi]);
      }
    }
    // Render non-weapon buffs gained this run (desc = buff.desc, same field
    // the draft cards render)
    if (hasBuffs) {
      for (var i = 0; i < state.runObtainedIds.length; i++) {
        (function (bid) {
          if (LEGACY_BUFF_TO_WEAPON[bid]) return; // Already shown as weapon chip with affix
          var def = BUFF_BY_ID[bid];
          if (!def) return;
          var fam = getBuffDisplayMeta(def);
          var isCurB = !!(profile.legacy && profile.legacy.kind !== 'weapon' && profile.legacy.id === def.id);
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'legacy-chip' + (def.tier === 'rare' ? ' legacy-chip-rare' : '') + (isCurB ? ' chosen' : '');
          btn.dataset.legacyId = def.id;
          btn.dataset.legacyKind = 'buff';
          if (isCurB) btn.dataset.legacyCurrent = 'true';
          btn.style.setProperty('--fam-color', fam.color);
          btn.innerHTML =
            '<span class="legacy-chip-main">' + def.glyph + ' ' + def.name +
              (isCurB ? '<span class="legacy-cur-badge">当前传承</span>' : '') + '</span>' +
            '<span class="legacy-chip-desc">' + (def.desc || '') + '</span>';
          btn.addEventListener('click', function () {
            if (selectLegacySlot(def.id)) closeLegacyPicker();
          });
          elLegacyOptions.appendChild(btn);
        })(state.runObtainedIds[i]);
      }
    }
  }

  function clearRunStateOnly() {
    enemyPool.clear();
    spawnWarnPool.clear();
    state.director.pendingBossPoint = null;
    pBulletPool.clear();
    fireZonePool.clear();
    lightningArcPool.clear();
    eBulletPool.clear();
    gemPool.clear();
    particlePool.clear();
    dmgNumPool.clear();
    deployPool.clear();
    reaperPool.clear();
    minePool.clear();
    springPool.clear();
    minionPool.clear();
    ringFxPool.clear();
    hazardPool.clear();
    trailPool.clear();
    decoyPool.clear();
    tweenGroup.removeAll();
    state.phase = 'ready';
    state.runSettled = false;
    state.exemptionRunIndex = (profile.completedRuns || 0) + 1;
    state.time = 0;
    state.level = 1;
    state.xp = 0;
    state.xpNext = xpForLevel(1);
    state.kills = 0;
    state.runGemsCollected = 0;
    state.endGemsBase = 0;
    state.endGemsFinal = 0;
    state.doubleAdUsed = false;
    state.revivesUsed = 0;
    state.runObtainedIds = [];
    state.runObtainedWeapons = [];
    state.runDiscoveries = [];
    state.legacyApplied = null;
    state.runCodex = { seen: {}, kills: {}, buffsGot: {}, buffPicks: {}, weaponsGot: {}, weaponPicks: {}, affixesSeen: {}, awakenings: {}, resonances: {} };
    state.codexBanner = { queue: [], text: '', timer: 0, dur: 0.95 };
    state.dodge.active = false;
    state.dodge.usedThisRun = 0;
    state.dodge.freeBonusTimer = 0;
    state.dodge.saveAccum = 0;
    state.dash.dashing = false;
    state.dash.timer = 0;
    state.dash.cooldownLeft = 0;
    state.dash.cooldownMax = DASH_CONFIG.baseCooldown;
    state.dash.surgeTimer = 0;
    state.dash.surgeActive = false;
    state.dash.countThisRun = 0;
    state.dash.openingHintTimer = 0;
    state.dash.openingHintShown = false;
    state.dash.pressedUntilMs = 0;
    state.dash.readyPulseUntilMs = 0;
    state.director.encirclementDone = false;
    state.director.encirclementCount = 0;
    state.director.encirclementTime = -1;
    state.input.hasLastTapDir = false;
    clampOutOfRunDodgeBank();
    state.drafts = 0;
    state.pendingDrafts = 0;
    state.draftOptions = [];
    state.draftRecycled = [];
    resetDraftGuard();
    draftGuard.swallowedClicks = 0;
    state.lastPick = null;
    state.buffs = {};
    state.weapons = {};
    state.awakenings = {};
    state.awakeningFx = {
      frenzyActive: false,
      frenzyTimer: 0,
      frenzyCooldown: 0,
      frenzyFireAccum: 0,
      frenzySinceLastShot: 99,
      frenzyFiredEver: false,
      motherShotCount: 0,
      motherSplits: 0,
      speedHighTime: 0,
      speedDecoyCd: 0,
      overflowCount: 0,
      echoTriggers: 0
    };
    state.resonances = createEmptyResonances();
    state.resonanceFx = createEmptyResonanceFx();
    state.rareFx = createEmptyRareFx();
    state.player.shield = 0;
    state.pendingSlashes = [];
    state.weaponFx = {
      heat: 0,
      sidekickTargetDist: 0,
      dmgByWeapon: {},
      halfmoonReturnHits: 0,
      turretRootBonus: 0,
      turretLastShotDmg: 0,
      moneytreeHp: 0,
      moneytreeFruits: 0,
      satelliteRadius: 40,
      duetStacks: 0,
      voltCharge: 0,
      onelineFocus: 0,
      markedTargetId: -1,
      markedHp: 0,
      markedMaxHp: 0,
      bbqBurnDmg: 0,
      reaperExecutes: 0,
      teslaEliteStrikes: 0,
      mortarShots: 0,
      springLaunches: 0,
      bombtowerBlasts: 0,
      bombtowerBlastDmg: 0,
      minionsAlive: 0,
      wallBlocks: 0,
      wallHpLost: 0,
      wallHp: 0
    };
    clearAllInputAndStop(false);
    // Intentionally NEVER touches g03_profile_v1 / profile!
    return true;
  }

  function selectCharacterInternal(id) {
    if (!CHARACTERS[id]) return false;
    state.character = id;
    for (var i = 0; i < elCharCards.length; i++) {
      var card = elCharCards[i];
      card.classList.toggle('selected', card.dataset.char === id);
    }
    return true;
  }

  function startRun() {
    // Persist selected character id for next-visit default selection (ROUND5 §3.1)
    var activeCharId = CHARACTERS[state.character] ? state.character : CHAR_IDS[0];
    state.character = activeCharId;
    profile.lastChar = activeCharId;

    // ROUND 5.7: consume a pending daily-challenge start. Daily runs use
    // the date seed and never advance the normal ladder. Forced (harness)
    // runs can never become daily runs.
    // ROUND 5.7b: the tier is the player's own highest unlocked R tier
    // (plan D), and the menu's hard toggle (default off) is latched here.
    state.daily.active = false;
    state.daily.score = 0;
    state.daily.scoreBase = 0;
    state.daily.rewardSec = -1;
    state.daily.rewardState = '';
    state.daily.isBest = false;
    state.daily.tier = 0;
    state.daily.hard = false;
    state.daily.hardRuleId = '';
    state.daily.isHardBest = false;
    state.daily.bossId = '';
    state.daily.bossFormId = '';
    if (pendingDaily && state.forcedRunIndex === null) {
      var dInfo = getDailyInfoFor(dailyTodayStr());
      state.daily.active = true;
      state.daily.dateStr = dInfo.dateStr;
      state.daily.ruleId = dInfo.ruleId;
      state.daily.seed = dInfo.seed;
      state.daily.tier = dInfo.tierRunIndex;
      state.daily.hard = !!dailyHardSelected;
      state.daily.hardRuleId = state.daily.hard ? dInfo.hardRuleId : '';
      state.daily.bossId = dInfo.bossId;
      state.daily.bossFormId = dInfo.bossFormId;
      pendingDaily = false; // cleared only on consumption (Codex 5.7 Medium)
    }
    state.bossKilled = false;

    // Advance meta run count unless forced via debug.setRunIndex (difficulty tier semantics unchanged)
    if (state.forcedRunIndex !== null) {
      state.runIndex = state.forcedRunIndex;
      saveProfile(profile);
    } else if (state.daily.active) {
      // ROUND 5.7b: personal tier latched at consumption (plan D); the
      // meta ladder is NOT advanced by daily runs (no saveMetaRunCount).
      state.runIndex = state.daily.tier || getDailyTierRunIndex();
      saveProfile(profile);
    } else {
      var prev = loadMetaRunCount();
      var nextRun = prev + 1;
      saveMetaRunCount(nextRun);
      state.runIndex = nextRun;
    }
    // Snapshot newbie exemption ordinal from completed (settled) runs (FINISH2-ORDER #2)
    state.exemptionRunIndex = (profile.completedRuns || 0) + 1;
    state.runSettled = false;

    // ROUND 5.6b: reset the dash teaching lesson and decide whether it arms
    // for this run. Arming is restricted to NATURAL runs (forcedRunIndex null):
    // the balance harness, Golden replay and smoke scenarios all force their
    // run index, so their simulations see zero new spawns or state changes.
    // A natural run arms when the account has not learned yet, has attempts
    // left, and this is the next untaught run (or a fresh account whose first
    // run ended before the 0:35 beat without settling).
    var tdReset = state.teachDash;
    tdReset.phase = 'idle';
    tdReset.slowmo = false;
    tdReset.cx = 0; tdReset.cy = 0; tdReset.ringR = 0;
    tdReset.startedAt = 0;
    tdReset.dashUsed = false;
    tdReset.dashEndAt = -1;
    tdReset.wasInside = false;
    tdReset.prevDist = 0;
    tdReset.invulnFloatShown = false;
    tdReset.resolved = '';
    state.dash.lastDodgeFloatT = -10;
    state.dash.dodgeFloatCount = 0;

    // ROUND 5.6c review fix (run boundary): every per-run teaching latch
    // resets here — toast queue/pending/active cleared (a queued hint never
    // leaks into the next run or pops on the settlement screen), gem marks
    // dropped (they hold pooled-object refs), elite observer and the T-12
    // once-per-settlement guard re-armed.
    if (state.teachFx) {
      state.teachFx.gemMarks.length = 0;
      state.teachFx.gemMarksMade = 0;
      state.teachFx.gemToastQueued = false;
      state.teachFx.eliteObserved = false;
      state.teachFx.settlementTeachCounted = false;
      clearTeachToasts();
    }
    state.dash.ghostsSpawned = 0;
    dashGhosts.length = 0;
    // ROUND 5.6b arming (Codex #2 rework): the budget is a dedicated counter —
    // the account's first TEACH_DASH_MAX_ATTEMPTS natural runs started while
    // unlearned arm the lesson, regardless of early deaths or quits (a run
    // that ends before 0:35 consumes an opportunity, never strands one).
    // Harness runs are all forced (forcedRunIndex !== null) and never count.
    if (!profile.teach) profile.teach = { dashShown: 0, dashLearned: false, dashRuns: 0 };
    tdReset.armed = false;
    if (state.forcedRunIndex === null && !profile.teach.dashLearned &&
        (profile.teach.dashShown || 0) < TEACH_DASH_MAX_ATTEMPTS &&
        (profile.teach.dashRuns || 0) < TEACH_DASH_MAX_ATTEMPTS) {
      profile.teach.dashRuns = (profile.teach.dashRuns || 0) + 1;
      saveProfile(profile);
      tdReset.armed = true;
    }
    syncTeachDashUi();

    // ROUND 5.9: collection pacing snapshot for this run. Only natural,
    // unsuppressed NORMAL-mode runs are paced; forced/calibration/Golden
    // runs keep the full pool and flat weights (their values must stay
    // byte-identical), and daily-challenge runs are exempt too — the daily
    // is the same content for everyone by design (5.7), so its draft pool
    // and weights must not depend on the account's collection segment
    // (Codex round-59 finding, High).
    state.segAtStart = getUnlockedSegment();
    state.segOpened = 0;
    state.tasksNewDone = [];
    state.taskRewardSec = 0;
    if (state.forcedRunIndex === null && !state.daily.active && !isPacingSuppressed()) {
      state.poolSegment = state.segAtStart;
      state.pacingFx = true;
    } else {
      state.poolSegment = 3;
      state.pacingFx = false;
    }

    // ROUND 5.8: per-run mutator. Natural normal runs consume the stored
    // settlement preview when present (preview == actual), else draw fresh
    // excluding the previous run's mutator. Daily runs never draw (their
    // date rule is theirs alone); forced harness runs draw only under the
    // debug multi-seed-check flag (default off, Golden untouched).
    state.runMutator.ruleId = '';
    state.nextMutatorPreviewId = '';
    var briefPrevMutId = '';
    if (!state.daily.active) {
      if (state.forcedRunIndex === null && !isMutatorSuppressed()) {
        if (!profile.mutator) profile.mutator = { lastId: '', nextId: '' };
        briefPrevMutId = profile.mutator.lastId || '';
        var mutId = '';
        // Consume the preview only when it is a real rule AND differs from
        // the previous run's mutator (Codex 5.8 Medium): a stored preview
        // equal to lastId falls through to a fresh excluding draw.
        // ROUND 5.8b: a stored 'glass' preview is likewise never consumed
        // by a runIndex=1 run (judged by THIS run's index — the run the
        // preview targets). No natural path writes such a preview (the
        // settlement pre-draw targets runIndex>=2), but the guard closes
        // the invariant at the single assignment point: a natural
        // runIndex=1 run can never carry 'glass', however nextId was set.
        // ROUND 5.10b: the guard covers the widened exclusion list
        // ('glass' + 'greed') through the same helper.
        if (profile.mutator.nextId && DAILY_RULE_BY_ID[profile.mutator.nextId] && profile.mutator.nextId !== briefPrevMutId &&
            !(state.runIndex === 1 && isFirstRunExcludedMutator(profile.mutator.nextId))) mutId = profile.mutator.nextId;
        if (!mutId) mutId = drawMutatorRule(briefPrevMutId, state.runIndex);
        state.runMutator.ruleId = mutId;
        profile.mutator.lastId = mutId;
        profile.mutator.nextId = '';
        saveProfile(profile);
      } else if (debugForcedMutator) {
        state.runMutator.ruleId = drawMutatorRule(lastForcedMutatorId);
        lastForcedMutatorId = state.runMutator.ruleId;
      }
    }

    state.bossId = 'colossus';
    state.bossForm.formId = 'summon';
    state.nextBossPreview = null;
    var briefPrevBossId = '';
    var briefPrevFormId = '';
    var naturalBossDraw = !state.daily.active && state.forcedRunIndex === null && !isBossFormSuppressed();
    state.naturalBossDraw = naturalBossDraw;
    if (state.daily.active) {
      state.bossId = state.daily.bossId;
      state.bossForm.formId = state.daily.bossFormId;
    } else if (state.forcedRunIndex !== null) {
      state.bossId = debugForcedBossId || 'colossus';
      state.bossForm.formId = state.bossId === 'colossus' ? (debugForcedBossForm || 'summon') : '';
    } else if (naturalBossDraw) {
      briefPrevBossId = profile.boss.lastId;
      briefPrevFormId = briefPrevBossId === 'colossus' ? profile.bossForm.lastId : '';
      var pickedBoss = readNextBossPreview(profile) || drawBoss(briefPrevBossId, profile.bossForm.lastId);
      state.bossId = pickedBoss.bossId;
      state.bossForm.formId = pickedBoss.formId;
      profile.boss.lastId = pickedBoss.bossId;
      if (pickedBoss.bossId === 'colossus') profile.bossForm.lastId = pickedBoss.formId;
      writeNextBossPreview(profile, null);
      saveProfile(profile);
    }
    // Opening briefing is armed here and presented by syncPresentationTimers
    // once combat is actually visible (never behind the onboarding layer).
    state.runBrief.pending = (!!state.runMutator.ruleId || state.daily.active || naturalBossDraw) && state.forcedRunIndex === null;
    state.runBrief.mutId = state.runMutator.ruleId;
    state.runBrief.prevMutId = briefPrevMutId;
    state.runBrief.bossId = state.bossId;
    state.runBrief.prevBossId = briefPrevBossId;
    state.runBrief.formId = state.bossForm.formId;
    state.runBrief.prevFormId = briefPrevFormId;
    state.runBrief.daily = !!state.daily.active;
    state.runBrief.expiresAtMs = 0;
    state.runBrief.visible = false;

    // ROUND 5.8: natural normal runs get a fresh random seed every run
    // (spawn mix / draft order differ run to run; the script skeleton —
    // debut times, elite event, boss timing — is unchanged). A pinned seed
    // (URL ?seed= or debug setSeed) always wins; daily runs use the date
    // seed; forced harness runs keep the harness-provided seed.
    if (!state.daily.active && state.forcedRunIndex === null && !state.seedPinned) {
      state.seed = (Math.floor(Math.random() * 4294967296) >>> 0) || 1;
    }

    // Re-seed deterministic RNG (ROUND 5.7: daily runs reseed from the date)
    var runSeed = state.daily.active ? state.daily.seed : state.seed;
    simRng = createMulberry32(runSeed);
    fxRng = createMulberry32(runSeed ^ 0x9E3779B9);
    nextEnemyUid = 1;

    // ROUND 5.12a: latch this run's monster roster (see the ROSTER block).
    // Daily runs derive it from the date (same roster for everyone today);
    // natural runs derive it from the run seed just drawn; forced runs keep
    // the full roster unless the debug roster-seed hook is set. The roster
    // draw runs on its own stream and never touches simRng/fxRng.
    state.roster = null;
    state.rosterSeed = 0;
    state.monsterFx.runnerSpawned = 0;
    state.monsterFx.runnerKilled = 0;
    state.monsterFx.runnerEscaped = 0;
    state.monsterFx.minerStrikes = 0;
    state.monsterFx.minerHits = 0;
    if (state.daily.active) {
      state.rosterSeed = hashDateSeed('g03-daily-roster-' + state.daily.dateStr);
      state.roster = buildRoster(state.rosterSeed, state.runIndex);
    } else if (state.forcedRunIndex !== null) {
      if (debugRosterSeed !== null) {
        state.rosterSeed = debugRosterSeed >>> 0;
        state.roster = buildRoster(state.rosterSeed, state.runIndex);
      }
    } else {
      state.rosterSeed = state.seed;
      state.roster = buildRoster(state.rosterSeed, state.runIndex);
    }

    // Clear all pools
    enemyPool.clear();
    spawnWarnPool.clear();
    pBulletPool.clear();
    fireZonePool.clear();
    lightningArcPool.clear();
    eBulletPool.clear();
    gemPool.clear();
    particlePool.clear();
    dmgNumPool.clear();
    deployPool.clear();
    reaperPool.clear();
    minePool.clear();
    springPool.clear();
    minionPool.clear();
    ringFxPool.clear();
    hazardPool.clear();
    trailPool.clear();
    decoyPool.clear();
    tweenGroup.removeAll();

    // Reset state
    state.phase = 'playing';
    state.time = 0;
    state.level = 1;
    state.xp = 0;
    state.xpNext = xpForLevel(1);
    state.kills = 0;
    state.runGemsCollected = 0;
    state.endGemsBase = 0;
    state.endGemsFinal = 0;
    state.doubleAdUsed = false;
    state.revivesUsed = 0;
    state.runObtainedIds = [];
    state.runObtainedWeapons = [];
    state.runDiscoveries = [];
    state.legacyApplied = null;
    state.runCodex = { seen: {}, kills: {}, buffsGot: {}, buffPicks: {}, weaponsGot: {}, weaponPicks: {}, affixesSeen: {}, awakenings: {}, resonances: {} };
    state.codexBanner = { queue: [], text: '', timer: 0, dur: 0.95 };
    state.dodge.active = false;
    state.dodge.usedThisRun = 0;
    state.dodge.freeBonusTimer = 0;
    state.dodge.saveAccum = 0;
    state.dash.dashing = false;
    state.dash.timer = 0;
    state.dash.cooldownLeft = 0;
    state.dash.cooldownMax = DASH_CONFIG.baseCooldown;
    state.dash.surgeTimer = 0;
    state.dash.surgeActive = false;
    state.dash.countThisRun = 0;
    state.dash.openingHintTimer = 0;
    state.dash.openingHintShown = false;
    state.dash.pressedUntilMs = 0;
    state.dash.readyPulseUntilMs = 0;
    state.director.encirclementDone = false;
    state.director.encirclementCount = 0;
    state.director.encirclementTime = -1;
    state.input.hasLastTapDir = false;
    clampOutOfRunDodgeBank();
    state.adPaused = false;
    state.drafts = 0;
    state.pendingDrafts = 0;
    state.draftOptions = [];
    state.draftRecycled = [];
    resetDraftGuard();
    draftGuard.swallowedClicks = 0;
    state.lastPick = null;
    state.buffs = {};
    state.weapons = {};
    state.awakenings = {};
    state.awakeningFx = {
      frenzyActive: false,
      frenzyTimer: 0,
      frenzyCooldown: 0,
      frenzyFireAccum: 0,
      frenzySinceLastShot: 99,
      frenzyFiredEver: false,
      motherShotCount: 0,
      motherSplits: 0,
      speedHighTime: 0,
      speedDecoyCd: 0,
      overflowCount: 0,
      echoTriggers: 0
    };
    state.resonances = createEmptyResonances();
    state.resonanceFx = createEmptyResonanceFx();
    state.rareFx = createEmptyRareFx();
    state.pendingSlashes = [];
    state.weaponFx = {
      heat: 0,
      sidekickTargetDist: 0,
      dmgByWeapon: {},
      halfmoonReturnHits: 0,
      turretRootBonus: 0,
      turretLastShotDmg: 0,
      moneytreeHp: 0,
      moneytreeFruits: 0,
      satelliteRadius: 40,
      duetStacks: 0,
      voltCharge: 0,
      onelineFocus: 0,
      markedTargetId: -1,
      markedHp: 0,
      markedMaxHp: 0,
      bbqBurnDmg: 0,
      reaperExecutes: 0,
      teslaEliteStrikes: 0,
      mortarShots: 0,
      springLaunches: 0,
      bombtowerBlasts: 0,
      bombtowerBlastDmg: 0,
      minionsAlive: 0,
      wallBlocks: 0,
      wallHpLost: 0,
      wallHp: 0
    };

    var ch = CHARACTERS[state.character] || CHARACTERS.flame;
    if (ch.initGiant > 0) {
      state.buffs.giant = ch.initGiant;
    }

    // Apply Legacy Carry-Over item automatically at run start (§4 & ROUND4 §1.8)
    var legacyDef = null;
    var legacyWeaponDef = null;
    if (profile.legacy && profile.legacy.kind === 'weapon' && WEAPON_BY_ID[profile.legacy.id]) {
      legacyWeaponDef = WEAPON_BY_ID[profile.legacy.id];
      var legAffix = (profile.legacy.affix && AFFIX_BY_ID[profile.legacy.affix]) ? profile.legacy.affix : null;
      grantWeaponInternal(legacyWeaponDef.id, { presetAffix: legAffix, isFromRunPick: false });
      var grantedAffix = state.weapons[legacyWeaponDef.id] ? state.weapons[legacyWeaponDef.id].affix : legAffix;
      state.legacyApplied = { id: legacyWeaponDef.id, name: legacyWeaponDef.name, kind: 'weapon', affix: grantedAffix };
    } else if (profile.legacy && BUFF_BY_ID[profile.legacy.id]) {
      legacyDef = BUFF_BY_ID[profile.legacy.id];
      state.legacyApplied = { id: legacyDef.id, name: legacyDef.name, kind: 'buff' };
      if (LEGACY_BUFF_TO_WEAPON[legacyDef.id]) {
        grantWeaponInternal(LEGACY_BUFF_TO_WEAPON[legacyDef.id], { isFromRunPick: false });
      } else {
        state.buffs[legacyDef.id] = (state.buffs[legacyDef.id] || 0) + 1;
        recordBuffObtained(legacyDef.id, false);
      }
    }

    // Grant Character Starting Weapon (ROUND4 §1.7: flame=w_bee, gale=w_satellite, maul=w_halfmoon; affix rolled, does not occupy draft)
    // ROUND 5.10c (§十一.94 P2a): flame starts with initWeaponStacks=2 stacks of w_bee; others default 1.
    if (ch.initWeaponId && WEAPON_BY_ID[ch.initWeaponId]) {
      var initStacks = ch.initWeaponStacks || 1;
      for (var iws = 0; iws < initStacks; iws++) {
        grantWeaponInternal(ch.initWeaponId, { isFromRunPick: false });
      }
    }

    var p = state.player;
    p.x = W * 0.5;
    p.y = H * 0.52;
    p.vx = 0;
    p.vy = 0;
    p.faceX = 0;
    p.faceY = -1;
    p.faceAngle = -Math.PI * 0.5;
    p.__damp = {};
    clearAllInputAndStop(false);
    state.input.swallowUntilMs = 0;
    state.input.stopFlashTimer = 0;
    state.input.markerPop = 0;
    state.input.markerPulse = 0;
    p.invuln = 0;
    p.fireCd = 0.1;
    p.beeFireCd = 0.42;
    p.beeHeat = 0;
    p.beeIdleTimer = 0;
    p.beeBarrelAngle = 0;
    p.beeAimAngle = -Math.PI * 0.5;
    p.duetFireCd = 0.25;
    p.duetLastSide = 0;
    p.duetStacks = 0;
    p.duetIdleTimer = 0;
    p.duetAimAngle = -Math.PI * 0.5;
    p.popcornFireCd = 0.35;
    p.popcornAimAngle = -Math.PI * 0.5;
    p.cloudlineFireCd = 0.45;
    p.cloudlineAimAngle = -Math.PI * 0.5;
    p.voltFireCd = 0.30;
    p.voltCharge = 0;
    p.voltAimAngle = -Math.PI * 0.5;
    p.bbqFireCd = 0.45;
    p.bbqAimAngle = -Math.PI * 0.5;
    p.scatterFireCd = 0.50;
    p.scatterAimAngle = -Math.PI * 0.5;
    p.rollcallFireCd = 0.25;
    p.rollcallTargetId = -1;
    p.rollcallAimAngle = -Math.PI * 0.5;
    p.onelineTickCd = 0.10;
    p.onelineTargetId = -1;
    p.onelineFocus = 0;
    p.onelineAimAngle = -Math.PI * 0.5;
    p.onelineActive = false;
    p.onelineEndX = 0;
    p.onelineEndY = 0;
    p.onelineSfxCd = 0;
    p.slashCd = 0.25;
    p.orbitAngle = 0;
    p.orbitRadius = 40;
    p.stompDist = 0;
    p.trailTimer = 0;
    p.ghostTimer = 0;
    p.turretRespawnTimer = 0;
    p.treeRespawnTimer = 0;
    p.reaperFireCd = 0.35;
    p.reaperSide = 1;
    p.reaperAimAngle = -Math.PI * 0.5;
    p.sidekickX = p.x + 32;
    p.sidekickY = p.y - 20;
    p.sidekickAngle = 0;
    p.sidekickFireCd = 0.25;
    p.sidekickAimAngle = -Math.PI * 0.5;
    p.sidekickInit = false;
    p.mineLayCd = 1.20;
    p.springDeployCd = 4.0;
    p.buildRespawn = { tesla: 0, mortar: 0, vacuum: 0, bombtower: 0, barracks: 0, wall: 0 };
    p.animScaleX = 1;
    p.animScaleY = 1;
    p.animJumpY = 0;
    p.animFlash = 0;

    state.player.shield = 0;
    state.player.maxHp = 0;
    recalcStats(0);
    state.player.hp = state.player.maxHp;

    state.deployStats.turretShots = 0;
    state.director.paused = false;
    state.director.packTimer = 0.10;
    state.director.debutDone = {};
    state.director.debutMixReadyAt = {};
    state.director.eliteSpawned = false;
    state.director.bossSpawned = false;
    state.director.actShown = 0;
    state.director.eliteEventDone = false;
    state.director.eliteEventQueued = false;
    state.director.bossWarned = false;
    state.acts.current = 1;
    state.acts.pendingBanner = 0; // ROUND 5.8: no queued act banner crosses runs
    state.acts.stashedActBanner = null; // ROUND 5.8: nor does a stashed one
    state.acts.floor = [22, 17, 12];
    state.acts.grid = [255, 224, 180];
    state.acts.wash = [0, 0, 0, 0];
    state.acts.lerpFrom = null;
    state.acts.lerpT = 1;
    state.acts.paletteAct = 1;
    state.bossEvent.warnedAt = -1;
    state.bossEvent.entranceAt = -1;
    state.bossEvent.entranceSlam = false;
    state.bossEvent.summons = 0;
    state.bossEvent.charges = 0;
    state.bossEvent.rings = 0;
    state.bossEvent.bandStrikes = 0;
    state.bossEvent.bandHits = 0;
    state.bossEvent.ashStrikes = 0;
    state.bossEvent.ashHits = 0;
    state.bossEvent.ashHpLost = 0;
    state.bossEvent.ashSkips = 0;
    state.bossEvent.pressureLeaks = 0;
    state.bossEvent.owlStrikes = 0;
    state.bossEvent.owlHits = 0;
    state.bossEvent.owlHpLost = 0;
    state.bossEvent.owlCancels = 0;
    state.bossEvent.lizardCasts = 0;
    state.bossEvent.lizardStrikes = 0;
    state.bossEvent.lizardHits = 0;
    state.bossEvent.lizardHpLost = 0;
    state.bossEvent.lizardFallbacks = 0;
    state.bossEvent.lizardSkips = 0;
    state.bossEvent.lizardCancels = 0;
    state.bossEvent.lizardLastCancelReason = '';
    state.bossEvent.antelopeCasts = 0;
    state.bossEvent.antelopeStrikes = 0;
    state.bossEvent.antelopeHits = 0;
    state.bossEvent.antelopeHpLost = 0;
    state.bossEvent.antelopeSingleP2 = 0;
    state.bossEvent.antelopeSkips = 0;
    state.bossEvent.antelopeCancels = 0;
    state.bossEvent.antelopeLastCancelReason = '';
    state.bossEvent.barVisible = false;
    state.bossEvent.phase2SlowMo = 0; // ROUND 5.11
    state.director.bannerText = '';
    state.director.bannerSub = '';
    state.director.bannerColor2 = null;
    state.director.bannerTimer = 0;
    state.director.bannerUseDom = false;
    hideQualBanner();
    state.qualBanner.count = 0;
    state.qualBanner.lastEvent = null;

    state.juice.trauma = 0;
    state.juice.shakeX = 0;
    state.juice.shakeY = 0;
    state.juice.hitstop = 0;
    clearSlowMo();
    state.juice.edgeAlpha = 0;
    state.juice.edgeColor2 = null;
    state.juice.lastEdgePulseTime = -10;

    state.fx.particles = 0;
    state.fx.dmgNums = 0;
    state.fx.dmgNumMerges = 0;
    state.fx.dmgColorsSeen = {};
    state.fx.edgePulseCount = 0;
    state.fx.shakes = 0;
    state.fx.levelUps = 0;
    state.fx.spawnFx = 0;
    state.fx.buffFx = 0;
    state.fx.banners = 0;
    state.fx.lastBanner = null;
    state.fx.weaponFlyCount = 0;
    state.fx.lastWeaponFly = null;
    state.fx.weaponBurstCount = 0;
    state.fx.lastWeaponBurst = null;
    state.fx.weaponRepeatPickCount = 0;
    state.fx.weaponBounceCount = 0;
    state.fx.weaponBounceId = null;
    state.fx.weaponBounceUntilMs = 0;
    state.fx.lastWeaponBounce = null;
    state.fx.lastWeaponFloatText = '';
    state.fx.qualCelebrations = 0;
    state.fx.lastQualCelebration = null;

    if (legacyWeaponDef) {
      if (legacyWeaponDef.id === 'w_nailturret') spawnTurretAtPlayer();
      else if (legacyWeaponDef.id === 'w_moneytree') spawnTreeAtPlayer();
      else onStageCWeaponGained(legacyWeaponDef.id, false);
      var legWFam = WEAPON_FAMILIES[legacyWeaponDef.family] || WEAPON_FAMILIES.gun;
      var legWAfName = (state.legacyApplied && state.legacyApplied.affix && AFFIX_BY_ID[state.legacyApplied.affix])
        ? ('【' + AFFIX_BY_ID[state.legacyApplied.affix].name + '】') : '';
      showBanner('传承武器：' + legacyWeaponDef.name + legWAfName, '敌方密度补偿 ×1.10 已生效', legWFam.color, 1.4);
    } else if (legacyDef) {
      if (legacyDef.id === 'turret_deploy') spawnTurretAtPlayer();
      else if (legacyDef.id === 'sapling_plant') spawnTreeAtPlayer();
      var legFam = getBuffDisplayMeta(legacyDef);
      showBanner('传承带入：' + legacyDef.name, '敌方密度补偿 ×1.10 已生效', legFam.color, 1.4);
    }

    // In case legacy + character start already reach >=3 stacks in a family (e.g. maul + giant legacy)
    checkFamilyAwakenings();
    // In case legacy + character start already satisfy any dual-family resonance (>=2 stacks in both families)
    checkFamilyResonances();

    AudioEngine.resetRunCounters();
    AudioEngine.startBgm();

    elStartOverlay.classList.add('hidden');
    if (elCharDetailOverlay) elCharDetailOverlay.classList.add('hidden');
    if (elCodexOverlay) elCodexOverlay.classList.add('hidden');
    detailOpenCharId = null;
    elDraftOverlay.classList.add('hidden');
    elEndOverlay.classList.add('hidden');
    if (elReviveOverlay) elReviveOverlay.classList.add('hidden');

    // First-run opening dash hint (ROUND51 §3.7: runIndex=1 only, once)
    if (state.runIndex === 1) {
      state.dash.openingHintTimer = DASH_CONFIG.openingHintDur;
      state.dash.openingHintShown = true;
    }

    // ROUND 5.7: announce today's rule on the shared banner channel
    // ROUND 5.7b: the sub-line also states the personal tier, and for
    // hard runs the stacked rule + the x1.8 score multiplier
    if (state.daily.active) {
      var dRule = DAILY_RULE_BY_ID[state.daily.ruleId];
      if (dRule) {
        var dSub = dRule.desc + '｜今日难度 R' + state.runIndex + ' 档';
        if (state.daily.hard) {
          var hRule = DAILY_RULE_BY_ID[state.daily.hardRuleId];
          if (hRule) dSub += '｜加码：再叠『' + hRule.name + '』· 分数 ×' + DAILY_HARD_SCORE_MUL;
        }
        showBanner('每日挑战 · ' + dRule.name, dSub, '#3CF0B0', 1.6);
      }
    }

    renderHudBuffs(null);
    updateHudDom();
    updateDodgeUi();
    updateDashUi();

    // ROUND54 fix1: a manually opened guide must never leak into a fresh run
    // (e.g. start triggered by keyboard while the guide is up) and freeze it.
    if (state.onboarding && state.onboarding.open) closeOnboarding();
    // ROUND54: account-first battle entry -> onboarding guide holds the sim at t=0
    maybeOpenOnboarding();
  }

  // ROUND 5.7: settlement block for the daily challenge (score breakdown,
  // actual reward seconds credited) + Codex B milestone line; also snapshots
  // the run for the share card in BOTH modes.
  function renderDailySettlement(newMilestones, outcome) {
    var dRule = state.daily.active ? DAILY_RULE_BY_ID[state.daily.ruleId] : null;
    var hRule = (state.daily.active && state.daily.hard) ? DAILY_RULE_BY_ID[state.daily.hardRuleId] : null;
    state.lastSettlement = {
      mode: state.daily.active ? 'daily' : 'normal',
      dateStr: state.daily.active ? state.daily.dateStr : localDateStr(new Date()),
      character: state.character,
      won: outcome === 'won',
      bossKilled: !!state.bossKilled,
      bossId: state.bossId,
      bossFormId: state.bossForm.formId,
      kills: state.kills,
      time: Math.floor(state.time),
      level: state.level,
      score: state.daily.active ? state.daily.score : 0,
      ruleName: dRule ? dRule.name : '',
      // ROUND 5.7b: hard-layer marker for the share card
      hard: !!(state.daily.active && state.daily.hard),
      hardRuleName: hRule ? hRule.name : '',
      tier: state.daily.active ? (state.daily.tier || 0) : 0
    };
    refreshShareCard();
    updateDailyMenuUi();
    if (!elEndDailySlot) return;
    var html = '';
    if (state.daily.active) {
      var pd = profile.daily || { bestScore: 0, streak: 0, hardBestScore: 0 };
      var parts = [];
      if (outcome === 'won') parts.push('通关 +' + DAILY_SCORE_CLEAR);
      parts.push('击杀 ' + state.kills + '×' + DAILY_SCORE_PER_KILL);
      parts.push('存活 ' + Math.floor(state.time) + 's×' + DAILY_SCORE_PER_SEC);
      if (state.bossKilled) parts.push('Boss 击杀 +' + DAILY_SCORE_BOSS);
      // ROUND 5.7b: hard runs show the multiplier step explicitly
      if (state.daily.hard) parts.push('加码 ×' + DAILY_HARD_SCORE_MUL + '（基础 ' + state.daily.scoreBase + '）');
      var rewardLine;
      if (state.daily.rewardState === 'granted') {
        rewardLine = '每日奖励：避障银行 +' + state.daily.rewardSec + ' 秒已入账（今日首局）';
      } else if (state.daily.rewardState === 'capped') {
        rewardLine = '每日奖励：避障银行已满 ' + DODGE_BANK_MAX + ' 秒，本次实际入账 +0 秒';
      } else {
        rewardLine = '今日奖励已领取（每日限一次）';
      }
      var isRecord = state.daily.hard ? state.daily.isHardBest : state.daily.isBest;
      html += '<div class="daily-settle" data-daily-settle="true">' +
        '<div class="daily-settle-head">每日挑战 · ' + (dRule ? dRule.name : '') +
          (state.daily.hard ? ' <span class="daily-hard-tag">加码 · 再叠『' + (hRule ? hRule.name : '') + '』</span>' : '') +
          (isRecord ? ' <span class="daily-best-tag">新纪录！</span>' : '') + '</div>' +
        '<div class="daily-settle-score">' + state.daily.score + ' 分</div>' +
        '<div class="daily-settle-parts">' + parts.join(' · ') + '</div>' +
        '<div class="daily-settle-meta">最高分 ' + (pd.bestScore || 0) +
          ((pd.hardBestScore || 0) > 0 ? ' · 加码最高 ' + pd.hardBestScore : '') +
          ' · 连打 ' + (pd.streak || 0) + ' 天</div>' +
        '<div class="daily-settle-reward" data-daily-reward="' + state.daily.rewardSec + '">' + rewardLine + '</div>' +
      '</div>';
    }
    // ROUND 5.9 note: the segment-opening announcement and the daily-task
    // progress summary are rendered in the discoveries section of
    // showEndScreen instead — this slot stays daily-challenge-only so a
    // normal-mode settlement leaves it hidden (W19e invariant).
    if (newMilestones && newMilestones.length) {
      for (var nmi = 0; nmi < newMilestones.length; nmi++) {
        html += '<div class="codex-ms-earned" data-milestone="' + newMilestones[nmi].id + '">图鉴里程碑达成：称号『' +
          newMilestones[nmi].title + '』（分享卡已换' + newMilestones[nmi].frameName + '）</div>';
      }
    }
    if (html) {
      elEndDailySlot.innerHTML = html;
      elEndDailySlot.classList.remove('hidden');
    } else {
      elEndDailySlot.innerHTML = '';
      elEndDailySlot.classList.add('hidden');
    }
  }

  function enterEndPhase(outcome) {
    if (state.runSettled) return;
    state.runSettled = true;
    state.phase = outcome; // 'won' | 'dead'
    cancelFurnacePulses();
    cancelOwlGroup(findStepOwl());
    cancelLizardGaze(findShadeLizard(), 'end');
    cancelAntelopeStamp(findWindAntelope(), 'end');
    state.director.pendingBossPoint = null;
    if (state.bossId === 'loom_spider') {
      for (var si = 0; si < enemyPool.count; si++) {
        var spider = enemyPool.items[si].spider;
        if (spider) spider.bands = null;
      }
    }
    state.dodge.active = false;
    if (state.teachDash.phase === 'prompt') resolveTeachDashLesson('ended'); // ROUND 5.6b (Codex #5)
    clearSlowMo();
    hideQualBanner();
    if (stageWrap) {
      var strayFlies = stageWrap.querySelectorAll('.fly-buff-icon');
      for (var sfi = 0; sfi < strayFlies.length; sfi++) {
        if (strayFlies[sfi].parentNode) strayFlies[sfi].parentNode.removeChild(strayFlies[sfi]);
      }
    }
    clampOutOfRunDodgeBank();
    clearAllInputAndStop(false);
    elDraftOverlay.classList.add('hidden');
    if (elReviveOverlay) elReviveOverlay.classList.add('hidden');
    elEndOverlay.classList.remove('hidden');

    // Compute run gem payout, increment completedRuns (+1 settled run, win or loss) & mastery (+1), flush codex & persist profile
    state.endGemsBase = Math.max(10, Math.floor(state.runGemsCollected + state.kills * 0.5 + (outcome === 'won' ? 50 : 0)));
    // ROUND 5.7/5.8 rule 'greed': settlement gem payout x1.5 (daily rule or run mutator)
    var dailyModsG = getActiveRuleMods();
    if (dailyModsG && dailyModsG.payoutMul) {
      state.endGemsBase = Math.floor(state.endGemsBase * dailyModsG.payoutMul);
    }
    state.endGemsFinal = state.endGemsBase;
    state.doubleAdUsed = false;
    profile.completedRuns = (profile.completedRuns || 0) + 1;
    profile.totalGems += state.endGemsBase;
    profile.mastery[state.character] = (profile.mastery[state.character] || 0) + 1;
    flushRunCodexToProfile(outcome);
    // ROUND 5.9: collection pacing settlement. Clears / R3 clears count
    // NORMAL-mode wins on natural runs only (daily and harness runs never
    // farm segment gates). Segment openings are detected against the
    // run-start snapshot and announced once (segAnnounced watermark).
    if (state.forcedRunIndex === null) {
      if (!profile.collection) profile.collection = { clears: 0, r3Chars: {}, segAnnounced: 1 };
      if (outcome === 'won' && !state.daily.active) {
        profile.collection.clears = (profile.collection.clears || 0) + 1;
        if (state.runIndex >= 3) {
          if (!profile.collection.r3Chars) profile.collection.r3Chars = {};
          profile.collection.r3Chars[state.character] = true;
        }
      }
      var segAfter = getUnlockedSegment();
      if (segAfter > state.segAtStart && segAfter > (profile.collection.segAnnounced || 1)) {
        state.segOpened = segAfter;
        profile.collection.segAnnounced = segAfter;
      }
      // Pity valve bookkeeping: settled paced runs age every undiscovered
      // rare in an unlocked segment by one miss; obtained rares reset.
      if (state.pacingFx) {
        if (!profile.pity) profile.pity = { rareMiss: {} };
        if (!profile.pity.rareMiss) profile.pity.rareMiss = {};
        for (var prm = 0; prm < RARE_BUFFS.length; prm++) {
          var prId = RARE_BUFFS[prm].id;
          if (profile.codex.buffs[prId] && profile.codex.buffs[prId].got) {
            if (profile.pity.rareMiss[prId]) profile.pity.rareMiss[prId] = 0;
          } else if (poolSegmentOf('buff', prId) <= state.poolSegment) {
            // Age by the segment active DURING this run (the run-start
            // snapshot), not segAfter: a rare unlocked by this very run
            // was not available in it and must not gain a miss for it
            // (Codex round-59 finding, Low).
            profile.pity.rareMiss[prId] = Math.min(99, (profile.pity.rareMiss[prId] || 0) + 1);
          }
        }
      }
      // Daily tasks: best single-run progress of the day, any mode.
      var dt = ensureDailyTasks();
      var resCount = 0;
      for (var rck in state.runCodex.resonances) { if (state.runCodex.resonances[rck]) resCount++; }
      var taskMetrics = {
        kills: state.kills || 0,
        time: Math.floor(state.time || 0),
        gems: state.runGemsCollected || 0,
        resonance: resCount,
        drafts: state.drafts || 0,
        win: outcome === 'won' ? 1 : 0
      };
      state.tasksNewDone = [];
      for (var tix = 0; tix < dt.ids.length; tix++) {
        var tDef = DAILY_TASK_BY_ID[dt.ids[tix]];
        if (!tDef) continue;
        var tVal = taskMetrics[tDef.metric] || 0;
        if (tVal > (dt.best[tDef.id] || 0)) dt.best[tDef.id] = tVal;
        if (!dt.done[tDef.id] && (dt.best[tDef.id] || 0) >= tDef.target) {
          dt.done[tDef.id] = true;
          state.tasksNewDone.push(tDef.id);
        }
      }
      // ROUND 5.10b (3A, user ruling 2026-11-30): each task whose done
      // flag flipped at THIS settlement pays DAILY_TASK_REWARD_SEC into
      // the dodge bank. The done flag is the ledger: a task can flip
      // only once per day, so the day total is capped at +6s by
      // construction (3 tasks) with no separate counter, and a repeat
      // settlement with no new completion pays 0. creditDodgeBank
      // truncates at the bank cap; state.taskRewardSec holds the ACTUAL
      // credited seconds for the settlement line (5.7 reward precedent).
      state.taskRewardSec = 0;
      if (state.tasksNewDone.length) {
        state.taskRewardSec = creditDodgeBank(state.tasksNewDone.length * DAILY_TASK_REWARD_SEC);
      }
    }
    // ROUND 5.7: daily settlement — score / best / streak / first-run reward.
    // Reaching settlement is enough for the reward (boss kill NOT required);
    // the +10s grant lands once per local day and is truncated by the 30s
    // bank cap; state.daily.rewardSec always holds the ACTUAL credited secs.
    if (state.daily.active) {
      // ROUND 5.7b: hard runs multiply the settled score by x1.8 (the
      // base breakdown stays visible in the settlement parts line)
      var dScoreBase = (outcome === 'won' ? DAILY_SCORE_CLEAR : 0) +
        state.kills * DAILY_SCORE_PER_KILL +
        Math.floor(state.time) * DAILY_SCORE_PER_SEC +
        (state.bossKilled ? DAILY_SCORE_BOSS : 0);
      state.daily.scoreBase = dScoreBase;
      var dScore = state.daily.hard ? Math.floor(dScoreBase * DAILY_HARD_SCORE_MUL) : dScoreBase;
      state.daily.score = dScore;
      if (!profile.daily) profile.daily = { lastPlayDate: '', lastRewardDate: '', bestScore: 0, bestDate: '', streak: 0, hardBestScore: 0, hardBestDate: '' };
      var pd = profile.daily;
      if (pd.lastPlayDate !== state.daily.dateStr) {
        var dParts = state.daily.dateStr.split('-');
        var dObj = new Date(+dParts[0], (+dParts[1] || 1) - 1, +dParts[2] || 1);
        dObj.setDate(dObj.getDate() - 1);
        pd.streak = (pd.lastPlayDate === localDateStr(dObj)) ? (pd.streak || 0) + 1 : 1;
        pd.lastPlayDate = state.daily.dateStr;
      }
      // ROUND 5.7b: bests are tracked per layer — hard scores only ever
      // compete with hard scores, plain scores with plain scores
      if (state.daily.hard) {
        if (dScore > (pd.hardBestScore || 0)) {
          pd.hardBestScore = dScore;
          pd.hardBestDate = state.daily.dateStr;
          state.daily.isHardBest = true;
        }
      } else if (dScore > (pd.bestScore || 0)) {
        pd.bestScore = dScore;
        pd.bestDate = state.daily.dateStr;
        state.daily.isBest = true;
      }
      // Reward eligibility is keyed to the SETTLEMENT calendar day (Codex
      // 5.7 High): a run started before midnight but settled after it draws
      // on the new day's single grant, so one calendar day can never pay
      // the +10s twice. Score/best/streak stay keyed to the challenge date.
      var rewardDate = dailyTodayStr();
      if (pd.lastRewardDate !== rewardDate) {
        pd.lastRewardDate = rewardDate;
        var rewardRoom = Math.max(0, DODGE_BANK_MAX - profile.dodgeBank);
        var rewardWant = Math.min(DAILY_REWARD_SEC, rewardRoom);
        state.daily.rewardSec = rewardWant > 0 ? creditDodgeBank(rewardWant) : 0;
        state.daily.rewardState = state.daily.rewardSec > 0 ? 'granted' : 'capped';
      } else {
        state.daily.rewardSec = 0;
        state.daily.rewardState = 'already';
      }
    }
    // ROUND 5.8: pre-draw the NEXT normal run's mutator right here at
    // settlement (excluding this run's) and persist it — the settlement
    // preview and the actual next run are one and the same draw.
    state.nextMutatorPreviewId = '';
    // Forced harness runs never pre-draw (Codex 5.8 High): a calibration
    // run must not overwrite the player's saved next-run preview.
    if (!state.daily.active && state.forcedRunIndex === null && state.runMutator.ruleId && !isMutatorSuppressed()) {
      if (!profile.mutator) profile.mutator = { lastId: '', nextId: '' };
      // ROUND 5.8b: the pre-draw is judged by the TARGET run's index
      // (state.runIndex + 1 — the run this preview will be consumed by),
      // not by the run that just settled. A settled natural run has
      // runIndex>=1, so the target is >=2 and the first-run exclusion
      // never fires here in practice; the parameter keeps the rule
      // formally correct if a target of 1 ever arises.
      state.nextMutatorPreviewId = drawMutatorRule(state.runMutator.ruleId, state.runIndex + 1);
      profile.mutator.nextId = state.nextMutatorPreviewId;
    }
    state.nextBossPreview = null;
    if (state.naturalBossDraw) {
      state.nextBossPreview = drawBoss(state.bossId, profile.bossForm.lastId);
      writeNextBossPreview(profile, state.nextBossPreview);
    }
    // ROUND 5.7 Codex B: award milestone titles from the flushed codex
    var newMilestones = checkCodexMilestones();
    saveProfile(profile);
    updateCodexEntryBadge();
    updateMasteryCardsUi();
    updateStartLegacyUi();
    renderSettlementDiscoveries();
    renderDailySettlement(newMilestones, outcome); // ROUND 5.7
    renderMutatorSettlement(); // ROUND 5.8
    renderLegacySelector();
    renderLegacyTeachHint(); // ROUND 5.10d: settlement-only teaching hint

    elEndPanel.classList.toggle('end-win', outcome === 'won');
    elEndPanel.classList.toggle('end-dead', outcome === 'dead');
    elEndTitle.textContent = outcome === 'won' ? '防线守稳 · 胜利' : '防线失守';
    elEndSubtitle.textContent = outcome === 'won'
      ? (state.bossKilled ? '提前击溃' + BOSS_BY_ID[state.bossId].name + '！' : '成功撑满 180 秒高密度潮汐！')
      : '调整构筑节奏，再来一局撕开包围网';

    elResTime.textContent = formatClock(state.time) + ' (' + Math.floor(state.time) + 's)';
    elResKills.textContent = String(state.kills);
    elResLevel.textContent = 'Lv. ' + state.level;
    if (elResGems) elResGems.textContent = String(state.endGemsFinal);
    if (elResGemsBadge) elResGemsBadge.classList.add('hidden');
    if (elResTotalGems) elResTotalGems.textContent = '档案总晶片：' + profile.totalGems;
    updateHudDom();
    updateAdGuardUi();
    updateRunBadge();
    // ROUND 5.8: the settled run's mutator stops applying here (payout and
    // settlement rendering above already read it); the next run re-draws.
    state.runMutator.ruleId = '';
  }

  // ROUND 5.8: settlement block — this run's mutator + the next-run preview
  // ROUND 5.10: the same block also carries the boss-form preview line.
  function renderMutatorSettlement() {
    if (!elEndMutatorSlot) return;
    var html = '';
    if (!state.daily.active && state.runMutator.ruleId) {
      var cur = DAILY_RULE_BY_ID[state.runMutator.ruleId];
      var nxt = state.nextMutatorPreviewId ? DAILY_RULE_BY_ID[state.nextMutatorPreviewId] : null;
      if (cur) {
        html = '<div class="mutator-settle" data-mutator-settle="true">' +
          '<div class="mutator-settle-cur">本局变异：' + cur.name + ' · ' + cur.desc + '</div>' +
          (nxt ? '<div class="mutator-settle-next" data-next-mutator="' + nxt.id + '">下一局预告：' + nxt.name +
            ' <span class="mutator-settle-next-desc">' + nxt.desc + '</span></div>' : '') +
          '</div>';
      }
    }
    var curBoss = describeBoss(state.bossId, state.bossForm.formId);
    var next = state.nextBossPreview;
    html += '<div class="mutator-settle" ' + (next ? 'data-boss-form-settle' : 'data-boss-form-current') + '="true">' +
      '<div class="mutator-settle-cur">' + (state.bossEvent.entranceAt < 0 ? '本局目标：' : '本局 Boss：') + curBoss.label + '</div>';
    if (next) {
      var nextBoss = describeBoss(next.bossId, next.formId);
      var formAttr = next.formId ? ' data-next-boss-form="' + next.formId + '"' : '';
      html += '<div class="mutator-settle-next" data-next-boss-id="' + next.bossId + '"' + formAttr +
        '>下一局 Boss 预告：' + nextBoss.label +
        ' <span class="mutator-settle-next-desc">' + nextBoss.counterTip + '</span></div>';
    }
    html += '</div>';
    elEndMutatorSlot.innerHTML = html;
    elEndMutatorSlot.classList.remove('hidden');
  }

  // =========================================================================
  // 16. INPUT EVENTS (Tap-to-Move Core + Keyboard + Buttons, SLICE-ORDER)
  // =========================================================================
  function clientToLogical(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / (rect.width || 1)) * W,
      y: ((clientY - rect.top) / (rect.height || 1)) * H
    };
  }

  canvas.addEventListener('pointerdown', function (e) {
    if (state.phase !== 'playing') return;
    if (performance.now() < state.input.swallowUntilMs) return;
    // Action cluster (dash + auto-dodge) is a strict dead zone for tap-to-move (ROUND51 §3.1)
    if (isPointInActionCluster(e.clientX, e.clientY)) return;
    // First pointer only: ignore additional simultaneous touches
    if (state.input.pointerId !== null && e.pointerId !== state.input.pointerId) return;

    var pt = clientToLogical(e.clientX, e.clientY);
    state.input.pointerId = e.pointerId;
    state.input.pointerDown = true;
    state.input.downX = pt.x;
    state.input.downY = pt.y;
    state.input.isHoldingDrag = false;

    // Tap within 28px of player = emergency stop (clear target & immediate halt)
    var distToPlayer = Math.hypot(pt.x - state.player.x, pt.y - state.player.y);
    if (distToPlayer <= TAP_CTRL.stopTapRadius) {
      state.input.emergencyStopGesture = true;
      clearTargetAndStopOnly(true);
    } else {
      // Zero-disambiguation: set world target + marker + facing snap on the same frame
      state.input.emergencyStopGesture = false;
      setMoveTarget(pt.x, pt.y, true);
    }
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  });

  function handlePointerMove(e) {
    if (state.phase !== 'playing') return;
    if (!state.input.pointerDown) return;
    if (state.input.pointerId === null || e.pointerId !== state.input.pointerId) return;
    if (state.input.emergencyStopGesture) return;
    if (performance.now() < state.input.swallowUntilMs) return;

    var pt = clientToLogical(e.clientX, e.clientY);
    if (!state.input.isHoldingDrag) {
      if (Math.hypot(pt.x - state.input.downX, pt.y - state.input.downY) >= TAP_CTRL.dragStartDist) {
        state.input.isHoldingDrag = true;
      }
    }
    if (state.input.isHoldingDrag) {
      // Hold-drag target follow with -64px vertical offset to avoid finger
      // occlusion. Bottom-edge fade (ROUND 5.9 addendum, player report
      // "corner gems unreachable"): the offset scales by
      // clamp((H - pt.y)/64, 0, 1) — full -64 while the finger is at
      // pt.y <= H-64 (896, feel unchanged), fading to 0 at pt.y = H so a
      // drag can target the bottom corners; without the fade the target
      // capped at y=896 and gems landing at y>942 sat permanently outside
      // the 46px pickup radius. Input layer only — no sim change.
      var dragFade = Math.max(0, Math.min(1, (H - pt.y) / 64));
      setMoveTarget(pt.x, pt.y + TAP_CTRL.dragOffsetY * dragFade, false);
    }
  }

  function handlePointerEnd(e) {
    if (state.input.pointerId === null || e.pointerId !== state.input.pointerId) return;
    state.input.pointerId = null;
    state.input.pointerDown = false;
    state.input.isHoldingDrag = false;
    state.input.emergencyStopGesture = false;
    // Release preserves target so player continues to Arrive at the target point
  }

  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', handlePointerEnd);
  window.addEventListener('pointercancel', handlePointerEnd);

  window.addEventListener('keydown', function (e) {
    if (state.phase === 'draft' || performance.now() < state.input.swallowUntilMs) return;
    state.input.keys[e.code] = true;
  });

  window.addEventListener('keyup', function (e) {
    state.input.keys[e.code] = false;
  });

  // Draft overlay non-card-body swallow guard (ROUND3-ORDER §2 & §3)
  if (elDraftOverlay) {
    var swallowDraftOverlayEvent = function (e) {
      if (state.phase !== 'draft') return;
      e.stopPropagation();
      var cardEl = e.target && e.target.closest ? e.target.closest('.draft-card') : null;
      var ptX = e.clientX;
      var ptY = e.clientY;
      if (e.type === 'touchstart' && e.touches && e.touches.length > 0) {
        ptX = e.touches[0].clientX;
        ptY = e.touches[0].clientY;
      }
      var hasCoords = typeof ptX === 'number' && typeof ptY === 'number' && isFinite(ptX) && isFinite(ptY) && (ptX !== 0 || ptY !== 0);
      var validDetail = e.type !== 'click' || (typeof e.detail === 'number' && e.detail > 0);
      var hitCardBody = !!(cardEl && hasCoords && validDetail && isPointInsideRect(ptX, ptY, cardEl.getBoundingClientRect()));
      if (!hitCardBody && (e.type === 'pointerdown' || e.type === 'pointerup')) {
        draftGuard.armedPressCard = null;
      }
      if (!hitCardBody || !isDraftInteractive(performance.now())) {
        if (e.type === 'pointerdown' || e.type === 'click') {
          draftGuard.swallowedClicks++;
        }
        if (e.cancelable) e.preventDefault();
      }
    };
    elDraftOverlay.addEventListener('pointerdown', swallowDraftOverlayEvent);
    elDraftOverlay.addEventListener('pointermove', swallowDraftOverlayEvent);
    elDraftOverlay.addEventListener('pointerup', swallowDraftOverlayEvent);
    elDraftOverlay.addEventListener('mousedown', swallowDraftOverlayEvent);
    elDraftOverlay.addEventListener('mouseup', swallowDraftOverlayEvent);
    elDraftOverlay.addEventListener('click', swallowDraftOverlayEvent);
    elDraftOverlay.addEventListener('touchstart', swallowDraftOverlayEvent, { passive: false });
  }

  for (var ci = 0; ci < elCharCards.length; ci++) {
    (function (card) {
      card.addEventListener('click', function () {
        openCharDetailCard(card.dataset.char);
      });
    })(elCharCards[ci]);
  }

  if (elCharBackBtn) {
    elCharBackBtn.addEventListener('click', function () {
      closeCharDetailCard();
    });
  }

  if (elCharConfirmBtn) {
    elCharConfirmBtn.addEventListener('click', function () {
      var targetChar = detailOpenCharId || state.character;
      selectCharacterInternal(targetChar);
      closeCharDetailCard();
      startRun();
    });
  }

  elStartBtn.addEventListener('click', function () {
    startRun();
  });

  // ROUND 5.7: daily challenge entry (character already picked on the menu)
  if (elDailyBtn) {
    elDailyBtn.addEventListener('click', function () {
      pendingDaily = true;
      startRun();
    });
  }

  // ROUND 5.7b: hard-layer toggle on the daily entry (pre-run choice,
  // default off; only flips the menu selection, never starts a run)
  if (elDailyHardBtn) {
    elDailyHardBtn.addEventListener('click', function () {
      dailyHardSelected = !dailyHardSelected;
      updateDailyMenuUi();
    });
  }

  // ROUND 5.7: share card — generate + preview (web: long-press/download;
  // WeChat: the wx.onShareAppMessage handler registered at boot uses it)
  if (elEndShareBtn) {
    elEndShareBtn.addEventListener('click', function () {
      var url = refreshShareCard();
      if (url && elShareImg && elShareOverlay) {
        elShareImg.src = url;
        elShareOverlay.classList.remove('hidden');
      }
    });
  }
  if (elShareCloseBtn && elShareOverlay) {
    elShareCloseBtn.addEventListener('click', function () {
      elShareOverlay.classList.add('hidden');
    });
  }
  if (elShareOverlay) {
    elShareOverlay.addEventListener('click', function (e) {
      if (e.target === elShareOverlay) elShareOverlay.classList.add('hidden');
    });
  }

  // ROUND54: manual re-open of the onboarding guide from the start screen
  if (elStartOnboardingBtn) {
    elStartOnboardingBtn.addEventListener('click', function () {
      openOnboarding('manual');
    });
  }

  if (elOnboardingOkBtn) {
    elOnboardingOkBtn.addEventListener('click', function () {
      closeOnboarding();
    });
  }

  if (elOnboardingOverlay) {
    // Tap on the dimmed blank area closes; taps on the panel itself do not
    elOnboardingOverlay.addEventListener('click', function (e) {
      if (e.target === elOnboardingOverlay) closeOnboarding();
    });
  }

  if (elRestartSameCharBtn) {
    elRestartSameCharBtn.addEventListener('click', function () {
      if (state.phase !== 'dead' && state.phase !== 'won') return;
      var sameChar = CHARACTERS[state.character]
        ? state.character
        : ((profile.lastChar && CHARACTERS[profile.lastChar]) ? profile.lastChar : CHAR_IDS[0]);
      selectCharacterInternal(sameChar);
      startRun();
    });
  }

  elRestartBtn.addEventListener('click', function () {
    elEndOverlay.classList.add('hidden');
    elStartOverlay.classList.remove('hidden');
    state.phase = 'ready';
    clampOutOfRunDodgeBank();
    var homeCharId = (profile.lastChar && CHARACTERS[profile.lastChar])
      ? profile.lastChar
      : (CHARACTERS[state.character] ? state.character : CHAR_IDS[0]);
    selectCharacterInternal(homeCharId);
    updateRunBadge();
    updateDodgeUi();
    updateMasteryCardsUi();
    updateStartLegacyUi();
    updateCodexEntryBadge();
    updateDashUi();
  });

  if (elStartCodexBtn) {
    elStartCodexBtn.addEventListener('click', function () {
      openCodexPanel();
    });
  }

  if (elCodexCloseBtn) {
    elCodexCloseBtn.addEventListener('click', function () {
      closeCodexPanel();
    });
  }

  if (elCodexOverlay) {
    elCodexOverlay.addEventListener('click', function (e) {
      if (e.target === elCodexOverlay) {
        closeCodexPanel();
      }
    });
  }

  if (elCodexTabs) {
    elCodexTabs.addEventListener('click', function (e) {
      var target = e.target && e.target.closest ? e.target.closest('.codex-tab') : null;
      if (target && target.dataset.codexTab) {
        renderCodexPanel(target.dataset.codexTab);
      }
    });
  }

  if (elLegacySkipBtn) {
    elLegacySkipBtn.addEventListener('click', function () {
      selectLegacySlot(null);
    });
  }

  // ROUND 5.10d: picker page open/close (selection itself stays in
  // selectLegacySlot; picking a row closes the page back to settlement)
  if (elLegacyChangeBtn) {
    elLegacyChangeBtn.addEventListener('click', function () {
      openLegacyPicker();
    });
  }

  if (elLegacyCloseBtn) {
    elLegacyCloseBtn.addEventListener('click', function () {
      closeLegacyPicker();
    });
  }

  if (elLegacyOverlay) {
    elLegacyOverlay.addEventListener('click', function (e) {
      if (e.target === elLegacyOverlay) {
        closeLegacyPicker();
      }
    });
  }

  // ROUND 5.10d: save reset — two-tap inline confirm (3s window, no modal).
  // Deletes the save keys and reloads into a genuinely new account. NOTE:
  // the debug resetProfile hook deliberately MARKS teaching as seen
  // (harness semantics); this UI path must do the opposite — a fresh
  // profile with every teaching unseen — so it removes ONBOARDING_KEY too
  // and never calls the hook.
  var saveResetArmTimer = 0;
  function disarmSaveReset() {
    if (saveResetArmTimer) { clearTimeout(saveResetArmTimer); saveResetArmTimer = 0; }
    if (elStartResetBtn) {
      elStartResetBtn.classList.remove('is-armed');
      elStartResetBtn.textContent = '重置存档（重新开始）';
    }
  }
  if (elStartResetBtn) {
    elStartResetBtn.addEventListener('click', function () {
      if (!saveResetArmTimer) {
        elStartResetBtn.classList.add('is-armed');
        elStartResetBtn.textContent = '再点一次确认重置';
        saveResetArmTimer = setTimeout(disarmSaveReset, 3000);
        return;
      }
      clearTimeout(saveResetArmTimer);
      saveResetArmTimer = 0;
      try {
        window.localStorage.removeItem(PROFILE_KEY);
        window.localStorage.removeItem(META_KEY);
        window.localStorage.removeItem(CODEX_LEGACY_KEY);
        window.localStorage.removeItem(ONBOARDING_KEY);
      } catch (e) {}
      window.location.reload();
    });
  }

  if (elStartAdDodgeBtn) {
    elStartAdDodgeBtn.addEventListener('click', function () {
      triggerStartDodgeAd();
    });
  }

  if (elDodgeBtn) {
    elDodgeBtn.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
    });
    elDodgeBtn.addEventListener('touchstart', function (e) {
      e.stopPropagation();
    }, { passive: true });
    elDodgeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleInGameDodge();
    });
  }

  if (elDashBtn) {
    var lastDashPointerDownMs = -1e9;
    var stopDashProp = function (e) { e.stopPropagation(); };
    elDashBtn.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      lastDashPointerDownMs = performance.now();
      triggerDash();
    });
    elDashBtn.addEventListener('pointermove', stopDashProp);
    elDashBtn.addEventListener('pointerup', stopDashProp);
    elDashBtn.addEventListener('mousedown', stopDashProp);
    elDashBtn.addEventListener('touchstart', stopDashProp, { passive: true });
    elDashBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (performance.now() - lastDashPointerDownMs > 400) {
        triggerDash();
      }
    });
  }

  if (elStartDashSideBtn) {
    elStartDashSideBtn.addEventListener('click', function () {
      toggleDashSide();
    });
  }

  if (elAdCloseBtn) {
    elAdCloseBtn.addEventListener('click', function () {
      if (adRuntime.open && adRuntime.completedReady) {
        finishRewardedAd(true);
      }
    });
  }

  if (elAdAbandonBtn) {
    elAdAbandonBtn.addEventListener('click', function () {
      if (adRuntime.open) {
        finishRewardedAd(false);
      }
    });
  }

  if (elReviveAdBtn) {
    elReviveAdBtn.addEventListener('click', function () {
      if (state.phase !== 'revive') return;
      var ag = ensureAdGuardToday();
      if (ag.reviveCount >= AD_DAILY_REVIVE_MAX || getGlobalAdCooldownRemMs() > 0) {
        updateAdGuardUi();
        return;
      }
      showRewardedAd('ad_revive').then(function (res) {
        if (res && res.completed) {
          recordAdCompleted('ad_revive');
          executeRevive();
        } else {
          declineRevive();
        }
      });
    });
  }

  if (elReviveDeclineBtn) {
    elReviveDeclineBtn.addEventListener('click', function () {
      declineRevive();
    });
  }

  if (elEndDoubleBtn) {
    elEndDoubleBtn.addEventListener('click', function () {
      if ((state.phase !== 'dead' && state.phase !== 'won') || state.doubleAdUsed) return;
      var ag = ensureAdGuardToday();
      if (state.exemptionRunIndex < AD_NEWBIE_DOUBLE_MIN_RUN || ag.doubleCount >= AD_DAILY_DOUBLE_MAX || getGlobalAdCooldownRemMs() > 0) {
        updateAdGuardUi();
        return;
      }
      showRewardedAd('ad_double').then(function (res) {
        if (res && res.completed && !state.doubleAdUsed) {
          state.doubleAdUsed = true;
          recordAdCompleted('ad_double');
          state.endGemsFinal = state.endGemsBase * 2;
          profile.totalGems += state.endGemsBase;
          saveProfile(profile);
          if (elResGems) elResGems.textContent = String(state.endGemsFinal);
          if (elResGemsBadge) elResGemsBadge.classList.remove('hidden');
          if (elResTotalGems) elResTotalGems.textContent = '档案总晶片：' + profile.totalGems;
          updateAdGuardUi();
        }
      });
    });
  }

  elMuteBtn.addEventListener('click', function () {
    var m = AudioEngine.setMuted(!AudioEngine.isMuted());
    elMuteBtn.textContent = m ? '音乐：关' : '音乐：开';
    elMuteBtn.classList.toggle('muted', m);
  });

  if (elVfxBtn) {
    elVfxBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      cycleVfxLevel();
    });
  }

  if (elStartVfxBtn) {
    elStartVfxBtn.addEventListener('click', function () {
      cycleVfxLevel();
    });
  }

  // =========================================================================
  // 17. MAIN LOOP (Fixed 1/60 Accumulator + rAF, §1)
  // =========================================================================
  var lastFrameMs = performance.now();
  var accumulator = 0;
  var hudAccum = 0;

  function mainLoop(nowMs) {
    var rawFrameMs = Math.max(0.5, nowMs - lastFrameMs);
    lastFrameMs = nowMs;

    // Perf telemetry
    state.perf.smoothDt = state.perf.smoothDt * 0.88 + rawFrameMs * 0.12;
    state.perf.frameMs = Number(state.perf.smoothDt.toFixed(2));
    state.perf.fps = Number((1000 / Math.max(1, state.perf.smoothDt)).toFixed(1));

    var clampedSec = Math.min(rawFrameMs / 1000, FIXED_DT * 4);
    // Slow-mo prorating (ROUND52 fix3, Codex re-review): the accumulator feed is
    // computed from the slow-mo window bounds BEFORE the presentation sync can
    // clear them, prorated by the overlap between this frame's clamped interval
    // [nowMs - clampedMs, nowMs] and the window [slowMoStartMs, slowMoExpiresAtMs].
    // A frame straddling the deadline therefore advances sim time by
    // (delta - overlap) * 1 + overlap * slowMoScale instead of a whole-frame
    // sampled scale. stepSimulation(FIXED_DT) stays 100% untouched.
    var clampedMs = clampedSec * 1000;
    var feedMs = clampedMs;
    if (state.phase === 'playing' && !state.adPaused && state.juice.slowMoStartMs > 0 && state.juice.slowMoExpiresAtMs > state.juice.slowMoStartMs) {
      var overlapMs = Math.max(0, Math.min(nowMs, state.juice.slowMoExpiresAtMs) - Math.max(nowMs - clampedMs, state.juice.slowMoStartMs));
      if (overlapMs > 0) {
        feedMs = (clampedMs - overlapMs) + overlapMs * state.juice.slowMoScale;
      }
    }
    state.juice.lastFrameFeedMs = feedMs;
    // Presentation clock: slow-mo & qualitative banner expire on wall-clock deadlines regardless of phase
    // so drafts/ad-pauses never freeze them and stepSimulation(FIXED_DT) stays 100% untouched (ROUND52 §2).
    syncPresentationTimers(performance.now());
    updateTeachToasts(performance.now()); // ROUND 5.6c: teach toast queue tick
    // Expired-window cleanup (ROUND52 fix4): only here, after this frame's
    // prorated feed has been computed from the bounds, may they be cleared.
    if (state.juice.slowMoExpiresAtMs > 0 && nowMs >= state.juice.slowMoExpiresAtMs) {
      clearSlowMo();
    }
    var scale = getEffectiveTimeScale();
    accumulator += (feedMs / 1000) * state.timeScale;

    // Max 4 steps per frame at 1x speed (§1); allow higher steps when debug timeScale > 1
    var maxSteps = scale > 1 ? Math.min(96, Math.ceil(4 * scale)) : 4;
    var steps = 0;
    while (accumulator >= FIXED_DT && steps < maxSteps) {
      accumulator -= FIXED_DT;
      tweenClockMs += FIXED_DT * 1000;
      tweenGroup.update(tweenClockMs);
      stepSimulation(FIXED_DT);
      steps++;
    }
    if (steps >= maxSteps && accumulator > FIXED_DT * 2) {
      accumulator = 0;
    }

    // Keep UI tweens alive during draft/ready
    if (state.phase !== 'playing') {
      tweenClockMs += Math.min(rawFrameMs, 50);
      tweenGroup.update(tweenClockMs);
    }
    if (state.phase === 'draft' && draftGuard.active) {
      draftGuard.fallbackFrameSeq++;
      updateDraftGuardUi(performance.now());
    }

    // ROUND 5.6c recheck fix: post-step reconcile — if this frame's sim just
    // raised a banner / draft / revive, a toast shown moments ago (pre-step
    // tick) is hidden again before it can paint alongside.
    updateTeachToasts(performance.now());

    render();

    hudAccum += rawFrameMs;
    if (state.hudDirty || hudAccum >= 90) {
      hudAccum = 0;
      updateHudDom();
      if (state.phase !== 'playing') updateAdGuardUi();
    } else if (state.phase === 'playing' && (
      state.dash.dashing ||
      state.dash.cooldownLeft > 0 ||
      nowMs < state.dash.readyPulseUntilMs ||
      nowMs < state.dash.pressedUntilMs
    )) {
      updateDashUi();
    }

    window.requestAnimationFrame(mainLoop);
  }

  // =========================================================================
  // 18. DEBUG & VERIFICATION CONTRACT — window.__g03 (§9 & §11.3, EXACT)
  // =========================================================================
  function getEnemiesByType() {
    var counts = {
      chaser: 0, dog: 0, charger: 0, spitter: 0,
      splitter: 0, priest: 0, bomber: 0, elite: 0, boss: 0,
      shieldbearer: 0, orbiter: 0, blinker: 0, broodmother: 0, burrower: 0, anchor: 0,
      kiter: 0, runner: 0, miner: 0
    };
    for (var i = 0; i < enemyPool.count; i++) {
      var t = enemyPool.items[i].type;
      if (counts[t] !== undefined) counts[t]++;
    }
    return counts;
  }

  function getDeployablesSummary() {
    var turrets = 0, trees = 0, treeStageMax = 0, fruits = 0, buildings = 0;
    for (var i = 0; i < deployPool.count; i++) {
      var d = deployPool.items[i];
      if (d.kind === 'turret') turrets++;
      else if (d.kind === 'tree') {
        trees++;
        if (d.stage > treeStageMax) treeStageMax = d.stage;
      } else if (d.hp > 0) {
        buildings++;
      }
    }
    for (var j = 0; j < gemPool.count; j++) {
      if (gemPool.items[j].kind === 'fruit') fruits++;
    }
    return {
      turrets: turrets,
      turretShots: state.deployStats.turretShots,
      trees: trees,
      treeStageMax: treeStageMax,
      fruits: fruits,
      buildings: buildings,
      mines: minePool.count,
      springs: springPool.count,
      minions: minionPool.count
    };
  }

  function resolveBuffId(idOrName) {
    if (BUFF_BY_ID[idOrName]) return idOrName;
    if (BUFF_BY_NAME[idOrName]) return BUFF_BY_NAME[idOrName].id;
    return null;
  }

  function resolveOptionId(idOrName) {
    if (WEAPON_BY_ID[idOrName]) return idOrName;
    if (BUFF_BY_ID[idOrName]) return idOrName;
    if (BUFF_BY_NAME[idOrName]) return BUFF_BY_NAME[idOrName].id;
    if (WEAPON_BY_NAME[idOrName]) return WEAPON_BY_NAME[idOrName].id;
    return null;
  }

  window.__g03 = {
    describeBoss: describeBoss,
    readNextBossPreview: function () { return readNextBossPreview(profile); },
    selectCharacter: function (id) {
      return selectCharacterInternal(id);
    },
    start: function () {
      startRun();
      return true;
    },
    state: function () {
      var ne = findNearestEnemy(state.player.x, state.player.y, 1e6);
      var buffsCopy = {};
      var bKeys = Object.keys(state.buffs);
      for (var i = 0; i < bKeys.length; i++) {
        buffsCopy[bKeys[i]] = state.buffs[bKeys[i]];
      }
      var weaponsCopy = {};
      var wKeys = Object.keys(state.weapons);
      for (var wi2 = 0; wi2 < wKeys.length; wi2++) {
        var wk = wKeys[wi2];
        if (state.weapons[wk] && state.weapons[wk].stacks > 0) {
          weaponsCopy[wk] = {
            stacks: state.weapons[wk].stacks,
            affix: state.weapons[wk].affix || null
          };
        }
      }
      var dmgByWeaponCopy = {};
      var dKeys = Object.keys(state.weaponFx.dmgByWeapon);
      for (var di2 = 0; di2 < dKeys.length; di2++) {
        dmgByWeaponCopy[dKeys[di2]] = state.weaponFx.dmgByWeapon[dKeys[di2]];
      }
      var strongestLiving = findStrongestLivingEnemy();
      var st = state.stats;
      var awakeningsCopy = {};
      var awKeys = Object.keys(state.awakenings);
      for (var awi3 = 0; awi3 < awKeys.length; awi3++) {
        if (state.awakenings[awKeys[awi3]]) awakeningsCopy[awKeys[awi3]] = true;
      }
      var resonancesCopy = {};
      for (var rsi3 = 0; rsi3 < RESONANCES.length; rsi3++) {
        var rsid3 = RESONANCES[rsi3].id;
        resonancesCopy[rsid3] = !!state.resonances[rsid3];
      }
      var rareBuffsCopy = {};
      for (var rbi3 = 0; rbi3 < RARE_BUFFS.length; rbi3++) {
        var rbid3 = RARE_BUFFS[rbi3].id;
        rareBuffsCopy[rbid3] = (state.buffs[rbid3] || 0) > 0;
      }
      var familyStacksCopy = computeFamilyStacks();
      syncPresentationTimers(performance.now());
      return {
        phase: state.phase,
        runIndex: state.runIndex,
        character: state.character,
        time: Number(state.time.toFixed(3)),
        hp: Number(state.player.hp.toFixed(2)),
        maxHp: Number(state.player.maxHp.toFixed(2)),
        shield: Number((state.player.shield || 0).toFixed(2)),
        level: state.level,
        xp: Math.floor(state.xp),
        xpNext: state.xpNext,
        kills: state.kills,
        runGemsCollected: state.runGemsCollected,
        drafts: state.drafts,
        pendingDrafts: state.pendingDrafts,
        sizeSteps: getSizeSteps(),
        radius: state.player.radius,
        player: {
          x: Number(state.player.x.toFixed(2)),
          y: Number(state.player.y.toFixed(2)),
          vx: Number(state.player.vx.toFixed(2)),
          vy: Number(state.player.vy.toFixed(2))
        },
        inputMode: state.input.mode,
        target: state.input.targetActive ? {
          x: Number(state.input.targetX.toFixed(2)),
          y: Number(state.input.targetY.toFixed(2))
        } : null,
        nearestEnemy: ne ? { x: Number(ne.x.toFixed(2)), y: Number(ne.y.toFixed(2)) } : null,
        enemies: enemyPool.count,
        enemiesByType: getEnemiesByType(),
      // ROUND 5.12a: this run's roster (null = full roster, base timetable)
      roster: state.roster ? {
        seed: state.roster.seed,
        size: state.roster.size,
        types: state.roster.types.slice(),
        debutAt: Object.assign({}, state.roster.debutAt)
      } : null,
      monsterFx: {
        runnerSpawned: state.monsterFx.runnerSpawned,
        runnerKilled: state.monsterFx.runnerKilled,
        runnerEscaped: state.monsterFx.runnerEscaped,
        minerStrikes: state.monsterFx.minerStrikes,
        minerHits: state.monsterFx.minerHits
      },
      hazardCount: hazardPool.count,
        buffs: buffsCopy,
        rareBuffs: rareBuffsCopy,
        weapons: weaponsCopy,
        awakenings: awakeningsCopy,
        resonances: resonancesCopy,
        familyStacks: familyStacksCopy,
        secondHeartUsed: !!state.rareFx.secondHeartUsed,
        rareFx: {
          quadActive: (state.buffs.rb_quad || 0) > 0,
          draftSlots: (state.buffs.rb_quad || 0) > 0 ? 4 : 3,
          greedActive: (state.buffs.rb_greed || 0) > 0,
          greedSpeedMul: (state.buffs.rb_greed || 0) > 0 ? 0.9 : 1.0,
          greedFullMapRadius: GREED_FULL_MAP_PICKUP_RADIUS,
          chainBlasts: state.rareFx.chainBlasts,
          chainMaxDepth: state.rareFx.chainMaxDepth,
          bankCapInRun: getInRunDodgeBankMax(),
          runDodgeCapInRun: getInRunDodgeRunCap(),
          secondHeartUsed: !!state.rareFx.secondHeartUsed,
          mirrorGrants: state.rareFx.mirrorGrants,
          lastMirrorBuffId: state.rareFx.lastMirrorBuffId,
          recycleProcs: state.rareFx.recycleProcs,
          recycleGems: state.rareFx.recycleGems
        },
        awakeningFx: {
          frenzyActive: !!state.awakeningFx.frenzyActive,
          frenzyTimer: Number(state.awakeningFx.frenzyTimer.toFixed(2)),
          frenzyCooldown: Number(state.awakeningFx.frenzyCooldown.toFixed(2)),
          frenzyFireAccum: Number(state.awakeningFx.frenzyFireAccum.toFixed(2)),
          motherShotCount: state.awakeningFx.motherShotCount,
          motherSplits: state.awakeningFx.motherSplits,
          decoys: decoyPool.count,
          overflowCount: state.awakeningFx.overflowCount,
          echoTriggers: state.awakeningFx.echoTriggers
        },
        resonanceFx: {
          overdriveStacks: state.resonanceFx.overdriveStacks,
          overdrivePeak: state.resonanceFx.overdrivePeak,
          phantomShots: state.resonanceFx.phantomShots,
          chainExecutions: state.resonanceFx.chainExecutions,
          stompHealed: Number((state.resonanceFx.stompHealed || 0).toFixed(2)),
          magnetShockProcs: state.resonanceFx.magnetShockProcs,
          tailwindRate: Number((state.resonanceFx.tailwindRate || 1.0).toFixed(3)),
          sapperHasteProcs: state.resonanceFx.sapperHasteProcs,
          bloodfuryHeals: state.resonanceFx.bloodfuryHeals,
          bloodfuryDmgMul: Number((state.resonanceFx.bloodfuryDmgMul || 1.0).toFixed(3)),
          tempoMarks: state.resonanceFx.tempoMarks,
          tempoInterval: Number((state.resonanceFx.tempoInterval || 3.2).toFixed(3))
        },
        bannerText: state.director.bannerText || '',
        bannerSub: state.director.bannerSub || '', // ROUND 5.6c: teach sub-line assertions
        bannerTimer: Number((state.director.bannerTimer || 0).toFixed(2)),
        acts: {
          current: state.acts.current,
          shown: state.director.actShown,
          floor: rgbString(state.acts.floor),
          grid: rgbString(state.acts.grid),
          washAlpha: Number(state.acts.wash[3].toFixed(3))
        },
        boss: (function () {
          var be = null;
          for (var bi9 = 0; bi9 < enemyPool.count; bi9++) {
            if (enemyPool.items[bi9].type === 'boss') { be = enemyPool.items[bi9]; break; }
          }
          return {
            warned: state.director.bossWarned,
            warnedAt: state.bossEvent.warnedAt,
            spawned: state.director.bossSpawned,
            alive: !!be,
            id: be ? be.bossId : state.bossId,
            hp: be ? Math.round(be.hp) : 0,
            maxHp: be ? Math.round(be.maxHp) : 0,
            phase: be ? be.bossPhase : 0,
            form: be ? be.bossForm : state.bossForm.formId,
            entranceAt: state.bossEvent.entranceAt,
            entranceSlam: state.bossEvent.entranceSlam,
            summons: state.bossEvent.summons,
            charges: state.bossEvent.charges,
            rings: state.bossEvent.rings,
            bandStrikes: state.bossEvent.bandStrikes,
            bandHits: state.bossEvent.bandHits,
            bands: be && be.spider && be.spider.bands ? Object.assign({}, be.spider.bands) : null,
            move: be && be.snail ? be.snail.move : '',
            moveRemaining: be && be.snail ? Math.max(0, be.snail.remaining) : 0,
            shellClosed: !!(be && furnaceIsClosed(be)),
            pulse: be && be.snail && be.snail.pulse ? Object.assign({ remaining: be.snail.remaining }, be.snail.pulse) : null,
            ashStrikes: state.bossEvent.ashStrikes,
            ashHits: state.bossEvent.ashHits,
            ashHpLost: state.bossEvent.ashHpLost,
            ashSkips: state.bossEvent.ashSkips,
            pressureLeaks: state.bossEvent.pressureLeaks,
            owl: be && be.owl ? Object.assign({}, be.owl) : null,
            owlStrikes: state.bossEvent.owlStrikes,
            owlHits: state.bossEvent.owlHits,
            owlHpLost: state.bossEvent.owlHpLost,
            owlCancels: state.bossEvent.owlCancels,
            lizard: be && be.lizard ? snapshotShadeLizard(be) : null,
            lizardCasts: state.bossEvent.lizardCasts,
            lizardStrikes: state.bossEvent.lizardStrikes,
            lizardHits: state.bossEvent.lizardHits,
            lizardHpLost: state.bossEvent.lizardHpLost,
            lizardFallbacks: state.bossEvent.lizardFallbacks,
            lizardSkips: state.bossEvent.lizardSkips,
            lizardCancels: state.bossEvent.lizardCancels,
            lizardLastCancelReason: state.bossEvent.lizardLastCancelReason,
            antelope: be && be.antelope ? snapshotWindAntelope(be) : null,
            antelopeCasts: state.bossEvent.antelopeCasts,
            antelopeStrikes: state.bossEvent.antelopeStrikes,
            antelopeHits: state.bossEvent.antelopeHits,
            antelopeHpLost: state.bossEvent.antelopeHpLost,
            antelopeSingleP2: state.bossEvent.antelopeSingleP2,
            antelopeSkips: state.bossEvent.antelopeSkips,
            antelopeCancels: state.bossEvent.antelopeCancels,
            antelopeLastCancelReason: state.bossEvent.antelopeLastCancelReason,
            barVisible: state.bossEvent.barVisible,
            phase2SlowMo: state.bossEvent.phase2SlowMo || 0 // ROUND 5.11
          };
        })(),
        eliteEvent: (function () {
          var aliveEv = false;
          for (var ei9 = 0; ei9 < enemyPool.count; ei9++) {
            if (enemyPool.items[ei9].eventElite) { aliveEv = true; break; }
          }
          return { done: state.director.eliteEventDone, alive: aliveEv };
        })(),
        qualCelebration: {
          active: !!state.qualBanner.active,
          icon: state.qualBanner.icon || '',
          name: state.qualBanner.name || '',
          label: state.qualBanner.label || '',
          timer: Number((state.qualBanner.timer || 0).toFixed(3)),
          maxDur: Number((state.qualBanner.maxDur || 0).toFixed(3)),
          count: state.qualBanner.count || 0,
          lastEvent: state.qualBanner.lastEvent ? JSON.parse(JSON.stringify(state.qualBanner.lastEvent)) : null
        },
        slowMo: {
          active: state.juice.slowMoExpiresAtMs > 0 && state.juice.slowMoTimer > 0,
          timer: Number((state.juice.slowMoTimer || 0).toFixed(3)),
          scale: (state.juice.slowMoExpiresAtMs > 0 && state.juice.slowMoTimer > 0) ? Number(state.juice.slowMoScale.toFixed(3)) : 1,
          effectiveTimeScale: Number(getEffectiveTimeScale().toFixed(3)),
          lastFeedMs: Number((state.juice.lastFrameFeedMs || 0).toFixed(3)),
          startMs: state.juice.slowMoStartMs || 0,
          expiresMs: state.juice.slowMoExpiresAtMs || 0
        },
        weaponFx: {
          heat: Number(state.weaponFx.heat.toFixed(3)),
          sidekickTargetDist: state.weaponFx.sidekickTargetDist,
          dmgByWeapon: dmgByWeaponCopy,
          halfmoonReturnHits: state.weaponFx.halfmoonReturnHits,
          turretRootBonus: Number(state.weaponFx.turretRootBonus.toFixed(2)),
          turretLastShotDmg: Number(state.weaponFx.turretLastShotDmg.toFixed(2)),
          moneytreeHp: Math.round(state.weaponFx.moneytreeHp),
          moneytreeFruits: state.weaponFx.moneytreeFruits,
          satelliteRadius: Number(state.weaponFx.satelliteRadius.toFixed(1)),
          duetStacks: state.weaponFx.duetStacks,
          voltCharge: state.weaponFx.voltCharge,
          onelineFocus: Number(state.weaponFx.onelineFocus.toFixed(3)),
          markedTargetId: state.weaponFx.markedTargetId,
          markedHp: Number(state.weaponFx.markedHp.toFixed(1)),
          markedMaxHp: Number(state.weaponFx.markedMaxHp.toFixed(1)),
          strongestMarked: !!(strongestLiving && strongestLiving.markTimer > 0),
          bbqBurnDmg: Number((state.weaponFx.bbqBurnDmg || 0).toFixed(2)),
          reaperExecutes: state.weaponFx.reaperExecutes || 0,
          teslaEliteStrikes: state.weaponFx.teslaEliteStrikes || 0,
          mortarShots: state.weaponFx.mortarShots || 0,
          springLaunches: state.weaponFx.springLaunches || 0,
          bombtowerBlasts: state.weaponFx.bombtowerBlasts || 0,
          bombtowerBlastDmg: Number((state.weaponFx.bombtowerBlastDmg || 0).toFixed(2)),
          minionsAlive: minionPool.count,
          wallBlocks: state.weaponFx.wallBlocks || 0,
          wallHpLost: Math.round(state.weaponFx.wallHpLost || 0),
          wallHp: Math.round(state.weaponFx.wallHp || 0)
        },
        stats: {
          damage: st.damage,
          fireRate: st.fireRate,
          projectiles: st.projectiles,
          projSpeed: st.projSpeed,
          projSize: st.projSize,
          moveSpeed: st.moveSpeed,
          pickupRadius: st.pickupRadius,
          regen: st.regen,
          critChance: st.critChance,
          critMul: st.critMul,
          knockback: st.knockback,
          pierce: st.pierce,
          splash: st.splash,
          orbit: st.orbit,
          contactDmg: st.contactDmg,
          slash: st.slash
        },
        deployables: getDeployablesSummary(),
        audio: AudioEngine.getState(),
        // ROUND 5.7: daily challenge + Codex B readout
        // ROUND 5.7b: + personal tier / hard layer / hard best track
        daily: {
          active: !!state.daily.active,
          dateStr: state.daily.dateStr || '',
          ruleId: state.daily.ruleId || '',
          seed: state.daily.seed || 0,
          score: state.daily.score || 0,
          scoreBase: state.daily.scoreBase || 0,
          rewardSec: state.daily.rewardSec,
          rewardState: state.daily.rewardState || '',
          isBest: !!state.daily.isBest,
          tier: state.daily.tier || 0,
          hard: !!state.daily.hard,
          hardRuleId: state.daily.hardRuleId || '',
          hardSelected: !!dailyHardSelected,
          isHardBest: !!state.daily.isHardBest,
          hardBest: profile.daily ? (profile.daily.hardBestScore || 0) : 0,
          hardBestDate: profile.daily ? (profile.daily.hardBestDate || '') : '',
          bossKilled: !!state.bossKilled,
          bossId: state.daily.bossId,
          bossFormId: state.daily.bossFormId,
          best: profile.daily ? (profile.daily.bestScore || 0) : 0,
          streak: profile.daily ? (profile.daily.streak || 0) : 0,
          lastRewardDate: profile.daily ? (profile.daily.lastRewardDate || '') : '',
          codexMilestones: (profile.codexMilestones || []).slice(),
          codexCount: getCodexDiscoveredCount(),
          codexTitle: (function () { var t = getTopCodexMilestone(); return t ? t.title : ''; })(),
          shareImage: g03ShareCard.imageUrl ? g03ShareCard.imageUrl.slice(0, 22) : ''
        },
        // ROUND 5.8: per-run seed + mutator + act-banner queue readout
        v58: {
          seed: state.seed,
          seedPinned: !!state.seedPinned,
          runMutator: state.runMutator.ruleId || '',
          nextMutator: profile.mutator ? (profile.mutator.nextId || '') : '',
          lastMutator: profile.mutator ? (profile.mutator.lastId || '') : '',
          nextPreview: state.nextMutatorPreviewId || '',
          pendingActBanner: state.acts.pendingBanner || 0,
          briefVisible: !!state.runBrief.visible,
          briefMutator: state.runBrief.mutId || '',
          forcedMutator: !!debugForcedMutator,
          mutatorSuppressed: isMutatorSuppressed()
        },
        // ROUND 5.10: boss form draw / preview / force readout
        v510: {
          bossForm: state.bossForm.formId,
          nextBossForm: profile.bossForm ? (profile.bossForm.nextId || '') : '',
          lastBossForm: profile.bossForm ? (profile.bossForm.lastId || '') : '',
          nextBossPreview: state.nextBossPreview ? state.nextBossPreview.formId : '',
          briefForm: state.runBrief.formId || '',
          forcedBossForm: debugForcedBossForm || '',
          bossFormSuppressed: isBossFormSuppressed(),
          dailyBossForm: state.daily.active ? (state.daily.bossFormId || '') : ''
        },
        runBrief: Object.assign({}, state.runBrief),
        nextBossPreview: state.nextBossPreview ? Object.assign({}, state.nextBossPreview) : null,
        lastSettlement: state.lastSettlement ? Object.assign({}, state.lastSettlement) : null,
        // ROUND 5.9: collection pacing readouts (smoke/audit)
        pacing: {
          poolSegment: state.poolSegment,
          pacingFx: state.pacingFx,
          unlockedSegment: getUnlockedSegment(),
          segAtStart: state.segAtStart,
          segOpened: state.segOpened,
          clears: (profile.collection && profile.collection.clears) || 0,
          r3Chars: (profile.collection && profile.collection.r3Chars) || {},
          rareMiss: (profile.pity && profile.pity.rareMiss) || {},
          pacingSuppressed: isPacingSuppressed()
        },
        dailyTasks: (function () {
          var t = ensureDailyTasks();
          return { date: t.date, ids: t.ids.slice(), best: Object.assign({}, t.best), done: Object.assign({}, t.done),
            // ROUND 5.10b (3A): this settlement's task-reward readout
            rewardSec: state.taskRewardSec || 0, newDone: (state.tasksNewDone || []).slice() };
        })(),
        dodge: {
          active: state.dodge.active,
          effectiveActive: state.dodge.active || state.dodge.freeBonusTimer > 0,
          freeBonusTimer: Number(state.dodge.freeBonusTimer.toFixed(2)),
          bank: Number(profile.dodgeBank.toFixed(2)),
          usedThisRun: Number(state.dodge.usedThisRun.toFixed(2)),
          runCap: getInRunDodgeRunCap(),
          bankMax: getInRunDodgeBankMax()
        },
        dash: {
          ready: !state.dash.dashing && state.dash.cooldownLeft <= 0.0005 && state.phase === 'playing' && !state.adPaused,
          cooldownLeft: Number(state.dash.cooldownLeft.toFixed(3)),
          cooldownMax: Number(getDashCooldownDuration().toFixed(3)),
          dashing: !!state.dash.dashing,
          dashTimer: Number(state.dash.timer.toFixed(3)),
          surgeActive: !!state.dash.surgeActive,
          surgeTimer: Number(state.dash.surgeTimer.toFixed(3)),
          countThisRun: state.dash.countThisRun || 0,
          side: getDashSide(),
          openingHintActive: state.dash.openingHintTimer > 0.01,
          dodgeFloatCount: state.dash.dodgeFloatCount || 0,
          ghostsSpawned: state.dash.ghostsSpawned || 0,
          ghostsAlive: dashGhosts.length
        },
        // ROUND 5.6b: dash slow-mo teaching lesson readout
        teachDash: {
          armed: !!state.teachDash.armed,
          phase: state.teachDash.phase,
          slowmo: !!state.teachDash.slowmo,
          cx: Math.round(state.teachDash.cx),
          cy: Math.round(state.teachDash.cy),
          ringR: state.teachDash.ringR,
          dashUsed: !!state.teachDash.dashUsed,
          resolved: state.teachDash.resolved,
          invulnFloatShown: !!state.teachDash.invulnFloatShown,
          shown: profile.teach ? (profile.teach.dashShown || 0) : 0,
          learned: profile.teach ? !!profile.teach.dashLearned : false,
          hintVisible: !!(elTeachDashHint && elTeachDashHint.dataset.visible === 'true')
        },
        // ROUND 5.6c: curriculum teaching readout (flags + toast + gem marks)
        teach: (function () {
          var marks = state.teachFx ? state.teachFx.gemMarks : [];
          var arrow = false;
          if (marks.length && !marks[0].g.magnetized && state.time - marks[0].t0 > 3) arrow = true;
          return {
            flags: profile.teach ? JSON.parse(JSON.stringify(profile.teach)) : {},
            toastActiveId: state.teachFx ? state.teachFx.toastActiveId : '',
            toastQueueLen: state.teachFx ? state.teachFx.toastQueue.length : 0,
            toastVisible: !!(elTeachToast && elTeachToast.dataset.visible === 'true'),
            toastText: elTeachToast ? (elTeachToast.textContent || '') : '',
            gemMarks: marks.length,
            gemMarksMade: state.teachFx ? state.teachFx.gemMarksMade : 0,
            gemArrow: arrow,
            qualSub: (elQualBannerSub && !elQualBannerSub.classList.contains('hidden')) ? (elQualBannerSub.textContent || '') : '',
            draftTeachVisible: !!(elDraftTeachLine && elDraftTeachLine.dataset.visible === 'true')
          };
        })(),
        onboarding: {
          open: !!(state.onboarding && state.onboarding.open),
          mode: state.onboarding ? state.onboarding.mode : null,
          seen: hasSeenOnboarding()
        },
        encirclement: {
          triggered: !!state.director.encirclementDone,
          count: state.director.encirclementCount || 0,
          time: Number((state.director.encirclementTime >= 0 ? state.director.encirclementTime : -1).toFixed(2))
        },
        adGuard: (function () {
          var ag = ensureAdGuardToday();
          return {
            date: ag.date,
            reviveCount: ag.reviveCount,
            chargeCount: ag.chargeCount,
            doubleCount: ag.doubleCount,
            lastAdTs: ag.lastAdTs,
            lastChargeTs: ag.lastChargeTs,
            globalCooldownRem: Number(getGlobalAdCooldownRem().toFixed(2)),
            chargeCooldownRem: Number(getChargeCooldownRem().toFixed(2)),
            upcomingRun: getUpcomingRunNumber(),
            completedRuns: profile.completedRuns || 0,
            upcomingExemptionRun: getExemptionUpcomingRun(),
            runExemptionIndex: state.exemptionRunIndex
          };
        })(),
        revivesUsed: state.revivesUsed,
        masteryLevel: getCharMasteryLevel(state.character),
        legacyApplied: state.legacyApplied ? {
          id: state.legacyApplied.id,
          name: state.legacyApplied.name,
          kind: state.legacyApplied.kind || 'buff',
          affix: state.legacyApplied.affix || null
        } : null,
        legacyDensityMul: state.legacyApplied ? 1.10 : 1.0,
        runObtained: state.runObtainedIds.slice(),
        runObtainedWeapons: state.runObtainedWeapons.slice(),
        runDiscoveries: state.runDiscoveries.map(function (d) { return { kind: d.kind, id: d.id }; }),
        endGems: {
          base: state.endGemsBase,
          final: state.endGemsFinal,
          doubled: state.doubleAdUsed,
          totalGems: profile.totalGems
        },
        adOpen: adRuntime.open,
        fx: {
          particles: state.fx.particles,
          dmgNums: state.fx.dmgNums,
          dmgNumMerges: state.fx.dmgNumMerges,
          dmgColorsSeen: Object.keys(state.fx.dmgColorsSeen),
          edgePulseCount: state.fx.edgePulseCount,
          activeParticles: particlePool.count,
          activeDmgNums: dmgNumPool.count,
          activeTrails: trailPool.count,
          flashingEnemies: (function () {
            var fc = 0;
            for (var fi2 = 0; fi2 < enemyPool.count; fi2++) {
              if (enemyPool.items[fi2].flashTimer > 0) fc++;
            }
            return fc;
          })(),
          shakes: state.fx.shakes,
          trauma: Number(state.juice.trauma.toFixed(4)),
          shakeX: Number(state.juice.shakeX.toFixed(4)),
          shakeY: Number(state.juice.shakeY.toFixed(4)),
          levelUps: state.fx.levelUps,
          sounds: AudioEngine.getSoundCounts(),
          spawnFx: state.fx.spawnFx,
          buffFx: state.fx.buffFx,
          banners: state.fx.banners || 0,
          lastBanner: state.fx.lastBanner ? {
            text: state.fx.lastBanner.text,
            sub: state.fx.lastBanner.sub,
            color: state.fx.lastBanner.color,
            time: state.fx.lastBanner.time
          } : null,
          weaponFlyCount: state.fx.weaponFlyCount || 0,
          lastWeaponFly: state.fx.lastWeaponFly ? JSON.parse(JSON.stringify(state.fx.lastWeaponFly)) : null,
          weaponBurstCount: state.fx.weaponBurstCount || 0,
          lastWeaponBurst: state.fx.lastWeaponBurst ? JSON.parse(JSON.stringify(state.fx.lastWeaponBurst)) : null,
          weaponRepeatPickCount: state.fx.weaponRepeatPickCount || 0,
          weaponBounceCount: state.fx.weaponBounceCount || 0,
          lastWeaponBounce: state.fx.lastWeaponBounce ? JSON.parse(JSON.stringify(state.fx.lastWeaponBounce)) : null,
          lastWeaponFloatText: state.fx.lastWeaponFloatText || '',
          activeFloatTexts: (function () {
            var arr = [];
            for (var dni = 0; dni < dmgNumPool.count; dni++) {
              arr.push(dmgNumPool.items[dni].text);
            }
            return arr;
          })(),
          qualCelebrations: state.fx.qualCelebrations || 0
        },
        vfx: (function () {
          var b = getParticleBudget();
          return {
            level: getVfxLevel(),
            particleCap: b.maxActive,
            killParticles: b.killCount,
            trailsEnabled: b.trailsEnabled,
            ringsEnabled: b.ringsEnabled,
            edgePulseEnabled: b.edgePulseEnabled,
            dmgMergeWindowSec: DMG_MERGE_WINDOW_SEC,
            dmgSemanticColors: DMG_NUM_COLORS,
            edgePulseMaxHz: Number((1 / EDGE_PULSE_MIN_INTERVAL_SEC).toFixed(2)),
            playerBulletBaseDrawPx: Math.max(10, Math.round(BASE_WEAPON.projSize * 2.4)),
            enemyBulletDrawPx: Math.round(6 * 3.2)
          };
        })(),
        lastPick: state.lastPick ? { id: state.lastPick.id, family: state.lastPick.family } : null,
        draftGuard: (function () {
          var now = performance.now();
          return {
            active: state.phase === 'draft' && draftGuard.active,
            armed: isDraftInteractive(now),
            armDelayMs: DRAFT_GUARD.armDelayMs,
            openedAtMs: Number(draftGuard.openedAtMs.toFixed(2)),
            animDone: draftGuard.animDone,
            animEndAtMs: Number(draftGuard.animEndAtMs.toFixed(2)),
            clickableAtMs: Number(draftGuard.clickableAtMs.toFixed(2)),
            remainingMs: Number(getDraftRemainingMs(now).toFixed(1)),
            progress: Number(getDraftArmProgress(now).toFixed(4)),
            swallowedClicks: draftGuard.swallowedClicks,
            swallowUntilMs: Number(state.input.swallowUntilMs.toFixed(2))
          };
        })()
      };
    },
    setMove: function (x, y) {
      if (x === null || x === undefined || y === null || y === undefined) {
        clearTargetAndStopOnly(false);
        return;
      }
      var nx = Number(x);
      var ny = Number(y);
      if (!isFinite(nx) || !isFinite(ny)) {
        clearTargetAndStopOnly(false);
        return;
      }
      setMoveTarget(nx, ny, !state.input.targetActive);
    },
    draftOptions: function () {
      return state.draftOptions.slice();
    },
    pickDraft: function (i, opts) {
      var respectArming = !!(opts && opts.respectArming);
      return applyDraftPick(i, { bypassArming: !respectArming });
    },
    showRewardedAd: function (placementId) {
      return showRewardedAd(placementId);
    },
    toggleDodge: function () {
      return toggleInGameDodge();
    },
    dash: function () {
      return triggerDash();
    },
    setDashSide: function (side) {
      return setDashSide(side);
    },
    declineRevive: function () {
      return declineRevive();
    },
    profile: function () {
      return JSON.parse(JSON.stringify(profile));
    },
    codex: function () {
      return getCodexSummary();
    },
    codexFocus: function () {
      return codexLastFocus ? JSON.parse(JSON.stringify(codexLastFocus)) : null;
    },
    openCodexAtEntry: function (kind, id) {
      return openCodexAtEntry(kind, id);
    },
    celebrateQualitative: function (opts) {
      return celebrateQualitative(opts);
    },
    selectLegacy: function (buffId) {
      return selectLegacySlot(buffId);
    },
    setVfxLevel: function (level) {
      return setVfxLevel(level);
    },
    debug: {
      clearRunState: function () {
        return clearRunStateOnly();
      },
      spawnEnemy: function (type, x, y) {
        // ROUND 5.5 test hook: immediate spawn (bypasses the spawn-warning queue)
        return !!spawnEnemyImmediate(type, x, y, { forceCap: true });
      },
      spawnGem: function (x, y, value, kind) {
        // ROUND 5.6c test hook: drop a gem through the real spawnGem path
        spawnGem(x, y, value || 1, kind || 'xp');
        return gemPool.count;
      },
      hitEnemy: function (idx, amount, dirX, dirY) {
        // ROUND 5.5 test hook: one hit through the real damageEnemy plumbing;
        // (dirX, dirY) is the hit's travel direction, scaled to knockback 120.
        return damageEnemy(idx, amount, false, (dirX || 0) * 120, (dirY || 0) * 120);
      },
      moveEnemy: function (idx, x, y) {
        var e = enemyPool.items[idx];
        if (idx < 0 || idx >= enemyPool.count || !e || !isFinite(x) || !isFinite(y)) return false;
        e.x = x;
        e.y = y;
        return true;
      },
      placePlayer: function (x, y) {
        clearTargetAndStopOnly(false);
        state.player.x = clampTargetX(x);
        state.player.y = clampTargetY(y);
      },
      queueSpawn: function (type, x, y) {
        return queueEnemySpawn(type, x, y, x, y, type === 'elite', false);
      },
      enemySnapshot: function () {
        var out = [];
        for (var i = 0; i < enemyPool.count; i++) {
          var e = enemyPool.items[i];
          var snap = {
            idx: i, type: e.type, baseType: e.baseType, x: Math.round(e.x), y: Math.round(e.y),
            hp: e.hp, maxHp: e.maxHp, aiState: e.aiState, burrowed: !!e.burrowed,
            isElite: !!e.isElite, eventElite: !!e.eventElite, radius: e.radius,
            shieldBlocks: e.shieldBlocks || 0, faceX: Number((e.faceX || 0).toFixed(2)), faceY: Number((e.faceY || 0).toFixed(2))
          };
          if (e.type === 'boss') {
            snap.bossId = e.bossId;
            snap.bossForm = e.bossForm;
            snap.bossPhase = e.bossPhase;
            snap.bands = e.spider && e.spider.bands ? Object.assign({}, e.spider.bands) : null;
            if (e.snail) {
              snap.move = e.snail.move;
              snap.moveRemaining = e.snail.remaining;
              snap.shellClosed = !!furnaceIsClosed(e);
              snap.pulse = e.snail.pulse ? Object.assign({ remaining: e.snail.remaining }, e.snail.pulse) : null;
            }
            if (e.owl) snap.owl = Object.assign({}, e.owl);
            if (e.lizard) snap.lizard = snapshotShadeLizard(e);
            if (e.antelope) snap.antelope = snapshotWindAntelope(e);
          }
          out.push(snap);
        }
        return out;
      },
      setOnboardingSeen: function (v) {
        // ROUND54 test hook: simulate a brand-new account (false) or a returning one (true)
        if (v) {
          markOnboardingSeen();
        } else {
          onboardingSeenMem = false;
          try { window.localStorage.removeItem(ONBOARDING_KEY); } catch (e) {}
        }
        return hasSeenOnboarding();
      },
      openOnboarding: function (mode) {
        openOnboarding(mode === 'manual' ? 'manual' : 'first');
        return state.onboarding.open;
      },
      closeOnboarding: function () {
        closeOnboarding();
        return state.onboarding.open;
      },
      setAdDuration: function (sec) {
        var d = Number(sec);
        adRuntime.durationSec = (isFinite(d) && d >= 0.05) ? d : 5.0;
        return adRuntime.durationSec;
      },
      resetProfile: function () {
        adDebugTimeOffsetMs = 0;
        state.forcedRunIndex = null;
        state.runIndex = 1;
        state.exemptionRunIndex = 1;
        state.runSettled = false;
        profile = createEmptyProfile();
        try {
          window.localStorage.removeItem(PROFILE_KEY);
          window.localStorage.removeItem(META_KEY);
          window.localStorage.removeItem(CODEX_LEGACY_KEY);
        } catch (e) {}
        // ROUND54: harness resets represent a returning player — the first-entry
        // guide must not freeze scripted flows; W14 simulates a new account via
        // debug.setOnboardingSeen(false).
        markOnboardingSeen();
        if (state.onboarding && state.onboarding.open) closeOnboarding();
        updateAdGuardUi();
        updateVfxToggleUi();
        updateDashSideUi();
        updateDashUi();
        updateMasteryCardsUi();
        updateStartLegacyUi();
        updateCodexEntryBadge();
        updateRunBadge();
        if (state.phase === 'ready') {
          selectCharacterInternal(CHAR_IDS[0]);
        }
        return true;
      },
      setAdGuard: function (patch) {
        if (patch && typeof patch === 'object') {
          if (typeof patch.nowOffsetMs === 'number' && isFinite(patch.nowOffsetMs)) {
            adDebugTimeOffsetMs = patch.nowOffsetMs;
          }
          var ag = ensureAdGuardToday();
          if (typeof patch.date === 'string') ag.date = patch.date;
          if (typeof patch.reviveCount === 'number') ag.reviveCount = Math.max(0, Math.floor(patch.reviveCount));
          if (typeof patch.chargeCount === 'number') ag.chargeCount = Math.max(0, Math.floor(patch.chargeCount));
          if (typeof patch.doubleCount === 'number') ag.doubleCount = Math.max(0, Math.floor(patch.doubleCount));
          if (typeof patch.lastAdTs === 'number') ag.lastAdTs = Math.max(0, patch.lastAdTs);
          if (typeof patch.lastChargeTs === 'number') ag.lastChargeTs = Math.max(0, patch.lastChargeTs);
          saveProfile(profile);
          updateAdGuardUi();
        }
        return JSON.parse(JSON.stringify(ensureAdGuardToday()));
      },
      setProfile: function (patch) {
        if (patch && typeof patch === 'object') {
          if (typeof patch.dodgeBank === 'number') profile.dodgeBank = clamp(patch.dodgeBank, 0, getInRunDodgeBankMax());
          if (typeof patch.totalGems === 'number') profile.totalGems = Math.max(0, Math.floor(patch.totalGems));
          if (typeof patch.runs === 'number') profile.runs = Math.max(0, Math.floor(patch.runs));
          if (typeof patch.completedRuns === 'number') {
            profile.completedRuns = Math.max(0, Math.floor(patch.completedRuns));
            if (state.phase === 'ready') state.exemptionRunIndex = profile.completedRuns + 1;
          }
          if (patch.legacy !== undefined) {
            if (patch.legacy && typeof patch.legacy === 'string') {
              if (WEAPON_BY_ID[patch.legacy]) {
                profile.legacy = { id: patch.legacy, name: WEAPON_BY_ID[patch.legacy].name, kind: 'weapon', affix: null };
              } else if (BUFF_BY_ID[patch.legacy]) {
                profile.legacy = { id: patch.legacy, name: BUFF_BY_ID[patch.legacy].name, kind: 'buff' };
              }
            } else if (patch.legacy && typeof patch.legacy === 'object') {
              if ((patch.legacy.kind === 'weapon' || WEAPON_BY_ID[patch.legacy.id]) && WEAPON_BY_ID[patch.legacy.id]) {
                var pw = WEAPON_BY_ID[patch.legacy.id];
                var paf = (typeof patch.legacy.affix === 'string' && AFFIX_BY_ID[patch.legacy.affix]) ? patch.legacy.affix : null;
                profile.legacy = { id: pw.id, name: pw.name, kind: 'weapon', affix: paf };
              } else if (BUFF_BY_ID[patch.legacy.id]) {
                profile.legacy = { id: patch.legacy.id, name: BUFF_BY_ID[patch.legacy.id].name, kind: patch.legacy.kind || 'buff' };
              }
            } else if (patch.legacy === null) {
              profile.legacy = null;
            }
          }
          if (patch.lastChar !== undefined) {
            if (patch.lastChar === null) {
              profile.lastChar = null;
            } else if (typeof patch.lastChar === 'string' && CHARACTERS[patch.lastChar]) {
              profile.lastChar = patch.lastChar;
            }
          }
          if (patch.dashSide === 'left' || patch.dashSide === 'right') {
            profile.dashSide = patch.dashSide;
          }
          if (patch.teach && typeof patch.teach === 'object') {
            if (!profile.teach) profile.teach = { dashShown: 0, dashLearned: false, dashRuns: 0 };
            if (typeof patch.teach.dashShown === 'number') {
              profile.teach.dashShown = clamp(Math.floor(patch.teach.dashShown), 0, 99);
            }
            if (typeof patch.teach.dashLearned === 'boolean') {
              profile.teach.dashLearned = patch.teach.dashLearned;
            }
            if (typeof patch.teach.dashRuns === 'number') {
              profile.teach.dashRuns = clamp(Math.floor(patch.teach.dashRuns), 0, 99);
            }
            // ROUND 5.6c: curriculum flags are seedable for smoke coverage
            var teachPatchKeys = ['gem', 'gemGot', 'draft', 'family', 'familyGain', 'awaken', 'resonance', 'resonanceFire', 'elite', 'boss', 'bank', 'rare'];
            for (var tpk = 0; tpk < teachPatchKeys.length; tpk++) {
              if (typeof patch.teach[teachPatchKeys[tpk]] === 'boolean') {
                profile.teach[teachPatchKeys[tpk]] = patch.teach[teachPatchKeys[tpk]];
              }
            }
            if (typeof patch.teach.codex === 'number') {
              profile.teach.codex = clamp(Math.floor(patch.teach.codex), 0, 3);
            }
          }
          if (patch.mastery && typeof patch.mastery === 'object') {
            for (var mk in patch.mastery) {
              if (profile.mastery[mk] !== undefined) {
                profile.mastery[mk] = Math.max(0, Math.floor(Number(patch.mastery[mk]) || 0));
              }
            }
          }
          saveProfile(profile);
          if (patch.lastChar !== undefined && state.phase === 'ready') {
            var syncedProfileChar = (profile.lastChar && CHARACTERS[profile.lastChar]) ? profile.lastChar : CHAR_IDS[0];
            selectCharacterInternal(syncedProfileChar);
          }
          updateDodgeUi();
          updateDashSideUi();
          updateDashUi();
          updateMasteryCardsUi();
          updateStartLegacyUi();
        }
        return JSON.parse(JSON.stringify(profile));
      },
      creditDodgeBank: function (sec) {
        return creditDodgeBank(Number(sec) || 0);
      },
      spawn: function (n, type) {
        var count = Math.max(0, Math.floor(Number(n) || 0));
        var t = ENEMY_DEFS[type] ? type : 'chaser';
        var spawned = 0;
        for (var i = 0; i < count; i++) {
          var pt = pickEdgePoint(180);
          var e = spawnEnemyImmediate(t, clamp(pt.x, 12, W - 12), clamp(pt.y, 76, H - 12), { forceCap: false });
          if (e) spawned++;
        }
        return spawned;
      },
      grantXp: function (n) {
        grantXpInternal(Number(n) || 0);
      },
      setTime: function (sec) {
        var target = Math.max(0, Number(sec) || 0);
        var prev = state.time;
        state.time = target;
        // Advance tree growth & turret rooting immediately when time jumps forward (§9 Assertion 14 & ROUND4 §1.6)
        var maxRootBonus = 0;
        for (var i = 0; i < deployPool.count; i++) {
          var d = deployPool.items[i];
          var age = Math.max(0, state.time - d.plantedAt);
          if (d.kind === 'tree') {
            d.stage = Math.min(3, Math.floor(age / 10));
          } else if (d.kind === 'turret') {
            d.rootLayers = Math.min(5, Math.floor(age / 5));
            var rb = d.rootLayers * 0.12;
            if (rb > maxRootBonus) maxRootBonus = rb;
          }
        }
        state.weaponFx.turretRootBonus = Number(maxRootBonus.toFixed(2));
        // Trigger debuts whose threshold was crossed cleanly.
        // ROUND 5.12a: roster runs judge the crossing by the re-timed
        // debut; roster-excluded types are silently marked done.
        for (var di = 0; di < DEBUT_ORDER.length; di++) {
          var dtype = DEBUT_ORDER[di];
          var def = ENEMY_DEFS[dtype];
          var dAt = rosterDebutAt(dtype);
          if (dAt < 0) {
            // Roster-excluded: mark done AND push the mix gate to infinity —
            // debutDone alone would ADMIT the type to pickMixEnemyType.
            state.director.debutDone[dtype] = true;
            state.director.debutMixReadyAt[dtype] = 1e9;
            continue;
          }
          if (state.runIndex >= def.minRun && target >= dAt && !state.director.debutDone[dtype]) {
            if (target - dAt <= 18 || dtype === 'elite' || dtype === 'boss') {
              triggerDebut(dtype);
            } else {
              state.director.debutDone[dtype] = true;
              state.director.debutMixReadyAt[dtype] = dAt + 20;
            }
          }
        }
        if (target > 42.0) {
          state.director.encirclementDone = true;
        }
        AudioEngine.syncFromTimeJump(state.time, enemyPool.count, state.player.hp / state.player.maxHp);
        state.hudDirty = true;
        return state.time - prev;
      },
      setTimeScale: function (n) {
        var sc = Number(n);
        state.timeScale = (isFinite(sc) && sc >= 0) ? Math.min(20, sc) : 1;
        return state.timeScale;
      },
      setRunIndex: function (n) {
        var r = Math.max(1, Math.floor(Number(n) || 1));
        state.forcedRunIndex = r;
        state.runIndex = r;
        updateRunBadge();
        updateAdGuardUi();
        return r;
      },
      setBossHp: function (n) {
        var val = Math.max(1, Number(n) || 1);
        var found = false;
        for (var i = 0; i < enemyPool.count; i++) {
          if (enemyPool.items[i].type === 'boss') {
            enemyPool.items[i].hp = val;
            found = true;
          }
        }
        return found;
      },
      forceOption: function (id) {
        var resolved = resolveOptionId(id);
        state.forcedOptionId = resolved;
        return resolved;
      },
      grantWeapon: function (weaponId, opts) {
        var ok = grantWeaponInternal(weaponId, opts || {});
        if (ok) {
          recalcStats(0);
          if (weaponId === 'w_nailturret') spawnTurretAtPlayer();
          else if (weaponId === 'w_moneytree') spawnTreeAtPlayer();
          else onStageCWeaponGained(weaponId, false);
          checkFamilyAwakenings();
          checkFamilyResonances();
          renderHudBuffs(weaponId);
          updateHudDom();
        }
        return ok ? (state.weapons[weaponId] ? { stacks: state.weapons[weaponId].stacks, affix: state.weapons[weaponId].affix } : null) : null;
      },
      grantBuff: function (idOrName, count) {
        var bid = resolveBuffId(idOrName);
        if (!bid) return null;
        var def = BUFF_BY_ID[bid];
        var n = Math.max(1, Math.floor(Number(count) || 1));
        for (var gi2 = 0; gi2 < n; gi2++) {
          if (LEGACY_BUFF_TO_WEAPON[bid]) {
            grantWeaponInternal(LEGACY_BUFF_TO_WEAPON[bid], { isFromRunPick: true, ignoreDistinctCap: true });
            if (bid === 'turret_deploy') spawnTurretAtPlayer();
            else if (bid === 'sapling_plant') spawnTreeAtPlayer();
          } else {
            state.buffs[bid] = Math.min(def.max, (state.buffs[bid] || 0) + 1);
            recordBuffObtained(bid, true);
          }
        }
        recalcStats(0);
        checkFamilyAwakenings();
        checkFamilyResonances();
        if (bid === 'rb_bank') updateDodgeUi();
        else if (bid === 'dash_gale') onDashGaleAcquired();
        renderHudBuffs(bid);
        updateHudDom();
        return state.buffs[bid] || 0;
      },
      setFamilyStacks: function (stacksMap) {
        if (!stacksMap || typeof stacksMap !== 'object') return null;
        var defaultBuffByFam = {
          attack: 'power_core',
          firerate: 'rapid_mod',
          projectile: 'splitter',
          giant: 'giant',
          speed: 'light_frame',
          vital: 'armor_plate',
          control: 'shockwave',
          build: 'turret_deploy'
        };
        var fKeys = Object.keys(stacksMap);
        for (var fi3 = 0; fi3 < fKeys.length; fi3++) {
          var fid = fKeys[fi3];
          if (!FAMILIES[fid]) continue;
          var targetCnt = Math.max(0, Math.floor(Number(stacksMap[fid]) || 0));
          // Clear existing buffs in this family first
          for (var bi3 = 0; bi3 < BUFFS.length; bi3++) {
            var bd3 = BUFFS[bi3];
            if (bd3.family === fid) {
              delete state.buffs[bd3.id];
              if (LEGACY_BUFF_TO_WEAPON[bd3.id] && state.weapons[LEGACY_BUFF_TO_WEAPON[bd3.id]]) {
                delete state.weapons[LEGACY_BUFF_TO_WEAPON[bd3.id]];
              }
            }
          }
          if (targetCnt > 0) {
            var repId = defaultBuffByFam[fid];
            if (repId && LEGACY_BUFF_TO_WEAPON[repId]) {
              var wIdRep = LEGACY_BUFF_TO_WEAPON[repId];
              var clampedCnt = Math.min(WEAPON_MAX_STACKS, targetCnt);
              for (var wi3 = 0; wi3 < clampedCnt; wi3++) {
                grantWeaponInternal(wIdRep, { isFromRunPick: true, ignoreDistinctCap: true });
              }
              if (repId === 'turret_deploy') spawnTurretAtPlayer();
            } else if (repId && BUFF_BY_ID[repId]) {
              state.buffs[repId] = Math.min(BUFF_BY_ID[repId].max, targetCnt);
              recordBuffObtained(repId, true);
            }
          }
        }
        recalcStats(0);
        checkFamilyAwakenings();
        checkFamilyResonances();
        renderHudBuffs(null);
        updateHudDom();
        return { familyStacks: computeFamilyStacks(), resonances: window.__g03.state().resonances };
      },
      spawnGemAt: function (x, y, value, kind) {
        spawnGem(Number(x) || state.player.x, Number(y) || state.player.y, Number(value) || 1, kind || 'xp');
        return gemPool.count;
      },
      resonancesTable: function () {
        return RESONANCES.map(function (r) {
          return { id: r.id, name: r.name, pair: r.pair.slice(), shortEffect: r.shortEffect, effect: r.effect };
        });
      },
      rareBuffsTable: function () {
        return RARE_BUFFS.map(function (rb) {
          return {
            id: rb.id,
            name: rb.name,
            family: rb.family,
            tier: rb.tier,
            max: rb.max,
            weight: RARE_BUFF_WEIGHT,
            minDraftIndex: RARE_BUFF_MIN_DRAFT,
            shortRule: rb.shortRule,
            desc: rb.desc
          };
        });
      },
      inspectDraftPool: function () {
        var allowRare = state.drafts >= RARE_BUFF_MIN_DRAFT;
        var eligibleRareIds = [];
        for (var ri4 = 0; ri4 < RARE_BUFFS.length; ri4++) {
          var rb4 = RARE_BUFFS[ri4];
          if (allowRare && (state.buffs[rb4.id] || 0) < rb4.max) {
            eligibleRareIds.push(rb4.id);
          }
        }
        return {
          draftsCompleted: state.drafts,
          nextDraftOrdinal: state.drafts + 1,
          rareEligible: allowRare,
          rareWeight: allowRare ? RARE_BUFF_WEIGHT : 0,
          normalBuffWeight: 1,
          eligibleRareIds: eligibleRareIds
        };
      },
      sampleDraftOptions: function () {
        var picks = generateDraftOptions();
        return picks.map(function (p) { return p.id; });
      },
      applyStatus: function (statusType, duration, dps) {
        var cnt = 0;
        for (var i = 0; i < enemyPool.count; i++) {
          applyEnemyStatus(enemyPool.items[i], statusType, Number(duration) || 3, { dps: Number(dps) || 5 });
          cnt++;
        }
        return cnt;
      },
      eligibleAffixes: function (weaponId) {
        return getEligibleAffixesForWeapon(weaponId).map(function (a) { return a.id; });
      },
      weaponsTable: function () {
        return WEAPONS.map(function (w) {
          return {
            id: w.id, name: w.name, family: w.family, signee: w.signee,
            baseInterval: w.baseInterval, dmgCoef: w.dmgCoef, affixCoef: w.affixCoef,
            implemented: !!w.implemented, legacyBuffId: w.legacyBuffId || null,
            appliesFlags: w.appliesFlags
          };
        });
      },
      affixesTable: function () {
        return AFFIXES.map(function (a) {
          return { id: a.id, name: a.name, kind: a.kind, val: a.val, appliesTo: a.appliesTo };
        });
      },
      hurt: function (n) {
        var dmg = Math.max(0, Number(n) || 0);
        state.player.invuln = 0; // Allow immediate debug hurt testing
        hurtPlayer(dmg);
        return state.player.hp;
      },
      setSeed: function (n) {
        state.seed = (Math.floor(Number(n)) >>> 0) || 1;
        state.seedPinned = true; // ROUND 5.8: harness pinning wins over per-run randomization
        if (state.phase === 'ready') {
          simRng = createMulberry32(state.seed);
          fxRng = createMulberry32(state.seed ^ 0x9E3779B9);
        }
        return state.seed;
      },
      // ROUND 5.8 hooks (smoke / multi-seed spot-check only)
      seedInfo: function () {
        return { seed: state.seed, pinned: !!state.seedPinned };
      },
      setSeedPinned: function (b) {
        state.seedPinned = !!b;
        return state.seedPinned;
      },
      fireActBanner: function (n) {
        fireActBanner(Math.floor(Number(n) || 0));
        return { pending: state.acts.pendingBanner || 0, current: state.acts.current };
      },
      setForcedMutator: function (b) {
        debugForcedMutator = !!b;
        return debugForcedMutator;
      },
      setMutatorSuppressed: function (b) {
        debugMutatorSuppressed = !!b;
        try {
          if (debugMutatorSuppressed) window.localStorage.setItem('g03_debug_no_mutator', '1');
          else window.localStorage.removeItem('g03_debug_no_mutator');
        } catch (e) {}
        return debugMutatorSuppressed;
      },
      // ROUND 5.9: pacing suppression twin of setMutatorSuppressed
      setPacingSuppressed: function (b) {
        debugPacingSuppressed = !!b;
        try {
          if (debugPacingSuppressed) window.localStorage.setItem('g03_debug_no_pacing', '1');
          else window.localStorage.removeItem('g03_debug_no_pacing');
        } catch (e) {}
        return debugPacingSuppressed;
      },
      collectionInfo: function () {
        return {
          unlockedSegment: getUnlockedSegment(),
          clears: (profile.collection && profile.collection.clears) || 0,
          r3Chars: (profile.collection && profile.collection.r3Chars) || {},
          segAnnounced: (profile.collection && profile.collection.segAnnounced) || 1,
          rareMiss: (profile.pity && profile.pity.rareMiss) || {}
        };
      },
      setCollection: function (patch) {
        if (!profile.collection) profile.collection = { clears: 0, r3Chars: {}, segAnnounced: 1 };
        if (patch && typeof patch === 'object') {
          if (typeof patch.clears === 'number') profile.collection.clears = Math.max(0, Math.floor(patch.clears));
          if (patch.r3Chars && typeof patch.r3Chars === 'object') profile.collection.r3Chars = patch.r3Chars;
          if (typeof patch.segAnnounced === 'number') profile.collection.segAnnounced = patch.segAnnounced;
        }
        saveProfile(profile);
        return profile.collection;
      },
      dailyTasksInfo: function () {
        var t = ensureDailyTasks();
        return { date: t.date, ids: t.ids.slice(), best: Object.assign({}, t.best), done: Object.assign({}, t.done) };
      },
      // ROUND 5.10b test hook (mirrors setCollection): seed the daily-task
      // ledger on the LIVE profile, stamped with the effective today
      // (dailyTodayStr — the date override applies), so harness scenarios
      // can pin ids/best/done without a page reload. Valid ids only.
      setDailyTasks: function (patch) {
        var t = ensureDailyTasks();
        if (patch && typeof patch === 'object') {
          if (Array.isArray(patch.ids)) {
            var cleanIds = [];
            for (var sti = 0; sti < patch.ids.length; sti++) {
              if (DAILY_TASK_BY_ID[patch.ids[sti]] && cleanIds.indexOf(patch.ids[sti]) === -1) cleanIds.push(patch.ids[sti]);
            }
            if (cleanIds.length) t.ids = cleanIds;
          }
          if (patch.best && typeof patch.best === 'object') t.best = Object.assign({}, patch.best);
          if (patch.done && typeof patch.done === 'object') t.done = Object.assign({}, patch.done);
          t.date = dailyTodayStr();
        }
        saveProfile(profile);
        return { date: t.date, ids: t.ids.slice(), best: Object.assign({}, t.best), done: Object.assign({}, t.done) };
      },
      poolSegmentOf: function (kind, id) { return poolSegmentOf(kind, id); },
      setNextMutator: function (id) {
        if (!profile.mutator) profile.mutator = { lastId: '', nextId: '' };
        profile.mutator.nextId = (typeof id === 'string' && DAILY_RULE_BY_ID[id]) ? id : '';
        saveProfile(profile);
        return profile.mutator.nextId;
      },
      setBossId: function (id) {
        debugForcedBossId = isBossId(id) ? id : '';
        return debugForcedBossId;
      },
      // Boss draw hooks (smoke / calibration only).
      setBossForm: function (id) {
        debugForcedBossForm = isBossFormId(id) ? id : '';
        return debugForcedBossForm;
      },
      setBossFormSuppressed: function (b) {
        debugBossFormSuppressed = !!b;
        try {
          if (debugBossFormSuppressed) window.localStorage.setItem('g03_debug_no_bossform', '1');
          else window.localStorage.removeItem('g03_debug_no_bossform');
        } catch (e) {}
        return debugBossFormSuppressed;
      },
      setNextBossForm: function (id) {
        writeNextBossPreview(profile, isBossFormId(id) ? { bossId: 'colossus', formId: id } : null);
        saveProfile(profile);
        updateStartBossPreview();
        return profile.bossForm.nextId;
      },
      setNextBoss: function (bossId, formId) {
        var preview = isBossPair(bossId, formId) ? { bossId: bossId, formId: formId } : null;
        writeNextBossPreview(profile, preview);
        saveProfile(profile);
        updateStartBossPreview();
        return preview;
      },
      // ROUND 5.12a roster hooks (smoke/calibration): setRosterSeed pins the
      // roster of the NEXT forced run (null restores the full-roster default);
      // natural/daily runs always draw their own roster and ignore the hook.
      setRosterSeed: function (n) {
        debugRosterSeed = (typeof n === 'number' && isFinite(n)) ? (n >>> 0) : null;
        return debugRosterSeed;
      },
      rosterInfo: function () {
        return state.roster ? {
          seed: state.roster.seed,
          size: state.roster.size,
          types: state.roster.types.slice(),
          debutAt: Object.assign({}, state.roster.debutAt)
        } : null;
      },
      buildRosterPreview: function (seed, runIndex) {
        var r = buildRoster(seed >>> 0, runIndex || 3);
        return { seed: r.seed, size: r.size, types: r.types.slice(), debutAt: Object.assign({}, r.debutAt) };
      },
      hazards: function () {
        var out = [];
        for (var hi = 0; hi < hazardPool.count; hi++) {
          var hz = hazardPool.items[hi];
          out.push({ x: hz.x, y: hz.y, r: hz.r, timer: hz.timer, total: hz.total, dmg: hz.dmg });
        }
        return out;
      },
      enemyBulletCount: function () { return eBulletPool.count; },
      monsterEvents: function () {
        return {
          runnerSpawned: state.monsterFx.runnerSpawned,
          runnerKilled: state.monsterFx.runnerKilled,
          runnerEscaped: state.monsterFx.runnerEscaped,
          minerStrikes: state.monsterFx.minerStrikes,
          minerHits: state.monsterFx.minerHits
        };
      },
      // ROUND 5.7 daily challenge hooks (smoke/diagnostics)
      dailyInfo: function (dateStr) {
        return getDailyInfoFor(typeof dateStr === 'string' && dateStr ? dateStr : dailyTodayStr());
      },
      setDailyDateOverride: function (strOrNull) {
        dailyDateOverride = (typeof strOrNull === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(strOrNull)) ? strOrNull : null;
        updateDailyMenuUi();
        return dailyTodayStr();
      },
      startDaily: function () {
        state.forcedRunIndex = null;
        pendingDaily = true;
        startRun();
        return state.daily.active;
      },
      // ROUND 5.7b: hard-layer toggle (same selection the menu button flips)
      setDailyHard: function (v) {
        dailyHardSelected = !!v;
        updateDailyMenuUi();
        return dailyHardSelected;
      },
      buildShareCard: function () {
        var url = refreshShareCard();
        return url ? { ok: true, prefix: url.slice(0, 22), length: url.length } : { ok: false, prefix: '', length: 0 };
      },
      stepFrames: function (n) {
        // Deterministic frame-stepping helper for golden replay verification (§11.3)
        var frames = Math.max(1, Math.floor(Number(n) || 1));
        for (var i = 0; i < frames; i++) {
          tweenClockMs += FIXED_DT * 1000;
          tweenGroup.update(tweenClockMs);
          stepSimulation(FIXED_DT);
        }
        syncPresentationTimers(performance.now());
        render();
        updateHudDom();
        return state.time;
      },
      testHitTarget: function (targetId, amount, isCrit) {
        spawnDmgNum(270, 480, Number(amount) || 12, !!isCrit, Number(targetId) || 9999);
        return { activeDmgNums: dmgNumPool.count, dmgNums: state.fx.dmgNums, merges: state.fx.dmgNumMerges };
      },
      testSpawnParticles: function (count) {
        spawnParticles(270, 480, Math.max(1, Math.floor(Number(count) || 10)), '#FFD23C', 60, 140, 3, 5);
        return { activeParticles: particlePool.count, cap: getParticleBudget().maxActive };
      },
      damageEnemyType: function (type, dmg) {
        var amt = Math.max(1, Number(dmg) || 9999);
        for (var i = enemyPool.count - 1; i >= 0; i--) {
          if (enemyPool.items[i].type === type) {
            damageEnemy(i, amt, false, 0, 0);
            return true;
          }
        }
        return false;
      },
      clearEnemies: function () {
        enemyPool.clear();
        spawnWarnPool.clear();
        state.director.pendingBossPoint = null;
        return true;
      },
      setDirectorPaused: function (flag) {
        state.director.paused = !!flag;
        if (state.director.paused) spawnWarnPool.clear();
        return state.director.paused;
      },
      spawnAt: function (type, x, y, opts) {
        opts = opts || {};
        var t = ENEMY_DEFS[type] ? type : 'chaser';
        var e = spawnEnemyImmediate(t, clamp(Number(x) || 270, 12, W - 12), clamp(Number(y) || 480, 76, H - 12), {
          forceCap: true,
          baseType: opts.baseType,
          isMini: opts.isMini
        });
        if (!e) return null;
        if (typeof opts.maxHp === 'number' && opts.maxHp > 0) {
          e.maxHp = opts.maxHp;
          e.hp = opts.maxHp;
        }
        if (typeof opts.hp === 'number' && opts.hp > 0) {
          e.hp = opts.hp;
        }
        if (typeof opts.speed === 'number' && opts.speed >= 0) {
          e.speed = opts.speed;
        }
        if (typeof opts.shieldHp === 'number') {
          e.shieldHp = Math.max(0, opts.shieldHp);
        }
        return { id: e.id, type: e.type, x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp, isElite: e.isElite };
      },
      inspectEntities: function () {
        var ens = [];
        for (var i = 0; i < enemyPool.count; i++) {
          var e = enemyPool.items[i];
          ens.push({
            id: e.id, type: e.type, isElite: !!e.isElite,
            x: Number(e.x.toFixed(1)), y: Number(e.y.toFixed(1)),
            hp: Number(e.hp.toFixed(1)), maxHp: e.maxHp,
            unbalanceTimer: Number(e.unbalanceTimer.toFixed(3)),
            shockTimer: Number(e.shockTimer.toFixed(3)),
            airTimer: Number(e.airTimer.toFixed(3))
          });
        }
        var deps = [];
        for (var j = 0; j < deployPool.count; j++) {
          var d = deployPool.items[j];
          deps.push({
            kind: d.kind,
            x: Number(d.x.toFixed(1)), y: Number(d.y.toFixed(1)),
            hp: Math.round(d.hp), maxHp: Math.round(d.maxHp)
          });
        }
        var sprs = [];
        for (var k = 0; k < springPool.count; k++) {
          var sp = springPool.items[k];
          sprs.push({ x: Number(sp.x.toFixed(1)), y: Number(sp.y.toFixed(1)), cooldown: Number(sp.cooldown.toFixed(2)) });
        }
        var mns = [];
        for (var m = 0; m < minePool.count; m++) {
          var mn = minePool.items[m];
          mns.push({ x: Number(mn.x.toFixed(1)), y: Number(mn.y.toFixed(1)), triggerDelay: Number(mn.triggerDelay.toFixed(2)) });
        }
        return {
          enemies: ens,
          deployables: deps,
          springs: sprs,
          mines: mns,
          minionsCount: minionPool.count
        };
      }
    },
    perf: function () {
      return {
        fps: state.perf.fps,
        enemies: enemyPool.count,
        frameMs: state.perf.frameMs
      };
    }
  };

  // =========================================================================
  // 19. BOOTSTRAP
  // =========================================================================
  PixelSprites.init();
  initDraftGuardUi();
  selectCharacterInternal((profile.lastChar && CHARACTERS[profile.lastChar]) ? profile.lastChar : CHAR_IDS[0]);
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  // ROUND54 fix1: keep the guide's numbered badges glued to the real buttons
  window.addEventListener('resize', function () {
    if (state.onboarding && state.onboarding.open) positionOnboardingBadges();
  });
  updateRunBadge();
  updateDailyMenuUi();
  updateHudDom();
  updateDodgeUi();
  updateVfxToggleUi();
  updateDashSideUi();
  updateDashUi();
  updateMasteryCardsUi();
  updateStartLegacyUi();
  updateCodexEntryBadge();
  renderAllCharThumbs();
  window.requestAnimationFrame(mainLoop);
})();
