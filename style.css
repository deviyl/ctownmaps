* {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
}

body {
    background-color: #0d1117;
    color: #e6edf3;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace;
    overflow: hidden;
    height: 100vh;
    display: flex;
    flex-direction: column;
}

#toolbar {
    height: 44px;
    background-color: #161b22;
    border-bottom: 1px solid #30363d;
    display: flex;
    align-items: center;
    padding: 0 16px;
    gap: 16px;
    z-index: 100;
    font-size: 13px;
}

.brand {
    font-weight: 700;
    color: #39d353;
}

#stats {
    color: #8b949e;
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.controls {
    margin-left: auto;
    display: flex;
    gap: 8px;
}

.btn {
    background-color: #21262d;
    color: #e6edf3;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 4px 10px;
    cursor: pointer;
    font-size: 12px;
}

.btn:hover {
    background-color: #30363d;
}

#coords {
    min-width: 110px;
    text-align: right;
    font-family: monospace;
    color: #58a6ff;
}

#viewport {
    flex: 1;
    position: relative;
    overflow: hidden;
    cursor: grab;
    background-color: #e8eff5;
}

#viewport:active {
    cursor: grabbing;
}

#world-canvas {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
}

.ct-tile {
    position: absolute;
    pointer-events: none;
    user-select: none;
}

.ct-tile img {
    width: 100%;
    height: 100%;
    display: block;
}

#layer-top {
    position: relative;
    z-index: 10;
}

.modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.72);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 999;
}

.modal-backdrop.hidden {
    display: none;
}

.modal-card {
    width: min(420px, calc(100vw - 32px));
    max-height: 75vh;
    background: #161b22;
    border: 1px solid #30363d;
    border-radius: 8px;
    padding: 16px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65);
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.modal-header h2 {
    font-size: 15px;
    color: #39d353;
}

.modal-close {
    background: transparent;
    border: none;
    color: #8b949e;
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
    padding: 0 4px;
}

.modal-close:hover {
    color: #e6edf3;
}

.modal-note {
    font-size: 12px;
    color: #8b949e;
}

.contributors-list {
    list-style: none;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.contributors-list li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 10px;
    background: #0d1117;
    border: 1px solid #21262d;
    border-radius: 4px;
    font-size: 12px;
}

.contributor-link {
    color: #e6edf3;
    text-decoration: none;
}

.contributor-link:hover {
    text-decoration: underline;
    color: #58a6ff;
}

.contributor-meta {
    color: #8b949e;
    margin-left: 6px;
}

.contributor-blocks {
    color: #58a6ff;
    font-weight: 600;
}

#layer-paint { position: absolute; top: 0; left: 0; z-index: 20; pointer-events: none; }
.paint-cell { position: absolute; width: 30px; height: 30px; background: rgba(255, 45, 85, 0.45); }
.btn.active { background: #b62350; }
#viewport.drawing { cursor: crosshair; }
.ct-tile.doomed { outline: 2px solid #ff2d55; outline-offset: -2px; }
#admin-dialog { margin: auto; padding: 16px; background: #161b22; color: #e6edf3; border: 1px solid #30363d; border-radius: 8px; }
#admin-dialog p { margin-bottom: 10px; }

#user-marker { position: absolute; width: 30px; height: 30px; z-index: 30; pointer-events: none; transform: scale(max(1, calc(0.7 / var(--zoom, 1)))); }
#user-marker svg { width: 100%; height: 100%; display: block; }
#user-marker .iconBorderPath { fill: #fff; }
#user-marker .iconPath { fill: #6e7681; }
#user-marker[data-gender="male"] .iconPath { fill: #1e6fff; }
#user-marker[data-gender="female"] .iconPath { fill: #ff4fa3; }
#user-marker[data-gender="enby"] .iconPath { fill: #8b3dff; }
#user-marker[hidden] { display: none; }

.brand { user-select: none; cursor: default; }
#stats[hidden] { display: none; }

#you-wrap { position: relative; display: inline-block; }
#you-status { width: 19ch; font-family: monospace; white-space: nowrap; }
#you-status.missing { animation: you-flash 1s ease-in-out infinite; }
#you-status.waiting { animation: you-flash 2s ease-in-out infinite; }
@keyframes you-flash { 50% { background-color: #b62324; border-color: #ff7b72; } }
#you-tip { display: none; position: absolute; top: 100%; right: 0; z-index: 100; white-space: nowrap; padding: 8px 10px; background: #161b22; color: #e6edf3; border: 1px solid #30363d; border-radius: 6px; font-size: 12px; }
#you-wrap:hover #you-tip:not(:empty), #you-wrap:focus-within #you-tip:not(:empty) { display: block; }
#you-tip a, #locator-dialog a { color: #58a6ff; }
#locator-dialog { margin: auto; max-width: 360px; padding: 16px; background: #161b22; color: #e6edf3; border: 1px solid #30363d; border-radius: 8px; line-height: 1.5; }
#locator-dialog p { margin-bottom: 10px; }
