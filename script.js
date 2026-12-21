const IMG_BASE = 'https://www.torn.com/images/v2/christmas_town/library/';
const WORKER_MAPS_URL = 'https://ctownmaps.deviyl.workers.dev/maps';
const POLL_INTERVAL_MS = 60000;
const TILE_SIZE = 30;

const viewport = document.getElementById('viewport');
const canvas = document.getElementById('world-canvas');
const layerBase = document.getElementById('layer-base');
const layerTop = document.getElementById('layer-top');
const statsEl = document.getElementById('stats');
const coordsEl = document.getElementById('coords');
const mapSelect = document.getElementById('map-select');
const fileUpload = document.getElementById('file-upload');
const btnReset = document.getElementById('btn-reset');

let scale = 1;
let panX = 0;
let panY = 0;
let isDragging = false;
let startX = 0;
let startY = 0;
let originOffsetX = 0;
let originOffsetY = 0;
let contentWidth = 0;
let contentHeight = 0;

let activeSlug = 'christmas_town';
let activeSignature = '';
let localMode = false;
let pollTimer = null;

function updateTransform() {
    canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
}

function centerView() {
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    if (contentWidth === 0 || contentHeight === 0) return;

    scale = Math.min(vw / contentWidth, vh / contentHeight, 1) * 0.9;
    panX = (vw - contentWidth * scale) / 2;
    panY = (vh - contentHeight * scale) / 2;
    updateTransform();
}

function computeSignature(objects) {
    if (!Array.isArray(objects)) return '';
    const keys = objects.map(o => `${o.x}|${o.y}|${o.w}|${o.h}|${o.t}|${o.s}`).sort();
    return `${keys.length}:${keys.join(',')}`;
}

function renderMap(objects, { resetView = true, prefix = '' } = {}) {
    layerBase.innerHTML = '';
    layerTop.innerHTML = '';

    if (!Array.isArray(objects) || objects.length === 0) {
        statsEl.textContent = `${prefix}No objects found in JSON.`;
        contentWidth = 0;
        contentHeight = 0;
        activeSignature = '0:';
        return;
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    objects.forEach(o => {
        if (o.x < minX) minX = o.x;
        if (o.x + o.w > maxX) maxX = o.x + o.w;
        if (o.y < minY) minY = o.y;
        if (o.y + o.h > maxY) maxY = o.y + o.h;
    });

    originOffsetX = minX;
    originOffsetY = minY;
    contentWidth = maxX - minX;
    contentHeight = maxY - minY;

    const baseFrag = document.createDocumentFragment();
    const topFrag = document.createDocumentFragment();

    objects.forEach(o => {
        const div = document.createElement('div');
        div.className = 'ct-tile';
        div.style.left = `${o.x - minX}px`;
        div.style.top = `${o.y - minY}px`;
        div.style.width = `${o.w}px`;
        div.style.height = `${o.h}px`;

        const img = document.createElement('img');
        img.src = o.s.startsWith('http') || o.s.startsWith('/')
            ? (o.s.startsWith('/') ? `https://www.torn.com${o.s}` : o.s)
            : `${IMG_BASE}${encodeURI(o.s)}`;
        img.loading = 'lazy';
        img.draggable = false;

        div.appendChild(img);
        if (o.t === 1) topFrag.appendChild(div);
        else baseFrag.appendChild(div);
    });

    layerBase.appendChild(baseFrag);
    layerTop.appendChild(topFrag);

    activeSignature = computeSignature(objects);
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    statsEl.textContent = `${prefix}${objects.length} objects | ${Math.round(contentWidth / TILE_SIZE)}×${Math.round(contentHeight / TILE_SIZE)} tiles | updated ${stamp}`;

    if (resetView) centerView();
}

async function loadMapBySlug(slug, { silent = false } = {}) {
    if (localMode) return;
    const isSameMap = slug === activeSlug && activeSignature !== '';
    activeSlug = slug;

    if (!silent || !isSameMap) {
        statsEl.textContent = `Loading maps/${slug}.json...`;
    }

    try {
        const res = await fetch(`./maps/${slug}.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const nextSig = computeSignature(data);

        if (isSameMap && nextSig === activeSignature) {
            return;
        }

        renderMap(data, { resetView: !isSameMap });
    } catch (err) {
        if (!silent) {
            statsEl.textContent = `Could not load maps/${slug}.json (${err.message}).`;
        }
    }
}

async function refreshDropdownList() {
    let slugs = ['christmas_town', 'torzen_chests'];
    try {
        const res = await fetch(`${WORKER_MAPS_URL}?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
            const payload = await res.json();
            if (Array.isArray(payload.maps) && payload.maps.length > 0) {
                slugs = payload.maps;
            }
        }
    } catch (_) {
        // Keep existing options if Worker is unreachable
    }

    const currentSelection = mapSelect.value || activeSlug;
    mapSelect.innerHTML = '';
    slugs.forEach(slug => {
        const opt = document.createElement('option');
        opt.value = slug;
        opt.textContent = slug.replace(/_/g, ' ');
        mapSelect.appendChild(opt);
    });

    if (slugs.includes(currentSelection)) {
        mapSelect.value = currentSelection;
    }
    return slugs;
}

async function initMapDropdown() {
    const slugs = await refreshDropdownList();
    const params = new URLSearchParams(location.search);
    const requested = params.get('map');
    const initial = requested && slugs.includes(requested) ? requested : slugs[0];

    mapSelect.value = initial;
    activeSlug = initial;
    await loadMapBySlug(initial, { silent: false });
    startPolling();
}

function startPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
        if (localMode || document.hidden) return;
        await refreshDropdownList();
        await loadMapBySlug(mapSelect.value || activeSlug, { silent: true });
    }, POLL_INTERVAL_MS);
}

// Pan & Zoom Events
viewport.addEventListener('mousedown', e => {
    isDragging = true;
    startX = e.clientX - panX;
    startY = e.clientY - panY;
});

window.addEventListener('mousemove', e => {
    const rect = viewport.getBoundingClientRect();
    const mx = (e.clientX - rect.left - panX) / scale + originOffsetX;
    const my = (e.clientY - rect.top - panY) / scale + originOffsetY;
    const tx = Math.floor(mx / TILE_SIZE);
    const ty = Math.floor(-my / TILE_SIZE);
    coordsEl.textContent = `X: ${tx}, Y: ${ty}`;

    if (!isDragging) return;
    panX = e.clientX - startX;
    panY = e.clientY - startY;
    updateTransform();
});

window.addEventListener('mouseup', () => {
    isDragging = false;
});

viewport.addEventListener('wheel', e => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
    const newScale = Math.min(Math.max(scale * zoomFactor, 0.1), 4);

    const rect = viewport.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    panX = mx - (mx - panX) * (newScale / scale);
    panY = my - (my - panY) * (newScale / scale);
    scale = newScale;
    updateTransform();
}, { passive: false });

mapSelect.addEventListener('change', () => {
    localMode = false;
    activeSignature = '';
    const slug = mapSelect.value;
    const url = new URL(location.href);
    url.searchParams.set('map', slug);
    history.replaceState(null, '', url);
    loadMapBySlug(slug, { silent: false });
});

btnReset.addEventListener('click', centerView);

fileUpload.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
        try {
            localMode = true;
            renderMap(JSON.parse(ev.target.result), { resetView: true, prefix: `Local (${file.name}): ` });
        } catch (err) {
            statsEl.textContent = 'Invalid JSON file.';
        }
    };
    reader.readAsText(file);
    e.target.value = '';
});

initMapDropdown();
