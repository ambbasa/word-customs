'use strict';

import { BOOK_CIPHER_GUIDE, MORSE_PUNCT_TABLE } from './config.js';
import { escapeHtml } from './logic.js';

// GDD v5 §4.4 — 암호 해독기(C01 자모 밀기 / C02 띄어쓰기 / C04 N번째 낱말 / C05 오타 / C06 책 암호 / C07 문장부호 모스) 및
// T07 세로·끝·대각선 읽기 자 순수 로직 + UI 헬퍼 모듈.
// 의존 방향: config / logic 만 참조 (순환 참조 0).

// 14 기본 초성 순환표 (쌍자음은 변경하지 않음)
const BASE_CHOSUNG = ['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const CHO_FULL = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ',
  'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'
];
const CHO_BASE_IDX = {};
BASE_CHOSUNG.forEach((j, idx) => { CHO_BASE_IDX[j] = idx; });

export function shiftChosung(text, delta = -1) {
  const src = String(text || '');
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const code = src.charCodeAt(i);
    if (code >= 0xAC00 && code <= 0xD7A3) {
      const syl = code - 0xAC00;
      const choIdx = Math.floor(syl / 588);
      const rest = syl % 588;
      const choJamo = CHO_FULL[choIdx];
      const basePos = CHO_BASE_IDX[choJamo];
      if (basePos !== undefined) {
        const nextPos = ((basePos + delta) % BASE_CHOSUNG.length + BASE_CHOSUNG.length) % BASE_CHOSUNG.length;
        const nextChoFull = CHO_FULL.indexOf(BASE_CHOSUNG[nextPos]);
        out += String.fromCharCode(0xAC00 + nextChoFull * 588 + rest);
        continue;
      }
    }
    out += src[i];
  }
  return out;
}

export function extractRulerChars(lines, mode = 'last') {
  const arr = Array.isArray(lines) ? lines : [];
  if (mode === 'first') {
    return arr.map(ln => String(ln || '').trim().replace(/[.,!?…\s]+/g, '').charAt(0)).join('');
  }
  if (mode === 'diagonal') {
    return arr.map((ln, idx) => {
      const compact = String(ln || '').replace(/[.,!?…\s]+/g, '');
      return compact.charAt(Math.min(idx, Math.max(0, compact.length - 1)));
    }).join('');
  }
  // last
  return arr.map(ln => {
    const compact = String(ln || '').trim().replace(/[.,!?…\s]+/g, '');
    return compact ? compact.charAt(compact.length - 1) : '';
  }).join('');
}

export function extractNthWords(text, stride = 3) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const picked = [];
  for (let i = stride - 1; i < words.length; i += stride) picked.push(words[i]);
  return picked.join(' ');
}

export function validateSpacingChoice(layer, chosenIdx) {
  const c = layer && layer.cipher;
  if (!c || c.type !== 'C02') return false;
  return Number(chosenIdx) === Number(c.correctIndex);
}

export function validateTypoPicks(layer, pickedChars) {
  const c = layer && layer.cipher;
  if (!c || c.type !== 'C05' || !Array.isArray(c.lines)) return false;
  if (!Array.isArray(pickedChars) || pickedChars.length !== c.lines.length) return false;
  return c.lines.every((ln, idx) => pickedChars[idx] === ln.typo);
}

export function decodeBookCipher(bookPages, refs) {
  const pages = bookPages || BOOK_CIPHER_GUIDE.pages;
  const list = Array.isArray(refs) ? refs : [];
  const words = list.map(([pg, ln, wd]) => {
    const lines = pages && pages[pg];
    if (!Array.isArray(lines) || !lines[ln - 1]) return '';
    const tokens = String(lines[ln - 1]).trim().split(/\s+/).filter(Boolean);
    return tokens[wd - 1] || '';
  }).filter(Boolean);
  return words.join(' ');
}

export function decodePunctMorse(encoded) {
  const groups = String(encoded || '').split('/').map(g => g.trim()).filter(Boolean);
  return groups.map(g => MORSE_PUNCT_TABLE[g] !== undefined ? MORSE_PUNCT_TABLE[g] : '?').join('');
}

export function renderCipherPanelHtml(layer, { attempts = 0, revealed = false } = {}) {
  const c = layer && layer.cipher;
  if (!c) return '';
  const showHint = !revealed && attempts >= 2 && c.hint;
  const hintHtml = showHint
    ? '<div class="cipher-hint-line">힌트 (무료): ' + escapeHtml(c.hint) + '</div>'
    : '';

  if (revealed) {
    return '<div class="cipher-panel revealed" data-layer-id="' + escapeHtml(layer.id) + '">'
      + '<div class="cipher-tag">해독 완료 · ' + escapeHtml(c.type) + '</div>'
      + '<div class="cipher-decoded-text">' + escapeHtml(layer.content) + '</div>'
      + '</div>';
  }

  if (c.type === 'C01') {
    return '<div class="cipher-panel" data-cipher="C01" data-layer-id="' + escapeHtml(layer.id) + '">'
      + '<div class="cipher-tag">자모 밀기 암호 (C01)</div>'
      + '<div class="cipher-encoded">' + escapeHtml(layer.encoded || '') + '</div>'
      + '<div class="cipher-dial-row">'
      + '<button type="button" class="cipher-btn" data-shift="-1">◀ 왼쪽으로 한 칸</button>'
      + '<span class="cipher-shift-val" data-shift-val="0">이동 0</span>'
      + '<button type="button" class="cipher-btn" data-shift="1">오른쪽으로 한 칸 ▶</button>'
      + '<button type="button" class="cipher-btn cipher-confirm" data-c01-confirm="1">해독 확인</button>'
      + '</div>'
      + '<div class="cipher-preview" data-c01-preview="1">' + escapeHtml(layer.encoded || '') + '</div>'
      + hintHtml
      + '</div>';
  }

  if (c.type === 'C02') {
    const btns = (c.choices || []).map((ch, idx) =>
      '<button type="button" class="cipher-choice-btn" data-c02-idx="' + idx + '">' + escapeHtml(ch) + '</button>'
    ).join('');
    return '<div class="cipher-panel" data-cipher="C02" data-layer-id="' + escapeHtml(layer.id) + '">'
      + '<div class="cipher-tag">띄어쓰기 중의성 (C02)</div>'
      + '<div class="cipher-sketch">' + escapeHtml(c.sketch || '') + '</div>'
      + '<div class="cipher-encoded">' + escapeHtml(layer.encoded || '') + '</div>'
      + '<div class="cipher-choices">' + btns + '</div>'
      + hintHtml
      + '</div>';
  }

  if (c.type === 'C04') {
    const words = String(layer.encoded || '').trim().split(/\s+/).filter(Boolean);
    const chips = words.map((w, idx) =>
      '<button type="button" class="cipher-word-chip" data-c04-widx="' + idx + '">' + escapeHtml(w) + '</button>'
    ).join('');
    return '<div class="cipher-panel" data-cipher="C04" data-layer-id="' + escapeHtml(layer.id) + '">'
      + '<div class="cipher-tag">선택 보조 · N번째 낱말 (C04)</div>'
      + '<div class="cipher-word-row">' + chips + '</div>'
      + '<div class="cipher-dial-row">'
      + '<button type="button" class="cipher-btn cipher-confirm" data-c04-auto="1">' + escapeHtml(String(c.stride || 3)) + '번째 낱말 읽기</button>'
      + '<button type="button" class="cipher-btn" data-c04-check="1">선택 확인</button>'
      + '</div>'
      + hintHtml
      + '</div>';
  }

  if (c.type === 'C05') {
    const rows = (c.lines || []).map((ln, rIdx) => {
      const chars = [...ln.text].map((ch, cIdx) => {
        if (/\s|[.,!?]/.test(ch)) return '<span class="typo-sep">' + escapeHtml(ch) + '</span>';
        return '<button type="button" class="typo-char-btn" data-ridx="' + rIdx + '" data-cidx="' + cIdx + '" data-ch="' + escapeHtml(ch) + '">' + escapeHtml(ch) + '</button>';
      }).join('');
      return '<div class="typo-line"><span class="typo-num">' + (rIdx + 1) + '.</span>' + chars + '</div>';
    }).join('');
    return '<div class="cipher-panel" data-cipher="C05" data-layer-id="' + escapeHtml(layer.id) + '">'
      + '<div class="cipher-tag">일부러 낸 오타 찾기 (C05)</div>'
      + '<div class="typo-lines">' + rows + '</div>'
      + '<div class="cipher-dial-row">'
      + '<span class="typo-collected" data-c05-out="1">모은 글자: —</span>'
      + '<button type="button" class="cipher-btn cipher-confirm" data-c05-confirm="1">해독 확인</button>'
      + '</div>'
      + hintHtml
      + '</div>';
  }

  if (c.type === 'C06') {
    const pageLines = BOOK_CIPHER_GUIDE.pages[2] || [];
    const linesHtml = pageLines.map((ln, idx) =>
      '<div><strong>2쪽 ' + (idx + 1) + '줄:</strong> ' + escapeHtml(ln) + '</div>'
    ).join('');
    return '<div class="cipher-panel" data-cipher="C06" data-layer-id="' + escapeHtml(layer.id) + '">'
      + '<div class="cipher-tag">선택 보조 · 책 암호 (C06)</div>'
      + '<div class="cipher-sketch">「' + escapeHtml(BOOK_CIPHER_GUIDE.title) + '」 발췌</div>'
      + '<div class="cipher-book-page">' + linesHtml + '</div>'
      + '<div class="cipher-encoded">' + escapeHtml(layer.encoded || '') + '</div>'
      + '<div class="cipher-dial-row">'
      + '<input type="text" class="cipher-input" data-c06-input="1" placeholder="쪽-줄-낱말로 읽은 문장">'
      + '<button type="button" class="cipher-btn" data-c06-auto="1">안내서 대조</button>'
      + '<button type="button" class="cipher-btn cipher-confirm" data-c06-confirm="1">해독 확인</button>'
      + '</div>'
      + hintHtml
      + '</div>';
  }

  if (c.type === 'C07') {
    const refPairs = Object.entries(MORSE_PUNCT_TABLE)
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .map(([pat, d]) => '<span class="morse-cell">' + escapeHtml(pat) + '=' + escapeHtml(d) + '</span>')
      .join('');
    return '<div class="cipher-panel" data-cipher="C07" data-layer-id="' + escapeHtml(layer.id) + '">'
      + '<div class="cipher-tag">문장부호 모스 (C07) · ' + escapeHtml(c.header || '암호 쪽지') + '</div>'
      + '<div class="cipher-encoded morse-code">' + escapeHtml(layer.encoded || '') + '</div>'
      + '<div class="morse-table-grid">' + refPairs + '</div>'
      + '<div class="cipher-dial-row">'
      + '<input type="text" class="cipher-input" data-c07-input="1" placeholder="숫자 해독 결과 (예: 305)">'
      + '<button type="button" class="cipher-btn" data-c07-auto="1">암호표 변환</button>'
      + '<button type="button" class="cipher-btn cipher-confirm" data-c07-confirm="1">해독 확인</button>'
      + '</div>'
      + hintHtml
      + '</div>';
  }

  return '';
}
