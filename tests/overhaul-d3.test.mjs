import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
const inspection = await import('../js/inspection.js');
const desk = await import('../js/desk-interaction.js');

const { runtime, createFreshState, saveProgress, loadProgress, resetDayState, getActiveSaveKey } = stateMod;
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

console.log('=== Word Customs GDD v5 Stage 1 (D3 Vertical Slice) Tests ===');

test('All 11 ES modules form an acyclic dependency graph', () => {
  const jsFiles = [
    'config.js', 'sfx.js', 'state.js', 'logic.js', 'ui-hud.js',
    'cutscene.js', 'inspection.js', 'desk-interaction.js',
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
  assert.equal(graph['inspection.js'].every(d => !['desk-interaction.js', 'work.js', 'day-cycle.js', 'main.js'].includes(d)), true);
  assert.equal(graph['desk-interaction.js'].every(d => !['work.js', 'day-cycle.js', 'main.js'].includes(d)), true);
});

test('D03.json Stage 1 schema: T02 unlock, shiftEnd 14:00, D3-3 hidden layer, D3-5 intact', () => {
  const d3 = runtime.DAYS_DATA[3];
  assert.equal(d3.queueCount, 7);
  assert.deepEqual(d3.toolsUnlocked, ['T02']);
  assert.deepEqual(d3.toolRestrictions, []);
  assert.equal(d3.shiftEnd, '14:00');
  assert.ok(Array.isArray(d3.overhaulNoticeItems) && d3.overhaulNoticeItems[0].includes('자외선 등'));
  assert.equal(d3.nextMorning.length, 3);

  const withHidden = d3.cargos.filter(c => Array.isArray(c.hiddenLayers) && c.hiddenLayers.length > 0);
  assert.deepEqual(withHidden.map(c => c.id), ['D3-3'], 'Only D3-3 carries a hidden layer in Stage 1');

  const c3 = d3.cargos.find(c => c.id === 'D3-3');
  assert.equal(c3.body, '할아버지 댁 감나무에 감이 주렁주렁 열렸대요. 다음 주에 따러 가자.');
  assert.equal(c3.verdict.legal, true);
  assert.equal(c3.violations.length, 0);
  assert.equal(c3.handwritingId, 'hw_cha_mugyeong');
  const layer = c3.hiddenLayers[0];
  assert.equal(layer.id, 'D3-3.uv');
  assert.equal(layer.thread, 'arson');
  assert.equal(layer.content, '사일 새벽 · 삼구역 배급소 뒷문 · 일곱은 읽지 않는다');
  assert.equal(layer.reportable, true);
  const tr = c3.toolTriggers[0];
  assert.equal(tr.tool, 'T02');
  assert.equal(tr.layerId, layer.id);
  for (const k of ['x', 'y', 'w', 'h']) {
    assert.ok(tr.region[k] >= 0 && tr.region[k] <= 1, `trigger region.${k} must be in 0..1`);
  }
  assert.ok(tr.region.x + tr.region.w <= 1.0001 && tr.region.y + tr.region.h <= 1.0001);

  const c5 = d3.cargos.find(c => c.id === 'D3-5');
  assert.equal(c5.hiddenLayers, undefined, 'D3-5 must not have any hidden layer');
  assert.equal(c5.toolTriggers, undefined);
  assert.equal(c5.dilemma, '#1');
  assert.equal(c5.memoryId, 'M01');
});

test('D3 overhaul gating, clock deadline (14:00), and speed (840ms/1200ms)', () => {
  runtime.state = createFreshState(3);
  assert.equal(logic.isD3OverhaulActive(), true);
  assert.equal(logic.getShiftMaxMins(3), 360, 'D3 overhaul deadline is 14:00 (360 mins after 08:00)');
  assert.equal(logic.getShiftMsPerMin(), 840);
  runtime.state.settings.relaxed = true;
  assert.equal(logic.getShiftMsPerMin(), 1200);

  runtime.state.sliceMode = 'd3-classic';
  assert.equal(logic.isD3OverhaulActive(), false);
  assert.equal(logic.getShiftMaxMins(3), 420, 'Classic D3 keeps 15:00 (420 mins)');
  assert.equal(logic.getShiftMsPerMin(), 800);
  runtime.state.settings.relaxed = false;
  assert.equal(logic.getShiftMsPerMin(), 420);

  runtime.state.sliceMode = null;
  runtime.state.day = 2;
  assert.equal(logic.isD3OverhaulActive(), true, 'Stage 2 enables overhaul on D1~D20');
  assert.equal(logic.getShiftMaxMins(2), 300, 'Stage 2 D2 deadline is 13:00 (300 mins)');
  runtime.state.day = 21;
  assert.equal(logic.isD3OverhaulActive(), true, 'Stage 3 enables overhaul across D1~D30');
  assert.equal(logic.getShiftMaxMins(21), 600);
  runtime.state.settings.d3Overhaul = false;
  assert.equal(logic.isD3OverhaulActive(), false, 'Setting d3Overhaul=false disables overhaul');
});

test('Storage isolation keeps overhaul slice, classic slice, and main campaign saves separate', () => {
  localStorage.clear();
  const main = createFreshState(5);
  main.credits = 111;
  runtime.state = main;
  saveProgress();

  const ov = createFreshState(3);
  ov.sliceMode = 'd3-overhaul';
  ov.credits = 222;
  ov.investigation.toolUsesToday.T02 = 2;
  runtime.state = ov;
  saveProgress();

  const cl = createFreshState(3);
  cl.sliceMode = 'd3-classic';
  cl.credits = 333;
  runtime.state = cl;
  saveProgress();

  assert.equal(getActiveSaveKey(main), config.STORAGE_KEYS.SAVE);
  assert.equal(getActiveSaveKey(ov), config.STORAGE_KEYS.SLICE_OVERHAUL);
  assert.equal(getActiveSaveKey(cl), config.STORAGE_KEYS.SLICE_CLASSIC);
  assert.equal(loadProgress().credits, 111);
  assert.equal(loadProgress('d3-overhaul').credits, 222);
  assert.equal(loadProgress('d3-overhaul').investigation.toolUsesToday.T02, 2);
  assert.equal(loadProgress('d3-classic').credits, 333);
});

test('UV tool battery limit (3 uses), immediate persistence, and free re-view', () => {
  localStorage.clear();
  runtime.state = createFreshState(3);
  runtime.state.sliceMode = 'd3-overhaul';
  const d3 = runtime.DAYS_DATA[3];
  const c1 = d3.cargos.find(c => c.id === 'D3-1');
  const c2 = d3.cargos.find(c => c.id === 'D3-2');
  const c3 = d3.cargos.find(c => c.id === 'D3-3');
  const c4 = d3.cargos.find(c => c.id === 'D3-4');
  inspection.initDayTools(3, d3, runtime.state);

  let spent = 0;
  const spendGameMinutes = (m) => { spent += m; };

  assert.equal(inspection.getRemainingToolUses('T02'), 3);
  assert.equal(inspection.beginToolUseOnCargo('T02', c1, { spendGameMinutes }).ok, true);
  assert.equal(inspection.beginToolUseOnCargo('T02', c2, { spendGameMinutes }).ok, true);
  assert.equal(inspection.beginToolUseOnCargo('T02', c3, { spendGameMinutes }).ok, true);
  assert.equal(spent, 45);
  assert.equal(inspection.getRemainingToolUses('T02'), 0);

  // Reveal on D3-3 persists immediately and grants free re-view even at 0 battery
  assert.equal(inspection.revealHiddenLayer(c3, c3.hiddenLayers[0], runtime.state), true);
  assert.equal(runtime.state.flags['조사.D3-3.uv'], true);
  assert.equal(runtime.state.flags['D3-3.숨은글발견'], true);
  assert.equal(runtime.state.investigation.notebook.length, 1);

  // 4th distinct cargo blocked
  const fourth = inspection.beginToolUseOnCargo('T02', c4, { spendGameMinutes });
  assert.equal(fourth.ok, false);
  assert.equal(spent, 45);

  // Re-view on D3-3 is free
  const review = inspection.beginToolUseOnCargo('T02', c3, { spendGameMinutes });
  assert.equal(review.ok, true);
  assert.equal(review.free, true);
  assert.equal(spent, 45);

  // Simulated reload retains battery & revealed layer
  const reloaded = loadProgress('d3-overhaul');
  assert.equal(reloaded.investigation.toolUsesToday.T02, 3);
  assert.equal(reloaded.investigation.cargoState['D3-3'].revealedLayers.includes('D3-3.uv'), true);
  assert.equal(reloaded.flags['조사.D3-3.uv'], true);
});

test('D3-3 outcome paths: UV+seize, UV+report, UV+pass, no-UV+pass, no-UV+deny, unprocessed', () => {
  const c3 = runtime.DAYS_DATA[3].cargos.find(c => c.id === 'D3-3');

  // Path 1: UV discovered -> H_HIDDEN seized
  const s1 = createFreshState(3);
  inspection.revealHiddenLayer(c3, c3.hiddenLayers[0], s1);
  assert.equal(inspection.hasRevealedHiddenEvidence(c3, s1), true);
  assert.equal(inspection.applyHiddenLayerOutcome(c3, 'seized', s1), true);
  assert.equal(s1.flags['방화.D4'], '미수');
  assert.equal(s1.flags['방화.D3-3.적발'], true);
  assert.equal(s1.flags['방화.적발수'], 1);
  // Idempotent guard
  assert.equal(inspection.applyHiddenLayerOutcome(c3, 'delivered', s1), false);
  assert.equal(s1.flags['방화.D4'], '미수');

  // Path 1b: UV discovered -> H_HIDDEN reported
  const s1b = createFreshState(3);
  inspection.revealHiddenLayer(c3, c3.hiddenLayers[0], s1b);
  inspection.applyHiddenLayerOutcome(c3, 'reported', s1b);
  assert.equal(s1b.flags['방화.D4'], '미수');
  assert.equal(s1b.flags['방화.D3.신고'], true);

  // Path 2: UV discovered -> PASS (delivered)
  const s2 = createFreshState(3);
  inspection.revealHiddenLayer(c3, c3.hiddenLayers[0], s2);
  inspection.applyHiddenLayerOutcome(c3, 'delivered', s2);
  assert.equal(s2.flags['방화.D4'], '발생');
  assert.equal(s2.flags['방화.적발수'], undefined);

  // Path 3: No UV -> PASS (delivered)
  const s3 = createFreshState(3);
  assert.equal(inspection.hasRevealedHiddenEvidence(c3, s3), false);
  inspection.applyHiddenLayerOutcome(c3, 'delivered', s3);
  assert.equal(s3.flags['방화.D4'], '발생');
  assert.equal(logic.getD3DoorSlipNote(s3.flags).revealed, false);

  // Path 4: No UV -> denied without discovery (destroyed)
  const s4 = createFreshState(3);
  inspection.applyHiddenLayerOutcome(c3, 'destroyed', s4);
  assert.equal(s4.flags['방화.D4'], '미전달');
  assert.equal(s4.flags['방화.적발수'], undefined);

  // Path 5: Unprocessed at deadline
  const s5 = createFreshState(3);
  inspection.applyHiddenLayerOutcome(c3, 'unprocessed', s5);
  assert.equal(s5.flags['방화.D4'], '미전달');

  // Door-slip branching
  assert.equal(logic.getD3DoorSlipNote(s1.flags).revealed, true);
  assert.equal(logic.getD3DoorSlipNote(s2.flags).highlight, '내일 새벽');
  assert.ok(logic.getD3DoorSlipNote(s3.flags).text.includes('알아볼 수 없다'));
});

test('D3 portrait mapping covers all 7 cargos and all 18 WebP assets exist', () => {
  runtime.state = createFreshState(3);
  const d3 = runtime.DAYS_DATA[3];
  const expected = {
    'D3-1': 'citizen_1', 'D3-2': 'citizen_2', 'D3-3': 'citizen_5',
    'D3-4': 'citizen_4', 'D3-5': 'hajun', 'D3-6': 'citizen_7', 'D3-7': 'citizen_1'
  };
  for (const c of d3.cargos) {
    const key = logic.getCargoPortraitKey(c);
    assert.equal(key, expected[c.id], `${c.id} portrait key mismatch`);
    for (const mood of ['normal', 'relieved', 'angry']) {
      const rel = config.PORTRAIT_EXPRESSIONS[key][mood];
      assert.ok(fs.existsSync(path.join(root, rel)), `Missing portrait asset: ${rel}`);
    }
  }
  assert.equal(logic.resolveDenyMood('압수라니요, 다시 한 번 봐 주세요.'), 'angry');
  assert.equal(logic.resolveDenyMood('네? 이게 왜 안 된다는 거죠?'), 'angry');
  assert.equal(logic.resolveDenyMood('…알겠습니다. 규칙이라면요.'), 'normal');
});

test('Stamp positioning clamps safely and avoids D3-3 UV hidden margin', () => {
  const clamped = desk.clampStampPos(1.5, -0.2);
  assert.deepEqual(clamped, { x: 0.88, y: 0.16 });
  const c3 = runtime.DAYS_DATA[3].cargos.find(c => c.id === 'D3-3');
  const def3 = desk.computeDefaultStampPos(c3);
  assert.ok(def3.y < 0.72, `Default stamp y (${def3.y}) must sit above D3-3 UV margin (0.72)`);
  const c1 = runtime.DAYS_DATA[3].cargos.find(c => c.id === 'D3-1');
  assert.deepEqual(desk.computeDefaultStampPos(c1), { x: 0.78, y: 0.76 });
});

test('Stage 1 SFX WAV assets + LICENSE exist and all SFX methods are Node-safe', () => {
  const sfxDir = path.join(root, 'assets/sfx');
  assert.ok(fs.existsSync(path.join(sfxDir, 'LICENSE.md')));
  const expectedFiles = [
    'stamp_lift.wav', 'stamp_pass_1.wav', 'stamp_pass_2.wav',
    'stamp_deny_1.wav', 'stamp_deny_2.wav', 'stamp_edit_1.wav', 'stamp_edit_2.wav', 'stamp_release.wav',
    'bell_1.wav', 'bell_2.wav', 'env_slide.wav', 'env_open.wav', 'paper_unfold.wav',
    'paper_push.wav', 'bin_close.wav', 'uv_switch.wav', 'uv_hum.wav', 'clue_found.wav',
    'rain_loop.wav', 'queue_murmur.wav', 'note_slip.wav'
  ];
  for (const fn of expectedFiles) {
    assert.ok(fs.existsSync(path.join(sfxDir, fn)), `Missing SFX file: ${fn}`);
  }
  SFX.preloadStage1();
  SFX.stampLift();
  SFX.stampSlam('pass');
  SFX.stampSlam('deny');
  SFX.stampSlam('edit');
  SFX.stampRelease();
  SFX.envelopeSlide();
  SFX.envelopeOpen();
  SFX.paperUnfold();
  SFX.paperPush();
  SFX.binClose();
  SFX.uvSwitch();
  SFX.uvHum(true);
  SFX.uvHum(false);
  SFX.clueFound();
  SFX.rainAmbience();
  SFX.queueMurmur();
  SFX.noteSlip();
  SFX.setAmbienceDucked(true);
  SFX.setAmbienceDucked(false);
  SFX.stopAmbience();
});

test('resetDayState clears daily tool usage but keeps notebook & cargoState', () => {
  runtime.state = createFreshState(3);
  runtime.state.investigation.toolUsesToday.T02 = 3;
  runtime.state.investigation.notebook.push({ layerId: 'D3-3.uv', content: 'test' });
  runtime.state.investigation.cargoState['D3-3'] = { revealedLayers: ['D3-3.uv'] };
  resetDayState(4);
  assert.deepEqual(runtime.state.investigation.toolUsesToday, {});
  assert.equal(runtime.state.investigation.notebook.length, 1);
  assert.ok(runtime.state.investigation.cargoState['D3-3']);
});

test('Stamp click suppression runs only on DOM click listeners and edit mode commits on 2nd press', () => {
  desk.setStampClickSuppression(300);
  assert.equal(desk.shouldSuppressStampClick(), true);
  assert.equal(desk.shouldSuppressStampClick(Date.now() + 400), false);
  desk.setStampClickSuppression(0);
  assert.equal(desk.shouldSuppressStampClick(), false);

  const workSrc = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  assert.equal(workSrc.includes('shouldSuppressStampClick'), false, 'work.js must not self-suppress drag callbacks');
  assert.ok(mainSrc.includes("if (!shouldSuppressStampClick()) stampPass()"));
  assert.ok(mainSrc.includes("if (!shouldSuppressStampClick()) openDenyModal()"));
  assert.ok(mainSrc.includes("if (!shouldSuppressStampClick()) toggleEditMode()"));
  assert.ok(mainSrc.includes("if (!shouldSuppressStampClick()) stampRedact()"));

  const toggleIdx = workSrc.indexOf('export function toggleEditMode()');
  assert.ok(toggleIdx >= 0);
  const toggleChunk = workSrc.slice(toggleIdx, toggleIdx + 600);
  assert.ok(toggleChunk.includes('commitEditStamp()'), 'toggleEditMode must commit edits on 2nd press/drop');
});

console.log(`\nALL ${passed} D3 OVERHAUL TESTS PASSED!`);
