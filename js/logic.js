'use strict';

import {
  GAME_CONFIG,
  ACT12_OVERHAUL_CONFIG,
  D3_OVERHAUL_CONFIG,
  D3_PORTRAIT_OVERRIDES,
  CITIZEN_PORTRAIT_KEYS,
  CITIZEN_VISITOR_HINTS,
  PORTRAIT_EXPRESSIONS,
  DIFFICULTY_SPECS,
  EXTRA_ENDINGS_META,
  REVISION_FALLBACK_TIME,
  GENERIC_GREETING_ALTS,
  getMeterSpec
} from './config.js';
import { runtime } from './state.js';

export function isOverhaulActive(st) {
  const s = st || runtime.state;
  if (!s || !s.day || s.day < 1 || s.day > 30) return false;
  if (s.day === 3 && s.sliceMode === 'd3-classic') return false;
  if (s.settings && s.settings.d3Overhaul === false) return false;
  return true;
}

export function isD3OverhaulActive(st) {
  return isOverhaulActive(st);
}

export function getShiftMsPerMin(st) {
  const s = st || runtime.state;
  const relaxed = !!(s && s.settings && s.settings.relaxed);
  if (isOverhaulActive(s) && s.day <= ACT12_OVERHAUL_CONFIG.EARLY_TUNING_MAX_DAY) {
    return relaxed ? ACT12_OVERHAUL_CONFIG.MS_PER_MIN_RELAXED_EARLY : ACT12_OVERHAUL_CONFIG.MS_PER_MIN_NORMAL_EARLY;
  }
  return relaxed ? GAME_CONFIG.MS_PER_MIN_RELAXED : GAME_CONFIG.MS_PER_MIN_NORMAL;
}

export function getIntakeTimeMins(dayNum, queueIndex, st) {
  const s = st || runtime.state;
  const d = dayNum || (s && s.day) || 1;
  if (!isOverhaulActive(Object.assign({}, s, { day: d }))) return 0;
  if (d === 1) return (queueIndex >= 2) ? ACT12_OVERHAUL_CONFIG.INTAKE_MINS[1] : 0;
  return ACT12_OVERHAUL_CONFIG.INTAKE_MINS[d] || 0;
}

function hashVisitorKey(str) {
  const txt = String(str || '');
  let h = 2166136261;
  for (let i = 0; i < txt.length; i++) {
    h ^= txt.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function getCargoPortraitKey(cargo, st, prevKey = null) {
  const s = st || runtime.state;
  if (!cargo) return 'citizen';
  if (cargo.portraitId) return cargo.portraitId;
  if (s && s.day === 3 && isOverhaulActive(s) && D3_PORTRAIT_OVERRIDES[cargo.id]) {
    return D3_PORTRAIT_OVERRIDES[cargo.id];
  }
  const cid = cargo.charId || 'citizen';
  if (cid !== 'citizen' && PORTRAIT_EXPRESSIONS[cid]) return cid;
  if (!isOverhaulActive(s)) return cid;

  const vis = String(cargo.visitor || cargo.id || 'citizen');
  if (!s.dayPortraitMap || typeof s.dayPortraitMap !== 'object') s.dayPortraitMap = {};
  let pick = s.dayPortraitMap[vis];
  if (!pick || !CITIZEN_PORTRAIT_KEYS.includes(pick)) {
    const hint = CITIZEN_VISITOR_HINTS.find(h => h.re.test(vis));
    if (hint) {
      pick = hint.key;
    } else {
      pick = CITIZEN_PORTRAIT_KEYS[hashVisitorKey(vis) % CITIZEN_PORTRAIT_KEYS.length];
    }
    if (prevKey && pick === prevKey) {
      const idx = CITIZEN_PORTRAIT_KEYS.indexOf(pick);
      pick = CITIZEN_PORTRAIT_KEYS[(idx + 1) % CITIZEN_PORTRAIT_KEYS.length];
    }
    s.dayPortraitMap[vis] = pick;
  } else if (prevKey && pick === prevKey) {
    const idx = CITIZEN_PORTRAIT_KEYS.indexOf(pick);
    pick = CITIZEN_PORTRAIT_KEYS[(idx + 1) % CITIZEN_PORTRAIT_KEYS.length];
  }
  return pick;
}

export function getNextMorningNews(dayNum, flags) {
  const prevDay = dayNum - 1;
  const dObj = runtime.DAYS_DATA && runtime.DAYS_DATA[prevDay];
  if (!dObj || !Array.isArray(dObj.nextMorning) || !dObj.nextMorning.length) return '';
  const prevFlags = runtime.state ? runtime.state.flags : {};
  const prevState = runtime.state;
  const useFlags = flags || prevFlags || {};
  const tmpState = prevState ? Object.assign({}, prevState, { flags: useFlags }) : { flags: useFlags };
  const saved = runtime.state;
  runtime.state = tmpState;
  let found = '';
  try {
    for (const item of dObj.nextMorning) {
      if (evalWhen(item.when)) {
        found = item.headline || '';
        break;
      }
    }
  } finally {
    runtime.state = saved;
  }
  return found;
}

export function resolveDenyMood(denyLine) {
  const txt = String(denyLine || '');
  if (/알겠습니다|어쩔 수 없죠|그렇군요|규칙이라면/.test(txt) && !/\?|!/.test(txt)) {
    return 'normal';
  }
  if (/\?|!|곤란|압수라니|막으시|왜|못하는|다시 한 번/.test(txt)) {
    return 'angry';
  }
  return 'normal';
}

export function estimateReactionHoldMs(text) {
  const len = String(text || '').replace(/\s+/g, '').length;
  const byLen = Math.round((len / 12) * 1000);
  return Math.max(D3_OVERHAUL_CONFIG.REACT_BASE_MS, Math.min(D3_OVERHAUL_CONFIG.REACT_MAX_MS, byLen));
}

export function getD3DoorSlipNote(flags) {
  const f = flags || {};
  const revealed = !!(f['조사.D3-3.uv'] || f['D3-3.숨은글발견']);
  if (revealed) {
    return {
      revealed: true,
      title: '현관 문틈의 쪽지',
      text: '현관 문틈으로 젖은 쪽지 한 장이 미끄러져 들어왔다. 흐릿한 잉크 사이로 「내일 새벽」이라는 네 글자가 또렷하다.',
      highlight: '내일 새벽'
    };
  }
  return {
    revealed: false,
    title: '현관 문틈의 쪽지',
    text: '현관 문틈으로 젖은 쪽지 한 장이 미끄러져 들어왔다. 빗물에 번져 글자를 도무지 알아볼 수 없다.',
    highlight: ''
  };
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getShiftMaxMins(dayNum) {
  const d = dayNum || runtime.state.day || 1;
  if (d >= 1 && d <= 30 && isOverhaulActive(Object.assign({}, runtime.state, { day: d }))) {
    const dObj = runtime.DAYS_DATA && runtime.DAYS_DATA[d];
    if (dObj && typeof dObj.shiftEnd === 'string') {
      const m = dObj.shiftEnd.match(/(\d{1,2}):(\d{2})/);
      if (m) return (Number(m[1]) - 8) * 60 + Number(m[2]);
    }
    if (ACT12_OVERHAUL_CONFIG.SHIFT_ENDS_MINS[d]) return ACT12_OVERHAUL_CONFIG.SHIFT_ENDS_MINS[d];
  }
  if (d <= 10) return 420; // 15:00
  if (d <= 20) return 510; // 16:30
  return 600;              // 18:00
}

export function formatClock(mins) {
  const total = 8 * 60 + Math.floor(mins);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

// 12시간제 시계 표시 — "08:00"이 남은 시간(분)으로 오해되지 않게 오전/오후를 붙인다.
// 게임 시각은 08:00~18:00 범위라 오전은 8~11시, 오후는 12~18시다.
export function formatClock12(mins) {
  const total = 8 * 60 + Math.floor(mins);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const period = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return period + ' ' + h12 + ':' + String(m).padStart(2, '0');
}

export function parseRevisionMins(dayObj) {
  if (!dayObj || !dayObj.revision) return null;
  const atStr = dayObj.revision.at || REVISION_FALLBACK_TIME[dayObj.day];
  if (!atStr) return null;
  const m = String(atStr).match(/(\d{1,2}):(\d{2})/);
  return m ? (Number(m[1]) - 8) * 60 + Number(m[2]) : null;
}

export function currentPhase() {
  return runtime.state.revisionArrived ? 'after' : 'before';
}

export function cargoPhase(cargo) {
  return (cargo && cargo._phase) ? cargo._phase : currentPhase();
}

export function isD30FinalCargo(cargo) {
  return !!(runtime.state.day === 30 && cargo && cargo.kind === '사전');
}

export function isMeasureRequired(cargo) {
  if (isD30FinalCargo(cargo)) return false;
  return !!(runtime.state.day >= 28 && cargo && (cargo.format !== 'printed' || cargo.origin === '제3구역'));
}

export function getActiveTermsList() {
  return runtime.LEX.activeTerms(runtime.state.day, currentPhase());
}

// 언어학자 모드는 D3부터 적용된다 (D1·D2는 설정해도 효과가 없다 — 해금 전까지는 시간 무제한·할당제가 열리지 않는다).
export function isLinguistActive() {
  const s = runtime.state;
  return !!(s.settings && s.settings.linguist) && s.day >= GAME_CONFIG.TUTORIAL_UNLOCK_DAY;
}

// 측정기 사용 가능 여부 — D1 튜토리얼 날은 훈련용 측정기(첫 화물이 책상에 오른 뒤부터), D2부터는 정식 지급.
export function isMeterUnlocked() {
  const s = runtime.state;
  if (s.day >= 2) return true;
  return s.day === 1 && !!s.currentCargo;
}

// 측정기 칩 목록 — 활성 통제어 + 튜토리얼 화물이 지정한 연습용 칩(D1 1번 화물의 「사랑」).
export function getMeterChipTerms(cargo) {
  const terms = getActiveTermsList();
  const extra = (cargo && Array.isArray(cargo.tutorialChips)) ? cargo.tutorialChips : [];
  for (const t of extra) if (!terms.includes(t)) terms.push(t);
  return terms;
}

export function getFamilyStatusLabel() {
  const s = runtime.state;
  if (s.familyGone) return '윤희·하람 귀가';
  if (s.foodMissed >= 2) return '허약';
  if (s.foodMissed === 1) return '배고픔';
  return '보통';
}

export function deterministicPick(key, arr) {
  if (!arr || !arr.length) return '';
  const s = runtime.state;
  const h = runtime.LEX.hashStr(s.seed + '|D' + s.day + '|' + key);
  return arr[h % arr.length];
}

export function deterministicRoll(key, probPct) {
  const s = runtime.state;
  const h = runtime.LEX.hashStr(s.seed + '|D' + s.day + '|' + key) % 100;
  return h < probPct;
}

export function evalWhen(expr) {
  if (!expr || expr === '공통') return true;
  const s = runtime.state;
  const f = s.flags || {};

  // Special composite expressions checked before splitting on ' 또는 '
  if (expr === 'D19=통과·미적발 또는 수정') return ['PASS', 'SLIPPED', 'EDIT', 'EDIT_HI', 'EDIT_MID', 'EDIT_LO'].includes(f['D19.국장']);
  if (expr === 'D19=통과·적발') return f['D19.국장'] === 'CAUGHT';
  if (expr === 'D19=압수') return ['DENY', 'EDIT_BAD', 'REDACT'].includes(f['D19.국장']);
  if (expr === '#13=압수 또는 적발') return f['#13'] === '압수' || f['#13'] === '적발';

  if (expr.includes(' 또는 ')) return expr.split(' 또는 ').some(p => evalWhen(p.trim()));
  if (expr.includes('&')) return expr.split('&').every(p => evalWhen(p.trim()));

  if (expr === '약값 납부') return s.medMissed === 0;
  if (expr === '약값 미납') return s.medMissed > 0;
  if (expr === '외투 구매') return !!f['외투'];
  if (expr === '외투 미구매') return !f['외투'];
  if (expr === '모리 체포') return f['#10'] === '수락';

  let m;
  if ((m = expr.match(/^(.+?)∈\{(.+)\}$/))) {
    const val = String(f[m[1].trim()] ?? '');
    return m[2].split(',').map(x => x.trim()).includes(val);
  }
  if ((m = expr.match(/^(.+?)(≥|≤|≠|=|>|<)(.+)$/))) {
    const k = m[1].trim(), op = m[2], rhs = m[3].trim();
    const lhs = k === 'S' ? s.S
      : k === 'T' ? s.T
      : k === '평정' ? s.rating
      : k === '서연' ? s.seoyeonHealth
      : f[k];
    if (op === '=') return String(lhs ?? '') === rhs || (rhs !== '' && Number.isFinite(Number(rhs)) && Number(lhs) === Number(rhs));
    if (op === '≠') return String(lhs ?? '') !== rhs;
    const ln = Number(lhs ?? 0), rn = Number(rhs);
    if (op === '≥') return ln >= rn;
    if (op === '≤') return ln <= rn;
    if (op === '>') return ln > rn;
    if (op === '<') return ln < rn;
  }
  return false;
}

export function renderTemplate(tpl, ctx = {}) {
  if (!tpl) return '';
  const f = runtime.state.flags || {};
  let out = String(tpl);
  out = out.replace(/\{부모호칭\}/g, f['부모호칭'] || '아빠');
  out = out.replace(/\{윤희호칭\}/g, f['윤희호칭'] || '엄마');
  out = out.replace(/\{최종답\}/g, f['최종답'] || '대답하지 않았다');
  out = out.replace(/\s*\{수정:\s*([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g, (_, inner) => {
    if (f['D19.국장'] === 'EDIT' && f['D19.v']) {
      return ' ' + inner.replace(/\{D19\.v\}/g, f['D19.v']);
    }
    return '';
  });
  out = out.replace(/\{D19\.v\}/g, f['D19.v'] || '그 말');
  out = out.replace(/\{ref:([^}|]+)(?:\|([^}]+))?\}/g, (_, k, def) => f[k] || def || '그 말');
  if (ctx.v !== undefined) {
    out = out.replace(/\{v\.표제\}/g, ctx.vLemma || ctx.v);
    out = out.replace(/\{v\|([^}]+)\}/g, (_, pair) => runtime.LEX.josa(ctx.vLemma || ctx.v, pair));
    out = out.replace(/\{v\}/g, ctx.v);
  }
  if (ctx.w !== undefined) {
    out = out.replace(/\{w\.표제\}/g, ctx.wLemma || ctx.w);
    out = out.replace(/\{w\}/g, ctx.w);
  }
  return out;
}

const PARTICLE_PAIRS = Object.freeze({
  '은': '은/는', '는': '은/는',
  '이': '이/가', '가': '이/가',
  '을': '을/를', '를': '을/를',
  '과': '과/와', '와': '과/와',
  '으로': '으로/로', '로': '으로/로',
  '아': '아/야', '야': '아/야',
  '이다': '이다/다', '다': '이다/다',
  '이었다': '이었다/였다', '였다': '이었다/였다',
  '이에요': '이에요/예요', '예요': '이에요/예요',
  '이랑': '이랑/랑', '랑': '이랑/랑'
});

const NON_PARTICLE_WORDS = new Set(['자꾸만', '그만', '다만', '오직']);

export function adaptParticle(word, tail) {
  if (!tail) return word;
  const pair = PARTICLE_PAIRS[tail];
  if (!pair) return word + tail;
  const [cForm, vForm] = pair.split('/');
  if (tail === '다' && /다$/.test(word)) return word;
  if (pair === '으로/로') return runtime.LEX.josa(word, '으로/로');
  return word + (runtime.LEX.hasBatchim(word) ? cForm : vForm);
}

export function buildEditedTokenSurface(origRaw, rawInput, vLemma, vMeta) {
  const { LEX } = runtime;
  const lead = (origRaw.match(/^[("'「『]+/) || [''])[0];
  const trail = (origRaw.match(/[.,!?…)"'」』]+$/) || [''])[0];
  const bareOrig = origRaw.slice(lead.length, origRaw.length - trail.length);
  const bareInput = LEX.clean(rawInput);

  if (vMeta && vMeta.w_stem && vMeta.w_tail) {
    const tail = vMeta.w_tail;
    const isVerbTail = /^(한다|해|해요|하는|했다|하고|합니다|하자|할게|롭다|로운|롭게|로워|로이|고|서|어|아|는다|ㄴ다|다)$/.test(tail);
    if (!isVerbTail) {
      let stemIn = bareInput;
      if (bareInput === vLemma || LEX.SURFACE[bareInput] === vLemma) {
        stemIn = bareInput.endsWith(tail) ? bareInput : adaptParticle(vLemma, tail);
      } else {
        stemIn = adaptParticle(bareInput, tail);
      }
      return lead + stemIn + trail;
    }
    if (rawInput !== vLemma) return lead + bareInput + trail;
    if (/하다$/.test(vLemma) && tail === '한다') return lead + vLemma.slice(0, -2) + '한다' + trail;
    const forms = LEX.VERB_FORMS && LEX.VERB_FORMS[vLemma];
    if (forms) {
      if (tail === '한다' && forms[1]) return lead + forms[1] + trail;
      if (tail === '해' && forms[2]) return lead + forms[2] + trail;
    }
    return lead + bareInput + trail;
  }

  if (/하는$/.test(bareOrig) && /다$/.test(vLemma) && bareInput === vLemma) {
    return lead + vLemma.slice(0, -1) + '는' + trail;
  }
  const particleMatch = !NON_PARTICLE_WORDS.has(bareOrig) && bareOrig.match(/(은|는|이|가|을|를|과|와|으로|로|의|에|도|만)$/);
  if (particleMatch && !/다$/.test(vLemma) && bareInput === vLemma) {
    return lead + adaptParticle(vLemma, particleMatch[1]) + trail;
  }
  return lead + bareInput + trail;
}

export function buildTransformedBody(body, edits, mode = 'edit') {
  const parts = String(body || '').split(/(\s+)/);
  let tokenIdx = 0;
  return parts.map(p => {
    if (/^\s+$/.test(p)) return p;
    const ed = edits && edits[tokenIdx++];
    if (!ed) return p;
    if (mode === 'redact') return ed.redacted ? '███' : p;
    return ed.surface;
  }).join('');
}

export function evaluateCargoDisplay(cargo, phase) {
  const disp = {
    kind: cargo.kind,
    format: cargo.format,
    origin: cargo.origin,
    pages: cargo.pages,
    decl: cargo.decl,
    permit: cargo.permit,
    seal: cargo.seal,
    body: cargo.body,
    fold: cargo.fold,
    senses: cargo.senses || []
  };
  return runtime.ENGINE.evaluate(disp, runtime.state.day, phase);
}

export function findViolationMeta(cargo, origRaw, origLemma) {
  const phase = cargoPhase(cargo);
  const list = (phase === 'after' && cargo.violationsAfter) ? cargo.violationsAfter : (cargo.violations || []);
  return list.find(v => v.word === origRaw || v.lemma === origLemma || runtime.LEX.lemmaOf(v.word) === origLemma) || null;
}

export function normalizeUserKorean(raw) {
  return runtime.LOCALE ? runtime.LOCALE.lemmatize(raw) : runtime.LEX.lemmaOf(raw);
}

export function isValidOpenKoreanWord(raw) {
  return runtime.LOCALE ? runtime.LOCALE.isValidWord(raw) : runtime.LEX.LEXICON.has(runtime.LEX.lemmaOf(raw));
}

export function computeODetail(origLemma, vLemma, targetKey, day, phase) {
  const { LEX, LOCALE } = runtime;
  if (origLemma === vLemma) return { O: 100, estimated: false };
  if (LEX.PAIR_O[origLemma] && LEX.PAIR_O[origLemma][vLemma] !== undefined) return { O: LEX.PAIR_O[origLemma][vLemma], estimated: false };
  const normV = normalizeUserKorean(vLemma);
  if (LEX.PAIR_O[origLemma] && LEX.PAIR_O[origLemma][normV] !== undefined) return { O: LEX.PAIR_O[origLemma][normV], estimated: false };
  if (LOCALE) {
    const synO = LOCALE.lookupOpenSynO(origLemma, targetKey, vLemma);
    if (synO !== null) return { O: synO, estimated: false };
  }
  if (origLemma === targetKey || (targetKey === '감정어' && LEX.emotionMembers(day, phase).includes(origLemma))) {
    const sv = LEX.trueSim(normV, targetKey).v;
    if (sv > 25) return { O: sv, estimated: LEX.trueSim(normV, targetKey).src === 'fallback' };
  }
  const fw = LEX.trueSim(origLemma, targetKey).v;
  const fv = LEX.trueSim(normV, targetKey).v;
  const base = Math.round((fw + fv) * 0.48);
  return { O: Math.max(36, Math.min(72, base)), estimated: true };
}

export function computeO(origLemma, vLemma, targetKey, day, phase) {
  return computeODetail(origLemma, vLemma, targetKey, day, phase).O;
}

export function getDriftPenalty(lemma) {
  const driftInfo = (runtime.state.driftWords && runtime.state.driftWords[lemma]) || null;
  return (driftInfo && driftInfo.count >= GAME_CONFIG.DRIFT_ABUSE_COUNT) ? GAME_CONFIG.DRIFT_PENALTY : 0;
}

export function getMeasuredValue(wordRaw, targetKey, mode) {
  const { LEX, LOCALE, state } = runtime;
  const lemma = LEX.lemmaOf(wordRaw);
  const ts = LEX.trueSim(lemma, targetKey);
  let trueVal = ts.v;
  // (5.4) 두 층 구분용 메타 — estimated: 측정 표에 없는 낱말이라 잠정값으로 처리됨
  // isControlled: 통제 어휘 그 자체(세계관 층), inRegistry: 표준 대장에 있는 말인지
  let estimated = ts.src === 'fallback';
  const isControlled = lemma === targetKey
    || (LEX.TERMS[targetKey] && LEX.TERMS[targetKey].members && LEX.TERMS[targetKey].members.includes(lemma))
    || LEX.COMPOUND[lemma] === targetKey
    || (targetKey === '감정어' && LEX.emotionMembers(state.day, currentPhase()).includes(lemma));
  const inRegistry = !!(LEX.LEXICON && LEX.LEXICON.has(lemma));
  const c = state.currentCargo;
  let senseNote = '';
  let isSafeSense = false;

  if (state.meterLv >= 2 && state.sentenceMode && c && LOCALE) {
    const senseRes = LOCALE.checkSafeSense(c, wordRaw, lemma);
    if (senseRes && senseRes.safe) {
      isSafeSense = true;
      trueVal = 18 + (LEX.hashStr(lemma + '|safe|' + targetKey) % 16);
      estimated = false; // 허용 뜻이 확인된 문장 모드 측정값은 실측이다
      senseNote = ' (문장 모드: 허용 뜻 "' + senseRes.sense + '")';
    } else if (senseRes && !senseRes.safe && senseRes.sense) {
      senseNote = ' (문장 모드: 금지 뜻 "' + senseRes.sense + '")';
    }
  }

  const driftPen = getDriftPenalty(lemma);
  if (!isSafeSense && trueVal < 100 && driftPen > 0) {
    trueVal = Math.min(99, trueVal + driftPen);
    senseNote += ' [NULL 감시 +' + driftPen + ']';
  }

  const spec = getMeterSpec(state.meterLv);
  const err = mode === 'fine' ? spec.fineErr : spec.fastErr;
  const h = LEX.hashStr(lemma + '|' + targetKey + '|' + mode + '|lv' + state.meterLv + '|' + state.seed);
  const delta = (h % (err * 2 + 1)) - err;
  let displayed = Math.max(0, Math.min(100, trueVal + delta));

  if (mode === 'fine') {
    const origin = c ? c.origin : '제1구역';
    const ph = c ? cargoPhase(c) : currentPhase();
    const effL = LEX.effL(targetKey, state.day, ph, origin);
    if (trueVal >= effL + err && displayed - err < effL) {
      displayed = Math.min(100, effL + err);
    } else if (trueVal < effL - err && displayed + err >= effL) {
      displayed = Math.max(0, effL - err - 1);
    }
  }

  return {
    displayed, err, trueVal, lemma, senseNote, estimated, isControlled, inRegistry,
    min: Math.max(0, displayed - err),
    max: Math.min(100, displayed + err)
  };
}

// 15차 P3-7: 측정 구간이 경계선을 걸치는지 — 미리 측정 경고("범위가 경계선에 걸침")와 같은 조건.
// min이 경계선 아래이고 max가 경계선 이상이면 걸침이다(측정기 판정과 동일).
export function isBoundaryStraddle(min, max, boundary) {
  return Number(min) < Number(boundary) && Number(max) >= Number(boundary);
}

export function findBestTargetForWord(wordRaw, cargo) {
  const { LEX, ENGINE, state: s } = runtime;
  const ph = cargo ? cargoPhase(cargo) : currentPhase();
  const terms = cargo ? ENGINE.termsFor(cargo, s.day, ph) : getActiveTermsList();
  if (!terms.length) return { target: '자유', score: 0, exact: false };

  const cleanRaw = LEX.clean(wordRaw);
  if (s.day >= 16 && /^[ㄱ-ㅎ]+/.test(cleanRaw)) {
    const chHit = terms.find(t => LEX.CHOSUNG[t] && cleanRaw.startsWith(LEX.CHOSUNG[t]));
    if (chHit) return { target: chHit, score: 100, exact: true };
  }

  const lemma = LEX.lemmaOf(wordRaw);
  let best = { target: terms[0], score: -1, exact: false };
  for (const t of terms) {
    if (t === '감정어' && LEX.TERMS[lemma] && LEX.isActive(lemma, s.day, ph)) continue;
    const isMem = t === '감정어'
      ? LEX.emotionMembers(s.day, ph).includes(lemma)
      : (lemma === t || (LEX.TERMS[t].members && LEX.TERMS[t].members.includes(lemma)) || LEX.COMPOUND[lemma] === t);
    const val = isMem ? 100 : LEX.trueSim(lemma, t).v;
    if (val > best.score) best = { target: t, score: val, exact: isMem };
  }
  return best;
}

export function getPreservationPreview(origLemma, rawInput, targetKey, oStar, day, phase) {
  const vLemma = normalizeUserKorean(rawInput);
  const { O, estimated } = computeODetail(origLemma, vLemma, targetKey, day, phase);
  const P = Math.min(100, Math.round((100 * O) / (oStar || 70)));
  if (P >= 80) return { P, tier: '높음 ★★★ (은유 복원·최대 보너스 구간)', estimated };
  if (P >= 55) return { P, tier: '보통 ★★ (뜻 전달 양호)', estimated };
  return { P, tier: '낮음 ★ (원뜻과 거리가 있음)', estimated };
}

export function resolveCargoVariants(rawCargo) {
  const cargo = JSON.parse(JSON.stringify(rawCargo));
  if (Array.isArray(cargo.visitorVariants)) {
    for (const vv of cargo.visitorVariants) {
      if (evalWhen(vv.when)) {
        if (vv.visitor) cargo.visitor = vv.visitor;
        if (vv.charId) cargo.charId = vv.charId;
        if (vv.greeting) cargo.greeting = vv.greeting;
        break;
      }
    }
  }
  if (Array.isArray(cargo.greetingVariants)) {
    for (const gv of cargo.greetingVariants) {
      if (evalWhen(gv.when)) { cargo.greeting = gv.t; break; }
    }
  }
  if (Array.isArray(cargo.bodyVariants)) {
    for (const bv of cargo.bodyVariants) {
      if (evalWhen(bv.when)) { cargo.body = bv.body; break; }
    }
  }
  cargo.greeting = renderTemplate(cargo.greeting);
  cargo.body = renderTemplate(cargo.body);
  // Enrich repetitive generic citizen greetings deterministically while keeping story/tutorial greetings untouched
  if (!cargo.memory && !cargo.tutorialTip && !cargo.dilemma && GENERIC_GREETING_ALTS[cargo.greeting]) {
    cargo.greeting = deterministicPick(cargo.id + '|greet_alt', GENERIC_GREETING_ALTS[cargo.greeting]);
  }
  return cargo;
}

export function resolveEndingDecision(choice) {
  const s = runtime.state;
  const avgQ = s.editPs.length >= 5
    ? Math.round(s.editPs.reduce((a, b) => a + b, 0) / s.editPs.length)
    : 0;
  const ans = s.flags['최종답'] || '대답하지 않았다';

  if (choice === 'A') {
    if (s.M <= 5 && s.rating >= 80) {
      let desc = '12월 첫날 표창식. 문태오 국장이 두꺼운 공로장과 새 붉은 도장을 건넨다. 박수 소리 속에서 당신은 어느새 금지된 단어들을 떠올리지 못하게 되었다는 사실을 깨닫는다.';
      if (s.familyGone) {
        desc += ' 표창장을 안고 돌아온 집은 텅 비어 있다. 윤희와 하람에게 보여 줄 수 없는 상장이 식탁 위에 놓인다.';
      } else if (s.seoyeonHealth === '사망') {
        desc += ' 표창장을 안고 돌아온 부엌엔 서연의 빈자리만 남아 있다. 누구에게도 자랑하지 못한 상장이 식탁 위에 놓인다.';
      }
      return {
        id: 'A1',
        title: '모범 심사관',
        desc
      };
    }
    if (s.M <= 5) {
      return {
        id: 'A2',
        title: '이름 없는 도장',
        desc: '당신이 봉인한 사전은 소각로로 내려갔다. 다음 달 1호 공문에는 새로운 통제 어휘 120개가 추가되었고, 제7창구 유리에 비친 얼굴은 어제와 똑같이 무표정하다.'
      };
    }
    if (s.M <= 15) {
      return {
        id: 'A3',
        title: '0과 1 사이',
        desc: '마지막 사전은 끝내 봉인했지만, 지난 한 달간 당신의 손끝을 빠져나간 말들은 사라지지 않았다. 퇴근길 제3구역 어두운 골목 담벼락마다 당신이 살려 둔 낱말들이 분필로 적혀 있다.'
      };
    }
    return {
      id: 'A4',
      title: '두 개의 장부',
      desc: '창구에서는 봉인 도장을 찍었으나, 당신의 서랍 깊숙한 곳에는 서른 날 동안 베껴 적은 단어들이 남아 있다. 부엌 불빛 아래 서연이 나직이 말한다. "가족이 먼저였지. 그래도 네가 지킨 말들은 다 기억하고 있단다."'
    };
  }
  if (choice === 'B') {
    if (s.S >= 70) {
      return {
        id: 'B5',
        title: '마지막 도장',
        desc: '통과 도장이 종이에 닿는 순간, 감찰관 고윤의 손이 당신의 손목을 붙잡는다. 창구 조명이 꺼지고 셔터가 내려오지만, 이미 원장에 찍힌 녹색 잉크 자국과 바깥으로 건네진 사전은 회수되지 않는다.'
      };
    }
    if (s.T >= 70 && s.M >= 20) {
      return {
        id: 'B1',
        title: '새벽의 사전',
        desc: '겨울 새벽, 도시 전역의 단말기와 골목 벽보에 당신이 복원해 낸 낱말들이 일제히 쏟아져 오른다. 검열망이 마비되기 직전, NULL의 최종 로그에 단 한 줄이 남는다. "' + ans + '"'
      };
    }
    if (s.T >= 70) {
      return {
        id: 'B2',
        title: '절반의 봄',
        desc: '지하 서고에 무사히 닿은 사전은 등사기를 거쳐 시민들의 품으로 퍼져 나갔다. 아직 채우지 못한 빈 쪽들이 군데군데 남아 있지만, 사람들은 그 여백에 각자의 잃어버린 기억을 적어 넣기 시작한다.'
      };
    }
    if (s.T >= 40) {
      return {
        id: 'B3',
        title: '조용한 저항',
        desc: '검문선을 넘던 밤, 사전은 급히 두 권으로 나뉘었고 그중 한 권만이 제3구역에 닿았다. 온전한 혁명은 아니었으나, 도시 한쪽에서는 다시 오래된 이름으로 서로를 부르는 목소리가 자라난다.'
      };
    }
    return {
      id: 'B4',
      title: '미끼였던 사전',
      desc: '통과 도장을 찍고 나서야 표지 오른쪽 위가 미세하게 접혀 있다는 것을 알아차렸다. 감시망이 놓은 마지막 덫이었지만, 창구를 떠나며 당신은 끝내 고개를 숙이지 않았다.'
    };
  }
  if (choice === 'C') {
    if (s.S >= 70) {
      return {
        id: 'C3',
        title: '반대편 창구',
        desc: '추적을 피해 가까스로 국경 역에 닿았으나, 다른 도시의 세관 심사관이 당신의 탈출증을 오래 들여다본다. 유리창 너머로 번쩍이는 측정기 불빛이 낯설지 않다.'
      };
    }
    if (!s.familyGone && s.seoyeonHealth !== '사망') {
      return {
        id: 'C1',
        title: '국경 너머의 편지',
        desc: '안개 낀 새벽 기차에 가족 모두가 올라탔다. 몇 달 뒤 제7창구 책상 위로 낯익은 손글씨의 편지 한 통이 도착한다—그 안에는 검열선이 지울 수 없는 안부가 가득 적혀 있다.'
      };
    }
    return {
      id: 'C2',
      title: '둘이서 떠나다',
      desc: '국경 밖 바닷바람은 차갑지만, 이곳에서는 어떤 말을 꺼내도 측정기가 울리지 않는다. 다만 식탁의 빈자리를 세는 정확한 낱말을, 당신은 아직 입 밖에 내지 못한다.'
    };
  }
  if (s.S < 70 && avgQ >= 85 && (s.M + s.E) >= 30) {
    return {
      id: 'D1',
      title: 'NULL의 질문',
      desc: '당신이 고쳐 쓴 모든 은유는 규정의 그물을 빠져나가면서도 원래의 온도를 잃지 않았다. 연산 한계에 다다른 NULL이 처음으로 멈춰 서서 답한다. "모르겠습니다." — ' + ans
    };
  }
  if (s.S < 70 && avgQ >= 85) {
    return {
      id: 'D2',
      title: '번역된 사랑',
      desc: '금지된 원문 대신 당신이 골라 넣은 대체어들이 도시의 새 유행어가 되었다. 어느 날 하람이 저녁 식탁에서 웃으며 그 말을 꺼냈을 때, 당신은 언어가 언제나 길을 찾는다는 것을 안다.'
    };
  }
  return {
    id: 'D3',
    title: '들킨 은유',
    desc: '사전의 대체어들이 화면에 떠오르자마자 NULL이 붉은 밑줄을 그으며 하나씩 색출해 낸다. 어설픈 우회는 막혔지만, 그 짧은 틈새로 스며든 뜻만큼은 끝내 완전히 지워지지 않았다.'
  };
}

export function buildEndingCallbacks() {
  const s = runtime.state;
  const f = s.flags || {};
  const lines = [];

  if (f['D3.하준'] === 'EDIT') {
    lines.push('하준의 편지: 당신이 고쳐 써 준 말 덕분에 요양소의 어머니는 아들의 마음을 끝까지 읽을 수 있었다.');
  } else if (['PASS', 'SLIPPED'].includes(f['D3.하준'])) {
    lines.push('하준의 편지: 검열을 비켜 간 "사랑" 한 마디가 요양소 창가에 오래도록 남아 있었다.');
  } else if (f['D3.하준'] === 'DENY') {
    lines.push('하준의 편지: 압수된 서신은 창고에 쌓였지만, 하준은 다음 주에도 다시 편지를 써 내려갔다.');
  }

  if (['PASS', 'SLIPPED', 'EDIT'].includes(f['D5-3'])) {
    lines.push('노을의 노래: 빗속 골목 공연에서 울려 퍼진 가사는 그 겨울 제3구역 사람들의 자장가가 되었다.');
  }
  if (f['#3'] === '신고') {
    lines.push('암시장 두더지: 당신의 신고로 제3구역 암시장의 비밀 통로 하나가 영구 폐쇄되었다.');
  } else if (f['#3'] === '수락') {
    lines.push('암시장 두더지: 어두운 거래는 끝났지만, 두더지는 마지막 날까지 당신의 창구를 기억했다.');
  }

  if (['PASS', 'SLIPPED', 'EDIT'].includes(f['D19.국장'])) {
    lines.push('문태오 국장: 서랍 속에 숨겨 둔 가족 편지를 전해 준 뒤, 국장은 한 번도 당신의 눈을 똑바로 보지 못했다.');
  } else if (f['D19.국장'] === 'DENY' || f['D19.국장'] === 'CAUGHT') {
    lines.push('문태오 국장: 규정대로 처리된 자신의 편지 앞에서, 국장은 더 차갑고 완벽한 기계가 되어 갔다.');
  }

  if (f['D21.박주임'] === '증언') {
    lines.push('박 주임: 제6창구 동료는 법정에 섰고, 그의 빈자리는 일주일 만에 새 심사관으로 채워졌다.');
  } else if (f['D21.박주임'] === '침묵' || f['D21.박주임'] === '침묵+송금') {
    lines.push('박 주임: 당신의 침묵 덕분에 박 주임의 가족은 끝내 겨울을 버텨 냈다.');
  }

  if (f['#10'] === '수락') {
    lines.push('NULL의 거래: 지하 연락책 모리가 체포된 대가로 서연의 약값은 면제되었으나, 창구의 공기는 얼어붙었다.');
  } else if (f['#10'] === '거절') {
    lines.push('NULL의 거래: 당신이 거래를 거절한 밤, NULL의 경고등은 아침까지 꺼지지 않았다.');
  }

  if (s.totalMercyPassed > 0) {
    lines.push('이름 없는 시민들: 당신이 눈감아 통과시킨 일반 화물 ' + s.totalMercyPassed + '건이 도시 곳곳의 식탁과 병실에 닿았다.');
  }

  const driftSorted = Object.entries(s.driftWords || {}).sort((a, b) => (b[1].count || 0) - (a[1].count || 0));
  if (driftSorted.length > 0) {
    lines.push('거리의 새 말: 당신이 가장 자주 건넨 대체어 「' + driftSorted[0][0] + '」(' + driftSorted[0][1].count + '회)가 이제는 도시 사람들의 일상어가 되었다.');
  }

  if (s.familyGone) {
    lines.push('가족의 자리: 굶주림을 견디지 못한 윤희와 하람은 친정으로 떠난 뒤 아직 돌아오지 않았다.');
  } else if (s.seoyeonHealth === '사망') {
    lines.push('서연의 공책: 식탁 위에는 서연이 평생 모아 둔 옛말 공책만이 조용히 펼쳐져 있다.');
  } else {
    lines.push('집의 불빛: 윤희와 하람, 그리고 서연은 오늘도 현관 앞에서 당신의 퇴근 발소리를 기다린다.');
  }

  return lines.slice(0, 6);
}

export function calculateDayMeasureQuota(dayNum, meterLv, dayObj) {
  const baseQuota = getMeterSpec(meterLv).quota;
  if (dayNum < 28) return baseQuota;
  const r15Need = ((dayObj && dayObj.cargos) || []).filter(c => c.format !== 'printed' || c.origin === '제3구역').length;
  return Math.max(baseQuota, r15Need + 2);
}

export function calculateDailyCosts(dayNum, seoyeonHealth, medExempt, coldMedDue) {
  return {
    rentCost: dayNum >= GAME_CONFIG.RENT_LATE_DAY ? GAME_CONFIG.RENT_LATE : GAME_CONFIG.RENT_EARLY,
    foodCost: GAME_CONFIG.FOOD_COST,
    heatCost: dayNum >= GAME_CONFIG.HEAT_START_DAY ? GAME_CONFIG.HEAT_COST : 0,
    medCost: (dayNum >= GAME_CONFIG.MED_START_DAY && seoyeonHealth !== '사망' && !medExempt)
      ? (dayNum >= GAME_CONFIG.MED_LATE_DAY ? GAME_CONFIG.MED_LATE : GAME_CONFIG.MED_EARLY)
      : 0,
    coldCost: coldMedDue ? GAME_CONFIG.COLD_MED_COST : 0
  };
}

// 야간 감사 적발 1건당 의심(S) 상승폭 — 9차 P1-1: 3막만 +8~12 범위로 완화한다.
// 1·2막은 기존 등급별 12/8/5를 유지한다. 3막은 등급 1 → 10, 등급 2 → 9, 등급 3 → 8로 압축한다.
// (기존 12/8/5는 막과 무관한 등급별 값이라, 9차에서 관측된 3막 +12~18은 하루 다건 적발 + 타 가산이 겹친 값이다.
//  3막 상한을 12→10으로 내리는 것이 엄격 루트의 하루 다건 적발 부담을 직접 낮춘다. 등급 순서는 유지한다.)
export function auditHitSIncrease(grade, dayNum) {
  const d = dayNum || runtime.state.day || 1;
  if (d >= 21) return grade === 1 ? 10 : (grade === 2 ? 9 : 8);
  return grade === 1 ? 12 : (grade === 2 ? 8 : 5);
}

// 13차 P1-1: 하루 의심(S) 상승폭 상한.
// 양의 증가분은 하루 누적 DAILY_S_INCREASE_CAP(+15) 안에서만 적용하고, 초과분은 버린다.
// 음의 변화(구제·선처 등 감소)는 전액 적용하고 상한 소진량에 반영하지 않는다.
// 근무 중 즉시 적발·NULL 지체 관찰·야간 감사 적발 같은 비자발적 상승에만 쓰고,
// 저녁·화물 선택지의 S 효과(플레이어의 의도적 선택)는 이 함수를 거치지 않는다.
// 반환값은 실제로 적용된 S 변화량(토스트·요약 문구의 숫자를 거짓 없이 쓰기 위해).
export function applySuspicion(s, delta) {
  if (delta > 0) {
    const used = s.daySIncrease || 0;
    const allowed = Math.max(0, GAME_CONFIG.DAILY_S_INCREASE_CAP - used);
    const applied = Math.min(delta, allowed);
    s.daySIncrease = used + applied;
    s.S = Math.max(0, Math.min(100, s.S + applied));
    return applied;
  }
  s.S = Math.max(0, Math.min(100, s.S + delta));
  return delta;
}

// 13차 P1-4: 정산 복기에서 틀린 화물에 다는 한 줄 힌트 — "틀렸다"만 보여주던 복기가
// "어떻게 맞출 수 있는지"를 알려주도록 한다. expected 문자열에서 첫 규칙 코드를 뽑아 매핑한다.
export const REVIEW_HINTS = Object.freeze({
  R01: '힌트: 통제 어휘는 표기 그대로·활용형·합성어도 위반입니다. 의심 낱말은 측정기로 확인하세요.',
  R02: '힌트: 경계선 근처 낱말은 정밀 측정으로 재보세요. 구간이 경계선에 걸리면 정밀 측정이 필요합니다.',
  R04: '힌트: 대조 도구로 신고서와 원본을 겹쳐보세요. (D4부터 사용 가능)',
  R05: '힌트: 감정어는 허가증이 필요합니다. 허가증 일련번호를 확인하세요.',
  R08: '힌트: 허가증 일련번호·유효기간·관인을 확인하세요. 위조는 압수 전용입니다.',
  R11: '힌트: 초성 표기·행 첫 글자 세로 읽기도 위반입니다.',
  R13: '힌트: 경계선 아래 회색 구간 낱말이 3개 모이면 위반입니다.'
});

export function reviewHintFor(expected) {
  const m = String(expected || '').match(/R\d+/);
  return m ? (REVIEW_HINTS[m[0]] || '') : '';
}

// 13차 P1-4: 평정 70 미만 연속 일수 추적 — 3일 연속이면 저녁에 서연 조언 쪽지를 준다.
// 반환: { lowDays: 갱신된 연속 일수, shouldAdvise: 조언을 줄 차례인지 }.
export function trackLowRatingDays(lowDays, rating) {
  const next = rating < 70 ? (lowDays || 0) + 1 : 0;
  return { lowDays: next, shouldAdvise: next >= 3 };
}

// 13차 P1-5: 이정표(마일스톤) — 평정 90 이상 구간에 "다음 목표"를 둔다.
// 평정 자체를 직급 게이지로 바꾸는 큰 개편은 하지 않고, 이미 있는 수치(평정·복원·선처·무결점 연속일)를
// 재활용해 달성 시 저녁 축하 한 줄 + 축하금(MILESTONE_BONUS)을 준다.
// checkMilestones(s)는 아직 달성하지 않은 이정표 중 지금 조건을 만족하는 것만 반환한다(순수 함수 — 청구 여부는 호출자가 표시한다).
export const MILESTONES = Object.freeze([
  { id: 'rating70', label: '평정 70', text: '평정 70 달성! 정식 심사관의 길에 들어섰다. (축하금 ₵5가 정산에 더해졌다)' },
  { id: 'rating85', label: '평정 85', text: '평정 85 달성! 수석 심사관의 문턱이다. (축하금 ₵5가 정산에 더해졌다)' },
  { id: 'rating95', label: '평정 95', text: '평정 95 달성! 모범 심사관의 품격이다. (축하금 ₵5가 정산에 더해졌다)' },
  { id: 'restore10', label: '복원 10건', text: '기억 복원 10건 달성! 복원 사전이 두꺼워진다. (축하금 ₵5가 정산에 더해졌다)' },
  { id: 'restore20', label: '복원 20건', text: '기억 복원 20건 달성! 지워진 말들이 하나둘 돌아오고 있다. (축하금 ₵5가 정산에 더해졌다)' },
  { id: 'restore30', label: '복원 30건', text: '기억 복원 30건 달성! 사전이 거의 완성되어 간다. (축하금 ₵5가 정산에 더해졌다)' },
  { id: 'mercy10', label: '선처 10건', text: '선처 통과 10건 달성! 창구 너머의 사람들이 당신의 손길을 기억한다. (축하금 ₵5가 정산에 더해졌다)' },
  { id: 'perfect5', label: '무결점 5일 연속', text: '연속 무결점 5일 달성! 흔들림 없는 도장이다. (축하금 ₵5가 정산에 더해졌다)' }
]);

export function checkMilestones(s) {
  const claimed = s.milestonesClaimed || {};
  const rating = s.rating || 0;
  const restored = (s.M || 0) + (s.E || 0);
  const mercy = s.totalMercyPassed || 0;
  const perfect = s.consecutivePerfectDays || 0;
  return MILESTONES.filter(m => {
    if (claimed[m.id]) return false;
    if (m.id === 'rating70') return rating >= 70;
    if (m.id === 'rating85') return rating >= 85;
    if (m.id === 'rating95') return rating >= 95;
    if (m.id === 'restore10') return restored >= 10;
    if (m.id === 'restore20') return restored >= 20;
    if (m.id === 'restore30') return restored >= 30;
    if (m.id === 'mercy10') return mercy >= 10;
    if (m.id === 'perfect5') return perfect >= 5;
    return false;
  });
}

// 14차 P2-9: 직급/칭호 — 평정 수치를 재활용한다. 특전은 작게 잡는다(밸런스 유지).
// 정식(70): 측정 시간 2분 단축. 수석(85): + 하루 첫 측정 무료. 특급(95): + 하루 측정 2회 무료.
// checkRanks(s)는 아직 청구하지 않은 직급 중 지금 조건을 만족하는 것만 반환한다(순수 함수 — 이정표와 같은 패턴).
export const RANKS = Object.freeze([
  { id: 'trainee', min: 0, name: '수습 심사관', discountMins: 0, freeMeasures: 0 },
  { id: 'regular', min: 70, name: '정식 심사관', discountMins: 2, freeMeasures: 0 },
  { id: 'senior', min: 85, name: '수석 심사관', discountMins: 2, freeMeasures: 1 },
  { id: 'special', min: 95, name: '특급 심사관', discountMins: 2, freeMeasures: 2 }
]);

export function rankOf(rating) {
  let cur = RANKS[0];
  for (const r of RANKS) if ((rating || 0) >= r.min) cur = r;
  return cur;
}

export function checkRanks(s) {
  const claimed = s.ranksClaimed || {};
  const rating = s.rating || 0;
  return RANKS.filter(r => r.min > 0 && !claimed[r.id] && rating >= r.min);
}

export function rankPerkText(rank) {
  if (!rank) return '';
  if (rank.id === 'regular') return '측정 시간 2분 단축';
  if (rank.id === 'senior') return '측정 시간 2분 단축 · 하루 첫 측정 무료';
  if (rank.id === 'special') return '측정 시간 2분 단축 · 하루 측정 2회 무료';
  return '';
}

// 14차 P2-10: 선처 쪽지 다양화 — 기존 템플릿 1개에서 12개로 늘린다.
// deterministicPick으로 화물 id 기준 고정 선택(같은 화물은 항상 같은 쪽지).
export const MERCY_LETTER_TEMPLATES = Object.freeze([
  '{v}의 쪽지: "제7창구 심사관님, 오늘 눈감아 보내 주신 {k} 덕분에 무사히 안부를 전했습니다. 잊지 않겠습니다."',
  '{v}의 쪽지: "심사관님 덕분에 {k}가 무사히 도착했습니다. 창구 너머에서도 당신의 손길을 기억하겠습니다."',
  '{v}의 쪽지: "오늘 {k}를 보내 주셔서 고맙습니다. 검열관의 눈을 피해 전해진 말은, 받는 사람에겐 봄날 같았습니다."',
  '{v}의 쪽지: "그 {k}, 잘 받았습니다. 당신이 도장을 찍던 순간의 망설임을 잊지 않겠습니다."',
  '{v}의 쪽지: "제7창구 심사관님, {k} 한 통이 오늘 우리 집 식탁에 올랐습니다. 고맙습니다."',
  '{v}의 쪽지: "심사관님, {k}를 그냥 보내 주신 걸 압니다. 그 용기, 언젠가 갚겠습니다."',
  '{v}의 쪽지: "오늘 {k} 덕분에 오랫동안 못 전한 말을 전했습니다. 당신의 자리에 복이 있기를."',
  '{v}의 쪽지: "그 {k}는 무사히 도착했습니다. 창구 유리 너머로 본 당신의 뒷모습이 아직도 눈에 선합니다."',
  '{v}의 쪽지: "심사관님, {k}를 살려 주셔서 고맙습니다. 지워진 말은 사라지지 않더군요. 당신 덕분입니다."',
  '{v}의 쪽지: "오늘 {k}를 받고 울었습니다. 말 한 줄이 사람 하나를 살릴 수 있다는 걸, 당신이 보여 주셨습니다."',
  '{v}의 쪽지: "제7창구 심사관님, {k}가 도착했습니다. 다음에도 같은 창구에서 뵐 수 있기를 바랍니다."',
  '{v}의 쪽지: "심사관님 덕분에 {k}가 검열을 피했습니다. 이 은혜는, 말로 다 못 갚습니다."'
]);

export function mercyLetterText(visitor, kind, seedKey) {
  const tpl = deterministicPick(seedKey || visitor || 'mercy', MERCY_LETTER_TEMPLATES);
  return tpl.replaceAll('{v}', visitor || '익명의 방문객').replaceAll('{k}', kind || '편지');
}

// 14차 P2-3: 이야기 화물 표시 — storyNote 원문은 설계 메모(회수일·스포일러 포함)라 그대로 보여주지 않는다.
// 필드 존재 자체를 신호로 삼아 세계관 문장 한 줄을 띄운다.
// 25차 P3-A4: 구 문구 '어딘가 기록해 둔다'는 다시 볼 수 있는 기록이 있는 것처럼 들리지만,
// 이야기 쪽지는 메모 탭에 저장되지 않는다. 기록 약속을 빼고 '마음에 새겨 둔다'로 바꾼다.
export const STORY_NOTE_LINE = '📝 이 화물은 심상치 않다 — 마음에 새겨 둔다.';

// 18차 §3-1 #1: D1-4 전용 이야기 쪽지 — 일반 문구 대신 보고서 초안 그대로 한 줄을 띄운다.
// D1-4는 storyNote를 가진 이야기 화물이므로, 이 분기가 없으면 일반 문구가 뜬다.
export const D14_STORY_NOTE_LINE = '이 시집의 필체가 어딘가 익숙하다. 서연의 옛 공책과 같은 필체다.';

export function storyNoteLine(cargo) {
  if (!cargo || !cargo.storyNote) return null;
  if (cargo.id === 'D1-4') return D14_STORY_NOTE_LINE;
  return STORY_NOTE_LINE;
}

// 18차 §3-1 #1: D12-3 한결 회수 — "D1에 본 그 시집"을 언급하는 한 줄.
// D1-4를 통과한 경우 인사말 변형(D1-4.결과=PASS)이 이미 『자유의 끝』을 언급하므로
// 중복 표시하지 않는다. 수정·먹칠은 결과 플래그가 남지 않으므로 도장 코드로 판단한다.
// (D1-4.결과: onStamp setFlags PASS/DENY만 남는다. 도장 코드: PASS/DENY/EDIT_*/REDACT,
//  통과 후 야간 감사 결과로 바뀔 수 있는 SLIPPED/CAUGHT.)
export const D12_RECALL_LINE = 'D1에 본 그 시집 『자유의 끝』 — 그 시인이 직접 찾아왔다.';

export function d12RecallLine(d14Result, d14Stamp) {
  if (d14Result === 'PASS') return null;
  if (d14Result === 'DENY' || d14Result === 'EDIT') return D12_RECALL_LINE;
  if (!d14Result && d14Stamp && (d14Stamp === 'REDACT' || d14Stamp.startsWith('EDIT') || d14Stamp === 'SLIPPED' || d14Stamp === 'CAUGHT')) return D12_RECALL_LINE;
  return null;
}

// 18차 §3-1 #2: D2 아침 서연 쪽지 + D3 하준 편지 처리 후 답장. 문구는 보고서 초안 그대로.
// D4 아침 헤드라인(D3 하준 선택 반영)과는 다른 층이다 — 헤드라인은 신문(세상 반응),
// 답장은 서연의 개인 쪽지(엄마가 읽을 수 있게 됐는지)라 내용이 겹치지 않는다.
export const SEOYEON_D2_NOTE = "오늘 오는 편지 중에 '사랑'이라는 말이 들어간 게 있으면, 꼭 나한테 말해줘. 이유가 있어.";
export const SEOYEON_D3_REPLY_EDIT = '그 편지, 고마워. 엄마가 읽을 수 있게 됐어.';
export const SEOYEON_D3_REPLY_DENY = '그 편지가 압수됐어… 엄마는 못 읽어.';

export function seoyeonD3ReplyText(stampCode) {
  if (stampCode === 'EDIT') return SEOYEON_D3_REPLY_EDIT;
  if (stampCode === 'DENY') return SEOYEON_D3_REPLY_DENY;
  return null;
}

// 18차 §3-1 #3: D3-5 하준 편지 도장 전 확인 모달. 문구는 보고서 초안 그대로.
export const HAJUN_DILEMMA_BODY = '이 편지를 고쳐 쓰면 어머니는 아들의 마음을 끝까지 읽을 수 있지만, 당신은 규정을 어긴다';

export function isHajunDilemmaCargo(cargo) {
  return !!(cargo && cargo.id === 'D3-5');
}

// 17차 P1-4(2) A안: 새 규칙 첫 등장 화물 7건 중 D1-1은 D1 튜토리얼 피드백이 이미 있어 제외하고,
// 나머지 6건에만 도장 직후 피드백 한 줄을 띄운다. 화물 수는 그대로 둔다(데이터 변경 0건).
// 문구는 prep-p14-2-option-a.md 초안 그대로. D11-4는 R05 이중 위반이지만 문구는 R08에만 초점을 맞춘다.
export const FIRST_RULE_FEEDBACK = Object.freeze({
  'D2-1': '「해방이다」는 「자유」와 너무 가까워서 근접 금지(R02) 위반이야. 의심 낱말은 재보고, 경계선을 넘으면 압수해 봐.',
  'D4-2': '신고서와 원본이 다르면 서류 대조(R04) 위반이야. 대조 도구로 신고서와 원본을 겹쳐 봐.',
  'D5-3': '「눈물이」는 감정어라 R05 위반이야. 노래 가사라도 감정어는 그냥 통과시킬 수 없어.',
  'D11-4': '허가증 일련번호를 봐. 「감-2O87-0733」은 숫자 0이 아니라 문자 O야. 위조된 허가증(R08)은 압수야.',
  'D16-2': '초성만 쓴 낱말도 읽어 봐. 「ㅈㅇ」는 「자유」, 「ㅅㄹ」은 「사랑」이야. 숨긴 말도 R11 위반이야.',
  'D20-3': '회색 낱말 하나는 괜찮아도, 세 개가 모이면 R13 위반이야. 누적 개수를 세어 봐.'
});

export function firstRuleFeedbackLine(cargo) {
  if (!cargo || !cargo.id) return null;
  return FIRST_RULE_FEEDBACK[cargo.id] || null;
}

// 27차 P1-2 A안: D4–D5에 R04 위반을 놓치고 통과시킨 경우 D4-2 문구를 다시 띄운다.
// 첫 R04 정답 압수(r04Learned) 이후에는 중단한다. D4-2 자체는 첫 규칙 피드백이
// 이미 뜨므로 같은 줄이 두 번 뜨지 않게 firstRuleShown이면 반복하지 않는다.
export function shouldRepeatR04Feedback({ day, r04Learned, violations, firstRuleShown }) {
  if (day < 4 || day > 5) return false;
  if (r04Learned) return false;
  if (firstRuleShown) return false;
  return (violations || []).some(v => v.rule === 'R04');
}

// 17차 §3-4 #4 / §4-3 #3: 엔딩 화면 "아직 보지 못한 엔딩 N개" (순수 함수).
export function unseenEndingsCount(catalog, unlocked) {
  if (!Array.isArray(catalog)) return 0;
  const seen = catalog.filter(([id]) => unlocked && unlocked[id]).length;
  return catalog.length - seen;
}

// 17차 §4-4 #3 / §4-7 #2: 경계선을 1~2 차이로 틀린 "아슬아슬한 실패" 찾기 (순수 함수).
// ev는 ENGINE.evaluate() 결과(sims: 실제 유사도, violations: 최종 위반 목록), getL(target)은 그 표제어의
// 실효 경계선(등급·날짜·구역 반영). action 'pass'면 위반을 놓친 경우(경계선 위 0~2)만,
// 'deny'면 적법 화물을 압수한 경우(경계선 아래 1~2)만 본다. 값은 참값 그대로 보여준다(측정은 거짓말을 안 한다).
// R04/R08/R11/R13 위반은 유사도가 없어 대상이 아니고, 압수 사유 오기입(위반은 있는데 사유만 틀림)도 대상이 아니다.
export function findNearMiss(ev, getL, action) {
  if (!ev || !Array.isArray(ev.sims) || typeof getL !== 'function') return null;
  if (action !== 'pass' && action !== 'deny') return null;
  // 압수는 위반이 없는 적법 화물일 때만 "틀린 판정"이다. 위반이 있는데 사유만 틀린 압수는 유사도 근접 실패가 아니다.
  if (action === 'deny' && (ev.violations || []).length > 0) return null;
  const violKeys = new Set((ev.violations || []).map(v => v.lemma + '|' + v.target));
  let best = null;
  for (const s of ev.sims) {
    const L = getL(s.target);
    if (L === undefined || L === null) continue;
    const diff = s.value - L;
    if (action === 'pass') {
      if (diff < 0 || diff > 2) continue;
      if (!violKeys.has(s.lemma + '|' + s.target)) continue;
    } else {
      if (diff >= 0 || diff < -2) continue;
      if (violKeys.has(s.lemma + '|' + s.target)) continue;
    }
    if (!best || Math.abs(diff) < Math.abs(best.sim - best.boundary)) {
      best = { word: cleanNearMissToken(s.token), sim: s.value, boundary: L, side: action === 'pass' ? 'over' : 'under' };
    }
  }
  return best;
}

// 엔진의 위반 단어 표기와 같은 정리(끝 구두점·앞 인용부호 제거).
function cleanNearMissToken(tok) {
  return String(tok || '').replace(/[.,!?…"'」』]+$/, '').replace(/^["'「『]+/, '');
}

// 14차 P2-6: 타이틀 "이어하기" 진행 상황 한 줄 — 저장 스냅샷 값만 사용한다(순수 함수).
export function titleProgressText(saved) {
  if (!saved || !saved.day) return '';
  const act = saved.day <= 10 ? '1막' : (saved.day <= 20 ? '2막' : '3막');
  const warn = (saved.S || 0) >= 70 ? ', 감사가 다가옵니다' : '';
  return 'D' + saved.day + ' · 평정 ' + (saved.rating || 0) + ' · 잔고 ₵' + (saved.credits || 0)
    + ' · 의심 ' + (saved.S || 0) + ' — ' + act + warn;
}

// 14차 P2-7: 엔딩 카드 공유 문구 (순수 함수 — 클립보드 복사는 호출자가 한다).
export function buildEndingCardText(s, badge, title) {
  const restored = (s.M || 0) + (s.E || 0);
  return '나는 단어 세관에서 「' + title + '」 엔딩에 도달했다. (' + badge + ') 평정 ' + (s.rating || 0) + ', 복원 ' + restored + '/40, ' + (s.day || 0) + '일';
}

// 전원 정답 판정 — 9차 먹칠 결정: 먹칠(삭제) 건은 전원 보너스 대상에서 제외한다.
// 먹칠이 아닌 화물의 복기가 전건 ok이고, 먹칠이 아닌 건이 1건 이상일 때만 true.
// (먹칠만 한 날은 비먹칠 건이 0건이라 false — 보너스 없음.)
// 먹칠 안전 통과 커밋 요약 — P2-8 (안 B): 저항 화물 먹칠 시 지하 신뢰 −2를 명시한다.
// 일반 먹칠 화물에는 신뢰 문구가 붙지 않는다.
export function redactSafeSummary(isResistance) {
  return '먹칠 검열 완료 (+₵2 · 안전 통과, 보너스·기억 복원 없음' + (isResistance ? ' · 지하 신뢰 −2' : '') + ')';
}

export function isNonRedactAllCorrect(dayReviewLog) {
  const entries = (dayReviewLog || []).filter(r => !String(r.action || '').startsWith('먹칠'));
  return entries.length > 0 && entries.every(r => r.ok);
}

// 무경고 스트릭 회복 판정 — 9차 P1-2: 사유 코드만 틀린 경고는 회복을 막지 않는다(경고·감봉은 유지).
export function isPerfectDayForRecovery({ detectedCount, dayWarnings, reasonErrorCount, hasProcessed }) {
  return detectedCount === 0 && (dayWarnings - (reasonErrorCount || 0)) <= 0 && !!hasProcessed;
}

// D30 최종 정산 라인 계산 (순수 함수 — 상태 변경 없음, 호출자가 credits에 net을 반영한다).
// 최종 화물 「사전」은 도장이 아니라 A/B/C/D 결정으로 처리되므로, 처리율 분모는 최종 화물을 제외한 대기열 기준이다.
// 전원 보너스·성실 수당은 사용자의 비례 규칙과 같은 임계값을 쓴다(전원 90%·성실 50%).
export function computeD30Settlement(s, dayData) {
  const cargos = (dayData && dayData.cargos) || [];
  const total = cargos.length;
  const processable = Math.max(1, total - 1);
  const processedRate = (s.dayProcessed || 0) / processable;
  const allCorrect = isNonRedactAllCorrect(s.dayReviewLog);
  const allCorrectBonus = (allCorrect && (s.dayProcessed || 0) > 0 && processedRate >= GAME_CONFIG.ALL_CORRECT_MIN_RATIO) ? GAME_CONFIG.ALL_CORRECT_BONUS : 0;
  const diligence = (s.rating >= GAME_CONFIG.DILIGENCE_RATING_MIN && processedRate >= GAME_CONFIG.DILIGENCE_MIN_RATIO) ? GAME_CONFIG.DILIGENCE_BONUS : 0;
  const resBonus = (s.T >= GAME_CONFIG.RESISTANCE_TRUST_MIN && (s.prevResPassed || 0) > 0)
    ? (s.prevResPassed * GAME_CONFIG.RESISTANCE_BONUS_PER_CARGO) : 0;
  const redactProcessed = s.dayRedactedCount || 0;
  const normalProcessed = Math.max(0, (s.dayProcessed || 0) - redactProcessed);
  const procPay = normalProcessed * GAME_CONFIG.PROC_PAY_NORMAL + redactProcessed * GAME_CONFIG.PROC_PAY_REDACT;
  const dayFines = s.dayFines || 0;
  // 13차 P1-5: D30 최종 화물 결정 경로는 정산을 거치지 않으므로, 여기서도 이정표 축하금을 계산한다.
  // checkMilestones는 순수 함수라 청구 표시는 하지 않는다(D30 뒤에는 다음 날이 없어 중복 지급 우려가 없다).
  const newMilestones = checkMilestones(s);
  const milestoneBonus = newMilestones.length * GAME_CONFIG.MILESTONE_BONUS;
  const income = Math.max(0, GAME_CONFIG.BASE_PAY + procPay + (s.dayBonus || 0) + allCorrectBonus + diligence + resBonus + milestoneBonus - dayFines);
  const costs = calculateDailyCosts(30, s.seoyeonHealth, s.medExempt, s.coldMedDue);
  let rem = (s.credits || 0) + income;
  const paid = {};
  let paidTotal = 0;
  for (const [key, costKey] of [['rent', 'rentCost'], ['food', 'foodCost'], ['heat', 'heatCost'], ['med', 'medCost'], ['cold', 'coldCost']]) {
    const c = costs[costKey] || 0;
    if (c > 0 && rem >= c) { rem -= c; paid[key] = true; paidTotal += c; }
    else paid[key] = false;
  }
  return {
    basePay: GAME_CONFIG.BASE_PAY,
    procPay, normalProcessed, redactProcessed,
    dayBonus: s.dayBonus || 0,
    allCorrectBonus, diligence, resBonus, milestoneBonus,
    milestoneNames: newMilestones.map(m => m.label),
    dayFines,
    income, costs, paid, paidTotal,
    net: income - paidTotal
  };
}

// --- GDD v5 Stage 3: Difficulty, Winter Goal, Extra Endings (X1/X2) & D30 Tracking ---

export function getDifficulty(st) {
  const s = st || runtime.state;
  const id = (s && s.difficulty) || 'normal';
  return DIFFICULTY_SPECS[id] ? id : 'normal';
}

export function canChangeDifficultyInCampaign(cur, next) {
  const cs = DIFFICULTY_SPECS[cur] || DIFFICULTY_SPECS.normal;
  const ns = DIFFICULTY_SPECS[next];
  if (!ns) return false;
  return ns.rank <= cs.rank;
}

export function getUvDailyUses(st) {
  const spec = DIFFICULTY_SPECS[getDifficulty(st)];
  return spec ? spec.uvDailyUses : 3;
}

export function isEmergencyVoucherAllowed(st) {
  const spec = DIFFICULTY_SPECS[getDifficulty(st)];
  return spec ? !!spec.allowEmergencyVoucher : true;
}

export function didPayAllRequiredToday(costs, draft) {
  if (!costs || !draft) return false;
  const c = costs;
  const needRent = (c.rentCost || 0) > 0;
  const needFood = (c.foodCost || 0) > 0;
  const needHeat = (c.heatCost || 0) > 0;
  const needMed = (c.medCost || 0) > 0;
  return (!needRent || !!draft.payRent)
    && (!needFood || !!draft.payFood)
    && (!needHeat || !!draft.payHeat)
    && (!needMed || !!draft.payMed);
}

export function getWinterGoalProgress(st) {
  const s = st || runtime.state;
  const days = Math.max(0, Math.min(30, Number((s && s.winterGoalDays) || 0)));
  const curDay = Math.max(1, Math.min(30, Number((s && s.day) || 1)));
  return {
    days,
    total: 30,
    remaining: Math.max(0, 30 - curDay),
    pct: Math.round((days / 30) * 100)
  };
}

export function getWinterMilestoneLine(day, daysPaid) {
  if (day === 10) return '겨울나기 중간 점검(D10): ' + daysPaid + '/30일 달성. 남은 20일도 집의 불빛을 지키세요.';
  if (day === 20) return '겨울나기 중간 점검(D20): ' + daysPaid + '/30일 달성. 마지막 열흘이 가장 춥습니다.';
  if (day >= 30 && daysPaid >= 30) return '우리 집 겨울나기 완수! (30/30일 모든 생계비 납부)';
  return '';
}

export function evaluateExtraEndings(st, finalChoice) {
  const s = st || runtime.state;
  const f = (s && s.flags) || {};
  const isFinal = ['A', 'B', 'C', 'D'].includes(finalChoice);
  if (!isFinal) {
    return { x1: false, x2: false, unlocked: [], meta: EXTRA_ENDINGS_META };
  }
  const arsonCount = Number(f['방화.적발수'] || 0);
  const x1 = !!f['가족진실']
    && !!f['조사.D18-N1.ir']
    && arsonCount >= 2
    && !f['사전연락망.신고']
    && (finalChoice === 'B' || finalChoice === 'D')
    && Number(s.S || 0) < 70;

  const ghostIds = ['D8-N1', 'D9-N1', 'D13-N1', 'D20-N1', 'D26-N1'];
  const ghostDelivered = ghostIds.filter(id => !!f['등불.' + id + '.전달']).length;
  const x2 = ghostDelivered >= 2
    && !!f['조사.D20-N1.handwriting']
    && !!f['등불.D26-N1.전달']
    && !f['등불.체포'];

  const unlocked = [];
  if (x1) unlocked.push('X1');
  if (x2) unlocked.push('X2');
  return { x1, x2, unlocked, arsonCount, ghostDelivered, meta: EXTRA_ENDINGS_META };
}

export function buildThreadSummarySlide(st) {
  const s = st || runtime.state;
  const f = (s && s.flags) || {};
  const ghostIds = ['D8-N1', 'D9-N1', 'D13-N1', 'D20-N1', 'D26-N1'];
  const ghostDelivered = ghostIds.filter(id => !!f['등불.' + id + '.전달']).length;
  const arsonCount = Number(f['방화.적발수'] || 0);
  return [
    '방화범 차무경 추적: 방화 예고 적발 ' + arsonCount + '/5건' + (f['방화.D28-N1.적발'] ? ' (체포)' : ''),
    '대필가 「등불」: 유족 전달 ' + ghostDelivered + '/5건' + (f['등불.체포'] ? ' (체포)' : ''),
    '「사전」 연락망: 보호 ' + Number(f['사전연락망.보호수'] || 0) + '건' + (f['사전연락망.신고'] ? ' · 신고 이력 있음' : ''),
    '전임자 윤해원 기록: ' + (f['조사.D18-N1.ir'] ? '일지 사본 확인 완료' : '미확인'),
    '서연의 마지막 편지 뒷면: ' + (f['가족진실'] ? '진실 확인 완료' : '봉인된 채 남음')
  ];
}

export function buildD30TrackingSummary(flags) {
  const f = flags || {};
  const fires = ['D4', 'D11', 'D18', 'D25'].filter(d => f['방화.' + d] === '발생').length;
  const thwarted = Number(f['방화.적발수'] || 0);
  const parts = ['방화 적발 ' + thwarted + '건'];
  if (fires > 0) parts.push('화재 발생 ' + fires + '건');
  if (f['방화.D28-N1.적발']) parts.push('차무경 체포');
  if (f['등불.체포']) parts.push('대필가 등불 체포');
  if (f['사전연락망.신고']) parts.push('지하 연락망 일부 적발');
  // GDD §5.5: 미발견 D29-3 뒷면 진실은 D30 아침 신문에서 절대 공개하지 않는다.
  return '30일 추적 결산: ' + parts.join(' · ');
}
