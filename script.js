const IMG_BASE = 'https://www.torn.com/images/v2/christmas_town/library/';
const WORKER_MAPS_URL = 'https://ctownmaps.deviyl.workers.dev/maps';
const CONTRIBUTOR_MIN_BLOCKS = 500;
const POLL_INTERVAL_MS = 60000;
const TILE_SIZE = 30;

const viewport = document.getElementById('viewport');
const canvas = document.getElementById('world-canvas');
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
let activeSlug = 'christmas_town', pollTimer = null;
let activeContributors = {};

const updateTransform = () => { requestDraw(); canvas.style.setProperty('--zoom', scale); canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`; };

const CHUNK = 960;
const LODS = [0.125, 0.25, 0.5, 1];
const MAX_CACHE_PIXELS = 40e6;
const tiles = new Map(), chunkIndex = new Map(), bitmaps = new Map(), images = new Map(), doomed = new Set();
let drawPending = false;
const mapCanvas = document.createElement('canvas');
mapCanvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;';
viewport.prepend(mapCanvas);
const mapContext = mapCanvas.getContext('2d');
new ResizeObserver(() => requestDraw()).observe(viewport);

const imageUrl = s => s.startsWith('http') ? s : s.startsWith('/') ? `https://www.torn.com${s}` : `${IMG_BASE}${encodeURI(s)}`;

function loadImage(url) {
    let entry = images.get(url);
    if (!entry) {
        const img = new Image();
        entry = { img, done: false };
        entry.ready = new Promise(resolve => { img.onload = img.onerror = () => { entry.done = true; resolve(); }; });
        img.src = url;
        images.set(url, entry);
    }
    return entry;
}

function forChunks(o, action) {
    for (let x = Math.floor(o.x / CHUNK); x * CHUNK < o.x + o.w; x++)
        for (let y = Math.floor(o.y / CHUNK); y * CHUNK < o.y + o.h; y++)
            action(`${x},${y}`);
}

function setObjects(next) {
    const signature = list => list.map(o => `${o.x}|${o.y}|${o.w}|${o.h}|${o.t}|${o.s}`).join();
    const before = new Map([...chunkIndex].map(([chunk, list]) => [chunk, signature(list)]));
    const entries = [...next];
    tiles.clear();
    chunkIndex.clear();
    entries.forEach(([key, o]) => tiles.set(key, o));
    entries.map(entry => entry[1]).sort((a, b) => a.t - b.t).forEach(o => forChunks(o, chunk => {
        if (!chunkIndex.has(chunk)) chunkIndex.set(chunk, []);
        chunkIndex.get(chunk).push(o);
    }));
    new Set([...before.keys(), ...chunkIndex.keys()]).forEach(chunk => {
        if (before.get(chunk) !== signature(chunkIndex.get(chunk) || [])) LODS.forEach(lod => bitmaps.delete(`${chunk}|${lod}`));
    });
    requestDraw();
}

function buildBitmap(chunk, x, y, lod) {
    const bitmap = document.createElement('canvas');
    bitmap.width = bitmap.height = CHUNK * lod;
    const context = bitmap.getContext('2d');
    context.setTransform(lod, 0, 0, lod, -x * CHUNK * lod, -y * CHUNK * lod);
    chunkIndex.get(chunk).forEach(o => {
        const { img } = loadImage(imageUrl(o.s));
        if (img.naturalWidth) context.drawImage(img, o.x, o.y, o.w, o.h);
    });
    bitmaps.set(`${chunk}|${lod}`, bitmap);
    return bitmap;
}

function requestDraw() {
    if (drawPending) return;
    drawPending = true;
    requestAnimationFrame(draw);
}

function draw() {
    drawPending = false;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(viewport.clientWidth * ratio), height = Math.round(viewport.clientHeight * ratio);
    if (mapCanvas.width !== width || mapCanvas.height !== height) {
        mapCanvas.width = width;
        mapCanvas.height = height;
    }
    mapContext.clearRect(0, 0, width, height);
    if (!tiles.size) return;

    const lod = LODS.find(value => value >= scale * ratio) || 1;
    const screenX = world => Math.round((panX + (world - originOffsetX) * scale) * ratio);
    const screenY = world => Math.round((panY + (world - originOffsetY) * scale) * ratio);
    const first = (pan, origin) => Math.floor((origin - pan / scale) / CHUNK);
    const last = (pan, origin, size) => Math.floor((origin + (size - pan) / scale) / CHUNK);
    const started = performance.now();
    const used = new Set();
    let unfinished = false;

    for (let x = first(panX, originOffsetX); x <= last(panX, originOffsetX, viewport.clientWidth); x++) {
        for (let y = first(panY, originOffsetY); y <= last(panY, originOffsetY, viewport.clientHeight); y++) {
            const chunk = `${x},${y}`;
            if (!chunkIndex.has(chunk)) continue;
            const key = `${chunk}|${lod}`;
            let bitmap = bitmaps.get(key);
            if (bitmap) {
                bitmaps.delete(key);
                bitmaps.set(key, bitmap);
            } else if (performance.now() - started < 24) {
                bitmap = buildBitmap(chunk, x, y, lod);
            } else {
                unfinished = true;
                bitmap = LODS.map(value => bitmaps.get(`${chunk}|${value}`)).find(Boolean);
            }
            used.add(key);
            if (!bitmap) continue;
            const left = screenX(x * CHUNK), top = screenY(y * CHUNK);
            mapContext.drawImage(bitmap, left, top, screenX((x + 1) * CHUNK) - left, screenY((y + 1) * CHUNK) - top);
        }
    }

    mapContext.strokeStyle = '#ff2d55';
    mapContext.lineWidth = 2 * ratio;
    doomed.forEach(key => {
        const o = tiles.get(key);
        if (o) mapContext.strokeRect(screenX(o.x), screenY(o.y), o.w * scale * ratio, o.h * scale * ratio);
    });

    let pixels = 0;
    bitmaps.forEach(bitmap => { pixels += bitmap.width * bitmap.height; });
    for (const [key, bitmap] of bitmaps) {
        if (pixels <= MAX_CACHE_PIXELS) break;
        if (used.has(key)) continue;
        bitmaps.delete(key);
        pixels -= bitmap.width * bitmap.height;
    }
    if (unfinished) requestDraw();
}

const userMarker = document.getElementById('user-marker');
let userPos = null, following = false;

const giftLayer = document.createElement('div');
giftLayer.id = 'layer-gifts';
canvas.appendChild(giftLayer);
let giftsShown = '';

const CHEST_KINDS = { 1: 'gold', 2: 'silver', 3: 'bronze' };
const SANTA_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -3 23 23" fill="#FA5B27" stroke="black" stroke-width="1"><path d="M10.47,2.19C9,2,8.19,2.7,7.24,3.4c0-.11-.2.07-.28.05s0-.1,0-.12a3.19,3.19,0,0,0,.91-1.46A.77.77,0,0,0,7,1.13a.85.85,0,0,0-.5.16A2.05,2.05,0,0,0,5.51,0c-.65-.2-1.6.34-2.17,1.29l-.26.45c-.28.06-.48.16-.48.27s.25.24.59.29a2.29,2.29,0,0,0-.07.28,2.18,2.18,0,0,0-.35.57h0c-.13,0-.19.24-.13.47a2.94,2.94,0,0,0-.05.51s0,.09,0,.14A3.83,3.83,0,0,0,.72,5.38a2.89,2.89,0,0,0-.61.89c-.42,1,.49,1.42,1.12,1.31h0c.48-.09.89,0,.93.16s.14.69.17,1c0,0,0,0,0,.08a.8.8,0,0,1,0,.23s0,0,0,0h0a.59.59,0,0,1-.29.3c-.47.29-1.1.77-1.14,1.32,0,.8.39,1.35,2.56,1.51.16.74.25,1.72.31,2.06-2,.16-2.7.08-2.36,1.26.2.68,1.63.54,2.53.19s1-.65,1-.85V12.24h.19v2.62c0,.2,0,.46,1,.85s2.29.49,2.5-.19c.34-1.18-.34-1.1-2.34-1.26.06-.34.16-1.33.31-2.08C9.37,12,9.28,11,8.94,9.75a4.62,4.62,0,0,1-.19-.47c0-.58-.06-.8-.06-1.23V7.92a3.15,3.15,0,0,0,.94.25c2.49.3,4.1-1.26,4.29-2.5S13,2.5,10.47,2.19Z"/></svg>`;
const GRINCH_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -3 23 23" fill="#327f68" stroke="black" stroke-width="1"><path d="M11.26,12c.1.6-.25.49-.41.33a13.64,13.64,0,0,0-1.13-.91c-.56-.43-.59-.76-.59-.76.31-.16.14-.38.09-.47A.29.29,0,0,0,9,10c-.15,0-.21-.39-.23-.69s.08-2.08,0-2.28A5.88,5.88,0,0,0,8.52,6c-.14-.22-.5-.2-.87-.23a2.28,2.28,0,0,1-.75-.23L7.35,5c.6,1,1.7-.26,1.7-.26l.14-.07c.78,0,.65-.35.7-.62a.29.29,0,0,0-.17-.35c.12-.14.21,0,.4.2s.14,1.1.14,1.1a1,1,0,0,0,.16-.28.51.51,0,0,0,.12.24,1.31,1.31,0,0,1,.12.47,1.47,1.47,0,0,0-.05-.76A2.38,2.38,0,0,1,10.75,4a1.6,1.6,0,0,0,.64.75,5.61,5.61,0,0,1,.61.44c-.06-.21-.2-.28-.5-.54s-.33-.41-.33-.41a.86.86,0,0,0,.77.17c-.73-.15-.79-.54-.79-.54a.67.67,0,0,0,.54-.23.62.62,0,0,1-.76,0,1,1,0,0,0-1.41-.55c.11-.53-.12-.6-.12-.6A5,5,0,0,0,8.92.62C8.8.36,8.74.05,8.52,0S8,.29,8,.29a1.3,1.3,0,0,0-.81.37.7.7,0,0,0-.76.3c-.11.1-.29.31-.29.31-.38-.08-.35.25-.35.25-1.4-.1-1.53.33-1.53.33A3.4,3.4,0,0,1,3.69,2a2.66,2.66,0,0,0-1.32.37,3.45,3.45,0,0,0-.53,1.39A.43.43,0,0,0,1.67,4l-.07.05L1.45,4l0-.52L1.32,4C1,3.22.65,3.18.65,3.18a1,1,0,0,1,.42,1C.65,3.28.31,3.23.31,3.23A1.56,1.56,0,0,1,.92,4.35,2.2,2.2,0,0,0,0,3.89a2.31,2.31,0,0,1,1.1,1l.11.31.09.07h.18l.12.14h.33l.1,0,.11,0,.25-.1,0,.24a1.47,1.47,0,0,0-.35.8c-1.07.86,0,1,0,1l.22.16L2.61,8l.32.33V8.5L3,8.61l0,.15h.1s.36.15.54.25.32.43.75.48.7.11.91.49-.19.88-.54,1.32a7.12,7.12,0,0,0-.75,1.62c-.36-.25-.59.11-.71.34s-.74.5-.62.9.47.29.92.46a2.56,2.56,0,0,1,1.1.95c.31.4.39.37.83.41s1,0,1.07-.58S6.23,15,6.23,15s.14.35-.09.54-.59-.17-.72-.3-.32-.47-.44-.57-.33-.46-.27-.52l0,0a1.27,1.27,0,0,0,.11-.3c.09-.09.06-.31.06-.31a7.58,7.58,0,0,1,.78-1.37c.34-.47.79-1.1,1.16-1.58s.1-.81-.07-1.1-.85-1.2-.85-1.2l0-.09L5.85,8V8l.06,0,.16,0,0-.08h.07V7.7l0-.08h.16l0-.09.06,0,.31-.07,0-.11s.42-.23.54-.19.17.5.25,1a11.34,11.34,0,0,1,.27,1.83,2.61,2.61,0,0,1-.43,1.24.54.54,0,0,0,0,.64c.13.21.51.11,1,.08s1.77.88,2.11,1.06,1,.21,1-.31S11.26,12,11.26,12ZM8,3.13l.26-.23s.28-.14.3-.37c0,0,.25-.11.24-.32,0,0,.09-.33.21-.32s.25.63.37.65-.41.36-.3.71a8.66,8.66,0,0,0-.66.58c-.23.24-.44.38-.43.24A7.47,7.47,0,0,0,8,3.13Zm-5.17,1s-.12-.31.06-.32S2.79,4.13,2.79,4.13Z"/></svg>`;
const NPC_SVGS = { santa: SANTA_SVG, grinch: GRINCH_SVG, skeleton: '<span>💀</span>' };

function placeGifts() {
    const list = JSON.parse(document.documentElement.getAttribute('data-ct-gifts') || '[]')
        .filter(g => g.slug === activeSlug)
        .map(({ x, y, src, kind }) => ({ x, y, src, kind }));
    const key = JSON.stringify([list, activeSlug, originOffsetX, originOffsetY, !!contentWidth]);
    if (key === giftsShown) return;
    giftsShown = key;
    giftLayer.innerHTML = '';
    if (!contentWidth) return;
    list.forEach(g => {
        const marker = document.createElement('div');
        const chest = (g.src || '').match(/\/chests\/.*?(\d+)\.\w+/);
        const keyColour = (g.src || '').match(/\/keys\/.*?(bronze|silver|gold)\//);
        const kind = g.kind || (keyColour ? keyColour[1] : ((g.src || '').includes('/combinationChest/') ? 'combo' : chest ? CHEST_KINDS[chest[1]] || 'gold' : 'gift'));
        marker.className = `item-marker ${kind}`;
        marker.style.left = `${g.x - originOffsetX}px`;
        marker.style.top = `${g.y - originOffsetY}px`;
        if (NPC_SVGS[kind]) {
            marker.innerHTML = NPC_SVGS[kind];
        } else {
            const img = document.createElement('img');
            img.src = new URL(g.src, 'https://www.torn.com').href;
            marker.appendChild(img);
        }
        giftLayer.appendChild(marker);
    });
}

let glide = null, glideFrame = 0;

function placeUser() {
    placeGifts();
    userMarker.hidden = !userPos || userPos.slug !== activeSlug || !contentWidth;
    if (userMarker.hidden) {
        glide = null;
        return;
    }
    const now = performance.now();
    const { x, y, slug } = userPos;
    if (!glide || glide.slug !== slug || Math.hypot(x - glide.toX, y - glide.toY) > 5) {
        glide = { slug, x, y, fromX: x, fromY: y, toX: x, toY: y, start: now, duration: 0 };
    } else if (x !== glide.toX || y !== glide.toY) {
        const duration = Math.min(Math.max(now - glide.start, 200), 600);
        Object.assign(glide, { fromX: glide.x, fromY: glide.y, toX: x, toY: y, start: now, duration });
    }
    userMarker.dataset.gender = userPos.gender || '';
    drawUser();
}

function drawUser() {
    cancelAnimationFrame(glideFrame);
    if (!glide || userMarker.hidden) return;
    const progress = glide.duration ? Math.min((performance.now() - glide.start) / glide.duration, 1) : 1;
    glide.x = glide.fromX + (glide.toX - glide.fromX) * progress;
    glide.y = glide.fromY + (glide.toY - glide.fromY) * progress;
    userMarker.style.left = `${glide.x * TILE_SIZE - originOffsetX}px`;
    userMarker.style.top = `${-glide.y * TILE_SIZE - originOffsetY}px`;
    if (following) centerOnUser();
    if (progress < 1) glideFrame = requestAnimationFrame(drawUser);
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

let loadedText = '', loadRun = 0, busy = 0;
const loadingEl = document.getElementById('loading');
const say = text => { loadingEl.textContent = text; };
const tick = () => new Promise(resolve => setTimeout(resolve));

function openCache(mode, action) {
    return new Promise(resolve => {
        try {
            const open = indexedDB.open('ctownmaps', 1);
            open.onupgradeneeded = () => open.result.createObjectStore('maps');
            open.onerror = () => resolve(null);
            open.onsuccess = () => {
                const tx = open.result.transaction('maps', mode);
                const request = action(tx.objectStore('maps'));
                tx.oncomplete = () => { open.result.close(); resolve(request.result); };
                tx.onabort = () => { open.result.close(); resolve(null); };
            };
        } catch (_) { resolve(null); }
    });
}

function clearTiles() {
    tiles.clear();
    chunkIndex.clear();
    bitmaps.clear();
    doomed.clear();
    images.forEach((entry, url) => { if (entry.done && !entry.img.naturalWidth) images.delete(url); });
    loadedText = '';
    contentWidth = contentHeight = 0;
    requestDraw();
    placeUser();
}

async function showMap(text, run, resetView) {
    const { contributors, objects } = normalizeMapPayload(JSON.parse(text));
    const wanted = new Map(objects.map(o => [`${o.x}|${o.y}|${o.w}|${o.h}|${o.t}|${o.s}`, o]));

    const pending = [...new Set(objects.map(o => imageUrl(o.s)))].map(loadImage).filter(entry => !entry.done);
    let finished = 0;
    await Promise.all(pending.map(entry => entry.ready.then(() => {
        finished++;
        if (run === loadRun) say(`Loading images... ${Math.round(finished / pending.length * 100)}%`);
    })));
    if (run !== loadRun) return false;
    activeContributors = contributors;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    wanted.forEach(o => {
        minX = Math.min(minX, o.x); maxX = Math.max(maxX, o.x + o.w);
        minY = Math.min(minY, o.y); maxY = Math.max(maxY, o.y + o.h);
    });
    if (!wanted.size) minX = maxX = minY = maxY = 0;

    const moved = minX !== originOffsetX || minY !== originOffsetY;
    if (moved && !resetView) {
        panX += (minX - originOffsetX) * scale;
        panY += (minY - originOffsetY) * scale;
        updateTransform();
    }
    originOffsetX = minX;
    originOffsetY = minY;
    contentWidth = maxX - minX;
    contentHeight = maxY - minY;
    setObjects(wanted);
    drawPaint();
    placeUser();
    if (resetView) {
        if (following && !userMarker.hidden) centerOnUser();
        else centerView();
    }

    loadedText = text;
    const stamp = new Date().toLocaleTimeString();
    statsEl.textContent = `${tiles.size} objects | ${Math.round(contentWidth / TILE_SIZE)}×${Math.round(contentHeight / TILE_SIZE)} tiles | updated ${stamp}`;
    return true;
}

async function loadMapBySlug(slug, { fresh = false, silent = false } = {}) {
    const run = ++loadRun;
    busy++;
    try {
        if (fresh || slug !== activeSlug || !loadedText) {
            activeSlug = slug;
            clearTiles();
            say('Loading...');
            if (fresh) await openCache('readwrite', store => store.delete(slug));
            const cached = fresh ? null : await openCache('readonly', store => store.get(slug));
            if (run !== loadRun) return;
            if (cached) await showMap(cached, run, true);
        }
        if (run !== loadRun) return;
        const res = await fetch(`./maps/${slug}.json`, { cache: fresh ? 'reload' : 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (run !== loadRun) return;
        if (text !== loadedText && await showMap(text, run, !tiles.size)) {
            await openCache('readwrite', store => store.put(text, slug));
        }
        if (run === loadRun) say('');
    } catch (err) {
        if (run === loadRun) say(silent || tiles.size ? '' : `Could not load the map (${err.message}).`);
    } finally {
        busy--;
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
        if (document.hidden || painted.size || busy) return;
        await refreshDropdownList();
        await loadMapBySlug(mapSelect.value || activeSlug, { silent: true });
    }, POLL_INTERVAL_MS);
}

const layerPaint = document.getElementById('layer-paint');
const btnDraw = document.getElementById('btn-draw');
const btnClear = document.getElementById('btn-clear');
const btnAdmin = document.getElementById('btn-admin');
const adminDialog = document.getElementById('admin-dialog');
const btnErase = document.getElementById('btn-erase');
const painted = new Map();
let paintMode = null, lastCell = null;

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
let brushSize = 3;

function changeBrush(step) {
    brushSize = Math.min(Math.max(brushSize + step, 1), MAX_BRUSH);
    btnSmaller.disabled = brushSize === 1;
    btnBigger.disabled = brushSize === MAX_BRUSH;
    btnSmaller.title = btnBigger.title = `Brush: ${brushSize}×${brushSize} tiles`;
    say(`Brush: ${brushSize}×${brushSize} tiles`);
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
    doomed.clear();
    requestDraw();
    drawPaint();
}

function paintAt(e) {
    const rect = viewport.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left - panX) / scale + originOffsetX) / TILE_SIZE);
    const y = Math.floor(((e.clientY - rect.top - panY) / scale + originOffsetY) / TILE_SIZE);
    const [fromX, fromY] = lastCell || [x, y];
    const steps = Math.max(Math.abs(x - fromX), Math.abs(y - fromY), 1);
    for (let i = 0; i <= steps; i++) {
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
    const hit = [...tiles].filter(([, o]) => {
        for (let x = Math.floor(o.x / TILE_SIZE); x * TILE_SIZE < o.x + o.w; x++)
            for (let y = Math.floor(o.y / TILE_SIZE); y * TILE_SIZE < o.y + o.h; y++)
                if (painted.has(`${x},${y}`)) return true;
        return false;
    });
    doomed.clear();
    hit.forEach(([key]) => doomed.add(key));
    requestDraw();
    document.getElementById('admin-summary').textContent = `Delete ${hit.length} objects (outlined in red)?`;
    const passwordInput = document.getElementById('admin-password');
    passwordInput.value = '';
    passwordInput.hidden = !!savedPassword();
    adminDialog.returnValue = '';
    adminDialog.showModal();
});

adminDialog.addEventListener('close', async () => {
    if (adminDialog.returnValue !== 'delete') {
        doomed.clear();
    requestDraw();
        return;
    }
    const slug = activeSlug;
    say('Deleting...');
    const password = savedPassword() || document.getElementById('admin-password').value;
    try {
        const res = await fetch(WORKER_MAPS_URL.replace(/maps$/, 'delete'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ map: slug, password, cells: [...painted.keys()].map(k => k.split(',').map(Number)) })
        });
        const data = await res.json();
        if (res.status === 401) savePassword('');
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        savePassword(password);
        const remaining = new Map(tiles);
        doomed.forEach(key => remaining.delete(key));
        setObjects(remaining);
        clearPaint();
        say('Deleted. The site catches up in a minute or two.');
    } catch (err) {
        say(`Delete failed: ${err.message}`);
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
    coordsEl.textContent = `X: ${Math.floor(mx / TILE_SIZE)}, Y: ${-Math.floor(my / TILE_SIZE)}`;
    if (!isDragging) return;
    if (following) setFollow(false);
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

function switchMap(slug) {
    clearPaint();
    mapSelect.value = slug;
    const url = new URL(location.href);
    url.searchParams.set('map', slug);
    history.replaceState(null, '', url);
    loadMapBySlug(slug);
}

function followToMap() {
    if (!following || !userPos || painted.size || userPos.slug === activeSlug) return;
    if ([...mapSelect.options].some(option => option.value === userPos.slug)) switchMap(userPos.slug);
}

mapSelect.addEventListener('change', () => {
    setFollow(false);
    switchMap(mapSelect.value);
});

btnReset.addEventListener('click', () => { setFollow(false); centerView(); });
btnContributors.addEventListener('click', () => {
    renderContributorsModal();
    modal.classList.remove('hidden');
});
document.getElementById('btn-reload').addEventListener('click', () => {
    clearPaint();
    loadMapBySlug(mapSelect.value || activeSlug, { fresh: true });
});
document.querySelector('.brand').addEventListener('click', e => {
    if (e.detail !== 3) return;
    statsEl.hidden = !statsEl.hidden;
    btnContributors.hidden = statsEl.hidden;
});

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const PASSWORD_KEY = 'ct_admin';
function savedPassword() {
    try {
        const saved = JSON.parse(localStorage.getItem(PASSWORD_KEY));
        if (saved && saved.expires > Date.now()) return saved.value;
        localStorage.removeItem(PASSWORD_KEY);
    } catch (_) {}
    return '';
}
function savePassword(value) {
    try {
        if (value) localStorage.setItem(PASSWORD_KEY, JSON.stringify({ value, expires: Date.now() + WEEK_MS }));
        else localStorage.removeItem(PASSWORD_KEY);
    } catch (_) {}
}
document.cookie = `ct_admin=; max-age=0; path=${location.pathname.replace(/[^/]*$/, '')}`;
const renewPassword = () => { if (savedPassword()) savePassword(savedPassword()); };
renewPassword();
window.addEventListener('pointerdown', renewPassword);

btnCloseModal.addEventListener('click', () => modal.classList.add('hidden'));
modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });
window.addEventListener('keydown', e => { if (e.key === 'Escape') modal.classList.add('hidden'); });

init();

const LOCATOR_URL = 'https://greasyfork.org/en/scripts/612312-torn-christmas-town-locator';
const youWrap = document.createElement('span');
youWrap.id = 'you-wrap';
youWrap.innerHTML = '<button id="you-status" class="btn">You: ---, ---</button><span id="you-tip"></span>';
coordsEl.before(youWrap);
const youStatus = youWrap.firstChild;
const youTip = youWrap.lastChild;

const locatorDialog = document.createElement('dialog');
locatorDialog.id = 'locator-dialog';
locatorDialog.innerHTML = `<p>The companion <a href="${LOCATOR_URL}" target="_blank" rel="noopener">locator userscript</a> was not found. If you install the locator userscript, your player icon will inject into the map here as you move around in Torn.</p>
<p>Note that the userscript only sends your location coordinates through browser storage, so you must be running the script and map in the same location (your icon from PDA will not update to a map on your PC).</p>
<form method="dialog"><button class="btn">Close</button></form>`;
document.body.appendChild(locatorDialog);

let locatorFound = false, tipHtml = null;

function showYou(state, tip) {
    youStatus.classList.toggle('missing', state === 'missing');
    youStatus.classList.toggle('waiting', state === 'waiting');
    youStatus.textContent = userPos ? `You: ${userPos.x}, ${userPos.y}` : 'You: ---, ---';
    if (tip !== tipHtml) youTip.innerHTML = tipHtml = tip;
}

function updateYou() {
    const shared = document.documentElement.getAttribute('data-ct-position');
    locatorFound = shared !== null;
    if (!locatorFound) {
        showYou('missing', `Locator Userscript Not Found<br><a href="${LOCATOR_URL}" target="_blank" rel="noopener">Download Locator Script</a>`);
        return;
    }
    userPos = JSON.parse(shared);
    placeUser();
    followToMap();
    if (!userPos) showYou('waiting', 'Waiting for Torn');
    else if (userPos.slug !== activeSlug) showYou('', `You are on ${userPos.slug.replace(/[^a-z0-9]+/g, ' ')}`);
    else showYou('', following ? 'Following you. Click or drag the map to stop.' : 'Click to follow your icon');
}

function setFollow(on) {
    following = on;
    youStatus.classList.toggle('active', on);
}

youStatus.addEventListener('click', () => {
    if (!locatorFound) return locatorDialog.showModal();
    if (following) return setFollow(false);
    if (!userPos) return;
    setFollow(true);
    scale = Math.max(scale, 1);
    centerOnUser();
    followToMap();
});

setTimeout(() => {
    updateYou();
    setInterval(updateYou, 200);
}, 1500);

const STATUS_TAGS = new Set(['DIV', 'P', 'SPAN', 'IMG', 'BUTTON', 'I', 'B', 'STRONG', 'EM', 'BR']);
const STATUS_UI_KEY = 'ct_status_ui';

function tornUrl(value) {
    try {
        const url = new URL(value, 'https://www.torn.com');
        return url.protocol === 'https:' && /(^|\.)torn\.com$/.test(url.hostname) ? url.href : '';
    } catch (_) { return ''; }
}

function copySafe(source, target) {
    source.childNodes.forEach(node => {
        if (node.nodeType === Node.TEXT_NODE) return target.append(node.textContent);
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        if (!STATUS_TAGS.has(node.tagName)) return copySafe(node, target);
        const copy = document.createElement(node.tagName);
        if (node.getAttribute('class')) copy.className = node.getAttribute('class');
        if (node.tagName === 'IMG') copy.src = tornUrl(node.getAttribute('src') || '');
        if (node.tagName === 'BUTTON') copy.type = 'button';
        copy.style.color = node.style.color;
        const background = node.style.backgroundImage.match(/^url\("(.*)"\)$/);
        if (background && tornUrl(background[1])) copy.style.backgroundImage = `url("${tornUrl(background[1]).replace(/"/g, '%22')}")`;
        copySafe(node, copy);
        target.append(copy);
    });
}

const statusPanel = document.createElement('div');
statusPanel.id = 'status-panel';
statusPanel.innerHTML = '<div id="status-head"><span>Status</span><button type="button" title="Collapse">▾</button><button type="button" title="Close">×</button></div><div id="status-body"><div id="status-items"></div><hr><div id="status-html"></div></div>';
const statusOpen = document.createElement('button');
statusOpen.id = 'status-open';
statusOpen.className = 'btn';
statusOpen.title = 'Show status';
statusOpen.textContent = '💬';
document.body.append(statusPanel, statusOpen);
const [statusHead, statusBody] = statusPanel.children;
const [, collapseButton, closeButton] = statusHead.children;
const [statusItems, statusRule, statusContent] = statusBody.children;
const CHEST_ART = ['combination', 'gold', 'silver', 'bronze'];
let statusItemsKey = '';

let statusUi = { x: 16, y: 60, closed: false, collapsed: false };
try { Object.assign(statusUi, JSON.parse(localStorage.getItem(STATUS_UI_KEY))); } catch (_) {}
let statusHtml = '';

function showStatusPanel() {
    const empty = !statusHtml && !statusItems.childElementCount;
    statusPanel.hidden = statusUi.closed || empty;
    statusOpen.hidden = !statusUi.closed || empty;
    statusRule.hidden = !statusHtml || !statusItems.childElementCount;
    statusBody.hidden = statusUi.collapsed;
    collapseButton.textContent = statusUi.collapsed ? '▸' : '▾';
    if (statusPanel.hidden) return;
    statusUi.x = Math.max(0, Math.min(statusUi.x, window.innerWidth - statusPanel.offsetWidth));
    statusUi.y = Math.max(0, Math.min(statusUi.y, window.innerHeight - statusHead.offsetHeight));
    statusPanel.style.left = `${statusUi.x}px`;
    statusPanel.style.top = `${statusUi.y}px`;
}

function saveStatusUi() {
    try { localStorage.setItem(STATUS_UI_KEY, JSON.stringify(statusUi)); } catch (_) {}
    showStatusPanel();
}

collapseButton.addEventListener('click', () => { statusUi.collapsed = !statusUi.collapsed; saveStatusUi(); });
closeButton.addEventListener('click', () => { statusUi.closed = true; saveStatusUi(); });
statusOpen.addEventListener('click', () => { statusUi.closed = false; saveStatusUi(); });
statusHead.addEventListener('pointerdown', e => {
    if (e.target.tagName === 'BUTTON') return;
    e.preventDefault();
    const offsetX = e.clientX - statusUi.x, offsetY = e.clientY - statusUi.y;
    const move = event => { statusUi.x = event.clientX - offsetX; statusUi.y = event.clientY - offsetY; showStatusPanel(); };
    const stop = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', stop);
        window.removeEventListener('pointercancel', stop);
        saveStatusUi();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
});
window.addEventListener('resize', showStatusPanel);

function itemName(src) {
    const chest = src.match(/\/chests\/.*?(\d+)\.\w+/);
    const key = src.match(/\/keys\/.*?(bronze|silver|gold)\//);
    const title = word => word.charAt(0).toUpperCase() + word.slice(1);
    if (src.includes('/combinationChest/')) return 'Combination Chest';
    if (chest) return `${title(CHEST_ART[chest[1]] || 'unknown')} Chest`;
    if (key) return `${title(key[1])} Key`;
    if (src.includes('/gifts/')) return 'Mystery Gift';
    const folder = src.match(/\/christmas_town\/([^/]+)\//);
    return folder ? title(folder[1]) : 'Item';
}

function nearbyItems() {
    if (!userPos) return [];
    return JSON.parse(document.documentElement.getAttribute('data-ct-gifts') || '[]')
        .filter(g => g.src && g.slug === userPos.slug)
        .map(g => ({ name: itemName(g.src), x: Math.round(g.x / TILE_SIZE), y: Math.round(-g.y / TILE_SIZE) }));
}

function decorateChest(items) {
    const dialog = statusContent.querySelector('.chest-dialog');
    const icon = dialog && dialog.querySelector('i');
    if (!icon) return;
    const words = dialog.textContent.toLowerCase();
    const here = items.find(item => item.name.endsWith('Chest') && item.x === userPos.x && item.y === userPos.y);
    const kind = ['combination', 'gold', 'silver', 'bronze'].find(name => words.includes(name))
        || (here && here.name.split(' ')[0].toLowerCase())
        || (icon.className.includes('chests-4') ? 'gold' : '');
    const column = CHEST_ART.indexOf(kind);
    if (column < 0) return;
    const opened = ![...dialog.querySelectorAll('button')].some(button => button.textContent.trim().toUpperCase() === 'OPEN');
    icon.classList.add('chest-art');
    icon.style.backgroundPosition = `${column / 3 * 100}% ${opened ? 100 : 0}%`;
}

function updateStatusPanel() {
    const html = document.documentElement.getAttribute('data-ct-status') || '';
    const items = nearbyItems();
    const itemsKey = JSON.stringify(items);
    if (html === statusHtml && itemsKey === statusItemsKey) return;
    if (itemsKey !== statusItemsKey) {
        statusItemsKey = itemsKey;
        statusItems.replaceChildren();
        if (items.length) {
            const heading = document.createElement('strong');
            heading.textContent = 'Nearby Items';
            statusItems.append(heading, ...items.map(item => {
                const line = document.createElement('div');
                line.textContent = `${item.name} at ${item.x}, ${item.y}`;
                return line;
            }));
        }
    }
    statusHtml = html;
    statusContent.replaceChildren();
    copySafe(new DOMParser().parseFromString(html, 'text/html').body, statusContent);
    decorateChest(items);
    showStatusPanel();
}

showStatusPanel();
setInterval(updateStatusPanel, 250);
