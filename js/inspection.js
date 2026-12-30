'use strict';

import {
  INSPECTION_TOOLS,
  HANDWRITING_SAMPLES,
  SENDER_REGISTRY,
  SLANG_GLOSSARY
} from './config.js';
import { SFX } from './sfx.js';
import { runtime, createDefaultInvestigation, saveProgress } from './state.js';
import { escapeHtml, isOverhaulActive } from './logic.js';
import { $, toast } from './ui-hud.js';
import {
  shiftChosung,
  extractRulerChars,
  extractNthWords,
  validateSpacingChoice,
  validateTypoPicks,
  renderCipherPanelHtml
} from './ciphers.js';

// GDD v5 Stage 1 & Stage 2 — 종이 조사 도구(T01~T08) · 손상 · 숨은 층 · 수첩 · 대조/명부/은어 모듈.
// 의존 방향: config / sfx / state / logic / ui-hud / ciphers 만 참조 (순환 참조 0).

let _activeTool = null;
let _activeCleanup = null;
let _emptyNoteShownKey = null;
let _trayTab = '전체';
let _recentTools = [];
let _candleCtx = null;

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
  if (!Array.isArray(inv.handwritingArchive)) inv.handwritingArchive = [];
  if (!inv.cipherAttempts || typeof inv.cipherAttempts !== 'object') inv.cipherAttempts = {};
  return inv;
}

export function initDayTools(dayNum, dayObj, s) {
  const st = s || runtime.state;
  const inv = ensureInvestigationState(st);
  if (isOverhaulActive(Object.assign({}, st, { day: dayNum }))) {
    Object.values(INSPECTION_TOOLS).forEach(spec => {
      if (spec.unlockDay <= dayNum && !inv.unlockedTools.includes(spec.id)) {
        inv.unlockedTools.push(spec.id);
      }
    });
  }
  if (Array.isArray(dayObj && dayObj.toolsUnlocked)) {
    for (const tid of dayObj.toolsUnlocked) {
      if (INSPECTION_TOOLS[tid] && !inv.unlockedTools.includes(tid)) inv.unlockedTools.push(tid);
    }
  }
  // GDD §5.3: D9부터 이전 편지를 놓쳐도 대조가 막히지 않도록 기본 견본 제공
  if (dayNum >= 9 && !inv.handwritingArchive.some(a => a.handwritingId === 'hw_deungbul')) {
    inv.handwritingArchive.push({
      cargoId: 'SAMPLE-D8',
      senderName: '배정숙 (접수 사본)',
      handwritingId: 'hw_deungbul',
      excerpt: '창가의 화분에 물을 자주 주렴.'
    });
  }
  if (!inv.toolUsesToday || typeof inv.toolUsesToday !== 'object') inv.toolUsesToday = {};
  return inv;
}

export function archiveHandwritingSample(cargo, s) {
  if (!cargo || !cargo.handwritingId) return;
  const inv = ensureInvestigationState(s);
  if (inv.handwritingArchive.some(a => a.cargoId === cargo.id)) return;
  inv.handwritingArchive.push({
    cargoId: cargo.id,
    senderName: cargo.senderName || cargo.visitor || '미상',
    handwritingId: cargo.handwritingId,
    excerpt: String(cargo.body || '').slice(0, 40)
  });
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
  if (!cargoId) return { toolsUsed: [], revealedLayers: [], outcomeApplied: false, damage: {}, burned: false };
  if (!inv.cargoState[cargoId]) {
    inv.cargoState[cargoId] = { toolsUsed: [], revealedLayers: [], outcomeApplied: false, damage: {}, burned: false };
  }
  const cs = inv.cargoState[cargoId];
  if (!Array.isArray(cs.toolsUsed)) cs.toolsUsed = [];
  if (!Array.isArray(cs.revealedLayers)) cs.revealedLayers = [];
  if (!cs.damage || typeof cs.damage !== 'object') cs.damage = {};
  if (typeof cs.burned !== 'boolean') cs.burned = false;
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
  // T07/T04/T06: 같은 화물에서 이미 비용을 낸 경우 재열람·모드 전환 무료
  if (['T04', 'T06', 'T07'].includes(toolId) && cs.toolsUsed.includes(toolId)) return true;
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
  if (cargo && getCargoInspection(cargo.id, st).burned) {
    return { ok: false, reason: '손상된 화물에는 더 이상 도구를 쓸 수 없습니다.' };
  }
  const dObj = runtime.DAYS_DATA && runtime.DAYS_DATA[st.day];
  const rest = isToolRestricted(toolId, dObj, st.clockMins);
  if (rest && rest.mode === 'ban') return { ok: false, reason: rest.reason || '감찰 지시로 봉인된 도구입니다.' };
  const free = isToolAlreadyFreeOnCargo(toolId, cargo, st);
  if (free) return { ok: true, free: true, remaining: getRemainingToolUses(toolId, st), restriction: rest };
  const rem = getRemainingToolUses(toolId, st);
  if (spec.dailyUses && rem <= 0) return { ok: false, reason: spec.name + ' 배터리를 오늘 모두 사용했습니다. (0/' + spec.dailyUses + ')' };
  if (spec.creditCost && st.credits < spec.creditCost) return { ok: false, reason: '잔고가 부족합니다.' };
  return { ok: true, free: false, remaining: rem, restriction: rest };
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
    if (check.restriction && check.restriction.mode === 'flavor') {
      toast(check.restriction.reason || '감찰관이 사용 기록을 적었습니다.', 'warn');
    }
    if (typeof onPersist === 'function') onPersist();
    else saveProgress();
  }
  _recentTools = [toolId].concat(_recentTools.filter(id => id !== toolId)).slice(0, 4);
  return { ok: true, free: check.free, remaining: getRemainingToolUses(toolId, st) };
}

export function revealHiddenLayer(cargo, layer, s, toolLabel = 'T02') {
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
    const tr = (cargo.toolTriggers || []).find(t => t.layerId === layer.id);
    inv.notebook.push({
      day: st.day,
      cargoId: cargo.id,
      tool: (tr && tr.tool) || toolLabel,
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
  if (!cargo) return false;
  if (cargo.handwritingId) archiveHandwritingSample(cargo, st);
  if (!Array.isArray(cargo.hiddenLayers) || !cargo.hiddenLayers.length) return false;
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
      appliedAny = true;
    }
    if (out.ghostReport) {
      st.flags['등불.신고수'] = (Number(st.flags['등불.신고수']) || 0) + 1;
      if (cargo.id === 'D26-N1' || Number(st.flags['등불.신고수']) >= 2) {
        st.flags['등불.체포'] = true;
      }
      appliedAny = true;
    }
    if (out.dictReport && outcomeKey === 'reported') {
      st.flags['사전연락망.신고'] = true;
      st.rating = Math.min(100, (st.rating || 0) + 3);
      st.credits = (st.credits || 0) + 5;
      appliedAny = true;
    }
    if (out.dictProtect && outcomeKey === 'delivered' && cs.revealedLayers.includes(layer.id)) {
      st.flags['사전연락망.보호수'] = (Number(st.flags['사전연락망.보호수']) || 0) + 1;
      st.T = Math.min(100, (st.T || 0) + 2);
      appliedAny = true;
    }
  }
  return appliedAny;
}

export function isUvArmed() {
  return _activeTool === 'T02';
}

export function isToolArmed(toolId) {
  return _activeTool === toolId;
}

export function getActiveTool() {
  return _activeTool;
}

export function disarmActiveTool() {
  if (!_activeTool && !_activeCleanup) return;
  const prev = _activeTool;
  _activeTool = null;
  _candleCtx = null;
  SFX.uvHum(false);
  SFX.irHum(false);
  if (runtime.timers.uv) { clearTimeout(runtime.timers.uv); runtime.timers.uv = null; }
  if (runtime.timers.candle) { clearInterval(runtime.timers.candle); runtime.timers.candle = null; }
  if (typeof _activeCleanup === 'function') {
    const fn = _activeCleanup;
    _activeCleanup = null;
    fn();
  }
  if (typeof document !== 'undefined') {
    if (prev) {
      const btn = document.getElementById('btn-tool-' + prev);
      if (btn) btn.classList.remove('armed');
    }
    const paper = $('cargo-paper');
    if (paper) paper.classList.remove('uv-active', 'mg-active', 'ir-active', 'candle-active');
  }
}

export function disarmUvTool() {
  disarmActiveTool();
}

export function abortRestrictedActiveTools(dayObj, clockMins) {
  if (!_activeTool) return false;
  const rest = isToolRestricted(_activeTool, dayObj, clockMins);
  if (rest && rest.mode === 'ban') {
    disarmActiveTool();
    toast(rest.reason || '감찰 지시로 도구를 즉시 회수했습니다. (손상 없음)', 'warn');
    return true;
  }
  return false;
}

export function openNotebookModal() {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('modal-notebook');
  if (existing) existing.remove();
  const inv = ensureInvestigationState();
  const entries = inv.notebook || [];
  const backdrop = document.createElement('div');
  backdrop.id = 'modal-notebook';
  backdrop.className = 'modal-backdrop active';
  backdrop.innerHTML =
    '<div class="modal-box" style="max-width:540px;">'
    + '<div class="modal-head"><span>조사 수첩 (무료 열람)</span><button id="btn-close-notebook" style="padding:2px 8px;">✕</button></div>'
    + (entries.length === 0
      ? '<div style="font-size:0.88rem;color:#9CB0C4;padding:18px 8px;text-align:center;">아직 발견한 숨은 단서가 없습니다.</div>'
      : entries.map(e => {
          const toolName = e.tool === 'CIPHER' ? '암호 해독' : ((INSPECTION_TOOLS[e.tool] && INSPECTION_TOOLS[e.tool].name) || e.tool);
          return '<div class="notebook-entry">'
            + '<div class="notebook-meta">D' + escapeHtml(e.day) + ' · ' + escapeHtml(e.cargoId) + ' · ' + escapeHtml(toolName) + '</div>'
            + '<div class="notebook-content">' + escapeHtml(e.content) + '</div>'
            + '</div>';
        }).join(''))
    + '</div>';
  document.body.appendChild(backdrop);
  backdrop.querySelector('#btn-close-notebook').addEventListener('click', () => backdrop.remove());
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
}

function getOrderedUnlockedTools(inv) {
  const unlocked = (inv.unlockedTools || []).filter(id => INSPECTION_TOOLS[id]);
  if (unlocked.length <= 4) return unlocked;
  if (_trayTab !== '전체') return unlocked.filter(id => INSPECTION_TOOLS[id].category === _trayTab);
  const rec = _recentTools.filter(id => unlocked.includes(id));
  const rest = unlocked.filter(id => !rec.includes(id));
  return rec.concat(rest);
}

function getToolCostLabel(toolId, cargo, s) {
  const spec = INSPECTION_TOOLS[toolId];
  const free = cargo ? isToolAlreadyFreeOnCargo(toolId, cargo, s) : false;
  if (free) return '재열람 무료';
  const parts = [spec.timeMins + '분'];
  if (spec.dailyUses) parts.push(getRemainingToolUses(toolId, s) + '/' + spec.dailyUses);
  if (spec.creditCost) parts.push('₵' + spec.creditCost);
  return parts.join(' · ');
}

function renderToolIcon(toolId) {
  if (toolId === 'T02') {
    return '<svg width="20" height="20" viewBox="0 0 28 28"><rect x="4" y="10" width="14" height="8" rx="2" fill="#3B2563" stroke="#C4B5FD" stroke-width="1.8"/><polygon points="18,11 26,6 26,22 18,17" fill="rgba(167,139,250,0.48)"/></svg>';
  }
  if (toolId === 'T01') return '🔍';
  if (toolId === 'T03') return '▦';
  if (toolId === 'T04') return '✒';
  if (toolId === 'T05') return '🕯';
  if (toolId === 'T06') return '📖';
  if (toolId === 'T07') return '📏';
  if (toolId === 'T08') return '♨';
  return '•';
}

export function renderInspectionTray(containerEl, cargo, handlers = {}) {
  if (!containerEl || !isOverhaulActive()) return;
  const { onJudgmentAction, spendGameMinutes, onBurn, onRefresh } = handlers;
  const s = runtime.state;
  const inv = ensureInvestigationState(s);
  const dObj = runtime.DAYS_DATA && runtime.DAYS_DATA[s.day];
  const allUnlocked = (inv.unlockedTools || []).filter(id => INSPECTION_TOOLS[id]);
  const shownTools = getOrderedUnlockedTools(inv);

  if (allUnlocked.length === 0) {
    containerEl.innerHTML =
      '<div class="tray-section-head"><span>조사 도구</span><button id="btn-open-notebook" class="tray-notebook-btn" type="button">수첩 (' + inv.notebook.length + ')</button></div>'
      + '<div class="tray-hint">아직 지급된 종이 조사 도구가 없습니다. (D2부터 지급)</div>';
    const nb = containerEl.querySelector('#btn-open-notebook');
    if (nb) nb.addEventListener('click', openNotebookModal);
    return;
  }

  const tabsHtml = allUnlocked.length >= 4
    ? '<div class="tray-tabs">' + ['전체', '비추기', '대조', '약품'].map(t =>
        '<button type="button" class="tray-tab-btn' + (_trayTab === t ? ' active' : '') + '" data-tray-tab="' + t + '">' + t + '</button>'
      ).join('') + '</div>'
    : '';

  const newlyUnlocked = Array.isArray(dObj && dObj.toolsUnlocked) ? dObj.toolsUnlocked : [];

  const cardsHtml = shownTools.map(tid => {
    const spec = INSPECTION_TOOLS[tid];
    const check = cargo ? canUseToolOnCargo(tid, cargo, s) : { ok: false, reason: '화물이 책상에 오른 뒤 사용하세요.' };
    const rest = isToolRestricted(tid, dObj, s.clockMins);
    const banned = !!(rest && rest.mode === 'ban');
    const flavor = !!(rest && rest.mode === 'flavor');
    const armed = _activeTool === tid;
    const isNew = newlyUnlocked.includes(tid);
    const cls = ['tool-card', 'tool-' + tid.toLowerCase()];
    if (armed) cls.push('armed');
    if (banned) cls.push('sealed');
    else if (!cargo || (!check.ok && !armed)) cls.push('depleted');
    const badge = banned
      ? '<span class="tool-sealed-tag">봉인</span>'
      : (isNew ? '<span class="tool-glow-tag">NEW</span>' : (flavor ? '<span class="tool-watch-tag">주시</span>' : ''));
    return '<button id="btn-tool-' + tid + '" type="button" class="' + cls.join(' ') + '" data-tool="' + tid + '"'
      + ' title="' + escapeHtml(banned ? rest.reason : spec.desc) + '">'
      + badge
      + '<span class="tool-icon-uv" aria-hidden="true">' + renderToolIcon(tid) + '</span>'
      + '<span class="tool-name">' + escapeHtml(spec.name) + '</span>'
      + '<span class="tool-cost">' + escapeHtml(banned ? '감찰 봉인' : getToolCostLabel(tid, cargo, s)) + '</span>'
      + '</button>';
  }).join('');

  containerEl.innerHTML =
    '<div class="tray-section-head"><span>조사 도구 · ' + allUnlocked.length + '종</span><button id="btn-open-notebook" class="tray-notebook-btn" type="button">수첩 (' + inv.notebook.length + ')</button></div>'
    + tabsHtml
    + '<div class="tray-tools-grid' + (allUnlocked.length >= 2 ? ' multi' : '') + '">' + cardsHtml + '</div>'
    + '<div class="tray-hint">' + (_activeTool ? 'Esc 취소 · 종이에 대어 조사하세요' : '드래그하거나 클릭해 조사하세요') + '</div>';

  const nbBtn = containerEl.querySelector('#btn-open-notebook');
  if (nbBtn) nbBtn.addEventListener('click', openNotebookModal);

  containerEl.querySelectorAll('[data-tray-tab]').forEach(tb => {
    tb.addEventListener('click', () => {
      _trayTab = tb.dataset.trayTab;
      renderInspectionTray(containerEl, cargo, handlers);
    });
  });

  const refresh = () => {
    renderInspectionTray(containerEl, cargo, handlers);
    if (typeof onRefresh === 'function') onRefresh();
  };

  shownTools.forEach(tid => {
    const btn = containerEl.querySelector('#btn-tool-' + tid);
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (_activeTool === tid) {
        disarmActiveTool();
        refresh();
        return;
      }
      if (!cargo || !s.envelopeOpened || s.stamped || s.dilemmaOpen) {
        toast('화물을 펼친 뒤 조사 도구를 사용할 수 있습니다.', 'warn');
        return;
      }
      const cCheck = canUseToolOnCargo(tid, cargo, s);
      if (!cCheck.ok) {
        SFX.warn();
        toast(cCheck.reason, 'warn');
        return;
      }
      activateTool(tid, cargo, { onJudgmentAction, spendGameMinutes, onBurn, onRefresh: refresh });
    });
  });
}

function activateTool(tid, cargo, handlers) {
  disarmActiveTool();
  const paper = $('cargo-paper');
  if (tid === 'T01') {
    _activeTool = 'T01';
    SFX.magnifierSlide();
    if (paper) paper.classList.add('mg-active');
    handlers.onRefresh();
    attachSpotOverlay(paper, cargo, 'T01', handlers);
  } else if (tid === 'T02') {
    _activeTool = 'T02';
    SFX.uvSwitch();
    SFX.uvHum(true);
    if (paper) paper.classList.add('uv-active');
    handlers.onRefresh();
    attachSpotOverlay(paper, cargo, 'T02', handlers);
  } else if (tid === 'T03') {
    openStencilModal(cargo, handlers);
  } else if (tid === 'T04') {
    openHandwritingModal(cargo, handlers);
  } else if (tid === 'T05') {
    _activeTool = 'T05';
    SFX.candleLight();
    if (paper) paper.classList.add('candle-active');
    handlers.onRefresh();
    attachCandlePanel(paper, cargo, handlers);
  } else if (tid === 'T06') {
    openSlangModal(cargo, handlers);
  } else if (tid === 'T07') {
    openRulerPanel(cargo, handlers);
  } else if (tid === 'T08') {
    _activeTool = 'T08';
    SFX.irHum(true);
    if (paper) paper.classList.add('ir-active');
    handlers.onRefresh();
    attachSpotOverlay(paper, cargo, 'T08', handlers);
  }
}

function attachSpotOverlay(paperEl, cargo, toolId, { onJudgmentAction, spendGameMinutes, onRefresh } = {}) {
  if (!paperEl || !cargo) return;
  const s = runtime.state;
  const spec = INSPECTION_TOOLS[toolId];
  const radius = spec.radiusPx || 120;
  const layerData = (cargo.hiddenLayers || []).find(l => (cargo.toolTriggers || []).some(t => t.tool === toolId && t.layerId === l.id)) || null;
  const trigger = layerData ? (cargo.toolTriggers || []).find(t => t.tool === toolId && t.layerId === layerData.id) : null;
  const alreadyRevealed = layerData ? hasRevealedLayer(cargo, layerData.id, s) : false;

  const clsName = toolId === 'T01' ? 'mg-overlay' : (toolId === 'T08' ? 'ir-overlay' : 'uv-overlay');
  const ringCls = toolId === 'T01' ? 'mg-lens-ring' : (toolId === 'T08' ? 'ir-beam-ring' : 'uv-beam-ring');
  const prev = paperEl.querySelector('.uv-overlay, .mg-overlay, .ir-overlay');
  if (prev) prev.remove();
  const overlay = document.createElement('div');
  overlay.className = clsName;
  const beam = document.createElement('div');
  beam.className = ringCls;
  overlay.appendChild(beam);
  paperEl.appendChild(overlay);

  let charged = false;
  let dwellTimer = null;
  let emptyShown = false;

  const chargeIfNeeded = () => {
    if (charged) return true;
    const res = beginToolUseOnCargo(toolId, cargo, { spendGameMinutes });
    if (!res.ok) {
      SFX.warn();
      toast(res.reason, 'warn');
      disarmActiveTool();
      return false;
    }
    charged = true;
    if (!res.free && typeof onJudgmentAction === 'function') onJudgmentAction(toolId);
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
      const targetEl = paperEl.querySelector('[data-cue-layer="' + layerData.id + '"]') || paperEl.querySelector('.hidden-layer-cue');
      let rx = trigger.region.x * rect.width;
      let ry = trigger.region.y * rect.height;
      let rw = trigger.region.w * rect.width;
      let rh = trigger.region.h * rect.height;
      if (targetEl) {
        const cr = targetEl.getBoundingClientRect();
        if (cr.width > 0 && cr.height > 0) {
          rx = cr.left - rect.left;
          ry = cr.top - rect.top;
          rw = cr.width;
          rh = cr.height;
        }
      }
      const cx = Math.max(rx, Math.min(x, rx + rw));
      const cy = Math.max(ry, Math.min(y, ry + rh));
      const hit = Math.hypot(x - cx, y - cy) <= radius * 0.94;
      if (hit) {
        if (!dwellTimer) {
          dwellTimer = setTimeout(() => {
            dwellTimer = null;
            const newly = revealHiddenLayer(cargo, layerData, s, toolId);
            paperEl.querySelectorAll('[data-layer-id="' + layerData.id + '"]').forEach(el => el.classList.add('revealed'));
            if (newly) {
              toast(spec.name + ' 발견: 숨은 기록이 드러났습니다. (수첩에 자동 기록됨)');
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
    } else if (!layerData && !emptyShown && _emptyNoteShownKey !== (cargo.id + '|' + toolId)) {
      emptyShown = true;
      _emptyNoteShownKey = cargo.id + '|' + toolId;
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
    paperEl.querySelectorAll('[data-layer-id="' + layerData.id + '"]').forEach(el => el.classList.add('revealed'));
  }

  _activeCleanup = () => {
    if (dwellTimer) { clearTimeout(dwellTimer); dwellTimer = null; }
    paperEl.removeEventListener('pointermove', onMove);
    paperEl.removeEventListener('pointerdown', onDown);
    if (overlay.parentNode) overlay.remove();
  };
}

export function attachUvOverlay(paperEl, cargo, opts = {}) {
  attachSpotOverlay(paperEl, cargo, 'T02', opts);
}

function openStencilModal(cargo, { onJudgmentAction, spendGameMinutes, onRefresh } = {}) {
  if (typeof document === 'undefined') return;
  const old = document.getElementById('modal-stencil');
  if (old) old.remove();
  const s = runtime.state;
  const layer = (cargo.hiddenLayers || []).find(l => (cargo.toolTriggers || []).some(t => t.tool === 'T03' && t.layerId === l.id));
  if (!layer || !Array.isArray(layer.insertGrid)) {
    const res = beginToolUseOnCargo('T03', cargo, { spendGameMinutes });
    if (res.ok) {
      if (!res.free && typeof onJudgmentAction === 'function') onJudgmentAction('T03');
      toast('이 화물에는 구멍 판에 맞출 첨부 격자가 없습니다.');
    }
    if (typeof onRefresh === 'function') onRefresh();
    return;
  }
  const grid = layer.insertGrid;
  const holes = new Set((layer.stencilHoles || []).map(([r, c]) => r + ':' + c));
  const already = hasRevealedLayer(cargo, layer.id, s);
  let aligned = already;

  const backdrop = document.createElement('div');
  backdrop.id = 'modal-stencil';
  backdrop.className = 'modal-backdrop active';
  const render = () => {
    const rowsHtml = grid.map((row, r) =>
      '<tr>' + row.map((cell, c) => {
        const isHole = aligned && holes.has(r + ':' + c);
        const cls = aligned ? (isHole ? 'stencil-cell hole' : 'stencil-cell masked') : 'stencil-cell';
        return '<td class="' + cls + '">' + escapeHtml(cell) + '</td>';
      }).join('') + '</tr>'
    ).join('');
    backdrop.innerHTML =
      '<div class="modal-box" style="max-width:480px;">'
      + '<div class="modal-head"><span>구멍 판 대조 (T03)</span><button id="btn-close-stencil" type="button" style="padding:2px 8px;">✕</button></div>'
      + '<div style="font-size:0.84rem;color:#B8C7D6;margin-bottom:8px;">첨부 격자 모서리에 판을 맞추면 구멍으로 숨은 문구가 보입니다. (잘못 놓으면 비용 없음)</div>'
      + '<table class="stencil-table">' + rowsHtml + '</table>'
      + '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">'
      + '<button id="btn-stencil-wrong" type="button" class="btn-secondary">비틀어 놓기 (취소 테스트)</button>'
      + '<button id="btn-stencil-align" type="button" class="btn-primary">' + (aligned ? '이미 정렬됨' : '네 모서리 맞추기 (10분)') + '</button>'
      + '</div>'
      + (aligned ? '<div class="stencil-result">구멍 해독: <strong>' + escapeHtml(layer.content) + '</strong></div>' : '')
      + '</div>';
    backdrop.querySelector('#btn-close-stencil').addEventListener('click', () => backdrop.remove());
    backdrop.querySelector('#btn-stencil-wrong').addEventListener('click', () => {
      SFX.warn();
      toast('판 모서리가 맞지 않아 되돌아왔습니다. (비용 차감 없음)', 'warn');
    });
    const alignBtn = backdrop.querySelector('#btn-stencil-align');
    alignBtn.disabled = aligned;
    alignBtn.addEventListener('click', () => {
      const res = beginToolUseOnCargo('T03', cargo, { spendGameMinutes });
      if (!res.ok) { toast(res.reason, 'warn'); return; }
      if (!res.free && typeof onJudgmentAction === 'function') onJudgmentAction('T03');
      SFX.stencilPlace();
      aligned = true;
      revealHiddenLayer(cargo, layer, s, 'T03');
      const paper = $('cargo-paper');
      if (paper) paper.querySelectorAll('[data-layer-id="' + layer.id + '"]').forEach(el => el.classList.add('revealed'));
      toast('구멍 판 발견: ' + layer.content + ' (수첩에 자동 기록됨)');
      if (typeof onRefresh === 'function') onRefresh();
      render();
    });
  };
  render();
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  document.body.appendChild(backdrop);
}

function openHandwritingModal(cargo, { onJudgmentAction, spendGameMinutes, onRefresh } = {}) {
  if (typeof document === 'undefined') return;
  const old = document.getElementById('modal-handwriting');
  if (old) old.remove();
  const s = runtime.state;
  const inv = ensureInvestigationState(s);
  const res = beginToolUseOnCargo('T04', cargo, { spendGameMinutes });
  if (!res.ok) { toast(res.reason, 'warn'); return; }
  if (!res.free && typeof onJudgmentAction === 'function') onJudgmentAction('T04');
  SFX.handwritingFlip();
  if (typeof onRefresh === 'function') onRefresh();

  const curHw = HANDWRITING_SAMPLES[cargo.handwritingId] || HANDWRITING_SAMPLES.hw_citizen_a;
  const layer = (cargo.hiddenLayers || []).find(l => (cargo.toolTriggers || []).some(t => t.tool === 'T04' && t.layerId === l.id)) || null;
  const refId = (layer && layer.handwritingRef) || 'hw_deungbul';
  const refHw = HANDWRITING_SAMPLES[refId] || HANDWRITING_SAMPLES.hw_deungbul;
  const isActuallySame = cargo.handwritingId === refId;
  let tab = 'compare';

  const backdrop = document.createElement('div');
  backdrop.id = 'modal-handwriting';
  backdrop.className = 'modal-backdrop active';
  const render = () => {
    const compareHtml =
      '<div class="hw-grid">'
      + '<div class="hw-card"><div class="hw-kicker">현재 편지 · ' + escapeHtml(cargo.senderName || cargo.visitor) + '</div>'
      + '<div class="hw-sample">' + escapeHtml(curHw.sample) + '</div>'
      + '<div class="hw-points"><div>• 시작: ' + escapeHtml(curHw.strokeStart) + '</div><div>• 기울기: ' + escapeHtml(curHw.slant) + '</div><div>• 끝맺음: ' + escapeHtml(curHw.strokeEnd) + '</div></div></div>'
      + '<div class="hw-card"><div class="hw-kicker">' + escapeHtml(refHw.label) + '</div>'
      + '<div class="hw-sample">' + escapeHtml(refHw.sample) + '</div>'
      + '<div class="hw-points"><div>• 시작: ' + escapeHtml(refHw.strokeStart) + '</div><div>• 기울기: ' + escapeHtml(refHw.slant) + '</div><div>• 끝맺음: ' + escapeHtml(refHw.strokeEnd) + '</div></div></div>'
      + '</div>'
      + '<div class="hw-actions">'
      + '<button id="btn-hw-same" type="button" class="btn-primary">같은 손</button>'
      + '<button id="btn-hw-diff" type="button" class="btn-secondary">다른 손</button>'
      + '</div>'
      + '<div id="hw-msg" class="hw-msg">세 곳(시작·기울기·끝맺음)을 비교해 판정하세요. 오답 재판정은 무료입니다.</div>';

    const regRows = SENDER_REGISTRY.map(r =>
      '<tr><td><strong>' + escapeHtml(r.name) + '</strong></td><td>' + escapeHtml(r.zone) + '</td><td class="' + (/사망|수배/.test(r.status) ? 'reg-alert' : '') + '">' + escapeHtml(r.status) + '</td><td>' + escapeHtml(r.note) + '</td></tr>'
    ).join('');
    const registryHtml =
      '<table class="reg-table"><thead><tr><th>이름</th><th>구역</th><th>상태</th><th>비고</th></tr></thead><tbody>' + regRows + '</tbody></table>'
      + '<div class="hw-archive-note">보관된 대필/필체 사본: ' + inv.handwritingArchive.length + '건</div>';

    backdrop.innerHTML =
      '<div class="modal-box" style="max-width:620px;">'
      + '<div class="modal-head"><span>필체 대조판 · 발신인 명부 (T04)</span><button id="btn-close-hw" type="button" style="padding:2px 8px;">✕</button></div>'
      + '<div class="hw-tabs">'
      + '<button id="btn-hw-tab-cmp" type="button" class="tray-tab-btn' + (tab === 'compare' ? ' active' : '') + '">필체 대조</button>'
      + '<button id="btn-hw-tab-reg" type="button" class="tray-tab-btn' + (tab === 'registry' ? ' active' : '') + '">발신인 명부</button>'
      + '</div>'
      + (tab === 'compare' ? compareHtml : registryHtml)
      + '</div>';

    backdrop.querySelector('#btn-close-hw').addEventListener('click', () => backdrop.remove());
    backdrop.querySelector('#btn-hw-tab-cmp').addEventListener('click', () => { tab = 'compare'; render(); });
    backdrop.querySelector('#btn-hw-tab-reg').addEventListener('click', () => { tab = 'registry'; render(); });

    const onJudge = (guessSame) => {
      const msgEl = backdrop.querySelector('#hw-msg');
      if (guessSame === isActuallySame) {
        if (layer && isActuallySame) {
          revealHiddenLayer(cargo, layer, s, 'T04');
          const paper = $('cargo-paper');
          if (paper) paper.querySelectorAll('[data-layer-id="' + layer.id + '"]').forEach(el => el.classList.add('revealed'));
          if (msgEl) msgEl.textContent = '✓ 일치 확인: ' + layer.content + ' (수첩 기록됨)';
          toast('필체 확인: ' + layer.content);
        } else if (msgEl) {
          msgEl.textContent = '✓ 대조 완료: 다른 필체입니다.';
        }
        if (typeof onRefresh === 'function') onRefresh();
      } else if (msgEl) {
        SFX.warn();
        msgEl.textContent = '다시 비교해 보십시오. (재판정 무료)';
      }
    };
    const sameBtn = backdrop.querySelector('#btn-hw-same');
    const diffBtn = backdrop.querySelector('#btn-hw-diff');
    if (sameBtn) sameBtn.addEventListener('click', () => onJudge(true));
    if (diffBtn) diffBtn.addEventListener('click', () => onJudge(false));
  };
  render();
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  document.body.appendChild(backdrop);
}

function attachCandlePanel(paperEl, cargo, { onJudgmentAction, spendGameMinutes, onBurn, onRefresh } = {}) {
  if (!paperEl || !cargo) return;
  const s = runtime.state;
  const cs = getCargoInspection(cargo.id, s);
  const thr = cargo.damageThreshold || { heatWarnSec: 2.8, burnSec: 3.5 };
  const warnSec = thr.heatWarnSec || 2.8;
  const burnSec = thr.burnSec || 3.5;
  const revealSec = 1.2;
  const layer = (cargo.hiddenLayers || []).find(l => (cargo.toolTriggers || []).some(t => t.tool === 'T05' && t.layerId === l.id)) || null;
  let elapsed = Number(cs.damage.heatSec) || 0;
  let charged = cs.toolsUsed.includes('T05');
  let warned = elapsed >= warnSec;

  const old = paperEl.querySelector('.candle-panel');
  if (old) old.remove();
  const panel = document.createElement('div');
  panel.className = 'candle-panel';
  panel.innerHTML =
    '<div class="candle-head"><span>🕯 촛불 가열 (T05)</span><span id="candle-timer">' + elapsed.toFixed(1) + 's / ' + burnSec.toFixed(1) + 's</span></div>'
    + '<div class="candle-bar"><div id="candle-fill" class="candle-fill" style="width:' + Math.min(100, (elapsed / burnSec) * 100).toFixed(1) + '%"></div></div>'
    + '<div class="candle-btns">'
    + '<button id="btn-candle-hold" type="button" class="btn-secondary">눌러서 가열 (떼면 멈춤)</button>'
    + '<button id="btn-candle-step" type="button" class="btn-primary">단계 가열 +0.4초</button>'
    + '</div>'
    + '<div class="candle-note">1.2초부터 글씨 발현 · 2.8초 경고 · 3.5초 초과 시 종이 소실</div>';
  paperEl.appendChild(panel);

  const timerEl = panel.querySelector('#candle-timer');
  const fillEl = panel.querySelector('#candle-fill');

  const updateHeat = (deltaSec, { stopAtWarn = false } = {}) => {
    const dObj = runtime.DAYS_DATA && runtime.DAYS_DATA[s.day];
    if (abortRestrictedActiveTools(dObj, s.clockMins)) return;
    if (!charged) {
      const res = beginToolUseOnCargo('T05', cargo, { spendGameMinutes });
      if (!res.ok) { toast(res.reason, 'warn'); disarmActiveTool(); return; }
      charged = true;
      if (!res.free && typeof onJudgmentAction === 'function') onJudgmentAction('T05');
      if (typeof onRefresh === 'function') onRefresh();
    }
    elapsed = Math.round((elapsed + deltaSec) * 100) / 100;
    if (stopAtWarn && elapsed > warnSec && (elapsed - deltaSec) < warnSec) {
      elapsed = warnSec;
    }
    cs.damage.heatSec = elapsed;
    saveProgress();
    if (timerEl) timerEl.textContent = elapsed.toFixed(1) + 's / ' + burnSec.toFixed(1) + 's';
    if (fillEl) {
      fillEl.style.width = Math.min(100, (elapsed / burnSec) * 100).toFixed(1) + '%';
      fillEl.classList.toggle('warn', elapsed >= warnSec);
    }
    paperEl.classList.toggle('scorch-warn', elapsed >= warnSec);

    if (elapsed >= revealSec && elapsed <= burnSec && layer && !hasRevealedLayer(cargo, layer.id, s)) {
      revealHiddenLayer(cargo, layer, s, 'T05');
      paperEl.querySelectorAll('[data-layer-id="' + layer.id + '"]').forEach(el => el.classList.add('revealed'));
      toast('촛불 발현: ' + layer.content + ' (수첩에 자동 기록됨)');
      if (typeof onRefresh === 'function') onRefresh();
    }
    if (elapsed >= warnSec && !warned) {
      warned = true;
      SFX.candleBurn();
      toast('⚠ 가장자리가 그을리고 있습니다! 즉시 떼세요.', 'warn');
    }
    if (elapsed > burnSec && !cs.burned) {
      cs.burned = true;
      cargo._burned = true;
      saveProgress();
      SFX.candleBurn();
      toast('🔥 종이가 타서 소실되었습니다! (민원 +1 · 평정 -3)', 'err');
      disarmActiveTool();
      if (typeof onBurn === 'function') onBurn(cargo);
    }
  };

  _candleCtx = { applyStep: (sec) => updateHeat(sec) };

  let holdTimer = null;
  const stopHold = () => {
    if (holdTimer) { clearInterval(holdTimer); holdTimer = null; runtime.timers.candle = null; }
  };
  const holdBtn = panel.querySelector('#btn-candle-hold');
  holdBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stopHold();
    holdTimer = setInterval(() => updateHeat(0.1), 100);
    runtime.timers.candle = holdTimer;
  });
  holdBtn.addEventListener('pointerup', stopHold);
  holdBtn.addEventListener('pointercancel', stopHold);
  holdBtn.addEventListener('pointerleave', stopHold);

  const stepBtn = panel.querySelector('#btn-candle-step');
  stepBtn.addEventListener('click', () => {
    updateHeat(0.4, { stopAtWarn: !!s.settings.steppedHazard });
  });

  _activeCleanup = () => {
    stopHold();
    paperEl.classList.remove('scorch-warn');
    if (panel.parentNode) panel.remove();
  };
}

export function stepActiveCandleForTest(deltaSec) {
  if (_candleCtx && typeof _candleCtx.applyStep === 'function') _candleCtx.applyStep(deltaSec);
}

function openSlangModal(cargo, { onJudgmentAction, spendGameMinutes, onRefresh } = {}) {
  if (typeof document === 'undefined') return;
  const old = document.getElementById('modal-slang');
  if (old) old.remove();
  const s = runtime.state;
  const res = beginToolUseOnCargo('T06', cargo, { spendGameMinutes });
  if (!res.ok) { toast(res.reason, 'warn'); return; }
  if (!res.free && typeof onJudgmentAction === 'function') onJudgmentAction('T06');
  SFX.slangPage();
  if (typeof onRefresh === 'function') onRefresh();

  const matchingLayer = (cargo.hiddenLayers || []).find(l => l.slangKey) || null;
  const backdrop = document.createElement('div');
  backdrop.id = 'modal-slang';
  backdrop.className = 'modal-backdrop active';
  backdrop.innerHTML =
    '<div class="modal-box" style="max-width:500px;">'
    + '<div class="modal-head"><span>은어·방언 수첩 (T06)</span><button id="btn-close-slang" type="button" style="padding:2px 8px;">✕</button></div>'
    + '<div class="slang-list">'
    + SLANG_GLOSSARY.map((it, idx) =>
        '<button type="button" class="slang-item" data-slang-idx="' + idx + '">'
        + '<strong>' + escapeHtml(it.term) + '</strong> <span class="slang-kind">' + escapeHtml(it.kind) + '</span>'
        + '<div class="slang-mean">' + escapeHtml(it.meaning) + '</div>'
        + '</button>'
      ).join('')
    + '</div>'
    + '<div id="slang-msg" class="hw-msg">조회할 항목을 누르면 현재 화물과의 일치 여부를 기록합니다.</div>'
    + '</div>';
  backdrop.querySelector('#btn-close-slang').addEventListener('click', () => backdrop.remove());
  backdrop.querySelectorAll('[data-slang-idx]').forEach(btn => {
    btn.addEventListener('click', () => {
      const it = SLANG_GLOSSARY[Number(btn.dataset.slangIdx)];
      const msgEl = backdrop.querySelector('#slang-msg');
      if (matchingLayer && matchingLayer.slangKey === it.term) {
        revealHiddenLayer(cargo, matchingLayer, s, 'T06');
        const paper = $('cargo-paper');
        if (paper) paper.querySelectorAll('[data-layer-id="' + matchingLayer.id + '"]').forEach(el => el.classList.add('revealed'));
        if (msgEl) msgEl.textContent = '✓ 일치 확인: ' + matchingLayer.content + ' (수첩 기록됨)';
        toast('은어 확인: ' + matchingLayer.content);
        if (typeof onRefresh === 'function') onRefresh();
      } else if (msgEl) {
        msgEl.textContent = '이 화물과 직접 연결되지 않는 항목입니다: 「' + it.term + '」';
      }
    });
  });
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  document.body.appendChild(backdrop);
}

function openRulerPanel(cargo, { onJudgmentAction, spendGameMinutes, onRefresh } = {}) {
  if (typeof document === 'undefined') return;
  const old = document.getElementById('modal-ruler');
  if (old) old.remove();
  const s = runtime.state;
  const layer = (cargo.hiddenLayers || []).find(l => (cargo.toolTriggers || []).some(t => t.tool === 'T07' && t.layerId === l.id)) || null;
  const res = beginToolUseOnCargo('T07', cargo, { spendGameMinutes });
  if (!res.ok) { toast(res.reason, 'warn'); return; }
  if (!res.free && typeof onJudgmentAction === 'function') onJudgmentAction('T07');
  SFX.rulerSlide();
  if (typeof onRefresh === 'function') onRefresh();

  const lines = (layer && Array.isArray(layer.insertLines)) ? layer.insertLines : String(cargo.body || '').split('\n');
  let mode = 'first';
  const backdrop = document.createElement('div');
  backdrop.id = 'modal-ruler';
  backdrop.className = 'modal-backdrop active';
  const render = () => {
    const out = extractRulerChars(lines, mode);
    const matched = !!(layer && layer.cipher && layer.cipher.targetMode === mode && out === layer.cipher.expected);
    if (matched && !hasRevealedLayer(cargo, layer.id, s)) {
      revealHiddenLayer(cargo, layer, s, 'T07');
      const paper = $('cargo-paper');
      if (paper) paper.querySelectorAll('[data-layer-id="' + layer.id + '"]').forEach(el => el.classList.add('revealed'));
      toast('읽기 자 발견: 「' + out + '」 (수첩에 자동 기록됨)');
      if (typeof onRefresh === 'function') onRefresh();
    }
    backdrop.innerHTML =
      '<div class="modal-box" style="max-width:500px;">'
      + '<div class="modal-head"><span>세로·끝 글자 읽기 자 (T07)</span><button id="btn-close-ruler" type="button" style="padding:2px 8px;">✕</button></div>'
      + '<div class="ruler-modes">'
      + [['first', '첫 글자'], ['last', '끝 글자'], ['diagonal', '대각선']].map(([m, lbl]) =>
          '<button type="button" class="tray-tab-btn' + (mode === m ? ' active' : '') + '" data-ruler-mode="' + m + '">' + lbl + '</button>'
        ).join('')
      + '</div>'
      + '<div class="ruler-lines">' + lines.map(ln => '<div>' + escapeHtml(ln) + '</div>').join('') + '</div>'
      + '<div class="ruler-output' + (matched ? ' matched' : '') + '">읽힌 글자: <strong>' + escapeHtml(out) + '</strong>' + (matched ? ' ✓ 암호명 확인!' : '') + '</div>'
      + '<div class="hw-msg">첫 사용만 10분 차감되며, 모드 전환은 무료입니다.</div>'
      + '</div>';
    backdrop.querySelector('#btn-close-ruler').addEventListener('click', () => backdrop.remove());
    backdrop.querySelectorAll('[data-ruler-mode]').forEach(b => {
      b.addEventListener('click', () => { mode = b.dataset.rulerMode; SFX.rulerSlide(); render(); });
    });
  };
  render();
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  document.body.appendChild(backdrop);
}

export function renderHiddenLayerCueHtml(cargo, s) {
  if (!cargo || !Array.isArray(cargo.hiddenLayers) || !cargo.hiddenLayers.length) return '';
  if (!isOverhaulActive(s)) return '';
  const marginLayers = cargo.hiddenLayers.filter(l => l.side !== 'insert');
  const irInsert = cargo.hiddenLayers.find(l => l.side === 'insert' && (cargo.toolTriggers || []).some(t => t.tool === 'T08' && t.layerId === l.id));
  const parts = [];
  marginLayers.forEach(layer => {
    const revealed = hasRevealedLayer(cargo, layer.id, s);
    const tr = (cargo.toolTriggers || []).find(t => t.layerId === layer.id);
    const isUv = tr && tr.tool === 'T02';
    parts.push(
      '<div class="hidden-layer-cue' + (isUv ? '' : ' cue-non-uv') + '" data-cue-layer="' + escapeHtml(layer.id) + '" title="' + escapeHtml(layer.cue || '') + '">'
      + '<span class="hidden-cue-hint">' + escapeHtml(layer.cue || '희미한 흔적이 남아 있다.') + '</span>'
      + '<div class="hidden-layer-uv' + (revealed ? ' revealed' : '') + '" data-layer-id="' + escapeHtml(layer.id) + '">'
      + escapeHtml(layer.content)
      + '</div></div>'
    );
  });
  if (irInsert) {
    const revealed = hasRevealedLayer(cargo, irInsert.id, s);
    parts.push(
      '<div class="hidden-layer-cue ir-redact-bar" data-cue-layer="' + escapeHtml(irInsert.id) + '">'
      + '<span class="hidden-cue-hint">' + escapeHtml(irInsert.cue || '검은 먹칠 띠') + '</span>'
      + '<div class="hidden-layer-ir' + (revealed ? ' revealed' : '') + '" data-layer-id="' + escapeHtml(irInsert.id) + '">'
      + escapeHtml(irInsert.content)
      + '</div></div>'
    );
  }
  return parts.join('');
}

export function renderAttachedInsertsHtml(cargo, s) {
  if (!cargo || !Array.isArray(cargo.hiddenLayers) || !isOverhaulActive(s)) return '';
  const inv = ensureInvestigationState(s);
  const inserts = cargo.hiddenLayers.filter(l => l.side === 'insert');
  if (!inserts.length) return '';
  const html = inserts.map(layer => {
    const revealed = hasRevealedLayer(cargo, layer.id, s);
    if (layer.cipher && ['C01', 'C02', 'C04', 'C05'].includes(layer.cipher.type)) {
      return renderCipherPanelHtml(layer, {
        attempts: inv.cipherAttempts[layer.id] || 0,
        revealed
      });
    }
    if (Array.isArray(layer.insertGrid)) {
      return '<div class="insert-note-card" data-cue-layer="' + escapeHtml(layer.id) + '">'
        + '<div class="cipher-tag">첨부 격자 쪽지 (구멍 판 T03)</div>'
        + '<div class="insert-cue">' + escapeHtml(layer.cue || '') + '</div>'
        + '<div class="hidden-layer-insert' + (revealed ? ' revealed' : '') + '" data-layer-id="' + escapeHtml(layer.id) + '">' + (revealed ? escapeHtml(layer.content) : '구멍 판으로 정렬하면 내용이 드러납니다.') + '</div>'
        + '</div>';
    }
    if (Array.isArray(layer.insertLines)) {
      return '<div class="insert-note-card" data-cue-layer="' + escapeHtml(layer.id) + '">'
        + '<div class="cipher-tag">첨부 세 줄 메모 (읽기 자 T07)</div>'
        + '<div class="insert-lines">' + layer.insertLines.map(ln => '<div>' + escapeHtml(ln) + '</div>').join('') + '</div>'
        + '<div class="hidden-layer-insert' + (revealed ? ' revealed' : '') + '" data-layer-id="' + escapeHtml(layer.id) + '">' + (revealed ? escapeHtml(layer.content) : '') + '</div>'
        + '</div>';
    }
    if (layer.slangKey) {
      return '<div class="insert-note-card" data-cue-layer="' + escapeHtml(layer.id) + '">'
        + '<div class="cipher-tag">첨부 쪽지 (은어 수첩 T06)</div>'
        + '<div class="insert-cue">' + escapeHtml(layer.cue || '') + '</div>'
        + '<div class="hidden-layer-insert' + (revealed ? ' revealed' : '') + '" data-layer-id="' + escapeHtml(layer.id) + '">' + (revealed ? escapeHtml(layer.content) : '') + '</div>'
        + '</div>';
    }
    return '';
  }).join('');
  return html ? '<div class="attached-inserts-wrap">' + html + '</div>' : '';
}

export function bindAttachedInserts(containerEl, cargo, { spendGameMinutes, onJudgmentAction, onRefresh } = {}) {
  if (!containerEl || !cargo || !Array.isArray(cargo.hiddenLayers)) return;
  const s = runtime.state;
  const inv = ensureInvestigationState(s);

  const chargeFirstCipher = (layerId) => {
    const prev = inv.cipherAttempts[layerId] || 0;
    inv.cipherAttempts[layerId] = prev + 1;
    if (prev === 0 && typeof spendGameMinutes === 'function') {
      spendGameMinutes(5);
      if (typeof onJudgmentAction === 'function') onJudgmentAction('CIPHER');
    }
    saveProgress();
  };

  containerEl.querySelectorAll('.cipher-panel[data-layer-id]').forEach(panel => {
    const layerId = panel.dataset.layerId;
    const layer = cargo.hiddenLayers.find(l => l.id === layerId);
    if (!layer || !layer.cipher || hasRevealedLayer(cargo, layerId, s)) return;
    const cType = layer.cipher.type;

    const refreshPanel = () => {
      const wrap = containerEl.querySelector('.attached-inserts-wrap');
      if (wrap) {
        wrap.outerHTML = renderAttachedInsertsHtml(cargo, s);
        bindAttachedInserts(containerEl, cargo, { spendGameMinutes, onJudgmentAction, onRefresh });
      }
      if (typeof onRefresh === 'function') onRefresh();
    };

    if (cType === 'C01') {
      let shiftVal = 0;
      const valEl = panel.querySelector('[data-shift-val]');
      const prevEl = panel.querySelector('[data-c01-preview]');
      panel.querySelectorAll('[data-shift]').forEach(b => {
        b.addEventListener('click', () => {
          shiftVal += Number(b.dataset.shift);
          if (valEl) valEl.textContent = '이동 ' + shiftVal;
          if (prevEl) prevEl.textContent = shiftChosung(layer.encoded, shiftVal);
        });
      });
      const okBtn = panel.querySelector('[data-c01-confirm]');
      if (okBtn) okBtn.addEventListener('click', () => {
        chargeFirstCipher(layerId);
        const decoded = shiftChosung(layer.encoded, shiftVal);
        if (decoded === layer.content) {
          revealHiddenLayer(cargo, layer, s, 'CIPHER');
          toast('자모 암호 해독 완료: ' + layer.content);
        } else {
          SFX.warn();
          toast('뜻이 통하지 않습니다. 다이얼을 다시 돌려 보세요.', 'warn');
        }
        refreshPanel();
      });
    } else if (cType === 'C02') {
      panel.querySelectorAll('[data-c02-idx]').forEach(b => {
        b.addEventListener('click', () => {
          chargeFirstCipher(layerId);
          if (validateSpacingChoice(layer, Number(b.dataset.c02Idx))) {
            revealHiddenLayer(cargo, layer, s, 'CIPHER');
            toast('띄어쓰기 암호 해독 완료!');
          } else {
            SFX.warn();
            toast('그림의 대상을 기준으로 다시 띄어 읽어 보세요.', 'warn');
          }
          refreshPanel();
        });
      });
    } else if (cType === 'C04') {
      const picked = new Set();
      panel.querySelectorAll('[data-c04-widx]').forEach(b => {
        b.addEventListener('click', () => {
          const i = Number(b.dataset.c04Widx);
          if (picked.has(i)) picked.delete(i); else picked.add(i);
          b.classList.toggle('picked', picked.has(i));
        });
      });
      const autoBtn = panel.querySelector('[data-c04-auto]');
      if (autoBtn) autoBtn.addEventListener('click', () => {
        chargeFirstCipher(layerId);
        const out = extractNthWords(layer.encoded, layer.cipher.stride || 3);
        if (out === layer.content) {
          revealHiddenLayer(cargo, layer, s, 'CIPHER');
          toast('보조 암호 해독: ' + out);
        }
        refreshPanel();
      });
      const chkBtn = panel.querySelector('[data-c04-check]');
      if (chkBtn) chkBtn.addEventListener('click', () => {
        chargeFirstCipher(layerId);
        const words = String(layer.encoded || '').trim().split(/\s+/).filter(Boolean);
        const str = [...picked].sort((a, b) => a - b).map(i => words[i]).join(' ');
        if (str === layer.content) {
          revealHiddenLayer(cargo, layer, s, 'CIPHER');
          toast('보조 암호 해독: ' + str);
        } else {
          SFX.warn();
          toast('세 번째 낱말마다 다시 골라 보세요.', 'warn');
        }
        refreshPanel();
      });
    } else if (cType === 'C05') {
      const picked = new Array((layer.cipher.lines || []).length).fill('');
      const outEl = panel.querySelector('[data-c05-out]');
      panel.querySelectorAll('.typo-char-btn').forEach(b => {
        b.addEventListener('click', () => {
          const r = Number(b.dataset.ridx);
          panel.querySelectorAll('.typo-char-btn[data-ridx="' + r + '"]').forEach(x => x.classList.remove('picked'));
          b.classList.add('picked');
          picked[r] = b.dataset.ch;
          if (outEl) outEl.textContent = '모은 글자: ' + picked.map(c => c || '□').join('');
        });
      });
      const okBtn = panel.querySelector('[data-c05-confirm]');
      if (okBtn) okBtn.addEventListener('click', () => {
        chargeFirstCipher(layerId);
        if (validateTypoPicks(layer, picked)) {
          revealHiddenLayer(cargo, layer, s, 'CIPHER');
          toast('오타 암호 해독 완료: ' + layer.content);
        } else {
          SFX.warn();
          toast('틀린 글자를 다시 확인해 보세요.', 'warn');
        }
        refreshPanel();
      });
    }
  });
}
