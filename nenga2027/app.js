/**
 * 謹賀新年 2027 シンプルデジタル年賀状
 * 画面構成:
 *   1. intro:  入口画面（「年賀状」＋「年賀状を見る」）
 *   2. gate:   未解禁・待機画面（2027年1月1日 0:00 JSTまで「まだ年は明けていません」）
 *   3. card:   年賀状本体画面（年明け後のみ表示・無加工の元画像・ボタンなし）
 *   4. shrine: 隠しイースターエッグ（たくさんタップで画面が砕けて夜の境内へ）
 */
(() => {
  'use strict';

  const TARGET_JST_MS = Date.parse('2027-01-01T00:00:00+09:00');
  const LONG_PRESS_MS = 350;
  const MAX_CHARGE_MS = 1800;
  const CRACK_START_TAPS = 8;
  const SHATTER_TRIGGER_TAPS = 15;
  const TAP_RESET_IDLE_MS = 10000;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const els = {
    body: document.body,
    canvas: document.getElementById('fx-canvas'),
    introScreen: document.getElementById('intro-screen'),
    btnView: document.getElementById('btn-view'),
    gateScreen: document.getElementById('gate-screen'),
    gateTitle: document.getElementById('gate-title'),
    countdown: document.getElementById('countdown'),
    countdownNote: document.getElementById('countdown-note'),
    btnOpen: document.getElementById('btn-open'),
    btnGateBack: document.getElementById('btn-gate-back'),
    cardScreen: document.getElementById('card-screen')
  };

  const state = {
    screen: 'intro', // 'intro' | 'gate' | 'card' | 'shrine'
    lastNormalScreen: 'intro',
    unlockedNotified: false,
    dragging: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    totalDist: 0,
    pressStartTime: 0,
    isCharging: false,
    autoReleased: false,
    longPressTimer: null,
    maxChargeTimer: null,
    randomFxTimer: null,
    // イースターエッグ状態
    tapCount: 0,
    lastTapResetTimer: null,
    isShattering: false
  };

  function isNewYear() {
    return Date.now() >= TARGET_JST_MS;
  }

  /* ========================================================================
     1. 2027年(JST) カウントダウン & UI状態更新
     ======================================================================== */
  function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');

    if (days > 0) {
      return `${days}日 ${pad(hours)}:${pad(mins)}:${pad(secs)}`;
    }
    return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  }

  function updateUIByTime() {
    const unlocked = isNewYear();
    const diff = TARGET_JST_MS - Date.now();

    if (window.NengaShrine) {
      window.NengaShrine.updateClock(TARGET_JST_MS);
    }

    if (!unlocked) {
      els.gateTitle.textContent = 'まだ年は明けていません';
      els.countdown.textContent = formatCountdown(diff);
      els.countdownNote.textContent = '2027年1月1日 0:00 (JST) まで';
      els.btnOpen.disabled = true;
      els.btnOpen.classList.add('hidden');
      return;
    }

    els.gateTitle.textContent = 'あけましておめでとうございます';
    els.countdown.textContent = '2027.01.01';
    els.countdownNote.textContent = '令和九年 元旦';
    els.btnOpen.disabled = false;
    els.btnOpen.classList.remove('hidden');

    if (!state.unlockedNotified) {
      state.unlockedNotified = true;
      if (state.screen !== 'shrine') {
        triggerStarmine(3);
      }
    }
  }

  /* ========================================================================
     2. 通常画面遷移（intro <-> gate -> card）
     ======================================================================== */
  function showScreen(target) {
    const screenMap = {
      intro: els.introScreen,
      gate: els.gateScreen,
      card: els.cardScreen
    };

    const currentEl = screenMap[state.screen];
    const nextEl = screenMap[target];
    if (!nextEl || state.screen === target) return;

    if (target === 'card' && !isNewYear()) {
      showScreen('gate');
      return;
    }

    state.screen = target;
    state.lastNormalScreen = target;
    if (currentEl) currentEl.classList.add('is-leaving');

    setTimeout(() => {
      Object.entries(screenMap).forEach(([key, el]) => {
        const isActive = key === target;
        el.classList.toggle('hidden', !isActive);
        el.classList.remove('is-leaving');
        el.setAttribute('aria-hidden', String(!isActive));
      });

      if (target === 'card') {
        requestAnimationFrame(() => {
          els.body.classList.add('is-opened');
          triggerStarmine(4);
        });
      } else {
        els.body.classList.remove('is-opened');
      }

      updateUIByTime();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 300);
  }

  /* ========================================================================
     3. Canvas 2D 演出エンジン（通常演出 ＋ ひび割れ ＋ 画面破砕）
     ======================================================================== */
  const ctx = els.canvas.getContext('2d');
  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const trail = [];
  const particles = [];
  const ripples = [];
  const rockets = [];
  const meteors = [];
  const ambient = [];
  const cracks = [];     // ひび割れポリライン
  const shards = [];     // 画面破砕の多角形破片

  const PALETTE_FESTIVE = ['#c8372d', '#d9a93d', '#f09aa8', '#e8c468', '#b93f35'];

  function resizeCanvas() {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    els.canvas.width = Math.floor(viewW * dpr);
    els.canvas.height = Math.floor(viewH * dpr);
    els.canvas.style.width = `${viewW}px`;
    els.canvas.style.height = `${viewH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function initAmbient() {
    ambient.length = 0;
    const count = viewW < 600 ? 14 : 22;
    for (let i = 0; i < count; i++) {
      ambient.push({
        x: Math.random() * viewW,
        y: Math.random() * viewH,
        vx: -0.25 + Math.random() * 0.5,
        vy: 0.35 + Math.random() * 0.65,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.025,
        sway: Math.random() * Math.PI * 2,
        size: 3.5 + Math.random() * 4.5,
        kind: Math.random() > 0.45 ? 'ume' : 'gold',
        alpha: 0.32 + Math.random() * 0.35
      });
    }
  }

  function drawUme(x, y, r, rot, color, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.rotate((Math.PI * 2 * i) / 5);
      ctx.beginPath();
      ctx.arc(0, -r * 0.72, r * 0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#e5bd5a';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function addRipple(x, y, maxR = 88, color = '#c59b38', lineWidth = 1.8) {
    if (prefersReducedMotion) return;
    ripples.push({ x, y, r: 8, maxR, life: 1, color, lineWidth });
  }

  function triggerFireworkBurst(x, y, count = 34, power = 1) {
    if (prefersReducedMotion) return;
    addRipple(x, y, 76 * power, '#c59b38', 1.8);
    const palette = Math.random() > 0.5
      ? ['#c8372d', '#d9a93d', '#f0a0ad']
      : ['#d9a93d', '#c8372d', '#e8c468'];

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
      const ring = i % 2 === 0 ? 1 : 0.58;
      const speed = (2.1 + Math.random() * 2.5) * ring * power;
      particles.push({
        kind: i % 6 === 0 ? 'gold' : 'spark',
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 0.052,
        size: (2.2 + Math.random() * 2.6) * Math.min(1.3, power),
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.16,
        life: 1,
        decay: 0.013 + Math.random() * 0.012,
        color: palette[i % palette.length]
      });
    }
  }

  function triggerUmeBloom(x, y, count = 16) {
    if (prefersReducedMotion) return;
    addRipple(x, y, 92, '#e68fa0', 1.6);
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
      const speed = 1.4 + Math.random() * 2.8;
      particles.push({
        kind: 'ume',
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.5,
        gravity: 0.032,
        size: 5 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.1,
        life: 1,
        decay: 0.011 + Math.random() * 0.008,
        color: Math.random() > 0.42 ? '#ee9aa8' : '#c8372d'
      });
    }
  }

  function triggerMultiRipple(x, y) {
    if (prefersReducedMotion) return;
    addRipple(x, y, 64, '#c8372d', 2.0);
    setTimeout(() => addRipple(x, y, 108, '#c59b38', 1.6), 110);
    setTimeout(() => addRipple(x, y, 150, '#e68fa0', 1.2), 230);

    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 6 + Math.random() * 28;
      particles.push({
        kind: 'gold',
        x: x + Math.cos(angle) * dist,
        y: y + Math.sin(angle) * dist,
        vx: Math.cos(angle) * (0.4 + Math.random() * 1.1),
        vy: Math.sin(angle) * (0.4 + Math.random() * 1.1) - 0.4,
        gravity: 0.015,
        size: 3 + Math.random() * 3.5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.14,
        life: 1,
        decay: 0.014 + Math.random() * 0.01,
        color: Math.random() > 0.35 ? '#d9a93d' : '#f1d179'
      });
    }
  }

  function triggerFanShower(x, y, count = 26) {
    if (prefersReducedMotion) return;
    for (let i = 0; i < count; i++) {
      const spread = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.25;
      const speed = 3.2 + Math.random() * 4.2;
      const roll = Math.random();
      particles.push({
        kind: roll < 0.55 ? 'gold' : roll < 0.8 ? 'ume' : 'spark',
        x,
        y,
        vx: Math.cos(spread) * speed,
        vy: Math.sin(spread) * speed,
        gravity: 0.085,
        size: roll < 0.8 ? 4 + Math.random() * 4 : 2.6 + Math.random() * 2.2,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.16,
        life: 1,
        decay: 0.011 + Math.random() * 0.009,
        color: roll < 0.55 ? '#d9a93d' : roll < 0.8 ? '#e998a7' : '#c8372d'
      });
    }
  }

  function triggerRandomTapFx(x, y) {
    const choice = Math.floor(Math.random() * 4);
    if (choice === 0) triggerFireworkBurst(x, y, viewW < 600 ? 28 : 38, 1);
    else if (choice === 1) triggerUmeBloom(x, y, viewW < 600 ? 12 : 18);
    else if (choice === 2) triggerMultiRipple(x, y);
    else triggerFanShower(x, y, viewW < 600 ? 20 : 28);
  }

  function triggerChargedGrandBurst(x, y, chargeRatio) {
    if (prefersReducedMotion) return;
    const p = 1.05 + chargeRatio * 0.65;
    addRipple(x, y, 120 * p, '#c59b38', 2.4);
    setTimeout(() => addRipple(x, y, 185 * p, '#c8372d', 1.6), 120);
    triggerFireworkBurst(x, y, Math.round((viewW < 600 ? 34 : 52) * (0.85 + chargeRatio * 0.35)), p);
    setTimeout(() => triggerUmeBloom(x, y, Math.round(12 + chargeRatio * 12)), 90);
    setTimeout(() => triggerFanShower(x, y, Math.round(16 + chargeRatio * 16)), 150);
  }

  function launchRocket(tx, ty) {
    if (prefersReducedMotion) return;
    const targetX = tx !== undefined ? tx : viewW * (0.14 + Math.random() * 0.72);
    const targetY = ty !== undefined ? ty : viewH * (0.14 + Math.random() * 0.38);
    rockets.push({
      x: targetX + (Math.random() - 0.5) * 60,
      y: viewH + 12,
      tx: targetX,
      ty: targetY,
      speed: 7.5 + Math.random() * 3.5,
      color: Math.random() > 0.45 ? '#d9a93d' : '#c8372d'
    });
  }

  function triggerStarmine(count = 3) {
    for (let i = 0; i < count; i++) {
      setTimeout(() => launchRocket(), i * 260);
    }
  }

  function launchMeteor() {
    if (prefersReducedMotion) return;
    const fromLeft = Math.random() > 0.5;
    meteors.push({
      x: fromLeft ? -30 : viewW + 30,
      y: viewH * (0.08 + Math.random() * 0.42),
      vx: (fromLeft ? 1 : -1) * (8.5 + Math.random() * 4),
      vy: 1.6 + Math.random() * 2.2,
      history: []
    });
  }

  function launchUmeBreeze() {
    if (prefersReducedMotion) return;
    const fromLeft = Math.random() > 0.5;
    const count = viewW < 600 ? 14 : 22;
    for (let i = 0; i < count; i++) {
      setTimeout(() => {
        if (state.screen === 'shrine') return;
        particles.push({
          kind: Math.random() > 0.42 ? 'ume' : 'gold',
          x: fromLeft ? -16 : viewW + 16,
          y: viewH * (0.08 + Math.random() * 0.78),
          vx: (fromLeft ? 1 : -1) * (2.6 + Math.random() * 2.6),
          vy: -0.5 + Math.random() * 1.4,
          gravity: 0.012,
          size: 4.5 + Math.random() * 4.5,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.1,
          life: 1,
          decay: 0.006 + Math.random() * 0.005,
          color: Math.random() > 0.45 ? '#ee9aa8' : '#d9a93d'
        });
      }, i * 55);
    }
  }

  function emitSwipeParticles(x, y, dx, dy) {
    if (prefersReducedMotion) return;
    const speed = Math.min(18, Math.hypot(dx, dy));
    const count = Math.max(1, Math.min(4, Math.floor(speed / 5) + 1));

    for (let i = 0; i < count; i++) {
      const roll = Math.random();
      const kind = roll < 0.38 ? 'ume' : roll < 0.72 ? 'gold' : 'spark';
      particles.push({
        kind,
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 8,
        vx: dx * 0.14 + (Math.random() - 0.5) * 2.5,
        vy: dy * 0.14 + (Math.random() - 0.5) * 2.2 - 0.3,
        gravity: kind === 'ume' ? 0.035 : 0.052,
        size: kind === 'ume' ? 4.5 + Math.random() * 3.5 : 3 + Math.random() * 3.8,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.12,
        life: 1,
        decay: kind === 'spark' ? 0.026 + Math.random() * 0.02 : 0.015 + Math.random() * 0.012,
        color: kind === 'ume'
          ? (Math.random() > 0.35 ? '#ea98a6' : '#c8372d')
          : kind === 'gold'
            ? '#d9a93d'
            : PALETTE_FESTIVE[Math.floor(Math.random() * PALETTE_FESTIVE.length)]
      });
    }
  }

  /* ========================================================================
     4. 隠しイースターエッグ：ひび割れ → 画面破砕 → 夜の境内
     ======================================================================== */
  function addCrackBurst(originX, originY, intensity = 1) {
    const branches = 3 + Math.floor(Math.random() * 3) + Math.floor(intensity);
    for (let b = 0; b < branches; b++) {
      let angle = (Math.PI * 2 * b) / branches + (Math.random() - 0.5) * 0.7;
      let cx = originX;
      let cy = originY;
      const pts = [{ x: cx, y: cy }];
      const segs = 3 + Math.floor(Math.random() * 3) + Math.floor(intensity * 1.4);

      for (let s = 0; s < segs; s++) {
        const len = 26 + Math.random() * (42 + intensity * 18);
        angle += (Math.random() - 0.5) * 0.65;
        cx += Math.cos(angle) * len;
        cy += Math.sin(angle) * len;
        pts.push({ x: cx, y: cy });
      }
      cracks.push({
        pts,
        width: 1.0 + Math.random() * 1.4,
        isGold: Math.random() < 0.28
      });
    }
  }

  function triggerShake() {
    els.body.classList.remove('is-shaking');
    void els.body.offsetWidth;
    els.body.classList.add('is-shaking');
    setTimeout(() => els.body.classList.remove('is-shaking'), 260);
  }

  function resetTapCounter() {
    state.tapCount = 0;
    cracks.length = 0;
    if (state.lastTapResetTimer) {
      clearTimeout(state.lastTapResetTimer);
      state.lastTapResetTimer = null;
    }
  }

  function registerEasterTap(x, y) {
    if (state.screen === 'shrine' || state.isShattering) return;

    state.tapCount += 1;
    if (state.lastTapResetTimer) clearTimeout(state.lastTapResetTimer);
    state.lastTapResetTimer = setTimeout(resetTapCounter, TAP_RESET_IDLE_MS);

    if (state.tapCount >= CRACK_START_TAPS && state.tapCount < SHATTER_TRIGGER_TAPS) {
      const intensity = (state.tapCount - CRACK_START_TAPS) / (SHATTER_TRIGGER_TAPS - CRACK_START_TAPS);
      addCrackBurst(x, y, intensity);
      if (state.tapCount >= 10) {
        triggerShake();
      }
    }

    if (state.tapCount >= SHATTER_TRIGGER_TAPS) {
      startShatterTransition(x, y);
    }
  }

  // 白和紙を約56個の多角形破片に分割して砕け散らす
  function startShatterTransition(originX, originY) {
    if (state.isShattering) return;
    state.isShattering = true;
    clearPressTimers();
    if (state.lastTapResetTimer) {
      clearTimeout(state.lastTapResetTimer);
      state.lastTapResetTimer = null;
    }

    // 破片のメッシュグリッド（ゆがませた格子を対角分割して三角形破片を生成）
    const cols = viewW < 640 ? 5 : 7;
    const rows = 4;
    const cellW = viewW / cols;
    const cellH = viewH / rows;
    const grid = [];

    for (let r = 0; r <= rows; r++) {
      const rowPts = [];
      for (let c = 0; c <= cols; c++) {
        const isEdgeX = c === 0 || c === cols;
        const isEdgeY = r === 0 || r === rows;
        const jx = isEdgeX ? 0 : (Math.random() - 0.5) * cellW * 0.58;
        const jy = isEdgeY ? 0 : (Math.random() - 0.5) * cellH * 0.58;
        rowPts.push({ x: c * cellW + jx, y: r * cellH + jy });
      }
      grid.push(rowPts);
    }

    shards.length = 0;
    const makeShard = (p1, p2, p3) => {
      const cx = (p1.x + p2.x + p3.x) / 3;
      const cy = (p1.y + p2.y + p3.y) / 3;
      const dx = cx - originX;
      const dy = cy - originY;
      const dist = Math.max(40, Math.hypot(dx, dy));
      const force = Math.min(13, 620 / dist) + Math.random() * 4.5;

      shards.push({
        pts: [
          { x: p1.x - cx, y: p1.y - cy },
          { x: p2.x - cx, y: p2.y - cy },
          { x: p3.x - cx, y: p3.y - cy }
        ],
        x: cx,
        y: cy,
        vx: (dx / dist) * force + (Math.random() - 0.5) * 2.5,
        vy: (dy / dist) * force * 0.65 - 2.2 - Math.random() * 3.8,
        rot: 0,
        vrot: (Math.random() - 0.5) * 0.14,
        alpha: 1,
        shade: Math.random() > 0.5 ? '#faf8f3' : '#f1ece0'
      });
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = grid[r][c];
        const b = grid[r][c + 1];
        const d = grid[r + 1][c];
        const e = grid[r + 1][c + 1];
        if (Math.random() > 0.5) {
          makeShard(a, b, e);
          makeShard(a, e, d);
        } else {
          makeShard(a, b, d);
          makeShard(b, e, d);
        }
      }
    }

    // 破砕キャンバスを最前面にして、背後で夜の境内を開く
    els.canvas.classList.add('is-shattering');
    cracks.length = 0;
    trail.length = 0;
    particles.length = 0;
    ripples.length = 0;
    rockets.length = 0;
    meteors.length = 0;

    [els.introScreen, els.gateScreen, els.cardScreen].forEach((el) => {
      el.classList.add('hidden');
      el.setAttribute('aria-hidden', 'true');
    });
    els.body.classList.remove('is-opened');

    state.screen = 'shrine';
    if (window.NengaShrine) {
      window.NengaShrine.enter(returnFromShrine);
    }

    setTimeout(() => {
      shards.length = 0;
      els.canvas.classList.remove('is-shattering');
      state.isShattering = false;
      state.tapCount = 0;
    }, 1350);
  }

  function returnFromShrine() {
    resetTapCounter();
    state.isShattering = false;
    els.canvas.classList.remove('is-shattering');
    showScreen(state.lastNormalScreen || 'intro');
  }

  /* ========================================================================
     5. 完全ランダムなタイミングでの自律演出スケジューラー
     ======================================================================== */
  function scheduleRandomFx() {
    if (state.randomFxTimer) clearTimeout(state.randomFxTimer);
    if (prefersReducedMotion) return;

    const delay = 2200 + Math.random() * 4000;
    state.randomFxTimer = setTimeout(() => {
      if (!document.hidden && state.screen !== 'shrine' && !state.isShattering) {
        const roll = Math.random();
        if (roll < 0.3) launchRocket();
        else if (roll < 0.52) launchMeteor();
        else if (roll < 0.72) launchUmeBreeze();
        else if (roll < 0.88) {
          const rx = viewW * (0.15 + Math.random() * 0.7);
          const ry = viewH * (0.15 + Math.random() * 0.7);
          triggerMultiRipple(rx, ry);
        } else {
          triggerStarmine(2 + Math.floor(Math.random() * 2));
        }
      }
      scheduleRandomFx();
    }, delay);
  }

  /* ========================================================================
     6. 描画ループ
     ======================================================================== */
  function renderFrame() {
    ctx.clearRect(0, 0, viewW, viewH);

    // 破砕中は破片の回転落下を最優先で描画
    if (shards.length > 0) {
      for (let i = shards.length - 1; i >= 0; i--) {
        const sh = shards[i];
        sh.x += sh.vx;
        sh.y += sh.vy;
        sh.vy += 0.34;
        sh.rot += sh.vrot;
        sh.alpha -= 0.012;
        if (sh.alpha <= 0 || sh.y > viewH + 220) {
          shards.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.translate(sh.x, sh.y);
        ctx.rotate(sh.rot);
        ctx.globalAlpha = Math.max(0, sh.alpha);
        ctx.fillStyle = sh.shade;
        ctx.strokeStyle = 'rgba(31, 28, 26, 0.25)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(sh.pts[0].x, sh.pts[0].y);
        ctx.lineTo(sh.pts[1].x, sh.pts[1].y);
        ctx.lineTo(sh.pts[2].x, sh.pts[2].y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      requestAnimationFrame(renderFrame);
      return;
    }

    if (state.screen === 'shrine') {
      requestAnimationFrame(renderFrame);
      return;
    }

    // 開封後は穏やかに梅と金箔が舞う
    if (state.screen === 'card') {
      for (const a of ambient) {
        if (!prefersReducedMotion) {
          a.sway += 0.018;
          a.x += a.vx + Math.sin(a.sway) * 0.35;
          a.y += a.vy;
          a.rot += a.vrot;
          if (a.y > viewH + 16) {
            a.y = -16;
            a.x = Math.random() * viewW;
          }
          if (a.x < -20) a.x = viewW + 20;
          if (a.x > viewW + 20) a.x = -20;
        }
        if (a.kind === 'ume') {
          drawUme(a.x, a.y, a.size, a.rot, '#ea98a6', a.alpha);
        } else {
          ctx.save();
          ctx.translate(a.x, a.y);
          ctx.rotate(a.rot);
          ctx.globalAlpha = a.alpha;
          ctx.fillStyle = '#d9a93d';
          ctx.fillRect(-a.size * 0.5, -a.size * 0.32, a.size, a.size * 0.64);
          ctx.restore();
        }
      }
    }

    // ひび割れ線（イースターエッグ前兆）
    if (cracks.length > 0) {
      for (const c of cracks) {
        ctx.save();
        ctx.strokeStyle = c.isGold ? 'rgba(197, 155, 56, 0.72)' : 'rgba(31, 28, 26, 0.68)';
        ctx.lineWidth = c.width;
        ctx.lineJoin = 'miter';
        ctx.beginPath();
        c.pts.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
        ctx.restore();
      }
    }

    // 長押しチャージ演出
    if (state.dragging && state.isCharging && !prefersReducedMotion) {
      const elapsed = Date.now() - state.pressStartTime;
      const ratio = Math.min(1, (elapsed - LONG_PRESS_MS) / (MAX_CHARGE_MS - LONG_PRESS_MS));
      const pulse = 1 + Math.sin(elapsed * 0.025) * 0.08;
      const radius = (22 + ratio * 46) * pulse;

      ctx.save();
      ctx.strokeStyle = ratio > 0.6 ? '#c8372d' : '#d9a93d';
      ctx.globalAlpha = 0.5 + ratio * 0.4;
      ctx.lineWidth = 2 + ratio * 2.5;
      ctx.beginPath();
      ctx.arc(state.lastX, state.lastY, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 0.16 + ratio * 0.16;
      ctx.fillStyle = '#f2cf78';
      ctx.beginPath();
      ctx.arc(state.lastX, state.lastY, radius * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (Math.random() < 0.75) {
        const a = Math.random() * Math.PI * 2;
        const d = 48 + Math.random() * 52;
        particles.push({
          kind: 'spark',
          x: state.lastX + Math.cos(a) * d,
          y: state.lastY + Math.sin(a) * d,
          vx: -Math.cos(a) * 3.4,
          vy: -Math.sin(a) * 3.4,
          gravity: 0,
          size: 2 + Math.random() * 2,
          rot: 0,
          vrot: 0,
          life: 0.75,
          decay: 0.045,
          color: Math.random() > 0.3 ? '#d9a93d' : '#c8372d'
        });
      }
    }

    // 打ち上げ花火ロケット
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      const dx = r.tx - r.x;
      const dy = r.ty - r.y;
      const dist = Math.hypot(dx, dy);
      if (dist < r.speed + 6) {
        triggerFireworkBurst(r.x, r.y, viewW < 600 ? 28 : 42, 1.05);
        rockets.splice(i, 1);
        continue;
      }
      r.x += (dx / dist) * r.speed;
      r.y += (dy / dist) * r.speed;

      ctx.save();
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (Math.random() < 0.8) {
        particles.push({
          kind: 'spark',
          x: r.x + (Math.random() - 0.5) * 3,
          y: r.y + 4,
          vx: (Math.random() - 0.5) * 0.4,
          vy: 0.8 + Math.random() * 0.8,
          gravity: 0.02,
          size: 1.8,
          rot: 0,
          vrot: 0,
          life: 0.65,
          decay: 0.04,
          color: '#e6c164'
        });
      }
    }

    // 金の流星
    for (let i = meteors.length - 1; i >= 0; i--) {
      const m = meteors[i];
      m.history.push({ x: m.x, y: m.y });
      if (m.history.length > 18) m.history.shift();
      m.x += m.vx;
      m.y += m.vy;

      if (Math.random() < 0.35) {
        particles.push({
          kind: Math.random() > 0.5 ? 'ume' : 'gold',
          x: m.x,
          y: m.y,
          vx: (Math.random() - 0.5) * 1.2,
          vy: 0.4 + Math.random() * 1.0,
          gravity: 0.02,
          size: 3.5 + Math.random() * 3,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.1,
          life: 0.9,
          decay: 0.02,
          color: Math.random() > 0.5 ? '#ee9aa8' : '#d9a93d'
        });
      }

      if (m.history.length > 1) {
        for (let j = 1; j < m.history.length; j++) {
          const t = j / m.history.length;
          ctx.save();
          ctx.strokeStyle = '#d9a93d';
          ctx.globalAlpha = t * 0.58;
          ctx.lineWidth = t * 4.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(m.history[j - 1].x, m.history[j - 1].y);
          ctx.lineTo(m.history[j].x, m.history[j].y);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (m.x < -80 || m.x > viewW + 80 || m.y > viewH + 80) {
        meteors.splice(i, 1);
      }
    }

    // スワイプ軌跡
    for (let i = trail.length - 1; i >= 0; i--) {
      trail[i].life -= 0.036;
      if (trail[i].life <= 0) trail.splice(i, 1);
    }
    if (trail.length > 1) {
      for (let i = 1; i < trail.length; i++) {
        const p0 = trail[i - 1];
        const p1 = trail[i];
        if (p1.breakStart) continue;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = p1.life * 0.55;
        ctx.strokeStyle = '#d9a93d';
        ctx.lineWidth = Math.max(1, p1.life * 10);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();

        ctx.globalAlpha = p1.life * 0.42;
        ctx.strokeStyle = '#c8372d';
        ctx.lineWidth = Math.max(0.8, p1.life * 4);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 波紋
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += (rp.maxR - rp.r) * 0.09 + 1.2;
      rp.life -= 0.024;
      if (rp.life <= 0) {
        ripples.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = rp.life * 0.55;
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = rp.lineWidth;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // パーティクル
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.98;
      p.vy = p.vy * 0.98 + p.gravity;
      p.rot += p.vrot;
      p.life -= p.decay;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }

      if (p.kind === 'ume') {
        drawUme(p.x, p.y, p.size, p.rot, p.color, p.life * 0.92);
      } else if (p.kind === 'gold') {
        const sx = Math.max(0.2, Math.abs(Math.cos(p.rot * 2)));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(sx, 1);
        ctx.globalAlpha = p.life * 0.9;
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.45 + p.life * 0.55), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    requestAnimationFrame(renderFrame);
  }

  /* ========================================================================
     7. ポインター操作（タップ / 長押し / スワイプ / 連打イースターエッグ）
     ======================================================================== */
  function clearPressTimers() {
    if (state.longPressTimer) {
      clearTimeout(state.longPressTimer);
      state.longPressTimer = null;
    }
    if (state.maxChargeTimer) {
      clearTimeout(state.maxChargeTimer);
      state.maxChargeTimer = null;
    }
  }

  function bindPointerEvents() {
    document.addEventListener('contextmenu', (e) => {
      if (state.screen === 'shrine') return;
      if (!e.target.closest('button')) e.preventDefault();
    });

    document.addEventListener('pointerdown', (e) => {
      if (state.screen === 'shrine' || state.isShattering) return;
      if (e.target.closest('button')) return;

      clearPressTimers();
      state.dragging = true;
      state.pointerId = e.pointerId;
      state.startX = e.clientX;
      state.startY = e.clientY;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      state.totalDist = 0;
      state.pressStartTime = Date.now();
      state.isCharging = false;
      state.autoReleased = false;

      trail.push({ x: e.clientX, y: e.clientY, life: 1, breakStart: true });
      addRipple(e.clientX, e.clientY, 44, '#c59b38', 1.4);

      state.longPressTimer = setTimeout(() => {
        if (state.dragging && state.totalDist < 26) {
          state.isCharging = true;
        }
      }, LONG_PRESS_MS);

      state.maxChargeTimer = setTimeout(() => {
        if (state.dragging && state.isCharging && !state.autoReleased) {
          state.autoReleased = true;
          state.isCharging = false;
          triggerChargedGrandBurst(state.lastX, state.lastY, 1);
        }
      }, MAX_CHARGE_MS);
    });

    document.addEventListener('pointermove', (e) => {
      if (state.screen === 'shrine' || state.isShattering) return;
      if (!state.dragging || e.pointerId !== state.pointerId) return;
      const dx = e.clientX - state.lastX;
      const dy = e.clientY - state.lastY;
      const step = Math.hypot(dx, dy);
      if (step < 2) return;

      state.totalDist += step;
      state.lastX = e.clientX;
      state.lastY = e.clientY;

      if (state.totalDist >= 28 && !state.isCharging) {
        clearPressTimers();
      }

      trail.push({ x: e.clientX, y: e.clientY, life: 1, breakStart: false });
      emitSwipeParticles(e.clientX, e.clientY, dx, dy);
    });

    const endPointer = (e) => {
      if (!state.dragging || e.pointerId !== state.pointerId) return;
      const wasCharging = state.isCharging;
      const wasAutoReleased = state.autoReleased;
      const heldMs = Date.now() - state.pressStartTime;
      const dist = state.totalDist;
      const deltaY = e.clientY - state.startY;

      clearPressTimers();
      state.dragging = false;
      state.pointerId = null;
      state.isCharging = false;
      state.autoReleased = false;

      if (state.screen === 'shrine' || state.isShattering || wasAutoReleased) return;

      if (wasCharging) {
        const chargeRatio = Math.min(1, Math.max(0.15, (heldMs - LONG_PRESS_MS) / (MAX_CHARGE_MS - LONG_PRESS_MS)));
        triggerChargedGrandBurst(e.clientX, e.clientY, chargeRatio);
      } else if (dist >= 80) {
        if (Math.random() > 0.45) {
          triggerFireworkBurst(e.clientX, e.clientY, viewW < 600 ? 28 : 40, 1);
        } else {
          triggerFanShower(e.clientX, e.clientY, viewW < 600 ? 22 : 30);
        }
      } else if (dist < 22) {
        triggerRandomTapFx(e.clientX, e.clientY);
        registerEasterTap(e.clientX, e.clientY);
      }

      if (state.screen === 'gate' && isNewYear() && deltaY <= -90) {
        showScreen('card');
      }
    };

    document.addEventListener('pointerup', endPointer);
    document.addEventListener('pointercancel', endPointer);
  }

  /* ========================================================================
     8. 初期化
     ======================================================================== */
  function init() {
    resizeCanvas();
    initAmbient();
    updateUIByTime();
    setInterval(updateUIByTime, 1000);

    window.addEventListener('resize', () => {
      resizeCanvas();
      initAmbient();
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) scheduleRandomFx();
    });

    els.btnView.addEventListener('click', () => {
      showScreen(isNewYear() ? 'card' : 'gate');
    });
    els.btnOpen.addEventListener('click', () => {
      if (isNewYear()) showScreen('card');
    });
    els.btnGateBack.addEventListener('click', () => showScreen('intro'));

    bindPointerEvents();
    scheduleRandomFx();
    renderFrame();
  }

  init();
})();
