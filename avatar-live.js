/**
 * avatar-live.js
 * 元イラストの線画パーツ（＋元の赤い留め具）のみを Live2D 風に駆動する Canvas 2D エンジン
 * - 新規の色付け・記号（ハート/Z）・人工的な表情変形は行わず、元絵のタッチだけで動かす
 * - マウス/タッチ視線追従・控えめな顔パーツ視差・頭の傾き
 * - バネ減衰物理（頭・左右猫耳・クリック時の軽い弾み）
 * - 元絵の上下まぶたパーツを使った自然なまばたき＆呼吸
 * - 無操作15秒で「たいてい寝てます」連動の静かな居眠り（目閉じ＋コクリ揺れ）
 */
(function () {
    'use strict';

    class Spring {
        constructor(value = 0, stiffness = 140, damping = 16) {
            this.value = value;
            this.target = value;
            this.velocity = 0;
            this.stiffness = stiffness;
            this.damping = damping;
        }
        step(dt) {
            const force = (this.target - this.value) * this.stiffness;
            const accel = force - this.velocity * this.damping;
            this.velocity += accel * dt;
            this.value += this.velocity * dt;
            return this.value;
        }
        impulse(v) {
            this.velocity += v;
        }
    }

    class LiveAvatarController {
        constructor(options) {
            this.canvas = options.canvas;
            this.ctx = this.canvas.getContext('2d');
            this.stageEl = options.stageEl;
            this.manifestUrl = options.manifestUrl || 'assets/avatar/manifest.json';
            this.assetsBase = options.assetsBase || 'assets/avatar/';

            this.reducedMotion = window.matchMedia &&
                window.matchMedia('(prefers-reduced-motion: reduce)').matches;

            this.manifest = null;
            this.images = {};
            this.ready = false;

            // 居眠り（「たいてい寝てます」連動：無操作15秒）
            this.autoSleepTimeoutMs = 15000;
            this.lastInteractionAt = performance.now();
            this.isSleeping = false;
            this.eyeOpenness = new Spring(1, 180, 22);

            // ポインタ追従（-1..1）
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

            // タイマー
            this.time = 0;
            this.blinkState = 0; // 0=開, 1=閉
            this._blinkPhase = 0;
            this.nextBlinkIn = 2.6;
            this.doubleBlinkQueued = false;
            this.nextEarTwitchIn = 4.2;

            // なでなで判定（静かに目を閉じるのみ）
            this.petScore = 0;
            this.lastLocalPointer = null;

            this._lastTime = performance.now();
            this._rafId = null;
        }

        async init() {
            try {
                const res = await fetch(this.manifestUrl);
                if (!res.ok) throw new Error('manifest load failed');
                this.manifest = await res.json();

                const entries = Object.entries(this.manifest.parts);
                await Promise.all(entries.map(([key, info]) => {
                    return new Promise((resolve, reject) => {
                        const img = new Image();
                        img.onload = () => {
                            this.images[key] = img;
                            resolve();
                        };
                        img.onerror = () => reject(new Error('Failed to load ' + info.file));
                        img.src = this.assetsBase + info.file;
                    });
                }));

                this.ready = true;
                this.resizeCanvas();
                this.bindEvents();
                if (this.stageEl) {
                    this.stageEl.classList.add('is-live-ready');
                }
                this._lastTime = performance.now();
                this._loop(this._lastTime);
            } catch (err) {
                console.warn('LiveAvatar fallback to static image:', err);
            }
        }

        resizeCanvas() {
            if (!this.canvas) return;
            const rect = this.canvas.getBoundingClientRect();
            const size = Math.max(rect.width || 136, 136);
            const dpr = Math.min(window.devicePixelRatio || 1, 3);
            this.canvas.width = Math.round(size * dpr);
            this.canvas.height = Math.round(size * dpr);
        }

        wakeUp() {
            this.lastInteractionAt = performance.now();
            if (this.isSleeping) {
                this.isSleeping = false;
                this.bounceScale.impulse(-0.9);
                this.earL.impulse(-45);
                this.earR.impulse(45);
            }
        }

        bindEvents() {
            window.addEventListener('resize', () => this.resizeCanvas());

            window.addEventListener('pointermove', (e) => {
                if (!this.canvas) return;
                const rect = this.canvas.getBoundingClientRect();
                const cx = rect.left + rect.width * 0.5;
                const cy = rect.top + rect.height * 0.5;
                const dx = e.clientX - cx;
                const dy = e.clientY - cy;
                const normX = Math.max(-1, Math.min(1, dx / Math.max(window.innerWidth * 0.35, 220)));
                const normY = Math.max(-1, Math.min(1, dy / Math.max(window.innerHeight * 0.35, 200)));

                this.pointerTargetX = normX;
                this.pointerTargetY = normY;
                this.wakeUp();

                // 頭上半分でカーソルを動かした時は静かに目を閉じてわずかに揺れる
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

            if (this.stageEl) {
                this.stageEl.addEventListener('click', () => {
                    this.wakeUp();
                    this.bounceScale.impulse(-1.6);
                    this.headY.impulse(85);
                    this.earL.impulse(-85);
                    this.earR.impulse(85);
                    // 自然な1回まばたき
                    if (this._blinkPhase === 0) {
                        this._blinkPhase = 0.001;
                    }
                });
            }
        }

        _loop(now) {
            const rawDt = (now - this._lastTime) / 1000;
            this._lastTime = now;
            const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

            this.update(dt, now);
            this.render();

            this._rafId = requestAnimationFrame((t) => this._loop(t));
        }

        update(dt, now) {
            this.time += dt;
            const motionScale = this.reducedMotion ? 0.25 : 1.0;

            // 無操作15秒で静かに居眠り
            if (!this.isSleeping && now - this.lastInteractionAt > this.autoSleepTimeoutMs) {
                this.isSleeping = true;
            }

            // なでなで減衰
            this.petScore = Math.max(0, this.petScore - dt * 0.9);
            const isPetting = this.petScore > 0.35;

            let targetGazeX = this.pointerTargetX;
            let targetGazeY = this.pointerTargetY;
            let targetAngle = this.pointerTargetX * 4.0 * motionScale;
            let targetHeadX = this.pointerTargetX * 7.0 * motionScale;
            let targetHeadY = this.pointerTargetY * 4.2 * motionScale;

            if (this.isSleeping) {
                const nod = Math.sin(this.time * 1.25);
                const nodDrop = Math.max(0, Math.sin(this.time * 0.6)) * 4.0;
                targetGazeX *= 0.15;
                targetGazeY = 0.35;
                targetAngle = (nod * 2.4 + 2.8) * motionScale;
                targetHeadY += (4.5 + nodDrop) * motionScale;
            }

            // 呼吸リズム
            const breath = Math.sin(this.time * 2.0) * 2.0 * motionScale;
            this.gazeX.target = targetGazeX;
            this.gazeY.target = targetGazeY;
            this.headAngle.target = targetAngle;
            this.headX.target = targetHeadX;
            this.headY.target = targetHeadY + breath;

            // 耳の追従＋ランダムピクッ
            this.nextEarTwitchIn -= dt;
            if (this.nextEarTwitchIn <= 0) {
                this.nextEarTwitchIn = 3.5 + Math.random() * 5.0;
                if (!this.isSleeping && !this.reducedMotion) {
                    if (Math.random() < 0.5) {
                        this.earL.impulse(-120);
                    } else {
                        this.earR.impulse(120);
                    }
                }
            }
            const earFollow = -this.headAngle.velocity * 0.15;
            this.earL.target = earFollow;
            this.earR.target = earFollow;

            // まばたき制御
            this.nextBlinkIn -= dt;
            if (this.nextBlinkIn <= 0) {
                if (this.doubleBlinkQueued) {
                    this.doubleBlinkQueued = false;
                    this.nextBlinkIn = 0.18;
                } else {
                    this.nextBlinkIn = 2.8 + Math.random() * 3.4;
                    if (Math.random() < 0.2) this.doubleBlinkQueued = true;
                }
                if (!this.isSleeping && !isPetting) {
                    this._blinkPhase = 0.001;
                }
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

            // 目の開き具合ターゲット（居眠り中・なでなで中は0、通常はまばたき連動）
            const targetOpen = (this.isSleeping || isPetting) ? 0.0 : Math.max(0, 1.0 - this.blinkState);
            this.eyeOpenness.target = targetOpen;

            // バネ更新
            this.gazeX.step(dt);
            this.gazeY.step(dt);
            this.headAngle.step(dt);
            this.headX.step(dt);
            this.headY.step(dt);
            this.earL.step(dt);
            this.earR.step(dt);
            this.bounceScale.step(dt);
            this.eyeOpenness.step(dt);
        }

        drawPart(key, dx = 0, dy = 0, angleDeg = 0, scaleX = 1, scaleY = 1) {
            const img = this.images[key];
            const info = this.manifest.parts[key];
            if (!img || !info) return;
            const ctx = this.ctx;

            ctx.save();
            const px = info.px + dx;
            const py = info.py + dy;
            ctx.translate(px, py);
            if (angleDeg !== 0) ctx.rotate((angleDeg * Math.PI) / 180);
            if (scaleX !== 1 || scaleY !== 1) ctx.scale(scaleX, scaleY);
            ctx.drawImage(
                img,
                info.x - info.px,
                info.y - info.py,
                info.w,
                info.h
            );
            ctx.restore();
        }

        drawEyeUnit(side, openness, parallaxX, parallaxY) {
            const ctx = this.ctx;
            const isLeft = side === 'left';
            const suffix = isLeft ? '_l' : '_r';
            const eyeInfo = this.manifest.eyes[side];
            const clampedOpen = Math.max(0, Math.min(1, openness));
            const closedness = 1.0 - clampedOpen;

            // 元絵の上まぶたを下げつつ平たくして、元絵パーツだけで自然な閉じ目を作る
            const lidDrop = closedness * 32;
            const lidScaleY = 0.22 + 0.78 * clampedOpen;

            if (clampedOpen > 0.14) {
                const gx = this.gazeX.value * eyeInfo.maxOffset.x;
                const gy = this.gazeY.value * eyeInfo.maxOffset.y;

                ctx.save();
                ctx.beginPath();
                eyeInfo.clip.forEach(([cx, cy], i) => {
                    const px = cx + parallaxX;
                    const py = cy + parallaxY;
                    if (i === 0) ctx.moveTo(px, py);
                    else ctx.lineTo(px, py);
                });
                ctx.closePath();
                ctx.clip();

                this.drawPart(
                    'pupil' + suffix,
                    parallaxX + gx,
                    parallaxY + gy + closedness * 4,
                    0,
                    1,
                    1
                );

                // まばたき・居眠りで降りてくる上まぶたより上を白でマスク
                if (clampedOpen < 0.96) {
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(
                        eyeInfo.center.x - 45 + parallaxX,
                        eyeInfo.center.y - 45 + parallaxY,
                        90,
                        Math.max(0, 18 + lidDrop * 1.15)
                    );
                }
                ctx.restore();
            }

            // 下まぶた・上まぶたは常に元絵の黒線画パーツのみを描画
            this.drawPart('eyelid_lower' + suffix, parallaxX, parallaxY - closedness * 2);
            this.drawPart(
                'eyelid_upper' + suffix,
                parallaxX,
                parallaxY + lidDrop,
                0,
                1,
                lidScaleY
            );
        }

        render() {
            if (!this.ready || !this.manifest) return;
            const ctx = this.ctx;
            const w = this.canvas.width;
            const h = this.canvas.height;
            const baseSize = this.manifest.baseSize;
            const scale = w / baseSize;

            // まばたき時は瞬発力が出るよう直接 blinkState も考慮
            const open = Math.min(this.eyeOpenness.value, 1.0 - this.blinkState * 0.95);
            const closedness = Math.max(0, Math.min(1, 1.0 - open));

            ctx.save();
            ctx.clearRect(0, 0, w, h);
            ctx.scale(scale, scale);

            // 元絵と同じ白背景
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, baseSize, baseSize);

            // クリック時のわずかな弾み
            const bs = Math.max(0.92, Math.min(1.08, this.bounceScale.value));
            const sx = 1 + (1 - bs) * 0.4;
            const sy = bs;
            ctx.translate(baseSize * 0.5, baseSize * 0.96);
            ctx.scale(sx, sy);
            ctx.translate(-baseSize * 0.5, -baseSize * 0.96);

            // 1. 体（呼吸でわずかに上下）
            const bodyBreathY = Math.sin(this.time * 2.0 - 0.5) * 1.5 * (this.reducedMotion ? 0.2 : 1);
            this.drawPart('body', 0, bodyBreathY);

            // 2. 頭グループ
            const hp = this.manifest.headPivot;
            ctx.save();
            ctx.translate(hp.x + this.headX.value, hp.y + this.headY.value);
            ctx.rotate((this.headAngle.value * Math.PI) / 180);
            ctx.translate(-hp.x, -hp.y);

            // 猫耳
            this.drawPart('ear_left', 0, 0, this.earL.value);
            this.drawPart('ear_right', 0, 0, this.earR.value);

            // 頭ベース
            this.drawPart('head_base');

            // 顔の控えめな視差
            const px = this.gazeX.value * 4.2;
            const py = this.gazeY.value * 2.8;

            this.drawPart('hood_face', px * 1.2, py * 0.85);
            this.drawPart('cheek_l', px * 0.85, py * 0.85);
            this.drawPart('cheek_r', px * 0.85, py * 0.85);

            // 左右の目（元絵の黒線パーツのみ）
            this.drawEyeUnit('left', open, px, py);
            this.drawEyeUnit('right', open, px, py);

            // 眉・鼻・口（常に元絵パーツのまま）
            const browDrop = closedness * 3.0;
            this.drawPart('brow_l', px * 0.95, py * 0.9 + browDrop);
            this.drawPart('brow_r', px * 0.95, py * 0.9 + browDrop);
            this.drawPart('nose', px * 1.05, py * 0.95);
            this.drawPart('mouth_normal', px * 1.0, py * 0.95);

            ctx.restore();
            ctx.restore();
        }
    }

    window.initLiveAvatar = function () {
        const canvas = document.getElementById('avatar-canvas');
        const stageEl = document.getElementById('avatar-stage');
        if (!canvas || !stageEl) return null;

        const ctrl = new LiveAvatarController({
            canvas,
            stageEl,
        });
        window.__liveAvatar = ctrl;
        ctrl.init();
        return ctrl;
    };
})();
