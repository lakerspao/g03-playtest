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

  var CHARACTERS = {
    flame: {
      id: 'flame',
      name: '烈焰',
      tag: '火力型',
      color: '#FF5A3C',
      coreColor: '#FFE0B2',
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
      color: '#2EE6C8',
      coreColor: '#D8FFF8',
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
      color: '#FFD23C',
      coreColor: '#FFF7CF',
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
      life: 0.55, maxLife: 0.55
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
  var elMuteBtn = document.getElementById('mute-btn');
  var elHpFill = document.getElementById('hp-fill');
  var elHpLabel = document.getElementById('hp-label');
  var elXpFill = document.getElementById('xp-fill');
  var elXpLabel = document.getElementById('xp-label');
  var elHudBuffs = document.getElementById('hud-buffs');

  var elStartOverlay = document.getElementById('start-overlay');
  var elRunBadge = document.getElementById('run-badge');
  var elStartBtn = document.getElementById('start-btn');
  var elCharCards = document.querySelectorAll('.char-card');

  var elDraftOverlay = document.getElementById('draft-overlay');
  var elDraftTitle = document.getElementById('draft-title');
  var elDraftSub = document.getElementById('draft-sub');
  var elDraftCards = document.getElementById('draft-cards');

  var elEndOverlay = document.getElementById('end-overlay');
  var elEndPanel = document.getElementById('end-panel');
  var elEndTitle = document.getElementById('end-title');
  var elEndSubtitle = document.getElementById('end-subtitle');
  var elResTime = document.getElementById('res-time');
  var elResKills = document.getElementById('res-kills');
  var elResLevel = document.getElementById('res-level');
  var elRestartBtn = document.getElementById('restart-btn');

  var tweenGroup = new window.TWEEN.Group();
  var tweenClockMs = 0;

  // =========================================================================
  // 7. GAME STATE
  // =========================================================================
  var nextEnemyUid = 1;
  var initialSeed = parseInitialSeed();
  var simRng = createMulberry32(initialSeed);
  var fxRng = createMulberry32(initialSeed ^ 0x9E3779B9);

  function loadMetaRunCount() {
    try {
      var raw = window.localStorage.getItem(META_KEY);
      if (raw) {
        var obj = JSON.parse(raw);
        if (obj && typeof obj.runs === 'number' && obj.runs >= 0) return obj.runs;
      }
    } catch (e) {}
    return 0;
  }

  function saveMetaRunCount(n) {
    try {
      window.localStorage.setItem(META_KEY, JSON.stringify({ runs: n }));
    } catch (e) {}
  }

  var state = {
    phase: 'ready', // ready | playing | draft | dead | won
    runIndex: Math.max(1, loadMetaRunCount() + 1),
    forcedRunIndex: null,
    character: 'flame',
    seed: initialSeed,
    time: 0,
    timeScale: 1,
    level: 1,
    xp: 0,
    xpNext: 16,
    kills: 0,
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

    // Juice: trauma² screen shake + hitstop + edge pulse (§11.2)
    juice: {
      trauma: 0,
      shakeX: 0,
      shakeY: 0,
      hitstop: 0,
      edgeAlpha: 0,
      edgeColor: '#FFD23C',
      levelFlashAlpha: 0
    },

    // FX telemetry counters
    fx: {
      particles: 0,
      dmgNums: 0,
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

    var dmg = BASE_WEAPON.damage * ch.dmgMul;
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

    var newMaxHp = BASE_PLAYER.maxHp + ch.hpBonus + (b.armor_plate || 0) * 25 + (b.regen_armor || 0) * 15;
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
  // 8. JUICE HELPERS (Trauma², Tween.js, Particles, Floating Damage Numbers)
  // =========================================================================
  function addTrauma(amount) {
    state.juice.trauma = Math.min(1.0, state.juice.trauma + amount);
    state.fx.shakes++;
  }

  function spawnParticles(x, y, count, color, speedMin, speedMax, sizeMin, sizeMax) {
    for (var i = 0; i < count; i++) {
      var p = particlePool.alloc();
      if (!p) break;
      var ang = fxRng() * Math.PI * 2;
      var spd = speedMin + fxRng() * (speedMax - speedMin);
      p.x = x;
      p.y = y;
      p.vx = Math.cos(ang) * spd;
      p.vy = Math.sin(ang) * spd;
      p.size = sizeMin + fxRng() * (sizeMax - sizeMin);
      p.maxLife = 0.22 + fxRng() * 0.24;
      p.life = p.maxLife;
      p.color = color;
      p.shape = (fxRng() < 0.5) ? 0 : 1;
      state.fx.particles++;
    }
  }

  function spawnDmgNum(x, y, amount, crit) {
    var d = dmgNumPool.alloc();
    if (!d) return;
    d.x = x + (fxRng() - 0.5) * 14;
    d.y = y - 10;
    d.vy = crit ? -72 : -48;
    d.text = crit ? (Math.round(amount) + '!') : String(Math.round(amount));
    d.crit = !!crit;
    d.color = crit ? '#FF8A1F' : '#FFF6E8';
    d.maxLife = crit ? 0.65 : 0.45;
    d.life = d.maxLife;
    state.fx.dmgNums++;
  }

  function spawnRingFx(x, y, maxR, color, dur, lineWidth, kind, angle, arcSpan) {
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

    // 3) Family-colored screen-edge pulse + expanding ground ripple (tween.js)
    state.juice.edgeColor = fam.color;
    state.juice.edgeAlpha = 0.78;
    new window.TWEEN.Tween(state.juice, tweenGroup)
      .to({ edgeAlpha: 0 }, 460)
      .easing(window.TWEEN.Easing.Cubic.Out)
      .start(tweenClockMs);

    spawnRingFx(p.x, p.y, 125, fam.color, 0.42, 6, 'ring');
    spawnParticles(p.x, p.y, 12, fam.color, 90, 220, 3, 6);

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
    spawnParticles(t.x, t.y, 8, '#E8A33D', 60, 150, 3, 5);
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
    spawnParticles(tr.x, tr.y, 8, '#3CF0B0', 50, 130, 3, 5);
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
          spawnParticles(d.x, d.y, 6, '#E8A33D', 40, 100, 2, 4);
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
            spawnParticles(d.x, d.y - 8, 6, '#3CF0B0', 40, 110, 2, 4);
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
      var bossHp = state.runIndex === 1 ? 900 : (state.runIndex === 2 ? 1150 : 1300);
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

    return e;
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

    // Density-band pack spawning (§4)
    var band = getDensityBand(t);
    var totalPresent = enemyPool.count + spawnWarnPool.count;
    // Slight run-1 tutorial softening only in late wave density
    var targetMin = state.runIndex === 1 && t > 100 ? Math.round(band.min * 0.85) : band.min;
    var targetMax = state.runIndex === 1 && t > 100 ? Math.round(band.max * 0.86) : band.max;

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
      var intMul = state.runIndex === 1 && t > 100 ? 1.15 : 1.0;
      state.director.packTimer = band.packInt * intMul * (urgentCatchup ? 0.55 : 1.0);
    }

    if (state.director.bannerTimer > 0) {
      state.director.bannerTimer = Math.max(0, state.director.bannerTimer - dt);
    }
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
    spawnParticles(bx, by, 18, '#FF7A36', 80, 260, 4, 8);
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
    e.flashTimer = 0.065; // ~60ms hit flash (§7.1)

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

    spawnDmgNum(e.x, e.y - e.radius * 0.5, amount, isCrit);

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
    state.hudDirty = true;

    // Death particles (6-10 pieces pooled, §7.1)
    var pCnt = etype === 'boss' ? 32 : (etype === 'elite' ? 18 : 7);
    spawnParticles(ex, ey, pCnt, ecolor, 70, etype === 'boss' ? 280 : 185, 3, etype === 'boss' ? 8 : 5.5);
    AudioEngine.playSfx('kill', 2);

    // Tank-grade death shake (§7.1)
    if (etype === 'charger') addTrauma(0.32);
    else if (etype === 'elite') {
      addTrauma(0.48);
      state.juice.hitstop = Math.max(state.juice.hitstop, 0.08);
    } else if (etype === 'boss') {
      addTrauma(0.85);
      state.juice.hitstop = Math.max(state.juice.hitstop, 0.14);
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
          se.flashTimer = 0.06;
          se.vx += snx * state.stats.knockback * 0.9 * se.kbRes;
          se.vy += sny * state.stats.knockback * 0.9 * se.kbRes;
          spawnDmgNum(se.x, se.y - se.radius * 0.5, spDmg, false);
          if (se.hp <= 0) {
            // Avoid deep recursive stack: drop gem & free cleanly
            var sx2 = se.x, sy2 = se.y, sc2 = se.color, sxp = se.xp, st2 = se.type;
            if (st2 !== 'boss') {
              enemyPool.freeAt(si);
              state.kills++;
              spawnParticles(sx2, sy2, 6, sc2, 60, 160, 2.5, 5);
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
      enterEndPhase('dead');
    }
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
      state.juice.levelFlashAlpha = 0.65;
      new window.TWEEN.Tween(state.juice, tweenGroup)
        .to({ levelFlashAlpha: 0 }, 380)
        .easing(window.TWEEN.Easing.Cubic.Out)
        .start(tweenClockMs);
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

  function openDraftScreen(isChest) {
    var picks = generateDraftOptions();
    if (picks.length === 0) {
      state.pendingDrafts = Math.max(0, state.pendingDrafts - 1);
      return;
    }
    state.phase = 'draft';
    state.draftOptions = picks.map(function (b) { return b.id; });
    clearAllInputAndStop(false);

    elDraftTitle.textContent = isChest ? '宝箱奖励 · 额外三选一' : ('星能升级 Lv.' + state.level + ' · 三选一');
    elDraftSub.textContent = state.drafts < 2 ? '前期核心强化（点选立即实演）' : '全流派强化已解锁（点选立即实演）';
    elDraftCards.innerHTML = '';

    for (var i = 0; i < picks.length; i++) {
      (function (idx, buff) {
        var fam = FAMILIES[buff.family];
        var curStacks = state.buffs[buff.id] || 0;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'draft-card';
        btn.dataset.index = String(idx);
        btn.dataset.buffId = buff.id;
        btn.style.setProperty('--fam-color', fam.color);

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
          '<div class="card-desc">' + buff.desc + '</div>';

        btn.addEventListener('click', function () {
          applyDraftPick(idx);
        });
        elDraftCards.appendChild(btn);
      })(i, picks[i]);
    }

    elDraftOverlay.classList.remove('hidden');
  }

  function applyDraftPick(index) {
    if (state.phase !== 'draft') return false;
    if (index < 0 || index >= state.draftOptions.length) return false;
    var id = state.draftOptions[index];
    var buff = BUFF_BY_ID[id];
    if (!buff) return false;

    state.buffs[id] = (state.buffs[id] || 0) + 1;
    state.drafts++;
    state.pendingDrafts = Math.max(0, state.pendingDrafts - 1);

    var healDelta = 0;
    if (id === 'armor_plate') healDelta = 25;
    else if (id === 'regen_armor') healDelta = 15;
    recalcStats(healDelta);

    elDraftOverlay.classList.add('hidden');
    state.draftOptions = [];
    state.phase = 'playing';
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
        if (!inp.pointerDown) {
          // Arrive complete: clear target and stop cleanly
          clearTargetAndStopOnly(false);
          return;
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

      // Speed trail when speed stacks >= 2 (§7.2)
      var spdStacks = (state.buffs.light_frame || 0) + (state.buffs.mag_sprint || 0) + (state.buffs.gale_burst || 0);
      if (spdStacks >= 2 || (state.character === 'gale' && spdStacks >= 1)) {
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
    if (state.phase !== 'playing') return;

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
      if (e.flashTimer > 0) e.flashTimer = Math.max(0, e.flashTimer - dt);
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
                e.bossRingTimer = 5.0;
                fireBossRing(e.x, e.y, 12, 235, 10);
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

          spawnParticles(p.x, p.y, kind === 'chest' ? 14 : 3, kind === 'chest' ? '#FFD23C' : '#3CF0B0', 40, 120, 2, 4);
          if (kind === 'chest') {
            AudioEngine.playSfx('chest', 1);
            addTrauma(0.26);
            state.pendingDrafts++;
            if (state.phase === 'playing') openDraftScreen(true);
          } else {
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
    // Trauma² screen shake (§11.2)
    var j = state.juice;
    if (j.trauma > 0) {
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
  // 14. RENDERING (Warm Near-Black Arena, High-Contrast Silhouettes, §7.3)
  // =========================================================================
  function resizeCanvas() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function render() {
    var c = ctx2d;
    c.save();

    // 1) Near-black warm arena floor (#16110C, zero purple-blue gradient!)
    c.fillStyle = '#16110C';
    c.fillRect(0, 0, W, H);

    // Subtle warm tactile grid floor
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

    // Apply trauma² camera shake
    c.translate(state.juice.shakeX, state.juice.shakeY);

    // 2) Priest auras & Bomber blast telegraphs (ground layer)
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      if (e.type === 'priest') {
        c.beginPath();
        c.arc(e.x, e.y, 120, 0, Math.PI * 2);
        c.fillStyle = 'rgba(255, 59, 92, 0.09)';
        c.fill();
        c.strokeStyle = 'rgba(255, 59, 92, 0.55)';
        c.lineWidth = 2;
        c.setLineDash([7, 5]);
        c.stroke();
        c.setLineDash([]);
      }
      if (e.type === 'bomber' && e.fuseActive) {
        var frac = 1 - Math.max(0, e.fuseTimer / 0.80);
        c.beginPath();
        c.arc(e.x, e.y, 85, 0, Math.PI * 2);
        c.fillStyle = 'rgba(255, 84, 54, ' + (0.12 + frac * 0.22).toFixed(2) + ')';
        c.fill();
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
        c.lineCap = 'round';
        c.beginPath();
        c.arc(rf.x, rf.y, rf.r, rf.angle - rf.arcSpan * 0.5, rf.angle + rf.arcSpan * 0.5);
        c.stroke();
        c.globalAlpha = a * 0.28;
        c.fillStyle = rf.color;
        c.beginPath();
        c.moveTo(rf.x, rf.y);
        c.arc(rf.x, rf.y, rf.r, rf.angle - rf.arcSpan * 0.5, rf.angle + rf.arcSpan * 0.5);
        c.closePath();
        c.fill();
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

    // 10) Player Bullets (Warm yellow-white / family / amber turret — NEVER magenta!)
    for (var pb = 0; pb < pBulletPool.count; pb++) {
      var b = pBulletPool.items[pb];
      c.fillStyle = b.color;
      c.beginPath();
      c.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#18100A';
      c.lineWidth = 1.6;
      c.stroke();
    }

    // 11) Enemy Bullets — MAGENTA ONLY (§3, §7.3)
    for (var eb = 0; eb < eBulletPool.count; eb++) {
      var ebl = eBulletPool.items[eb];
      c.fillStyle = '#FF2EF5';
      c.beginPath();
      c.arc(ebl.x, ebl.y, ebl.radius + 2, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#FFE3FD';
      c.beginPath();
      c.arc(ebl.x, ebl.y, ebl.radius * 0.55, 0, Math.PI * 2);
      c.fill();
    }

    // 12) Particles
    for (var pt = 0; pt < particlePool.count; pt++) {
      var part = particlePool.items[pt];
      var pa = Math.max(0, part.life / part.maxLife);
      c.save();
      c.globalAlpha = pa;
      c.fillStyle = part.color;
      var sz = part.size * (0.4 + 0.6 * pa);
      if (part.shape === 0) {
        c.fillRect(part.x - sz * 0.5, part.y - sz * 0.5, sz, sz);
      } else {
        c.beginPath();
        c.arc(part.x, part.y, sz * 0.55, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }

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

    // 15) Debut / Boss Banner (non-blocking)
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
    }

    // 16) Screen-edge Buff Pulse & Level-Up Flash (tween.js)
    if (state.juice.edgeAlpha > 0.01) {
      c.save();
      c.globalAlpha = state.juice.edgeAlpha;
      c.strokeStyle = state.juice.edgeColor;
      c.lineWidth = 18;
      c.strokeRect(4, 4, W - 8, H - 8);
      c.restore();
    }
    if (state.juice.levelFlashAlpha > 0.01) {
      c.save();
      c.globalAlpha = state.juice.levelFlashAlpha * 0.35;
      c.fillStyle = '#3CF0B0';
      c.fillRect(0, 0, W, H);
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
    for (var i = 0; i < deployPool.count; i++) {
      var d = deployPool.items[i];
      c.save();
      c.translate(d.x, d.y);
      c.scale(d.popScale, d.popScale);
      if (d.kind === 'turret') {
        // Amber hexagonal/triangle turret
        c.fillStyle = '#E8A33D';
        c.strokeStyle = '#18100A';
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(0, -14);
        c.lineTo(13, 10);
        c.lineTo(-13, 10);
        c.closePath();
        c.fill();
        c.stroke();
        c.fillStyle = '#FFF2C2';
        c.beginPath();
        c.arc(0, 2, 4.5, 0, Math.PI * 2);
        c.fill();
        // Remaining lifetime arc
        var lf = Math.max(0, d.life / d.maxLife);
        c.strokeStyle = 'rgba(232,163,61,0.7)';
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(0, 0, 18, -Math.PI * 0.5, -Math.PI * 0.5 + lf * Math.PI * 2);
        c.stroke();
      } else {
        // Sapling tree (3 growth stages)
        var sz = 7 + d.stage * 4.5;
        c.fillStyle = '#6B4423';
        c.fillRect(-3, 2, 6, 9);
        c.fillStyle = d.stage >= 3 ? '#3CF0B0' : '#8BD450';
        c.strokeStyle = '#132411';
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(0, -4, sz, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        if (d.stage >= 3) {
          c.fillStyle = '#FFD23C';
          c.beginPath();
          c.arc(-4, -6, 2.8, 0, Math.PI * 2);
          c.arc(5, -2, 2.8, 0, Math.PI * 2);
          c.fill();
        }
      }
      c.restore();
    }
  }

  function renderGems(c) {
    for (var i = 0; i < gemPool.count; i++) {
      var g = gemPool.items[i];
      var pulse = 1 + Math.sin(g.phase) * 0.16;
      c.save();
      c.translate(g.x, g.y);
      c.scale(pulse, pulse);
      if (g.kind === 'chest') {
        c.fillStyle = '#FFD23C';
        c.strokeStyle = '#18100A';
        c.lineWidth = 2.5;
        roundRect(c, -10, -8, 20, 16, 4);
        c.fill();
        c.stroke();
        c.fillStyle = '#FFF9DC';
        c.fillRect(-3, -2, 6, 5);
      } else {
        var r = g.kind === 'fruit' ? 8.5 : 5.5;
        c.fillStyle = g.kind === 'fruit' ? '#6EFFC8' : '#3CF0B0';
        c.strokeStyle = '#0A291F';
        c.lineWidth = 1.8;
        c.beginPath();
        c.moveTo(0, -r);
        c.lineTo(r * 0.78, 0);
        c.lineTo(0, r);
        c.lineTo(-r * 0.78, 0);
        c.closePath();
        c.fill();
        c.stroke();
      }
      c.restore();
    }
  }

  function renderEnemies(c) {
    var p = state.player;
    for (var i = 0; i < enemyPool.count; i++) {
      var e = enemyPool.items[i];
      var hitFlash = e.flashTimer > 0;
      var beh = e.isElite ? e.baseType : e.type;
      var r = e.radius;

      c.save();
      c.translate(e.x, e.y);

      // Splitter imminent-death swell telegraph (§3)
      if (e.type === 'splitter' && !e.isMini && e.hp < e.maxHp * 0.38) {
        var sw = 1.15 + Math.sin(state.time * 24) * 0.12;
        c.scale(sw, sw);
      }
      // Charger pawing crouch telegraph
      if (beh === 'charger' && e.aiState === 1) {
        c.scale(1.18, 0.84);
      }

      var fill = hitFlash ? '#FFFFFF' : e.color;
      var stroke = e.isElite ? '#FFD23C' : e.stroke;
      c.fillStyle = fill;
      c.strokeStyle = stroke;
      c.lineWidth = e.isElite ? 4 : (e.type === 'boss' ? 5 : 2.5);

      if (e.type === 'boss') {
        // Octagon colossus silhouette
        c.beginPath();
        for (var k = 0; k < 8; k++) {
          var a = (k * Math.PI) / 4 + state.time * 0.4;
          var br = (k % 2 === 0) ? r : r * 0.86;
          if (k === 0) c.moveTo(Math.cos(a) * br, Math.sin(a) * br);
          else c.lineTo(Math.cos(a) * br, Math.sin(a) * br);
        }
        c.closePath();
        c.fill();
        c.stroke();
        // Glowing angry core
        c.fillStyle = e.bossPhase === 2 ? '#FF2EF5' : '#FFD23C';
        c.beginPath();
        c.arc(0, 0, r * 0.34, 0, Math.PI * 2);
        c.fill();
      } else if (beh === 'dog') {
        // Sleek pointed triangle/dart facing player
        var da = Math.atan2(p.y - e.y, p.x - e.x);
        c.rotate(da);
        c.beginPath();
        c.moveTo(r * 1.35, 0);
        c.lineTo(-r, -r * 0.72);
        c.lineTo(-r * 0.55, 0);
        c.lineTo(-r, r * 0.72);
        c.closePath();
        c.fill();
        c.stroke();
      } else if (beh === 'charger') {
        // Sturdy square body + twin horns
        roundRect(c, -r * 0.88, -r * 0.82, r * 1.76, r * 1.64, 5);
        c.fill();
        c.stroke();
        // Twin horns
        c.fillStyle = hitFlash ? '#FFFFFF' : '#FFF1C9';
        c.beginPath();
        c.moveTo(-r * 0.55, -r * 0.78); c.lineTo(-r * 0.9, -r * 1.45); c.lineTo(-r * 0.15, -r * 0.8);
        c.moveTo(r * 0.55, -r * 0.78);  c.lineTo(r * 0.9, -r * 1.45);  c.lineTo(r * 0.15, -r * 0.8);
        c.fill();
      } else if (beh === 'spitter') {
        // Tall slender diamond-ovoid with glowing magenta mouth
        c.beginPath();
        c.ellipse(0, 0, r * 0.75, r * 1.2, 0, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.fillStyle = e.aiState === 1 ? '#FF2EF5' : '#2C0A42';
        c.beginPath();
        c.arc(0, 2, e.aiState === 1 ? r * 0.48 : r * 0.35, 0, Math.PI * 2);
        c.fill();
      } else if (beh === 'splitter') {
        // Translucent jelly blob
        c.globalAlpha = hitFlash ? 1 : 0.84;
        c.beginPath();
        c.arc(0, 0, r, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;
        c.stroke();
        c.fillStyle = '#D9FFE4';
        c.beginPath();
        c.arc(-r * 0.3, -r * 0.3, r * 0.22, 0, Math.PI * 2);
        c.fill();
      } else if (beh === 'priest') {
        // Floating diamond with crimson outline + priority target marker (§3)
        var bob = Math.sin(state.time * 6 + e.flankPhase) * 3;
        c.translate(0, bob);
        c.fillStyle = hitFlash ? '#FFFFFF' : '#2E1018';
        c.strokeStyle = '#FF3B5C';
        c.lineWidth = 3.2;
        c.beginPath();
        c.moveTo(0, -r * 1.25);
        c.lineTo(r * 0.92, 0);
        c.lineTo(0, r * 1.25);
        c.lineTo(-r * 0.92, 0);
        c.closePath();
        c.fill();
        c.stroke();
        // Priority overhead marker (ONLY priest & boss!)
        c.fillStyle = '#FF3B5C';
        c.beginPath();
        c.moveTo(0, -r - 12);
        c.lineTo(-6, -r - 21);
        c.lineTo(6, -r - 21);
        c.closePath();
        c.fill();
      } else if (beh === 'bomber') {
        // Bomb sphere with fuse spark; flash frequency accelerates with countdown
        var blink = e.fuseActive && (Math.sin((0.8 - e.fuseTimer) * (22 + (0.8 - e.fuseTimer) * 45)) > 0);
        c.fillStyle = (hitFlash || blink) ? '#FFFFFF' : '#3A1E1B';
        c.strokeStyle = '#FF5436';
        c.lineWidth = 3;
        c.beginPath();
        c.arc(0, 0, r, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        // Sparking fuse
        c.strokeStyle = '#FFD23C';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(0, -r);
        c.lineTo(5, -r - 6);
        c.stroke();
        c.fillStyle = '#FFEA55';
        c.beginPath();
        c.arc(5, -r - 6, 3.2, 0, Math.PI * 2);
        c.fill();
      } else {
        // Chaser: soft light circle (圆=慢而多)
        c.beginPath();
        c.arc(0, 0, r, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      }

      // Telegraph "!" above charging charger / boss (§3)
      if ((beh === 'charger' || e.type === 'boss') && e.aiState === 1) {
        c.font = "800 20px 'Baloo 2',sans-serif";
        c.textAlign = 'center';
        c.fillStyle = '#FFD23C';
        c.strokeStyle = '#000';
        c.lineWidth = 3;
        c.strokeText('!', 0, -r - 12);
        c.fillText('!', 0, -r - 12);
      }

      // Elite affix icon & shield ring (§3)
      if (e.isElite) {
        if (e.shieldHp > 0) {
          c.strokeStyle = '#3CC8FF';
          c.lineWidth = 2.5;
          c.beginPath();
          c.arc(0, 0, r + 5, 0, Math.PI * 2);
          c.stroke();
        }
        c.font = "800 13px 'Baloo 2',sans-serif";
        c.textAlign = 'center';
        c.fillStyle = '#FFD23C';
        c.fillText(e.affix === 'shield' ? '护盾' : '疾行', 0, -r - 10);
      }

      c.restore();
    }
  }

  function renderPlayer(c) {
    var p = state.player;
    var ch = CHARACTERS[state.character] || CHARACTERS.flame;
    var giantSteps = getSizeSteps();
    var domFam = getDominantFamily();

    c.save();
    c.translate(p.x, p.y + p.animJumpY);

    // Dominant family aura on body (§7.2)
    if (domFam && FAMILIES[domFam]) {
      c.save();
      c.globalAlpha = 0.24;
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

    // Orbit star-blades (§6, §7.2)
    if (state.stats.orbit > 0) {
      var orbR = p.radius + 44;
      for (var oi = 0; oi < state.stats.orbit; oi++) {
        var oa = p.orbitAngle + (oi * Math.PI * 2) / state.stats.orbit;
        var ox = Math.cos(oa) * orbR;
        var oy = Math.sin(oa) * orbR;
        c.save();
        c.translate(ox, oy);
        c.rotate(oa * 2);
        c.fillStyle = '#C9A3FF';
        c.strokeStyle = '#24123D';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(0, -10); c.lineTo(4, -3); c.lineTo(10, 0);
        c.lineTo(4, 3); c.lineTo(0, 10); c.lineTo(-4, 3);
        c.lineTo(-10, 0); c.lineTo(-4, -3);
        c.closePath();
        c.fill();
        c.stroke();
        c.restore();
      }
    }

    // Player body (with tweened squash/stretch pop)
    c.scale(p.animScaleX, p.animScaleY);
    var blinking = p.invuln > 0 && Math.floor(p.invuln * 24) % 2 === 0;
    c.fillStyle = p.animFlash > 0.25 ? p.animFlashColor : (blinking ? '#FFFFFF' : ch.color);
    c.strokeStyle = '#0D0805';
    c.lineWidth = 3.5;
    c.beginPath();
    c.arc(0, 0, p.radius, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Inner bright core + facing eyes
    c.fillStyle = ch.coreColor;
    c.beginPath();
    c.arc(0, 0, p.radius * 0.45, 0, Math.PI * 2);
    c.fill();

    var eyeOffX = p.faceX * p.radius * 0.32;
    var eyeOffY = p.faceY * p.radius * 0.32;
    c.fillStyle = '#120C08';
    c.beginPath();
    c.arc(eyeOffX - 3.5, eyeOffY - 1, 2.3, 0, Math.PI * 2);
    c.arc(eyeOffX + 3.5, eyeOffY - 1, 2.3, 0, Math.PI * 2);
    c.fill();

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
    // Advance meta run count unless forced via debug.setRunIndex
    if (state.forcedRunIndex !== null) {
      state.runIndex = state.forcedRunIndex;
    } else {
      var prev = loadMetaRunCount();
      var nextRun = prev + 1;
      saveMetaRunCount(nextRun);
      state.runIndex = nextRun;
    }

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
    state.drafts = 0;
    state.pendingDrafts = 0;
    state.draftOptions = [];
    state.lastPick = null;
    state.buffs = {};

    var ch = CHARACTERS[state.character] || CHARACTERS.flame;
    if (ch.initGiant > 0) {
      state.buffs.giant = ch.initGiant;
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

    state.player.maxHp = BASE_PLAYER.maxHp + ch.hpBonus;
    state.player.hp = state.player.maxHp;
    recalcStats(0);

    state.deployStats.turretShots = 0;
    state.director.packTimer = 0.10;
    state.director.debutDone = {};
    state.director.debutMixReadyAt = {};
    state.director.eliteSpawned = false;
    state.director.bossSpawned = false;
    state.director.bannerText = '';
    state.director.bannerSub = '';
    state.director.bannerTimer = 0;

    state.juice.trauma = 0;
    state.juice.shakeX = 0;
    state.juice.shakeY = 0;
    state.juice.hitstop = 0;
    state.juice.edgeAlpha = 0;
    state.juice.levelFlashAlpha = 0;

    state.fx.particles = 0;
    state.fx.dmgNums = 0;
    state.fx.shakes = 0;
    state.fx.levelUps = 0;
    state.fx.spawnFx = 0;
    state.fx.buffFx = 0;

    AudioEngine.resetRunCounters();
    AudioEngine.startBgm();

    elStartOverlay.classList.add('hidden');
    elDraftOverlay.classList.add('hidden');
    elEndOverlay.classList.add('hidden');

    renderHudBuffs(null);
    updateHudDom();
  }

  function enterEndPhase(outcome) {
    state.phase = outcome; // 'won' | 'dead'
    clearAllInputAndStop(false);
    elDraftOverlay.classList.add('hidden');
    elEndOverlay.classList.remove('hidden');

    elEndPanel.classList.toggle('end-win', outcome === 'won');
    elEndPanel.classList.toggle('end-dead', outcome === 'dead');
    elEndTitle.textContent = outcome === 'won' ? '防线守稳 · 胜利' : '防线失守';
    elEndSubtitle.textContent = outcome === 'won'
      ? (state.time < MATCH_DURATION ? '提前击溃虚空巨像！' : '成功撑满 180 秒高密度潮汐！')
      : '调整构筑节奏，再来一局撕开包围网';

    elResTime.textContent = formatClock(state.time) + ' (' + Math.floor(state.time) + 's)';
    elResKills.textContent = String(state.kills);
    elResLevel.textContent = 'Lv. ' + state.level;
    updateHudDom();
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
    state.input.keys[e.code] = true;
  });

  window.addEventListener('keyup', function (e) {
    state.input.keys[e.code] = false;
  });

  for (var ci = 0; ci < elCharCards.length; ci++) {
    (function (card) {
      card.addEventListener('click', function () {
        selectCharacterInternal(card.dataset.char);
      });
    })(elCharCards[ci]);
  }

  elStartBtn.addEventListener('click', function () {
    startRun();
  });

  elRestartBtn.addEventListener('click', function () {
    elEndOverlay.classList.add('hidden');
    elStartOverlay.classList.remove('hidden');
    state.phase = 'ready';
    updateRunBadge();
  });

  elMuteBtn.addEventListener('click', function () {
    var m = AudioEngine.setMuted(!AudioEngine.isMuted());
    elMuteBtn.textContent = m ? '音乐：关' : '音乐：开';
    elMuteBtn.classList.toggle('muted', m);
  });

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

    render();

    hudAccum += rawFrameMs;
    if (state.hudDirty || hudAccum >= 90) {
      hudAccum = 0;
      updateHudDom();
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
        fx: {
          particles: state.fx.particles,
          dmgNums: state.fx.dmgNums,
          shakes: state.fx.shakes,
          levelUps: state.fx.levelUps,
          sounds: AudioEngine.getSoundCounts(),
          spawnFx: state.fx.spawnFx,
          buffFx: state.fx.buffFx
        },
        lastPick: state.lastPick ? { id: state.lastPick.id, family: state.lastPick.family } : null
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
    pickDraft: function (i) {
      return applyDraftPick(i);
    },
    debug: {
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
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  updateRunBadge();
  updateHudDom();
  window.requestAnimationFrame(mainLoop);
})();
