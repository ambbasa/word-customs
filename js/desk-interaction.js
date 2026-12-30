'use strict';

import { SFX } from './sfx.js';
import { runtime } from './state.js';
import { isD3OverhaulActive } from './logic.js';
import { $ } from './ui-hud.js';
import { disarmUvTool } from './inspection.js';
import { recordDraggedStamp } from './achievements.js';

// GDD v5 Stage 1 — 도장 Pointer Events 드래그·내려찍기·클릭/키보드 대체 조작 모듈.
// 의존 방향: config / sfx / state / logic / ui-hud / inspection 만 참조 (순환 참조 0).

const STAMP_MAP = Object.freeze([
  { id: 'btn-stamp-pass', kind: 'pass', label: '통과', sym: '●' },
  { id: 'btn-stamp-deny', kind: 'deny', label: '압수', sym: '▲' },
  { id: 'btn-stamp-edit', kind: 'edit', label: '수정', sym: '◆' },
  { id: 'btn-stamp-redact', kind: 'redact', label: '먹칠', sym: '■' }
]);

let _bound = false;
let _callbacks = null;
let _suppressClickUntil = 0;

export function clampStampPos(x, y) {
  const cx = Math.max(0.12, Math.min(0.88, Number(x)));
  const cy = Math.max(0.16, Math.min(0.84, Number(y)));
  return {
    x: Number.isFinite(cx) ? cx : 0.78,
    y: Number.isFinite(cy) ? cy : 0.76
  };
}

export function computeDefaultStampPos(cargo) {
  let y = 0.76;
  if (cargo && Array.isArray(cargo.toolTriggers) && cargo.toolTriggers.length > 0) {
    const lowestTop = Math.min(...cargo.toolTriggers.map(tr => (tr.region && typeof tr.region.y === 'number') ? tr.region.y : 1));
    if (lowestTop <= 0.85 && lowestTop >= 0.45) {
      y = Math.max(0.28, lowestTop - 0.14);
    }
  }
  return clampStampPos(0.78, y);
}

export function shouldSuppressStampClick(nowMs) {
  return (nowMs || Date.now()) < _suppressClickUntil;
}

export function setStampClickSuppression(ms = 280) {
  _suppressClickUntil = Date.now() + ms;
}

function getCallbackForKind(kind) {
  if (!_callbacks) return null;
  if (kind === 'pass') return _callbacks.onPass;
  if (kind === 'deny') return _callbacks.onDeny;
  if (kind === 'edit') return _callbacks.onEdit;
  if (kind === 'redact') return _callbacks.onRedact;
  return null;
}

export function initStampInteractions(callbacks) {
  _callbacks = callbacks;
  if (_bound || typeof document === 'undefined') return;
  _bound = true;

  STAMP_MAP.forEach(({ id, kind, label, sym }) => {
    const btn = $(id);
    if (!btn) return;

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let pointerId = null;
    let ghost = null;
    let outline = null;

    const clearVisuals = () => {
      btn.classList.remove('stamp-lifted');
      if (ghost && ghost.parentNode) ghost.remove();
      ghost = null;
      if (outline && outline.parentNode) outline.remove();
      outline = null;
    };

    const cancelDrag = () => {
      if (!dragging) return;
      dragging = false;
      moved = false;
      pointerId = null;
      clearVisuals();
      runtime.state._pendingStampPos = null;
    };

    btn.addEventListener('pointerdown', (e) => {
      if (!isD3OverhaulActive()) return;
      if (btn.disabled) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      disarmUvTool();
      dragging = true;
      moved = false;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      btn.classList.add('stamp-lifted');
      SFX.stampLift();
      try { btn.setPointerCapture(e.pointerId); } catch {}
    });

    btn.addEventListener('pointermove', (e) => {
      if (!dragging || e.pointerId !== pointerId) return;
      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (!moved && dist >= 6) {
        moved = true;
        ghost = document.createElement('div');
        ghost.className = 'stamp-drag-ghost ' + kind;
        ghost.innerHTML = '<img src="assets/ui/stamp_' + kind + '.webp" alt="" draggable="false"><span>' + sym + ' ' + label + '</span>';
        document.body.appendChild(ghost);

        const paper = $('cargo-paper');
        if (paper) {
          outline = document.createElement('div');
          outline.className = 'stamp-drop-outline ' + kind;
          outline.textContent = label;
          paper.appendChild(outline);
        }
      }
      if (ghost) {
        ghost.style.left = e.clientX + 'px';
        ghost.style.top = e.clientY + 'px';
      }
      if (outline) {
        const paper = $('cargo-paper');
        if (paper) {
          const rect = paper.getBoundingClientRect();
          const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
          outline.classList.toggle('visible', inside);
          if (inside) {
            const pos = clampStampPos((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
            outline.style.left = (pos.x * 100).toFixed(1) + '%';
            outline.style.top = (pos.y * 100).toFixed(1) + '%';
          }
        }
      }
    });

    btn.addEventListener('pointerup', (e) => {
      if (!dragging || e.pointerId !== pointerId) return;
      const wasDrag = moved;
      dragging = false;
      moved = false;
      pointerId = null;
      clearVisuals();
      if (!wasDrag) return;
      setStampClickSuppression(320);
      const paper = $('cargo-paper');
      if (!paper || !runtime.state.currentCargo || !runtime.state.envelopeOpened || runtime.state.stamped) {
        runtime.state._pendingStampPos = null;
        return;
      }
      const rect = paper.getBoundingClientRect();
      const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
      if (!inside) {
        runtime.state._pendingStampPos = null;
        return;
      }
      runtime.state._pendingStampPos = clampStampPos(
        (e.clientX - rect.left) / rect.width,
        (e.clientY - rect.top) / rect.height
      );
      recordDraggedStamp(kind);
      const fn = getCallbackForKind(kind);
      if (typeof fn === 'function') fn();
    });

    btn.addEventListener('pointercancel', cancelDrag);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && dragging) {
        e.preventDefault();
        cancelDrag();
      }
    });
  });
}
