const IMG_BASE = 'https://www.torn.com/images/v2/christmas_town/library/';
const WORKER_MAPS_URL = 'https://ctownmaps.deviyl.workers.dev/maps';
const CONTRIBUTOR_MIN_BLOCKS = 10000;
const POLL_INTERVAL_MS = 60000;
const TILE_SIZE = 30;

const viewport = document.getElementById('viewport');
const canvas = document.getElementById('world-canvas');
const layerBase = document.getElementById('layer-base');
const layerTop = document.getElementById('layer-top');
const statsEl = document.getElementById('stats');
const coordsEl = document.getElementById('coords');
const mapSelect = document.getElementById('map-select');
const btnReset = document.getElementById('btn-reset');
const btnContributors = document.getElementById('btn-contributors');
const modal = document.getElementById('contributors-modal');
const modalTitle = document.getElementById('contributors-title');
const btnCloseModal = document.getElementById('btn-close-modal');
const contributorsList = document.getElementById('contributors-list');

let scale = 1, panX = 0, panY = 0;
let isDragging = false, startX = 0, startY = 0;
let originOffsetX = 0, originOffsetY = 0, contentWidth = 0, contentHeight = 0;
let activeSlug = 'christmas_town', activeSignature = '', pollTimer = null;
let activeContributors = {};

const updateTransform = () => { canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`; };

function centerView() {
    const vw = viewport.clientWidth, vh = viewport.clientHeight;
    if (!contentWidth || !contentHeight) return;
    scale = Math.min(vw / contentWidth, vh / contentHeight, 1) * 0.9;
    panX = (vw - contentWidth * scale) / 2;
    panY = (vh - contentHeight * scale) / 2;
    updateTransform();
}

function normalizeMapPayload(payload) {
    if (Array.isArray(payload)) {
        const firstContrib = payload[0] && !Array.isArray(payload[0]) && payload[0].contributors && typeof payload[0].contributors === 'object'
            ? payload[0].contributors
            : {};
        const objects = payload.filter(o => o && typeof o.x === 'number' && typeof o.y === 'number' && o.s);
        return { contributors: firstContrib, objects };
    }
    if (payload && typeof payload === 'object') {
        return {
            contributors: payload.contributors && typeof payload.contributors === 'object' ? payload.contributors : {},
            objects: Array.isArray(payload.objects) ? payload.objects : []
        };
    }
    return { contributors: {}, objects: [] };
}

const computeSignature = objects => Array.isArray(objects)
    ? `${objects.length}:${objects.map(o => `${o.x}|${o.y}|${o.w}|${o.h}|${o.t}|${o.s}`).sort().join(',')}`
    : '';

function renderContributorsModal() {
    const label = (mapSelect.value || activeSlug).replace(/_/g, ' ');
    modalTitle.textContent = `Map Contributors — ${label}`;
    contributorsList.innerHTML = '';

    const entries = Object.entries(activeContributors || {})
        .map(([id, info]) => ({
            id,
            username: info && info.username ? String(info.username) : id,
            blocks: Number(info && info.blocks) || 0
        }))
        .filter(c => c.blocks > CONTRIBUTOR_MIN_BLOCKS)
        .sort((a, b) => b.blocks - a.blocks);

    if (entries.length === 0) {
        const li = document.createElement('li');
        const formattedThreshold = CONTRIBUTOR_MIN_BLOCKS.toLocaleString();
        li.textContent = `No contributors above ${formattedThreshold} blocks yet.`;
        contributorsList.appendChild(li);
        return;
    }

    entries.forEach(c => {
        const li = document.createElement('li');

        const link = document.createElement('a');
        link.className = 'contributor-link';
        link.href = `https://www.torn.com/profiles.php?XID=${encodeURIComponent(c.id)}`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = c.username;

        const meta = document.createElement('span');
        meta.className = 'contributor-meta';
        meta.textContent = `[${c.id}]`;
        link.appendChild(meta);

        const right = document.createElement('span');
        right.className = 'contributor-blocks';
        right.textContent = `${c.blocks.toLocaleString()} blocks`;

        li.append(link, right);
        contributorsList.appendChild(li);
    });
}

function renderMap(payload, { resetView = true } = {}) {
    const { contributors, objects } = normalizeMapPayload(payload);
    activeContributors = contributors;

    layerBase.innerHTML = '';
    layerTop.innerHTML = '';

    if (objects.length === 0) {
        statsEl.textContent = 'No objects found in JSON.';
        contentWidth = contentHeight = 0;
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
        div.style.cssText = `left:${o.x - minX}px;top:${o.y - minY}px;width:${o.w}px;height:${o.h}px;`;

        const img = document.createElement('img');
        img.src = o.s.startsWith('http') ? o.s : o.s.startsWith('/') ? `https://www.torn.com${o.s}` : `${IMG_BASE}${encodeURI(o.s)}`;
        img.loading = 'lazy';
        img.draggable = false;

        div.appendChild(img);
        (o.t === 1 ? topFrag : baseFrag).appendChild(div);
    });

    layerBase.appendChild(baseFrag);
    layerTop.appendChild(topFrag);

    activeSignature = computeSignature(objects);
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    statsEl.textContent = `${objects.length} objects | ${Math.round(contentWidth / TILE_SIZE)}×${Math.round(contentHeight / TILE_SIZE)} tiles | updated ${stamp}`;
    if (resetView) centerView();
}

async function loadMapBySlug(slug, { silent = false } = {}) {
    const isSameMap = slug === activeSlug && activeSignature !== '';
    activeSlug = slug;
    if (!silent || !isSameMap) statsEl.textContent = `Loading maps/${slug}.json...`;

    try {
        const res = await fetch(`./maps/${slug}.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = await res.json();
        const { objects } = normalizeMapPayload(payload);
        if (isSameMap && computeSignature(objects) === activeSignature) return;
        renderMap(payload, { resetView: !isSameMap });
    } catch (err) {
        if (!silent) statsEl.textContent = `Could not load maps/${slug}.json (${err.message}).`;
    }
}

async function refreshDropdownList() {
    let slugs = ['christmas_town', 'torzen_chests'];
    try {
        const res = await fetch(`${WORKER_MAPS_URL}?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
            const payload = await res.json();
            if (Array.isArray(payload.maps) && payload.maps.length > 0) slugs = payload.maps;
        }
    } catch (_) {}

    const currentSelection = mapSelect.value || activeSlug;
    mapSelect.innerHTML = '';
    slugs.forEach(slug => {
        const opt = document.createElement('option');
        opt.value = slug;
        opt.textContent = slug.replace(/_/g, ' ');
        mapSelect.appendChild(opt);
    });
    if (slugs.includes(currentSelection)) mapSelect.value = currentSelection;
    return slugs;
}

async function init() {
    const slugs = await refreshDropdownList();
    const requested = new URLSearchParams(location.search).get('map');
    const initial = requested && slugs.includes(requested) ? requested : slugs[0];

    mapSelect.value = initial;
    activeSlug = initial;
    await loadMapBySlug(initial);

    pollTimer = setInterval(async () => {
        if (document.hidden) return;
        await refreshDropdownList();
        await loadMapBySlug(mapSelect.value || activeSlug, { silent: true });
    }, POLL_INTERVAL_MS);
}

viewport.addEventListener('mousedown', e => { isDragging = true; startX = e.clientX - panX; startY = e.clientY - panY; });
window.addEventListener('mouseup', () => { isDragging = false; });
window.addEventListener('mousemove', e => {
    const rect = viewport.getBoundingClientRect();
    const mx = (e.clientX - rect.left - panX) / scale + originOffsetX;
    const my = (e.clientY - rect.top - panY) / scale + originOffsetY;
    coordsEl.textContent = `X: ${Math.floor(mx / TILE_SIZE)}, Y: ${Math.floor(-my / TILE_SIZE)}`;
    if (!isDragging) return;
    panX = e.clientX - startX;
    panY = e.clientY - startY;
    updateTransform();
});

viewport.addEventListener('wheel', e => {
    e.preventDefault();
    const newScale = Math.min(Math.max(scale * (e.deltaY < 0 ? 1.12 : 0.89), 0.1), 4);
    const rect = viewport.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    panX = mx - (mx - panX) * (newScale / scale);
    panY = my - (my - panY) * (newScale / scale);
    scale = newScale;
    updateTransform();
}, { passive: false });

mapSelect.addEventListener('change', () => {
    activeSignature = '';
    const slug = mapSelect.value;
    const url = new URL(location.href);
    url.searchParams.set('map', slug);
    history.replaceState(null, '', url);
    loadMapBySlug(slug);
});

btnReset.addEventListener('click', centerView);
btnContributors.addEventListener('click', () => {
    renderContributorsModal();
    modal.classList.remove('hidden');
});
btnCloseModal.addEventListener('click', () => modal.classList.add('hidden'));
modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });
window.addEventListener('keydown', e => { if (e.key === 'Escape') modal.classList.add('hidden'); });

init();
