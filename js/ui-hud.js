'use strict';

import { PORTRAIT_MAP, PORTRAIT_EXPRESSIONS, RULES_META, INSPECTOR_DAYS_SET, SURGE_DAYS } from './config.js';
import { SFX } from './sfx.js';
import { runtime, loadProgress , loadSeenGuides, saveSeenGuides } from './state.js';
import {
  escapeHtml,
  getShiftMaxMins,
  formatClock,
  formatClock12,
  currentPhase,
  cargoPhase,
  isD30FinalCargo,
  isD3OverhaulActive,
  getCargoPortraitKey,
  getActiveTermsList,
  getMeterChipTerms,
  isLinguistActive,
  getFamilyStatusLabel,
  rankOf,
  titleProgressText,
  getDifficulty,
  canChangeDifficultyInCampaign,
  getWinterGoalProgress
} from './logic.js';

export const $ = id => (typeof document !== 'undefined' ? document.getElementById(id) : null);

export function t(key, vars = {}, fallback = null) {
  const loc = (runtime.state && runtime.state.settings && runtime.state.settings.locale) || 'ko-KR';
  if (runtime.UI_I18N && typeof runtime.UI_I18N.translateUi === 'function') {
    return runtime.UI_I18N.translateUi(loc, key, vars);
  }
  return fallback !== null ? fallback : key;
}

export function applyUiLocale(localeId) {
  const loc = localeId || 'ko-KR';
  if (typeof document === 'undefined') return;
  document.documentElement.lang = loc.startsWith('en') ? 'en' : 'ko';
  const sel = $('opt-locale');
  if (sel && sel.value !== loc) sel.value = loc;
  if (!runtime.UI_I18N || !Array.isArray(runtime.UI_I18N.DOM_TEXT_BINDINGS)) return;
  for (const b of runtime.UI_I18N.DOM_TEXT_BINDINGS) {
    const el = $(b.id);
    if (el) el.textContent = runtime.UI_I18N.translateUi(loc, b.key);
  }
}

export function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(id).classList.add('active');
  if (id !== 'screen-work') document.body.classList.remove('d30-final');
  document.body.classList.toggle('d3-overhaul-active', id === 'screen-work' && isD3OverhaulActive());
  if (id === 'screen-work') {
    ensureStageHomographyObserver();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => syncStageHomographies());
    else syncStageHomographies();
  }
}

// 14차 P2-6: 타이틀 "이어하기" 진행 상황 한 줄을 저장 스냅샷 값으로 갱신한다.
export function renderTitleProgress() {
  const el = $('title-progress');
  if (!el) return;
  const saved = loadProgress();
  const text = titleProgressText(saved);
  el.style.display = text ? 'block' : 'none';
  el.textContent = text;
}

// 15차 P3-3: 정산 중에는 토스트를 떠다니는 오버레이(#toast-container)가 아니라
// 정산 박스 안쪽(#settle-toasts)에 넣는다 — 정산 내용을 가리지 않으면서 피드백은 남긴다.
let toastInlineSettlement = false;
export function setToastInlineSettlement(on) { toastInlineSettlement = !!on; }

export function toast(msg, type = 'info') {
  if (typeof document === 'undefined') return;
  const wrap = (toastInlineSettlement && $('settle-toasts')) ? $('settle-toasts') : $('toast-container');
  if (!wrap) return;
  while (wrap.children.length >= 3) wrap.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'warn' ? ' warn' : type === 'err' ? ' err' : '');
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.25s'; }, 2400);
  setTimeout(() => el.remove(), 2700);
}

// 13차 P0-1·P1-2 확인 모달은 UX 패스(P2-5)의 공용 confirmModal(Promise 기반, Esc/Enter·포커스 복원)을 쓴다.
// (구 showConfirm 콜백 버전은 리베이스 충돌 해소 과정에서 confirmModal로 통합했다.)
export function applySettings() {
  const s = runtime.state;
  document.body.classList.toggle('plain-hand', !!s.settings.plainHand);
  document.body.classList.remove('font-sm', 'font-lg');
  if (s.settings.fontSize === 'sm') document.body.classList.add('font-sm');
  if (s.settings.fontSize === 'lg') document.body.classList.add('font-lg');

  $('opt-relaxed').checked = !!s.settings.relaxed;
  if ($('opt-linguist')) $('opt-linguist').checked = !!s.settings.linguist;
  if ($('opt-quick-flow')) $('opt-quick-flow').checked = !!s.settings.quickFlow;
  if ($('opt-d3-overhaul')) $('opt-d3-overhaul').checked = s.settings.d3Overhaul !== false;
  if ($('opt-manual-deliver')) $('opt-manual-deliver').checked = !!s.settings.manualDeliver;
  if (document.getElementById('opt-stepped-hazard')) document.getElementById('opt-stepped-hazard').checked = !!s.settings.steppedHazard;
  const curDiff = getDifficulty(s);
  document.body.classList.toggle('diff-story', curDiff === 'story');
  const diffSel = document.getElementById('opt-difficulty-select');
  if (diffSel) {
    diffSel.value = curDiff;
    const inCampaign = !!(s.day > 1 || s.dayProcessed > 0 || s.queueIndex > 0);
    diffSel.querySelectorAll('option').forEach(opt => {
      opt.disabled = inCampaign && !canChangeDifficultyInCampaign(curDiff, opt.value);
    });
  }
  document.body.classList.toggle('reduce-shake', !!s.settings.reduceShake);
  if ($('opt-reduce-shake')) $('opt-reduce-shake').checked = !!s.settings.reduceShake;
  $('opt-plain-hand').checked = !!s.settings.plainHand;
  $('opt-colorblind').checked = !!s.settings.colorblind;
  const sfxVol = typeof s.settings.sfxVolume === 'number' ? s.settings.sfxVolume : 0.9;
  const ambVol = typeof s.settings.ambienceVolume === 'number' ? s.settings.ambienceVolume : 0.65;
  SFX.setVolumes(sfxVol, ambVol);
  if ($('opt-sfx-vol')) $('opt-sfx-vol').value = String(Math.round(sfxVol * 100));
  if ($('opt-sfx-vol-val')) $('opt-sfx-vol-val').textContent = Math.round(sfxVol * 100) + '%';
  if ($('opt-amb-vol')) $('opt-amb-vol').value = String(Math.round(ambVol * 100));
  if ($('opt-amb-vol-val')) $('opt-amb-vol-val').textContent = Math.round(ambVol * 100) + '%';

  document.querySelectorAll('.opt-font-btn').forEach(b => {
    const active = b.dataset.fsize === (s.settings.fontSize || 'md');
    b.style.background = active ? '#1E1F22' : '';
    b.style.color = active ? '#EEF1EC' : '';
  });

  const cb = s.settings.colorblind;
  const passLbl = t('work.pass', {}, '통과');
  const denyLbl = t('work.deny', {}, '압수');
  const editLbl = t('work.edit', {}, '수정');
  const redactLbl = t('work.redact', {}, '먹칠');
  $('btn-stamp-pass').querySelector('.stamp-name').textContent = cb ? ('● ' + passLbl) : passLbl;
  $('btn-stamp-deny').querySelector('.stamp-name').textContent = cb ? ('▲ ' + denyLbl) : denyLbl;
  $('btn-stamp-edit').querySelector('.stamp-name').textContent = cb ? ('◆ ' + editLbl) : editLbl;
  if ($('btn-stamp-redact')) $('btn-stamp-redact').querySelector('.stamp-name').textContent = cb ? ('■ ' + redactLbl) : redactLbl;

  SFX.muted = !!s.settings.muted;
  if ($('btn-hud-mute')) $('btn-hud-mute').textContent = SFX.muted ? '소리 OFF' : '소리 ON';
  // 14차 P2-8: 음소거를 켜면 재생 중인 앰비언스 루프도 즉시 멈춘다.
  if (SFX.muted) SFX.stopAmbience();
  applyUiLocale(s.settings.locale || 'ko-KR');
}

function normalizePortraitMood(mood) {
  if (mood === 'relieved' || mood === 'happy') return 'relieved';
  if (mood === 'angry' || mood === 'sad') return 'angry';
  return 'normal';
}

let _lastPortraitKey = null;

export function renderPortraitSVG(charId, mood = 'normal', opts = {}) {
  const key = (opts && opts.resolvedKey)
    ? opts.resolvedKey
    : ((opts && opts.cargo) ? getCargoPortraitKey(opts.cargo, runtime.state, _lastPortraitKey) : charId);
  if (key && (opts && (opts.cargo || opts.resolvedKey))) _lastPortraitKey = key;
  const exprSet = isD3OverhaulActive() ? PORTRAIT_EXPRESSIONS[key] : null;
  if (exprSet) {
    const nm = normalizePortraitMood(mood);
    const src = exprSet[nm] || exprSet.normal;
    const cidAttr = (opts && opts.cargo && opts.cargo.id) ? (' data-cargo-id="' + escapeHtml(opts.cargo.id) + '"') : '';
    return '<div class="portrait-frame portrait-overhaul" data-portrait-key="' + escapeHtml(key) + '"' + cidAttr + ' data-mood="' + nm + '">'
      + '<img class="portrait-img portrait-expr-active" src="' + src + '" alt="' + escapeHtml(key || 'citizen') + '">'
      + '<div class="portrait-glass-glare"></div>'
      + '</div>';
  }
  const src = PORTRAIT_MAP[charId] || PORTRAIT_MAP.citizen;
  const moodCls = (mood === 'sad' || mood === 'angry') ? 'mood-sad' : ((mood === 'happy' || mood === 'relieved') ? 'mood-happy' : '');
  return '<div class="portrait-frame">'
    + '<img class="portrait-img ' + moodCls + '" src="' + src + '" alt="' + escapeHtml(charId || 'citizen') + '">'
    + '<div class="portrait-glass-glare"></div>'
    + '</div>';
}

export function setVisitorPortrait(charId, mood = 'normal', opts = {}) {
  const container = $('visitor-portrait');
  if (!container) return;
  const existingFrame = container.querySelector('.portrait-overhaul');
  const existingKey = existingFrame ? existingFrame.dataset.portraitKey : null;
  const sameCargo = !!(existingFrame && opts && opts.cargo && opts.cargo.id && existingFrame.dataset.cargoId === opts.cargo.id);
  const key = (opts && opts.cargo)
    ? ((opts.keepSame || sameCargo) ? (existingKey || getCargoPortraitKey(opts.cargo, runtime.state, _lastPortraitKey)) : getCargoPortraitKey(opts.cargo, runtime.state, _lastPortraitKey))
    : charId;
  if (opts && opts.cargo && !opts.keepSame && !sameCargo && key) _lastPortraitKey = key;
  const exprSet = isD3OverhaulActive() ? PORTRAIT_EXPRESSIONS[key] : null;
  if (!exprSet) {
    container.innerHTML = renderPortraitSVG(charId, mood, opts);
    return;
  }
  const nm = normalizePortraitMood(mood);
  const frame = container.querySelector('.portrait-overhaul');
  if (!frame || frame.dataset.portraitKey !== key) {
    container.innerHTML = renderPortraitSVG(charId, nm, Object.assign({}, opts, { resolvedKey: key }));
    return;
  }
  if (frame.dataset.mood === nm) return;
  frame.dataset.mood = nm;
  const nextSrc = exprSet[nm] || exprSet.normal;
  const oldImg = frame.querySelector('.portrait-expr-active');
  const nextImg = document.createElement('img');
  nextImg.className = 'portrait-img portrait-expr-next';
  nextImg.src = nextSrc;
  nextImg.alt = key || 'citizen';
  const glare = frame.querySelector('.portrait-glass-glare');
  frame.insertBefore(nextImg, glare || null);
  const startCrossfade = () => {
    if (frame.dataset.mood !== nm) return;
    requestAnimationFrame(() => {
      nextImg.classList.add('portrait-expr-active');
      if (oldImg) oldImg.classList.remove('portrait-expr-active');
    });
    setTimeout(() => {
      if (oldImg && oldImg.parentNode === frame) oldImg.remove();
      nextImg.classList.remove('portrait-expr-next');
    }, 190);
  };
  if (nextImg.complete && nextImg.naturalWidth > 0) startCrossfade();
  else {
    nextImg.addEventListener('load', startCrossfade, { once: true });
    nextImg.addEventListener('error', startCrossfade, { once: true });
  }
}

export function renderQueueSilhouettes(waitingCount) {
  const count = Math.max(0, Number(waitingCount) || 0);
  const shown = Math.min(6, count);
  const extra = Math.max(0, count - 6);
  const crowd = typeof document !== 'undefined' ? document.getElementById('stage-queue-crowd') : null;
  if (crowd) {
    const cFigs = [];
    for (let i = 0; i < shown; i++) {
      const ch = 46 + ((i * 11) % 26);
      const delay = (i * 0.55).toFixed(2);
      cFigs.push('<span class="crowd-silhouette" style="height:' + ch + '%;animation-delay:' + delay + 's;"></span>');
    }
    crowd.innerHTML = cFigs.join('');
    crowd.dataset.waiting = String(count);
  }
  const win = document.getElementById('queue-street-window');
  if (!win) return;
  const figures = [];
  for (let i = 0; i < shown; i++) {
    const h = 42 + ((i * 7) % 10);
    const delay = (i * 0.45).toFixed(2);
    figures.push('<span class="queue-silhouette" style="height:' + h + 'px;animation-delay:' + delay + 's;" aria-hidden="true"></span>');
  }
  const body = win.querySelector('.queue-silhouettes');
  if (body) {
    body.innerHTML = shown === 0
      ? '<span class="queue-empty-note">대기 줄이 비었습니다</span>'
      : (figures.join('') + (extra > 0 ? '<span class="queue-overflow">+' + extra + '</span>' : ''));
  }
  const lbl = win.querySelector('.queue-window-count');
  if (lbl) lbl.textContent = '대기 ' + count + '명';
  win.dataset.waiting = String(count);
  win.classList.toggle('queue-crowded', count >= 4);
}

export function showQueueComplaint(text) {
  const win = document.getElementById('queue-street-window');
  if (!win) return;
  let bubble = win.querySelector('.queue-complaint-bubble');
  if (!bubble) {
    bubble = document.createElement('div');
    bubble.className = 'queue-complaint-bubble';
    win.appendChild(bubble);
  }
  bubble.textContent = text;
  bubble.classList.add('visible');
  setTimeout(() => bubble.classList.remove('visible'), 2600);
}

export function syncOverhaulWorkChrome() {
  const s = runtime.state;
  const work = $('screen-work');
  if (!work) return;
  const active = isD3OverhaulActive(s);
  work.classList.toggle('d3-overhaul', active);
  document.body.classList.toggle('d3-overhaul-active', active && work.classList.contains('active'));
  if (!active) work.classList.remove('meter-drawer-open');

  // 대기열 실루엣 창 (창구 옆 비 내리는 거리)
  const booth = work.querySelector('.booth-col');
  if (active && booth && !document.getElementById('queue-street-window')) {
    const win = document.createElement('div');
    win.id = 'queue-street-window';
    win.className = 'queue-street-window';
    win.innerHTML = '<div class="queue-window-rain"></div><div class="queue-window-head"><span>창밖 대기 줄</span><span class="queue-window-count">대기 0명</span></div><div class="queue-silhouettes"></div>';
    const glass = booth.querySelector('.booth-glass');
    if (glass && glass.parentNode) glass.parentNode.insertBefore(win, glass.nextSibling);
    else booth.appendChild(win);
  }

  // 오른쪽 작업 쟁반 (조사 도구)
  const rack = work.querySelector('.stamp-rack');
  if (active && rack && !document.getElementById('overhaul-tray')) {
    const tray = document.createElement('div');
    tray.id = 'overhaul-tray';
    tray.className = 'overhaul-tray';
    const plates = rack.querySelector('.rack-plates');
    if (plates) rack.insertBefore(tray, plates);
    else rack.appendChild(tray);
  }
  const existingTray = document.getElementById('overhaul-tray');
  if (existingTray && !existingTray.dataset.homogBound) {
    existingTray.dataset.homogBound = '1';
    existingTray.addEventListener('click', () => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => syncStageHomographies());
      else syncStageHomographies();
    });
  }

  const shelfMeterBtn = document.getElementById('btn-meter-drawer');
  if (shelfMeterBtn && !shelfMeterBtn.dataset.bound) {
    shelfMeterBtn.dataset.bound = '1';
    shelfMeterBtn.addEventListener('click', () => {
      const isDesktopDocked = typeof window !== 'undefined' && window.innerWidth > 760 && active;
      if (isDesktopDocked) {
        const mr = $('meter-row');
        if (mr) {
          mr.classList.remove('meter-pulse');
          void mr.offsetWidth;
          mr.classList.add('meter-pulse');
          setTimeout(() => mr.classList.remove('meter-pulse'), 650);
        }
        const inp = $('meter-direct-input');
        if (inp) inp.focus();
        return;
      }
      work.classList.toggle('meter-drawer-open');
      const isOpen = work.classList.contains('meter-drawer-open');
      shelfMeterBtn.classList.toggle('active', isOpen);
      const legacyBtn = document.getElementById('overhaul-meter-toggle');
      if (legacyBtn) legacyBtn.classList.toggle('active', isOpen);
    });
  }

  // 측정기 보조판 토글 (개편 레이아웃에서 종이를 가리지 않고 쟁반 옆에 연다)
  const rackActions = rack && rack.querySelector('.rack-actions');
  if (active && rackActions && !document.getElementById('overhaul-meter-toggle')) {
    const mBtn = document.createElement('button');
    mBtn.id = 'overhaul-meter-toggle';
    mBtn.type = 'button';
    mBtn.className = 'compare-btn';
    mBtn.classList.add('meter-prop-btn'); mBtn.innerHTML = '<img src="assets/ui/meter_body.webp" alt="" class="meter-mini-sprite" draggable="false"><span>측정기 [M]</span>';
    mBtn.addEventListener('click', () => {
      work.classList.toggle('meter-drawer-open');
      mBtn.classList.toggle('active', work.classList.contains('meter-drawer-open'));
    });
    rackActions.insertBefore(mBtn, rackActions.firstChild);
  }

  // 상단 처리 수 / 전체 수 배지 및 슬라이스 비교 배지
  const topGroup = work.querySelector('.top-group');
  if (active && topGroup && !document.getElementById('overhaul-progress-plate')) {
    const p = document.createElement('span');
    p.id = 'overhaul-progress-plate';
    p.className = 'plate plate-dark';
    p.textContent = '처리 0/7';
    topGroup.appendChild(p);
  }
  if (active && topGroup && !document.getElementById('winter-goal-pill')) {
    const wg = document.createElement('span');
    wg.id = 'winter-goal-pill';
    wg.className = 'plate plate-dark winter-goal-pill';
    wg.innerHTML = '<span id="winter-goal-label">겨울나기 0/30 (D-29)</span><span class="winter-bar"><span id="winter-bar-fill" class="winter-bar-fill"></span></span>';
    topGroup.appendChild(wg);
  }
  if (s.sliceMode && topGroup && !document.getElementById('slice-mode-badge')) {
    const b = document.createElement('span');
    b.id = 'slice-mode-badge';
    b.className = 'plate plate-warm';
    topGroup.appendChild(b);
  }
  const sliceBadge = document.getElementById('slice-mode-badge');
  if (sliceBadge) {
    sliceBadge.style.display = s.sliceMode ? 'inline-flex' : 'none';
    sliceBadge.textContent = s.sliceMode === 'd3-overhaul' ? 'D3 개편 비교' : '기존 D3 비교';
  }
  const d = runtime.DAYS_DATA && runtime.DAYS_DATA[s.day];
  if (d) {
    const total = (d.cargos || []).length;
    const progPlate = document.getElementById('overhaul-progress-plate');
    if (progPlate) progPlate.textContent = '처리 ' + (s.dayProcessed || 0) + '/' + total;
    renderQueueSilhouettes(Math.max(0, total - s.queueIndex - (s.currentCargo ? 1 : 0)));
  }
  ensureStageHomographyObserver();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => syncStageHomographies());
  else syncStageHomographies();
}

export function bouncePaper() {
  const p = $('cargo-paper');
  if (!p) return;
  p.classList.remove('stamp-hit');
  void p.offsetWidth;
  p.classList.add('stamp-hit');
}

export function updateClockUI() {
  const s = runtime.state;
  const maxM = getShiftMaxMins(s.day);
  const remMins = Math.max(0, Math.ceil(maxM - s.clockMins));
  const warn = !isLinguistActive() && remMins > 0 && remMins <= 60;
  const clockEl = $('hud-clock');
  // 시계는 현재 시각(오전/오후)이며, 마감 임박 시 남은 시간임을 라벨로 밝힌다 ("(-N분)"은 분으로 오해된다).
  clockEl.textContent = warn ? (formatClock12(s.clockMins) + ' (마감 ' + remMins + '분 전)') : formatClock12(s.clockMins);
  clockEl.classList.toggle('clock-warn', warn);
  const pct = Math.min(100, (s.clockMins / maxM) * 100);
  if ($('hud-clock-end')) $('hud-clock-end').textContent = '마감 ' + formatClock12(maxM);
  const fill = $('hud-clock-fill');
  fill.style.width = pct + '%';
  fill.classList.toggle('over', pct >= 100 || warn);
}

export function updateWorkHUD() {
  const s = runtime.state;
  const d = runtime.DAYS_DATA[s.day];
  $('hud-day').textContent = d.dateLabel;
  const waiting = isD3OverhaulActive(s)
    ? Math.max(0, d.cargos.length - s.queueIndex - (s.currentCargo ? 1 : 0))
    : Math.max(0, d.cargos.length - s.queueIndex);
  $('hud-queue').textContent = waiting;
  if (isD3OverhaulActive(s)) {
    renderQueueSilhouettes(waiting);
    const progPlate = document.getElementById('overhaul-progress-plate');
    if (progPlate) progPlate.textContent = '처리 ' + (s.dayProcessed || 0) + '/' + d.cargos.length;
    const wgLbl = document.getElementById('winter-goal-label');
    const wgFill = document.getElementById('winter-bar-fill');
    if (wgLbl || wgFill) {
      const wg = getWinterGoalProgress(s);
      if (wgLbl) {
        wgLbl.textContent = '겨울나기 ' + wg.days + '/30 (D-' + wg.remaining + ')';
        const pill = document.getElementById('winter-goal-pill');
        if (pill) pill.title = '우리 집 겨울나기 ' + wg.days + '/30일 · D30까지 ' + wg.remaining + '일';
      }
      if (wgFill) wgFill.style.width = wg.pct + '%';
    }
  }
  $('hud-rating').textContent = s.rating;
  // 14차 P2-9: 평정 옆에 직급 칭호를 표시한다.
  if ($('hud-rank')) $('hud-rank').textContent = rankOf(s.rating).name;
  $('hud-credits').textContent = '₵' + s.credits;
  $('hud-family').textContent = getFamilyStatusLabel();
  $('hud-family-pill').classList.toggle('plate-alert', s.foodMissed >= 1 || s.familyGone);
  $('hud-warn-pill').style.display = s.dayWarnings > 0 ? 'inline-flex' : 'none';
  $('hud-warns').textContent = s.dayWarnings;
  if ($('hud-quota-pill')) {
    $('hud-quota-pill').style.display = isLinguistActive() ? 'inline-flex' : 'none';
    $('hud-quota').textContent = Math.max(0, s.dayMeasureQuota - s.dayMeasureUsed) + '/' + s.dayMeasureQuota;
  }
  const quotaEl = $('rack-edit-quota');
  if (quotaEl) {
    const showQ = s.day >= 23;
    quotaEl.textContent = showQ ? ('수정 잔여 ' + Math.max(0, 4 - s.dayEditsUsed) + '/4') : '';
    quotaEl.classList.toggle('active', showQ);
  }
  const lampInsp = $('lamp-insp');
  const lampRev = $('lamp-rev');
  const lampSurge = $('lamp-surge');
  const lampFault = $('lamp-fault');
  if (lampInsp) lampInsp.classList.toggle('lit', INSPECTOR_DAYS_SET.has(s.day));
  if (lampRev) lampRev.classList.toggle('lit', !!s.revisionArrived);
  if (lampSurge) lampSurge.classList.toggle('lit', SURGE_DAYS.has(s.day));
  if (lampFault) lampFault.classList.toggle('lit', (s.meterBrokenUntil > s.clockMins) || (s.dayWarnings > 0));
  const stickyBtn = $('btn-hud-sticky');
  if (stickyBtn) {
    stickyBtn.classList.toggle('sticky-danger', INSPECTOR_DAYS_SET.has(s.day) && !!s.stickyOpen);
  }
  updateClockUI();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => syncStageHomographies());
  else syncStageHomographies();
}

export function updateToolButtons() {
  const s = runtime.state;
  const isD30Final = isD30FinalCargo(s.currentCargo);
  const canJudge = !!(s.currentCargo && s.envelopeOpened && !s.stamped && !s.dilemmaOpen);

  $('btn-stamp-pass').disabled = !canJudge || isD30Final;
  $('btn-stamp-deny').disabled = !canJudge || isD30Final;
  $('btn-stamp-edit').disabled = !canJudge || (isD30Final && !s.d30Editing);
  $('btn-stamp-redact').disabled = !canJudge || isD30Final;
  if ($('btn-question')) $('btn-question').disabled = !(canJudge && s.probeWord && !s.currentCargo._questioned);
  $('btn-stamp-edit').classList.toggle('active-tool', s.editMode);
  $('btn-stamp-redact').classList.toggle('active-tool', !!s.redactMode);
  $('btn-compare').classList.toggle('active', s.compareMode);

  const d = runtime.DAYS_DATA[s.day];
  const hasMore = s.queueIndex < d.cargos.length;
  const canCall = !s.currentCargo && hasMore && (isLinguistActive() || s.clockMins < getShiftMaxMins(s.day));
  $('btn-bell').disabled = !canCall;
  $('btn-bell').classList.toggle('pulse', canCall);
  // 13차 P1-2: 대기열이 남아 있어도 퇴근 버튼을 항상 표시한다 — "오늘은 여기까지"의 출구.
  // 단, 봉투를 열어 심사 중인 화물이 있을 때는 숨긴다(판정 중인 화물은 끝내고 퇴근한다).
  // D30은 최종 화물 「사전」이 아직 남아 있으면 숨긴다(최종 선택을 건너뛰는 퇴근을 막기 위해).
  const workEl = $('screen-work');
  if (workEl) {
    const step = !s.currentCargo ? 'wait-bell' : (!s.envelopeOpened ? 'open-envelope' : (!s.stamped ? 'inspect-stamp' : 'deliver-paper'));
    workEl.dataset.step = step;
  }
  const isD30FinalPending = s.day === 30 && s.queueIndex < d.cargos.length;
  $('btn-end-shift-early').style.display = (!isD30FinalPending && (!s.currentCargo || !s.envelopeOpened)) ? 'inline-block' : 'none';
  if ($('btn-end-shift-early') && isD3OverhaulActive(s) && !hasMore && !s.currentCargo) {
    $('btn-end-shift-early').style.display = 'inline-block';
  }
}

/* (P0-2) 측정기 칩이 좁은 열에서 잘리지 않도록, 실제로 보여줄 소수만 고른다.
   우선순위: 추천 통제어 → 현재 선택 → 화물 관련(위반·시뮬) → 등급 1→2→3 순서. */
function pickChipTerms(terms, cargo, recommendedTerm, selected, max) {
  const picked = [];
  const push = t => {
    if (t && terms.includes(t) && !picked.includes(t) && picked.length < max) picked.push(t);
  };
  push(recommendedTerm);
  if (selected && selected !== 'AUTO') push(selected);
  if (cargo) {
    (cargo.violations || []).forEach(v => push(v && v.target));
    (cargo.sims || []).forEach(sm => push(sm && sm.target));
  }
  const gradeOf = t => {
    const g = runtime.LEX.TERMS[t] && runtime.LEX.TERMS[t].grade;
    return g === 1 ? 1 : (g === 2 ? 2 : 3);
  };
  terms.filter(t => !picked.includes(t)).sort((a, b) => gradeOf(a) - gradeOf(b)).forEach(push);
  return picked;
}

export function populateMeterTargets(recommendedTerm = null) {
  const { LEX, state: s } = runtime;
  const cargo = s.currentCargo;
  const terms = getMeterChipTerms(cargo);
  const tutorialTerms = (cargo && Array.isArray(cargo.tutorialChips)) ? cargo.tutorialChips : [];
  const useAutoOption = terms.length >= 2;
  if (s.meterTarget !== 'AUTO' && !terms.includes(s.meterTarget)) {
    s.meterTarget = useAutoOption ? 'AUTO' : (terms[0] || '자유');
  }
  const wrap = $('meter-target-chips');
  wrap.innerHTML = '';
  const origin = cargo ? cargo.origin : '제1구역';
  const ph = cargo ? cargoPhase(cargo) : currentPhase();

  const selectTarget = (t) => {
    s.meterTarget = t;
    populateMeterTargets(recommendedTerm);
    const dialTerm = t === 'AUTO' ? (recommendedTerm || terms[0] || '자유') : t;
    renderMeterDial(null, LEX.effL(dialTerm, s.day, ph, origin), LEX.baseL(dialTerm, s.day, ph));
    $('meter-val-short').textContent = '—';
    $('meter-result').textContent = t === 'AUTO' ? '자동 탐색 모드: 낱말 측정 시 최고 위험 통제어와 대조합니다.' : '낱말을 선택해 측정하세요.';
    $('meter-result').className = 'verdict-msg';
  };

  if (useAutoOption) {
    const autoBtn = document.createElement('button');
    autoBtn.className = 'target-chip-btn auto-chip' + (s.meterTarget === 'AUTO' ? ' active' : '');
    autoBtn.textContent = '✨ 자동';
    autoBtn.title = '선택한 낱말과 가장 가까운 활성 통제어를 자동 판별해 측정합니다';
    autoBtn.addEventListener('click', () => selectTarget('AUTO'));
    wrap.appendChild(autoBtn);
  }

  // 칩은 ✨자동 + 최대 3개. 나머지 통제어는 오른쪽 드롭다운에서 고른다 (스크롤 잘림·중복 노출 없음).
  const MAX_CHIP_TERMS = 3;
  const chipTerms = pickChipTerms(terms, cargo, recommendedTerm, s.meterTarget, MAX_CHIP_TERMS);

  chipTerms.forEach(t => {
    const L = LEX.effL(t, s.day, ph, origin);
    const g = LEX.TERMS[t] && LEX.TERMS[t].grade;
    const gCls = g === 1 ? ' g1' : (g === 2 ? ' g2' : ' g3');
    const isTutorial = tutorialTerms.includes(t);
    const recCls = (recommendedTerm && t === recommendedTerm) ? ' recommended' : '';
    const btn = document.createElement('button');
    btn.className = 'target-chip-btn' + gCls + recCls + (isTutorial ? ' tutorial-chip' : '') + (t === s.meterTarget ? ' active' : '');
    btn.innerHTML = escapeHtml(t) + ' ' + L + (isTutorial ? '<span class="chip-badge">훈련용</span>' : '');
    btn.title = isTutorial
      ? '훈련용 측정 칩 — 국장이 빌려준 연습용입니다. 실제 통제어 목록에는 없는 낱말입니다.'
      : ('「' + t + '」 유사도 측정 (경계 L' + L + ')');
    btn.addEventListener('click', () => selectTarget(t));
    wrap.appendChild(btn);
  });

  const sel = $('meter-target-select');
  if (sel) {
    const hiddenCount = terms.length - chipTerms.length;
    if (hiddenCount > 0) {
      sel.style.display = 'inline-block';
      sel.innerHTML = (useAutoOption ? '<option value="AUTO">✨ 자동 탐색</option>' : '')
        + terms.map(t => '<option value="' + escapeHtml(t) + '">' + escapeHtml(t) + ' (L' + LEX.effL(t, s.day, ph, origin) + ')'
          + (tutorialTerms.includes(t) ? ' · 훈련용' : '') + '</option>').join('');
      sel.value = s.meterTarget;
      sel.title = '전체 통제어 ' + terms.length + '개 — 칩에 없는 ' + hiddenCount + '개는 여기서 고릅니다';
    } else {
      sel.style.display = 'none';
    }
  }

  const labelTerm = s.meterTarget === 'AUTO' ? ('자동' + (recommendedTerm ? '(' + recommendedTerm + ')' : '')) : s.meterTarget;
  $('meter-target-label').textContent = labelTerm + (tutorialTerms.includes(s.meterTarget) ? ' · 훈련용' : '');
}

/* (P2-5) 브라우저 기본 confirm() 대신 인게임 모달로 묻는다. 확인=true / 취소=false */
export function confirmModal({ title = '확인', body = '', okLabel = '계속', cancelLabel = '취소', danger = false } = {}) {
  return new Promise(resolve => {
    const modal = $('modal-confirm');
    if (!modal) { resolve(false); return; }
    const okBtn = $('btn-confirm-ok');
    const cancelBtn = $('btn-confirm-cancel');
    const closeBtn = $('btn-close-confirm');
    $('confirm-title').textContent = title;
    $('confirm-body').innerHTML = body;
    okBtn.textContent = okLabel;
    okBtn.className = danger ? 'btn-danger' : 'btn-primary';
    cancelBtn.textContent = cancelLabel;
    const prevFocus = document.activeElement;

    const cleanup = (val) => {
      modal.classList.remove('active');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      closeBtn.removeEventListener('click', onCancel);
      document.removeEventListener('keydown', onKey, true);
      if (prevFocus && typeof prevFocus.focus === 'function') { try { prevFocus.focus(); } catch {} }
      resolve(val);
    };
    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onKey = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cleanup(false); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); cleanup(true); }
    };

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    closeBtn.addEventListener('click', onCancel);
    document.addEventListener('keydown', onKey, true);
    modal.classList.add('active');
    okBtn.focus();
  });
}

function polarPt(cx, cy, r, v) {
  const clamped = Math.max(0, Math.min(100, v));
  const a = Math.PI * (1 - clamped / 100);
  return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
}

// 다이얼 라벨의 대략적인 가로 폭(px). font-size 10 기준 — viewBox 밖으로 잘리지 않게 밀어 넣는 데 쓴다.
function dialTextWidth(str) {
  let w = 0;
  for (const ch of str) {
    if (ch === ' ') w += 2.9;
    else if (/[0-9A-Za-z]/.test(ch)) w += 5.6;
    else if (/[().\-]/.test(ch)) w += 3.4;
    else w += 9.6; // 한글
  }
  return w;
}

export function renderMeterDial(res, effLVal, baseLVal) {
  const svg = $('meter-dial-svg');
  const cx = 145, cy = 86, rOut = 65, rIn = 18;
  let bandPath = '';
  if (res) {
    const [x1, y1] = polarPt(cx, cy, rOut, res.min);
    const [x2, y2] = polarPt(cx, cy, rOut, res.max);
    const [x3, y3] = polarPt(cx, cy, rIn, res.max);
    const [x4, y4] = polarPt(cx, cy, rIn, res.min);
    const bandColor = res.min >= effLVal ? 'rgba(224,79,62,0.45)' : (res.max < effLVal ? 'rgba(53,242,160,0.35)' : 'rgba(244,185,66,0.42)');
    bandPath = '<path d="M ' + x1.toFixed(1) + ' ' + y1.toFixed(1)
      + ' A ' + rOut + ' ' + rOut + ' 0 0 1 ' + x2.toFixed(1) + ' ' + y2.toFixed(1)
      + ' L ' + x3.toFixed(1) + ' ' + y3.toFixed(1)
      + ' A ' + rIn + ' ' + rIn + ' 0 0 0 ' + x4.toFixed(1) + ' ' + y4.toFixed(1)
      + ' Z" fill="' + bandColor + '" stroke="#E6EDF3" stroke-width="1.2"/>';
  }
  const [el1, ey1] = polarPt(cx, cy, rIn, effLVal);
  const [el2, ey2] = polarPt(cx, cy, rOut + 5, effLVal);
  let baseLine = '';
  if (baseLVal !== effLVal) {
    const [bl1, by1] = polarPt(cx, cy, rIn, baseLVal);
    const [bl2, by2] = polarPt(cx, cy, rOut + 5, baseLVal);
    baseLine = '<line x1="' + bl1.toFixed(1) + '" y1="' + by1.toFixed(1) + '" x2="' + bl2.toFixed(1) + '" y2="' + by2.toFixed(1) + '" stroke="#F4B942" stroke-width="1.6" stroke-dasharray="3 2.5" opacity="0.85"/>';
  }
  const [nx, ny] = polarPt(cx, cy, rOut - 4, res ? res.displayed : 0);
  const rangeLabel = res ? ('구간 ' + res.min + '~' + res.max) : ('경계 L' + effLVal);

  // 꼭대기 눈금은 50(0·100과 같은 눈금 색). 경계 L 라벨은 고정 위치가 아니라 빨간 경계선(effLVal) 끝을 따라간다.
  const effTxt = 'L' + effLVal + (baseLVal !== effLVal ? ' (원래 ' + baseLVal + ')' : '');
  const effW = dialTextWidth(effTxt);
  const [lx0, ly0] = polarPt(cx, cy, rOut + 12, effLVal);
  let lAnchor = 'middle';
  let lx = lx0;
  if (lx0 >= cx + 8) { lAnchor = 'start'; lx = Math.min(lx0, 282 - effW); }
  else if (lx0 <= cx - 8) { lAnchor = 'end'; lx = Math.max(lx0, 10 + effW); }
  else { lx = Math.max(10 + effW / 2, Math.min(282 - effW / 2, lx0)); }
  const ly = Math.max(ly0, 16);
  const showTick50 = !(effLVal >= 46 && effLVal <= 54);
  const showTick0 = effLVal > 8;
  const showTick100 = effLVal < 92;

  const isAnalogShell = typeof document !== 'undefined' && document.getElementById('screen-work')?.classList.contains('d3-overhaul');
  const [d1x, d1y] = polarPt(cx, cy, rOut, effLVal);
  const [d2x, d2y] = polarPt(cx, cy, rOut, 100);
  const [d3x, d3y] = polarPt(cx, cy, rOut - 11, 100);
  const [d4x, d4y] = polarPt(cx, cy, rOut - 11, effLVal);
  const dangerArc = isAnalogShell
    ? '<path d="M ' + d1x.toFixed(1) + ' ' + d1y.toFixed(1)
      + ' A ' + rOut + ' ' + rOut + ' 0 0 1 ' + d2x.toFixed(1) + ' ' + d2y.toFixed(1)
      + ' L ' + d3x.toFixed(1) + ' ' + d3y.toFixed(1)
      + ' A ' + (rOut - 11) + ' ' + (rOut - 11) + ' 0 0 0 ' + d4x.toFixed(1) + ' ' + d4y.toFixed(1)
      + ' Z" fill="rgba(224,71,53,0.78)" stroke="none"/>'
    : '';
  const tickColor = isAnalogShell ? '#132025' : '#647B91';
  const lblColor = isAnalogShell ? '#101B20' : '#9CB0C4';
  const needleColor = isAnalogShell ? '#10171B' : '#F8FAFC';
  const effLabelColor = isAnalogShell ? '#8F1912' : '#FCA5A5';
  const effStroke = isAnalogShell ? '#A8D8CA' : '#0B1117';
  const bgSvg = isAnalogShell
    ? dangerArc
    : '<rect x="6" y="4" width="280" height="112" rx="5" fill="#0B1117"/>'
      + '<path d="M 103.5 86 A 41.5 41.5 0 0 1 186.5 86" fill="none" stroke="#182430" stroke-width="47"/>';
  const arcTrack = isAnalogShell
    ? '<path d="M 80 86 A 65 65 0 0 1 210 86" fill="none" stroke="#152328" stroke-width="2.2"/>'
      + '<path d="M 96 86 A 49 49 0 0 1 194 86" fill="none" stroke="#1E3136" stroke-width="1" stroke-dasharray="2 3"/>'
      + '<text x="145" y="66" font-size="18" font-weight="900" letter-spacing="1.8" fill="#101B1F" text-anchor="middle" opacity="0.88">NULL</text>'
    : '<path d="M 80 86 A 65 65 0 0 1 210 86" fill="none" stroke="#3E5266" stroke-width="2"/>'
      + '<path d="M 127 86 A 18 18 0 0 1 163 86" fill="none" stroke="#3E5266" stroke-width="1.6"/>';

  svg.innerHTML =
    '<g>'
    + bgSvg
    + bandPath
    + arcTrack
    + '<line x1="80" y1="86" x2="91" y2="86" stroke="' + tickColor + '" stroke-width="2.2"/>'
    + '<line x1="145" y1="21" x2="145" y2="32" stroke="' + tickColor + '" stroke-width="2.2"/>'
    + '<line x1="210" y1="86" x2="199" y2="86" stroke="' + tickColor + '" stroke-width="2.2"/>'
    + baseLine
    + '<line x1="' + el1.toFixed(1) + '" y1="' + ey1.toFixed(1) + '" x2="' + el2.toFixed(1) + '" y2="' + ey2.toFixed(1) + '" stroke="#DC3A2A" stroke-width="3.2"/>'
    + '<line x1="' + cx + '" y1="' + cy + '" x2="' + nx.toFixed(1) + '" y2="' + ny.toFixed(1) + '" stroke="' + needleColor + '" stroke-width="2.8" stroke-linecap="round"/>'
    + '<circle cx="' + cx + '" cy="' + cy + '" r="5.5" fill="' + (isAnalogShell ? '#1A2428' : '#35F2A0') + '" stroke="' + (isAnalogShell ? '#CBE8DF' : '#0B1117') + '" stroke-width="1.8"/>'
    + '</g>'
    + '<text x="145" y="109" font-size="10.5" font-weight="800" fill="' + lblColor + '" text-anchor="middle">' + rangeLabel + '</text>'
    + (showTick50 ? '<text x="145" y="16" font-size="10" font-weight="800" fill="' + lblColor + '" text-anchor="middle">50</text>' : '')
    + (showTick0 ? '<text x="72" y="89" font-size="9.5" font-weight="800" fill="' + lblColor + '" text-anchor="end">0</text>' : '')
    + (showTick100 ? '<text x="218" y="89" font-size="9.5" font-weight="800" fill="' + lblColor + '">100</text>' : '')
    + '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" font-size="10.5" font-weight="900" fill="' + effLabelColor + '" text-anchor="' + lAnchor + '" stroke="' + effStroke + '" stroke-width="2.8" stroke-linejoin="round" paint-order="stroke">' + effTxt + '</text>';

  runtime.state.lastMeterRes = { res, effLVal, baseLVal };
  if (runtime.state.meterView === 'radar') renderSemanticRadar(res, effLVal);
}

export function renderSemanticRadar(res, effLVal) {
  const { LEX, state: s } = runtime;
  const svg = $('meter-dial-svg');
  const cx = 146, cy = 60, maxR = 50;
  const target = (res && res.resolvedTarget) || (s.meterTarget === 'AUTO' ? (getActiveTermsList()[0] || '자유') : (s.meterTarget || '자유'));
  const rL = Math.max(10, Math.min(maxR - 4, maxR * (1 - effLVal / 100)));
  const pts = [];
  const seen = new Set();

  if (res && res.lemma) {
    pts.push({ word: res.lemma, val: res.displayed, tier: 'latest' });
    seen.add(res.lemma);
  }
  const cargoPts = (s.currentCargo && Array.isArray(s.currentCargo._measuredPoints)) ? s.currentCargo._measuredPoints : [];
  cargoPts.filter(m => m.target === target).forEach(m => {
    if (!seen.has(m.word)) { pts.push({ word: m.word, val: m.displayed, tier: 'cargo' }); seen.add(m.word); }
  });
  s.memos.filter(m => m.target === target).slice(0, 8).forEach(m => {
    if (!seen.has(m.word)) { pts.push({ word: m.word, val: m.displayed, tier: 'memo' }); seen.add(m.word); }
  });

  const dotsHtml = pts.map(p => {
    const ang = ((LEX.hashStr(p.word + '|' + target) % 360) * Math.PI) / 180;
    const dist = Math.max(8, Math.min(maxR - 3, maxR * (1 - p.val / 100)));
    const x = cx + dist * Math.cos(ang);
    const y = cy + dist * Math.sin(ang);
    const col = p.val >= effLVal ? '#E04F3E' : '#35F2A0';
    const r = p.tier === 'latest' ? 4.8 : (p.tier === 'cargo' ? 4 : 2.8);
    const op = p.tier === 'memo' ? '0.68' : '1';
    const line = p.tier !== 'memo' ? '<line x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="' + col + '" stroke-opacity="0.32" stroke-width="1"/>' : '';
    const ring = p.tier === 'latest' ? '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="7.5" fill="none" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="1"/>' : '';
    return line + ring
      + '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r + '" fill="' + col + '" fill-opacity="' + op + '" stroke="#0D141A" stroke-width="1"/>'
      + '<text x="' + (x + 5).toFixed(1) + '" y="' + (y + 3.5).toFixed(1) + '" font-size="' + (p.tier === 'memo' ? '8.5' : '9.5') + '" font-weight="700" fill="' + (p.tier === 'latest' ? '#FFF' : (p.tier === 'cargo' ? '#E2ECF5' : '#9CB0C4')) + '" fill-opacity="' + op + '">' + escapeHtml(p.word) + '</text>';
  }).join('');

  svg.innerHTML =
    '<rect x="6" y="4" width="280" height="112" rx="5" fill="#0B1117"/>'
    + '<circle cx="' + cx + '" cy="' + cy + '" r="' + maxR + '" fill="none" stroke="#22303D" stroke-width="1"/>'
    + '<circle cx="' + cx + '" cy="' + cy + '" r="' + rL.toFixed(1) + '" fill="rgba(224,79,62,0.12)" stroke="#E04F3E" stroke-width="1.6" stroke-dasharray="3 2"/>'
    + '<circle cx="' + cx + '" cy="' + cy + '" r="6" fill="#E04F3E"/>'
    + '<text x="' + cx + '" y="' + (cy - 9) + '" font-size="9.5" font-weight="700" fill="#FCA5A5" text-anchor="middle">' + escapeHtml(target) + '</text>'
    + dotsHtml
    + '<text x="12" y="16" font-size="9" fill="#9CB0C4">별자리 (안=위반 / 바깥=안전 L' + effLVal + ')</text>'
    + (res ? '<text x="12" y="111" font-size="9.5" font-weight="700" fill="' + (res.displayed >= effLVal ? '#FCA5A5' : '#86EFAC') + '">' + escapeHtml(res.lemma) + ' ↔ ' + escapeHtml(target) + ': L대비 ' + (res.displayed >= effLVal ? '+' : '') + (res.displayed - effLVal) + '</text>' : '');
}

function renderRulebookTermsTab(ph) {
  const { LEX, state: s } = runtime;
  const emoList = LEX.emotionMembers(s.day, ph);
  const terms = [...getActiveTermsList()].sort((a, b) => {
    const aNew = (LEX.TERMS[a] && LEX.TERMS[a].startDay === s.day) ? 1 : 0;
    const bNew = (LEX.TERMS[b] && LEX.TERMS[b].startDay === s.day) ? 1 : 0;
    return bNew - aNew;
  });
  return terms.map(t => {
    const info = LEX.TERMS[t];
    const isNew = info.startDay === s.day;
    const bL = LEX.baseL(t, s.day, ph);
    const r06Note = (s.day >= 7 && s.day <= 19 && t !== '감정어') ? (' · 제3구역 L' + (bL - 10)) : '';
    const gradeStr = info.grade === 'permit' ? '허가제' : (info.grade + '등급');
    const extra = t === '감정어'
      ? ('<div class="rb-sub">목록(' + emoList.length + '): ' + emoList.join('·') + '</div>')
      : (info.members ? '<div class="rb-sub">목록: ' + info.members.join('·') + '</div>' : '');
    const mediaNote = info.media ? '<div class="rb-sub">적용: ' + info.media.join('·') + '</div>' : '';
    const newBadge = isNew ? '<span class="rb-new-tag">NEW</span>' : '';
    return '<div class="rb-card' + (isNew ? ' rb-card-new' : '') + '"><div class="rb-card-head"><span>' + newBadge + info.id + ' · ' + t + '</span><span class="grade-tag ' + (info.grade === 'permit' ? 'grade-e' : '') + '">' + gradeStr + ' L' + bL + '</span></div>' + extra + mediaNote + (r06Note ? '<div class="rb-sub">' + r06Note + '</div>' : '') + '</div>';
  }).join('');
}

function renderRulebookMemoTab() {
  const { LEX, state: s } = runtime;
  const ph = currentPhase();
  let html = '';
  if (s.seoyeonNotes.length) {
    html += '<div style="font-size:0.74rem;font-weight:800;margin-bottom:4px;">[서연의 쪽지]</div>';
    html += s.seoyeonNotes.map(n => '<div class="memo-item seoyeon">D' + n.day + ' · ' + escapeHtml(n.text) + '</div>').join('');
  }
  const driftEntries = Object.entries(s.driftWords || {}).filter(([, v]) => v.count >= 1);
  if (driftEntries.length) {
    html += '<div style="font-size:0.74rem;font-weight:800;margin:8px 0 4px;color:#F4B942;">[언어 전염 · NULL 감시]</div>';
    html += driftEntries.map(([w, info]) => '<div class="memo-item seoyeon">「' + escapeHtml(w) + '」 확산 ' + info.count + '회' + (info.count >= 3 ? ' <strong style="color:#FCA5A5;">(감시 +8 적용 중)</strong>' : '') + '</div>').join('');
  }
  if (s.familyMemos.length) {
    html += '<div style="font-size:0.74rem;font-weight:800;margin:8px 0 4px;">[단어 가족 · 정보 메모]</div>';
    html += s.familyMemos.map(m => '<div class="memo-item family">' + escapeHtml(m) + '</div>').join('');
  }
  if (s.memos.length) {
    html += '<div style="font-size:0.74rem;font-weight:800;margin:8px 0 5px;color:#35F2A0;">[의미 지도 장부 — 안전 / 회색 / 위반]</div>';
    const byTarget = new Map();
    s.memos.forEach(m => {
      if (!byTarget.has(m.target)) byTarget.set(m.target, new Map());
      if (!byTarget.get(m.target).has(m.word)) byTarget.get(m.target).set(m.word, m);
    });
    for (const [target, wordMap] of byTarget.entries()) {
      const bL = LEX.TERMS[target] ? LEX.baseL(target, s.day, ph) : 70;
      const pills = [...wordMap.values()]
        .sort((a, b) => b.displayed - a.displayed)
        .map(m => {
          const cls = m.displayed >= bL ? 'viol' : (m.displayed >= bL - 10 ? 'gray' : 'safe');
          return '<span class="sp-pill ' + cls + '" title="D' + m.day + ' ±' + m.err + '">' + escapeHtml(m.word) + ' ' + m.displayed + '</span>';
        }).join('');
      html += '<div class="spectrum-group"><div class="spectrum-head"><span>' + escapeHtml(target) + '</span><span>기준 L' + bL + '</span></div><div class="spectrum-row">' + pills + '</div></div>';
    }
  }
  return html || '<div style="color:#7A8D9E;text-align:center;margin-top:20px;">기록된 메모가 없습니다.<br>측정기로 낱말을 재면 의미 지도에 자동 정리됩니다.</div>';
}

export function renderAlignmentDashboard(containerId) {
  const el = $(containerId);
  if (!el) return;
  const s = runtime.state;
  const avgQ = s.editPs.length > 0 ? Math.round(s.editPs.reduce((a, b) => a + b, 0) / s.editPs.length) : 0;
  const sLabel = s.S >= 70 ? '위험' : (s.S >= 40 ? '주의' : '안전');
  const tLabel = s.T >= 70 ? '동지' : (s.T >= 45 ? '우호' : '관망');
  const totalMem = s.M + s.E;
  const cards = [
    { name: '감시 의심 (S)', val: s.S + '% · ' + sLabel, pct: s.S, col: s.S >= 70 ? '#E04F3E' : (s.S >= 40 ? '#F4B942' : '#35F2A0') },
    { name: '지하 신뢰 (T)', val: s.T + ' · ' + tLabel, pct: s.T, col: '#38BDF8' },
    // 14차 P2-12: 막대와 라벨 분모를 /40(복원 사전 최대치)으로 통일한다.
    // 기존 막대는 /30이었는데, 30은 엔딩 조건이 아니라 임의의 값이었다(A1 조건은 M≤5·평정≥80).
    { name: '기억 복원 (M+E)', val: s.M + '+' + s.E + ' (' + totalMem + '/40)', pct: Math.min(100, Math.round((totalMem / 40) * 100)), col: '#F2A33A' },
    { name: '평균 보존율 (Q)', val: s.editPs.length ? (avgQ + '% (' + s.editPs.length + '건)') : '미기록', pct: avgQ, col: avgQ >= 85 ? '#35F2A0' : '#A78BFA' }
  ];
  el.innerHTML = cards.map(c =>
    '<div class="align-card"><div class="align-top"><span>' + c.name + '</span><span class="align-val">' + c.val + '</span></div>'
    + '<div class="align-bar"><div class="align-fill" style="width:' + Math.max(0, Math.min(100, c.pct)) + '%;background:' + c.col + ';"></div></div></div>'
  ).join('');
}

export function toggleRulebookDetail(forceState = null) {
  const s = runtime.state;
  s.rbDetailOpen = forceState === null ? !s.rbDetailOpen : !!forceState;
  renderRulebook();
  return s.rbDetailOpen;
}

function renderRulebookSummaryBoard(ph) {
  const { ENGINE, LEX, DAYS_DATA, state: s } = runtime;
  const d = DAYS_DATA[s.day] || {};

  // 1) 오늘의 통제어 & 경계선 (NEW 상단)
  const terms = [...getActiveTermsList()].sort((a, b) => {
    const aN = (LEX.TERMS[a] && LEX.TERMS[a].startDay === s.day) ? 1 : 0;
    const bN = (LEX.TERMS[b] && LEX.TERMS[b].startDay === s.day) ? 1 : 0;
    return bN - aN;
  });
  const termChips = terms.map(t => {
    const info = LEX.TERMS[t];
    const isNew = info.startDay === s.day;
    const bL = LEX.baseL(t, s.day, ph);
    return '<span class="pin-chip' + (isNew ? ' is-new' : '') + '">' + (isNew ? '<b>NEW</b> ' : '') + escapeHtml(t) + ' <em>L' + bL + '</em></span>';
  }).join('');
  const zoneNote = (s.day >= 7 && s.day <= 19) ? '<div class="pin-sub">※ 제3구역 발신: 감정어 제외 경계선 -10</div>' : '';

  // 2) 오늘의 핵심 규칙 · 개정 (최대 4개 요약, NEW 최우선)
  const activeRules = RULES_META
    .filter(r => ENGINE.RULE_DAY[r.id] <= s.day)
    .sort((a, b) => {
      const aNew = ENGINE.RULE_DAY[a.id] === s.day ? 1 : 0;
      const bNew = ENGINE.RULE_DAY[b.id] === s.day ? 1 : 0;
      if (bNew !== aNew) return bNew - aNew;
      return ENGINE.RULE_DAY[b.id] - ENGINE.RULE_DAY[a.id];
    });
  const topRules = activeRules.slice(0, 4).map(r => {
    const isNew = ENGINE.RULE_DAY[r.id] === s.day;
    return '<div class="pin-rule-row' + (isNew ? ' is-new' : '') + '">'
      + (isNew ? '<span class="rb-new-tag">NEW</span>' : '')
      + '<strong>' + r.id + '</strong> ' + escapeHtml(r.name)
      + '</div>';
  }).join('');
  const revHtml = (d.revision && s.revisionArrived)
    ? '<div class="rb-sub rb-rev-block"><span class="rb-rev-tag">개정</span> [' + escapeHtml(d.revision.at || '') + '] ' + escapeHtml((d.revision.items || []).join(' ')) + '</div>'
    : '';

  // 3) 공문 공개 예시 (무료 참값)
  const exHtml = d.noticeExamples
    ? '<div class="pin-example-text">' + escapeHtml(d.noticeExamples) + '</div>'
    : '<div class="pin-sub">오늘 별도 공개 예시 없음</div>';

  return '<div class="pinboard-cards">'
    + '<div class="rb-card pin-card"><div class="rb-card-head"><span>① 오늘의 통제어</span><span class="rb-sub">D' + s.day + '</span></div><div class="pin-chip-wrap">' + (termChips || '<span class="pin-sub">없음</span>') + '</div>' + zoneNote + '</div>'
    + '<div class="rb-card pin-card"><div class="rb-card-head"><span>② 핵심 규칙 · 개정</span><span class="rb-sub">상위 ' + Math.min(4, activeRules.length) + '/' + activeRules.length + '</span></div>' + revHtml + '<div class="pin-rule-list">' + topRules + '</div></div>'
    + '<div class="rb-card pin-card pin-card-ex"><div class="rb-card-head"><span>③ 공문 공개 예시</span><span class="rb-sub">무료 참값</span></div>' + exHtml + '</div>'
    + '</div>';
}

export function renderRulebook() {
  const { ENGINE, DAYS_DATA, state: s } = runtime;
  const box = $('rb-content');
  if (!box) return;
  const tab = s.rbTab;
  const ph = currentPhase();
  const col = $('rulebook-col');
  const tabsBar = $('rb-tabs-bar');
  const btnLabel = $('rb-binder-btn-label');
  const isDetail = !!s.rbDetailOpen;

  if (col) col.classList.toggle('pinboard-mode', !isDetail);
  if (col) col.classList.toggle('detail-mode', isDetail);
  if (tabsBar) tabsBar.style.display = isDetail ? 'flex' : 'none';
  if (btnLabel) btnLabel.textContent = isDetail ? '요약 보드로 [R]' : '상세 규칙집 [R]';

  if (!isDetail) {
    box.innerHTML = renderRulebookSummaryBoard(ph);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => syncStageHomographies());
    else syncStageHomographies();
    return;
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => syncStageHomographies());
  else syncStageHomographies();

  document.querySelectorAll('.rb-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));

  if (tab === 'terms') {
    box.innerHTML = renderRulebookTermsTab(ph);
  } else if (tab === 'rules') {
    // 고정 안내 카드 — 첫 방문객 인사말에 덮이지 않도록 규칙집 첫 페이지에 둔다.
    const guideCard = '<div class="rb-card" style="border-color:var(--accent);"><div class="rb-card-head"><span>📌 첫 출근 안내</span><span class="rb-sub">고정</span></div><div class="rb-sub">심사 절차는 세 단계입니다. ① 본문에서 의심 낱말을 클릭해 탐침에 올립니다. ② 칩을 골라 측정기로 유사도를 재고 경계선과 비교합니다. ③ 통과·압수·수정 도장 중 하나를 찍습니다. (측정기는 D2부터 정식 지급, 수정 도장은 D3부터. D1은 국장이 빌려준 훈련용 측정기로 연습합니다.)</div></div>';
    const activeRules = RULES_META
      .filter(r => ENGINE.RULE_DAY[r.id] <= s.day)
      .sort((a, b) => (ENGINE.RULE_DAY[b.id] === s.day ? 1 : 0) - (ENGINE.RULE_DAY[a.id] === s.day ? 1 : 0));
    box.innerHTML = guideCard + activeRules
      .map(r => {
        const isNew = ENGINE.RULE_DAY[r.id] === s.day;
        const badge = isNew ? '<span class="rb-new-tag">NEW</span>' : '';
        return '<div class="rb-card' + (isNew ? ' rb-card-new' : '') + '"><div class="rb-card-head"><span>' + badge + r.id + ' · ' + r.name + '</span><span class="rb-sub">D' + ENGINE.RULE_DAY[r.id] + '~</span></div><div class="rb-sub">' + escapeHtml(r.desc(s.day, ph)) + '</div></div>';
      })
      .join('');
  } else if (tab === 'notices') {
    let html = '';
    for (let i = s.day; i >= 1; i--) {
      const d = DAYS_DATA[i];
      if (!d) continue;
      html += '<div class="rb-card"><div class="rb-card-head"><span>' + escapeHtml(d.noticeTitle) + '</span><span class="rb-sub">D' + i + '</span></div>'
        + (d.noticeExamples ? '<div class="rb-sub" style="margin-top:3px;">' + escapeHtml(d.noticeExamples) + '</div>' : '')
        + (d.revision && (i < s.day || s.revisionArrived) ? '<div class="rb-sub rb-rev-block"><span class="rb-rev-tag">개정</span> [' + escapeHtml(d.revision.at || '') + '] ' + escapeHtml((d.revision.items || []).join(' ')) + '</div>' : '')
        + '</div>';
    }
    box.innerHTML = html;
  } else {
    box.innerHTML = renderRulebookMemoTab();
  }
}


/* ==========================================================================
   Phase 2: First-Time Discovery / Onboarding Guide Engine (33 Elements)
   ========================================================================== */
export const ONBOARDING_GUIDES = {
  // 14 Inspection Tools (T01~T13 + A01)
  tool_T01: { cat: '도구', title: 'T01 돋보기', what: '미세 글씨와 가장자리 바늘구멍을 2.5배로 확대합니다.', how: '공구함에서 클릭하거나 서류 위로 드래그해 비추세요.', caution: '사용당 게임 시간 10분 · 기본 조사 도구' },
  tool_T02: { cat: '도구', title: 'T02 자외선 등', what: '형광 잉크 숨은 글과 용지 확인 표시를 비춥니다.', how: '클릭·드래그로 서류 여백에 UV 빛을 비추세요.', caution: '하루 배터리 3회 제한 · 이미 밝힌 단서는 무료 재열람' },
  tool_T03: { cat: '도구', title: 'T03 구멍 판', what: '별도 첨부 격자에 구멍 판을 맞춰 숨은 문구를 읽습니다.', how: '공구함에서 열어 격자 위에 구멍 판을 정렬하세요.', caution: '시간 10분 소모 · 배열 암호 해독에 사용' },
  tool_T04: { cat: '도구', title: 'T04 필체 대조판', what: '보관 사본과 필체를 대조하고 발신인 명부를 확인합니다.', how: '필체 대조판을 열어 필체 특성과 사망자 명부를 대조하세요.', caution: 'D9+ 등불 대필 추적에 핵심 · 재열람 무료' },
  tool_T05: { cat: '도구', title: 'T05 촛불', what: '투명 잉크를 열로 드러냅니다.', how: '불꽃을 적정 단계로 유지해 숨은 문장을 띄우세요.', caution: '오래 대면 종이 소실 위험 · D19 14:00 이후 감찰 회수' },
  tool_T06: { cat: '도구', title: 'T06 은어 수첩', what: '수상한 낱말의 은어·방언 뜻을 조회합니다.', how: '공구함에서 수첩을 열어 은어·방언 항목을 대조하세요.', caution: '시간 5분 소모 · 동일 화물 재열람 무료' },
  tool_T07: { cat: '도구', title: 'T07 읽기 자', what: '첨부 글의 첫·끝·대각선 글자를 정렬해 읽습니다.', how: '읽기 자의 정렬 기준을 바꿔 숨은 문장을 확인하세요.', caution: '시간 10분 소모 · 세로 읽기·간격 암호(C04) 탐지' },
  tool_T08: { cat: '도구', title: 'T08 적외선 램프', what: '먹칠·줄 그은 부분 아래 원래 글씨를 비춥니다.', how: '클릭·드래그로 먹칠된 영역 위로 적외선을 비추세요.', caution: '시간 15분 소모 · D23 감찰 봉인 주의' },
  tool_T09: { cat: '도구', title: 'T09 역광판', what: '뒷면과 겹쳐 눌린 글을 역광으로 비춰 읽습니다.', how: '공구함에서 역광판을 켜 겹친 문구를 확인하세요.', caution: '시간 12분 소모 · 동일 화물 재열람 무료' },
  tool_T10: { cat: '도구', title: 'T10 연필 문지르기', what: '종이 뒷면의 눌린 자국을 연필로 문질러 드러냅니다.', how: '구역을 나누어 가볍게 문질러 숨은 흔적을 띄우세요.', caution: '과하게 문지르면 종이가 찢어집니다' },
  tool_T11: { cat: '도구', title: 'T11 루미놀', what: '분무 후 조명을 끄면 핏자국과 지문이 3초간 빛납니다.', how: '약품 분무 후 소등되는 동안 흔적을 확인하세요.', caution: '회당 ₵6 · 하루 2회 · 잔고 부족 시 비상 보급권 활용' },
  tool_T12: { cat: '도구', title: 'T12 거울', what: '좌우가 뒤집힌 뒷면 글씨를 바로 비춰 읽습니다.', how: '공구함에서 거울을 열어 반전된 문구를 확인하세요.', caution: '시간 5분 소모 · 동일 화물 재열람 무료' },
  tool_T13: { cat: '도구', title: 'T13 요오드·저울', what: '요오드 증기로 지문을 검출하고 저울로 무게를 비교합니다.', how: '지문 검출(₵5·5분·2회) 또는 무료 저울(8분)을 선택하세요.', caution: 'D27 감찰 시 요오드 봉인·저울 허용' },
  tool_A01: { cat: '도구', title: 'A01 증기 개봉기', what: '이중 봉인 봉투를 증기로 열어 안쪽 쪽지를 꺼냅니다.', how: '증기 강도를 조절해 봉인을 천천히 분리하세요.', caution: '오래 대면 종이가 찢어집니다' },

  // 7 Ciphers / Hidden Layer Mechanics
  cipher_C01: { cat: '암호', title: '초성 시프트 암호 (C01)', what: '한글 초성을 자음 순서대로 한 칸씩 밀어 숨긴 암호입니다.', how: '다이얼을 지정 방향(예: 왼쪽 -1칸, ㄹ→ㄷ)으로 돌려 해독하세요.', caution: '해독 성공 시 숨은 증거가 수첩에 자동 기록됩니다' },
  cipher_C02: { cat: '암호', title: '띄어쓰기·스케치 암호 (C02)', what: '문장의 띄어쓰기 위치를 바꿔 이중 뜻을 숨긴 암호입니다.', how: '쪽지 구석의 스케치 힌트에 맞는 띄어쓰기 선택지를 고르세요.', caution: '오답 선택 전 그림 힌트를 다시 확인하세요' },
  cipher_RULER: { cat: '암호', title: '행렬·끝글자 정렬 (RULER)', what: '각 줄의 첫/끝 글자를 세로로 이어 읽으면 비밀 단어가 나타납니다.', how: 'T07 자 도구로 지정 위치(예: 각 줄 마지막 글자)를 정렬하세요.', caution: '문장 의미와 무관해 보이는 줄바꿈이 단서입니다' },
  cipher_C04: { cat: '암호', title: '간격 낱말 암호 (C04)', what: '띄어쓰기 기준으로 N번째 낱말마다 골라 읽는 암호입니다.', how: '힌트에 적힌 간격(예: 3·6번째 낱말)을 차례로 선택하세요.', caution: '보조 단서로, 해독 시 추가 스토리/분기 플래그 획득' },
  cipher_C05: { cat: '암호', title: '오타 수집 암호 (C05)', what: '각 문장에 의도적으로 섞인 틀린 글자 하나씩을 모으는 암호입니다.', how: '문맥상 어색한 오타 글자를 줄 순서대로 클릭해 조합하세요.', caution: '예: "해산(우산)" → "해" 선택' },
  cipher_C06: { cat: '암호', title: '책 암호 — 줄·낱말 번호 (C06)', what: '표준 생활 안내서의 (쪽-줄-낱말) 좌표로 단어를 조합합니다.', how: '제시된 숫자 좌표에 해당하는 낱말을 차례로 입력하세요.', caution: '안내서 본문과 좌표를 1:1로 대조하세요' },
  cipher_C07: { cat: '암호', title: '문장부호 모스 암호 (C07)', what: '쉼표(,)를 점(·), 마침표(.)를 선(−)으로 읽는 숫자 모스입니다.', how: '문장 속 쉼표/마침표 배열을 숫자로 변환해 입력하세요.', caution: '힌트 예시(,,,..=3 등)를 참고해 자리별로 해독하세요' },

  // 12 Core UX & Event Mechanics
  ux_push_deliver: { cat: '조작', title: '서류 위로 밀어 창구 전달', what: '도장을 찍은 서류는 버튼을 누르지 않고 바로 밀어 보낼 수 있습니다.', how: '도장 찍힌 서류를 잡아서 위쪽 창구 방향으로 쭉 밀어 올리세요.', caution: '전 일차(D1~D30)에서 사용 가능 · 우하단 전달 버튼도 동일' },
  ux_tool_drag: { cat: '조작', title: '검사 도구 드래그 앤 드롭', what: '트레이의 도구를 클릭뿐 아니라 직접 끌어다 쓸 수 있습니다.', how: '도구 아이콘을 눌러 책상 위 서류 영역으로 드래그해 놓으세요.', caution: '빠른 심사 흐름에 유용하며 클릭 사용도 그대로 지원합니다' },
  ux_hidden_report: { cat: '판정', title: '숨은 증거 발견 & 신고 분기', what: '서류 이면에서 숨은 단서를 발견했습니다.', how: '그냥 통과(묵인)·압수·당국 신고 중 선택할 수 있으며 조사 수첩에 기록됩니다.', caution: '신고는 의심(S)을 낮추지만 시민·저항군 신뢰와 엔딩이 달라집니다' },
  ux_redact: { cat: '도장', title: '먹칠 도장 [4] 해금', what: '위반 낱말을 검게 가려 서류를 안전하게 통과시키는 도구입니다.', how: '먹칠(4)을 누른 뒤 본문의 문제 낱말을 클릭해 가리고 확정하세요.', caution: '정확도 보너스에는 미포함되며, 저항군 화물 먹칠 시 신뢰에 영향' },
  ux_sticky: { cat: '도구', title: '책상 포스트잇 메모', what: '오늘의 핵심 규칙이나 경계선 숫자를 적어둘 수 있는 개인 메모입니다.', how: '상단 [포스트잇] 버튼으로 열고 닫으며 자유롭게 기록하세요.', caution: '감찰관 동석 날에는 포스트잇을 열어두면 주의를 받을 수 있습니다' },
  ux_question: { cat: '심사', title: '방문객 낱말 추궁 (무료 1회)', what: '본문의 의심 낱말을 클릭한 뒤 방문객에게 의도를 직접 캐묻습니다.', how: '서류 낱말 클릭 → 좌측 [💬 낱말 추궁] 버튼을 누르세요.', caution: '화물당 1회 무료 · 숨은 맥락이나 거짓말 단서를 얻을 수 있습니다' },
  ev_breakdown: { cat: '돌발', title: '측정기 고장 발생', what: '측정기가 일시 정지되어 60게임분 동안 자동 측정이 불가합니다.', how: '20분을 소모해 [수리]하거나, 규칙집 [공문]의 공개 예시를 활용하세요.', caution: '공문 공개 예시는 측정 없이도 100% 정확한 참값입니다' },
  ev_inspector: { cat: '경보', title: '감찰관 동석 · 순찰일', what: '오늘은 감찰관이 창구 뒤에서 심사를 지켜보고 있습니다.', how: '애매한 낱말은 반드시 측정하고, 금지 도구나 포스트잇 노출을 피하세요.', caution: '오판 시 감사 확률과 의심(S) 상승폭이 크게 높아집니다' },
  ev_surge: { cat: '경보', title: '대기열 폭주일', what: '평소보다 훨씬 많은 방문객이 창구에 몰려 시간이 촉박합니다.', how: '공문 공개 예시와 빠른 측정을 적극 활용해 처리 속도를 높이세요.', caution: '마감 시각까지 미처리된 화물은 일괄 마감 처리됩니다' },
  ev_late_check: { cat: '심사', title: '후기 확인 카드 (D11+)', what: '중반부 이후 단순 통과를 막기 위한 추가 확인 항목이 붙어 옵니다.', how: '서류 하단 확인 카드의 지시 항목을 점검한 뒤 최종 도장을 찍으세요.', caution: '확인 없이 넘기면 감점·경고가 누적될 수 있습니다' },
  ev_chem_economy: { cat: '경제', title: '화학 시약 비용 & 비상 보급권', what: '후반부 특수 검사 도구는 회당 크레딧(₵)이 소모됩니다.', how: '꼭 필요한 의심 화물에만 쓰고, 잔고가 모자라면 비상 보급권(A01)을 쓰세요.', caution: '저녁 생활비·약값 여유분을 남겨두어야 겨울나기에 성공합니다' },
  ev_settlement: { cat: '정산', title: '하루 정산 · 겨울나기 목표', what: '매일 수입에서 생활비와 가족 약값을 지출하고 평정·계급을 갱신합니다.', how: '생활비·약값을 우선 납부해 30일 겨울나기 목표를 지키세요.', caution: '평정 70/85/95 달성 시 직급 승진과 무료 측정 특전이 열립니다' }
};

const _guideQueue = [];
let _activeGuideId = null;

function _ensureSeenMap() {
  if (!runtime.state.seenGuides || typeof runtime.state.seenGuides !== 'object') {
    runtime.state.seenGuides = loadSeenGuides();
  }
  return runtime.state.seenGuides;
}

function _renderNextGuideCard() {
  if (typeof document === 'undefined') return;
  if (_activeGuideId || _guideQueue.length === 0) return;
  const item = _guideQueue.shift();
  const spec = ONBOARDING_GUIDES[item.id];
  if (!spec) { _renderNextGuideCard(); return; }
  _activeGuideId = item.id;

  const existing = document.getElementById('guide-coach-card');
  if (existing) existing.remove();

  let targetEl = null;
  if (item.targetSelector) {
    targetEl = document.querySelector(item.targetSelector);
    if (targetEl) targetEl.classList.add('guide-pulse-target');
  }

  const card = document.createElement('aside');
  card.id = 'guide-coach-card';
  card.className = 'guide-coach-card';
  card.setAttribute('role', 'region');
  card.setAttribute('aria-label', '첫 등장 가이드: ' + spec.title);
  card.innerHTML =
    '<div class="guide-coach-head">'
    + '<span class="guide-coach-badge">NEW · ' + spec.cat + '</span>'
    + '<strong class="guide-coach-title">' + spec.title + '</strong>'
    + '<button type="button" id="btn-guide-close" aria-label="가이드 닫기">✕</button>'
    + '</div>'
    + '<div class="guide-coach-body">'
    + '<div class="guide-coach-row"><b>무엇</b><span>' + spec.what + '</span></div>'
    + '<div class="guide-coach-row"><b>방법</b><span>' + spec.how + '</span></div>'
    + '<div class="guide-coach-row caution"><b>주의</b><span>' + spec.caution + '</span></div>'
    + '</div>'
    + '<div class="guide-coach-foot">'
    + '<button type="button" id="btn-guide-index" class="btn-secondary">전체 도감 (?)</button>'
    + '<button type="button" id="btn-guide-ok" class="btn-primary">알겠습니다</button>'
    + '</div>';
  document.body.appendChild(card);

  const dismiss = () => {
    if (targetEl) targetEl.classList.remove('guide-pulse-target');
    card.remove();
    _activeGuideId = null;
    if (_guideQueue.length > 0) setTimeout(_renderNextGuideCard, 120);
  };
  card.querySelector('#btn-guide-close').addEventListener('click', dismiss);
  card.querySelector('#btn-guide-ok').addEventListener('click', dismiss);
  card.querySelector('#btn-guide-index').addEventListener('click', () => {
    dismiss();
    openGuideIndexModal();
  });
}

export function triggerFirstTimeGuide(guideId, opts = {}) {
  const spec = ONBOARDING_GUIDES[guideId];
  if (!spec) return false;
  const seen = _ensureSeenMap();
  if (!opts.force && seen[guideId]) return false;
  seen[guideId] = true;
  saveSeenGuides(seen);
  if (typeof document !== 'undefined') {
    if (!_guideQueue.some(x => x.id === guideId) && _activeGuideId !== guideId) {
      _guideQueue.push({ id: guideId, targetSelector: opts.targetSelector || null });
      _renderNextGuideCard();
    }
  }
  return true;
}

export function resetAllGuides() {
  runtime.state.seenGuides = {};
  saveSeenGuides({});
  _guideQueue.length = 0;
  _activeGuideId = null;
  if (typeof document !== 'undefined') {
    const existing = document.getElementById('guide-coach-card');
    if (existing) existing.remove();
  }
  toast('모든 첫 등장 가이드가 초기화되었습니다. 다음 등장 시 다시 안내됩니다.', 'ok');
}

export function openGuideIndexModal() {
  if (typeof document === 'undefined') return;
  const old = document.getElementById('modal-guide-index');
  if (old) old.remove();
  const seen = _ensureSeenMap();
  const seenCount = Object.keys(ONBOARDING_GUIDES).filter(k => seen[k]).length;
  const totalCount = Object.keys(ONBOARDING_GUIDES).length;

  const backdrop = document.createElement('div');
  backdrop.id = 'modal-guide-index';
  backdrop.className = 'modal-backdrop active';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  const rowsHtml = Object.entries(ONBOARDING_GUIDES).map(([id, g]) => {
    const isSeen = !!seen[id];
    return '<div class="guide-index-item ' + (isSeen ? 'seen' : 'unseen') + '">'
      + '<div class="guide-index-top"><span class="guide-coach-badge">' + g.cat + '</span><strong>' + g.title + '</strong><span class="guide-seen-pill">' + (isSeen ? '확인됨' : '미확인') + '</span></div>'
      + '<div class="guide-index-desc">' + g.what + ' <b>방법:</b> ' + g.how + ' <span class="guide-index-caution">(' + g.caution + ')</span></div>'
      + '</div>';
  }).join('');

  backdrop.innerHTML =
    '<div class="modal-box" style="max-width:660px;">'
    + '<div class="modal-head"><span>첫 등장 가이드 도감 (' + seenCount + '/' + totalCount + ')</span><button type="button" id="btn-close-guide-index" aria-label="닫기" style="padding:4px 10px;">✕</button></div>'
    + '<div class="guide-index-list">' + rowsHtml + '</div>'
    + '<div class="settings-actions"><button type="button" id="btn-reset-guides-modal" class="btn-secondary">↺ 가이드 전체 초기화</button><button type="button" id="btn-ok-guide-index" class="btn-primary">닫기</button></div>'
    + '</div>';
  document.body.appendChild(backdrop);

  const close = () => backdrop.remove();
  backdrop.querySelector('#btn-close-guide-index').addEventListener('click', close);
  backdrop.querySelector('#btn-ok-guide-index').addEventListener('click', close);
  backdrop.querySelector('#btn-reset-guides-modal').addEventListener('click', () => {
    resetAllGuides();
    close();
  });
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
}


/* ==========================================================================
   Phase 3: Modal Focus Trap & LIFO ESC Overlay Stack
   ========================================================================== */
const _modalStack = [];
let _modalFocusWired = false;
const FOCUSABLE_SEL = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function _getFocusable(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE_SEL)).filter(el => el.offsetParent !== null);
}

function _pushModalStack(el) {
  if (!el || _modalStack.some(x => x.el === el)) return;
  const opener = (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) ? document.activeElement : null;
  _modalStack.push({ el, opener });
  setTimeout(() => {
    if (!el.isConnected || !el.classList.contains('active')) return;
    const focusables = _getFocusable(el);
    if (focusables.length > 0) focusables[0].focus();
  }, 20);
}

function _popModalStack(el) {
  const idx = _modalStack.findIndex(x => x.el === el);
  if (idx === -1) return;
  const [{ opener }] = _modalStack.splice(idx, 1);
  if (_modalStack.length > 0) {
    const top = _modalStack[_modalStack.length - 1].el;
    const focusables = _getFocusable(top);
    if (focusables.length > 0) focusables[0].focus();
  } else if (opener && opener.isConnected && typeof opener.focus === 'function') {
    opener.focus();
  }
}

export function closeTopmostOverlay() {
  if (typeof document === 'undefined') return false;
  const coach = document.getElementById('guide-coach-card');
  if (coach) {
    const btn = coach.querySelector('#btn-guide-close');
    if (btn) btn.click(); else coach.remove();
    return true;
  }
  // Check LIFO stack first, then any active .modal-backdrop
  for (let i = _modalStack.length - 1; i >= 0; i--) {
    const m = _modalStack[i].el;
    if (m && m.isConnected && m.classList.contains('active')) {
      const closeBtn = m.querySelector('[id^="btn-close-"], #btn-settings-ok, #btn-ok-guide-index, #btn-confirm-cancel');
      if (closeBtn) closeBtn.click();
      else m.classList.remove('active');
      _popModalStack(m);
      return true;
    }
  }
  const activeModals = Array.from(document.querySelectorAll('.modal-backdrop.active'));
  if (activeModals.length > 0) {
    const top = activeModals[activeModals.length - 1];
    const closeBtn = top.querySelector('[id^="btn-close-"], #btn-settings-ok, #btn-ok-guide-index, #btn-confirm-cancel');
    if (closeBtn) closeBtn.click();
    else top.classList.remove('active');
    return true;
  }
  const workEl = $('screen-work');
  if (workEl && workEl.classList.contains('meter-drawer-open')) {
    workEl.classList.remove('meter-drawer-open');
    const sb = document.getElementById('btn-meter-drawer');
    if (sb) sb.classList.remove('active');
    const lt = document.getElementById('overhaul-meter-toggle');
    if (lt) lt.classList.remove('active');
    return true;
  }
  if (runtime.state && runtime.state.rbDetailOpen) {
    toggleRulebookDetail(false);
    return true;
  }
  return false;
}

export function initModalFocusAndEsc() {
  if (typeof document === 'undefined' || _modalFocusWired) return;
  _modalFocusWired = true;

  const syncModalEl = (el) => {
    if (!el || !el.classList || !el.classList.contains('modal-backdrop')) return;
    if (el.classList.contains('active')) _pushModalStack(el);
    else _popModalStack(el);
  };

  const obs = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'attributes' && m.attributeName === 'class') {
        syncModalEl(m.target);
      } else if (m.type === 'childList') {
        m.addedNodes.forEach(n => { if (n.nodeType === 1) syncModalEl(n); });
        m.removedNodes.forEach(n => { if (n.nodeType === 1 && n.classList && n.classList.contains('modal-backdrop')) _popModalStack(n); });
      }
    }
  });
  obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || _modalStack.length === 0) return;
    const top = _modalStack[_modalStack.length - 1].el;
    if (!top || !top.isConnected || !top.classList.contains('active')) return;
    const focusables = _getFocusable(top);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });
}

/* ==========================================================================
   Phase 4: Dynamic 4-Corner Projective Homography Engine (CSS matrix3d)
   Glues trapezoidal 2D DOM surfaces pixel-exact onto stage_booth_interior.webp
   at any desktop viewport (> 760px); clears transforms on mobile (<= 760px).
   ========================================================================== */
const STAGE_QUADS = Object.freeze({
  billboard:    [[29.8, 29.8], [36.2, 25.3], [36.2, 30.4], [29.8, 33.8]],
  pinboard:     [[84.8, 31.2], [96.6, 35.2], [96.6, 59.2], [84.8, 51.4]],
  dial:         [[57.2, 55.6], [66.2, 55.4], [67.2, 62.9], [58.0, 63.1]],
  slit:         [[58.1, 63.8], [67.3, 63.4], [67.8, 66.8], [58.6, 67.2]],
  keycaps:      [[67.9, 54.9], [81.4, 54.4], [83.6, 65.6], [69.4, 66.2]],
  editLcd:      [[59.2, 71.4], [66.4, 70.8], [67.8, 76.2], [60.2, 76.8]],
  drawerTabs:   [[60.6, 80.6], [88.6, 77.8], [89.4, 80.8], [61.1, 83.6]],
  drawerBays:   [[62.6, 84.4], [91.4, 80.8], [96.8, 93.8], [66.4, 98.6]],
  speech:       [[28.2, 50.2], [43.2, 50.0], [44.6, 55.4], [28.8, 55.8]],
  letterHasAux: [[6.2, 63.2],  [35.4, 63.2], [37.4, 86.4], [4.2, 86.4]],
  letterSolo:   [[5.5, 62.5],  [40.2, 62.5], [42.6, 86.4], [3.8, 86.4]],
  form87:       [[38.6, 63.4], [52.6, 64.0], [56.2, 86.2], [40.4, 86.0]]
});

function computeHomographyMatrix3d(w, h, dstPts) {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 2 || h < 2 || !dstPts || dstPts.length !== 4) return '';
  const src = [[0, 0], [w, 0], [w, h], [0, h]];
  const A = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [X, Y] = dstPts[i];
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X, X]);
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y, Y]);
  }
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    let maxAbs = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r++) {
      const av = Math.abs(A[r][col]);
      if (av > maxAbs) { maxAbs = av; pivot = r; }
    }
    if (maxAbs < 1e-10) return '';
    if (pivot !== col) { const tmp = A[col]; A[col] = A[pivot]; A[pivot] = tmp; }
    const diag = A[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = A[r][col] / diag;
      for (let c = col; c <= n; c++) A[r][c] -= f * A[col][c];
    }
  }
  const xSol = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = A[r][n];
    for (let c = r + 1; c < n; c++) sum -= A[r][c] * xSol[c];
    xSol[r] = sum / A[r][r];
  }
  const [a, b, c, d, e, f, g, hh] = xSol;
  if (![a, b, c, d, e, f, g, hh].every(Number.isFinite)) return '';
  const vals = [a, d, 0, g, b, e, 0, hh, 0, 0, 1, 0, c, f, 0, 1]
    .map(v => Math.abs(v) < 1e-12 ? 0 : Number(v.toFixed(6)));
  return 'matrix3d(' + vals.join(',') + ')';
}

function getUnTransformedOffsetInStage(el, stage) {
  let ox = 0;
  let oy = 0;
  let p = el;
  while (p && p !== stage) {
    ox += p.offsetLeft - (p.scrollLeft || 0);
    oy += p.offsetTop - (p.scrollTop || 0);
    p = p.offsetParent;
  }
  if (p !== stage) return null;
  return [ox, oy];
}

function clearElHomography(el) {
  if (!el) return;
  if (el.dataset.homogApplied || el.classList.contains('homog-2x')) {
    el.classList.remove('homog-2x');
    el.style.removeProperty('width');
    el.style.removeProperty('height');
    el.style.removeProperty('transform');
    el.style.removeProperty('transform-origin');
    delete el.dataset.homogApplied;
  }
}

function applyQuadToEl(el, stage, quadPct, W, H, scale = 2) {
  if (!el) return;
  const dstStage = quadPct.map(([px, py]) => [(px / 100) * W, (py / 100) * H]);
  const topW = Math.hypot(dstStage[1][0] - dstStage[0][0], dstStage[1][1] - dstStage[0][1]);
  const botW = Math.hypot(dstStage[2][0] - dstStage[3][0], dstStage[2][1] - dstStage[3][1]);
  const leftH = Math.hypot(dstStage[3][0] - dstStage[0][0], dstStage[3][1] - dstStage[0][1]);
  const rightH = Math.hypot(dstStage[2][0] - dstStage[1][0], dstStage[2][1] - dstStage[1][1]);
  const preW = Math.max(40, Math.round(((topW + botW) / 2) * scale));
  const preH = Math.max(24, Math.round(((leftH + rightH) / 2) * scale));

  el.classList.add('homog-2x');
  el.style.setProperty('width', preW + 'px', 'important');
  el.style.setProperty('height', preH + 'px', 'important');

  const off = getUnTransformedOffsetInStage(el, stage);
  if (!off) { clearElHomography(el); return; }
  const [ox, oy] = off;
  const dstLocal = dstStage.map(([x, y]) => [x - ox, y - oy]);
  const mat = computeHomographyMatrix3d(preW, preH, dstLocal);
  if (!mat) { clearElHomography(el); return; }
  el.style.setProperty('transform-origin', '0 0', 'important');
  el.style.setProperty('transform', mat, 'important');
  el.dataset.homogApplied = '1';
}

export function syncStageHomographies() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const stage = document.getElementById('booth-stage');
  const work = document.getElementById('screen-work');
  const billboardEl = document.querySelector('#window-strip #billboard');
  const pinBinderEl = document.querySelector('#rulebook-col.pinboard-mode .rb-binder');
  const anyBinderEl = document.querySelector('#rulebook-col .rb-binder');
  const dialEl = document.querySelector('#meter-row .meter-dial-wrap');
  const slitEl = document.querySelector('#meter-row .meter-readout');
  const keycapsEl = document.querySelector('#meter-row .meter-left');
  const editLcdEl = document.querySelector('.rack-top-bar');
  const drawerTabsEl = document.querySelector('#overhaul-tray .tray-tabs');
  const drawerGridEl = document.querySelector('#overhaul-tray .tray-tools-grid');
  const speechEl = document.getElementById('visitor-speech');
  const paperEl = document.getElementById('cargo-paper');
  const auxColEl = document.querySelector('#desk-surface .desk-aux-col');

  const allTargets = [billboardEl, anyBinderEl, dialEl, slitEl, keycapsEl, editLcdEl, drawerTabsEl, drawerGridEl, speechEl, paperEl, auxColEl];
  if (window.innerWidth <= 760 || !stage || !work || !work.classList.contains('active') || stage.offsetWidth < 100 || stage.offsetHeight < 100) {
    allTargets.forEach(clearElHomography);
    return;
  }

  const W = stage.offsetWidth;
  const H = stage.offsetHeight;

  applyQuadToEl(billboardEl, stage, STAGE_QUADS.billboard, W, H);
  if (pinBinderEl) applyQuadToEl(pinBinderEl, stage, STAGE_QUADS.pinboard, W, H);
  else clearElHomography(anyBinderEl);

  const meterLocked = document.getElementById('meter-row')?.classList.contains('locked');
  if (!meterLocked) {
    applyQuadToEl(dialEl, stage, STAGE_QUADS.dial, W, H);
    applyQuadToEl(slitEl, stage, STAGE_QUADS.slit, W, H);
    applyQuadToEl(keycapsEl, stage, STAGE_QUADS.keycaps, W, H);
  } else {
    clearElHomography(dialEl);
    clearElHomography(slitEl);
    clearElHomography(keycapsEl);
  }

  applyQuadToEl(editLcdEl, stage, STAGE_QUADS.editLcd, W, H);
  applyQuadToEl(drawerTabsEl, stage, STAGE_QUADS.drawerTabs, W, H);

  if (drawerGridEl && drawerGridEl.querySelectorAll('.tool-card').length <= 4) {
    applyQuadToEl(drawerGridEl, stage, STAGE_QUADS.drawerBays, W, H);
  } else {
    clearElHomography(drawerGridEl);
  }

  applyQuadToEl(speechEl, stage, STAGE_QUADS.speech, W, H);

  const skipPaperHomog = !paperEl
    || paperEl.classList.contains('flat-zoom')
    || !!paperEl.querySelector('.inline-edit-box')
    || paperEl.dataset.swiping === '1';
  if (!skipPaperHomog) {
    const hasAux = !!document.querySelector('#desk-surface .desk-docs-wrap.has-aux');
    applyQuadToEl(paperEl, stage, hasAux ? STAGE_QUADS.letterHasAux : STAGE_QUADS.letterSolo, W, H);
  } else {
    clearElHomography(paperEl);
  }

  const skipAuxHomog = !auxColEl || !!auxColEl.querySelector('.aux-focused');
  if (!skipAuxHomog) {
    applyQuadToEl(auxColEl, stage, STAGE_QUADS.form87, W, H);
  } else {
    clearElHomography(auxColEl);
  }
}

let _homogObserverBound = false;
let _homogRaf = 0;
function _scheduleHomogSync() {
  if (_homogRaf) return;
  const run = () => { _homogRaf = 0; syncStageHomographies(); };
  if (typeof requestAnimationFrame === 'function') _homogRaf = requestAnimationFrame(run);
  else run();
}

export function ensureStageHomographyObserver() {
  if (typeof document === 'undefined' || typeof window === 'undefined' || _homogObserverBound) return;
  _homogObserverBound = true;
  const stage = document.getElementById('booth-stage');
  if (stage && typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(_scheduleHomogSync);
    ro.observe(stage);
  }
  window.addEventListener('resize', _scheduleHomogSync);
  window.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== 'z' && e.key !== 'Z') return;
    const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const work = document.getElementById('screen-work');
    if (!work || !work.classList.contains('active')) return;
    const zBtn = document.getElementById('btn-paper-zoom');
    if (zBtn) { e.preventDefault(); zBtn.click(); }
  });
}
