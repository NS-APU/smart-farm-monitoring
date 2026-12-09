/*
 * サイトに表示するライセンス情報を、src/frontend/third-party-licenses.json に出力する。`pnpm licenses:generate` から使う。
 * 画面の依存を追加・更新したら、実行して、出力をコミットする（古いままだと、単体テストが失敗する）。
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  LICENSES_OUTPUT_PATH,
  collectLicenseNotices,
  renderLicenseNotices,
} from './license-notices.ts';

const ROOT = resolve(import.meta.dirname, '..');

const notices = collectLicenseNotices(resolve(ROOT, 'src/frontend'));
writeFileSync(resolve(ROOT, LICENSES_OUTPUT_PATH), renderLicenseNotices(notices));
process.stdout.write(
  `${LICENSES_OUTPUT_PATH} を出力しました（${String(notices.length)} 件: ${notices
    .map((notice) => `${notice.name}@${notice.version}`)
    .join('、')}）\n`,
);
