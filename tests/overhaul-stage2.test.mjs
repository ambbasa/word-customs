import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = process.cwd();

const B = require(path.join(root, 'stages/tools/build-data.js'));
const LEX = require(path.join(root, 'stages/tools/lexicon.js'));
const ENGINE = require(path.join(root, 'stages/tools/engine.js'));
const LOCALE_API = require(path.join(root, 'stages/locales/adapter.js'));
require(path.join(root, 'stages/locales/ko-KR.js')).createKoAdapter(LEX, ENGINE, LOCALE_API);
require(path.join(root, 'stages/locales/en-US.js')).createEnAdapter(LOCALE_API);

if (typeof localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
    clear: () => store.clear()
  };
}

const config = await import('../js/config.js');
const { SFX } = await import('../js/sfx.js');
const stateMod = await import('../js/state.js');
const logic = await import('../js/logic.js');
const ciphers = await import('../js/ciphers.js');
const inspection = await import('../js/inspection.js');

const { runtime, createFreshState, resetDayState } = stateMod;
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

console.log('=== Word Customs GDD v5 Stage 2 (Act 1-2, D1~D20) Tests ===');

test('All 12 ES modules form an acyclic dependency graph (ciphers.js pure)', () => {
  const jsFiles = [
    'config.js', 'sfx.js', 'state.js', 'logic.js', 'ui-hud.js',
    'cutscene.js', 'ciphers.js', 'inspection.js', 'desk-interaction.js',
    'day-cycle.js', 'work.js', 'main.js'
  ];
  const graph = {};
  for (const f of jsFiles) {
    const src = fs.readFileSync(path.join(root, 'js', f), 'utf8');
    graph[f] = [...src.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(m => m[1]);
  }
  const visiting = new Set();
  const visited = new Set();
  function dfs(node) {
    if (visiting.has(node)) throw new Error(`Circular dependency at ${node}`);
    if (visited.has(node)) return;
    visiting.add(node);
    for (const dep of (graph[node] || [])) dfs(dep);
    visiting.delete(node);
    visited.add(node);
  }
  jsFiles.forEach(dfs);
  assert.deepEqual(graph['ciphers.js'].sort(), ['config.js', 'logic.js']);
});

test('All 314 untouched cargos and all 48 memory/dilemma cargo bodies match dd7b6fe verbatim', () => {
  const gitBin = process.platform === 'win32' ? 'C:\\Program Files\\Git\\mingw64\\bin\\git.exe' : 'git';
  const allowedTargets = new Set([
    'D2-4', 'D3-3', 'D4-7', 'D6-3', 'D7-6',
    'D10-5', 'D12-11', 'D13-10', 'D14-6', 'D15-10',
    'D16-8', 'D17-9', 'D19-4', 'D20-9',
    'D21-8', 'D22-3', 'D24-12', 'D25-12', 'D26-11', 'D27-6', 'D29-3'
  ]);
  let untouched = 0;
  let memDil = 0;
  for (let d = 1; d <= 30; d++) {
    const raw = execFileSync(gitBin, ['show', `dd7b6fe:stages/days/D${String(d).padStart(2, '0')}.json`], { cwd: root, encoding: 'utf8' });
    const baseDay = JSON.parse(raw);
    const curMap = new Map(runtime.DAYS_DATA[d].cargos.map(c => [c.id, c]));
    for (const bc of baseDay.cargos) {
      const cc = curMap.get(bc.id);
      assert.ok(cc, `Missing base cargo ${bc.id}`);
      if (bc.memory || bc.dilemma) {
        memDil++;
        assert.equal(cc.body, bc.body, `Memory/dilemma body altered: ${bc.id}`);
      }
      if (allowedTargets.has(bc.id)) {
        assert.equal(cc.body, bc.body, `Target body altered: ${bc.id}`);
        assert.deepEqual(cc.verdict, bc.verdict, `Target verdict altered: ${bc.id}`);
        assert.deepEqual(cc.violations || [], bc.violations || [], `Target violations altered: ${bc.id}`);
      } else {
        assert.deepEqual(cc, bc, `Untouched cargo modified: ${bc.id}`);
        untouched++;
      }
    }
  }
  assert.ok(untouched >= 314, `Expected >=314 untouched cargos, got ${untouched}`);
  assert.ok(memDil >= 40, `Expected >=40 memory/dilemma cargos, got ${memDil}`);
});

test('Stage 2 timing tuning (D1 12:00, D2 13:00, D3 14:00, D4~D20 standard) and intake time', () => {
  runtime.state = createFreshState(1);
  assert.equal(logic.getShiftMaxMins(1), 240);
  assert.equal(logic.getShiftMsPerMin(), 840);
  assert.equal(logic.getIntakeTimeMins(1, 0), 0);
  assert.equal(logic.getIntakeTimeMins(1, 1), 0);
  assert.equal(logic.getIntakeTimeMins(1, 2), 10);

  runtime.state = createFreshState(2);
  assert.equal(logic.getShiftMaxMins(2), 300);
  assert.equal(logic.getIntakeTimeMins(2, 0), 12);

  runtime.state = createFreshState(3);
  assert.equal(logic.getShiftMaxMins(3), 360);
  assert.equal(logic.getIntakeTimeMins(3, 0), 10);

  runtime.state = createFreshState(4);
  assert.equal(logic.getShiftMaxMins(4), 420);
  assert.equal(logic.getShiftMsPerMin(), 420);
  assert.equal(logic.getIntakeTimeMins(4, 0), 0);

  runtime.state = createFreshState(15);
  assert.equal(logic.getShiftMaxMins(15), 510);
  assert.equal(logic.getShiftMsPerMin(), 420);

  runtime.state = createFreshState(21);
  assert.equal(logic.isOverhaulActive(), true);
  assert.equal(logic.getShiftMaxMins(21), 600);
  runtime.state.settings.d3Overhaul = false;
  assert.equal(logic.isOverhaulActive(), false);
});

test('Tools T01~T08 unlock cumulatively and enforce D9 flavor, D15 UV ban, D19 14:00 candle ban', () => {
  runtime.state = createFreshState(18);
  inspection.initDayTools(18, runtime.DAYS_DATA[18], runtime.state);
  assert.deepEqual(
    runtime.state.investigation.unlockedTools.sort(),
    ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08']
  );

  // D9 Go Yoon flavor (UV still usable)
  runtime.state = createFreshState(9);
  inspection.initDayTools(9, runtime.DAYS_DATA[9], runtime.state);
  const d9c = runtime.DAYS_DATA[9].cargos[0];
  const d9chk = inspection.canUseToolOnCargo('T02', d9c, runtime.state);
  assert.equal(d9chk.ok, true);
  assert.equal(d9chk.restriction.mode, 'flavor');

  // D15 UV banned all day, T06 allowed
  runtime.state = createFreshState(15);
  inspection.initDayTools(15, runtime.DAYS_DATA[15], runtime.state);
  const d15c = runtime.DAYS_DATA[15].cargos.find(c => c.id === 'D15-10');
  assert.equal(inspection.canUseToolOnCargo('T02', d15c, runtime.state).ok, false);
  assert.equal(inspection.canUseToolOnCargo('T06', d15c, runtime.state).ok, true);

  // D19 candle allowed before 14:00 (360m), banned at 14:00+
  runtime.state = createFreshState(19);
  inspection.initDayTools(19, runtime.DAYS_DATA[19], runtime.state);
  const d19c = runtime.DAYS_DATA[19].cargos[0];
  runtime.state.clockMins = 359;
  assert.equal(inspection.canUseToolOnCargo('T05', d19c, runtime.state).ok, true);
  runtime.state.clockMins = 360;
  assert.equal(inspection.canUseToolOnCargo('T05', d19c, runtime.state).ok, false);
});

test('Ciphers C01, C02, C04, C05 and T07 ruler decode accurately', () => {
  assert.equal(ciphers.shiftChosung('란옥 으부달 애셕 놀복', -1), '단속 스무날 새벽 골목');
  assert.equal(ciphers.shiftChosung('니목놔 초임', -1), '기록과 조심');
  assert.equal(ciphers.shiftChosung('ㄲㄸㅃㅆㅉ', -1), 'ㄲㄸㅃㅆㅉ', 'Double consonants stay unchanged');

  const d14n1 = runtime.DAYS_DATA[14].cargos.find(c => c.id === 'D14-N1');
  assert.equal(ciphers.validateSpacingChoice(d14n1.hiddenLayers[0], 0), true);
  assert.equal(ciphers.validateSpacingChoice(d14n1.hiddenLayers[0], 1), false);

  const d168 = runtime.DAYS_DATA[16].cargos.find(c => c.id === 'D16-8');
  assert.equal(ciphers.extractRulerChars(d168.hiddenLayers[0].insertLines, 'last'), '굴뚝새');
  assert.equal(ciphers.extractNthWords(d168.hiddenLayers[1].encoded, 3), '우편함을 확인하시오');

  const d194 = runtime.DAYS_DATA[19].cargos.find(c => c.id === 'D19-4');
  assert.equal(ciphers.validateTypoPicks(d194.hiddenLayers[0], ['해', '원', '살', '아', '있', '다']), true);
  assert.equal(ciphers.validateTypoPicks(d194.hiddenLayers[0], ['우', '원', '살', '아', '있', '다']), false);
});

test('Arson D10/D17 outcomes drive nextMorning headlines for D11 and D18', () => {
  const c10 = runtime.DAYS_DATA[10].cargos.find(c => c.id === 'D10-5');
  const sPass = createFreshState(10);
  inspection.applyHiddenLayerOutcome(c10, 'delivered', sPass);
  assert.equal(sPass.flags['방화.D11'], '발생');
  assert.equal(logic.getNextMorningNews(11, sPass.flags), '제2구역 약초 창고 화재');

  const sSeize = createFreshState(10);
  inspection.revealHiddenLayer(c10, c10.hiddenLayers[0], sSeize, 'T03');
  inspection.applyHiddenLayerOutcome(c10, 'seized', sSeize);
  assert.equal(sSeize.flags['방화.D11'], '미수');
  assert.equal(sSeize.flags['방화.적발수'], 1);
  assert.equal(logic.getNextMorningNews(11, sSeize.flags), '방화 미수, 수상한 일기 압수');

  const c17 = runtime.DAYS_DATA[17].cargos.find(c => c.id === 'D17-9');
  const s17 = createFreshState(17);
  inspection.applyHiddenLayerOutcome(c17, 'destroyed', s17);
  assert.equal(s17.flags['방화.D18'], '미전달');
  assert.equal(logic.getNextMorningNews(18, s17.flags), '제1구역 우편 분류소, 정상 가동');
});

test('Ghostwriter & Dictionary network outcomes (discovered PASS vs undiscovered PASS vs report)', () => {
  const d9n1 = runtime.DAYS_DATA[9].cargos.find(c => c.id === 'D9-N1');
  const d13n1 = runtime.DAYS_DATA[13].cargos.find(c => c.id === 'D13-N1');
  const sg = createFreshState(9);
  inspection.revealHiddenLayer(d9n1, d9n1.hiddenLayers[0], sg, 'T04');
  inspection.applyHiddenLayerOutcome(d9n1, 'reported', sg);
  assert.equal(sg.flags['등불.신고수'], 1);
  assert.equal(!!sg.flags['등불.체포'], false);
  inspection.revealHiddenLayer(d13n1, d13n1.hiddenLayers[0], sg, 'T04');
  inspection.applyHiddenLayerOutcome(d13n1, 'reported', sg);
  assert.equal(sg.flags['등불.신고수'], 2);
  assert.equal(sg.flags['등불.체포'], true);

  const d146 = runtime.DAYS_DATA[14].cargos.find(c => c.id === 'D14-6');
  const sUndisc = createFreshState(14);
  const t0 = sUndisc.T;
  inspection.applyHiddenLayerOutcome(d146, 'delivered', sUndisc);
  assert.equal(sUndisc.T, t0, 'Undiscovered PASS must not grant T+2');

  const sDisc = createFreshState(14);
  inspection.revealHiddenLayer(d146, d146.hiddenLayers[0], sDisc, 'CIPHER');
  inspection.applyHiddenLayerOutcome(d146, 'delivered', sDisc);
  assert.equal(sDisc.T, t0 + 2, 'Discovered PASS must grant T+2');
  assert.equal(sDisc.flags['사전연락망.보호수'], 1);

  const sRep = createFreshState(14);
  const r0 = sRep.rating, c0 = sRep.credits;
  inspection.revealHiddenLayer(d146, d146.hiddenLayers[0], sRep, 'CIPHER');
  inspection.applyHiddenLayerOutcome(d146, 'reported', sRep);
  assert.equal(sRep.flags['사전연락망.신고'], true);
  assert.equal(sRep.rating, r0 + 3);
  assert.equal(sRep.credits, c0 + 5);
});

test('D20 Seoyeon confession & conditional wren line preserved intact', () => {
  const d20 = runtime.DAYS_DATA[20];
  assert.equal(d20.evening.event.id, '#8');
  assert.equal(d20.evening.event.when, 'T≥45');
  assert.ok(d20.evening.extra.some(x => x.t.includes('굴뚝새') && x.when === '조사.D16-8.ruler=true'));
});

test('D9+ handwriting default archive & resetDayState preservation', () => {
  runtime.state = createFreshState(9);
  inspection.initDayTools(9, runtime.DAYS_DATA[9], runtime.state);
  assert.ok(runtime.state.investigation.handwritingArchive.some(a => a.handwritingId === 'hw_deungbul'));
  runtime.state.investigation.cipherAttempts['D14-6.cipher'] = 2;
  resetDayState(10);
  assert.equal(runtime.state.investigation.cipherAttempts['D14-6.cipher'], 2);
  assert.ok(runtime.state.investigation.handwritingArchive.some(a => a.handwritingId === 'hw_deungbul'));
});

test('All 28 Stage 1+2+3 portraits x 3 moods (84 WebP) exist and citizen share <= 15%', () => {
  const keys = Object.keys(config.PORTRAIT_EXPRESSIONS);
  assert.equal(keys.length, 28);
  for (const k of keys) {
    for (const mood of ['normal', 'relieved', 'angry']) {
      const rel = config.PORTRAIT_EXPRESSIONS[k][mood];
      assert.ok(fs.existsSync(path.join(root, rel)), `Missing portrait: ${rel}`);
    }
  }
  const s = createFreshState(1);
  const counts = {};
  let prev = null;
  let total12 = 0;
  for (let d = 1; d <= 20; d++) {
    s.day = d;
    for (const c of runtime.DAYS_DATA[d].cargos) {
      total12++;
      const k = logic.getCargoPortraitKey(c, s, prev);
      counts[k] = (counts[k] || 0) + 1;
      if ((c.charId || 'citizen') === 'citizen' && d !== 3 && prev && config.CITIZEN_PORTRAIT_KEYS.includes(prev)) {
        assert.notEqual(k, prev, `Adjacent duplicate citizen portrait at D${d} ${c.id}: ${k}`);
      }
      prev = k;
    }
  }
  for (const ck of config.CITIZEN_PORTRAIT_KEYS) {
    const share = (counts[ck] || 0) / total12;
    assert.ok(share <= 0.15, `Citizen portrait ${ck} share ${(share * 100).toFixed(1)}% exceeds 15%`);
  }
});

test('All 38 SFX WAV assets exist and Stage 2 SFX methods are Node-safe', () => {
  const sfxDir = path.join(root, 'assets/sfx');
  const wavs = fs.readdirSync(sfxDir).filter(f => f.endsWith('.wav'));
  assert.equal(wavs.length, 38, `Expected 38 WAV files, found ${wavs.length}`);
  SFX.preloadStage2();
  SFX.magnifierSlide();
  SFX.stencilPlace();
  SFX.handwritingFlip();
  SFX.candleLight();
  SFX.candleBurn();
  SFX.slangPage();
  SFX.rulerSlide();
  SFX.irHum(true);
  SFX.irHum(false);
  SFX.inspectorSteps();
  SFX.stopAmbience();
});

console.log(`\nALL ${passed} STAGE 2 OVERHAUL TESTS PASSED!`);
