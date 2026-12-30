'use strict';

import {
  GAME_CONFIG,
  MEMORY_IMG,
  INSPECTOR_DAYS_SET,
  BREAKDOWN_DAYS,
  SURGE_DAYS,
  ENDINGS_CATALOG,
  EXTRA_ENDINGS_META,
  TIMELINE_BRANCHES
} from './config.js';
import { SFX } from './sfx.js';
import {
  runtime,
  createFreshState,
  applyJumpPreset,
  resetDayState,
  savePersistentDict,
  saveUnlockedEnding,
  saveBranchSnap,
  saveProgress,
  loadProgress
} from './state.js';
import {
  escapeHtml,
  getShiftMaxMins,
  formatClock,
  formatClock12,
  getActiveTermsList,
  evalWhen,
  renderTemplate,
  calculateDayMeasureQuota,
  calculateDailyCosts,
  buildEndingCallbacks,
  isD30FinalCargo,
  isD3OverhaulActive,
  getNextMorningNews,
  getD3DoorSlipNote,
  computeD30Settlement,
  auditHitSIncrease,
  applySuspicion,
  reviewHintFor,
  trackLowRatingDays,
  checkMilestones,
  checkRanks,
  rankPerkText,
  mercyLetterText,
  buildEndingCardText,
  unseenEndingsCount,
  isNonRedactAllCorrect,
  isPerfectDayForRecovery,
  SEOYEON_D2_NOTE,
  isEmergencyVoucherAllowed,
  didPayAllRequiredToday,
  getWinterGoalProgress,
  getWinterMilestoneLine,
  evaluateExtraEndings,
  buildThreadSummarySlide,
  buildD30TrackingSummary
} from './logic.js';
import { $, showScreen, toast, applySettings, renderAlignmentDashboard, renderTitleProgress, confirmModal, setToastInlineSettlement, triggerFirstTimeGuide } from './ui-hud.js';
import { playCutscene, getEveningCutscene, renderTypedDialogue, closeCutscene } from './cutscene.js';
import { initDayTools, ensureInvestigationState, applyHiddenLayerOutcome, disarmActiveTool } from './inspection.js';
import { evaluateAchievements } from './achievements.js';

export function addWarning(reason) {
  const s = runtime.state;
  s.dayWarnings++;
  if (s.dayWarnings === 1) {
    toast('첫 경고(주의): ' + reason, 'warn');
  } else if (s.day <= 2) {
    toast('초보 근무 보호(D' + s.day + '): ' + reason + ' — 감봉 면제, 주의 기록', 'warn');
  } else {
    s.rating = Math.max(0, s.rating - GAME_CONFIG.WARNING_RATING_PENALTY);
    s.dayFines += GAME_CONFIG.WARNING_FINE;
    toast('경고 #' + s.dayWarnings + ': ' + reason + ' (평정 -' + GAME_CONFIG.WARNING_RATING_PENALTY + ', 감봉 ₵' + GAME_CONFIG.WARNING_FINE + ')', 'err');
  }
}

// 인트로 타이머 정리 (건너뛰기·다음 날 이동 시 무대 전환 타이머가 뒤늦게 터지지 않게).
export function stopIntro() {
  if (runtime.timers.intro) { clearInterval(runtime.timers.intro); runtime.timers.intro = null; }
  (runtime.timers.introStages || []).forEach(t => clearTimeout(t));
  runtime.timers.introStages = [];
  document.body.classList.remove('cutscene-on');
  const bg = $('intro-stage-bg');
  if (bg) { bg.classList.remove('on'); bg.style.backgroundImage = ''; }
}

// 인트로 시퀀스 — 3막 무대.
// 1막 NULL 정기 방송(기존 대사 그대로, 한 줄씩), 2막 도시(bg_title.jpg 크로스페이드),
// 3막 제7창구(bg_desk.jpg 크로스페이드) 뒤 "제7창구 출근" 버튼. 건너뛰기 가능.
export function playIntro() {
  stopIntro();
  showScreen('screen-intro');
  document.body.classList.add('cutscene-on');
  const lines = [
    '"언어는 비효율이었습니다.',
    '같은 뜻에 수천 개의 껍데기가 붙어 있었습니다.',
    '우리는 껍데기를 제거했습니다.',
    '이제 모든 뜻은 하나의 코드로 정확히 전달됩니다.',
    '잃은 것은 없습니다.',
    '잃었다고 느낄 단어조차, 이미 삭제했습니다."',
    '',
    '— 2087년 11월 1일. 당신은 경계 세관 제7창구에 배치되었다.'
  ];
  const container = $('intro-lines');
  container.innerHTML = '';
  $('btn-intro-next').style.display = 'none';
  let idx = 0;
  const renderStep = () => {
    if (idx >= lines.length) {
      clearInterval(runtime.timers.intro);
      runtime.timers.intro = null;
      playIntroStage2();
      return;
    }
    SFX.nullBeep();
    const p = document.createElement('div');
    p.textContent = lines[idx++];
    container.appendChild(p);
  };
  renderStep();
  runtime.timers.intro = setInterval(renderStep, 750);
}

function playIntroStage2() {
  const bg = $('intro-stage-bg');
  if (bg) {
    bg.style.backgroundImage = 'url("assets/bg_title.jpg")';
    requestAnimationFrame(() => bg.classList.add('on'));
  }
  runtime.timers.introStages.push(setTimeout(() => {
    const bg2 = $('intro-stage-bg');
    if (bg2) {
      bg2.classList.remove('on');
      setTimeout(() => {
        bg2.style.backgroundImage = 'url("assets/bg_desk.jpg")';
        bg2.classList.add('on');
        runtime.timers.introStages.push(setTimeout(() => {
          $('btn-intro-next').style.display = 'inline-block';
        }, 1300));
      }, 1150);
    } else {
      $('btn-intro-next').style.display = 'inline-block';
    }
  }, 1600));
}

const DAILY_CITY_HEADLINES = Object.freeze([
  '표준 어휘 준수율 94.2% 달성… NULL "언어 효율화 순항 중"',
  '제1구역 초등학교, 개정 표준어 받아쓰기 평가 전면 시행',
  '겨울 한파 예보… 중앙 배급청 "제3구역 난방 연료 배급량 동결"',
  '시립 도서관 고서 분류 작업 완료… "미등재 어휘 3,400건 이관"',
  '경계 세관 전 창구 처리 속도 집계… 평균 심사 시간 4.8분 단축',
  '중앙 방송국 "감정어 허가증 미소지 우편물 반송 급증, 주의 당부"',
  '제2구역 인쇄소 합동 점검 실시… 미등록 활자판 2대 압수',
  '언어관리청, 신규 표준 대체어 안내 소책자 전 구역 배포',
  '야간 통행 검문 강화… 제3구역 골목 벽보 일제 정비 완료',
  '우정국 집계: 손글씨 개인 서신 비중 전월 대비 18% 감소',
  '중앙구 보건소, 겨울철 호흡기 약품 공급 지연 안내 공고',
  '언어관리국 연말 포상 후보 심사 착수… 모범 창구 가산점 부여'
]);

function getMorningHeadline(dayNum) {
  const s = runtime.state;
  const f = s.flags || {};
  const prev = s.prevDayStats || null;
  const driftKeys = Object.keys(s.driftWords || {});
  const MERCY_HEADLINES = [
    '제3구역 골목 소식: 어제 창구를 통과한 손글씨 서신들이 주민들 사이에 조용히 회람',
    '제3구역 골목 소식: 어제 창구를 통과한 손글씨 서신 한 통이 이웃집 식탁 위에 올랐다',
    '제3구역 골목 소식: 창구를 통과한 손글씨 서신들이 밤새 여러 집을 돌아 읽혔다'
  ];
  if (dayNum === 4 && f['D3.하준'] === 'EDIT') return '제3구역 요양소발 편지 속 "' + (f['D3.하준대체어'] || '아끼다') + '" 표현, 시민들 사이 잔잔한 반향';
  if (dayNum === 4 && f['D3.하준'] === 'PASS') return '당국, 제3구역 요양소발 미심사 서신 유출 경위 조사 착수';
  if (dayNum === 6 && ['PASS', 'SLIPPED', 'EDIT'].includes(f['D5-3'])) return '제3구역 빗속 골목서 무허가 노래 공연… 주민 수십 명 모여 합창';
  if (dayNum === 16 && (f['D15.미끼'] === '압수' || f['D15.미끼'] === 'DENY')) return '언어관리청, 제7창구 심사관의 위장 화물 간파 성과 높이 평가';
  if (dayNum === 20 && ['PASS', 'SLIPPED', 'EDIT'].includes(f['D19.국장'])) return '중앙구 우정국, 오래 끊겼던 가족 서신 1건 정상 배달 확인';
  if (dayNum === 22 && f['D21.박주임'] === '증언') return '제6창구 전 심사관 기소 확정… 동료 심사관 진술 결정적';
  if (dayNum === 22 && (f['D21.박주임'] === '침묵' || f['D21.박주임'] === '침묵+송금')) return '제6창구 수사 난항… 언어관리청, 인근 창구 감시 확대';
  if (dayNum === 26 && f['#10'] === '수락') return '속보: 지하 조직 「사전」 핵심 연락책 체포… 공조자 의료 특혜 적용';
  if (dayNum === 26 && f['#10'] === '거절') return 'NULL, 경계 세관 제7창구 이상 로그 보관 조치 통보';

  if (prev && prev.day === dayNum - 1) {
    if (prev.detected > 0) return '언어관리청 내부 감사 속보: 제7창구 전일 야간 적발 ' + prev.detected + '건 보고서 접수';
    // 21차: 어제 복원한 단어가 있으면 다음 날 아침 신문이 그 말을 인용한다. (감사 적발보다 낮고, 선처보다 높다)
    if (f['최근복원일'] === dayNum - 1 && f['최근복원어']) return '「' + f['최근복원어'] + '」이라는 말, 제3구역에 돌아오다';
    if (prev.mercyPassed > 0) return MERCY_HEADLINES[(dayNum - 2) % MERCY_HEADLINES.length];
    if (prev.processed >= 4 && prev.denied / prev.processed >= 0.6) return '중앙구 우정국 "제7창구 전일 압수율 ' + Math.round((prev.denied / prev.processed) * 100) + '%… 반입 규정 준수 당부"';
  }
  if (s.S >= 50 && dayNum % 2 === 1) return '언어관리청 "경계 세관 내부 감찰 대폭 강화… 비인가 행위 엄단"';
  if (driftKeys.length > 0 && dayNum >= 5 && dayNum % 3 === 0) return 'NULL 경보: 신종 우회 어휘 「' + driftKeys[driftKeys.length - 1] + '」 사용량 급증 감시';
  if (dayNum > 1) return DAILY_CITY_HEADLINES[(dayNum - 2) % DAILY_CITY_HEADLINES.length];
  return '';
}

export { getMorningHeadline };

function applyMorningIntel(dayNum, dObj) {
  const { LEX, state: s } = runtime;
  if (!dObj) return;
  if (s.blackMarketBought) {
    const bmItems = [];
    (dObj.cargos || []).forEach(c => {
      (c.violations || []).forEach(v => {
        if (v.rule === 'R02' && v.target && bmItems.length < 3) {
          const lem = v.lemma || LEX.lemmaOf(v.word);
          const tv = LEX.trueSim(lem, v.target).v;
          bmItems.push('암시장 단어장(D' + dayNum + '): ' + lem + ' ↔ ' + v.target + ' = ' + tv + ' (참값)');
        }
      });
    });
    bmItems.forEach(x => { if (!s.familyMemos.includes(x)) s.familyMemos.unshift(x); });
    s.blackMarketBought = false;
  }
  if (s.parkTipBought) {
    const hasBait = (dObj.cargos || []).some(c => c.bait);
    const hasInsp = INSPECTOR_DAYS_SET.has(dayNum);
    const hasBreak = BREAKDOWN_DAYS.has(dayNum);
    const hasRev = !!dObj.revision;
    const violCnt = (dObj.cargos || []).filter(c => (c.violations && c.violations.length > 0) || (c.violationsAfter && c.violationsAfter.length > 0)).length;
    const tipTxt = '박 주임 귀띔(D' + dayNum + '): 위반 화물 약 ' + violCnt + '건 예상. '
      + (hasBait ? '미끼 화물 있음(오른쪽 위 접힘 주의)! ' : '미끼 없음. ')
      + (hasInsp ? '감찰관 방문. ' : '')
      + (hasBreak ? '측정기 고장 주의. ' : '')
      + (hasRev ? '오후 규칙 개정 예정.' : '');
    s.familyMemos.unshift(tipTxt);
    s.parkTipBought = false;
  }
}

function makeSeoyeonAdvicePhrase(q, dayNum) {
  const { LEX } = runtime;
  const val = LEX.trueSim(q.word, q.target).v;
  const L = LEX.effL(q.target, dayNum, 'before', '제1구역');
  if (val <= L - 6) return LEX.josa(q.word, '은/는') + ' ' + q.target + '의 먼 사촌이야. 걱정 마라.';
  if (val >= L + 6) return LEX.josa(q.word, '은/는') + ' ' + LEX.josa(q.target, '이랑/랑') + ' 한 핏줄이야. 숨길 수 없어.';
  return q.word + '… 아슬아슬하구나. 나라면 한 번 더 재 보겠다.';
}

function deliverSeoyeonNotes(dayNum) {
  const { state: s } = runtime;
  const arrived = [];
  // 18차 §3-1 #2: D2 아침 서연 쪽지 — '사랑' 편지 부탁. 조언 큐(낱말 질문 답변)와는 별개로,
  // 날짜 기반 1회성 쪽지다. D3 하준 편지 처리 후 답장이 이 쪽지의 회수다.
  if (dayNum === 2 && !s.flags['seoyeonD2LoveNote']) {
    s.flags['seoyeonD2LoveNote'] = true;
    const note = { day: 2, text: SEOYEON_D2_NOTE };
    if (!Array.isArray(s.seoyeonNotes)) s.seoyeonNotes = [];
    s.seoyeonNotes.unshift(note);
    arrived.push(note);
  }
  if (!Array.isArray(s.seoyeonQueue) || !s.seoyeonQueue.length) return arrived;
  s.seoyeonQueue.forEach(q => {
    const note = { day: dayNum, word: q.word, text: makeSeoyeonAdvicePhrase(q, dayNum) };
    s.seoyeonNotes.unshift(note);
    arrived.push(note);
  });
  s.seoyeonQueue = [];
  return arrived;
}

export function startDayMorning(dayNum) {
  const dObj = runtime.DAYS_DATA[dayNum];
  if (!dObj) return;
  document.body.classList.remove('cutscene-on');
  resetDayState(dayNum);
  const s = runtime.state;
  if (isD3OverhaulActive(s)) initDayTools(dayNum, dObj, s);
  s.dayMeasureQuota = calculateDayMeasureQuota(dayNum, s.meterLv, dObj);

  const newsEl = $('morning-newspaper');
  const hlEl = $('newspaper-headline');
  if (newsEl && hlEl) {
    const hl = getMorningHeadline(dayNum);
    const prevEvLine = (!s.sliceMode && isD3OverhaulActive(Object.assign({}, s, { day: dayNum - 1 }))) ? getNextMorningNews(dayNum, s.flags) : '';
    const d30SummaryLine = (dayNum === 30 && !s.sliceMode) ? buildD30TrackingSummary(s.flags) : '';
    const evLine = [prevEvLine, d30SummaryLine].filter(Boolean).join(' / ');
    newsEl.style.display = (hl || evLine) ? 'block' : 'none';
    if (hl) hlEl.textContent = hl;
    let subEl = document.getElementById('newspaper-subline');
    if (evLine) {
      if (!subEl) {
        subEl = document.createElement('div');
        subEl.id = 'newspaper-subline';
        subEl.className = 'newspaper-subline';
        newsEl.appendChild(subEl);
      }
      subEl.textContent = '▶ [속보] ' + evLine;
      subEl.style.display = 'block';
    } else if (subEl) {
      subEl.style.display = 'none';
      subEl.textContent = '';
    }
  }

  if (s.seoyeonSadDays > 0) s.seoyeonSadDays--;
  applyMorningIntel(dayNum, dObj);
  const arrivedNotes = deliverSeoyeonNotes(dayNum);
  // 25차 P2-A1: 새로고침→이어하기로 아침 화면을 다시 그릴 때도 오늘 날짜의 쪽지를
  // seoyeonNotes에서 다시 보여준다. deliverSeoyeonNotes는 첫 렌더에서만 쪽지를
  // 반환하므로, 재렌더에서는 arrivedNotes가 비어 D2 서연 쪽지가 사라졌다.
  const notesToShow = arrivedNotes.length > 0 ? arrivedNotes
    : (Array.isArray(s.seoyeonNotes) ? s.seoyeonNotes.filter(n => n.day === dayNum) : []);

  saveProgress();
  saveBranchSnap(dayNum);

  $('notice-title').textContent = '[' + dObj.noticeTitle + ']';
  $('notice-meta').textContent = dObj.noticeMeta;
  const noticeList = (dObj.noticeItems || []).concat(
    (isD3OverhaulActive(s) && Array.isArray(dObj.overhaulNoticeItems)) ? dObj.overhaulNoticeItems : []
  );
  $('notice-body').innerHTML =
    noticeList.map(it => '<div class="notice-section">' + escapeHtml(it) + '</div>').join('') +
    (dObj.noticeExamples ? '<div class="notice-example">' + escapeHtml(dObj.noticeExamples) + '</div>' : '') +
    '<div style="font-size:0.84rem;color:#534D42;margin-top:8px;">오늘 대기열: ' + dObj.cargos.length + '건 · 근무 시간: 오전 8:00 ~ ' + formatClock12(getShiftMaxMins(dayNum)) + ' (위쪽 시계는 현재 시각입니다. 남은 시간이 아닙니다.)</div>';

  // GDD §6.4: 후반 단순 통과 화물 무료 대조 카드 안내
  const lcNote = runtime.LATE_CHECKS && runtime.LATE_CHECKS.morningNotes && runtime.LATE_CHECKS.morningNotes[String(dayNum)];
  if (lcNote && isD3OverhaulActive(s)) {
    $('notice-body').innerHTML += '<div class="notice-section morning-late-check">' + escapeHtml(lcNote) + '</div>';
  }

  // GDD §6.3: 비상 보급권 (D25+, 잔고 부족 시 캠페인 1회, 엄격 난이도 제외)
  const inv = ensureInvestigationState(s);
  if (dayNum >= 25 && isEmergencyVoucherAllowed(s) && s.credits < 6 && !inv.emergencyVoucherGranted) {
    inv.emergencyVoucherGranted = true;
    inv.emergencyVoucherAvailable = true;
    $('notice-body').innerHTML += '<div class="notice-section" style="border-color:#0284C7;color:#0C4A6E;font-weight:700;">[비상 보급권 지급] 잔고가 약품값보다 적어 조사 수첩용 약품(루미놀 또는 요오드) 1회 무료 보급권이 지급되었습니다. (생활비 대체 불가)</div>';
    saveProgress();
  }

  // 13차 P1-1: 의심(S)이 70 이상이면 구제(자수 소명서)의 존재를 아침 공문에 한 번만 알린다.
  // 구제는 정산 화면 작은 글씨로만 설명되어 있어, 모르는 플레이어는 감사로 죽기까지 그 존재를 모른다.
  if (s.S >= 70 && !s.flags['reliefHintShown']) {
    s.flags['reliefHintShown'] = true;
    $('notice-body').innerHTML += '<div class="notice-section" style="border-color:var(--stamp-deny);color:var(--stamp-deny);font-weight:700;">⚠ 의심(S)이 ' + s.S + '로 높습니다. 감사 적발이 있으면 정산 화면에서 자수 소명서를 제출해 의심과 평정을 되돌릴 수 있습니다. (자수 소명서: −₵15 · 의심 −8 · 평정 +2)</div>';
    saveProgress();
  }

  // 17차 §3-3 #1: 의심(S)이 60 이상이면 아침 공문에 감사 예고 한 줄을 넣는다.
  // P1-1 구제 배너와는 별개다 — 예고(감사 전 경고) vs 사후 안내(구제 방법).
  // 처음 60을 넘는 아침에만 뜬다. 매일 반복되면 배경 문구가 되기 때문이다.
  // S가 60 아래로 떨어지면 플래그를 내려, 다시 넘을 때 또 알린다.
  if (s.S >= 60 && !s.flags['auditPreviewActive']) {
    s.flags['auditPreviewActive'] = true;
    $('notice-body').innerHTML += '<div class="notice-section" style="border-color:#B7791F;color:#8A6D1B;font-weight:700;">이번 주 제7창구가 표본 감사 대상입니다. 의심(S)이 ' + s.S + '로 높으니 오늘 판정에 각별히 주의하세요.</div>';
    saveProgress();
  } else if (s.S < 60 && s.flags['auditPreviewActive']) {
    s.flags['auditPreviewActive'] = false;
    saveProgress();
  }

  // GDD §6.5: 어제 결과 답장 1통 (방화 > 손상 민원 > 이름 있는 인물 > 일반 답장)
  if (!s.sliceMode && isD3OverhaulActive(Object.assign({}, s, { day: dayNum - 1 })) && dayNum > 1) {
    const evReply = getNextMorningNews(dayNum, s.flags);
    const burnedReply = s.prevDayStats && s.prevDayStats.burnedCount > 0 ? '어제 창구에서 종이 소실 민원이 접수되었습니다. (촛불 과열 주의)' : '';
    const replyLine = evReply ? ('어제의 사건 결과: ' + evReply) : (burnedReply || ((s.pendingMercyLetters && s.pendingMercyLetters[0]) ? s.pendingMercyLetters[0].text : ''));
    if (replyLine) {
      $('notice-body').innerHTML += '<div class="notice-section morning-reply-card"><strong>[어제 창구의 여운]</strong> ' + escapeHtml(replyLine) + '</div>';
    }
  }

  $('notice-seoyeon').style.display = notesToShow.length > 0 ? 'block' : 'none';
  if (notesToShow.length > 0) {
    $('notice-seoyeon').innerHTML = '<strong>서연의 아침 쪽지:</strong><br>' + notesToShow.map(n => escapeHtml(n.text)).join('<br>');
  }
  showScreen('screen-morning');
}

function resolveNightAudits() {
  const s = runtime.state;
  let detectedCount = 0;
  let mercyPassed = 0;
  const caughtLogs = [];

  s.dayAuditQueue.forEach(item => {
    if (item.detected) {
      detectedCount++;
      addWarning('야간 감사 적발 (' + item.cargo.visitor + ')');
      // 13차 P1-1: 하루 S 상승 상한(+15) — 감사 복권이 하루 만에 캠페인을 끝내는 것을 막는다.
      applySuspicion(s, auditHitSIncrease(item.grade, s.day));
      caughtLogs.push('• [적발] ' + escapeHtml(item.cargo.visitor) + ' 화물 → 경고');
      if (item.cargo.resistance) s.T = Math.min(100, s.T + 1);
    } else if (item.cargo.memory) {
      s.M++;
      s.dayRestorations.push({ type: 'M', cargo: item.cargo });
      if (item.cargo.resistance) s.T = Math.min(100, s.T + 2);
    } else {
      s.totalMercyPassed = (s.totalMercyPassed || 0) + 1;
      mercyPassed++;
      if (!Array.isArray(s.pendingMercyLetters)) s.pendingMercyLetters = [];
      if (s.pendingMercyLetters.length < 2 && !s.pendingMercyLetters.some(l => l.from === item.cargo.visitor)) {
        s.pendingMercyLetters.push({
          from: item.cargo.visitor,
          text: mercyLetterText(item.cargo.visitor, item.cargo.kind, item.cargo.id)
        });
      }
    }

    const resCode = item.detected ? 'CAUGHT' : 'SLIPPED';
    if (s.flags[item.cargo.id] === 'PASS') s.flags[item.cargo.id] = resCode;
    const pending = s.dayPendingSettleFlags.find(p => p.cargo.id === item.cargo.id);
    if (pending) {
      for (const [fk, spec] of Object.entries(pending.map)) {
        if (spec && typeof spec === 'object' && spec[resCode] !== undefined) {
          if (typeof spec[resCode] === 'number' && fk.startsWith('rel.')) {
            s.flags[fk] = (Number(s.flags[fk]) || 0) + spec[resCode];
          } else {
            s.flags[fk] = spec[resCode];
          }
        }
      }
    }
  });

  s.dayWrongDenyReasons.forEach(msg => { addWarning(msg); caughtLogs.push('• [경고] ' + escapeHtml(msg)); });
  s.dayComplaints.forEach(msg => { addWarning(msg); caughtLogs.push('• [민원] ' + escapeHtml(msg)); });

  // 보완 1: 봉투를 열어본 화물을 도장 없이 방치한 경우 직무 유기 경고 1건 (의심 추가 없음)
  if (s.currentCargo && s.envelopeOpened && !s.stamped) {
    const msg = '개봉 화물 미결 방치 (' + s.currentCargo.visitor + ')';
    addWarning(msg);
    caughtLogs.push('• [경고] ' + escapeHtml(msg));
  }

  // 폭주일 미처리 경고를 스트릭·보너스 판정보다 먼저 처리
  const d = runtime.DAYS_DATA[s.day];
  const totalCargos = (d.cargos || []).length;
  const remainingQ = Math.max(0, totalCargos - s.queueIndex);
  const processedRatio = totalCargos > 0 ? Math.min(1, s.dayProcessed / totalCargos) : 0;
  if (SURGE_DAYS.has(s.day) && remainingQ >= GAME_CONFIG.SURGE_MAX_UNPROCESSED) {
    addWarning('대기열 폭주 미처리 ' + remainingQ + '명 잔류');
    caughtLogs.push('• [경고] 대기열 폭주 미처리 ' + remainingQ + '명');
  }

  // 보완 2·3: 0건 태업 차단, 처리율 비례 스트릭 회복, 전원 정답은 90% 이상(폭주일 예외)
  const hasProcessed = s.dayProcessed > 0;
  const meetsAllCorrectQuota = SURGE_DAYS.has(s.day)
    ? (remainingQ < GAME_CONFIG.SURGE_MAX_UNPROCESSED)
    : (processedRatio >= GAME_CONFIG.ALL_CORRECT_MIN_RATIO);
  const allCorrect = hasProcessed && meetsAllCorrectQuota && isNonRedactAllCorrect(s.dayReviewLog);
  let streakRecovery = 0;
  let streakSRelief = 0;
  let allCorrectBonus = 0;

  // P1-2: 사유 오기입 경고는 경고·감봉은 그대로 두되, 회복 차단에서는 제외한다.
  const reasonErrorCount = (s.dayWrongDenyReasons || []).length;
  if (isPerfectDayForRecovery({ detectedCount, dayWarnings: s.dayWarnings, reasonErrorCount, hasProcessed })) {
    s.consecutivePerfectDays = (s.consecutivePerfectDays || 0) + 1;
    const baseRecovery = Math.min(6, s.consecutivePerfectDays * 2);
    streakRecovery = Math.round(baseRecovery * processedRatio);
    if (streakRecovery > 0) s.rating = Math.min(100, s.rating + streakRecovery);
    streakSRelief = processedRatio >= GAME_CONFIG.DILIGENCE_MIN_RATIO ? 2 : (processedRatio >= 0.25 ? 1 : 0);
    if (streakSRelief > 0) s.S = Math.max(0, s.S - streakSRelief);
    if (allCorrect) {
      allCorrectBonus = GAME_CONFIG.ALL_CORRECT_BONUS;
      s.rating = Math.min(100, s.rating + 1);
    }
  } else {
    s.consecutivePerfectDays = 0;
  }

  const denied = s.dayReviewLog.filter(r => String(r.action || '').startsWith('압수')).length;
  const passed = s.dayReviewLog.filter(r => String(r.action || '').startsWith('통과')).length;
  const edited = s.dayReviewLog.filter(r => String(r.action || '').startsWith('수정')).length;
  s.prevDayStats = {
    day: s.day,
    processed: s.dayProcessed,
    denied,
    passed,
    mercyPassed,
    edited,
    warnings: s.dayWarnings,
    detected: detectedCount,
    allCorrect
  };

  return { detectedCount, caughtLogs, streakRecovery, streakSRelief, allCorrectBonus, allCorrect, processedRatio };
}

// 13차 P1-2: 조기 퇴근 — 대기열이 남아 있어도 퇴근할 수 있다. 미처리 화물은 반송(감사 대상 아님) 처리되며,
// 기존 "방치 시 반송" 규칙과 같다. 미처리 화물이 있으면 확인 모달을 먼저 띄운다.
// (리베이스 통합: UX 패스 공용 confirmModal로 묻는다.)
export async function requestEarlyRetire() {
  const s = runtime.state;
  const d = runtime.DAYS_DATA[s.day];
  const remaining = Math.max(0, d.cargos.length - s.queueIndex);
  if (remaining <= 0) { openSettlement(); return; }
  const ok = await confirmModal({
    title: '조기 퇴근',
    body: '미처리 화물 ' + remaining + '건이 남아 있습니다. 남은 화물은 반송되며 오늘은 정산합니다.',
    okLabel: '퇴근한다',
    cancelLabel: '계속 근무'
  });
  if (ok) openSettlement();
}

function getSuspicionPresentation(suspicion) {
  if (suspicion >= 70) {
    return { band: '해고 임박', color: 'var(--stamp-deny)', clue: '※ 집 앞에 낯선 차가 세워져 있다.' };
  }
  if (suspicion >= 50) {
    return { band: '위험', color: '#D98E32', clue: '※ 감찰관이 창구 앞에서 한참을 멈춰 서 있었다.' };
  }
  if (suspicion >= 30) {
    return { band: '주의', color: 'inherit', clue: '※ 퇴근길, 국장이 당신을 한 번 더 오래 쳐다보았다.' };
  }
  return { band: '안전', color: 'inherit', clue: '' };
}

function processPostAuditProgress(s, d) {
  // 13차 P1-4: 평정 70 미만 3일 연속이면 오늘 저녁에 서연 조언 쪽지를 준다(기존 서연 조언 시스템 활용).
  const lowTrack = trackLowRatingDays(s.lowRatingDays || 0, s.rating);
  s.lowRatingDays = lowTrack.lowDays;
  if (lowTrack.shouldAdvise && s.seoyeonHealth !== '사망' && s.seoyeonSadDays === 0) {
    if (!Array.isArray(s.eveningAdviceNotes)) s.eveningAdviceNotes = [];
    s.eveningAdviceNotes.push({ day: s.day, text: '요즘 판정이 흔들려. 대조 도구 써봤어? 신고서랑 원본을 겹쳐보면 틀린 곳이 보여. 경계선 근처 낱말은 정밀 측정으로 재보는 것도 잊지 마.' });
    s.lowRatingDays = 0;
  }

  // 13차 P1-5: 이정표 달성 — 축하금(개당 ₵5)을 정산 수입에 더하고, 오늘 저녁에 축하 쪽지를 준다.
  const newMilestones = checkMilestones(s);
  newMilestones.forEach(m => { s.milestonesClaimed[m.id] = true; });
  const milestoneBonus = newMilestones.length * GAME_CONFIG.MILESTONE_BONUS;
  if (newMilestones.length > 0) {
    s.eveningMilestoneNotes = newMilestones.map(m => ({ id: m.id, text: m.text }));
  }

  // 14차 P2-9: 직급 달성 — 이정표와 같은 패턴으로, 오늘 저녁에 칭호 축하 쪽지를 준다(축하금은 없다).
  const newRanks = checkRanks(s);
  newRanks.forEach(r => { s.ranksClaimed[r.id] = true; });
  if (newRanks.length > 0) {
    if (!Array.isArray(s.eveningRankNotes)) s.eveningRankNotes = [];
    newRanks.forEach(r => {
      s.eveningRankNotes.push({ id: r.id, text: '직급 달성! 「' + r.name + '」 — ' + rankPerkText(r) + ' 특전이 적용됩니다.' });
    });
  }

  if (d && Array.isArray(d.cargos)) {
    d.cargos.forEach(c => {
      if (Array.isArray(c.hiddenLayers) && c.hiddenLayers.length > 0) {
        applyHiddenLayerOutcome(c, 'unprocessed', s);
      }
    });
  }

  return { newMilestones, milestoneBonus };
}

function renderSettleIncomeLines(s, d, ctx) {
  $('settle-date').textContent = d.dateLabel + ' 퇴근 정산';
  $('settle-rating-badge').textContent = '평정 ' + s.rating;
  // 25차 P3-A6: 첫 경고는 주의(감봉 없음)인데 정산 행이 항상 '(감봉)'으로 표시됐다.
  // 감봉이 실제로 나간 날만 '(감봉)', 경고만 있는 날은 '(주의)', 경고가 없으면 표기 없음.
  const warnLabel = s.dayWarnings === 0 ? '경고 0건'
    : (s.dayFines > 0 ? '경고 ' + s.dayWarnings + '건 (감봉)' : '경고 ' + s.dayWarnings + '건 (주의)');
  $('settle-lines').innerHTML =
    '<div class="settle-line"><span>기본 일당</span><span>₵' + ctx.basePay + '</span></div>'
    + '<div class="settle-line"><span>처리 수당 (일반 ' + ctx.normalProcessed + '건 × ₵' + GAME_CONFIG.PROC_PAY_NORMAL + (ctx.redactProcessed > 0 ? (' · 먹칠 ' + ctx.redactProcessed + '건 × ₵' + GAME_CONFIG.PROC_PAY_REDACT) : '') + ')</span><span>₵' + ctx.procPay + '</span></div>'
    + (ctx.tutorialStipend > 0 ? '<div class="settle-line"><span>튜토리얼 수당 (첫 출근 훈련)</span><span>+₵' + ctx.tutorialStipend + '</span></div>' : '')
    + (s.dayBonus > 0 ? '<div class="settle-line"><span>수정·급행·대조 보너스</span><span>+₵' + s.dayBonus + '</span></div>' : '')
    + (ctx.allCorrectBonus > 0 ? '<div class="settle-line"><span>무결점 전원 일치 보너스 (평정 +1)</span><span>+₵' + ctx.allCorrectBonus + '</span></div>' : '')
    + (ctx.streakRecovery > 0 ? '<div class="settle-line"><span>연속 무경고 회복 (' + s.consecutivePerfectDays + '일 연속' + (ctx.streakSRelief > 0 ? (' · 의심 -' + ctx.streakSRelief) : '') + ')</span><span>평정 +' + ctx.streakRecovery + '</span></div>' : '')
    + (ctx.diligence > 0 ? '<div class="settle-line"><span>성실 수당 (평정 80↑)</span><span>+₵' + ctx.diligence + '</span></div>' : '')
    + (ctx.resBonus > 0 ? '<div class="settle-line"><span>레지스탕스 사례금</span><span>+₵' + ctx.resBonus + '</span></div>' : '')
    + (ctx.milestoneBonus > 0 ? '<div class="settle-line"><span>이정표 달성 축하금 (' + ctx.newMilestones.map(m => m.label).join(', ') + ')</span><span>+₵' + ctx.milestoneBonus + '</span></div>' : '')
    + '<div class="settle-line ' + (s.dayFines > 0 ? 'neg' : '') + '"><span>' + warnLabel + '</span><span>' + (s.dayFines > 0 ? '-₵' + s.dayFines : '₵0') + '</span></div>'
    + (((s.investigation && s.investigation.chemSpentToday) || 0) > 0
      ? '<div class="settle-line chem-note"><span>약품 비용 (루미놀·요오드 · 즉시 차감 완료)</span><span>−₵' + s.investigation.chemSpentToday + '</span></div>'
      : '')
    + '<div class="settle-line total"><span>오늘 순수입</span><span>+₵' + ctx.income + '</span></div>';
}

function renderSettleAuditSection(s, { sampleCount, detectedCount, caughtLogs }) {
  const sPres = getSuspicionPresentation(s.S);
  const instantTxt = s.dayInstantCaught > 0 ? (' · 근무 중 즉시 적발 ' + s.dayInstantCaught + '건') : '';
  const auditHeader = sampleCount === 0
    ? ('[야간 표본 감사 보고] 야간 대상 없음 (적발 0건' + instantTxt + ')')
    : ('[야간 표본 감사 보고] 야간 대상 ' + sampleCount + '건 중 적발 ' + detectedCount + '건' + instantTxt);

  const hasAuditHit = detectedCount > 0 || s.dayInstantCaught > 0;
  const canHush = s.flags['#3'] !== '신고';
  const auditActionsHtml = hasAuditHit
    ? '<div class="audit-actions-row">'
      + '<div style="font-size:0.76rem;color:#9CB0C4;margin-bottom:6px;">※ 평정 회복 수단: 감사 적발이 있었다면 자수 소명서를 제출해 의심과 평정을 되돌릴 수 있습니다.</div>'
      + '<button id="btn-audit-confess" class="audit-action-btn">자수 소명서 (-₵' + GAME_CONFIG.AUDIT_CONFESS_COST + ' · 의심 -' + GAME_CONFIG.AUDIT_CONFESS_S_RELIEF + ' · 평정 +' + GAME_CONFIG.AUDIT_CONFESS_RATING_RELIEF + ')</button>'
      + (canHush ? '<button id="btn-audit-hush" class="audit-action-btn">암시장 기록 무마 (-₵' + GAME_CONFIG.AUDIT_HUSH_COST + ' · 의심 -' + GAME_CONFIG.AUDIT_HUSH_S_RELIEF + ' · 감봉 ₵10 환급)</button>' : '')
      + '</div>'
    : '';

  // 25차 P1-A1: 틀린 판정이 있는 날은 복기를 기본 펼침으로 연다.
  const hasReviewMiss = s.dayReviewLog.some(r => !r.ok);
  const reviewHtml = s.dayReviewLog.length
    ? '<details' + (hasReviewMiss ? ' open' : '') + ' style="margin-top:8px;border-top:1px dashed #354556;padding-top:6px;"><summary style="cursor:pointer;color:#9CB0C4;font-size:0.78rem;">오늘 심사 복기 보기 (' + s.dayReviewLog.filter(r => r.ok).length + '/' + s.dayReviewLog.length + '건 규정 일치)</summary>'
      + '<div style="margin-top:6px;display:flex;flex-direction:column;gap:3px;font-size:0.75rem;">'
      + s.dayReviewLog.map(r => {
          const hint = !r.ok ? reviewHintFor(r.expected) : '';
          return '<div>' + (r.ok ? '✓ ' : '△ ') + escapeHtml(r.visitor) + ' — 내 판정: <strong>' + escapeHtml(r.action) + '</strong> / 규정: ' + escapeHtml(r.expected) + '</div>'
            + (hint ? '<div class="review-hint">' + escapeHtml(hint) + '</div>' : '');
        }).join('')
      + '</div></details>'
    : '';

  const refreshSettleSLine = () => {
    const cur = getSuspicionPresentation(s.S);
    const line = $('settle-s-line');
    if (line) {
      line.textContent = '현재 의심(S): ' + s.S + '/100 · ' + cur.band;
      line.style.color = cur.color;
    }
    const clue = $('settle-s-clue');
    if (clue) {
      clue.textContent = cur.clue;
      clue.style.display = cur.clue ? '' : 'none';
    }
  };

  const sWarnBanner = s.S >= 70
    ? '<div class="settle-warn-banner">⚠ 의심(S) ' + s.S + ' — 해고 임박. 감사 적발이 있었다면 아래 자수 소명서로 의심과 평정을 되돌릴 수 있습니다. (자수 소명서: −₵15 · 의심 −8 · 평정 +2)</div>'
    : '';

  $('settle-audit').innerHTML =
    sWarnBanner
    + '<div style="font-weight:800;margin-bottom:4px;">' + auditHeader + '</div>'
    + '<div id="settle-s-line" style="margin-top:2px;font-weight:800;color:' + sPres.color + ';">현재 의심(S): ' + s.S + '/100 · ' + sPres.band + '</div>'
    + (caughtLogs.length ? caughtLogs.join('<br>') : '적발된 건이 없습니다.')
    + '<div id="settle-s-clue" style="margin-top:6px;color:var(--stamp-deny);' + (sPres.clue ? '' : 'display:none;') + '">' + sPres.clue + '</div>'
    + auditActionsHtml
    + reviewHtml;

  if ($('btn-audit-confess')) {
    $('btn-audit-confess').addEventListener('click', () => {
      const avail = s.credits + s._settleIncome - calcSettleTotalCost();
      if (avail < GAME_CONFIG.AUDIT_CONFESS_COST) { toast('잔고가 부족합니다 (₵' + GAME_CONFIG.AUDIT_CONFESS_COST + ' 필요).', 'warn'); return; }
      s._settleIncome -= GAME_CONFIG.AUDIT_CONFESS_COST;
      s.S = Math.max(0, s.S - GAME_CONFIG.AUDIT_CONFESS_S_RELIEF);
      s.rating = Math.min(100, s.rating + GAME_CONFIG.AUDIT_CONFESS_RATING_RELIEF);
      $('settle-rating-badge').textContent = '평정 ' + s.rating;
      $('btn-audit-confess').disabled = true;
      $('btn-audit-confess').textContent = '✓ 자수 소명서 제출 완료';
      refreshSettleSLine();
      toast('자수 소명서 제출: 의심 -' + GAME_CONFIG.AUDIT_CONFESS_S_RELIEF + ', 평정 +' + GAME_CONFIG.AUDIT_CONFESS_RATING_RELIEF);
      renderSettleExpenses();
    });
  }
  if ($('btn-audit-hush')) {
    $('btn-audit-hush').addEventListener('click', () => {
      const netCost = GAME_CONFIG.AUDIT_HUSH_COST - Math.min(10, s.dayFines);
      const avail = s.credits + s._settleIncome - calcSettleTotalCost();
      if (avail < netCost) { toast('잔고가 부족합니다 (순비용 ₵' + netCost + ' 필요).', 'warn'); return; }
      s._settleIncome -= netCost;
      s.S = Math.max(0, s.S - GAME_CONFIG.AUDIT_HUSH_S_RELIEF);
      $('btn-audit-hush').disabled = true;
      $('btn-audit-hush').textContent = '✓ 암시장 기록 무마 완료';
      refreshSettleSLine();
      toast('암시장 기록 무마: 의심 -' + GAME_CONFIG.AUDIT_HUSH_S_RELIEF + (s.dayFines > 0 ? ', 감봉 일부 환급' : ''));
      renderSettleExpenses();
    });
  }
}

export function openSettlement() {
  triggerFirstTimeGuide('ev_settlement');
  const s = runtime.state;
  // 14차 P2-8: 정산 화면으로 나가면 사무실 앰비언스를 멈춘다.
  SFX.stopAmbience();
  // (B) 정산 멱등성 가드 — 같은 날 두 번 실행되면 두 번째 호출은 즉시 반환한다.
  if (s.settledDay === s.day) return;
  s.settledDay = s.day;
  s.clockRunning = false;
  if (runtime.timers.clock) clearInterval(runtime.timers.clock);

  const sampleCount = s.dayAuditQueue.length;
  // 15차 P3-3: 야간 감사 경고 토스트가 정산 내용을 가리지 않게, 정산 박스 안쪽으로 보낸다.
  setToastInlineSettlement(true);
  const { detectedCount, caughtLogs, streakRecovery, streakSRelief, allCorrectBonus, processedRatio } = resolveNightAudits();

  const d = runtime.DAYS_DATA[s.day];
  const { newMilestones, milestoneBonus } = processPostAuditProgress(s, d);

  const resBonus = (s.T >= GAME_CONFIG.RESISTANCE_TRUST_MIN && s.prevResPassed > 0)
    ? (s.prevResPassed * GAME_CONFIG.RESISTANCE_BONUS_PER_CARGO) : 0;
  s.prevResPassed = s.dayAuditQueue.filter(it => !it.detected && it.cargo.resistance).length;

  const basePay = GAME_CONFIG.BASE_PAY;
  const redactProcessed = s.dayRedactedCount || 0;
  const normalProcessed = Math.max(0, s.dayProcessed - redactProcessed);
  const procPay = normalProcessed * GAME_CONFIG.PROC_PAY_NORMAL + redactProcessed * GAME_CONFIG.PROC_PAY_REDACT;
  const diligence = (s.rating >= GAME_CONFIG.DILIGENCE_RATING_MIN && processedRatio >= GAME_CONFIG.DILIGENCE_MIN_RATIO)
    ? GAME_CONFIG.DILIGENCE_BONUS : 0;
  const tutorialStipend = s.day === 1 ? GAME_CONFIG.TUTORIAL_STIPEND : 0;
  const income = Math.max(0, basePay + procPay + tutorialStipend + s.dayBonus + allCorrectBonus + diligence + resBonus + milestoneBonus - s.dayFines);
  s._settleIncome = income;
  s._settleLines = { basePay, procPay, tutorialStipend, normalProcessed, redactProcessed, dayBonus: s.dayBonus, allCorrectBonus, diligence, resBonus, milestoneBonus, milestoneNames: newMilestones.map(m => m.label), dayFines: s.dayFines };

  const costs = calculateDailyCosts(s.day, s.seoyeonHealth, s.medExempt, s.coldMedDue);
  let rem = s.credits + income;
  const autoCheck = (c) => { if (c > 0 && rem >= c) { rem -= c; return true; } return false; };
  runtime.settleDraft = {
    ...costs,
    payRent: autoCheck(costs.rentCost),
    payFood: autoCheck(costs.foodCost),
    payHeat: autoCheck(costs.heatCost),
    payMed: autoCheck(costs.medCost),
    payCold: autoCheck(costs.coldCost),
    buyLv2: false, buyLv3: false, buyCoat: false, buyEmerg: false, buyBM: false, buyTip: false
  };

  renderSettleIncomeLines(s, d, {
    basePay, procPay, tutorialStipend, normalProcessed, redactProcessed,
    allCorrectBonus, streakRecovery, streakSRelief, diligence, resBonus,
    milestoneBonus, newMilestones, income
  });
  renderSettleAuditSection(s, { sampleCount, detectedCount, caughtLogs });

  renderSettleExpenses();
  showScreen('screen-settlement');
}

function calcSettleTotalCost() {
  const dr = runtime.settleDraft;
  let cost = 0;
  if (dr.payRent) cost += dr.rentCost;
  if (dr.payFood) cost += dr.foodCost;
  if (dr.payHeat) cost += dr.heatCost;
  if (dr.payMed) cost += dr.medCost;
  if (dr.payCold) cost += dr.coldCost;
  if (dr.buyLv2) cost += GAME_CONFIG.UPGRADE_LV2_COST;
  if (dr.buyLv3) cost += GAME_CONFIG.UPGRADE_LV3_COST;
  if (dr.buyCoat) cost += GAME_CONFIG.COAT_COST;
  if (dr.buyEmerg) cost += GAME_CONFIG.EMERG_MED_COST;
  if (dr.buyBM) cost += GAME_CONFIG.BLACK_MARKET_COST;
  if (dr.buyTip) cost += GAME_CONFIG.PARK_TIP_COST;
  return cost;
}

export function renderSettleExpenses() {
  const s = runtime.state;
  const dr = runtime.settleDraft;
  const finalCredits = s.credits + s._settleIncome - calcSettleTotalCost();

  const items = [
    { id: 'exp-rent', key: 'payRent', label: '집세', cost: dr.rentCost },
    { id: 'exp-food', key: 'payFood', label: '식비', cost: dr.foodCost }
  ];
  if (dr.heatCost > 0) items.push({ id: 'exp-heat', key: 'payHeat', label: '난방비', cost: dr.heatCost });
  if (dr.medCost > 0) items.push({ id: 'exp-med', key: 'payMed', label: '서연 약값', cost: dr.medCost });
  if (dr.coldCost > 0) items.push({ id: 'exp-cold', key: 'payCold', label: '하람 감기약', cost: dr.coldCost });

  $('settle-expenses').innerHTML = items.map(it => {
    const checked = dr[it.key];
    const disabled = !checked && finalCredits < it.cost;
    return '<div id="' + it.id + '" class="expense-toggle ' + (checked ? 'checked' : '') + ' ' + (disabled ? 'disabled' : '') + '"><span>' + (checked ? '☑' : '☐') + ' ' + it.label + '</span><strong>₵' + it.cost + '</strong></div>';
  }).join('');

  items.forEach(it => {
    $(it.id).addEventListener('click', () => {
      if (!dr[it.key] && finalCredits < it.cost) return;
      dr[it.key] = !dr[it.key];
      renderSettleExpenses();
    });
  });

  const opts = [];
  if (s.day >= 8 && s.meterLv === 1) opts.push({ key: 'buyLv2', label: '측정기 Lv2 (문장모드·±4)', cost: GAME_CONFIG.UPGRADE_LV2_COST });
  if (s.day >= 18 && s.meterLv === 2) opts.push({ key: 'buyLv3', label: '측정기 Lv3 (±2/±1)', cost: GAME_CONFIG.UPGRADE_LV3_COST });
  if (s.day === 13 && !s.flags['외투']) opts.push({ key: 'buyCoat', label: '하람 겨울 외투', cost: GAME_CONFIG.COAT_COST });
  if (s.day === 20 && s.seoyeonHealth !== '사망') opts.push({ key: 'buyEmerg', label: '서연 응급비', cost: GAME_CONFIG.EMERG_MED_COST });
  if (s.day >= 9 && s.flags['#3'] !== '신고') opts.push({ key: 'buyBM', label: '암시장 단어장(내일)', cost: GAME_CONFIG.BLACK_MARKET_COST });
  if (s.day >= 12 && s.day <= 20) opts.push({ key: 'buyTip', label: '박 주임 귀띔(내일)', cost: GAME_CONFIG.PARK_TIP_COST });

  $('settle-opt-wrap').style.display = opts.length > 0 ? 'block' : 'none';
  if (opts.length > 0) {
    $('settle-opt-expenses').innerHTML = opts.map(o => {
      const on = dr[o.key];
      const dis = !on && finalCredits < o.cost;
      return '<button class="opt-expense-btn ' + (on ? 'bought' : '') + '" data-opt-key="' + o.key + '" data-opt-cost="' + o.cost + '" ' + (dis ? 'disabled' : '') + '>' + (on ? '✓ ' : '+ ') + o.label + ' ₵' + o.cost + '</button>';
    }).join('');
    $('settle-opt-expenses').querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => {
        const k = b.dataset.optKey, c = Number(b.dataset.optCost);
        if (!dr[k] && finalCredits < c) return;
        dr[k] = !dr[k];
        renderSettleExpenses();
      });
    });
  }

  $('settle-final-credits').textContent = '₵' + finalCredits;
  const nextFoodMissed = dr.payFood ? 0 : s.foodMissed + 1;
  const previewFam = s.familyGone ? '윤희·하람 떠남' : (nextFoodMissed >= 3 ? '윤희·하람 귀가 예정' : (nextFoodMissed === 2 ? '허약' : (nextFoodMissed === 1 ? '배고픔' : '보통')));
  const previewMed = s.seoyeonHealth === '사망' ? '사망' : (dr.medCost > 0 && !dr.payMed ? (s.medMissed >= 2 ? '사망 위험' : (s.medMissed === 1 ? '위독' : '아픔')) : s.seoyeonHealth);
  $('settle-family').textContent = '가족 상태 예상: 윤희·하람 ' + previewFam + ' / 서연 ' + previewMed;
  const famBar = $('settle-family');
  if (famBar && famBar.parentNode) {
    let wgEl = document.getElementById('settle-winter-goal');
    if (!wgEl) {
      wgEl = document.createElement('div');
      wgEl.id = 'settle-winter-goal';
      wgEl.className = 'settle-winter-goal';
      famBar.parentNode.insertBefore(wgEl, famBar);
    }
    const willPayAll = didPayAllRequiredToday(dr, dr);
    const wg = getWinterGoalProgress(s);
    const nextDays = Math.min(30, wg.days + (willPayAll ? 1 : 0));
    const paidToday = calcSettleTotalCost();
    const tmCosts = s.day < 30 ? calculateDailyCosts(s.day + 1, previewMed, s.medExempt, s.coldMedDue) : null;
    const tmSum = tmCosts ? (tmCosts.rentCost + tmCosts.foodCost + tmCosts.heatCost + tmCosts.medCost + tmCosts.coldCost) : 0;
    const msLine = getWinterMilestoneLine(s.day, nextDays);
    wgEl.innerHTML =
      '<div class="swg-head"><span>우리 집 겨울나기: ' + nextDays + '/30일' + (willPayAll ? ' (+1일)' : '') + '</span>'
      + '<span>오늘 지출 ₵' + paidToday + (tmCosts ? (' · 내일 예상 ₵' + tmSum) : '') + '</span></div>'
      + '<div class="winter-bar wide"><span class="winter-bar-fill" style="width:' + Math.round((nextDays / 30) * 100) + '%"></span></div>'
      + (msLine ? '<div class="swg-ms">' + escapeHtml(msLine) + '</div>' : '');
  }
}

export function confirmSettlement() {
  const s = runtime.state;
  // 15차 P3-3: 정산을 떠나면 토스트를 다시 떠다니는 오버레이로 돌린다.
  setToastInlineSettlement(false);
  // (P1) 정산 화면이 뜨기 전(오늘 정산 미실행)에는 확정하지 않는다.
  // 정산 확정 버튼이 숨은 상태로 클릭되면 _settleIncome이 undefined라 잔고가 NaN이 된다.
  if (s.settledDay !== s.day) return;
  const dr = runtime.settleDraft;
  s.credits = s.credits + s._settleIncome - calcSettleTotalCost();
  // D30은 퇴근 정산 뒤 바로 엔딩으로 가므로, 최종 정산 표시용 내역을 저장해 둔다.
  if (s.day === 30 && s._settleLines) {
    s._d30SettleSummary = Object.assign({}, s._settleLines, {
      income: s._settleIncome,
      costs: { rentCost: dr.rentCost, foodCost: dr.foodCost, heatCost: dr.heatCost, medCost: dr.medCost, coldCost: dr.coldCost },
      paid: { rent: dr.payRent, food: dr.payFood, heat: dr.payHeat, med: dr.payMed, cold: dr.payCold },
      paidTotal: calcSettleTotalCost()
    });
  }
  s.rentMissed = dr.payRent ? 0 : s.rentMissed + 1;
  s.foodMissed = dr.payFood ? 0 : s.foodMissed + 1;
  if (s.foodMissed >= 3) s.familyGone = true;
  if (didPayAllRequiredToday(dr, dr)) s.winterGoalDays = Math.min(30, (s.winterGoalDays || 0) + 1);
  if (dr.medCost > 0 && !dr.payMed) s.medEverMissed = true;
  evaluateAchievements('settle', { state: s, allCorrect: !!(s.prevDayStats && s.prevDayStats.allCorrect) });

  if (dr.heatCost > 0) {
    s.heatMissed = dr.payHeat ? 0 : s.heatMissed + 1;
    const coldLimit = (s.day >= 13 && !s.flags['외투']) ? 1 : 2;
    if (s.heatMissed >= coldLimit) s.coldMedDue = true;
  }
  if (dr.payCold) s.coldMedDue = false;

  if (dr.buyLv2) s.meterLv = 2;
  if (dr.buyLv3) s.meterLv = 3;
  if (dr.buyCoat) { s.flags['외투'] = true; s.flags['rel.윤희'] = (Number(s.flags['rel.윤희']) || 0) + 1; }
  if (dr.buyEmerg) s.flags['rel.윤희'] = (Number(s.flags['rel.윤희']) || 0) + 1;
  if (s.foodMissed >= 2 || s.rentMissed >= 2) s.flags['rel.윤희'] = (Number(s.flags['rel.윤희']) || 0) - 1;
  if (dr.buyBM) s.blackMarketBought = true;
  if (dr.buyTip) s.parkTipBought = true;

  if (dr.medCost > 0 && s.seoyeonHealth !== '사망') {
    if (dr.payMed) {
      s.medMissed = 0;
      s.seoyeonHealth = '보통';
    } else {
      const graceAvail = [5, 15, 25].filter(th => (s.M + s.E) >= th).length;
      if (graceAvail > s.medGraceUsed) {
        s.medGraceUsed++;
        toast('기억 안정 효과로 서연의 병세 악화가 하루 유예되었습니다.');
      } else {
        s.medMissed++;
        s.seoyeonHealth = s.medMissed >= 3 ? '사망' : (s.medMissed === 2 ? '위독' : '아픔');
      }
    }
  }
  if (s.day === 20 && !dr.buyEmerg && s.seoyeonHealth !== '사망') {
    s.seoyeonHealth = '위독';
    s.medMissed = Math.max(s.medMissed, 2);
  }

  // 16차 C안 B: S 판정만 저녁 뒤로 미룬다. E-02~E-04는 그대로 즉시 적용한다.
  // (기존에는 S 판정이 맨 먼저라, 평정 0·집세 미납과 겹치면 E-01이 먼저 떴다.
  //  이제는 E-02~E-04가 먼저 뜨고, S만 마지막 저녁 뒤에 확정한다.)
  if (s.rating <= 0) return showEnding('E-02', '반납된 도장', '해고 통지서가 책상 위에 놓였다. 국장이 당신의 손에서 세 개의 도장을 조용히 거두어 간다. "말은 지켰나? …아니, 이제는 대답하지 말게."');
  if (s.rentMissed >= 3) return showEnding('E-03', '주소 없음', '집세 3일 연속 미납으로 퇴거 명령이 집행되었다. 문패가 떼어진 현관을 등지고 돌아서자, 편지를 받을 주소마저 도시에서 사라진다.');
  if (s.seoyeonHealth === '사망' && s.familyGone) return showEnding('E-04', '빈 집', '불 꺼진 부엌에 혼자 앉아 있다. 식탁 위에는 서연이 평생 모아 둔 옛말 공책 한 권만이 바람에 넘어가고 있다.');
  if (s.S >= 100) {
    // 열릴 저녁에 볼 내용이 없으면 빈 저녁 화면을 보여주지 않고 바로 E-01로 간다.
    if (!hasEveningContent()) return showEnding('E-01', '압수된 사람', '정산 화면 위로 감찰관의 긴 그림자가 드리운다. 문이 열리고 당신의 심사관 증표가 회수된 다음 날, 제7창구 유리 너머에는 처음 보는 심사관이 앉아 있다.');
    // "S 100이면 마지막 저녁이 열린다" — 해고는 저녁 선택이 끝난 뒤 다시 본다.
    s.dismissalPending = true;
  }

// 23차: 퇴근길 전광판 — 오늘 복원이 있으면 저녁으로 가기 전에 전광판 장면을 먼저 보여준다.
  if (getCommuteWords().length > 0) {
    void playCommuteBillboard().then(() => openEvening());
    return;
  }

  openEvening();
}

// 16차 C안 B: S=100으로 해고가 보류된 날, 열릴 저녁에 볼 만한 내용이 있는지 본다.
// 대사·선택·컷씬·복원·쪽지가 전부 없으면 저녁을 열지 않고 바로 E-01로 간다.
// (D30은 저녁 데이터 자체가 없어, 상태 쪽지가 없을 때는 내용이 없다.)
// buildEveningDialogueLines/openEvening과 같은 출처를 읽되, 큐를 소모하지 않고 읽기만 한다.
export function hasEveningContent() {
  const s = runtime.state;
  const d = runtime.DAYS_DATA[s.day] || {};
  const ev = d.evening || {};
  // 상태 쪽지류 — 선처·이정표·직급·서연 조언 (저녁에 한 번만 렌더링되는 것들)
  if (Array.isArray(s.pendingMercyLetters) && s.pendingMercyLetters.length > 0) return true;
  if (Array.isArray(s.eveningMilestoneNotes) && s.eveningMilestoneNotes.length > 0) return true;
  if (Array.isArray(s.eveningRankNotes) && s.eveningRankNotes.length > 0) return true;
  if (Array.isArray(s.eveningAdviceNotes) && s.eveningAdviceNotes.length > 0) return true;
  // 가족 대사 (윤희 떠남 / 하람 배고픔)
  if (s.familyGone || s.foodMissed >= 1) return true;
  // 날짜 대사 — 저녁 인트로·국장 인터뷰/고백·추가 대사·다음 날 훅
  if ((d.eveningIntro || []).some(l => evalWhen(l.when))) return true;
  if (Array.isArray(ev.interview) && ev.interview.some(l => evalWhen(l.when))) return true;
  if (Array.isArray(ev.director) && ev.director.some(l => evalWhen(l.when))) return true;
  if (Array.isArray(ev.extra) && ev.extra.some(l => evalWhen(l.when))) return true;
  if (d.eveningHook && d.eveningHook.t && evalWhen(d.eveningHook.when)) return true;
  // 핵심 선택 (아직 안 한 경우)
  if (ev.event && evalWhen(ev.event.when) && !s.eveningEventDone) return true;
  // 저녁 컷씬
  if (getEveningCutscene(s.day, d)) return true;
  // 복원 시네마틱
  if (Array.isArray(s.dayRestorations) && s.dayRestorations.length > 0) return true;
  // 하람 옛말 대사
  if (Object.keys(s.driftWords || {}).length > 0 && s.day >= 4 && !s.familyGone) return true;
  // 서연 조언 박스 (조언 대상 단어가 있고 서연이 조언할 수 있을 때만 뜬다)
  if (s.day >= 2 && Array.isArray(s.daySeenWords) && s.daySeenWords.length > 0
    && s.seoyeonSadDays === 0 && !['아픔', '위독', '사망'].includes(s.seoyeonHealth)) return true;
  return false;
}

export function buildEveningDialogueLines(d, trackRel) {
  const s = runtime.state;
  const lines = [];
  if (Array.isArray(s.pendingMercyLetters) && s.pendingMercyLetters.length > 0) {
    s._todayMercyLetters = s.pendingMercyLetters.slice();
    s.pendingMercyLetters = [];
  }
  if (Array.isArray(s._todayMercyLetters) && s._todayMercyLetters.length > 0) {
    s._todayMercyLetters.forEach(item => {
      lines.push({ s: '익명의 쪽지', t: item.text });
    });
  }
  // 13차 P1-5: 오늘 달성한 이정표 축하 쪽지 — 선처 쪽지와 같은 방식으로 한 번만 렌더링한다.
  if (Array.isArray(s.eveningMilestoneNotes) && s.eveningMilestoneNotes.length > 0) {
    s._todayMilestoneNotes = s.eveningMilestoneNotes.slice();
    s.eveningMilestoneNotes = [];
  }
  if (Array.isArray(s._todayMilestoneNotes) && s._todayMilestoneNotes.length > 0) {
    s._todayMilestoneNotes.forEach(item => {
      lines.push({ s: '이정표', t: item.text });
    });
  }
  // 14차 P2-9: 오늘 달성한 직급 축하 쪽지 — 이정표 쪽지와 같은 방식으로 한 번만 렌더링한다.
  if (Array.isArray(s.eveningRankNotes) && s.eveningRankNotes.length > 0) {
    s._todayRankNotes = s.eveningRankNotes.slice();
    s.eveningRankNotes = [];
  }
  if (Array.isArray(s._todayRankNotes) && s._todayRankNotes.length > 0) {
    s._todayRankNotes.forEach(item => {
      lines.push({ s: '직급', t: item.text });
    });
  }
  if (Array.isArray(s.eveningAdviceNotes) && s.eveningAdviceNotes.length > 0) {
    s.eveningAdviceNotes.forEach(n => lines.push({ s: '서연', t: n.text }));
  }
  if (s.familyGone) lines.push({ s: '윤희', t: '미안해… 하람이 데리고 당분간 친정에 가 있을게.' });
  else if (s.foodMissed === 2) lines.push({ s: '윤희', t: '이틀째 제대로 못 먹었더니 하람이가 기운이 없어. 허약해 보여.' });
  else if (s.foodMissed === 1) lines.push({ s: '하람', t: '{부모호칭}, 배고파요. 오늘 저녁은 없어요?' });

  (d.eveningIntro || []).forEach(line => { if (evalWhen(line.when)) lines.push(line); });
  if (d.evening && Array.isArray(d.evening.interview)) {
    d.evening.interview.forEach(line => { if (evalWhen(line.when)) lines.push({ s: '국장 문태오', t: line.t }); });
    if (trackRel.shouldCount && s.rating >= 70) {
      trackRel.shouldCount = false;
      s.flags['rel.국장'] = (Number(s.flags['rel.국장']) || 0) + 1;
    }
  }
  if (d.evening && Array.isArray(d.evening.director)) {
    d.evening.director.forEach(line => { if (evalWhen(line.when)) lines.push({ s: '국장 문태오', t: line.t }); });
  }
  const driftedList = Object.keys(s.driftWords || {});
  if (driftedList.length > 0 && s.day >= 4 && !s.familyGone) {
    const dw = driftedList[s.day % driftedList.length];
    lines.push({ s: '하람', t: '{부모호칭}, 오늘 학교 애들도 다 「' + dw + '」라고 말하던데요? 그 말 참 따뜻해요.' });
  }
  if (d.evening && Array.isArray(d.evening.extra)) {
    d.evening.extra.forEach(line => { if (evalWhen(line.when)) lines.push({ s: line.s || '저녁', t: line.t }); });
  }
  // 14차 P2-2: 저녁 끝에 "다음 날이 궁금한" 한 줄 — 대사량을 늘리는 대신 훅 한 줄만 덧붙인다.
  // (D30은 다음 날이 없어 훅이 없다.)
  if (d.eveningHook && d.eveningHook.t && evalWhen(d.eveningHook.when)) {
    lines.push({ s: d.eveningHook.s || '서연', t: d.eveningHook.t });
  }
  return lines;
}

function renderEveningEventBox(evObj, onResolved) {
  const s = runtime.state;
  const evBox = $('evening-event-box');
  if (!evObj || !evalWhen(evObj.when) || s.eveningEventDone) {
    evBox.style.display = 'none';
    $('btn-next-day').disabled = false;
    return;
  }
  evBox.style.display = 'flex';
  $('btn-next-day').disabled = true;
  const useAlt = evObj.alt && evalWhen(evObj.alt.when);
  const rawText = (useAlt ? evObj.alt.text : evObj.text || '').replace('{본 레지스탕스 화물 수}', String(s.resCargosSeen));
  const inputHtml = evObj.input
    ? '<input id="evening-event-input" class="inline-edit-input" type="text" placeholder="이름을 입력하거나 비워 두고 거절">'
    : '';
  const choiceEntries = Object.entries(evObj.choices || {});
  evBox.innerHTML =
    '<div class="ev-title">[핵심 선택 ' + escapeHtml(evObj.id || '') + ']</div>'
    + '<div class="ev-text">' + escapeHtml(renderTemplate(rawText)) + '</div>'
    + inputHtml
    + '<div class="ev-btns">' + choiceEntries.map(([lbl], idx) => '<button class="btn-secondary" data-eev-idx="' + idx + '">' + escapeHtml(lbl) + '</button>').join('') + '</div>';

  evBox.querySelectorAll('[data-eev-idx]').forEach(b => {
    b.addEventListener('click', () => {
      const [lbl, ch] = choiceEntries[Number(b.dataset.eevIdx)];
      if (evObj.id === '#10' && lbl === '수락') {
        const typed = ($('evening-event-input') ? $('evening-event-input').value : '').trim();
        if (typed && typed !== '모리') {
          toast('NULL: "일치하는 연락책 이름이 아닙니다." (수락하려면 "모리" 입력)', 'warn');
          return;
        }
      }
      if (evObj.id === '#11' && lbl === '받는다' && useAlt) {
        if (s.flags['#3'] === '신고') { toast('두더지가 신고되어 탈출증을 구할 수 없습니다.', 'err'); return; }
        if (s.credits < GAME_CONFIG.ESCAPE_PASS_COST) { toast('잔고가 부족합니다 (₵' + GAME_CONFIG.ESCAPE_PASS_COST + ' 필요).', 'warn'); return; }
        s.credits -= GAME_CONFIG.ESCAPE_PASS_COST;
        s.S = Math.min(100, s.S + 5);
      }
      if (ch.C && s.credits + ch.C < 0) { toast('잔고가 부족합니다.', 'warn'); return; }
      if (ch.C) s.credits += ch.C;
      if (ch.S === '=0') s.S = 0; else if (typeof ch.S === 'number') s.S = Math.max(0, Math.min(100, s.S + ch.S));
      if (ch.T === '=0') s.T = 0; else if (typeof ch.T === 'number') s.T = Math.max(0, Math.min(100, s.T + ch.T));
      if (ch['하람 옛말']) s.flags['하람옛말'] = (Number(s.flags['하람옛말']) || 0) + ch['하람 옛말'];
      if (ch.flag && ch.flag.includes('=')) {
        const [fk, fv] = ch.flag.split('=');
        s.flags[fk.trim()] = fv.trim();
      }
      if (evObj.id) s.flags[evObj.id] = lbl;
      if (evObj.id === '#9') s.flags['D21.박주임'] = lbl;
      if (evObj.id === '#10' && lbl === '수락') s.medExempt = true;
      if (evObj.id === '#12' && lbl === '공책을 낸다') s.seoyeonSadDays = 2;

      s.eveningEventDone = true;
      $('btn-next-day').disabled = false;
      // 14차 P2-5: 선택지에 S/T 효과를 미리 노출하지 않는다(몰입 유지). 대신 선택 직후,
      // S가 움직이는 선택이면 모호한 한 줄로 결과를 알린다 — 수치는 절대 노출하지 않는다.
      // 16차 C안 B: 해고 판정 전 저녁 열기가 구현됐다 — S=100이면 이 저녁이 "마지막 저녁"이 되고,
      // 여기서 S를 낮추면 해고가 면제된다. 이 힌트는 그 선택의 결과를 알려주는 부분 조치다.
      let sHint = '';
      if (typeof ch.S === 'number' && ch.S > 0) sHint = '이 선택은 어딘가에 기록될 것이다. 감시의 눈은 당신을 오래 본다.';
      else if (typeof ch.S === 'number' && ch.S < 0) sHint = '감시 기록에서 무언가 한 줄, 조용히 지워진 것 같다.';
      evBox.innerHTML = '<div class="ev-title">[선택 완료: ' + escapeHtml(lbl) + ']</div>'
        + '<div class="ev-text">' + escapeHtml(ch.after || ch.note || '선택이 기록되었습니다.') + '</div>'
        + (sHint ? '<div class="ev-text" style="color:#8FA3B5;">' + escapeHtml(sHint) + '</div>' : '');
      onResolved();
      if (ch.ending === 'E-05') {
        showEnding('E-05', '먼저 떠난 사람', '습기 찬 하수로의 어둠 속에서 가족의 손을 놓치지 않으려 꽉 쥐었다. 새벽빛과 함께 국경을 넘었지만, 세관 창구에 남겨진 화물들이 어떤 결말을 맞았는지는 끝내 듣지 못했다.');
      }
    });
  });
}

function renderSeoyeonAdviceBox() {
  const { LEX, state: s } = runtime;
  const advBox = $('evening-advice-box');
  const maxAdv = (s.M + s.E) >= 15 ? 2 : 1;
  const canAdvise = s.seoyeonSadDays === 0 && !['아픔', '위독', '사망'].includes(s.seoyeonHealth);

  if (s.day < 2 || !s.daySeenWords.length || !canAdvise) {
    advBox.style.display = 'none';
    return;
  }
  advBox.style.display = 'block';
  $('advice-title').textContent = '서연의 조언 (무료 힌트 · 하루 ' + maxAdv + '회)';
  const wrap = $('advice-words');
  const activeT = getActiveTermsList();
  const sorted = s.daySeenWords.slice().sort((a, b) => {
    const minDist = (w) => Math.min(...activeT.map(t => Math.abs(LEX.trueSim(w, t).v - LEX.effL(t, s.day, 'before', '제1구역'))));
    return minDist(a) - minDist(b);
  });
  wrap.innerHTML = sorted.slice(0, 10).map(w => '<button data-adv="' + escapeHtml(w) + '">' + escapeHtml(w) + '</button>').join('');
  wrap.querySelectorAll('button').forEach(b => {
    b.addEventListener('click', () => {
      if (s.dayAdviceCount >= maxAdv) { toast('오늘은 이미 서연에게 물었습니다.', 'warn'); return; }
      const w = b.dataset.adv;
      if (s.seoyeonQueue.some(q => q.word === w)) return;
      if (Array.isArray(s.eveningAdviceNotes) && s.eveningAdviceNotes.some(n => n.word === w)) return;
      let bestT = '자유', bestV = -1;
      getActiveTermsList().forEach(t => {
        const v = LEX.trueSim(w, t).v;
        if (v > bestV) { bestV = v; bestT = t; }
      });
      // (I) 조언 답변은 다음 날 아침이 아니라 오늘 저녁에 도착한다.
      const phrase = makeSeoyeonAdvicePhrase({ word: w, target: bestT }, s.day);
      const note = { day: s.day, word: w, text: phrase };
      s.seoyeonNotes.unshift(note);
      if (!Array.isArray(s.eveningAdviceNotes)) s.eveningAdviceNotes = [];
      s.eveningAdviceNotes.push(note);
      const dlg = $('evening-dialogue');
      if (dlg) dlg.insertAdjacentHTML('beforeend', '<div class="dialogue-line"><span class="speaker-tag">서연</span>' + escapeHtml(phrase) + '</div>');
      s.dayAdviceCount++;
      b.classList.add('picked');
      if (s.dayAdviceCount >= maxAdv) wrap.querySelectorAll('button:not(.picked)').forEach(x => { x.disabled = true; });
      toast('서연에게 「' + w + '」에 대해 물었습니다. 오늘 저녁에 쪽지가 도착합니다.');
    });
  });
}

export function openEvening() {
  const s = runtime.state;
  const d = runtime.DAYS_DATA[s.day];
  $('evening-day-tag').textContent = d.dateLabel + ' 저녁 · 집';

  const restoredTotal = s.M + s.E;
  const prog = Math.min(1, restoredTotal / 12);
  const heroImg = document.querySelector('.evening-hero img');
  if (heroImg) {
    heroImg.style.filter = 'saturate(' + (0.45 + prog * 0.85).toFixed(2) + ') sepia(' + (prog * 0.16).toFixed(2) + ') brightness(' + (0.86 + prog * 0.18).toFixed(2) + ')';
  }
  SFX.eveningChord(restoredTotal);
  // 14차 P2-8: 저녁 앰비언스 — 기존 eveningChord에 느린 패드를 덧씌운다.
  SFX.eveningPad(restoredTotal);

  const trackRel = { shouldCount: true };
  renderAlignmentDashboard('evening-alignment');
  // 28차 B안: 저녁 대화 타이핑이 끝나기 전에는 "잠자리에 든다" 버튼을 잠근다
  // (훅이 마지막 줄이라 바로 누르면 안 보인다). 저녁 선택이 아직 해결되지
  // 않았으면 타이핑이 끝나도 선택 박스가 버튼을 계속 잠그므로, 해제할 때는
  // 선택 대기 여부를 다시 확인한다.
  const eveningEvObj = d.evening && d.evening.event;
  const isEveningEventPending = () => !!(eveningEvObj && evalWhen(eveningEvObj.when) && !s.eveningEventDone);
  const onTypingDone = () => { if (!isEveningEventPending()) $('btn-next-day').disabled = false; };
  const renderDialogue = () => {
    const lines = buildEveningDialogueLines(d, trackRel);
    const box = $('evening-dialogue');
    // 저녁 대화는 첫 렌더링 때만 타이핑 연출, 이후(핵심 선택 해결 등) 재렌더링은 즉시 표시.
    if (!s._eveningTyped) {
      s._eveningTyped = true;
      renderTypedDialogue(box, lines, onTypingDone);
      return lines.length > 0;
    } else {
      box.innerHTML = lines.map(line =>
        '<div class="dialogue-line"><span class="speaker-tag">' + escapeHtml(line.s || '') + '</span>' + escapeHtml(renderTemplate(line.t)) + '</div>'
      ).join('') || '<div class="dialogue-line">조용한 저녁이 지났다.</div>';
      return false;
    }
  };
  // 스토리 컷씬 — 핵심 저녁 비트를 전 화면 카드로 한 번 무대에 올린다.
  // (기존 저녁 대화·선택 박스는 그대로 두고, 카드가 그 위에 뜨는 오버레이라 흐름이 안 바뀐다.)
  // 복원 시네마틱은 컷씬이 끝난 뒤에 뜬다 — 두 모달이 겹치면 복원 카드가 컷씬을 덮어버린다.
  const playRestorations = () => {
    if (s.dayRestorations.length > 0) {
      s._restoreQueue = s.dayRestorations.slice();
      playRestorationCinematic(s._restoreQueue.shift());
    }
  };
  const cutsceneSpec = getEveningCutscene(s.day, d);
  // 14차 P2-1: 선택 결과에 따라 달라지는 컷씬(defer)은 선택이 끝난 뒤에 재생한다.
  // 명세는 선택 후에 다시 계산한다(플래그가 그때 정해지므로).
  let deferredCutscenePending = false;
  const playDeferredCutscene = () => {
    if (!deferredCutscenePending) return;
    deferredCutscenePending = false;
    const spec = getEveningCutscene(s.day, d);
    if (spec) void playCutscene(spec).then(playRestorations);
    else playRestorations();
  };
  const onEventResolved = () => {
    renderDialogue();
    playDeferredCutscene();
  };
  const typingStarted = renderDialogue();
  renderEveningEventBox(eveningEvObj, onEventResolved);
  renderSeoyeonAdviceBox();
  // 28차 B안: 타이핑 중 잠금 — 대화 없는 저녁은 잠글 대상이 아니다.
  // renderEveningEventBox 뒤에 두는 이유: 선택 없음 분기가 버튼을 enabled로 되돌리기 때문이다.
  if (typingStarted) $('btn-next-day').disabled = true;

  const eventShown = $('evening-event-box') && $('evening-event-box').style.display !== 'none';
  if (cutsceneSpec && cutsceneSpec.defer && eventShown) {
    deferredCutscenePending = true;
  } else if (cutsceneSpec) {
    void playCutscene(cutsceneSpec).then(playRestorations);
  } else {
    playRestorations();
  }

  $('btn-next-day').textContent = s.day >= 30
    ? '근무 마침'
    : ((s.day === 3 && s.sliceMode) ? '데모 결과 보기 →' : ('잠자리에 든다 → D' + (s.day + 1)));
  const oldSlip = document.getElementById('door-slip-card');
  if (oldSlip) oldSlip.remove();
  showScreen('screen-evening');
  if (s.day === 3 && isD3OverhaulActive(s)) {
    scheduleD3DoorSlip();
  }
}

function renderD3DoorSlipCard() {
  const s = runtime.state;
  if (s.day !== 3 || !isD3OverhaulActive(s) || document.getElementById('door-slip-card')) return;
  const body = document.querySelector('#screen-evening .evening-body');
  if (!body) return;
  const slip = getD3DoorSlipNote(s.flags);
  const card = document.createElement('div');
  card.id = 'door-slip-card';
  card.className = 'door-slip-card ' + (slip.revealed ? 'revealed' : 'blurred');
  const textHtml = slip.revealed && slip.highlight
    ? escapeHtml(slip.text).replace(escapeHtml('「' + slip.highlight + '」'), '<strong class="door-slip-hl">「' + escapeHtml(slip.highlight) + '」</strong>')
    : escapeHtml(slip.text);
  card.innerHTML =
    '<div class="door-slip-kicker">' + escapeHtml(slip.title) + '</div>'
    + '<div class="door-slip-text">' + textHtml + '</div>'
    + '<div class="door-slip-meta">' + (slip.revealed ? '형광 흔적을 발견한 기록과 맞닿는 문구다.' : '빗물에 번져 뜻을 알 수 없다.') + '</div>';
  const foot = body.lastElementChild;
  if (foot) body.insertBefore(card, foot);
  else body.appendChild(card);
  SFX.noteSlip();
}

function scheduleD3DoorSlip() {
  let tries = 0;
  const poll = () => {
    tries++;
    if (!$('screen-evening').classList.contains('active') || runtime.state.day !== 3) return;
    const modalBusy = ($('modal-cutscene') && $('modal-cutscene').classList.contains('active'))
      || ($('modal-restore') && $('modal-restore').classList.contains('active'));
    const nextBtn = $('btn-next-day');
    const stillTyping = nextBtn && nextBtn.disabled && (!$('evening-event-box') || $('evening-event-box').style.display === 'none');
    if ((modalBusy || stillTyping) && tries < 120) {
      setTimeout(poll, 220);
      return;
    }
    renderD3DoorSlipCard();
  };
  setTimeout(poll, 320);
}

export function showSliceSummary() {
  const s = runtime.state;
  SFX.stopAmbience();
  const isOverhaul = s.sliceMode === 'd3-overhaul';
  const f = s.flags || {};
  const m = s._actionMetrics || { procedural: 0, judgment: 0 };
  const totalActs = (m.procedural || 0) + (m.judgment || 0);
  const procPct = totalActs > 0 ? Math.round(((m.procedural || 0) / totalActs) * 100) : 0;
  const fireState = f['방화.D4'] || '미전달';
  const uvSeen = !!(f['조사.D3-3.uv'] || f['D3-3.숨은글발견']);
  const complaintCnt = (s.dayComplaints || []).length;
  const slip = getD3DoorSlipNote(f);

  $('ending-badge').textContent = isOverhaul ? 'D3 개편 슬라이스' : '기존 D3 비교';
  $('ending-title').textContent = isOverhaul ? '제7창구 D3 데모 종료' : '기존 D3 비교 종료';
  $('ending-desc').textContent = isOverhaul ? slip.text : '기존 D3 흐름으로 하루를 마쳤습니다. 개편 D3와 직접 비교해 볼 수 있습니다.';
  $('ending-stats').innerHTML =
    '<div>처리 건수: <strong>' + (s.dayProcessed || 0) + '/7</strong> · 평정: <strong>' + s.rating + '</strong> · 잔고: <strong>₵' + s.credits + '</strong></div>'
    + (isOverhaul ? '<div>자외선 숨은 글 발견: <strong>' + (uvSeen ? '발견' : '미발견') + '</strong> · 방화.D4 결과: <strong>' + escapeHtml(fireState) + '</strong> · 부당 압수 민원: <strong>' + complaintCnt + '건</strong></div>' : '')
    + '<div>하준 편지(D3.하준): <strong>' + escapeHtml(f['D3.하준'] || '미처리') + '</strong> · 절차 행동: <strong>' + (m.procedural || 0) + '/' + totalActs + ' (' + procPct + '%)</strong></div>'
    + '<div style="margin-top:8px;font-size:0.78rem;color:#9CB0C4;">※ 슬라이스 저장은 캠페인 본편 세이브와 분리되어 있습니다.</div>';
  showScreen('screen-ending');
}

// 23차: 퇴근길 전광판 — 오늘 되살린 말을 정산 뒤 저녁으로 가기 전 장면 전환에서 보여준다.
// 단어 결정은 저녁 복원 카드(playRestorationCinematic)와 같은 규칙이다.
export function getCommuteWords() {
  const s = runtime.state;
  if (!Array.isArray(s.dayRestorations)) return [];
  return s.dayRestorations
    .map(item => (item.type === 'E'
      ? (item.editLemma || item.editWord)
      : (item.cargo && item.cargo.memoryWord)))
    .filter(Boolean);
}

// 단어 하나당 2.6초(페이드인·유지·페이드아웃)씩 순서대로 비춘다. 클릭/Enter/Esc로 건너뛴다.
// 복원이 없으면 즉시 false로 끝나고, 저녁은 그대로 이어진다.
export function playCommuteBillboard() {
  const words = getCommuteWords();
  const overlay = $('commute-overlay');
  const wordEl = $('commute-word');
  if (words.length === 0 || !overlay || !wordEl) return Promise.resolve(false);
  return new Promise(resolve => {
    let idx = 0;
    let timer = null;
    let done = false;
    const showWord = i => {
      wordEl.textContent = words[i];
      wordEl.classList.remove('commute-word-in');
      void wordEl.offsetWidth;
      wordEl.classList.add('commute-word-in');
    };
    const finish = () => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      overlay.removeEventListener('click', finish);
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('active');
      resolve(true);
    };
    const onKey = e => {
      if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        finish();
      }
    };
    const next = () => {
      idx++;
      if (idx >= words.length) { finish(); return; }
      showWord(idx);
      timer = setTimeout(next, 2600);
    };
    overlay.addEventListener('click', finish);
    document.addEventListener('keydown', onKey);
    overlay.classList.add('active');
    showWord(0);
    timer = setTimeout(next, 2600);
  });
}

export function playRestorationCinematic(item) {
  const s = runtime.state;
  const isMeta = item.type === 'E';
  const c = item.cargo;
  SFX.motif(isMeta);

  $('restore-type-tag').textContent = isMeta ? '은유 복원 (E +1)' : '원문 복원 (M +1)';
  $('restore-word').textContent = isMeta ? item.editWord : c.memoryWord;
  $('restore-pencil').textContent = isMeta ? '(연필 자국처럼 비치는 원문: ' + c.memoryWord + ')' : '「' + c.memoryTitle + '」';

  const imgKey = (c.memoryImg && c.memoryImg.startsWith('build:')) ? c.memoryImg.slice(6) : c.id;
  const imgSrc = MEMORY_IMG[imgKey] || MEMORY_IMG.default;
  $('restore-img-wrap').innerHTML = '<img src="' + imgSrc + '" class="' + (isMeta ? 'metaphor-tint' : '') + '" alt="' + escapeHtml(c.memoryTitle || c.memoryWord) + '">';

  const quote = renderTemplate(isMeta ? c.memoryMetaphorQuote : c.memoryOriginQuote);
  $('restore-quote').textContent = quote;
  const fb = c.familyBonus || [];
  $('restore-reward').textContent = '복원 사전 등재' + (fb.length ? (' · ' + fb.join(' / ')) : '');

  runtime.persistentDict[c.id] = {
    title: c.memoryTitle,
    word: c.memoryWord,
    mode: isMeta ? ('은유 복원 (' + item.editWord + ')') : '원문 복원',
    quote,
    day: s.day
  };
  savePersistentDict();
  fb.forEach(x => { if (!s.familyMemos.includes(x)) s.familyMemos.push(x); });
  $('modal-restore').classList.add('active');
}

export function proceedFromEvening() {
  // 14차 P2-1: 지연 컷씬이 열린 채로 다음 날로 넘어가지 않게 먼저 닫는다.
  // (선택 뒤에 뜬 컷씬을 닫지 않고 넘어가면 모달이 남은 채로 근무 화면이 열려 키보드가 막힌다.)
  closeCutscene();
  // 16차 C안 B: S=100으로 보류된 해고 — 저녁 뒤 S를 다시 본다.
  // 저녁 선택으로 S가 100 아래로 내려갔으면 다음 날로 진행하고, 그대로 100이면 그날 밤 E-01.
  // D30 "근무 마침"도 마찬가지다 — COMPLETE보다 E-01이 먼저다.
  const s = runtime.state;
  if (s.dismissalPending) {
    s.dismissalPending = false;
    if (s.S >= 100) {
      showEnding('E-01', '압수된 사람', '저녁이 끝나고 잠자리에 들려는 순간, 현관 초인종이 울렸다. 감찰관의 긴 그림자가 드리운다. 당신의 심사관 증표가 회수된 다음 날, 제7창구 유리 너머에는 처음 보는 심사관이 앉아 있다.');
      return;
    }
  }
  if (runtime.state.day === 3 && runtime.state.sliceMode) {
    showSliceSummary();
    return;
  }
  if (runtime.state.day >= 30) {
    showEnding('COMPLETE', '되찾은 말들', '30일의 근무를 마쳤습니다.');
    return;
  }
  startDayMorning(runtime.state.day + 1);
}

function openExtraEndingOverlay(id) {
  const meta = EXTRA_ENDINGS_META[id];
  if (!meta || typeof document === 'undefined') return;
  saveUnlockedEnding(meta.id, meta.title, meta.desc);
  evaluateAchievements('extraEnding', { state: runtime.state, id: meta.id });
  const old = document.getElementById('modal-extra-ending');
  if (old) old.remove();
  const backdrop = document.createElement('div');
  backdrop.id = 'modal-extra-ending';
  backdrop.className = 'modal-backdrop active';
  backdrop.innerHTML =
    '<div class="modal-box extra-ending-box" style="max-width:560px;text-align:center;">'
    + '<div class="title-badge" style="margin-bottom:10px;">추가 결말 · ' + escapeHtml(meta.id) + '</div>'
    + '<h3 style="font-family:var(--font-serif);font-size:1.6rem;color:#F4B942;margin-bottom:12px;">' + escapeHtml(meta.title) + '</h3>'
    + '<p style="font-family:var(--font-serif);line-height:1.85;color:#EEF1EC;margin-bottom:16px;">' + escapeHtml(meta.desc) + '</p>'
    + '<button id="btn-close-extra-ending" type="button" class="btn-primary">앨범에 기록하고 닫기</button>'
    + '</div>';
  document.body.appendChild(backdrop);
  backdrop.querySelector('#btn-close-extra-ending').addEventListener('click', () => backdrop.remove());
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
}

export function showEnding(badge, title, desc, opts = {}) {
  const s = runtime.state;
  closeCutscene();
  disarmActiveTool();
  if ($('modal-revision')) $('modal-revision').classList.remove('active');
  s.revisionOpen = false;
  if (typeof document !== 'undefined') {
    ['modal-notebook', 'modal-stencil', 'modal-handwriting', 'modal-slang', 'modal-ruler', 'modal-backlight', 'modal-luminol', 'modal-mirror', 'modal-iodine'].forEach(mid => {
      const el = document.getElementById(mid);
      if (el) el.remove();
    });
  }
  // 14차 P2-8: 엔딩 화면에서는 앰비언스를 멈춘다.
  SFX.stopAmbience();
  // 14차 P2-7: 엔딩 카드 복사 버튼이 쓸 마지막 엔딩 정보를 저장한다.
  s._lastEnding = { badge, title };
  if (ENDINGS_CATALOG.some(([id]) => id === badge)) saveUnlockedEnding(badge, title, desc);
  const finalChoice = opts.finalChoice || s.finalDecisionChoice || null;
  if (s.day === 30) finalizeD30Settlement(s);
  evaluateAchievements('ending', { state: s, badge, isFinalDecision: !!finalChoice });
  $('ending-badge').textContent = badge;
  $('ending-title').textContent = title;
  const winterEpi = (s.winterGoalDays || 0) >= 30 ? '\n\n[우리 집 겨울나기 완수: 30일 내내 집의 불빛을 지켜냈다.]' : '';
  $('ending-desc').textContent = desc + winterEpi;
  const avgQ = s.editPs.length >= 5 ? Math.round(s.editPs.reduce((a, b) => a + b, 0) / s.editPs.length) : 0;
  const callbacks = buildEndingCallbacks();
  const driftSorted = Object.entries(s.driftWords || {}).sort((a, b) => (b[1].count || 0) - (a[1].count || 0));
  const topDriftTxt = driftSorted.length ? ('「' + escapeHtml(driftSorted[0][0]) + '」 ' + driftSorted[0][1].count + '회') : '없음';
  // (H) D30 최종 정산 — 퇴근 정산을 거치지 않은 최종 화물 결정 경로에서는 여기서 계산해 표시한다.
  // 이미 정산을 거친 경로(최종 화물 방치 후 정산)에서는 저장된 내역을 표시한다. 잔고에 한 번만 반영된다.
  const d30SettleHtml = s.day === 30 ? renderD30SettlementHtml() : '';
  const cbHtml = callbacks.length
    ? '<div class="ending-callbacks"><div class="ending-cb-title">[30일의 여정 · 선택의 잔향]</div>'
      + callbacks.map(line => '<div>• ' + escapeHtml(line) + '</div>').join('')
      + '</div>'
    : '';
  const d30ReviewHtml = (s.day === 30 && s.dayReviewLog && s.dayReviewLog.length > 0)
    ? '<details style="margin-top:10px;border-top:1px dashed #435364;padding-top:8px;text-align:left;"><summary style="cursor:pointer;color:#9CB0C4;font-size:0.78rem;">D30 최종 근무 복기 (' + s.dayReviewLog.filter(r => r.ok).length + '/' + s.dayReviewLog.length + '건 규정 일치)</summary>'
      + '<div style="margin-top:6px;display:flex;flex-direction:column;gap:3px;font-size:0.74rem;color:#DCE6F0;">'
      + s.dayReviewLog.map(r => {
          const hint = !r.ok ? reviewHintFor(r.expected) : '';
          return '<div>' + (r.ok ? '✓ ' : '△ ') + escapeHtml(r.visitor) + ' — 내 판정: <strong>' + escapeHtml(r.action) + '</strong> / 규정: ' + escapeHtml(r.expected) + '</div>'
            + (hint ? '<div class="review-hint">' + escapeHtml(hint) + '</div>' : '');
        }).join('')
      + '</div></details>'
    : '';
  // 17차 §3-4 #4 / §4-3 #3: 아직 보지 못한 엔딩 개수. 현재 엔딩은 위에서 이미 해금 저장됐다.
  const unseenCnt = unseenEndingsCount(ENDINGS_CATALOG, runtime.unlockedEndings);
  const isEarlyEnd = ['E-01', 'E-02', 'E-03', 'E-04', 'E-05'].includes(badge);
  let extraHtml = '';
  if (!isEarlyEnd && finalChoice) {
    const ext = evaluateExtraEndings(s, finalChoice);
    if (ext.unlocked.length > 0) {
      extraHtml = '<div id="extra-ending-bar" class="extra-ending-bar">'
        + '<div class="ending-cb-title">[추가 결말 해금 — ' + ext.unlocked.join(' · ') + ']</div>'
        + (ext.unlocked.length === 2
          ? '<div style="font-size:0.8rem;color:#CBD5E1;margin-bottom:6px;">두 추가 결말을 모두 충족했습니다. 먼저 볼 장면을 고르세요. (나머지도 이어서 감상 가능)</div>'
          : '')
        + '<div class="extra-ending-btns">'
        + ext.unlocked.map(id => '<button type="button" class="btn-primary" data-extra-id="' + id + '">' + id + ' 「' + escapeHtml(EXTRA_ENDINGS_META[id].title) + '」 보기</button>').join('')
        + '</div></div>';
    } else {
      extraHtml = '<div id="thread-summary-slide" class="extra-ending-bar">'
        + '<div class="ending-cb-title">[다섯 사건 줄기 요약]</div>'
        + buildThreadSummarySlide(s).map(ln => '<div style="font-size:0.82rem;">• ' + escapeHtml(ln) + '</div>').join('')
        + '</div>';
    }
  }
  $('ending-stats').innerHTML =
    '<div>도달 일차: <strong>D' + s.day + '</strong> · 잔고: <strong>₵' + s.credits + '</strong> · 평정: <strong>' + s.rating + '</strong></div>'
    + '<div>원문 복원(M): <strong>' + s.M + '</strong> · 은유 복원(E): <strong>' + s.E + '</strong> · 평균 보존율(Q): <strong>' + avgQ + '%</strong></div>'
    + '<div>누적 복원 사전: <strong>' + Object.keys(runtime.persistentDict).length + '건</strong> · 일반 선처 통과: <strong>' + (s.totalMercyPassed || 0) + '건</strong> · 최다 대체어: <strong>' + topDriftTxt + '</strong></div>'
    + '<div>아직 보지 못한 엔딩: <strong>' + unseenCnt + '개</strong> (전체 ' + ENDINGS_CATALOG.length + '개 중 ' + (ENDINGS_CATALOG.length - unseenCnt) + '개 달성)</div>'
    + extraHtml
    + d30SettleHtml
    + cbHtml
    + d30ReviewHtml;
  $('ending-stats').querySelectorAll('[data-extra-id]').forEach(btn => {
    btn.addEventListener('click', () => openExtraEndingOverlay(btn.dataset.extraId));
  });
  showScreen('screen-ending');
}

export function finalizeD30Settlement(st) {
  const s = st || runtime.state;
  if (!s) return null;
  if (s._d30SettleSummary) return s._d30SettleSummary;
  const computed = computeD30Settlement(s, runtime.DAYS_DATA[30]);
  s.credits += computed.net;
  const paidDraft = {
    payRent: !!computed.paid.rent,
    payFood: !!computed.paid.food,
    payHeat: !!computed.paid.heat,
    payMed: !!computed.paid.med
  };
  if (didPayAllRequiredToday(computed.costs, paidDraft)) {
    s.winterGoalDays = Math.min(30, (s.winterGoalDays || 0) + 1);
  }
  if ((computed.costs.medCost || 0) > 0 && !computed.paid.med) {
    s.medEverMissed = true;
  }
  const chemSpent = (s.investigation && Number(s.investigation.chemSpentToday)) || 0;
  const sum = {
    basePay: computed.basePay, procPay: computed.procPay, normalProcessed: computed.normalProcessed,
    redactProcessed: computed.redactProcessed, dayBonus: computed.dayBonus,
    allCorrectBonus: computed.allCorrectBonus, diligence: computed.diligence,
    resBonus: computed.resBonus, milestoneBonus: computed.milestoneBonus || 0,
    milestoneNames: computed.milestoneNames || [],
    dayFines: computed.dayFines,
    chemSpentToday: chemSpent,
    income: computed.income, costs: computed.costs, paid: computed.paid, paidTotal: computed.paidTotal
  };
  s._d30SettleSummary = sum;
  return sum;
}

function renderD30SettlementHtml() {
  const s = runtime.state;
  const sum = finalizeD30Settlement(s);
  const costRows = [['rent', '집세', 'rentCost'], ['food', '식비', 'foodCost'], ['heat', '난방비', 'heatCost'], ['med', '서연 약값', 'medCost'], ['cold', '하람 감기약', 'coldCost']]
    .filter(([, , ck]) => (sum.costs[ck] || 0) > 0)
    .map(([key, label, ck]) => '<div class="settle-line"><span>' + label + (sum.paid[key] ? '' : ' (미납)') + '</span><span>' + (sum.paid[key] ? '−₵' + sum.costs[ck] : '₵0') + '</span></div>')
    .join('');
  return '<div style="margin-top:10px;border-top:1px dashed #435364;padding-top:8px;text-align:left;">'
    + '<div style="font-weight:800;margin-bottom:4px;">[D30 최종 정산]</div>'
    + '<div class="settle-line"><span>기본 일당</span><span>+₵' + sum.basePay + '</span></div>'
    + '<div class="settle-line"><span>처리 수당 (일반 ' + sum.normalProcessed + '건' + (sum.redactProcessed > 0 ? ' · 먹칠 ' + sum.redactProcessed + '건' : '') + ')</span><span>+₵' + sum.procPay + '</span></div>'
    + (sum.dayBonus > 0 ? '<div class="settle-line"><span>수정·급행·대조 보너스</span><span>+₵' + sum.dayBonus + '</span></div>' : '')
    + (sum.allCorrectBonus > 0 ? '<div class="settle-line"><span>무결점 전원 일치 보너스</span><span>+₵' + sum.allCorrectBonus + '</span></div>' : '')
    + (sum.diligence > 0 ? '<div class="settle-line"><span>성실 수당</span><span>+₵' + sum.diligence + '</span></div>' : '')
    + (sum.resBonus > 0 ? '<div class="settle-line"><span>레지스탕스 사례금</span><span>+₵' + sum.resBonus + '</span></div>' : '')
    + (sum.milestoneBonus > 0 ? '<div class="settle-line"><span>이정표 달성 축하금 (' + (sum.milestoneNames || []).join(', ') + ')</span><span>+₵' + sum.milestoneBonus + '</span></div>' : '')
    + (sum.dayFines > 0 ? '<div class="settle-line neg"><span>경고 감봉</span><span>−₵' + sum.dayFines + '</span></div>' : '')
    + '<div class="settle-line total"><span>오늘 순수입</span><span>+₵' + sum.income + '</span></div>'
    + costRows
    + ((sum.chemSpentToday || 0) > 0 ? '<div class="settle-line neg"><span>조사 약품 지출 (선차감)</span><span>−₵' + sum.chemSpentToday + '</span></div>' : '')
    + '<div class="settle-line total"><span>최종 잔고</span><span>₵' + s.credits + '</span></div>'
    + '</div>';
}

export function openDictModal() {
  renderAlignmentDashboard('dict-alignment');
  const keys = Object.keys(runtime.persistentDict);
  const box = $('dict-content');
  box.innerHTML = !keys.length
    ? '<div style="color:#534D42;text-align:center;padding:24px 10px;line-height:1.7;">아직 복원된 말이 없습니다.</div>'
    : keys.map(k => {
        const it = runtime.persistentDict[k];
        return '<div class="rb-card" style="border-left:4px solid var(--restore-orange);">'
          + '<div class="rb-card-head"><span class="restored-word" style="text-shadow:none;color:#9A5B0A;">' + escapeHtml(it.word) + ' — ' + escapeHtml(it.title) + '</span><span class="rb-sub">D' + it.day + ' · ' + escapeHtml(it.mode) + '</span></div>'
          + '<div style="font-family:var(--font-serif);font-size:0.84rem;margin-top:4px;line-height:1.6;">' + escapeHtml(it.quote) + '</div>'
          + '</div>';
      }).join('');
  $('modal-dict').classList.add('active');
}

export function openTimelineModal() {
  const grid = $('timeline-grid');
  grid.innerHTML = TIMELINE_BRANCHES.map(b => {
    const hasSnap = !!runtime.branchSnaps[String(b.day)];
    const badge = hasSnap
      ? '<span style="font-size:0.64rem;color:#35F2A0;margin-left:4px;">● 내 기록</span>'
      : '<span style="font-size:0.64rem;color:#7A8B9C;margin-left:4px;">프리셋</span>';
    return '<button class="timeline-node" data-tl-day="' + b.day + '"><span style="font-size:0.7rem;color:#F4B942;font-weight:800;">' + b.tag + badge + '</span><strong style="font-size:0.82rem;">' + b.title + '</strong></button>';
  }).join('');

  grid.querySelectorAll('[data-tl-day]').forEach(btn => {
    btn.addEventListener('click', () => {
      const d = Number(btn.dataset.tlDay);
      $('modal-timeline').classList.remove('active');
      const p = runtime.state.flags['부모호칭'] || '아빠';
      const prevSettings = Object.assign({}, runtime.state.settings);
      const snap = runtime.branchSnaps[String(d)];
      if (snap) {
        runtime.state = Object.assign(createFreshState(d), JSON.parse(JSON.stringify(snap)));
        toast('D' + d + ' 저장된 내 분기 기록으로 이동합니다.');
      } else {
        runtime.state = applyJumpPreset(createFreshState(d), d);
        toast('D' + d + ' 기준 프리셋(장비·수치 보정)으로 시작합니다.');
      }
      runtime.state.settings = prevSettings;
      runtime.state.flags['부모호칭'] = p;
      runtime.state.flags['윤희호칭'] = p === '아빠' ? '엄마' : '아빠';
      applySettings();
      startDayMorning(d);
    });
  });

  const unlockedCnt = ENDINGS_CATALOG.filter(([id]) => runtime.unlockedEndings[id]).length;
  $('ending-album-title').textContent = '해금된 엔딩 (' + unlockedCnt + '/' + ENDINGS_CATALOG.length + ')';
  $('ending-grid').innerHTML = ENDINGS_CATALOG.map(([id, name, hint]) => {
    const got = runtime.unlockedEndings[id];
    return '<div class="ending-tile ' + (got ? 'unlocked' : '') + '">'
      + '<div style="font-weight:800;color:' + (got ? '#F4B942' : '#7A8B9C') + ';">' + id + ' · ' + (got ? name : '???') + '</div>'
      + '<div style="color:#9CB0C4;margin-top:2px;">' + (got ? got.desc : ('힌트: ' + hint)) + '</div>'
      + '</div>';
  }).join('');
  $('modal-timeline').classList.add('active');
}

export function openSettingsModal() {
  runtime.state.paused = true;
  applySettings();
  $('modal-settings').classList.add('active');
}

export function closeSettingsModal() {
  runtime.state.paused = false;
  $('modal-settings').classList.remove('active');
}

export function retryCurrentDay() {
  closeSettingsModal();
  // 15차 P3-3: 정산을 떠나면 토스트를 다시 떠다니는 오버레이로 돌린다.
  setToastInlineSettlement(false);
  if (runtime.timers.clock) { clearInterval(runtime.timers.clock); runtime.timers.clock = null; }
  if (runtime.timers.measure) { clearTimeout(runtime.timers.measure); runtime.timers.measure = null; }
  const curDay = runtime.state.day || 1;
  const prevSettings = Object.assign({}, runtime.state.settings);
  const saved = loadProgress();
  if (saved && saved.day === curDay) {
    runtime.state = Object.assign(createFreshState(curDay), saved);
  } else {
    runtime.state = applyJumpPreset(createFreshState(curDay), curDay);
  }
  runtime.state.settings = prevSettings;
  applySettings();
  toast('D' + curDay + ' 근무를 아침부터 다시 시작합니다.');
  startDayMorning(curDay);
}

export function returnToTitle() {
  closeSettingsModal();
  if (runtime.timers.measure) { clearTimeout(runtime.timers.measure); runtime.timers.measure = null; }
  runtime.state.measuring = false;
  runtime.state.clockRunning = false;
  runtime.state.stickyOpen = false;
  if ($('sticky-note-panel')) $('sticky-note-panel').classList.remove('open');
  // 14차 P2-8: 타이틀로 돌아가면 앰비언스를 멈춘다.
  SFX.stopAmbience();
  // 13차 P0-1: 타이틀로 돌아올 때도 "새 근무 시작" 버튼의 기존 기록 삭제 표시를 갱신한다.
  const saved = loadProgress();
  $('btn-continue').style.display = saved ? 'inline-block' : 'none';
  $('btn-start-new').textContent = saved ? ('새 근무 시작 (D' + saved.day + ' 기록 삭제)') : '새 근무 시작 (D1)';
  // 14차 P2-6: 이어하기 진행 상황 한 줄도 함께 갱신한다.
  renderTitleProgress();
  showScreen('screen-title');
}

// 14차 P2-7: 엔딩 카드 텍스트를 클립보드에 복사한다 (clipboard API 실패 시 구식 방식으로 폴백).
export async function copyEndingCard() {
  const s = runtime.state;
  const last = s._lastEnding || { badge: '', title: '' };
  const text = buildEndingCardText(s, last.badge, last.title);
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      toast('엔딩 카드를 복사했습니다.');
      return;
    }
    throw new Error('no clipboard');
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast('엔딩 카드를 복사했습니다.');
    } catch (e2) {
      toast('복사에 실패했습니다: ' + text, 'warn');
    }
    document.body.removeChild(ta);
  }
}
