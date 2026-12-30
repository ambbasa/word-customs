'use strict';

import { GAME_CONFIG, STORAGE_KEYS, TIMELINE_BRANCHES } from './config.js';

// 13차 P0-2: 파싱 실패를 조용히 삼키지 않고 기록한다. 손상된 세이브는 타이틀에서
// 경고를 띄우고, 분기 스냅샷(branch_snaps)이 있으면 복원을 제안한다.
const corruptedKeys = new Set();

function safeReadJson(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    corruptedKeys.add(key);
    return fallback;
  }
}

// 메인 세이브(word_customs_v4_save)가 손상되어 이어하기를 할 수 없는 상태인지.
export function isSaveCorrupted() {
  return corruptedKeys.has(STORAGE_KEYS.SAVE);
}

export function getCorruptedKeys() {
  return [...corruptedKeys];
}

function safeWriteJson(key, val) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(val));
    }
  } catch {}
}

export function createDefaultInvestigation() {
  return {
    unlockedTools: [],
    toolUsesToday: {},
    notebook: [],
    cargoState: {},
    handwritingArchive: [],
    cipherAttempts: {},
    toolsUsedInCampaign: [],
    hazardsUsedInCampaign: [],
    campaignDamageCount: 0,
    chemSpentToday: 0,
    emergencyVoucherGranted: false,
    emergencyVoucherAvailable: false,
    lateChecksDone: {}
  };
}

export function getActiveSaveKey(st) {
  const s = st || runtime.state;
  if (s && s.sliceMode === 'd3-overhaul') return STORAGE_KEYS.SLICE_OVERHAUL;
  if (s && s.sliceMode === 'd3-classic') return STORAGE_KEYS.SLICE_CLASSIC;
  return STORAGE_KEYS.SAVE;
}


const SEEN_GUIDES_KEY = 'word_customs_seen_guides_v1';

export function loadSeenGuides() {
  const data = safeReadJson(SEEN_GUIDES_KEY, {});
  return (data && typeof data === 'object' && !Array.isArray(data)) ? data : {};
}

export function saveSeenGuides(map) {
  safeWriteJson(SEEN_GUIDES_KEY, (map && typeof map === 'object') ? map : {});
}

export function createFreshState(startDay = 1) {
  return {
    day: startDay,
    seed: Math.floor(Math.random() * 900000) + 100000,
    sliceMode: null,
    credits: GAME_CONFIG.STARTING_CREDITS,
    rating: GAME_CONFIG.STARTING_RATING,
    S: 0,
    T: GAME_CONFIG.STARTING_TRUST,
    M: 0,
    E: 0,
    editPs: [],
    rentMissed: 0,
    foodMissed: 0,
    heatMissed: 0,
    medMissed: 0,
    medGraceUsed: 0,
    coldMedDue: false,
    medExempt: false,
    familyGone: false,
    seoyeonHealth: '보통',
    seoyeonSadDays: 0,
    meterLv: 1,
    sentenceMode: false,
    blackMarketBought: false,
    parkTipBought: false,
    prevResPassed: 0,
    resCargosSeen: 0,
    totalMercyPassed: 0,
    consecutivePerfectDays: 0,
    prevDayStats: null,
    pendingMercyLetters: [],
    d30Editing: false,
    settledDay: 0,
    eveningAdviceNotes: [],
    tutorialStep: 0,
    tutorialDone: false,
    _d30SettleSummary: null,
    highlightFirst: false,
    meterBrokenUntil: 0,
    meterBrokenDone: false,
    eveningEventDone: false,
    // 16차 C안 B: S=100 해고 보류 — 정산에서 저녁 뒤로 미룬 해고 판정이 살아 있는지.
    // 저녁 세션용 일시 플래그(_eveningTyped와 같은 부류)로, 세이브 스냅샷에는 넣지 않는다.
    // 저녁 중 탭을 닫으면 아침/근무 중 저장본에서 다시 시작하고, 정산에서 다시 판정한다.
    dismissalPending: false,
    driftWords: {},
    meterView: 'dial',
    lastMeterRes: null,
    lastNullSlitAt: 0,
    stickyOpen: false,
    stickyCaughtToday: false,
    dayMeasureQuota: 6,
    dayMeasureUsed: 0,
    flags: {
      '부모호칭': '아빠',
      '윤희호칭': '엄마',
      '하람옛말': 0,
      'rel.노을': 0,
      'rel.모리': 0,
      'rel.국장': 0,
      'rel.윤희': 0
    },
    memos: [],
    familyMemos: [],
    seoyeonQueue: [],
    seoyeonNotes: [],
    settings: { relaxed: false, linguist: false, quickFlow: false, plainHand: false, colorblind: false, fontSize: 'md', muted: false, d3Overhaul: true, manualDeliver: false, reduceShake: false, steppedHazard: false, sfxVolume: 0.9, ambienceVolume: 0.65, locale: 'ko-KR' },
    difficulty: 'normal',
    winterGoalDays: 0,
    medEverMissed: false,
    d30ToolUsed: false,
    finalDecisionChoice: null,
    dayTornCount: 0,
    investigation: createDefaultInvestigation(),
    dayPortraitMap: {},
    activeCargoId: null,
    activeCargoOpened: false,
    queueComplaintsShown: 0,
    deadlineBellRung: false,
    _pendingStampPos: null,
    _actionMetrics: { procedural: 0, judgment: 0 },
    clockMins: 0,
    clockRunning: false,
    overtimeUsed: false,
    paused: false,
    measuring: false,
    tipActive: false,
    dilemmaOpen: false,
    revisionOpen: false,
    revisionArrived: false,
    queueIndex: 0,
    currentCargo: null,
    envelopeOpened: false,
    stamped: null,
    editMode: false,
    redactMode: false,
    activeEditWord: null,
    probeWord: null,
    meterTarget: '자유',
    compareMode: false,
    compareFirst: null,
    compareMarked: {},
    dayProcessed: 0,
    dayRedactedCount: 0,
    dayBonus: 0,
    dayWarnings: 0,
    dayFines: 0,
    dayEditsUsed: 0,
    // 13차 P1-1: 당일 의심(S) 상승 누적 — 하루 상한(+15) 소진량을 잰다. 아침에 초기화된다.
    daySIncrease: 0,
    // 13차 P1-4: 평정 70 미만 연속 일수 — 3일 연속이면 저녁에 서연 조언 쪽지를 준다. 날짜를 넘나든다.
    lowRatingDays: 0,
    // 13차 P1-5: 이미 달성해 축하금을 받은 이정표 id 집합 — 중복 지급을 막는다. 날짜를 넘나든다.
    milestonesClaimed: {},
    // 13차 P1-5: 오늘 달성한 이정표 축하 쪽지 — 오늘 저녁 대화에 한 번만 나온다.
    eveningMilestoneNotes: [],
    // 14차 P2-9: 이미 달성한 직급 id 집합 — 중복 축하를 막는다. 날짜를 넘나든다.
    ranksClaimed: {},
    // 14차 P2-9: 오늘 달성한 직급 축하 쪽지 — 오늘 저녁 대화에 한 번만 나온다.
    eveningRankNotes: [],
    // 14차 P2-9: 오늘 쓴 직급 무료 측정 횟수 — 아침에 초기화된다.
    rankFreeMeasuresUsed: 0,
    dayAuditQueue: [],
    dayComplaints: [],
    dayWrongDenyReasons: [],
    dayRestorations: [],
    daySeenWords: [],
    dayReviewLog: [],
    seenGuides: loadSeenGuides(),
    dayInstantCaught: 0,
    dayNullPsychHits: 0,
    dayAdviceCount: 0,
    dayPendingSettleFlags: [],
    rbTab: 'terms'
  };
}

export function applyJumpPreset(st, d) {
  if (d >= 30) {
    st.meterLv = 3; st.sentenceMode = true; st.T = 70; st.M = 20; st.E = 10;
    st.credits = 80; st.rating = 80; st.editPs = [88, 86, 90, 85, 89];
  } else if (d >= 20) {
    st.meterLv = 3; st.sentenceMode = true; st.T = 55; st.M = 14; st.E = 4;
    st.credits = 65; st.rating = 75; st.editPs = [84, 86, 82];
  } else if (d >= 11) {
    st.meterLv = 2; st.sentenceMode = true; st.T = 35; st.M = 6; st.E = 2;
    st.credits = 55; st.rating = 70;
  } else if (d >= 8) {
    st.meterLv = 2; st.T = 28; st.M = 3; st.credits = 50;
  }
  return st;
}

export const runtime = {
  LEX: null,
  ENGINE: null,
  LOCALE_API: null,
  LOCALE: null,
  UI_I18N: null,
  DAYS_DATA: {},
  DAYS_DATA_KO: {},
  DAYS_DATA_EN: {},
  LATE_CHECKS: {},
  state: createFreshState(1),
  persistentDict: safeReadJson(STORAGE_KEYS.DICT, {}),
  unlockedEndings: safeReadJson(STORAGE_KEYS.ENDINGS, {}),
  branchSnaps: safeReadJson(STORAGE_KEYS.BRANCH_SNAPS, {}),
  timers: {
    clock: null,
    intro: null,
    introStages: [],
    eveningType: null,
    measure: null,
    flow: [],
    uv: null,
    candle: null,
    steam: null
  },
  isComposingIME: false,
  settleDraft: { payRent: true, payFood: true },
  hooks: {
    startWorkShift: null,
    callNextVisitor: null,
    openSettlement: null,
    openEvening: null,
    showEnding: null
  }
};

export function syncLocaleStageData(localeId) {
  const useEn = localeId === 'en-US';
  for (const k of Object.keys(runtime.DAYS_DATA_KO)) {
    runtime.DAYS_DATA[k] = (useEn && runtime.DAYS_DATA_EN[k]) ? runtime.DAYS_DATA_EN[k] : runtime.DAYS_DATA_KO[k];
  }
  if (runtime.LOCALE_API && typeof runtime.LOCALE_API.getLocale === 'function') {
    const curDay = runtime.state ? runtime.state.day : 1;
    const activeLoc = (useEn && runtime.DAYS_DATA_EN[curDay]) ? 'en-US' : 'ko-KR';
    runtime.LOCALE = runtime.LOCALE_API.getLocale(activeLoc) || runtime.LOCALE;
  }
}

export function savePersistentDict() {
  safeWriteJson(STORAGE_KEYS.DICT, runtime.persistentDict);
}

export function saveUnlockedEnding(id, title, desc) {
  runtime.unlockedEndings[id] = { title, desc, at: new Date().toISOString().slice(0, 10) };
  safeWriteJson(STORAGE_KEYS.ENDINGS, runtime.unlockedEndings);
}

export function saveBranchSnap(dayNum) {
  if (!TIMELINE_BRANCHES.some(b => b.day === dayNum)) return;
  const s = runtime.state;
  runtime.branchSnaps[String(dayNum)] = {
    day: dayNum, credits: s.credits, rating: s.rating, S: s.S, T: s.T, M: s.M, E: s.E,
    editPs: (s.editPs || []).slice(), rentMissed: s.rentMissed, foodMissed: s.foodMissed,
    heatMissed: s.heatMissed, medMissed: s.medMissed, medGraceUsed: s.medGraceUsed,
    coldMedDue: s.coldMedDue, medExempt: s.medExempt, familyGone: s.familyGone,
    seoyeonHealth: s.seoyeonHealth, meterLv: s.meterLv, sentenceMode: s.sentenceMode,
    prevResPassed: s.prevResPassed, resCargosSeen: s.resCargosSeen,
    driftWords: Object.assign({}, s.driftWords), flags: Object.assign({}, s.flags),
    memos: (s.memos || []).slice(0, 40), familyMemos: (s.familyMemos || []).slice(0, 20),
    seoyeonNotes: (s.seoyeonNotes || []).slice(0, 20),
    investigation: JSON.parse(JSON.stringify(s.investigation || createDefaultInvestigation())),
    dayPortraitMap: Object.assign({}, s.dayPortraitMap || {}),
    difficulty: s.difficulty || 'normal',
    winterGoalDays: s.winterGoalDays || 0,
    medEverMissed: !!s.medEverMissed,
    d30ToolUsed: !!s.d30ToolUsed
  };
  safeWriteJson(STORAGE_KEYS.BRANCH_SNAPS, runtime.branchSnaps);
}

export function saveProgress() {
  const s = runtime.state;
  const snap = {
    day: s.day, seed: s.seed, sliceMode: s.sliceMode || null, credits: s.credits, rating: s.rating,
    S: s.S, T: s.T, M: s.M, E: s.E, editPs: s.editPs,
    rentMissed: s.rentMissed, foodMissed: s.foodMissed, heatMissed: s.heatMissed,
    medMissed: s.medMissed, medGraceUsed: s.medGraceUsed, coldMedDue: s.coldMedDue,
    medExempt: s.medExempt, familyGone: s.familyGone, seoyeonHealth: s.seoyeonHealth,
    seoyeonSadDays: s.seoyeonSadDays, meterLv: s.meterLv, sentenceMode: s.sentenceMode,
    blackMarketBought: s.blackMarketBought, parkTipBought: s.parkTipBought, meterView: s.meterView,
    prevResPassed: s.prevResPassed, resCargosSeen: s.resCargosSeen,
    totalMercyPassed: s.totalMercyPassed, consecutivePerfectDays: s.consecutivePerfectDays,
    prevDayStats: s.prevDayStats, pendingMercyLetters: s.pendingMercyLetters,
    driftWords: s.driftWords, flags: s.flags,
    memos: s.memos, familyMemos: s.familyMemos,
    seoyeonQueue: s.seoyeonQueue, seoyeonNotes: s.seoyeonNotes,
    settings: s.settings,
    // 13차 P1-3: 중간 저장 — 화물 처리 완료마다 저장하므로, 탭을 닫아도 그날 진행이 남는다.
    // inShift가 true면 이어하기가 아침이 아니라 근무 중으로 재개한다.
    // settledDay는 일부러 저장하지 않는다: 정산 화면에서 저장된 경우에도 다음 이어하기는
    // 그날 아침부터 다시 시작하게(정산 감사·회복을 두 번 적용하는 것을 막기 위해) 한다.
    // inShift는 "정산 전 + 화물 1건 이상 처리했거나 시계가 흐른" 날에만 true다.
    inShift: s.settledDay !== s.day && (s.queueIndex > 0 || s.clockMins > 0),
    queueIndex: s.queueIndex, clockMins: s.clockMins, dayMeasureQuota: s.dayMeasureQuota,
    dayProcessed: s.dayProcessed, dayRedactedCount: s.dayRedactedCount, dayBonus: s.dayBonus,
    dayWarnings: s.dayWarnings, dayFines: s.dayFines, dayEditsUsed: s.dayEditsUsed,
    dayAuditQueue: s.dayAuditQueue, dayComplaints: s.dayComplaints,
    dayWrongDenyReasons: s.dayWrongDenyReasons, dayRestorations: s.dayRestorations,
    daySeenWords: s.daySeenWords, dayReviewLog: s.dayReviewLog,
    dayInstantCaught: s.dayInstantCaught, dayNullPsychHits: s.dayNullPsychHits,
    dayAdviceCount: s.dayAdviceCount, dayPendingSettleFlags: s.dayPendingSettleFlags,
    dayMeasureUsed: s.dayMeasureUsed, meterBrokenUntil: s.meterBrokenUntil,
    meterBrokenDone: s.meterBrokenDone, tutorialStep: s.tutorialStep, tutorialDone: s.tutorialDone,
    daySIncrease: s.daySIncrease || 0, lowRatingDays: s.lowRatingDays || 0,
    milestonesClaimed: s.milestonesClaimed || {},
    ranksClaimed: s.ranksClaimed || {},
    eveningAdviceNotes: s.eveningAdviceNotes, eveningMilestoneNotes: s.eveningMilestoneNotes || [],
    eveningRankNotes: s.eveningRankNotes || [],
    investigation: s.investigation || createDefaultInvestigation(),
    dayPortraitMap: s.dayPortraitMap || {},
    difficulty: s.difficulty || 'normal',
    winterGoalDays: s.winterGoalDays || 0,
    medEverMissed: !!s.medEverMissed,
    d30ToolUsed: !!s.d30ToolUsed,
    dayTornCount: s.dayTornCount || 0,
    activeCargoId: s.activeCargoId || (s.currentCargo ? s.currentCargo.id : null),
    activeCargoOpened: !!(s.activeCargoOpened || (s.currentCargo && s.envelopeOpened)),
    queueComplaintsShown: s.queueComplaintsShown || 0,
    deadlineBellRung: !!s.deadlineBellRung,
    _actionMetrics: s._actionMetrics || { procedural: 0, judgment: 0 },
    seenGuides: s.seenGuides || {}
  };
  safeWriteJson(getActiveSaveKey(s), snap);
}

export function loadProgress(modeOverride = null) {
  const key = modeOverride === 'd3-overhaul'
    ? STORAGE_KEYS.SLICE_OVERHAUL
    : (modeOverride === 'd3-classic' ? STORAGE_KEYS.SLICE_CLASSIC : STORAGE_KEYS.SAVE);
  const loaded = safeReadJson(key, null);
  if (loaded) {
    if (!loaded.investigation) loaded.investigation = createDefaultInvestigation();
    loaded.seenGuides = Object.assign({}, loadSeenGuides(), loaded.seenGuides || {});
    if (!Array.isArray(loaded.investigation.handwritingArchive)) loaded.investigation.handwritingArchive = [];
    if (!loaded.investigation.cipherAttempts || typeof loaded.investigation.cipherAttempts !== 'object') loaded.investigation.cipherAttempts = {};
    if (!Array.isArray(loaded.investigation.toolsUsedInCampaign)) loaded.investigation.toolsUsedInCampaign = [];
    if (!Array.isArray(loaded.investigation.hazardsUsedInCampaign)) loaded.investigation.hazardsUsedInCampaign = [];
    if (typeof loaded.investigation.campaignDamageCount !== 'number') loaded.investigation.campaignDamageCount = 0;
    if (typeof loaded.investigation.chemSpentToday !== 'number') loaded.investigation.chemSpentToday = 0;
    if (typeof loaded.investigation.emergencyVoucherGranted !== 'boolean') loaded.investigation.emergencyVoucherGranted = false;
    if (typeof loaded.investigation.emergencyVoucherAvailable !== 'boolean') loaded.investigation.emergencyVoucherAvailable = false;
    if (!loaded.investigation.lateChecksDone || typeof loaded.investigation.lateChecksDone !== 'object') loaded.investigation.lateChecksDone = {};
    if (!loaded.dayPortraitMap || typeof loaded.dayPortraitMap !== 'object') loaded.dayPortraitMap = {};
    if (!loaded.difficulty) loaded.difficulty = 'normal';
    if (typeof loaded.winterGoalDays !== 'number') loaded.winterGoalDays = 0;
    if (typeof loaded.medEverMissed !== 'boolean') loaded.medEverMissed = false;
    if (typeof loaded.d30ToolUsed !== 'boolean') loaded.d30ToolUsed = false;
    if (loaded.settings && loaded.settings.steppedHazard === undefined) loaded.settings.steppedHazard = false;
    if (loaded.settings && !loaded.settings.locale) loaded.settings.locale = 'ko-KR';
    if (loaded.settings && typeof loaded.settings.sfxVolume !== 'number') loaded.settings.sfxVolume = 0.9;
    if (loaded.settings && typeof loaded.settings.ambienceVolume !== 'number') loaded.settings.ambienceVolume = 0.65;
  }
  return loaded;
}

export function resetDayState(dayNum) {
  const s = runtime.state;
  Object.assign(s, {
    day: dayNum,
    clockMins: 0,
    clockRunning: false,
    overtimeUsed: false,
    paused: false,
    measuring: false,
    tipActive: false,
    dilemmaOpen: false,
    revisionOpen: false,
    revisionArrived: false,
    queueIndex: 0,
    currentCargo: null,
    envelopeOpened: false,
    stamped: null,
    editMode: false,
    redactMode: false,
    activeEditWord: null,
    probeWord: null,
    compareMode: false,
    compareFirst: null,
    compareMarked: {},
    dayProcessed: 0,
    dayRedactedCount: 0,
    dayBonus: 0,
    dayWarnings: 0,
    dayFines: 0,
    dayEditsUsed: 0,
    daySIncrease: 0,
    eveningMilestoneNotes: [],
    // 14차 P2-9: 직급 무료 측정 횟수는 하루 단위 — 아침에 초기화한다.
    rankFreeMeasuresUsed: 0,
    dayAuditQueue: [],
    dayComplaints: [],
    dayWrongDenyReasons: [],
    dayRestorations: [],
    daySeenWords: [],
    dayReviewLog: [],
    dayInstantCaught: 0,
    dayNullPsychHits: 0,
    dayAdviceCount: 0,
    dayPendingSettleFlags: [],
    d30Editing: false,
    settledDay: 0,
    eveningAdviceNotes: [],
    _d30SettleSummary: null,
    _eveningTyped: false,
    _d30CutsceneShown: false,
    highlightFirst: false,
    meterBrokenUntil: 0,
    meterBrokenDone: false,
    eveningEventDone: false,
    stickyCaughtToday: false,
    dayMeasureUsed: 0,
    _todayMercyLetters: [],
    // 16차 C안 B: 전날 저녁에 남은 해고 보류가 새 아침으로 새지 않게 아침에 지운다.
    dismissalPending: false,
    activeCargoId: null,
    activeCargoOpened: false,
    queueComplaintsShown: 0,
    deadlineBellRung: false,
    _pendingStampPos: null,
    _actionMetrics: { procedural: 0, judgment: 0 },
    dayTornCount: 0,
    dayBurnedCount: 0
  });
  if (!s.investigation) s.investigation = createDefaultInvestigation();
  s.investigation.toolUsesToday = {};
  s.investigation.chemSpentToday = 0;
}

export function resetInteractionModes() {
  const s = runtime.state;
  s.editMode = false;
  s.redactMode = false;
  s.compareMode = false;
  s.activeEditWord = null;
}
