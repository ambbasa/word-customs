'use strict';

/**
 * UI Localization Catalog (ko-KR / en-US).
 * Keeps campaign narrative data decoupled so UI chrome can switch live
 * while full English campaign packs (stages/days-en/) are authored incrementally.
 */
const UI_STRINGS = {
  'ko-KR': {
    'app.title': '단어 세관 — 되찾은 말들',
    'title.newGame': '새 근무 시작',
    'title.continue': '이어하기',
    'title.timeline': '분기 타임라인 · 엔딩(22)',
    'title.settings': '설정 · 접근성',
    'title.achievements': '업적 ({count}/30)',
    'morning.startWork': '제7창구 출근 →',
    'work.pass': '통과',
    'work.deny': '압수',
    'work.edit': '수정',
    'work.redact': '먹칠',
    'work.measureFast': '빠른 측정',
    'work.measureFine': '정밀 측정',
    'work.rulebook': '규칙집 (F1)',
    'work.dict': '복원 사전 (F2)',
    'work.leaveEarly': '퇴근 정산 →',
    'settle.confirm': '정산 확정 · 귀가 →',
    'evening.nextDay': '내일 출근 →',
    'settings.heading': '설정 · 접근성',
    'settings.language': '인터페이스 언어',
    'settings.languageNote': '※ 영문(Beta)은 UI와 데모 구간(D1~D3)에 적용되며, D4~D30 본문은 한국어로 유지됩니다.',
    'settings.exit': '게임 종료',
    'settings.retryDay': '↺ 오늘 다시 시작',
    'diff.story': '이야기',
    'diff.normal': '보통',
    'diff.strict': '엄격',
    'toast.localeChanged': '인터페이스 언어: 한국어 (ko-KR)'
  },
  'en-US': {
    'app.title': 'WORD CUSTOMS — Reclaimed Words',
    'title.newGame': 'Start New Shift',
    'title.continue': 'Continue',
    'title.timeline': 'Timeline & Endings (22)',
    'title.settings': 'Settings & Accessibility',
    'title.achievements': 'Achievements ({count}/30)',
    'morning.startWork': 'Open Booth #7 →',
    'work.pass': 'PASS',
    'work.deny': 'SEIZE',
    'work.edit': 'EDIT',
    'work.redact': 'REDACT',
    'work.measureFast': 'Fast Scan',
    'work.measureFine': 'Fine Scan',
    'work.rulebook': 'Rulebook (F1)',
    'work.dict': 'Lexicon (F2)',
    'work.leaveEarly': 'End Shift →',
    'settle.confirm': 'Confirm & Go Home →',
    'evening.nextDay': 'Next Morning →',
    'settings.heading': 'Settings & Accessibility',
    'settings.language': 'Interface Language',
    'settings.languageNote': 'Note: English (Beta) translates UI and the 3-day demo (Days 1–3); Days 4–30 remain in Korean.',
    'settings.exit': 'Quit to Title',
    'settings.retryDay': '↺ Restart Today',
    'diff.story': 'Story',
    'diff.normal': 'Normal',
    'diff.strict': 'Strict',
    'toast.localeChanged': 'Interface language: English (en-US · Beta)'
  }
};

// Safe element-ID bindings for live UI language switching
const DOM_TEXT_BINDINGS = [
  { id: 'btn-continue', key: 'title.continue' },
  { id: 'btn-start-shift', key: 'morning.startWork' },
  { id: 'btn-open-timeline-title', key: 'title.timeline' },
  { id: 'btn-open-settings-title', key: 'title.settings' },
  { id: 'btn-measure-fast', key: 'work.measureFast' },
  { id: 'btn-measure-fine', key: 'work.measureFine' },
  { id: 'btn-end-shift-early', key: 'work.leaveEarly' },
  { id: 'btn-settle-confirm', key: 'settle.confirm' },
  { id: 'btn-next-day', key: 'evening.nextDay' },
  { id: 'btn-exit-settings', key: 'settings.exit' },
  { id: 'btn-retry-day', key: 'settings.retryDay' },
  { id: 'lbl-opt-locale', key: 'settings.language' },
  { id: 'opt-locale-note', key: 'settings.languageNote' }
];

function translateUi(localeId, key, vars = {}) {
  const dict = UI_STRINGS[localeId] || UI_STRINGS['ko-KR'];
  let text = dict[key] !== undefined ? dict[key] : (UI_STRINGS['ko-KR'][key] || key);
  for (const [k, v] of Object.entries(vars || {})) {
    text = text.replace(new RegExp('\\{' + k + '\\}', 'g'), String(v));
  }
  return text;
}

module.exports = { UI_STRINGS, DOM_TEXT_BINDINGS, translateUi };
