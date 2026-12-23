import { defineConfig, devices } from '@playwright/test';
import { DEV_BACKEND_PORT, DEV_FRONTEND_PORT } from './dev-ports.ts';
import {
  E2E_DEV_SERVER,
  E2E_FRONTEND_DIST,
  E2E_INSTANCE_SUFFIX,
  E2E_VIDEO,
} from './tests/e2e/support/e2e-options.ts';
import { E2E_ROLE_DEFINITIONS_JSON, E2E_USER } from './tests/e2e/support/e2e-user.ts';

/**
 * Playwright の設定（E2E テスト）。方針は docs/30_quality/test-policy.md。設定の詳細は docs/30_quality/test-spec/support.md。
 * - テストは tests/e2e/UC-NN-<英語の概略名>.ts（ユースケースごと）と、tests/e2e/scenario-<英語の概略名>.ts（複数のユースケース・複数の利用者をまたぐシナリオ）
 * - video 撮影は、既定では行わない（撮影のために、全体の所要時間が約 2 割延びる）。必要なときは、環境変数 E2E_VIDEO=1。出力は ./test-result/ 配下
 * - バックエンド（ローカルの Node サーバー。メモリ上のデータ・モックの外部サービス・テスト用の時計）と、
 *   フロントエンド（本番ビルドを vite preview で配信。環境変数 E2E_DEV_SERVER=1 なら、Vite の開発サーバー）を起動して、AWS なしで動かす
 * - 複数のインスタンスを並列に実行するときは、環境変数 E2E_PORT_OFFSET でポートと出力先を分ける（pnpm test:e2e:parallel）
 */

const BACKEND_PORT = DEV_BACKEND_PORT;
const FRONTEND_PORT = DEV_FRONTEND_PORT;

/** 本番ビルドの出力先（src/frontend からの相対パス。vite の --outDir）。並列のインスタンスは、ビルド済みのものを共有する。 */
const FRONTEND_DIST = E2E_FRONTEND_DIST ?? `../../test-result/e2e-dist${E2E_INSTANCE_SUFFIX}`;
/** pnpm 経由ではなく、Vite を直接起動する（Windows のシェルで pnpm の解決に失敗することがあるため）。 */
const VITE = 'node ../../node_modules/vite/bin/vite.js';
const VITE_BUILD = `${VITE} build --outDir ${JSON.stringify(FRONTEND_DIST)} --emptyOutDir`;
const VITE_PREVIEW = `${VITE} preview --outDir ${JSON.stringify(FRONTEND_DIST)} --host 127.0.0.1 --port ${String(FRONTEND_PORT)} --strictPort`;
/** フロントエンドを起動するコマンド。ビルド済み（E2E_FRONTEND_DIST）なら、ビルドしない。 */
const FRONTEND_COMMAND = E2E_DEV_SERVER
  ? VITE
  : E2E_FRONTEND_DIST === undefined
    ? `${VITE_BUILD} && ${VITE_PREVIEW}`
    : VITE_PREVIEW;

export default defineConfig({
  testDir: './tests/e2e',
  // ユースケースごと（例: UC-01-view-dashboard.ts）と、複数のユースケース・複数の利用者をまたぐシナリオ（例: scenario-user-onboarding.ts）
  testMatch: /(?:UC-\d{2}|scenario)-[a-z0-9-]+\.ts$/,
  outputDir: `./test-result/e2e${E2E_INSTANCE_SUFFIX}`,
  fullyParallel: false,
  workers: 1,
  reporter: [
    ['list'],
    [
      'html',
      { outputFolder: `./test-result/playwright-report${E2E_INSTANCE_SUFFIX}`, open: 'never' },
    ],
  ],
  use: {
    baseURL: `http://127.0.0.1:${String(FRONTEND_PORT)}`,
    video: E2E_VIDEO ? { mode: 'on', size: { width: 1280, height: 720 } } : 'off',
    screenshot: 'on',
    trace: 'retain-on-failure',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } },
    },
  ],
  webServer: [
    {
      command: 'node --disable-warning=ExperimentalWarning src/backend/runtime/main.ts',
      url: `http://127.0.0.1:${String(BACKEND_PORT)}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        APP_MODE: 'test',
        // 開発用 API（時計・モック・リセット）は、既定で無効。E2E では、明示的に有効にする
        DEV_API_ENABLED: 'true',
        // ファイルサーバー（HTTP）の接続設定の E2E は、手元（127.0.0.1）のテスト用サーバーに接続する。内部のアドレスの拒否は、既定で有効
        HTTP_FILE_SOURCE_ALLOW_PRIVATE: 'true',
        // ログインの試行回数の制限は、接続元ごと。E2E は、X-Forwarded-For（1段のプロキシが付けた値とみなす）で、テストごとに接続元を分ける
        TRUSTED_PROXY_HOPS: '1',
        PORT: String(BACKEND_PORT),
        PERSISTENCE: 'memory',
        SEED_MODE: 'NONE',
        INITIAL_USER_ID: E2E_USER.userId,
        INITIAL_USER_NAME: E2E_USER.userName,
        INITIAL_USER_PASSWORD: E2E_USER.password,
        LOG_LEVEL: 'warn',
        INGESTION_RETRY_BASE_DELAY_MS: '10',
        // ロール: 管理者（全権限）・一般（手動入力のみ）・閲覧者（閲覧のみ）。権限による表示・操作の制限を、E2E で確かめる
        ROLE_DEFINITIONS_JSON: E2E_ROLE_DEFINITIONS_JSON,
        INITIAL_USER_ROLE: 'admin',
        // Web Push の公開鍵（ダミー）。ブラウザの購読は、E2E ではスタブにする
        WEB_PUSH_PUBLIC_KEY:
          'ZHVtbXktd2ViLXB1c2gtcHVibGljLWtleS1mb3ItZTJlLTAxMjM0NTY3ODktYWJjZGVmZ2hpamtsbW5vcC1xcnM',
      },
    },
    {
      command: FRONTEND_COMMAND,
      cwd: 'src/frontend',
      url: `http://127.0.0.1:${String(FRONTEND_PORT)}`,
      reuseExistingServer: false,
      // 本番ビルドの時間を含む
      timeout: 5 * 60_000,
    },
  ],
});
