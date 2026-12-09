/**
 * サイトに表示するライセンス情報の生成（scripts/license-notices.ts）の単体テスト。
 * 画面（ブラウザ）に配布する依存の、名前・版・ライセンス名・ライセンスの本文を集める。
 * 最後のテストは、コミット済みの出力（src/frontend/third-party-licenses.json）が、いまの依存と一致することを確かめる（古いと失敗する）。
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LICENSES_OUTPUT_PATH,
  collectLicenseNotices,
  renderLicenseNotices,
} from '../../../scripts/license-notices.ts';

const ROOT = resolve(import.meta.dirname, '../../..');

let workDir: string;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'license-notices-'));
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

interface FakePackage {
  readonly dir: string;
  readonly manifest: Record<string, unknown>;
  readonly licenseFile?: { readonly name: string; readonly text: string };
}

function writePackage(pkg: FakePackage): void {
  mkdirSync(join(workDir, pkg.dir), { recursive: true });
  writeFileSync(join(workDir, pkg.dir, 'package.json'), JSON.stringify(pkg.manifest));
  if (pkg.licenseFile !== undefined) {
    writeFileSync(join(workDir, pkg.dir, pkg.licenseFile.name), pkg.licenseFile.text);
  }
}

describe('collectLicenseNotices', () => {
  it('依存（dependencies）の名前・版・ライセンス名・本文を、名前の順に集める', () => {
    writePackage({
      dir: 'app',
      manifest: { name: 'app', dependencies: { zeta: '^1.0.0', alpha: '^2.0.0' } },
    });
    writePackage({
      dir: 'app/node_modules/zeta',
      manifest: { name: 'zeta', version: '1.2.3', license: 'MIT' },
      licenseFile: { name: 'LICENSE', text: 'MIT License\nCopyright (c) Zeta\n' },
    });
    writePackage({
      dir: 'app/node_modules/alpha',
      manifest: { name: 'alpha', version: '2.0.1', license: 'ISC' },
      licenseFile: { name: 'LICENSE.md', text: 'ISC License\nCopyright (c) Alpha\n' },
    });

    const notices = collectLicenseNotices(join(workDir, 'app'));

    expect(notices).toEqual([
      { name: 'alpha', version: '2.0.1', license: 'ISC', text: 'ISC License\nCopyright (c) Alpha' },
      { name: 'zeta', version: '1.2.3', license: 'MIT', text: 'MIT License\nCopyright (c) Zeta' },
    ]);
  });

  it('依存の依存（推移的な依存）も、集める。上の階層の node_modules（兄弟の配置）から探す', () => {
    writePackage({ dir: 'app', manifest: { name: 'app', dependencies: { parent: '^1.0.0' } } });
    writePackage({
      dir: 'app/node_modules/parent',
      manifest: { name: 'parent', version: '1.0.0', license: 'MIT', dependencies: { child: '^1' } },
      licenseFile: { name: 'LICENSE', text: 'parent license' },
    });
    writePackage({
      dir: 'app/node_modules/child',
      manifest: { name: 'child', version: '1.5.0', license: 'MIT' },
      licenseFile: { name: 'LICENSE', text: 'child license' },
    });

    const notices = collectLicenseNotices(join(workDir, 'app'));

    expect(notices.map((notice) => `${notice.name}@${notice.version}`)).toEqual([
      'child@1.5.0',
      'parent@1.0.0',
    ]);
  });

  it('同じ名前・版は、1 件にまとめる。版が違えば、別々に示す', () => {
    writePackage({
      dir: 'app',
      manifest: { name: 'app', dependencies: { a: '^1', b: '^1', shared: '^2' } },
    });
    writePackage({
      dir: 'app/node_modules/a',
      manifest: { name: 'a', version: '1.0.0', license: 'MIT', dependencies: { shared: '^1' } },
      licenseFile: { name: 'LICENSE', text: 'a' },
    });
    writePackage({
      dir: 'app/node_modules/b',
      manifest: { name: 'b', version: '1.0.0', license: 'MIT', dependencies: { shared: '^2' } },
      licenseFile: { name: 'LICENSE', text: 'b' },
    });
    writePackage({
      dir: 'app/node_modules/a/node_modules/shared',
      manifest: { name: 'shared', version: '1.0.0', license: 'MIT' },
      licenseFile: { name: 'LICENSE', text: 'shared 1' },
    });
    writePackage({
      dir: 'app/node_modules/shared',
      manifest: { name: 'shared', version: '2.0.0', license: 'MIT' },
      licenseFile: { name: 'LICENSE', text: 'shared 2' },
    });

    const notices = collectLicenseNotices(join(workDir, 'app'));

    expect(notices.map((notice) => `${notice.name}@${notice.version}`)).toEqual([
      'a@1.0.0',
      'b@1.0.0',
      'shared@1.0.0',
      'shared@2.0.0',
    ]);
  });

  it('ワークスペースの依存（workspace:）は、一覧に載せず、その依存を集める', () => {
    writePackage({
      dir: 'app',
      manifest: { name: 'app', dependencies: { '@scope/own': 'workspace:*' } },
    });
    writePackage({
      dir: 'app/node_modules/@scope/own',
      manifest: { name: 'own', version: '0.0.0', dependencies: { lib: '^1' } },
    });
    writePackage({
      dir: 'app/node_modules/lib',
      manifest: { name: 'lib', version: '1.0.0', license: 'MIT' },
      licenseFile: { name: 'LICENSE', text: 'lib license' },
    });

    const notices = collectLicenseNotices(join(workDir, 'app'));

    expect(notices.map((notice) => notice.name)).toEqual(['lib']);
  });

  it('本文の改行を LF にそろえ、前後の空白を除く（Windows と Linux で、同じ出力にする）', () => {
    writePackage({ dir: 'app', manifest: { name: 'app', dependencies: { lib: '^1' } } });
    writePackage({
      dir: 'app/node_modules/lib',
      manifest: { name: 'lib', version: '1.0.0', license: 'MIT' },
      licenseFile: { name: 'LICENSE', text: '\r\nline 1\r\nline 2\r\n\r\n' },
    });

    expect(collectLicenseNotices(join(workDir, 'app'))[0]?.text).toBe('line 1\nline 2');
  });

  it('ライセンス名が、旧形式（{ type }）でも読める', () => {
    writePackage({ dir: 'app', manifest: { name: 'app', dependencies: { lib: '^1' } } });
    writePackage({
      dir: 'app/node_modules/lib',
      manifest: { name: 'lib', version: '1.0.0', license: { type: 'BSD-3-Clause' } },
      licenseFile: { name: 'LICENCE', text: 'bsd' },
    });

    expect(collectLicenseNotices(join(workDir, 'app'))[0]?.license).toBe('BSD-3-Clause');
  });

  it('ライセンスのファイルがない依存は、黙って飛ばさず、名前を示して失敗する', () => {
    writePackage({ dir: 'app', manifest: { name: 'app', dependencies: { lib: '^1' } } });
    writePackage({
      dir: 'app/node_modules/lib',
      manifest: { name: 'lib', version: '1.0.0', license: 'MIT' },
    });

    expect(() => collectLicenseNotices(join(workDir, 'app'))).toThrow(/lib.*LICENSE/);
  });

  it('ライセンス名がない依存は、名前を示して失敗する', () => {
    writePackage({ dir: 'app', manifest: { name: 'app', dependencies: { lib: '^1' } } });
    writePackage({
      dir: 'app/node_modules/lib',
      manifest: { name: 'lib', version: '1.0.0' },
      licenseFile: { name: 'LICENSE', text: 'text' },
    });

    expect(() => collectLicenseNotices(join(workDir, 'app'))).toThrow(/lib.*license/);
  });

  it('見つからない依存は、名前を示して失敗する（インストール漏れを、出力が欠けたまま通さない）', () => {
    writePackage({ dir: 'app', manifest: { name: 'app', dependencies: { missing: '^1' } } });

    expect(() => collectLicenseNotices(join(workDir, 'app'))).toThrow(/missing/);
  });
});

describe('renderLicenseNotices', () => {
  it('整形した JSON（末尾に改行）にする。絶対パスなど、環境で変わる値を含まない', () => {
    const rendered = renderLicenseNotices([
      { name: 'lib', version: '1.0.0', license: 'MIT', text: 'text' },
    ]);

    expect(rendered.endsWith('\n')).toBe(true);
    expect(JSON.parse(rendered)).toEqual([
      { name: 'lib', version: '1.0.0', license: 'MIT', text: 'text' },
    ]);
  });
});

describe('コミット済みの出力（src/frontend/third-party-licenses.json）', () => {
  it('画面の依存の、いまのライセンス情報と一致する（依存を更新したら、pnpm licenses:generate を実行して、コミットする）', () => {
    const expected = renderLicenseNotices(collectLicenseNotices(join(ROOT, 'src/frontend')));

    const committed = readFileSync(join(ROOT, LICENSES_OUTPUT_PATH), 'utf8');

    expect(
      committed === expected,
      'ライセンス情報が古いです。`pnpm licenses:generate` を実行して、src/frontend/third-party-licenses.json をコミットしてください',
    ).toBe(true);
  });

  it('画面に含まれる依存（react・react-dom・zod）を含み、コピーレフトのライセンスを含まない', () => {
    const committed = JSON.parse(readFileSync(join(ROOT, LICENSES_OUTPUT_PATH), 'utf8')) as {
      name: string;
      license: string;
    }[];

    const names = committed.map((notice) => notice.name);
    expect(names).toEqual(expect.arrayContaining(['react', 'react-dom', 'zod']));
    expect(committed.filter((notice) => /GPL|MPL|EPL|CDDL|CC-BY-SA/.test(notice.license))).toEqual(
      [],
    );
  });
});
