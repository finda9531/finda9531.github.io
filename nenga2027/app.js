/**
 * 謹賀新年 2027 シンプルデジタル年賀状
 * 画面構成:
 *   1. intro: 入口画面（「年が明けるまで待ってください」＋「年賀状を見る」）
 *   2. gate:  未解禁・待機画面（2027年1月1日 0:00 JSTまで「まだ年は明けていません」）
 *   3. card:  年賀状本体画面（年明け後のみ表示・無加工の元画像・ボタンなし）
 * 演出:
 *   - タップ（4種ランダム）
 *   - 長押し（チャージ発光 → 特大の二重花火＋梅＆金箔＋多重波紋）
 *   - スワイプ／ドラッグ（金朱リボン＋梅・金箔 → 終点バースト）
 *   - 完全ランダムなタイミングでの自律演出（5種）
 */
(() => {
  'use strict';

  const TARGET_JST_MS = Date.parse('2027-01-01T00:00:00+09:00');
  const LONG_PRESS_MS = 350;
  const MAX_CHARGE_MS = 1800;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const els = {
    body: document.body,
    canvas: document.getElementById('fx-canvas'),
    introScreen: document.getElementById('intro-screen'),
    introMessage: document.getElementById('intro-message'),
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
    screen: 'intro', // 'intro' | 'gate' | 'card'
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
    randomFxTimer: null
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

    if (!unlocked) {
      els.introMessage.textContent = '年が明けるまで待ってください';
      els.gateTitle.textContent = 'まだ年は明けていません';
      els.countdown.textContent = formatCountdown(diff);
      els.countdownNote.textContent = '2027年1月1日 0:00 (JST) まで';
      els.btnOpen.disabled = true;
      els.btnOpen.classList.add('hidden');
      return;
    }

    // 2027年(JST)に到達して自動解禁
    els.introMessage.textContent = 'あけましておめでとうございます';
    els.gateTitle.textContent = 'あけましておめでとうございます';
    els.countdown.textContent = '2027.01.01';
    els.countdownNote.textContent = '令和九年 元旦';
    els.btnOpen.disabled = false;
    els.btnOpen.classList.remove('hidden');

    if (!state.unlockedNotified) {
      state.unlockedNotified = true;
      triggerStarmine(3);
    }
  }

  /* ========================================================================
     2. 画面遷移（intro -> gate / card, gate -> intro / card）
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

    // 年明け前は絶対に年賀状本体を開かせない
    if (target === 'card' && !isNewYear()) {
      showScreen('gate');
      return;
    }

    state.screen = target;
    currentEl.classList.add('is-leaving');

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
     3. Canvas 2D 演出エンジン
     ======================================================================== */
  const ctx = els.canvas.getContext('2d');
  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const trail = [];      // スワイプ軌跡リボン
  const particles = [];  // 梅・金箔・花火・光粒
  const ripples = [];    // 波紋
  const rockets = [];    // 下から昇る打ち上げ花火
  const meteors = [];    // 和紙を横切る金の流星
  const ambient = [];    // 開封後にゆっくり舞う梅・金箔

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

  // (A) 和風花火（菊・牡丹型）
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

  // (B) 紅白の梅の開花バースト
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

  // (C) 多重波紋＋金粉きらめき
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

  // (D) 末広がり（扇状）の金箔シャワー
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

  // タップ時：4種をランダムに発動
  function triggerRandomTapFx(x, y) {
    const choice = Math.floor(Math.random() * 4);
    if (choice === 0) triggerFireworkBurst(x, y, viewW < 600 ? 28 : 38, 1);
    else if (choice === 1) triggerUmeBloom(x, y, viewW < 600 ? 12 : 18);
    else if (choice === 2) triggerMultiRipple(x, y);
    else triggerFanShower(x, y, viewW < 600 ? 20 : 28);
  }

  // 長押し解放時：チャージ量に応じた特大二重花火＋梅＆金箔＋多重波紋
  function triggerChargedGrandBurst(x, y, chargeRatio) {
    if (prefersReducedMotion) return;
    const p = 1.05 + chargeRatio * 0.65;
    addRipple(x, y, 120 * p, '#c59b38', 2.4);
    setTimeout(() => addRipple(x, y, 185 * p, '#c8372d', 1.6), 120);

    // 外輪
    triggerFireworkBurst(x, y, Math.round((viewW < 600 ? 34 : 52) * (0.85 + chargeRatio * 0.35)), p);
    // 内輪（時間差で華やかに）
    setTimeout(() => {
      triggerUmeBloom(x, y, Math.round(12 + chargeRatio * 12));
    }, 90);
    setTimeout(() => {
      triggerFanShower(x, y, Math.round(16 + chargeRatio * 16));
    }, 150);
  }

  // 下から軌跡を描いて昇る打ち上げ花火ロケット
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

  // 和紙を斜めに横切る金の流星
  function launchMeteor() {
    if (prefersReducedMotion) return;
    const fromLeft = Math.random() > 0.5;
    meteors.push({
      x: fromLeft ? -30 : viewW + 30,
      y: viewH * (0.08 + Math.random() * 0.42),
      vx: (fromLeft ? 1 : -1) * (8.5 + Math.random() * 4),
      vy: 1.6 + Math.random() * 2.2,
      history: [],
      life: 1
    });
  }

  // 横から吹き抜ける梅と金箔のそよ風
  function launchUmeBreeze() {
    if (prefersReducedMotion) return;
    const fromLeft = Math.random() > 0.5;
    const count = viewW < 600 ? 14 : 22;
    for (let i = 0; i < count; i++) {
      setTimeout(() => {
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

  // スワイプ中に軌跡へ梅・金箔・光の粒を放出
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
     4. 完全ランダムなタイミングでの自律演出スケジューラー
     ======================================================================== */
  function scheduleRandomFx() {
    if (state.randomFxTimer) clearTimeout(state.randomFxTimer);
    if (prefersReducedMotion) return;

    const delay = 2200 + Math.random() * 4000;
    state.randomFxTimer = setTimeout(() => {
      if (!document.hidden) {
        const roll = Math.random();
        if (roll < 0.3) {
          launchRocket();
        } else if (roll < 0.52) {
          launchMeteor();
        } else if (roll < 0.72) {
          launchUmeBreeze();
        } else if (roll < 0.88) {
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
     5. 描画ループ
     ======================================================================== */
  function renderFrame() {
    ctx.clearRect(0, 0, viewW, viewH);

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

    // 長押しチャージ中のリング＆吸い込み演出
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

      // 周囲から指先へ金の光粒を引き寄せる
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

    // スワイプ軌跡（金＆朱の滑らかなリボン）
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

    // パーティクル（梅・金箔・花火スパーク）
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
     6. ポインター操作（タップ / 長押し / スワイプ）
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
    // 長押し時のコンテキストメニューをボタン以外で抑制
    document.addEventListener('contextmenu', (e) => {
      if (!e.target.closest('button')) {
        e.preventDefault();
      }
    });

    document.addEventListener('pointerdown', (e) => {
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

      // 長押し検知タイマー
      state.longPressTimer = setTimeout(() => {
        if (state.dragging && state.totalDist < 26) {
          state.isCharging = true;
        }
      }, LONG_PRESS_MS);

      // 最大チャージで自動破裂
      state.maxChargeTimer = setTimeout(() => {
        if (state.dragging && state.isCharging && !state.autoReleased) {
          state.autoReleased = true;
          state.isCharging = false;
          triggerChargedGrandBurst(state.lastX, state.lastY, 1);
        }
      }, MAX_CHARGE_MS);
    });

    document.addEventListener('pointermove', (e) => {
      if (!state.dragging || e.pointerId !== state.pointerId) return;
      const dx = e.clientX - state.lastX;
      const dy = e.clientY - state.lastY;
      const step = Math.hypot(dx, dy);
      if (step < 2) return;

      state.totalDist += step;
      state.lastX = e.clientX;
      state.lastY = e.clientY;

      // 大きく動かした場合は長押しチャージからスワイプへ切替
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

      if (wasAutoReleased) {
        return;
      }

      if (wasCharging) {
        const chargeRatio = Math.min(1, Math.max(0.15, (heldMs - LONG_PRESS_MS) / (MAX_CHARGE_MS - LONG_PRESS_MS)));
        triggerChargedGrandBurst(e.clientX, e.clientY, chargeRatio);
      } else if (dist >= 80) {
        // 大きめのスワイプ終了時に終点バースト
        if (Math.random() > 0.45) {
          triggerFireworkBurst(e.clientX, e.clientY, viewW < 600 ? 28 : 40, 1);
        } else {
          triggerFanShower(e.clientX, e.clientY, viewW < 600 ? 22 : 30);
        }
      } else if (dist < 22) {
        // 短タップで4種のいずれかをランダム発動
        triggerRandomTapFx(e.clientX, e.clientY);
      }

      // 2027年(JST)到達後のみ、待機画面での上方向スワイプで開封可能
      if (state.screen === 'gate' && isNewYear() && deltaY <= -90) {
        showScreen('card');
      }
    };

    document.addEventListener('pointerup', endPointer);
    document.addEventListener('pointercancel', endPointer);
  }

  /* ========================================================================
     7. 初期化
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
      if (!document.hidden) {
        scheduleRandomFx();
      }
    });

    // 画面遷移のみ最小限のボタンに割り当て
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
