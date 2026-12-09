/*
 * サイトに表示するライセンス情報を集める。`pnpm licenses:generate`（generate-licenses.ts）と、単体テストから使う。
 *
 * 対象は、画面（ブラウザ）に配布する依存。画面のパッケージ（src/frontend）の dependencies と、その依存（推移的な依存）を、
 * node_modules をたどって集める（pnpm の配置は、実体への symlink をたどり、兄弟の node_modules から探す）。
 * ワークスペースの依存（workspace:）は、一覧に載せず、その依存だけをたどる。開発のみの依存・バックエンド（Lambda）は、配布しないため対象外。
 * ライセンスの本文は、パッケージのライセンスのファイルから読む。見つからない・ライセンス名がない・依存が見つからないときは、
 * 欠けたまま出力せず、失敗する。出力は、環境（パス・改行）で変わらない。
 */

import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

/** 出力先（リポジトリのルートからの相対）。コミットする。画面は、これを読み込んで表示する。 */
export const LICENSES_OUTPUT_PATH = 'src/frontend/third-party-licenses.json';

export interface LicenseNotice {
  readonly name: string;
  readonly version: string;
  /** ライセンス名（SPDX 識別子など。例: MIT）。 */
  readonly license: string;
  /** ライセンスの本文（著作権表示を含む）。 */
  readonly text: string;
}

interface Manifest {
  readonly name?: string;
  readonly version?: string;
  readonly license?: string | { readonly type?: string };
  readonly dependencies?: Readonly<Record<string, string>>;
}

const LICENSE_FILE = /^(licen[sc]e|copying)(\.(md|txt))?$/i;

function readManifest(dir: string): Manifest {
  return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;
}

/** Node の解決と同じ。`fromDir` から上の階層へ、`node_modules/<name>` を探す（symlink は、実体へたどる）。 */
function findPackageDir(fromDir: string, name: string): string | undefined {
  let dir = fromDir;
  for (;;) {
    if (basename(dir) !== 'node_modules') {
      const candidate = join(dir, 'node_modules', name);
      if (existsSync(join(candidate, 'package.json'))) {
        return realpathSync(candidate);
      }
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return undefined;
    }
    dir = parent;
  }
}

function licenseName(manifest: Manifest): string | undefined {
  const value = manifest.license;
  const name = typeof value === 'string' ? value : value?.type;
  return name === undefined || name === '' ? undefined : name;
}

function readLicenseText(dir: string): string | undefined {
  const file = readdirSync(dir)
    .filter((entry) => LICENSE_FILE.test(entry))
    .sort()
    .at(0);
  return file === undefined
    ? undefined
    : readFileSync(join(dir, file), 'utf8').replaceAll('\r\n', '\n').trim();
}

/** `packageDir`（例: src/frontend）の dependencies から、推移的な依存まで、ライセンス情報を集める。名前・版の順に並べる。 */
export function collectLicenseNotices(packageDir: string): LicenseNotice[] {
  const notices = new Map<string, LicenseNotice>();
  const visited = new Set<string>();

  const visitDependencies = (dir: string): void => {
    for (const [name, spec] of Object.entries(readManifest(dir).dependencies ?? {})) {
      const depDir = findPackageDir(dir, name);
      if (depDir === undefined) {
        throw new Error(
          `依存 ${name} が見つかりません（${dir} から探しました）。pnpm install を実行してください`,
        );
      }
      visit(depDir, !spec.startsWith('workspace:'));
    }
  };

  const visit = (dir: string, listed: boolean): void => {
    if (visited.has(dir)) {
      return;
    }
    visited.add(dir);
    if (listed) {
      const manifest = readManifest(dir);
      const name = manifest.name ?? basename(dir);
      const version = manifest.version ?? '';
      const license = licenseName(manifest);
      if (license === undefined) {
        throw new Error(`${name}@${version} の package.json に license がありません`);
      }
      const text = readLicenseText(dir);
      if (text === undefined || text === '') {
        throw new Error(
          `${name}@${version} のライセンスのファイル（LICENSE など）が見つかりません`,
        );
      }
      notices.set(`${name}@${version}`, { name, version, license, text });
    }
    visitDependencies(dir);
  };

  visitDependencies(resolve(packageDir));
  return [...notices.values()].sort(
    (a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'),
  );
}

/** 出力するファイルの内容（整形した JSON。末尾に改行）。 */
export function renderLicenseNotices(notices: readonly LicenseNotice[]): string {
  return `${JSON.stringify(notices, null, 2)}\n`;
}
