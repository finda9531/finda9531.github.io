/**
 * 隠しイースターエッグ：夜の境内スクロール体験
 * - モダンフラットSVGによる参道パース・連続する6基の鳥居・石灯籠・大晦日の焚火・拝殿
 * - スクロール進捗（0.0〜1.0）に連動して鳥居をくぐり拝殿へ進む
 * - Canvas 2D で粉雪・焚火の火の粉・拝殿タップ時の光粒と花火を描画
 */
(() => {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TORII_COUNT = 6;
  const STEP_COUNT = 10;

  let els = null;
  let ctx = null;
  let active = false;
  let rafId = null;
  let onExitHandler = null;
  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let targetScrollProgress = 0;
  let smoothProgress = 0;
  let currentChapter = '';
  let lastTargetMs = Date.parse('2027-01-01T00:00:00+09:00');

  const toriiNodes = [];
  const toroNodes = [];
  const stepNodes = [];
  const snow = [];
  const embers = [];
  const sparks = [];

  // フラットSVG鳥居テンプレート
  function createToriiSvg() {
    return `
      <svg viewBox="0 0 420 340" fill="none">
        <!-- 柱の影・基礎石 -->
        <rect x="74" y="314" width="38" height="22" rx="3" fill="#172034"/>
        <rect x="308" y="314" width="38" height="22" rx="3" fill="#172034"/>
        <!-- 朱色の左右柱 -->
        <rect x="81" y="64" width="24" height="254" fill="#c9332a"/>
        <rect x="315" y="64" width="24" height="254" fill="#c9332a"/>
        <rect x="81" y="64" width="7" height="254" fill="#e14c41"/>
        <rect x="315" y="64" width="7" height="254" fill="#e14c41"/>
        <!-- 貫（ぬき） -->
        <rect x="44" y="98" width="332" height="20" rx="3" fill="#b82b22"/>
        <!-- 額束（がくづか） -->
        <rect x="194" y="64" width="32" height="52" rx="2" fill="#111829" stroke="#d9a93d" stroke-width="2.5"/>
        <rect x="206" y="75" width="8" height="28" rx="1" fill="#d9a93d"/>
        <!-- 島木・笠木 -->
        <path d="M22 46 Q210 74 398 46 L390 68 Q210 90 30 68 Z" fill="#d9382e"/>
        <path d="M12 36 Q210 66 408 36 L400 50 Q210 76 20 50 Z" fill="#161f33"/>
        <path d="M18 39 Q210 67 402 39" stroke="#d9a93d" stroke-width="2" stroke-opacity="0.65"/>
      </svg>
    `;
  }

  // フラットSVG石灯籠テンプレート
  function createToroSvg() {
    return `
      <svg viewBox="0 0 80 140" fill="none">
        <ellipse cx="40" cy="64" rx="26" ry="26" fill="rgba(255,159,67,0.16)"/>
        <path d="M16 48 L40 28 L64 48 Z" fill="#29344e"/>
        <rect x="26" y="48" width="28" height="26" rx="2" fill="#1d263b"/>
        <rect x="31" y="53" width="18" height="16" rx="2" fill="#ffb86b"/>
        <rect x="34" y="56" width="12" height="10" rx="1" fill="#fff0b8"/>
        <rect x="20" y="74" width="40" height="8" rx="2" fill="#29344e"/>
        <rect x="32" y="82" width="16" height="44" fill="#1d263b"/>
        <rect x="22" y="126" width="36" height="10" rx="2" fill="#29344e"/>
      </svg>
    `;
  }

  function ensureInitialized() {
    if (els) return;
    els = {
      body: document.body,
      screen: document.getElementById('shrine-screen'),
      stars: document.getElementById('shrine-stars'),
      moon: document.getElementById('shrine-moon'),
      steps: document.getElementById('stone-steps'),
      toriiField: document.getElementById('torii-field'),
      toroField: document.getElementById('toro-field'),
      bonfireArea: document.getElementById('bonfire-area'),
      bonfireGlow: document.getElementById('bonfire-glow'),
      haiden: document.getElementById('haiden'),
      clockLabel: document.getElementById('shrine-clock-label'),
      clockValue: document.getElementById('shrine-clock-value'),
      chapterText: document.getElementById('shrine-chapter-text'),
      progressDot: document.getElementById('shrine-progress-dot'),
      btnExit: document.getElementById('btn-exit-shrine'),
      canvas: document.getElementById('shrine-canvas')
    };
    ctx = els.canvas.getContext('2d');

    // 夜空の星を生成
    const starFrag = document.createDocumentFragment();
    for (let i = 0; i < 64; i++) {
      const s = document.createElement('span');
      s.className = 'shrine-star';
      const size = 1.2 + Math.random() * 2.2;
      s.style.width = `${size}px`;
      s.style.height = `${size}px`;
      s.style.left = `${Math.random() * 100}%`;
      s.style.top = `${Math.random() * 56}%`;
      s.style.setProperty('--dur', `${2.6 + Math.random() * 4.5}s`);
      starFrag.appendChild(s);
    }
    els.stars.appendChild(starFrag);

    // 幾何学石段ラインを生成
    for (let i = 0; i < STEP_COUNT; i++) {
      const el = document.createElement('div');
      el.className = 'stone-step';
      els.steps.appendChild(el);
      stepNodes.push({ el, offset: i / STEP_COUNT });
    }

    // 6基の鳥居を生成
    for (let i = 0; i < TORII_COUNT; i++) {
      const node = document.createElement('div');
      node.className = 'torii-node';
      node.innerHTML = createToriiSvg();
      node.style.zIndex = String(100 - i);
      els.toriiField.appendChild(node);
      toriiNodes.push({
        el: node,
        // 各鳥居の通過タイミング位置（奥→手前へ等間隔に通過）
        zBase: 0.14 + i * 0.13
      });
    }

    // 左右ペア×5組の石灯籠を生成
    for (let i = 0; i < 5; i++) {
      [-1, 1].forEach((side) => {
        const node = document.createElement('div');
        node.className = 'toro-node';
        node.innerHTML = createToroSvg();
        els.toroField.appendChild(node);
        toroNodes.push({
          el: node,
          side,
          zBase: 0.19 + i * 0.145
        });
      });
    }

    // 粉雪初期化
    for (let i = 0; i < 42; i++) {
      snow.push({
        x: Math.random() * viewW,
        y: Math.random() * viewH,
        r: 1 + Math.random() * 2.1,
        vy: 0.35 + Math.random() * 0.85,
        vx: -0.25 + Math.random() * 0.5,
        sway: Math.random() * Math.PI * 2,
        alpha: 0.25 + Math.random() * 0.5
      });
    }

    // イベント登録
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', updateScrollTarget, { passive: true });
    els.btnExit.addEventListener('click', (e) => {
      e.stopPropagation();
      exit();
    });
    els.screen.addEventListener('pointerdown', handleShrineTap);

    handleResize();
  }

  function handleResize() {
    if (!els) return;
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    els.canvas.width = Math.floor(viewW * dpr);
    els.canvas.height = Math.floor(viewH * dpr);
    els.canvas.style.width = `${viewW}px`;
    els.canvas.style.height = `${viewH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function updateScrollTarget() {
    if (!active || !els) return;
    const maxScroll = Math.max(1, els.screen.offsetHeight - window.innerHeight);
    targetScrollProgress = Math.max(0, Math.min(1, window.scrollY / maxScroll));
  }

  // 拝殿表示中のタップで提灯＆紙垂が揺れ、金の光粒が咲く
  function handleShrineTap(e) {
    if (!active || e.target.closest('button')) return;
    const x = e.clientX;
    const y = e.clientY;

    if (smoothProgress >= 0.72) {
      els.haiden.classList.remove('is-ringing');
      void els.haiden.offsetWidth;
      els.haiden.classList.add('is-ringing');
    }

    // 夜の境内に咲く金と朱の小さな光粒花火
    const count = viewW < 600 ? 22 : 32;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.16;
      const spd = 1.6 + Math.random() * 2.8;
      sparks.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 1.8 + Math.random() * 2.4,
        life: 1,
        decay: 0.015 + Math.random() * 0.014,
        color: i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? '#ff9f43' : '#ff6b57'
      });
    }
  }

  function updateChapter(p) {
    let next = '大晦日';
    if (p >= 0.78) next = '拝殿';
    else if (p >= 0.48) next = '除夜の灯';
    else if (p >= 0.2) next = '夜の参道';

    if (next !== currentChapter) {
      currentChapter = next;
      els.chapterText.style.opacity = '0';
      setTimeout(() => {
        if (els && els.chapterText) {
          els.chapterText.textContent = currentChapter;
          els.chapterText.style.opacity = '1';
        }
      }, 180);
    }
  }

  // スクロール進捗を全SVG要素の奥行き表現へ反映
  function applySceneTransforms(p) {
    // 進捗ドット
    els.progressDot.style.top = `${(p * 100).toFixed(2)}%`;
    updateChapter(p);

    // 月のパララックス
    els.moon.style.transform = `translate3d(0, ${(p * -42).toFixed(1)}px, 0)`;

    // 幾何学石段の奥行きスクロール
    for (const st of stepNodes) {
      const t = (st.offset + p * 3.8) % 1;
      const ease = t * t;
      const topPct = ease * 100;
      const widthPct = 4 + ease * 82;
      st.el.style.top = `${topPct.toFixed(2)}%`;
      st.el.style.width = `${widthPct.toFixed(2)}%`;
      st.el.style.opacity = String((0.12 + ease * 0.55).toFixed(2));
    }

    // 6基の鳥居（奥から手前へ迫ってくぐり抜ける）
    for (const tNode of toriiNodes) {
      const depth = tNode.zBase - p; // >0 奥 / 0 眼前 / <0 背後
      if (depth > 0.62 || depth < -0.14) {
        tNode.el.style.opacity = '0';
        continue;
      }
      const norm = 1 - Math.max(-0.14, depth) / 0.62; // 0(遠) -> 1(目前) -> >1(通過)
      const scale = Math.pow(Math.max(0.08, norm), 1.95) * 1.65;
      const yShift = (1 - Math.min(1.2, norm)) * -6 + Math.max(0, norm - 0.9) * 32;
      let opacity = 1;
      if (depth > 0.42) opacity = (0.62 - depth) / 0.2;
      else if (depth < -0.02) opacity = (depth + 0.14) / 0.12;
      opacity = Math.max(0, Math.min(1, opacity));

      tNode.el.style.opacity = opacity.toFixed(3);
      tNode.el.style.transform = `translate3d(-50%, ${yShift.toFixed(1)}vh, 0) scale(${scale.toFixed(3)})`;
    }

    // 左右石灯籠
    for (const lNode of toroNodes) {
      const depth = lNode.zBase - p;
      if (depth > 0.62 || depth < -0.12) {
        lNode.el.style.opacity = '0';
        continue;
      }
      const norm = 1 - Math.max(-0.12, depth) / 0.62;
      const scale = Math.pow(Math.max(0.08, norm), 1.85) * 1.5;
      const spreadX = lNode.side * (6 + Math.pow(norm, 1.55) * 39);
      let opacity = 1;
      if (depth > 0.44) opacity = (0.62 - depth) / 0.18;
      else if (depth < -0.01) opacity = (depth + 0.12) / 0.11;
      opacity = Math.max(0, Math.min(1, opacity));

      lNode.el.style.opacity = opacity.toFixed(3);
      lNode.el.style.transform = `translate3d(calc(-50% + ${spreadX.toFixed(2)}vw), ${(Math.max(0, norm - 0.65) * 28).toFixed(1)}vh, 0) scale(${scale.toFixed(3)})`;
    }

    // 大晦日の焚火エリア（p = 0.42〜0.86）
    let bonfireOpacity = 0;
    let bonfireScale = 0.5;
    let bonfireX = 18;
    let bonfireY = 0;
    if (p >= 0.36 && p <= 0.88) {
      const local = (p - 0.36) / 0.52; // 0 -> 1
      if (local < 0.25) bonfireOpacity = local / 0.25;
      else if (local > 0.72) bonfireOpacity = (1 - local) / 0.28;
      else bonfireOpacity = 1;

      bonfireScale = 0.48 + local * 0.9;
      bonfireX = viewW < 640 ? 12 + local * 18 : 16 + local * 20;
      bonfireY = (1 - local) * -8 + Math.max(0, local - 0.6) * 26;
    }
    els.bonfireArea.style.opacity = Math.max(0, bonfireOpacity).toFixed(3);
    els.bonfireArea.style.transform = `translate3d(calc(-50% + ${bonfireX.toFixed(1)}vw), ${bonfireY.toFixed(1)}vh, 0) scale(${bonfireScale.toFixed(3)})`;
    els.bonfireGlow.style.opacity = (Math.max(0, bonfireOpacity) * 0.95).toFixed(3);

    // 拝殿（p = 0.62〜1.0で正面に大きく出現）
    let haidenOpacity = 0;
    let haidenScale = 0.42;
    let haidenY = -10;
    if (p >= 0.58) {
      const hp = Math.min(1, (p - 0.58) / 0.38);
      const ease = 1 - Math.pow(1 - hp, 2.4);
      haidenOpacity = Math.min(1, hp * 1.45);
      haidenScale = 0.42 + ease * 0.58;
      haidenY = -12 + ease * 12;
    }
    els.haiden.style.opacity = haidenOpacity.toFixed(3);
    els.haiden.style.transform = `translate3d(-50%, ${haidenY.toFixed(1)}vh, 0) scale(${haidenScale.toFixed(3)})`;
  }

  function renderShrineFrame() {
    if (!active) return;

    smoothProgress += (targetScrollProgress - smoothProgress) * 0.12;
    applySceneTransforms(smoothProgress);

    ctx.clearRect(0, 0, viewW, viewH);

    // 粉雪
    for (const f of snow) {
      if (!prefersReducedMotion) {
        f.sway += 0.015;
        f.x += f.vx + Math.sin(f.sway) * 0.3;
        f.y += f.vy;
        if (f.y > viewH + 8) {
          f.y = -8;
          f.x = Math.random() * viewW;
        }
        if (f.x < -8) f.x = viewW + 8;
        if (f.x > viewW + 8) f.x = -8;
      }
      ctx.save();
      ctx.globalAlpha = f.alpha;
      ctx.fillStyle = '#eef2ff';
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 焚火の火の粉（焚火が見えている間は右側から上昇）
    const emberIntensity = smoothProgress >= 0.36 && smoothProgress <= 0.88 ? 0.62 : 0.08;
    if (!prefersReducedMotion && Math.random() < emberIntensity) {
      const originX = viewW * (viewW < 640 ? 0.68 : 0.7);
      const originY = viewH * 0.76;
      embers.push({
        x: originX + (Math.random() - 0.5) * 64,
        y: originY + (Math.random() - 0.5) * 18,
        vx: (Math.random() - 0.5) * 1.1,
        vy: -1.3 - Math.random() * 2.1,
        size: 1.8 + Math.random() * 3.0,
        life: 1,
        decay: 0.008 + Math.random() * 0.009,
        sway: Math.random() * Math.PI * 2,
        color: Math.random() > 0.4 ? '#ff9f43' : '#ffd166'
      });
    }

    for (let i = embers.length - 1; i >= 0; i--) {
      const em = embers[i];
      em.sway += 0.05;
      em.x += em.vx + Math.sin(em.sway) * 0.55;
      em.y += em.vy;
      em.life -= em.decay;
      if (em.life <= 0) {
        embers.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = em.life * 0.88;
      ctx.fillStyle = em.color;
      ctx.fillRect(em.x, em.y, em.size, em.size);
      ctx.restore();
    }

    // 拝殿タップ光粒・花火
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.x += sp.vx;
      sp.y += sp.vy;
      sp.vx *= 0.97;
      sp.vy = sp.vy * 0.97 + 0.04;
      sp.life -= sp.decay;
      if (sp.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = sp.life;
      ctx.fillStyle = sp.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size * (0.4 + sp.life * 0.6), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    rafId = requestAnimationFrame(renderShrineFrame);
  }

  function updateClock(targetJstMs) {
    if (targetJstMs) lastTargetMs = targetJstMs;
    if (!els) return;

    const diff = lastTargetMs - Date.now();
    if (diff <= 0) {
      els.clockLabel.textContent = '令和九年 元旦';
      els.clockValue.textContent = '二〇二七年 謹賀新年';
      return;
    }

    const totalSec = Math.floor(diff / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    els.clockLabel.textContent = '大晦日';
    els.clockValue.textContent = days > 0
      ? `${days}日 ${pad(hours)}:${pad(mins)}:${pad(secs)}`
      : `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  }

  function enter(onExitCallback) {
    ensureInitialized();
    onExitHandler = onExitCallback;
    active = true;
    targetScrollProgress = 0;
    smoothProgress = 0;
    currentChapter = '大晦日';
    els.chapterText.textContent = '大晦日';
    els.chapterText.style.opacity = '1';

    els.screen.classList.remove('hidden');
    els.screen.setAttribute('aria-hidden', 'false');
    els.body.classList.add('is-shrine');

    window.scrollTo(0, 0);
    handleResize();
    updateClock(lastTargetMs);
    applySceneTransforms(0);

    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(renderShrineFrame);
  }

  function exit() {
    if (!els) return;
    active = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    els.body.classList.remove('is-shrine');
    els.screen.classList.add('hidden');
    els.screen.setAttribute('aria-hidden', 'true');
    embers.length = 0;
    sparks.length = 0;
    window.scrollTo(0, 0);

    if (typeof onExitHandler === 'function') {
      onExitHandler();
    }
  }

  window.NengaShrine = {
    enter,
    exit,
    updateClock
  };
})();
