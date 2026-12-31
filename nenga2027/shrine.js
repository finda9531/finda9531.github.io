/**
 * 隠しイースターエッグ：夜の境内スクロール体験（高精細リッチSVG＋Canvas）
 * - 3層の杉木立（鎮守の森）・冬の夜霧・月暈付き三日月・立体御影石参道
 * - 6基の明神鳥居（1/3/5基目に立体しめ縄＋紙垂）
 * - 和ろうそくが揺れる石灯籠・大焚火・拝殿前左右の鉄製かがり火2基
 * - 大注連縄付きの本格拝殿
 * - Canvas 2D で2層粉雪・発光火の粉（大焚火＋かがり火2基）・淡い煙粒・拝殿タップ花火を描画
 */
(() => {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TORII_COUNT = 6;
  const STEP_COUNT = 11;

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

  const forestLayers = [];
  const toriiNodes = [];
  const toroNodes = [];
  const stepNodes = [];
  const snowFar = [];
  const snowNear = [];
  const embers = [];
  const smokePuffs = [];
  const sparks = [];

  // 鎮守の森（杉木立）SVGを3層生成
  function buildForestLayerSvg(treeCount, color, minH, maxH) {
    const W = 1440;
    const H = 320;
    let paths = `<rect x="0" y="${H - 26}" width="${W}" height="28" fill="${color}"/>`;
    for (let i = 0; i < treeCount; i++) {
      const x = (i + 0.5) * (W / treeCount) + (Math.random() - 0.5) * 42;
      const th = minH + Math.random() * (maxH - minH);
      const baseY = H - 8;
      const topY = baseY - th;
      const halfW = th * (0.19 + Math.random() * 0.08);
      // 参道中央の視界をわずかに開けて奥行きを強調
      const centerDist = Math.abs(x - W * 0.5) / (W * 0.5);
      const scaleH = centerDist < 0.14 ? 0.42 : centerDist < 0.28 ? 0.72 : 1;
      const adjTop = baseY - th * scaleH;
      const adjW = halfW * (0.7 + scaleH * 0.3);

      // 杉の段々枝シルエット（3〜4段）
      const mid1 = adjTop + (baseY - adjTop) * 0.28;
      const mid2 = adjTop + (baseY - adjTop) * 0.54;
      const mid3 = adjTop + (baseY - adjTop) * 0.78;
      paths += `<path d="
        M${x.toFixed(1)} ${adjTop.toFixed(1)}
        L${(x + adjW * 0.42).toFixed(1)} ${mid1.toFixed(1)}
        L${(x + adjW * 0.22).toFixed(1)} ${(mid1 - 6).toFixed(1)}
        L${(x + adjW * 0.72).toFixed(1)} ${mid2.toFixed(1)}
        L${(x + adjW * 0.4).toFixed(1)} ${(mid2 - 8).toFixed(1)}
        L${(x + adjW * 0.96).toFixed(1)} ${mid3.toFixed(1)}
        L${(x + adjW * 0.55).toFixed(1)} ${(mid3 - 8).toFixed(1)}
        L${(x + adjW).toFixed(1)} ${baseY.toFixed(1)}
        L${(x - adjW).toFixed(1)} ${baseY.toFixed(1)}
        L${(x - adjW * 0.55).toFixed(1)} ${(mid3 - 8).toFixed(1)}
        L${(x - adjW * 0.96).toFixed(1)} ${mid3.toFixed(1)}
        L${(x - adjW * 0.4).toFixed(1)} ${(mid2 - 8).toFixed(1)}
        L${(x - adjW * 0.72).toFixed(1)} ${mid2.toFixed(1)}
        L${(x - adjW * 0.22).toFixed(1)} ${(mid1 - 6).toFixed(1)}
        L${(x - adjW * 0.42).toFixed(1)} ${mid1.toFixed(1)}
        Z" fill="${color}"/>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${paths}</svg>`;
  }

  // リッチ明神鳥居SVG（立体グラデーション・亀腹石・額束・オプションしめ縄＆紙垂）
  function createToriiSvg(idx, hasShimenawa) {
    const p = `tr-${idx}`;
    const shimenawaMarkup = hasShimenawa
      ? `
        <g class="torii-shimenawa">
          <!-- しめ縄の落ち影 -->
          <path d="M110 120 Q220 156 330 120" stroke="rgba(0,0,0,0.42)" stroke-width="18" stroke-linecap="round" fill="none"/>
          <!-- しめ縄本体（立体グラデーション） -->
          <path d="M108 117 Q220 152 332 117" stroke="url(#${p}-rope)" stroke-width="15" stroke-linecap="round" fill="none"/>
          <!-- 縒り目（暗） -->
          <g stroke="rgba(88,60,20,0.62)" stroke-width="2" stroke-linecap="round">
            <line x1="132" y1="118" x2="128" y2="132"/>
            <line x1="158" y1="126" x2="154" y2="140"/>
            <line x1="184" y1="130" x2="180" y2="146"/>
            <line x1="210" y1="132" x2="208" y2="148"/>
            <line x1="236" y1="132" x2="236" y2="148"/>
            <line x1="262" y1="129" x2="264" y2="145"/>
            <line x1="288" y1="125" x2="292" y2="140"/>
            <line x1="312" y1="118" x2="316" y2="132"/>
          </g>
          <!-- 縒りハイライト -->
          <g stroke="rgba(255,240,185,0.4)" stroke-width="1.2" stroke-linecap="round">
            <line x1="142" y1="120" x2="139" y2="131"/>
            <line x1="168" y1="127" x2="165" y2="138"/>
            <line x1="196" y1="131" x2="194" y2="142"/>
            <line x1="222" y1="132" x2="222" y2="143"/>
            <line x1="248" y1="131" x2="249" y2="142"/>
            <line x1="274" y1="127" x2="276" y2="138"/>
            <line x1="300" y1="120" x2="303" y2="131"/>
          </g>
          <!-- 紙垂（4枚） -->
          <g class="torii-shide">
            <polygon points="148,130 155,130 151,140 158,140 152,156 146,144 152,144" fill="#f3f6ff" stroke="#bcc7e3" stroke-width="0.7"/>
            <polygon points="190,137 197,137 193,147 200,147 194,164 188,151 194,151" fill="#f3f6ff" stroke="#bcc7e3" stroke-width="0.7"/>
            <polygon points="244,137 251,137 247,147 254,147 248,164 242,151 248,151" fill="#f3f6ff" stroke="#bcc7e3" stroke-width="0.7"/>
            <polygon points="286,130 293,130 289,140 296,140 290,156 284,144 290,144" fill="#f3f6ff" stroke="#bcc7e3" stroke-width="0.7"/>
          </g>
        </g>
      `
      : '';

    return `
      <svg viewBox="0 0 440 350" fill="none">
        <defs>
          <linearGradient id="${p}-col" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#6c130f"/>
            <stop offset="28%" stop-color="#cb3429"/>
            <stop offset="52%" stop-color="#e85447"/>
            <stop offset="78%" stop-color="#b4281f"/>
            <stop offset="100%" stop-color="#5e100c"/>
          </linearGradient>
          <linearGradient id="${p}-beam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#e64b3d"/>
            <stop offset="52%" stop-color="#be2b22"/>
            <stop offset="100%" stop-color="#701510"/>
          </linearGradient>
          <linearGradient id="${p}-cap" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#2c3750"/>
            <stop offset="50%" stop-color="#141b2b"/>
            <stop offset="100%" stop-color="#090d16"/>
          </linearGradient>
          <linearGradient id="${p}-stone" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3c4760"/>
            <stop offset="50%" stop-color="#21293b"/>
            <stop offset="100%" stop-color="#111622"/>
          </linearGradient>
          <linearGradient id="${p}-gold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f7da83"/>
            <stop offset="55%" stop-color="#cc9a31"/>
            <stop offset="100%" stop-color="#7d5916"/>
          </linearGradient>
          <linearGradient id="${p}-rope" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#efd492"/>
            <stop offset="48%" stop-color="#c9a256"/>
            <stop offset="100%" stop-color="#745421"/>
          </linearGradient>
        </defs>

        <!-- 柱の接地影 -->
        <ellipse cx="98" cy="340" rx="28" ry="6" fill="rgba(0,0,0,0.45)"/>
        <ellipse cx="342" cy="340" rx="28" ry="6" fill="rgba(0,0,0,0.45)"/>

        <!-- 亀腹（基礎石） -->
        <path d="M74 340 Q76 312 98 312 Q120 312 122 340 Z" fill="url(#${p}-stone)"/>
        <path d="M318 340 Q320 312 342 312 Q364 312 366 340 Z" fill="url(#${p}-stone)"/>

        <!-- 立体円柱（わずかに転びを付けて重厚に） -->
        <polygon points="88,68 112,68 110,320 86,320" fill="url(#${p}-col)"/>
        <polygon points="328,68 352,68 354,320 330,320" fill="url(#${p}-col)"/>
        <!-- 柱根巻きの黒漆帯 -->
        <rect x="85" y="294" width="26" height="24" rx="2" fill="url(#${p}-cap)"/>
        <rect x="329" y="294" width="26" height="24" rx="2" fill="url(#${p}-cap)"/>

        <!-- 貫（ぬき）と楔（くさび） -->
        <rect x="44" y="102" width="352" height="21" rx="3" fill="url(#${p}-beam)"/>
        <rect x="76" y="100" width="8" height="25" rx="1" fill="#181f30"/>
        <rect x="114" y="100" width="8" height="25" rx="1" fill="#181f30"/>
        <rect x="318" y="100" width="8" height="25" rx="1" fill="#181f30"/>
        <rect x="356" y="100" width="8" height="25" rx="1" fill="#181f30"/>

        <!-- 島木（朱色反り） -->
        <path d="M22 48 Q220 78 418 48 L410 72 Q220 96 30 72 Z" fill="url(#${p}-beam)"/>
        <!-- 黒漆の笠木と金の飾金具 -->
        <path d="M10 34 Q220 68 430 34 L420 52 Q220 80 20 52 Z" fill="url(#${p}-cap)"/>
        <path d="M16 38 Q220 70 424 38" stroke="url(#${p}-gold)" stroke-width="2" stroke-opacity="0.72" fill="none"/>

        <!-- 額束（扁額） -->
        <rect x="200" y="68" width="40" height="54" rx="3" fill="#101624" stroke="url(#${p}-gold)" stroke-width="2.5"/>
        <rect x="214" y="79" width="12" height="32" rx="1.5" fill="url(#${p}-gold)" fill-opacity="0.88"/>

        ${shimenawaMarkup}
      </svg>
    `;
  }

  // リッチ石灯籠SVG（和ろうそく炎・格子火袋・陰影・光輪）
  function createToroSvg(idx) {
    const p = `tl-${idx}`;
    return `
      <svg viewBox="0 0 90 154" fill="none">
        <defs>
          <radialGradient id="${p}-glow" cx="50%" cy="48%" r="50%">
            <stop offset="0%" stop-color="#ffd97a" stop-opacity="0.54"/>
            <stop offset="48%" stop-color="#ff8c33" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#ff6600" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="${p}-stone" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#192133"/>
            <stop offset="45%" stop-color="#3a455e"/>
            <stop offset="100%" stop-color="#141b2a"/>
          </linearGradient>
          <linearGradient id="${p}-flame" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stop-color="#ff7722"/>
            <stop offset="55%" stop-color="#ffd166"/>
            <stop offset="100%" stop-color="#fff8d6"/>
          </linearGradient>
        </defs>
        <ellipse cx="45" cy="70" rx="40" ry="38" fill="url(#${p}-glow)"/>
        <ellipse cx="45" cy="144" rx="28" ry="6" fill="rgba(255,148,58,0.16)"/>

        <!-- 宝珠 -->
        <path d="M40 28 Q45 14 50 28 Z" fill="url(#${p}-stone)"/>
        <!-- 反りのある笠石 -->
        <path d="M12 54 Q45 24 78 54 L68 58 Q45 48 22 58 Z" fill="url(#${p}-stone)"/>
        <!-- 火袋 -->
        <rect x="28" y="56" width="34" height="28" rx="2" fill="#182032" stroke="#2c354c" stroke-width="1"/>
        <rect x="33" y="61" width="24" height="19" rx="2" fill="#ff9f43" fill-opacity="0.45"/>
        <!-- 和ろうそくの炎 -->
        <path class="toro-flame" d="M45 62 C49 69 50 74 48 78 C46 80 44 80 42 78 C40 74 41 69 45 62 Z" fill="url(#${p}-flame)"/>
        <!-- 火袋格子 -->
        <line x1="45" y1="60" x2="45" y2="80" stroke="#222a3d" stroke-width="1.6"/>
        <!-- 中台 -->
        <path d="M18 84 L72 84 L66 94 L24 94 Z" fill="url(#${p}-stone)"/>
        <!-- 竿（柱） -->
        <rect x="35" y="94" width="20" height="40" fill="url(#${p}-stone)"/>
        <!-- 基礎石 -->
        <rect x="22" y="134" width="46" height="10" rx="2" fill="url(#${p}-stone)"/>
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
      forestContainer: document.getElementById('forest-container'),
      steps: document.getElementById('stone-steps'),
      toriiField: document.getElementById('torii-field'),
      toroField: document.getElementById('toro-field'),
      bonfireArea: document.getElementById('bonfire-area'),
      bonfireGlow: document.getElementById('bonfire-glow'),
      kagaribiLeft: document.querySelector('.kagaribi-left'),
      kagaribiRight: document.querySelector('.kagaribi-right'),
      haidenGlow: document.getElementById('haiden-glow'),
      haiden: document.getElementById('haiden'),
      clockLabel: document.getElementById('shrine-clock-label'),
      clockValue: document.getElementById('shrine-clock-value'),
      chapterText: document.getElementById('shrine-chapter-text'),
      progressDot: document.getElementById('shrine-progress-dot'),
      btnExit: document.getElementById('btn-exit-shrine'),
      canvas: document.getElementById('shrine-canvas')
    };
    ctx = els.canvas.getContext('2d');

    // 夜空の星（大小ミックス）
    const starFrag = document.createDocumentFragment();
    for (let i = 0; i < 78; i++) {
      const s = document.createElement('span');
      s.className = 'shrine-star';
      const size = i % 9 === 0 ? 2.6 + Math.random() * 1.4 : 1 + Math.random() * 1.8;
      s.style.width = `${size}px`;
      s.style.height = `${size}px`;
      s.style.left = `${Math.random() * 100}%`;
      s.style.top = `${Math.random() * 54}%`;
      s.style.setProperty('--dur', `${2.4 + Math.random() * 4.8}s`);
      starFrag.appendChild(s);
    }
    els.stars.appendChild(starFrag);

    // 3層の杉木立（鎮守の森）
    const layerConfigs = [
      { trees: 28, color: '#0c1324', minH: 135, maxH: 225, parallax: 0.25 },
      { trees: 22, color: '#091020', minH: 170, maxH: 270, parallax: 0.5 },
      { trees: 16, color: '#060a16', minH: 210, maxH: 300, parallax: 0.85 }
    ];
    layerConfigs.forEach((cfg) => {
      const div = document.createElement('div');
      div.className = 'forest-layer';
      div.innerHTML = buildForestLayerSvg(cfg.trees, cfg.color, cfg.minH, cfg.maxH);
      els.forestContainer.appendChild(div);
      forestLayers.push({ el: div, parallax: cfg.parallax });
    });

    // 石畳の横目地ライン
    for (let i = 0; i < STEP_COUNT; i++) {
      const el = document.createElement('div');
      el.className = 'stone-step';
      els.steps.appendChild(el);
      stepNodes.push({ el, offset: i / STEP_COUNT });
    }

    // 6基の明神鳥居（1, 3, 5基目にしめ縄＋紙垂）
    for (let i = 0; i < TORII_COUNT; i++) {
      const node = document.createElement('div');
      node.className = 'torii-node';
      const hasShimenawa = i % 2 === 0;
      node.innerHTML = createToriiSvg(i, hasShimenawa);
      node.style.zIndex = String(100 - i);
      els.toriiField.appendChild(node);
      toriiNodes.push({ el: node, zBase: 0.14 + i * 0.13 });
    }

    // 左右ペア×5組の石灯籠
    let tlIdx = 0;
    for (let i = 0; i < 5; i++) {
      [-1, 1].forEach((side) => {
        const node = document.createElement('div');
        node.className = 'toro-node';
        node.innerHTML = createToroSvg(tlIdx++);
        els.toroField.appendChild(node);
        toroNodes.push({ el: node, side, zBase: 0.19 + i * 0.145 });
      });
    }

    // 2層粉雪（奥・手前）
    for (let i = 0; i < 34; i++) {
      snowFar.push({
        x: Math.random() * viewW,
        y: Math.random() * viewH,
        r: 0.9 + Math.random() * 1.4,
        vy: 0.25 + Math.random() * 0.45,
        vx: -0.18 + Math.random() * 0.36,
        sway: Math.random() * Math.PI * 2,
        alpha: 0.18 + Math.random() * 0.3
      });
    }
    for (let i = 0; i < 24; i++) {
      snowNear.push({
        x: Math.random() * viewW,
        y: Math.random() * viewH,
        r: 1.8 + Math.random() * 2.2,
        vy: 0.55 + Math.random() * 0.95,
        vx: -0.3 + Math.random() * 0.6,
        sway: Math.random() * Math.PI * 2,
        alpha: 0.38 + Math.random() * 0.42
      });
    }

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

  function handleShrineTap(e) {
    if (!active || e.target.closest('button')) return;
    const x = e.clientX;
    const y = e.clientY;

    if (smoothProgress >= 0.7) {
      els.haiden.classList.remove('is-ringing');
      void els.haiden.offsetWidth;
      els.haiden.classList.add('is-ringing');
    }

    const count = viewW < 600 ? 22 : 34;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.16;
      const spd = 1.6 + Math.random() * 3.0;
      sparks.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 2.0 + Math.random() * 2.8,
        life: 1,
        decay: 0.015 + Math.random() * 0.014,
        color: i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? '#ff9f43' : '#ff6b57'
      });
    }
  }

  function updateChapter(p) {
    let next = '大晦日';
    if (p >= 0.76) next = '拝殿';
    else if (p >= 0.46) next = '除夜の灯';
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

  function applySceneTransforms(p) {
    els.progressDot.style.top = `${(p * 100).toFixed(2)}%`;
    updateChapter(p);

    // 月と3層杉木立のパララックス
    els.moon.style.transform = `translate3d(0, ${(p * -38).toFixed(1)}px, 0)`;
    for (const fl of forestLayers) {
      const scale = 1 + p * 0.14 * fl.parallax;
      const yShift = p * 18 * fl.parallax;
      fl.el.style.transform = `translate3d(0, ${yShift.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    }

    // 石畳の横目地スクロール
    for (const st of stepNodes) {
      const t = (st.offset + p * 4.0) % 1;
      const ease = t * t;
      st.el.style.top = `${(ease * 100).toFixed(2)}%`;
      st.el.style.width = `${(4 + ease * 84).toFixed(2)}%`;
      st.el.style.opacity = String((0.14 + ease * 0.65).toFixed(2));
    }

    // 6基の明神鳥居
    for (const tNode of toriiNodes) {
      const depth = tNode.zBase - p;
      if (depth > 0.62 || depth < -0.14) {
        tNode.el.style.opacity = '0';
        continue;
      }
      const norm = 1 - Math.max(-0.14, depth) / 0.62;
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

    // 参道中盤の大焚火
    let bonfireOpacity = 0;
    let bonfireScale = 0.48;
    let bonfireX = 18;
    let bonfireY = 0;
    if (p >= 0.34 && p <= 0.87) {
      const local = (p - 0.34) / 0.53;
      if (local < 0.24) bonfireOpacity = local / 0.24;
      else if (local > 0.72) bonfireOpacity = (1 - local) / 0.28;
      else bonfireOpacity = 1;

      bonfireScale = 0.5 + local * 0.88;
      bonfireX = viewW < 640 ? 12 + local * 18 : 17 + local * 19;
      bonfireY = (1 - local) * -8 + Math.max(0, local - 0.62) * 26;
    }
    els.bonfireArea.style.opacity = Math.max(0, bonfireOpacity).toFixed(3);
    els.bonfireArea.style.transform = `translate3d(calc(-50% + ${bonfireX.toFixed(1)}vw), ${bonfireY.toFixed(1)}vh, 0) scale(${bonfireScale.toFixed(3)})`;
    els.bonfireGlow.style.opacity = (Math.max(0, bonfireOpacity) * 0.95).toFixed(3);

    // 拝殿（大注連縄＋左右かがり火2基）
    let haidenOpacity = 0;
    let haidenScale = 0.42;
    let haidenY = -10;
    if (p >= 0.56) {
      const hp = Math.min(1, (p - 0.56) / 0.4);
      const ease = 1 - Math.pow(1 - hp, 2.4);
      haidenOpacity = Math.min(1, hp * 1.45);
      haidenScale = 0.42 + ease * 0.58;
      haidenY = -12 + ease * 12;
    }
    els.haiden.style.opacity = haidenOpacity.toFixed(3);
    els.haiden.style.transform = `translate3d(-50%, ${haidenY.toFixed(1)}vh, 0) scale(${haidenScale.toFixed(3)})`;
    els.haidenGlow.style.opacity = (haidenOpacity * 0.9).toFixed(3);
  }

  function spawnEmber(originX, originY, spreadX = 64) {
    embers.push({
      x: originX + (Math.random() - 0.5) * spreadX,
      y: originY + (Math.random() - 0.5) * 18,
      vx: (Math.random() - 0.5) * 1.0,
      vy: -1.1 - Math.random() * 2.2,
      size: 1.8 + Math.random() * 3.0,
      life: 1,
      decay: 0.008 + Math.random() * 0.008,
      sway: Math.random() * Math.PI * 2,
      color: Math.random() > 0.38 ? '#ff9f43' : '#ffe082'
    });
  }

  function drawSnowLayer(list) {
    for (const f of list) {
      if (!prefersReducedMotion) {
        f.sway += 0.015;
        f.x += f.vx + Math.sin(f.sway) * 0.32;
        f.y += f.vy;
        if (f.y > viewH + 10) { f.y = -10; f.x = Math.random() * viewW; }
        if (f.x < -10) f.x = viewW + 10;
        if (f.x > viewW + 10) f.x = -10;
      }
      ctx.save();
      ctx.globalAlpha = f.alpha;
      ctx.fillStyle = '#eef2ff';
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function renderShrineFrame() {
    if (!active) return;

    smoothProgress += (targetScrollProgress - smoothProgress) * 0.12;
    applySceneTransforms(smoothProgress);

    ctx.clearRect(0, 0, viewW, viewH);

    // 奥の粉雪
    drawSnowLayer(snowFar);

    // 大焚火の火の粉＆淡い煙（要素の実位置から発生）
    if (!prefersReducedMotion && smoothProgress >= 0.34 && smoothProgress <= 0.87) {
      const bfRect = els.bonfireArea.getBoundingClientRect();
      if (bfRect.width > 0) {
        const originX = bfRect.left + bfRect.width * 0.5;
        const originY = bfRect.top + bfRect.height * 0.52;
        if (Math.random() < 0.72) spawnEmber(originX, originY, bfRect.width * 0.28);
        if (Math.random() < 0.12) {
          smokePuffs.push({
            x: originX + (Math.random() - 0.5) * 28,
            y: bfRect.top + bfRect.height * 0.2,
            r: 12 + Math.random() * 14,
            vx: (Math.random() - 0.5) * 0.35,
            vy: -0.6 - Math.random() * 0.45,
            life: 1,
            decay: 0.008
          });
        }
      }
    }

    // 拝殿前 左右かがり火2基の火の粉（要素の実位置から正確に発生）
    if (!prefersReducedMotion && smoothProgress >= 0.64) {
      [els.kagaribiLeft, els.kagaribiRight].forEach((kagEl) => {
        if (!kagEl) return;
        const r = kagEl.getBoundingClientRect();
        if (r.width > 0 && Math.random() < 0.32) {
          spawnEmber(r.left + r.width * 0.5, r.top + r.height * 0.38, r.width * 0.22);
        }
      });
    }

    // 煙粒描画
    for (let i = smokePuffs.length - 1; i >= 0; i--) {
      const sm = smokePuffs[i];
      sm.x += sm.vx;
      sm.y += sm.vy;
      sm.r += 0.22;
      sm.life -= sm.decay;
      if (sm.life <= 0) { smokePuffs.splice(i, 1); continue; }
      ctx.save();
      ctx.globalAlpha = sm.life * 0.1;
      ctx.fillStyle = '#8b95b4';
      ctx.beginPath();
      ctx.arc(sm.x, sm.y, sm.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 発光する火の粉描画（二重円ソフトグロー）
    for (let i = embers.length - 1; i >= 0; i--) {
      const em = embers[i];
      em.sway += 0.05;
      em.x += em.vx + Math.sin(em.sway) * 0.52;
      em.y += em.vy;
      em.life -= em.decay;
      if (em.life <= 0) { embers.splice(i, 1); continue; }

      ctx.save();
      ctx.globalAlpha = em.life * 0.3;
      ctx.fillStyle = '#ff7b29';
      ctx.beginPath();
      ctx.arc(em.x, em.y, em.size * 2.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = em.life * 0.94;
      ctx.fillStyle = em.color;
      ctx.beginPath();
      ctx.arc(em.x, em.y, em.size * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 手前の粉雪
    drawSnowLayer(snowNear);

    // 拝殿タップ光粒・花火
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.x += sp.vx;
      sp.y += sp.vy;
      sp.vx *= 0.97;
      sp.vy = sp.vy * 0.97 + 0.04;
      sp.life -= sp.decay;
      if (sp.life <= 0) { sparks.splice(i, 1); continue; }

      ctx.save();
      ctx.globalAlpha = sp.life * 0.32;
      ctx.fillStyle = sp.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size * 1.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = sp.life;
      ctx.fillStyle = '#fff3c4';
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size * 0.55, 0, Math.PI * 2);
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
    smokePuffs.length = 0;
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
