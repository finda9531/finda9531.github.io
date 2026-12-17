/* =========================================
   アイコンID解決 (短縮名・旧Font Awesomeクラス名両対応)
   ========================================= */
const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON_ID_MAP = {
    'github-alt': '#icon-github-alt',
    'fa-github-alt': '#icon-github-alt',
    'chrome': '#icon-chrome',
    'fa-chrome': '#icon-chrome',
    'link': '#icon-link',
    'fa-link': '#icon-link',
    'github': '#icon-github',
    'fa-github': '#icon-github',
    'youtube': '#icon-youtube',
    'fa-youtube': '#icon-youtube',
    'x-twitter': '#icon-x-twitter',
    'fa-x-twitter': '#icon-x-twitter',
    'code': '#icon-code',
    'fa-code': '#icon-code',
    'location-dot': '#icon-location-dot',
    'fa-location-dot': '#icon-location-dot'
};

function resolveIconId(iconName) {
    if (!iconName || typeof iconName !== 'string') return '#icon-link';
    const tokens = iconName.trim().split(/\s+/);
    for (let i = tokens.length - 1; i >= 0; i--) {
        if (ICON_ID_MAP[tokens[i]]) {
            return ICON_ID_MAP[tokens[i]];
        }
    }
    return '#icon-link';
}

function createSvgIcon(iconName) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');

    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', resolveIconId(iconName));
    svg.appendChild(use);
    return svg;
}

/* =========================================
   リリースの生成 (releases.js のデータを使用)
   ========================================= */
function renderReleases() {
    const container = document.getElementById('release-container');
    if (!container || typeof releasesData === 'undefined') return;

    const fragment = document.createDocumentFragment();

    releasesData.forEach(item => {
        // 区切り線が必要な場合
        if (item.separator) {
            fragment.appendChild(document.createElement('hr'));
        }

        // カテゴリテキストがある場合
        if (item.category) {
            const p = document.createElement('p');
            p.className = 'release-category';
            p.textContent = item.category;
            fragment.appendChild(p);
        }

        // リンクカードの生成
        const link = document.createElement('a');
        link.href = item.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'github-card';

        const iconWrap = document.createElement('div');
        iconWrap.className = 'repo-icon';
        iconWrap.appendChild(createSvgIcon(item.icon));

        const info = document.createElement('div');
        info.className = 'repo-info';

        const title = document.createElement('h3');
        title.textContent = item.title;

        const date = document.createElement('p');
        date.textContent = item.date;

        const note = document.createElement('p');
        note.className = 'release-note';
        note.textContent = item.note;

        info.append(title, date, note);
        link.append(iconWrap, info);
        fragment.appendChild(link);
    });

    container.replaceChildren(fragment);
}

/* =========================================
   環境判定 (劣悪回線・データ節約・低スペック端末を検出)
   ========================================= */
function detectLowPowerEnvironment() {
    try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('lite') === '1') return true;
    } catch (_) {
        // URLSearchParams非対応時は無視
    }

    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn) {
        if (conn.saveData) return true;
        if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') return true;
    }

    if (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 2) {
        return true;
    }
    if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2) {
        return true;
    }

    return false;
}

/* =========================================
   YouTube ファサード展開 (通常環境は自動ロード、劣悪環境はクリック時ロード)
   ========================================= */
function upgradeYouTubeFacade(linkEl, autoplay) {
    if (!linkEl || linkEl.dataset.upgraded === '1') return;
    const videoId = linkEl.dataset.videoId;
    if (!videoId) return;

    linkEl.dataset.upgraded = '1';
    const query = autoplay ? 'autoplay=1&rel=0' : 'rel=0';
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${query}`;
    iframe.title = 'YouTube video player';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';

    linkEl.replaceWith(iframe);
}

function initYouTubeFacades(isLowPower) {
    const facades = Array.from(document.querySelectorAll('.yt-facade[data-video-id]'));
    if (facades.length === 0) return;

    facades.forEach(linkEl => {
        linkEl.addEventListener('click', (e) => {
            e.preventDefault();
            upgradeYouTubeFacade(linkEl, true);
        }, { once: true });
    });

    // 通常・高スペック環境では初回表示完了後にアイドル時間で自動読み込み
    if (!isLowPower) {
        const scheduleAutoUpgrade = () => {
            const run = () => {
                facades.forEach(linkEl => upgradeYouTubeFacade(linkEl, false));
            };
            if ('requestIdleCallback' in window) {
                window.requestIdleCallback(run, { timeout: 1500 });
            } else {
                window.setTimeout(run, 250);
            }
        };

        if (document.readyState === 'complete') {
            scheduleAutoUpgrade();
        } else {
            window.addEventListener('load', scheduleAutoUpgrade, { once: true });
        }
    }
}

/* =========================================
   スクロールアニメーション (IntersectionObserver)
   ========================================= */
function initObserver() {
    const targets = document.querySelectorAll('.reveal-target');
    if (targets.length === 0) return;

    if (!('IntersectionObserver' in window)) {
        targets.forEach(target => target.classList.add('active-reveal'));
        return;
    }

    document.documentElement.classList.add('js-reveal');

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('active-reveal');
                observer.unobserve(entry.target);
            }
        });
    }, {
        root: document.querySelector('.snap-container'),
        threshold: 0.15,
        rootMargin: '0px 0px -50px 0px'
    });

    targets.forEach(target => observer.observe(target));
}

/* =========================================
   動くアイコンの初期化
   ========================================= */
function initAvatarLoader(isLowPower) {
    // 劣悪環境では静止画アイコンのまま維持（atlas.webp を読み込まない）
    if (isLowPower || typeof window.initLiveAvatar !== 'function') return;

    // 初回ペイント（最初のカード＋静止画アイコン）を確実に完了させてからアバター駆動を開始
    if ('requestAnimationFrame' in window) {
        window.requestAnimationFrame(() => {
            window.initLiveAvatar({ lowPower: false });
        });
    } else {
        window.initLiveAvatar({ lowPower: false });
    }
}

/* =========================================
   初期化実行
   ========================================= */
function initApp() {
    const isLowPower = detectLowPowerEnvironment();
    if (isLowPower) {
        document.documentElement.classList.add('low-power-mode');
    }

    renderReleases();                // リリース情報の生成
    initYouTubeFacades(isLowPower);  // YouTube設定（通常時は自動読込、劣悪時はクリック読込）
    initObserver();                  // スクロール出現アニメーション開始
    initAvatarLoader(isLowPower);    // アバター描画の初期化
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
    initApp();
}
