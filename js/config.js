'use strict';

export const GAME_CONFIG = Object.freeze({
  STARTING_CREDITS: 40,
  STARTING_RATING: 60,
  STARTING_TRUST: 20,
  BASE_PAY: 10,
  TUTORIAL_STIPEND: 5, // D1 튜토리얼 날 수당 — 화물 4건→3건으로 줄어도 D1 수입(₵30)이 그대로 유지된다
  TUTORIAL_UNLOCK_DAY: 3, // 2차 시스템(언어학자 모드·NULL 심리전·포스트잇 등) 해금일 — D1·D2는 핵심 판정만
  PROC_PAY_NORMAL: 5,
  PROC_PAY_REDACT: 2,
  DILIGENCE_RATING_MIN: 80,
  DILIGENCE_BONUS: 10,
  DILIGENCE_MIN_RATIO: 0.50,
  ALL_CORRECT_MIN_RATIO: 0.90,
  EXPRESS_BONUS: 5,
  EXPRESS_TIME_LIMIT_MINS: 35,
  RESISTANCE_TRUST_MIN: 30,
  RESISTANCE_BONUS_PER_CARGO: 10,
  WARNING_FINE: 10,
  WARNING_RATING_PENALTY: 3,
  RENT_EARLY: 25,
  RENT_LATE: 30,
  RENT_LATE_DAY: 15,
  FOOD_COST: 15,
  HEAT_COST: 10,
  HEAT_START_DAY: 8,
  MED_EARLY: 15,
  MED_LATE: 20,
  MED_START_DAY: 6,
  MED_LATE_DAY: 20,
  COLD_MED_COST: 10,
  UPGRADE_LV2_COST: 45,
  UPGRADE_LV3_COST: 90,
  COAT_COST: 30,
  EMERG_MED_COST: 40,
  BLACK_MARKET_COST: 15,
  PARK_TIP_COST: 10,
  ESCAPE_PASS_COST: 80,
  D9_BRIBE_CLAWBACK: 15,
  DRIFT_ABUSE_COUNT: 3,
  DRIFT_PENALTY: 8,
  EDIT_LIMIT_DAY: 23,
  EDIT_DAILY_LIMIT: 4,
  EDIT_TIME_MINS: 5,
  REDACT_MINS_PER_WORD: 3,
  COMPARE_TIME_MINS: 2,
  COMPARE_MATCH_BONUS: 2,
  R15_QUICK_SCAN_MINS: 3,
  R15_QUICK_SCAN_MS: 260,
  QUESTION_TIME_MINS: 5,
  REPAIR_TIME_MINS: 20,
  BREAKDOWN_TRIGGER_MINS: 150,
  BREAKDOWN_DURATION_MINS: 60,
  NULL_HESITATE_MINS: 28,
  NULL_SLIT_COOLDOWN_MINS: 45,
  NULL_MAX_PSYCH_HITS: 3,
  ALL_CORRECT_BONUS: 5,
  AUDIT_CONFESS_COST: 15,
  AUDIT_CONFESS_S_RELIEF: 8,
  AUDIT_CONFESS_RATING_RELIEF: 2,
  AUDIT_HUSH_COST: 25,
  AUDIT_HUSH_S_RELIEF: 12,
  // 13차 P1-1: 하루 의심(S) 상승폭 상한 — 감사 복권이 하루 만에 캠페인을 끝내는 것을 막는다.
  // 근무 중·야간 감사 등 비자발적 S 상승에만 적용하고, 저녁·화물 선택지의 S 효과(의도적 선택)는 제외한다.
  DAILY_S_INCREASE_CAP: 15,
  // 13차 P1-5: 이정표(마일스톤) 달성 축하금 — 이정표 1개당 ₵5, 정산 수입에 더해진다.
  MILESTONE_BONUS: 5,
  SURGE_MAX_UNPROCESSED: 4,
  OVERTIME_MINS: 30,
  MS_PER_MIN_NORMAL: 420,
  MS_PER_MIN_RELAXED: 800,
  MEASURE_DELAY_MS: 950
});

export const STORAGE_KEYS = Object.freeze({
  SAVE: 'word_customs_v4_save',
  DICT: 'word_customs_v4_dict',
  ENDINGS: 'word_customs_v4_endings',
  STICKY: 'word_customs_v4_sticky',
  BRANCH_SNAPS: 'word_customs_v4_branch_snaps',
  SLICE_OVERHAUL: 'word_customs_v5_d3_overhaul_save',
  SLICE_CLASSIC: 'word_customs_v5_d3_classic_save',
  ACHIEVEMENTS: 'word_customs_v5_achievements'
});

export const INSPECTION_TOOLS = Object.freeze({
  T01: {
    id: 'T01',
    name: '돋보기',
    shortName: '돋보기',
    icon: 'MG',
    category: '비추기',
    unlockDay: 2,
    timeMins: 10,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 96,
    dwellMs: 400,
    desc: '미세 글씨와 가장자리 바늘구멍을 2.5배로 확대한다.'
  },
  T02: {
    id: 'T02',
    name: '자외선 등',
    shortName: 'UV',
    icon: 'UV',
    category: '비추기',
    unlockDay: 3,
    timeMins: 15,
    creditCost: 0,
    dailyUses: 3,
    radiusPx: 140,
    dwellMs: 350,
    desc: '형광 잉크 숨은 글과 용지 확인 표시를 비춘다.'
  },
  T03: {
    id: 'T03',
    name: '구멍 판',
    shortName: '구멍판',
    icon: 'ST',
    category: '대조',
    unlockDay: 6,
    timeMins: 10,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 0,
    dwellMs: 0,
    desc: '별도 첨부 격자에 구멍 판을 맞춰 숨은 문구를 읽는다.'
  },
  T04: {
    id: 'T04',
    name: '필체 대조판',
    shortName: '필체·명부',
    icon: 'HW',
    category: '대조',
    unlockDay: 9,
    timeMins: 15,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 0,
    dwellMs: 0,
    desc: '보관 사본과 필체를 대조하고 발신인 명부를 확인한다.'
  },
  T05: {
    id: 'T05',
    name: '촛불',
    shortName: '촛불',
    icon: 'CD',
    category: '약품',
    unlockDay: 12,
    timeMins: 10,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 88,
    dwellMs: 1200,
    desc: '투명 잉크를 드러낸다. 오래 대면 종이가 탄다.'
  },
  T06: {
    id: 'T06',
    name: '은어 수첩',
    shortName: '은어',
    icon: 'SL',
    category: '대조',
    unlockDay: 14,
    timeMins: 5,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 0,
    dwellMs: 0,
    desc: '수상한 낱말의 은어·방언 뜻을 조회한다.'
  },
  T07: {
    id: 'T07',
    name: '읽기 자',
    shortName: '읽기자',
    icon: 'RL',
    category: '대조',
    unlockDay: 16,
    timeMins: 10,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 0,
    dwellMs: 0,
    desc: '첨부 글의 첫·끝·대각선 글자를 정렬해 읽는다.'
  },
  T08: {
    id: 'T08',
    name: '적외선 램프',
    shortName: 'IR',
    icon: 'IR',
    category: '비추기',
    unlockDay: 18,
    timeMins: 15,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 125,
    dwellMs: 350,
    desc: '먹칠·줄 그은 부분 아래 원래 글씨를 비춘다.'
  },
  T09: {
    id: 'T09',
    name: '역광판',
    shortName: '역광',
    icon: 'BL',
    category: '비추기',
    unlockDay: 21,
    timeMins: 12,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 0,
    dwellMs: 0,
    desc: '뒷면과 겹쳐 눌린 글을 역광으로 비춰 읽는다.'
  },
  A01: {
    id: 'A01',
    name: '증기 개봉기',
    shortName: '증기',
    icon: 'ST',
    category: '약품',
    unlockDay: 21,
    timeMins: 10,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 0,
    dwellMs: 0,
    desc: '이중 봉인 봉투를 증기로 열어 안쪽 쪽지를 꺼낸다. 오래 대면 찢어진다.'
  },
  T10: {
    id: 'T10',
    name: '연필 문지르기',
    shortName: '연필',
    icon: 'PN',
    category: '대조',
    unlockDay: 23,
    timeMins: 10,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 0,
    dwellMs: 0,
    desc: '종이 뒷면의 눌린 자국을 연필로 문질러 드러낸다. 과하게 문지르면 찢어진다.'
  },
  T11: {
    id: 'T11',
    name: '루미놀',
    shortName: '루미놀',
    icon: 'LM',
    category: '약품',
    unlockDay: 25,
    timeMins: 5,
    creditCost: 6,
    dailyUses: 2,
    radiusPx: 0,
    dwellMs: 0,
    desc: '분무 후 조명을 끄면 핏자국과 지문이 3초간 빛난다.'
  },
  T12: {
    id: 'T12',
    name: '거울',
    shortName: '거울',
    icon: 'MR',
    category: '대조',
    unlockDay: 27,
    timeMins: 5,
    creditCost: 0,
    dailyUses: 0,
    radiusPx: 0,
    dwellMs: 0,
    desc: '좌우가 뒤집힌 뒷면 글씨를 바로 비춰 읽는다.'
  },
  T13: {
    id: 'T13',
    name: '요오드·저울',
    shortName: '요오드',
    icon: 'IO',
    category: '약품',
    unlockDay: 28,
    timeMins: 5,
    creditCost: 5,
    dailyUses: 2,
    radiusPx: 0,
    dwellMs: 0,
    desc: '요오드 증기(₵5·5분·2회)로 지문을 검출하고, 저울(8분·무료)로 무게를 비교한다.'
  }
});

export const ACT12_OVERHAUL_CONFIG = Object.freeze({
  SHIFT_ENDS_MINS: Object.freeze({ 1: 240, 2: 300, 3: 360 }), // D1 12:00, D2 13:00, D3 14:00
  INTAKE_MINS: Object.freeze({ 1: 10, 2: 12, 3: 10 }), // D1: 3rd cargo only; D4~D20: 0
  MS_PER_MIN_NORMAL_EARLY: 840,
  MS_PER_MIN_RELAXED_EARLY: 1200,
  EARLY_TUNING_MAX_DAY: 3
});

export const D3_OVERHAUL_CONFIG = Object.freeze({
  SHIFT_END_MINS: 360, // 14:00 (08:00 + 360분)
  INTAKE_TIME_MINS: 10,
  MS_PER_MIN_NORMAL: 840,
  MS_PER_MIN_RELAXED: 1200,
  ARRIVE_MS: 250,
  UNFOLD_MS: 450,
  REACT_BASE_MS: 1400,
  REACT_MAX_MS: 3000,
  DELIVER_MS: 350,
  DEADLINE_WARN_MINS: 60,
  QUEUE_COMPLAINT_MIN_WAITING: 4,
  QUEUE_COMPLAINT_MAX_PER_DAY: 2
});

export const D3_PORTRAIT_OVERRIDES = Object.freeze({
  'D3-1': 'citizen_1',
  'D3-2': 'citizen_2',
  'D3-3': 'citizen_5',
  'D3-4': 'citizen_4',
  'D3-5': 'hajun',
  'D3-6': 'citizen_7',
  'D3-7': 'citizen_1'
});

export const CITIZEN_PORTRAIT_KEYS = Object.freeze([
  'citizen_1', 'citizen_2', 'citizen_3', 'citizen_4',
  'citizen_5', 'citizen_6', 'citizen_7', 'citizen_8'
]);

export const CITIZEN_VISITOR_HINTS = Object.freeze([
  { re: /신혼|부부/, key: 'citizen_2' },
  { re: /할아버지|노인|어르신|할머니/, key: 'citizen_3' },
  { re: /제2구역 반장/, key: 'citizen_4' },
  { re: /제3구역 경비/, key: 'citizen_5' },
  { re: /보호자|모자|아이/, key: 'citizen_6' },
  { re: /배급원|이송/, key: 'citizen_8' }
]);

const makeExpr = (k) => ({
  normal: 'assets/portraits/' + k + '_normal.webp',
  relieved: 'assets/portraits/' + k + '_relieved.webp',
  angry: 'assets/portraits/' + k + '_angry.webp'
});

export const PORTRAIT_EXPRESSIONS = Object.freeze({
  hajun: makeExpr('hajun'),
  director: makeExpr('director'),
  park: makeExpr('park'),
  goyoon: makeExpr('goyoon'),
  mori: makeExpr('mori'),
  noeul: makeExpr('noeul'),
  hangyeol: makeExpr('hangyeol'),
  seoyeon: makeExpr('seoyeon'),
  okbun: makeExpr('okbun'),
  geumsun: makeExpr('geumsun'),
  elder: makeExpr('elder'),
  daon: makeExpr('daon'),
  dudeoji: makeExpr('dudeoji'),
  mijeong: makeExpr('mijeong'),
  park_bro: makeExpr('park_bro'),
  park_wife: makeExpr('park_wife'),
  sol: makeExpr('sol'),
  eunbi: makeExpr('eunbi'),
  kibongsu: makeExpr('kibongsu'),
  masseur: makeExpr('masseur'),
  citizen_1: makeExpr('citizen_1'),
  citizen_2: makeExpr('citizen_2'),
  citizen_3: makeExpr('citizen_3'),
  citizen_4: makeExpr('citizen_4'),
  citizen_5: makeExpr('citizen_5'),
  citizen_6: makeExpr('citizen_6'),
  citizen_7: makeExpr('citizen_7'),
  citizen_8: makeExpr('citizen_8')
});

export const HANDWRITING_SAMPLES = Object.freeze({
  hw_deungbul: {
    id: 'hw_deungbul',
    label: '대필 견본 「등불」',
    strokeStart: '첫 획이 둥글게 말려 내려감',
    slant: '오른쪽 6° 완만한 기울기',
    strokeEnd: '종결 어미 끝을 가볍게 말아 올림',
    sample: '저녁 불을 켜 두면 돌아오는 길이 덜 춥겠구나.'
  },
  hw_cha_mugyeong: {
    id: 'hw_cha_mugyeong',
    label: '압수 견본 「차무경」',
    strokeStart: '세로획을 강하게 눌러 시작',
    slant: '거의 수직(0~1°)',
    strokeEnd: '받침 획 끝이 짧고 날카롭게 끊김',
    sample: '사일 새벽 · 삼구역 배급소 뒷문'
  },
  hw_citizen_a: {
    id: 'hw_citizen_a',
    label: '일반 필체 A',
    strokeStart: '가볍고 일정한 속도로 진입',
    slant: '왼쪽 2° 미세 기울기',
    strokeEnd: '자연스럽게 수평으로 뺌',
    sample: '오늘 저녁에 국수 한 그릇 합시다.'
  },
  hw_yun_haewon: {
    id: 'hw_yun_haewon',
    label: '전임자 필체 「윤해원」',
    strokeStart: '가느다랗고 곧은 수평 진입',
    slant: '오른쪽 2° 정갈한 기울기',
    strokeEnd: '마지막 획 끝을 꾹 눌러 점처럼 마감',
    sample: '차무경 편지, 구멍 판으로 확인.'
  }
});

export const FINGERPRINT_REGISTRY = Object.freeze([
  { id: 'fp_cha_mugyeong', name: '차무경', zone: '제2구역 시계 수리공', status: '수배 (방화 용의)', pattern: '오른쪽 소용돌이(와상문) + 엄지 가장자리 흉터' },
  { id: 'fp_citizen_b', name: '박동민', zone: '제1구역 철물점', status: '무혐의', pattern: '단순 고리무늬(제상문)' },
  { id: 'fp_oh_minjae', name: '오민재', zone: '기록과', status: '미등록 (내부 인원)', pattern: '열람 제한' }
]);

export const BOOK_CIPHER_GUIDE = Object.freeze({
  title: '표준 생활 안내서',
  pages: {
    2: [
      '요양소 입구는 서쪽',
      '오래된 문서는 보관한다',
      '밤에는 기록을 옮긴다'
    ]
  }
});

export const MORSE_PUNCT_TABLE = Object.freeze({
  ',,,,,': '5',
  ',,,,.': '4',
  ',,,..': '3',
  ',,...': '2',
  ',....': '1',
  '.....': '0',
  '.,...': '6',
  '..,,,': '7',
  '...,,': '8',
  '....,' : '9'
});

export const DIFFICULTY_SPECS = Object.freeze({
  story: {
    id: 'story',
    rank: 0,
    label: '이야기',
    uvDailyUses: 4,
    allowEmergencyVoucher: true,
    relaxedDefault: true,
    desc: '느긋한 시계 · 자외선 배터리 4회 · 숨은 흔적 강조'
  },
  normal: {
    id: 'normal',
    rank: 1,
    label: '보통',
    uvDailyUses: 3,
    allowEmergencyVoucher: true,
    relaxedDefault: false,
    desc: 'GDD v5 기본 밸런스 · 비상 보급권 1회 지원'
  },
  strict: {
    id: 'strict',
    rank: 2,
    label: '엄격',
    uvDailyUses: 3,
    allowEmergencyVoucher: false,
    relaxedDefault: false,
    desc: '기본 속도 · 약품 비상 지원 없음 · 암호 2오답 힌트만 유지'
  }
});

export const EXTRA_ENDINGS_META = Object.freeze({
  X1: {
    id: 'X1',
    title: '먹칠 아래의 이름',
    desc: '모아 둔 사본과 윤해원의 쪽지가 공개된다. 기록과 오민재는 끌려 나오고, 전임자 윤해원의 이름이 제7창구 명부에 다시 적힌다.'
  },
  X2: {
    id: 'X2',
    title: '대신 쓴 이름',
    desc: '대필가 「등불」이 돈을 받지 않고 유족을 위로해 왔다는 사실이 밝혀진다. 하준은 받은 편지를 요양소 벽에 조용히 붙인다.'
  }
});

export const ACHIEVEMENTS_CATALOG = Object.freeze([
  { id: 'A01', name: '첫 도장', desc: 'D1 첫 화물 처리', hidden: false },
  { id: 'A02', name: '손끝의 판정', desc: '드래그로 도장 4종을 각각 1회 사용', hidden: false },
  { id: 'A03', name: '일과 종료', desc: '하루 대기열의 모든 화물 처리', hidden: false },
  { id: 'A04', name: '한 줄도 놓치지 않고', desc: '하루 모든 화물에서 규정 판정 정답', hidden: false },
  { id: 'A05', name: '금지선 바로 아래', desc: '금지어 자체 수정에서 보존율 P 100', hidden: false },
  { id: 'A06', name: '은유의 시인', desc: '은유 복원 10건', hidden: false },
  { id: 'A07', name: '엄마의 편지', desc: 'D3-5를 원문 그대로 복원(통과)', hidden: false },
  { id: 'A08', name: '추천인', desc: 'D10 종료', hidden: false },
  { id: 'A09', name: '왼쪽 위', desc: 'D15 미끼 화물 압수', hidden: false },
  { id: 'A10', name: '두 개의 장부', desc: 'D20 종료', hidden: false },
  { id: 'A11', name: '마지막 사전', desc: 'D30 기존 최종 결말 도달', hidden: false },
  { id: 'A12', name: '약값', desc: '서연 약값을 한 번도 거르지 않고 D30 도달', hidden: false },
  { id: 'A13', name: '우리 집 겨울나기', desc: '가족 목표 막대 30/30 달성', hidden: false },
  { id: 'A14', name: '되찾은 말들', desc: '누적 복원 사전 40건 등재', hidden: false },
  { id: 'A15', name: '보라색 불빛', desc: '자외선 등으로 숨은 글 처음 발견', hidden: false },
  { id: 'A16', name: '불을 막은 도장', desc: '차무경 방화 편지 1통 적발', hidden: false },
  { id: 'A17', name: '불씨가 남지 않게', desc: '한 캠페인에서 방화 편지 5통 모두 적발', hidden: true },
  { id: 'A18', name: '같은 손', desc: '필체 대조로 등불 편지 처음 확인', hidden: false },
  { id: 'A19', name: '서로 다른 이름', desc: '등불 필체 대조 진행(D9+D13 또는 D20-N1)', hidden: true },
  { id: 'A20', name: '암호를 읽는 사람', desc: '암호 7종 누적 각각 1회 이상 해독', hidden: false },
  { id: 'A21', name: '모른 척한 도장', desc: '한 캠페인에서 「사전」 연락망 3통 보호', hidden: true },
  { id: 'A22', name: '먹칠 아래', desc: 'D18-N1 지워진 글 발견', hidden: true },
  { id: 'A23', name: '종이의 뒷면', desc: 'D29-3 뒷면에서 가족 진실 발견', hidden: true },
  { id: 'A24', name: '타지 않은 편지', desc: '촛불·연필·증기 사용 후 손상 0건으로 D30 도달', hidden: false },
  { id: 'A25', name: '감시 아래에서도', desc: 'D30에 조사 도구 사용 후 최종 결말 도달', hidden: true },
  { id: 'A26', name: '먹칠 아래의 이름', desc: '추가 엔딩 X1 도달', hidden: true },
  { id: 'A27', name: '대신 쓴 이름', desc: '추가 엔딩 X2 도달', hidden: true },
  { id: 'A28', name: '새벽의 사전', desc: '진 엔딩 B1 도달', hidden: true },
  { id: 'A29', name: '조사 수첩', desc: '한 캠페인에서 조사 도구 13종 모두 1회 이상 사용', hidden: false },
  { id: 'A30', name: '모든 결말', desc: '기존 엔딩 20종 모두 수집', hidden: false }
]);

export const SENDER_REGISTRY = Object.freeze([
  { name: '배정숙', zone: '제3구역 요양소', status: '사망 (2087년 10월)', note: '요양소 사망자 명부 등재' },
  { name: '장태식', zone: '제3구역 요양소', status: '사망 (2087년 9월)', note: '요양소 사망자 명부 등재' },
  { name: '차무경', zone: '제2구역', status: '수배 (방화 용의)', note: '시계 수리공 · 7일 간격 편지 혐의' },
  { name: '등불', zone: '미상', status: '미등록 익명', note: '사망자 명의 대필 의심' },
  { name: '김동호', zone: '제1구역', status: '정상 생존', note: '철물점 상인' }
]);

export const SLANG_GLOSSARY = Object.freeze([
  { term: '국수 수레', kind: '은어', meaning: '레지스탕스 「사전」 연락망의 임시 접선 장소.', thread: 'dictionary' },
  { term: '단디', kind: '방언', meaning: '단단히, 빈틈없이. (사투리 — 연락 수단을 단단히 숨겼다는 뜻)', thread: 'dictionary' },
  { term: '밀가루', kind: '은어', meaning: '감시망을 피해 옮기는 금지 낱장 또는 종이 묶음.', thread: 'info' },
  { term: '하얀 밤', kind: '은어', meaning: '야간 통금 해제 소문(미확인).', thread: 'decoy' },
  { term: '빈 주전자', kind: '은어', meaning: '배급소 재고 소진을 알리는 시장 말.', thread: 'decoy' }
]);

export const MEMORY_IMG = Object.freeze({
  'D3-5': 'assets/mem_mother.jpg',
  'D4-4': 'assets/mem_mother.jpg',
  'D5-3': 'assets/mem_noeul.jpg',
  'default': 'assets/mem_dictionary.jpg'
});

export const PORTRAIT_MAP = Object.freeze({
  director: 'assets/portrait_director.jpg',
  park: 'assets/portrait_park.jpg',
  park_bro: 'assets/portrait_park.jpg',
  park_wife: 'assets/portrait_citizen.jpg',
  dudeoji: 'assets/portrait_park.jpg',
  hajun: 'assets/portrait_hajun.jpg',
  hangyeol: 'assets/portrait_hajun.jpg',
  daon: 'assets/portrait_hajun.jpg',
  noeul: 'assets/portrait_noeul.jpg',
  sol: 'assets/portrait_noeul.jpg',
  eunbi: 'assets/portrait_noeul.jpg',
  mijeong: 'assets/portrait_noeul.jpg',
  mori: 'assets/portrait_mori.jpg',
  elder: 'assets/portrait_elder.jpg',
  seoyeon: 'assets/portrait_elder.jpg',
  okbun: 'assets/portrait_elder.jpg',
  geumsun: 'assets/portrait_elder.jpg',
  kibongsu: 'assets/portrait_elder.jpg',
  masseur: 'assets/portrait_citizen.jpg',
  citizen: 'assets/portrait_citizen.jpg'
});

export const REVISION_FALLBACK_TIME = Object.freeze({
  17: '12:00', 22: '12:00', 26: '14:00', 29: '13:00', 30: '14:00'
});

export const PRESSURE_DAYS = new Set([6, 8, 12, 16, 20, 24, 28, 30]);
export const INSPECTOR_DAYS_SET = new Set([9, 15, 19, 23, 27, 30]);
// 14차 P2-4: 국장 순찰 강화일 — 야간 감사 확률 +10%p (아침 공문에 예고한다).
export const PATROL_DAYS_SET = new Set([17]);
export const PATROL_AUDIT_BONUS = 0.10;
export const BREAKDOWN_DAYS = new Set([13, 18, 25]);
export const SURGE_DAYS = new Set([21, 24, 28]);

export const VIOLATION_RULE_IDS = Object.freeze(['R01', 'R02', 'R04', 'R05', 'R08', 'R11', 'R13']);

export const DENY_REASON_HINTS = Object.freeze({
  R01: '통제 어휘가 표기 그대로·활용형·합성어로 직접 등장',
  R02: '통제 어휘와 유사도가 경계선(L) 이상인 근접 낱말',
  R04: '신고서의 종류·발신 구역·쪽수가 실물 화물과 불일치',
  R05: '감정어 허가증 없이 감정어(또는 유사도 85↑) 사용',
  R08: '허가증 일련번호 오류·유효기간 만료·위조 관인',
  R11: '통제 어휘의 초성 표기(ㅈㅇ 등) 또는 행 첫 글자 세로 읽기',
  R13: '경계선 아래 10%p 회색 구간 낱말이 서로 다른 표제어 3개 이상'
});

export const RULES_META = Object.freeze([
  { id: 'R01', name: '명시 금지', desc: () => '통제 어휘가 표기 그대로(활용형·파생형·합성어 포함) 있으면 위반. 인쇄물 통과 시 게이트 스캐너 즉시 적발.' },
  { id: 'R02', name: '근접 금지', desc: () => '통제 어휘와 참값 유사도가 경계선(L) 이상인 낱말도 위반.' },
  { id: 'R03', name: '수정 허용', desc: (day) => day <= 7 ? '개인 서신(및 허용된 기억 화물)을 수정 도장으로 고쳐 통과 가능. NULL 원장 즉시 대조. (서류 위반은 수정 불가)' : '모든 민간 화물(공문서·관인 화물 제외)을 수정 도장으로 고쳐 통과 가능. NULL 원장 즉시 대조.' },
  { id: 'R04', name: '서류 대조', desc: () => '신고서의 종류·발신 구역·쪽수가 실물 화물과 다르면 위반. 압수 전용.' },
  { id: 'R05', name: '감정어 허가', desc: () => '감정어 목록 또는 85% 이상 유사 낱말은 감정어 허가증 필요.' },
  { id: 'R06', name: '제3구역 강화', desc: (day) => day >= 20 ? '(D20 폐지됨)' : '제3구역 발신 화물은 통제 어휘(W) 경계선 −10%p 적용(감정어 허가 경계 제외).' },
  { id: 'R07', name: '문맥 판정', desc: () => '동음이의어(눈·말·사전·애칭 등)는 문맥상 금지 뜻일 때만 위반.' },
  { id: 'R08', name: '허가증·관인 위조', desc: () => '일련번호 형식 오류·유효기간 만료·관인 이상은 위조 위반. 압수 전용.' },
  { id: 'R09', name: '1등급 기준 강화', desc: () => '1등급 통제 어휘 기본 경계선 70→65 하향.' },
  { id: 'R10', name: '매체 한정 통제', desc: () => 'W6 「불」은 노래 가사·벽보에만 적용.' },
  { id: 'R11', name: '초성·세로 읽기', desc: (day, phase) => (day >= 23 || (day === 22 && phase === 'after')) ? '통제 어휘의 초성 표기 및 행 첫 글자 세로 읽기도 위반.' : '통제 어휘의 초성 표기도 위반.' },
  { id: 'R12', name: '관인 면제', desc: () => '정상 관인이 찍힌 공문서는 단어 심사를 생략하고 통과.' },
  { id: 'R13', name: '회색 단어 누적', desc: () => '경계선 아래 10%p 구간 낱말이 서로 다른 표제어로 3개 이상이면 위반.' },
  { id: 'R14', name: '수정 일일 제한', desc: () => '수정 도장 사용은 하루 4건까지.' },
  { id: 'R15', name: '측정 의무', desc: () => '손글씨 또는 제3구역 발신 화물은 1회 이상 측정 기록을 남겨야 한다. 측정 없이 판정하면 경고.' }
]);

export const ENDINGS_CATALOG = Object.freeze([
  ['E-01', '압수된 사람', '의심 S가 100에 도달한다'],
  ['E-02', '반납된 도장', '근무 평정이 0 이하로 떨어진다'],
  ['E-03', '주소 없음', '집세를 3일 연속 미납한다'],
  ['E-04', '빈 집', '서연이 사망하고 윤희·하람도 떠난다'],
  ['E-05', '먼저 떠난 사람', 'D20에서 T≥45로 조기 망명을 수락한다'],
  ['A1', '모범 심사관', '최종 A(봉인), M≤5, 평정≥80'],
  ['A2', '이름 없는 도장', '최종 A(봉인), M≤5, 평정<80'],
  ['A3', '0과 1 사이', '최종 A(봉인), 6≤M≤15'],
  ['A4', '두 개의 장부', '최종 A(봉인), M≥16'],
  ['B1', '새벽의 사전 (진 엔딩)', '최종 B(개방), S<70, T≥70, M≥20'],
  ['B2', '절반의 봄', '최종 B(개방), S<70, T≥70, M<20'],
  ['B3', '조용한 저항', '최종 B(개방), S<70, 40≤T<70'],
  ['B4', '미끼였던 사전', '최종 B(개방), S<70, T<40'],
  ['B5', '마지막 도장', '최종 B(개방), S≥70'],
  ['C1', '국경 너머의 편지', '최종 C(떠남), S<70, 온 가족 생존·동거'],
  ['C2', '둘이서 떠나다', '최종 C(떠남), S<70, 서연 사망 또는 가족 떠남'],
  ['C3', '반대편 창구', '최종 C(떠남), S≥70'],
  ['D1', 'NULL의 질문 (숨은 엔딩)', '최종 D(고쳐 쓰기), S<70, Q≥85, M+E≥30'],
  ['D2', '번역된 사랑', '최종 D(고쳐 쓰기), S<70, Q≥85, M+E<30'],
  ['D3', '들킨 은유', '최종 D(고쳐 쓰기), S≥70 또는 Q<85'],
  ['X1', '먹칠 아래의 이름', '추가 엔딩: 가족진실 + D18 IR + 방화 적발 2+ + 연락망 미신고 + B/D + S<70'],
  ['X2', '대신 쓴 이름', '추가 엔딩: 등불 전달 2+ + D20-N1 확인 + D26-N1 전달 + 등불 미체포']
]);

export const TIMELINE_BRANCHES = Object.freeze([
  { day: 3,  tag: 'D3 · 딜레마 #1', title: '하준 엄마의 마지막 편지' },
  { day: 5,  tag: 'D5 · 딜레마 #2', title: '노을의 가사 · 감정어' },
  { day: 9,  tag: 'D9 · 딜레마 #3', title: '두더지의 뇌물 · 감찰관' },
  { day: 11, tag: 'D11 · 딜레마 #4', title: '모리의 제안 · 위조 허가증' },
  { day: 15, tag: 'D15 · 딜레마 #5', title: '감찰관의 미끼 화물' },
  { day: 19, tag: 'D19 · 딜레마 #7', title: '국장 문태오의 편지' },
  { day: 21, tag: 'D21 · 딜레마 #9', title: '박 주임 체포 · 증언' },
  { day: 25, tag: 'D25 · 딜레마 #10', title: 'NULL의 거래' },
  { day: 26, tag: 'D26 · 딜레마 #11', title: '가족 탈출증' },
  { day: 30, tag: 'D30 · 최종 선택', title: '마지막 화물 「사전」' }
]);

export const METER_SPECS = Object.freeze({
  1: { fastCost: 10, fineCost: 20, fastErr: 6, fineErr: 3, quota: 6, delayMs: 950 },
  2: { fastCost: 8, fineCost: 15, fastErr: 4, fineErr: 2, quota: 8, delayMs: 550 },
  3: { fastCost: 6, fineCost: 12, fastErr: 2, fineErr: 1, quota: 10, delayMs: 280 }
});

export const GENERIC_GREETING_ALTS = Object.freeze({
  '편지 한 통 부치려고요.': [
    '편지 한 통 부치려고요. 날씨가 많이 차네요.',
    '손으로 꾹꾹 눌러 쓴 편지예요. 잘 부탁드립니다.',
    '이번 달 우편이 유독 오래 걸린다던데… 빨리 봐주실 수 있나요?',
    '멀리 있는 친척한테 부치는 편지 한 통입니다.'
  ],
  '친구한테 보내는 엽서예요.': [
    '오랜만에 친구한테 보내는 엽서예요.',
    '친구 생일이 다가와서 짧은 엽서 한 장 부칩니다.',
    '요즘 다들 연락이 뜸해서 엽서라도 띄워 보려고요.'
  ],
  '그냥 메모 한 장이에요.': [
    '별 내용 없는 짧은 메모 한 장이에요.',
    '옆 구역에 전할 간단한 메모입니다. 금방 보실 거예요.',
    '물건 맡겨 둔 거 찾으라고 적어 둔 쪽지예요.'
  ],
  '공지문입니다. 빨리 부탁드려요.': [
    '주민 자치회 공지문입니다. 게시 시간이 빠듯해서요.',
    '동네 게시판에 붙일 인쇄 공지문입니다. 빠르게 부탁드려요.',
    '반상회 일정 안내문입니다. 표준어 검수 마쳤습니다.'
  ],
  '쪽지 하나 전하려고요.': [
    '퇴근길에 들렀어요. 쪽지 하나만 전해 주세요.',
    '말로 전하기 애매해서 짧은 쪽지로 적었습니다.',
    '작은 메모지 한 장인데 문제없겠죠?'
  ],
  '안내문 배포 건입니다.': [
    '구역 관리소 안내문 배포 건입니다. 확인 부탁합니다.',
    '오늘 저녁까지 돌려야 하는 안내문입니다.',
    '정기 점검 안내문 인쇄본입니다. 이상 없을 겁니다.'
  ],
  '짧은 엽서예요. 금방 보실 거예요.': [
    '두 줄짜리 엽서예요. 금방 훑어보실 수 있을 거예요.',
    '안부만 간단히 적었습니다. 검열 걸릴 말은 뺐어요.',
    '그림 엽서 한 장입니다. 빨리 부탁드릴게요.'
  ],
  '가족한테 보내는 편지입니다.': [
    '집에 보내는 안부 편지입니다. 조심해서 썼어요.',
    '가족한테 보내는 편지예요. 제발 무사히 갔으면 좋겠네요.',
    '식구들이 걱정할까 봐 소식 전하는 편지입니다.'
  ],
  '이거 오늘 꼭 나가야 해요.': [
    '급한 건이라 오늘 마감 전엔 꼭 나가야 해요.',
    '오늘 우편차를 놓치면 일주일을 기다려야 합니다. 부탁해요.',
    '시간이 없어요. 이거 오늘 꼭 통과시켜 주세요.'
  ],
  '가게 영수증이에요.': [
    '장부 정산용 가게 영수증이에요. 금방 끝날 겁니다.',
    '시장 상인회 정산 영수증입니다. 숫자만 적혀 있어요.',
    '납품 확인 영수증이에요. 문제될 말은 없을 겁니다.'
  ]
});

export function getMeterSpec(lv) {
  return METER_SPECS[lv >= 3 ? 3 : (lv === 2 ? 2 : 1)];
}
