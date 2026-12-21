const IMG_BASE = 'https://www.torn.com/images/v2/christmas_town/library/';
const TILE_SIZE = 30;

const viewport = document.getElementById('viewport');
const canvas = document.getElementById('world-canvas');
const layerBase = document.getElementById('layer-base');
const layerTop = document.getElementById('layer-top');
const statsEl = document.getElementById('stats');
const coordsEl = document.getElementById('coords');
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

function renderMap(objects) {
    layerBase.innerHTML = '';
    layerTop.innerHTML = '';

    if (!Array.isArray(objects) || objects.length === 0) {
        statsEl.textContent = 'No objects found in JSON.';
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

    statsEl.textContent = `${objects.length} objects | ${Math.round(contentWidth / TILE_SIZE)}×${Math.round(contentHeight / TILE_SIZE)} tiles`;
    centerView();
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

btnReset.addEventListener('click', centerView);

fileUpload.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
        try {
            renderMap(JSON.parse(ev.target.result));
        } catch (err) {
            statsEl.textContent = 'Invalid JSON file.';
        }
    };
    reader.readAsText(file);
});

// Auto-load map-data.json from same directory
fetch('./map-data.json')
    .then(res => {
        if (!res.ok) throw new Error('No map-data.json found yet');
        return res.json();
    })
    .then(data => renderMap(data))
    .catch(() => {
        statsEl.textContent = 'Ready. Load a local map-data.json or upload one to the repo.';
    });
