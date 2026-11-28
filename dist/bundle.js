/*
 * G03 星能幸存者 — 原型 v5.1 + 点触移动切片 (SLICE-ORDER)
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
  var DODGE_BANK_ADD = 10;
  var DODGE_BANK_MAX = 30;
  var DODGE_RUN_CAP = 20;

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
      initWeaponDesc: '星能发射器（开局实装强化：单发 14.4 伤害 / 2.42 射速）',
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
      posTrait: '移速 +18% · 拾取半径 +20%',
      negTrait: '基础伤害 -10%',
      initWeaponDesc: '星能发射器（开局实装强化：277 移速 / 55.2 拾取范围）',
      dmgMul: 0.90,
      fireRateMul: 1.0,
      speedMul: 1.18,
      pickupMul: 1.20,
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
      posTrait: '初始自带巨人 ×1（18 撞伤）· 生命上限 +30（130 HP）',
      negTrait: '移速 -8%',
      initWeaponDesc: '星能发射器 + 初始巨人 ×1（开局自带 1 阶撞击判定与体型光环）',
      dmgMul: 1.0,
      fireRateMul: 1.0,
      speedMul: 0.92,
      pickupMul: 1.0,
      hpBonus: 30,
      initGiant: 1
    }
  };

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

  // 21 Buffs / 8 Families / 2 Tiers (intuitive | complex)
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
      id: 'arc_slash', name: '挥砍弧刃', family: 'giant', tier: 'complex', max: 4, glyph: '☽',
      desc: '周期向移动方向挥出 140° 巨刃横扫，与巨人构筑形成近战清场组合',
      deltaText: function (s, st) {
        var d1 = Math.round(st.damage * (1.85 + s * 0.50));
        return '弧刃阶数 ' + s + ' → ' + (s + 1) + ' · 横扫伤约 ' + d1;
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
      id: 'orbit_blade', name: '环绕星刃', family: 'control', tier: 'intuitive', max: 3, glyph: '✴',
      desc: '新增绕身旋转星刃持续割伤并击退近身怪，近战与自保双绝',
      deltaText: function (s, st) {
        return '星刃数 ' + st.orbit + ' → ' + (st.orbit + 1) + ' 颗 (85%武器伤)';
      }
    },
    // Build / Deploy (#E8A33D)
    {
      id: 'turret_deploy', name: '炮塔部署', family: 'build', tier: 'intuitive', max: 3, glyph: '▲',
      desc: '脚下立刻架起琥珀自动炮塔（30秒）提供交叉火力网',
      deltaText: function (s) {
        return '炮塔槽位 ' + s + ' → ' + (s + 1) + ' 座 (立即落地开火)';
      }
    },
    {
      id: 'sapling_plant', name: '树苗种植', family: 'build', tier: 'complex', max: 3, glyph: '♣',
      desc: '脚下种下星能树苗，三阶成长成熟后定期结出 3 晶片果实',
      deltaText: function (s) {
        return '星能树 ' + s + ' → ' + (s + 1) + ' 株 (每阶10s成熟结果)';
      }
    }
  ];

  var BUFF_BY_ID = {};
  var BUFF_BY_NAME = {};
  for (var bi = 0; bi < BUFFS.length; bi++) {
    BUFF_BY_ID[BUFFS[bi].id] = BUFFS[bi];
    BUFF_BY_NAME[BUFFS[bi].name] = BUFFS[bi];
  }

  // Enemy definitions (§3, Round 2 tuned final values)
  var ENEMY_DEFS = {
    chaser:   { type: 'chaser',   name: '潮涌仔',   debut: 0,   minRun: 1, hp: 10, speed: 52,  dmg: 7,  radius: 12, xp: 1, kbRes: 1.0,  color: '#EAD8BC', stroke: '#3A2C1D' },
    dog:      { type: 'dog',      name: '疾行犬',   debut: 20,  minRun: 1, hp: 7,  speed: 140, dmg: 7,  radius: 10, xp: 1, kbRes: 1.0,  color: '#FFE042', stroke: '#4A3600' },
    charger:  { type: 'charger',  name: '冲锋角兽', debut: 42,  minRun: 1, hp: 34, speed: 78,  dmg: 9,  dashDmg: 13, radius: 16, xp: 2, kbRes: 0.5, color: '#FF8C24', stroke: '#4A1D00' },
    spitter:  { type: 'spitter',  name: '喷吐者',   debut: 65,  minRun: 1, hp: 26, speed: 84,  dmg: 7,  radius: 13, xp: 2, kbRes: 0.9,  color: '#B85CFF', stroke: '#2D0D4A' },
    splitter: { type: 'splitter', name: '分裂史莱姆', debut: 88, minRun: 1, hp: 30, speed: 48, dmg: 9,  radius: 17, xp: 1, kbRes: 0.85, color: '#47E87A', stroke: '#0D4722' },
    priest:   { type: 'priest',   name: '祭司怪',   debut: 110, minRun: 3, hp: 38, speed: 60,  dmg: 6,  radius: 14, xp: 3, kbRes: 0.85, color: '#FF3B5C', stroke: '#470614' },
    bomber:   { type: 'bomber',   name: '自爆滚球', debut: 132, minRun: 3, hp: 14, speed: 118, dmg: 9,  radius: 12, xp: 1, kbRes: 1.0,  color: '#FF5436', stroke: '#3B0F08' },
    elite:    { type: 'elite',    name: '精英首领', debut: 150, minRun: 3, hp: 153, speed: 84, dmg: 13, radius: 24, xp: 5, kbRes: 0.3,  color: '#FFD23C', stroke: '#FFF6D0' },
    boss:     { type: 'boss',     name: '虚空巨像', debut: 160, minRun: 1, hp: 1150, speed: 40, dmg: 22, radius: 52, xp: 20, kbRes: 0.05, color: '#FF3D68', stroke: '#FFE26A' }
  };

  var DEBUT_ORDER = ['dog', 'charger', 'spitter', 'splitter', 'priest', 'bomber', 'elite', 'boss'];

  // Density bands (§4, Round 2 tuned cadence within §4 bands)
  var DENSITY_BANDS = [
    { tEnd: 20,  min: 8,   max: 12,  packInt: 1.45 },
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

  function parseInitialSeed() {
    try {
      var params = new URLSearchParams(window.location.search);
      var s = params.get('seed');
      if (s !== null && s !== '') {
        var n = parseInt(s, 10);
        if (!isNaN(n)) return n >>> 0;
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
      chest:         [0.88, 0, 587, 0.01, 0.08, 0.30, 0, 1.0, 0, 0, 293, 0.06, 0.09, 0, 0, 0, 0.06, 0.85, 0.04],
      codexUnlock:   [0.72, 0, 740, 0.01, 0.06, 0.20, 0, 1.0, 0, 0, 220, 0.05, 0, 0, 0, 0, 0.04, 0.80, 0.03],

      // 8 Family Buff Pick Signatures (distinct frequency bands!)
      buff_attack:     [0.85, 0, 240, 0.01, 0.09, 0.22, 2, 1.4, 3.5, 0, 120, 0.06, 0, 0.1, 0, 0, 0.03, 0.85, 0.04],
      buff_firerate:   [0.80, 0, 540, 0.01, 0.05, 0.18, 5, 0.5, 6.0, 0, 180, 0.04, 0.05, 0, 0, 0, 0.02, 0.8, 0.03],
      buff_projectile: [0.80, 0, 880, 0.01, 0.06, 0.22, 0, 1.0, 2.0, 0, 320, 0.05, 0.06, 0, 0, 0, 0.04, 0.85, 0.03],
      buff_giant:      [0.95, 0, 88,  0.02, 0.16, 0.30, 1, 1.8, -2.5, 0, 0, 0, 0, 0.15, 0, 0.08, 0.02, 0.9, 0.06, 0, -320],
      buff_speed:      [0.78, 0, 620, 0.01, 0.07, 0.18, 0, 0.8, 12.0, 0, 0, 0, 0, 0.18, 0, 0, 0.02, 0.75, 0.03],
      buff_vital:      [0.82, 0, 440, 0.02, 0.10, 0.28, 0, 1.1, 0, 0, 220, 0.08, 0, 0, 0, 0, 0.05, 0.85, 0.04],
      buff_control:    [0.82, 0, 340, 0.01, 0.12, 0.24, 1, 1.2, -3.0, 4, 170, 0.07, 0, 0, 18, 0, 0.04, 0.8, 0.05],
      buff_build:      [0.86, 0, 190, 0.01, 0.06, 0.18, 3, 1.4, -4.0, 0, 260, 0.06, 0, 0.2, 0, 0.1, 0.02, 0.85, 0.04],

      // L2 Priority (kills with combo pitch ladder, explosions, stomp, slash)
      kill:          [0.58, 0, 330, 0.004, 0.025, 0.10, 1, 1.2, 5.5, 0, 90, 0.02, 0, 0.12, 0, 0, 0, 0.75, 0.02],
      explosion:     [0.92, 0, 95,  0.01, 0.14, 0.34, 4, 1.8, -2.0, 0, 0, 0, 0, 0.75, 0, 0.15, 0, 0.85, 0.08, 0, -520],
      giantStomp:    [0.72, 0, 74,  0.01, 0.07, 0.18, 0, 1.6, -3.5, 0, 0, 0, 0, 0.22, 0, 0, 0, 0.8, 0.04, 0, -280],
      slash:         [0.56, 0, 420, 0.005, 0.04, 0.12, 2, 0.9, -11.0, 0, 0, 0, 0, 0.32, 0, 0, 0, 0.75, 0.03],

      // L3 Priority (restrained: min interval 40ms + ±10% pitch rand)
      playerShoot:   [0.34, 0, 560, 0.003, 0.018, 0.06, 1, 1.0, -7.5, 0, 0, 0, 0, 0.04, 0, 0, 0, 0.7, 0.015],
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
      bossPhase: 1, bossSummonTimer: 0, bossRingTimer: 0, bossChargeTimer: 0,
      // Hit cooldowns (for giant contact & orbit blades)
      giantHitCd: 0, orbitHitCd: 0, slashHitCd: 0,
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

  var pBulletPool = createPool(420, function () {
    return {
      x: 0, y: 0, vx: 0, vy: 0,
      damage: 12, radius: 5, pierceLeft: 0, knockback: 60,
      life: 1.5, crit: false, isTurret: false,
      color: '#FFF2A8',
      hitIds0: -1, hitIds1: -1, hitIds2: -1, hitIds3: -1, hitCount: 0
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

  var deployPool = createPool(24, function () {
    return {
      kind: 'turret', // 'turret' | 'tree'
      x: 0, y: 0,
      life: 30, maxLife: 30, fireTimer: 0,
      plantedAt: 0, stage: 0, fruitTimer: 0,
      popScale: 1
    };
  });

  var ringFxPool = createPool(64, function () {
    return {
      x: 0, y: 0, r: 10, maxR: 80,
      life: 0.3, maxLife: 0.3,
      color: '#FFD23C', lineWidth: 4,
      kind: 'ring', // 'ring' | 'slash'
      angle: 0, arcSpan: 2.1
    };
  });

  var trailPool = createPool(36, function () {
    return { x: 0, y: 0, r: 12, life: 0.22, maxLife: 0.22, color: '#2EE6C8' };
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
  var elHudBuffs = document.getElementById('hud-buffs');
  var elDodgeBtn = document.getElementById('dodge-btn');

  var elStartOverlay = document.getElementById('start-overlay');
  var elRunBadge = document.getElementById('run-badge');
  var elStartLegacyPill = document.getElementById('start-legacy-pill');
  var elStartAdDodgeBtn = document.getElementById('start-ad-dodge-btn');
  var elStartBtn = document.getElementById('start-btn');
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

  var elDraftOverlay = document.getElementById('draft-overlay');
  var elDraftTitle = document.getElementById('draft-title');
  var elDraftSub = document.getElementById('draft-sub');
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
  var elLegacyStatus = document.getElementById('legacy-status');
  var elLegacyOptions = document.getElementById('legacy-options');
  var elLegacySkipBtn = document.getElementById('legacy-skip-btn');
  var elEndDoubleBtn = document.getElementById('end-double-btn');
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
  var MONSTER_IDS = ['chaser', 'dog', 'charger', 'spitter', 'splitter', 'priest', 'bomber', 'elite', 'boss'];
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
    var charsMap = {};
    for (var ci2 = 0; ci2 < CHAR_IDS.length; ci2++) {
      charsMap[CHAR_IDS[ci2]] = { used: false, wins: 0 };
    }
    return {
      version: 1,
      runs: 0,
      completedRuns: 0,
      totalGems: 0,
      dodgeBank: 0,
      vfxLevel: 'full',
      legacy: null,
      mastery: { flame: 0, gale: 0, maul: 0 },
      adGuard: createEmptyAdGuard(),
      codex: {
        monsters: monsters,
        buffs: buffsMap,
        weapons: {},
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
    if (rawObj.legacy && typeof rawObj.legacy === 'object' && typeof rawObj.legacy.id === 'string' && BUFF_BY_ID[rawObj.legacy.id]) {
      base.legacy = { id: rawObj.legacy.id, name: BUFF_BY_ID[rawObj.legacy.id].name, kind: rawObj.legacy.kind || 'buff' };
    }
    if (rawObj.mastery && typeof rawObj.mastery === 'object') {
      for (var i = 0; i < CHAR_IDS.length; i++) {
        var cid = CHAR_IDS[i];
        var mv = Number(rawObj.mastery[cid]);
        if (isFinite(mv) && mv >= 0) base.mastery[cid] = Math.floor(mv);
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
        var wKeys = Object.keys(rc.weapons);
        for (var w = 0; w < wKeys.length; w++) {
          var wk = wKeys[w];
          base.codex.weapons[wk] = {
            got: !!rc.weapons[wk].got,
            picks: Math.max(0, Math.floor(Number(rc.weapons[wk].picks) || 0))
          };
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
      window.localStorage.setItem(PROFILE_KEY, JSON.stringify(target));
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
      brand: '星能泡泡汽水',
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
    var before = profile.dodgeBank;
    profile.dodgeBank = clamp(Number((profile.dodgeBank + addSec).toFixed(2)), 0, DODGE_BANK_MAX);
    saveProfile(profile);
    updateDodgeUi();
    return profile.dodgeBank - before;
  }

  function updateAdGuardUi() {
    var ag = ensureAdGuardToday();
    var gRemMs = getGlobalAdCooldownRemMs();
    var cRemMs = getChargeCooldownRemMs();
    var bank = Math.max(0, profile.dodgeBank);
    var bankDisp = Math.ceil(bank);
    var isFull = bank >= DODGE_BANK_MAX - 0.01;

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
          elStartAdDodgeBtn.textContent = '今日充能已达上限（' + ag.chargeCount + '/' + AD_DAILY_CHARGE_MAX + ' · 库存 ' + bankDisp + 's/' + DODGE_BANK_MAX + 's）';
        } else if (waitMs > 0) {
          elStartAdDodgeBtn.disabled = true;
          elStartAdDodgeBtn.textContent = '充能冷却中（还剩 ' + Math.ceil(waitMs / 1000) + 's · 库存 ' + bankDisp + 's/' + DODGE_BANK_MAX + 's）';
        } else if (isFull) {
          elStartAdDodgeBtn.disabled = false;
          elStartAdDodgeBtn.textContent = '避障银行已满（' + DODGE_BANK_MAX + 's / ' + DODGE_BANK_MAX + 's）';
        } else {
          elStartAdDodgeBtn.disabled = false;
          elStartAdDodgeBtn.textContent = '看广告攒避障 +' + DODGE_BANK_ADD + 's（库存 ' + bankDisp + 's / ' + DODGE_BANK_MAX + 's）';
        }
      }
    }

    // 2) In-game HUD dodge button (spend-only; bank 0 = greyed disabled, NEVER triggers ad)
    if (elDodgeBtn) {
      var capReached = state.dodge.usedThisRun >= DODGE_RUN_CAP - 0.001;
      elDodgeBtn.classList.remove('active', 'need-ad');
      if (state.dodge.freeBonusTimer > 0.001) {
        elDodgeBtn.disabled = false;
        elDodgeBtn.classList.add('active');
        elDodgeBtn.textContent = '赠送避障 ' + Math.ceil(state.dodge.freeBonusTimer) + 's';
      } else if (capReached) {
        elDodgeBtn.disabled = true;
        elDodgeBtn.textContent = '本局避障已达上限（' + DODGE_RUN_CAP + 's）';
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
    if (state.dodge.usedThisRun >= DODGE_RUN_CAP - 0.001) {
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
    exemptionRunIndex: Math.max(1, (profile.completedRuns || 0) + 1),
    runSettled: false,
    character: 'flame',
    seed: initialSeed,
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
    legacyApplied: null,
    runCodex: {
      seen: {},
      kills: {},
      buffsGot: {},
      buffPicks: {}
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
    drafts: 0,
    pendingDrafts: 0,
    draftOptions: [],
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
      radius: 14,
      invuln: 0,
      fireCd: 0,
      slashCd: 0,
      orbitAngle: 0,
      stompDist: 0,
      trailTimer: 0,
      turretRespawnTimer: 0,
      // Tweened visual feedback properties (§11.2)
      animScaleX: 1,
      animScaleY: 1,
      animJumpY: 0,
      animFlash: 0,
      animFlashColor: '#FFFFFF'
    },

    buffs: {},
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
      packTimer: 0.25,
      debutDone: {},
      debutMixReadyAt: {},
      eliteSpawned: false,
      bossSpawned: false,
      bannerText: '',
      bannerSub: '',
      bannerColor: '#FFD23C',
      bannerTimer: 0,
      bannerScale: 1
    },

    // Juice: trauma² screen shake + hitstop + edge pulse (§11.2, §2.6 zero full-screen flash)
    juice: {
      trauma: 0,
      shakeX: 0,
      shakeY: 0,
      hitstop: 0,
      edgeAlpha: 0,
      edgeColor: '#FFD23C',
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
      buffFx: 0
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
      if (!def) continue;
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
    var newMaxHp = Math.round(baseHpRaw * masteryMul);
    var oldMaxHp = state.player.maxHp;
    state.player.maxHp = newMaxHp;
    if (healDelta && healDelta > 0) {
      state.player.hp = Math.min(newMaxHp, state.player.hp + healDelta);
    } else if (newMaxHp > oldMaxHp) {
      state.player.hp = Math.min(newMaxHp, state.player.hp + (newMaxHp - oldMaxHp));
    }

    state.player.radius = Number((BASE_PLAYER.radius * Math.pow(1.22, giantStacks)).toFixed(2));

    var st = state.stats;
    st.damage = Number(dmg.toFixed(2));
    st.fireRate = Number(fr.toFixed(3));
    st.projectiles = projs;
    st.projSpeed = Number(pSpeed.toFixed(1));
    st.projSize = Number(pSize.toFixed(2));
    st.moveSpeed = Number(spd.toFixed(2));
    st.pickupRadius = Number(pickup.toFixed(2));
    st.regen = Number(((b.regen_armor || 0) * 0.8).toFixed(2));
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
        if (ringFxPool.items[ri].kind !== 'slash') ringFxPool.freeAt(ri);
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

  function triggerEdgePulse(color, alpha, durMs) {
    var budget = getParticleBudget();
    if (!budget.edgePulseEnabled) return false;
    // Frequency gate <= 2.78 Hz (strictly <= 3/s WCAG redline; ZERO full-screen fill)
    if (state.time - state.juice.lastEdgePulseTime < EDGE_PULSE_MIN_INTERVAL_SEC) return false;
    state.juice.lastEdgePulseTime = state.time;
    state.fx.edgePulseCount++;
    state.juice.edgeColor = color;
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
    if (!budget.ringsEnabled && kind !== 'slash') return;
    var rf = ringFxPool.alloc();
    if (!rf) return;
    rf.x = x;
    rf.y = y;
    rf.r = kind === 'slash' ? maxR : 10;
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

  function showBanner(text, sub, color, dur) {
    state.director.bannerText = text;
    state.director.bannerSub = sub || '';
    state.director.bannerColor = color || '#FFD23C';
    state.director.bannerTimer = dur || 1.0;
    state.director.bannerScale = 0.6;
    new window.TWEEN.Tween(state.director, tweenGroup)
      .to({ bannerScale: 1.0 }, 180)
      .easing(window.TWEEN.Easing.Back.Out)
      .start(tweenClockMs);
  }

  // Buff Pick 4-Piece Event + 1-Second Live Demo (§7.2, all eased with tween.js)
  function triggerBuffEvent(buffDef) {
    var fam = FAMILIES[buffDef.family] || FAMILIES.attack;
    state.fx.buffFx++;
    state.lastPick = { id: buffDef.id, family: buffDef.family };

    // 1) Family-specific L1 ZzFX audio signature
    AudioEngine.playSfx('buff_' + buffDef.family, 1);

    // 2) Character kinetic reaction via tween.js (jump / pop / flash tailored to type)
    var p = state.player;
    p.animFlash = 1.0;
    p.animFlashColor = fam.color;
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
    triggerEdgePulse(fam.color, 0.72, 420);

    spawnRingFx(p.x, p.y, 125, fam.color, 0.42, 6, 'ring');
    spawnParticles(p.x, p.y, 12, fam.color, 90, 220, 3, 6, { decorative: true });

    // 4) Flying buff icon into HUD stack bar + HUD badge bounce (tween.js)
    renderHudBuffs(buffDef.id);
    launchFlyingBuffIcon(buffDef, fam.color);

    // 5) Live demonstration within 1s (immediate showcase!)
    if (buffDef.family === 'attack' || buffDef.family === 'firerate' || buffDef.family === 'projectile') {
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
      emitRadialKnockback(p.x, p.y, 130, state.stats.knockback * 1.4, 0);
    } else if (buffDef.family === 'speed' || buffDef.family === 'vital') {
      spawnRingFx(p.x, p.y, state.stats.pickupRadius, fam.color, 0.36, 3, 'ring');
    }
  }

  function launchFlyingBuffIcon(buffDef, color) {
    if (!stageWrap || !elHudBuffs) return;
    try {
      var wrapRect = stageWrap.getBoundingClientRect();
      if (wrapRect.width <= 0) return;

      var icon = document.createElement('div');
      icon.className = 'fly-buff-icon';
      icon.style.setProperty('--fam-color', color);
      icon.textContent = buffDef.glyph || '✦';
      stageWrap.appendChild(icon);

      var startX = wrapRect.width * 0.5;
      var startY = wrapRect.height * 0.48;
      var targetEl = elHudBuffs.querySelector('[data-buff-id="' + buffDef.id + '"]');
      var endX = wrapRect.width * 0.25;
      var endY = 92;
      if (targetEl) {
        var tr = targetEl.getBoundingClientRect();
        endX = (tr.left - wrapRect.left) + tr.width * 0.5;
        endY = (tr.top - wrapRect.top) + tr.height * 0.5;
      }

      var anim = { x: startX, y: startY, scale: 1.25, opacity: 1 };
      icon.style.left = startX + 'px';
      icon.style.top = startY + 'px';
      icon.style.transform = 'translate(-50%, -50%) scale(1.25)';

      new window.TWEEN.Tween(anim, tweenGroup)
        .to({ x: endX, y: endY, scale: 0.45, opacity: 0.85 }, 380)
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
    t.kind = 'turret';
    t.x = clamp(state.player.x + Math.cos(ang) * 24, 24, W - 24);
    t.y = clamp(state.player.y + Math.sin(ang) * 24, 86, H - 24);
    t.life = 30;
    t.maxLife = 30;
    t.fireTimer = 0.05; // fires almost immediately for 1s live demo
    t.plantedAt = state.time;
    t.stage = 0;
    t.fruitTimer = 0;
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
    tr.kind = 'tree';
    tr.x = clamp(state.player.x + Math.cos(ang) * 28, 28, W - 28);
    tr.y = clamp(state.player.y + Math.sin(ang) * 28, 92, H - 28);
    tr.life = 9999;
    tr.maxLife = 9999;
    tr.plantedAt = state.time;
    tr.stage = 0;
    tr.fruitTimer = 0;
    tr.popScale = 0.3;

    new window.TWEEN.Tween(tr, tweenGroup)
      .to({ popScale: 1.0 }, 300)
      .easing(window.TWEEN.Easing.Back.Out)
      .start(tweenClockMs);

    addTrauma(0.16);
    spawnRingFx(tr.x, tr.y, 44, '#8BD450', 0.28, 3, 'ring');
    spawnParticles(tr.x, tr.y, 8, '#3CF0B0', 50, 130, 3, 5, { decorative: true });
  }

  function updateDeployables(dt) {
    var turretStacks = state.buffs.turret_deploy || 0;
    var activeTurrets = 0;

    for (var i = deployPool.count - 1; i >= 0; i--) {
      var d = deployPool.items[i];
      if (d.kind === 'turret') {
        activeTurrets++;
        d.life -= dt;
        if (d.life <= 0) {
          spawnParticles(d.x, d.y, 6, '#E8A33D', 40, 100, 2, 4, { decorative: true });
          deployPool.freeAt(i);
          activeTurrets--;
          continue;
        }
        d.fireTimer -= dt;
        if (d.fireTimer <= 0) {
          var target = findNearestEnemy(d.x, d.y, 380);
          if (target) {
            d.fireTimer = 1 / 1.6; // 1.6 shots/s (§6)
            var dx = target.x - d.x;
            var dy = target.y - d.y;
            var dist = Math.hypot(dx, dy) || 1;
            spawnPlayerBullet(
              d.x, d.y,
              (dx / dist) * (state.stats.projSpeed * 0.92),
              (dy / dist) * (state.stats.projSpeed * 0.92),
              state.stats.damage * 0.60,
              Math.max(4.5, state.stats.projSize * 0.85),
              state.stats.pierce,
              state.stats.knockback * 0.65,
              true
            );
            state.deployStats.turretShots++;
            AudioEngine.playSfx('turretShoot', 3, { rand: fxRng() });
          } else {
            d.fireTimer = 0.12;
          }
        }
      } else if (d.kind === 'tree') {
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
          d.fruitTimer += dt;
          if (d.fruitTimer >= 8.0) { // Mature: drops 1 crystal fruit (= 3 XP) every 8s
            d.fruitTimer -= 8.0;
            var fa = simRng() * Math.PI * 2;
            spawnGem(
              clamp(d.x + Math.cos(fa) * 22, 16, W - 16),
              clamp(d.y + Math.sin(fa) * 22, 80, H - 16),
              3,
              'fruit'
            );
            spawnParticles(d.x, d.y - 8, 6, '#3CF0B0', 40, 110, 2, 4, { decorative: true });
          }
        }
      }
    }

    // Auto-redeploy expired turrets if player owns stacks (every 4s up to owned stacks)
    if (turretStacks > activeTurrets) {
      state.player.turretRespawnTimer += dt;
      if (state.player.turretRespawnTimer >= 4.0) {
        state.player.turretRespawnTimer = 0;
        spawnTurretAtPlayer();
      }
    } else {
      state.player.turretRespawnTimer = 0;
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

  function queueEnemySpawn(type, x, y, edgeX, edgeY, isElite, isBoss) {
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
    sw.color = isBoss ? '#FF3D68' : (isElite ? '#FFD23C' : def.color);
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

    e.id = nextEnemyUid++;
    e.type = type;
    e.baseType = opts.baseType || type;
    e.x = x;
    e.y = y;
    e.vx = 0;
    e.vy = 0;
    e.isMini = !!opts.isMini;
    e.isElite = (type === 'elite');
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
    e.giantHitCd = 0;
    e.orbitHitCd = 0;
    e.slashHitCd = 0;
    e.flankPhase = simRng() * Math.PI * 2;
    e.flankDir = simRng() < 0.5 ? -1 : 1;
    e.speedMul = 0.85 + simRng() * 0.30; // ±15% speed variance (§4)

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
      var baseChoices = ['charger', 'spitter', 'chaser'];
      var bt = opts.baseType || baseChoices[Math.floor(simRng() * baseChoices.length)];
      var bDef = ENEMY_DEFS[bt];
      e.baseType = bt;
      e.affix = simRng() < 0.5 ? 'shield' : 'haste';
      e.hp = Math.round(bDef.hp * 6 * 0.75); // §3: ×6 × 0.75, no hpMul
      e.maxHp = e.hp;
      e.shieldHp = e.affix === 'shield' ? Math.round(e.maxHp * 0.35) : 0;
      e.speed = bDef.speed * (e.affix === 'haste' ? 1.28 : 1.0);
      e.dmg = Math.round(bDef.dmg * 1.25);
      e.radius = Math.round(bDef.radius * 1.6);
      e.xp = 6;
      e.kbRes = 0.25;
      e.color = bDef.color;
      e.stroke = '#FFD23C';
    } else if (type === 'boss') {
      var bossHp = state.runIndex === 1 ? 930 : (state.runIndex === 2 ? 820 : 1300);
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
      e.color = def.color;
      e.stroke = def.stroke;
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

    recordMonsterSeen(type);
    // Immediately trim live particles whenever enemy density crosses into a tighter tier (FINISH2-ORDER #3)
    enforceParticleCap();
    return e;
  }

  // =========================================================================
  // 10B. CODEX TRACKING, SERIAL UNLOCK BANNER & PROFILE FLUSH (§4 / CODEX-ORDER)
  // =========================================================================
  var CHAPTER_1_MONSTERS = ['chaser', 'dog', 'charger', 'spitter', 'splitter'];
  var CHAPTER_2_MONSTERS = ['priest', 'bomber', 'elite', 'boss'];

  function enqueueCodexUnlock(label) {
    if (!label) return;
    var text = '图鉴解锁：' + label;
    if (state.codexBanner.text === text) return;
    if (state.codexBanner.queue.indexOf(text) >= 0) return;
    state.codexBanner.queue.push(text);
  }

  function recordMonsterSeen(type) {
    if (!ENEMY_DEFS[type]) return;
    var persisted = profile.codex.monsters[type] && profile.codex.monsters[type].seen;
    if (!persisted && !state.runCodex.seen[type]) {
      state.runCodex.seen[type] = true;
      enqueueCodexUnlock(ENEMY_DEFS[type].name);
    }
  }

  function recordMonsterKill(type) {
    if (!ENEMY_DEFS[type]) return;
    state.runCodex.kills[type] = (state.runCodex.kills[type] || 0) + 1;
  }

  function recordBuffObtained(id, isFromRunPick) {
    var def = BUFF_BY_ID[id];
    if (!def) return;
    if (state.runObtainedIds.indexOf(id) < 0) {
      state.runObtainedIds.push(id);
    }
    var persisted = profile.codex.buffs[id] && profile.codex.buffs[id].got;
    if (!persisted && !state.runCodex.buffsGot[id]) {
      state.runCodex.buffsGot[id] = true;
      if (isFromRunPick) enqueueCodexUnlock(def.name);
    }
    if (isFromRunPick) {
      state.runCodex.buffPicks[id] = (state.runCodex.buffPicks[id] || 0) + 1;
    }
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
      var kills = pM.kills + (state.runCodex.kills[mid] || 0);
      monsters[mid] = { seen: seen, kills: kills };
      if (seen) monstersSeen++;
    }

    var buffs = {};
    var buffsGot = 0;
    for (var j = 0; j < BUFFS.length; j++) {
      var bid = BUFFS[j].id;
      var pB = profile.codex.buffs[bid] || { got: false, picks: 0 };
      var got = !!(pB.got || state.runCodex.buffsGot[bid]);
      var picks = pB.picks + (state.runCodex.buffPicks[bid] || 0);
      buffs[bid] = { got: got, picks: picks };
      if (got) buffsGot++;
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
      buffsTotal: BUFFS.length,
      chapters: { 1: ch1, 2: ch2 },
      monsters: monsters,
      buffs: buffs,
      characters: JSON.parse(JSON.stringify(profile.codex.characters))
    };
  }

  function getDensityBand(t) {
    for (var i = 0; i < DENSITY_BANDS.length; i++) {
      if (t < DENSITY_BANDS[i].tEnd) return DENSITY_BANDS[i];
    }
    return DENSITY_BANDS[DENSITY_BANDS.length - 1];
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
      queueEnemySpawn('boss', ptB.x, ptB.y, ptB.edgeX, ptB.edgeY, false, true);
      AudioEngine.playSfx('bossWarn', 1);
      addTrauma(0.55);
      showBanner('警告 · 虚空巨像降临', state.runIndex === 1 ? '首局弱化形态 · 击杀即胜' : '两阶段强敌 · 击杀即胜', '#FF3D68', 1.5);
      return;
    }

    // Standard debut beat: 3–5 units from ONE side + 1s banner (§3)
    var count = (type === 'dog') ? 5 : (type === 'priest' ? 3 : 4);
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
      candidates.push({ type: 'charger', w: state.runIndex === 1 ? 6 : 10 });
    }
    if (state.director.debutDone.spitter && t >= (mixReady.spitter || 85) && countActiveType('spitter') < getSpecialistCap('spitter')) {
      candidates.push({ type: 'spitter', w: state.runIndex === 1 ? 6 : 10 });
    }
    if (state.director.debutDone.splitter && t >= (mixReady.splitter || 108) && countActiveType('splitter') < getSpecialistCap('splitter')) {
      candidates.push({ type: 'splitter', w: 10 });
    }
    if (state.runIndex >= 3) {
      if (state.director.debutDone.priest && t >= (mixReady.priest || 130) && countActiveType('priest') < getSpecialistCap('priest')) {
        candidates.push({ type: 'priest', w: 6 });
      }
      if (state.director.debutDone.bomber && t >= (mixReady.bomber || 152) && countActiveType('bomber') < getSpecialistCap('bomber')) {
        candidates.push({ type: 'bomber', w: 9 });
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

  function updateDirector(dt) {
    var t = state.time;

    // Trigger debut beats on schedule
    for (var i = 0; i < DEBUT_ORDER.length; i++) {
      var type = DEBUT_ORDER[i];
      var def = ENEMY_DEFS[type];
      if (state.runIndex >= def.minRun && t >= def.debut && !state.director.debutDone[type]) {
        triggerDebut(type);
      }
    }

    // Update pending spawn warnings
    for (var w = spawnWarnPool.count - 1; w >= 0; w--) {
      var sw = spawnWarnPool.items[w];
      sw.timer -= dt;
      if (sw.timer <= 0) {
        spawnEnemyImmediate(sw.type, sw.x, sw.y, { forceCap: sw.isBoss || sw.isElite });
        spawnWarnPool.freeAt(w);
      }
    }

    // Density-band pack spawning (§4) + Run-specific enemy-only knobs + Legacy density compensation (×1.10)
    var band = getDensityBand(t);
    var totalPresent = enemyPool.count + spawnWarnPool.count;
    var targetMin = band.min;
    var targetMax = band.max;
    if (state.runIndex === 1 && t > 100) {
      targetMin = Math.round(band.min * 0.89);
      targetMax = Math.round(band.max * 0.89);
    } else if (state.runIndex === 2 && t > 155) {
      targetMin = Math.round(band.min * 0.86);
      targetMax = Math.round(band.max * 0.86);
    }
    if (state.legacyApplied) {
      targetMin = Math.round(targetMin * 1.10);
      targetMax = Math.min(MAX_ENEMIES, Math.round(targetMax * 1.10));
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
      var intMul = state.runIndex === 1 && t > 100 ? 1.11 : 1.0;
      state.director.packTimer = band.packInt * intMul * (urgentCatchup ? 0.55 : 1.0);
    }

    if (state.director.bannerTimer > 0) {
      state.director.bannerTimer = Math.max(0, state.director.bannerTimer - dt);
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

  function spawnPlayerBullet(x, y, vx, vy, dmg, radius, pierce, kb, isTurret) {
    var b = pBulletPool.alloc();
    if (!b) return;
    var isCrit = !isTurret && simRng() < state.stats.critChance;
    b.x = x;
    b.y = y;
    b.vx = vx;
    b.vy = vy;
    b.damage = isCrit ? dmg * state.stats.critMul : dmg;
    b.radius = radius;
    b.pierceLeft = pierce;
    b.knockback = kb;
    b.life = 1.6;
    b.crit = isCrit;
    b.isTurret = !!isTurret;
    b.color = isTurret ? '#F5A623' : getPlayerBulletColor();
    b.hitIds0 = -1; b.hitIds1 = -1; b.hitIds2 = -1; b.hitIds3 = -1;
    b.hitCount = 0;
  }

  function firePlayerVolley(isShowcase) {
    var p = state.player;
    var target = findNearestEnemy(p.x, p.y, 330);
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
        false
      );
    }
    AudioEngine.playSfx('playerShoot', 3, { rand: fxRng() });
    return true;
  }

  function emitRadialKnockback(cx, cy, radius, kbForce, dmg) {
    var r2 = radius * radius;
    for (var i = enemyPool.count - 1; i >= 0; i--) {
      var e = enemyPool.items[i];
      var dx = e.x - cx;
      var dy = e.y - cy;
      var d2 = dx * dx + dy * dy;
      if (d2 <= (radius + e.radius) * (radius + e.radius) && d2 > 0.001) {
        var dist = Math.sqrt(d2);
        var nx = dx / dist;
        var ny = dy / dist;
        e.vx += nx * kbForce * e.kbRes;
        e.vy += ny * kbForce * e.kbRes;
        if (dmg > 0) {
          damageEnemy(i, dmg, false, nx * kbForce * 0.5, ny * kbForce * 0.5);
        }
      }
    }
  }

  function emitGiantStomp(isDemo) {
    var steps = getSizeSteps();
    if (steps <= 0) return;
    var p = state.player;
    var stompR = p.radius + 72 + steps * 8;
    var stompDmg = Math.max(14, state.stats.contactDmg * 0.90);
    spawnRingFx(p.x, p.y, stompR, '#8BD450', 0.34, 5, 'ring');
    addTrauma(isDemo ? 0.24 : 0.16);
    AudioEngine.playSfx('giantStomp', 2);
    emitRadialKnockback(p.x, p.y, stompR, state.stats.knockback * 1.85, stompDmg);
  }

  function performArcSlash(isDemo) {
    var stacks = state.stats.slash;
    if (stacks <= 0) return;
    var p = state.player;
    var dirX = p.faceX;
    var dirY = p.faceY;
    var nearest = findNearestEnemy(p.x, p.y, 200);
    if (nearest) {
      var nd = Math.hypot(nearest.x - p.x, nearest.y - p.y) || 1;
      dirX = (nearest.x - p.x) / nd;
      dirY = (nearest.y - p.y) / nd;
    }
    var baseAng = Math.atan2(dirY, dirX);
    var range = 112 + p.radius * 0.85 + (stacks - 1) * 14;
    var halfArc = (Math.PI * 140 / 180) * 0.5;
    var dmg = state.stats.damage * (1.85 + (stacks - 1) * 0.50);
    var isCrit = simRng() < state.stats.critChance;
    if (isCrit) dmg *= state.stats.critMul;

    spawnRingFx(p.x, p.y, range, '#A8F564', 0.24, 15, 'slash', baseAng, halfArc * 2);
    AudioEngine.playSfx('slash', 2);
    if (isDemo) addTrauma(0.14);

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
          damageEnemy(i, dmg, isCrit, nx * state.stats.knockback * 1.65, ny * state.stats.knockback * 1.65);
        }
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

  function damageEnemy(idx, amount, isCrit, kbX, kbY) {
    if (idx < 0 || idx >= enemyPool.count) return false;
    var e = enemyPool.items[idx];
    e.flashTimer = ENEMY_HIT_FLASH_SEC; // Strictly <= 2 rendered frames at 60fps (§2.6 / FINISH2-ORDER #7)

    if (kbX || kbY) {
      e.vx += (kbX || 0) * e.kbRes;
      e.vy += (kbY || 0) * e.kbRes;
    }

    var rem = amount;
    if (e.shieldHp > 0) {
      var absorbed = Math.min(e.shieldHp, rem);
      e.shieldHp -= absorbed;
      rem -= absorbed;
    }
    e.hp -= rem;

    spawnDmgNum(e.x, e.y - e.radius * 0.5, amount, isCrit, e.id);

    if (e.type === 'charger' || e.type === 'elite' || e.type === 'boss') {
      if (amount >= 14 || isCrit) addTrauma(0.11);
    }

    if (e.hp > 0) {
      AudioEngine.playSfx('hit', 3, { rand: fxRng() });
      return false;
    }

    // Enemy killed!
    var ex = e.x, ey = e.y, etype = e.type, ecolor = e.color, exp = e.xp, wasMini = e.isMini;
    enemyPool.freeAt(idx);
    state.kills++;
    recordMonsterKill(etype);
    state.hudDirty = true;

    // All kill particles (including Boss & Elite) strictly capped by enemy-count gradient killCount (8/5/3, §2.6 / FINISH2-ORDER #3).
    // Boss & Elite ceremony uses non-particle rings / edge pulses governed by the VFX switch.
    var killBudget = getParticleBudget();
    spawnParticles(ex, ey, killBudget.killCount, ecolor, 70, etype === 'boss' ? 240 : 185, 3, etype === 'boss' ? 6.5 : 5.5, { isKill: true });
    AudioEngine.playSfx('kill', 2);

    // Tank-grade death shake + Boss/Elite non-particle ring/pulse ceremony (§7.1, §2.6)
    if (etype === 'charger') addTrauma(0.32);
    else if (etype === 'elite') {
      addTrauma(0.48);
      state.juice.hitstop = Math.max(state.juice.hitstop, 0.08);
      spawnRingFx(ex, ey, 92, '#FFD23C', 0.36, 5, 'ring');
      triggerEdgePulse('#FFD23C', 0.45, 360);
    } else if (etype === 'boss') {
      addTrauma(0.85);
      state.juice.hitstop = Math.max(state.juice.hitstop, 0.14);
      spawnRingFx(ex, ey, 165, '#FF3D68', 0.48, 7, 'ring');
      spawnRingFx(ex, ey, 108, '#FFD23C', 0.36, 5, 'ring');
      triggerEdgePulse('#FF3D68', 0.60, 440);
      AudioEngine.playSfx('explosion', 2);
      // 20 XP crystal shower + immediate victory (§3)
      for (var bg = 0; bg < 20; bg++) {
        spawnGem(ex + (simRng() - 0.5) * 90, ey + (simRng() - 0.5) * 90, 1, 'xp');
      }
      enterEndPhase('won');
      return true;
    }

    // Drops
    if (etype === 'elite') {
      spawnGem(ex, ey, 5, 'chest'); // 100% chest drop (§3)
    } else {
      for (var g = 0; g < exp; g++) {
        spawnGem(ex + (simRng() - 0.5) * 14, ey + (simRng() - 0.5) * 14, 1, 'xp');
      }
    }

    // Splitter spawns 2 mini-slimes (respects 150 cap, 1 generation only, §3)
    if (etype === 'splitter' && !wasMini) {
      for (var m = 0; m < 2; m++) {
        var ang = simRng() * Math.PI * 2;
        spawnEnemyImmediate('splitter', clamp(ex + Math.cos(ang) * 14, 10, W - 10), clamp(ey + Math.sin(ang) * 14, 72, H - 10), { isMini: true });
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
          var snx = sd > 0.1 ? sdx / sd : 1;
          var sny = sd > 0.1 ? sdy / sd : 0;
          se.hp -= spDmg;
          se.flashTimer = ENEMY_HIT_FLASH_SEC;
          se.vx += snx * state.stats.knockback * 0.9 * se.kbRes;
          se.vy += sny * state.stats.knockback * 0.9 * se.kbRes;
          spawnDmgNum(se.x, se.y - se.radius * 0.5, spDmg, false, se.id);
          if (se.hp <= 0) {
            // Avoid deep recursive stack: drop gem & free cleanly
            var sx2 = se.x, sy2 = se.y, sc2 = se.color, sxp = se.xp, st2 = se.type;
            if (st2 !== 'boss') {
              enemyPool.freeAt(si);
              state.kills++;
              recordMonsterKill(st2);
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

  function hurtPlayer(amount) {
    if (state.phase !== 'playing') return;
    if (state.player.invuln > 0) return;
    state.player.hp = Math.max(0, state.player.hp - amount);
    state.player.invuln = BASE_PLAYER.invulnDur;
    state.player.animFlash = 1.0;
    state.player.animFlashColor = '#FF3B3B';
    new window.TWEEN.Tween(state.player, tweenGroup)
      .to({ animFlash: 0 }, 240)
      .easing(window.TWEEN.Easing.Cubic.Out)
      .start(tweenClockMs);

    addTrauma(0.32);
    AudioEngine.playSfx('playerHurt', 3, { rand: fxRng() });
    state.hudDirty = true;

    if (state.player.hp <= 0) {
      if (canOfferRevive()) {
        openRevivePrompt();
      } else {
        enterEndPhase('dead');
      }
    }
  }

  function openRevivePrompt() {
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
  // 12. DRAFT GENERATION & SELECTION (§6)
  // =========================================================================
  function generateDraftOptions() {
    var isEarly = state.drafts < 2; // First 2 drafts: intuitive only + splitter ×3 (§6)
    var eligible = [];
    for (var i = 0; i < BUFFS.length; i++) {
      var b = BUFFS[i];
      var stacks = state.buffs[b.id] || 0;
      if (stacks >= b.max) continue;
      if (isEarly && b.tier === 'complex' && b.id !== state.forcedOptionId) continue;
      eligible.push(b);
    }

    var picks = [];
    function hasPick(id) {
      for (var k = 0; k < picks.length; k++) if (picks[k].id === id) return true;
      return false;
    }

    // 1) Forced option from debug.forceOption(id)
    if (state.forcedOptionId) {
      var forced = BUFF_BY_ID[state.forcedOptionId];
      state.forcedOptionId = null;
      if (forced && (state.buffs[forced.id] || 0) < forced.max) {
        picks.push(forced);
      }
    }

    // 2) Guarantee at least 1 firepower item ({splitter, rapid_mod, power_core}) (§6)
    var fpIds = ['splitter', 'rapid_mod', 'power_core'];
    var hasFp = false;
    for (var p = 0; p < picks.length; p++) {
      if (fpIds.indexOf(picks[p].id) >= 0) hasFp = true;
    }
    if (!hasFp) {
      var fpPool = [];
      for (var fi = 0; fi < fpIds.length; fi++) {
        var fb = BUFF_BY_ID[fpIds[fi]];
        if (fb && (state.buffs[fb.id] || 0) < fb.max && !hasPick(fb.id)) {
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
          if (fr <= 0) { picks.push(fpPool[j2].buff); break; }
        }
      }
    }

    // 3) Fill remaining slots up to 3 distinct items
    var safety = 0;
    while (picks.length < 3 && safety < 50) {
      safety++;
      var pool = [];
      var wSum = 0;
      for (var ei = 0; ei < eligible.length; ei++) {
        var eb = eligible[ei];
        if (hasPick(eb.id)) continue;
        var weight = 1;
        if (eb.id === 'splitter' && isEarly) weight = 3; // §6: splitter ×3 in first two rounds
        if (getSizeSteps() > 0 && (eb.id === 'giant' || eb.id === 'arc_slash' || eb.id === 'orbit_blade')) {
          weight *= 2.2; // Melee build tag synergy
        }
        pool.push({ buff: eb, w: weight });
        wSum += weight;
      }
      if (pool.length === 0) break;
      var roll = simRng() * wSum;
      for (var pi = 0; pi < pool.length; pi++) {
        roll -= pool[pi].w;
        if (roll <= 0) {
          picks.push(pool[pi].buff);
          break;
        }
      }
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
      btn.classList.toggle('draft-card-arming', !armed);
      btn.setAttribute('aria-disabled', armed ? 'false' : 'true');
      btn.dataset.armed = armed ? 'true' : 'false';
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

    elDraftTitle.textContent = isChest ? '宝箱奖励 · 额外三选一' : ('星能升级 Lv.' + state.level + ' · 三选一');
    elDraftSub.textContent = state.drafts < 2 ? '前期核心强化（点选立即实演）' : '全流派强化已解锁（点选立即实演）';
    elDraftCards.innerHTML = '';

    for (var i = 0; i < picks.length; i++) {
      (function (idx, buff) {
        var fam = FAMILIES[buff.family];
        var curStacks = state.buffs[buff.id] || 0;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'draft-card draft-card-arming draft-card-entering';
        btn.dataset.index = String(idx);
        btn.dataset.buffId = buff.id;
        btn.dataset.armed = 'false';
        btn.setAttribute('aria-disabled', 'true');
        btn.style.setProperty('--fam-color', fam.color);
        btn.style.animationDuration = DRAFT_GUARD.enterAnimMs + 'ms';
        btn.style.animationDelay = (idx * DRAFT_GUARD.enterStaggerMs) + 'ms';

        var deltaStr = buff.deltaText(curStacks, state.stats, state);
        btn.innerHTML =
          '<div class="card-top">' +
            '<div class="card-name-wrap">' +
              '<span class="card-icon">' + buff.glyph + '</span>' +
              '<span class="card-name">' + buff.name + '</span>' +
            '</div>' +
            '<div class="card-badges">' +
              '<span class="card-family-tag">' + fam.name + '</span>' +
              '<span class="card-stack">层数 ' + curStacks + '/' + buff.max + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="card-delta">' + deltaStr + '</div>' +
          '<div class="card-desc">' + buff.desc + '</div>' +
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

    elDraftOverlay.classList.remove('hidden');
    window.requestAnimationFrame(function () {
      if (draftGuard.active && draftGuard.openedAtMs === openedNow) {
        draftGuard.animRafReady = true;
      }
    });
    updateDraftGuardUi(openedNow);
  }

  function applyDraftPick(index, opts) {
    if (state.phase !== 'draft') return false;
    if (index < 0 || index >= state.draftOptions.length) return false;
    var bypassArming = !!(opts && opts.bypassArming);
    if (!bypassArming && !isDraftInteractive(performance.now())) {
      draftGuard.swallowedClicks++;
      return false;
    }
    var id = state.draftOptions[index];
    var buff = BUFF_BY_ID[id];
    if (!buff) return false;

    state.buffs[id] = (state.buffs[id] || 0) + 1;
    recordBuffObtained(id, true);
    state.drafts++;
    state.pendingDrafts = Math.max(0, state.pendingDrafts - 1);

    var healDelta = 0;
    if (id === 'armor_plate') healDelta = 25;
    else if (id === 'regen_armor') healDelta = 15;
    recalcStats(healDelta);
    if (healDelta > 0) {
      spawnDmgNum(state.player.x, state.player.y - state.player.radius - 6, healDelta, false, -1, 'heal');
    }

    elDraftOverlay.classList.add('hidden');
    resetDraftGuard();
    state.draftOptions = [];
    state.phase = 'playing';
    state.input.keys = {};
    clearAllInputAndStop(false);
    state.input.swallowUntilMs = performance.now() + TAP_CTRL.swallowMs;

    // Trigger 4-piece buff event + 1s live demo (§7.2)
    triggerBuffEvent(buff);
    updateHudDom();

    // If another level-up/chest draft is queued, open it cleanly on next tick
    if (state.pendingDrafts > 0) {
      openDraftScreen(false);
    }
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
    if (snapFacing) {
      state.input.markerPop = 1.0;
      var dx = tx - p.x;
      var dy = ty - p.y;
      if (dx * dx + dy * dy > 1) {
        var ang = Math.atan2(dy, dx);
        p.faceAngle = ang;
        p.faceX = Math.cos(ang);
        p.faceY = Math.sin(ang);
        if (p.__damp) p.__damp.velocity_faceAngle = 0;
      }
    }
  }

  function updatePlayerMovement(dt) {
    var p = state.player;
    var inp = state.input;

    inp.markerPulse += dt * 5.4;
    if (inp.markerPop > 0) inp.markerPop = Math.max(0, inp.markerPop - dt * 5.0);
    if (inp.stopFlashTimer > 0) inp.stopFlashTimer = Math.max(0, inp.stopFlashTimer - dt);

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
      if (state.dodge.usedThisRun >= DODGE_RUN_CAP - 0.0001 || profile.dodgeBank <= 0.0001) {
        state.dodge.active = false;
        saveProfile(profile);
        updateDodgeUi();
      } else {
        var stepUse = Math.min(dt, profile.dodgeBank, DODGE_RUN_CAP - state.dodge.usedThisRun);
        profile.dodgeBank = Math.max(0, profile.dodgeBank - stepUse);
        state.dodge.usedThisRun = Math.min(DODGE_RUN_CAP, state.dodge.usedThisRun + stepUse);
        state.dodge.saveAccum += stepUse;
        dodgeActive = true;

        if (state.dodge.usedThisRun >= DODGE_RUN_CAP - 0.0001) {
          state.dodge.usedThisRun = DODGE_RUN_CAP;
          state.dodge.active = false;
          saveProfile(profile);
          showBanner('本局避障已达上限（' + DODGE_RUN_CAP + 's）', '下局可继续使用库存余额', '#FFD23C', 1.2);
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
        var desiredSpeed = vmax;
        if (dist < TAP_CTRL.slowRadius) {
          var ramp = (dist - TAP_CTRL.arriveRadius) / (TAP_CTRL.slowRadius - TAP_CTRL.arriveRadius);
          desiredSpeed = vmax * clamp(ramp, 0.12, 1);
          if (dist < TAP_CTRL.microRadius) {
            desiredSpeed *= TAP_CTRL.microFactor;
          }
        }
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

  function stepSimulation(dt) {
    if (state.phase !== 'playing' || state.adPaused) return;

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

    // Player passive HP regen
    if (st.regen > 0 && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + st.regen * dt);
    }
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);

    // 1) Player movement (Tap-to-move Arrive + spring steering + WASD)
    updatePlayerMovement(dt);

    // 2) Spawn director
    updateDirector(dt);

    // 3) Auto-fire weapon
    p.fireCd -= dt;
    if (p.fireCd <= 0 && enemyPool.count > 0) {
      if (firePlayerVolley(false)) {
        p.fireCd = 1 / st.fireRate;
      }
    }

    // 4) Arc Slash melee skill (§6)
    if (st.slash > 0) {
      p.slashCd -= dt;
      if (p.slashCd <= 0) {
        p.slashCd = 0.95 / (1 + (st.slash - 1) * 0.15);
        performArcSlash(false);
      }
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

    // 7) Update Deployables (Turrets & Sapling Trees)
    updateDeployables(dt);

    // 8) Update Orbit Blades (§6)
    if (st.orbit > 0) {
      p.orbitAngle += dt * 4.6;
      var orbR = p.radius + 46;
      var orbDmg = st.damage * 0.85;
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
                oe.orbitHitCd = 0.22;
                var od = Math.hypot(oe.x - p.x, oe.y - p.y) || 1;
                damageEnemy(eIdx, orbDmg, false, ((oe.x - p.x) / od) * st.knockback * 1.15, ((oe.y - p.y) / od) * st.knockback * 1.15);
              }
            }
          }
        }
      }
    }

    // 9) Update Enemies (AI, flanking, separation, giant contact, player collision)
    updateEnemies(dt);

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

  function updateEnemies(dt) {
    var p = state.player;
    var st = state.stats;
    var giantSteps = getSizeSteps();

    for (var i = enemyPool.count - 1; i >= 0; i--) {
      var e = enemyPool.items[i];
      if (e.giantHitCd > 0) e.giantHitCd = Math.max(0, e.giantHitCd - dt);
      if (e.orbitHitCd > 0) e.orbitHitCd = Math.max(0, e.orbitHitCd - dt);
      if (e.slashHitCd > 0) e.slashHitCd = Math.max(0, e.slashHitCd - dt);

      var dx = p.x - e.x;
      var dy = p.y - e.y;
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

      if (e.type === 'boss') {
        // Boss 2-phase logic (§3)
        if (e.bossPhase === 1 && e.hp <= e.maxHp * 0.70) {
          e.bossPhase = 2;
          addTrauma(0.40);
          spawnRingFx(e.x, e.y, 140, '#FF2EF5', 0.42, 6, 'ring');
          showBanner('巨像暴走 · 二阶段', state.runIndex === 1 ? '冲锋突袭启动' : '冲锋 + 环形洋红弹幕', '#FF2EF5', 1.1);
        }

        if (e.aiState === 1) {
          // Telegraphing charge (0.7s)
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 2;
            e.aiTimer = 0.48;
          }
        } else if (e.aiState === 2) {
          // Charging dash
          moveX = e.dashDirX * 390;
          moveY = e.dashDirY * 390;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 0;
            e.bossChargeTimer = 4.6;
          }
        } else {
          // Normal boss pursuit
          moveX = nx * spd;
          moveY = ny * spd;

          if (e.bossPhase === 1) {
            e.bossSummonTimer -= dt;
            if (e.bossSummonTimer <= 0) {
              e.bossSummonTimer = 4.0;
              for (var s = 0; s < 3; s++) {
                var sa = simRng() * Math.PI * 2;
                var sx = clamp(e.x + Math.cos(sa) * (e.radius + 26), 16, W - 16);
                var sy = clamp(e.y + Math.sin(sa) * (e.radius + 26), 80, H - 16);
                queueEnemySpawn('chaser', sx, sy, sx, sy, false, false);
              }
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

      // Keep priest / spitter inside arena once entered
      if (e.type === 'priest' || e.type === 'spitter') {
        if (e.x > 14 && e.x < W - 14 && e.y > 76 && e.y < H - 14) {
          e.x = clamp(e.x, 14, W - 14);
          e.y = clamp(e.y, 76, H - 14);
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
        var died = damageEnemy(i, st.contactDmg, false, gnx * st.knockback * 2.2, gny * st.knockback * 2.2);
        if (died) continue;
        // Re-check distance after strong knockback push
        e.x += gnx * 9 * e.kbRes;
        e.y += gny * 9 * e.kbRes;
        pDist = Math.hypot(e.x - p.x, e.y - p.y);
      }

      // Enemy contact damage against player (0.4s invuln window, §3)
      if (pDist < hitDist - 1.5) {
        var cDmg = (behavior === 'charger' && e.aiState === 2) ? (ENEMY_DEFS.charger.dashDmg || 16) : e.dmg;
        hurtPlayer(Math.round(cDmg * auraMul));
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
    AudioEngine.playSfx('enemyShoot', 3, { rand: fxRng() });
    var offset = simRng() * 0.4;
    for (var i = 0; i < count; i++) {
      var ang = offset + (i * Math.PI * 2) / count;
      spawnEnemyBullet(x, y, Math.cos(ang) * speed, Math.sin(ang) * speed, damage);
    }
  }

  function bulletAlreadyHit(b, enemyId) {
    return (b.hitCount > 0 && b.hitIds0 === enemyId) ||
           (b.hitCount > 1 && b.hitIds1 === enemyId) ||
           (b.hitCount > 2 && b.hitIds2 === enemyId) ||
           (b.hitCount > 3 && b.hitIds3 === enemyId);
  }

  function recordBulletHit(b, enemyId) {
    if (b.hitCount === 0) b.hitIds0 = enemyId;
    else if (b.hitCount === 1) b.hitIds1 = enemyId;
    else if (b.hitCount === 2) b.hitIds2 = enemyId;
    else if (b.hitCount === 3) b.hitIds3 = enemyId;
    b.hitCount++;
  }

  function updatePlayerBullets(dt) {
    for (var i = pBulletPool.count - 1; i >= 0; i--) {
      var b = pBulletPool.items[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) {
        pBulletPool.freeAt(i);
        continue;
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
              recordBulletHit(b, e.id);
              var bSpd = Math.hypot(b.vx, b.vy) || 1;
              damageEnemy(eIdx, b.damage, b.crit, (b.vx / bSpd) * b.knockback, (b.vy / bSpd) * b.knockback);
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
      var dx = p.x - b.x;
      var dy = p.y - b.y;
      var rr = p.radius + b.radius - 2;
      if (dx * dx + dy * dy <= rr * rr) {
        eBulletPool.freeAt(i);
        hurtPlayer(b.damage);
      }
    }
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

          spawnParticles(p.x, p.y, kind === 'chest' ? 10 : 3, kind === 'chest' ? '#FFD23C' : '#3CF0B0', 40, 120, 2, 4, { decorative: true });
          if (kind === 'chest') {
            spawnDmgNum(p.x, p.y - p.radius, '宝箱!', false, -1, 'pickup');
            AudioEngine.playSfx('chest', 1);
            addTrauma(0.26);
            state.pendingDrafts++;
            if (state.phase === 'playing') openDraftScreen(true);
          } else {
            if (kind === 'fruit') spawnDmgNum(p.x, p.y - p.radius, '+' + val, false, -1, 'pickup');
            state.runGemsCollected += val;
            AudioEngine.playSfx('pickup', 3, { rand: fxRng() });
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

      // Orbit Star-Blade (silver-blue dagger from weapons-lineup.webp top-right)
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
      var boltColors = ['#FFF2A8', '#FF8859', '#FFE066', '#6BE0FF', '#A4F066', '#F5A623'];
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

    // 1) Near-black warm arena floor (#16110C, zero purple-blue gradient!)
    c.fillStyle = '#16110C';
    c.fillRect(0, 0, W, H);

    // Subtle warm pixel-grid arena floor + sparse tactile stone specks
    c.strokeStyle = 'rgba(255, 224, 180, 0.045)';
    c.lineWidth = 1;
    c.beginPath();
    for (var gx = 60; gx < W; gx += 60) {
      c.moveTo(gx, 0); c.lineTo(gx, H);
    }
    for (var gy = 60; gy < H; gy += 60) {
      c.moveTo(0, gy); c.lineTo(W, gy);
    }
    c.stroke();
    c.fillStyle = 'rgba(255, 220, 175, 0.05)';
    for (var tx = 30; tx < W; tx += 120) {
      for (var ty = 90; ty < H; ty += 120) {
        c.fillRect(tx, ty, 3, 3);
        c.fillRect(tx + 54, ty + 48, 3, 3);
      }
    }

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
      if (rf.kind === 'slash') {
        // Chunky pixel-stepped crescent slash matching weapons-lineup.webp cyan-jade scimitar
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
          c.fillStyle = '#165E4A';
          c.fillRect(sx - sz, sy - sz, sz * 2, sz * 2);
          c.fillStyle = '#3CF0B0';
          c.fillRect(sx - Math.round(sz * 0.7), sy - Math.round(sz * 0.7), Math.round(sz * 1.4), Math.round(sz * 1.4));
          c.fillStyle = '#D4FFF0';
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

    // 9) Player + Build-on-body (Giant rings, Dominant family aura, Orbit blades)
    renderPlayer(c);

    // 10) Player Bullets — Pre-baked pixel energy bolts (warm family colors — NEVER magenta!)
    for (var pb = 0; pb < pBulletPool.count; pb++) {
      var b = pBulletPool.items[pb];
      var bSp = PixelSprites.getBolt(b.color);
      var bSz = Math.max(10, Math.round(b.radius * 2.4));
      c.drawImage(bSp.canvas, Math.round(b.x - bSz * 0.5), Math.round(b.y - bSz * 0.5), bSz, bSz);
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
    if (state.director.bannerTimer > 0 && state.director.bannerText) {
      c.save();
      var ba = Math.min(1, state.director.bannerTimer * 2.5);
      c.globalAlpha = ba;
      c.translate(W * 0.5, 162);
      c.scale(state.director.bannerScale, state.director.bannerScale);
      c.fillStyle = 'rgba(20, 14, 10, 0.90)';
      c.strokeStyle = state.director.bannerColor;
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
    } else if (state.codexBanner.timer > 0 && state.codexBanner.text) {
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

    // 16) Screen-edge Buff/Level Pulse (thin border stroke ONLY; ZERO full-screen flash, gated <= 3 Hz, §2.6)
    if (state.juice.edgeAlpha > 0.01 && getParticleBudget().edgePulseEnabled) {
      c.save();
      c.globalAlpha = state.juice.edgeAlpha;
      c.strokeStyle = state.juice.edgeColor;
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
    var turretSp = PixelSprites.get('dep_turret');
    for (var i = 0; i < deployPool.count; i++) {
      var d = deployPool.items[i];
      c.save();
      c.translate(Math.round(d.x), Math.round(d.y));
      c.scale(d.popScale, d.popScale);
      if (d.kind === 'turret') {
        // Pre-baked pixel spider-leg turret (from weapons-lineup.webp)
        c.drawImage(turretSp.canvas, -Math.round(turretSp.w * 0.5), -Math.round(turretSp.h * 0.5));
        // Remaining lifetime arc
        var lf = Math.max(0, d.life / d.maxLife);
        c.strokeStyle = 'rgba(232,163,61,0.75)';
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(0, 0, 19, -Math.PI * 0.5, -Math.PI * 0.5 + lf * Math.PI * 2);
        c.stroke();
      } else {
        // Pre-baked pixel sapling/tree stages 0..3
        var tSp = PixelSprites.get('dep_tree_' + Math.min(3, Math.max(0, d.stage)));
        c.drawImage(tSp.canvas, -Math.round(tSp.w * 0.5), -Math.round(tSp.h * 0.55));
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
      var sp = g.kind === 'chest' ? spChest : (g.kind === 'fruit' ? spFruit : spXp);
      var dw = Math.round(sp.w * pulse);
      var dh = Math.round(sp.h * pulse);
      c.drawImage(sp.canvas, Math.round(g.x - dw * 0.5), Math.round(g.y - dh * 0.5), dw, dh);
    }
  }

  function renderEnemies(c) {
    var p = state.player;
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      var hitFlash = e.flashTimer > 0;
      var beh = e.isElite ? e.baseType : e.type;
      var r = e.radius;

      // Pick pre-baked pixel sprite matching assets-ref/*.webp
      var spKey = 'enemy_chaser';
      if (e.type === 'boss') {
        spKey = e.bossPhase === 2 ? 'enemy_boss_p2' : 'enemy_boss';
      } else if (e.isElite) {
        spKey = 'enemy_elite';
      } else if (e.type === 'splitter' && e.isMini) {
        spKey = 'enemy_splitter_mini';
      } else if (e.type === 'spitter') {
        spKey = e.aiState === 1 ? 'enemy_spitter_charge' : 'enemy_spitter';
      } else if (e.type === 'bomber') {
        var blink = e.fuseActive && (Math.sin((0.8 - e.fuseTimer) * (22 + (0.8 - e.fuseTimer) * 45)) > 0);
        spKey = blink ? 'enemy_bomber_lit' : 'enemy_bomber';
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

      // Target draw size anchored tightly to logical collision radius (silhouette fidelity)
      var targetScale = (r * 2.25) / Math.max(sp.w, sp.h);
      if (e.type === 'boss') targetScale = (r * 2.15) / sp.w;
      else if (e.isElite) targetScale = (r * 2.35) / sp.w;
      var dw = Math.max(12, Math.round(sp.w * targetScale * sx));
      var dh = Math.max(12, Math.round(sp.h * targetScale * sy));
      var flipX = (p.x < e.x) && (e.type === 'dog' || e.type === 'spitter');

      var drawX = Math.round(e.x);
      var drawY = Math.round(e.y + bobY);

      if (flipX) {
        c.save();
        c.translate(drawX, drawY);
        c.scale(-1, 1);
        c.drawImage(img, -Math.round(dw * 0.5), -Math.round(dh * 0.5), dw, dh);
        c.restore();
      } else {
        c.drawImage(img, drawX - Math.round(dw * 0.5), drawY - Math.round(dh * 0.5), dw, dh);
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
    }
  }

  function renderPlayer(c) {
    var p = state.player;
    var giantSteps = getSizeSteps();
    var domFam = getDominantFamily();

    c.save();
    c.translate(Math.round(p.x), Math.round(p.y + p.animJumpY));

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

    // Orbit star-blades — pre-baked silver-blue pixel dagger (from weapons-lineup.webp)
    if (state.stats.orbit > 0) {
      var bladeSp = PixelSprites.get('wpn_orbit_blade');
      var orbR = p.radius + 44;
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

    c.scale(p.animScaleX * flipHero, p.animScaleY);
    c.drawImage(heroImg, -Math.round(hw * 0.5), -Math.round(hh * 0.56), hw, hh);

    c.restore();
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

    c.fillStyle = boss.bossPhase === 2 ? '#FF2EF5' : '#FF3D68';
    roundRect(c, bx + 2, by + 2, Math.max(0, (bw - 4) * ratio), bh - 4, 6);
    c.fill();

    c.font = "800 12px 'ZCOOL KuaiLe','Baloo 2',sans-serif";
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#FFF6E8';
    c.fillText('虚空巨像 ' + Math.ceil(boss.hp) + ' / ' + boss.maxHp, W * 0.5, by + bh * 0.5);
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
    var keys = Object.keys(state.buffs);
    for (var i = 0; i < keys.length; i++) {
      var id = keys[i];
      var stacks = state.buffs[id] || 0;
      if (stacks <= 0) continue;
      var def = BUFF_BY_ID[id];
      if (!def) continue;
      var fam = FAMILIES[def.family];
      var div = document.createElement('div');
      div.className = 'hud-buff-item';
      div.dataset.buffId = id;
      div.style.setProperty('--fam-color', fam.color);
      div.innerHTML =
        '<span class="buff-glyph">' + def.glyph + '</span>' +
        '<span class="buff-name">' + def.name + '</span>' +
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
    elHpLabel.textContent = '生命 ' + Math.ceil(p.hp) + ' / ' + Math.round(p.maxHp);

    var xpPct = Math.max(0, Math.min(100, (state.xp / state.xpNext) * 100));
    elXpFill.style.width = xpPct.toFixed(1) + '%';
    elXpLabel.textContent = '晶片 ' + Math.floor(state.xp) + ' / ' + state.xpNext;

    state.hudDirty = false;
  }

  function updateRunBadge() {
    var r = state.forcedRunIndex !== null ? state.forcedRunIndex : state.runIndex;
    var label = r === 1 ? '新手热身档（前5种怪 + 弱化巨像）' : (r === 2 ? '标准挑战档（完整巨像）' : '全阵容高压档（祭司/自爆/精英解锁）');
    elRunBadge.textContent = '第 ' + r + ' 局 · ' + label;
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

  function updateStartLegacyUi() {
    if (!elStartLegacyPill) return;
    if (profile.legacy && BUFF_BY_ID[profile.legacy.id]) {
      var bDef = BUFF_BY_ID[profile.legacy.id];
      elStartLegacyPill.textContent = '传承槽已就绪：' + bDef.glyph + ' ' + bDef.name + '（开局自动带入 ×1 · 敌密 ×1.10）';
      elStartLegacyPill.classList.remove('hidden');
    } else {
      elStartLegacyPill.classList.add('hidden');
    }
  }

  function selectLegacySlot(buffId) {
    if (buffId === null) {
      if (elLegacySkipBtn) elLegacySkipBtn.classList.add('chosen');
      var chips0 = elLegacyOptions ? elLegacyOptions.querySelectorAll('.legacy-chip') : [];
      for (var c0 = 0; c0 < chips0.length; c0++) chips0[c0].classList.remove('chosen');
      if (elLegacyStatus) {
        elLegacyStatus.textContent = profile.legacy
          ? ('本次不覆盖 · 保留原槽：' + profile.legacy.name)
          : '本次不传承 · 传承槽为空';
      }
      return true;
    }
    var def = BUFF_BY_ID[buffId];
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

  function renderLegacySelector() {
    if (!elLegacyOptions) return;
    elLegacyOptions.innerHTML = '';
    if (elLegacySkipBtn) elLegacySkipBtn.classList.remove('chosen');
    if (elLegacyStatus) {
      elLegacyStatus.textContent = profile.legacy
        ? ('当前传承槽：' + profile.legacy.name + '（点击下方可替换）')
        : '当前传承槽：空（点选一件带入下局）';
    }
    if (!state.runObtainedIds || state.runObtainedIds.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'legacy-empty';
      empty.textContent = '本局尚未获得可传承强化（获得任意草案强化后可传承）';
      elLegacyOptions.appendChild(empty);
      return;
    }
    for (var i = 0; i < state.runObtainedIds.length; i++) {
      (function (bid) {
        var def = BUFF_BY_ID[bid];
        if (!def) return;
        var fam = FAMILIES[def.family] || FAMILIES.attack;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'legacy-chip';
        btn.dataset.legacyId = def.id;
        btn.style.setProperty('--fam-color', fam.color);
        btn.textContent = def.glyph + ' ' + def.name;
        btn.addEventListener('click', function () {
          selectLegacySlot(def.id);
        });
        elLegacyOptions.appendChild(btn);
      })(state.runObtainedIds[i]);
    }
  }

  function clearRunStateOnly() {
    enemyPool.clear();
    spawnWarnPool.clear();
    pBulletPool.clear();
    eBulletPool.clear();
    gemPool.clear();
    particlePool.clear();
    dmgNumPool.clear();
    deployPool.clear();
    ringFxPool.clear();
    trailPool.clear();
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
    state.legacyApplied = null;
    state.runCodex = { seen: {}, kills: {}, buffsGot: {}, buffPicks: {} };
    state.codexBanner = { queue: [], text: '', timer: 0, dur: 0.95 };
    state.dodge.active = false;
    state.dodge.usedThisRun = 0;
    state.dodge.freeBonusTimer = 0;
    state.dodge.saveAccum = 0;
    state.drafts = 0;
    state.pendingDrafts = 0;
    state.draftOptions = [];
    resetDraftGuard();
    draftGuard.swallowedClicks = 0;
    state.lastPick = null;
    state.buffs = {};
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
    // Advance meta run count unless forced via debug.setRunIndex (difficulty tier semantics unchanged)
    if (state.forcedRunIndex !== null) {
      state.runIndex = state.forcedRunIndex;
    } else {
      var prev = loadMetaRunCount();
      var nextRun = prev + 1;
      saveMetaRunCount(nextRun);
      state.runIndex = nextRun;
    }
    // Snapshot newbie exemption ordinal from completed (settled) runs (FINISH2-ORDER #2)
    state.exemptionRunIndex = (profile.completedRuns || 0) + 1;
    state.runSettled = false;

    // Re-seed deterministic RNG
    simRng = createMulberry32(state.seed);
    fxRng = createMulberry32(state.seed ^ 0x9E3779B9);
    nextEnemyUid = 1;

    // Clear all pools
    enemyPool.clear();
    spawnWarnPool.clear();
    pBulletPool.clear();
    eBulletPool.clear();
    gemPool.clear();
    particlePool.clear();
    dmgNumPool.clear();
    deployPool.clear();
    ringFxPool.clear();
    trailPool.clear();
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
    state.legacyApplied = null;
    state.runCodex = { seen: {}, kills: {}, buffsGot: {}, buffPicks: {} };
    state.codexBanner = { queue: [], text: '', timer: 0, dur: 0.95 };
    state.dodge.active = false;
    state.dodge.usedThisRun = 0;
    state.dodge.freeBonusTimer = 0;
    state.dodge.saveAccum = 0;
    state.adPaused = false;
    state.drafts = 0;
    state.pendingDrafts = 0;
    state.draftOptions = [];
    resetDraftGuard();
    draftGuard.swallowedClicks = 0;
    state.lastPick = null;
    state.buffs = {};

    var ch = CHARACTERS[state.character] || CHARACTERS.flame;
    if (ch.initGiant > 0) {
      state.buffs.giant = ch.initGiant;
    }

    // Apply Legacy Carry-Over item automatically at run start (§4)
    var legacyDef = null;
    if (profile.legacy && BUFF_BY_ID[profile.legacy.id]) {
      legacyDef = BUFF_BY_ID[profile.legacy.id];
      state.legacyApplied = { id: legacyDef.id, name: legacyDef.name };
      state.buffs[legacyDef.id] = (state.buffs[legacyDef.id] || 0) + 1;
      recordBuffObtained(legacyDef.id, false);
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
    p.slashCd = 0.2;
    p.orbitAngle = 0;
    p.stompDist = 0;
    p.trailTimer = 0;
    p.turretRespawnTimer = 0;
    p.animScaleX = 1;
    p.animScaleY = 1;
    p.animJumpY = 0;
    p.animFlash = 0;

    state.player.maxHp = 0;
    recalcStats(0);
    state.player.hp = state.player.maxHp;

    state.deployStats.turretShots = 0;
    state.director.packTimer = 0.10;
    state.director.debutDone = {};
    state.director.debutMixReadyAt = {};
    state.director.eliteSpawned = false;
    state.director.bossSpawned = false;
    state.director.bannerText = '';
    state.director.bannerSub = '';
    state.director.bannerTimer = 0;

    if (legacyDef) {
      if (legacyDef.id === 'turret_deploy') spawnTurretAtPlayer();
      else if (legacyDef.id === 'sapling_plant') spawnTreeAtPlayer();
      var legFam = FAMILIES[legacyDef.family] || FAMILIES.attack;
      showBanner('传承带入：' + legacyDef.name, '敌方密度补偿 ×1.10 已生效', legFam.color, 1.4);
    }

    state.juice.trauma = 0;
    state.juice.shakeX = 0;
    state.juice.shakeY = 0;
    state.juice.hitstop = 0;
    state.juice.edgeAlpha = 0;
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

    AudioEngine.resetRunCounters();
    AudioEngine.startBgm();

    elStartOverlay.classList.add('hidden');
    if (elCharDetailOverlay) elCharDetailOverlay.classList.add('hidden');
    detailOpenCharId = null;
    elDraftOverlay.classList.add('hidden');
    elEndOverlay.classList.add('hidden');
    if (elReviveOverlay) elReviveOverlay.classList.add('hidden');

    renderHudBuffs(null);
    updateHudDom();
    updateDodgeUi();
  }

  function enterEndPhase(outcome) {
    if (state.runSettled) return;
    state.runSettled = true;
    state.phase = outcome; // 'won' | 'dead'
    state.dodge.active = false;
    clearAllInputAndStop(false);
    elDraftOverlay.classList.add('hidden');
    if (elReviveOverlay) elReviveOverlay.classList.add('hidden');
    elEndOverlay.classList.remove('hidden');

    // Compute run gem payout, increment completedRuns (+1 settled run, win or loss) & mastery (+1), flush codex & persist profile
    state.endGemsBase = Math.max(10, Math.floor(state.runGemsCollected + state.kills * 0.5 + (outcome === 'won' ? 50 : 0)));
    state.endGemsFinal = state.endGemsBase;
    state.doubleAdUsed = false;
    profile.completedRuns = (profile.completedRuns || 0) + 1;
    profile.totalGems += state.endGemsBase;
    profile.mastery[state.character] = (profile.mastery[state.character] || 0) + 1;
    flushRunCodexToProfile(outcome);
    saveProfile(profile);
    updateMasteryCardsUi();
    updateStartLegacyUi();
    renderLegacySelector();

    elEndPanel.classList.toggle('end-win', outcome === 'won');
    elEndPanel.classList.toggle('end-dead', outcome === 'dead');
    elEndTitle.textContent = outcome === 'won' ? '防线守稳 · 胜利' : '防线失守';
    elEndSubtitle.textContent = outcome === 'won'
      ? (state.time < MATCH_DURATION ? '提前击溃虚空巨像！' : '成功撑满 180 秒高密度潮汐！')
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
      // Hold-drag target follow with -64px vertical offset to avoid finger occlusion
      setMoveTarget(pt.x, pt.y + TAP_CTRL.dragOffsetY, false);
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

  elRestartBtn.addEventListener('click', function () {
    elEndOverlay.classList.add('hidden');
    elStartOverlay.classList.remove('hidden');
    state.phase = 'ready';
    updateRunBadge();
    updateDodgeUi();
    updateMasteryCardsUi();
    updateStartLegacyUi();
  });

  if (elLegacySkipBtn) {
    elLegacySkipBtn.addEventListener('click', function () {
      selectLegacySlot(null);
    });
  }

  if (elStartAdDodgeBtn) {
    elStartAdDodgeBtn.addEventListener('click', function () {
      triggerStartDodgeAd();
    });
  }

  if (elDodgeBtn) {
    elDodgeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleInGameDodge();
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
    var scale = state.timeScale;
    accumulator += clampedSec * scale;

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

    render();

    hudAccum += rawFrameMs;
    if (state.hudDirty || hudAccum >= 90) {
      hudAccum = 0;
      updateHudDom();
      if (state.phase !== 'playing') updateAdGuardUi();
    }

    window.requestAnimationFrame(mainLoop);
  }

  // =========================================================================
  // 18. DEBUG & VERIFICATION CONTRACT — window.__g03 (§9 & §11.3, EXACT)
  // =========================================================================
  function getEnemiesByType() {
    var counts = {
      chaser: 0, dog: 0, charger: 0, spitter: 0,
      splitter: 0, priest: 0, bomber: 0, elite: 0, boss: 0
    };
    for (var i = 0; i < enemyPool.count; i++) {
      var t = enemyPool.items[i].type;
      if (counts[t] !== undefined) counts[t]++;
    }
    return counts;
  }

  function getDeployablesSummary() {
    var turrets = 0, trees = 0, treeStageMax = 0, fruits = 0;
    for (var i = 0; i < deployPool.count; i++) {
      var d = deployPool.items[i];
      if (d.kind === 'turret') turrets++;
      else if (d.kind === 'tree') {
        trees++;
        if (d.stage > treeStageMax) treeStageMax = d.stage;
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
      fruits: fruits
    };
  }

  function resolveBuffId(idOrName) {
    if (BUFF_BY_ID[idOrName]) return idOrName;
    if (BUFF_BY_NAME[idOrName]) return BUFF_BY_NAME[idOrName].id;
    return null;
  }

  window.__g03 = {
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
      var st = state.stats;
      return {
        phase: state.phase,
        runIndex: state.runIndex,
        character: state.character,
        time: Number(state.time.toFixed(3)),
        hp: Number(state.player.hp.toFixed(2)),
        maxHp: Number(state.player.maxHp.toFixed(2)),
        level: state.level,
        xp: Math.floor(state.xp),
        xpNext: state.xpNext,
        kills: state.kills,
        drafts: state.drafts,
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
        buffs: buffsCopy,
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
        dodge: {
          active: state.dodge.active,
          effectiveActive: state.dodge.active || state.dodge.freeBonusTimer > 0,
          freeBonusTimer: Number(state.dodge.freeBonusTimer.toFixed(2)),
          bank: Number(profile.dodgeBank.toFixed(2)),
          usedThisRun: Number(state.dodge.usedThisRun.toFixed(2)),
          runCap: DODGE_RUN_CAP,
          bankMax: DODGE_BANK_MAX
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
        legacyApplied: state.legacyApplied ? { id: state.legacyApplied.id, name: state.legacyApplied.name } : null,
        legacyDensityMul: state.legacyApplied ? 1.10 : 1.0,
        runObtained: state.runObtainedIds.slice(),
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
          buffFx: state.fx.buffFx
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
    declineRevive: function () {
      return declineRevive();
    },
    profile: function () {
      return JSON.parse(JSON.stringify(profile));
    },
    codex: function () {
      return getCodexSummary();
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
        updateAdGuardUi();
        updateVfxToggleUi();
        updateMasteryCardsUi();
        updateStartLegacyUi();
        updateRunBadge();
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
          if (typeof patch.dodgeBank === 'number') profile.dodgeBank = clamp(patch.dodgeBank, 0, DODGE_BANK_MAX);
          if (typeof patch.totalGems === 'number') profile.totalGems = Math.max(0, Math.floor(patch.totalGems));
          if (typeof patch.runs === 'number') profile.runs = Math.max(0, Math.floor(patch.runs));
          if (typeof patch.completedRuns === 'number') {
            profile.completedRuns = Math.max(0, Math.floor(patch.completedRuns));
            if (state.phase === 'ready') state.exemptionRunIndex = profile.completedRuns + 1;
          }
          if (patch.legacy !== undefined) {
            if (patch.legacy && typeof patch.legacy === 'string' && BUFF_BY_ID[patch.legacy]) {
              profile.legacy = { id: patch.legacy, name: BUFF_BY_ID[patch.legacy].name, kind: 'buff' };
            } else if (patch.legacy && typeof patch.legacy === 'object' && BUFF_BY_ID[patch.legacy.id]) {
              profile.legacy = { id: patch.legacy.id, name: BUFF_BY_ID[patch.legacy.id].name, kind: patch.legacy.kind || 'buff' };
            } else if (patch.legacy === null) {
              profile.legacy = null;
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
          updateDodgeUi();
          updateMasteryCardsUi();
          updateStartLegacyUi();
        }
        return JSON.parse(JSON.stringify(profile));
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
        // Advance tree growth immediately when time jumps forward (§9 Assertion 14)
        for (var i = 0; i < deployPool.count; i++) {
          var d = deployPool.items[i];
          if (d.kind === 'tree') {
            var age = Math.max(0, state.time - d.plantedAt);
            d.stage = Math.min(3, Math.floor(age / 10));
          }
        }
        // Trigger debuts whose threshold was crossed cleanly
        for (var di = 0; di < DEBUT_ORDER.length; di++) {
          var dtype = DEBUT_ORDER[di];
          var def = ENEMY_DEFS[dtype];
          if (state.runIndex >= def.minRun && target >= def.debut && !state.director.debutDone[dtype]) {
            if (target - def.debut <= 18 || dtype === 'elite' || dtype === 'boss') {
              triggerDebut(dtype);
            } else {
              state.director.debutDone[dtype] = true;
              state.director.debutMixReadyAt[dtype] = def.debut + 20;
            }
          }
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
        var resolved = resolveBuffId(id);
        state.forcedOptionId = resolved;
        return resolved;
      },
      hurt: function (n) {
        var dmg = Math.max(0, Number(n) || 0);
        state.player.invuln = 0; // Allow immediate debug hurt testing
        hurtPlayer(dmg);
        return state.player.hp;
      },
      setSeed: function (n) {
        state.seed = (Math.floor(Number(n)) >>> 0) || 1;
        if (state.phase === 'ready') {
          simRng = createMulberry32(state.seed);
          fxRng = createMulberry32(state.seed ^ 0x9E3779B9);
        }
        return state.seed;
      },
      stepFrames: function (n) {
        // Deterministic frame-stepping helper for golden replay verification (§11.3)
        var frames = Math.max(1, Math.floor(Number(n) || 1));
        for (var i = 0; i < frames; i++) {
          tweenClockMs += FIXED_DT * 1000;
          tweenGroup.update(tweenClockMs);
          stepSimulation(FIXED_DT);
        }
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
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  updateRunBadge();
  updateHudDom();
  updateDodgeUi();
  updateVfxToggleUi();
  updateMasteryCardsUi();
  updateStartLegacyUi();
  renderAllCharThumbs();
  window.requestAnimationFrame(mainLoop);
})();
