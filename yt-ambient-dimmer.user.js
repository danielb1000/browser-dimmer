// ==UserScript==
// @name         YouTube Smart Ambient Dimmer
// @namespace    https://youtube.com/
// @version      1.1.0
// @description  Adds an Ambient button next to the YouTube logo that dims everything except the video player while the cursor is inside the player or outside the viewport (e.g., on a secondary monitor).
// @match        https://www.youtube.com/*
// @match        https://youtube.com/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  // === Configuration ===
  const DIM_OPACITY = 0.95;      // 0.0 (transparent) to 1.0 (pure black)
  const DIM_FADE_IN_MS = 350;   // Gradual fade into black (ms)
  const DIM_FADE_OUT_MS = 150;   // Quick fade back to bright when leaving player (ms)
  const STORAGE_KEY = 'yt_smart_ambient_dimmer_enabled';

  const BTN_ID = 'yt-smart-ambient-btn';
  const OVERLAY_ID = 'yt-smart-ambient-overlay';
  const STYLE_ID = 'yt-smart-ambient-style';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  let enabled = loadEnabledState();
  let cursorShouldDim = true;
  let rafPending = false;
  let observedPlayer = null;
  let playerResizeObserver = null;

  function loadEnabledState() {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  function saveEnabledState(value) {
    try {
      localStorage.setItem(STORAGE_KEY, String(value));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${BTN_ID} {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 32px;
        margin-left: 8px;
        padding: 0 11px;
        border-radius: 9999px;
        border: 1px solid var(--yt-spec-10-percent-layer, rgba(255, 255, 255, 0.14));
        background: transparent;
        color: var(--yt-spec-text-secondary, #aaaaaa);
        font-family: "Roboto", "Arial", sans-serif;
        font-size: 12px;
        font-weight: 500;
        line-height: 1;
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
        flex-shrink: 0;
        transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
      }

      #${BTN_ID}:hover {
        background: var(--yt-spec-badge-chip-background, rgba(255, 255, 255, 0.1));
        color: var(--yt-spec-text-primary, #f1f1f1);
      }

      #${BTN_ID}[aria-pressed="true"] {
        background: var(--yt-spec-text-primary, #f1f1f1);
        color: var(--yt-spec-base-background, #0f0f0f);
        border-color: transparent;
        box-shadow: 0 0 10px rgba(255, 255, 255, 0.25);
      }

      #${BTN_ID} svg {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
      }

      @media (max-width: 760px) {
        #${BTN_ID} .yt-smart-ambient-label {
          display: none;
        }
        #${BTN_ID} {
          padding: 0 8px;
        }
      }

      #${OVERLAY_ID} {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        pointer-events: none;
        z-index: 9999;
        opacity: 0;
        will-change: opacity;
        transition: opacity ${DIM_FADE_OUT_MS}ms ease-out;
      }

      #${OVERLAY_ID}.is-dimmed {
        opacity: 1;
        transition: opacity ${DIM_FADE_IN_MS}ms cubic-bezier(0.4, 0, 0.2, 1);
      }
    `;

    (document.head || document.documentElement).appendChild(style);
  }

  function createSvgIcon() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    // Outer ambient frame
    const outer = document.createElementNS(SVG_NS, 'rect');
    outer.setAttribute('x', '2');
    outer.setAttribute('y', '4');
    outer.setAttribute('width', '20');
    outer.setAttribute('height', '16');
    outer.setAttribute('rx', '3');
    outer.setAttribute('opacity', '0.45');

    // Inner bright video screen
    const inner = document.createElementNS(SVG_NS, 'rect');
    inner.setAttribute('x', '6');
    inner.setAttribute('y', '8');
    inner.setAttribute('width', '12');
    inner.setAttribute('height', '8');
    inner.setAttribute('rx', '1.5');
    inner.setAttribute('fill', 'currentColor');

    svg.appendChild(outer);
    svg.appendChild(inner);
    return svg;
  }

  function ensureButton() {
    const startContainer = document.querySelector('ytd-masthead #start');
    if (!startContainer) return;

    let btn = document.getElementById(BTN_ID);
    if (!btn) {
      btn = document.createElement('button');
      btn.id = BTN_ID;
      btn.type = 'button';

      const label = document.createElement('span');
      label.className = 'yt-smart-ambient-label';
      label.textContent = 'Ambient';

      btn.appendChild(createSvgIcon());
      btn.appendChild(label);

      btn.addEventListener('click', () => {
        enabled = !enabled;
        saveEnabledState(enabled);
        updateButtonState(btn);
        scheduleRender();
      });
    }

    const logoEl = startContainer.querySelector('ytd-topbar-logo-renderer, #logo');
    if (logoEl && btn.previousElementSibling !== logoEl) {
      logoEl.insertAdjacentElement('afterend', btn);
    } else if (!logoEl && btn.parentElement !== startContainer) {
      startContainer.appendChild(btn);
    }

    updateButtonState(btn);
  }

  function updateButtonState(btn) {
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(enabled));
    btn.title = enabled
      ? 'Ambient Dimmer: ON (dims outside player / on secondary monitor)'
      : 'Ambient Dimmer: OFF';
  }

  function ensureOverlay() {
    let overlay = document.getElementById(OVERLAY_ID);
    if (!overlay) {
      overlay = document.createElementNS(SVG_NS, 'svg');
      overlay.id = OVERLAY_ID;
      overlay.setAttribute('aria-hidden', 'true');

      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('fill-rule', 'evenodd');
      path.setAttribute('fill', `rgba(0, 0, 0, ${DIM_OPACITY})`);
      overlay.appendChild(path);

      (document.body || document.documentElement).appendChild(overlay);
      // Force initial opacity: 0 computation so the first fade-in transitions smoothly
      getComputedStyle(overlay).opacity;
    }
    return overlay;
  }

  function getWatchPlayer() {
    if (!location.pathname.startsWith('/watch')) return null;
    const flexy = document.querySelector('ytd-watch-flexy');
    if (!flexy || flexy.hasAttribute('hidden')) return null;
    const player = flexy.querySelector('#movie_player');
    if (!player) return null;
    const rect = player.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) return null;
    return player;
  }

  function syncPlayerObserver(player) {
    if (player === observedPlayer) return;
    if (playerResizeObserver) {
      playerResizeObserver.disconnect();
      playerResizeObserver = null;
    }
    observedPlayer = player;
    if (player && typeof ResizeObserver !== 'undefined') {
      playerResizeObserver = new ResizeObserver(() => scheduleRender());
      playerResizeObserver.observe(player);
    }
  }

  function getPlayerRadius(player, width, height) {
    const playerRadius = parseFloat(getComputedStyle(player).borderTopLeftRadius) || 0;
    const parentRadius = player.parentElement
      ? parseFloat(getComputedStyle(player.parentElement).borderTopLeftRadius) || 0
      : 0;
    return Math.min(Math.max(playerRadius, parentRadius), width / 2, height / 2);
  }

  function buildCutoutPath(vw, vh, rect, radius) {
    const outer = `M 0 0 H ${vw} V ${vh} H 0 Z`;
    if (!rect) return outer;

    const { left: x, top: y, width: w, height: h } = rect;
    if (radius <= 0.5) {
      return `${outer} M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
    }

    const r = radius;
    const inner = [
      `M ${x + r} ${y}`,
      `H ${x + w - r}`,
      `A ${r} ${r} 0 0 1 ${x + w} ${y + r}`,
      `V ${y + h - r}`,
      `A ${r} ${r} 0 0 1 ${x + w - r} ${y + h}`,
      `H ${x + r}`,
      `A ${r} ${r} 0 0 1 ${x} ${y + h - r}`,
      `V ${y + r}`,
      `A ${r} ${r} 0 0 1 ${x + r} ${y}`,
      'Z',
    ].join(' ');

    return `${outer} ${inner}`;
  }

  function render() {
    rafPending = false;
    injectStyles();
    ensureButton();

    const overlay = ensureOverlay();
    const player = getWatchPlayer();
    syncPlayerObserver(player);

    const shouldShow = Boolean(
      enabled &&
      cursorShouldDim &&
      player &&
      !document.fullscreenElement
    );

    if (!shouldShow) {
      overlay.classList.remove('is-dimmed');
      return;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rawRect = player.getBoundingClientRect();
    const masthead = document.querySelector('ytd-masthead');
    const minTop = masthead ? Math.max(0, masthead.getBoundingClientRect().bottom) : 0;

    const clampedTop = Math.max(rawRect.top, minTop);
    const clampedBottom = Math.min(rawRect.bottom, vh);
    const clampedLeft = Math.max(rawRect.left, 0);
    const clampedRight = Math.min(rawRect.right, vw);

    const isVisible = clampedBottom > clampedTop && clampedRight > clampedLeft;
    const clippedRect = isVisible
      ? {
          left: clampedLeft,
          top: clampedTop,
          width: clampedRight - clampedLeft,
          height: clampedBottom - clampedTop,
        }
      : null;

    const radius = isVisible && rawRect.top >= minTop
      ? getPlayerRadius(player, clippedRect.width, clippedRect.height)
      : 0;

    overlay.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    const path = overlay.firstElementChild;
    if (path) {
      path.setAttribute('d', buildCutoutPath(vw, vh, clippedRect, radius));
    }
    overlay.classList.add('is-dimmed');
  }

  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(render);
  }

  function handlePointerInPage(event) {
    const target = event.target instanceof Element ? event.target : null;
    const nextDim = Boolean(target && target.closest('#movie_player'));
    if (nextDim !== cursorShouldDim) {
      cursorShouldDim = nextDim;
      scheduleRender();
    }
  }

  function handleMouseLeaveDocument(event) {
    const { clientX: x, clientY: y } = event;
    const insideViewport = x > 0 && x < window.innerWidth && y > 0 && y < window.innerHeight;

    // If the cursor moved into an in-page iframe (e.g. YouTube Live Chat), keep page bright
    if (insideViewport) {
      const el = document.elementFromPoint(x, y);
      if (el && el.tagName === 'IFRAME') {
        if (cursorShouldDim) {
          cursorShouldDim = false;
          scheduleRender();
        }
        return;
      }
    }

    if (!cursorShouldDim) {
      cursorShouldDim = true;
      scheduleRender();
    }
  }

  function handleWindowBlur() {
    // Clicking into YouTube Live Chat iframe blurs window; don't dim in that case
    if (document.activeElement && document.activeElement.tagName === 'IFRAME') {
      return;
    }
    if (!cursorShouldDim) {
      cursorShouldDim = true;
      scheduleRender();
    }
  }

  function init() {
    injectStyles();
    ensureButton();
    scheduleRender();

    document.addEventListener('pointermove', handlePointerInPage, { capture: true, passive: true });
    document.addEventListener('pointerover', handlePointerInPage, { capture: true, passive: true });
    document.addEventListener('pointerdown', handlePointerInPage, { capture: true, passive: true });
    document.documentElement.addEventListener('mouseleave', handleMouseLeaveDocument, { passive: true });

    window.addEventListener('blur', handleWindowBlur, { passive: true });
    window.addEventListener('resize', scheduleRender, { passive: true });
    window.addEventListener('scroll', scheduleRender, { capture: true, passive: true });
    document.addEventListener('fullscreenchange', scheduleRender, { passive: true });
    window.addEventListener('yt-navigate-finish', scheduleRender, { passive: true });
    window.addEventListener('yt-page-data-updated', scheduleRender, { passive: true });

    const domObserver = new MutationObserver(() => {
      if (!document.getElementById(BTN_ID) || (enabled && !observedPlayer && location.pathname.startsWith('/watch'))) {
        scheduleRender();
      }
    });
    domObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  init();
})();
