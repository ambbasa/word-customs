import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = process.cwd();

// Load CJS stage modules into runtime
const B = require(path.join(root, 'stages/tools/build-data.js'));
const LEX = require(path.join(root, 'stages/tools/lexicon.js'));
const ENGINE = require(path.join(root, 'stages/tools/engine.js'));
const LOCALE_API = require(path.join(root, 'stages/locales/adapter.js'));
require(path.join(root, 'stages/locales/ko-KR.js')).createKoAdapter(LEX, ENGINE, LOCALE_API);
require(path.join(root, 'stages/locales/en-US.js')).createEnAdapter(LOCALE_API);

// Round 13: Node에는 localStorage가 없어 saveProgress를 검증할 수 없으므로,
// state.js를 불러오기 전에 최소 인메모리 shim을 둔다(브라우저와 같은 get/set 의미).
if (typeof localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
    clear: () => store.clear()
  };
}

// Import refactored ES modules
const config = await import('../js/config.js');
const { SFX } = await import('../js/sfx.js');
const stateMod = await import('../js/state.js');
const logic = await import('../js/logic.js');

const { runtime, createFreshState, applyJumpPreset, resetDayState, resetInteractionModes } = stateMod;
runtime.LEX = LEX;
runtime.ENGINE = ENGINE;
runtime.LOCALE_API = LOCALE_API;
runtime.LOCALE = LOCALE_API.getLocale('ko-KR');
for (let d = 1; d <= 30; d++) {
  runtime.DAYS_DATA[d] = JSON.parse(fs.readFileSync(path.join(root, 'stages/days', `D${String(d).padStart(2, '0')}.json`), 'utf8'));
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('=== Word Customs Refactoring Verification Suite ===');

test('All ES modules load with valid syntax and zero circular dependencies', () => {
  const jsFiles = ['config.js', 'sfx.js', 'state.js', 'logic.js', 'ui-hud.js', 'cutscene.js', 'day-cycle.js', 'work.js', 'main.js'];
  const graph = {};
  for (const f of jsFiles) {
    const src = fs.readFileSync(path.join(root, 'js', f), 'utf8');
    const deps = [...src.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(m => m[1]);
    graph[f] = deps;
  }
  const visiting = new Set();
  const visited = new Set();
  function dfs(node) {
    if (visiting.has(node)) throw new Error(`Circular dependency detected at ${node}`);
    if (visited.has(node)) return;
    visiting.add(node);
    for (const dep of (graph[node] || [])) dfs(dep);
    visiting.delete(node);
    visited.add(node);
  }
  jsFiles.forEach(dfs);
});

test('index.html & css/styles.css are properly separated and asset paths valid', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert(html.includes('<link rel="stylesheet" href="css/styles.css">'));
  assert(html.includes('<script type="module" src="js/main.js"></script>'));
  assert(!html.includes('<style>'));
  assert(html.split('\n').length < 500, 'index.html should be concise');
  // Every file url(...) in css/styles.css must point to an existing file relative to css/
  for (const m of css.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)) {
    const target = m[1];
    if (target.startsWith('#') || target.startsWith('data:') || target.startsWith('http')) continue;
    const resolved = path.resolve(root, 'css', target);
    assert(fs.existsSync(resolved), `Missing CSS asset: ${target} -> ${resolved}`);
  }
});

test('Every DOM element ID queried via $(...) in main/ui/day-cycle/work exists in index.html or dynamic templates', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const allJs = ['ui-hud.js', 'day-cycle.js', 'work.js', 'main.js']
    .map(f => fs.readFileSync(path.join(root, 'js', f), 'utf8')).join('\n');
  const combinedMarkup = html + '\n' + allJs;
  const ids = new Set([...allJs.matchAll(/\$\(\s*'([^']+)'\s*\)/g)].map(m => m[1]));
  const missing = [];
  for (const id of ids) {
    if (!combinedMarkup.includes(`id="${id}"`) && !combinedMarkup.includes(`id=\\"${id}\\"`)) {
      missing.push(id);
    }
  }
  assert.deepEqual(missing, [], `Missing DOM IDs: ${missing.join(', ')}`);
});

test('All 30 days JSON (335 cargos) match ENGINE.evaluate with 0 mismatches', () => {
  let total = 0;
  for (let d = 1; d <= 30; d++) {
    runtime.state = createFreshState(d);
    for (const c of runtime.DAYS_DATA[d].cargos) {
      total++;
      const ph = c.revisionPhase === 'after' ? 'after' : 'before';
      const ev = logic.evaluateCargoDisplay(c, ph);
      const jsonViols = (ph === 'after' && c.violationsAfter) ? c.violationsAfter : (c.violations || []);
      assert.equal(ev.violations.length, jsonViols.length, `Mismatch on ${c.id}`);
    }
  }
  assert.equal(total, 344); // D1 튜토리얼(335) + Stage 2(6건) + Stage 3(D23/D26/D28-N1, 3건)
});

test('evalWhen handles composite OR expressions and story flags accurately', () => {
  runtime.state = createFreshState(28);
  runtime.state.flags['D19.국장'] = 'EDIT';
  runtime.state.flags['#13'] = '적발';
  runtime.state.flags['D5-3'] = 'SLIPPED';
  runtime.state.flags['탈출증'] = '있음';
  runtime.state.flags['rel.윤희'] = 1;
  assert.equal(logic.evalWhen('D19=통과·미적발 또는 수정'), true);
  assert.equal(logic.evalWhen('#13=압수 또는 적발'), true);
  assert.equal(logic.evalWhen('D5-3∈{SLIPPED,EDIT}'), true);
  assert.equal(logic.evalWhen('탈출증=있음 & rel.윤희≥1'), true);
});

test('renderTemplate resolves D28 conditional {수정:...} and {D19.v}', () => {
  runtime.state = createFreshState(28);
  const dirLine = runtime.DAYS_DATA[28].evening.director.find(x => x.when === 'D19=통과·미적발 또는 수정').t;
  runtime.state.flags['D19.국장'] = 'EDIT';
  runtime.state.flags['D19.v'] = '송구';
  const edited = logic.renderTemplate(dirLine);
  assert(edited.includes("'송구'라고 고쳐 왔다고"));
  assert(!edited.includes('{'));
  runtime.state.flags['D19.국장'] = 'PASS';
  const passedLine = logic.renderTemplate(dirLine);
  assert(!passedLine.includes('고쳐 왔다고') && !passedLine.includes('{'));
});

test('buildTransformedBody accurately transforms edited & redacted text for R11 & R13', () => {
  const d16_3 = runtime.DAYS_DATA[16].cargos.find(c => c.id === 'D16-3');
  runtime.state = createFreshState(16);
  const red16 = logic.buildTransformedBody(d16_3.body, { 2: { redacted: true, surface: '███' } }, 'redact');
  assert.equal(logic.evaluateCargoDisplay({ ...d16_3, body: red16 }, 'before').violations.length, 0);

  const d22_4 = runtime.DAYS_DATA[22].cargos.find(c => c.id === 'D22-4');
  runtime.state = createFreshState(22);
  const red22 = logic.buildTransformedBody(d22_4.body, { 0: { redacted: true, surface: '███' } }, 'redact');
  assert.equal(logic.evaluateCargoDisplay({ ...d22_4, body: red22 }, 'after').violations.length, 0);

  const d20_3 = runtime.DAYS_DATA[20].cargos.find(c => c.id === 'D20-3');
  runtime.state = createFreshState(20);
  const idx = d20_3.body.split(/\s+/).findIndex(t => t === '정겹고');
  const red20 = logic.buildTransformedBody(d20_3.body, { [idx]: { redacted: true, surface: '███' } }, 'redact');
  assert.equal(logic.evaluateCargoDisplay({ ...d20_3, body: red20 }, 'before').violations.length, 0);
});

test('getMeasuredValue syncs Language Drift (+8) penalty with submitInlineEdit', () => {
  runtime.state = createFreshState(10);
  runtime.state.meterLv = 3;
  const base = logic.getMeasuredValue('여유', '자유', 'fine');
  runtime.state.driftWords['여유'] = { count: 3, firstDay: 3 };
  const drifted = logic.getMeasuredValue('여유', '자유', 'fine');
  assert.equal(drifted.trueVal, base.trueVal + config.GAME_CONFIG.DRIFT_PENALTY);
  assert(drifted.senseNote.includes('[NULL 감시 +8]'));
});

test('Linguist mode quota covers all R15 mandatory cargos on D28~D30', () => {
  for (const d of [28, 29, 30]) {
    const dayObj = runtime.DAYS_DATA[d];
    const r15Count = dayObj.cargos.filter(c => c.format !== 'printed' || c.origin === '제3구역').length;
    const quota = logic.calculateDayMeasureQuota(d, 1, dayObj);
    assert(quota >= r15Count + 2, `D${d} quota (${quota}) must cover R15 count (${r15Count})`);
  }
});

test('All 20 endings & E-05 reachability + resolveEndingDecision', () => {
  assert.equal(config.ENDINGS_CATALOG.length, 22);
  assert.equal(runtime.DAYS_DATA[20].evening.event.when, 'T≥45');
  runtime.state = applyJumpPreset(createFreshState(30), 30);
  runtime.state.S = 10;
  assert.equal(logic.resolveEndingDecision('B').id, 'B1');
  assert.equal(logic.resolveEndingDecision('D').id, 'D1');
  runtime.state.S = 80;
  assert.equal(logic.resolveEndingDecision('B').id, 'B5');
});

test('Economy simulation with GAME_CONFIG stays solvent across D1~D30', () => {
  let bal = config.GAME_CONFIG.STARTING_CREDITS;
  let minBal = bal;
  for (let d = 1; d <= 30; d++) {
    const income = config.GAME_CONFIG.BASE_PAY + runtime.DAYS_DATA[d].cargos.length * config.GAME_CONFIG.PROC_PAY_NORMAL
      + (d === 1 ? config.GAME_CONFIG.TUTORIAL_STIPEND : 0); // D1 튜토리얼 수당으로 4건→3건 수입 감소 보정
    const c = logic.calculateDailyCosts(d, '보통', false, false);
    bal += income - (c.rentCost + c.foodCost + c.heatCost + c.medCost + c.coldCost);
    minBal = Math.min(minBal, bal);
  }
  assert(minBal >= 20, `Min balance too low: ${minBal}`);
  assert.equal(bal, 125); // Stage 2(+30) + Stage 3 신규 화물 3건 × ₵5(+15) = 80 → 125
});

test('SFX & state helpers run safely without browser globals', () => {
  assert.equal(SFX.ensure(), null);
  resetDayState(5);
  resetInteractionModes();
  assert.equal(runtime.state.day, 5);
  assert.equal(runtime.state.editMode, false);
});

test('Smart auto-target, 2-word open Korean phrases, preservation preview & greeting variety', () => {
  runtime.state = createFreshState(28);
  const best1 = logic.findBestTargetForWord('다정하게', runtime.DAYS_DATA[3].cargos[0]);
  assert.equal(best1.target, '사랑');
  const best2 = logic.findBestTargetForWord('모친', runtime.DAYS_DATA[26].cargos[1]);
  assert.equal(best2.target, '엄마');

  assert.equal(logic.isValidOpenKoreanWord('따뜻한 마음'), true);
  assert.equal(logic.isValidOpenKoreanWord('편안함'), true);
  assert.equal(logic.isValidOpenKoreanWord('홀가분함'), true);
  const prev = logic.getPreservationPreview('사랑', '따뜻한 마음', '사랑', 68, 3, 'before');
  assert(prev.P >= 80 && prev.tier.includes('높음'), 'Expected high preservation for 따뜻한 마음: ' + JSON.stringify(prev));

  assert(config.getMeterSpec(3).delayMs < config.getMeterSpec(2).delayMs);
  assert(config.getMeterSpec(2).delayMs < config.getMeterSpec(1).delayMs);
});

test('Playtest 7-item package: hints, rich endings, callbacks, JSON notices & clock/meter balance', () => {
  // 1. All 7 violation rules have 1-line deny hints
  for (const rId of config.VIOLATION_RULE_IDS) {
    assert(config.DENY_REASON_HINTS[rId] && config.DENY_REASON_HINTS[rId].length >= 10, `Missing DENY_REASON_HINTS for ${rId}`);
  }

  // 2. D06 express notice matches GAME_CONFIG (35분 / ₵5) and zero phantom rulebook tab names in D01~D30 JSON
  const d06Text = JSON.stringify(runtime.DAYS_DATA[6]);
  assert(d06Text.includes('35게임분') && d06Text.includes('₵5'), 'D06 express notice must match 35게임분 / ₵5');
  const phantomTabs = ['[허가]', '[문맥]', '[초성]', '[애칭]', '원장 조회(10게임분)'];
  for (let d = 1; d <= 30; d++) {
    const raw = JSON.stringify(runtime.DAYS_DATA[d]);
    for (const pt of phantomTabs) {
      assert(!raw.includes(pt), `Phantom rulebook label "${pt}" found in D${String(d).padStart(2, '0')}.json`);
    }
  }

  // 3. Rich multi-sentence endings & personalized buildEndingCallbacks()
  runtime.state = applyJumpPreset(createFreshState(30), 30);
  runtime.state.flags['D3.하준'] = 'EDIT';
  runtime.state.flags['D5-3'] = 'SLIPPED';
  runtime.state.flags['D19.국장'] = 'EDIT';
  runtime.state.totalMercyPassed = 3;
  runtime.state.driftWords = { '온기': { count: 4, firstDay: 5 } };
  for (const ch of ['A', 'B', 'C', 'D']) {
    const res = logic.resolveEndingDecision(ch);
    assert(res.desc.length >= 45, `Ending ${res.id} desc too short: ${res.desc}`);
  }
  const cbs = logic.buildEndingCallbacks();
  assert(cbs.length >= 4, `Expected >=4 personalized callbacks, got ${cbs.length}`);
  assert(cbs.some(line => line.includes('하준')), 'Expected Hajun callback');
  assert(cbs.some(line => line.includes('온기')), 'Expected top drifted word callback');

  // 4. Rebalanced clock pace & meter measurement time costs
  assert(config.GAME_CONFIG.MS_PER_MIN_NORMAL >= 400);
  assert(config.GAME_CONFIG.MS_PER_MIN_RELAXED >= 750);
  assert.equal(config.getMeterSpec(1).fastCost, 10);
  assert.equal(config.getMeterSpec(1).fineCost, 20);
  assert.equal(config.getMeterSpec(3).fastCost, 6);
  assert.equal(config.getMeterSpec(3).fineCost, 12);
});

test('Night exploit rules use proportional thresholds (90% all-correct, 50% diligence)', () => {
  assert.equal(config.GAME_CONFIG.ALL_CORRECT_MIN_RATIO, 0.9, 'All-correct bonus needs 90% processed');
  assert.equal(config.GAME_CONFIG.DILIGENCE_MIN_RATIO, 0.5, 'Diligence needs 50% processed');
  assert.equal(config.GAME_CONFIG.SURGE_MAX_UNPROCESSED, 4);
});

test('A1 (모범 심사관) branches its description on family state', () => {
  runtime.state = applyJumpPreset(createFreshState(30), 30);
  runtime.state.M = 3;
  runtime.state.rating = 90;
  runtime.state.familyGone = false;
  runtime.state.seoyeonHealth = '보통';
  const intact = logic.resolveEndingDecision('A');
  assert.equal(intact.id, 'A1');
  assert(!intact.desc.includes('텅 비어'), 'Intact family should not mention the empty house');

  runtime.state.familyGone = true;
  const gone = logic.resolveEndingDecision('A');
  assert.equal(gone.id, 'A1', 'Family gone still earns A1, with a different description');
  assert(gone.desc.includes('텅 비어'), 'Family-gone A1 should mention the empty house');
  runtime.state.familyGone = false;
  runtime.state.seoyeonHealth = '사망';
  const dead = logic.resolveEndingDecision('A');
  assert.equal(dead.id, 'A1');
  assert(dead.desc.includes('빈자리'), 'Seoyeon-dead A1 should mention her empty seat');
});

test('D30 settlement lines reuse the settlement income formula', () => {
  const day30 = runtime.DAYS_DATA[30];
  assert.equal(day30.cargos.length, 9);
  const okLog = Array.from({ length: 8 }, (_, i) => ({ visitor: 'v' + i, action: '통과', expected: '적법', ok: true }));
  const full = {
    dayProcessed: 8, dayRedactedCount: 0, dayReviewLog: okLog, queueIndex: 8,
    rating: 85, T: 20, prevResPassed: 0, dayBonus: 5, dayFines: 0,
    credits: 100, seoyeonHealth: '보통', medExempt: false, coldMedDue: false
  };
  const res = logic.computeD30Settlement(full, day30);
  assert.equal(res.allCorrectBonus, 5, 'Full non-final queue processed should pay the bonus');
  assert.equal(res.diligence, 10, 'Rating 85 with 8/9 processed should pay diligence');
  // 13차 P1-5: 평정 85는 이정표 rating70 + rating85를 달성한다 (2개 × ₵5).
  assert.equal(res.milestoneBonus, 10, 'Rating 85 reaches rating70 + rating85 milestones');
  assert.deepEqual(res.milestoneNames, ['평정 70', '평정 85']);
  assert.equal(res.income, 80, '10 base + 40 proc + 5 bonus + 5 all-correct + 10 diligence + 10 milestone');
  assert.equal(res.costs.rentCost, 30);
  assert.equal(res.paidTotal, 75, '30 rent + 15 food + 10 heat + 20 med');
  assert.equal(res.net, 5);

  const partial = {
    ...full, dayProcessed: 5, dayReviewLog: okLog.slice(0, 5), queueIndex: 5, dayBonus: 0
  };
  const res2 = logic.computeD30Settlement(partial, day30);
  assert.equal(res2.allCorrectBonus, 0, '5/8 processable is under the 90% all-correct quota');
  assert.equal(res2.diligence, 10, '5/8 processable clears the 50% diligence gate');
  assert.equal(res2.milestoneBonus, 10, 'Milestones are checked on the D30 final-cargo path too');
  assert.equal(res2.income, 55, '10 base + 25 proc + 10 diligence + 10 milestone');
});

test('Mercy headline rotates across 3 variants by day', async () => {
  const dayCycle = await import('../js/day-cycle.js');
  const seen = new Set();
  for (const dayNum of [2, 3, 4]) {
    runtime.state = createFreshState(dayNum);
    runtime.state.prevDayStats = { day: dayNum - 1, mercyPassed: 2, detected: 0, processed: 8, denied: 0, passed: 8, edited: 0, warnings: 0, allCorrect: true };
    runtime.state.consecutivePerfectDays = 0;
    runtime.state.S = 0;
    runtime.state.driftWords = {};
    seen.add(dayCycle.getMorningHeadline(dayNum));
  }
  assert.equal(seen.size, 3, 'Mercy headline should rotate through 3 variants, got: ' + [...seen].join(' | '));
});

test('Cutscene beats: evening cutscene specs are data-driven and flag-aware', async () => {
  const cutscene = await import('../js/cutscene.js');

  // 화자 → 초상화 매핑
  assert.equal(cutscene.speakerPortraitKey('국장 문태오'), 'director');
  assert.equal(cutscene.speakerPortraitKey('서연'), 'seoyeon');
  assert.equal(cutscene.speakerPortraitKey('모리 (택배 기사)'), 'mori');
  assert.equal(cutscene.speakerPortraitKey('독백'), null);
  assert.equal(cutscene.speakerPortraitKey('연출'), null);

  // D10 국장 인터뷰 — 평정에 따라 다른 첫 대사
  runtime.state = applyJumpPreset(createFreshState(10), 10);
  runtime.state.rating = 80;
  const d10hi = cutscene.getEveningCutscene(10, runtime.DAYS_DATA[10]);
  assert(d10hi && d10hi.title.includes('국장의 방문'), 'D10 should stage the director interview');
  assert.equal(d10hi.lines.length, 2, 'High-rating interview should pick 2 lines');
  assert(d10hi.lines[0].t.includes('깔끔하더군'), 'High-rating line should be picked');
  runtime.state.rating = 50;
  const d10lo = cutscene.getEveningCutscene(10, runtime.DAYS_DATA[10]);
  assert(d10lo.lines[0].t.includes('실수가 잦아'), 'Low-rating line should be picked');

  // D28 국장 고백 — #10 수락 분기
  runtime.state = applyJumpPreset(createFreshState(28), 28);
  runtime.state.flags['#10'] = '수락';
  const d28 = cutscene.getEveningCutscene(28, runtime.DAYS_DATA[28]);
  assert(d28 && d28.title.includes('국장의 고백'), 'D28 should stage the director confession');
  assert(d28.lines[0].t.includes('문서준'), 'Confession line should name 문서준');

  // D25 NULL 거래 — 이벤트 텍스트가 컷씬 대사가 된다
  runtime.state = applyJumpPreset(createFreshState(25), 25);
  const d25 = cutscene.getEveningCutscene(25, runtime.DAYS_DATA[25]);
  assert(d25 && d25.title.includes('NULL의 거래'), 'D25 should stage the NULL trade');
  assert.equal(d25.lines[0].s, 'NULL');
  assert(d25.lines[0].t.includes('NULL입니다'), 'NULL trade text should be staged');

  // D1 첫 저녁·D16 초성·D17 그리움 — 인트로 비트
  runtime.state = applyJumpPreset(createFreshState(1), 1);
  const d1 = cutscene.getEveningCutscene(1, runtime.DAYS_DATA[1]);
  assert(d1 && d1.lines.length === 3 && d1.lines[0].s === '윤희', 'D1 first evening should stage 3 family lines');
  const d16 = cutscene.getEveningCutscene(16, runtime.DAYS_DATA[16]);
  assert(d16 && d16.title.includes('초성'), 'D16 should stage the initial-consonant beat');
  const d17 = cutscene.getEveningCutscene(17, runtime.DAYS_DATA[17]);
  assert(d17 && d17.title.includes('그리움'), 'D17 should stage the longing beat');

  // 평범한 날은 컷씬 없음
  runtime.state = applyJumpPreset(createFreshState(5), 5);
  assert.equal(cutscene.getEveningCutscene(5, runtime.DAYS_DATA[5]), null, 'Ordinary days should not stage a cutscene');

  // D30 최종 화물 — 화물 데이터 원문 그대로
  const finalCargo = runtime.DAYS_DATA[30].cargos[runtime.DAYS_DATA[30].cargos.length - 1];
  const d30 = cutscene.getD30Cutscene(finalCargo);
  assert(d30 && d30.title.includes('마지막 화물'), 'D30 should stage the final cargo');
  assert(d30.lines[0].t.includes('마지막 배달'), 'Final cargo greeting should be staged');
  assert(d30.lines[1].t.includes('있었던 말'), 'Final cargo body should be staged');
  assert.equal(cutscene.getD30Cutscene(null), null);
});

test('Clock display is unambiguous: 12-hour labels (오전/오후)', () => {
  assert.equal(logic.formatClock12(0), '오전 8:00');
  assert.equal(logic.formatClock12(30), '오전 8:30');
  assert.equal(logic.formatClock12(60), '오전 9:00');
  assert.equal(logic.formatClock12(240), '오후 12:00');
  assert.equal(logic.formatClock12(420), '오후 3:00');
  assert.equal(logic.formatClock12(600), '오후 6:00');
  // 24시간 표기와 구분된다 — "08:00"이 남은 시간(분)으로 읽히지 않게 한다.
  assert.notEqual(logic.formatClock12(0), '08:00');
  assert.notEqual(logic.formatClock12(420), '15:00');
});

test('D1 tutorial day structure: 3 cargos, one lesson each, chip + edit unlocks', () => {
  const d1 = runtime.DAYS_DATA[1];
  assert.equal(d1.cargos.length, 3);
  assert.equal(d1.queueCount, 3);
  // D1 국장 첫마디에 시계 읽는 법이 있다 — 시계는 현재 시각이지 남은 시간이 아니다.
  assert(d1.tutorialNote.includes('현재 시각'), 'D1 tutorial note should explain the clock shows current time');
  assert(d1.tutorialNote.includes('오전 8시') && d1.tutorialNote.includes('오후 3시'), 'D1 tutorial note should name start/end in 12-hour form');
  const [c1, c2, c3] = d1.cargos;
  assert.equal(c1.tutorialStep, 1);
  assert.equal(c2.tutorialStep, 2);
  assert.equal(c3.tutorialStep, 3);
  // 1번 화물: 칩 수업 — 「사랑」 연습 칩, 의심 단어 1개(자유롭다 R01)
  assert.deepEqual(c1.tutorialChips, ['사랑']);
  assert.equal(c1.tutorialMeter, true);
  assert.equal(c1.violations.length, 1);
  assert.equal(c1.violations[0].rule, 'R01');
  // 2번 화물: 경계선 수업 — 위반 0건, 「비상」은 경계선 아래
  assert.equal(c2.violations.length, 0);
  const sim2 = LEX.trueSim('비상', '자유');
  assert(sim2.v < 70, '비상 should be below the L70 boundary: ' + JSON.stringify(sim2));
  // 3번 화물: 도장 선택 수업 — 수정 가능, 압수/수정 모두 허용 (D12 『자유의 끝』 이야기 고리 유지)
  assert.equal(c3.id, 'D1-4');
  assert.equal(c3.tutorialEdit, true);
  assert.deepEqual(c3.verdict.accept, ['DENY', 'EDIT']);
  assert.equal(c3.violations.length, 1);
  assert.equal(c3.violations[0].lemma, '자유');
  assert.equal(c3.violations[0].uneditable, undefined);
});

test('D1 tutorial unlock gating: linguist mode and meter', () => {
  runtime.state = createFreshState(1);
  runtime.state.settings.linguist = true;
  assert.equal(logic.isLinguistActive(), false, 'Linguist mode must stay off on D1 even when enabled in settings');
  assert.equal(logic.isMeterUnlocked(), false, 'Training meter is locked before the first cargo arrives');
  runtime.state.currentCargo = runtime.DAYS_DATA[1].cargos[0];
  assert.equal(logic.isMeterUnlocked(), true, 'Training meter unlocks once the first cargo is on the desk');
  runtime.state = createFreshState(2);
  runtime.state.settings.linguist = true;
  assert.equal(logic.isLinguistActive(), false, 'Linguist mode must stay off on D2');
  assert.equal(logic.isMeterUnlocked(), true, 'Meter is formally issued on D2');
  runtime.state = createFreshState(3);
  runtime.state.settings.linguist = true;
  assert.equal(logic.isLinguistActive(), true, 'Linguist mode activates from D3');
  runtime.state.settings.linguist = false;
  assert.equal(logic.isLinguistActive(), false, 'Linguist mode off when the setting is off');
});

test('Meter chips include tutorial practice chips on D1 lesson 1', () => {
  runtime.state = createFreshState(1);
  const terms1 = logic.getMeterChipTerms(runtime.DAYS_DATA[1].cargos[0]);
  assert(terms1.includes('자유'), '자유 chip should be present on D1');
  assert(terms1.includes('사랑'), '사랑 practice chip should be present on D1 lesson 1');
  const terms2 = logic.getMeterChipTerms(runtime.DAYS_DATA[1].cargos[1]);
  assert(!terms2.includes('사랑'), '사랑 chip should not leak into lesson 2');
  runtime.state = createFreshState(3);
  const terms3 = logic.getMeterChipTerms(runtime.DAYS_DATA[3].cargos[0]);
  assert(terms3.includes('사랑'), '사랑 activates from D3 in normal play');
});

test('Two-layer measurement metadata: controlled / registry / estimated', () => {
  runtime.state = createFreshState(1);
  runtime.state.currentCargo = runtime.DAYS_DATA[1].cargos[0];
  const ctrl = logic.getMeasuredValue('자유롭다', '자유', 'fast');
  assert.equal(ctrl.isControlled, true, '자유롭다 is a controlled term itself');
  assert.equal(ctrl.estimated, false, 'Controlled term measurement is real, not estimated');
  const unknown = logic.getMeasuredValue('뭉게구름', '자유', 'fast');
  assert.equal(unknown.inRegistry, false, '뭉게구름 is not in the standard lexicon');
  assert.equal(unknown.estimated, true, 'Unregistered word measurement is an estimate');
  assert.equal(unknown.isControlled, false);
  const known = logic.getMeasuredValue('바람', '자유', 'fast');
  assert.equal(known.inRegistry, true, '바람 is in the standard lexicon');
  assert.equal(known.estimated, false, 'Registered word measurement is real');
  // computeODetail estimated flag
  const detReal = logic.computeODetail('자유', '해방', '자유', 1, 'before');
  assert.equal(detReal.O, 78);
  assert.equal(detReal.estimated, false);
  const detEst = logic.computeODetail('자유', '뭉게구름', '자유', 1, 'before');
  assert.equal(detEst.estimated, true, 'Fallback preservation rate is an estimate');
  const prev = logic.getPreservationPreview('자유', '뭉게구름', '자유', 70, 1, 'before');
  assert.equal(prev.estimated, true);
  // 열린 어휘 설계: 대장에 없는 잘 만든 낱말도 수정어로 받아들인다 — 거절이 아니라 추정치로 표시된다.
  assert.equal(logic.isValidOpenKoreanWord('뭉게구름'), true, 'Unregistered but well-formed words are accepted as edit replacements');
});

test('Round 9 P1-1: audit S weight softened in act 3 only (10/9/8), acts 1-2 unchanged (12/8/5)', () => {
  assert.equal(logic.auditHitSIncrease(1, 5), 12);
  assert.equal(logic.auditHitSIncrease(2, 10), 8);
  assert.equal(logic.auditHitSIncrease(3, 15), 5);
  assert.equal(logic.auditHitSIncrease(1, 20), 12, 'D20 is still act 2');
  assert.equal(logic.auditHitSIncrease(2, 20), 8);
  assert.equal(logic.auditHitSIncrease(3, 20), 5);
  assert.equal(logic.auditHitSIncrease(1, 21), 10, 'Act-3 grade 1 drops 12 -> 10 (the worst case comes down)');
  assert.equal(logic.auditHitSIncrease(2, 21), 9);
  assert.equal(logic.auditHitSIncrease(3, 25), 8);
  // 3막 1건당 상승폭은 8~12 범위 안에 든다 (9차 관측 +12~18에서 완화).
  for (const d of [21, 25, 30]) for (const g of [1, 2, 3]) {
    const v = logic.auditHitSIncrease(g, d);
    assert(v >= 8 && v <= 12, `Act-3 hit must be 8..12, got ${v} (grade ${g}, D${d})`);
  }
});

test('Round 9 redact decision: all-correct bonus excludes redact entries', () => {
  const ok = (a) => ({ visitor: 'v', action: a, expected: 'x', ok: true });
  const bad = (a) => ({ visitor: 'v', action: a, expected: 'x', ok: false });
  assert.equal(logic.isNonRedactAllCorrect([ok('통과'), ok('압수(R01)')]), true);
  assert.equal(logic.isNonRedactAllCorrect([ok('먹칠(삭제)'), ok('먹칠(삭제)')]), false, 'Redact-only day earns no bonus');
  assert.equal(logic.isNonRedactAllCorrect([ok('통과'), ok('먹칠(삭제)')]), true, 'Mixed day with all non-redact ok still earns it');
  assert.equal(logic.isNonRedactAllCorrect([ok('통과'), bad('압수(R02)')]), false);
  assert.equal(logic.isNonRedactAllCorrect([ok('통과'), bad('먹칠(누락)')]), true, 'A failed redact does not block the non-redact verdict');
  assert.equal(logic.isNonRedactAllCorrect([]), false);
  assert.equal(logic.isNonRedactAllCorrect(null), false);
});

test('Option B / P2-8: redact safe-pass summary names the trust cost only for resistance cargo', () => {
  const res = logic.redactSafeSummary(true);
  assert(res.includes('지하 신뢰 −2'), 'Resistance redact summary must name the trust -2 cost');
  assert(res.includes('안전 통과') && res.includes('보너스·기억 복원 없음'), 'Base summary text is kept');
  const normal = logic.redactSafeSummary(false);
  assert(!normal.includes('지하 신뢰'), 'Non-resistance redact must not mention trust');
  assert.equal(normal, '먹칠 검열 완료 (+₵2 · 안전 통과, 보너스·기억 복원 없음)', 'Non-resistance summary is unchanged');
});

test('Round 9 P1-2: reason-code-only warnings do not block streak recovery', () => {
  const base = { detectedCount: 0, dayWarnings: 0, reasonErrorCount: 0, hasProcessed: true };
  assert.equal(logic.isPerfectDayForRecovery(base), true);
  assert.equal(logic.isPerfectDayForRecovery({ ...base, dayWarnings: 1, reasonErrorCount: 1 }), true, 'Reason-error-only day still recovers');
  assert.equal(logic.isPerfectDayForRecovery({ ...base, dayWarnings: 2, reasonErrorCount: 1 }), false, 'A second real warning still blocks');
  assert.equal(logic.isPerfectDayForRecovery({ ...base, dayWarnings: 1, reasonErrorCount: 0 }), false);
  assert.equal(logic.isPerfectDayForRecovery({ ...base, detectedCount: 1 }), false);
  assert.equal(logic.isPerfectDayForRecovery({ ...base, hasProcessed: false }), false);
});

test('Round 9 D30 settlement: redact-only day pays no all-correct bonus, mixed day does', () => {
  const day30 = runtime.DAYS_DATA[30];
  const mk = (action, ok) => ({ visitor: 'v', action, expected: 'x', ok });
  const redactOnly = {
    dayProcessed: 8, dayRedactedCount: 8,
    dayReviewLog: Array.from({ length: 8 }, () => mk('먹칠(삭제)', true)),
    rating: 85, T: 20, prevResPassed: 0, dayBonus: 5, dayFines: 0,
    credits: 100, seoyeonHealth: '보통', medExempt: false, coldMedDue: false
  };
  const r1 = logic.computeD30Settlement(redactOnly, day30);
  assert.equal(r1.allCorrectBonus, 0, 'Redact-only D30 earns no all-correct bonus');
  assert.equal(r1.income, 51, '10 base + 16 redact proc + 5 bonus + 10 diligence + 10 milestone (rating 85)');
  const mixed = {
    ...redactOnly, dayRedactedCount: 1,
    dayReviewLog: [...Array.from({ length: 7 }, () => mk('통과', true)), mk('먹칠(삭제)', true)]
  };
  const r2 = logic.computeD30Settlement(mixed, day30);
  assert.equal(r2.allCorrectBonus, 5, 'Mixed day with all non-redact ok still earns the bonus');
  assert.equal(r2.income, 77, '10 base + 37 proc + 5 bonus + 5 all-correct + 10 diligence + 10 milestone');
});

test('Round 9 P1-3: meter prices in notices match config (Lv2 45 / Lv3 90)', () => {
  assert.equal(config.GAME_CONFIG.UPGRADE_LV2_COST, 45);
  assert.equal(config.GAME_CONFIG.UPGRADE_LV3_COST, 90);
  const d08 = JSON.stringify(runtime.DAYS_DATA[8]);
  const d18 = JSON.stringify(runtime.DAYS_DATA[18]);
  assert(d08.includes('₵45'), 'D08 notice must quote the real Lv2 price 45');
  assert(!d08.includes('₵60'), 'D08 notice must not keep the stale 60 price');
  assert(d18.includes('₵90'), 'D18 notice must quote the real Lv3 price 90');
  assert(!d18.includes('₵60'), 'D18 notice must not keep the stale 60 price');
  for (let d = 1; d <= 30; d++) {
    const raw = JSON.stringify(runtime.DAYS_DATA[d]);
    assert(!raw.includes('₵60'), `Stale 60 meter price in D${String(d).padStart(2, '0')}.json`);
  }
});

test('Round 9 P1-4: notice-section sets an explicit ink color (readable in the dark-themed revision modal)', () => {
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const m = css.match(/\.notice-section\s*\{([^}]*)\}/);
  assert(m, '.notice-section rule must exist');
  assert(m[1].includes('color:'), '.notice-section must declare a text color, otherwise it inherits the modal light text on a light background');
  assert(m[1].includes('var(--ink)'), '.notice-section text should be the dark ink color');
});

test('D2/D28 notice wording fixes', () => {
  const d2 = runtime.DAYS_DATA[2];
  assert(d2.noticeItems[1].includes('정식 운용'), 'D2 notice should say 정식 운용, not 지급');
  assert(d2.noticeItems[1].includes('10분') && d2.noticeItems[1].includes('20분'), 'D2 notice costs must match config (fast 10 / fine 20)');
  assert(!d2.noticeItems[1].includes('15분') && !d2.noticeItems[1].includes('30분'), 'D2 notice must not keep the stale 15/30 costs');
  assert(d2.tutorialNote.includes('정식 지급'), 'D2 tutorial note should frame the meter as formally issued');
  const d28 = runtime.DAYS_DATA[28];
  assert(d28.tutorialNote.includes('손글씨·제3구역'), 'D28 note must scope the measurement duty to handwritten / Zone 3');
  assert(!d28.tutorialNote.includes('모든 화물'), 'D28 note must not contradict R15 with "모든 화물"');
});

test('Round 11: R04 cargos spread across D7-D30 (13 total), each a single decl-field mismatch', () => {
  const r04 = [];
  for (let d = 1; d <= 30; d++) {
    runtime.state = createFreshState(d);
    for (const c of runtime.DAYS_DATA[d].cargos) {
      const ph = c.revisionPhase === 'after' ? 'after' : 'before';
      const ev = logic.evaluateCargoDisplay(c, ph);
      const r04v = ev.violations.filter(v => v.rule === 'R04');
      if (!r04v.length) continue;
      r04.push({ day: d, c, r04v });
      // engine-derived R04 must be exactly one violation, matching JSON metadata
      assert.equal(ev.violations.length, 1, `${c.id} must be R04-only`);
      assert.equal(r04v.length, 1, `${c.id} must have exactly one R04 entry`);
      assert.equal((c.violations || []).length, 1, `${c.id} JSON violations must list the R04 entry`);
      assert.equal(c.violations[0].rule, 'R04', `${c.id} JSON violation must be R04`);
      assert.deepEqual(c.expect, ['R04'], `${c.id} expect must be R04`);
      assert.equal(c.verdict.legal, false, `${c.id} verdict must be illegal`);
      assert.deepEqual(c.verdict.accept, ['DENY'], `${c.id} verdict must accept DENY only`);
      assert.equal(c.editable, false, `${c.id} R04 cargo must not be editable`);
      // exactly one decl field mismatches the real cargo
      const diffs = ['kind', 'origin', 'pages'].filter(k => String(c.decl[k]) !== String(c[k]));
      assert.deepEqual(diffs, [r04v[0].word === '[신고서 종류]' ? 'kind' : r04v[0].word === '[신고서 발신]' ? 'origin' : 'pages'],
        `${c.id} must mismatch exactly the field its R04 word names`);
    }
  }
  assert.equal(r04.length, 13, 'campaign must have 13 R04 cargos (5 original + 8 spread)');
  const inRange = (a, b) => r04.filter(x => x.day >= a && x.day <= b).length;
  assert.equal(inRange(7, 10), 2, 'D7-D10 must have 2 new R04 cargos');
  assert.equal(inRange(11, 20), 3, 'D11-D20 must have 3 new R04 cargos');
  assert.equal(inRange(21, 30), 3, 'D21-D30 must have 3 new R04 cargos');
  assert.equal(inRange(4, 6), 5, 'original D4-D6 R04 cargos must be untouched');
  // no R04 on the D30 final cargo (kind 사전) or on dilemma/memory/resistance cargos
  // (applies to the 8 spread cargos; original D4-4 is a memory cargo by design)
  for (const { day, c } of r04) {
    if (day < 7) continue;
    assert(c.kind !== '사전', `${c.id} D30 final cargo must not be R04`);
    assert(!c.memory && !c.memoryId && !c.resistance && !c.dilemma, `${c.id} must not be a memory/resistance/dilemma cargo`);
  }
  // D4 tutorial note warns the mismatch can appear on any day
  assert(runtime.DAYS_DATA[4].tutorialNote.includes('어느 날이든'),
    'D4 tutorial note must say declaration mismatches can appear on any day');
});

test('Round 13 P1-1: daily S increase cap (+15) via applySuspicion', () => {
  assert.equal(config.GAME_CONFIG.DAILY_S_INCREASE_CAP, 15);
  const s = createFreshState(23);
  s.S = 77;
  assert.equal(logic.applySuspicion(s, 10), 10);
  assert.equal(s.S, 87);
  assert.equal(logic.applySuspicion(s, 10), 5, 'second hit is capped at the daily +15 budget');
  assert.equal(s.S, 92);
  assert.equal(logic.applySuspicion(s, 8), 0, 'budget exhausted: further increases are dropped');
  assert.equal(s.S, 92);
  assert.equal(logic.applySuspicion(s, -8), -8, 'relief always applies in full');
  assert.equal(s.S, 84);
  assert.equal(s.daySIncrease, 15, 'relief does not refund the daily budget');
  // 다음 날이면 예산이 초기화된다
  runtime.state = s;
  resetDayState(24);
  assert.equal(runtime.state.daySIncrease, 0);
});

test('Round 13 P1-4: review hints map rule codes to actionable advice', () => {
  assert(logic.reviewHintFor('R04:[신고서 종류]').includes('대조 도구'));
  assert(logic.reviewHintFor('R02:해방이다').includes('정밀 측정'));
  assert(logic.reviewHintFor('R01:자유').includes('측정기'));
  assert(logic.reviewHintFor('R05:눈물이').includes('허가증'));
  assert(logic.reviewHintFor('R08:위조').includes('관인'));
  assert(logic.reviewHintFor('R11:ㅈㅇ').includes('초성'));
  assert(logic.reviewHintFor('R13:회색').includes('3개'));
  assert.equal(logic.reviewHintFor('적법(통과)'), '');
  assert.equal(logic.reviewHintFor(''), '');
});

test('Round 13 P1-4: low-rating streak advises on the 3rd day below 70', () => {
  let t = logic.trackLowRatingDays(0, 65);
  assert.deepEqual(t, { lowDays: 1, shouldAdvise: false });
  t = logic.trackLowRatingDays(t.lowDays, 62);
  assert.deepEqual(t, { lowDays: 2, shouldAdvise: false });
  t = logic.trackLowRatingDays(t.lowDays, 69);
  assert.deepEqual(t, { lowDays: 3, shouldAdvise: true });
  assert.deepEqual(logic.trackLowRatingDays(2, 75), { lowDays: 0, shouldAdvise: false }, 'a good day resets the streak');
});

test('Round 13 P1-5: milestones trigger once and pay ₵5 each', () => {
  assert.equal(config.GAME_CONFIG.MILESTONE_BONUS, 5);
  const s = createFreshState(14);
  s.rating = 99; s.M = 12; s.E = 8; s.totalMercyPassed = 11; s.consecutivePerfectDays = 5;
  const first = logic.checkMilestones(s).map(m => m.id);
  assert.deepEqual(first, ['rating70', 'rating85', 'rating95', 'restore10', 'restore20', 'mercy10', 'perfect5']);
  first.forEach(id => { s.milestonesClaimed[id] = true; });
  assert.deepEqual(logic.checkMilestones(s), [], 'claimed milestones must not trigger again');
  const s2 = createFreshState(5);
  s2.rating = 71;
  assert.deepEqual(logic.checkMilestones(s2).map(m => m.id), ['rating70']);
});

test('Round 13 P1-3/P1-5: fresh state carries new fields; resetDayState keeps cross-day counters', () => {
  runtime.state = createFreshState(5);
  assert.equal(runtime.state.daySIncrease, 0);
  assert.equal(runtime.state.lowRatingDays, 0);
  assert.deepEqual(runtime.state.milestonesClaimed, {});
  assert.deepEqual(runtime.state.eveningMilestoneNotes, []);
  runtime.state.daySIncrease = 12;
  runtime.state.lowRatingDays = 2;
  runtime.state.milestonesClaimed = { rating70: true };
  resetDayState(6);
  assert.equal(runtime.state.daySIncrease, 0, 'daily S budget resets every morning');
  assert.equal(runtime.state.lowRatingDays, 2, 'low-rating streak survives across days');
  assert.deepEqual(runtime.state.milestonesClaimed, { rating70: true }, 'claimed milestones survive across days');
  assert.deepEqual(runtime.state.eveningMilestoneNotes, [], 'evening milestone notes reset every morning');
});

test('Round 13 P1-3: saveProgress snapshot carries mid-day state for resume', () => {
  runtime.state = createFreshState(5);
  runtime.state.queueIndex = 4;
  runtime.state.clockMins = 120;
  runtime.state.dayProcessed = 4;
  runtime.state.dayReviewLog = [{ visitor: 'v', action: '통과', expected: '적법', ok: true }];
  runtime.state.daySIncrease = 8;
  stateMod.saveProgress();
  const snap = JSON.parse(localStorage.getItem('word_customs_v4_save'));
  assert.equal(snap.inShift, true, 'a day with processed cargos must resume mid-shift');
  assert.equal(snap.queueIndex, 4);
  assert.equal(snap.dayProcessed, 4);
  assert.equal(snap.dayReviewLog.length, 1);
  assert.equal(snap.daySIncrease, 8);
  // 아침 저장본은 중간 저장이 아니다
  runtime.state = createFreshState(6);
  stateMod.saveProgress();
  assert.equal(JSON.parse(localStorage.getItem('word_customs_v4_save')).inShift, false);
});

// ---------------------------------------------------------------------------
// Round 14 P2
// ---------------------------------------------------------------------------

const cutscene = await import('../js/cutscene.js');
const dayCycle = await import('../js/day-cycle.js');

test('Round 14 P2-9: ranks from rating — 70/85/95 with small perks, once-only', () => {
  assert.equal(logic.rankOf(0).name, '수습 심사관');
  assert.equal(logic.rankOf(69).name, '수습 심사관');
  assert.equal(logic.rankOf(70).name, '정식 심사관');
  assert.equal(logic.rankOf(70).discountMins, 2);
  assert.equal(logic.rankOf(70).freeMeasures, 0);
  assert.equal(logic.rankOf(85).name, '수석 심사관');
  assert.equal(logic.rankOf(85).freeMeasures, 1);
  assert.equal(logic.rankOf(95).name, '특급 심사관');
  assert.equal(logic.rankOf(95).freeMeasures, 2);
  assert.equal(logic.rankOf(100).name, '특급 심사관');
  const s = createFreshState(14);
  s.rating = 96;
  assert.deepEqual(logic.checkRanks(s).map(r => r.id), ['regular', 'senior', 'special']);
  logic.checkRanks(s).forEach(r => { s.ranksClaimed[r.id] = true; });
  assert.deepEqual(logic.checkRanks(s), [], 'claimed ranks must not trigger again');
  const s2 = createFreshState(5);
  s2.rating = 71;
  assert.deepEqual(logic.checkRanks(s2).map(r => r.id), ['regular']);
  assert.match(logic.rankPerkText(logic.rankOf(85)), /무료/);
});

test('Round 14 P2-9: fresh state carries rank fields; free-measure count resets daily', () => {
  runtime.state = createFreshState(5);
  assert.deepEqual(runtime.state.ranksClaimed, {});
  assert.deepEqual(runtime.state.eveningRankNotes, []);
  assert.equal(runtime.state.rankFreeMeasuresUsed, 0);
  runtime.state.ranksClaimed = { regular: true };
  runtime.state.rankFreeMeasuresUsed = 1;
  resetDayState(6);
  assert.equal(runtime.state.rankFreeMeasuresUsed, 0, 'free-measure count resets every morning');
  assert.deepEqual(runtime.state.ranksClaimed, { regular: true }, 'claimed ranks survive across days');
});

test('Round 14 P2-1: D20/D21 cutscenes are 2-3 lines; D21 branches on the choice', () => {
  const d20 = runtime.DAYS_DATA[20];
  const d21 = runtime.DAYS_DATA[21];
  assert.ok(Array.isArray(d20.evening.event.cutscene) && d20.evening.event.cutscene.length === 3, 'D20 cutscene must have 3 lines');
  assert.ok(Array.isArray(d21.evening.event.cutscene) && d21.evening.event.cutscene.length >= 5, 'D21 cutscene must have base + branch lines');
  runtime.state = createFreshState(21);
  runtime.state.flags['D21.박주임'] = '증언';
  const specTestify = cutscene.getEveningCutscene(21, d21);
  assert.equal(specTestify.lines.length, 3, 'testify branch: base + 2 lines');
  assert.equal(specTestify.defer, true, 'choice-dependent cutscene must defer until after the choice');
  assert.match(specTestify.lines[1].t, /박주임/);
  runtime.state.flags['D21.박주임'] = '침묵';
  const specSilent = cutscene.getEveningCutscene(21, d21);
  assert.equal(specSilent.lines.length, 3, 'silence branch: base + 2 lines');
  assert.notEqual(specSilent.lines[1].t, specTestify.lines[1].t, 'branches must differ');
  runtime.state = createFreshState(20);
  const spec20 = cutscene.getEveningCutscene(20, d20);
  assert.equal(spec20.lines.length, 3);
  assert.equal(spec20.defer, false, 'D20 cutscene plays immediately (no choice branch)');
});

test('Round 14 P2-2: evening hooks exist for D1-D29 and render last', () => {
  for (let d = 1; d <= 29; d++) {
    const hook = runtime.DAYS_DATA[d].eveningHook;
    assert.ok(hook && hook.s && hook.t, `D${d} must have an eveningHook`);
  }
  assert.equal(runtime.DAYS_DATA[30].eveningHook, undefined, 'D30 has no next day, so no hook');
  runtime.state = createFreshState(2);
  const lines = dayCycle.buildEveningDialogueLines(runtime.DAYS_DATA[2], { shouldCount: true });
  assert.ok(lines.length > 0);
  assert.equal(lines[lines.length - 1].t, runtime.DAYS_DATA[2].eveningHook.t, 'hook must be the last evening line');
  assert.equal(lines[lines.length - 1].s, '서연');
});

test('Round 14 P2-3: storyNote cargos show a note line; others do not', () => {
  assert.equal(logic.storyNoteLine({ storyNote: 'x' }), logic.STORY_NOTE_LINE);
  assert.equal(logic.storyNoteLine({}), null);
  assert.equal(logic.storyNoteLine(null), null);
  const d1 = runtime.DAYS_DATA[1];
  const storyCargo = d1.cargos.find(c => c.storyNote);
  assert.ok(storyCargo, 'D1 must have a story cargo (D1-4)');
  // 18차 §3-1 #1: D1-4는 이제 전용 문구를 띄운다(일반 문구와 중복 표시하지 않는다).
  assert.equal(storyCargo.id, 'D1-4');
  assert.equal(logic.storyNoteLine(storyCargo), logic.D14_STORY_NOTE_LINE);
  assert.ok(!logic.D14_STORY_NOTE_LINE.includes('D12'), 'the displayed line must not leak the designer memo (no spoilers)');
  assert.ok(!logic.STORY_NOTE_LINE.includes('D12'), 'the generic line must not leak the designer memo either');
});

test('Round 14 P2-4: D15 bait hint + D17 patrol (notice + audit bonus)', () => {
  assert.ok(runtime.DAYS_DATA[15].noticeItems.some(it => it.includes('감찰관의 점검')), 'D15 morning notice must hint at the bait (without naming it)');
  assert.ok(runtime.DAYS_DATA[17].noticeItems.some(it => it.includes('순찰')), 'D17 morning notice must announce the patrol');
  assert.equal(config.PATROL_DAYS_SET.has(17), true);
  assert.equal(config.PATROL_AUDIT_BONUS, 0.10);
});

test('Round 14 P2-5: evening choice S hint is vague (no numbers) and exists in code', () => {
  const src = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  assert.ok(src.includes('어딘가에 기록될 것이다'), 'positive-S hint must exist');
  assert.ok(src.includes('조용히 지워진 것 같다'), 'negative-S hint must exist');
});

test('Round 14 P2-6: title progress line from snapshot values only', () => {
  assert.equal(logic.titleProgressText({ day: 16, rating: 96, credits: 187, S: 38 }), 'D16 · 평정 96 · 잔고 ₵187 · 의심 38 — 2막');
  assert.match(logic.titleProgressText({ day: 24, rating: 80, credits: 90, S: 75 }), /3막.*감사가 다가옵니다/);
  assert.match(logic.titleProgressText({ day: 5, rating: 65, credits: 40, S: 10 }), /1막/);
  assert.equal(logic.titleProgressText(null), '');
  assert.equal(logic.titleProgressText({}), '');
});

test('Round 14 P2-7: ending card text format', () => {
  const s = createFreshState(30);
  s.rating = 96; s.M = 7; s.E = 2;
  assert.equal(logic.buildEndingCardText(s, 'C3', '반대편 창구'), '나는 단어 세관에서 「반대편 창구」 엔딩에 도달했다. (C3) 평정 96, 복원 9/40, 30일');
});

test('Round 14 P2-8: ambience API exists and respects mute (no AudioContext in node)', () => {
  assert.equal(typeof SFX.officeAmbience, 'function');
  assert.equal(typeof SFX.eveningPad, 'function');
  assert.equal(typeof SFX.stopAmbience, 'function');
  SFX.muted = true;
  SFX.officeAmbience();
  assert.equal(SFX._amb, null, 'muted: ambience must not start');
  SFX.eveningPad(5);
  SFX.stopAmbience();
  SFX.muted = false;
  SFX.officeAmbience();
  assert.equal(SFX._amb, null, 'no AudioContext in node: must not start and must not throw');
  SFX.stopAmbience();
});

test('Round 14 P2-10: PASS reactions 100+ unique; mercy letters diversified', () => {
  const vals = new Set();
  for (let d = 1; d <= 30; d++) {
    for (const c of runtime.DAYS_DATA[d].cargos) {
      for (const x of ((c.react && c.react.PASS) || [])) vals.add(x);
      if (c.reactPass) vals.add(c.reactPass);
    }
  }
  assert.ok(vals.size >= 100, `unique PASS lines must be 100+, got ${vals.size}`);
  assert.equal(logic.MERCY_LETTER_TEMPLATES.length, 12);
  const a = logic.mercyLetterText('모라', '편지', 'D15-3');
  const b = logic.mercyLetterText('모라', '편지', 'D15-3');
  assert.equal(a, b, 'same cargo must always get the same letter');
  assert.match(a, /모라의 쪽지/);
  const seen = new Set();
  for (let i = 0; i < 12; i++) seen.add(logic.mercyLetterText('손님' + i, '편지', 'D1-' + i));
  assert.ok(seen.size >= 5, 'different cargos must get varied letters');
});

test('Round 14 P2-11: radio 0.73 line carries the explanation', () => {
  const src = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(src.includes('만족도 0.73'), 'the 0.73 line must still exist');
  assert.ok(src.includes('(국가 집계치 · 근무 평정과 무관)'), 'the explanation must be attached');
});

test('Round 14 P2-12: restoration dashboard bar and label both use /40', () => {
  const src = fs.readFileSync(path.join(root, 'js/ui-hud.js'), 'utf8');
  const line = src.split('\n').find(l => l.includes("기억 복원 (M+E)"));
  assert.ok(line, 'dashboard restoration card must exist');
  assert.ok(line.includes('/40'), 'label must be /40');
  assert.ok(line.includes('totalMem / 40'), 'bar must be /40');
  assert.ok(!line.includes('totalMem / 30'), 'bar must not use /30 anymore');
});

test('Round 15 P3-1: D7 dream cutscene is 3 lines (was a 1-line flash)', async () => {
  const cutscene = await import('../js/cutscene.js');
  runtime.state = applyJumpPreset(createFreshState(7), 7);
  const d7 = cutscene.getEveningCutscene(7, runtime.DAYS_DATA[7]);
  assert(d7 && d7.title.includes('꿈'), 'D7 should stage the dream beat');
  assert.equal(d7.lines.length, 3, 'D7 cutscene should be 3 lines like D20/D21');
  assert.equal(d7.lines[0].s, '하람', 'first line is 하람 asking about 「꿈」');
});

test('Round 15 P3-2: exit buttons exist on title and in settings, wired in main.js', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.includes('id="btn-exit-title"'), 'title must have an exit button');
  assert.ok(html.includes('id="btn-exit-settings"'), 'settings must have an exit button');
  const main = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  assert.ok(main.includes('function exitGame()'), 'exitGame must exist');
  assert.ok(main.includes("btn-exit-title')"), 'title exit button must be bound');
  assert.ok(main.includes('window.close()'), 'exit must attempt window.close()');
  assert.ok(main.includes('브라우저 탭을 직접 닫아주세요'), 'exit must fall back to a close-the-tab notice');
});

test('Round 15 P3-3: settlement toasts render inside the settlement card', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.includes('id="settle-toasts"'), 'settlement card must have an inline toast container');
  const hud = fs.readFileSync(path.join(root, 'js/ui-hud.js'), 'utf8');
  assert.ok(hud.includes('export function setToastInlineSettlement'), 'toast routing flag must exist');
  assert.ok(hud.includes("('settle-toasts')"), 'toast must route to the settlement container');
  const dc = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  assert.ok(dc.includes('setToastInlineSettlement(true)'), 'settlement must switch toasts inline');
  assert.ok(dc.includes('setToastInlineSettlement(false)'), 'leaving settlement must restore floating toasts');
});

test('Round 15 P3-4: D1 tutorial cargos do not show the director tip alongside the guide', () => {
  const src = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(src.includes('!currentD1Lesson()'), 'cargo tip must be suppressed while the D1 guide lesson is active');
});

test('Round 15 P3-5/P3-6: jump confirm and parent-title note already exist (no duplicate)', () => {
  const main = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  assert.ok(main.includes('이전 날짜의 스토리와 화물을 건너뜁니다'), 'chapter jump must already warn about skipped story');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.includes('parent-pick-note'), 'parent-title choice must already carry an explanation');
  assert.ok(html.includes('하람이 플레이어를 부르는 호칭입니다'), 'the note must explain what the choice changes');
});

test('Round 15 P3-7: boundary straddle predicate matches the meter verdict', () => {
  assert.equal(logic.isBoundaryStraddle(60, 72, 70), true, 'range crossing the line straddles');
  assert.equal(logic.isBoundaryStraddle(66, 72, 70), true, '66±6 vs L70 straddles (the D8-7 case)');
  assert.equal(logic.isBoundaryStraddle(70, 76, 70), false, 'whole range above the line is over, not straddle');
  assert.equal(logic.isBoundaryStraddle(50, 69, 70), false, 'whole range below the line is under, not straddle');
  assert.equal(logic.isBoundaryStraddle(70, 70, 70), false, 'exact line value is over');
  const src = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(src.includes('isBoundaryStraddle(measured.min, measured.max, effLVal)'), 'edit submit must check the straddle');
  assert.ok(src.includes('그래도 수정하시겠습니까?'), 'straddling edit must ask once more before committing');
});

test('Round 16 C안 B: dismissalPending flag exists in fresh state and resets each morning', () => {
  runtime.state = createFreshState(21);
  assert.equal(runtime.state.dismissalPending, false, 'fresh state must not carry a pending dismissal');
  runtime.state.dismissalPending = true;
  resetDayState(21);
  assert.equal(runtime.state.dismissalPending, false, 'morning setup must clear a stale dismissal flag');
});

test('Round 16 C안 B: hasEveningContent — bare D30 has none, D21/D24 do, a mercy letter counts', async () => {
  const dayCycle = await import('../js/day-cycle.js');
  // D30은 저녁 데이터 자체가 없어, 상태 쪽지가 없으면 내용이 없다.
  runtime.state = createFreshState(30);
  assert.equal(dayCycle.hasEveningContent(), false, 'bare D30 evening must be empty');
  // D30에 선처 쪽지가 도착하면 그날 저녁은 볼 내용이 있다.
  runtime.state.pendingMercyLetters = [{ text: '고마워요.' }];
  assert.equal(dayCycle.hasEveningContent(), true, 'a pending mercy letter must count as evening content');
  // D21은 인트로 + 핵심 선택(#9)이 있다.
  runtime.state = createFreshState(21);
  assert.equal(dayCycle.hasEveningContent(), true, 'D21 evening must have content (intro + #9)');
  // D24는 선택이 없어도 인트로 + 훅이 있다.
  runtime.state = createFreshState(24);
  assert.equal(dayCycle.hasEveningContent(), true, 'D24 evening must have content (intro + hook)');
});

test('Round 16 C안 B: only the S judgement is deferred — E-02~E-04 stay immediate, re-check after evening', () => {
  const dc = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  const e02 = dc.indexOf("if (s.rating <= 0) return showEnding('E-02'");
  const e03 = dc.indexOf("if (s.rentMissed >= 3) return showEnding('E-03'");
  const e04 = dc.indexOf("if (s.seoyeonHealth === '사망' && s.familyGone) return showEnding('E-04'");
  const defer = dc.indexOf('s.dismissalPending = true');
  assert.ok(e02 > 0 && e03 > 0 && e04 > 0 && defer > 0, 'all four dismissal branches must exist');
  assert.ok(e02 < defer && e03 < defer && e04 < defer, 'E-02~E-04 must fire before the deferred S judgement');
  assert.ok(dc.includes('if (!hasEveningContent()) return showEnding(\'E-01\''), 'empty evening must fire E-01 at once');
  const pf = dc.indexOf('export function proceedFromEvening()');
  const recheck = dc.indexOf("if (s.dismissalPending)", pf);
  assert.ok(recheck > pf, 'proceedFromEvening must re-check the pending dismissal');
  assert.ok(dc.includes('저녁이 끝나고 잠자리에 들려는 순간'), 'deferred E-01 must say it comes after the last evening');
});

test('Round 17 P1-4(2) A안: first-rule feedback lines are the six drafted lines, D1-1 excluded', () => {
  assert.equal(logic.firstRuleFeedbackLine({ id: 'D2-1' }), '「해방이다」는 「자유」와 너무 가까워서 근접 금지(R02) 위반이야. 의심 낱말은 재보고, 경계선을 넘으면 압수해 봐.');
  assert.equal(logic.firstRuleFeedbackLine({ id: 'D4-2' }), '신고서와 원본이 다르면 서류 대조(R04) 위반이야. 대조 도구로 신고서와 원본을 겹쳐 봐.');
  assert.equal(logic.firstRuleFeedbackLine({ id: 'D5-3' }), '「눈물이」는 감정어라 R05 위반이야. 노래 가사라도 감정어는 그냥 통과시킬 수 없어.');
  assert.equal(logic.firstRuleFeedbackLine({ id: 'D11-4' }), '허가증 일련번호를 봐. 「감-2O87-0733」은 숫자 0이 아니라 문자 O야. 위조된 허가증(R08)은 압수야.');
  assert.equal(logic.firstRuleFeedbackLine({ id: 'D16-2' }), '초성만 쓴 낱말도 읽어 봐. 「ㅈㅇ」는 「자유」, 「ㅅㄹ」은 「사랑」이야. 숨긴 말도 R11 위반이야.');
  assert.equal(logic.firstRuleFeedbackLine({ id: 'D20-3' }), '회색 낱말 하나는 괜찮아도, 세 개가 모이면 R13 위반이야. 누적 개수를 세어 봐.');
  assert.equal(Object.keys(logic.FIRST_RULE_FEEDBACK).length, 6, 'exactly six first-rule feedback lines');
  assert.equal(logic.firstRuleFeedbackLine({ id: 'D1-1' }), null, 'D1-1 already has the D1 tutorial feedback, no new line');
  assert.equal(logic.firstRuleFeedbackLine({ id: 'D2-2' }), null, 'non-first cargo gets no line');
  assert.equal(logic.firstRuleFeedbackLine(null), null, 'no cargo, no line');
});

test('Round 17 P1-4(2) A안: feedback is wired into every stamp path, once per cargo', () => {
  const src = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(src.includes("function maybeShowFirstRuleFeedback(cargo)"), 'feedback helper must exist');
  assert.ok(src.includes('cargo._firstRuleFeedbackShown'), 'feedback must be guarded to once per cargo');
  const calls = [...src.matchAll(/maybeShowFirstRuleFeedback\(c\)/g)].length;
  assert.equal(calls, 5, 'feedback must fire after pass, deny, edit, redact and illegal-edit stamps (5 call sites)');
});

test('Round 17 §3-3 #1: audit preview fires on the morning S first reaches 60, then not again until it dips', () => {
  const dc = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  assert.ok(dc.includes("if (s.S >= 60 && !s.flags['auditPreviewActive'])"), 'preview must trigger at S>=60 with a rising-edge flag');
  assert.ok(dc.includes('이번 주 제7창구가 표본 감사 대상입니다'), 'preview line must be the report wording verbatim');
  assert.ok(dc.includes("s.flags['auditPreviewActive'] = true"), 'preview must set the flag so it does not repeat every morning');
  assert.ok(dc.includes("} else if (s.S < 60 && s.flags['auditPreviewActive']) {") && dc.includes("s.flags['auditPreviewActive'] = false"), 'flag must reset below 60 so it fires again on re-crossing');
  assert.ok(dc.indexOf('표본 감사 대상입니다') > dc.indexOf("s.flags['reliefHintShown'] = true"), 'preview sits after the S>=70 relief banner (separate: warning vs remedy)');
});

test('Round 17 §3-4 #4 / §4-3 #3: unseen-endings count is 20 with none seen, 19 with one, 0 with all', () => {
  const catalog = config.ENDINGS_CATALOG;
  assert.equal(catalog.length, 22, 'ending catalog must be 22 (20 base + X1/X2)');
  assert.equal(logic.unseenEndingsCount(catalog, {}), 22, 'no endings seen -> 22 unseen');
  assert.equal(logic.unseenEndingsCount(catalog, { 'E-01': { title: 'x', desc: 'y' } }), 21, 'one ending seen -> 21 unseen');
  const all = {};
  catalog.forEach(([id]) => { all[id] = { title: 'x', desc: 'y' }; });
  assert.equal(logic.unseenEndingsCount(catalog, all), 0, 'all endings seen -> 0 unseen');
  assert.equal(logic.unseenEndingsCount(catalog, null), 22, 'null map counts as none seen');
  const dc = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  assert.ok(dc.includes('아직 보지 못한 엔딩'), 'ending screen must show the unseen count');
  assert.ok(dc.includes('unseenEndingsCount(ENDINGS_CATALOG, runtime.unlockedEndings)'), 'ending screen must compute it from the unlocked map');
});

test('Round 17 §4-4 #3 / §4-7 #2: near-miss finder — 1~2 off the line only, true value shown', () => {
  const L70 = () => 70;
  // 통과했는데 위반이 경계선 위 1 → 아슬아슬한 실패 (보고서 사례: 「사랑하는」은 71이었다).
  assert.deepEqual(
    logic.findNearMiss({ sims: [{ token: '사랑하는', lemma: '사랑하는', target: '사랑', value: 71 }], violations: [{ lemma: '사랑하는', target: '사랑', rule: 'R02' }] }, L70, 'pass'),
    { word: '사랑하는', sim: 71, boundary: 70, side: 'over' });
  // 3 차이부터는 아슬아슬하지 않다.
  assert.equal(logic.findNearMiss({ sims: [{ token: '사랑하는', lemma: '사랑하는', target: '사랑', value: 73 }], violations: [{ lemma: '사랑하는', target: '사랑', rule: 'R02' }] }, L70, 'pass'), null);
  // 경계선 아래 통과는 맞는 판정이라 토스트 대상이 아니다.
  assert.equal(logic.findNearMiss({ sims: [{ token: '비상', lemma: '비상', target: '자유', value: 66 }], violations: [] }, L70, 'pass'), null);
  // 적법 화물을 압수했는데 낱말이 경계선 아래 2 → 아슬아슬한 실패.
  assert.deepEqual(
    logic.findNearMiss({ sims: [{ token: '다정하게', lemma: '다정하게', target: '자유', value: 68 }], violations: [] }, L70, 'deny'),
    { word: '다정하게', sim: 68, boundary: 70, side: 'under' });
  // 압수 3 차이부터는 대상이 아니다.
  assert.equal(logic.findNearMiss({ sims: [{ token: '다정하게', lemma: '다정하게', target: '자유', value: 67 }], violations: [] }, L70, 'deny'), null);
  // 위반이 있는데 압수했으면 사유 오기입일 뿐, 유사도 근접 실패가 아니다.
  assert.equal(logic.findNearMiss({ sims: [{ token: '다정하게', lemma: '다정하게', target: '자유', value: 68 }], violations: [{ lemma: '자유롭다', target: '자유', rule: 'R01' }] }, L70, 'deny'), null);
  // R04/R08 위반처럼 유사도가 없는 위반은 대상이 아니다.
  assert.equal(logic.findNearMiss({ sims: [], violations: [{ lemma: undefined, target: null, rule: 'R04' }] }, L70, 'pass'), null);
  // 끝 구두점이 붙은 토큰은 단어만 보여준다. 가장 경계선에 가까운 후보를 고른다.
  assert.deepEqual(
    logic.findNearMiss({ sims: [
      { token: '사랑하는,', lemma: '사랑하는', target: '사랑', value: 71 },
      { token: '그리워', lemma: '그리워', target: '그리움', value: 72 }
    ], violations: [{ lemma: '사랑하는', target: '사랑', rule: 'R02' }, { lemma: '그리워', target: '그리움', rule: 'R02' }] }, L70, 'pass'),
    { word: '사랑하는', sim: 71, boundary: 70, side: 'over' });
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(wk.includes('아슬아슬하게 틀렸다. 「'), 'near-miss toast must use the report pattern verbatim');
  assert.ok(wk.includes("runtime.LEX.effL(t, s.day, ph, cargo.origin)"), 'near-miss must use the real effective boundary (grade/day/zone), not a fixed number');
  assert.ok(wk.includes("if (ev.violations.length > 0) maybeShowNearMissToast(c, ev, 'pass')"), 'pass must check for a near miss only on a wrong pass');
  assert.ok(wk.includes("if (ev.violations.length === 0) maybeShowNearMissToast(c, ev, 'deny')"), 'deny must check for a near miss only on a wrong deny');
});


// ---- Round 18 §3-1: 초반 훅 3건 ----

test('Round 18 §3-1 #1: D1-4 story note uses its own line, generic line never shows for it', () => {
  assert.equal(logic.storyNoteLine({ id: 'D1-4', storyNote: '『자유의 끝』은 한결의 금서 시집 (D12 회수)' }),
    '이 시집의 필체가 어딘가 익숙하다. 서연의 옛 공책과 같은 필체다.', 'D1-4 must show the report draft verbatim');
  assert.equal(logic.storyNoteLine({ id: 'D1-4', storyNote: 'x' }), logic.D14_STORY_NOTE_LINE);
  assert.notEqual(logic.D14_STORY_NOTE_LINE, logic.STORY_NOTE_LINE, 'D1-4 line must differ from the generic line');
  assert.equal(logic.storyNoteLine({ id: 'D5-3', storyNote: 'x' }), logic.STORY_NOTE_LINE, 'other story cargos keep the generic line');
  assert.equal(logic.storyNoteLine({ id: 'D1-4' }), null, 'no storyNote field, no line');
  assert.equal(logic.storyNoteLine({}), null);
  assert.equal(logic.storyNoteLine(null), null);
  // 데이터 씨앗이 그대로 있는지 확인한다(화물 데이터 변경 없음 — 씨앗은 이미 있었다).
  const d01 = JSON.parse(fs.readFileSync(path.join(root, 'stages/days/D01.json'), 'utf8'));
  const d14 = d01.cargos.find(c => c.id === 'D1-4');
  assert.ok(d14 && d14.storyNote && d14.storyNote.includes('D12 회수'), 'D1-4 storyNote seed must still exist in the data');
});

test('Round 18 §3-1 #1: D12 recall line fires for DENY/EDIT/REDACT, not for PASS (greeting variant covers it)', () => {
  assert.equal(logic.d12RecallLine('DENY'), logic.D12_RECALL_LINE);
  assert.equal(logic.d12RecallLine('EDIT'), logic.D12_RECALL_LINE);
  assert.equal(logic.d12RecallLine(undefined, 'EDIT_HI'), logic.D12_RECALL_LINE, 'edit leaves no result flag, so the stamp code decides');
  assert.equal(logic.d12RecallLine(undefined, 'REDACT'), logic.D12_RECALL_LINE);
  assert.equal(logic.d12RecallLine(undefined, 'SLIPPED'), logic.D12_RECALL_LINE, 'edited-then-audited still counts as an edit outcome');
  assert.equal(logic.d12RecallLine('PASS'), null, 'PASS is already mentioned by the D12-3 greeting variant');
  assert.equal(logic.d12RecallLine('PASS', 'CAUGHT'), null, 'passed-then-caught still had the PASS greeting');
  assert.equal(logic.d12RecallLine(undefined, undefined), null, 'D1-4 never processed -> no recall');
  assert.equal(logic.d12RecallLine(undefined, 'PASS'), null, 'a PASS stamp code is not an edit outcome');
  assert.ok(logic.D12_RECALL_LINE.includes('D1에 본 그 시집'), 'recall line must name the D1 sighting');
  // PASS 인사말 변형이 실제로 존재하는지 데이터로 확인한다.
  const d12 = JSON.parse(fs.readFileSync(path.join(root, 'stages/days/D12.json'), 'utf8'));
  const d123 = d12.cargos.find(c => c.id === 'D12-3');
  assert.ok(d123 && (d123.greetingVariants || []).some(gv => gv.when === 'D1-4.결과=PASS' && gv.t.includes('자유의 끝')),
    'D12-3 must keep its PASS greeting variant mentioning the book');
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  const recallCalls = (wk.match(/maybeShowD12RecallNote\(c\)/g) || []).length;
  assert.ok(recallCalls >= 5, 'recall must be checked at every stamp outcome (pass/deny/edit/redact/illegal-edit), got ' + recallCalls);
  assert.ok(wk.includes('cargo._d12RecallShown'), 'recall must be shown once per cargo');
});

test('Round 18 §3-1 #1: story note is shown once per cargo, not twice', () => {
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(wk.includes('cargo._storyNoteShown'), 'maybeShowStoryNote must guard on a per-cargo shown flag');
});

test('Round 18 §3-1 #2: D2 Seoyeon note wording and D3 replies by stamp outcome', () => {
  assert.equal(logic.SEOYEON_D2_NOTE, "오늘 오는 편지 중에 '사랑'이라는 말이 들어간 게 있으면, 꼭 나한테 말해줘. 이유가 있어.");
  assert.equal(logic.seoyeonD3ReplyText('EDIT'), '그 편지, 고마워. 엄마가 읽을 수 있게 됐어.');
  assert.equal(logic.seoyeonD3ReplyText('DENY'), '그 편지가 압수됐어… 엄마는 못 읽어.');
  assert.equal(logic.seoyeonD3ReplyText('PASS'), null, 'report defines replies only for edit/deny');
  assert.equal(logic.seoyeonD3ReplyText('EDIT_BAD'), null, 'illegal edit is an auto-confiscation, not a clean deny');
  assert.equal(logic.seoyeonD3ReplyText(undefined), null);
  // D4 헤드라인(신문 반응)과 답장(서연 개인 쪽지)은 층이 달라 내용이 겹치지 않는다.
  assert.ok(!logic.SEOYEON_D3_REPLY_EDIT.includes('반향') && !logic.SEOYEON_D3_REPLY_EDIT.includes('아끼다'),
    'edit reply must not repeat the D4 headline wording');
  assert.ok(!logic.SEOYEON_D3_REPLY_DENY.includes('유출') && !logic.SEOYEON_D3_REPLY_DENY.includes('조사'),
    'deny reply must not repeat the D4 headline wording');
  const dc = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  assert.ok(dc.includes("if (dayNum === 2 && !s.flags['seoyeonD2LoveNote'])"), 'D2 note must be a date-based one-off, separate from the advice queue');
  assert.ok(dc.includes('SEOYEON_D2_NOTE'), 'D2 note must use the report wording constant');
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(wk.includes("if (cargo.id === 'D3-5') maybeSendSeoyeonHajunReply(s.flags['D3.하준']);"), 'reply must follow the recorded D3.하준 flag (22차 B안: EDIT_BAD는 DENY로 답장)');
  assert.ok(wk.includes("s.flags['seoyeonD3Reply']"), 'reply must be sent once');
});

test('Round 20: D4 headline quotes the actual D3-5 replacement word', () => {
  // Headline rendering (Node-level; dayCycle is the top-level import from the Round 14 section).
  runtime.state = createFreshState(4);
  runtime.state.flags['D3.하준'] = 'EDIT';
  runtime.state.flags['D3.하준대체어'] = '다정하다';
  assert.ok(dayCycle.getMorningHeadline(4).includes('"다정하다"'), 'orthodox edit must headline the word actually written, got: ' + dayCycle.getMorningHeadline(4));
  runtime.state.flags['D3.하준대체어'] = '아끼다';
  assert.ok(dayCycle.getMorningHeadline(4).includes('"아끼다"'), '아끼다 edit must headline 아끼다');
  runtime.state.flags['D3.하준대체어'] = '소중하다';
  assert.ok(dayCycle.getMorningHeadline(4).includes('"소중하다"'), '소중하다 edit must headline 소중하다');
  // Old saves have no replacement flag: the 아끼다 fallback stays.
  delete runtime.state.flags['D3.하준대체어'];
  assert.ok(dayCycle.getMorningHeadline(4).includes('"아끼다"'), 'old saves without the flag keep the 아끼다 fallback');
  // A confiscated letter (EDIT_BAD recorded as DENY) never gets the circulated headline.
  runtime.state.flags['D3.하준'] = 'DENY';
  assert.ok(!dayCycle.getMorningHeadline(4).includes('잔잔한 반향'), 'confiscated letter must not get the circulated headline');
  // Source-level: the store itself must exist and be guarded.
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(wk.includes("s.flags['D3.하준대체어']"), 'replacement word must be stored as a flag');
  assert.ok(wk.includes("(code === 'EDIT_BAD') ? 'DENY' : normCode"), 'EDIT_BAD must be recorded as DENY, not EDIT');
  assert.ok(wk.includes("code !== 'EDIT_BAD' && (editCtx.v || editCtx.vLemma)"), 'replacement must not be stored on the EDIT_BAD path');
});

test('Round 21: restoration ripple — billboard, newspaper, radio', () => {
  // Newspaper: the morning after a restoration, the headline quotes the restored word.
  // It outranks mercy headlines but loses to an audit detection, and fires only the next morning.
  runtime.state = createFreshState(4);
  runtime.state.flags['최근복원어'] = '다정';
  runtime.state.flags['최근복원일'] = 3;
  runtime.state.prevDayStats = { day: 3, detected: 0, mercyPassed: 2, processed: 8, denied: 0, passed: 8, edited: 0, warnings: 0, allCorrect: true };
  assert.ok(dayCycle.getMorningHeadline(4).includes('「다정」'), 'restoration headline must quote the restored word, got: ' + dayCycle.getMorningHeadline(4));
  runtime.state.prevDayStats.detected = 1;
  assert.ok(dayCycle.getMorningHeadline(4).includes('야간 적발'), 'audit detection must outrank the restoration headline');
  runtime.state.prevDayStats.detected = 0;
  runtime.state.flags['최근복원일'] = 2;
  assert.ok(!dayCycle.getMorningHeadline(4).includes('「다정」'), 'restoration headline fires only the next morning');
  // Source-level: the trigger stores the flags, fires the ripple, and refreshes the radio.
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(wk.includes("s.flags['최근복원어']"), 'restoration must store the word flag');
  assert.ok(wk.includes("s.flags['최근복원일']"), 'restoration must store the day flag');
  assert.ok(wk.includes('showRestoreRipple()'), 'restoration must fire the particle ripple (23차: the word reveal moved to the commute billboard)');
  assert.ok(wk.includes('renderDeskKeepsakes();'), 'restoration must refresh the keepsakes so the radio line updates');
  assert.ok(wk.includes('제3구역에서 「'), 'radio must announce the restored word');
  // DOM/CSS: window layer, billboard elements, and the 2087 background must exist.
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.includes('id="window-strip"'), 'window strip must exist below the desk surface');
  assert.ok(html.includes('id="billboard-word"'), 'billboard word element must exist');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.ok(css.includes('bg_window_2087.jpg'), 'window strip must use the 2087 window image');
  assert.ok(css.includes('.billboard-word'), 'billboard word style must exist');
  assert.ok(css.includes('.window-rain'), 'rain overlay style must exist');
});

test('Round 22: Seoyeon D3 reply follows the recorded D3.하준 flag (B안)', () => {
  // Node-level: the reply text lookup itself.
  assert.ok(logic.seoyeonD3ReplyText('EDIT').includes('엄마가 읽을 수 있게 됐어'), 'EDIT must get the thank-you reply');
  assert.ok(logic.seoyeonD3ReplyText('DENY').includes('압수됐어'), 'DENY must get the confiscation reply');
  assert.equal(logic.seoyeonD3ReplyText('EDIT_BAD'), null, 'EDIT_BAD has no reply text of its own');
  assert.equal(logic.seoyeonD3ReplyText('PASS'), null, 'PASS has no reply');
  // Source-level: the call site must pass the recorded flag (DENY on EDIT_BAD),
  // not normCode (which folds EDIT_BAD to EDIT and queues the thank-you reply for a confiscated letter).
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(wk.includes("maybeSendSeoyeonHajunReply(s.flags['D3.하준'])"), 'reply must follow the recorded D3.하준 flag');
  assert.ok(!wk.includes('maybeSendSeoyeonHajunReply(normCode);'), 'normCode must no longer be passed to the reply (definition itself keeps the param name)');
});

test('Round 23: commute billboard shows today\'s restored words at the shift-end transition', () => {
  // Node-level: word resolution follows the evening restoration card rule.
  runtime.state = createFreshState(3);
  runtime.state.dayRestorations = [
    { type: 'M', cargo: { memoryWord: '다정' } },
    { type: 'E', cargo: {}, editWord: '다정하다', editLemma: '다정' },
    { type: 'E', cargo: {}, editWord: '자유' },
    { type: 'M', cargo: {} }
  ];
  assert.deepEqual(dayCycle.getCommuteWords(), ['다정', '다정', '자유'], 'M uses memoryWord, E prefers the lemma over the typed form, wordless items are skipped');
  runtime.state.dayRestorations = [];
  assert.deepEqual(dayCycle.getCommuteWords(), [], 'no restorations means no commute scene');
  // Source-level: the shift-time ripple must no longer light the strip billboard.
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(!wk.includes("board.classList.add('lit')"), 'strip billboard must never light during the shift');
  assert.ok(!wk.includes('_restoreRippleTimer'), 'the 4s lit timer must be gone');
  assert.ok(wk.includes('showRestoreRipple()'), 'the ripple call stays for the gold particles');
  // The settlement confirm must play the commute scene before the evening when words exist.
  const dc = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  assert.ok(dc.includes('playCommuteBillboard().then(() => openEvening())'), 'commute scene must run before the evening');
  // DOM + CSS for the overlay must exist.
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.includes('id="commute-overlay"'), 'commute overlay must exist');
  assert.ok(html.includes('id="commute-word"'), 'commute word element must exist');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.ok(css.includes('.commute-overlay'), 'commute overlay style must exist');
  assert.ok(css.includes('bg_window_2087.jpg'), 'commute overlay must reuse the window photo');
  assert.ok(css.includes('clamp(56px, 8vw, 120px)'), 'commute word must be smaller with margins inside the frame');
  assert.ok(css.includes('left: 52.5%'), 'commute word must sit on the photo billboard centre, not the screen centre');
  assert.ok(!css.includes('rotate(2.5deg)'), 'commute word must stay flat — the photo billboard is straight instead');
});

test('Round 18 §3-1 #3: Hajun dilemma body verbatim, D3-5 only, gated at every stamp entry', () => {
  assert.equal(logic.HAJUN_DILEMMA_BODY, '이 편지를 고쳐 쓰면 어머니는 아들의 마음을 끝까지 읽을 수 있지만, 당신은 규정을 어긴다');
  assert.equal(logic.isHajunDilemmaCargo({ id: 'D3-5' }), true);
  assert.equal(logic.isHajunDilemmaCargo({ id: 'D3-4' }), false, 'only D3-5 gets the dilemma');
  assert.equal(logic.isHajunDilemmaCargo(null), false);
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(wk.includes("askHajunDilemma(() => stampPass())"), 'pass must ask first');
  assert.ok(wk.includes("askHajunDilemma(() => openDenyModal())"), 'deny modal must ask first');
  assert.ok(wk.includes("askHajunDilemma(() => stampDeny(reasonCode))"), 'instant deny must ask first');
  assert.ok(wk.includes("askHajunDilemma(() => commitEditStamp())"), 'edit commit must ask first');
  assert.ok(wk.includes("askHajunDilemma(() => commitRedactStamp())"), 'redact commit must ask first');
  assert.ok(wk.includes("s.flags['D3-5.딜레마확인'] = true"), 'confirmation must be remembered so it asks once per cargo');
  assert.ok(wk.includes('s.dilemmaOpen = true;') && wk.includes('confirmModal({'), 'modal must block other actions while open');
  assert.ok(wk.includes("title: '하준의 편지'"), 'modal must be titled for the letter');
});

test('Round 19 단어 풀 병합 + Round 24 배치 1 + Round 26 배치 2: SIM 373→526→1,040→1,490개, 경계 구간(55~85) 170→299→812→1,262개', () => {
  const sim = LEX.SIM;
  assert.equal(Object.keys(sim).length, 17, 'cluster count must stay 17');
  let total = 0, boundary = 0;
  for (const tbl of Object.values(sim)) {
    total += Object.keys(tbl).length;
    for (const v of Object.values(tbl)) if (v >= 55 && v <= 85) boundary++;
  }
  assert.equal(total, 1490, '1,040 (Round 24) + 450 (Round 26 batch 2)');
  assert.equal(boundary, 1262, '812 + 450 in-boundary batch-2 entries (all 450 in 55~85)');
});

test('Round 19: SURFACE로 가려지는 2개(꿈꾸다·다짐하다)는 병합에서 제외', () => {
  assert.equal(LEX.SIM['꿈']['꿈꾸다'], undefined, '꿈꾸다 must not be merged: lemmaOf resolves it to 꿈');
  assert.equal(LEX.SIM['약속']['다짐하다'], undefined, '다짐하다 must not be merged: lemmaOf resolves it to 다짐');
  assert.equal(LEX.lemmaOf('꿈꾸다'), '꿈', 'VERB_KEY maps 꿈꾸다 to 꿈, so a SIM entry for it would be dead');
  assert.equal(LEX.lemmaOf('다짐하다'), '다짐', 'noun+하다 surface rule maps 다짐하다 to 다짐');
  assert.equal(LEX.trueSim('꿈', '꿈').v, 100, '꿈꾸다 already evaluates as the term 꿈 itself');
  assert.equal(LEX.trueSim('다짐', '약속').v, 70, '다짐하다 already evaluates as 다짐 (70 vs 약속)');
});

test('Round 19: 병합 참값이 lexicon.json과 일치 — 설렘/사랑 63 등', () => {
  assert.deepEqual(LEX.trueSim('설렘', '사랑'), { v: 63, src: 'table' });
  assert.equal(LEX.trueSim('비통', '감정어').v, 86);
  assert.equal(LEX.trueSim('자유인', '자유').v, 86);
  assert.equal(LEX.trueSim('백일몽', '꿈').v, 81);
  assert.equal(LEX.trueSim('빙판', '눈').v, 63);
  assert.equal(LEX.trueSim('고모', '엄마').v, 60);
  // 다중 클러스터 값은 클러스터별 조회라 의도된 설계다 (trueSim은 항상 term 기준).
  assert.equal(LEX.trueSim('설렘', '감정어').v, 100);
  assert.equal(LEX.trueSim('품', '사랑').v, 52);
  assert.equal(LEX.trueSim('품', '엄마').v, 61);
});

test('Round 19: D13-3/D13-7만 R02를 추가로 얻고 적법 여부는 그대로; 정석 도장은 그대로 유효', () => {
  const d13 = runtime.DAYS_DATA[13].cargos;
  const c3 = d13.find(c => c.id === 'D13-3');
  const c7 = d13.find(c => c.id === 'D13-7');
  const ev3 = ENGINE.evaluate(c3, 13, 'before');
  const ev7 = ENGINE.evaluate(c7, 13, 'before');
  assert.equal(ev3.legal, false, 'D13-3 stays a violation cargo');
  assert.equal(ev7.legal, false, 'D13-7 stays a violation cargo');
  assert.ok(ev3.violations.some(v => v.rule === 'R02' && v.lemma === '설렘'), '설렘 vs 사랑 63 (제3구역 실효 경계 55) adds R02');
  assert.ok(ev3.violations.some(v => v.rule === 'R05'), 'R05 stays present, so the R05 deny reason still works');
  assert.ok(ev7.violations.some(v => v.rule === 'R02' && v.lemma === '설렘'));
  // 정석 수정(설렘→두근거림)은 병합 뒤에도 적법하다 — 두근거림은 기존 항목이라 값이 안 바뀐다.
  const edited = ENGINE.evaluate({ ...c3, body: c3.body.replace(/설렘/g, '두근거림') }, 13, 'before');
  assert.equal(edited.legal, true, 'D13-3 edited body must stay legal after the merge');
  assert.deepEqual(edited.violations, []);
  // 대조군: D27-3의 설렘은 실효 경계 65라 R02가 붙지 않는다.
  const c273 = runtime.DAYS_DATA[27].cargos.find(c => c.id === 'D27-3');
  const ev273 = ENGINE.evaluate(c273, 27, 'before');
  assert.ok(!ev273.violations.some(v => v.rule === 'R02'), 'D27-3 설렘 must not gain R02 (effL 65 > 63)');
  assert.ok(ev273.violations.some(v => v.rule === 'R05'));
});

test('Round 24 배치 1: 14개 클러스터 목표 개수 + 조정된 값(뒤집힘 수정)', () => {
  // 배치 1 목표는 최소 개수다 — Round 26 배치 2가 같은 클러스터를 더 키웠다
  // (정확한 배치 2 목표는 Round 26 테스트에서 고정한다).
  const targets = { '사전': 50, '낱말': 50, '그리움': 50, '추억': 50, '고향': 50, '불': 50, '노래': 60, '어머니': 60, '말': 60, '약속': 60, '엄마': 60, '애칭': 60, '눈': 60, '꿈': 60 };
  for (const [c, n] of Object.entries(targets)) {
    assert.ok(Object.keys(LEX.SIM[c]).length >= n, `${c} must reach at least ${n} (batch 1 target)`);
  }
  // 뒤집힘을 일으킨 값은 조정·제거했다 (전수 재평가에서 legal 뒤집힘 11건→0건).
  assert.equal(LEX.trueSim('그리움', '추억').v, 74, '그리움/추억 76→74: D17-2 before 실효 경계 75 아래로');
  assert.equal(LEX.trueSim('보고픔', '추억').v, 64, '보고픔/추억 74→64: 추억 경계 하한 65 아래로');
  assert.equal(LEX.trueSim('사진', '추억').v, 64, '사진/추억 76→64: D18-7 뒤집힘 해소');
  assert.equal(LEX.trueSim('오빠', '애칭').v, 64, '오빠/애칭 76→64: D30 실효 경계 67 아래로');
  // 제거한 3개는 해시 폴백으로 돌아간다 (화물에 자주 나오는 낱말이라 표제값이 위험했다).
  assert.equal(LEX.trueSim('어머니', '그리움').src, 'fallback', '어머니/그리움 제거: D17-3 after 뒤집힘 해소');
  assert.equal(LEX.trueSim('사진', '그리움').src, 'fallback', '사진/그리움 제거: D18-7 뒤집힘 해소');
  assert.equal(LEX.trueSim('밤', '그리움').src, 'fallback', '밤/그리움 제거: D19-11 뒤집힘 해소');
  // 대체 단어 3개 (그리움 클러스터 유지용).
  assert.equal(LEX.trueSim('향수병', '그리움').v, 78);
  assert.equal(LEX.trueSim('먼그리움', '그리움').v, 70);
  assert.equal(LEX.trueSim('그리운마음', '그리움').v, 72);
  assert.equal(LEX.lemmaOf('향수병'), '향수병', '대체 단어도 live entry여야 한다');
  assert.equal(LEX.lemmaOf('먼그리움'), '먼그리움');
  assert.equal(LEX.lemmaOf('그리운마음'), '그리운마음');
  // 배치 1 표제어 표본 (값이 그대로 들어갔는지).
  assert.equal(LEX.trueSim('용어', '사전').v, 78);
  assert.equal(LEX.trueSim('낱말장', '낱말').v, 66, '명사 78 대신 낱말장 66: [명사] 표지가 D29-4 정석 수정을 깨뜨려서 교체');
  assert.equal(LEX.trueSim('명사', '낱말').src, 'fallback', '명사/낱말 제거: D29-4 정석 수정 복원');
  assert.equal(LEX.trueSim('외로움', '그리움').v, 68);
  assert.equal(LEX.trueSim('회상', '그리움').v, 72);
  assert.equal(LEX.trueSim('먼편지', '그리움').v, 64, '편지 62 대신 먼편지 64: 편지가 화물 본문에 너무 흔해 D18-4 정석 수정을 깨뜨려서 교체');
  assert.equal(LEX.trueSim('편지', '그리움').src, 'fallback', '편지/그리움 제거: D18-4 정석 수정 복원');
});

test('Round 26 배치 2: 17개 클러스터 목표 개수 + -하다/-야 사어(死語) 교체', () => {
  const targets = { '감정어': 170, '사랑': 130, '자유': 120, '꿈': 90, '눈': 90, '애칭': 90, '엄마': 90, '약속': 80, '말': 80, '노래': 80, '어머니': 80, '사전': 65, '낱말': 65, '그리움': 65, '추억': 65, '고향': 65, '불': 65 };
  for (const [c, n] of Object.entries(targets)) {
    assert.equal(Object.keys(LEX.SIM[c]).length, n, `${c} must reach ${n}`);
  }
  // -하다/-야 형태는 어간이 표에 들어가는 순간 사어(死語)가 된다 (lemmaOf가 어간으로
  // 해석한다). 배치 2 초안 27개가 이 함정에 걸려 교체했다 — 교체 전 단어는 표에
  // 없어야 하고, 교체 단어는 live entry여야 한다.
  const dead = [
    ['감정어', '원망하다', '원망'], ['감정어', '증오하다', '증오'], ['감정어', '혐오하다', '혐오'],
    ['사랑', '흠모하다', '흠모'], ['사랑', '매혹하다', '매혹'], ['사랑', '유혹하다', '유혹'], ['사랑', '로맨틱하다', '로맨틱'],
    ['자유', '자유분방하다', '자유분방'], ['자유', '무구속하다', '무구속'], ['자유', '탄압하다', '탄압'],
    ['자유', '억제하다', '억제'], ['자유', '제한하다', '제한'], ['자유', '규제하다', '규제'],
    ['자유', '해제하다', '해제'], ['자유', '석방하다', '석방'], ['자유', '출소하다', '출소'],
    ['자유', '탈주하다', '탈주'], ['자유', '탈옥하다', '탈옥'], ['자유', '도피하다', '도피'],
    ['자유', '망명하다', '망명'], ['자유', '피신하다', '피신'], ['자유', '은신하다', '은신'],
    ['꿈', '선망하다', '선망'], ['꿈', '대망하다', '대망'],
    ['애칭', '아가씨야', '아가씨'], ['애칭', '임아', '임'], ['애칭', '정인아', '정인'],
  ];
  for (const [c, w, stem] of dead) {
    assert.equal(LEX.SIM[c][w], undefined, `${w} must not be a live SIM entry (lemmaOf resolves it to ${stem})`);
    assert.equal(LEX.lemmaOf(w), stem, `${w} lemmatizes to its stem ${stem}`);
  }
  // 교체 단어 표본 (live + 값).
  assert.equal(LEX.trueSim('초조함', '감정어').v, 76);
  assert.equal(LEX.lemmaOf('초조함'), '초조함');
  assert.equal(LEX.trueSim('정답다', '사랑').v, 72);
  assert.equal(LEX.trueSim('숨다', '자유').v, 60);
  assert.equal(LEX.trueSim('극락', '꿈').v, 66);
  assert.equal(LEX.trueSim('귀염쟁이', '애칭').v, 78);
  assert.equal(LEX.lemmaOf('귀염쟁이'), '귀염쟁이');
  // 배치 2 표제어 표본.
  assert.equal(LEX.trueSim('황홀', '감정어').v, 80);
  assert.equal(LEX.trueSim('해방자', '자유').v, 70);
  assert.equal(LEX.trueSim('몽상가적', '꿈').v, 68);
  assert.equal(LEX.trueSim('폭설주의보', '눈').v, 72);
  assert.equal(LEX.trueSim('허니버니', '애칭').v, 78);
  assert.equal(LEX.trueSim('우리엄마', '엄마').v, 84);
  assert.equal(LEX.trueSim('약속드리다', '약속').v, 74);
  assert.equal(LEX.trueSim('말씀드리다', '말').v, 76);
  assert.equal(LEX.trueSim('노래부르기', '노래').v, 80);
  assert.equal(LEX.trueSim('어머니의사랑', '어머니').v, 82);
  assert.equal(LEX.trueSim('사전편찬', '사전').v, 74);
  assert.equal(LEX.trueSim('낱말놀이', '낱말').v, 72);
  assert.equal(LEX.trueSim('그리워함', '그리움').v, 80);
  assert.equal(LEX.trueSim('추억하기', '추억').v, 78);
  assert.equal(LEX.trueSim('고향집앞', '고향').v, 78);
  assert.equal(LEX.trueSim('화재현장', '불').v, 74);
});

test('Round 26: 판정 변경 0건 — 전 화물 적법 여부가 저장 데이터와 일치 (기존 편차 4건 제외)', () => {
  // 배치 2 단어는 화물 본문에 전혀 등장하지 않아 전수 재평가 diff 0건
  // (play26 N04: diffs=0, legalFlips=0). 이 테스트는 그 불변식을 고정한다:
  // 엔진의 적법 여부는 저장된 violations 목록과 일치해야 한다.
  // 예외 4건은 배치 2 이전부터 있던 단계(phase) 인공물이다 (엔진은 적법,
  // 저장본은 위반 1건) — 배치와 무관하며, 고치려면 저장 데이터를 손봐야 한다.
  const known = new Set(['D17-5|before', 'D17-10|before', 'D22-4|before', 'D22-7|before']);
  let checked = 0;
  for (let d = 1; d <= 30; d++) {
    for (const c of runtime.DAYS_DATA[d].cargos) {
      for (const ph of ['before', 'after']) {
        const ev = ENGINE.evaluate(c, d, ph);
        const stored = (ph === 'after' && c.violationsAfter) ? c.violationsAfter : (c.violations || []);
        checked++;
        if (known.has(c.id + '|' + ph)) continue;
        assert.equal(ev.legal, stored.length === 0, `${c.id} (${ph}) legal must match stored violations`);
      }
    }
  }
  assert.equal(checked, 688, '344 cargos x 2 phases');
});

test('Round 24: 판정 변경 3건은 이미 위반이던 화물에만 R02를 추가하고, 뒤집혔던 7건은 다시 적법', () => {
  const cargo = (d, id) => runtime.DAYS_DATA[d].cargos.find(c => c.id === id);
  // 변경 3건: 이미 위반 — R02가 하나 더 붙을 뿐 적법 여부는 그대로 (정석 도장 유효).
  // 편지/그리움과 명사/낱말을 빼고 먼편지/낱말장으로 바꾼 뒤 D17-10·D18-4·D20-5·D29-4는
  // 전수 재평가에서 사라졌다 (D18-4/D29-4 정석 수정이 깨지던 문제를 없앴다).
  const changed = [
    ['D16-2', 16, 'before', '그리움', '추억'], ['D23-6', 23, 'before', '외로움', '그리움'],
    ['D29-5', 29, 'before', '회상', '그리움'],
  ];
  for (const [id, d, ph, lemma, target] of changed) {
    const ev = ENGINE.evaluate(cargo(d, id), d, ph);
    assert.equal(ev.legal, false, `${id} stays a violation cargo`);
    assert.ok(ev.violations.some(v => v.rule === 'R02' && v.lemma === lemma && v.target === target), `${id} gains R02 ${lemma}/${target}`);
  }
  // 정석 수정이 깨지던 2건은 다시 통한다 (편지/명사 제거 덕분).
  const c184 = cargo(18, 'D18-4');
  assert.equal(ENGINE.evaluate({ ...c184, body: c184.body.replace(/그립다/g, '아쉬움') }, 18, 'before').legal, true, 'D18-4 edit (그립다→아쉬움) still legal');
  const c294 = cargo(29, 'D29-4');
  assert.equal(ENGINE.evaluate({ ...c294, body: c294.body.replace(/사랑하는/g, '위하다') }, 29, 'before').legal, true, 'D29-4 edit (사랑하는→위하다) still legal');
  // 뒤집혔던 7건: 다시 적법 (전수 재평가 legalFlips 0).
  const legalAgain = [
    ['D17-2', 17, 'before'], ['D17-3', 17, 'after'], ['D17-10', 17, 'before'],
    ['D18-7', 18, 'before'], ['D18-7', 18, 'after'], ['D19-11', 19, 'before'],
    ['D19-11', 19, 'after'], ['D30-2', 30, 'before'], ['D30-2', 30, 'after'],
    ['D30-6', 30, 'before'], ['D30-6', 30, 'after'],
  ];
  for (const [id, d, ph] of legalAgain) {
    assert.equal(ENGINE.evaluate(cargo(d, id), d, ph).legal, true, `${id} (${ph}) must stay legal after the batch-1 fix`);
  }
  // 동기화된 day JSON: 변경된 화물의 저장 auditP가 엔진과 일치한다.
  assert.equal(cargo(23, 'D23-6').auditP, 0.65, 'D23-6 auditP 0.50→0.65 (R02 1등급 계수 1.5 + 감찰일)');
  assert.equal(cargo(29, 'D29-5').auditP, 0.45, 'D29-5 auditP 0.375→0.45 (R02 1등급 계수 1.5)');
  assert.deepEqual(cargo(16, 'D16-2').expect, ['R11', 'R11', 'R05', 'R02']);
  assert.deepEqual(cargo(29, 'D29-5').expect, ['R02', 'R02']);
});

// ---------------------------------------------------------------------------
// Round 25
// ---------------------------------------------------------------------------

test('Round 25 P1-A1: settlement review opens by default on days with a wrong call', () => {
  // The review is the only device that teaches from mistakes; folded by default it hid
  // the D4 5/8 result behind a success-only settlement. The open state must follow
  // whether any review row is a miss. (Rendering itself is verified headless.)
  const dc = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  assert.ok(dc.includes('const hasReviewMiss = s.dayReviewLog.some(r => !r.ok);'), 'must compute whether any review row is a miss');
  assert.ok(dc.includes("'<details' + (hasReviewMiss ? ' open' : '')"), 'details must open when a miss exists');
  // A perfect day must stay folded (no hasReviewMiss -> no open attribute).
  assert.ok(!dc.includes("'<details open'"), 'no unconditional open: perfect days stay folded');
});

test('Round 25 P2-A1: D2 Seoyeon note reappears when the morning is re-rendered after refresh+continue', () => {
  // deliverSeoyeonNotes only returns the note on first render; on a re-render the
  // morning must fall back to today's notes already stored in seoyeonNotes.
  const dc = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  assert.ok(dc.includes('const notesToShow = arrivedNotes.length > 0 ? arrivedNotes'), 'must fall back from arrivedNotes when empty');
  assert.ok(dc.includes('s.seoyeonNotes.filter(n => n.day === dayNum)'), 'fallback must show today\'s stored notes');
  assert.ok(dc.includes("$('notice-seoyeon').style.display = notesToShow.length > 0 ? 'block' : 'none';"), 'notice must render from notesToShow');
  assert.ok(!dc.includes("$('notice-seoyeon').style.display = arrivedNotes.length > 0 ? 'block' : 'none';"), 'notice must no longer render from arrivedNotes alone');
});

test('Round 25 P3-A6: settlement warning line says (주의) when no fine was actually cut', () => {
  // The first warning of a day is a caution with no fine (addWarning), but the
  // settlement always labelled it (감봉) even at ₵0.
  const dc = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  assert.ok(dc.includes("const warnLabel = s.dayWarnings === 0 ? '경고 0건'"), 'zero warnings must have no qualifier');
  assert.ok(dc.includes("s.dayFines > 0 ? '경고 ' + s.dayWarnings + '건 (감봉)' : '경고 ' + s.dayWarnings + '건 (주의)'"), '(감봉) only when a fine exists, (주의) otherwise');
  assert.ok(dc.includes("warnLabel + '</span><span>'"), 'settlement line must use the computed label');
  assert.ok(!dc.includes("'경고 ' + s.dayWarnings + '건 (감봉)</span>'"), 'the unconditional (감봉) label must be gone');
});

test('Round 25 P3-A3: D1 step feedback survives the return click', () => {
  // finishCurrentCargo cleared the tutorial tip unconditionally, so the D1 step
  // feedback (which reuses the tip slot) vanished when the player clicked return
  // before the in-bubble 확인 button. On D1 tipActive is only true while feedback shows.
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(wk.includes('if (!(s.day === 1 && s.tipActive)) {'), 'tip clear must be skipped while D1 feedback shows');
  assert.ok(wk.includes('25차 P3-A3'), 'the guard must be marked Round 25 P3-A3');
});

test('Round 25 P3 (preview): preservation preview shows the P number so its axis is not confused with the meter value', () => {
  // The meter number is replacement↔banned-word similarity (legality axis); the tier
  // is preservation P (meaning axis). Showing only the tier made 34→높음 / 41→낮음
  // look contradictory. The message must now carry the P number itself.
  runtime.state = createFreshState(16);
  const low = logic.getPreservationPreview('그리움', '먼그리움', '추억', 90, 16, 'before');
  const mid = logic.getPreservationPreview('그리움', '향수병', '추억', 90, 16, 'before');
  assert.equal(low.P, 50, '먼그리움 preservation P must be 50');
  assert.ok(low.tier.includes('낮음'), 'P 50 must be the 낮음 tier, got: ' + low.tier);
  assert.equal(mid.P, 59, '향수병 preservation P must be 59');
  assert.ok(mid.tier.includes('보통'), 'P 59 must be the 보통 tier, got: ' + mid.tier);
  assert.ok(low.P < mid.P, 'the two candidates must have distinguishable P values');
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(wk.includes("원뜻 보존 예상: 보존율 ' + prev.P + '% — '"), 'preview message must include the 보존율 P number');
});

test('Round 25 P2 (EDIT_BAD): Enter in the inline editor must not bubble to the global advance shortcut', () => {
  // The global keydown handler (main.js) treats Enter as "return the stamped cargo".
  // The inline editor's Enter submitted the edit (EDIT_BAD sets s.stamped) and the
  // same keypress bubbled up, so the auto-confiscated cargo was instantly returned
  // and the next visitor called — the return button never appeared and the
  // auto-confiscation feedback was never seen. (Reproduced headless: D3-5 bad edit
  // via Enter -> queueIndex 5 with no return button at any poll.)
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(wk.includes('e.stopPropagation();\n        submitInlineEdit(inp.value);'), 'inline Enter must stop propagation before submitting the edit');
  assert.ok(wk.includes('25차 P2 (EDIT_BAD)'), 'the stopPropagation must be marked Round 25');
  // The shortcut itself stays: Enter after a stamp still advances (it is the return path).
  const main = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  assert.ok(main.includes('if (s.stamped) {'), 'global Enter-advance for stamped cargo must stay');
  assert.ok(main.includes('finishCurrentCargo();'), 'global Enter-advance must still return the cargo');
});

test('Round 25 P3-A4: story-note toast no longer promises a record that does not exist', () => {
  // Story notes are only a toast signal; nothing is saved to the memo tab, so
  // '어딘가 기록해 둔다' promised a retrievable record that was never there.
  assert.ok(!logic.STORY_NOTE_LINE.includes('기록해'), 'story note line must not promise a record');
  assert.ok(logic.STORY_NOTE_LINE.includes('마음에 새겨'), 'story note line must keep the signal without the record promise');
  assert.equal(logic.storyNoteLine({ id: 'D2-3', storyNote: 'memo' }), logic.STORY_NOTE_LINE, 'generic story cargo uses the revised line');
  assert.equal(logic.storyNoteLine({ id: 'D1-4', storyNote: 'memo' }), logic.D14_STORY_NOTE_LINE, 'D1-4 keeps its dedicated line');
  assert.equal(logic.storyNoteLine({ id: 'D2-3' }), null, 'cargo without a storyNote has no line');
});

test('Round 27 P1-2 A안: R04 repeat feedback fires only on a D4–D5 pass-miss, until the first correct R04 confiscation', () => {
  const miss = [{ rule: 'R04', word: '[신고서 종류]' }];
  const noR04 = [{ rule: 'R05', word: '사랑' }];
  const base = { r04Learned: false, firstRuleShown: false };
  // D4-4 / D4-5 / D5-6 pass-miss: repeat.
  assert.equal(logic.shouldRepeatR04Feedback({ day: 4, violations: miss, ...base }), true, 'D4 miss repeats');
  assert.equal(logic.shouldRepeatR04Feedback({ day: 5, violations: miss, ...base }), true, 'D5 miss repeats');
  // Outside D4–D5: no repeat (later R04 cargos are out of scope).
  assert.equal(logic.shouldRepeatR04Feedback({ day: 3, violations: miss, ...base }), false, 'D3 is before the window');
  assert.equal(logic.shouldRepeatR04Feedback({ day: 6, violations: miss, ...base }), false, 'D6 is after the window');
  // After the first correct R04 confiscation: stop.
  assert.equal(logic.shouldRepeatR04Feedback({ day: 4, violations: miss, r04Learned: true, firstRuleShown: false }), false, 'learned stops the repeat');
  assert.equal(logic.shouldRepeatR04Feedback({ day: 5, violations: miss, r04Learned: true, firstRuleShown: false }), false, 'learned stops the repeat on D5 too');
  // D4-2 itself: the first-rule feedback already showed the same line, so no double toast.
  assert.equal(logic.shouldRepeatR04Feedback({ day: 4, violations: miss, r04Learned: false, firstRuleShown: true }), false, 'first-rule feedback already shown -> no repeat');
  // No R04 in the violations: nothing to repeat.
  assert.equal(logic.shouldRepeatR04Feedback({ day: 4, violations: noR04, ...base }), false, 'non-R04 miss does not repeat');
  assert.equal(logic.shouldRepeatR04Feedback({ day: 4, violations: [], ...base }), false, 'clean pass does not repeat');
  assert.equal(logic.shouldRepeatR04Feedback({ day: 4, violations: undefined, ...base }), false, 'missing violations does not repeat');
});

test('Round 27 P1-2 A안: repeat is wired into the pass path only, reuses the D4-2 line, and the learned flag is set on a correct R04 confiscation', () => {
  const wk = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  // Pass path: the repeat call sits between stampPass and openDenyModal (i.e. inside stampPass).
  const passStart = wk.indexOf('export function stampPass()');
  const denyModal = wk.indexOf('export function openDenyModal()');
  const callAt = wk.indexOf('maybeShowR04RepeatFeedback(c, ev)');
  assert.ok(passStart > 0 && denyModal > passStart && callAt > passStart && callAt < denyModal, 'repeat call must be inside stampPass');
  assert.ok(wk.includes('function maybeShowR04RepeatFeedback(cargo, ev)'), 'repeat helper must exist');
  assert.ok(wk.includes("shouldRepeatR04Feedback({ day: s.day"), 'repeat helper must use the pure gate in logic.js');
  // The repeated line is the D4-2 table entry, not a copied string in work.js.
  assert.ok(wk.includes("toast(FIRST_RULE_FEEDBACK['D4-2'])"), 'repeat must toast the D4-2 table line');
  assert.ok(!wk.includes('신고서와 원본이 다르면'), 'the D4-2 line must not be copied into work.js');
  const lg = fs.readFileSync(path.join(root, 'js/logic.js'), 'utf8');
  assert.equal(lg.split('신고서와 원본이 다르면').length - 1, 1, 'the D4-2 line must exist exactly once, in the FIRST_RULE_FEEDBACK table');
  // Deny path: a correct R04 confiscation sets the learned flag (persisted via s.flags in the save).
  const denyStart = wk.indexOf('function stampDeny(reasonCode)');
  const flagAt = wk.indexOf("s.flags['R04.정답압수'] = true");
  assert.ok(denyStart > 0 && flagAt > denyStart, 'learned flag must be set inside stampDeny');
  assert.ok(wk.includes("reasonCode === 'R04' && ev.violations.some(v => v.rule === 'R04')"), 'flag must require the R04 reason on a real R04 violation');
  // The repeat must not fire from the deny path (only the learned flag is set there).
  const denyEnd = wk.indexOf('export function questionVisitor()', denyStart);
  const denyBody = wk.slice(denyStart, denyEnd);
  assert.ok(!denyBody.includes('maybeShowR04RepeatFeedback(c, ev)'), 'no repeat call inside stampDeny');
});

// ---------------------------------------------------------------------------
// Round 28: 저녁 훅 버튼 묶기 B안 (타이핑 완료까지 btn-next-day 잠금)
// ---------------------------------------------------------------------------
// renderTypedDialogue는 document를 쓰므로 최소 가짜 DOM으로 돌린다.
// (빈 대화 경로는 box.innerHTML만 쓰고, 타이핑 경로는 createElement/
// appendChild/querySelector/textContent/classList만 쓴다.)
function fakeTextEl() {
  return { textContent: '', classList: { add() {}, remove() {} } };
}
function fakeRow() {
  const textEl = fakeTextEl();
  return {
    className: '', innerHTML: '', textEl,
    querySelector(sel) { return sel === '.dlg-text' ? textEl : null; },
  };
}
function fakeEveningBox() {
  return {
    innerHTML: '', _rows: [], onclick: null,
    appendChild(row) { this._rows.push(row); return row; },
  };
}
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => fakeRow() };
}

test('Round 28 B안: 빈 저녁 대화는 조용한 저녁 문구를 그리고 onDone을 즉시 부른다', () => {
  const box = fakeEveningBox();
  let done = 0;
  cutscene.renderTypedDialogue(box, [], () => { done++; });
  assert.equal(done, 1, 'onDone must fire immediately for an empty dialogue');
  assert.ok(box.innerHTML.includes('조용한 저녁이 지났다'), 'quiet line must render');
  assert.equal(runtime.timers.eveningType, null, 'no typing timer must remain');
});

test('Round 28 B안: 타이핑이 끝나면 onDone이 정확히 한 번만 불린다', async () => {
  const box = fakeEveningBox();
  let done = 0;
  cutscene.renderTypedDialogue(box, [{ s: '서연', t: '안녕' }], () => { done++; });
  await new Promise(r => setTimeout(r, 500));
  assert.equal(done, 1, 'onDone must fire exactly once after typing completes');
  assert.equal(box._rows[0].textEl.textContent, '안녕', 'line must be fully typed');
  // NOTE: runtime.timers.eveningType is a shared singleton — a later test's
  // typing may already be running when this async continuation resumes, so
  // the timer value is not asserted here. Completion is proven by onDone.
});

test('Round 28 B안: 대화 박스 클릭은 현재 줄을 즉시 완성하고 onDone은 한 번만 불린다', async () => {
  const box = fakeEveningBox();
  let done = 0;
  const line1 = '내일 오는 편지 중에 뭔가 이상한 게 있을 것 같아.';
  cutscene.renderTypedDialogue(box, [
    { s: '서연', t: line1 },
    { s: '서연', t: '내일이면 엄마가 남긴 편지가 올 거야.' },
  ], () => { done++; });
  await new Promise(r => setTimeout(r, 30)); // 첫 줄 타이핑 중
  assert.ok(box.onclick, 'box.onclick must be set');
  box.onclick(); // 현재 줄 즉시 완성
  assert.equal(box._rows[0].textEl.textContent, line1, 'click must complete the current line at once');
  await new Promise(r => setTimeout(r, 1500));
  assert.equal(done, 1, 'onDone must fire exactly once after click-through');
});

test('Round 28 B안: renderTypedDialogue는 모든 완료 경로에서 onDone을 부른다', () => {
  const cs = fs.readFileSync(path.join(root, 'js/cutscene.js'), 'utf8');
  assert.ok(cs.includes('export function renderTypedDialogue(box, lines, onDone)'), 'onDone parameter must exist');
  assert.ok(cs.includes('setTimeout(typeNext, prefersReducedMotion() ? 0 : 220);'), 'reduced motion must skip the inter-line wait');
  const fireCount = cs.split('fireDone();').length - 1;
  assert.ok(fireCount >= 3, 'fireDone must be called on the empty, cancel and completion paths (found ' + fireCount + ')');
  assert.ok(cs.includes('let doneCalled = false;'), 'onDone must be guarded to fire exactly once');
});

test('Round 28 B안: openEvening은 타이핑 중에만 버튼을 잠그고 선택 대기 중에는 열지 않는다', () => {
  const dc = fs.readFileSync(path.join(root, 'js/day-cycle.js'), 'utf8');
  assert.ok(dc.includes('renderTypedDialogue(box, lines, onTypingDone)'), 'first render must pass onTypingDone');
  const evBoxAt = dc.indexOf('renderEveningEventBox(eveningEvObj, onEventResolved)');
  const lockAt = dc.indexOf("if (typingStarted) $('btn-next-day').disabled = true;");
  assert.ok(evBoxAt > 0 && lockAt > evBoxAt, 'typing lock must be applied after renderEveningEventBox (its no-event branch enables the button)');
  assert.ok(dc.includes("const onTypingDone = () => { if (!isEveningEventPending()) $('btn-next-day').disabled = false; };"), 'onTypingDone must skip the release while an event is pending');
  assert.ok(dc.includes("const isEveningEventPending = () => !!(eveningEvObj && evalWhen(eveningEvObj.when) && !s.eveningEventDone);"), 'pending check must mirror the event-box condition');
  assert.ok(dc.includes('return lines.length > 0;'), 'renderDialogue must report whether typing started (quiet evenings are not locked)');
});

console.log(`\nALL ${passed} TESTS PASSED!`);
