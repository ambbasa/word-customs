import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const root = process.cwd();
const imp = (rel) => import(pathToFileURL(path.join(root, rel)).href);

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
const achievements = await import('../js/achievements.js');
const dayCycle = await import('../js/day-cycle.js');

const { runtime, createFreshState, resetDayState, applyJumpPreset } = stateMod;
runtime.LEX = LEX;
runtime.ENGINE = ENGINE;
runtime.LOCALE_API = LOCALE_API;
runtime.LOCALE = LOCALE_API.getLocale('ko-KR');
for (let d = 1; d <= 30; d++) {
  runtime.DAYS_DATA[d] = JSON.parse(fs.readFileSync(path.join(root, 'stages/days', `D${String(d).padStart(2, '0')}.json`), 'utf8'));
}
runtime.LATE_CHECKS = JSON.parse(fs.readFileSync(path.join(root, 'stages/late-checks.json'), 'utf8'));

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('=== Word Customs GDD v5 Stage 3 (Act 3, D21~D30 + §6) Tests ===');

test('All 13 ES modules form an acyclic dependency graph', () => {
  const jsFiles = [
    'config.js', 'sfx.js', 'state.js', 'logic.js', 'ui-hud.js',
    'cutscene.js', 'ciphers.js', 'achievements.js', 'inspection.js',
    'desk-interaction.js', 'day-cycle.js', 'work.js', 'main.js'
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
  assert.deepEqual(graph['achievements.js'].sort(), ['config.js', 'state.js']);
});

test('344 cargos total, 314 untouched & 48 memory/dilemma bodies match dd7b6fe, 9 new legal', () => {
  const gitBin = process.platform === 'win32' ? 'C:\\Program Files\\Git\\mingw64\\bin\\git.exe' : 'git';
  const allowedTargets = new Set([
    'D2-4', 'D3-3', 'D4-7', 'D6-3', 'D7-6', 'D10-5', 'D12-11', 'D13-10', 'D14-6', 'D15-10',
    'D16-8', 'D17-9', 'D19-4', 'D20-9', 'D21-8', 'D22-3', 'D24-12', 'D25-12', 'D26-11', 'D27-6', 'D29-3'
  ]);
  let total = 0, untouched = 0, memDil = 0;
  for (let d = 1; d <= 30; d++) {
    const raw = execFileSync(gitBin, ['show', `dd7b6fe:stages/days/D${String(d).padStart(2, '0')}.json`], { cwd: root, encoding: 'utf8' });
    const baseDay = JSON.parse(raw);
    const curMap = new Map(runtime.DAYS_DATA[d].cargos.map(c => [c.id, c]));
    for (const bc of baseDay.cargos) {
      const cc = curMap.get(bc.id);
      assert.ok(cc, `Missing base cargo ${bc.id}`);
      if (bc.memory || bc.dilemma) {
        memDil++;
        assert.equal(cc.body, bc.body, `Memory/dilemma body modified: ${bc.id}`);
      }
      if (allowedTargets.has(bc.id)) {
        assert.equal(cc.body, bc.body);
        assert.deepEqual(cc.verdict, bc.verdict);
      } else {
        assert.deepEqual(cc, bc, `Untouched cargo modified: ${bc.id}`);
        untouched++;
      }
    }
    for (const c of runtime.DAYS_DATA[d].cargos) {
      total++;
      if (/-N1$/.test(c.id)) {
        assert.equal(logic.evaluateCargoDisplay(c, 'before').legal, true, `${c.id} must be legal before`);
        assert.equal(logic.evaluateCargoDisplay(c, 'after').legal, true, `${c.id} must be legal after`);
      }
    }
  }
  assert.equal(total, 344);
  assert.equal(untouched, 314);
  assert.equal(memDil, 48);
});

test('late-checks.json covers 21 cargos and brings D11~D30 simple-pass ratio <= 60%', () => {
  const checks = runtime.LATE_CHECKS.checks;
  assert.equal(Object.keys(checks).length, 21);
  const trues = Object.values(checks).filter(c => c.match).length;
  assert.ok(trues >= 9 && trues <= 12, `Expected balanced match/mismatch ratio, got ${trues}/21`);
  for (const id of ['D30-2', 'D30-5', 'D30-7']) {
    assert.equal(checks[id].match, true, `${id} must be a benign check-in card`);
  }
  const hiddenIds = new Set([
    'D2-4', 'D3-3', 'D4-7', 'D6-3', 'D7-6', 'D10-5', 'D12-11', 'D13-10', 'D14-6', 'D15-10',
    'D16-8', 'D17-9', 'D19-4', 'D20-9', 'D21-8', 'D22-3', 'D24-12', 'D25-12', 'D26-11', 'D27-6', 'D29-3'
  ]);
  for (let d = 11; d <= 30; d++) {
    const cargos = runtime.DAYS_DATA[d].cargos;
    const simple = cargos.filter(c =>
      c.verdict?.legal && !c.memory && !c.dilemma && !c.resistance
      && !hiddenIds.has(c.id) && !/-N1$/.test(c.id) && !checks[c.id]
    );
    const ratio = simple.length / cargos.length;
    assert.ok(ratio <= 0.6001, `D${d} simple-pass ratio ${(ratio * 100).toFixed(1)}% exceeds 60%`);
  }
});

test('Tools T01~T13 + A01 unlock cumulatively; D23/D27/D30 restrictions apply accurately', () => {
  runtime.state = createFreshState(28);
  inspection.initDayTools(28, runtime.DAYS_DATA[28], runtime.state);
  assert.deepEqual(
    runtime.state.investigation.unlockedTools.sort(),
    ['A01', 'T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T09', 'T10', 'T11', 'T12', 'T13']
  );

  // D23: T08 banned all day, T10 allowed
  runtime.state = createFreshState(23);
  inspection.initDayTools(23, runtime.DAYS_DATA[23], runtime.state);
  const c23 = runtime.DAYS_DATA[23].cargos.find(c => c.id === 'D23-N1');
  assert.equal(inspection.canUseToolOnCargo('T08', c23, runtime.state).ok, false);
  assert.equal(inspection.canUseToolOnCargo('T10', c23, runtime.state).ok, true);

  // D27: T11 & T13 banned from 10:00 (120m), T12 allowed
  runtime.state = createFreshState(27);
  inspection.initDayTools(27, runtime.DAYS_DATA[27], runtime.state);
  const c27 = runtime.DAYS_DATA[27].cargos.find(c => c.id === 'D27-6');
  runtime.state.clockMins = 119;
  assert.equal(inspection.canUseToolOnCargo('T11', c27, runtime.state).ok, true);
  runtime.state.clockMins = 120;
  assert.equal(inspection.canUseToolOnCargo('T11', c27, runtime.state).ok, false);
  assert.equal(inspection.canUseToolOnCargo('T13', c27, runtime.state).ok, false);
  assert.equal(inspection.canUseToolOnCargo('T12', c27, runtime.state).ok, true);

  // D30: every tool use adds S+2 up to daily cap +15
  runtime.state = createFreshState(30);
  runtime.state.credits = 100;
  inspection.initDayTools(30, runtime.DAYS_DATA[30], runtime.state);
  const c30 = runtime.DAYS_DATA[30].cargos[0];
  for (let i = 0; i < 9; i++) {
    const tId = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T09'][i];
    inspection.beginToolUseOnCargo(tId, c30, { state: runtime.state });
  }
  assert.equal(runtime.state.S, 15, 'D30 S+2 must respect daily cap +15');
  assert.equal(runtime.state.d30ToolUsed, true);
});

test('C06 book cipher, C07 punct morse, and D22 C01 decode accurately', () => {
  const c218 = runtime.DAYS_DATA[21].cargos.find(c => c.id === 'D21-8');
  assert.equal(ciphers.decodeBookCipher(config.BOOK_CIPHER_GUIDE.pages, c218.hiddenLayers[1].cipher.refs), '요양소 기록을 보관한다');
  const c2611 = runtime.DAYS_DATA[26].cargos.find(c => c.id === 'D26-11');
  assert.equal(ciphers.decodePunctMorse(c2611.hiddenLayers[0].encoded), '305');
  const c223 = runtime.DAYS_DATA[22].cargos.find(c => c.id === 'D22-3');
  assert.equal(ciphers.shiftChosung(c223.hiddenLayers[0].encoded, -1), '기록과 조심');
});

test('D29-3 never exposes H_HIDDEN and preserves front memory/dilemma even after reveal', () => {
  runtime.state = createFreshState(29);
  const c293 = runtime.DAYS_DATA[29].cargos.find(c => c.id === 'D29-3');
  inspection.revealHiddenLayer(c293, c293.hiddenLayers[0], runtime.state, 'T10');
  assert.equal(runtime.state.flags['가족진실'], true);
  assert.equal(inspection.hasRevealedHiddenEvidence(c293, runtime.state), false);
  assert.equal(inspection.getRevealedReportableLayer(c293, runtime.state), null);
  assert.equal(c293.memory, true);
  assert.equal(c293.dilemma, '#13');
});

test('Extra endings X1 (6-cond) & X2 (4-cond) ablation, dual unlock, and early-end exclusion', () => {
  const makeBase = () => {
    const s = createFreshState(30);
    s.S = 20;
    s.flags['가족진실'] = true;
    s.flags['조사.D18-N1.ir'] = true;
    s.flags['방화.적발수'] = 2;
    s.flags['사전연락망.신고'] = false;
    s.flags['등불.D8-N1.전달'] = true;
    s.flags['등불.D9-N1.전달'] = true;
    s.flags['등불.D26-N1.전달'] = true;
    s.flags['조사.D20-N1.handwriting'] = true;
    s.flags['등불.체포'] = false;
    return s;
  };
  const both = logic.evaluateExtraEndings(makeBase(), 'B');
  assert.deepEqual(both.unlocked, ['X1', 'X2']);
  assert.equal(logic.evaluateExtraEndings(makeBase(), 'D').x1, true);
  assert.equal(logic.evaluateExtraEndings(makeBase(), 'A').x1, false);
  assert.equal(logic.evaluateExtraEndings(makeBase(), 'C').x1, false);
  assert.equal(logic.evaluateExtraEndings(makeBase(), null).unlocked.length, 0);

  // X1 single-condition ablations
  for (const mutate of [
    s => { s.flags['가족진실'] = false; },
    s => { s.flags['조사.D18-N1.ir'] = false; },
    s => { s.flags['방화.적발수'] = 1; },
    s => { s.flags['사전연락망.신고'] = true; },
    s => { s.S = 70; }
  ]) {
    const st = makeBase();
    mutate(st);
    assert.equal(logic.evaluateExtraEndings(st, 'B').x1, false);
  }
  // X2 single-condition ablations
  for (const mutate of [
    s => { s.flags['등불.D8-N1.전달'] = false; s.flags['등불.D9-N1.전달'] = false; },
    s => { s.flags['조사.D20-N1.handwriting'] = false; },
    s => { s.flags['등불.D26-N1.전달'] = false; },
    s => { s.flags['등불.체포'] = true; }
  ]) {
    const st = makeBase();
    mutate(st);
    assert.equal(logic.evaluateExtraEndings(st, 'B').x2, false);
  }
  // D30 morning summary never leaks undiscovered D29 back truth
  const noLeak = logic.buildD30TrackingSummary({});
  assert.ok(!noLeak.includes('오민재') && !noLeak.includes('도망'));
});

test('Base 20 endings regression unchanged', () => {
  runtime.state = applyJumpPreset(createFreshState(30), 30);
  runtime.state.S = 10;
  assert.equal(logic.resolveEndingDecision('B').id, 'B1');
  assert.equal(logic.resolveEndingDecision('D').id, 'D1');
  runtime.state.S = 80;
  assert.equal(logic.resolveEndingDecision('B').id, 'B5');
  assert.equal(config.ENDINGS_CATALOG.length, 22);
});

test('Chemistry economy, voucher fallback, winter goal & difficulty rules', () => {
  // Normal: UV 3, voucher allowed; Story: UV 4; Strict: UV 3, no voucher
  const sStory = createFreshState(3); sStory.difficulty = 'story';
  assert.equal(logic.getUvDailyUses(sStory), 4);
  const sStrict = createFreshState(25); sStrict.difficulty = 'strict';
  assert.equal(logic.getUvDailyUses(sStrict), 3);
  assert.equal(logic.isEmergencyVoucherAllowed(sStrict), false);
  assert.equal(logic.canChangeDifficultyInCampaign('story', 'normal'), false);
  assert.equal(logic.canChangeDifficultyInCampaign('strict', 'normal'), true);

  // Voucher lets T11 run at 0 credits without going negative
  const sv = createFreshState(25);
  sv.credits = 2;
  inspection.initDayTools(25, runtime.DAYS_DATA[25], sv);
  sv.investigation.emergencyVoucherAvailable = true;
  const c25 = runtime.DAYS_DATA[25].cargos.find(c => c.id === 'D25-12');
  const r = inspection.beginToolUseOnCargo('T11', c25, { state: sv });
  assert.equal(r.ok, true);
  assert.equal(sv.credits, 2);
  assert.equal(sv.investigation.emergencyVoucherAvailable, false);

  // Winter goal helper
  assert.equal(logic.didPayAllRequiredToday({ rentCost: 30, foodCost: 15, heatCost: 10, medCost: 20 }, { payRent: true, payFood: true, payHeat: true, payMed: true }), true);
  assert.equal(logic.didPayAllRequiredToday({ rentCost: 30, foodCost: 15, heatCost: 10, medCost: 20 }, { payRent: true, payFood: true, payHeat: true, payMed: false }), false);
  assert.ok(logic.getWinterMilestoneLine(10, 10).includes('10/30'));
  assert.ok(logic.getWinterMilestoneLine(30, 30).includes('완수'));
});

test('30 Achievements catalog & isolated persistent storage work correctly', () => {
  localStorage.clear();
  assert.equal(config.ACHIEVEMENTS_CATALOG.length, 30);
  achievements.recordDraggedStamp('pass');
  achievements.recordDraggedStamp('deny');
  achievements.recordDraggedStamp('edit');
  assert.equal(achievements.getUnlockedAchievementCount(), 0);
  achievements.recordDraggedStamp('redact');
  assert.equal(achievements.getUnlockedAchievementCount(), 1);
  assert.equal(achievements.loadAchievements().unlocked.A02 !== undefined, true);
  for (const c of ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07']) {
    achievements.recordDecodedCipher(c);
  }
  assert.equal(achievements.loadAchievements().unlocked.A20 !== undefined, true);
  assert.equal(localStorage.getItem(config.STORAGE_KEYS.SAVE), null, 'Achievements must not touch campaign save');
});

test('All 28 portraits x 3 moods (84 WebP) exist, 아이->citizen_6, all citizen shares <= 15%', () => {
  const keys = Object.keys(config.PORTRAIT_EXPRESSIONS);
  assert.equal(keys.length, 28);
  for (const k of keys) {
    for (const mood of ['normal', 'relieved', 'angry']) {
      const rel = config.PORTRAIT_EXPRESSIONS[k][mood];
      assert.ok(fs.existsSync(path.join(root, rel)), `Missing portrait: ${rel}`);
    }
  }
  const s19 = createFreshState(19);
  const c194 = runtime.DAYS_DATA[19].cargos.find(c => c.id === 'D19-4');
  assert.equal(logic.getCargoPortraitKey(c194, s19, null), 'citizen_6', '제3구역 아이 must map to citizen_6');

  const s = createFreshState(1);
  const counts = {};
  let prev = null;
  let totalAll = 0;
  for (let d = 1; d <= 30; d++) {
    s.day = d;
    for (const c of runtime.DAYS_DATA[d].cargos) {
      totalAll++;
      const k = logic.getCargoPortraitKey(c, s, prev);
      counts[k] = (counts[k] || 0) + 1;
      if ((c.charId || 'citizen') === 'citizen' && d !== 3 && prev && config.CITIZEN_PORTRAIT_KEYS.includes(prev)) {
        assert.notEqual(k, prev, `Adjacent duplicate citizen portrait at D${d} ${c.id}: ${k}`);
      }
      prev = k;
    }
  }
  for (const ck of config.CITIZEN_PORTRAIT_KEYS) {
    const share = (counts[ck] || 0) / totalAll;
    assert.ok(share <= 0.15, `Citizen portrait ${ck} share ${(share * 100).toFixed(1)}% exceeds 15%`);
  }
});

test('All 38 SFX WAV assets exist and Stage 3 SFX methods are Node-safe', () => {
  const wavs = fs.readdirSync(path.join(root, 'assets/sfx')).filter(f => f.endsWith('.wav'));
  assert.equal(wavs.length, 38, `Expected 38 WAV files, got ${wavs.length}`);
  SFX.preloadStage3();
  SFX.backlightSwitch();
  SFX.pencilRub();
  SFX.paperTear();
  SFX.luminolSpray();
  SFX.lampOff();
  SFX.mirrorPlace();
  SFX.scaleClink();
  SFX.steamHiss();
  SFX.stopAmbience();
});

test('resetDayState clears chemSpentToday & dayTornCount while preserving campaign counters', () => {
  runtime.state = createFreshState(26);
  runtime.state.investigation.chemSpentToday = 12;
  runtime.state.investigation.toolsUsedInCampaign = ['T01', 'T11'];
  runtime.state.investigation.campaignDamageCount = 1;
  runtime.state.dayTornCount = 2;
  resetDayState(27);
  assert.equal(runtime.state.investigation.chemSpentToday, 0);
  assert.equal(runtime.state.dayTornCount, 0);
  assert.deepEqual(runtime.state.investigation.toolsUsedInCampaign, ['T01', 'T11']);
  assert.equal(runtime.state.investigation.campaignDamageCount, 1);
});

test('D24 arson -> D25 morning headline and D28 arson -> D29 morning headline', () => {
  const c24 = runtime.DAYS_DATA[24].cargos.find(c => c.id === 'D24-12');
  const s24 = createFreshState(24);
  inspection.applyHiddenLayerOutcome(c24, 'delivered', s24);
  assert.equal(logic.getNextMorningNews(25, s24.flags), '제7창구 서류함 화재, 전임자 서류 일부 소실');
  const c28 = runtime.DAYS_DATA[28].cargos.find(c => c.id === 'D28-N1');
  const s28 = createFreshState(28);
  inspection.revealHiddenLayer(c28, c28.hiddenLayers[0], s28, 'T13');
  inspection.applyHiddenLayerOutcome(c28, 'seized', s28);
  assert.equal(s28.flags['방화.적발수'], 1, 'D28 dual arson layers must increment 방화.적발수 only once');
  assert.equal(logic.getNextMorningNews(29, s28.flags), '방화 용의자 차무경 체포');
});

test('A09 unlocks only when D15 bait cargo (D15-4) is denied, never on D15-3', () => {
  localStorage.clear();
  const s = createFreshState(15);
  const d15_3 = runtime.DAYS_DATA[15].cargos.find(c => c.id === 'D15-3');
  const d15_4 = runtime.DAYS_DATA[15].cargos.find(c => c.id === 'D15-4');
  assert.ok(d15_3 && !d15_3.bait);
  assert.ok(d15_4 && d15_4.bait);
  assert.deepEqual(achievements.evaluateAchievements('cargo', { state: s, cargo: d15_3, action: 'PASS' }), []);
  assert.deepEqual(achievements.evaluateAchievements('cargo', { state: s, cargo: d15_3, action: 'DENY' }), []);
  assert.deepEqual(achievements.evaluateAchievements('cargo', { state: s, cargo: d15_4, action: 'PASS' }), []);
  assert.ok(achievements.evaluateAchievements('cargo', { state: s, cargo: d15_4, action: 'DENY' }).includes('A09'));
});

test('D30 finalizeD30Settlement counts day 30 toward winterGoalDays (A13) & tracks unpaid med (A12) idempotently', () => {
  localStorage.clear();
  const s = createFreshState(30);
  s.credits = 200;
  s.winterGoalDays = 29;
  s.medEverMissed = false;
  s.dayProcessed = 8;
  const sum1 = dayCycle.finalizeD30Settlement(s);
  assert.ok(sum1 && sum1.paid.rent && sum1.paid.food && sum1.paid.heat && sum1.paid.med);
  assert.equal(s.winterGoalDays, 30);
  assert.equal(s.medEverMissed, false);
  const creditsAfterFirst = s.credits;
  // Idempotent on second call
  dayCycle.finalizeD30Settlement(s);
  assert.equal(s.winterGoalDays, 30);
  assert.equal(s.credits, creditsAfterFirst);
  const unlocked = achievements.evaluateAchievements('ending', { state: s, badge: 'B1', isFinalDecision: true });
  assert.ok(unlocked.includes('A13'), 'A13 winter goal must unlock on D30 completion');
  assert.ok(unlocked.includes('A12'), 'A12 med achievement must unlock when D30 med is paid');

  // Unpaid D30 medicine must mark medEverMissed and block A12 & 30th winter day
  localStorage.clear();
  const sPoor = createFreshState(30);
  sPoor.credits = 0;
  sPoor.winterGoalDays = 29;
  sPoor.medEverMissed = false;
  sPoor.dayProcessed = 0;
  const sumPoor = dayCycle.finalizeD30Settlement(sPoor);
  assert.equal(sumPoor.paid.med, false);
  assert.equal(sPoor.winterGoalDays, 29);
  assert.equal(sPoor.medEverMissed, true);
  const unlockedPoor = achievements.evaluateAchievements('ending', { state: sPoor, badge: 'B2', isFinalDecision: true });
  assert.ok(!unlockedPoor.includes('A12'), 'A12 must not unlock when D30 med was unpaid');
  assert.ok(!unlockedPoor.includes('A13'), 'A13 must not unlock when D30 bills were unpaid');
});

test('registerAchievementBackend syncs existing unlocks and forwards new unlocks cleanly', () => {
  localStorage.clear();
  achievements.unlockAchievement('A01');
  const synced = [];
  const forwarded = [];
  achievements.registerAchievementBackend({
    syncAll: ids => synced.push(...ids),
    unlock: id => forwarded.push(id)
  });
  assert.deepEqual(synced, ['A01']);
  achievements.unlockAchievement('A08');
  assert.deepEqual(forwarded, ['A08']);
  // Duplicate unlock must not re-fire backend
  achievements.unlockAchievement('A08');
  assert.deepEqual(forwarded, ['A08']);
  achievements.registerAchievementBackend(null);
});

test('Steam desktop wrapper achievement map matches all 30 ACHIEVEMENTS_CATALOG entries 1-to-1', () => {
  const mapData = JSON.parse(fs.readFileSync(path.join(root, 'desktop/steam-achievements-map.json'), 'utf8'));
  const entries = mapData.achievements || [];
  assert.equal(entries.length, config.ACHIEVEMENTS_CATALOG.length);
  const apiNames = new Set();
  for (const cat of config.ACHIEVEMENTS_CATALOG) {
    const m = entries.find(e => e.id === cat.id);
    assert.ok(m, `Missing Steam mapping for ${cat.id}`);
    assert.equal(m.hidden, cat.hidden, `Hidden flag mismatch for ${cat.id}`);
    assert.ok(/^ACH_\d{2}_[A-Z0-9_]+$/.test(m.steamApiName), `Invalid Steam API name: ${m.steamApiName}`);
    assert.ok(!apiNames.has(m.steamApiName), `Duplicate Steam API name: ${m.steamApiName}`);
    apiNames.add(m.steamApiName);
  }
  const mainSrc = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  assert.ok(mainSrc.includes('registerAchievementBackend(window.wordCustomsSteam)'), 'main.js must auto-register window.wordCustomsSteam');
});

test('UI localization catalog has 100% ko-KR/en-US key & placeholder parity and valid DOM bindings', () => {
  const uiI18n = require(path.join(root, 'stages/locales/ui-strings.js'));
  const koKeys = Object.keys(uiI18n.UI_STRINGS['ko-KR']).sort();
  const enKeys = Object.keys(uiI18n.UI_STRINGS['en-US']).sort();
  assert.deepEqual(enKeys, koKeys, 'en-US keys must match ko-KR keys 1-to-1');
  for (const k of koKeys) {
    const koPh = (uiI18n.UI_STRINGS['ko-KR'][k].match(/\{[a-zA-Z0-9_]+\}/g) || []).sort();
    const enPh = (uiI18n.UI_STRINGS['en-US'][k].match(/\{[a-zA-Z0-9_]+\}/g) || []).sort();
    assert.deepEqual(enPh, koPh, `Placeholder mismatch for key ${k}`);
  }
  assert.equal(uiI18n.translateUi('en-US', 'title.achievements', { count: 7 }), 'Achievements (7/30)');
  assert.equal(uiI18n.translateUi('ko-KR', 'title.achievements', { count: 7 }), '업적 (7/30)');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const b of uiI18n.DOM_TEXT_BINDINGS) {
    assert.ok(html.includes(`id="${b.id}"`), `Missing DOM binding id="${b.id}" in index.html`);
    assert.ok(uiI18n.UI_STRINGS['ko-KR'][b.key], `Missing ko-KR key ${b.key}`);
    assert.ok(uiI18n.UI_STRINGS['en-US'][b.key], `Missing en-US key ${b.key}`);
  }
  assert.equal(createFreshState(1).settings.locale, 'ko-KR');
});

test('en-US LocaleAdapter exposes working NLP & masking methods alongside ko-KR', () => {
  const localeApi = require(path.join(root, 'stages/locales/adapter.js'));
  const enMod = require(path.join(root, 'stages/locales/en-US.js'));
  const en = enMod.createEnAdapter(localeApi);
  assert.equal(en.id, 'en-US');
  assert.equal(en.lemmatize('freely'), 'free');
  assert.equal(en.lemmatize('loved'), 'love');
  assert.equal(en.lemmatize('dreaming'), 'dream');
  assert.equal(en.isValidWord('autonomy'), true);
  assert.equal(en.isValidWord('123'), false);
  assert.equal(en.matchMaskedTerm('F.R.E.E.', 16), 'free');
  assert.equal(en.matchMaskedTerm('F.R.E.E.', 10), null);
  assert.equal(en.adaptSurface('"Freedom."', 'autonomy'), '"Autonomy."');
  assert.equal(en.lookupOpenSynO('free', 'free', 'autonomy'), 64);
  assert.equal(typeof en.checkSafeSense, 'function');
  assert.ok(Array.isArray(en.senseTerms.free) && en.senseTerms.free.includes('no-cost'));
});

test('English demo packs (D01~D03) match ko-KR structure 1-to-1 and CI/Desktop workflows are configured', () => {
  for (const fn of ['D01.json', 'D02.json', 'D03.json']) {
    const koDay = JSON.parse(fs.readFileSync(path.join(root, 'stages/days', fn), 'utf8'));
    const enDay = JSON.parse(fs.readFileSync(path.join(root, 'stages/days-en', fn), 'utf8'));
    assert.equal(enDay.day, koDay.day, `${fn} day mismatch`);
    assert.equal(enDay.shiftEnd, koDay.shiftEnd, `${fn} shiftEnd mismatch`);
    assert.equal(enDay.queueCount, koDay.queueCount, `${fn} queueCount mismatch`);
    assert.deepEqual(enDay.toolsUnlocked || [], koDay.toolsUnlocked || [], `${fn} toolsUnlocked mismatch`);
    assert.equal(enDay.cargos.length, koDay.cargos.length, `${fn} cargo count mismatch`);
    for (let i = 0; i < koDay.cargos.length; i++) {
      const kc = koDay.cargos[i];
      const ec = enDay.cargos[i];
      assert.equal(ec.id, kc.id);
      assert.deepEqual(ec.verdict, kc.verdict);
      assert.deepEqual(ec.expect, kc.expect);
      assert.deepEqual(ec.stats, kc.stats);
      assert.deepEqual(ec.setFlags || null, kc.setFlags || null);
      assert.equal((ec.hiddenLayers || []).length, (kc.hiddenLayers || []).length);
      assert.equal((ec.toolTriggers || []).length, (kc.toolTriggers || []).length);
      for (let h = 0; h < (kc.hiddenLayers || []).length; h++) {
        assert.equal(ec.hiddenLayers[h].id, kc.hiddenLayers[h].id);
        assert.deepEqual(ec.hiddenLayers[h].onRevealFlags || {}, kc.hiddenLayers[h].onRevealFlags || {});
      }
      for (const v of ec.violations || []) {
        assert.ok(ec.body.includes(v.word), `Violation word "${v.word}" missing from body of ${ec.id}`);
      }
    }
  }
  const ciYml = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
  assert.ok(ciYml.includes('npm test') && ciYml.includes('npm run sim:balance'), 'CI workflow must run npm test and sim:balance');
  const relYml = fs.readFileSync(path.join(root, '.github/workflows/desktop-release.yml'), 'utf8');
  assert.ok(relYml.includes('dist:linux') && relYml.includes('dist:win') && relYml.includes('dist:mac'), 'Desktop release workflow must target linux/win/mac');
});

test('GDD v5 remaining 5 polish gaps: shake/audio UI, D19 14:00 candle cutoff, tool drag-drop, paper push-deliver', async () => {
  const { SFX } = await imp('js/sfx.js');
  const { createFreshState } = await imp('js/state.js');
  const { abortRestrictedActiveTools, _setActiveToolForTest } = await imp('js/inspection.js');

  // 1 & 2. Settings defaults + SFX.setVolumes() clamping + index.html & main.js bindings
  const fresh = createFreshState();
  assert.equal(fresh.settings.reduceShake, false);
  assert.equal(fresh.settings.sfxVolume, 0.9);
  assert.equal(fresh.settings.ambienceVolume, 0.65);
  assert.equal(typeof SFX.setVolumes, 'function');
  SFX.setVolumes(1.5, -0.2);
  SFX.setVolumes(0.75, 0.4);

  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.includes('id="opt-reduce-shake"'), 'Missing #opt-reduce-shake in index.html');
  assert.ok(html.includes('id="opt-sfx-vol"'), 'Missing #opt-sfx-vol in index.html');
  assert.ok(html.includes('id="opt-amb-vol"'), 'Missing #opt-amb-vol in index.html');
  assert.ok(html.split('\n').length < 500, 'index.html must stay under 500 lines');

  const mainSrc = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  assert.ok(mainSrc.includes('opt-reduce-shake') && mainSrc.includes('opt-sfx-vol') && mainSrc.includes('opt-amb-vol'), 'main.js must bind shake & audio controls');

  // 3. D19 14:00 (clockMins=360) immediate no-damage T05 candle cutoff
  const d19 = JSON.parse(fs.readFileSync(path.join(root, 'stages/days/D19.json'), 'utf8'));
  _setActiveToolForTest('T05');
  assert.equal(abortRestrictedActiveTools(d19, 300), false, 'Before 14:00 T05 must remain active');
  assert.equal(abortRestrictedActiveTools(d19, 360), true, 'At 14:00 (360m) T05 must immediately abort');
  assert.equal(abortRestrictedActiveTools(d19, 365), false, 'After aborting, no tool remains active');

  // 4 & 5. Tool drag-and-drop ghost & stamped paper push-to-window delivery
  const inspSrc = fs.readFileSync(path.join(root, 'js/inspection.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const workSrc = fs.readFileSync(path.join(root, 'js/work.js'), 'utf8');
  assert.ok(inspSrc.includes('tool-drag-ghost') && cssSrc.includes('.tool-drag-ghost'), 'Tool tray drag ghost must be implemented');
  assert.ok(workSrc.includes('dy <= -48') && workSrc.includes('if (s.stamped) bindPaperSwipeDelivery()'), 'Stamped paper upward push delivery must be enabled for all days');
});

test('Phase 1 UX/UI Overhaul: sans-serif UI font, readability floor, contrast, 4-section settings, ARIA & focus-visible', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.split('\n').length < 500, 'index.html must remain strictly under 500 lines');
  assert.ok(html.includes('role="status" aria-live="polite"'), 'Toast container must expose aria-live');
  assert.equal((html.match(/role="dialog" aria-modal="true"/g) || []).length, 6, 'All 6 modals must have dialog ARIA attributes');
  assert.equal((html.match(/class="settings-group"/g) || []).length, 4, 'Settings modal must be organized into 4 sections');
  assert.ok(!html.includes('color:#4A5A68'), 'Low-contrast #4A5A68 inline clock-end text must be upgraded');

  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.ok(css.includes("--font-ui: 'Pretendard'") && css.includes('sans-serif;'), 'UI font must use legible sans-serif');
  assert.ok(css.includes(':focus-visible'), 'Global :focus-visible keyboard ring must exist');
  assert.ok(css.includes('safe-area-inset'), 'Mobile safe-area-inset padding must exist');
  assert.ok(css.includes('font-variant-numeric: tabular-nums'), 'Numeric HUD elements must use tabular-nums');
  assert.ok(css.includes('.settings-group-title'), 'Settings section styles must exist');
});

test('Phase 2 First-Time Onboarding Guide System: 33 elements catalog, deduplication, reset & DOM hooks', async () => {
  const { ONBOARDING_GUIDES, triggerFirstTimeGuide, resetAllGuides } = await imp('js/ui-hud.js');
  const keys = Object.keys(ONBOARDING_GUIDES);
  assert.equal(keys.length, 33, `Expected 33 first-time guides, got ${keys.length}`);

  const required = [
    'tool_T01','tool_T02','tool_T03','tool_T04','tool_T05','tool_T06','tool_T07',
    'tool_T08','tool_T09','tool_T10','tool_T11','tool_T12','tool_T13','tool_A01',
    'cipher_C01','cipher_C02','cipher_RULER','cipher_C04','cipher_C05','cipher_C06','cipher_C07',
    'ux_push_deliver','ux_tool_drag','ux_hidden_report','ux_redact','ux_sticky','ux_question',
    'ev_breakdown','ev_inspector','ev_surge','ev_late_check','ev_chem_economy','ev_settlement'
  ];
  for (const k of required) {
    assert.ok(ONBOARDING_GUIDES[k], `Missing onboarding guide: ${k}`);
    assert.ok(ONBOARDING_GUIDES[k].title && ONBOARDING_GUIDES[k].what && ONBOARDING_GUIDES[k].how && ONBOARDING_GUIDES[k].caution);
  }

  resetAllGuides();
  assert.equal(triggerFirstTimeGuide('tool_T02'), true, 'First trigger must return true');
  assert.equal(triggerFirstTimeGuide('tool_T02'), false, 'Duplicate trigger must be suppressed');
  resetAllGuides();
  assert.equal(triggerFirstTimeGuide('tool_T02'), true, 'After reset, trigger must fire again');

  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.split('\n').length < 500, 'index.html must remain < 500 lines');
  assert.ok(html.includes('id="btn-hud-guide"') && html.includes('id="btn-reset-guides"'), 'Guide index and reset buttons must exist in index.html');
});

test('Phase 3 UX/UI Polish: step Primary CTA, rulebook NEW/개정 pinning, title hierarchy, modal focus trap & LIFO ESC', async () => {
  const { initModalFocusAndEsc, closeTopmostOverlay } = await imp('js/ui-hud.js');
  assert.equal(typeof initModalFocusAndEsc, 'function');
  assert.equal(typeof closeTopmostOverlay, 'function');
  // Node-safe execution without browser DOM
  initModalFocusAndEsc();
  assert.equal(closeTopmostOverlay(), false);

  const hudSrc = fs.readFileSync(path.join(root, 'js/ui-hud.js'), 'utf8');
  assert.ok(hudSrc.includes('workEl.dataset.step = step'), 'Work screen must expose data-step CTA state');
  assert.ok(hudSrc.includes('rb-new-tag') && hudSrc.includes('rb-rev-tag'), 'Rulebook must render NEW and 개정 badges');

  const mainSrc = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  assert.ok(mainSrc.includes('initModalFocusAndEsc()') && mainSrc.includes('closeTopmostOverlay()'), 'main.js must wire modal focus trap and LIFO ESC');

  const cssSrc = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.ok(cssSrc.includes('data-step="deliver-paper"') && cssSrc.includes('.rb-card-new') && cssSrc.includes('.title-actions #btn-start-new'), 'Phase 3 CSS rules must be present');
});

test('Full Asset Diegetic Booth #7 UI overhaul: all 22 WebP assets exist and are wired cleanly', () => {
  const expectedAssets = [
    'booth_stage.webp','bell.webp','meter_body.webp','pinboard.webp','rulebook_binder.webp',
    'stamp_pass.webp','stamp_deny.webp','stamp_edit.webp','stamp_redact.webp',
    'wall_clock.webp','flip_board.webp','inkpad.webp','sticky_note.webp','envelope.webp',
    'tool_t01.webp','tool_t02.webp','tool_t03.webp','tool_t05.webp',
    'tool_t06.webp','tool_t07.webp','tool_t08.webp','tool_t09.webp'
  ];
  for (const fn of expectedAssets) {
    const p = path.join(root, 'assets/ui', fn);
    assert.ok(fs.existsSync(p), `Missing UI WebP asset: assets/ui/${fn}`);
    assert.ok(fs.statSync(p).size > 2000, `UI asset too small / corrupt: ${fn}`);
  }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.split('\n').length < 500, 'index.html must remain strictly under 500 lines');
  assert.ok(html.includes('assets/ui/bell.webp') && html.includes('assets/ui/stamp_pass.webp') && html.includes('assets/ui/stamp_redact.webp'));
  const insp = fs.readFileSync(path.join(root, 'js/inspection.js'), 'utf8');
  assert.ok(insp.includes('assets/ui/tool_t01.webp') && insp.includes('assets/ui/tool_t09.webp'));
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.ok(css.includes('assets/ui/booth_stage.webp') && css.includes('assets/ui/pinboard.webp') && css.includes('assets/ui/meter_body.webp'));
});

test('Pinboard Today Summary Board default & Leather Rulebook Binder toggle ([R])', async () => {
  const { toggleRulebookDetail } = await imp('js/ui-hud.js');
  const { runtime } = await imp('js/state.js');
  assert.equal(typeof toggleRulebookDetail, 'function');
  runtime.state.rbDetailOpen = false;
  assert.equal(toggleRulebookDetail(true), true);
  assert.equal(toggleRulebookDetail(false), false);

  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.split('\n').length < 500, 'index.html must stay < 500 lines');
  assert.ok(html.includes('id="btn-rb-binder-toggle"') && html.includes('assets/ui/rulebook_binder.webp'));

  const hud = fs.readFileSync(path.join(root, 'js/ui-hud.js'), 'utf8');
  assert.ok(hud.includes('renderRulebookSummaryBoard') && hud.includes('pinboard-cards'));
  const main = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  assert.ok(main.includes('toggleRulebookDetail'));
});

console.log(`\nALL ${passed} STAGE 3 OVERHAUL TESTS PASSED!`);

test('2087 Booth #7 16:9 Unified Spatial Stage Overhaul', () => {
  const stagePath = path.join(root, 'assets', 'ui', 'booth_2087_empty.webp');
  assert.ok(fs.existsSync(stagePath) && fs.statSync(stagePath).size > 50000, 'booth_2087_empty.webp missing');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css', 'styles.css'), 'utf8');
  assert.ok(html.includes('id="booth-stage"') && html.includes('booth-stage-16x9'), '16:9 stage wrapper missing');
  assert.ok(!html.includes('viewBox="0 0 74 52"'), 'duplicate inline bell SVG should be removed');
  assert.ok(css.includes('assets/ui/booth_2087_empty.webp'), '2087 stage backdrop missing in CSS');
  assert.ok(css.includes('#screen-work #booth-stage.booth-stage-16x9'), '16:9 stage CSS rule missing');
  assert.ok(css.includes('#screen-work #btn-meter-drawer'), 'NULL analyzer hotspot missing');
  assert.ok(css.includes('#screen-work #rulebook-col.pinboard-mode .rb-mode-bar'), 'leather book shelf hotspot missing');
});

test('Milestone 1 Diegetic Asset Overhaul: 3-layer stage, 14 tools, keepsakes, frames, seals & zero emoji', () => {
  const assets = [
    'stage_exterior_2087.webp', 'stage_booth_interior.webp', 'stage_window_glass.webp',
    'tool_t01.webp', 'tool_t02.webp', 'tool_t03.webp', 'tool_t04.webp', 'tool_t05.webp',
    'tool_t06.webp', 'tool_t07.webp', 'tool_t08.webp', 'tool_t09.webp', 'tool_a01.webp',
    'tool_t10.webp', 'tool_t11.webp', 'tool_t12.webp', 'tool_t13.webp',
    'keepsake_radio.webp', 'keepsake_notebook.webp', 'keepsake_tea.webp',
    'terminal_frame.webp', 'stamp_dock_4slot.webp', 'toolbox_drawer.webp',
    'rulebook_open_spread.webp', 'meter_panel_expanded.webp',
    'paper_postcard.webp', 'paper_form87.webp', 'speech_slip.webp', 'pin_memo_card.webp',
    'newspaper_header.webp', 'title_dossier.webp', 'settlement_ledger.webp', 'modal_dossier_frame.webp',
    'btn_brass_plate.webp', 'btn_green_enamel.webp', 'btn_red_enamel.webp',
    'stamp_seal_pass.webp', 'stamp_seal_deny.webp', 'stamp_seal_edit.webp', 'stamp_seal_redact.webp'
  ];
  for (const fn of assets) {
    const p = path.join(root, 'assets/ui', fn);
    assert.ok(fs.existsSync(p), `Missing M1 asset: assets/ui/${fn}`);
    assert.ok(fs.statSync(p).size > 2000, `M1 asset too small: ${fn}`);
  }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.split('\n').length < 500, 'index.html must stay under 500 lines');
  assert.ok(html.includes('css/game-ui.css'), 'index.html must load css/game-ui.css');
  assert.ok(html.includes('stage-booth-interior-overlay') && html.includes('stage-exterior-layer'), '3-layer stage markup missing');
  const insp = fs.readFileSync(path.join(root, 'js/inspection.js'), 'utf8');
  for (const tid of ['t01','t02','t03','t04','t05','t06','t07','t08','t09','a01','t10','t11','t12','t13']) {
    assert.ok(insp.includes(`assets/ui/tool_${tid}.webp`), `Missing tool sprite mapping for ${tid}`);
  }
  assert.ok(!/[🔍✒🕯📖📏♨💡💨✎💧🪞⚖]/u.test(insp), 'Tool emoji fallback must be removed from js/inspection.js');
});

test('5-Zone 2080s Overhaul & Multi-Page Letter Flipping', async () => {
  const { paginateCargoBody } = await imp('js/work.js');
  assert.equal(typeof paginateCargoBody, 'function', 'paginateCargoBody must be exported');

  // 1) Short cargo stays 1 page
  const shortRes = paginateCargoBody({ id: 'SHORT', body: '제주에 와 보니 바람이 자유롭다. 사랑하는 사람과 다음엔 같이 오자.' });
  assert.equal(shortRes.length, 1, 'Short cargo must remain 1 page');

  // 2) R11 4-line poems stay 1 page unbroken
  for (const fn of ['D12.json', 'D23.json', 'D03.json', 'D29.json']) {
    const dayObj = JSON.parse(fs.readFileSync(path.join(root, 'stages/days', fn), 'utf8'));
    for (const cid of ['D12-3', 'D23-2']) {
      const c = (dayObj.cargos || []).find(x => x.id === cid);
      if (c) assert.equal(paginateCargoBody(c).length, 1, `${cid} 4-line cargo must stay 1 page`);
    }
    for (const cid of ['D3-5', 'D29-3']) {
      const c = (dayObj.cargos || []).find(x => x.id === cid);
      if (c) {
        const pgs = paginateCargoBody(c);
        assert.ok(pgs.length >= 2, `${cid} long letter must split into >= 2 pages, got ${pgs.length}`);
        const tids = pgs.flatMap(p => p.tokens.filter(t => !t.isSpace).map(t => t.tid));
        const expectedTotal = String(c.body).split(/\s+/).filter(Boolean).length;
        assert.equal(tids.length, expectedTotal, `${cid} total non-space tokens must match`);
        for (let i = 0; i < tids.length; i++) {
          assert.equal(tids[i], i, `${cid} global tid must be contiguous at ${i}`);
        }
      }
    }
  }

  // 3) Assets, HTML line limit, lamp bar, CSS docked meter & pager rules
  const shellPath = path.join(root, 'assets/ui/console_meter_shell.webp');
  assert.ok(fs.existsSync(shellPath) && fs.statSync(shellPath).size > 2000, 'console_meter_shell.webp missing');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.split('\n').length < 500, `index.html must stay < 500 lines (got ${html.split('\n').length})`);
  assert.ok(html.includes('id="pilot-lamp-bar"') && html.includes('id="lamp-insp"'), 'Pilot lamp bar markup missing');
  const css = fs.readFileSync(path.join(root, 'css/game-ui.css'), 'utf8');
  assert.ok(css.includes('console_meter_shell.webp') && css.includes('.paper-pager') && css.includes('.pilot-lamp-bar'), '5-Zone CSS rules missing');
});
