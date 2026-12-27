/* ============================================
   Collection Page — Hugging Face Storage Gallery
   Masonry infinite scroll + Lightbox viewer
   ============================================ */

import { initPage } from './shared.js';
import { setCache } from './cache.js';
import { escapeHTML, escapeURL } from './utils.js';
import { trackEvent } from './analytics.js';

const IMAGE_EXT_RE = /\.(avif|webp|jpe?g|png|gif|svg|bmp|jfif)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv)$/i;
const MAX_TREE_PAGES = 50;

const state = {
    sourceType: 'bucket',
    repo: 'jebin2/images',
    pageSize: 32,
    allItems: [],
    filteredItems: [],
    renderedCount: 0,
    columnCount: 3,
    columns: [],
    pendingHeights: [],
    lightboxIndex: -1,
    isZoomed: false,
    panX: 0,
    panY: 0,
    lastFocusedEl: null,
    observer: null,
    isLoadingMore: false
};

const dom = {};

function encodePath(path) {
    return String(path)
        .split('/')
        .map(seg => encodeURIComponent(seg))
        .join('/');
}

function getBucketWebUrl(type, repo) {
    return type === 'dataset'
        ? `https://huggingface.co/datasets/${repo}`
        : `https://huggingface.co/buckets/${repo}`;
}

function getTreeApiUrl(type, repo) {
    return type === 'dataset'
        ? `https://huggingface.co/api/datasets/${repo}/tree/main?recursive=true&limit=1000`
        : `https://huggingface.co/api/buckets/${repo}/tree?recursive=true&limit=1000`;
}

function getResolveUrl(type, repo, path) {
    const encoded = encodePath(path);
    return type === 'dataset'
        ? `https://huggingface.co/datasets/${repo}/resolve/main/${encoded}`
        : `https://huggingface.co/buckets/${repo}/resolve/${encoded}`;
}

function parseNextLink(linkHeader) {
    if (!linkHeader) return null;
    const match = linkHeader.match(/<([^>]+)>;\s*rel="next"/i);
    return match ? match[1] : null;
}

function getMediaType(entry) {
    if (!entry || entry.type !== 'file' || !entry.path) return null;
    const segments = entry.path.split('/');
    if (segments.some(s => s.startsWith('.'))) return null;

    const mime = typeof entry.contentType === 'string' ? entry.contentType.toLowerCase() : '';
    if (mime.startsWith('video/') || VIDEO_EXT_RE.test(entry.path)) return 'video';
    if (mime.startsWith('image/') || IMAGE_EXT_RE.test(entry.path)) return 'image';
    return null;
}

function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return '';
    const total = Math.round(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
        return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${mins}:${String(secs).padStart(2, '0')}`;
}

function prettifyTitle(filename) {
    return filename
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || filename;
}

function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let value = bytes;
    while (value >= 1024 && i < units.length - 1) {
        value /= 1024;
        i++;
    }
    return `${value >= 10 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

function formatDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function normalizeEntries(rawEntries, type, repo) {
    const items = [];
    for (const entry of rawEntries) {
        const mediaType = getMediaType(entry);
        if (!mediaType) continue;

        const parts = entry.path.split('/');
        const filename = parts[parts.length - 1];
        const album = parts.length > 1 ? parts[0] : '';
        const timestamp = Date.parse(entry.uploadedAt || entry.mtime || '') || 0;
        items.push({
            path: entry.path,
            url: getResolveUrl(type, repo, entry.path),
            mediaType,
            album,
            filename,
            title: prettifyTitle(filename),
            size: Number(entry.size) || 0,
            sizeLabel: formatBytes(Number(entry.size) || 0),
            timestamp,
            dateLabel: formatDate(timestamp),
            ext: (filename.split('.').pop() || '').toUpperCase()
        });
    }
    return items;
}

async function fetchBucketEntries() {
    const cacheKey = `hf_collection_${state.sourceType}_${state.repo}`;
    const allEntries = [];
    let nextUrl = getTreeApiUrl(state.sourceType, state.repo);
    let page = 0;

    try {
        while (nextUrl && page < MAX_TREE_PAGES) {
            const res = await fetch(nextUrl, {
                headers: { Accept: 'application/json' },
                cache: 'no-store'
            });
            if (!res.ok) {
                throw new Error(`Hugging Face API returned ${res.status}`);
            }
            const chunk = await res.json();
            if (Array.isArray(chunk)) {
                allEntries.push(...chunk);
            }
            nextUrl = parseNextLink(res.headers.get('link'));
            page++;
        }

        const normalized = normalizeEntries(allEntries, state.sourceType, state.repo);
        setCache(cacheKey, normalized);
        return normalized;
    } catch (err) {
        // Fallback to cached copy when offline or rate-limited
        try {
            const raw = sessionStorage.getItem(cacheKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed?.data)) {
                    console.warn('Hugging Face unreachable — serving cached collection', err);
                    return parsed.data;
                }
            }
        } catch {
            // Ignore storage parse issues
        }
        throw err;
    }
}

/* ---- Layout math ---- */
function computeColumnCount(width) {
    if (width < 560) return 2;
    if (width < 1280) return 3;
    if (width < 1600) return 4;
    return 5;
}

/* ---- Sorting ---- */
function applySort() {
    state.filteredItems = [...state.allItems].sort(
        (a, b) => (b.timestamp - a.timestamp) || a.path.localeCompare(b.path)
    );
}

/* ---- Masonry Columns & Cards ---- */
function resetGrid() {
    state.columnCount = computeColumnCount(window.innerWidth);
    state.renderedCount = 0;
    state.columns = [];
    state.pendingHeights = [];

    dom.grid.innerHTML = '';
    dom.grid.style.setProperty('--masonry-cols', String(state.columnCount));

    const frag = document.createDocumentFragment();
    for (let i = 0; i < state.columnCount; i++) {
        const col = document.createElement('div');
        col.className = 'masonry-col';
        state.columns.push(col);
        state.pendingHeights.push(0);
        frag.appendChild(col);
    }
    dom.grid.appendChild(frag);
}

function pickShortestColumn() {
    let bestIndex = 0;
    let bestScore = Infinity;

    for (let i = 0; i < state.columns.length; i++) {
        const score = state.columns[i].offsetHeight + state.pendingHeights[i];
        if (score < bestScore) {
            bestScore = score;
            bestIndex = i;
        }
    }
    return bestIndex;
}

function createCardElement(item, index, colIndex) {
    const figure = document.createElement('figure');
    figure.className = 'gallery-card is-loading';
    figure.dataset.index = String(index);

    const estimatedHeight = 240;
    state.pendingHeights[colIndex] += estimatedHeight;
    let settled = false;
    const settlePending = () => {
        if (settled) return;
        settled = true;
        state.pendingHeights[colIndex] = Math.max(0, state.pendingHeights[colIndex] - estimatedHeight);
    };

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gallery-card-trigger';
    btn.setAttribute('aria-label', `View ${item.title}`);

    let mediaEl;
    if (item.mediaType === 'video') {
        figure.classList.add('is-video');
        const video = document.createElement('video');
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = 'metadata';

        const badge = document.createElement('span');
        badge.className = 'gallery-video-badge';
        badge.innerHTML = `<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><polygon points="3,2 14,8 3,14"/></svg><span class="gallery-video-duration">video</span>`;

        const markVideoReady = () => {
            settlePending();
            figure.classList.remove('is-loading', 'is-error');
            figure.classList.add('is-loaded');
            if (video.videoWidth && video.videoHeight) {
                item.width = video.videoWidth;
                item.height = video.videoHeight;
            }
            if (Number.isFinite(video.duration) && video.duration > 0) {
                item.duration = video.duration;
                const durEl = badge.querySelector('.gallery-video-duration');
                if (durEl) durEl.textContent = formatDuration(video.duration);
            }
        };

        video.addEventListener('loadedmetadata', markVideoReady, { once: true });
        video.addEventListener('loadeddata', markVideoReady, { once: true });
        video.addEventListener('error', () => {
            settlePending();
            figure.classList.remove('is-loading');
            figure.classList.add('is-error');
        });

        figure.addEventListener('pointerenter', () => {
            video.play().catch(() => {});
        });
        figure.addEventListener('pointerleave', () => {
            video.pause();
        });

        // Show first frame cleanly via #t=0.001 hint for Safari/mobile
        video.src = `${item.url}#t=0.001`;
        btn.appendChild(video);
        btn.appendChild(badge);
        mediaEl = video;
    } else {
        const img = document.createElement('img');
        img.alt = item.title;
        img.decoding = 'async';
        if (index < 8) {
            img.loading = 'eager';
            img.fetchPriority = 'high';
        } else {
            img.loading = 'lazy';
        }

        const markLoaded = () => {
            settlePending();
            figure.classList.remove('is-loading', 'is-error');
            figure.classList.add('is-loaded');
            item.width = img.naturalWidth;
            item.height = img.naturalHeight;
        };

        img.addEventListener('load', markLoaded, { once: true });

        img.addEventListener('error', () => {
            settlePending();
            figure.classList.remove('is-loading');
            figure.classList.add('is-error');
        });

        img.src = item.url;
        if (img.complete && img.naturalWidth > 0) {
            markLoaded();
        }
        btn.appendChild(img);
        mediaEl = img;
    }

    const overlay = document.createElement('figcaption');
    overlay.className = 'gallery-card-overlay';
    overlay.innerHTML = `
        <span class="gallery-card-title">${escapeHTML(item.title)}</span>
        <span class="gallery-card-meta">
            ${item.album ? `<span class="gallery-card-tag">${escapeHTML(item.album)}</span>` : ''}
            ${item.sizeLabel ? `<span>${escapeHTML(item.sizeLabel)}</span>` : ''}
        </span>
    `;

    const errorBox = document.createElement('div');
    errorBox.className = 'gallery-card-error';
    errorBox.innerHTML = `
        <span>failed to load</span>
        <small>${escapeHTML(item.filename)}</small>
    `;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'gallery-retry-btn';
    retryBtn.textContent = 'retry';
    retryBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        figure.classList.remove('is-error');
        figure.classList.add('is-loading');
        const sep = item.url.includes('?') ? '&' : '?';
        mediaEl.src = `${item.url}${sep}t=${Date.now()}`;
        if (item.mediaType === 'video') mediaEl.load();
    });
    errorBox.appendChild(retryBtn);

    btn.addEventListener('click', () => openLightbox(index, btn));

    btn.appendChild(overlay);
    figure.appendChild(btn);
    figure.appendChild(errorBox);

    return figure;
}

function appendNextBatch(targetCount = state.pageSize) {
    if (state.isLoadingMore) return;
    if (state.renderedCount >= state.filteredItems.length) {
        updateSentinelState();
        return;
    }

    state.isLoadingMore = true;
    const end = Math.min(state.renderedCount + targetCount, state.filteredItems.length);

    for (let i = state.renderedCount; i < end; i++) {
        const colIdx = pickShortestColumn();
        const card = createCardElement(state.filteredItems[i], i, colIdx);
        state.columns[colIdx].appendChild(card);
    }

    state.renderedCount = end;
    state.isLoadingMore = false;
    updateSentinelState();
}

function updateSentinelState() {
    const hasMore = state.renderedCount < state.filteredItems.length;
    dom.loader.hidden = !hasMore;
}

function showStateMessage(html) {
    dom.state.innerHTML = html;
    dom.state.hidden = false;
    dom.grid.hidden = true;
    dom.loader.hidden = true;
}

function hideStateMessage() {
    dom.state.hidden = true;
    dom.state.innerHTML = '';
    dom.grid.hidden = false;
}

function renderEmptyBucketState() {
    const webUrl = escapeURL(getBucketWebUrl(state.sourceType, state.repo));
    showStateMessage(`
        <div class="collection-empty-card">
            <p>no images uploaded yet.</p>
            <div class="collection-empty-actions">
                <a class="x-btn primary" href="${webUrl}" target="_blank" rel="noopener noreferrer">open bucket</a>
            </div>
        </div>
    `);
}

function renderGallery({ keepRenderedCount = false } = {}) {
    applySort();

    if (!state.allItems.length) {
        renderEmptyBucketState();
        return;
    }

    hideStateMessage();
    const prevRendered = keepRenderedCount ? Math.max(state.renderedCount, state.pageSize) : state.pageSize;
    resetGrid();
    appendNextBatch(prevRendered);

    // If sentinel is already visible on very tall screens, load another batch smoothly
    requestAnimationFrame(() => {
        if (
            state.renderedCount < state.filteredItems.length &&
            dom.sentinel.getBoundingClientRect().top < window.innerHeight + 400
        ) {
            appendNextBatch(state.pageSize);
        }
    });
}

/* ---- URL Hash Sync ---- */
function setHashImage(path) {
    const url = new URL(window.location.href);
    url.hash = path ? `img=${encodeURIComponent(path)}` : '';
    history.replaceState(null, '', url.pathname + url.search + url.hash);
}

function openFromInitialHash() {
    const match = window.location.hash.match(/^#img=(.+)$/);
    if (!match) return;
    let targetPath;
    try {
        targetPath = decodeURIComponent(match[1]);
    } catch {
        return;
    }
    const idx = state.filteredItems.findIndex(item => item.path === targetPath);
    if (idx !== -1) {
        openLightbox(idx, null);
    }
}

/* ---- Lightbox ---- */
function preloadAdjacent(index) {
    const total = state.filteredItems.length;
    if (total <= 1) return;
    [index + 1, index - 1].forEach((i) => {
        const wrapped = (i + total) % total;
        const item = state.filteredItems[wrapped];
        if (item.mediaType === 'image') {
            const preload = new Image();
            preload.src = item.url;
        }
    });
}

function stopLightboxVideo() {
    dom.lbVideo.pause();
    dom.lbVideo.removeAttribute('src');
    dom.lbVideo.load();
    dom.lbVideo.classList.remove('is-ready');
    dom.lbVideo.hidden = true;
}

function resetZoom() {
    state.isZoomed = false;
    state.panX = 0;
    state.panY = 0;
    dom.lbImg.classList.remove('is-zoomed', 'is-panning');
    dom.lbImg.style.transform = '';
    dom.lbZoom.setAttribute('aria-pressed', 'false');
}

function toggleZoom() {
    if (dom.lbImg.hidden || !dom.lbImg.naturalWidth) return;
    if (state.isZoomed) {
        resetZoom();
    } else {
        state.isZoomed = true;
        state.panX = 0;
        state.panY = 0;
        dom.lbImg.classList.add('is-zoomed');
        dom.lbImg.style.transform = 'translate3d(0px, 0px, 0) scale(2)';
        dom.lbZoom.setAttribute('aria-pressed', 'true');
    }
}

function updateLightboxMeta(item) {
    const parts = [];
    if (item.width && item.height) parts.push(`${item.width} × ${item.height}`);
    if (item.duration) parts.push(formatDuration(item.duration));
    if (item.ext) parts.push(item.ext);
    if (item.sizeLabel) parts.push(item.sizeLabel);
    if (item.dateLabel) parts.push(item.dateLabel);
    dom.lbMeta.textContent = parts.join(' · ');
}

function showLightboxItem(index) {
    const total = state.filteredItems.length;
    if (!total) return;

    const wrapped = ((index % total) + total) % total;
    state.lightboxIndex = wrapped;
    const item = state.filteredItems[wrapped];

    resetZoom();
    stopLightboxVideo();
    dom.lbCounter.textContent = `${wrapped + 1} / ${total}`;
    dom.lbTitle.textContent = item.title;
    dom.lbAlbum.textContent = item.album || '';
    dom.lbAlbum.hidden = !item.album;
    dom.lbOpen.href = item.url;
    dom.lbDownload.href = `${item.url}?download=true`;
    dom.lbDownload.setAttribute('download', item.filename);
    updateLightboxMeta(item);

    dom.lbPrev.hidden = total <= 1;
    dom.lbNext.hidden = total <= 1;
    dom.lbSpinner.hidden = false;

    const currentUrl = item.url;

    if (item.mediaType === 'video') {
        dom.lbZoom.hidden = true;
        dom.lbImg.hidden = true;
        dom.lbImg.removeAttribute('src');
        dom.lbImg.classList.remove('is-ready');

        dom.lbVideo.hidden = false;
        const onVideoReady = () => {
            if (state.filteredItems[state.lightboxIndex]?.url !== currentUrl) return;
            if (dom.lbVideo.videoWidth && dom.lbVideo.videoHeight) {
                item.width = dom.lbVideo.videoWidth;
                item.height = dom.lbVideo.videoHeight;
            }
            if (Number.isFinite(dom.lbVideo.duration) && dom.lbVideo.duration > 0) {
                item.duration = dom.lbVideo.duration;
            }
            updateLightboxMeta(item);
            dom.lbSpinner.hidden = true;
            dom.lbVideo.classList.add('is-ready');
            dom.lbVideo.play().catch(() => {});
        };
        dom.lbVideo.onloadedmetadata = onVideoReady;
        dom.lbVideo.onerror = () => {
            dom.lbSpinner.hidden = true;
        };
        dom.lbVideo.src = currentUrl;
    } else {
        dom.lbZoom.hidden = false;
        dom.lbImg.hidden = false;
        dom.lbImg.classList.remove('is-ready');
        dom.lbImg.alt = item.title;

        const onLightboxReady = () => {
            if (state.filteredItems[state.lightboxIndex]?.url !== currentUrl) return;
            item.width = dom.lbImg.naturalWidth;
            item.height = dom.lbImg.naturalHeight;
            updateLightboxMeta(item);
            dom.lbSpinner.hidden = true;
            dom.lbImg.classList.add('is-ready');
        };
        dom.lbImg.onload = onLightboxReady;
        dom.lbImg.onerror = () => {
            dom.lbSpinner.hidden = true;
        };
        dom.lbImg.src = currentUrl;
        if (dom.lbImg.complete && dom.lbImg.naturalWidth > 0) {
            onLightboxReady();
        }
    }

    setHashImage(item.path);
    preloadAdjacent(wrapped);
}

function openLightbox(index, triggerEl = null) {
    state.lastFocusedEl = triggerEl || document.activeElement;
    dom.lightbox.hidden = false;
    document.body.classList.add('lightbox-open');
    showLightboxItem(index);
    dom.lbClose.focus({ preventScroll: true });

    const item = state.filteredItems[index];
    if (item) trackEvent('collection_view', item.path);
}

function closeLightbox() {
    if (dom.lightbox.hidden) return;
    dom.lightbox.hidden = true;
    document.body.classList.remove('lightbox-open');
    resetZoom();
    stopLightboxVideo();
    dom.lbImg.removeAttribute('src');
    state.lightboxIndex = -1;
    setHashImage('');

    if (state.lastFocusedEl && typeof state.lastFocusedEl.focus === 'function') {
        state.lastFocusedEl.focus({ preventScroll: true });
    }
}

function bindLightboxEvents() {
    dom.lbClose.addEventListener('click', closeLightbox);
    dom.lightbox.querySelector('.lightbox-backdrop').addEventListener('click', closeLightbox);
    dom.lbPrev.addEventListener('click', () => showLightboxItem(state.lightboxIndex - 1));
    dom.lbNext.addEventListener('click', () => showLightboxItem(state.lightboxIndex + 1));
    dom.lbZoom.addEventListener('click', toggleZoom);

    dom.lbCopy.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(window.location.href);
            dom.lbCopy.classList.add('is-copied');
            setTimeout(() => dom.lbCopy.classList.remove('is-copied'), 1400);
        } catch {
            // Fallback silently
        }
    });

    // Click stage background to close
    dom.lbStage.addEventListener('click', (e) => {
        if (e.target === dom.lbStage) closeLightbox();
    });

    // Zoom + drag pan on desktop & swipe on touch
    let dragActive = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let originPanX = 0;
    let originPanY = 0;

    dom.lbImg.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        dragActive = true;
        moved = false;
        startX = e.clientX;
        startY = e.clientY;
        originPanX = state.panX;
        originPanY = state.panY;
        if (state.isZoomed) {
            dom.lbImg.classList.add('is-panning');
            dom.lbImg.setPointerCapture(e.pointerId);
        }
    });

    dom.lbImg.addEventListener('pointermove', (e) => {
        if (!dragActive) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
        if (state.isZoomed) {
            state.panX = originPanX + dx;
            state.panY = originPanY + dy;
            dom.lbImg.style.transform = `translate3d(${state.panX}px, ${state.panY}px, 0) scale(2)`;
        }
    });

    const endPointer = (e) => {
        if (!dragActive) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        dragActive = false;
        dom.lbImg.classList.remove('is-panning');

        if (!state.isZoomed && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            showLightboxItem(state.lightboxIndex + (dx < 0 ? 1 : -1));
            return;
        }
        if (!moved) {
            toggleZoom();
        }
    };

    dom.lbImg.addEventListener('pointerup', endPointer);
    dom.lbImg.addEventListener('pointercancel', () => {
        dragActive = false;
        dom.lbImg.classList.remove('is-panning');
    });

    document.addEventListener('keydown', (e) => {
        if (dom.lightbox.hidden) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            closeLightbox();
        } else if (e.key === 'ArrowRight' || e.key === 'j') {
            e.preventDefault();
            showLightboxItem(state.lightboxIndex + 1);
        } else if (e.key === 'ArrowLeft' || e.key === 'k') {
            e.preventDefault();
            showLightboxItem(state.lightboxIndex - 1);
        } else if (e.key === ' ') {
            e.preventDefault();
            if (!dom.lbVideo.hidden) {
                if (dom.lbVideo.paused) dom.lbVideo.play().catch(() => {});
                else dom.lbVideo.pause();
            } else {
                toggleZoom();
            }
        } else if (e.key === 'z' || e.key === 'Z') {
            e.preventDefault();
            toggleZoom();
        } else if (e.key === 'd' || e.key === 'D') {
            dom.lbDownload.click();
        }
    });
}

/* ---- Scroll UX: Infinite Scroll, Progress Bar, Back-to-Top ---- */
function setupInfiniteScroll() {
    if (state.observer) state.observer.disconnect();
    state.observer = new IntersectionObserver(
        (entries) => {
            if (entries.some(entry => entry.isIntersecting)) {
                appendNextBatch(state.pageSize);
            }
        },
        { rootMargin: '900px 0px' }
    );
    state.observer.observe(dom.sentinel);
}

function setupScrollChrome() {
    let ticking = false;

    const update = () => {
        ticking = false;
        const scrollTop = window.scrollY || document.documentElement.scrollTop;
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const progress = Math.min(1, Math.max(0, scrollTop / maxScroll));

        dom.scrollBar.style.transform = `scaleX(${progress})`;
        dom.topBtn.hidden = scrollTop < 480;
    };

    window.addEventListener('scroll', () => {
        if (!ticking) {
            ticking = true;
            requestAnimationFrame(update);
        }
    }, { passive: true });

    dom.topBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    update();
}

function bindControls() {
    let resizeTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            const nextCols = computeColumnCount(window.innerWidth);
            if (nextCols !== state.columnCount && state.filteredItems.length) {
                renderGallery({ keepRenderedCount: true });
            }
        }, 180);
    });
}

async function loadGallery() {
    if (!state.allItems.length) {
        showStateMessage(`
            <div class="collection-skeleton-grid" aria-hidden="true">
                ${Array.from({ length: 8 }, (_, i) => `<div class="skeleton-tile" style="height:${180 + (i % 3) * 65}px"></div>`).join('')}
            </div>
        `);
    }

    try {
        state.allItems = await fetchBucketEntries();
        renderGallery();
        openFromInitialHash();
    } catch (err) {
        console.error(err);
        showStateMessage(`
            <div class="collection-empty-card">
                <h2>couldn't reach hugging face</h2>
                <p>failed to list images from <code>${escapeHTML(state.repo)}</code>. make sure the bucket is public and refresh.</p>
            </div>
        `);
    }
}

async function init() {
    const config = await initPage('collection');

    const cfg = config.collection || {};
    state.sourceType = cfg.type === 'dataset' ? 'dataset' : 'bucket';
    state.repo = cfg.repo || 'jebin2/images';
    state.pageSize = Number(cfg.page_size) || 32;

    dom.scrollBar = document.getElementById('collection-scroll-bar');
    dom.state = document.getElementById('collection-state');
    dom.grid = document.getElementById('collection-grid');
    dom.sentinel = document.getElementById('collection-sentinel');
    dom.loader = document.getElementById('collection-loader');
    dom.topBtn = document.getElementById('collection-top-btn');

    dom.lightbox = document.getElementById('lightbox');
    dom.lbCounter = document.getElementById('lightbox-counter');
    dom.lbZoom = document.getElementById('lightbox-zoom');
    dom.lbCopy = document.getElementById('lightbox-copy');
    dom.lbDownload = document.getElementById('lightbox-download');
    dom.lbOpen = document.getElementById('lightbox-open');
    dom.lbClose = document.getElementById('lightbox-close');
    dom.lbPrev = document.getElementById('lightbox-prev');
    dom.lbNext = document.getElementById('lightbox-next');
    dom.lbStage = document.getElementById('lightbox-stage');
    dom.lbSpinner = document.getElementById('lightbox-spinner');
    dom.lbImg = document.getElementById('lightbox-img');
    dom.lbVideo = document.getElementById('lightbox-video');
    dom.lbTitle = document.getElementById('lightbox-title');
    dom.lbAlbum = document.getElementById('lightbox-album');
    dom.lbMeta = document.getElementById('lightbox-meta');

    bindControls();
    bindLightboxEvents();
    setupInfiniteScroll();
    setupScrollChrome();

    await loadGallery();
}

init();
