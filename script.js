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

const updateTransform = () => { canvas.style.setProperty('--zoom', scale); canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`; };

// Your position, sent once a second by the userscript.
const userMarker = document.getElementById('user-marker');
let userPos = null, following = false;

function placeUser() {
    userMarker.hidden = !userPos || userPos.slug !== activeSlug || !contentWidth;
    if (userMarker.hidden) return;
    userMarker.style.left = `${userPos.x * TILE_SIZE - originOffsetX}px`;
    userMarker.style.top = `${-(userPos.y + 1) * TILE_SIZE - originOffsetY}px`;
    userMarker.dataset.gender = userPos.gender || '';
    if (following) centerOnUser();
}

function centerOnUser() {
    if (userMarker.hidden) return;
    panX = viewport.clientWidth / 2 - (parseFloat(userMarker.style.left) + TILE_SIZE / 2) * scale;
    panY = viewport.clientHeight / 2 - (parseFloat(userMarker.style.top) + TILE_SIZE / 2) * scale;
    updateTransform();
}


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
    if (payload && Array.isArray(payload.tiles)) {
        const objects = payload.objects.map(([x, y, i]) => {
            const [s, w, h, t] = payload.tiles[i];
            return { x: Math.round(x * TILE_SIZE), y: Math.round(y * TILE_SIZE), w, h, t, s };
        });
        return { contributors: payload.contributors || {}, objects };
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
    rendered = [];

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
        rendered.push({ o, div });
        (o.t === 1 ? topFrag : baseFrag).appendChild(div);
    });

    layerBase.appendChild(baseFrag);
    layerTop.appendChild(topFrag);

    activeSignature = computeSignature(objects);
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    statsEl.textContent = `${objects.length} objects | ${Math.round(contentWidth / TILE_SIZE)}×${Math.round(contentHeight / TILE_SIZE)} tiles | updated ${stamp}`;
    drawPaint();
    placeUser();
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
        if (document.hidden || painted.size) return; // keep drawings in place
        await refreshDropdownList();
        await loadMapBySlug(mapSelect.value || activeSlug, { silent: true });
    }, POLL_INTERVAL_MS);
}

// Painting: cells are "tileX,tileY" in the same space as object positions.
const layerPaint = document.getElementById('layer-paint');
const btnDraw = document.getElementById('btn-draw');
const btnClear = document.getElementById('btn-clear');
const btnAdmin = document.getElementById('btn-admin');
const adminDialog = document.getElementById('admin-dialog');
const btnErase = document.getElementById('btn-erase');
const painted = new Map(); // key -> highlight element
let rendered = [], paintMode = null, lastCell = null;

function addPaintCell(key) {
    const [x, y] = key.split(',').map(Number);
    const div = document.createElement('div');
    div.className = 'paint-cell';
    div.style.cssText = `left:${x * TILE_SIZE - originOffsetX}px;top:${y * TILE_SIZE - originOffsetY}px;`;
    layerPaint.appendChild(div);
    painted.set(key, div);
}

const btnSmaller = document.getElementById('btn-smaller');
const btnBigger = document.getElementById('btn-bigger');
const MAX_BRUSH = 15;
let brushSize = 3; // tiles per side, always odd so it stays centred

function changeBrush(step) {
    brushSize = Math.min(Math.max(brushSize + step, 1), MAX_BRUSH);
    btnSmaller.disabled = brushSize === 1;
    btnBigger.disabled = brushSize === MAX_BRUSH;
    btnSmaller.title = btnBigger.title = `Brush: ${brushSize}×${brushSize} tiles`;
    statsEl.textContent = `Brush: ${brushSize}×${brushSize} tiles`;
}
btnSmaller.addEventListener('click', () => changeBrush(-2));
btnBigger.addEventListener('click', () => changeBrush(2));

function setPaintMode(mode) {
    btnSmaller.hidden = btnBigger.hidden = !mode;
    paintMode = mode;
    btnDraw.classList.toggle('active', mode === 'draw');
    btnErase.classList.toggle('active', mode === 'erase');
    viewport.classList.toggle('drawing', !!mode);
}

function updatePaintUi() {
    btnErase.hidden = btnClear.hidden = btnAdmin.hidden = !painted.size;
    if (!painted.size && paintMode === 'erase') setPaintMode('draw');
}

function drawPaint() {
    layerPaint.innerHTML = '';
    [...painted.keys()].forEach(addPaintCell);
    updatePaintUi();
}

function clearPaint() {
    painted.clear();
    rendered.forEach(r => r.div.classList.remove('doomed'));
    drawPaint();
}

function paintAt(e) {
    const rect = viewport.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left - panX) / scale + originOffsetX) / TILE_SIZE);
    const y = Math.floor(((e.clientY - rect.top - panY) / scale + originOffsetY) / TILE_SIZE);
    const [fromX, fromY] = lastCell || [x, y];
    const steps = Math.max(Math.abs(x - fromX), Math.abs(y - fromY), 1);
    for (let i = 0; i <= steps; i++) { // fill gaps left by fast mouse moves
        const cx = Math.round(fromX + (x - fromX) * i / steps);
        const cy = Math.round(fromY + (y - fromY) * i / steps);
        const half = (brushSize - 1) / 2;
        for (let dx = -half; dx <= half; dx++) {
            for (let dy = -half; dy <= half; dy++) {
                const key = `${cx + dx},${cy + dy}`;
                if (paintMode === 'erase') { painted.get(key)?.remove(); painted.delete(key); }
                else if (!painted.has(key)) addPaintCell(key);
            }
        }
    }
    lastCell = [x, y];
    updatePaintUi();
}

btnDraw.addEventListener('click', () => setPaintMode(paintMode === 'draw' ? null : 'draw'));
btnErase.addEventListener('click', () => setPaintMode(paintMode === 'erase' ? null : 'erase'));
btnClear.addEventListener('click', clearPaint);

btnAdmin.addEventListener('click', () => {
    const doomed = rendered.filter(({ o }) => {
        for (let x = Math.floor(o.x / TILE_SIZE); x * TILE_SIZE < o.x + o.w; x++)
            for (let y = Math.floor(o.y / TILE_SIZE); y * TILE_SIZE < o.y + o.h; y++)
                if (painted.has(`${x},${y}`)) return true;
        return false;
    });
    doomed.forEach(r => r.div.classList.add('doomed'));
    document.getElementById('admin-summary').textContent = `Delete ${doomed.length} objects (outlined in red)?`;
    document.getElementById('admin-password').value = '';
    adminDialog.returnValue = '';
    adminDialog.showModal();
});

adminDialog.addEventListener('close', async () => {
    if (adminDialog.returnValue !== 'delete') {
        rendered.forEach(r => r.div.classList.remove('doomed'));
        return;
    }
    const slug = activeSlug;
    statsEl.textContent = 'Deleting...';
    try {
        const res = await fetch(WORKER_MAPS_URL.replace(/maps$/, 'delete'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ map: slug, password: document.getElementById('admin-password').value, cells: [...painted.keys()].map(k => k.split(',').map(Number)) })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        rendered.filter(r => r.div.classList.contains('doomed')).forEach(r => r.div.remove());
        clearPaint();
        statsEl.textContent = 'Deleted. The site catches up in a minute or two.';
    } catch (err) {
        statsEl.textContent = `Delete failed: ${err.message}`;
    }
});

viewport.addEventListener('mousedown', e => {
    if (paintMode && e.button === 0) { e.preventDefault(); lastCell = null; paintAt(e); return; }
    e.preventDefault(); isDragging = true; startX = e.clientX - panX; startY = e.clientY - panY; });
window.addEventListener('mouseup', () => { isDragging = false; lastCell = null; });
window.addEventListener('mousemove', e => { if (lastCell && e.buttons & 1) paintAt(e); });
viewport.addEventListener('contextmenu', e => { if (paintMode) e.preventDefault(); });
window.addEventListener('mousemove', e => {
    const rect = viewport.getBoundingClientRect();
    const mx = (e.clientX - rect.left - panX) / scale + originOffsetX;
    const my = (e.clientY - rect.top - panY) / scale + originOffsetY;
    coordsEl.textContent = `X: ${Math.floor(mx / TILE_SIZE)}, Y: ${Math.floor(-my / TILE_SIZE)}`;
    if (!isDragging) return;
    if (following) setFollow(false); // manual panning takes over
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
    if (following) centerOnUser();
}, { passive: false });

mapSelect.addEventListener('change', () => {
    clearPaint();
    activeSignature = '';
    const slug = mapSelect.value;
    const url = new URL(location.href);
    url.searchParams.set('map', slug);
    history.replaceState(null, '', url);
    loadMapBySlug(slug);
});

btnReset.addEventListener('click', () => { setFollow(false); centerView(); });
btnContributors.addEventListener('click', () => {
    renderContributorsModal();
    modal.classList.remove('hidden');
});
btnCloseModal.addEventListener('click', () => modal.classList.add('hidden'));
modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });
window.addEventListener('keydown', e => { if (e.key === 'Escape') modal.classList.add('hidden'); });

init();

// Toolbar status for the "you are here" marker. Click it to jump to yourself.
const youStatus = document.createElement('button');
youStatus.className = 'btn';
youStatus.textContent = 'You: userscript not detected';
coordsEl.before(youStatus);

setInterval(() => {
    const shared = document.documentElement.getAttribute('data-ct-position');
    if (shared === null) return; // userscript not running on this page
    userPos = JSON.parse(shared);
    placeUser();
    if (!userPos) youStatus.textContent = 'You: waiting for Torn';
    else if (userPos.slug !== activeSlug) youStatus.textContent = `You: on ${userPos.slug.replace(/_/g, ' ')}`;
    else youStatus.textContent = `You: ${userPos.x}, ${userPos.y}`;
}, 1000);

function setFollow(on) {
    following = on;
    youStatus.classList.toggle('active', on);
    youStatus.title = on ? 'Following you. Click or drag the map to stop.' : 'Click to follow your icon';
}
setFollow(false);

youStatus.addEventListener('click', () => {
    if (following) return setFollow(false);
    if (userMarker.hidden) return;
    setFollow(true);
    scale = Math.max(scale, 1); // zoom in if the map is far out
    centerOnUser();
});
