/*
 * アプリのアイコン（src/frontend/public/ の PNG・favicon.ico）を、icon.svg から出力する。`pnpm icons:generate` から使う。
 * 絵柄は、icon.svg（ブラウザのタブ）と、ヘッダーのロゴ（components/icon.tsx の brand）で同じ。絵柄を変えたら、icon.svg を直して実行し、出力をコミットする。
 * 描画には、E2E で使う Playwright の chromium を使う（依存は増やさない）。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const PUBLIC_DIR = resolve(import.meta.dirname, '../src/frontend/public');
const SOURCE = readFileSync(resolve(PUBLIC_DIR, 'icon.svg'), 'utf8');

/** 背景の角丸をなくす（iOS のホーム画面は、端まで塗った正方形を、自分で丸める）。 */
const FULL_BLEED = SOURCE.replace(' rx="112"', '');
/** 背景をなくし、絵柄を白のまま、大きく出す（通知のバッジ。透明な背景に白のシルエット）。 */
const SILHOUETTE = SOURCE.replace(/<rect [^>]*\/>\s*/, '').replace(
  'translate(40 44) scale(18)',
  'translate(-20 -14) scale(23)',
);

interface Output {
  readonly file: string;
  readonly size: number;
  readonly svg: string;
  readonly transparent?: boolean;
}

const OUTPUTS: readonly Output[] = [
  { file: 'icon-512.png', size: 512, svg: SOURCE, transparent: true },
  { file: 'icon-192.png', size: 192, svg: SOURCE, transparent: true },
  { file: 'apple-touch-icon.png', size: 180, svg: FULL_BLEED },
  { file: 'badge-72.png', size: 72, svg: SILHOUETTE, transparent: true },
];
const FAVICON_SIZE = 32;

async function main(): Promise<void> {
  const browser = await chromium.launch();
  try {
    const render = async (output: Output): Promise<Buffer> => {
      const page = await browser.newPage({ viewport: { width: output.size, height: output.size } });
      await page.setContent(
        `<style>html,body{margin:0;background:transparent}svg{display:block;width:${String(output.size)}px;height:${String(output.size)}px}</style>${output.svg}`,
      );
      const png = await page.screenshot({ omitBackground: output.transparent === true });
      await page.close();
      return png;
    };
    for (const output of OUTPUTS) {
      writeFileSync(resolve(PUBLIC_DIR, output.file), await render(output));
    }
    // favicon.ico: 32×32 の PNG を 1 つ含む ICO
    const png = await render({
      file: 'favicon.ico',
      size: FAVICON_SIZE,
      svg: SOURCE,
      transparent: true,
    });
    const header = Buffer.alloc(22);
    header.writeUInt16LE(0, 0); // 予約
    header.writeUInt16LE(1, 2); // 種別: アイコン
    header.writeUInt16LE(1, 4); // 画像の数
    header[6] = FAVICON_SIZE;
    header[7] = FAVICON_SIZE;
    header.writeUInt16LE(1, 10); // 色の面
    header.writeUInt16LE(32, 12); // 1 画素のビット数
    header.writeUInt32LE(png.length, 14);
    header.writeUInt32LE(header.length, 18);
    writeFileSync(resolve(PUBLIC_DIR, 'favicon.ico'), Buffer.concat([header, png]));
  } finally {
    await browser.close();
  }
  process.stdout.write('アプリのアイコンを出力しました\n');
}

await main();
