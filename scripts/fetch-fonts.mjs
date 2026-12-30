#!/usr/bin/env node
/**
 * Download OFL Korean fonts locally into assets/fonts/ and generate
 * assets/fonts/local-fonts.css for offline Steam / desktop packaging.
 *
 * Usage:
 *   node scripts/fetch-fonts.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const fontsDir = path.join(rootDir, 'assets', 'fonts');

const FONT_SOURCES = [
  {
    family: 'Nanum Myeongjo',
    weight: 400,
    file: 'NanumMyeongjo-Regular.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/nanummyeongjo/NanumMyeongjo-Regular.ttf'
  },
  {
    family: 'Nanum Myeongjo',
    weight: 700,
    file: 'NanumMyeongjo-Bold.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/nanummyeongjo/NanumMyeongjo-Bold.ttf'
  },
  {
    family: 'Nanum Myeongjo',
    weight: 800,
    file: 'NanumMyeongjo-ExtraBold.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/nanummyeongjo/NanumMyeongjo-ExtraBold.ttf'
  },
  {
    family: 'Nanum Gothic Coding',
    weight: 400,
    file: 'NanumGothicCoding-Regular.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/nanumgothiccoding/NanumGothicCoding-Regular.ttf'
  },
  {
    family: 'Nanum Gothic Coding',
    weight: 700,
    file: 'NanumGothicCoding-Bold.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/nanumgothiccoding/NanumGothicCoding-Bold.ttf'
  },
  {
    family: 'Nanum Pen Script',
    weight: 400,
    file: 'NanumPenScript-Regular.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/nanumpenscript/NanumPenScript-Regular.ttf'
  },
  {
    family: 'Black Han Sans',
    weight: 400,
    file: 'BlackHanSans-Regular.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/blackhansans/BlackHanSans-Regular.ttf'
  }
];

async function main() {
  fs.mkdirSync(fontsDir, { recursive: true });
  const cssLines = ['/* Auto-generated offline OFL font faces for Steam/desktop builds */'];
  for (const font of FONT_SOURCES) {
    const dest = path.join(fontsDir, font.file);
    if (!fs.existsSync(dest)) {
      console.log(`Downloading ${font.file}...`);
      const res = await fetch(font.url);
      if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${font.url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(dest, buf);
    } else {
      console.log(`Cached ${font.file}`);
    }
    cssLines.push(
      `@font-face { font-family: '${font.family}'; font-weight: ${font.weight}; font-style: normal; font-display: swap; src: url('./${font.file}') format('truetype'); }`
    );
  }
  const cssPath = path.join(fontsDir, 'local-fonts.css');
  fs.writeFileSync(cssPath, cssLines.join('\n') + '\n', 'utf8');
  console.log(`Wrote ${cssPath}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
