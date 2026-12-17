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
   YouTube クリック起動ファサード
   ========================================= */
function initYouTubeFacades() {
    const facades = document.querySelectorAll('.yt-facade[data-video-id]');
    facades.forEach(button => {
        button.addEventListener('click', () => {
            const videoId = button.dataset.videoId;
            if (!videoId) return;

            const iframe = document.createElement('iframe');
            iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0`;
            iframe.title = 'YouTube video player';
            iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
            iframe.allowFullscreen = true;
            iframe.referrerPolicy = 'strict-origin-when-cross-origin';

            button.replaceWith(iframe);
        }, { once: true });
    });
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
function initAvatarLoader() {
    if (typeof window.initLiveAvatar === 'function') {
        window.initLiveAvatar();
    }
}

/* =========================================
   初期化実行
   ========================================= */
function initApp() {
    renderReleases();     // リリース情報の生成
    initYouTubeFacades(); // YouTubeファサード設定
    initObserver();       // スクロール出現アニメーション開始
    initAvatarLoader();   // アバター描画の初期化
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
    initApp();
}
