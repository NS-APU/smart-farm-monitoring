/** 取り込みの接続・設備ごとの状況・接続テスト・ファイルの検査のスキーマ。data-dictionary.md 9.2、FR-1。 */

import { z } from 'zod';
import { INGESTION_INTERVAL_MINUTES_OPTIONS } from '../constants/status.ts';
import { EquipmentIdSchema, IsoDateTimeSchema, tolerantEnum } from './common.ts';
import { isValidHost } from './http-host.ts';
import { IngestionCredentialStatusSchema } from './ingestion-credentials.ts';
import { INGESTION_RESULTS } from './ingestion-logs.ts';

export const INGESTION_SOURCE_KINDS = ['ROBOT', 'SENSOR'] as const;

/** 全体の既定の取得間隔（分）の検証。候補は INGESTION_INTERVAL_MINUTES_OPTIONS（FR-1.5）。 */
export const IngestionIntervalSchema = z.union(
  INGESTION_INTERVAL_MINUTES_OPTIONS.map((minutes) => z.literal(minutes)),
);

export const FILE_SERVER_CONNECTION_TYPES = ['HTTP'] as const;
export const FILE_SERVER_PROTOCOLS = ['HTTPS', 'HTTP'] as const;
export const FILE_SERVER_AUTH_METHODS = ['NONE', 'BASIC', 'BEARER', 'API_KEY'] as const;
export type FileServerProtocol = (typeof FILE_SERVER_PROTOCOLS)[number];
export type FileServerAuthMethod = (typeof FILE_SERVER_AUTH_METHODS)[number];

/** API キーを送るヘッダー名の既定値（認証方式 API_KEY）。 */
export const DEFAULT_API_KEY_HEADER_NAME = 'X-API-Key';

/** API キーのヘッダー名にできない名前（認証・メッセージの区切り・接続の制御に関わるもの。小文字で比較する）。 */
const RESERVED_HEADER_NAMES = new Set([
  'host',
  'authorization',
  'proxy-authorization',
  'content-length',
  'content-type',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'upgrade',
  'te',
  'trailer',
  'expect',
  'cookie',
  'set-cookie',
  'range',
  'accept-encoding',
]);

/** 既定のポート（HTTPS が 443、HTTP が 80）。 */
export function defaultHttpPort(protocol: FileServerProtocol): number {
  return protocol === 'HTTPS' ? 443 : 80;
}

const PORT_MESSAGE = 'ポート番号は、1〜65535 の数字で指定してください。';

const HostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine(
    isValidHost,
    '接続先のホスト名は、FQDN・IPv4・[IPv6] で指定してください（スキーム・ポート・パスは含めません）。',
  );

const ApiKeyHeaderNameSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, 'ヘッダー名は、英数字・_・- の 64 文字以内で指定してください。')
  .refine((name) => !RESERVED_HEADER_NAMES.has(name.toLowerCase()), 'このヘッダー名は使えません。');

/**
 * ファイルサーバーの接続設定（ADR-0022）。認証情報の値（パスワード・トークン・API キー）は持たない。
 * 値は、秘密情報の保管先（SecretPort）に置く（NFR-5.4）。
 */
export const FileServerConnectionSchema = z.object({
  type: z.literal('HTTP'),
  protocol: z.enum(FILE_SERVER_PROTOCOLS).default('HTTPS'),
  host: HostSchema,
  /** 省略は、プロトコルの既定（HTTPS が 443、HTTP が 80）。 */
  port: z
    .number({ error: PORT_MESSAGE })
    .int(PORT_MESSAGE)
    .min(1, PORT_MESSAGE)
    .max(65535, PORT_MESSAGE)
    .optional(),
  authMethod: z.enum(FILE_SERVER_AUTH_METHODS).default('NONE'),
  /** 認証方式が API_KEY のときに、API キーを送るヘッダー名。 */
  apiKeyHeaderName: ApiKeyHeaderNameSchema.default(DEFAULT_API_KEY_HEADER_NAME),
});
export type FileServerConnection = z.infer<typeof FileServerConnectionSchema>;
/** 以前の名前（接続方式が MOCK と HTTP の 2 つだったとき。ADR-0025 の PR 3b で、MOCK を廃止し、HTTP だけになった）。 */
export type HttpFileServerConnection = FileServerConnection;

/** 接続先の表示用の URL（クエリ・認証情報を含まない）。接続が未設定なら undefined。 */
export function describeConnectionTarget(
  connection: FileServerConnection | undefined,
): string | undefined {
  if (connection === undefined) {
    return undefined;
  }
  const scheme = connection.protocol.toLowerCase();
  const port =
    connection.port === undefined || connection.port === defaultHttpPort(connection.protocol)
      ? ''
      : `:${String(connection.port)}`;
  return `${scheme}://${connection.host}${port}`;
}

/**
 * 取り込み元の設定（取り込み元ごとの有効／無効）。接続・認証情報は、設備ごと（ADR-0026）。
 * 以前に保存された取り込み元の接続（`connection`）・接続設定の参照名（`connectionRef`）は、読み込むときに無視する（共通の接続の廃止）。
 */
export const IngestionSourceSchema = z.object({
  sourceId: z.string().min(1).max(100),
  kind: z.enum(INGESTION_SOURCE_KINDS),
  /** 解釈に使う FormatProfile の識別子。 */
  profileId: z.string().min(1),
  /**
   * 取得間隔・自動取り込みの有効／無効は、設備ごとの設定（Equipment.intervalMinutes・autoIngestEnabled。ADR-0031）。
   * 以前に保存された取り込み元ごとの値は、読み込むときに無視する（移行しない）。
   */
});
export type IngestionSource = z.infer<typeof IngestionSourceSchema>;

/** 設備ごとの、取り込みの最終の実行。一度も実行していない設備は、日時・結果が null。 */
export const EquipmentIngestionStatusSchema = z.object({
  equipmentId: EquipmentIdSchema,
  name: z.string(),
  /** 設備のファイルのパス（Equipment.sourceFilePath）。取り込みの対象は、ファイルのパスを持つ設備だけ。 */
  sourceFilePath: z.string().optional(),
  /** 設備の接続（ADR-0026）。未設定なら、省略（取り込みは「接続先が設定されていません」で失敗する）。 */
  connection: FileServerConnectionSchema.optional(),
  /**
   * 「データが古い（取り込みが停止中）」の基準（分）。その設備の取得間隔 × 倍数（サーバーの設定 `STALE_AFTER_INTERVALS`）、最低 3 分
   * （ダッシュボードと同じ基準。ADR-0016 の D-12）。画面は、最後にデータが取れた日時から、この分数を超えていれば「停止中」にする。
   */
  staleThresholdMinutes: z.number().positive().optional(),
  /** 自動取り込みを有効にするか（Equipment.autoIngestEnabled。省略は有効。ADR-0031）。 */
  autoIngestEnabled: z.boolean(),
  /** 取得間隔（分）の指定（Equipment.intervalMinutes）。省略は、種別ごとの既定。 */
  intervalMinutes: z.number().int().positive().optional(),
  /** 設備の認証情報の状態（接続が未設定、または、認証方式が「なし」なら、不要）。値は含めない。 */
  credentials: IngestionCredentialStatusSchema.default({ state: 'NOT_REQUIRED' }),
  lastStartedAt: IsoDateTimeSchema.nullable(),
  /** 画面の知らない結果は UNKNOWN（応答専用。版ずれへの耐性）。 */
  lastResult: tolerantEnum(INGESTION_RESULTS).nullable(),
  /** 最後に成功（SUCCESS）した実行の終了日時。 */
  lastSuccessAt: IsoDateTimeSchema.nullable(),
  /** 最後に新しいデータ（1 件以上の記録）を取り込んだ実行の終了日時。 */
  lastDataAt: IsoDateTimeSchema.nullable(),
});
export type EquipmentIngestionStatus = z.infer<typeof EquipmentIngestionStatusSchema>;

/** 取り込み元の設定と状況（解釈に使う仕様の版・状態、最終の取得）。認証情報の値は含めない。 */
export const IngestionSourceStatusSchema = IngestionSourceSchema.extend({
  formatProfile: z.object({
    versionLabel: z.string(),
    status: z.enum(['PROVISIONAL', 'CONFIRMED']),
  }),
  lastStartedAt: IsoDateTimeSchema.nullable(),
  lastSuccessAt: IsoDateTimeSchema.nullable(),
  /** その取り込み元の種別の設備ごとの、最終の実行（設備の一覧の順）。 */
  equipment: z.array(EquipmentIngestionStatusSchema).default([]),
  isRunning: z.boolean(),
});
export type IngestionSourceStatus = z.infer<typeof IngestionSourceStatusSchema>;

export const IngestionSettingsResponseSchema = z.object({
  sources: z.array(IngestionSourceStatusSchema),
});
export type IngestionSettingsResponse = z.infer<typeof IngestionSettingsResponseSchema>;

/** PUT /ingestion/equipment/{equipmentId}/connection の入力（設備ごとの接続の保存）。 */
export const EquipmentConnectionUpdateSchema = z.object({
  connection: FileServerConnectionSchema,
});
export type EquipmentConnectionUpdate = z.infer<typeof EquipmentConnectionUpdateSchema>;

/** 設備ごとの接続の、保存・削除の応答。削除のあとは、接続は省略（未設定）。 */
export const EquipmentConnectionResponseSchema = z.object({
  equipmentId: EquipmentIdSchema,
  connection: FileServerConnectionSchema.optional(),
  credentials: IngestionCredentialStatusSchema,
});
export type EquipmentConnectionResponse = z.infer<typeof EquipmentConnectionResponseSchema>;

export const ConnectionTestResponseSchema = z.object({ ok: z.boolean(), message: z.string() });
export type ConnectionTestResponse = z.infer<typeof ConnectionTestResponseSchema>;

/**
 * 画面から置く、取り込み用のファイルの大きさの上限（バイト。1 MiB）。API の本文の上限と同じ（本文は、ファイルそのもの。JSON の包みは付けない）。
 * 自前のファイルサーバーの `PUT` の上限（`HOSTED_FILE_MAX_BYTES`）とも同じ（ADR-0027）。
 */
export const SOURCE_FILE_MAX_BYTES = 1024 * 1024;

/**
 * 置く前の検査の結果（`POST /ingestion/equipment/{id}/source-file/check`）。取り込みと同じ解釈（FormatProfile・項目の検証）を、保存せずに行う。
 * `problems`（置けない理由）が空でなければ、`ok` は false。`warnings`（置けるが、取り込みで「不正」などになる点）は、項目名だけで、値を含めない。
 */
export const SourceFileInspectionSchema = z.object({
  ok: z.boolean(),
  /** 解釈に使う仕様の版の表記（例: `robot-json@1.0.0(CONFIRMED)`）。 */
  formatLabel: z.string(),
  /** ファイルの大きさ（バイト）。 */
  size: z.number().int().nonnegative(),
  /** 読み取れた計測日時。読み取れなければ省略。 */
  observedAt: IsoDateTimeSchema.optional(),
  /** 読み取れた項目の数（取り込みの対象の項目）。 */
  itemCount: z.number().int().nonnegative(),
  problems: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type SourceFileInspection = z.infer<typeof SourceFileInspectionSchema>;

/** ファイルを置いた結果（`PUT /ingestion/equipment/{id}/source-file`）。検査の結果と、置いた日時。 */
export const SourceFilePlacedSchema = SourceFileInspectionSchema.extend({
  placedAt: IsoDateTimeSchema,
});
export type SourceFilePlaced = z.infer<typeof SourceFilePlacedSchema>;
