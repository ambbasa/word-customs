'use strict';

import { INSPECTION_TOOLS } from './config.js';
import { SFX } from './sfx.js';
import { runtime, createDefaultInvestigation, saveProgress } from './state.js';
import { escapeHtml, isD3OverhaulActive } from './logic.js';
import { $, toast } from './ui-hud.js';

// GDD v5 Stage 1 — 종이 조사 도구(T02 자외선 등) · 배터리 · 숨은 층 · 조사 수첩 모듈.
// 의존 방향: config / sfx / state / logic / ui-hud 만 참조 (순환 참조 0).

let _uvArmed = false;
let _uvCleanup = null;
let _uvNoteShownForCargo = null;

export function ensureInvestigationState(s) {
  const st = s || runtime.state;
  if (!st.investigation || typeof st.investigation !== 'object') {
    st.investigation = createDefaultInvestigation();
  }
  const inv = st.investigation;
  if (!Array.isArray(inv.unlockedTools)) inv.unlockedTools = [];
  if (!inv.toolUsesToday || typeof inv.toolUsesToday !== 'object') inv.toolUsesToday = {};
  if (!Array.isArray(inv.notebook)) inv.notebook = [];
  if (!inv.cargoState || typeof inv.cargoState !== 'object') inv.cargoState = {};
  return inv;
}

export function initDayTools(dayNum, dayObj, s) {
  const st = s || runtime.state;
  const inv = ensureInvestigationState(st);
  if (Array.isArray(dayObj && dayObj.toolsUnlocked)) {
    for (const tid of dayObj.toolsUnlocked) {
      if (!inv.unlockedTools.includes(tid)) inv.unlockedTools.push(tid);
    }
  }
  if (dayNum >= 3 && isD3OverhaulActive(st) && !inv.unlockedTools.includes('T02')) {
    inv.unlockedTools.push('T02');
  }
  if (!inv.toolUsesToday || typeof inv.toolUsesToday !== 'object') inv.toolUsesToday = {};
  return inv;
}

export function getToolUsesToday(toolId, s) {
  const inv = ensureInvestigationState(s);
  return inv.toolUsesToday[toolId] || 0;
}

export function getRemainingToolUses(toolId, s) {
  const spec = INSPECTION_TOOLS[toolId];
  if (!spec) return 0;
  if (!spec.dailyUses) return Infinity;
  return Math.max(0, spec.dailyUses - getToolUsesToday(toolId, s));
}

export function getCargoInspection(cargoId, s) {
  const inv = ensureInvestigationState(s);
  if (!cargoId) return { toolsUsed: [], revealedLayers: [], outcomeApplied: false, damage: {} };
  if (!inv.cargoState[cargoId]) {
    inv.cargoState[cargoId] = { toolsUsed: [], revealedLayers: [], outcomeApplied: false, damage: {} };
  }
  const cs = inv.cargoState[cargoId];
  if (!Array.isArray(cs.toolsUsed)) cs.toolsUsed = [];
  if (!Array.isArray(cs.revealedLayers)) cs.revealedLayers = [];
  if (!cs.damage || typeof cs.damage !== 'object') cs.damage = {};
  return cs;
}

export function hasRevealedLayer(cargo, layerId, s) {
  if (!cargo || !layerId) return false;
  return getCargoInspection(cargo.id, s).revealedLayers.includes(layerId);
}

export function hasRevealedHiddenEvidence(cargo, s) {
  if (!cargo || !Array.isArray(cargo.hiddenLayers) || !cargo.hiddenLayers.length) return false;
  const cs = getCargoInspection(cargo.id, s);
  return cargo.hiddenLayers.some(l => l.thread !== 'practice' && cs.revealedLayers.includes(l.id));
}

export function getRevealedReportableLayer(cargo, s) {
  if (!cargo || !Array.isArray(cargo.hiddenLayers)) return null;
  const cs = getCargoInspection(cargo.id, s);
  return cargo.hiddenLayers.find(l => l.reportable && cs.revealedLayers.includes(l.id)) || null;
}

export function isToolAlreadyFreeOnCargo(toolId, cargo, s) {
  if (!cargo) return false;
  const cs = getCargoInspection(cargo.id, s);
  const triggers = (cargo.toolTriggers || []).filter(tr => tr.tool === toolId);
  if (!triggers.length) return false;
  return triggers.every(tr => cs.revealedLayers.includes(tr.layerId));
}

export function isToolRestricted(toolId, dayObj, clockMins) {
  if (!dayObj || !Array.isArray(dayObj.toolRestrictions)) return null;
  for (const r of dayObj.toolRestrictions) {
    if (r.tool !== toolId && r.tool !== 'ALL') continue;
    let fromMins = 0;
    if (typeof r.from === 'string') {
      const m = r.from.match(/(\d{1,2}):(\d{2})/);
      if (m) fromMins = (Number(m[1]) - 8) * 60 + Number(m[2]);
    }
    if ((clockMins || 0) >= fromMins) return r;
  }
  return null;
}

export function canUseToolOnCargo(toolId, cargo, s) {
  const st = s || runtime.state;
  const spec = INSPECTION_TOOLS[toolId];
  if (!spec) return { ok: false, reason: '알 수 없는 도구입니다.' };
  const inv = ensureInvestigationState(st);
  if (!inv.unlockedTools.includes(toolId)) return { ok: false, reason: '아직 지급되지 않은 도구입니다.' };
  const dObj = runtime.DAYS_DATA && runtime.DAYS_DATA[st.day];
  const rest = isToolRestricted(toolId, dObj, st.clockMins);
  if (rest && rest.mode === 'ban') return { ok: false, reason: '감찰 지시로 봉인된 도구입니다.' };
  const free = isToolAlreadyFreeOnCargo(toolId, cargo, st);
  if (free) return { ok: true, free: true, remaining: getRemainingToolUses(toolId, st) };
  const rem = getRemainingToolUses(toolId, st);
  if (spec.dailyUses && rem <= 0) return { ok: false, reason: spec.name + ' 배터리를 오늘 모두 사용했습니다. (0/' + spec.dailyUses + ')' };
  if (spec.creditCost && st.credits < spec.creditCost) return { ok: false, reason: '잔고가 부족합니다.' };
  return { ok: true, free: false, remaining: rem };
}

export function beginToolUseOnCargo(toolId, cargo, { spendGameMinutes, onPersist, state } = {}) {
  const st = state || runtime.state;
  const check = canUseToolOnCargo(toolId, cargo, st);
  if (!check.ok) return { ok: false, reason: check.reason, free: false };
  const spec = INSPECTION_TOOLS[toolId];
  const inv = ensureInvestigationState(st);
  const cs = getCargoInspection(cargo ? cargo.id : null, st);
  if (!check.free) {
    if (spec.dailyUses) inv.toolUsesToday[toolId] = (inv.toolUsesToday[toolId] || 0) + 1;
    if (spec.creditCost) st.credits = Math.max(0, st.credits - spec.creditCost);
    if (typeof spendGameMinutes === 'function' && spec.timeMins > 0) {
      spendGameMinutes(spec.timeMins);
    }
    if (cargo && !cs.toolsUsed.includes(toolId)) cs.toolsUsed.push(toolId);
    if (typeof onPersist === 'function') onPersist();
    else saveProgress();
  }
  return { ok: true, free: check.free, remaining: getRemainingToolUses(toolId, st) };
}

export function revealHiddenLayer(cargo, layer, s) {
  const st = s || runtime.state;
  if (!cargo || !layer) return false;
  const inv = ensureInvestigationState(st);
  const cs = getCargoInspection(cargo.id, st);
  const already = cs.revealedLayers.includes(layer.id);
  if (!already) cs.revealedLayers.push(layer.id);
  if (!st.flags) st.flags = {};
  st.flags['조사.' + layer.id] = true;
  if (layer.onRevealFlags && typeof layer.onRevealFlags === 'object') {
    Object.assign(st.flags, layer.onRevealFlags);
  }
  if (!inv.notebook.some(n => n.layerId === layer.id)) {
    inv.notebook.push({
      day: st.day,
      cargoId: cargo.id,
      tool: 'T02',
      layerId: layer.id,
      content: layer.content,
      cue: layer.cue || ''
    });
  }
  if (!already) {
    SFX.clueFound();
    saveProgress();
  }
  return !already;
}

export function applyHiddenLayerOutcome(cargo, outcomeKey, s) {
  const st = s || runtime.state;
  if (!cargo || !Array.isArray(cargo.hiddenLayers) || !cargo.hiddenLayers.length) return false;
  const cs = getCargoInspection(cargo.id, st);
  if (cs.outcomeApplied) return false;
  cs.outcomeApplied = true;
  if (!st.flags) st.flags = {};
  let appliedAny = false;
  for (const layer of cargo.hiddenLayers) {
    const out = layer.outcomes && layer.outcomes[outcomeKey];
    if (!out) continue;
    if (out.flags && typeof out.flags === 'object') {
      Object.assign(st.flags, out.flags);
      appliedAny = true;
    }
    if (out.arsonDetected) {
      const fKey = '방화.' + cargo.id + '.적발';
      if (!st.flags[fKey]) {
        st.flags[fKey] = true;
        st.flags['방화.적발수'] = (Number(st.flags['방화.적발수']) || 0) + 1;
      }
    }
  }
  return appliedAny;
}

export function isUvArmed() {
  return _uvArmed;
}

export function disarmUvTool() {
  if (!_uvArmed && !_uvCleanup) return;
  _uvArmed = false;
  SFX.uvHum(false);
  if (runtime.timers.uv) { clearTimeout(runtime.timers.uv); runtime.timers.uv = null; }
  if (typeof _uvCleanup === 'function') {
    const fn = _uvCleanup;
    _uvCleanup = null;
    fn();
  }
  if (typeof document !== 'undefined') {
    const btn = $('btn-tool-T02');
    if (btn) btn.classList.remove('armed');
    const paper = $('cargo-paper');
    if (paper) paper.classList.remove('uv-active');
  }
}

export function openNotebookModal() {
  if (typeof document === 'undefined') return;
  const existing = $('modal-notebook');
  if (existing) existing.remove();
  const inv = ensureInvestigationState();
  const entries = inv.notebook || [];
  const backdrop = document.createElement('div');
  backdrop.id = 'modal-notebook';
  backdrop.className = 'modal-backdrop active';
  backdrop.innerHTML =
    '<div class="modal-box" style="max-width:520px;">'
    + '<div class="modal-head"><span>조사 수첩 (무료 열람)</span><button id="btn-close-notebook" style="padding:2px 8px;">✕</button></div>'
    + (entries.length === 0
      ? '<div style="font-size:0.88rem;color:#9CB0C4;padding:18px 8px;text-align:center;">아직 발견한 숨은 단서가 없습니다.</div>'
      : entries.map(e =>
          '<div class="notebook-entry">'
          + '<div class="notebook-meta">D' + escapeHtml(e.day) + ' · ' + escapeHtml(e.cargoId) + ' · ' + escapeHtml((INSPECTION_TOOLS[e.tool] && INSPECTION_TOOLS[e.tool].name) || e.tool) + '</div>'
          + '<div class="notebook-content">' + escapeHtml(e.content) + '</div>'
          + '</div>'
        ).join(''))
    + '</div>';
  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.querySelector('#btn-close-notebook').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
}

export function renderInspectionTray(containerEl, cargo, { onJudgmentAction, spendGameMinutes, onRefresh } = {}) {
  if (!containerEl || !isD3OverhaulActive()) return;
  const s = runtime.state;
  const inv = ensureInvestigationState(s);
  const spec = INSPECTION_TOOLS.T02;
  const rem = getRemainingToolUses('T02', s);
  const free = cargo ? isToolAlreadyFreeOnCargo('T02', cargo, s) : false;
  const check = cargo ? canUseToolOnCargo('T02', cargo, s) : { ok: false, reason: '화물이 책상에 오른 뒤 사용하세요.' };
  const costText = free ? '재열람 무료' : (spec.timeMins + '분 · ' + rem + '/' + spec.dailyUses);

  containerEl.innerHTML =
    '<div class="tray-section-head"><span>조사 도구 · 비추기</span><button id="btn-open-notebook" class="tray-notebook-btn" type="button">수첩 (' + inv.notebook.length + ')</button></div>'
    + '<div class="tray-tools-grid">'
    + '<button id="btn-tool-T02" type="button" class="tool-card' + (_uvArmed ? ' armed' : '') + (!cargo || (!check.ok && !_uvArmed) ? ' depleted' : '') + '"'
    + ' data-tool="T02" title="' + escapeHtml(spec.desc) + (free ? ' (이미 발견한 층은 무료)' : '') + '">'
    + '<span class="tool-glow-tag">NEW</span>'
    + '<span class="tool-icon-uv" aria-hidden="true">'
    + '<svg width="26" height="26" viewBox="0 0 28 28"><rect x="4" y="10" width="14" height="8" rx="2" fill="#3B2563" stroke="#C4B5FD" stroke-width="1.8"/><polygon points="18,11 26,6 26,22 18,17" fill="rgba(167,139,250,0.48)"/></svg>'
    + '</span>'
    + '<span class="tool-name">' + escapeHtml(spec.name) + '</span>'
    + '<span class="tool-cost">' + escapeHtml(costText) + '</span>'
    + '</button>'
    + '</div>'
    + '<div class="tray-hint">' + (_uvArmed ? '종이 위를 문질러 비추세요 (Esc 취소)' : '드래그하거나 클릭 후 종이에 비추세요') + '</div>';

  const nbBtn = containerEl.querySelector('#btn-open-notebook');
  if (nbBtn) nbBtn.addEventListener('click', openNotebookModal);

  const uvBtn = containerEl.querySelector('#btn-tool-T02');
  if (!uvBtn) return;

  const toggleOrArm = () => {
    if (_uvArmed) {
      disarmUvTool();
      renderInspectionTray(containerEl, cargo, { onJudgmentAction, spendGameMinutes, onRefresh });
      return;
    }
    if (!cargo || !s.envelopeOpened || s.stamped || s.dilemmaOpen) {
      toast('화물을 펼친 뒤 자외선 등을 사용할 수 있습니다.', 'warn');
      return;
    }
    const cCheck = canUseToolOnCargo('T02', cargo, s);
    if (!cCheck.ok) {
      SFX.warn();
      toast(cCheck.reason, 'warn');
      return;
    }
    _uvArmed = true;
    SFX.uvSwitch();
    SFX.uvHum(true);
    const paper = $('cargo-paper');
    if (paper) paper.classList.add('uv-active');
    renderInspectionTray(containerEl, cargo, { onJudgmentAction, spendGameMinutes, onRefresh });
    attachUvOverlay(paper, cargo, {
      onJudgmentAction,
      spendGameMinutes,
      onRefresh: () => {
        renderInspectionTray(containerEl, cargo, { onJudgmentAction, spendGameMinutes, onRefresh });
        if (typeof onRefresh === 'function') onRefresh();
      }
    });
  };

  let dragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let ghost = null;
  let suppressClickUntil = 0;

  uvBtn.addEventListener('click', () => {
    if (Date.now() < suppressClickUntil) return;
    toggleOrArm();
  });

  uvBtn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!cargo || !s.envelopeOpened || s.stamped || s.dilemmaOpen) return;
    const cCheck = canUseToolOnCargo('T02', cargo, s);
    if (!cCheck.ok && !_uvArmed) return;
    dragging = true;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    try { uvBtn.setPointerCapture(e.pointerId); } catch {}
  });

  uvBtn.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) >= 6) {
      moved = true;
      ghost = document.createElement('div');
      ghost.className = 'uv-drag-ghost';
      ghost.textContent = 'UV';
      document.body.appendChild(ghost);
    }
    if (ghost) {
      ghost.style.left = e.clientX + 'px';
      ghost.style.top = e.clientY + 'px';
    }
  });

  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    if (ghost) { ghost.remove(); ghost = null; }
    if (!moved) return;
    suppressClickUntil = Date.now() + 260;
    const paper = $('cargo-paper');
    if (!paper) return;
    const rect = paper.getBoundingClientRect();
    const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
    if (!inside) return;
    if (!_uvArmed) {
      _uvArmed = true;
      SFX.uvSwitch();
      SFX.uvHum(true);
      paper.classList.add('uv-active');
      renderInspectionTray(containerEl, cargo, { onJudgmentAction, spendGameMinutes, onRefresh });
      attachUvOverlay(paper, cargo, {
        initialClient: { x: e.clientX, y: e.clientY },
        onJudgmentAction,
        spendGameMinutes,
        onRefresh: () => {
          renderInspectionTray(containerEl, cargo, { onJudgmentAction, spendGameMinutes, onRefresh });
          if (typeof onRefresh === 'function') onRefresh();
        }
      });
    }
  };

  uvBtn.addEventListener('pointerup', endDrag);
  uvBtn.addEventListener('pointercancel', () => {
    dragging = false;
    if (ghost) { ghost.remove(); ghost = null; }
  });
}

export function attachUvOverlay(paperEl, cargo, { initialClient = null, onJudgmentAction, spendGameMinutes, onRefresh } = {}) {
  if (!paperEl || !cargo || !_uvArmed) return;
  if (typeof _uvCleanup === 'function') {
    const prev = _uvCleanup;
    _uvCleanup = null;
    prev();
  }
  const s = runtime.state;
  const spec = INSPECTION_TOOLS.T02;
  const radius = spec.radiusPx || 140;
  const layerData = (cargo.hiddenLayers || []).find(l => (cargo.toolTriggers || []).some(t => t.tool === 'T02' && t.layerId === l.id)) || null;
  const trigger = layerData ? (cargo.toolTriggers || []).find(t => t.tool === 'T02' && t.layerId === layerData.id) : null;
  const alreadyRevealed = layerData ? hasRevealedLayer(cargo, layerData.id, s) : false;

  const existing = paperEl.querySelector('.uv-overlay');
  if (existing) existing.remove();
  const overlay = document.createElement('div');
  overlay.className = 'uv-overlay';
  const beam = document.createElement('div');
  beam.className = 'uv-beam-ring';
  overlay.appendChild(beam);
  paperEl.appendChild(overlay);

  let chargedForUse = false;
  let dwellTimer = null;
  let emptyShown = false;

  const chargeIfNeeded = () => {
    if (chargedForUse) return true;
    const res = beginToolUseOnCargo('T02', cargo, { spendGameMinutes });
    if (!res.ok) {
      SFX.warn();
      toast(res.reason, 'warn');
      disarmUvTool();
      return false;
    }
    chargedForUse = true;
    if (!res.free && typeof onJudgmentAction === 'function') onJudgmentAction('uv');
    if (typeof onRefresh === 'function') onRefresh();
    return true;
  };

  const applySpot = (clientX, clientY) => {
    const rect = paperEl.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    overlay.style.clipPath = 'circle(' + radius + 'px at ' + x.toFixed(1) + 'px ' + y.toFixed(1) + 'px)';
    beam.style.left = x.toFixed(1) + 'px';
    beam.style.top = y.toFixed(1) + 'px';
    beam.style.width = (radius * 2) + 'px';
    beam.style.height = (radius * 2) + 'px';
    beam.style.opacity = '1';

    if (!chargeIfNeeded()) return;

    if (layerData && trigger && !hasRevealedLayer(cargo, layerData.id, s)) {
      const cueEl = paperEl.querySelector('.hidden-layer-cue');
      let rx = trigger.region.x * rect.width;
      let ry = trigger.region.y * rect.height;
      let rw = trigger.region.w * rect.width;
      let rh = trigger.region.h * rect.height;
      if (cueEl) {
        const cr = cueEl.getBoundingClientRect();
        if (cr.width > 0 && cr.height > 0) {
          rx = cr.left - rect.left;
          ry = cr.top - rect.top;
          rw = cr.width;
          rh = cr.height;
        }
      }
      const cx = Math.max(rx, Math.min(x, rx + rw));
      const cy = Math.max(ry, Math.min(y, ry + rh));
      const hit = Math.hypot(x - cx, y - cy) <= radius * 0.92;
      if (hit) {
        if (!dwellTimer) {
          dwellTimer = setTimeout(() => {
            dwellTimer = null;
            const newly = revealHiddenLayer(cargo, layerData, s);
            const txtEl = paperEl.querySelector('.hidden-layer-uv');
            if (txtEl) txtEl.classList.add('revealed');
            if (newly) {
              toast('자외선 발견: 숨은 형광 기록이 드러났습니다. (수첩에 자동 기록됨)');
              if (typeof onRefresh === 'function') onRefresh();
            }
          }, trigger.dwellMs || spec.dwellMs || 350);
          runtime.timers.uv = dwellTimer;
        }
      } else if (dwellTimer) {
        clearTimeout(dwellTimer);
        dwellTimer = null;
        runtime.timers.uv = null;
      }
    } else if (!layerData && !emptyShown && _uvNoteShownForCargo !== cargo.id) {
      emptyShown = true;
      _uvNoteShownForCargo = cargo.id;
      toast('이 도구로는 새로 보이는 것이 없습니다.');
    }
  };

  const onMove = (e) => applySpot(e.clientX, e.clientY);
  const onDown = (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    applySpot(e.clientX, e.clientY);
  };

  paperEl.addEventListener('pointermove', onMove);
  paperEl.addEventListener('pointerdown', onDown);

  if (alreadyRevealed) {
    const txtEl = paperEl.querySelector('.hidden-layer-uv');
    if (txtEl) txtEl.classList.add('revealed');
  }
  if (initialClient) applySpot(initialClient.x, initialClient.y);

  _uvCleanup = () => {
    if (dwellTimer) { clearTimeout(dwellTimer); dwellTimer = null; }
    paperEl.removeEventListener('pointermove', onMove);
    paperEl.removeEventListener('pointerdown', onDown);
    if (overlay.parentNode) overlay.remove();
  };
}

export function renderHiddenLayerCueHtml(cargo, s) {
  if (!cargo || !Array.isArray(cargo.hiddenLayers) || !cargo.hiddenLayers.length) return '';
  if (!isD3OverhaulActive(s)) return '';
  const layer = cargo.hiddenLayers[0];
  const revealed = hasRevealedLayer(cargo, layer.id, s);
  const tr = (cargo.toolTriggers || []).find(t => t.layerId === layer.id);
  const reg = (tr && tr.region) ? tr.region : { x: 0.04, y: 0.72, w: 0.88, h: 0.16 };
  const style = 'left:' + (reg.x * 100).toFixed(1) + '%;top:' + (reg.y * 100).toFixed(1) + '%;width:' + (reg.w * 100).toFixed(1) + '%;min-height:' + (reg.h * 100).toFixed(1) + '%;';
  return '<div class="hidden-layer-cue" style="' + style + '" title="' + escapeHtml(layer.cue || '') + '">'
    + '<span class="hidden-cue-hint">' + escapeHtml(layer.cue || '희미한 흔적이 남아 있다.') + '</span>'
    + '<div class="hidden-layer-uv' + (revealed ? ' revealed' : '') + '" data-layer-id="' + escapeHtml(layer.id) + '">'
    + escapeHtml(layer.content)
    + '</div>'
    + '</div>';
}
