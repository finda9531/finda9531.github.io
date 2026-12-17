/**
 * avatar-live.js (軽量版)
 * 単一 WebP スプライトアトラス (assets/avatar/atlas.webp) のみを使用し、
 * 元イラストの線画パーツ（＋元の赤い留め具）だけを Live2D 風に駆動する Canvas 2D エンジン
 * - HTTPリクエスト: atlas.webp 1本のみ (manifest.json 廃止)
 * - 画面外(IntersectionObserver) & バックグラウンドタブ(visibilitychange)で描画完全停止
 */
(function () {
    'use strict';

    const ATLAS_URL = 'assets/avatar/atlas.webp';
    const DEG2RAD = Math.PI / 180;
    // アクティブ時はネイティブリフレッシュレート(120fps等)で駆動し、スリープ・省モーション時のみ間引き
    const SLEEP_FRAME_MS = 32;    // スリープ時は約30fps
    const REDUCED_FRAME_MS = 41;  // モーション軽減時は約24fps
    const SLOW_FRAME_THRESHOLD_MS = 100; // 10fps未満を低FPSとみなす
    const SLOW_FRAME_LIMIT = 30;         // 連続/累積30回で静止画モードへ自動切替
    // 元イラストの線画濃度（白地上でgray 80〜88程度）に馴染ませる色設定
    const LINE_COLOR = 'rgba(56, 56, 60, 0.84)';
    const LINE_SUB_COLOR = 'rgba(72, 72, 76, 0.58)';
    const LINE_DARK_FILL = 'rgba(52, 52, 56, 0.9)';
    const META = {
        baseSize: 1024,
        headPivot: { x: 505, y: 715 },
        eyes: {
            left: {
                center: { x: 421, y: 493 },
                maxOffset: { x: 10.5, y: 7.5 },
                clip: [[395, 468], [420, 463], [443, 472], [447, 495], [438, 518], [418, 524], [398, 516], [394, 492]]
            },
            right: {
                center: { x: 588, y: 494 },
                maxOffset: { x: 10.5, y: 7.5 },
                clip: [[562, 484], [574, 468], [594, 465], [612, 476], [616, 498], [608, 518], [586, 524], [566, 512]]
            }
        },
        parts: {
            head_base: { sx: 4, sy: 4, sw: 260, sh: 284, x: 155, y: 110, w: 694, h: 756, px: 505, py: 520 },
            body: { sx: 4, sy: 292, sw: 224, sh: 100, x: 247, y: 715, w: 597, h: 268, px: 512, py: 840 },
            ear_left: { sx: 232, sy: 292, sw: 63, sh: 69, x: 179, y: 103, w: 167, h: 183, px: 262, py: 202 },
            ear_right: { sx: 299, sy: 292, sw: 58, sh: 68, x: 617, y: 88, w: 155, h: 180, px: 695, py: 186 },
            hood_face: { sx: 4, sy: 396, sw: 87, sh: 34, x: 370, y: 130, w: 232, h: 91, px: 486, py: 175 },
            eyelid_upper_l: { sx: 95, sy: 396, sw: 26, sh: 27, x: 380, y: 454, w: 70, h: 73, px: 416, py: 486 },
            eyelid_upper_r: { sx: 125, sy: 396, sw: 27, sh: 27, x: 558, y: 457, w: 71, h: 73, px: 595, py: 488 },
            pupil_l: { sx: 156, sy: 396, sw: 22, sh: 24, x: 392, y: 463, w: 58, h: 64, px: 421, py: 493 },
            pupil_r: { sx: 182, sy: 396, sw: 22, sh: 24, x: 560, y: 464, w: 59, h: 65, px: 588, py: 494 },
            brow_l: { sx: 208, sy: 396, sw: 30, sh: 14, x: 366, y: 423, w: 80, h: 36, px: 404, py: 434 },
            cheek_r: { sx: 242, sy: 396, sw: 10, sh: 9, x: 575, y: 559, w: 26, h: 23, px: 587, py: 570 },
            mouth_normal: { sx: 256, sy: 396, sw: 35, sh: 9, x: 460, y: 620, w: 94, h: 25, px: 505, py: 634 },
            brow_r: { sx: 295, sy: 396, sw: 28, sh: 8, x: 562, y: 427, w: 76, h: 22, px: 600, py: 435 },
            eyelid_lower_l: { sx: 327, sy: 396, sw: 20, sh: 8, x: 398, y: 525, w: 51, h: 21, px: 423, py: 536 },
            eyelid_lower_r: { sx: 351, sy: 396, sw: 19, sh: 8, x: 560, y: 528, w: 50, h: 20, px: 584, py: 539 },
            cheek_l: { sx: 4, sy: 434, sw: 10, sh: 8, x: 408, y: 558, w: 26, h: 21, px: 419, py: 570 },
            nose: { sx: 18, sy: 434, sw: 3, sh: 6, x: 493, y: 537, w: 8, h: 17, px: 496, py: 545 },
            bolo_clasp: { sx: 232, sy: 364, sw: 22, sh: 22, x: 495, y: 798, w: 59, h: 59, px: 524, py: 828 }
        }
    };

    class Spring {
        constructor(v = 0, k = 140, d = 16) {
            this.value = v;
            this.target = v;
            this.velocity = 0;
            this.k = k;
            this.d = d;
        }
        step(dt) {
            this.velocity += ((this.target - this.value) * this.k - this.velocity * this.d) * dt;
            this.value += this.velocity * dt;
            return this.value;
        }
        impulse(v) {
            this.velocity += v;
        }
    }

    class LiveAvatarController {
        constructor(canvas, stageEl) {
            this.canvas = canvas;
            this.ctx = canvas.getContext('2d', { alpha: false });
            this.stageEl = stageEl;
            this.atlas = null;
            this.ready = false;

            this.reducedMotion = window.matchMedia &&
                window.matchMedia('(prefers-reduced-motion: reduce)').matches;

            this.autoSleepTimeoutMs = 15000;
            this.lastInteractionAt = performance.now();
            this.isSleeping = false;
            this.sleepDuration = 0;
            this.sleepEarDroop = new Spring(0, 35, 11);
            this.eyeOpenness = new Spring(1, 180, 22);

            this.pointerTargetX = 0;
            this.pointerTargetY = 0;
            this.gazeX = new Spring(0, 180, 20);
            this.gazeY = new Spring(0, 180, 20);
            this.headAngle = new Spring(0, 110, 14);
            this.headX = new Spring(0, 120, 16);
            this.headY = new Spring(0, 120, 16);
            this.earL = new Spring(0, 130, 11);
            this.earR = new Spring(0, 130, 11);
            this.bounceScale = new Spring(1, 220, 14);

            // ループタイ（振り子揺れ・上下跳ね・レッドストーン通電粒子）
            this.tieSwing = new Spring(0, 75, 7);
            this.tieY = new Spring(0, 140, 12);
            this.redstoneGlow = new Spring(0, 90, 14);
            this.redstoneParticles = [];
            this._nextParticleIn = 0;

            this.time = 0;
            this.blinkState = 0;
            this._blinkPhase = 0;
            this.nextBlinkIn = 2.6;
            this.doubleBlinkQueued = false;
            this.nextEarTwitchIn = 4.2;

            this.petScore = 0;
            this.lastLocalPointer = null;

            // クリック連打による怒り・12回発砲状態管理
            this.clickStreak = 0;
            this.lastClickAt = 0;
            this.angerTimer = 0;
            this.angerIntensity = 0;
            this.angerLevel = new Spring(0, 150, 18);

            this.gunshotActive = false;
            this.gunshotElapsed = 0;
            this.gunshotFired = false;
            this.gunshotDuration = 4.6;

            this.isInView = true;
            this.isPageVisible = !document.hidden;
            this._lastTime = performance.now();
            this._rafId = null;

            // Forced Reflow防止用の矩形キャッシュとリサイズスロットルフラグ
            this._rect = null;
            this._rectDirty = true;
            this._resizeRafId = null;

            // 実行時の極端なFPS低下を検知して自動フォールバックするための状態
            this._slowFrameCount = 0;
            this._disabledByPerformance = false;
            this._justResumed = true;
        }

        getCanvasRect() {
            if (this._rectDirty || !this._rect) {
                this._rect = this.canvas.getBoundingClientRect();
                this._rectDirty = false;
            }
            return this._rect;
        }

        init() {
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => {
                this.atlas = img;
                this.ready = true;
                this.resizeCanvas();
                this.render();
                this.bindEvents();
                if (!this._disabledByPerformance) {
                    this.stageEl.classList.add('is-live-ready');
                }
                this.syncLoopState();
            };
            img.onerror = (err) => {
                console.warn('LiveAvatar fallback to static image:', err);
            };
            img.src = ATLAS_URL;
        }

        resizeCanvas() {
            this._rectDirty = true;
            const rect = this.getCanvasRect();
            const size = Math.max(rect.width || 136, 136);
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const nextSize = Math.round(size * dpr);

            if (this.canvas.width === nextSize && this.canvas.height === nextSize) {
                return;
            }

            this.canvas.width = nextSize;
            this.canvas.height = nextSize;
            this.ctx.imageSmoothingEnabled = true;
            this.ctx.imageSmoothingQuality = 'medium';

            // リサイズによるCanvasクリア直後の白フラッシュを防止
            if (this.ready) {
                this.render();
            }
        }

        syncLoopState() {
            const shouldRun = this.ready && this.isInView && this.isPageVisible && !this._disabledByPerformance;
            if (shouldRun && !this._rafId) {
                this._lastTime = performance.now();
                this._justResumed = true;
                this._rafId = requestAnimationFrame((t) => this._loop(t));
            } else if (!shouldRun && this._rafId) {
                cancelAnimationFrame(this._rafId);
                this._rafId = null;
            }
        }

        // 極端な低FPSが続く場合は静止画＋超軽量モードへ安全に退避
        fallbackToStatic() {
            if (this._disabledByPerformance) return;
            this._disabledByPerformance = true;
            if (this._rafId) {
                cancelAnimationFrame(this._rafId);
                this._rafId = null;
            }
            this.stageEl.classList.remove('is-live-ready');
            document.documentElement.classList.add('low-power-mode');
        }

        wakeUp() {
            this.lastInteractionAt = performance.now();
            this.sleepDuration = 0;
            if (this.isSleeping) {
                this.isSleeping = false;
                this.bounceScale.impulse(-0.9);
                this.earL.impulse(55);
                this.earR.impulse(-55);
                this.tieSwing.impulse((Math.random() < 0.5 ? -1 : 1) * 45);
                this.tieY.impulse(35);
            }
        }

        // マイクラのレッドストーンダスト風の赤い四角粒子を発生
        spawnRedstoneParticles(count) {
            if (this.reducedMotion) return;
            for (let i = 0; i < count; i++) {
                if (this.redstoneParticles.length >= 10) {
                    this.redstoneParticles.shift();
                }
                const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * 2.1;
                const speed = 28 + Math.random() * 48;
                this.redstoneParticles.push({
                    x: (Math.random() - 0.5) * 28,
                    y: (Math.random() - 0.5) * 18,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed - 18,
                    size: 6 + Math.random() * 4,
                    life: 0,
                    maxLife: 0.55 + Math.random() * 0.45
                });
            }
        }

        triggerGunshot(now) {
            this.gunshotActive = true;
            this.gunshotElapsed = 0;
            this.gunshotFired = false;
            this.angerTimer = Math.max(this.angerTimer, this.gunshotDuration);
            this.angerIntensity = 1.5;
            this.lastInteractionAt = now;
            this.bounceScale.impulse(-1.4);
            this.earL.impulse(-100);
            this.earR.impulse(100);
            this.tieSwing.impulse((Math.random() < 0.5 ? -1 : 1) * 85);
            this.tieY.impulse(45);
            this.redstoneGlow.value = 1.0;
            this.spawnRedstoneParticles(6);
        }

        bindEvents() {
            window.addEventListener('resize', () => {
                this._rectDirty = true;
                if (this._resizeRafId) return;
                this._resizeRafId = requestAnimationFrame(() => {
                    this._resizeRafId = null;
                    this.resizeCanvas();
                });
            }, { passive: true });

            // スクロールコンテナ内の移動でキャッシュ矩形を無効化
            const scrollContainer = document.querySelector('.snap-container');
            if (scrollContainer) {
                scrollContainer.addEventListener('scroll', () => {
                    this._rectDirty = true;
                }, { passive: true });
            }

            document.addEventListener('visibilitychange', () => {
                this.isPageVisible = !document.hidden;
                this.syncLoopState();
            });

            if ('IntersectionObserver' in window) {
                const io = new IntersectionObserver((entries) => {
                    this.isInView = entries[0] ? entries[0].isIntersecting : true;
                    this._rectDirty = true;
                    this.syncLoopState();
                }, {
                    root: scrollContainer || null,
                    threshold: 0.01
                });
                io.observe(this.stageEl);
            }

            window.addEventListener('pointermove', (e) => {
                if (!this.isInView || !this.isPageVisible) return;

                const rect = this.getCanvasRect();
                const dx = e.clientX - (rect.left + rect.width * 0.5);
                const dy = e.clientY - (rect.top + rect.height * 0.5);
                this.pointerTargetX = Math.max(-1, Math.min(1, dx / Math.max(window.innerWidth * 0.35, 220)));
                this.pointerTargetY = Math.max(-1, Math.min(1, dy / Math.max(window.innerHeight * 0.35, 200)));
                this.wakeUp();

                const lx = (e.clientX - rect.left) / Math.max(rect.width, 1);
                const ly = (e.clientY - rect.top) / Math.max(rect.height, 1);
                if (lx >= 0.08 && lx <= 0.92 && ly >= 0.04 && ly <= 0.45) {
                    if (this.lastLocalPointer) {
                        const moveDist = Math.hypot(lx - this.lastLocalPointer.x, ly - this.lastLocalPointer.y);
                        if (moveDist > 0.015 && moveDist < 0.35) {
                            this.petScore = Math.min(1.4, this.petScore + moveDist * 2.5);
                            const dir = Math.sign(lx - this.lastLocalPointer.x);
                            this.headAngle.impulse(dir * 10);
                            this.earL.impulse(dir * 20);
                            this.earR.impulse(dir * 20);
                        }
                    }
                    this.lastLocalPointer = { x: lx, y: ly };
                } else {
                    this.lastLocalPointer = null;
                }
            }, { passive: true });

            window.addEventListener('pointerleave', () => {
                this.pointerTargetX = 0;
                this.pointerTargetY = 0;
                this.lastLocalPointer = null;
            });

            this.stageEl.addEventListener('click', () => {
                if (this.gunshotActive) return;

                this.wakeUp();
                const now = performance.now();
                this.clickStreak = (now - this.lastClickAt <= 2000) ? (this.clickStreak + 1) : 1;
                this.lastClickAt = now;

                // 12回目の連続クリックで銃を取り出して発砲＆画面割れ
                if (this.clickStreak >= 12) {
                    this.triggerGunshot(now);
                } else if (this.clickStreak >= 5 || this.angerTimer > 0) {
                    // 5〜11回目または怒り中の追加クリックでぷんすか状態へ
                    this.angerTimer = Math.min(5.5, Math.max(this.angerTimer + 1.2, 4.0));
                    this.angerIntensity = Math.min(1.5, 1.0 + Math.max(0, this.clickStreak - 5) * 0.12);
                    this.bounceScale.impulse(-2.2);
                    this.headAngle.impulse((Math.random() < 0.5 ? -1 : 1) * 95);
                    this.earL.impulse(-130);
                    this.earR.impulse(130);
                    this.tieSwing.impulse((Math.random() < 0.5 ? -1 : 1) * 65);
                    this.tieY.impulse(40);
                    this.redstoneGlow.value = Math.max(this.redstoneGlow.value, 0.9);
                    this.spawnRedstoneParticles(4);
                } else {
                    this.bounceScale.impulse(-1.6);
                    this.earL.impulse(-85);
                    this.earR.impulse(85);
                    this.tieSwing.impulse((Math.random() < 0.5 ? -1 : 1) * 42);
                    this.tieY.impulse(30);
                    this.redstoneGlow.value = Math.max(this.redstoneGlow.value, 0.85);
                    this.spawnRedstoneParticles(3);
                }

                this.headY.impulse(85);
                if (this._blinkPhase === 0) this._blinkPhase = 0.001;
            });
        }

        _loop(now) {
            if (!this.isInView || !this.isPageVisible || this._disabledByPerformance) {
                this._rafId = null;
                return;
            }

            const elapsedMs = now - this._lastTime;

            if (this._justResumed) {
                this._justResumed = false;
            } else if (!this.isSleeping && !this.reducedMotion) {
                if (elapsedMs > SLOW_FRAME_THRESHOLD_MS) {
                    this._slowFrameCount++;
                    if (this._slowFrameCount >= SLOW_FRAME_LIMIT) {
                        this.fallbackToStatic();
                        return;
                    }
                } else {
                    this._slowFrameCount = Math.max(0, this._slowFrameCount - 1);
                }
            }

            const minFrameMs = this.reducedMotion
                ? REDUCED_FRAME_MS
                : (this.isSleeping ? SLEEP_FRAME_MS : 0);
            if (minFrameMs > 0 && elapsedMs < minFrameMs) {
                this._rafId = requestAnimationFrame((t) => this._loop(t));
                return;
            }

            const dt = Math.min(Math.max(elapsedMs / 1000, 0.001), 0.05);
            this._lastTime = now;

            this.update(dt, now);
            this.render();
            this._rafId = requestAnimationFrame((t) => this._loop(t));
        }

        update(dt, now) {
            this.time += dt;
            const ms = this.reducedMotion ? 0.25 : 1.0;

            if (!this.isSleeping && now - this.lastInteractionAt > this.autoSleepTimeoutMs) {
                this.isSleeping = true;
            }

            this.petScore = Math.max(0, this.petScore - dt * 0.9);
            const isPetting = this.petScore > 0.35;

            // 2秒間クリックが途切れたら連続クリック数をリセット
            if (!this.gunshotActive && this.clickStreak > 0 && now - this.lastClickAt > 2000) {
                this.clickStreak = 0;
            }

            // 12回クリック発砲シーケンス進行
            if (this.gunshotActive) {
                this.lastInteractionAt = now;
                this.gunshotElapsed += dt;
                if (!this.gunshotFired && this.gunshotElapsed >= 0.18) {
                    this.gunshotFired = true;
                    this.bounceScale.impulse(-3.0);
                    this.headY.impulse(-120);
                    this.headAngle.impulse(-110);
                    this.earL.impulse(-160);
                    this.earR.impulse(160);
                    this.tieSwing.impulse(-110);
                    this.tieY.impulse(60);
                    this.redstoneGlow.value = 1.0;
                    this.spawnRedstoneParticles(6);
                    spawnScreenCrack(this.reducedMotion, this.stageEl);
                }
                if (this.gunshotElapsed >= this.gunshotDuration) {
                    this.gunshotActive = false;
                    this.gunshotElapsed = 0;
                    this.gunshotFired = false;
                    this.clickStreak = 0;
                    this.angerTimer = 0;
                    this.angerIntensity = 0;
                }
            } else if (this.angerTimer > 0) {
                const decay = isPetting ? 2.8 : 1.0;
                this.angerTimer = Math.max(0, this.angerTimer - dt * decay);
                this.lastInteractionAt = now;
                if (this.angerTimer === 0) {
                    this.angerIntensity = 0;
                }
            }

            let targetAnger = 0.0;
            if (this.gunshotActive || this.angerTimer > 0) {
                targetAnger = 1.0;
            } else if (this.clickStreak >= 4) {
                targetAnger = 0.5;
            } else if (this.clickStreak === 3) {
                targetAnger = 0.25;
            }
            this.angerLevel.target = targetAnger;
            this.angerLevel.step(dt);
            const anger = Math.max(0, Math.min(1.2, this.angerLevel.value));

            let gx = this.pointerTargetX;
            let gy = this.pointerTargetY;
            let ang = gx * 4.0 * ms;
            let hx = gx * 7.0 * ms;
            let hy = gy * 4.2 * ms;

            if (this.angerTimer > 0) {
                hx += Math.sin(this.time * 52) * 3.8 * anger * this.angerIntensity * ms;
                ang += Math.sin(this.time * 44) * 1.6 * anger * this.angerIntensity * ms;
            }

            if (this.isSleeping) {
                this.sleepDuration += dt;
                gx *= 0.15;
                gy = 0.35;
                ang = (Math.sin(this.time * 1.25) * 2.4 + 2.8) * ms;
                hy += (4.5 + Math.max(0, Math.sin(this.time * 0.6)) * 4.0) * ms;
            } else {
                this.sleepDuration = 0;
            }

            // うたたね継続（約15秒）に応じて徐々に耳が垂れる
            const sleepT = Math.min(1, this.sleepDuration / 15);
            const sleepDepth = this.isSleeping ? (sleepT * sleepT * (3 - 2 * sleepT)) : 0;
            this.sleepEarDroop.target = sleepDepth;
            this.sleepEarDroop.step(dt);
            const droop = Math.max(0, Math.min(1.1, this.sleepEarDroop.value));

            this.gazeX.target = gx;
            this.gazeY.target = gy;
            this.headAngle.target = ang;
            this.headX.target = hx;
            this.headY.target = hy + Math.sin(this.time * 2.0) * 2.0 * ms;

            this.nextEarTwitchIn -= dt;
            if (this.nextEarTwitchIn <= 0) {
                this.nextEarTwitchIn = 3.5 + Math.random() * 5.0;
                if (!this.isSleeping && !this.reducedMotion) {
                    (Math.random() < 0.5 ? this.earL : this.earR).impulse(Math.random() < 0.5 ? -120 : 120);
                }
            }
            const earFollow = -this.headAngle.velocity * 0.15;
            const earSleepSway = Math.sin(this.time * 1.1) * 2.5 * droop * ms;
            // 怒り時はイカ耳、うたたね継続時は徐々に外・下へ垂れる
            this.earL.target = earFollow - anger * 20 - droop * 34 + earSleepSway;
            this.earR.target = earFollow + anger * 20 + droop * 34 - earSleepSway;

            this.nextBlinkIn -= dt;
            if (this.nextBlinkIn <= 0) {
                if (this.doubleBlinkQueued) {
                    this.doubleBlinkQueued = false;
                    this.nextBlinkIn = 0.18;
                } else {
                    this.nextBlinkIn = 2.8 + Math.random() * 3.4;
                    if (Math.random() < 0.2) this.doubleBlinkQueued = true;
                }
                if (!this.isSleeping && !isPetting) this._blinkPhase = 0.001;
            }
            if (this._blinkPhase > 0) {
                this._blinkPhase += dt * 7.5;
                if (this._blinkPhase >= Math.PI) {
                    this._blinkPhase = 0;
                    this.blinkState = 0;
                } else {
                    this.blinkState = Math.sin(this._blinkPhase);
                }
            } else {
                this.blinkState = 0;
            }

            this.eyeOpenness.target = (this.isSleeping || isPetting)
                ? 0.0
                : Math.max(0, (1.0 - anger * 0.22) - this.blinkState);

            this.gazeX.step(dt);
            this.gazeY.step(dt);
            this.headAngle.step(dt);
            this.headX.step(dt);
            this.headY.step(dt);
            this.earL.step(dt);
            this.earR.step(dt);
            this.bounceScale.step(dt);
            this.eyeOpenness.step(dt);

            // ループタイの振り子揺れとレッドストーン通電状態の更新
            this.tieSwing.target = this.headAngle.value * 1.4 - this.headAngle.velocity * 0.22 - this.headX.velocity * 0.06;
            this.tieY.target = this.headY.value * 0.22;
            this.tieSwing.step(dt);
            this.tieY.step(dt);

            this.redstoneGlow.target = (this.gunshotActive || this.angerTimer > 0) ? 0.75 : 0;
            this.redstoneGlow.step(dt);

            if ((this.gunshotActive || this.angerTimer > 0) && !this.reducedMotion) {
                this._nextParticleIn -= dt;
                if (this._nextParticleIn <= 0) {
                    this._nextParticleIn = 0.24 + Math.random() * 0.22;
                    this.spawnRedstoneParticles(1);
                }
            }
            for (let i = this.redstoneParticles.length - 1; i >= 0; i--) {
                const pt = this.redstoneParticles[i];
                pt.life += dt;
                if (pt.life >= pt.maxLife) {
                    this.redstoneParticles.splice(i, 1);
                } else {
                    pt.x += pt.vx * dt;
                    pt.y += pt.vy * dt;
                    pt.vy -= 22 * dt;
                }
            }
        }

        drawPart(key, dx = 0, dy = 0, angleDeg = 0, scaleY = 1) {
            const p = META.parts[key];
            if (!p) return;
            const ctx = this.ctx;
            ctx.save();
            ctx.translate(p.px + dx, p.py + dy);
            if (angleDeg !== 0) ctx.rotate(angleDeg * DEG2RAD);
            if (scaleY !== 1) ctx.scale(1, scaleY);
            ctx.drawImage(this.atlas, p.sx, p.sy, p.sw, p.sh, p.x - p.px, p.y - p.py, p.w, p.h);
            ctx.restore();
        }

        drawEyeUnit(side, openness, px, py) {
            const ctx = this.ctx;
            const suffix = side === 'left' ? '_l' : '_r';
            const eye = META.eyes[side];
            const open = Math.max(0, Math.min(1, openness));
            const closed = 1.0 - open;
            const lidDrop = closed * 32;

            if (open > 0.14) {
                const gx = this.gazeX.value * eye.maxOffset.x;
                const gy = this.gazeY.value * eye.maxOffset.y;

                ctx.save();
                ctx.beginPath();
                for (let i = 0; i < eye.clip.length; i++) {
                    const pt = eye.clip[i];
                    if (i === 0) ctx.moveTo(pt[0] + px, pt[1] + py);
                    else ctx.lineTo(pt[0] + px, pt[1] + py);
                }
                ctx.closePath();
                ctx.clip();

                this.drawPart('pupil' + suffix, px + gx, py + gy + closed * 4);
                if (open < 0.96) {
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(eye.center.x - 45 + px, eye.center.y - 45 + py, 90, Math.max(0, 18 + lidDrop * 1.15));
                }
                ctx.restore();
            }

            this.drawPart('eyelid_lower' + suffix, px, py - closed * 2);
            this.drawPart('eyelid_upper' + suffix, px, py + lidDrop, 0, 0.22 + 0.78 * open);
        }

        // 右こめかみ付近に手描き風の怒りマークを描画
        drawAngerMark(anger) {
            if (anger <= 0.25) return;
            const ctx = this.ctx;
            const alpha = Math.min(1, (anger - 0.25) / 0.55);
            const pulse = 1 + Math.sin(this.time * 14) * 0.1 * (this.reducedMotion ? 0.2 : 1);

            ctx.save();
            ctx.translate(715, 315);
            ctx.scale(pulse, pulse);
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = '#c8232c';
            ctx.lineWidth = 7.5;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            const signs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
            for (let i = 0; i < signs.length; i++) {
                const sx = signs[i][0];
                const sy = signs[i][1];
                ctx.beginPath();
                ctx.moveTo(sx * 24, sy * 6);
                ctx.quadraticCurveTo(sx * 8, sy * 8, sx * 6, sy * 24);
                ctx.stroke();
            }
            ctx.restore();
        }

        // 首元のレッドストーンダスト・ループタイ（V字首紐・画面内に収まるリボン輪っか・通電粒子）を描画
        drawBoloTie(bodyBreathY) {
            const clasp = META.parts.bolo_clasp;
            const cx = clasp.px + this.tieSwing.value * 0.45;
            const cy = clasp.py + bodyBreathY + this.tieY.value;
            const ctx = this.ctx;

            // 1. 首に掛かるV字のループタイ紐（頭・垂れ髪の後ろから伸びて留め具へ集まる）
            const neckLX = 468 + this.headX.value * 0.35;
            const neckRX = 576 + this.headX.value * 0.35;
            const neckY = 724 + this.headY.value * 0.35;

            ctx.save();
            ctx.strokeStyle = LINE_COLOR;
            ctx.lineWidth = 4.4;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(neckLX, neckY);
            ctx.quadraticCurveTo(neckLX + 10, cy - 42, cx - 7, cy - 4);
            ctx.moveTo(neckRX, neckY);
            ctx.quadraticCurveTo(neckRX - 10, cy - 42, cx + 7, cy - 4);
            ctx.stroke();

            // 2. 留め具から下へ広がる左右のリボン輪っか（画面内に綺麗に収まるサイズ・計4本線）
            const swL = this.tieSwing.value * 1.1;
            const swR = this.tieSwing.value * 1.0;

            // 左リボン輪っか
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = LINE_COLOR;
            ctx.lineWidth = 4.5;
            ctx.beginPath();
            ctx.moveTo(cx - 8, cy + 6);
            ctx.bezierCurveTo(
                cx - 64 + swL * 0.4, cy + 28,
                cx - 98 + swL * 0.8, cy + 72,
                cx - 76 + swL, cy + 106
            );
            ctx.quadraticCurveTo(cx - 50 + swL * 0.95, cy + 122, cx - 26 + swL * 0.75, cy + 102);
            ctx.bezierCurveTo(
                cx - 16 + swL * 0.4, cy + 74,
                cx - 12 + swL * 0.2, cy + 40,
                cx - 4, cy + 14
            );
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // 左リボン根元の折り目シワ線
            ctx.strokeStyle = LINE_SUB_COLOR;
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(cx - 12, cy + 18);
            ctx.quadraticCurveTo(cx - 34 + swL * 0.25, cy + 40, cx - 44 + swL * 0.4, cy + 62);
            ctx.stroke();

            // 右リボン輪っか
            ctx.strokeStyle = LINE_COLOR;
            ctx.lineWidth = 4.5;
            ctx.beginPath();
            ctx.moveTo(cx + 8, cy + 6);
            ctx.bezierCurveTo(
                cx + 64 + swR * 0.4, cy + 28,
                cx + 98 + swR * 0.8, cy + 72,
                cx + 76 + swR, cy + 106
            );
            ctx.quadraticCurveTo(cx + 50 + swR * 0.95, cy + 122, cx + 26 + swR * 0.75, cy + 102);
            ctx.bezierCurveTo(
                cx + 16 + swR * 0.4, cy + 74,
                cx + 12 + swR * 0.2, cy + 40,
                cx + 4, cy + 14
            );
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // 右リボン根元の折り目シワ線
            ctx.strokeStyle = LINE_SUB_COLOR;
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(cx + 12, cy + 18);
            ctx.quadraticCurveTo(cx + 34 + swR * 0.25, cy + 40, cx + 44 + swR * 0.4, cy + 62);
            ctx.stroke();

            // 3. 通電グロー（クリック・怒り・発砲時）
            const glow = Math.max(0, Math.min(1, this.redstoneGlow.value));
            if (glow > 0.05) {
                const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 48);
                grad.addColorStop(0, `rgba(255, 35, 25, ${(0.38 * glow).toFixed(3)})`);
                grad.addColorStop(1, 'rgba(255, 35, 25, 0)');
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.arc(cx, cy, 48, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();

            // 4. 元の手描きレッドストーンダスト留め具
            this.drawPart('bolo_clasp', cx - clasp.px, cy - clasp.py, this.tieSwing.value * 0.45);

            // 5. マイクラ風の小さな赤い四角パーティクル
            if (this.redstoneParticles.length > 0) {
                ctx.save();
                for (let i = 0; i < this.redstoneParticles.length; i++) {
                    const pt = this.redstoneParticles[i];
                    const alpha = Math.max(0, 1 - pt.life / pt.maxLife);
                    ctx.fillStyle = (i % 2 === 0)
                        ? `rgba(255, 42, 42, ${alpha.toFixed(3)})`
                        : `rgba(255, 108, 92, ${alpha.toFixed(3)})`;
                    const half = pt.size * 0.5;
                    ctx.fillRect(cx + pt.x - half, cy + pt.y - half, pt.size, pt.size);
                }
                ctx.restore();
            }
        }

        // 12回連打時に構える手描き風モノクロ拳銃・マズルフラッシュ・硝煙を描画
        drawGun() {
            const t = this.gunshotElapsed;
            const raise = Math.min(1, t / 0.16);
            const lower = Math.max(0, Math.min(1, (this.gunshotDuration - t) / 0.6));
            const vis = Math.min(raise, lower);
            if (vis <= 0) return;

            const recoil = t >= 0.18 ? Math.exp(-(t - 0.18) * 14) : 0;
            const ctx = this.ctx;

            const slideUpOffset = (1 - vis) * 260;
            const gunX = 640 + recoil * 18;
            const gunY = 740 + slideUpOffset - recoil * 28;
            const gunAngle = (-8 - recoil * 24) * DEG2RAD;

            ctx.save();
            ctx.translate(gunX, gunY);
            ctx.rotate(gunAngle);

            // 硝煙（発砲後0.24s〜3.6s）
            if (t >= 0.24 && t <= 3.6) {
                const smokeProgress = (t - 0.24) / 3.36;
                const smokeAlpha = Math.max(0, (1 - smokeProgress) * 0.55);
                ctx.save();
                ctx.strokeStyle = `rgba(110, 115, 125, ${smokeAlpha.toFixed(3)})`;
                ctx.lineCap = 'round';
                for (let s = 0; s < 2; s++) {
                    const drift = smokeProgress * (140 + s * 45);
                    const sway = Math.sin(this.time * 4.5 + s * 2.1) * 18;
                    ctx.lineWidth = 10 + smokeProgress * 16;
                    ctx.beginPath();
                    ctx.moveTo(-78, -58);
                    ctx.bezierCurveTo(
                        -84 + sway * 0.5, -58 - drift * 0.35,
                        -70 - sway, -58 - drift * 0.7,
                        -80 + sway * 0.8, -58 - drift
                    );
                    ctx.stroke();
                }
                ctx.restore();
            }

            // 拳銃と握る手（元イラストと同じ線画濃度で白抜き＋線画のみで描く）
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.strokeStyle = LINE_COLOR;

            // 1. 奥側レイヤー：右下へ伸びる袖口と手首
            ctx.lineWidth = 6.5;
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.moveTo(80, 32);
            ctx.quadraticCurveTo(148, 86, 210, 165);
            ctx.lineTo(138, 225);
            ctx.quadraticCurveTo(86, 152, 54, 104);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // 袖の折り返し・シワ線
            ctx.strokeStyle = LINE_SUB_COLOR;
            ctx.lineWidth = 3.8;
            ctx.beginPath();
            ctx.moveTo(76, 56);
            ctx.quadraticCurveTo(106, 86, 78, 118);
            ctx.moveTo(118, 96);
            ctx.quadraticCurveTo(142, 128, 122, 160);
            ctx.stroke();

            // 2. 拳銃本体（白抜き＋線画）
            ctx.strokeStyle = LINE_COLOR;
            ctx.lineWidth = 6.5;

            // グリップ
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.moveTo(-8, -14);
            ctx.lineTo(54, -14);
            ctx.lineTo(84, 120);
            ctx.lineTo(18, 128);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // トリガーガードと引き金
            ctx.beginPath();
            ctx.moveTo(-42, -14);
            ctx.quadraticCurveTo(-48, 36, 4, 34);
            ctx.stroke();
            ctx.strokeStyle = LINE_SUB_COLOR;
            ctx.lineWidth = 3.8;
            ctx.beginPath();
            ctx.moveTo(-14, -10);
            ctx.quadraticCurveTo(-20, 14, -8, 22);
            ctx.stroke();

            // スライド（こちら側・左斜め上へ突き出すパース）
            ctx.strokeStyle = LINE_COLOR;
            ctx.lineWidth = 6.5;
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.moveTo(-98, -78);
            ctx.lineTo(66, -72);
            ctx.lineTo(74, -12);
            ctx.lineTo(-94, -16);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // 銃口側の前面（パース強調・白抜き線画）
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.ellipse(-96, -47, 16, 31, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // 銃口穴
            ctx.fillStyle = LINE_DARK_FILL;
            ctx.beginPath();
            ctx.ellipse(-97, -50, 9, 15, 0, 0, Math.PI * 2);
            ctx.fill();

            // フロントサイトとスライド装飾線
            ctx.strokeStyle = LINE_SUB_COLOR;
            ctx.lineWidth = 3.8;
            ctx.beginPath();
            ctx.moveTo(-82, -78);
            ctx.lineTo(-82, -92);
            ctx.moveTo(4, -56);
            ctx.lineTo(52, -55);
            ctx.stroke();

            // 3. 手前側レイヤー：グリップを握る右手（線画のみ）
            ctx.strokeStyle = LINE_COLOR;
            ctx.lineWidth = 5.2;
            ctx.fillStyle = '#ffffff';

            // 手の甲・手の側面（右側〜手首へつながる）
            ctx.beginPath();
            ctx.moveTo(46, -12);
            ctx.quadraticCurveTo(98, 2, 102, 54);
            ctx.quadraticCurveTo(98, 104, 56, 106);
            ctx.lineTo(36, 98);
            ctx.lineTo(40, 12);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // グリップに巻き付く中指・薬指・小指
            const fingers = [
                { x0: 4, y0: 24, x1: 62, y1: 48 },
                { x0: 8, y0: 48, x1: 64, y1: 71 },
                { x0: 14, y0: 71, x1: 62, y1: 93 }
            ];
            for (let i = 0; i < fingers.length; i++) {
                const fg = fingers[i];
                const midY = (fg.y0 + fg.y1) * 0.5;
                ctx.beginPath();
                ctx.moveTo(fg.x0 + 10, fg.y0);
                ctx.lineTo(fg.x1 - 8, fg.y0 + 2);
                ctx.quadraticCurveTo(fg.x1 + 8, midY, fg.x1 - 8, fg.y1);
                ctx.lineTo(fg.x0 + 10, fg.y1 - 2);
                ctx.quadraticCurveTo(fg.x0 - 8, midY, fg.x0 + 10, fg.y0);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }

            // 引き金にかける人差し指
            ctx.beginPath();
            ctx.moveTo(48, -6);
            ctx.quadraticCurveTo(12, -10, -18, 4);
            ctx.quadraticCurveTo(-28, 12, -16, 20);
            ctx.quadraticCurveTo(14, 18, 48, 18);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // スライド下に添えた親指
            ctx.beginPath();
            ctx.moveTo(64, -6);
            ctx.quadraticCurveTo(46, -24, 18, -22);
            ctx.quadraticCurveTo(6, -16, 14, -4);
            ctx.quadraticCurveTo(34, 4, 58, 4);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // マズルフラッシュ（0.18s〜0.34s）
            if (t >= 0.18 && t <= 0.34) {
                const f = 1 - (t - 0.18) / 0.16;
                ctx.save();
                ctx.translate(-110, -52);
                ctx.scale(0.85 + f * 0.45, 0.85 + f * 0.45);
                ctx.globalAlpha = Math.min(1, f * 1.4);

                const spikes = 10;
                ctx.fillStyle = '#ff6b2b';
                ctx.beginPath();
                for (let i = 0; i < spikes * 2; i++) {
                    const ang = (i * Math.PI) / spikes;
                    const rad = (i % 2 === 0) ? 74 : 26;
                    const sx = Math.cos(ang) * rad;
                    const sy = Math.sin(ang) * rad;
                    if (i === 0) ctx.moveTo(sx, sy);
                    else ctx.lineTo(sx, sy);
                }
                ctx.closePath();
                ctx.fill();

                ctx.fillStyle = '#fff3b0';
                ctx.beginPath();
                for (let i = 0; i < spikes * 2; i++) {
                    const ang = (i * Math.PI) / spikes + 0.15;
                    const rad = (i % 2 === 0) ? 48 : 16;
                    const sx = Math.cos(ang) * rad;
                    const sy = Math.sin(ang) * rad;
                    if (i === 0) ctx.moveTo(sx, sy);
                    else ctx.lineTo(sx, sy);
                }
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }

            ctx.restore();
        }

        render() {
            if (!this.ready) return;
            const ctx = this.ctx;
            const baseSize = META.baseSize;
            const scale = this.canvas.width / baseSize;
            const open = Math.min(this.eyeOpenness.value, 1.0 - this.blinkState * 0.95);
            const closed = Math.max(0, Math.min(1, 1.0 - open));

            ctx.save();
            ctx.scale(scale, scale);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, baseSize, baseSize);

            const bs = Math.max(0.92, Math.min(1.08, this.bounceScale.value));
            ctx.translate(baseSize * 0.5, baseSize * 0.96);
            ctx.scale(1 + (1 - bs) * 0.4, bs);
            ctx.translate(-baseSize * 0.5, -baseSize * 0.96);

            const bodyBreathY = Math.sin(this.time * 2.0 - 0.5) * 1.5 * (this.reducedMotion ? 0.2 : 1);
            this.drawPart('body', 0, bodyBreathY);
            this.drawBoloTie(bodyBreathY);

            const hp = META.headPivot;
            ctx.save();
            ctx.translate(hp.x + this.headX.value, hp.y + this.headY.value);
            ctx.rotate(this.headAngle.value * DEG2RAD);
            ctx.translate(-hp.x, -hp.y);

            const droop = Math.max(0, Math.min(1.1, this.sleepEarDroop.value));
            this.drawPart('ear_left', -droop * 8, droop * 18, this.earL.value, 1 - droop * 0.22);
            this.drawPart('ear_right', droop * 8, droop * 18, this.earR.value, 1 - droop * 0.22);
            this.drawPart('head_base');

            const px = this.gazeX.value * 4.2;
            const py = this.gazeY.value * 2.8;
            const anger = Math.max(0, Math.min(1.2, this.angerLevel.value));

            this.drawPart('hood_face', px * 1.2, py * 0.85);
            this.drawPart('cheek_l', px * 0.85, py * 0.85);
            this.drawPart('cheek_r', px * 0.85, py * 0.85);

            this.drawEyeUnit('left', open, px, py);
            this.drawEyeUnit('right', open, px, py);

            const browDrop = closed * 3.0;
            this.drawPart('brow_l', px * 0.95, py * 0.9 + browDrop + anger * 10, anger * 22);
            this.drawPart('brow_r', px * 0.95, py * 0.9 + browDrop + anger * 10, -anger * 22);
            this.drawPart('nose', px * 1.05, py * 0.95);

            // 怒り時は口元を「へ」の字に反転させて震わせる
            const mouthScaleY = anger < 0.45
                ? (1 - anger * 1.45)
                : (-0.35 - (anger - 0.45) * 1.15 - (this.angerTimer > 0 ? Math.abs(Math.sin(this.time * 22)) * 0.2 * Math.min(1, this.angerIntensity) : 0));
            this.drawPart('mouth_normal', px * 1.0, py * 0.95 - anger * 3.5, 0, mouthScaleY);

            this.drawAngerMark(anger);

            ctx.restore();
            if (this.gunshotActive) {
                this.drawGun();
            }
            ctx.restore();
        }
    }

    // フルスクリーン画面割れオーバーレイ生成（弾痕・ガラス亀裂・破片・白フラッシュ・画面シェイク）
    function spawnScreenCrack(reducedMotion, stageEl) {
        const prev = document.getElementById('screen-crack-overlay');
        if (prev) {
            if (typeof prev._cleanup === 'function') prev._cleanup();
            prev.remove();
        }

        const W = Math.max(window.innerWidth, 1);
        const H = Math.max(window.innerHeight, 1);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const overlay = document.createElement('canvas');
        overlay.id = 'screen-crack-overlay';
        overlay.width = Math.round(W * dpr);
        overlay.height = Math.round(H * dpr);
        overlay.setAttribute('aria-hidden', 'true');
        document.body.appendChild(overlay);

        const ctx = overlay.getContext('2d');
        if (!ctx) {
            overlay.remove();
            return;
        }

        // 衝撃中心はアバター付近（画面外なら中央やや上）
        let cx = W * 0.5;
        let cy = H * 0.42;
        if (stageEl) {
            const r = stageEl.getBoundingClientRect();
            if (r.width > 0 && r.bottom > 0 && r.top < H) {
                cx = r.left + r.width * 0.5;
                cy = r.top + r.height * 0.5;
            }
        }

        const maxR = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * 1.06;
        const rayCount = 16;
        const ringFractions = [0.06, 0.13, 0.23, 0.37, 0.56];
        const rays = [];
        const branches = [];

        for (let i = 0; i < rayCount; i++) {
            const baseAngle = (i / rayCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.16;
            const pts = [{ x: cx, y: cy }];
            let curAngle = baseAngle;
            const steps = 9;
            for (let s = 1; s <= steps; s++) {
                const dist = (s / steps) * maxR;
                curAngle += (Math.random() - 0.5) * 0.18;
                const px = cx + Math.cos(curAngle) * dist;
                const py = cy + Math.sin(curAngle) * dist;
                pts.push({ x: px, y: py });

                if (s >= 2 && s <= 6 && Math.random() < 0.35) {
                    const bAngle = curAngle + (Math.random() < 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.4);
                    const bLen = maxR * (0.12 + Math.random() * 0.22);
                    const midX = px + Math.cos(bAngle) * bLen * 0.55;
                    const midY = py + Math.sin(bAngle) * bLen * 0.55;
                    const endX = midX + Math.cos(bAngle + (Math.random() - 0.5) * 0.25) * bLen * 0.5;
                    const endY = midY + Math.sin(bAngle + (Math.random() - 0.5) * 0.25) * bLen * 0.5;
                    branches.push([
                        { x: px, y: py },
                        { x: midX, y: midY },
                        { x: endX, y: endY }
                    ]);
                }
            }
            rays.push(pts);
        }

        // 放射亀裂上の指定距離に相当する座標を取得
        const pointOnRay = (rayPts, targetDist) => {
            let accum = 0;
            for (let j = 1; j < rayPts.length; j++) {
                const p0 = rayPts[j - 1];
                const p1 = rayPts[j];
                const seg = Math.hypot(p1.x - p0.x, p1.y - p0.y);
                if (accum + seg >= targetDist) {
                    const ratio = (targetDist - accum) / Math.max(seg, 1);
                    return {
                        x: p0.x + (p1.x - p0.x) * ratio,
                        y: p0.y + (p1.y - p0.y) * ratio
                    };
                }
                accum += seg;
            }
            return rayPts[rayPts.length - 1];
        };

        const rings = [];
        for (let r = 0; r < ringFractions.length; r++) {
            const dist = maxR * ringFractions[r];
            const ringPts = [];
            for (let i = 0; i < rayCount; i++) {
                const jitter = 0.86 + Math.random() * 0.28;
                ringPts.push(pointOnRay(rays[i], dist * jitter));
            }
            rings.push(ringPts);
        }

        // ガラス面の反射ポリゴン
        const facets = [];
        for (let f = 0; f < 7; f++) {
            const i0 = Math.floor(Math.random() * rayCount);
            const i1 = (i0 + 1) % rayCount;
            const rIdx = Math.floor(Math.random() * (rings.length - 1));
            facets.push([
                rings[rIdx][i0],
                rings[rIdx][i1],
                rings[rIdx + 1][i1],
                rings[rIdx + 1][i0]
            ]);
        }

        // 中心の弾痕頂点
        const holePts = [];
        const holeSides = 12;
        for (let i = 0; i < holeSides; i++) {
            const a = (i / holeSides) * Math.PI * 2;
            const rad = 11 + Math.random() * 8;
            holePts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
        }

        // 飛び散るガラス破片パーティクル
        const shards = [];
        if (!reducedMotion) {
            for (let i = 0; i < 16; i++) {
                const a = Math.random() * Math.PI * 2;
                const speed = 260 + Math.random() * 680;
                shards.push({
                    x: cx + Math.cos(a) * 14,
                    y: cy + Math.sin(a) * 14,
                    vx: Math.cos(a) * speed,
                    vy: Math.sin(a) * speed - 140,
                    size: 6 + Math.random() * 14,
                    rot: Math.random() * Math.PI * 2,
                    vrot: (Math.random() - 0.5) * 14
                });
            }
        }

        const drawStaticCrack = () => {
            ctx.save();
            ctx.scale(dpr, dpr);

            // ガラス破断面のハイライト
            ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
            for (let i = 0; i < facets.length; i++) {
                const poly = facets[i];
                ctx.beginPath();
                ctx.moveTo(poly[0].x, poly[0].y);
                for (let k = 1; k < poly.length; k++) ctx.lineTo(poly[k].x, poly[k].y);
                ctx.closePath();
                ctx.fill();
            }

            // 亀裂の立体描画（暗い影線＋1.5pxずらした白い光沢線）
            const strokeCrackLines = (offsetX, offsetY, color, width) => {
                ctx.strokeStyle = color;
                ctx.lineWidth = width;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.beginPath();

                for (let i = 0; i < rays.length; i++) {
                    const pts = rays[i];
                    ctx.moveTo(pts[0].x + offsetX, pts[0].y + offsetY);
                    for (let j = 1; j < pts.length; j++) {
                        ctx.lineTo(pts[j].x + offsetX, pts[j].y + offsetY);
                    }
                }
                for (let i = 0; i < branches.length; i++) {
                    const pts = branches[i];
                    ctx.moveTo(pts[0].x + offsetX, pts[0].y + offsetY);
                    for (let j = 1; j < pts.length; j++) {
                        ctx.lineTo(pts[j].x + offsetX, pts[j].y + offsetY);
                    }
                }
                for (let r = 0; r < rings.length; r++) {
                    const ringPts = rings[r];
                    ctx.moveTo(ringPts[0].x + offsetX, ringPts[0].y + offsetY);
                    for (let i = 1; i < ringPts.length; i++) {
                        ctx.lineTo(ringPts[i].x + offsetX, ringPts[i].y + offsetY);
                    }
                    ctx.closePath();
                }
                ctx.stroke();
            };

            strokeCrackLines(0, 0, 'rgba(15, 20, 35, 0.58)', 2.1);
            strokeCrackLines(1.5, 1.5, 'rgba(255, 255, 255, 0.88)', 1.3);

            // 中心の弾痕
            ctx.fillStyle = 'rgba(16, 20, 30, 0.88)';
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(holePts[0].x, holePts[0].y);
            for (let i = 1; i < holePts.length; i++) ctx.lineTo(holePts[i].x, holePts[i].y);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.restore();
        };

        // 画面シェイク
        const shakeTarget = document.querySelector('.snap-container') || document.body;
        let shakeTimer = null;
        if (!reducedMotion && shakeTarget) {
            shakeTarget.classList.remove('screen-shake');
            void shakeTarget.offsetWidth;
            shakeTarget.classList.add('screen-shake');
            shakeTimer = window.setTimeout(() => {
                shakeTarget.classList.remove('screen-shake');
            }, 350);
        }

        let rafId = null;
        const startAt = performance.now();
        let lastAt = startAt;

        const renderFrame = (now) => {
            const elapsed = (now - startAt) / 1000;
            const dt = Math.min((now - lastAt) / 1000, 0.05);
            lastAt = now;

            ctx.clearRect(0, 0, overlay.width, overlay.height);
            drawStaticCrack();

            if (!reducedMotion && elapsed < 0.95) {
                ctx.save();
                ctx.scale(dpr, dpr);

                // 白フラッシュ（0〜0.12s）
                if (elapsed < 0.12) {
                    const flashAlpha = 0.65 * (1 - elapsed / 0.12);
                    ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha.toFixed(3)})`;
                    ctx.fillRect(0, 0, W, H);
                }

                // ガラス破片パーティクル
                const shardAlpha = Math.max(0, 1 - elapsed / 0.95);
                ctx.fillStyle = `rgba(255, 255, 255, ${(0.82 * shardAlpha).toFixed(3)})`;
                ctx.strokeStyle = `rgba(25, 35, 55, ${(0.5 * shardAlpha).toFixed(3)})`;
                ctx.lineWidth = 1;
                for (let i = 0; i < shards.length; i++) {
                    const sh = shards[i];
                    sh.vy += 1200 * dt;
                    sh.x += sh.vx * dt;
                    sh.y += sh.vy * dt;
                    sh.rot += sh.vrot * dt;

                    ctx.save();
                    ctx.translate(sh.x, sh.y);
                    ctx.rotate(sh.rot);
                    ctx.beginPath();
                    ctx.moveTo(0, -sh.size);
                    ctx.lineTo(sh.size * 0.75, sh.size * 0.6);
                    ctx.lineTo(-sh.size * 0.65, sh.size * 0.4);
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();
                    ctx.restore();
                }

                ctx.restore();
                rafId = requestAnimationFrame(renderFrame);
            } else {
                rafId = null;
            }
        };

        if (reducedMotion) {
            drawStaticCrack();
        } else {
            rafId = requestAnimationFrame(renderFrame);
        }

        const fadeTimer = window.setTimeout(() => {
            overlay.classList.add('is-fading');
        }, 4200);

        const removeTimer = window.setTimeout(() => {
            if (typeof overlay._cleanup === 'function') overlay._cleanup();
            overlay.remove();
        }, 5000);

        overlay._cleanup = () => {
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            if (shakeTimer) window.clearTimeout(shakeTimer);
            window.clearTimeout(fadeTimer);
            window.clearTimeout(removeTimer);
            if (shakeTarget) shakeTarget.classList.remove('screen-shake');
        };
    }

    window.initLiveAvatar = function (options) {
        if (options && options.lowPower) return null;
        const canvas = document.getElementById('avatar-canvas');
        const stageEl = document.getElementById('avatar-stage');
        if (!canvas || !stageEl) return null;
        const ctrl = new LiveAvatarController(canvas, stageEl);
        window.__liveAvatar = ctrl;
        ctrl.init();
        return ctrl;
    };
})();
