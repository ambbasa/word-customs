#!/usr/bin/env node
/**
 * 30-Day Campaign Economy, Suspicion & Winter-Goal Balance Simulator (GDD v5)
 * Uses live game modules (config.js, state.js, logic.js, stages/days/D01~D30.json).
 *
 * Usage:
 *   node scripts/sim-balance.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

if (typeof localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
    clear: () => store.clear()
  };
}

const LEX = require(path.join(root, 'stages/tools/lexicon.js'));
const ENGINE = require(path.join(root, 'stages/tools/engine.js'));
const LOCALE_API = require(path.join(root, 'stages/locales/adapter.js'));
require(path.join(root, 'stages/locales/ko-KR.js')).createKoAdapter(LEX, ENGINE, LOCALE_API);

const { GAME_CONFIG, INSPECTION_TOOLS } = await import('../js/config.js');
const { runtime, createFreshState, resetDayState } = await import('../js/state.js');
const logic = await import('../js/logic.js');

runtime.LEX = LEX;
runtime.ENGINE = ENGINE;
runtime.LOCALE_API = LOCALE_API;
runtime.LOCALE = LOCALE_API.getLocale('ko-KR');
for (let d = 1; d <= 30; d++) {
  runtime.DAYS_DATA[d] = JSON.parse(
    fs.readFileSync(path.join(root, 'stages/days', `D${String(d).padStart(2, '0')}.json`), 'utf8')
  );
}

function simulateProfile(profile) {
  localStorage.clear();
  const s = createFreshState(1);
  s.settings.difficulty = profile.difficulty || 'normal';
  runtime.state = s;

  let minCredits = s.credits;
  let minCreditsDay = 1;
  let totalIncome = 0;
  let totalLivingCost = 0;
  let totalChemSpent = 0;
  let totalUpgrades = 0;
  let vouchersUsed = 0;
  let unpaidDays = [];
  let firedDay = null;

  for (let d = 1; d <= 30; d++) {
    if (d > 1) resetDayState(d);
    const dayData = runtime.DAYS_DATA[d];
    const cargos = dayData.cargos || [];

    // Chem spending (Luminol D25+, Iodine D28+; D27 chem banned after 10:00)
    let chemToday = 0;
    const spendChem = (cost) => {
      if (s.credits >= cost) {
        s.credits -= cost;
        chemToday += cost;
        totalChemSpent += cost;
      } else if (profile.difficulty !== 'strict' && !s.investigation.emergencyVoucherGranted) {
        s.investigation.emergencyVoucherGranted = true;
        vouchersUsed++;
      }
    };

    if (profile.chemMode === 'core') {
      if (d === 25) spendChem(INSPECTION_TOOLS.T11.creditCost);
      if (d === 28) spendChem(INSPECTION_TOOLS.T13.creditCost);
    } else if (profile.chemMode === 'max') {
      if (d >= 25 && d !== 27) {
        spendChem(INSPECTION_TOOLS.T11.creditCost);
        spendChem(INSPECTION_TOOLS.T11.creditCost);
      }
      if (d >= 28) {
        spendChem(INSPECTION_TOOLS.T13.creditCost);
        spendChem(INSPECTION_TOOLS.T13.creditCost);
      }
    }
    s.investigation.chemSpentToday = chemToday;

    // Cargo processing
    let normalProcessed = 0;
    let redactProcessed = 0;
    let dayBonus = 0;
    let dayWarnings = 0;
    let dayFines = 0;
    let misses = 0;

    cargos.forEach((c, idx) => {
      const ev = logic.evaluateCargoDisplay(c, 'before');
      const isMiss = profile.missRate > 0 && ((d * 17 + idx * 7) % 100) < Math.round(profile.missRate * 100);
      const isRedact = !ev.legal && profile.redactRate > 0 && d >= 3 && ((d * 13 + idx * 11) % 100) < Math.round(profile.redactRate * 100);
      if (isRedact) {
        redactProcessed++;
      } else {
        normalProcessed++;
        if (!ev.legal && !isMiss && c.verdict && (c.verdict.accept || []).includes('EDIT') && d >= 3) {
          dayBonus += 2; // conservative avg edit preservation bonus
        }
        if (isMiss) {
          misses++;
          const auditProb = ev.violations.length
            ? ENGINE.auditP(c, d, ev.violations, c.resistance)
            : 0.30;
          const caught = ((d * 29 + idx * 13) % 100) < Math.round(auditProb * 100);
          if (caught) {
            dayWarnings++;
            if (dayWarnings >= 2) dayFines += GAME_CONFIG.WARNING_FINE;
            logic.applySuspicion(s, logic.auditHitSIncrease(2, d));
            s.rating = Math.max(0, s.rating - 3);
          }
        }
      }
    });

    s.dayProcessed = normalProcessed + redactProcessed;
    s.dayRedactedCount = redactProcessed;
    s.dayBonus = dayBonus;
    s.dayWarnings = dayWarnings;
    s.dayFines = dayFines;

    if (misses === 0 && redactProcessed === 0) {
      s.consecutivePerfectDays++;
      s.rating = Math.min(100, s.rating + 1);
      s.S = Math.max(0, s.S - 2);
    } else {
      s.consecutivePerfectDays = 0;
    }

    const allCorrectBonus = (misses === 0 && normalProcessed > 0) ? GAME_CONFIG.ALL_CORRECT_BONUS : 0;
    const processedRatio = cargos.length ? s.dayProcessed / cargos.length : 1;
    const diligence = (s.rating >= GAME_CONFIG.DILIGENCE_RATING_MIN && processedRatio >= GAME_CONFIG.DILIGENCE_MIN_RATIO)
      ? GAME_CONFIG.DILIGENCE_BONUS : 0;
    const tutorialStipend = d === 1 ? GAME_CONFIG.TUTORIAL_STIPEND : 0;
    const newMilestones = logic.checkMilestones(s);
    newMilestones.forEach(m => { s.milestonesClaimed[m.id] = true; });
    const milestoneBonus = newMilestones.length * GAME_CONFIG.MILESTONE_BONUS;

    const basePay = GAME_CONFIG.BASE_PAY;
    const procPay = normalProcessed * GAME_CONFIG.PROC_PAY_NORMAL + redactProcessed * GAME_CONFIG.PROC_PAY_REDACT;
    const income = Math.max(0, basePay + procPay + tutorialStipend + dayBonus + allCorrectBonus + diligence + milestoneBonus - dayFines);
    totalIncome += income;

    // Living costs
    const costs = logic.calculateDailyCosts(d, s.seoyeonHealth, s.medExempt, s.coldMedDue);
    let rem = s.credits + income;
    const autoCheck = (cost) => { if (cost > 0 && rem >= cost) { rem -= cost; return true; } return false; };
    const paid = {
      payRent: autoCheck(costs.rentCost),
      payFood: autoCheck(costs.foodCost),
      payHeat: autoCheck(costs.heatCost),
      payMed: autoCheck(costs.medCost),
      payCold: autoCheck(costs.coldCost)
    };
    const livingPaid = (paid.payRent ? costs.rentCost : 0)
      + (paid.payFood ? costs.foodCost : 0)
      + (paid.payHeat ? costs.heatCost : 0)
      + (paid.payMed ? costs.medCost : 0)
      + (paid.payCold ? costs.coldCost : 0);
    totalLivingCost += livingPaid;

    if (logic.didPayAllRequiredToday(costs, paid)) {
      s.winterGoalDays = Math.min(30, s.winterGoalDays + 1);
    } else {
      unpaidDays.push(d);
    }
    if (costs.medCost > 0 && !paid.payMed) s.medEverMissed = true;

    // Optional upgrades
    let upgradeCost = 0;
    if (profile.buyLv2 && d >= 8 && s.meterLv < 2 && rem >= GAME_CONFIG.UPGRADE_LV2_COST + 15) {
      rem -= GAME_CONFIG.UPGRADE_LV2_COST;
      upgradeCost += GAME_CONFIG.UPGRADE_LV2_COST;
      s.meterLv = 2;
    }
    if (profile.buyLv3 && d >= 18 && s.meterLv < 3 && rem >= GAME_CONFIG.UPGRADE_LV3_COST + 20) {
      rem -= GAME_CONFIG.UPGRADE_LV3_COST;
      upgradeCost += GAME_CONFIG.UPGRADE_LV3_COST;
      s.meterLv = 3;
    }
    if (profile.buyCoat && d >= 12 && !s.flags['외투'] && rem >= GAME_CONFIG.COAT_COST + 15) {
      rem -= GAME_CONFIG.COAT_COST;
      upgradeCost += GAME_CONFIG.COAT_COST;
      s.flags['외투'] = true;
    }
    totalUpgrades += upgradeCost;

    s.credits = rem;
    if (s.credits < minCredits) {
      minCredits = s.credits;
      minCreditsDay = d;
    }
    if (s.S >= 100 && !firedDay) firedDay = d;
  }

  return {
    profile: profile.name,
    difficulty: s.settings.difficulty,
    endCredits: s.credits,
    minCredits: `${minCredits} (D${minCreditsDay})`,
    totalIncome,
    totalLivingCost,
    totalUpgrades,
    totalChemSpent,
    vouchersUsed,
    winterGoal: `${s.winterGoalDays}/30`,
    medEverMissed: s.medEverMissed,
    unpaidDays,
    endRating: s.rating,
    endS: s.S,
    firedDay
  };
}

const PROFILES = [
  { name: '정석 플레이 (보통 · 핵심 약품 ₵11 + Lv2/Lv3)', difficulty: 'normal', missRate: 0, redactRate: 0, chemMode: 'core', buyLv2: true, buyLv3: true, buyCoat: true },
  { name: '약품 최대 사용 (보통 · 약품 풀사용 + Lv2/Lv3)', difficulty: 'normal', missRate: 0, redactRate: 0, chemMode: 'max', buyLv2: true, buyLv3: true, buyCoat: true },
  { name: '일반 유저 (~85% 정확도 · 먹칠 15% · Lv2)', difficulty: 'normal', missRate: 0.12, redactRate: 0.15, chemMode: 'core', buyLv2: true, buyLv3: false, buyCoat: true },
  { name: '엄격 난이도 (정석 · 비상 보급권 없음)', difficulty: 'strict', missRate: 0, redactRate: 0, chemMode: 'core', buyLv2: true, buyLv3: true, buyCoat: false }
];

console.log('=== Word Customs GDD v5 — 30-Day Economy & Balance Simulation ===\n');
for (const p of PROFILES) {
  const r = simulateProfile(p);
  console.log(`[${r.profile}]`);
  console.log(`  최종 잔고: ₵${r.endCredits} | 최저 잔고: ₵${r.minCredits} | 총수입 ₵${r.totalIncome} / 생활비 ₵${r.totalLivingCost} / 업글 ₵${r.totalUpgrades} / 약품 ₵${r.totalChemSpent}`);
  console.log(`  겨울나기: ${r.winterGoal} | 약값 미납: ${r.medEverMissed ? '있음' : '없음'} | 미납일: ${r.unpaidDays.length ? r.unpaidDays.join(',') : '없음'} | 평정 ${r.endRating} | 의심 ${r.endS}${r.firedDay ? ' (D' + r.firedDay + ' 해고)' : ''}\n`);
}
