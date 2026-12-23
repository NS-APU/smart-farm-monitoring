/**
 * 評価環境のデモデータを、投入・リセットするコマンド（`pnpm demo-data seed` / `pnpm demo-data reset --yes`。ADR-0012）。
 * 本番の組み立て（Lambda）は、`SEED_MODE`・開発用 API を使えない（ADR-0009）。代わりに、運用者が、AWS のプロファイルを指定して、
 * 手元で実行する（`pnpm initial-user` と同じ方式。公開の URL からは、呼べない）。
 *
 * - `seed [--days N]`: デモの設備（ハウス 1・ロボット 1・環境センサー 1）・直近 N 日分（既定 3 日。1〜31）の合成データ・手入力の例を作り、評価する。
 *   ローカルの `SEED_MODE=DEMO` と同じ内容。設備がすでにあれば、何もしない（何度実行しても、既存のデータを上書きしない）。
 *   `--days 30` は、1 か月分の推移の表示の実測用（実測のあとは、reset のあと、既定の日数で投入し直せる）
 * - `use-http-feed [--url URL]`: 取り込みを、デモ用の HTTP 配信（ADR-0025）に向ける。デモの設備（ロボット・環境センサー）ごとの接続を HTTP にし、
 *   デモの設備に、取得するファイルのパスを設定する（何度実行しても、同じ。デモの設備がなければ、先に seed）。URL は、SfmEvaluation の出力 `DemoFeedUrl`
 *   （`--url` または環境変数 `DEMO_FEED_URL`）。`seed` も、`--url`・`DEMO_FEED_URL` があれば、投入のあとに、同じことをする
 * - `reset [--yes] [--confirm-table 名前]`: ユーザー・ログインの試行回数の記録・ジョブのロック以外の、すべてのデータ（DynamoDB の観測値・設備・評価・通知・設定など）と、
 *   **元に戻せない**ため、`--yes` を付けないと、何も消さずに、対象のテーブル名と件数を示す。
 *   `--confirm-table` に、消す対象の Main テーブルの名前を指定すると、環境変数の指す先と一致しないときは、何も消さずに、失敗する（取り違えの防止。任意）
 * - AWS のエラーは、名前だけを出力する（メッセージに、アカウント ID・ARN が含まれることがあり、チャット・Issue・PR に貼らないため）
 *
 * **開発サイト専用**。本番サイト（ADR-0013）には、使わない（合成データを入れない。`reset` は、実データを消す）。
 *   本番サイトの操作のために、環境変数 `SFM_ENVIRONMENT=production` を設定したままのシェルで、誤って実行しても、実行しない（安全装置）
 *
 * 環境変数: `PERSISTENCE=dynamodb`・`DYNAMODB_OBSERVATIONS_TABLE`・`DYNAMODB_MAIN_TABLE`（値は、SfmData のスタックの出力）。
 * AWS_REGION の既定は ap-northeast-1。
 */

import { AppError } from '@smart-farm/shared/errors';
import { createDocumentClient } from '../infrastructure/dynamodb/client.ts';
import {
  KEPT_PARTITIONS,
  ResetTargetMismatchError,
  resetData,
} from '../infrastructure/dynamodb/data-reset.ts';
import { ConfigError, MAX_DEMO_SEED_DAYS, parseConfig, type AppConfig } from './config.ts';
import { createContainer, dynamoClientOptions, type ContainerOverrides } from './container.ts';
import { applyDemoFeed, parseDemoFeedUrl } from './demo-feed-connection.ts';

export interface CommandOutput {
  info(message: string): void;
  error(message: string): void;
}

const DEFAULT_REGION = 'ap-northeast-1';
const INITIAL_USER_KEYS = [
  'INITIAL_USER_ID',
  'INITIAL_USER_NAME',
  'INITIAL_USER_PASSWORD',
  'INITIAL_USER_ROLE',
] as const;
const USAGE =
  '使い方: pnpm demo-data seed [--days 日数] [--url 配信の URL] ／ pnpm demo-data use-http-feed [--url 配信の URL] ／ pnpm demo-data reset [--yes] [--confirm-table Main テーブル名]';

type Env = Readonly<Record<string, string | undefined>>;

/** INITIAL_USER_*（最初のユーザーを作るコマンドの設定）を除く。残っていても、このコマンドは使わない。 */
function withoutInitialUser(env: Env): Env {
  const excluded: readonly string[] = INITIAL_USER_KEYS;
  return Object.fromEntries(Object.entries(env).filter(([key]) => !excluded.includes(key)));
}

function describeFailure(error: unknown): string {
  if (
    error instanceof ConfigError ||
    error instanceof AppError ||
    error instanceof ResetTargetMismatchError
  ) {
    return error.message;
  }
  return `AWS の操作に失敗しました（${error instanceof Error ? error.name : '不明なエラー'}）。権限・プロファイル・リージョン・テーブル名・バケット名の設定を確認してください`;
}

function loadConfig(
  env: Env,
  seedMode: 'NONE' | 'DEMO',
): AppConfig & { dynamodb: NonNullable<AppConfig['dynamodb']> } {
  const config = parseConfig({
    AWS_REGION: DEFAULT_REGION,
    ...withoutInitialUser(env),
    SEED_MODE: seedMode,
  });
  if (config.dynamodb === undefined) {
    throw new ConfigError(
      'PERSISTENCE=dynamodb・DYNAMODB_OBSERVATIONS_TABLE・DYNAMODB_MAIN_TABLE の設定が必要です',
    );
  }
  return { ...config, dynamodb: config.dynamodb };
}

/** `--days N` の値（指定がなければ、undefined）。不正な値は、黙って無視せず、エラーにする。 */
function parseDays(args: readonly string[]): string | undefined {
  const index = args.indexOf('--days');
  if (index < 0) {
    return undefined;
  }
  const value = args[index + 1];
  if (
    value === undefined ||
    !/^\d+$/.test(value) ||
    Number(value) < 1 ||
    Number(value) > MAX_DEMO_SEED_DAYS
  ) {
    throw new ConfigError(`--days には、1〜${String(MAX_DEMO_SEED_DAYS)} の整数を指定してください`);
  }
  return value;
}

/** デモ用の HTTP 配信の URL（`--url` または環境変数 DEMO_FEED_URL。指定がなければ、undefined）。 */
function parseFeedUrl(args: readonly string[], env: Env): string | undefined {
  const index = args.indexOf('--url');
  if (index >= 0) {
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new ConfigError('--url には、配信の URL を指定してください');
    }
    return value;
  }
  const fromEnv = env.DEMO_FEED_URL?.trim();
  return fromEnv === undefined || fromEnv === '' ? undefined : fromEnv;
}

/** 取り込みを、デモ用の HTTP 配信に向け、結果を出力する（接続先は、出力しない）。 */
async function useFeed(
  container: Parameters<typeof applyDemoFeed>[0],
  feedUrl: string,
  output: CommandOutput,
): Promise<void> {
  const applied = await applyDemoFeed(container, parseDemoFeedUrl(feedUrl));
  output.info(
    `取り込みを、デモ用の HTTP 配信に向けました（接続を設定した設備 ${String(applied.connections)} 件・ファイルのパスを設定した設備 ${String(applied.equipment)} 件）`,
  );
}

async function useHttpFeed(
  args: readonly string[],
  env: Env,
  output: CommandOutput,
  overrides: ContainerOverrides,
): Promise<void> {
  const feedUrl = parseFeedUrl(args, env);
  if (feedUrl === undefined) {
    throw new ConfigError('配信の URL が必要です（--url または環境変数 DEMO_FEED_URL）');
  }
  const config = loadConfig(env, 'NONE');
  const container = createContainer(config, overrides);
  try {
    await container.initialize();
    await useFeed(container, feedUrl, output);
  } finally {
    container.close();
  }
}

async function seed(
  args: readonly string[],
  env: Env,
  output: CommandOutput,
  overrides: ContainerOverrides,
): Promise<void> {
  const days = parseDays(args);
  const feedUrl = parseFeedUrl(args, env);
  if (feedUrl !== undefined) {
    parseDemoFeedUrl(feedUrl); // 形式の誤りは、投入の前に、エラーにする
  }
  const config = loadConfig(days === undefined ? env : { ...env, DEMO_SEED_DAYS: days }, 'DEMO');
  const container = createContainer(config, overrides);
  try {
    const before = (await container.repositories.equipment.list({ includeDeleted: true })).length;
    // 初期データ（ステータスコード）と、デモデータ（設備がなければ）を用意する
    await container.initialize();
    const after = (await container.repositories.equipment.list({ includeDeleted: true })).length;
    output.info(
      before > 0
        ? `設備がすでに ${String(before)} 件あるため、デモデータは、投入しませんでした（消して、投入し直すときは、reset のあと、seed）`
        : `デモデータを投入しました（設備 ${String(after)} 件・直近 ${String(config.demoSeedDays)} 日分の合成データ・評価）`,
    );
    if (feedUrl !== undefined) {
      await useFeed(container, feedUrl, output);
    }
  } finally {
    container.close();
  }
}

/** `--confirm-table <名前>` の値（指定がなければ、undefined）。値がなければ、黙って無視せず、エラーにする。 */
function parseConfirmTable(args: readonly string[]): string | undefined {
  const index = args.indexOf('--confirm-table');
  if (index < 0) {
    return undefined;
  }
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new ConfigError('--confirm-table には、消す対象の Main テーブルの名前を指定してください');
  }
  return value;
}

async function reset(
  args: readonly string[],
  env: Env,
  output: CommandOutput,
  overrides: ContainerOverrides,
): Promise<void> {
  const config = loadConfig(env, 'NONE');
  const confirmed = args.includes('--yes');
  const confirmTable = parseConfirmTable(args);
  const db = {
    client: createDocumentClient(dynamoClientOptions(config.dynamodb)),
    tables: {
      observations: config.dynamodb.observationsTable,
      main: config.dynamodb.mainTable,
    },
  };
  try {
    const result = await resetData(db, {
      dryRun: !confirmed,
      ...(confirmTable === undefined ? {} : { confirmTable }),
    });
    const summary = `観測値 ${String(result.observations)} 件・そのほかのデータ ${String(result.main)} 件（${KEPT_PARTITIONS.join('・')} を除く）`;
    if (!confirmed) {
      output.info(
        `reset は、Main テーブル ${db.tables.main} の、${summary}を削除します。元に戻せません（必要なら、先に、バックアップを取ります）。対象のテーブルを確認し、実行するには、--yes を付けます（取り違えを防ぐには、--confirm-table <Main テーブル名> も付けます）`,
      );
      return;
    }
    // ステータスコードの初期データを、入れ直す（消えるため。設備・観測値は、入れない）
    const container = createContainer(config, overrides);
    try {
      await container.initialize();
    } finally {
      container.close();
    }
    output.info(`${summary}を削除しました。続けて、pnpm demo-data seed で、投入し直せます`);
  } finally {
    db.client.destroy();
  }
}

export async function runDemoDataCli(
  args: readonly string[],
  env: Env,
  output: CommandOutput,
  overrides: ContainerOverrides = {},
): Promise<number> {
  const [command] = args;
  if (command !== 'seed' && command !== 'reset' && command !== 'use-http-feed') {
    output.error(`コマンドを指定してください。${USAGE}`);
    return 1;
  }
  if (env.SFM_ENVIRONMENT?.trim() === 'production') {
    output.error(
      'demo-data は、開発サイト専用です。本番サイトでは、実行できません（SFM_ENVIRONMENT=production）。本番サイトの手順は、docs/40_operations/operations.md 9 章',
    );
    return 1;
  }
  try {
    if (command === 'seed') {
      await seed(args, env, output, overrides);
    } else if (command === 'use-http-feed') {
      await useHttpFeed(args, env, output, overrides);
    } else {
      await reset(args, env, output, overrides);
    }
    return 0;
  } catch (error) {
    output.error(`demo-data ${command} に失敗しました: ${describeFailure(error)}`);
    return 1;
  }
}
