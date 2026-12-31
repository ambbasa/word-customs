'use strict';

import {
  GAME_CONFIG,
  D3_OVERHAUL_CONFIG,
  PRESSURE_DAYS,
  INSPECTOR_DAYS_SET,
  PATROL_DAYS_SET,
  PATROL_AUDIT_BONUS,
  BREAKDOWN_DAYS,
  SURGE_DAYS,
  RULES_META,
  VIOLATION_RULE_IDS,
  DENY_REASON_HINTS,
  getMeterSpec
} from './config.js';
import { SFX } from './sfx.js';
import { runtime, resetInteractionModes, saveProgress } from './state.js';
import {
  escapeHtml,
  getShiftMaxMins,
  getShiftMsPerMin,
  formatClock,
  parseRevisionMins,
  currentPhase,
  cargoPhase,
  isD30FinalCargo,
  isD3OverhaulActive,
  getIntakeTimeMins,
  isMeasureRequired,
  resolveDenyMood,
  estimateReactionHoldMs,
  deterministicPick,
  deterministicRoll,
  evalWhen,
  renderTemplate,
  buildEditedTokenSurface,
  buildTransformedBody,
  evaluateCargoDisplay,
  findViolationMeta,
  normalizeUserKorean,
  isValidOpenKoreanWord,
  computeO,
  getDriftPenalty,
  getMeasuredValue,
  isBoundaryStraddle,
  findBestTargetForWord,
  getPreservationPreview,
  redactSafeSummary,
  applySuspicion,
  resolveCargoVariants,
  resolveEndingDecision,
  isLinguistActive,
  isMeterUnlocked,
  rankOf,
  storyNoteLine,
  d12RecallLine,
  seoyeonD3ReplyText,
  HAJUN_DILEMMA_BODY,
  isHajunDilemmaCargo,
  FIRST_RULE_FEEDBACK,
  firstRuleFeedbackLine,
  shouldRepeatR04Feedback,
  findNearMiss,
  getMeterChipTerms
} from './logic.js';
import {
  $,
  showScreen,
  toast,
  renderPortraitSVG,
  setVisitorPortrait,
  syncOverhaulWorkChrome,
  showQueueComplaint,
  bouncePaper,
  updateClockUI,
  updateWorkHUD,
  updateToolButtons,
  populateMeterTargets,
  renderMeterDial,
  renderRulebook,
  confirmModal,
  triggerFirstTimeGuide,
  syncStageHomographies
} from './ui-hud.js';
import { addWarning, openSettlement, showEnding } from './day-cycle.js';
import { playCutscene, getD30Cutscene } from './cutscene.js';
import {
  initDayTools,
  hasRevealedHiddenEvidence,
  getRevealedReportableLayer,
  applyHiddenLayerOutcome,
  renderInspectionTray,
  renderHiddenLayerCueHtml,
  renderAttachedInsertsHtml,
  bindAttachedInserts,
  renderLateCheckCardHtml,
  bindLateCheckCard,
  abortRestrictedActiveTools,
  disarmActiveTool,
  disarmUvTool
} from './inspection.js';
import { evaluateAchievements, setAchievementToast } from './achievements.js';
import {
  initStampInteractions,
  computeDefaultStampPos
} from './desk-interaction.js';

export function clearFlowTimers() {
  (runtime.timers.flow || []).forEach(id => clearTimeout(id));
  runtime.timers.flow = [];
  runtime.state.flowTransitioning = false;
}

function scheduleFlow(fn, ms) {
  runtime.state.flowTransitioning = true;
  const id = setTimeout(() => {
    runtime.timers.flow = (runtime.timers.flow || []).filter(t => t !== id);
    if ((runtime.timers.flow || []).length === 0) runtime.state.flowTransitioning = false;
    fn();
  }, ms);
  if (!Array.isArray(runtime.timers.flow)) runtime.timers.flow = [];
  runtime.timers.flow.push(id);
  return id;
}

function recordProceduralAction() {
  const s = runtime.state;
  if (!s._actionMetrics) s._actionMetrics = { procedural: 0, judgment: 0 };
  s._actionMetrics.procedural++;
}

function recordJudgmentAction() {
  const s = runtime.state;
  if (!s._actionMetrics) s._actionMetrics = { procedural: 0, judgment: 0 };
  s._actionMetrics.judgment++;
}

function consumeStampPos(cargo) {
  const s = runtime.state;
  const pos = s._pendingStampPos || (isD3OverhaulActive(s) ? computeDefaultStampPos(cargo) : null);
  s._pendingStampPos = null;
  return pos;
}

function applyIntakeTimeIfOverhaul() {
  const s = runtime.state;
  if (!isD3OverhaulActive(s)) return;
  if (isLinguistActive()) return;
  const intake = getIntakeTimeMins(s.day, s.queueIndex, s);
  if (intake <= 0) return;
  const maxM = getShiftMaxMins(s.day);
  s.clockMins = Math.min(maxM + GAME_CONFIG.OVERTIME_MINS, s.clockMins + intake);
  updateClockUI();
}

function handleBurnedCargo(cargo) {
  const s = runtime.state;
  if (!cargo || s.stamped) return;
  s.dayProcessed++;
  s.dayBurnedCount = (s.dayBurnedCount || 0) + 1;
  s.dayComplaints.push(cargo.visitor + ': 촛불 과열로 화물 소실');
  s.rating = Math.max(0, s.rating - 3);
  applyHiddenLayerOutcome(cargo, 'destroyed', s);
  s.dayReviewLog.push({ visitor: cargo.visitor, action: '소실(촛불)', expected: '전달 불가', ok: false });
  s.stamped = { type: 'deny', summary: '🔥 종이가 타서 소실되었습니다. (전달 불가 · 민원 +1 · 평정 -3)' };
  recordCargoFlags(cargo, 'DENY');
  updateWorkHUD();
  updateToolButtons();
  renderDeskCargo();
  scheduleQuickFlowAdvance(cargo);
}

function handleTornHiddenLayer(cargo, msg, opts = {}) {
  const s = runtime.state;
  if (!cargo) return;
  s.dayTornCount = (s.dayTornCount || 0) + 1;
  if (!opts.preserveFront) {
    s.dayComplaints.push(cargo.visitor + ': ' + (msg || '조사 중 서류 훼손'));
  }
  updateWorkHUD();
}

function getD35Index(dayObj) {
  return ((dayObj && dayObj.cargos) || []).findIndex(c => c.id === 'D3-5');
}

function getD293Index(dayObj) {
  return ((dayObj && dayObj.cargos) || []).findIndex(c => c.id === 'D29-3');
}

function isClockPaused() {
  const s = runtime.state;
  if (!s.clockRunning || isLinguistActive()) return true;
  if (isD30FinalCargo(s.currentCargo)) return true;
  if (s.paused || s.measuring || s.tipActive || s.dilemmaOpen || s.revisionOpen || s.flowTransitioning) return true;
  return ['modal-settings', 'modal-deny', 'modal-dict', 'modal-revision', 'modal-confirm']
    .some(id => $(id) && $(id).classList.contains('active'));
}

// 13차 P1-3: 중간 저장본(inShift)으로 이어하기 — 아침이 아니라 근무 중으로 재개한다.
// startWorkShift()는 큐·시계·미터를 현재 상태 그대로 다시 그리고, 책상에는 남은 대기 수를 보여준다.
export function resumeMidShift() {
  const s = runtime.state;
  startWorkShift({ skipAutoCall: true });
  s.clockRunning = s.day >= 2 || s.queueIndex >= 2;
  if (s.meterBrokenUntil > s.clockMins) $('meter-broken-bar').style.display = 'flex';
  const d = runtime.DAYS_DATA[s.day];
  if (isD3OverhaulActive(s) && s.activeCargoId && s.queueIndex < d.cargos.length && d.cargos[s.queueIndex].id === s.activeCargoId) {
    callNextVisitor({ manual: true, forceOpen: !!s.activeCargoOpened });
    return;
  }
  if (s.queueIndex >= d.cargos.length) {
    $('desk-surface').innerHTML = '<div class="desk-empty">오늘 대기열(' + d.cargos.length + '건)을 모두 처리했습니다.<br>[퇴근 정산 →] 버튼을 누르세요.</div>';
  } else {
    $('desk-surface').innerHTML = '<div class="desk-empty">근무 재개 — 남은 대기 ' + (d.cargos.length - s.queueIndex) + '명. 호출 벨을 눌러 계속하세요.</div>';
  }
  updateWorkHUD();
  updateToolButtons();
}

export function startWorkShift(opts = {}) {
  const s = runtime.state;
  clearFlowTimers();
  disarmUvTool();
  showScreen('screen-work');
  syncOverhaulWorkChrome();
  SFX.paper();
  // 14차 P2-8: 근무 중 사무실 앰비언스 루프 (음소거면 시작하지 않는다).
  SFX.officeAmbience();
  const d = runtime.DAYS_DATA[s.day];
  if (isD3OverhaulActive(s)) {
    setAchievementToast(toast);
    initDayTools(s.day, d, s);
    SFX.preloadStage3();
    SFX.rainAmbience();
    if (INSPECTOR_DAYS_SET.has(s.day)) { SFX.inspectorSteps(); triggerFirstTimeGuide('ev_inspector', { targetSelector: '#hud-insp-pill' }); }
    if (SURGE_DAYS.has(s.day)) triggerFirstTimeGuide('ev_surge', { targetSelector: '#hud-surge-pill' });
    if (s.day === 5) triggerFirstTimeGuide('ux_redact', { targetSelector: '#btn-stamp-redact' });
    SFX.setAmbienceDucked(false);
    initStampInteractions({
      onPass: () => stampPass(),
      onDeny: () => openDenyModal(),
      onEdit: () => toggleEditMode(),
      onRedact: () => stampRedact()
    });
    renderInspectionTray(document.getElementById('overhaul-tray'), null, {
      onJudgmentAction: recordJudgmentAction,
      spendGameMinutes,
      onBurn: handleBurnedCargo,
      onTear: handleTornHiddenLayer
    });
  }

  $('visitor-portrait').innerHTML = renderPortraitSVG('director', 'normal');
  $('visitor-name').textContent = '국장 문태오';
  $('visitor-speech').textContent = (d.tutorialNote || '오늘 근무를 시작하게.')
    + (s.day <= 2 ? ' (참고: 책 제목·인용문·무해한 문장이라도 통제 어휘가 들어가면 위반이며, 의심 단어가 여럿이면 모두 확인해야 한다.)' : '');
  $('booth-status').textContent = '대기';
  $('tutorial-tip-text').textContent = '';
  $('tutorial-tip').style.display = 'none';
  s.tipActive = false;
  $('desk-surface').innerHTML = '<div class="desk-empty">제7창구 심사 책상 (' + escapeHtml(d.dateLabel) + ')<br>호출 벨을 눌러 첫 화물을 받으세요.</div>';

  updateMeterVisibility();
  updateStampButtonsVisibility();
  if ($('btn-hud-sticky')) $('btn-hud-sticky').style.display = s.day >= GAME_CONFIG.TUTORIAL_UNLOCK_DAY ? 'inline-block' : 'none';
  if ($('btn-view-radar')) $('btn-view-radar').style.display = s.day >= 3 ? 'inline-block' : 'none';
  if (s.day <= 2) {
    $('tutorial-tip-text').textContent = s.day === 1
      ? '규칙 안내: 책 제목·인용문·무해한 문장 속 단어라도 통제 어휘가 들어가면 위반입니다.'
      : '규칙 안내: 한 화물에 의심 단어가 여럿이면 모두 측정해 확인해야 합니다.';
    $('tutorial-tip').style.display = 'flex';
  }
  $('btn-compare').style.display = s.day >= 4 ? 'inline-block' : 'none';
  $('btn-highlight-first').style.display = s.day >= 22 ? 'inline-block' : 'none';
  $('btn-sentence-mode').style.display = s.meterLv >= 2 ? 'inline-block' : 'none';
  $('btn-sentence-mode').textContent = s.sentenceMode ? '문장 ON' : '문장 OFF';

  const spec = getMeterSpec(s.meterLv);
  $('btn-measure-fast').textContent = '빠른 ' + spec.fastCost + '분';
  $('btn-measure-fine').textContent = '정밀 ' + spec.fineCost + '분';
  $('meter-broken-bar').style.display = 'none';
  $('btn-end-shift-early').style.display = 'none';
  $('hud-rev-pill').style.display = 'none';
  $('hud-insp-pill').style.display = INSPECTOR_DAYS_SET.has(s.day) ? 'inline-flex' : 'none';
  $('hud-surge-pill').style.display = SURGE_DAYS.has(s.day) ? 'inline-flex' : 'none';
  $('hud-quota-pill').style.display = isLinguistActive() ? 'inline-flex' : 'none';
  if ($('billboard-ad') && isD3OverhaulActive(s)) {
    $('billboard-ad').textContent = '바람';
  }

  const activeTermsCount = runtime.LEX.activeTerms(s.day, currentPhase()).length;
  if (activeTermsCount >= 2) s.meterTarget = 'AUTO';
  populateMeterTargets();
  renderMeterDial(null, 70, 70);
  renderRulebook();
  renderDeskKeepsakes();
  updateWorkHUD();
  updateToolButtons();

  s.clockRunning = s.day >= 2;
  startClockLoop();
  if (isD3OverhaulActive(s) && !s.settings.manualDeliver && !opts.skipAutoCall && !s.currentCargo && s.queueIndex < d.cargos.length) {
    scheduleFlow(() => {
      if (!runtime.state.currentCargo && $('screen-work').classList.contains('active')) {
        callNextVisitor({ auto: true });
      }
    }, D3_OVERHAUL_CONFIG.ARRIVE_MS);
  }
}

// (G) D1 튜토리얼 날 단계별 가이드 — 화물마다 가르치는 것이 하나씩이다.
// 1번 화물: 칩 고르기 + 측정 / 2번 화물: 경계선 비교 / 3번 화물: 도장 선택(압수 vs 수정).
// 블로킹하지 않고 [다음]/[건너뛰기]로 건너뛸 수 있다. s.tutorialStep은 현재 화물 안에서의 소단계.
const D1_TUTORIAL_LESSONS = {
  1: {
    steps: [
      '① 「사랑하는」을 클릭하세요. 탐침에 올라갑니다. (「자유롭다」도 의심 단어입니다)',
      '② AUTO 칩으로 재보세요. 「사랑하는」은 19쯤(통과), 「자유롭다」는 100(위반)이 나옵니다.',
      '③ 「사랑」 칩으로 바꿔 다시 재보세요. 같은 낱말도 칩이 바뀌면 값이 달라집니다 — 「사랑하는」은 100(위반)이 됩니다. (빨간 안내: 통제 어휘 그 자체라는 뜻)',
      '④ 「자유롭다」가 위반이면 사유 R01로 압수 도장을 찍으세요. 통과 1번 · 압수 2번 키로도 찍을 수 있습니다.'
    ],
    highlights: [['cargo-paper'], ['meter-row'], ['meter-row'], ['btn-stamp-pass', 'btn-stamp-deny']]
  },
  2: {
    steps: [
      '① 「비상」처럼 경계선 근처 낱말은 빠른 측정만으로 갈리지 않습니다. 먼저 빠른 측정으로 구간을 보세요.',
      '② 구간이 경계선에 걸리면 정밀 측정으로 좁혀 비교하세요. 구간 전체가 경계선 아래면 안전, 위면 위반입니다.',
      '③ 판단이 서면 도장을 찍으세요. 통과 1번 · 압수 2번 키로도 찍을 수 있습니다.'
    ],
    highlights: [['cargo-paper'], ['meter-row'], ['btn-stamp-pass', 'btn-stamp-deny']]
  },
  3: {
    steps: [
      '① 이 화물에는 위반 낱말 「자유」가 있습니다. 압수(2번)할 수도, 수정 도장(3번)으로 고쳐 통과시킬 수도 있습니다.',
      '② 수정하려면 수정 도장을 누르고 본문에서 「자유」를 클릭하세요. 교체 후보는 \'미리 측정\'으로 먼저 확인하세요. (예: 「여유」·「자율」)',
      '③ 틀린 수정은 즉시 경고+자동압수입니다. 금지선 아래에서 원래 뜻을 잘 살린 대체어를 고르세요.'
    ],
    highlights: [['cargo-paper'], ['btn-stamp-edit'], ['btn-stamp-edit']]
  }
};

function currentD1Lesson() {
  const s = runtime.state;
  const c = s.currentCargo;
  return (s.day === 1 && c && c.tutorialStep) ? D1_TUTORIAL_LESSONS[c.tutorialStep] : null;
}

function updateD1GuideHighlight() {
  document.querySelectorAll('.guide-highlight').forEach(el => el.classList.remove('guide-highlight'));
  const s = runtime.state;
  const lesson = currentD1Lesson();
  if (!lesson || !s.tutorialStep || s.tutorialStep < 1 || s.tutorialStep > lesson.steps.length) return;
  (lesson.highlights[s.tutorialStep - 1] || []).forEach(id => {
    const el = $(id);
    if (el) el.classList.add('guide-highlight');
    if (id === 'meter-row' && isD3OverhaulActive(s) && $('screen-work')) {
      $('screen-work').classList.add('meter-drawer-open');
      const mt = document.getElementById('overhaul-meter-toggle');
      if (mt) mt.classList.add('active');
    }
  });
}

export function showD1Guide() {
  const s = runtime.state;
  const box = $('d1-guide');
  const txt = $('d1-guide-text');
  if (!box || !txt) return;
  const lesson = currentD1Lesson();
  if (!lesson || !s.tutorialStep || s.tutorialStep < 1 || s.tutorialStep > lesson.steps.length) { box.style.display = 'none'; return; }
  txt.textContent = lesson.steps[s.tutorialStep - 1] + ' (' + s.tutorialStep + '/' + lesson.steps.length + ')';
  $('btn-d1-guide-next').textContent = (s.tutorialStep >= lesson.steps.length && s.currentCargo && s.currentCargo.tutorialStep === 3) ? '완료' : '다음';
  box.style.display = 'flex';
  updateD1GuideHighlight();
}

export function advanceD1Guide() {
  const s = runtime.state;
  const lesson = currentD1Lesson();
  if (!lesson || !s.tutorialStep) return;
  if (s.tutorialStep >= lesson.steps.length) {
    // 마지막 화물의 마지막 단계에서만 튜토리얼 완료 처리 — 앞 화물은 수업이 끝나도 다음 화물에서 다시 열린다.
    if (s.currentCargo && s.currentCargo.tutorialStep === 3) finishD1Guide();
    else hideD1GuideForCargo();
    return;
  }
  s.tutorialStep++;
  showD1Guide();
}

// 행동 기반 자동 진행 — probe(낱말 클릭) / measure(측정) / edit-on(수정 모드) / edit-done(수정 입력)
export function advanceD1GuideOn(action, detail) {
  const s = runtime.state;
  if (s.tutorialDone) return;
  const lesson = currentD1Lesson();
  if (!lesson || !s.tutorialStep) return;
  const ln = s.currentCargo.tutorialStep;
  if (action === 'probe') {
    if ((ln === 1 || ln === 2) && s.tutorialStep === 1) { s.tutorialStep = 2; showD1Guide(); }
  } else if (action === 'measure') {
    // 1번 화물: 2단계에서 첫 측정(AUTO) → 3단계(사랑 칩으로 재측정), 사랑 칩 측정에서 4단계(도장)로.
    if (ln === 1 && s.tutorialStep === 2) { s.tutorialStep = 3; showD1Guide(); }
    else if (ln === 1 && s.tutorialStep === 3 && s.meterTarget === '사랑') { s.tutorialStep = 4; showD1Guide(); }
    else if (ln === 2 && detail === 'fine' && s.tutorialStep === 2) { s.tutorialStep = 3; showD1Guide(); }
  } else if (action === 'edit-on') {
    if (ln === 3 && s.tutorialStep === 1) { s.tutorialStep = 2; showD1Guide(); }
  } else if (action === 'edit-done') {
    if (ln === 3 && s.tutorialStep === 2) { s.tutorialStep = 3; showD1Guide(); }
  }
}

export function finishD1Guide() {
  const s = runtime.state;
  s.tutorialStep = 0;
  s.tutorialDone = true;
  document.querySelectorAll('.guide-highlight').forEach(el => el.classList.remove('guide-highlight'));
  const box = $('d1-guide');
  if (box) box.style.display = 'none';
}

// 화물 하나가 끝나면 가이드 박스를 접는다 (다음 화물에서 해당 수업이 다시 열린다).
export function hideD1GuideForCargo() {
  document.querySelectorAll('.guide-highlight').forEach(el => el.classList.remove('guide-highlight'));
  const box = $('d1-guide');
  if (box) box.style.display = 'none';
}

// D1 튜토리얼 날 단계별 피드백 — 도장을 찍은 직후 한 줄로 바로 알려준다 (밤 정산 복기까지 기다리지 않는다).
function showD1StepFeedback(c, action, detail) {
  const s = runtime.state;
  if (s.day !== 1 || !c || !c.tutorialStep) return;
  const ln = c.tutorialStep;
  let msg = '';
  if (ln === 1) {
    if (action === 'deny') {
      msg = (detail === 'R01')
        ? '✓ 맞았어. 「자유롭다」는 자유 그 자체라 명시 금지(R01) 위반이야. 인쇄물이라 통과시켰으면 게이트 스캐너가 바로 잡았을 거야.'
        : '압수는 맞았어. 다만 사유는 R01(명시 금지)이야. 「자유롭다」는 자유 그 자체거든.';
      if (!c._measured) msg += ' (측정 없이 찍었네. 의심 낱말은 재보고 판단하는 습관을 들여 봐.)';
    } else if (action === 'pass') {
      msg = '△ 아쉬워. 「자유롭다」는 자유와 100으로 R01 위반이야. 인쇄물이라 게이트 스캐너가 즉시 적발했어. 다음엔 측정값이 경계선을 넘으면 압수해 봐.';
    }
  } else if (ln === 2) {
    if (action === 'pass') {
      const pts = c._measuredPoints || [];
      const usedFine = pts.some(m => m.err <= 3);
      if (usedFine) msg = '✓ 맞았어. 「비상」은 자유와 66으로 경계선 70 아래라 적법이야. 정밀 측정으로 구간을 좁혀 확인했지.';
      else if (pts.length > 0) msg = '✓ 맞았어. 「비상」은 자유와 66으로 경계선 70 아래라 적법이야. (이번엔 빠른 측정만으로 통과시켰네. 구간이 경계선에 걸렸으면 정밀 측정으로 확인하면 더 확실해.)';
      else msg = '✓ 맞았어. 「비상」은 자유와 66으로 경계선 70 아래라 적법이야. (이번엔 측정 없이 통과시켰네. 경계선 근처 낱말은 재보고 판단하는 게 안전해.)';
    } else if (action === 'deny') {
      msg = '△ 아쉬워. 「비상」은 66으로 경계선 아래라 적법이야. 구간이 경계선에 걸리면 정밀 측정으로 좁혀 봐.';
    }
  } else if (ln === 3) {
    if (action === 'edit') {
      const P = detail && detail.P !== undefined ? detail.P : 0;
      const v = detail && detail.v ? detail.v : '대체어';
      msg = P >= 50
        ? '✓ 잘했어. 「자유」를 「' + v + '」로 고쳐서 위반이 사라졌어. 보존율 ' + P + '%라 뜻도 잘 살았어.'
        : '△ 수정은 됐지만 보존율이 ' + P + '%로 낮아. 원래 뜻을 더 잘 살리는 대체어를 골라 봐. (예: 「여유」·「자율」)';
    } else if (action === 'deny') {
      msg = '압수도 정답이야. 다만 수정으로 고쳤으면 보너스가 있었어. 다음엔 \'미리 측정\'으로 후보를 확인해 봐.';
    } else if (action === 'edit-bad') {
      msg = '⚠ 틀린 수정은 즉시 경고+자동압수야. 교체 후보는 \'미리 측정\'으로 먼저 확인하고, 금지선 아래 단어를 골라야 해.';
    } else if (action === 'pass') {
      msg = '△ 아쉬워. 「자유」가 그대로 있으면 R01 위반이야. 압수하거나 수정으로 고쳐야 해.';
    }
  }
  if (!msg) return;
  $('tutorial-tip-text').textContent = msg;
  $('tutorial-tip').style.display = 'flex';
  s.tipActive = true;
}

// 측정기 표시 — D1은 훈련용 측정기(화물이 책상에 오른 뒤부터), D2부터는 정식 지급.
function updateMeterVisibility() {
  const s = runtime.state;
  const unlocked = isMeterUnlocked();
  $('meter-row').classList.toggle('locked', !unlocked);
  $('meter-locked-msg').style.display = unlocked ? 'none' : 'block';
  if (!unlocked) {
    $('meter-locked-msg').textContent = s.day === 1
      ? '[측정기] 훈련용 측정기 — 첫 화물을 받으면 사용할 수 있습니다.'
      : '[측정기] D2부터 지급됩니다.';
  }
  $('meter-controls').style.display = unlocked ? 'flex' : 'none';
}

// 도장 버튼 표시 — 수정은 D3부터, 단 D1 튜토리얼 3번 화물에서는 예외적으로 열린다. 먹칠은 D3부터.
function updateStampButtonsVisibility() {
  const s = runtime.state;
  const c = s.currentCargo;
  const editOpen = s.day >= 3 || (s.day === 1 && c && c.tutorialEdit);
  $('btn-stamp-edit').style.display = editOpen ? 'flex' : 'none';
  $('btn-stamp-redact').style.display = s.day >= 3 ? 'flex' : 'none';
}

function renderDeskKeepsakes() {
  const tray = $('desk-keepsakes');
  if (!tray) return;
  const s = runtime.state;
  const f = s.flags || {};
  const driftKeys = Object.keys(s.driftWords || {});
  const items = [
    {
      id: 'radio',
      img: 'assets/ui/keepsake_radio.webp',
      label: '라디오',
      msg: () => (f['최근복원일'] === s.day && f['최근복원어'])
        ? '라디오 잡음 사이로 아나운서 목소리: "제3구역에서 「' + f['최근복원어'] + '」이라는 말이 다시 들렸습니다…"'
        : driftKeys.length
        ? '라디오 잡음 사이로 아나운서 목소리: "최근 시민들 사이에서 「' + driftKeys[driftKeys.length - 1] + '」 표현이 번지고 있습니다…"'
        // 14차 P2-11: "만족도 0.73"이 무엇인지 한 줄 설명을 붙인다. (보고서는 D1 아침 공문이라 했지만
        //  실제 문구는 책상 라디오 소품 대사로, D21에만 붙은 별도 설명본은 코드에 없었다 — 같은 설명을 여기에 붙인다.)
        : '라디오 방송: "오늘 중앙구 평균 만족도 0.73. 표준 어휘 사용은 질서의 시작입니다." (국가 집계치 · 근무 평정과 무관)'
    }
  ];
  if (s.day >= 5 && ['PASS', 'SLIPPED', 'EDIT'].includes(f['D5-3'])) {
    items.push({ id: 'flyer', img: 'assets/ui/paper_postcard.webp', label: '노을 전단', msg: () => '구겨진 골목 공연 전단지. 빗속에서도 가사는 끊어지지 않았다.' });
  }
  if (Number(f['하람옛말']) >= 1) {
    items.push({ id: 'crayon', img: 'assets/ui/tool_t10.webp', label: '하람 그림', msg: () => '하람이 크레파스로 그린 밤하늘과 별. 뒤편에 서툰 글씨로 "꿈"이라 적혀 있다.' });
  }
  if (s.day >= 10) {
    const safeSample = s.memos.find(m => m.displayed < 60);
    items.push({
      id: 'note',
      img: 'assets/ui/keepsake_notebook.webp',
      label: '서연 수첩',
      msg: () => safeSample
        ? '서연의 메모 조각: "「' + safeSample.word + '」처럼 부드러운 말은 검열선을 잘 비켜 간다."'
        : '서연의 수첩 귀퉁이: "말을 지워도 마음까지 지울 수는 없단다."'
    });
  }
  if (s.day >= 19 && ['PASS', 'SLIPPED', 'EDIT'].includes(f['D19.국장'])) {
    items.push({ id: 'pen', img: 'assets/ui/tool_t04.webp', label: '만년필', msg: () => '문태오 국장이 창구에 두고 간 낡은 만년필. 잉크가 아직 마르지 않았다.' });
  }
  if ((s.M + s.E) >= 3) {
    items.push({ id: 'mug', img: 'assets/ui/keepsake_tea.webp', label: '보리차', msg: () => '윤희가 챙겨 준 보리차 머그잔. 되찾은 말 ' + (s.M + s.E) + '개만큼 온기가 돈다.' });
  }

  tray.innerHTML = '<span class="keepsake-label">책상 소품</span>'
    + items.map(it => '<button class="keepsake-btn" type="button" data-ks="' + it.id + '" title="' + escapeHtml(it.label) + '"><img src="' + it.img + '" alt="" class="keepsake-sprite" draggable="false"><span class="keepsake-tag">' + escapeHtml(it.label) + '</span></button>').join('');
  tray.querySelectorAll('[data-ks]').forEach(btn => {
    const item = items.find(i => i.id === btn.dataset.ks);
    btn.addEventListener('click', () => {
      SFX.paper();
      const text = item.msg();
      if ($('null-slit')) $('null-slit').innerHTML = '<span class="null-tag" style="background:rgba(244,185,66,0.2);color:#F4B942;border-color:#F4B942;">소품</span>' + escapeHtml(text);
      toast(text);
    });
  });
}

function startClockLoop() {
  if (runtime.timers.clock) clearInterval(runtime.timers.clock);
  runtime.timers.clock = setInterval(() => {
    if (isClockPaused()) return;
    const msPerMin = getShiftMsPerMin(runtime.state);
    advanceClock(100 / msPerMin);
  }, 100);
}

function handleNullPsychCheck() {
  const s = runtime.state;
  const c = s.currentCargo;
  if (s.day < GAME_CONFIG.TUTORIAL_UNLOCK_DAY) return; // NULL 심리전은 D3부터 — D1·D2는 핵심 판정만 가르친다.
  if (!c || !s.envelopeOpened || s.stamped) return;
  if ((s.clockMins - (c._openedAt || 0)) < GAME_CONFIG.NULL_HESITATE_MINS) return;
  if ((s.clockMins - s.lastNullSlitAt) < GAME_CONFIG.NULL_SLIT_COOLDOWN_MINS) return;

  s.lastNullSlitAt = s.clockMins;
  const msg = c.memory
    ? '기억 화물 앞에서 지체하는 패턴이 기록되었습니다. 감정은 오판의 원인입니다.'
    : '평균 심사 시간을 초과했습니다. 규정은 망설임 없이 적용되어야 합니다.';
  $('null-slit').innerHTML = '<span class="null-tag">NULL</span>' + msg;
  if (s.dayNullPsychHits < GAME_CONFIG.NULL_MAX_PSYCH_HITS) {
    s.dayNullPsychHits++;
    applySuspicion(s, 1);
    toast('NULL 지체 관찰 기록 (의심 소폭 상승)', 'warn');
  }
}

export function advanceClock(deltaMins) {
  const s = runtime.state;
  if (s.day === 1 && s.queueIndex < 2) return;
  const maxM = getShiftMaxMins(s.day);
  const cap = s.currentCargo ? (maxM + GAME_CONFIG.OVERTIME_MINS) : maxM;
  s.clockMins = Math.min(cap, s.clockMins + deltaMins);

  const d = runtime.DAYS_DATA[s.day];
  abortRestrictedActiveTools(d, s.clockMins);
  const revMins = parseRevisionMins(d);
  if (revMins !== null && !s.revisionArrived && s.clockMins >= revMins) {
    triggerRevisionNotice(d.revision);
  }
  if (BREAKDOWN_DAYS.has(s.day) && !s.meterBrokenDone && s.clockMins >= GAME_CONFIG.BREAKDOWN_TRIGGER_MINS) {
    s.meterBrokenDone = true;
    triggerFirstTimeGuide('ev_breakdown', { targetSelector: '#meter-broken-bar' });
    s.meterBrokenUntil = s.clockMins + GAME_CONFIG.BREAKDOWN_DURATION_MINS;
    $('meter-broken-bar').style.display = 'flex';
    SFX.warn();
    toast('⚠ 측정기 고장! 60게임분간 측정 불가 (20분 소모해 즉시 수리 가능)', 'err');
  }
  if (s.meterBrokenUntil > 0 && s.clockMins >= s.meterBrokenUntil) {
    s.meterBrokenUntil = 0;
    $('meter-broken-bar').style.display = 'none';
    toast('측정기가 자동 복구되었습니다.');
  }

  handleNullPsychCheck();

  if (isD3OverhaulActive(s) && !isLinguistActive() && !s.deadlineBellRung && (maxM - s.clockMins) <= D3_OVERHAUL_CONFIG.DEADLINE_WARN_MINS && (maxM - s.clockMins) > 0) {
    s.deadlineBellRung = true;
    SFX.bell();
    toast('마감 60게임분 전입니다.');
  }

  if (!isLinguistActive() && s.clockMins >= maxM) {
    const d35Idx = isD3OverhaulActive(s) ? getD35Index(d) : -1;
    if (isD3OverhaulActive(s) && d35Idx >= 0 && s.queueIndex < d35Idx) {
      s.clockMins = maxM;
      s.clockRunning = false;
      s.currentCargo = null;
      s.envelopeOpened = false;
      s.stamped = null;
      s.queueIndex = d35Idx;
      toast('마감 시각이지만 마지막으로 전달할 하준의 편지가 도착했습니다.', 'warn');
      callNextVisitor({ auto: !s.settings.manualDeliver });
      return;
    }
    if (isD3OverhaulActive(s) && d35Idx >= 0 && s.currentCargo && s.currentCargo.id === 'D3-5') {
      updateClockUI();
      return;
    }
    const d293Idx = isD3OverhaulActive(s) ? getD293Index(d) : -1;
    if (isD3OverhaulActive(s) && d293Idx >= 0 && s.queueIndex < d293Idx) {
      s.clockMins = maxM;
      s.clockRunning = false;
      s.currentCargo = null;
      s.envelopeOpened = false;
      s.stamped = null;
      s.queueIndex = d293Idx;
      toast('마감 시각이지만 서연의 마지막 편지가 도착했습니다.', 'warn');
      callNextVisitor({ auto: !s.settings.manualDeliver });
      return;
    }
    if (isD3OverhaulActive(s) && d293Idx >= 0 && s.currentCargo && s.currentCargo.id === 'D29-3') {
      updateClockUI();
      return;
    }
    if (s.day === 30 && s.queueIndex < d.cargos.length - 1) {
      s.clockMins = maxM;
      s.clockRunning = false;
      s.currentCargo = null;
      s.envelopeOpened = false;
      s.stamped = null;
      s.queueIndex = d.cargos.length - 1;
      toast('근무 종료 시각입니다. 마지막 화물 「사전」이 창구에 도착했습니다.', 'warn');
      callNextVisitor();
    } else if (s.currentCargo && !s.overtimeUsed) {
      if (s.clockMins >= maxM + GAME_CONFIG.OVERTIME_MINS) {
        s.clockMins = maxM + GAME_CONFIG.OVERTIME_MINS;
        s.clockRunning = false;
        toast(formatClock(maxM + GAME_CONFIG.OVERTIME_MINS) + ' 연장 종료. 퇴근 정산으로 이동합니다.', 'warn');
        setTimeout(() => openSettlement(), 800);
      }
    } else {
      s.clockMins = maxM;
      s.clockRunning = false;
      toast(formatClock(maxM) + ' 근무 종료. 퇴근 정산으로 이동합니다.', 'warn');
      setTimeout(() => openSettlement(), 800);
    }
  }
  updateClockUI();
}

export function spendGameMinutes(mins) {
  const s = runtime.state;
  if (s.day === 1 && s.queueIndex < 2) return;
  if (isLinguistActive()) return; // 언어학자 모드(D3부터)에서는 시간 무제한
  advanceClock(mins);
}

function triggerRevisionNotice(rev) {
  const s = runtime.state;
  s.revisionArrived = true;
  s.revisionOpen = true;
  SFX.warn();
  $('hud-rev-pill').style.display = 'inline-flex';
  $('rev-modal-title').textContent = rev.title || '긴급 개정 공문';
  $('rev-modal-time').textContent = rev.at || '';
  $('rev-modal-items').innerHTML = (rev.items || []).map(x => '<div class="notice-section">' + escapeHtml(x) + '</div>').join('');
  $('modal-revision').classList.add('active');
  populateMeterTargets();
  renderRulebook();
}

export function callNextVisitor(opts = {}) {
  const { LEX, state: s } = runtime;
  const d = runtime.DAYS_DATA[s.day];
  if (s.currentCargo || s.queueIndex >= d.cargos.length) return;
  if (!opts || !opts.auto) recordProceduralAction();
  disarmUvTool();
  clearFlowTimers();
  SFX.bell();
  if (isD3OverhaulActive(s)) SFX.envelopeSlide();

  const revMins = parseRevisionMins(d);
  if (d.cargos[s.queueIndex].revisionPhase === 'after' && !s.revisionArrived && revMins !== null) {
    advanceClock(revMins - s.clockMins);
  }

  const cargo = resolveCargoVariants(d.cargos[s.queueIndex]);
  cargo.edits = {};
  cargo._phase = currentPhase();
  cargo._eval = evaluateCargoDisplay(cargo, cargo._phase);
  cargo._measured = false;
  cargo._measuredPoints = [];
  cargo._questioned = false;
  cargo._openedAt = s.clockMins;
  if (cargo.resistance) s.resCargosSeen++;

  s.currentCargo = cargo;
  s.activeCargoId = cargo.id;
  s.activeCargoOpened = false;
  s.envelopeOpened = false;
  s.stamped = null;
  resetInteractionModes();
  s.probeWord = null;
  s.compareFirst = null;
  s.compareMarked = {};
  s.dilemmaOpen = false;
  s._paperFlatZoom = false;
  cargo._pageIdx = 0;
  cargo._seenPages = { 0: true };
  if (isD3OverhaulActive(s)) SFX.setAmbienceDucked(cargo.id === 'D3-5');

  $('meter-probe').textContent = '(낱말 클릭)';
  $('meter-val-short').textContent = '—';
  $('meter-result').textContent = '낱말을 선택해 측정하세요.';
  $('meter-result').className = 'verdict-msg';
  $('booth-status').textContent = '접수중';

  setVisitorPortrait(cargo.charId, 'normal', { cargo });
  const vpEl = $('visitor-portrait');
  if (vpEl) { vpEl.classList.remove('visitor-entering'); void vpEl.offsetWidth; vpEl.classList.add('visitor-entering'); }
  $('visitor-name').textContent = cargo.visitor;
  const waitingNow = Math.max(0, d.cargos.length - s.queueIndex - 1);
  if (isD3OverhaulActive(s) && waitingNow >= D3_OVERHAUL_CONFIG.QUEUE_COMPLAINT_MIN_WAITING && (s.queueComplaintsShown || 0) < D3_OVERHAUL_CONFIG.QUEUE_COMPLAINT_MAX_PER_DAY) {
    s.queueComplaintsShown = (s.queueComplaintsShown || 0) + 1;
    SFX.queueMurmur();
    showQueueComplaint(s.queueComplaintsShown === 1 ? '얼마나 더 기다려야 해요?' : '줄이 너무 길어요…');
  }
  const driftKeys = Object.keys(s.driftWords || {});
  const showDriftEcho = driftKeys.length > 0 && !cargo.memory && !cargo.tutorialTip && (LEX.hashStr(cargo.id + '|' + s.day) % 4 === 0);
  const driftWordPick = showDriftEcho ? driftKeys[LEX.hashStr(cargo.id) % driftKeys.length] : null;
  $('visitor-speech').textContent = '"' + cargo.greeting + (driftWordPick ? (' …참, 요즘 거리에서 다들 「' + driftWordPick + '」라는 말을 쓰더라고요."') : '"');

  // 15차 P3-4: D1 튜토리얼 화물에서는 단계별 가이드가 같은 내용을 한 단계씩 가르치므로,
  // 국장 팁(요약본)이 나란히 뜨지 않게 숨긴다. 가이드가 없는 화물의 팁은 그대로 보여준다.
  if (cargo.tutorialTip && !cargo.dilemma && !currentD1Lesson()) {
    $('tutorial-tip-text').textContent = cargo.tutorialTip;
    $('tutorial-tip').style.display = 'flex';
    s.tipActive = true;
    $('tutorial-tip').scrollIntoView({ block: 'nearest' });
  } else {
    $('tutorial-tip-text').textContent = '';
    $('tutorial-tip').style.display = 'none';
    s.tipActive = false;
  }

  const foldCls = cargo.fold === 'left-top' ? 'fold-corner-lt' : (cargo.fold === 'right-top' ? 'fold-corner-rt' : '');
  $('desk-surface').innerHTML =
    '<div id="btn-open-envelope" class="envelope-card ' + foldCls + '">'
    + '<div class="envelope-flap">' + escapeHtml(cargo.origin) + ' 발신 · ' + (cargo.format === 'printed' ? '인쇄물' : '손글씨') + '</div>'
    + '<div class="envelope-title">[화물 봉투] ' + escapeHtml(cargo.kind) + '</div>'
    + '<div class="envelope-hint">클릭하여 책상 위로 펼치기</div>'
    + '</div>';
  $('btn-open-envelope').addEventListener('click', () => openEnvelope({ manual: true }));

  populateMeterTargets();
  const dialTerm = s.meterTarget === 'AUTO' ? (LEX.activeTerms(s.day, cargo._phase)[0] || '자유') : (s.meterTarget || '자유');
  renderMeterDial(null, LEX.effL(dialTerm, s.day, cargo._phase, cargo.origin), LEX.baseL(dialTerm, s.day, cargo._phase));
  updateWorkHUD();
  updateToolButtons();
  if (isD3OverhaulActive(s)) {
    renderInspectionTray(document.getElementById('overhaul-tray'), cargo, {
      onJudgmentAction: recordJudgmentAction,
      spendGameMinutes,
      onBurn: handleBurnedCargo,
      onTear: handleTornHiddenLayer
    });
  }

  // (G) D1 튜토리얼 날 가이드 — 튜토리얼 화물이 도착하면 해당 수업을 바로 연다. (봉투를 열기 전이라
  // cargo-paper 하이라이트는 아직 적용되지 않고, 봉투를 열면 renderDeskCargo에서 다시 적용된다.)
  if (s.day === 1 && s.currentCargo && s.currentCargo.tutorialStep && !s.tutorialDone) {
    s.tutorialStep = 1;
    showD1Guide();
  }

  if (opts && opts.forceOpen) {
    openEnvelope({ auto: true });
    return;
  }
  const autoOpenOverhaul = isD3OverhaulActive(s) && !s.settings.manualDeliver;
  if (autoOpenOverhaul) {
    const envEl = $('btn-open-envelope');
    if (envEl) envEl.classList.add('env-opening');
    scheduleFlow(() => {
      if (runtime.state.currentCargo === cargo && !runtime.state.envelopeOpened) openEnvelope({ auto: true });
    }, D3_OVERHAUL_CONFIG.UNFOLD_MS);
  } else if (s.settings && s.settings.quickFlow && !s.tipActive) {
    scheduleFlow(() => {
      if (runtime.state.currentCargo === cargo && !runtime.state.envelopeOpened) openEnvelope({ auto: true });
    }, 180);
  }
}

export function openEnvelope(opts = {}) {
  const { LEX, state: s } = runtime;
  if (!s.currentCargo || s.envelopeOpened) return;
  if (opts && opts.manual) recordProceduralAction();
  if (isD3OverhaulActive(s)) {
    SFX.envelopeOpen();
    setTimeout(() => SFX.paperUnfold(), 90);
  } else {
    SFX.paper();
  }
  s.envelopeOpened = true;
  s.activeCargoOpened = true;
  const c = s.currentCargo;

  LEX.tokenize(c.body).forEach(tk => {
    const lem = LEX.lemmaOf(tk);
    if (lem.length >= 2 && LEX.inTables(lem) && !s.daySeenWords.includes(lem)) {
      s.daySeenWords.push(lem);
    }
  });

  if (isD30FinalCargo(c)) {
    document.body.classList.add('d30-final');
    $('null-slit').innerHTML = '<span class="null-tag">NULL</span>왜 그 단어가 필요합니까.';
  }
  if (c.event && c.event.id !== '#14' && evalWhen(c.event.when)) {
    s.dilemmaOpen = true;
  }

  renderDeskCargo();
  updateToolButtons();
  if (isD3OverhaulActive(s)) saveProgress();
}

function renderStampOverlay(st) {
  const cb = runtime.state.settings.colorblind;
  const posStyle = st.pos ? ('left:' + (st.pos.x * 100).toFixed(1) + '%;top:' + (st.pos.y * 100).toFixed(1) + '%;') : '';
  const extraCls = st.pos ? ' positioned ink-spread' : '';
  if (st.type === 'pass') return '<div class="stamp-mark pass wobble' + extraCls + '" style="' + posStyle + '">' + (cb ? '● ' : '') + '통과</div>';
  if (st.type === 'deny') return '<div class="stamp-mark deny wobble' + extraCls + '" style="' + posStyle + '">' + (cb ? '▲ ' : '') + '압수</div>';
  if (st.type === 'redact') return '<div class="stamp-mark redact' + extraCls + '" style="' + posStyle + '">■ 먹칠</div>';
  return '<div class="stamp-mark edit wobble' + extraCls + '" style="' + posStyle + '">' + (cb ? '◆ ' : '') + '수정</div>';
}

function tokenizeBodyWithGlobalIds(bodyText) {
  const parts = String(bodyText || '').split(/(\s+)/);
  const tokens = [];
  let tokenIdx = 0;
  let prevWasNewline = true;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p) continue;
    if (/^\s+$/.test(p)) {
      tokens.push({ raw: p, tid: -1, isSpace: true, isLineStart: false });
      prevWasNewline = p.includes('\n');
    } else {
      tokens.push({ raw: p, tid: tokenIdx++, isSpace: false, isLineStart: prevWasNewline });
      prevWasNewline = false;
    }
  }
  return tokens;
}

function splitChunkTextRanges(text, maxChars = 110, maxLines = 4) {
  const lines = text.split('\n');
  if (lines.length > maxLines) {
    const ranges = [];
    let buf = [];
    let bufLen = 0;
    for (const ln of lines) {
      const addLen = (buf.length ? 1 : 0) + ln.length;
      if (buf.length > 0 && (buf.length >= maxLines || (bufLen + addLen > 120 && buf.length >= 2))) {
        ranges.push(buf.join('\n'));
        buf = [ln];
        bufLen = ln.length;
      } else {
        buf.push(ln);
        bufLen += addLen;
      }
    }
    if (buf.length) ranges.push(buf.join('\n'));
    return ranges;
  }
  // Single paragraph or <=4 lines with length > 95: split by sentence boundary first, then space
  const sentences = text.match(/[^.?!\n]+(?:[.?!]+["'”’)]*|\n|$)/g) || [text];
  const rawPages = [];
  let cur = '';
  const pushOrSplitLong = (seg) => {
    const sSeg = seg.trim();
    if (!sSeg) return;
    if (sSeg.length <= maxChars) {
      if (!cur) cur = sSeg;
      else if ((cur.length + 1 + sSeg.length) <= maxChars) cur += ' ' + sSeg;
      else { rawPages.push(cur); cur = sSeg; }
      return;
    }
    if (cur) { rawPages.push(cur); cur = ''; }
    const words = sSeg.split(/\s+/);
    let wCur = '';
    for (const w of words) {
      if (!wCur) wCur = w;
      else if (wCur.length + 1 + w.length <= maxChars) wCur += ' ' + w;
      else { rawPages.push(wCur); wCur = w; }
    }
    if (wCur) cur = wCur;
  };
  for (const sSeg of sentences) pushOrSplitLong(sSeg);
  if (cur) rawPages.push(cur);
  // Balance tiny tail fragment if only 2 pages and tail < 22 chars
  if (rawPages.length >= 2 && rawPages[rawPages.length - 1].length < 22) {
    const last = rawPages.pop();
    rawPages[rawPages.length - 1] += ' ' + last;
  }
  return rawPages.length ? rawPages : [text];
}

export function paginateCargoBody(cargo) {
  const body = String((cargo && cargo.body) || '');
  const lineCount = body.split('\n').length;
  const allTokens = tokenizeBodyWithGlobalIds(body);
  if (body.length <= 95 && lineCount <= 4) {
    return [{ index: 0, text: body, tokens: allTokens }];
  }
  const maxLinesPerPage = lineCount > 4 ? 3 : 4;
  const maxTarget = lineCount > 4 ? 85 : Math.max(85, Math.min(105, Math.ceil(body.length / Math.ceil(body.length / 96))));
  const chunks = splitChunkTextRanges(body, maxTarget, maxLinesPerPage);
  const pages = [];
  let tCursor = 0;
  for (let pi = 0; pi < chunks.length; pi++) {
    const chunkText = chunks[pi];
    const chunkNonSpace = chunkText.split(/\s+/).filter(Boolean);
    const pTokens = [];
    // Advance past any leading whitespace separating previous page from this one
    while (tCursor < allTokens.length && allTokens[tCursor].isSpace) tCursor++;
    for (let wi = 0; wi < chunkNonSpace.length && tCursor < allTokens.length; wi++) {
      // Include internal whitespace between tokens inside the same page
      if (wi > 0 && tCursor < allTokens.length && allTokens[tCursor].isSpace) {
        pTokens.push(allTokens[tCursor++]);
      }
      if (tCursor < allTokens.length && !allTokens[tCursor].isSpace) {
        pTokens.push(allTokens[tCursor++]);
      }
    }
    pages.push({ index: pi, text: chunkText, tokens: pTokens });
  }
  // Safety: never lose trailing tokens if regex spacing differed
  while (tCursor < allTokens.length) {
    const rem = allTokens[tCursor++];
    if (!rem.isSpace && pages.length > 0) {
      pages[pages.length - 1].tokens.push({ raw: ' ', tid: -1, isSpace: true, isLineStart: false });
      pages[pages.length - 1].tokens.push(rem);
    }
  }
  return pages.length ? pages : [{ index: 0, text: body, tokens: allTokens }];
}

export function turnCargoPage(delta) {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!c || !s.envelopeOpened) return false;
  const pages = paginateCargoBody(c);
  if (pages.length <= 1) return false;
  const cur = Math.max(0, Math.min(pages.length - 1, Number(c._pageIdx) || 0));
  const next = Math.max(0, Math.min(pages.length - 1, cur + delta));
  if (next === cur) return false;
  c._pageIdx = next;
  if (!c._seenPages || typeof c._seenPages !== 'object') c._seenPages = { 0: true };
  c._seenPages[next] = true;
  SFX.paperUnfold();
  renderDeskCargo({ pageTurn: true });
  return true;
}

function renderCargoBodyHtml(c, activePageTokens = null) {
  const s = runtime.state;
  const tokens = activePageTokens || tokenizeBodyWithGlobalIds(c.body);
  return tokens.map(tk => {
    if (tk.isSpace) return tk.raw;
    const tid = tk.tid;
    const p = tk.raw;
    const edited = c.edits[tid];
    const cls = ['word-token'];
    if (s.probeWord === p) cls.push('selected-probe');
    if ((s.editMode || s.redactMode) && !edited) cls.push('edit-mode-hint');
    if (edited) cls.push(edited.redacted ? 'redacted-ok' : 'edited-ok');

    let display = edited ? escapeHtml(edited.surface) : escapeHtml(p);
    if (s.highlightFirst && !edited && p.length > 0 && tk.isLineStart) {
      display = '<span class="first-char-hl">' + escapeHtml(p[0]) + '</span>' + escapeHtml(p.slice(1));
    }
    const titleAttr = edited ? (' title="원문: ' + escapeHtml(p) + ' → 수정: ' + escapeHtml(edited.surface) + ' (보존율 ' + edited.P + '%)"') : '';
    return '<span class="' + cls.join(' ') + '" data-tid="' + tid + '" data-raw="' + escapeHtml(p) + '"' + titleAttr + '>' + display + '</span>';
  }).join('');
}

function renderSubDocsHtml(c) {
  const s = runtime.state;
  if (s.day < 4 || !c.decl) return '';
  const mkCls = (key) => {
    let cls = 'decl-field compare-target';
    if (s.compareFirst && s.compareFirst.key === key && s.compareFirst.side === 'decl') cls += ' compare-selected';
    if (s.compareMarked[key] === 'mismatch') cls += ' compare-mismatch';
    if (s.compareMarked[key] === 'match') cls += ' compare-match';
    return cls;
  };
  const permitHtml = s.day >= 5
    ? (c.permit
        ? '<div class="permit-card"><div class="sub-doc-title"><span>감정어 허가증</span><span>첨부</span></div><div>번호: ' + escapeHtml(c.permit.no) + '</div><div>유효: ' + escapeHtml(c.permit.valid) + '</div>' + (c.permit.seal ? '<div>관인: ' + escapeHtml(c.permit.seal) + '</div>' : '') + '</div>'
        : '<div class="permit-card none">첨부 허가증 없음</div>')
    : '';
  const sealHtml = (s.day >= 18 && c.seal)
    ? '<div class="seal-card"><div class="sub-doc-title"><span>국가 관인</span><span>' + escapeHtml(c.seal.mark || '') + '</span></div><div>' + escapeHtml(c.seal.org || '언어관리국') + '</div></div>'
    : '';
  return '<div class="sub-docs-row"><div class="decl-card">'
    + '<div class="sub-doc-title"><span>반입 신고서</span><span>FORM-87</span></div>'
    + '<div class="' + mkCls('kind') + '" data-cmp-side="decl" data-cmp-key="kind"><span>종류</span><strong>' + escapeHtml(c.decl.kind) + '</strong></div>'
    + '<div class="' + mkCls('origin') + '" data-cmp-side="decl" data-cmp-key="origin"><span>발신</span><strong>' + escapeHtml(c.decl.origin) + '</strong></div>'
    + '<div class="' + mkCls('pages') + '" data-cmp-side="decl" data-cmp-key="pages"><span>쪽수</span><strong>' + escapeHtml(c.decl.pages) + '쪽</strong></div>'
    + '</div>' + permitHtml + sealHtml + '</div>';
}

function renderDeskBarsHtml(c) {
  const s = runtime.state;
  const eventHtml = (c.event && c.event.id !== '#14' && s.dilemmaOpen)
    ? '<div class="dilemma-bar"><div><strong>' + escapeHtml(renderTemplate(c.event.text || c.greeting)) + '</strong></div><div class="dilemma-btns">'
      + Object.keys(c.event.choices || {}).map((label, idx) => '<button class="btn-secondary" data-ev-idx="' + idx + '">' + escapeHtml(label) + '</button>').join('')
      + '</div></div>'
    : '';

  let d30Html = '';
  if (isD30FinalCargo(c) && !s.stamped) {
    const canLeave = s.flags['탈출증'] === '있음';
    const lockedB = s.flags['#10'] === '수락';
    d30Html = '<div class="dilemma-bar">'
      + '<div><span class="restored-word">★ 복원 책갈피 ' + s.M + '개</span> · 표제어 1,800개 중 첫 장 두 줄을 심사합니다.</div>'
      + '<div style="display:flex;gap:6px;align-items:center;"><span style="font-size:0.8rem;">NULL 질문 답(선택):</span><input id="d30-answer-input" class="inline-edit-input" type="text" placeholder="왜 그 단어가 필요합니까"></div>'
      + '<div class="dilemma-btns">'
      + '<button id="btn-d30-a" class="btn-danger">A 봉인 (압수)</button>'
      + (!lockedB ? '<button id="btn-d30-b" class="btn-primary">B 개방 (통과)</button>' : '<button class="btn-secondary" disabled title="D25 NULL 거래 수락으로 잠김">B 개방 (잠김 · 거래 수락)</button>')
      + (canLeave ? '<button id="btn-d30-c" class="btn-secondary">C 떠남 (탈출증)</button>' : '<button class="btn-secondary" disabled title="D26에서 탈출증을 얻지 못함">C 떠남 (잠김 · 탈출증 없음)</button>')
      + '<button id="btn-d30-d" class="btn-secondary">D 고쳐 쓰기</button>'
      + '</div></div>';
  }

  const editFinishBar = (s.editMode && Object.keys(c.edits).length > 0 && !s.stamped && !s.activeEditWord)
    ? '<div class="return-bar"><span>수정된 낱말 ' + Object.keys(c.edits).length + '건. 수정 도장을 찍어 통과시키세요.</span><button id="btn-commit-edit-stamp" class="btn-primary" style="padding:7px 14px;font-size:0.84rem;">수정 통과 확정</button></div>'
    : '';

  const redactedCount = Object.values(c.edits).filter(e => e && e.redacted).length;
  const redactFinishBar = (s.redactMode && !s.stamped)
    ? '<div class="return-bar"><span>' + (redactedCount > 0 ? ('먹칠한 낱말 ' + redactedCount + '건. 다시 클릭하면 해제됩니다.') : '먹칠 모드: 본문에서 지울 낱말을 직접 클릭하세요.') + '</span>'
      + '<span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">'
      + (redactedCount > 0 ? '<button id="btn-commit-redact-stamp" class="btn-primary" style="padding:7px 14px;font-size:0.84rem;">■ 먹칠 통과 확정</button>' : '')
      + '<button id="btn-cancel-redact" class="btn-secondary" style="padding:7px 14px;font-size:0.84rem;" title="이번 먹칠을 모두 지우고 먹칠 모드에서 나옵니다 (Esc)">취소</button>'
      + '</span>'
      + '</div>'
    : '';

  const compareDenyBar = (c._compareFoundMismatch && !s.stamped && !s.dilemmaOpen)
    ? '<div class="return-bar" style="border-color:#E04F3E;"><span>신고서 불일치 확인됨 (R04). 원클릭 즉시 압수 시 신속 대조 보너스 +₵' + GAME_CONFIG.COMPARE_MATCH_BONUS + '!</span><button id="btn-instant-r04-deny" class="btn-danger" style="padding:7px 14px;font-size:0.84rem;">⚡ R04 즉시 압수 (+₵' + GAME_CONFIG.COMPARE_MATCH_BONUS + ')</button></div>'
    : '';

  const returnBarHtml = s.stamped
    ? '<div class="return-bar"><span>' + escapeHtml(s.stamped.summary) + '</span><button id="btn-return-cargo" class="btn-primary" style="padding:7px 14px;font-size:0.84rem;">창구로 내보내기 →</button></div>'
    : '';

  return eventHtml + d30Html + compareDenyBar + editFinishBar + redactFinishBar + returnBarHtml;
}

function bindInlineEditorEvents(s, c) {
  const inp = $('inline-edit-input');
  inp.focus();
  inp.addEventListener('compositionstart', () => { runtime.isComposingIME = true; });
  inp.addEventListener('compositionend', () => { runtime.isComposingIME = false; });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      if (runtime.isComposingIME || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      // 25차 P2 (EDIT_BAD): Enter가 전역 핸들러(main.js)까지 버블링되지 않게 전파를 막는다.
      e.stopPropagation();
      submitInlineEdit(inp.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      s.activeEditWord = null;
      renderDeskCargo();
    }
  });
  $('btn-inline-preview').addEventListener('click', () => {
    const val = (inp.value || '').trim();
    if (!val) { toast('먼저 대체어 후보를 입력하세요.', 'warn'); return; }
    runMeasurement('fast', val);
    const origRaw = s.activeEditWord.raw;
    const origLemma = runtime.LEX.lemmaOf(origRaw);
    const ph = cargoPhase(c);
    const ev = c._eval || evaluateCargoDisplay(c, ph);
    const vEv = ev.violations.find(v => v.word === origRaw || v.lemma === origLemma || runtime.LEX.lemmaOf(v.word) === origLemma);
    const vMeta = findViolationMeta(c, origRaw, origLemma);
    const targetKey = vEv ? vEv.target : (vMeta ? vMeta.target : '자유');
    const prev = getPreservationPreview(origLemma, val, targetKey, (vMeta && vMeta.oStar) || 70, s.day, ph);
    const msgEl = $('inline-edit-msg');
    if (msgEl) msgEl.textContent = '"' + val + '" 미리 측정 완료 — 원뜻 보존 예상: 보존율 ' + prev.P + '% — ' + prev.tier + (prev.estimated ? ' (추정치)' : '');
  });
  $('btn-inline-confirm').addEventListener('click', () => submitInlineEdit(inp.value));
  $('btn-inline-cancel').addEventListener('click', () => { s.activeEditWord = null; renderDeskCargo(); });
}

function bindCargoDilemmaEvents(surf, s, c) {
  surf.querySelectorAll('[data-ev-idx]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [label, ch] = Object.entries(c.event.choices)[Number(btn.dataset.evIdx)];
      if (c.event.id) s.flags[c.event.id] = label;
      if (ch.S) s.S = Math.max(0, Math.min(100, s.S + ch.S));
      if (ch.T) s.T = Math.max(0, Math.min(100, s.T + ch.T));
      if (ch.credit) s.credits = Math.max(0, s.credits + ch.credit);
      Object.keys(ch).filter(k => k.startsWith('rel.')).forEach(k => { s.flags[k] = (Number(s.flags[k]) || 0) + ch[k]; });
      s.dilemmaOpen = false;
      updateWorkHUD();
      updateToolButtons();
      renderDeskCargo();
    });
  });
}

function bindD30FinalChoiceEvents(s, c) {
  const saveAns = () => {
    const v = ($('d30-answer-input').value || '').trim();
    s.flags['최종답'] = v || '대답하지 않았다';
  };
  $('btn-d30-a').addEventListener('click', () => { saveAns(); triggerD30Ending('A'); });
  if ($('btn-d30-b')) $('btn-d30-b').addEventListener('click', () => { saveAns(); triggerD30Ending('B'); });
  if ($('btn-d30-c')) $('btn-d30-c').addEventListener('click', () => { saveAns(); triggerD30Ending('C'); });
  $('btn-d30-d').addEventListener('click', () => { saveAns(); handleD30RewriteChoice(c); });
}

function bindPaperSwipeDelivery() {
  const paper = $('cargo-paper') || document.querySelector('#desk-surface .doc-paper');
  if (!paper) return;
  paper.classList.add('swipe-ready');
  triggerFirstTimeGuide('ux_push_deliver', { targetSelector: '#cargo-paper' });
  let px = 0;
  let py = 0;
  let down = false;
  paper.addEventListener('pointerdown', (e) => {
    if (e.target && e.target.closest && e.target.closest('button, input, textarea, a')) return;
    down = true;
    px = e.clientX;
    py = e.clientY;
    paper.dataset.swiping = '1';
    paper.style.transition = 'none';
  });
  paper.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dy = e.clientY - py;
    if (dy < 0) {
      paper.style.transform = `translateY(${Math.max(-68, dy * 0.7)}px)`;
    }
  });
  const resetTransform = () => {
    delete paper.dataset.swiping;
    paper.style.transition = 'transform 0.16s ease';
    paper.style.transform = '';
    syncStageHomographies();
  };
  paper.addEventListener('pointercancel', () => {
    if (!down) return;
    down = false;
    resetTransform();
  });
  paper.addEventListener('pointerup', (e) => {
    if (!down) return;
    down = false;
    const dy = e.clientY - py;
    const dx = e.clientX - px;
    const pushedUp = dy <= -48;
    const swipedWindow = Math.hypot(dx, dy) >= 48 && (dy < -24 || dx < -36);
    if (pushedUp || swipedWindow) {
      paper.style.transition = 'transform 0.18s ease-out, opacity 0.18s ease-out';
      paper.style.transform = 'translateY(-96px)';
      recordProceduralAction();
      deliverCurrentCargoNow();
    } else {
      resetTransform();
    }
  });
}

function bindDeskCargoEvents(surf, c) {
  const s = runtime.state;
  surf.querySelectorAll('.word-token').forEach(el => {
    el.addEventListener('click', () => {
      if (s.stamped || s.dilemmaOpen) return;
      const tid = Number(el.dataset.tid);
      const raw = el.dataset.raw;
      if (s.editMode) openInlineEditor(tid, raw);
      else if (s.redactMode) toggleRedactWord(tid, raw);
      else selectProbeWord(raw);
    });
  });

  if (s.compareMode) {
    surf.querySelectorAll('.compare-target').forEach(el => {
      el.addEventListener('click', () => handleCompareClick(el.dataset.cmpSide, el.dataset.cmpKey));
    });
  }

  if (s.activeEditWord) bindInlineEditorEvents(s, c);
  if ($('btn-r15-quick-scan')) $('btn-r15-quick-scan').addEventListener('click', () => runR15QuickScan(c));
  if ($('btn-instant-r04-deny')) {
    $('btn-instant-r04-deny').addEventListener('click', () => {
      s.dayBonus += GAME_CONFIG.COMPARE_MATCH_BONUS;
      toast('신속 서류 대조 보너스 +₵' + GAME_CONFIG.COMPARE_MATCH_BONUS);
      stampDeny('R04');
    });
  }

  bindCargoDilemmaEvents(surf, s, c);
  if ($('btn-d30-a')) bindD30FinalChoiceEvents(s, c);

  if ($('btn-commit-edit-stamp')) $('btn-commit-edit-stamp').addEventListener('click', commitEditStamp);
  if ($('btn-commit-redact-stamp')) $('btn-commit-redact-stamp').addEventListener('click', commitRedactStamp);
  if ($('btn-cancel-redact')) $('btn-cancel-redact').addEventListener('click', cancelRedactMode);
  if ($('btn-return-cargo')) $('btn-return-cargo').addEventListener('click', () => { recordProceduralAction(); deliverCurrentCargoNow(); });
  if ($('btn-page-prev')) $('btn-page-prev').addEventListener('click', (e) => { e.stopPropagation(); turnCargoPage(-1); });
  if ($('btn-page-next')) $('btn-page-next').addEventListener('click', (e) => { e.stopPropagation(); turnCargoPage(1); });
  if ($('btn-page-corner')) $('btn-page-corner').addEventListener('click', (e) => { e.stopPropagation(); turnCargoPage(1); });
  if ($('btn-paper-zoom')) {
    $('btn-paper-zoom').addEventListener('click', (e) => {
      e.stopPropagation();
      s._paperFlatZoom = !s._paperFlatZoom;
      const pEl = $('cargo-paper');
      if (pEl) pEl.classList.toggle('flat-zoom', !!s._paperFlatZoom);
      $('btn-paper-zoom').classList.toggle('active', !!s._paperFlatZoom);
      $('btn-paper-zoom').textContent = s._paperFlatZoom ? '⤡' : '⤢';
      $('btn-paper-zoom').title = s._paperFlatZoom ? '책상 위로 내려놓기 (Z)' : '편지지 정면 확대/복귀 (Z)';
      syncStageHomographies();
    });
  }

  const auxCol = surf.querySelector('.desk-aux-col');
  if (auxCol) {
    const auxCards = auxCol.querySelectorAll('.decl-card, .permit-card, .seal-card, .insert-note-card, .late-check-card, .cipher-panel');
    auxCards.forEach(card => {
      card.addEventListener('click', (e) => {
        if (s.compareMode) return;
        if (e.target && e.target.closest && e.target.closest('button, input, textarea, select, .compare-target')) return;
        const wasFocused = card.classList.contains('aux-focused');
        auxCards.forEach(x => x.classList.remove('aux-focused'));
        if (!wasFocused) card.classList.add('aux-focused');
        syncStageHomographies();
      });
    });
  }

  // GDD v5 §2.5: 판정(도장) 뒤 종이를 위로 밀어 창구에 즉시 전달할 수 있다.
  if (s.stamped) bindPaperSwipeDelivery();
}

function triggerD30Ending(choice) {
  runtime.state.finalDecisionChoice = choice;
  const res = resolveEndingDecision(choice);
  showEnding(res.id, res.title, res.desc, { finalChoice: choice });
}

function handleD30RewriteChoice(c) {
  const s = runtime.state;
  if (!s.d30Editing && Object.keys(c.edits).length === 0) {
    s.d30Editing = true;
    s.editMode = true;
    toast('D30 고쳐 쓰기: 사전 본문의 모든 위반 낱말을 대체어로 수정한 뒤 다시 [D 고쳐 쓰기] 또는 [수정 통과 확정]을 누르세요.');
    updateToolButtons();
    renderDeskCargo();
    return;
  }
  const editedBody = buildTransformedBody(c.body, c.edits, 'edit');
  const rem = evaluateCargoDisplay(Object.assign({}, c, { body: editedBody }), cargoPhase(c)).violations || [];
  if (rem.length > 0) {
    s.d30Editing = true;
    s.editMode = true;
    SFX.warn();
    toast('사전 본문에 아직 해결되지 않은 위반 낱말이 ' + rem.length + '건 남았습니다. 모두 수정해 주세요.', 'warn');
    updateToolButtons();
    renderDeskCargo();
    return;
  }
  const editList = Object.values(c.edits).filter(e => e && !e.redacted);
  if (editList.length > 0) {
    const avgP = Math.round(editList.reduce((a, b) => a + b.P, 0) / editList.length);
    s.editPs.push(avgP);
    if (avgP >= 80) s.E++;
  }
  triggerD30Ending('D');
}

export function renderDeskCargo(opts = {}) {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!c) return;
  // D30 최종 화물 컷씬 — 「사전」이 책상에 처음 오를 때 한 번만 무대에 올린다.
  // (선택 버튼은 그대로 두고 카드가 그 위에 뜨는 오버레이라, 결정 흐름이 안 바뀐다.)
  if (isD30FinalCargo(c) && !s._d30CutsceneShown) {
    s._d30CutsceneShown = true;
    const spec = getD30Cutscene(c);
    if (spec) void playCutscene(spec);
  }
  // (G) D1 튜토리얼 날 가이드 — 튜토리얼 화물이 책상에 오르면 해당 수업이 열리고, 도장을 찍으면 접힌다.
  updateMeterVisibility();
  updateStampButtonsVisibility();
  const lesson = currentD1Lesson();
  if (s.day === 1 && lesson && !s.tutorialDone) {
    if (s.stamped) hideD1GuideForCargo();
    else if (s.tutorialStep === 0) { s.tutorialStep = 1; showD1Guide(); }
    else showD1Guide();
  } else if (s.tutorialStep > 0 && s.day !== 1) {
    finishD1Guide();
  }
  const surf = $('desk-surface');
  surf.classList.toggle('compare-active', s.compareMode);

  const mkMetaCls = (key) => {
    let cls = 'meta-chip compare-target';
    if (s.compareFirst && s.compareFirst.key === key && s.compareFirst.side === 'doc') cls += ' compare-selected';
    if (s.compareMarked[key] === 'mismatch') cls += ' compare-mismatch';
    if (s.compareMarked[key] === 'match') cls += ' compare-match';
    return cls;
  };
  const inlineEditHtml = s.activeEditWord
    ? '<div class="inline-edit-box">'
      + '<div class="inline-edit-top"><span>대체어 입력 — 원문: 「' + escapeHtml(s.activeEditWord.raw) + '」 (' + GAME_CONFIG.EDIT_TIME_MINS + '게임분)</span><span>Enter 확정 · Esc 취소</span></div>'
      + '<div class="inline-edit-row">'
      + '<input id="inline-edit-input" class="inline-edit-input" type="text" placeholder="대체할 표준어 입력" autocomplete="off">'
      + '<button id="btn-inline-preview" class="btn-secondary" style="padding:7px 10px;font-size:0.8rem;" title="벌칙 없이 측정기로 유사도 먼저 확인">미리 측정</button>'
      + '<button id="btn-inline-confirm" class="btn-primary" style="padding:7px 14px;font-size:0.84rem;">확정</button>'
      + '<button id="btn-inline-cancel" class="btn-secondary" style="padding:7px 10px;font-size:0.84rem;">취소</button>'
      + '</div><div id="inline-edit-msg" class="inline-edit-msg"></div></div>'
    : '';

  const pages = paginateCargoBody(c);
  const totalPages = pages.length;
  const pageIdx = Math.max(0, Math.min(totalPages - 1, Number(c._pageIdx) || 0));
  c._pageIdx = pageIdx;
  if (!c._seenPages || typeof c._seenPages !== 'object') c._seenPages = { 0: true };
  c._seenPages[pageIdx] = true;
  const unseenIdx = [];
  for (let pi = 0; pi < totalPages; pi++) { if (!c._seenPages[pi]) unseenIdx.push(pi + 1); }

  const pagerHtml = totalPages > 1
    ? '<div class="paper-pager" aria-label="편지지 쪽 넘김">'
      + '<button type="button" id="btn-page-prev" class="pager-btn" ' + (pageIdx <= 0 ? 'disabled' : '') + ' title="이전 쪽 (←)">◀</button>'
      + '<span class="pager-info">' + (pageIdx + 1) + '/' + totalPages + '쪽</span>'
      + (unseenIdx.length > 0 ? '<span class="page-unread-dot">' + unseenIdx[0] + '쪽 미열람</span>' : '')
      + '<button type="button" id="btn-page-next" class="pager-btn" ' + (pageIdx >= totalPages - 1 ? 'disabled' : '') + ' title="다음 쪽 (→)">▶</button>'
      + '</div>'
      + (pageIdx < totalPages - 1 ? '<button type="button" id="btn-page-corner" class="page-corner-fold" aria-label="다음 쪽으로 넘기기" title="접힌 모서리 클릭 — 다음 쪽으로 넘기기 (→)"></button>' : '')
    : '';

  const foldCls = c.fold === 'left-top' ? 'fold-corner-lt' : (c.fold === 'right-top' ? 'fold-corner-rt' : '');
  const mediaCls = String(c.kind || '').includes('엽서') ? ' media-postcard' : '';
  const multiCls = (totalPages > 1 ? ' is-multipage' : '') + (opts && opts.pageTurn ? ' page-turning' : '');
  const revTag = c._phase === 'after' ? '<span class="meta-chip" style="border-color:var(--stamp-deny);color:var(--stamp-deny);">개정 후</span>' : '';
  const sealTag = (s.day >= 18 && c.seal)
    ? '<span class="meta-chip badge-seal" title="정상 관인이 찍힌 공문서는 R12 면제, 위조 관인은 R08 압수">관인 서류 (R12)</span>'
    : '';
  const acrosticTag = ((s.day >= 23 || (s.day === 22 && c._phase === 'after')) && String(c.body || '').includes('\n'))
    ? '<span class="meta-chip badge-acrostic" title="형광펜(H)으로 각 행 첫 글자 세로 읽기를 확인하세요">↕ 여러 줄</span>'
    : '';
  const r15Tag = isMeasureRequired(c)
    ? (c._measured
        ? '<span class="meta-chip" style="border-color:#2ECC71;color:#167A42;font-weight:700;">✓ 측정 완료 (R15)</span>'
        : '<span class="meta-chip" style="border-color:var(--stamp-deny);color:var(--stamp-deny);font-weight:700;">측정 의무 (R15)<button id="btn-r15-quick-scan" class="r15-scan-btn" title="R15 의무 규정 준수용 신속 로그 스캔">신속 검증(' + GAME_CONFIG.R15_QUICK_SCAN_MINS + '분)</button></span>')
    : '';

  const insertsHtml = renderAttachedInsertsHtml(c, s);
  const lateCheckHtml = renderLateCheckCardHtml(c, s);
  const subDocsHtml = renderSubDocsHtml(c);
  const auxContent = subDocsHtml + insertsHtml + lateCheckHtml;
  const hasAux = !!auxContent;
  const barsHtml = renderDeskBarsHtml(c);

  const zoomCls = s._paperFlatZoom ? ' flat-zoom' : '';
  const zoomBtnHtml = '<button type="button" id="btn-paper-zoom" class="paper-zoom-btn' + (s._paperFlatZoom ? ' active' : '') + '" title="' + (s._paperFlatZoom ? '책상 위로 내려놓기 (Z)' : '편지지 정면 확대/복귀 (Z)') + '" aria-label="정면 확대">' + (s._paperFlatZoom ? '⤡' : '⤢') + '</button>';

  const paperHtml = '<div id="cargo-paper" class="cargo-paper ' + foldCls + mediaCls + multiCls + zoomCls + '">'
    + zoomBtnHtml
    + (s.stamped ? renderStampOverlay(s.stamped) : '')
    + '<div class="cargo-meta-bar">'
    + '<span class="' + mkMetaCls('kind') + '" data-cmp-side="doc" data-cmp-key="kind">종류: <strong>' + escapeHtml(c.kind) + '</strong></span>'
    + '<span class="meta-chip">매체: <strong>' + (c.format === 'printed' ? '인쇄물' : '손글씨') + '</strong></span>'
    + '<span class="' + mkMetaCls('origin') + '" data-cmp-side="doc" data-cmp-key="origin">발신: <strong>' + escapeHtml(c.origin) + '</strong></span>'
    + '<span class="' + mkMetaCls('pages') + '" data-cmp-side="doc" data-cmp-key="pages">실물: <strong>' + escapeHtml(c.pages) + '쪽</strong></span>'
    + revTag + sealTag + acrosticTag + r15Tag + '</div>'
    + '<div class="cargo-body ' + (c.format === 'printed' ? 'printed' : 'handwriting') + '">' + renderCargoBodyHtml(c, pages[pageIdx].tokens) + '</div>'
    + (pageIdx === totalPages - 1 ? renderHiddenLayerCueHtml(c, s) : '')
    + pagerHtml
    + inlineEditHtml + '</div>';

  surf.innerHTML =
    '<div class="desk-docs-wrap' + (hasAux ? ' has-aux' : '') + '">'
    + '<div class="desk-main-col">' + paperHtml + '</div>'
    + (hasAux ? '<div class="desk-aux-col">' + auxContent + '</div>' : '')
    + (barsHtml ? '<div class="desk-bars-row">' + barsHtml + '</div>' : '')
    + '</div>';

  if (isD3OverhaulActive(s)) {
    const trayEl = document.getElementById('overhaul-tray');
    const trayHandlers = {
      onJudgmentAction: recordJudgmentAction,
      spendGameMinutes,
      onBurn: handleBurnedCargo,
      onTear: handleTornHiddenLayer,
      onRefresh: () => updateWorkHUD()
    };
    renderInspectionTray(trayEl, c, trayHandlers);
    bindAttachedInserts(surf, c, {
      spendGameMinutes,
      onJudgmentAction: recordJudgmentAction,
      onRefresh: () => {
        updateWorkHUD();
        renderInspectionTray(trayEl, c, trayHandlers);
      }
    });
    bindLateCheckCard(surf, c, { onRefresh: () => updateWorkHUD() });
  }

  if (runtime.state.day >= 2) triggerFirstTimeGuide('ux_question', { targetSelector: '#btn-question' });
  bindDeskCargoEvents(surf, c);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => syncStageHomographies());
  else syncStageHomographies();
}

export function toggleCompareMode() {
  const s = runtime.state;
  if (s.day < 4 || !s.currentCargo || !s.envelopeOpened || s.stamped) return;
  s.compareMode = !s.compareMode;
  s.compareFirst = null;
  updateToolButtons();
  renderDeskCargo();
}

function handleCompareClick(side, key) {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!c || !c.decl) return;
  if (!s.compareFirst) {
    s.compareFirst = { side, key };
    SFX.nullBeep();
    renderDeskCargo();
    return;
  }
  const first = s.compareFirst;
  s.compareFirst = null;
  if (first.side === side) { s.compareFirst = { side, key }; renderDeskCargo(); return; }
  if (first.key !== key) { toast('같은 항목끼리 대조하세요.', 'warn'); renderDeskCargo(); return; }

  spendGameMinutes(GAME_CONFIG.COMPARE_TIME_MINS);
  if (String(c[key]) === String(c.decl[key])) {
    s.compareMarked[key] = 'match';
    SFX.stamp('edit');
    toast('항목이 일치합니다.');
  } else {
    s.compareMarked[key] = 'mismatch';
    c._compareFoundMismatch = true;
    SFX.warn();
    toast('신고서와 실물이 다릅니다! 아래 버튼으로 즉시 R04 압수 가능 (+₵' + GAME_CONFIG.COMPARE_MATCH_BONUS + ')', 'err');
  }
  renderDeskCargo();
}

function runR15QuickScan(c) {
  const s = runtime.state;
  if (!c || c._measured || s.measuring || s.stamped) return;
  if (s.meterBrokenUntil > s.clockMins) {
    SFX.warn();
    toast('측정기가 고장 상태입니다. 수리 후 검증하세요.', 'err');
    return;
  }
  spendGameMinutes(GAME_CONFIG.R15_QUICK_SCAN_MINS);
  s.measuring = true;
  SFX.nullBeep();
  $('meter-val-short').textContent = 'R15 스캔…';
  setTimeout(() => {
    c._measured = true;
    s.measuring = false;
    SFX.stamp('edit');
    $('meter-val-short').textContent = 'R15 ✓';
    $('meter-result').textContent = 'R15 측정 의무 기록 완료. 의심 낱말은 별도 측정하세요.';
    $('meter-result').className = 'verdict-msg under';
    renderDeskCargo();
  }, GAME_CONFIG.R15_QUICK_SCAN_MS);
}

function selectProbeWord(raw) {
  const s = runtime.state;
  s.probeWord = raw;
  advanceD1GuideOn('probe');
  if ($('meter-direct-input')) $('meter-direct-input').value = '';
  $('meter-probe').textContent = runtime.LEX.lemmaOf(raw);
  const best = findBestTargetForWord(raw, s.currentCargo);
  populateMeterTargets(best.score >= 40 ? best.target : null);
  updateToolButtons();
  renderDeskCargo();
}

function recordMeasurementMemo(s, res, targetKey) {
  if (!Array.isArray(s.memos)) s.memos = [];
  const prevIdx = s.memos.findIndex(m => m.day === s.day && m.word === res.lemma && m.target === targetKey);
  const entry = { day: s.day, word: res.lemma, target: targetKey, displayed: res.displayed, err: res.err };
  if (prevIdx === -1) {
    s.memos.unshift(entry);
    if (s.rbTab === 'memo') renderRulebook();
  } else if (res.err <= s.memos[prevIdx].err) {
    s.memos[prevIdx] = entry;
    if (s.rbTab === 'memo') renderRulebook();
  }
}

function renderMeasurementResult(s, res, { mode, isAuto, targetKey, effLVal, baseLVal }) {
  const { LEX } = runtime;
  if (s.currentCargo) {
    if (!Array.isArray(s.currentCargo._measuredPoints)) s.currentCargo._measuredPoints = [];
    const mpIdx = s.currentCargo._measuredPoints.findIndex(m => m.word === res.lemma && m.target === targetKey);
    const mpItem = { word: res.lemma, target: targetKey, displayed: res.displayed, err: res.err };
    if (mpIdx === -1) s.currentCargo._measuredPoints.push(mpItem);
    else s.currentCargo._measuredPoints[mpIdx] = mpItem;
  }
  SFX.meterResult(res.displayed);
  renderMeterDial(res, effLVal, baseLVal);
  if (isAuto) $('meter-target-label').textContent = '자동(' + targetKey + ')';

  const cls = res.min >= effLVal ? 'over' : (res.max < effLVal ? 'under' : '');
  const helper = res.min >= effLVal
    ? '범위 전체가 경계선 이상'
    : (res.max < effLVal
        ? '범위 전체가 경계선 미만'
        : (mode === 'fine'
            ? '정밀 측정으로도 가려지지 않습니다. 서연에게 물어보거나(저녁), 당신의 판단으로 찍으세요.'
            : '범위가 경계선에 걸침 (정밀 측정 권장)'));
  const autoPrefix = isAuto ? ('[' + targetKey + '] ') : '';
  let layerNote = '';
  if (res.isControlled) {
    const termId = (LEX.TERMS[targetKey] && LEX.TERMS[targetKey].id) ? LEX.TERMS[targetKey].id : targetKey;
    layerNote = '<div class="layer-world">이 낱말은 통제 어휘입니다 (' + escapeHtml(termId) + ')</div>';
  } else if (!res.inRegistry) {
    layerNote = '<div class="layer-world">표준 대장에 없는 말입니다</div>';
  }
  if (res.estimated) {
    layerNote += '<div class="layer-sys">측정기가 이 낱말을 모릅니다. 잠정값으로 처리합니다 (추정치)</div>';
  }
  $('meter-val-short').textContent = res.displayed + ' ±' + res.err + (res.estimated ? ' (추정치)' : '');
  $('meter-result').innerHTML = escapeHtml(autoPrefix + helper + (res.senseNote || '')) + layerNote;
  $('meter-result').className = 'verdict-msg ' + cls;
}

export function runMeasurement(mode, overrideWord) {
  const { LEX, state: s } = runtime;
  if (!isMeterUnlocked()) {
    SFX.nullBeep();
    toast('측정기는 첫 화물을 받은 뒤에 사용할 수 있습니다.', 'warn');
    return;
  }
  advanceD1GuideOn('measure', mode);
  if (s.measuring) return;
  if (s.meterBrokenUntil > s.clockMins) {
    SFX.warn();
    toast('측정기가 고장 상태입니다. 수리 버튼을 누르거나 복구를 기다리세요.', 'err');
    return;
  }
  const word = (overrideWord && String(overrideWord).trim()) || $('meter-direct-input').value.trim() || s.probeWord;
  if (!word) { toast('본문에서 낱말을 클릭하거나 직접 입력칸에 단어를 치세요.', 'warn'); return; }
  recordJudgmentAction();

  const rank = rankOf(s.rating);
  const freeMeasure = (rank.freeMeasures - (s.rankFreeMeasuresUsed || 0)) > 0;
  if (isLinguistActive() && !freeMeasure && s.dayMeasureUsed >= s.dayMeasureQuota) {
    SFX.warn();
    toast('언어학자 모드: 오늘의 측정기 연산 할당(' + s.dayMeasureQuota + '회)을 모두 사용했습니다!', 'err');
    return;
  }

  const isAuto = s.meterTarget === 'AUTO';
  const targetKey = isAuto ? findBestTargetForWord(word, s.currentCargo).target : (s.meterTarget || '자유');
  const spec = getMeterSpec(s.meterLv);
  let cost = mode === 'fine' ? spec.fineCost : spec.fastCost;
  if (rank.discountMins > 0) cost = Math.max(1, cost - rank.discountMins);
  if (freeMeasure) {
    cost = 0;
    s.rankFreeMeasuresUsed = (s.rankFreeMeasuresUsed || 0) + 1;
    toast('「' + rank.name + '」 특전: 측정 무료 (' + s.rankFreeMeasuresUsed + '/' + rank.freeMeasures + '회 사용)');
  }
  if (isLinguistActive() && !freeMeasure) { s.dayMeasureUsed++; updateWorkHUD(); }
  if (s.currentCargo) {
    const was = s.currentCargo._measured;
    s.currentCargo._measured = true;
    if (!was && isMeasureRequired(s.currentCargo)) renderDeskCargo();
  }

  const origin = s.currentCargo ? s.currentCargo.origin : '제1구역';
  const ph = s.currentCargo ? cargoPhase(s.currentCargo) : currentPhase();
  const effLVal = LEX.effL(targetKey, s.day, ph, origin);
  const baseLVal = LEX.baseL(targetKey, s.day, ph);

  spendGameMinutes(cost);
  s.measuring = true;
  $('btn-measure-fast').disabled = true;
  $('btn-measure-fine').disabled = true;
  $('meter-val-short').textContent = '측정 중…';
  $('meter-result').textContent = isAuto ? ('최고 위험 통제어 탐색 중 (→ ' + targetKey + ')…') : '유사도 계산 중…';
  $('meter-result').className = 'verdict-msg';
  SFX.nullBeep();

  if (runtime.timers.measure) clearTimeout(runtime.timers.measure);
  runtime.timers.measure = setTimeout(() => {
    const res = getMeasuredValue(word, targetKey, mode);
    res.resolvedTarget = targetKey;
    renderMeasurementResult(s, res, { mode, isAuto, targetKey, effLVal, baseLVal });
    try {
      recordMeasurementMemo(s, res, targetKey);
    } finally {
      s.measuring = false;
      $('btn-measure-fast').disabled = false;
      $('btn-measure-fine').disabled = false;
    }
  }, spec.delayMs);
}

// --- Shared Judgement Helpers (eliminates duplication across pass/deny/edit/redact) ---

export function checkInspectorStickyNote() {
  const s = runtime.state;
  if (INSPECTOR_DAYS_SET.has(s.day) && s.stickyOpen && !s.stickyCaughtToday) {
    s.stickyCaughtToday = true;
    SFX.warn();
    addWarning('감찰관에게 책상 포스트잇 적발');
    applySuspicion(s, 5);
    toast('감찰관 고윤: "심사관 책상에 비인가 메모가 붙어 있군요." (경고 · 의심 상승)', 'err');
  }
}

function checkR15Compliance(c) {
  if (isMeasureRequired(c) && !c._measured) {
    addWarning('R15 측정 의무 위반 (의무 화물 미측정)');
  }
}

function checkExpressBonus(c) {
  const s = runtime.state;
  if (PRESSURE_DAYS.has(s.day) && c.express && (s.clockMins - (c._openedAt || 0)) <= GAME_CONFIG.EXPRESS_TIME_LIMIT_MINS) {
    s.dayBonus += GAME_CONFIG.EXPRESS_BONUS;
    toast('급행 화물 신속 처리 보너스 +₵' + GAME_CONFIG.EXPRESS_BONUS);
  }
}

function checkD9BribeClawback(c, actionLabel) {
  const s = runtime.state;
  if (s.day === 9 && s.flags['#3'] === '수락' && (c.id === 'D9-4' || c.id === 'D9-5')) {
    s.credits = Math.max(0, s.credits - GAME_CONFIG.D9_BRIBE_CLAWBACK);
    toast('두더지: "약속을 어기고 ' + actionLabel + '하다니. 절반은 돌려받겠소." (-₵' + GAME_CONFIG.D9_BRIBE_CLAWBACK + ')', 'warn');
  }
}

function queueNightAudit(cargo, violations) {
  const s = runtime.state;
  let p = runtime.ENGINE.auditP(cargo, s.day, violations, cargo._eval);
  if (s.dayAuditQueue.length >= 1 || s.rating < 50) p = Math.min(0.95, p + 0.10);
  // 14차 P2-4: 국장 순찰 강화일(D17)은 야간 감사 확률 +10%p (아침 공문에 예고).
  if (PATROL_DAYS_SET.has(s.day)) p = Math.min(0.95, p + PATROL_AUDIT_BONUS);
  const detected = p >= 1 ? true : deterministicRoll(cargo.id + '|audit', Math.round(p * 100));
  const maxGrade = Math.min(...violations.map(v => v.grade || 3));
  s.dayAuditQueue.push({ cargo, grade: maxGrade, p, detected });
}

function recordCargoFlags(cargo, code, editCtx = {}) {
  if (!cargo) return;
  const s = runtime.state;
  const normCode = (code && code.startsWith('EDIT_')) ? 'EDIT' : (code === 'DENY_REPORT' ? 'DENY' : code);
  s.flags[cargo.id] = normCode;
  if (cargo.id === 'D3-5') {
    // 20차: 부정 수정(EDIT_BAD)은 자동압수이므로 'DENY'로 기록한다. 'EDIT'로 남기면
    // D4 헤드라인·엔딩 콜백·D18 저녁 내용이 압수된 편지를 '고쳐 보낸 편지'로 다루게 된다.
    // 성공한 수정일 때만 실제 대체어를 함께 저장한다.
    s.flags['D3.하준'] = (code === 'EDIT_BAD') ? 'DENY' : normCode;
    if (code !== 'EDIT_BAD' && (editCtx.v || editCtx.vLemma)) s.flags['D3.하준대체어'] = editCtx.v || editCtx.vLemma;
  }
  if (cargo.id === 'D17-8') s.flags['D17.솔'] = normCode;
  if (cargo.id === 'D16-6') s.flags['D16.금순'] = normCode;
  // 18차 §3-1 #2: D3-5 하준 편지 처리 후 서연 답장 — D2 아침 쪽지의 회수.
  // D2 쪽지를 받은 플레이어에게는 "부탁한 그 편지"의 답장이 되고, 날짜 점프로 D2를
  // 건넌 플레이어에게도 답장 자체는 통한다("그 편지, 고마워" — 서연이 챙기는 편지).
  // 그래서 D2 쪽지 수신 여부를 조건으로 달지 않는다. 수정/압수만 답장이 있다
  // (통과는 보고서에 정의된 답장이 없다). 1회만 보낸다.
  // 22차 B안: 답장은 기록된 D3.하준 플래그를 기준으로 보낸다. normCode는 EDIT_BAD를
  // 'EDIT'으로 접어서 압수된 편지에도 "엄마가 읽을 수 있게 됐어" 답장이 나가던 버그가 있었다.
  // 플래그는 위에서 EDIT_BAD면 'DENY'로 이미 기록돼 있다.
  if (cargo.id === 'D3-5') maybeSendSeoyeonHajunReply(s.flags['D3.하준']);
  if (!cargo.setFlags) return;

  const applyMap = (map) => {
    for (const [fk, spec] of Object.entries(map)) {
      if (typeof spec === 'string') {
        if (spec === 'stamp') {
          s.flags[fk] = normCode;
        } else if (spec.startsWith('EDIT→') && (code === 'EDIT' || code.startsWith('EDIT_')) && code !== 'EDIT_BAD') {
          s.flags[fk] = spec.includes('표제') ? (editCtx.vLemma || editCtx.v || '') : (editCtx.v || '');
        }
      } else if (spec && typeof spec === 'object') {
        const val = spec[code] !== undefined
          ? spec[code]
          : (code === 'DENY_REPORT' || code === 'REDACT' ? spec['DENY'] : (code.startsWith('EDIT_') && code !== 'EDIT_BAD' ? spec['EDIT'] : undefined));
        if (val !== undefined) {
          s.flags[fk] = (typeof val === 'number' && fk.startsWith('rel.'))
            ? (Number(s.flags[fk]) || 0) + val
            : val;
        }
      }
    }
  };
  if (cargo.setFlags.onStamp) applyMap(cargo.setFlags.onStamp);
  if (cargo.setFlags.onSettle) {
    if (code === 'PASS') s.dayPendingSettleFlags.push({ cargo, map: cargo.setFlags.onSettle, editCtx });
    else applyMap(cargo.setFlags.onSettle);
  }
}

// --- Edit Stamp ---

export function toggleEditMode() {
  const s = runtime.state;
  const c = s.currentCargo;
  // 수정 도장은 D3부터 — 단 D1 튜토리얼 3번 화물에서는 예외적으로 열린다.
  if ((s.day < 3 && !(s.day === 1 && c && c.tutorialEdit)) || !c || !s.envelopeOpened || s.stamped || s.dilemmaOpen) return;
  if (s.editMode && Object.keys(c.edits || {}).length > 0 && !s.activeEditWord) {
    commitEditStamp();
    return;
  }
  const isD30Final = isD30FinalCargo(c);
  if (s.day <= 7 && c.kind !== '개인 서신' && !c.editable) {
    SFX.warn(); toast('이 화물은 수정할 수 없습니다. (개인 서신 및 허용 화물만 수정 가능)', 'warn'); return;
  }
  if (s.day >= 8 && !isD30Final && (c.kind === '공문서' || c.seal)) {
    SFX.warn(); toast('공문서·관인 화물은 수정할 수 없습니다.', 'warn'); return;
  }
  if (s.day >= GAME_CONFIG.EDIT_LIMIT_DAY && !isD30Final && s.dayEditsUsed >= GAME_CONFIG.EDIT_DAILY_LIMIT) {
    SFX.warn(); toast('오늘 수정 한도(' + GAME_CONFIG.EDIT_DAILY_LIMIT + '건)를 모두 사용했습니다.', 'warn'); return;
  }
  const ev = c._eval || evaluateCargoDisplay(c, cargoPhase(c));
  if (ev.violations.some(v => v.uneditable)) {
    spendGameMinutes(GAME_CONFIG.EDIT_TIME_MINS);
    SFX.warn(); toast('이 화물에는 수정 도장을 쓸 수 없습니다.', 'warn'); return;
  }
  s.editMode = !s.editMode;
  if (s.editMode) { s.redactMode = false; advanceD1GuideOn('edit-on'); }
  s.activeEditWord = null;
  if (s.editMode) toast('본문에서 고칠 낱말을 클릭하세요.');
  updateToolButtons();
  renderDeskCargo();
}

function openInlineEditor(tid, raw) {
  runtime.state.activeEditWord = { tid, raw };
  renderDeskCargo();
}

function checkIllegalReplacement(vLemma, maskedHit, c, ev, ph) {
  const { LEX, ENGINE, state: s } = runtime;
  if (maskedHit) return '암호/초성 금지 (' + maskedHit + ')';
  const activeTerms = ENGINE.termsFor(c, s.day, ph);
  const permitValid = ev.permit && ev.permit.has && !ev.permit.forged && s.day >= ENGINE.RULE_DAY.R05;
  for (const t of activeTerms) {
    if (t === '감정어' && permitValid) continue;
    if (t === '감정어' && LEX.TERMS[vLemma] && LEX.isActive(vLemma, s.day, ph)) continue;
    const isMem = t === '감정어'
      ? LEX.emotionMembers(s.day, ph).includes(vLemma)
      : (vLemma === t || (LEX.TERMS[t].members && LEX.TERMS[t].members.includes(vLemma)) || LEX.COMPOUND[vLemma] === t);
    const F = isMem ? 100 : Math.min(99, LEX.trueSim(vLemma, t).v + getDriftPenalty(vLemma));
    const L = LEX.effL(t, s.day, ph, c.origin);
    if (isMem || F >= L) return t + (isMem ? ' 목록 어휘 자체' : (' 유사도 ' + F + ' ≥ 경계 ' + L));
  }
  return false;
}

function submitInlineEdit(inputVal, opts) {
  const { LEX, LOCALE, state: s } = runtime;
  const rawInput = (inputVal || '').trim();
  if (!rawInput) return;

  const vLemma = normalizeUserKorean(rawInput);
  const msgEl = $('inline-edit-msg');
  const maskedHit = LOCALE ? LOCALE.matchMaskedTerm(rawInput, s.day) : null;
  if (!maskedHit && !isValidOpenKoreanWord(rawInput)) {
    SFX.nullBeep();
    // (5.4) 두 층 구분 — 여기는 입력 형식 문제(시스템 층)만 나온다.
    // 잘 만든 한국어 낱말은 대장에 없어도 수정어로 받아들인다(열린 어휘 설계) — 그런 낱말은
    // '미리 측정'에서 추정치로 표시되므로, 여기서 '대장에 없는 말'로 거절하지 않는다.
    if (msgEl) msgEl.textContent = '"' + rawInput + '" — 올바른 한국어 낱말(완성형 한글 2글자 이상)을 입력하세요. (시간 소모 없음)';
    return;
  }

  const c = s.currentCargo;
  const ph = cargoPhase(c);
  const ev = c._eval || evaluateCargoDisplay(c, ph);
  const origRaw = s.activeEditWord.raw;
  const origLemma = LEX.lemmaOf(origRaw);
  const vEv = ev.violations.find(v => v.word === origRaw || v.lemma === origLemma || LEX.lemmaOf(v.word) === origLemma);
  const vMeta = findViolationMeta(c, origRaw, origLemma);
  const targetKey = vEv ? vEv.target : (vMeta ? vMeta.target : '자유');

  // 15차 P3-7: 경계선에 걸치는 수정은 확정 전에 한 번 더 묻는다.
  // 미리 측정에서 "범위가 경계선에 걸침"이 뜬 대체어를 그대로 확정하면 자동 압수되는데,
  // 경고 문구가 작아 무시되기 쉬웠다. 취소하면 시간도 안 쓰고 편집기가 그대로 남아
  // 정밀 측정으로 다시 확인할 수 있다. (전체가 경계선 위인 불법 수정은 기존대로 즉시 적발.)
  if (!opts || !opts.force) {
    try {
      const measured = getMeasuredValue(rawInput, targetKey, 'fast');
      const effLVal = LEX.effL(targetKey, s.day, ph, c.origin || '제1구역');
      if (measured && isBoundaryStraddle(measured.min, measured.max, effLVal)) {
        void confirmModal({
          title: '경계선 경고',
          body: '「' + escapeHtml(rawInput) + '」의 측정 구간이 경계선에 걸칩니다. 정밀 측정으로 먼저 확인하는 것이 안전합니다.<br>그래도 이대로 수정하면 자동 압수될 수 있습니다. 그래도 수정하시겠습니까?',
          okLabel: '그래도 수정',
          cancelLabel: '취소',
          danger: true
        }).then(ok => { if (ok) submitInlineEdit(rawInput, { force: true }); });
        return;
      }
    } catch (e) { /* 측정 실패 시 기존 흐름대로 진행 */ }
  }

  spendGameMinutes(GAME_CONFIG.EDIT_TIME_MINS);

  const illegal = checkIllegalReplacement(vLemma, maskedHit, c, ev, ph);
  if (illegal) {
    checkInspectorStickyNote();
    SFX.warn();
    const grade = vEv ? vEv.grade : 1;
    addWarning('부정 수정 적발');
    applySuspicion(s, grade === 1 ? 12 : (grade === 2 ? 8 : 5));
    resetInteractionModes();
    s.dayProcessed++;
    s.dayInstantCaught++;
    s.dayReviewLog.push({ visitor: c.visitor, action: '수정 실패(자동압수)', expected: ev.violations.map(v => v.rule + ':' + v.word).join(', ') || '적법', ok: false });
    s.stamped = { type: 'deny', summary: '⚠ 부정 수정 즉시 적발 (' + illegal + ') — 자동 압수 (경고)' };
    const reactText = deterministicPick(c.id + '|edit_bad', (c.react && c.react.EDIT_BAD) || ['그 말도 걸리는군요… 할 수 없죠.']);
    $('visitor-portrait').innerHTML = renderPortraitSVG(c.charId, 'sad');
    $('visitor-speech').textContent = '"' + renderTemplate(reactText, { v: rawInput, vLemma, w: origRaw, wLemma: origLemma }) + '"';
    recordCargoFlags(c, 'EDIT_BAD', { v: rawInput, vLemma });
    showD1StepFeedback(c, 'edit-bad');
    maybeShowD12RecallNote(c);
    maybeShowFirstRuleFeedback(c);
    updateWorkHUD();
    updateToolButtons();
    renderDeskCargo();
    return;
  }

  const O = computeO(origLemma, vLemma, targetKey, s.day, ph);
  const oStar = (vMeta && vMeta.oStar) ? vMeta.oStar : 70;
  const P = Math.min(100, Math.round((100 * O) / oStar));
  const surface = buildEditedTokenSurface(origRaw, rawInput, vLemma, vMeta);

  c.edits[s.activeEditWord.tid] = { orig: origRaw, origLemma, replacement: rawInput, vLemma, surface, P };
  const parts = c.body.split(/(\s+)/);
  let tIdx = 0;
  parts.forEach(p => {
    if (/^\s+$/.test(p)) return;
    if (tIdx !== s.activeEditWord.tid && !c.edits[tIdx] && LEX.lemmaOf(p) === origLemma && vEv) {
      const otherMeta = findViolationMeta(c, p, origLemma);
      c.edits[tIdx] = { orig: p, origLemma, replacement: rawInput, vLemma, surface: buildEditedTokenSurface(p, rawInput, vLemma, otherMeta), P };
    }
    tIdx++;
  });

  SFX.stamp('edit');
  s.activeEditWord = null;
  advanceD1GuideOn('edit-done');
  renderDeskCargo();
}

// 21차: 복원 파동 — 서류에서 금빛 입자가 피어올라 창문 전광판으로 날아간다. 작업 흐름을 막지 않는다.
// 23차: 낮에는 입자만 남기고, 단어 점등은 퇴근길 전광판(playCommuteBillboard)으로 옮겼다.
// 전광판 스트립은 기본 광고만 보여준다.
function showRestoreRipple() {
  const board = $('billboard');
  if (!board) return;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return;
  const paper = document.querySelector('.cargo-paper');
  const target = board.getBoundingClientRect();
  if (!paper || !target || target.width === 0) return;
  const from = paper.getBoundingClientRect();
  const sx = from.left + from.width / 2;
  const sy = from.top + Math.min(90, from.height * 0.4);
  const tx = target.left + target.width / 2;
  const ty = target.top + target.height / 2;
  for (let i = 0; i < 14; i++) {
    const p = document.createElement('span');
    p.className = 'fx-particle';
    p.style.left = sx + 'px';
    p.style.top = sy + 'px';
    document.body.appendChild(p);
    const dx = (Math.random() - 0.5) * 90;
    const arc = -60 - Math.random() * 90;
    const anim = p.animate([
      { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      { transform: 'translate(' + ((tx - sx) / 2 + dx) + 'px, ' + ((ty - sy) / 2 + arc) + 'px) scale(0.9)', opacity: 1, offset: 0.55 },
      { transform: 'translate(' + (tx - sx) + 'px, ' + (ty - sy) + 'px) scale(0.4)', opacity: 0 }
    ], { duration: 950 + Math.random() * 550, easing: 'cubic-bezier(0.22, 0.8, 0.35, 1)' });
    anim.onfinish = () => p.remove();
  }
}

function commitEditStamp() {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!c || s.stamped) return;
  // 18차 §3-1 #3: D3-5 하준 편지는 수정 도장 확정 전에 한 번 멈춰 확인한다.
  if (hajunDilemmaPending()) { askHajunDilemma(() => commitEditStamp()); return; }
  const editList = Object.values(c.edits);
  const avgP = Math.round(editList.reduce((a, b) => a + b.P, 0) / editList.length);
  const bonus = Math.floor(avgP / 25);
  const ph = cargoPhase(c);
  const ev = c._eval || evaluateCargoDisplay(c, ph);

  const editedBody = buildTransformedBody(c.body, c.edits, 'edit');
  const unresolved = evaluateCargoDisplay(Object.assign({}, c, { body: editedBody }), ph).violations || [];

  if (isD30FinalCargo(c) && s.d30Editing) {
    if (unresolved.length > 0) {
      SFX.warn();
      toast('사전 본문에 아직 해결되지 않은 위반 낱말이 ' + unresolved.length + '건 남았습니다. 모두 수정해 주세요.', 'warn');
      return;
    }
    s.editPs.push(avgP);
    if (avgP >= 80) s.E++;
    triggerD30Ending('D');
    return;
  }

  checkInspectorStickyNote();
  checkR15Compliance(c);
  checkExpressBonus(c);

  SFX.stampSlam('edit');
  applyIntakeTimeIfOverhaul();
  recordJudgmentAction();
  applyHiddenLayerOutcome(c, 'delivered', s);
  const stampPos = consumeStampPos(c);
  resetInteractionModes();
  s.dayEditsUsed++;
  s.dayProcessed++;

  const firstEdit = editList[0];
  const editCtx = { v: firstEdit.replacement, vLemma: firstEdit.vLemma, w: firstEdit.orig, wLemma: firstEdit.origLemma };
  if (c.id === 'D5-3') {
    const editedLine = editedBody.split('\n').find(ln => ln.includes(firstEdit.surface)) || editedBody.split('\n')[0];
    if (editedLine) s.flags['D5-3.v.줄'] = editedLine.trim();
  }

  if (ev.violations.length === 0) {
    if (deterministicRoll(c.id + '|complaint', 50)) s.dayComplaints.push(c.visitor + ': 부당 수정 민원');
  } else if (unresolved.length > 0) {
    queueNightAudit(c, unresolved);
  } else {
    s.dayBonus += bonus;
    editList.forEach(ed => {
      if (!s.driftWords) s.driftWords = {};
      const dRec = s.driftWords[ed.vLemma] || { count: 0, firstDay: s.day };
      dRec.count++;
      s.driftWords[ed.vLemma] = dRec;
      if (dRec.count === GAME_CONFIG.DRIFT_ABUSE_COUNT) {
        $('null-slit').innerHTML = '<span class="null-tag">NULL</span>비정상 확산 감지: 「' + escapeHtml(ed.vLemma) + '」 3회 누적 — 감시 보정(+' + GAME_CONFIG.DRIFT_PENALTY + ')이 적용됩니다.';
        addWarning('언어 전염 남용 감지 («' + ed.vLemma + '» 3회 누적)');
        toast('⚠ NULL 경고: 「' + ed.vLemma + '」 남용 적발! 경고 + 경계 압박(+' + GAME_CONFIG.DRIFT_PENALTY + ') 적용', 'err');
      }
    });
    if (c.memory) {
      s.editPs.push(avgP);
      if (avgP >= 80) {
        s.E++;
        s.dayRestorations.push({ type: 'E', cargo: c, editWord: firstEdit.replacement, editLemma: firstEdit.vLemma });
        if (c.resistance) s.T = Math.min(100, s.T + 1);
        // 21차: 복원 파동 — 신문·라디오가 오늘 되살린 말을 인용한다.
        // 23차: 낮에는 금빛 입자만 날리고, 단어 점등은 퇴근길 전광판으로 옮겼다.
        const restoreWord = firstEdit.vLemma || firstEdit.replacement;
        s.flags['최근복원어'] = restoreWord;
        s.flags['최근복원일'] = s.day;
        showRestoreRipple();
        renderDeskKeepsakes();
      }
    }
  }

  const band = avgP >= 80 ? 'EDIT_HI' : (avgP >= 50 ? 'EDIT_MID' : 'EDIT_LO');
  const reactLine = (c.reactByWord && (c.reactByWord[firstEdit.vLemma] || c.reactByWord[firstEdit.replacement]))
    || deterministicPick(c.id + '|' + band, (c.react && c.react[band]) || (c.react && c.react.PASS) || ['고맙습니다.']);

  recordCargoFlags(c, band, editCtx);
  const editedP100 = ev.violations.length > 0 && unresolved.length === 0 && editList.some(ed => ed && ed.P >= 100);
  evaluateAchievements('cargo', { state: s, cargo: c, action: 'EDIT', editedViolationWithP100: editedP100 });
  const memNote = c.memory
    ? (avgP >= 80 ? ' (기억 화물 · 은유 복원 확정)' : ' (기억 화물 · 보존율 80% 미만)')
    : ' (일반 화물 · 기억 화물만 복원 사전에 등재)';
  s.stamped = { type: 'edit', summary: '수정 완료 (보존율 ' + avgP + '%)' + memNote, pos: stampPos };
  s.dayReviewLog.push({ visitor: c.visitor, action: '수정(' + avgP + '%)', expected: ev.violations.length ? ev.violations.map(v => v.rule + ':' + v.word).join(', ') : '적법(통과)', ok: ev.violations.length > 0 && unresolved.length === 0 });
  const editSpeech = renderTemplate(reactLine, editCtx);
  setVisitorPortrait(c.charId, avgP >= 55 ? 'relieved' : 'angry', { cargo: c });
  $('visitor-speech').textContent = '"' + editSpeech + '"';
  showD1StepFeedback(c, 'edit', { P: avgP, v: firstEdit.replacement });
  updateWorkHUD();
  updateToolButtons();
  renderDeskCargo();
  bouncePaper();
  maybeShowStoryNote(c);
  maybeShowD12RecallNote(c);
  maybeShowFirstRuleFeedback(c);
  scheduleQuickFlowAdvance(c);
}

// --- Redact Stamp ---

function toggleRedactWord(tid, raw) {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!c || s.stamped) return;
  if (c.edits[tid] && c.edits[tid].redacted) {
    delete c.edits[tid];
    SFX.paper();
  } else {
    c.edits[tid] = { orig: raw, origLemma: runtime.LEX.lemmaOf(raw), replacement: '███', vLemma: '███', surface: '███', P: 0, redacted: true };
    SFX.stamp('deny');
  }
  renderDeskCargo();
}

export function stampRedact() {
  const s = runtime.state;
  const c = s.currentCargo;
  if (s.day < 3 || !c || !s.envelopeOpened || s.stamped || s.dilemmaOpen) return;
  if (isD30FinalCargo(c)) { toast('최종 화물 「사전」은 위 선택 버튼(A/B/C/D)으로 결정하세요.', 'warn'); return; }
  if (c.kind === '공문서' || c.seal) { SFX.warn(); toast('공문서·관인 화물은 먹칠할 수 없습니다.', 'warn'); return; }

  const ev = c._eval || evaluateCargoDisplay(c, cargoPhase(c));
  if (ev.violations.some(v => v.uneditable || v.rule === 'R04' || v.rule === 'R08')) {
    SFX.warn(); toast('서류·허가증·관인 위반은 먹칠로 가릴 수 없습니다. 압수(2) 도장을 사용하세요.', 'warn'); return;
  }
  const redactedCount = Object.values(c.edits).filter(e => e && e.redacted).length;
  if (s.redactMode && redactedCount > 0) { commitRedactStamp(); return; }

  s.redactMode = !s.redactMode;
  if (s.redactMode) {
    s.editMode = false;
    s.compareMode = false;
    s.activeEditWord = null;
    toast('먹칠 모드: 본문에서 검열할 낱말을 직접 클릭한 뒤 확정하세요. (낱말당 ' + GAME_CONFIG.REDACT_MINS_PER_WORD + '분 · 수당 ₵' + GAME_CONFIG.PROC_PAY_REDACT + ')');
  }
  updateToolButtons();
  renderDeskCargo();
}

// 먹칠 모드 취소 — 이번 모드에서 임시로 먹칠한 낱말을 모두 되돌리고 화면을 다시 그린다.
export function cancelRedactMode() {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!s.redactMode) return;
  let restored = 0;
  if (c && c.edits) {
    Object.keys(c.edits).forEach(tid => {
      if (c.edits[tid] && c.edits[tid].redacted) { delete c.edits[tid]; restored++; }
    });
  }
  s.redactMode = false;
  SFX.paper();
  toast(restored > 0
    ? '먹칠 모드를 취소했습니다. (임시 먹칠 ' + restored + '건 되돌림)'
    : '먹칠 모드를 취소했습니다.');
  updateToolButtons();
  renderDeskCargo();
}

function commitRedactStamp() {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!c || !s.envelopeOpened || s.stamped || s.dilemmaOpen || isD30FinalCargo(c)) return;
  // 18차 §3-1 #3: D3-5 하준 편지는 먹칠 도장 확정 전에 한 번 멈춰 확인한다.
  if (hajunDilemmaPending()) { askHajunDilemma(() => commitRedactStamp()); return; }
  const redactedEntries = Object.entries(c.edits).filter(([, e]) => e && e.redacted);
  if (redactedEntries.length === 0) { SFX.warn(); toast('먼저 본문에서 먹칠할 낱말을 클릭하세요.', 'warn'); return; }

  checkInspectorStickyNote();
  checkR15Compliance(c);
  spendGameMinutes(redactedEntries.length * GAME_CONFIG.REDACT_MINS_PER_WORD);
  SFX.stampSlam('deny');
  applyIntakeTimeIfOverhaul();
  recordJudgmentAction();
  applyHiddenLayerOutcome(c, 'delivered', s);
  const stampPos = consumeStampPos(c);
  resetInteractionModes();

  const ph = cargoPhase(c);
  const ev = c._eval || evaluateCargoDisplay(c, ph);
  const redactedBody = buildTransformedBody(c.body, c.edits, 'redact');
  const remainingViols = evaluateCargoDisplay(Object.assign({}, c, { body: redactedBody }), ph).violations || [];

  checkD9BribeClawback(c, '먹칠');
  s.dayProcessed++;
  s.dayRedactedCount++;

  if (ev.violations.length === 0) {
    s.dayComplaints.push(c.visitor + ' — 적법 화물 불필요 먹칠 훼손');
    s.dayReviewLog.push({ visitor: c.visitor, action: '먹칠(오판)', expected: '적법 통과', ok: false });
    s.stamped = { type: 'redact', summary: '먹칠 검열 완료 (+₵2 · 적법 화물 훼손 민원 가능)', pos: stampPos };
    $('visitor-speech').textContent = '"아니, 아무 문제도 없는 편지에 왜 까만 먹칠을 하신 거예요?!"';
  } else if (remainingViols.length > 0) {
    const scanHit = c.format === 'printed' && remainingViols.some(v => v.rule === 'R01');
    s.dayReviewLog.push({ visitor: c.visitor, action: '먹칠(누락)', expected: ev.violations.map(v => v.rule + ':' + v.word).join(', '), ok: false });
    if (scanHit) {
      s.dayInstantCaught++;
      SFX.warn();
      addWarning('인쇄물 먹칠 누락 — 게이트 스캐너 즉시 적발');
      const appliedS = applySuspicion(s, 12);
      s.stamped = { type: 'redact', summary: '먹칠 누락 적발! (경고 · 의심 +' + appliedS + ')', pos: stampPos };
      $('visitor-speech').textContent = '"어… 경보가 울리네요? 지워지지 않은 말이 남았나 봐요."';
    } else {
      queueNightAudit(c, remainingViols);
      s.stamped = { type: 'redact', summary: '먹칠 검열 완료 (+₵2 · 일부 위반 미처리)', pos: stampPos };
      $('visitor-speech').textContent = '"…중요한 말이 까맣게 지워졌네요. 그래도 전해 주시니 고맙습니다."';
    }
  } else {
    if (c.resistance) s.T = Math.max(0, s.T - 2);
    s.dayReviewLog.push({ visitor: c.visitor, action: '먹칠(삭제)', expected: ev.violations.map(v => v.rule + ':' + v.word).join(', '), ok: true });
    s.stamped = { type: 'redact', summary: redactSafeSummary(!!c.resistance), pos: stampPos };
    $('visitor-speech').textContent = '"…중요한 말이 까맣게 지워졌네요. 그래도 편지는 전해 주시니 고맙습니다."';
  }

  setVisitorPortrait(c.charId, 'angry', { cargo: c });
  recordCargoFlags(c, 'REDACT');
  evaluateAchievements('cargo', { state: s, cargo: c, action: 'REDACT' });
  updateWorkHUD();
  updateToolButtons();
  renderDeskCargo();
  bouncePaper();
  maybeShowStoryNote(c);
  maybeShowD12RecallNote(c);
  maybeShowFirstRuleFeedback(c);
  scheduleQuickFlowAdvance(c);
}

// --- Pass & Deny Stamps ---

export function stampPass() {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!c || !s.envelopeOpened || s.stamped || s.dilemmaOpen) return;
  // 18차 §3-1 #3: D3-5 하준 편지는 도장 전에 한 번 멈춰 확인한다.
  if (hajunDilemmaPending()) { askHajunDilemma(() => stampPass()); return; }
  if (isD30FinalCargo(c)) { toast('최종 화물 「사전」은 위 선택 버튼(A/B/C/D)으로 결정하세요.', 'warn'); return; }
  if (Object.keys(c.edits).length > 0) c.edits = {};
  disarmUvTool();
  resetInteractionModes();
  SFX.stampSlam('pass');
  applyIntakeTimeIfOverhaul();
  recordJudgmentAction();
  const stampPos = consumeStampPos(c);

  const ph = cargoPhase(c);
  const ev = c._eval || evaluateCargoDisplay(c, ph);

  checkInspectorStickyNote();
  checkR15Compliance(c);
  if (INSPECTOR_DAYS_SET.has(s.day) && !c._measured && ev.violations.some(v => v.grade === 1)) {
    toast('감찰관 고윤: "1등급 의심 화물을 측정도 없이 넘겼군요." (주의)', 'warn');
  }
  checkExpressBonus(c);
  applyHiddenLayerOutcome(c, 'delivered', s);
  s.dayProcessed++;

  if (ev.violations.length === 0) {
    s.stamped = { type: 'pass', summary: '통과 도장을 찍었습니다.', pos: stampPos };
    s.dayReviewLog.push({ visitor: c.visitor, action: '통과', expected: '적법(통과)', ok: true });
    const reactLine = deterministicPick(c.id + '|pass', (c.react && c.react.PASS) || [c.reactPass || '감사합니다.']);
    setVisitorPortrait(c.charId, 'relieved', { cargo: c });
    $('visitor-speech').textContent = '"' + renderTemplate(reactLine) + '"';
    recordCargoFlags(c, 'PASS');
  } else if (c.format === 'printed' && ev.violations.some(v => v.rule === 'R01')) {
    SFX.warn();
    addWarning('게이트 스캐너 적발');
    applySuspicion(s, 12);
    s.dayInstantCaught++;
    s.dayReviewLog.push({ visitor: c.visitor, action: '통과(스캐너 적발)', expected: ev.violations.map(v => v.rule + ':' + v.word).join(', '), ok: false });
    s.stamped = { type: 'pass', summary: '⚠ 게이트 스캐너 경보! (경고)', pos: stampPos };
    const scanLine = deterministicPick(c.id + '|scan', (c.react && c.react.SCAN) || ['어, 경보가 울리네요?']);
    setVisitorPortrait(c.charId, 'angry', { cargo: c });
    $('visitor-speech').textContent = '"' + renderTemplate(scanLine) + '"';
    recordCargoFlags(c, 'CAUGHT');
  } else {
    queueNightAudit(c, ev.violations);
    s.dayReviewLog.push({ visitor: c.visitor, action: '통과', expected: ev.violations.map(v => v.rule + ':' + v.word).join(', '), ok: false });
    s.stamped = { type: 'pass', summary: '통과 도장을 찍었습니다.', pos: stampPos };
    const reactLine = deterministicPick(c.id + '|pass', (c.react && c.react.PASS) || [c.reactPass || '감사합니다.']);
    setVisitorPortrait(c.charId, 'relieved', { cargo: c });
    $('visitor-speech').textContent = '"' + renderTemplate(reactLine) + '"';
    recordCargoFlags(c, 'PASS');
  }

  showD1StepFeedback(c, 'pass');
  evaluateAchievements('cargo', { state: s, cargo: c, action: 'PASS' });
  updateWorkHUD();
  updateToolButtons();
  renderDeskCargo();
  bouncePaper();
  maybeShowStoryNote(c);
  maybeShowD12RecallNote(c);
  maybeShowFirstRuleFeedback(c);
  maybeShowR04RepeatFeedback(c, ev);
  if (ev.violations.length > 0) maybeShowNearMissToast(c, ev, 'pass');
  scheduleQuickFlowAdvance(c);
}

export function openDenyModal() {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!c || !s.envelopeOpened || s.stamped || s.dilemmaOpen) return;
  // 18차 §3-1 #3: D3-5 하준 편지는 도장 전에 한 번 멈춰 확인한다(사유 선택 전).
  if (hajunDilemmaPending()) { askHajunDilemma(() => openDenyModal()); return; }
  if (isD30FinalCargo(c)) { toast('최종 화물 「사전」은 위 선택 버튼(A/B/C/D)으로 결정하세요.', 'warn'); return; }
  if (s.activeEditWord) s.activeEditWord = null;
  disarmUvTool();

  const list = $('deny-reason-list');
  const reasons = RULES_META.filter(r => VIOLATION_RULE_IDS.includes(r.id) && runtime.ENGINE.RULE_DAY[r.id] <= s.day);
  const hiddenReady = hasRevealedHiddenEvidence(c, s);
  const hiddenReportable = hiddenReady ? getRevealedReportableLayer(c, s) : null;
  const hiddenBtnHtml = hiddenReady
    ? '<button class="reason-btn reason-hidden" data-reason="H_HIDDEN">'
      + '<div class="reason-main"><span>☐ <strong>H_HIDDEN</strong> · 숨은 기록 적발</span>'
      + '<div class="reason-hint">조사 도구로 발견한 숨은 증거 — 부당 압수 민원 없이 압수 처리</div>'
      + (hiddenReportable ? '<label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:0.78rem;" onclick="event.stopPropagation();"><input type="checkbox" id="chk-hidden-report"><span>조사 기록 신고 첨부</span></label>' : '')
      + '</div><span>선택</span></button>'
    : '';
  list.innerHTML = hiddenBtnHtml + reasons.map(r =>
    '<button class="reason-btn" data-reason="' + r.id + '">'
    + '<div class="reason-main"><span>☐ <strong>' + r.id + '</strong> · ' + escapeHtml(r.name) + '</span>'
    + (DENY_REASON_HINTS[r.id] ? '<div class="reason-hint">' + escapeHtml(DENY_REASON_HINTS[r.id]) + '</div>' : '')
    + '</div><span>선택</span></button>'
  ).join('');
  list.querySelectorAll('.reason-btn').forEach(b => {
    b.addEventListener('click', () => {
      const hiddenRep = !!(b.dataset.reason === 'H_HIDDEN' && $('chk-hidden-report') && $('chk-hidden-report').checked);
      c._hiddenReportChecked = hiddenRep;
      $('modal-deny').classList.remove('active');
      stampDeny(b.dataset.reason);
    });
  });
  $('deny-report-wrap').style.display = s.day >= 11 ? 'flex' : 'none';
  $('chk-deny-report').checked = false;
  $('modal-deny').classList.add('active');
}

function stampDeny(reasonCode) {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!c || s.stamped) return;
  // 18차 §3-1 #3: 즉시 압수 경로(R04 원클릭 등)도 D3-5면 도장 전에 확인한다.
  if (hajunDilemmaPending()) { askHajunDilemma(() => stampDeny(reasonCode)); return; }
  if (Object.keys(c.edits).length > 0) c.edits = {};
  disarmUvTool();
  resetInteractionModes();
  SFX.stampSlam('deny');
  applyIntakeTimeIfOverhaul();
  recordJudgmentAction();
  const stampPos = consumeStampPos(c);

  const ph = cargoPhase(c);
  const ev = c._eval || evaluateCargoDisplay(c, ph);

  // 27차 P1-2 A안: R04를 사유로 들어 실제 R04 위반 화물을 압수하면 배운 것으로 기록한다.
  // s.flags는 세이브에 저장되므로 리로드·다음 날에도 유지된다.
  if (reasonCode === 'R04' && ev.violations.some(v => v.rule === 'R04')) s.flags['R04.정답압수'] = true;

  checkInspectorStickyNote();
  checkR15Compliance(c);
  checkExpressBonus(c);
  checkD9BribeClawback(c, '압수');
  s.dayProcessed++;

  const isHiddenSeizure = reasonCode === 'H_HIDDEN' && hasRevealedHiddenEvidence(c, s);
  const didHiddenReport = isHiddenSeizure && !!c._hiddenReportChecked;
  const didReport = reasonCode === 'R08' && $('chk-deny-report') && $('chk-deny-report').checked;
  c._hiddenDenied = isHiddenSeizure;
  if (isHiddenSeizure) {
    applyHiddenLayerOutcome(c, didHiddenReport ? 'reported' : 'seized', s);
    toast(didHiddenReport ? '숨은 기록을 적발해 신고와 함께 압수했습니다.' : '숨은 기록을 적발해 압수했습니다.');
  } else {
    applyHiddenLayerOutcome(c, 'destroyed', s);
    if (ev.violations.length === 0) {
      if (deterministicRoll(c.id + '|deny_complaint', 50)) s.dayComplaints.push(c.visitor + ': 부당 압수 민원');
    } else {
      if (!ev.violations.some(v => v.rule === reasonCode)) s.dayWrongDenyReasons.push(c.visitor + ': 압수 사유 오기입');
      if (c.bait) {
        s.rating = Math.min(100, s.rating + 5);
        s.S = Math.max(0, s.S - 5);
        toast('미끼 화물 간파! 국장 신임 (평정 +5, 의심 감소)');
      } else if (c.resistance) {
        s.T = Math.max(0, s.T - 4);
      }
      if (didReport) {
        s.S = Math.max(0, s.S - 3);
        if (c.resistance) s.T = Math.max(0, s.T - 3);
        toast('위조 신고 서식을 첨부했습니다.');
      }
    }
  }

  const denyPool = isHiddenSeizure && Array.isArray(c.reactHiddenDeny) && c.reactHiddenDeny.length
    ? c.reactHiddenDeny
    : ((c.react && c.react.DENY && c.react.DENY.length >= 2)
      ? c.react.DENY
      : [c.reactDeny || '압수라니요, 다시 한 번 봐 주세요.', '…알겠습니다. 규칙이라면요.']);
  const denyLine = deterministicPick(c.id + (isHiddenSeizure ? '|hdeny' : '|deny'), denyPool);
  const renderedDeny = renderTemplate(denyLine);
  const denyMood = isHiddenSeizure ? 'normal' : (isD3OverhaulActive(s) ? resolveDenyMood(renderedDeny) : 'sad');

  s.dayReviewLog.push({
    visitor: c.visitor,
    action: isHiddenSeizure ? (didHiddenReport ? '압수(H_HIDDEN·신고)' : '압수(H_HIDDEN)') : ('압수(' + reasonCode + ')'),
    expected: isHiddenSeizure ? '숨은 기록 적발(압수)' : (ev.violations.length ? ev.violations.map(v => v.rule + ':' + v.word).join(', ') : '적법(통과)'),
    ok: isHiddenSeizure ? true : (ev.violations.length > 0 && ev.violations.some(v => v.rule === reasonCode))
  });
  s.stamped = { type: 'deny', reason: reasonCode, summary: isHiddenSeizure ? '숨은 기록 적발로 압수 도장을 찍었습니다.' : '압수 도장을 찍었습니다.', pos: stampPos };
  setVisitorPortrait(c.charId, denyMood, { cargo: c });
  $('visitor-speech').textContent = '"' + renderedDeny + '"';
  recordCargoFlags(c, (didReport || didHiddenReport) ? 'DENY_REPORT' : 'DENY');
  evaluateAchievements('cargo', { state: s, cargo: c, action: 'DENY' });
  showD1StepFeedback(c, 'deny', reasonCode);
  updateWorkHUD();
  updateToolButtons();
  renderDeskCargo();
  bouncePaper();
  maybeShowStoryNote(c);
  maybeShowD12RecallNote(c);
  maybeShowFirstRuleFeedback(c);
  if (ev.violations.length === 0) maybeShowNearMissToast(c, ev, 'deny');
  scheduleQuickFlowAdvance(c);
}

export function questionVisitor() {
  const { LEX, LOCALE, state: s } = runtime;
  const c = s.currentCargo;
  if (!c || !s.envelopeOpened || s.stamped || c._questioned || !s.probeWord) return;
  c._questioned = true;
  spendGameMinutes(GAME_CONFIG.QUESTION_TIME_MINS);
  const raw = s.probeWord;
  const lemma = LEX.lemmaOf(raw);
  const ev = c._eval || evaluateCargoDisplay(c, cargoPhase(c));
  SFX.nullBeep();

  const senseRes = LOCALE ? LOCALE.checkSafeSense(c, raw, lemma) : null;
  const matchedViol = ev.violations.find(v => v.word === raw || v.lemma === lemma || LEX.lemmaOf(v.word) === lemma);
  if (senseRes && senseRes.safe) {
    $('visitor-portrait').innerHTML = renderPortraitSVG(c.charId, 'normal');
    $('visitor-speech').textContent = '"아, 「' + raw + '」 말씀이세요? 그건 금지된 뜻이 아니라 「' + senseRes.sense + '」 뜻으로 쓴 거예요!"';
    toast('추궁 단서(-5분): 허용된 동음이의어 뜻("' + senseRes.sense + '")을 확인했습니다.');
  } else if (matchedViol && matchedViol.rule !== 'R02') {
    $('visitor-portrait').innerHTML = renderPortraitSVG(c.charId, 'sad');
    $('visitor-speech').textContent = '"…「' + raw + '」요? 별 뜻은 없었어요. 그냥 그대로 쓰고 싶었을 뿐이에요…"';
    toast('추궁 단서(-5분): 방문객이 표정을 감추며 말을 돌립니다. (위반 정황 포착)', 'warn');
  } else if (matchedViol && matchedViol.rule === 'R02') {
    $('visitor-portrait').innerHTML = renderPortraitSVG(c.charId, 'normal');
    $('visitor-speech').textContent = '"「' + raw + '」 정도는 괜찮지 않나요? 정확한 유사도는 기계로 재 보셔야 할 텐데요…"';
    toast('추궁 결과(-5분): 근접 유사어 여부는 측정기로 직접 확인해야 합니다.');
  } else {
    $('visitor-portrait').innerHTML = renderPortraitSVG(c.charId, 'normal');
    $('visitor-speech').textContent = '"「' + raw + '」 말인가요? 그냥 평범하게 쓴 말인데, 문제가 되나요?"';
    toast('추궁 결과(-5분): 특이 반응 없음.');
  }
  updateToolButtons();
}

// 14차 P2-3: 이야기 화물(storyNote 보유)은 도장 직후 작은 쪽지 한 줄을 띄운다.
// storyNote 원문은 설계 메모라 그대로 보여주지 않고, 필드 존재를 신호로 쓴다.
// 18차 §3-1 #1: D1-4는 전용 문구(D14_STORY_NOTE_LINE)를 띄우고 일반 문구와 중복 표시하지 않는다.
// 화물당 1회만 뜬다 — 도장 경로는 4곳이지만 한 화물은 한 번만 도장을 찍는다.
function maybeShowStoryNote(cargo) {
  if (!cargo || cargo._storyNoteShown) return;
  const line = storyNoteLine(cargo);
  if (line) { cargo._storyNoteShown = true; toast(line); }
}

// 18차 §3-1 #1: D12-3 한결 회수 — D1-4 처리 결과에 따라 "D1에 본 그 시집" 한 줄을 띄운다.
// 통과한 경우 인사말 변형이 이미 언급하므로 띄우지 않는다. 화물당 1회만 뜬다.
function maybeShowD12RecallNote(cargo) {
  const s = runtime.state;
  if (!cargo || cargo.id !== 'D12-3' || cargo._d12RecallShown) return;
  const line = d12RecallLine(s.flags && s.flags['D1-4.결과'], s.flags && s.flags['D1-4']);
  if (line) { cargo._d12RecallShown = true; toast(line); }
}

// 18차 §3-1 #2: D3-5 하준 편지 처리 후 서연 답장 쪽지. recordCargoFlags에서 D3-5일 때만 부른다.
function maybeSendSeoyeonHajunReply(normCode) {
  const s = runtime.state;
  if (s.flags['seoyeonD3Reply']) return;
  const text = seoyeonD3ReplyText(normCode);
  if (!text) return;
  s.flags['seoyeonD3Reply'] = true;
  if (!Array.isArray(s.seoyeonNotes)) s.seoyeonNotes = [];
  s.seoyeonNotes.unshift({ day: s.day, text });
  toast('서연의 쪽지: ' + text);
}

// 18차 §3-1 #3: D3-5 하준 편지는 도장 전에 한 번 멈춰 확인 모달을 띄운다.
// 확인하면 그 화물에 한해 다시 묻지 않고(플래그), 취소하면 시간이 들지 않고 도장도 안 찍힌다.
// 모달이 떠 있는 동안은 s.dilemmaOpen으로 다른 조작·시계를 막는다(기존 딜레마 이벤트와 같은 장치).
function hajunDilemmaPending() {
  const s = runtime.state;
  const c = s.currentCargo;
  return isHajunDilemmaCargo(c) && !s.stamped && !s.flags['D3-5.딜레마확인'];
}

function askHajunDilemma(onConfirm) {
  const s = runtime.state;
  s.dilemmaOpen = true;
  updateWorkHUD();
  updateToolButtons();
  renderDeskCargo();
  void confirmModal({
    title: '하준의 편지',
    body: HAJUN_DILEMMA_BODY,
    okLabel: '도장한다',
    cancelLabel: '취소'
  }).then(ok => {
    s.dilemmaOpen = false;
    if (ok) {
      s.flags['D3-5.딜레마확인'] = true;
      onConfirm();
    }
    updateWorkHUD();
    updateToolButtons();
    renderDeskCargo();
  });
}

// 17차 P1-4(2) A안: 새 규칙 첫 등장 화물은 도장 직후 피드백 한 줄을 띄운다 (정답/오답 무관, 1회만).
// 화물 id → 문구 표(firstRuleFeedbackLine)에 없는 화물(D1-1 포함)은 아무것도 안 한다.
function maybeShowFirstRuleFeedback(cargo) {
  if (!cargo || cargo._firstRuleFeedbackShown) return;
  const line = firstRuleFeedbackLine(cargo);
  if (!line) return;
  cargo._firstRuleFeedbackShown = true;
  toast(line);
}

// 27차 P1-2 A안: D4–D5에 R04를 놓치고 통과시킨 경우 D4-2 문구를 다시 띄운다.
// 첫 R04 정답 압수(s.flags['R04.정답압수']) 이후에는 중단한다. D4-2 자체는 첫 규칙
// 피드백이 이미 떠서 _firstRuleFeedbackShown 가드로 같은 줄이 두 번 뜨지 않는다.
function maybeShowR04RepeatFeedback(cargo, ev) {
  if (!cargo || !ev) return;
  const s = runtime.state;
  if (!shouldRepeatR04Feedback({ day: s.day, r04Learned: !!s.flags['R04.정답압수'], violations: ev.violations, firstRuleShown: !!cargo._firstRuleFeedbackShown })) return;
  toast(FIRST_RULE_FEEDBACK['D4-2']);
}

// 17차 §4-4 #3 / §4-7 #2: 경계선을 1~2 차이로 틀렸을 때만 실제 유사도를 보여주는 토스트.
// 통과(위반 놓침)면 경계선 위 0~2, 압수(적법 화물)면 경계선 아래 1~2인 낱말이 있을 때만 뜬다.
function maybeShowNearMissToast(cargo, ev, action) {
  if (cargo && cargo._hiddenDenied) return;
  const s = runtime.state;
  const ph = cargoPhase(cargo);
  const miss = findNearMiss(ev, (t) => runtime.LEX.effL(t, s.day, ph, cargo.origin), action);
  if (!miss) return;
  toast('아슬아슬하게 틀렸다. 「' + miss.word + '」은 ' + miss.sim + '이었다.');
}

export function deliverCurrentCargoNow() {
  const s = runtime.state;
  const c = s.currentCargo;
  if (!c || !s.stamped || s.dilemmaOpen) return;
  if (s._deliveringSlide) return;
  clearFlowTimers();
  if (isD3OverhaulActive(s)) {
    const paper = $('cargo-paper');
    const isDeny = s.stamped.type === 'deny';
    s._deliveringSlide = true;
    if (isDeny) SFX.binClose();
    else SFX.paperPush();
    if (paper) paper.classList.add(isDeny ? 'slide-to-bin' : 'slide-to-booth');
    scheduleFlow(() => {
      s._deliveringSlide = false;
      finishCurrentCargo();
      if (isD3OverhaulActive(runtime.state) && !runtime.state.settings.manualDeliver && !runtime.state.currentCargo) {
        const d = runtime.DAYS_DATA[runtime.state.day];
        if (runtime.state.queueIndex < d.cargos.length && (isLinguistActive() || runtime.state.clockMins < getShiftMaxMins(runtime.state.day))) {
          scheduleFlow(() => {
            if (!runtime.state.currentCargo && $('screen-work').classList.contains('active')) callNextVisitor({ auto: true });
          }, D3_OVERHAUL_CONFIG.ARRIVE_MS);
        }
      }
    }, D3_OVERHAUL_CONFIG.DELIVER_MS);
    return;
  }
  finishCurrentCargo();
}

function scheduleQuickFlowAdvance(cargo) {
  const s = runtime.state;
  if (isD30FinalCargo(cargo)) return;
  if (isD3OverhaulActive(s)) {
    if (s.settings && s.settings.manualDeliver) return;
    if (s.dilemmaOpen || (s.day === 1 && s.tipActive)) return;
    const speechTxt = ($('visitor-speech') && $('visitor-speech').textContent) || '';
    const holdMs = estimateReactionHoldMs(speechTxt);
    clearFlowTimers();
    scheduleFlow(() => {
      if (runtime.state.currentCargo === cargo && runtime.state.stamped && !runtime.state.dilemmaOpen && $('screen-work').classList.contains('active')) {
        deliverCurrentCargoNow();
      }
    }, holdMs);
    return;
  }
  if (!s.settings || !s.settings.quickFlow) return;
  clearFlowTimers();
  scheduleFlow(() => {
    if (runtime.state.currentCargo === cargo && runtime.state.stamped && $('screen-work').classList.contains('active')) {
      finishCurrentCargo();
      if (!runtime.state.currentCargo && (isLinguistActive() || runtime.state.clockMins < getShiftMaxMins(runtime.state.day))) {
        callNextVisitor();
      }
    }
  }, 1050);
}

export function finishCurrentCargo() {
  const s = runtime.state;
  if (!s.currentCargo || !s.stamped) return;
  disarmUvTool();
  clearFlowTimers();
  const prevCargo = s.currentCargo;
  if (!isD3OverhaulActive(s)) SFX.paper();
  s.queueIndex++;
  s.currentCargo = null;
  s.activeCargoId = null;
  s.activeCargoOpened = false;
  s.envelopeOpened = false;
  s.stamped = null;
  s._deliveringSlide = false;
  resetInteractionModes();
  if (isD3OverhaulActive(s) && prevCargo && prevCargo.id === 'D3-5') SFX.setAmbienceDucked(false);
  // 25차 P3-A3: D1 단계 피드백은 '창구로 내보내기'를 눌러도 지우지 않는다.
  // D1에서는 도장 직후 피드백이 튜토리얼 팁 자리를 쓰는데, 여기서 지우면 확인 버튼을
  // 누르기도 전에 튜토리얼 핵심 피드백이 사라진다. 다음 화물을 부를 때 새 팁으로
  // 교체되거나, 확인 버튼으로 닫힌다. (D1에서 tipActive는 피드백 표시일 때만 true다.)
  if (!(s.day === 1 && s.tipActive)) {
    $('tutorial-tip-text').textContent = '';
    $('tutorial-tip').style.display = 'none';
    s.tipActive = false;
  }
  $('booth-status').textContent = '대기';

  if (s.day === 1 && s.queueIndex >= 2 && !s.clockRunning) {
    s.clockRunning = true;
    toast('근무 시계가 흐르기 시작합니다. (' + formatClock(getShiftMaxMins(s.day)) + ' 퇴근)');
  }

  const d = runtime.DAYS_DATA[s.day];
  if (s.queueIndex >= d.cargos.length) {
    s.clockRunning = false;
    $('desk-surface').innerHTML = '<div class="desk-empty">오늘 대기열(' + d.cargos.length + '건)을 모두 처리했습니다.<br>[퇴근 정산 →] 버튼을 누르세요.</div>';
    $('visitor-portrait').innerHTML = renderPortraitSVG('director', 'happy');
    $('visitor-name').textContent = '국장 문태오';
    $('visitor-speech').textContent = '"오늘 화물은 모두 끝났네. 정산하고 퇴근하게."';
  } else if (!isLinguistActive() && s.clockMins >= getShiftMaxMins(s.day)) {
    const d35Idx = isD3OverhaulActive(s) ? getD35Index(d) : -1;
    if (isD3OverhaulActive(s) && d35Idx >= 0 && s.queueIndex < d35Idx) {
      s.queueIndex = d35Idx;
      callNextVisitor({ auto: !s.settings.manualDeliver });
      return;
    }
    const d293Idx = isD3OverhaulActive(s) ? getD293Index(d) : -1;
    if (isD3OverhaulActive(s) && d293Idx >= 0 && s.queueIndex < d293Idx) {
      s.queueIndex = d293Idx;
      callNextVisitor({ auto: !s.settings.manualDeliver });
      return;
    }
    if (s.day === 30 && s.queueIndex < d.cargos.length - 1) {
      s.queueIndex = d.cargos.length - 1;
      callNextVisitor();
      return;
    }
    s.clockRunning = false;
    openSettlement();
    return;
  } else {
    $('desk-surface').innerHTML = '<div class="desk-empty">다음 손님을 호출하세요. (남은 대기: ' + (d.cargos.length - s.queueIndex) + '명)</div>';
  }
  updateWorkHUD();
  updateToolButtons();
  // 13차 P1-3: 화물 처리 완료마다 가벼운 중간 저장 — 탭을 닫아도 그날 진행이 남는다.
  // 마감으로 정산이 열리는 경로는 위에서 이미 return했으므로, 여기 저장본은 정산 전 상태다.
  saveProgress();
}
