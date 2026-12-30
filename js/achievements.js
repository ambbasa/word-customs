'use strict';

import { ACHIEVEMENTS_CATALOG, ENDINGS_CATALOG, STORAGE_KEYS } from './config.js';
import { runtime } from './state.js';

// GDD v5 §6.7 — 업적 30종 (캠페인 세이브와 분리된 영구 누적 저장소).
// 의존 방향: config / state 만 참조 (순환 참조 0).

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function defaultStore() {
  return {
    unlocked: {},
    stats: {
      dragStamps: [],
      ciphersDecoded: []
    }
  };
}

let _toastFn = null;
let _backend = null;

export function setAchievementToast(fn) {
  _toastFn = typeof fn === 'function' ? fn : null;
}

// Steamworks(Electron/Tauri 등) 외부 업적 백엔드 연동 브리지.
// adapter: { unlock?: (id: string) => void, syncAll?: (ids: string[]) => void }
export function registerAchievementBackend(adapter) {
  _backend = (adapter && typeof adapter === 'object') ? adapter : null;
  if (_backend && typeof _backend.syncAll === 'function') {
    const store = loadAchievements();
    try { _backend.syncAll(Object.keys(store.unlocked)); } catch {}
  }
}

function notifyUnlock(ach) {
  if (_toastFn) {
    _toastFn('🏆 업적 달성: ' + ach.name);
  }
}

export function loadAchievements() {
  try {
    if (typeof localStorage === 'undefined') return defaultStore();
    const raw = localStorage.getItem(STORAGE_KEYS.ACHIEVEMENTS);
    if (!raw) return defaultStore();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultStore();
    const out = defaultStore();
    if (parsed.unlocked && typeof parsed.unlocked === 'object') out.unlocked = parsed.unlocked;
    if (parsed.stats && typeof parsed.stats === 'object') {
      out.stats.dragStamps = Array.isArray(parsed.stats.dragStamps) ? parsed.stats.dragStamps : [];
      out.stats.ciphersDecoded = Array.isArray(parsed.stats.ciphersDecoded) ? parsed.stats.ciphersDecoded : [];
    }
    return out;
  } catch {
    return defaultStore();
  }
}

export function saveAchievements(store) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEYS.ACHIEVEMENTS, JSON.stringify(store));
  } catch {}
}

export function unlockAchievement(id) {
  const ach = ACHIEVEMENTS_CATALOG.find(a => a.id === id);
  if (!ach) return false;
  const store = loadAchievements();
  if (store.unlocked[id]) return false;
  store.unlocked[id] = { at: new Date().toISOString().slice(0, 10) };
  saveAchievements(store);
  if (_backend && typeof _backend.unlock === 'function') {
    try { _backend.unlock(id); } catch {}
  }
  notifyUnlock(ach);
  return true;
}

export function getUnlockedAchievementCount() {
  const store = loadAchievements();
  return ACHIEVEMENTS_CATALOG.filter(a => !!store.unlocked[a.id]).length;
}

export function recordDraggedStamp(kind) {
  if (!['pass', 'deny', 'edit', 'redact'].includes(kind)) return [];
  const store = loadAchievements();
  if (!store.stats.dragStamps.includes(kind)) {
    store.stats.dragStamps.push(kind);
    saveAchievements(store);
  }
  const got = [];
  if (['pass', 'deny', 'edit', 'redact'].every(k => store.stats.dragStamps.includes(k))) {
    if (unlockAchievement('A02')) got.push('A02');
  }
  return got;
}

export function recordDecodedCipher(cipherType) {
  const valid = ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07'];
  if (!valid.includes(cipherType)) return [];
  const store = loadAchievements();
  if (!store.stats.ciphersDecoded.includes(cipherType)) {
    store.stats.ciphersDecoded.push(cipherType);
    saveAchievements(store);
  }
  const got = [];
  if (valid.every(k => store.stats.ciphersDecoded.includes(k))) {
    if (unlockAchievement('A20')) got.push('A20');
  }
  return got;
}

export function evaluateAchievements(trigger, ctx = {}) {
  const s = ctx.state || runtime.state;
  if (!s) return [];
  const f = s.flags || {};
  const inv = s.investigation || {};
  const newly = [];
  const tryUnlock = (id, cond) => {
    if (cond && unlockAchievement(id)) newly.push(id);
  };

  if (trigger === 'cargo') {
    const cargo = ctx.cargo || {};
    tryUnlock('A01', s.day === 1 && s.dayProcessed >= 1);
    tryUnlock('A05', !!ctx.editedViolationWithP100);
    tryUnlock('A06', (s.E || 0) >= 10);
    tryUnlock('A07', cargo.id === 'D3-5' && f['D3.하준'] === 'PASS');
    tryUnlock('A09', s.day === 15 && !!cargo.bait && ctx.action === 'DENY');
    tryUnlock('A16', Number(f['방화.적발수'] || 0) >= 1);
    tryUnlock('A17', Number(f['방화.적발수'] || 0) >= 5);
    tryUnlock('A18', ['D9-N1', 'D13-N1', 'D20-N1', 'D26-N1'].some(cid => f['조사.' + cid + '.handwriting']));
    tryUnlock('A19', (f['조사.D9-N1.handwriting'] && f['조사.D13-N1.handwriting']) || !!f['조사.D20-N1.handwriting']);
    tryUnlock('A21', Number(f['사전연락망.보호수'] || 0) >= 3);
  }

  if (trigger === 'reveal') {
    const tool = ctx.tool || '';
    tryUnlock('A15', tool === 'T02');
    tryUnlock('A18', ctx.layerId && String(ctx.layerId).includes('.handwriting'));
    tryUnlock('A19', (f['조사.D9-N1.handwriting'] && f['조사.D13-N1.handwriting']) || !!f['조사.D20-N1.handwriting']);
    tryUnlock('A22', !!f['조사.D18-N1.ir']);
    tryUnlock('A23', !!f['가족진실']);
  }

  if (trigger === 'tool') {
    const toolsUsed = Array.isArray(inv.toolsUsedInCampaign) ? inv.toolsUsedInCampaign : [];
    const req13 = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T09', 'T10', 'T11', 'T12', 'T13'];
    tryUnlock('A29', req13.every(t => toolsUsed.includes(t)));
  }

  if (trigger === 'settle') {
    const dObj = runtime.DAYS_DATA && runtime.DAYS_DATA[s.day];
    const totalQ = (dObj && Array.isArray(dObj.cargos)) ? dObj.cargos.length : 0;
    tryUnlock('A03', totalQ > 0 && s.queueIndex >= totalQ);
    tryUnlock('A04', !!ctx.allCorrect);
    tryUnlock('A08', s.day >= 10);
    tryUnlock('A10', s.day >= 20);
    tryUnlock('A13', Number(s.winterGoalDays || 0) >= 30);
    tryUnlock('A14', Object.keys(runtime.persistentDict || {}).length >= 40);
  }

  if (trigger === 'ending') {
    const badge = ctx.badge || '';
    const isFinal = !['E-01', 'E-02', 'E-03', 'E-04', 'E-05', 'COMPLETE'].includes(badge) && !!ctx.isFinalDecision;
    const hazards = Array.isArray(inv.hazardsUsedInCampaign) ? inv.hazardsUsedInCampaign : [];
    tryUnlock('A11', isFinal);
    tryUnlock('A12', isFinal && !s.medEverMissed && s.seoyeonHealth !== '사망');
    tryUnlock('A13', Number(s.winterGoalDays || 0) >= 30);
    tryUnlock('A14', Object.keys(runtime.persistentDict || {}).length >= 40);
    tryUnlock('A24', isFinal && ['T05', 'T10', 'A01'].every(h => hazards.includes(h)) && Number(inv.campaignDamageCount || 0) === 0);
    tryUnlock('A25', isFinal && !!s.d30ToolUsed);
    tryUnlock('A28', badge === 'B1');
    const base20 = ENDINGS_CATALOG.slice(0, 20).map(([id]) => id);
    tryUnlock('A30', base20.every(id => !!(runtime.unlockedEndings && runtime.unlockedEndings[id])));
  }

  if (trigger === 'extraEnding') {
    tryUnlock('A26', ctx.id === 'X1');
    tryUnlock('A27', ctx.id === 'X2');
  }

  return newly;
}

export function openAchievementsModal() {
  if (typeof document === 'undefined') return;
  const old = document.getElementById('modal-achievements');
  if (old) old.remove();
  const store = loadAchievements();
  const unlockedCnt = ACHIEVEMENTS_CATALOG.filter(a => !!store.unlocked[a.id]).length;

  const cardsHtml = ACHIEVEMENTS_CATALOG.map((ach, idx) => {
    const got = store.unlocked[ach.id];
    const hiddenLocked = ach.hidden && !got;
    return '<div class="ach-tile' + (got ? ' unlocked' : '') + '">'
      + '<div class="ach-head"><span>' + String(idx + 1).padStart(2, '0') + '. ' + esc(hiddenLocked ? '숨김 업적' : ach.name) + '</span>'
      + '<span class="ach-status">' + (got ? '달성' : '미달성') + '</span></div>'
      + '<div class="ach-desc">' + esc(hiddenLocked ? '??? (플레이 중 조건 달성 시 공개)' : ach.desc) + '</div>'
      + (got ? '<div class="ach-date">' + esc(got.at || '') + '</div>' : '')
      + '</div>';
  }).join('');

  const backdrop = document.createElement('div');
  backdrop.id = 'modal-achievements';
  backdrop.className = 'modal-backdrop active';
  backdrop.innerHTML =
    '<div class="modal-box" style="max-width:740px;">'
    + '<div class="modal-head"><span>업적 (' + unlockedCnt + '/30)</span><button id="btn-close-achievements" type="button" style="padding:2px 8px;">✕</button></div>'
    + '<div style="font-size:0.78rem;color:#9CB0C4;margin-bottom:10px;">업적은 캠페인 세이브와 분리되어 영구 누적됩니다.</div>'
    + '<div class="ach-grid">' + cardsHtml + '</div>'
    + '</div>';
  document.body.appendChild(backdrop);
  backdrop.querySelector('#btn-close-achievements').addEventListener('click', () => backdrop.remove());
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
}
