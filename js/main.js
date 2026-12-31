'use strict';

import { GAME_CONFIG, STORAGE_KEYS, DIFFICULTY_SPECS } from './config.js';
import { SFX } from './sfx.js';
import {
  runtime,
  createFreshState,
  applyJumpPreset,
  saveProgress,
  loadProgress,
  isSaveCorrupted,
  syncLocaleStageData
} from './state.js';
import { getShiftMaxMins, isLinguistActive, isD3OverhaulActive, escapeHtml, getDifficulty, canChangeDifficultyInCampaign } from './logic.js';
import {
  $,
  t,
  toast,
  applySettings,
  syncOverhaulWorkChrome,
  updateWorkHUD,
  populateMeterTargets,
  renderMeterDial,
  renderSemanticRadar,
  renderRulebook,
  renderTitleProgress,
  confirmModal
, openGuideIndexModal, resetAllGuides, triggerFirstTimeGuide, initModalFocusAndEsc, closeTopmostOverlay, toggleRulebookDetail } from './ui-hud.js';
import { isUvArmed, getActiveTool, disarmActiveTool, disarmUvTool } from './inspection.js';
import { shouldSuppressStampClick } from './desk-interaction.js';
import { openAchievementsModal, getUnlockedAchievementCount, setAchievementToast, registerAchievementBackend } from './achievements.js';
import {
  playIntro,
  stopIntro,
  startDayMorning,
  openSettlement,
  requestEarlyRetire,
  confirmSettlement,
  proceedFromEvening,
  playRestorationCinematic,
  openDictModal,
  openTimelineModal,
  openSettingsModal,
  closeSettingsModal,
  retryCurrentDay,
  returnToTitle,
  copyEndingCard
} from './day-cycle.js';
import {
  startWorkShift,
  resumeMidShift,
  spendGameMinutes,
  callNextVisitor,
  openEnvelope,
  renderDeskCargo,
  toggleCompareMode,
  runMeasurement,
  toggleEditMode,
  stampRedact,
  stampPass,
  openDenyModal,
  questionVisitor,
  finishCurrentCargo,
  deliverCurrentCargoNow,
  advanceD1Guide,
  finishD1Guide,
  cancelRedactMode,
  turnCargoPage
} from './work.js';

function loadCjsModule(src, reqMap) {
  const mod = { exports: {} };
  const req = (p) => {
    if (p === 'path') return { join: (a, b) => b };
    const k = p.replace(/^\.\//, '');
    if (reqMap[k]) return reqMap[k];
    throw new Error('Unknown module: ' + p);
  };
  new Function('module', 'exports', 'require', '__dirname', src)(mod, mod.exports, req, '.');
  return mod.exports;
}

async function bootStages() {
  const statusEl = $('boot-status');
  const statusText = $('boot-status-text');
  const jumpDetails = document.querySelector('.day-jump-details');
  // (P2-6) 타이틀은 처음부터 보여 준다. 데이터가 준비되는 동안에는 시작·점프 버튼만 잠그고
  // 카드 아래 작은 점멸 표시로 진행 상태를 알린다.
  const setLoading = (loading) => {
    ['btn-start-new', 'btn-open-timeline-title', 'btn-d3-slice-overhaul', 'btn-d3-slice-classic'].forEach(id => {
      const b = $(id);
      if (!b) return;
      b.disabled = loading;
      if (loading) b.title = 'stages 데이터를 불러오는 중입니다';
      else b.removeAttribute('title');
    });
    if (jumpDetails) jumpDetails.classList.toggle('loading', loading);
  };
  setLoading(true);
  try {
    const EN_PILOT_DAYS = [1, 2, 3];
    const [buildSrc, lexSrc, engSrc, adpSrc, koSrc, enSrc, uiStringsSrc, enPilotList, lateChecksObj, ...dayResponses] = await Promise.all([
      fetch('stages/tools/build-data.js').then(r => { if (!r.ok) throw new Error('build-data'); return r.text(); }),
      fetch('stages/tools/lexicon.js').then(r => { if (!r.ok) throw new Error('lexicon.js'); return r.text(); }),
      fetch('stages/tools/engine.js').then(r => { if (!r.ok) throw new Error('engine.js'); return r.text(); }),
      fetch('stages/locales/adapter.js').then(r => { if (!r.ok) throw new Error('adapter.js'); return r.text(); }),
      fetch('stages/locales/ko-KR.js').then(r => { if (!r.ok) throw new Error('ko-KR.js'); return r.text(); }),
      fetch('stages/locales/en-US.js').then(r => { if (!r.ok) throw new Error('en-US.js'); return r.text(); }),
      fetch('stages/locales/ui-strings.js').then(r => (r.ok ? r.text() : '')).catch(() => ''),
      Promise.all(EN_PILOT_DAYS.map(d =>
        fetch('stages/days-en/D' + String(d).padStart(2, '0') + '.json')
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null)
      )),
      fetch('stages/late-checks.json').then(r => (r.ok ? r.json() : {})).catch(() => ({})),
      ...Array.from({ length: 30 }, (_, i) => {
        const fn = 'stages/days/D' + String(i + 1).padStart(2, '0') + '.json';
        return fetch(fn).then(r => { if (!r.ok) throw new Error(fn); return r.json(); });
      })
    ]);
    const B = loadCjsModule(buildSrc, {});
    runtime.LEX = loadCjsModule(lexSrc, { 'build-data.js': B });
    runtime.ENGINE = loadCjsModule(engSrc, { 'lexicon.js': runtime.LEX, 'build-data.js': B });
    runtime.LOCALE_API = loadCjsModule(adpSrc, {});
    loadCjsModule(koSrc, {}).createKoAdapter(runtime.LEX, runtime.ENGINE, runtime.LOCALE_API);
    loadCjsModule(enSrc, {}).createEnAdapter(runtime.LOCALE_API);
    runtime.LOCALE = runtime.LOCALE_API.getLocale('ko-KR');
    if (uiStringsSrc) runtime.UI_I18N = loadCjsModule(uiStringsSrc, {});
    runtime.LATE_CHECKS = lateChecksObj || {};
    dayResponses.forEach((dObj, i) => {
      runtime.DAYS_DATA_KO[i + 1] = dObj;
      runtime.DAYS_DATA[i + 1] = dObj;
    });
    enPilotList.forEach((dObj, idx) => { if (dObj) runtime.DAYS_DATA_EN[EN_PILOT_DAYS[idx]] = dObj; });
    syncLocaleStageData(runtime.state.settings.locale || 'ko-KR');
    setAchievementToast(toast);
    if (typeof window !== 'undefined' && window.wordCustomsSteam) {
      registerAchievementBackend(window.wordCustomsSteam);
    }
    if ($('btn-open-timeline-title')) $('btn-open-timeline-title').textContent = t('title.timeline', {}, '분기 타임라인 · 엔딩(22)');
    syncTitleStage3Ui();
    applySettings();

    buildDayJumpButtons();
    setLoading(false);
    statusEl.classList.add('hidden');
    if (loadProgress()) $('btn-continue').style.display = 'inline-block';
    // 13차 P0-1·P0-2: 버튼 라벨(기록 삭제 표시)·손상 세이브 경고까지 갱신한다.
    refreshTitleState();
    maybeBootSliceFromUrl();
  } catch (e) {
    statusEl.classList.add('err');
    if (statusText) statusText.textContent = 'stages 데이터를 불러오지 못했습니다 — 새로고침하거나 로컬 서버로 열어 주세요.';
  }
}

// 타이틀 버튼 상태 갱신 — 부팅 시와 타이틀로 돌아올 때마다 호출한다.
// 13차 P0-1: 이어하기가 있으면 "새 근무 시작" 버튼에 기존 기록 삭제 위험 표시를 덧붙인다.
// 13차 P0-2: 세이브가 손상됐으면 경고를 띄우고, 분기 스냅샷이 있으면 복원을 제안한다.
function refreshTitleState() {
  const saved = loadProgress();
  $('btn-continue').style.display = saved ? 'inline-block' : 'none';
  $('btn-start-new').textContent = saved
    ? ('새 근무 시작 (D' + saved.day + ' 기록 삭제)')
    : '새 근무 시작 (D1)';
  // 14차 P2-6: 이어하기 아래에 진행 상황 한 줄을 표시한다.
  renderTitleProgress();
  const warn = $('save-corrupt-warn');
  if (!warn) return;
  if (isSaveCorrupted()) {
    const snaps = Object.keys(runtime.branchSnaps || {}).map(Number).sort((a, b) => b - a);
    warn.style.display = 'block';
    warn.innerHTML = '<strong>⚠ 저장 데이터를 읽지 못했습니다.</strong><br>이어하기를 할 수 없습니다. 저장 파일이 손상되었습니다.'
      + (snaps.length
        ? '<br>분기 기록(D' + snaps.join(' · D') + ')이 남아 있어 복원할 수 있습니다. <button id="btn-restore-branch" class="btn-secondary" style="margin-top:6px;">D' + snaps[0] + ' 분기 기록으로 복원</button>'
        : '');
    const rb = $('btn-restore-branch');
    if (rb) {
      rb.addEventListener('click', () => {
        const d = snaps[0];
        const snap = runtime.branchSnaps[String(d)];
        if (!snap) return;
        const p = runtime.state.flags['부모호칭'] || '아빠';
        const prevSettings = Object.assign({}, runtime.state.settings);
        runtime.state = Object.assign(createFreshState(d), JSON.parse(JSON.stringify(snap)));
        runtime.state.settings = prevSettings;
        runtime.state.flags['부모호칭'] = p;
        runtime.state.flags['윤희호칭'] = p === '아빠' ? '엄마' : '아빠';
        applySettings();
        toast('D' + d + ' 분기 기록으로 복원합니다. 손상된 세이브는 새 저장으로 덮어씁니다.');
        startDayMorning(d);
      });
    }
  } else {
    warn.style.display = 'none';
    warn.innerHTML = '';
  }
}

function buildDayJumpButtons() {
  const wrap = $('day-jump-btns');
  wrap.innerHTML = '';
  for (let d = 1; d <= 30; d++) {
    const btn = document.createElement('button');
    btn.dataset.jumpDay = String(d);
    btn.textContent = 'D' + d;
    btn.title = runtime.DAYS_DATA[d] ? runtime.DAYS_DATA[d].title || ('D' + d) : ('D' + d);
    btn.addEventListener('click', async () => {
      // (P2-5) 날짜 점프 확인 — 브라우저 기본 confirm 대신 인게임 모달(설정·장부와 같은 스타일).
      const dayTitle = runtime.DAYS_DATA[d] ? (runtime.DAYS_DATA[d].title || '') : '';
      const ok = await confirmModal({
        title: '챕터 점프 · D' + d,
        body: '<span class="confirm-target">D' + d + (dayTitle ? ' · ' + escapeHtml(dayTitle) : '') + '</span> 날짜로 이동합니다.<br>이전 날짜의 스토리와 화물을 건너뜁니다.'
          + '<span class="confirm-note">이동하면 D' + d + ' 아침 공문부터 시작하며, 되돌릴 수 없습니다.</span>',
        okLabel: 'D' + d + '로 이동',
        cancelLabel: '취소'
      });
      if (!ok) return;
      const parentTitle = runtime.state.flags['부모호칭'] || '아빠';
      const prevSettings = Object.assign({}, runtime.state.settings);
      runtime.state = applyJumpPreset(createFreshState(d), d);
      runtime.state.settings = prevSettings;
      runtime.state.flags['부모호칭'] = parentTitle;
      runtime.state.flags['윤희호칭'] = parentTitle === '아빠' ? '엄마' : '아빠';
      applySettings();
      startDayMorning(d);
    });
    wrap.appendChild(btn);
  }
}

// 15차 P3-2: 게임 종료 — 웹에서는 window.close()가 통하지 않을 수 있다.
// 닫기가 되면 페이지는 사라지고, 안 되면 "탭을 직접 닫아주세요" 안내를 띄운다.
// 나가는 길에 진행 상황을 저장해 둔다(도장마다 저장되지만, 혹시 모를 분실 방지).
function exitGame() {
  try { saveProgress(); } catch {}
  try { window.close(); } catch {}
  setTimeout(() => {
    toast('브라우저 탭을 직접 닫아주세요 — 웹에서는 게임이 창을 닫을 수 없습니다.', 'warn');
  }, 300);
}

function startD3Slice(mode, { resumeIfSaved = false } = {}) {
  const prevSettings = Object.assign({}, runtime.state.settings);
  if (resumeIfSaved) {
    const savedSlice = loadProgress(mode);
    if (savedSlice && savedSlice.day === 3 && savedSlice.inShift) {
      runtime.state = Object.assign(createFreshState(3), savedSlice);
      runtime.state.sliceMode = mode;
      runtime.state.settings = Object.assign(prevSettings, savedSlice.settings || {}, { d3Overhaul: mode === 'd3-overhaul' });
      applySettings();
      resumeMidShift();
      return;
    }
  }
  const st = applyJumpPreset(createFreshState(3), 3);
  st.sliceMode = mode;
  st.settings = Object.assign(prevSettings, { d3Overhaul: mode === 'd3-overhaul' });
  runtime.state = st;
  applySettings();
  startDayMorning(3);
}

function maybeBootSliceFromUrl() {
  if (typeof window === 'undefined' || !window.location) return;
  const params = new URLSearchParams(window.location.search);
  const d3Param = (params.get('d3') || '').toLowerCase();
  const sliceParam = (params.get('slice') || '').toLowerCase();
  const modeParam = (params.get('mode') || '').toLowerCase();
  const fresh = params.get('fresh') === '1';
  if (d3Param === 'classic' || (sliceParam === 'd3' && modeParam === 'classic')) {
    startD3Slice('d3-classic', { resumeIfSaved: !fresh });
  } else if (d3Param === 'overhaul' || sliceParam === 'd3') {
    startD3Slice('d3-overhaul', { resumeIfSaved: !fresh });
  } else if (params.get('day')) {
    const dNum = Math.max(1, Math.min(30, Number(params.get('day')) || 1));
    const prevSettings = Object.assign({}, runtime.state.settings);
    runtime.state = applyJumpPreset(createFreshState(dNum), dNum);
    runtime.state.settings = Object.assign(prevSettings, { d3Overhaul: true });
    applySettings();
    startDayMorning(dNum);
  }
}

let _selectedTitleDiff = 'normal';

function syncTitleStage3Ui() {
  const note = document.querySelector('.parent-pick-note');
  if (note && note.parentNode && !document.getElementById('title-difficulty-row')) {
    const row = document.createElement('div');
    row.id = 'title-difficulty-row';
    row.className = 'parent-pick-row difficulty-pick-row';
    row.innerHTML = '<span>난이도:</span>'
      + ['story', 'normal', 'strict'].map(id => {
          const sp = DIFFICULTY_SPECS[id];
          return '<button type="button" class="diff-pick-btn' + (_selectedTitleDiff === id ? ' picked' : '') + '" data-diff="' + id + '" title="' + escapeHtml(sp.desc) + '">' + escapeHtml(sp.label) + '</button>';
        }).join('');
    note.parentNode.insertBefore(row, note.nextSibling);
    row.querySelectorAll('.diff-pick-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        _selectedTitleDiff = btn.dataset.diff;
        row.querySelectorAll('.diff-pick-btn').forEach(b => b.classList.toggle('picked', b.dataset.diff === _selectedTitleDiff));
      });
    });
  }
  const acts = document.querySelector('.title-actions');
  if (acts && !document.getElementById('btn-open-achievements-title')) {
    const btn = document.createElement('button');
    btn.id = 'btn-open-achievements-title';
    btn.type = 'button';
    btn.className = 'btn-secondary';
    btn.addEventListener('click', openAchievementsModal);
    acts.insertBefore(btn, document.getElementById('btn-open-settings-title') || null);
  }
  const achBtn = document.getElementById('btn-open-achievements-title');
  if (achBtn) achBtn.textContent = '업적 (' + getUnlockedAchievementCount() + '/30)';
}

function bindTitleEvents() {
  $('btn-parent-dad').addEventListener('click', () => {
    runtime.state.flags['부모호칭'] = '아빠';
    runtime.state.flags['윤희호칭'] = '엄마';
    $('btn-parent-dad').classList.add('picked');
    $('btn-parent-mom').classList.remove('picked');
  });
  $('btn-parent-mom').addEventListener('click', () => {
    runtime.state.flags['부모호칭'] = '엄마';
    runtime.state.flags['윤희호칭'] = '아빠';
    $('btn-parent-mom').classList.add('picked');
    $('btn-parent-dad').classList.remove('picked');
  });
  $('btn-start-new').addEventListener('click', async () => {
    const startFresh = () => {
      const p = runtime.state.flags['부모호칭'] || '아빠';
      const prevSettings = Object.assign({}, runtime.state.settings);
      runtime.state = createFreshState(1);
      runtime.state.settings = prevSettings;
      runtime.state.difficulty = _selectedTitleDiff || 'normal';
      if (DIFFICULTY_SPECS[runtime.state.difficulty] && DIFFICULTY_SPECS[runtime.state.difficulty].relaxedDefault) {
        runtime.state.settings.relaxed = true;
      }
      runtime.state.flags['부모호칭'] = p;
      runtime.state.flags['윤희호칭'] = p === '아빠' ? '엄마' : '아빠';
      applySettings();
      playIntro();
    };
    // 13차 P0-1: 기존 세이브가 있으면 확인 모달 없이 덮어쓰지 않는다.
    // (리베이스 통합: UX 패스 공용 confirmModal로 묻는다.)
    const saved = loadProgress();
    if (saved && saved.day) {
      const ok = await confirmModal({
        title: '새 근무 시작',
        body: 'D' + saved.day + ' 진행 중인 근무가 있습니다. 새로 시작하면 사라집니다.',
        okLabel: '새로 시작',
        cancelLabel: '취소',
        danger: true
      });
      if (!ok) return;
      startFresh();
    } else {
      startFresh();
    }
  });
  $('btn-continue').addEventListener('click', () => {
    const saved = loadProgress();
    if (!saved) return;
    runtime.state = Object.assign(createFreshState(saved.day), saved);
    if (!Array.isArray(runtime.state.seoyeonQueue)) {
      runtime.state.seoyeonQueue = runtime.state.seoyeonQueue ? [runtime.state.seoyeonQueue] : [];
    }
    applySettings();
    // 13차 P1-3: 중간 저장본이면 아침이 아니라 근무 중으로 재개한다.
    if (saved.inShift) resumeMidShift();
    else startDayMorning(runtime.state.day);
  });
  $('btn-intro-skip').addEventListener('click', () => {
    stopIntro();
    startDayMorning(1);
  });
  $('btn-intro-next').addEventListener('click', () => { stopIntro(); startDayMorning(1); });
  $('btn-start-shift').addEventListener('click', startWorkShift);
  if ($('btn-d3-slice-overhaul')) $('btn-d3-slice-overhaul').addEventListener('click', () => startD3Slice('d3-overhaul'));
  if ($('btn-d3-slice-classic')) $('btn-d3-slice-classic').addEventListener('click', () => startD3Slice('d3-classic'));
}

function bindWorkEvents() {
  $('btn-tip-ok').addEventListener('click', () => {
    $('tutorial-tip').style.display = 'none';
    runtime.state.tipActive = false;
  });
  $('btn-d1-guide-next').addEventListener('click', advanceD1Guide);
  $('btn-d1-guide-skip').addEventListener('click', finishD1Guide);
  $('btn-bell').addEventListener('click', callNextVisitor);
  $('btn-stamp-pass').addEventListener('click', () => { if (!shouldSuppressStampClick()) stampPass(); });
  $('btn-stamp-deny').addEventListener('click', () => { if (!shouldSuppressStampClick()) openDenyModal(); });
  $('btn-stamp-edit').addEventListener('click', () => { if (!shouldSuppressStampClick()) toggleEditMode(); });
  $('btn-stamp-redact').addEventListener('click', () => { if (!shouldSuppressStampClick()) stampRedact(); });
  $('btn-question').addEventListener('click', questionVisitor);
  $('btn-compare').addEventListener('click', toggleCompareMode);

  $('btn-view-dial').addEventListener('click', () => {
    runtime.state.meterView = 'dial';
    $('btn-view-dial').classList.add('active');
    $('btn-view-radar').classList.remove('active');
    const r = runtime.state.lastMeterRes;
    if (r) renderMeterDial(r.res, r.effLVal, r.baseLVal);
  });
  $('btn-view-radar').addEventListener('click', () => {
    runtime.state.meterView = 'radar';
    $('btn-view-radar').classList.add('active');
    $('btn-view-dial').classList.remove('active');
    const r = runtime.state.lastMeterRes || { res: null, effLVal: 70, baseLVal: 70 };
    renderSemanticRadar(r.res, r.effLVal);
  });
  $('btn-highlight-first').addEventListener('click', () => {
    runtime.state.highlightFirst = !runtime.state.highlightFirst;
    $('btn-highlight-first').classList.toggle('active', runtime.state.highlightFirst);
    renderDeskCargo();
  });
  $('btn-sentence-mode').addEventListener('click', () => {
    runtime.state.sentenceMode = !runtime.state.sentenceMode;
    $('btn-sentence-mode').textContent = runtime.state.sentenceMode ? '문장 ON' : '문장 OFF';
    $('btn-sentence-mode').classList.toggle('active', runtime.state.sentenceMode);
  });
  $('btn-repair-meter').addEventListener('click', () => {
    spendGameMinutes(GAME_CONFIG.REPAIR_TIME_MINS);
    runtime.state.meterBrokenUntil = 0;
    $('meter-broken-bar').style.display = 'none';
    SFX.stamp('edit');
    toast('측정기를 긴급 수리했습니다. (-' + GAME_CONFIG.REPAIR_TIME_MINS + '게임분)');
  });
  $('btn-end-shift-early').addEventListener('click', requestEarlyRetire);
  $('btn-measure-fast').addEventListener('click', () => runMeasurement('fast'));
  $('btn-measure-fine').addEventListener('click', () => runMeasurement('fine'));
  $('meter-direct-input').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) runMeasurement('fast');
  });
  if ($('meter-target-select')) {
    $('meter-target-select').addEventListener('change', e => {
      runtime.state.meterTarget = e.target.value;
      populateMeterTargets();
    });
  }

  $('btn-mobile-rb').addEventListener('click', () => $('rulebook-col').classList.toggle('mobile-open'));
  $('btn-rb-close').addEventListener('click', () => $('rulebook-col').classList.remove('mobile-open'));
  $('btn-mobile-meter').addEventListener('click', () => $('meter-row').classList.toggle('mobile-open'));
  if ($('btn-rb-binder-toggle')) $('btn-rb-binder-toggle').addEventListener('click', () => toggleRulebookDetail());
  document.querySelectorAll('.rb-tab').forEach(b => {
    b.addEventListener('click', () => { runtime.state.rbDetailOpen = true; runtime.state.rbTab = b.dataset.tab; renderRulebook(); });
  });
}

function bindModalAndSettingsEvents() {
  $('btn-close-deny').addEventListener('click', () => $('modal-deny').classList.remove('active'));
  $('btn-close-revision').addEventListener('click', () => {
    $('modal-revision').classList.remove('active');
    runtime.state.revisionOpen = false;
  });
  $('btn-settle-confirm').addEventListener('click', confirmSettlement);
  if ($('btn-settle-retry')) $('btn-settle-retry').addEventListener('click', retryCurrentDay);
  $('btn-next-day').addEventListener('click', proceedFromEvening);
  $('btn-restore-close').addEventListener('click', () => {
    if (runtime.state._restoreQueue && runtime.state._restoreQueue.length > 0) {
      playRestorationCinematic(runtime.state._restoreQueue.shift());
    } else {
      $('modal-restore').classList.remove('active');
    }
  });

  $('btn-open-timeline-title').addEventListener('click', openTimelineModal);
  $('btn-close-timeline').addEventListener('click', () => $('modal-timeline').classList.remove('active'));
  $('btn-hud-sticky').addEventListener('click', () => {
    runtime.state.stickyOpen = !runtime.state.stickyOpen;
    $('sticky-note-panel').classList.toggle('open', runtime.state.stickyOpen);
    updateWorkHUD();
  });
  $('btn-sticky-hide').addEventListener('click', () => {
    runtime.state.stickyOpen = false;
    $('sticky-note-panel').classList.remove('open');
    updateWorkHUD();
  });
  try { $('sticky-note-area').value = localStorage.getItem(STORAGE_KEYS.STICKY) || ''; } catch {}
  $('sticky-note-area').addEventListener('input', e => {
    try { localStorage.setItem(STORAGE_KEYS.STICKY, e.target.value); } catch {}
  });

  ['btn-open-dict-title', 'btn-hud-dict', 'btn-evening-dict', 'btn-ending-dict'].forEach(id => {
    $(id).addEventListener('click', openDictModal);
  });
  $('btn-close-dict').addEventListener('click', () => $('modal-dict').classList.remove('active'));

  ['btn-open-settings-title', 'btn-hud-settings', 'btn-hud-pause'].forEach(id => {
    $(id).addEventListener('click', openSettingsModal);
  });
  $('btn-close-settings').addEventListener('click', closeSettingsModal);
  $('btn-settings-ok').addEventListener('click', closeSettingsModal);
  if ($('btn-hud-guide')) $('btn-hud-guide').addEventListener('click', openGuideIndexModal);
  if ($('btn-reset-guides')) $('btn-reset-guides').addEventListener('click', resetAllGuides);
  if ($('btn-hud-sticky')) $('btn-hud-sticky').addEventListener('click', () => triggerFirstTimeGuide('ux_sticky', { targetSelector: '#sticky-note-panel' }));
  if ($('btn-retry-day')) $('btn-retry-day').addEventListener('click', retryCurrentDay);
  $('btn-back-title').addEventListener('click', () => { disarmUvTool(); runtime.state.sliceMode = null; returnToTitle(); });
  $('btn-ending-title').addEventListener('click', () => { disarmUvTool(); runtime.state.sliceMode = null; returnToTitle(); });
  // 15차 P3-2: 게임 종료 — 타이틀과 설정에서 모두 닫을 수 있다.
  if ($('btn-exit-title')) $('btn-exit-title').addEventListener('click', exitGame);
  if ($('btn-exit-settings')) $('btn-exit-settings').addEventListener('click', exitGame);
  // 14차 P2-7: 엔딩 카드 클립보드 복사.
  $('btn-ending-copy').addEventListener('click', copyEndingCard);

  $('btn-hud-mute').addEventListener('click', () => {
    runtime.state.settings.muted = !runtime.state.settings.muted;
    applySettings();
    saveProgress();
  });
  $('opt-relaxed').addEventListener('change', e => { runtime.state.settings.relaxed = e.target.checked; applySettings(); });
  $('opt-linguist').addEventListener('change', e => { runtime.state.settings.linguist = e.target.checked; applySettings(); updateWorkHUD(); });
  if ($('opt-quick-flow')) $('opt-quick-flow').addEventListener('change', e => { runtime.state.settings.quickFlow = e.target.checked; applySettings(); });
  if ($('opt-d3-overhaul')) $('opt-d3-overhaul').addEventListener('change', e => {
    runtime.state.settings.d3Overhaul = e.target.checked;
    applySettings();
    syncOverhaulWorkChrome();
    if (runtime.state.currentCargo && runtime.state.envelopeOpened) renderDeskCargo();
  });
  if ($('opt-manual-deliver')) $('opt-manual-deliver').addEventListener('change', e => {
    runtime.state.settings.manualDeliver = e.target.checked;
    applySettings();
    saveProgress();
  });
  // GDD §4.3: 위험 도구 단계식 조작 접근성 옵션 (index.html 500줄 미만 유지 위해 동적 주입)
  if ($('opt-manual-deliver') && !document.getElementById('opt-stepped-hazard')) {
    const wrap = $('opt-manual-deliver').closest('label');
    if (wrap && wrap.parentNode) {
      const lbl = document.createElement('label');
      lbl.className = wrap.className || '';
      lbl.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:0.86rem;margin-top:6px;cursor:pointer;';
      lbl.innerHTML = '<input type="checkbox" id="opt-stepped-hazard"><span>위험 도구 단계식 조작 (촛불 경고 시 자동 정지)</span>';
      wrap.parentNode.insertBefore(lbl, wrap.nextSibling);
      lbl.querySelector('#opt-stepped-hazard').addEventListener('change', e => {
        runtime.state.settings.steppedHazard = e.target.checked;
        applySettings();
        saveProgress();
      });
    }
  }
  // GDD §6.6/§6.7: 난이도 선택(캠페인 중 하향만 허용) 및 업적 모달 버튼 동적 주입
  if ($('opt-manual-deliver') && !document.getElementById('opt-difficulty-select')) {
    const wrap = $('opt-manual-deliver').closest('label');
    if (wrap && wrap.parentNode) {
      const dLbl = document.createElement('label');
      dLbl.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-size:0.86rem;margin-top:6px;';
      dLbl.innerHTML = '<span>난이도 (캠페인 중 하향만 가능)</span>'
        + '<select id="opt-difficulty-select" style="background:#1C232B;color:#EEF1EC;border:1px solid #475569;padding:3px 8px;border-radius:3px;">'
        + '<option value="story">이야기 (UV 4회·강조)</option>'
        + '<option value="normal">보통 (기본값)</option>'
        + '<option value="strict">엄격 (보급권 없음)</option>'
        + '</select>';
      wrap.parentNode.insertBefore(dLbl, wrap.nextSibling);
      dLbl.querySelector('#opt-difficulty-select').addEventListener('change', e => {
        const cur = getDifficulty(runtime.state);
        const next = e.target.value;
        const inCampaign = !!(runtime.state.day > 1 || runtime.state.dayProcessed > 0 || runtime.state.queueIndex > 0);
        if (inCampaign && !canChangeDifficultyInCampaign(cur, next)) {
          toast('캠페인 중에는 난이도를 낮추는 것만 허용됩니다.', 'warn');
          e.target.value = cur;
          return;
        }
        runtime.state.difficulty = next;
        if (DIFFICULTY_SPECS[next] && DIFFICULTY_SPECS[next].relaxedDefault) runtime.state.settings.relaxed = true;
        applySettings();
        saveProgress();
        toast('난이도를 「' + DIFFICULTY_SPECS[next].label + '」로 변경했습니다.');
      });
    }
  }
  const retryBtn = $('btn-retry-day');
  if (retryBtn && retryBtn.parentNode && !document.getElementById('btn-open-achievements-settings')) {
    const ab = document.createElement('button');
    ab.id = 'btn-open-achievements-settings';
    ab.type = 'button';
    ab.className = 'btn-secondary';
    ab.textContent = '업적 보기';
    ab.addEventListener('click', openAchievementsModal);
    retryBtn.parentNode.insertBefore(ab, retryBtn);
  }
  $('opt-plain-hand').addEventListener('change', e => { runtime.state.settings.plainHand = e.target.checked; applySettings(); });
  $('opt-colorblind').addEventListener('change', e => { runtime.state.settings.colorblind = e.target.checked; applySettings(); });
  if ($('opt-reduce-shake')) {
    $('opt-reduce-shake').addEventListener('change', e => {
      runtime.state.settings.reduceShake = e.target.checked;
      applySettings();
      saveProgress();
    });
  }
  if ($('opt-sfx-vol')) {
    $('opt-sfx-vol').addEventListener('input', e => {
      runtime.state.settings.sfxVolume = Math.max(0, Math.min(1, Number(e.target.value) / 100));
      applySettings();
    });
    $('opt-sfx-vol').addEventListener('change', () => saveProgress());
  }
  if ($('opt-amb-vol')) {
    $('opt-amb-vol').addEventListener('input', e => {
      runtime.state.settings.ambienceVolume = Math.max(0, Math.min(1, Number(e.target.value) / 100));
      applySettings();
    });
    $('opt-amb-vol').addEventListener('change', () => saveProgress());
  }
  document.querySelectorAll('.opt-font-btn').forEach(b => {
    b.addEventListener('click', () => { runtime.state.settings.fontSize = b.dataset.fsize; applySettings(); });
  });
  if ($('opt-locale')) {
    $('opt-locale').addEventListener('change', e => {
      runtime.state.settings.locale = e.target.value === 'en-US' ? 'en-US' : 'ko-KR';
      syncLocaleStageData(runtime.state.settings.locale);
      applySettings();
      saveProgress();
      toast(t('toast.localeChanged'));
    });
  }
}

function bindKeyboardShortcuts() {
  window.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    const modalOpen = ['modal-deny', 'modal-dict', 'modal-revision', 'modal-settings', 'modal-timeline', 'modal-dilemma', 'modal-cutscene', 'modal-confirm']
      .some(id => $(id) && $(id).classList.contains('active'));

    if ((e.key === 'r' || e.key === 'R') && !modalOpen && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target && e.target.tagName) || '') && $('screen-work') && $('screen-work').classList.contains('active')) {
      toggleRulebookDetail(); return;
    }
    if (e.key === 'Escape') {
      if (closeTopmostOverlay()) { e.preventDefault(); return; }
      const s = runtime.state;
      if (s.activeEditWord) { s.activeEditWord = null; renderDeskCargo(); }
      else if (getActiveTool() || isUvArmed()) { disarmActiveTool(); if (isD3OverhaulActive(s) && s.envelopeOpened) renderDeskCargo(); }
      else if (['modal-notebook', 'modal-stencil', 'modal-handwriting', 'modal-slang', 'modal-ruler', 'modal-backlight', 'modal-luminol', 'modal-mirror', 'modal-iodine', 'modal-achievements', 'modal-extra-ending'].some(mid => {
        const el = document.getElementById(mid);
        if (el && el.classList.contains('active')) { el.remove(); return true; }
        return false;
      })) { /* 조사 모달 닫음 */ }
      else if ($('modal-confirm') && $('modal-confirm').classList.contains('active')) $('modal-confirm').classList.remove('active');
      else if ($('sticky-note-panel') && $('sticky-note-panel').classList.contains('open')) { s.stickyOpen = false; $('sticky-note-panel').classList.remove('open'); }
      else if ($('modal-timeline') && $('modal-timeline').classList.contains('active')) $('modal-timeline').classList.remove('active');
      else if ($('modal-deny').classList.contains('active')) $('modal-deny').classList.remove('active');
      else if ($('modal-dict').classList.contains('active')) $('modal-dict').classList.remove('active');
      else if ($('modal-revision').classList.contains('active')) { $('modal-revision').classList.remove('active'); s.revisionOpen = false; }
      else if ($('modal-settings').classList.contains('active')) closeSettingsModal();
      else if ($('modal-cutscene') && $('modal-cutscene').classList.contains('active')) { /* 컷씬이 Esc를 직접 처리한다 */ }
      else if ($('screen-work').classList.contains('active') && s.redactMode) cancelRedactMode();
      else if ($('screen-work').classList.contains('active')) openSettingsModal();
      return;
    }

    if (!$('screen-work').classList.contains('active') || modalOpen) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const s = runtime.state;
    if (e.key === 'n' || e.key === 'N' || e.key === 'Enter') {
      if (e.key === 'Enter') e.preventDefault();
      if (s.stamped) {
        finishCurrentCargo();
        if (!s.currentCargo && (isLinguistActive() || s.clockMins < getShiftMaxMins(s.day))) callNextVisitor();
      } else if (!s.currentCargo) {
        callNextVisitor();
      } else if (e.key === 'Enter' && !s.envelopeOpened) {
        openEnvelope();
      }
    } else if (e.key === '1') stampPass();
    else if (e.key === '2') openDenyModal();
    else if (e.key === '3') toggleEditMode();
    else if (e.key === '4') stampRedact();
    else if (e.key === ' ') {
      e.preventDefault();
      if (isD3OverhaulActive(s) && s.stamped) deliverCurrentCargoNow();
      else toggleCompareMode();
    } else if (e.key === 'ArrowLeft' || e.key === '[') {
      if (turnCargoPage(-1)) e.preventDefault();
    } else if (e.key === 'ArrowRight' || e.key === ']') {
      if (turnCargoPage(1)) e.preventDefault();
    } else if (e.key === 'm' || e.key === 'M') {
      if (isD3OverhaulActive(s) && $('screen-work')) {
        $('screen-work').classList.add('meter-drawer-open');
        const mt = document.getElementById('overhaul-meter-toggle');
        if (mt) mt.classList.add('active');
        const sm = document.getElementById('btn-meter-drawer');
        if (sm) sm.classList.add('active');
        const mr = $('meter-row');
        if (mr) {
          mr.classList.remove('meter-pulse');
          void mr.offsetWidth;
          mr.classList.add('meter-pulse');
          setTimeout(() => mr.classList.remove('meter-pulse'), 650);
        }
      }
      runMeasurement(e.shiftKey ? 'fine' : 'fast');
    }
    else if (e.key === 'F1') { e.preventDefault(); $('rulebook-col').classList.toggle('mobile-open'); }
    else if (e.key === 'F2') { e.preventDefault(); openDictModal(); }
  });
}

window.addEventListener('load', () => {
  applySettings();
  bindTitleEvents();
  bindWorkEvents();
  bindModalAndSettingsEvents();
  initModalFocusAndEsc();
  bindKeyboardShortcuts();
  bootStages();
});
