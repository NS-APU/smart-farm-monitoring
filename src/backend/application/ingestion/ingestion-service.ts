/**
 * 取り込みのユースケース（UC-08, UC-09, UC-15, UC-24。JB-01。FR-1、data-flow.md 3章）。
 * 取得（FileSourcePort）→ 取り込み済みの判定 → 解釈（FormatProfile）→ 検証 → 保存 → ログ → 評価の更新。
 * 取り込み元ごとに独立して実行・再試行し、1つの失敗が他の取り込み元・他の機能を止めない（FR-1.9）。
 * 再試行しても取得できない場合は、取り込み失敗の通知を作る（UC-24）。
 */

import { createHash } from 'node:crypto';
import { findItemDefinition } from '@smart-farm/shared/constants/items';
import { MIN_STALE_THRESHOLD_MINUTES } from '@smart-farm/shared/constants/status';
import { AppError, validationError } from '@smart-farm/shared/errors';
import { toEquipmentId, type EquipmentId } from '@smart-farm/shared/schemas/common';
import {
  effectiveIntervalMinutes,
  staleThresholdMinutesOf,
  type Equipment,
} from '@smart-farm/shared/schemas/equipment';
import type {
  FacilityIngestion,
  IngestionLog,
  IngestionRunResponse,
  IngestionSource,
} from '@smart-farm/shared/schemas/ingestion';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import type { SourceFileInspection } from '@smart-farm/shared/schemas/ingestion';
import type { StatusCodeDefinition } from '@smart-farm/shared/schemas/status-code';
import { MS_PER_MINUTE } from '@smart-farm/shared/time';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import {
  classifyValue,
  isRejectedQuality,
  isUsableQuality,
} from '../../domain/observation-quality.ts';
import {
  equipmentIdOfIngestionFailureKey,
  ingestionFailureKey,
} from '../../domain/notification-rules.ts';
import { countUnregisteredStatusCodes } from '../../domain/unregistered-status-code.ts';
import type { EvaluationService } from '../evaluation/evaluation-service.ts';
import type { FederationService } from '../federation/federation-service.ts';
import { isDeadlineReached, remainingMs, type Deadline } from '../jobs/deadline.ts';
import type { NotificationService } from '../notification/notification-service.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import {
  FileSourceFailure,
  FileSourceUnavailableError,
  type FileListFailure,
  type FileMeta,
  type FileSourcePort,
} from '../ports/file-source-port.ts';
import {
  FormatError,
  type FormatProfile,
  type FormatProfileRegistry,
} from '../ports/format-profile.ts';
import type { IdGeneratorPort } from '../ports/id-generator-port.ts';
import type { Logger } from '../ports/logger-port.ts';
import type { Repositories } from '../ports/repositories.ts';
import { errorLogFields } from '../error-fields.ts';
import type { AppSettings } from '../settings.ts';
import { OperationTimeoutError, withTimeout } from '../with-timeout.ts';
import { isAutoIngestionTarget } from './auto-target.ts';
import { sourceDisplayName, type IngestionSettings } from './ingestion-settings.ts';
import { recordUnregisteredStatusCodes } from './unregistered-status-codes.ts';

/** 設備ごとの失敗の通知に載せる設備の数（それを超えた分は、「ほか N 件」）。 */
const FAILED_EQUIPMENT_SHOWN = 3;

/** 通知に載せる設備の名前の数（それを超えた分は、「ほか N 件」）。 */
const STOPPED_NAMES_SHOWN = 3;

/** 止まった設備の名前（先頭の 3 つ。残りは「ほか N 件」）。 */
function stoppedEquipmentNames(stopped: readonly Equipment[]): string {
  const shown = stopped.slice(0, STOPPED_NAMES_SHOWN).map((item) => `「${item.name}」`);
  const rest = stopped.length - shown.length;
  return rest > 0 ? `${shown.join('')}ほか ${String(rest)} 件` : shown.join('');
}

/** 設備ごとの、1 回の実行の集計（ログ・最終の実行の結果を決める）。 */
interface Tally {
  filesProcessed: number;
  recordCount: number;
  rejectedCount: number;
  failedFiles: number;
  /** 設定したが、ファイルに見つからなかった項目の識別子（取り込みログの「エラー内容」に、項目名だけを残す）。 */
  missingFields: Set<string>;
  /** 取り込めなかった記録の、理由の種類ごとの件数（取り込みログの「エラー内容」に、件数だけを残す）。 */
  rejectionReasons: Map<RejectionKind, number>;
}

/** 記録を取り込めなかった理由の種類（表示順）。値・項目名は、ログに残さない。 */
const REJECTION_LABELS = {
  UNDEFINED_ITEM: '定義にない項目',
  INVALID_VALUE: '値が不正',
  MISSING_VALUE: '値がない',
  UNREADABLE_TIMESTAMP: '計測日時が読めない',
  UNLINKED: '設備に結びつかない',
} as const;
type RejectionKind = keyof typeof REJECTION_LABELS;
type RejectionCounts = ReadonlyMap<RejectionKind, number>;

function countRejection(counts: Map<RejectionKind, number>, kind: RejectionKind, by = 1): void {
  counts.set(kind, (counts.get(kind) ?? 0) + by);
}

const emptyTally = (): Tally => ({
  filesProcessed: 0,
  recordCount: 0,
  rejectedCount: 0,
  failedFiles: 0,
  missingFields: new Set(),
  rejectionReasons: new Map(),
});

/**
 * 取り込みログの「エラー内容」。取り込めなかったファイルの件数と、設定した項目で、ファイルに見つからなかったもの（項目名だけ。値は含めない）。
 * どちらもなければ、なし（従来のログと同じ）。結果（成功・一部成功・失敗）は、項目の欠落では変えない。
 */
function tallyErrorMessage(tally: Tally): string | undefined {
  const parts: string[] = [];
  if (tally.failedFiles > 0) {
    parts.push(`${String(tally.failedFiles)}件のファイルを取り込めませんでした`);
  }
  const reasons = (Object.keys(REJECTION_LABELS) as RejectionKind[]).flatMap((kind) => {
    const count = tally.rejectionReasons.get(kind) ?? 0;
    return count > 0 ? [`${REJECTION_LABELS[kind]} ${String(count)}件`] : [];
  });
  if (reasons.length > 0) {
    parts.push(`取り込めなかった記録: ${reasons.join('、')}`);
  }
  if (tally.missingFields.size > 0) {
    parts.push(`設定した項目がファイルに見つかりません: ${[...tally.missingFields].join(', ')}`);
  }
  return parts.length === 0 ? undefined : parts.join('。');
}

/**
 * 取り込みの実行結果。API の応答（IngestionRunResponse）と同じ形。ただし、結果は、サーバーが作る値だけ（応答の UNKNOWN は、画面の版ずれへの耐性）。
 * `deletedEquipmentCount`（削除済みの設備のレコードの数）は、ファイルの中に設備の識別子を持たなくなったため、数えない（常に 0。
 * 過去のログの表示のために、項目だけ残す）。
 */
export type IngestionRunSummary = Omit<IngestionRunResponse, 'result'> & {
  readonly result: IngestionLog['result'];
};

export interface ConnectionTestResult {
  readonly ok: boolean;
  /** 利用者に見せるメッセージ。内部情報・認証情報を含めない（NFR-5.6）。 */
  readonly message: string;
}

export interface IngestionService {
  /**
   * 取り込み元を1つ実行する。実行中の場合は CONFLICT（二重実行の防止。設備を指定しても、取り込み元単位）。
   * `equipmentId` を指定すると、その設備のファイルだけを取り込む（設備がなければ NOT_FOUND、
   * 取り込み元の種別の設備でない・ファイルのパスがなければ VALIDATION_ERROR）。
   * `route: 'manual'`（API の手動実行）は、API の Lambda の上限に収まるよう、短い通信の上限・再試行なしの設定（`manualRun`）で実行する
   * （省略は、定期の取り込み（ジョブ）の設定）。
   */
  runSource(
    sourceId: string,
    options?: { readonly equipmentId?: string; readonly route?: 'job' | 'manual' },
  ): Promise<IngestionRunSummary>;
  /**
   * 取得間隔が来ている取り込み元を、最後の開始が古い順に実行する（スケジューラ。JB-01）。
   * `deadline`（ジョブの時間の予算）に達したら、新しい取り込み元・ファイルには進まず、処理しなかった分を、取り込みログに「持ち越し」として残す
   * （次回の実行で、先に処理される）。省略（ローカル・テスト）は、期限なし。
   */
  runDueSources(options?: { readonly deadline?: Deadline }): Promise<IngestionRunSummary[]>;
  /** 設備 1 つの接続テスト（その設備の接続・認証情報・ファイルのパス）。設備がなければ NOT_FOUND。 */
  testEquipmentConnection(equipmentId: string): Promise<ConnectionTestResult>;
  /** 取り込み元が実行中か（二重実行の防止。画面で、実行中を示す）。 */
  isRunning(sourceId: string): boolean;
  /**
   * ファイルの内容を、取り込みと同じ解釈（FormatProfile・項目の検証）で検査する。**何も保存しない**（置く前の検査）。
   * 読み取れない（形式違い・計測日時がない・空）は、置けない理由（`problems`）に、取り込みで「不正」「欠損」になる項目は、警告（`warnings`。項目名だけ）にする。
   */
  inspectFile(
    sourceId: string,
    equipmentId: EquipmentId,
    content: string,
  ): Promise<SourceFileInspection>;
}

export interface IngestionServiceDeps {
  readonly repositories: Pick<
    Repositories,
    | 'equipment'
    | 'observations'
    | 'statusCodes'
    | 'unregisteredStatusCodes'
    | 'ingestion'
    | 'settings'
  >;
  readonly ingestionSettings: IngestionSettings;
  readonly fileSource: FileSourcePort;
  readonly profiles: FormatProfileRegistry;
  readonly evaluation: EvaluationService;
  readonly notifications: NotificationService;
  readonly federation: FederationService;
  readonly clock: ClockPort;
  readonly ids: IdGeneratorPort;
  readonly settings: AppSettings['ingestion'];
  readonly logger: Logger;
}

/** 外部への通信の時間制限・再試行の設定（定期の取り込みと、手動の実行で、別の値を使う）。 */
interface IoPolicy {
  readonly ioTimeoutMs: number;
  readonly maxAttempts: number;
  readonly retryBaseDelayMs: number;
}

/**
 * ファイル一覧の取得結果（再試行の回数つき）。`failures` は、再試行しても、一覧を取得できなかった設備のファイル（ADR-0026）。
 * 1 つの設備の接続の失敗は、ほかの設備のファイルを止めない。
 */
type Listing =
  | {
      readonly ok: true;
      readonly files: readonly FileMeta[];
      readonly failures: readonly FileListFailure[];
      readonly attempts: number;
    }
  | { readonly ok: false; readonly error: unknown; readonly attempts: number };

/** 時間の予算（期限）に達して、処理できなかった取り込み元・ファイルを、次回へ持ち越したときの、取り込みログの文言。 */
const CARRY_OVER_MESSAGE = '時間の予算の都合で、次回へ持ち越しました';

/** ファイルを取り込めなかった理由（通知・ログの文言を決める）。利用者に見せるため、内部情報を含めない。 */
const FAILURE_REASONS = {
  READ: 'ファイルを読めませんでした',
  FORMAT: '形式が仕様と異なるため、取り込めませんでした',
  TOO_LARGE: 'ファイルが大きすぎるため、読み込めませんでした',
  UNEXPECTED: 'ファイルの取り込み中にエラーが発生しました',
} as const;
type FailureKind = keyof typeof FAILURE_REASONS;

interface FileOutcome {
  /** 取り込んだファイルの識別子（設備ごとのログの帰属に使う）。 */
  readonly fileId: string;
  readonly recordCount: number;
  readonly rejectedCount: number;
  readonly failed: boolean;
  /** 失敗した場合の理由（failed が true のとき）。 */
  readonly failureKind?: FailureKind;
  /** 観測値を保存した設備（評価し直す設備）。 */
  readonly equipmentIds: readonly EquipmentId[];
  /** 設備ごとの、保存した記録の数（評価に使える記録）。設備ごとのログに使う。 */
  readonly savedByEquipment: ReadonlyMap<EquipmentId, number>;
  /**
   * 設備ごとの、取り込めなかった記録の数（設備の項目で、定義にない項目・不正な値。不正な値は、新しく保存した観測値だけ数える。
   * 同じ不正な値が、更新のたびに、ログを増やさないように）。設備ごとのログに使う。
   */
  readonly rejectedByEquipment: ReadonlyMap<EquipmentId, number>;
  /** どの設備にも結びつかない、取り込めなかった記録の数（計測日時の誤り。失敗したファイルの 1 件も含む）。 */
  readonly unlinkedRejected: number;
  /** ハウスごとの結果（ファイルに結びつくハウスだけ）。 */
  readonly facilities: readonly FacilityIngestion[];
  /** 新しく保存した「不正」の観測値のうち、定義にないステータスコードの値の、コード値ごとの件数（SC-12-5）。 */
  readonly unregisteredStatusCodes: ReadonlyMap<string, number>;
  /** 設定したが、ファイルに見つからなかった項目の識別子（値は含めない）。 */
  readonly missingFields: readonly string[];
  /** 項目ごとの記録（定義にない項目・値が不正・値がない）を取り込めなかった理由の種類ごとの件数（設備のログに数える分）。 */
  readonly itemRejectionReasons: RejectionCounts;
  /** 設備に結びつかない記録（計測日時が読めない・設備が分からない）を取り込めなかった理由の種類ごとの件数。 */
  readonly unlinkedRejectionReasons: RejectionCounts;
}

function failedOutcome(
  fileId: string,
  failureKind: FailureKind,
  rejectedCount = 0,
  failedFacilityIds: readonly string[] = [],
): FileOutcome {
  return {
    fileId,
    recordCount: 0,
    rejectedCount,
    failed: true,
    failureKind,
    equipmentIds: [],
    savedByEquipment: new Map(),
    rejectedByEquipment: new Map(),
    unlinkedRejected: rejectedCount,
    unregisteredStatusCodes: new Map(),
    missingFields: [],
    itemRejectionReasons: new Map(),
    unlinkedRejectionReasons: new Map(),
    facilities: failedFacilityIds.map((facilityId) => ({
      facilityId,
      result: 'FAILURE',
      recordCount: 0,
    })),
  };
}

/**
 * 設備ごとの取得間隔の判定で、間隔の少し前に起動されても、間隔が来たものとして扱う余裕（ミリ秒）。
 * ジョブ（JB-01）は、1 分ごとに起動するが、起動の時刻は、少しずれる。余裕がないと、1 分の間隔の設備が、2 分に 1 回になる。
 */
const DUE_TOLERANCE_MS = 5000;

/** 設備の取得間隔（最終の開始から）が来ているか。記録のない設備は、来ている（D-11）。 */
function isIntervalDue(
  equipment: Pick<Equipment, 'equipmentType' | 'intervalMinutes'>,
  startedAt: Date | undefined,
  nowMs: number,
): boolean {
  if (startedAt === undefined) {
    return true;
  }
  const intervalMinutes = effectiveIntervalMinutes(equipment) ?? 1;
  return nowMs - startedAt.getTime() + DUE_TOLERANCE_MS >= intervalMinutes * MS_PER_MINUTE;
}

/** 取り込み元の種別に合う設備の、対応表（ファイルの内容・パスから、設備・ハウスを引く）。 */
interface EquipmentIndex {
  /** 取り込み元の種別に合う、有効な設備（取得間隔・ファイルパスを含む）。 */
  readonly members: readonly Equipment[];
  /** 設備 → 閲覧範囲のハウス（ロボット・センサーは親のハウス）。 */
  readonly facilityOf: ReadonlyMap<EquipmentId, string>;
  /**
   * ファイルのパス（設備の sourceFilePath）→ そのファイルの設備（記録の設備・取り込みログの設備）。
   * 設備ごとに 1 ファイル（パスは、設備の間で一意。ファイルの中に設備の識別子は持たない）。
   */
  readonly equipmentByFile: ReadonlyMap<string, EquipmentId>;
}

/** ハウスごとの結果を、まとめる（同じハウスは、1 つに。失敗が 1 つでもあれば失敗、件数は合計）。 */
function mergeFacilities(entries: readonly FacilityIngestion[]): FacilityIngestion[] {
  const merged = new Map<string, FacilityIngestion>();
  for (const entry of entries) {
    const current = merged.get(entry.facilityId);
    merged.set(
      entry.facilityId,
      current === undefined
        ? entry
        : {
            facilityId: entry.facilityId,
            result:
              current.result === 'FAILURE' || entry.result === 'FAILURE' ? 'FAILURE' : 'SUCCESS',
            recordCount: current.recordCount + entry.recordCount,
          },
    );
  }
  return [...merged.values()].sort((left, right) =>
    left.facilityId.localeCompare(right.facilityId),
  );
}

type StatusCodeMap = ReadonlyMap<string, StatusCodeDefinition>;

function decideResult(counts: {
  filesProcessed: number;
  failedFiles: number;
  recordCount: number;
  rejectedCount: number;
}): IngestionLog['result'] {
  if (counts.filesProcessed === 0 || (counts.failedFiles === 0 && counts.rejectedCount === 0)) {
    return 'SUCCESS';
  }
  return counts.recordCount > 0 ? 'PARTIAL' : 'FAILURE';
}

/**
 * 更新日時がこの時間（ミリ秒）以内のファイルは、書き換えの最中かもしれないため、読まずに、次の周期に回す（D-08）。
 * 同じファイルを、続けて回すのは、この回数まで。時計のずれ・書き換えが続くファイルで、永遠に取り込まれないのを避ける安全策。
 */
const RECENT_WRITE_WINDOW_MS = 1000;
const MAX_CONSECUTIVE_DEFERRALS = 2;

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

export function createIngestionService(deps: IngestionServiceDeps): IngestionService {
  const { repositories, ingestionSettings, fileSource, profiles, clock, ids, settings, logger } =
    deps;
  const running = new Set<string>();
  /** 続けて次の周期に回したファイルの回数（取り込み元・ファイルごと。プロセスの中だけ。プロセスが替わると、数え直す）。 */
  const deferrals = new Map<string, number>();

  async function findSource(sourceId: string): Promise<IngestionSource> {
    const source = (await ingestionSettings.listSources()).find(
      (candidate) => candidate.sourceId === sourceId,
    );
    if (source === undefined) {
      throw new AppError('NOT_FOUND', '取り込み元が見つかりません。');
    }
    return source;
  }

  /**
   * 接続・一覧の取得を、間隔を広げながら再試行する（NFR-4.4）。
   * 全体に上限を設ける: 1 回の試行は、通信の上限（`ioTimeoutMs`）・全体の上限（通信の上限 × 試行回数。再試行の待ちを含む）・
   * ジョブの期限までの残りの、いちばん短い時間で打ち切る（打ち切ると、ポートに中止を伝え、進行中の通信を破棄させる）。
   * 上限・期限を使い切ったら、再試行しない。
   */
  async function listFilesWithRetry(
    sourceId: string,
    paths: readonly string[] | undefined,
    io: IoPolicy,
    deadline?: Deadline,
  ): Promise<Listing> {
    const startedAtMs = clock.now().getTime();
    const totalBudgetMs = io.ioTimeoutMs > 0 ? io.ioTimeoutMs * io.maxAttempts : undefined;
    /** 次の試行に使える時間（ミリ秒）。上限がなければ undefined（無制限）。使い切っていれば 0。 */
    const budgetMs = (): number | undefined => {
      const nowMs = clock.now().getTime();
      const candidates = [
        io.ioTimeoutMs > 0 ? io.ioTimeoutMs : undefined,
        totalBudgetMs === undefined ? undefined : totalBudgetMs - (nowMs - startedAtMs),
        remainingMs(deadline, nowMs),
      ].filter((value): value is number => value !== undefined);
      return candidates.length === 0 ? undefined : Math.max(0, Math.min(...candidates));
    };
    let attemptsMade = 0;
    let lastError: unknown;
    // 設備ごとの失敗は、失敗したファイルのパスだけを再試行する（取得できたファイルは、結果に保つ）
    let files: FileMeta[] = [];
    let pending: readonly string[] | undefined = paths;
    let failures = new Map<string, FileSourceUnavailableError>();
    let listedOnce = false;
    for (let attempt = 1; attempt <= io.maxAttempts; attempt += 1) {
      const attemptBudgetMs = budgetMs();
      if (attemptBudgetMs === 0) {
        // 全体の上限・期限を使い切った: これ以上、試行しない
        lastError ??= new FileSourceUnavailableError('ファイルサーバーが応答しません');
        logger.warn('時間の上限に達したため、ファイルの一覧の取得を打ち切りました', {
          sourceId,
          attempt,
        });
        break;
      }
      attemptsMade = attempt;
      const collected = new Map<string, FileSourceUnavailableError>();
      try {
        const listed = await withTimeout(
          (signal) =>
            fileSource.listFiles(sourceId, {
              ...(pending === undefined ? {} : { paths: pending }),
              onFailure: ({ path, error }) => {
                collected.set(path, error);
              },
              signal,
            }),
          attemptBudgetMs ?? 0,
          'ファイルの一覧の取得',
        );
        // 再試行したパスの結果は、前回の結果を置き換える
        const retried = new Set(pending ?? []);
        files = [...files.filter((file) => !retried.has(file.fileId)), ...listed].sort(
          (left, right) =>
            left.modifiedAt.getTime() - right.modifiedAt.getTime() ||
            left.fileId.localeCompare(right.fileId),
        );
        listedOnce = true;
        failures = collected;
        if (collected.size === 0) {
          return { ok: true, files, failures: [], attempts: attempt };
        }
        pending = [...collected.keys()];
        logger.warn('一部のファイルの一覧を取得できませんでした', {
          sourceId,
          attempt,
          failedCount: collected.size,
        });
      } catch (error) {
        // 応答がない（タイムアウト）場合は、接続できなかったものとして扱い、再試行する
        const failure =
          error instanceof OperationTimeoutError
            ? new FileSourceUnavailableError('ファイルサーバーが応答しません', { cause: error })
            : error;
        if (listedOnce && pending !== undefined && failure instanceof FileSourceUnavailableError) {
          // 一部の設備の再試行が、一覧そのものの失敗になった: 再試行したパスは、失敗のまま
          failures = new Map(pending.map((path) => [path, failure]));
        } else if (listedOnce) {
          // 想定外のエラー（バグなど）は、取得できたファイルがあっても、全体の失敗として伝える
          return { ok: false, error: failure, attempts: attempt };
        } else {
          lastError = failure;
        }
        logger.warn('ファイルの一覧の取得に失敗しました', { sourceId, attempt });
      }
      if (attempt < io.maxAttempts) {
        await clock.sleep(io.retryBaseDelayMs * 2 ** (attempt - 1));
      }
    }
    if (!listedOnce) {
      return { ok: false, error: lastError, attempts: attemptsMade };
    }
    return {
      ok: true,
      files,
      failures: [...failures].map(([path, error]) => ({ path, error })),
      attempts: attemptsMade,
    };
  }

  function toObservations(
    profile: FormatProfile,
    fileId: string,
    content: string,
    equipmentId: EquipmentId | undefined,
    statusCodes: StatusCodeMap,
    receivedAt: Date,
  ): {
    observations: Observation[];
    rejectedCount: number;
    unlinkedRejected: number;
    itemRejected: Map<EquipmentId, number>;
    missingFields: readonly string[];
    unlinkedReasons: RejectionCounts;
    unknownItemCount: number;
  } {
    const parsed = profile.parse(content);
    const missingFields = parsed.missingFields ?? [];
    const unlinkedReasons = new Map<RejectionKind, number>();
    countRejection(unlinkedReasons, 'UNREADABLE_TIMESTAMP', parsed.rejectedCount);
    let unknownItemCount = 0;
    const observations: Observation[] = [];
    let rejectedCount = parsed.rejectedCount;
    let unlinkedRejected = parsed.rejectedCount;
    const itemRejected = new Map<EquipmentId, number>();
    const { record } = parsed;
    if (record !== undefined) {
      const observedAtMs = Date.parse(record.observedAt);
      if (equipmentId === undefined || Number.isNaN(observedAtMs)) {
        rejectedCount += 1;
        unlinkedRejected += 1;
        countRejection(
          unlinkedReasons,
          equipmentId === undefined ? 'UNLINKED' : 'UNREADABLE_TIMESTAMP',
        );
        return {
          observations,
          rejectedCount,
          unlinkedRejected,
          itemRejected,
          missingFields,
          unlinkedReasons,
          unknownItemCount,
        };
      }
      const observedAt = new Date(observedAtMs);
      for (const [itemKey, rawValue] of Object.entries(record.fields)) {
        const item = findItemDefinition(itemKey);
        if (item === undefined) {
          rejectedCount += 1;
          itemRejected.set(equipmentId, (itemRejected.get(equipmentId) ?? 0) + 1);
          unknownItemCount += 1;
          continue;
        }
        const verdict = classifyValue(itemKey, rawValue, {
          observedAt,
          receivedAt,
          lateAfterMinutes: settings.lateAfterMinutes,
          futureToleranceMinutes: settings.futureToleranceMinutes,
          statusCodes,
        });
        if (isRejectedQuality(verdict.quality)) {
          rejectedCount += 1;
        }
        const keepsRawValue = typeof rawValue === 'number' || typeof rawValue === 'string';
        observations.push({
          equipmentId,
          category: item.category,
          itemKey,
          observedAt: observedAt.toISOString(),
          value: verdict.quality !== 'MISSING' && keepsRawValue ? rawValue : null,
          source: 'AUTO_IMPORT',
          quality: verdict.quality,
          receivedAt: receivedAt.toISOString(),
          sourceFileId: fileId,
          formatProfileVersion: profile.versionLabel,
          isDeleted: false,
        });
      }
    }
    return {
      observations,
      rejectedCount,
      unlinkedRejected,
      itemRejected,
      missingFields,
      unlinkedReasons,
      unknownItemCount,
    };
  }

  async function loadStatusCodes(): Promise<StatusCodeMap> {
    const list = await repositories.statusCodes.list({ includeDeleted: true });
    return new Map(list.map((definition) => [definition.code, definition]));
  }

  /**
   * 更新日時が 1 秒以内のファイルは、次の周期に回す（書き換えの最中の、途中までのファイルを読まない。D-08）。
   * 安全策: 更新日時が、こちらの現在時刻より未来のとき、または、同じファイルを続けて 2 周期回したときは、回さずに読む。
   */
  function shouldDeferRecentlyWritten(sourceId: string, file: FileMeta): boolean {
    const key = `${sourceId}\u0000${file.fileId}`;
    const ageMs = clock.now().getTime() - file.modifiedAt.getTime();
    const recentlyWritten = ageMs >= 0 && ageMs <= RECENT_WRITE_WINDOW_MS;
    const count = deferrals.get(key) ?? 0;
    if (!recentlyWritten || count >= MAX_CONSECUTIVE_DEFERRALS) {
      deferrals.delete(key);
      return false;
    }
    deferrals.set(key, count + 1);
    return true;
  }

  /**
   * 変わった観測値だけを選ぶ（D-08）。同じ一意キー（設備・項目・計測日時・取得元）で、値と品質が同じものは、触らない
   * （受信日時も、そのまま。「新しい計測がない」ことを、受信日時で検知できるように）。
   */
  async function selectChanged(observations: readonly Observation[]): Promise<Observation[]> {
    const changed: Observation[] = [];
    for (const observation of observations) {
      const existing = await repositories.observations.findByKey(
        observation.equipmentId,
        observation.itemKey,
        observation.observedAt,
        observation.source,
      );
      const isSame =
        existing?.value === observation.value && existing.quality === observation.quality;
      if (!isSame) {
        changed.push(observation);
      }
    }
    return changed;
  }

  /** 保存した観測値から、ハウスごとの結果（成功。件数は、評価に使える記録）を求める。観測値がなければ、なし。 */
  function facilityResultsOf(
    observations: readonly Observation[],
    equipmentIndex: EquipmentIndex,
  ): FacilityIngestion[] {
    const entries: FacilityIngestion[] = [];
    for (const observation of observations) {
      const facilityId = equipmentIndex.facilityOf.get(observation.equipmentId);
      if (facilityId !== undefined) {
        entries.push({
          facilityId,
          result: 'SUCCESS',
          recordCount: isUsableQuality(observation.quality) ? 1 : 0,
        });
      }
    }
    return mergeFacilities(entries);
  }

  async function processFile(
    source: IngestionSource,
    profile: FormatProfile,
    file: FileMeta,
    equipmentIndex: EquipmentIndex,
    statusCodes: StatusCodeMap,
    io: IoPolicy,
  ): Promise<FileOutcome | null> {
    // ファイルの設備は、ファイルのパスで決める（設備ごとに 1 ファイル）
    const fileEquipmentId = equipmentIndex.equipmentByFile.get(file.fileId);
    const fileFacilityId =
      fileEquipmentId === undefined ? undefined : equipmentIndex.facilityOf.get(fileEquipmentId);
    const fileFacilityIds = fileFacilityId === undefined ? [] : [fileFacilityId];
    const fetchedAt = clock.now();
    // 大きすぎるファイルは、メモリ・実行時間を使い切らないよう、読まずに失敗として扱う
    if (file.sizeBytes > settings.maxFileBytes) {
      logger.warn('ファイルが大きすぎるため、読み込みませんでした', {
        sourceId: source.sourceId,
        fileId: file.fileId,
        sizeBytes: file.sizeBytes,
      });
      return failedOutcome(file.fileId, 'TOO_LARGE', 0, fileFacilityIds);
    }
    if (shouldDeferRecentlyWritten(source.sourceId, file)) {
      logger.info('ファイルが書き換えられた直後のため、次の周期に回します', {
        sourceId: source.sourceId,
        fileId: file.fileId,
      });
      return null;
    }
    let content: string;
    try {
      content = await withTimeout(
        (signal) => fileSource.readFile(source.sourceId, file.fileId, { signal }),
        io.ioTimeoutMs,
        'ファイルの読み取り',
      );
    } catch {
      logger.warn('ファイルを読めませんでした', { sourceId: source.sourceId, fileId: file.fileId });
      return failedOutcome(file.fileId, 'READ', 0, fileFacilityIds);
    }
    const contentHash = hashContent(content);
    // 同じファイル（識別子とハッシュ、または内容のハッシュが同じ）は、取り込まない（FR-1.6）
    if (
      (await repositories.ingestion.findIngestedFile(source.sourceId, file.fileId, contentHash)) !==
      undefined
    ) {
      return null;
    }

    try {
      const parsed = toObservations(
        profile,
        file.fileId,
        content,
        fileEquipmentId,
        statusCodes,
        fetchedAt,
      );
      const { rejectedCount } = parsed;
      const observations = await selectChanged(parsed.observations);
      // 順序: 連携キューへの投入 → 観測値の保存 → 取り込み済みの記録。どの段階で失敗しても、次回、再び取り込める
      // （投入の失敗は、何も残さない。保存の失敗は、再投入になるが、重複は連携の受け手が吸収する。ADR-0016）
      if (observations.length > 0) {
        await deps.federation.enqueue({
          targetType: 'OBSERVATION',
          targetRef: `${source.sourceId}#${file.fileId}`,
          payload: { sourceId: source.sourceId, fileId: file.fileId, observations },
        });
      }
      await repositories.observations.saveMany(observations);
      const savedCount = observations.filter((observation) =>
        isUsableQuality(observation.quality),
      ).length;
      const rejectedByEquipment = new Map(parsed.itemRejected);
      const itemRejectionReasons = new Map<RejectionKind, number>();
      countRejection(itemRejectionReasons, 'UNDEFINED_ITEM', parsed.unknownItemCount);
      for (const observation of observations) {
        if (isRejectedQuality(observation.quality)) {
          countRejection(
            itemRejectionReasons,
            observation.quality === 'MISSING' ? 'MISSING_VALUE' : 'INVALID_VALUE',
          );
          rejectedByEquipment.set(
            observation.equipmentId,
            (rejectedByEquipment.get(observation.equipmentId) ?? 0) + 1,
          );
        }
      }
      await repositories.ingestion.recordFile({
        sourceId: source.sourceId,
        fileId: file.fileId,
        contentHash,
        fetchedAt: fetchedAt.toISOString(),
        result: 'SUCCESS',
        recordCount: savedCount,
      });
      const savedByEquipment = new Map<EquipmentId, number>();
      for (const observation of observations) {
        savedByEquipment.set(
          observation.equipmentId,
          (savedByEquipment.get(observation.equipmentId) ?? 0) +
            (isUsableQuality(observation.quality) ? 1 : 0),
        );
      }
      return {
        fileId: file.fileId,
        recordCount: savedCount,
        rejectedCount,
        failed: false,
        equipmentIds: [...new Set(observations.map((observation) => observation.equipmentId))],
        savedByEquipment,
        rejectedByEquipment,
        unlinkedRejected: parsed.unlinkedRejected,
        facilities: facilityResultsOf(observations, equipmentIndex),
        unregisteredStatusCodes: countUnregisteredStatusCodes(observations, statusCodes),
        missingFields: parsed.missingFields,
        itemRejectionReasons,
        unlinkedRejectionReasons: parsed.unlinkedReasons,
      };
    } catch (error) {
      if (!(error instanceof FormatError)) {
        // 想定外の例外（保存の失敗など）。取り込み済みの記録は作らない（次回、再び取り込む）。
        // 原因を残し、呼び出し元へ伝える（取り込みログ・通知は、runSourceUnlocked が残す）
        logger.error('ファイルの取り込みに失敗しました', {
          sourceId: source.sourceId,
          fileId: file.fileId,
          ...errorLogFields(error),
        });
        throw error;
      }
      // 形式違いのファイルは、区別して記録し、取り込みを継続する（FR-1.6）
      await repositories.ingestion.recordFile({
        sourceId: source.sourceId,
        fileId: file.fileId,
        contentHash,
        fetchedAt: fetchedAt.toISOString(),
        result: 'FAILURE',
        recordCount: 0,
        errorMessage: FAILURE_REASONS.FORMAT,
      });
      return failedOutcome(file.fileId, 'FORMAT', 1, fileFacilityIds);
    }
  }

  /** 取り込みの結果のログを書く（1回の実行につき1件）。 */
  async function writeLog(
    source: IngestionSource,
    profile: FormatProfile,
    startedAt: Date,
    outcome: Omit<IngestionRunSummary, 'sourceId' | 'deletedEquipmentCount'> & {
      readonly errorMessage?: string;
      readonly facilities?: readonly FacilityIngestion[];
      /** ログの設備（設備ごとのログ）。なければ、取り込み元単位のログ。 */
      readonly equipmentId?: EquipmentId;
    },
  ): Promise<void> {
    await repositories.ingestion.addLog({
      logId: ids.next(),
      sourceId: source.sourceId,
      ...(outcome.equipmentId === undefined ? {} : { equipmentId: outcome.equipmentId }),
      startedAt: startedAt.toISOString(),
      finishedAt: clock.now().toISOString(),
      result: outcome.result,
      filesProcessed: outcome.filesProcessed,
      recordCount: outcome.recordCount,
      rejectedCount: outcome.rejectedCount,
      attempts: outcome.attempts,
      formatProfileVersion: profile.versionLabel,
      ...omitUndefined({ errorMessage: outcome.errorMessage }),
      ...(outcome.facilities !== undefined && outcome.facilities.length > 0
        ? { facilities: [...outcome.facilities] }
        : {}),
    });
  }

  /** 時間の予算（期限）に達して、処理できなかった分を、次回へ持ち越したことを、取り込みログ（取り込み元単位）に残す。 */
  async function writeCarryOverLog(
    source: IngestionSource,
    startedAt: Date,
    profile?: FormatProfile,
  ): Promise<void> {
    await repositories.ingestion.addLog({
      logId: ids.next(),
      sourceId: source.sourceId,
      startedAt: startedAt.toISOString(),
      finishedAt: clock.now().toISOString(),
      result: 'PARTIAL',
      filesProcessed: 0,
      recordCount: 0,
      rejectedCount: 0,
      attempts: 1,
      ...(profile === undefined ? {} : { formatProfileVersion: profile.versionLabel }),
      errorMessage: CARRY_OVER_MESSAGE,
    });
  }

  /**
   * 実行の結果を、設備ごとの結果と、設備に結びつかない結果に分ける。
   * ファイルが 1 つの設備のもの（設備のファイルパス）で、その設備の記録だけを含むときは、ファイルの結果のすべてを、その設備の結果にする。
   * 設備のファイルに、ほかの設備の記録が入る場合は、設備ごとの記録の数だけを、設備の結果にする。
   * 取り込めなかった記録・取り込めなかったファイル（設備が分からない）は、設備に結びつかない結果（取り込み元単位）にする。
   */
  function attributeOutcomes(
    outcomes: readonly (FileOutcome | null)[],
    equipmentIndex: EquipmentIndex,
  ): {
    readonly perEquipment: ReadonlyMap<EquipmentId, Tally>;
    readonly unlinked: Tally;
    readonly unlinkedFacilities: readonly FacilityIngestion[];
  } {
    const perEquipment = new Map<EquipmentId, Tally>();
    const unlinked = emptyTally();
    const unlinkedFacilities: FacilityIngestion[] = [];
    const tallyOf = (equipmentId: EquipmentId): Tally => {
      const found = perEquipment.get(equipmentId) ?? emptyTally();
      perEquipment.set(equipmentId, found);
      return found;
    };
    for (const outcome of outcomes) {
      if (outcome === null) {
        continue;
      }
      const owner = equipmentIndex.equipmentByFile.get(outcome.fileId);
      const involved = new Set([
        ...outcome.savedByEquipment.keys(),
        ...outcome.rejectedByEquipment.keys(),
      ]);
      if (owner !== undefined && [...involved].every((id) => id === owner)) {
        const tally = tallyOf(owner);
        tally.filesProcessed += 1;
        tally.recordCount += outcome.recordCount;
        tally.rejectedCount +=
          (outcome.rejectedByEquipment.get(owner) ?? 0) + outcome.unlinkedRejected;
        tally.failedFiles += outcome.failed ? 1 : 0;
        addMissing(tally, outcome);
        addReasons(tally, outcome.itemRejectionReasons);
        addReasons(tally, outcome.unlinkedRejectionReasons);
        continue;
      }
      // 記録を保存した設備が 1 つだけのファイルは、結びつかない記録（解釈できない行など）も、その設備のログに数える
      // （1 つの設備のファイルの結果が、2 件のログに分かれないように）。新しい記録がないときは、数えない（同じ行が、ログを増やさない）
      const sole = involved.size === 1 ? [...involved][0] : undefined;
      const soleHasData = sole !== undefined && (outcome.savedByEquipment.get(sole) ?? 0) > 0;
      for (const equipmentId of involved) {
        const tally = tallyOf(equipmentId);
        tally.filesProcessed += 1;
        tally.recordCount += outcome.savedByEquipment.get(equipmentId) ?? 0;
        tally.rejectedCount += outcome.rejectedByEquipment.get(equipmentId) ?? 0;
        addMissing(tally, outcome);
        addReasons(tally, outcome.itemRejectionReasons);
        if (soleHasData) {
          addReasons(tally, outcome.unlinkedRejectionReasons);
          tally.rejectedCount += outcome.unlinkedRejected;
        }
      }
      if (soleHasData && !outcome.failed) {
        continue;
      }
      if (outcome.failed || outcome.unlinkedRejected > 0) {
        if (involved.size === 0) {
          addMissing(unlinked, outcome);
        }
        addReasons(unlinked, outcome.unlinkedRejectionReasons);
        unlinked.filesProcessed += 1;
        unlinked.rejectedCount += outcome.unlinkedRejected;
        unlinked.failedFiles += outcome.failed ? 1 : 0;
        if (outcome.failed) {
          unlinkedFacilities.push(...outcome.facilities);
        }
      }
    }
    return {
      perEquipment,
      unlinked,
      unlinkedFacilities: mergeFacilities(unlinkedFacilities),
    };
  }

  function addReasons(tally: Tally, reasons: RejectionCounts): void {
    for (const [kind, count] of reasons) {
      countRejection(tally.rejectionReasons, kind, count);
    }
  }

  function addMissing(tally: Tally, outcome: FileOutcome): void {
    for (const itemKey of outcome.missingFields) {
      tally.missingFields.add(itemKey);
    }
  }

  /**
   * 取り込みのログを書く（ADR-0016 の D-48）。新しいデータがあった設備・取り込めなかった設備ごとに、1 件ずつ。
   * 設備に結びつかない結果（取り込めなかった記録・ファイル）は、取り込み元単位で、1 件。空振り（新しいデータがない成功）は、残さない。
   */
  async function writeRunLogs(
    source: IngestionSource,
    profile: FormatProfile,
    startedAt: Date,
    attempts: number,
    attribution: ReturnType<typeof attributeOutcomes>,
    equipmentIndex: EquipmentIndex,
  ): Promise<void> {
    for (const [equipmentId, tally] of attribution.perEquipment) {
      if (tally.recordCount === 0 && tally.rejectedCount === 0 && tally.failedFiles === 0) {
        continue;
      }
      const facilityId = equipmentIndex.facilityOf.get(equipmentId);
      await writeLog(source, profile, startedAt, {
        equipmentId,
        result: decideResult(tally),
        filesProcessed: tally.filesProcessed,
        recordCount: tally.recordCount,
        rejectedCount: tally.rejectedCount,
        attempts,
        ...omitUndefined({ errorMessage: tallyErrorMessage(tally) }),
        ...(facilityId === undefined
          ? {}
          : {
              facilities: [
                {
                  facilityId,
                  result: tally.failedFiles > 0 ? 'FAILURE' : 'SUCCESS',
                  recordCount: tally.recordCount,
                },
              ],
            }),
      });
    }
    const { unlinked } = attribution;
    if (unlinked.rejectedCount > 0 || unlinked.failedFiles > 0) {
      await writeLog(source, profile, startedAt, {
        // 取り込めなかったファイルがあれば、失敗。取り込めなかった記録だけなら、一部成功
        result: unlinked.failedFiles > 0 ? 'FAILURE' : 'PARTIAL',
        filesProcessed: unlinked.filesProcessed,
        recordCount: 0,
        rejectedCount: unlinked.rejectedCount,
        attempts,
        ...omitUndefined({ errorMessage: tallyErrorMessage(unlinked) }),
        facilities: attribution.unlinkedFacilities,
      });
    }
  }

  /**
   * 設備ごとの最終の実行を記録する（1 回の実行につき、設備ごとに 1 回の書き込み）。`perEquipment` がなければ、失敗。
   * 設備が 1 つもない取り込み元は、取り込み元ごとの開始日時を、実行の開始のときに記録している。
   */
  async function recordEquipmentRuns(
    members: readonly Equipment[],
    startedAt: Date,
    perEquipment: ReadonlyMap<EquipmentId, Tally> | undefined,
    /** 接続・認証などで、ファイルの一覧を取得できなかった設備。最終の実行は、失敗にする。 */
    failedEquipmentIds: ReadonlySet<EquipmentId> = new Set(),
  ): Promise<void> {
    const finishedAt = clock.now();
    await repositories.ingestion.recordEquipmentRuns(
      members.map((member) => {
        const tally = perEquipment?.get(member.equipmentId);
        const failed = perEquipment === undefined || failedEquipmentIds.has(member.equipmentId);
        return {
          equipmentId: member.equipmentId,
          startedAt,
          finishedAt,
          result: failed ? 'FAILURE' : tally === undefined ? 'SUCCESS' : decideResult(tally),
          dataIngested: !failed && tally !== undefined && tally.recordCount > 0,
        };
      }),
    );
  }

  /**
   * 一覧を取得できなかったファイルの、設備ごとの失敗（設備 ID の順）。ファイルのパスの持ち主（設備）に、結びつける。
   * 持ち主がいないパスは、含めない。
   */
  function failuresByEquipment(
    failures: readonly FileListFailure[],
    equipmentIndex: EquipmentIndex,
  ): Map<EquipmentId, FileSourceUnavailableError> {
    const byEquipment = new Map<EquipmentId, FileSourceUnavailableError>();
    for (const failure of failures) {
      const equipmentId = equipmentIndex.equipmentByFile.get(failure.path);
      if (equipmentId !== undefined) {
        byEquipment.set(equipmentId, failure.error);
      }
    }
    return new Map([...byEquipment].sort(([left], [right]) => left.localeCompare(right)));
  }

  /**
   * 設備ごとの失敗のログを書く（設備ごとのログ。ADR-0016 の D-48）。理由は、固定の文言（接続先・パス・認証情報を含まない）。
   * 設備の接続の失敗は、同じ取り込み元の、ほかの設備の取り込みを止めない。
   */
  async function writeEquipmentFailureLogs(
    source: IngestionSource,
    profile: FormatProfile,
    startedAt: Date,
    attempts: number,
    failures: ReadonlyMap<EquipmentId, FileSourceUnavailableError>,
    equipmentIndex: EquipmentIndex,
  ): Promise<void> {
    for (const [equipmentId, error] of failures) {
      const facilityId = equipmentIndex.facilityOf.get(equipmentId);
      await writeLog(source, profile, startedAt, {
        equipmentId,
        result: 'FAILURE',
        filesProcessed: 0,
        recordCount: 0,
        rejectedCount: 0,
        attempts,
        errorMessage: error.message,
        ...(facilityId === undefined
          ? {}
          : { facilities: [{ facilityId, result: 'FAILURE', recordCount: 0 }] }),
      });
    }
  }

  /** 設備ごとの失敗の通知の理由（設備の名前と、固定の理由。先頭の 3 件と、ほか N 件。接続先・パスを含めない）。 */
  function equipmentFailureReason(
    failures: ReadonlyMap<EquipmentId, FileSourceUnavailableError>,
    equipmentIndex: EquipmentIndex,
  ): string {
    const names = new Map(equipmentIndex.members.map((item) => [item.equipmentId, item.name]));
    const entries = [...failures].map(
      ([equipmentId, error]) => `${names.get(equipmentId) ?? equipmentId}: ${error.message}`,
    );
    const shown = entries.slice(0, FAILED_EQUIPMENT_SHOWN).join('／');
    const rest = entries.length - FAILED_EQUIPMENT_SHOWN;
    return rest > 0 ? `${shown} ほか ${String(rest)} 件` : shown;
  }

  /** ファイルの一覧を取得できなかった場合: 失敗のログを書き、取り込み失敗を通知する（UC-24。FR-7.4）。 */
  async function handleListingFailure(
    source: IngestionSource,
    profile: FormatProfile,
    startedAt: Date,
    listing: Extract<Listing, { ok: false }>,
    fetchedEquipmentIds: readonly EquipmentId[],
  ): Promise<IngestionRunSummary> {
    const reason =
      listing.error instanceof FileSourceUnavailableError
        ? 'ファイルサーバーに接続できませんでした'
        : 'ファイルの一覧を取得できませんでした';
    const summary: IngestionRunSummary = {
      sourceId: source.sourceId,
      result: 'FAILURE',
      filesProcessed: 0,
      recordCount: 0,
      rejectedCount: 0,
      deletedEquipmentCount: 0,
      attempts: listing.attempts,
    };
    await writeLog(source, profile, startedAt, { ...summary, errorMessage: reason });
    // 再試行しても失敗した場合は、取り込み失敗を通知する
    await notifyFailureSafely(
      source,
      reason,
      [ingestionFailureKey.listing(reason)],
      fetchedEquipmentIds,
    );
    return summary;
  }

  /** 設備の対応表（取り込み元の種別と同じ種別の設備のみ）。 */
  async function loadEquipmentIndex(source: IngestionSource): Promise<EquipmentIndex> {
    // 取り込み元の種別（ROBOT・SENSOR）は、対応する設備の種別と同じ文字列
    const equipmentType: Equipment['equipmentType'] = source.kind;
    const facilityOf = new Map<EquipmentId, string>();
    const equipmentByFile = new Map<string, EquipmentId>();
    const members: Equipment[] = [];
    // 設備 ID の順に見る（パスの共有が、過去のデータに残っていても、持ち主が決まるように。登録では、重複を許さない）
    const list = [...(await repositories.equipment.list({ includeDeleted: true }))].sort(
      (left, right) => left.equipmentId.localeCompare(right.equipmentId),
    );
    for (const equipment of list) {
      // 削除済みの設備は、取得の対象にしない（ファイルのパスで設備を決めるため、削除した設備のファイルは、読まない）
      if (equipment.equipmentType !== equipmentType || equipment.isDeleted) {
        continue;
      }
      members.push(equipment);
      // 通知と同じく、閲覧範囲のハウスは、親のハウス（なければ設備自身）
      facilityOf.set(equipment.equipmentId, equipment.facilityId ?? equipment.equipmentId);
      if (
        equipment.sourceFilePath !== undefined &&
        !equipmentByFile.has(equipment.sourceFilePath)
      ) {
        equipmentByFile.set(equipment.sourceFilePath, equipment.equipmentId);
      }
    }
    return { members, facilityOf, equipmentByFile };
  }

  /** ファイルごとの結果（取り込み済みで対象外の null を除く）を、件数に集計する。 */
  function tallyOutcomes(outcomes: readonly (FileOutcome | null)[]): Pick<
    IngestionRunSummary,
    'filesProcessed' | 'recordCount' | 'rejectedCount'
  > & {
    readonly failedFiles: number;
    /** 最初に失敗したファイルの理由（通知の文言に使う）。 */
    readonly firstFailureKind: FailureKind | undefined;
    /** 観測値を保存した設備（評価し直す設備）。 */
    readonly affectedEquipmentIds: readonly EquipmentId[];
    /** ハウスごとの結果。 */
    readonly facilities: readonly FacilityIngestion[];
  } {
    const affected = new Set<EquipmentId>();
    const facilityEntries: FacilityIngestion[] = [];
    let filesProcessed = 0;
    let recordCount = 0;
    let rejectedCount = 0;
    let failedFiles = 0;
    let firstFailureKind: FailureKind | undefined;
    for (const outcome of outcomes) {
      if (outcome === null) {
        continue;
      }
      filesProcessed += 1;
      recordCount += outcome.recordCount;
      rejectedCount += outcome.rejectedCount;
      failedFiles += outcome.failed ? 1 : 0;
      firstFailureKind ??= outcome.failureKind;
      for (const equipmentId of outcome.equipmentIds) {
        affected.add(equipmentId);
      }
      facilityEntries.push(...outcome.facilities);
    }
    return {
      filesProcessed,
      recordCount,
      rejectedCount,
      failedFiles,
      firstFailureKind,
      affectedEquipmentIds: [...affected],
      facilities: mergeFacilities(facilityEntries),
    };
  }

  /** 1 回の取り込みで保存した、未登録のステータスコードの値を集計して、記録する（SC-12-5。失敗は、取り込みに影響させない）。 */
  async function recordUnregistered(
    source: IngestionSource,
    outcomes: readonly (FileOutcome | null)[],
  ): Promise<void> {
    const counts = new Map<string, number>();
    for (const outcome of outcomes) {
      for (const [code, count] of outcome?.unregisteredStatusCodes ?? []) {
        counts.set(code, (counts.get(code) ?? 0) + count);
      }
    }
    await recordUnregisteredStatusCodes(
      { repository: repositories.unregisteredStatusCodes, clock, logger },
      source.sourceId,
      counts,
    );
  }

  /**
   * 取り込み失敗を通知する。通知の失敗は、取り込みの結果に影響させない（ログに残す）。
   * `failureKeys` は、いま失敗している項目（同じ項目が続く間は、再通知しない。D-38）。
   * `equipmentIds` は、失敗した設備（通知に持たせ、画面が、ハウス・設備の名称を示す）。取り込み元全体の失敗は、取得の対象だった設備。
   */
  async function notifyFailureSafely(
    source: IngestionSource,
    reason: string,
    failureKeys: readonly string[],
    equipmentIds: readonly EquipmentId[] = [],
  ): Promise<void> {
    try {
      await deps.notifications.notifyIngestionFailure({
        sourceId: source.sourceId,
        sourceName: sourceDisplayName(source.sourceId),
        reason,
        failureKeys,
        equipmentIds,
      });
    } catch (error) {
      logger.error('取り込み失敗の通知に失敗しました', {
        sourceId: source.sourceId,
        ...errorLogFields(error),
      });
    }
  }

  /** 回復した失敗の項目を、記録から消す（回復のあとの失敗を、新しい出来事として通知するため）。失敗は、取り込みの結果に影響させない。 */
  async function clearRecoveredFailuresSafely(
    source: IngestionSource,
    activeKeys: ReadonlySet<string>,
    covers: (key: string) => boolean,
    situation: 'FAILURE' | 'STOPPED' = 'FAILURE',
  ): Promise<void> {
    try {
      await deps.notifications.clearRecoveredIngestionFailures({
        sourceId: source.sourceId,
        situation,
        activeKeys,
        covers,
      });
    } catch (error) {
      logger.error('回復した取り込み失敗の記録の更新に失敗しました', {
        sourceId: source.sourceId,
        ...errorLogFields(error),
      });
    }
  }

  /**
   * 新しいデータが届かなくなった設備を、「データ取得の停止」として通知する（V-018。無音の停止の検知）。
   * 取り込みは、ファイルが0件でも成功になるため、設備ごとの基準（その設備の取得間隔 × 基準の倍数、最低 3 分。
   * ADR-0016 の D-12）を超えて、新しいデータ（自動取り込みの受信）がない設備を、停止とみなす。一度もデータを取り込んでいない
   * 設備（未取得）は、対象外。通知は、取り込み元ごとに 1 件で、止まった設備の名前をまとめる（重複の抑制は、取り込み元ごと）。
   * 暫定仕様（ADR-0016 の D-12、ADR-0019 の D-38）。環境変数 INGESTION_STOP_NOTIFICATION_ENABLED で、無効にできる。
   * `equipmentRead` は、取り込みの判定で、すでに読み始めた設備の一覧（読めなかった失敗は、取り込みの失敗として、伝え済み）。
   */
  async function notifyStoppedSources(
    now: Date,
    equipmentRead?: Promise<Equipment[]>,
  ): Promise<void> {
    if (!settings.stopNotificationEnabled) {
      return;
    }
    let equipment: Equipment[];
    try {
      equipment = await (equipmentRead ?? repositories.equipment.list());
    } catch (error) {
      if (equipmentRead === undefined) {
        throw error;
      }
      return;
    }
    // 自動取り込みの対象でない設備（取得先がない・自動取り込みが無効。手動のみの運用）は、対象にしない
    const targets = equipment.filter((item) => !item.isDeleted && isAutoIngestionTarget(item));
    const receivedAt = await repositories.observations.receivedAtByEquipment(
      targets.map((item) => item.equipmentId),
      { autoImportOnly: true },
    );
    for (const source of await ingestionSettings.listSources()) {
      const stopped = targets
        .filter((item) => {
          const received = receivedAt.get(item.equipmentId);
          const thresholdMinutes = staleThresholdMinutesOf(item, settings.stopAfterIntervals);
          return (
            item.equipmentType === source.kind &&
            received !== undefined &&
            thresholdMinutes !== undefined &&
            now.getTime() - received.getTime() > thresholdMinutes * MS_PER_MINUTE
          );
        })
        .sort((left, right) => left.equipmentId.localeCompare(right.equipmentId));
      // 停止している設備の項目。いま停止していない設備の項目は、回復（新しいデータが届いた）とみなして消す（D-38）
      const activeKeys = new Set(
        stopped.map((item) => ingestionFailureKey.stoppedEquipment(item.equipmentId)),
      );
      if (stopped.length > 0) {
        try {
          await deps.notifications.notifyIngestionFailure({
            sourceId: source.sourceId,
            sourceName: sourceDisplayName(source.sourceId),
            reason: `${stoppedEquipmentNames(stopped)}で、設備ごとの基準（取得間隔 × ${String(settings.stopAfterIntervals)}、最低 ${String(MIN_STALE_THRESHOLD_MINUTES)} 分）を超えて、新しいデータが届いていません。ロボット・センサーとファイルの出力を確認してください`,
            situation: 'STOPPED',
            failureKeys: [...activeKeys],
            equipmentIds: stopped.map((item) => item.equipmentId),
          });
        } catch (error) {
          logger.error('データ取得の停止の通知に失敗しました', {
            sourceId: source.sourceId,
            ...errorLogFields(error),
          });
        }
      }
      await clearRecoveredFailuresSafely(source, activeKeys, () => true, 'STOPPED');
    }
  }

  /**
   * 取り込み元を 1 回、実行する。`dueEquipmentIds` を指定すると、その設備のファイルだけを取り込む
   * （設備ごとの取得間隔）。指定がなければ、ファイルのパスを持つ、すべての設備（即時取得）。
   * 取り込む設備の、開始の日時を記録する（失敗しても、間隔が来るまで、再試行しない）。
   */
  async function runSourceUnlocked(
    source: IngestionSource,
    dueEquipmentIds: ReadonlySet<EquipmentId> | undefined,
    io: IoPolicy,
    deadline?: Deadline,
  ): Promise<IngestionRunSummary> {
    const startedAt = clock.now();
    const profile = profiles.get(source.profileId);
    if (profile === undefined) {
      throw new AppError('INTERNAL_ERROR', '取り込みの設定に誤りがあります。');
    }

    const equipmentIndex = await loadEquipmentIndex(source);
    // 取得の対象は、ファイルのパスを持つ設備（設備ごとに 1 ファイル。ADR-0023）。間隔が来た設備に絞る指定もある
    const fetched = equipmentIndex.members.filter(
      (member) =>
        member.sourceFilePath !== undefined &&
        (dueEquipmentIds === undefined || dueEquipmentIds.has(member.equipmentId)),
    );
    if (equipmentIndex.members.length === 0) {
      // 設備が 1 つもない取り込み元は、取り込み元ごとの開始日時で、取得間隔を判定する
      await repositories.ingestion.recordSourceStarted(source.sourceId, startedAt);
    }
    const paths =
      dueEquipmentIds !== undefined
        ? fetched.flatMap((member) => member.sourceFilePath ?? [])
        : undefined;

    const found = await listFilesWithRetry(source.sourceId, paths, io, deadline);
    // 取得の対象のファイルが、すべて、設備ごとの失敗（接続の停止・認証の失敗・未設定）のときは、取り込み元全体の失敗として扱う
    // （取り込み元全体の失敗。取り込み元ごとのログ・通知）。一部の設備だけの失敗は、その設備だけの失敗にする
    const failedPaths = new Set(found.ok ? found.failures.map((failure) => failure.path) : []);
    const fetchedPaths = new Set(fetched.flatMap((member) => member.sourceFilePath ?? []));
    const listing: Listing =
      found.ok &&
      found.files.length === 0 &&
      fetchedPaths.size > 0 &&
      [...fetchedPaths].every((path) => failedPaths.has(path))
        ? { ok: false, error: found.failures[0]?.error, attempts: found.attempts }
        : found;
    if (!listing.ok) {
      const failed = await handleListingFailure(
        source,
        profile,
        startedAt,
        listing,
        fetched.map((member) => member.equipmentId),
      );
      await recordEquipmentRuns(fetched, startedAt, undefined);
      return failed;
    }
    const equipmentFailures = failuresByEquipment(listing.failures, equipmentIndex);

    const statusCodes = await loadStatusCodes();

    // ファイルは、一覧の順に1つずつ処理する（並列にしない。保存・ログの順序を保つ）
    const outcomes: (FileOutcome | null)[] = [];
    // 期限に達したら、残りのファイルには進まない（次回へ持ち越す）
    const deferredFiles: FileMeta[] = [];
    try {
      for (const file of listing.files) {
        if (deferredFiles.length > 0 || isDeadlineReached(deadline, clock.now().getTime())) {
          deferredFiles.push(file);
          continue;
        }
        outcomes.push(await processFile(source, profile, file, equipmentIndex, statusCodes, io));
      }
    } catch (error) {
      // 想定外の例外でも、取り込みログ（失敗）と通知を残してから、呼び出し元へ伝える（V-046）
      const tally = tallyOutcomes(outcomes);
      // 例外の前に保存した観測値の分は、記録する
      await recordUnregistered(source, outcomes);
      await writeLog(source, profile, startedAt, {
        result: 'FAILURE',
        filesProcessed: tally.filesProcessed,
        recordCount: tally.recordCount,
        rejectedCount: tally.rejectedCount,
        attempts: listing.attempts,
        errorMessage: FAILURE_REASONS.UNEXPECTED,
        facilities: tally.facilities,
      });
      await recordEquipmentRuns(fetched, startedAt, undefined);
      await notifyFailureSafely(
        source,
        FAILURE_REASONS.UNEXPECTED,
        [ingestionFailureKey.unexpected()],
        fetched.map((member) => member.equipmentId),
      );
      throw error;
    }
    // 持ち越したファイルの設備は、実行したことにしない（間隔を待たずに、次回、処理の対象になる）
    const deferredEquipmentIds = new Set<EquipmentId>(
      deferredFiles.flatMap((file) => equipmentIndex.equipmentByFile.get(file.fileId) ?? []),
    );
    const attempted = fetched.filter((member) => !deferredEquipmentIds.has(member.equipmentId));
    const { failedFiles, firstFailureKind, affectedEquipmentIds, ...counts } =
      tallyOutcomes(outcomes);
    await recordUnregistered(source, outcomes);
    // 一部の設備の一覧を取得できなかったとき: ファイルを取り込めた（取り込み済みで、変わりのないものを含む）設備があれば一部成功、なければ失敗
    // （decideResult は、ファイルが 0 件のとき成功にするため、設備ごとの失敗があるときは、別に判定する）
    const hasHealthyFile = outcomes.some((outcome) => !outcome?.failed);
    const result =
      equipmentFailures.size === 0
        ? decideResult({ ...counts, failedFiles })
        : hasHealthyFile
          ? 'PARTIAL'
          : 'FAILURE';
    const summary: IngestionRunSummary = {
      sourceId: source.sourceId,
      result: deferredFiles.length > 0 && result === 'SUCCESS' ? 'PARTIAL' : result,
      ...counts,
      deletedEquipmentCount: 0,
      attempts: listing.attempts,
    };
    const attribution = attributeOutcomes(outcomes, equipmentIndex);
    // 設備ごとの最終の実行を、先に記録する（設備ごとのログは、設備の一覧〔最終の実行の項目〕から探すため。DynamoDB）
    await recordEquipmentRuns(
      attempted,
      startedAt,
      attribution.perEquipment,
      new Set(equipmentFailures.keys()),
    );
    await writeRunLogs(source, profile, startedAt, listing.attempts, attribution, equipmentIndex);
    if (deferredFiles.length > 0) {
      await writeCarryOverLog(source, startedAt, profile);
    }
    const activeFailureKeys = new Set<string>();
    if (equipmentFailures.size > 0) {
      // 設備ごとの失敗のログと、取り込み元ごとに 1 件の通知（同じ失敗が続く間は、失敗の項目で、再通知しない）
      await writeEquipmentFailureLogs(
        source,
        profile,
        startedAt,
        listing.attempts,
        equipmentFailures,
        equipmentIndex,
      );
      const keys = [...equipmentFailures].map(([equipmentId, error]) =>
        ingestionFailureKey.equipment(equipmentId, error.message),
      );
      for (const key of keys) {
        activeFailureKeys.add(key);
      }
      await notifyFailureSafely(
        source,
        equipmentFailureReason(equipmentFailures, equipmentIndex),
        keys,
        [...equipmentFailures.keys()],
      );
    }
    // ファイル単位の失敗（読み取り・形式違い・大きさ）は、設定で有効にした場合のみ通知する（FR-7.4。同じ失敗が続く間は、再通知しない。V-017。D-38）
    if (failedFiles > 0 && firstFailureKind !== undefined) {
      const key = ingestionFailureKey.file(firstFailureKind);
      activeFailureKeys.add(key);
      if (settings.notifyFileFailures) {
        // 失敗したファイルの設備（ファイルの持ち主。設備に結びつかないファイルは、含めない）
        const failedOwners = outcomes.flatMap((outcome) => {
          const owner =
            outcome?.failed === true
              ? equipmentIndex.equipmentByFile.get(outcome.fileId)
              : undefined;
          return owner === undefined ? [] : [owner];
        });
        await notifyFailureSafely(source, FAILURE_REASONS[firstFailureKind], [key], failedOwners);
      }
    }
    // 調べた範囲で、失敗していない項目は、回復とみなして消す。設備の項目は、今回、取得の対象だった設備（と、なくなった設備）だけ
    const fetchedIds = new Set<string>(attempted.map((member) => member.equipmentId));
    const memberIds = new Set<string>(equipmentIndex.members.map((member) => member.equipmentId));
    await clearRecoveredFailuresSafely(source, activeFailureKeys, (key) => {
      const equipmentId = equipmentIdOfIngestionFailureKey(key);
      return (
        equipmentId === undefined || fetchedIds.has(equipmentId) || !memberIds.has(equipmentId)
      );
    });

    if (counts.recordCount > 0) {
      // 取り込み後に評価を更新する（FR-5.4）。評価の失敗は、取り込みの結果に影響させない
      try {
        await deps.evaluation.evaluateAffected('INGESTION', affectedEquipmentIds);
      } catch (error) {
        logger.error('取り込み後の評価に失敗しました', {
          sourceId: source.sourceId,
          ...errorLogFields(error),
        });
      }
    }
    return summary;
  }

  async function runLocked(
    sourceId: string,
    dueEquipmentIds?: ReadonlySet<EquipmentId>,
    resolveScope?: (source: IngestionSource) => Promise<ReadonlySet<EquipmentId>>,
    route: 'job' | 'manual' = 'job',
    deadline?: Deadline,
  ): Promise<IngestionRunSummary> {
    const source = await findSource(sourceId);
    // 設備の指定の検査は、実行中の判定より先に行う（誤った指定は、実行中でも、検証エラー・見つからない）
    const scope = resolveScope === undefined ? dueEquipmentIds : await resolveScope(source);
    if (running.has(sourceId)) {
      throw new AppError('CONFLICT', '取り込みを実行中です。');
    }
    running.add(sourceId);
    try {
      return await runSourceUnlocked(
        source,
        scope,
        route === 'manual' ? settings.manualRun : settings,
        deadline,
      );
    } finally {
      running.delete(sourceId);
    }
  }

  /** 設備を指定した実行の対象を検査し、取り込む設備の集合にする。 */
  async function singleEquipmentScope(
    source: IngestionSource,
    equipmentId: string,
  ): Promise<ReadonlySet<EquipmentId>> {
    const equipment = await repositories.equipment.get(toEquipmentId(equipmentId));
    if (equipment === undefined || equipment.isDeleted) {
      throw new AppError('NOT_FOUND', '設備が見つかりません。');
    }
    if (equipment.equipmentType !== source.kind) {
      throw validationError([
        { name: 'equipmentId', message: 'この取り込み元の設備ではありません。' },
      ]);
    }
    if (equipment.sourceFilePath === undefined) {
      throw validationError([
        { name: 'equipmentId', message: 'ファイルのパスが設定されていません。' },
      ]);
    }
    return new Set([equipment.equipmentId]);
  }

  async function runSource(
    sourceId: string,
    options?: { readonly equipmentId?: string; readonly route?: 'job' | 'manual' },
  ): Promise<IngestionRunSummary> {
    const route = options?.route ?? 'job';
    if (options?.equipmentId === undefined) {
      return runLocked(sourceId, undefined, undefined, route);
    }
    const equipmentId = options.equipmentId;
    return runLocked(
      sourceId,
      undefined,
      (source) => singleEquipmentScope(source, equipmentId),
      route,
    );
  }

  /**
   * 取得間隔が来た設備の取り込み（設備ごと）。ファイルのパスを持つ設備（設備ごとに 1 ファイル。ADR-0023）のうち、
   * 取得間隔が来た設備だけ。来ていなければ、undefined（実行しない）。
   */
  function dueScopeOf(
    members: readonly Equipment[],
    states: ReadonlyMap<string, Date>,
    nowMs: number,
  ): { readonly dueEquipmentIds: ReadonlySet<EquipmentId> } | undefined {
    const due = members.filter(
      (member) =>
        isAutoIngestionTarget(member) &&
        isIntervalDue(member, states.get(member.equipmentId), nowMs),
    );
    return due.length === 0
      ? undefined
      : { dueEquipmentIds: new Set(due.map((item) => item.equipmentId)) };
  }

  /**
   * 取り込み元を、最後に取り込みを始めた日時が古い順に並べる（取り込みの開始の記録〔設備ごとの最終の実行〕の最も古いもの。
   * 一度も取り込んでいない設備を持つ取り込み元が、最優先。同じなら、元の順）。自動取り込みの対象の設備を持たない取り込み元は、最後にする。
   * 読み出しに失敗したときは、並べ替えず、元の順を返す（失敗は、取り込み元ごとの処理で、これまでどおり伝わる）。
   */
  async function orderByOldestStart(
    sources: readonly IngestionSource[],
    read: () => Promise<{
      readonly equipment: readonly Equipment[];
      readonly states: ReadonlyMap<string, Date>;
    }>,
  ): Promise<readonly IngestionSource[]> {
    let loaded;
    try {
      loaded = await read();
    } catch {
      return sources;
    }
    const lastStartOf = (source: IngestionSource): number => {
      const targets = loaded.equipment.filter(
        (item) => item.equipmentType === source.kind && isAutoIngestionTarget(item),
      );
      if (targets.length === 0) {
        return Number.POSITIVE_INFINITY;
      }
      return Math.min(
        ...targets.map(
          (item) => loaded.states.get(item.equipmentId)?.getTime() ?? Number.NEGATIVE_INFINITY,
        ),
      );
    };
    const keyed = sources.map((source) => ({ source, key: lastStartOf(source) }));
    // Array.prototype.sort は安定。-Infinity 同士・Infinity 同士の差は NaN になるため、比較で並べる
    return keyed
      .sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0))
      .map((item) => item.source);
  }

  /** 接続テストを、時間切れ・失敗の文言つきで実行する（取り込み元・設備で共通）。 */
  async function runConnectionTest(test: () => Promise<void>): Promise<ConnectionTestResult> {
    try {
      await withTimeout(test, settings.ioTimeoutMs, 'ファイルサーバーへの接続テスト');
      return { ok: true, message: '接続できました。' };
    } catch (error) {
      // 理由が分かる失敗（FileSourceFailure）は、理由を示す（接続先・認証情報を含まない固定の文言）
      const reason = error instanceof FileSourceFailure ? `（${error.message}）` : '';
      return {
        ok: false,
        message: `接続できませんでした${reason}。接続先と認証情報の設定を確認してください。`,
      };
    }
  }

  return {
    runSource,

    isRunning: (sourceId) => running.has(sourceId),

    async runDueSources(options) {
      const deadline = options?.deadline;
      const now = clock.now();
      const summaries: IngestionRunSummary[] = [];
      const failures: unknown[] = [];
      // 設備と、取り込みの開始の記録は、最初に必要になったときに、1 回だけ読む（取り込み元ごとに読まない）。読めなかった場合は、
      // どの取り込み元も、その失敗を受ける（取り込み元ごとの失敗として、まとめて伝える。V-058）
      let equipmentRead: Promise<Equipment[]> | undefined;
      let statesRead: Promise<ReadonlyMap<string, Date>> | undefined;
      const startedAtOf = async (): Promise<ReadonlyMap<string, Date>> =>
        new Map(
          [...(await repositories.ingestion.listEquipmentRuns())].map(([equipmentId, state]) => [
            equipmentId,
            state.startedAt,
          ]),
        );
      // 取り込み元は、最後の開始が古い順に処理する（先の取り込み元が、毎回、時間を使い切っても、後の取り込み元が、いつか処理される）
      const sources = await orderByOldestStart(await ingestionSettings.listSources(), async () => {
        equipmentRead ??= repositories.equipment.list();
        statesRead ??= startedAtOf();
        statesRead.catch(() => undefined);
        return { equipment: await equipmentRead, states: await statesRead };
      });
      for (const source of sources) {
        if (running.has(source.sourceId)) {
          continue;
        }
        // 取り込み元ごとに独立して実行する。想定外のエラーで1つが失敗しても、他の取り込み元は実行する
        try {
          equipmentRead ??= repositories.equipment.list();
          if (statesRead === undefined) {
            statesRead = startedAtOf();
            // 設備の読み出しが先に失敗すると、statesRead は待たれないまま残る。未処理の拒否にしないよう、
            // ここで拒否を握る（失敗は、待った側で、これまでどおり取り込み元ごとの失敗として伝わる）
            statesRead.catch(() => undefined);
          }
          const members = (await equipmentRead).filter(
            (item) => item.equipmentType === source.kind,
          );
          const scope = dueScopeOf(members, await statesRead, now.getTime());
          if (scope !== undefined) {
            if (isDeadlineReached(deadline, clock.now().getTime())) {
              // 時間の予算を使い切った: 次の取り込み元には進まず、持ち越したことを残す（設備の最終の実行は、記録しない）
              logger.warn('時間の予算に達したため、取り込み元を次回へ持ち越します', {
                sourceId: source.sourceId,
              });
              await writeCarryOverLog(source, clock.now(), profiles.get(source.profileId));
              summaries.push({
                sourceId: source.sourceId,
                result: 'PARTIAL',
                filesProcessed: 0,
                recordCount: 0,
                rejectedCount: 0,
                deletedEquipmentCount: 0,
                attempts: 1,
              });
              continue;
            }
            summaries.push(
              await runLocked(source.sourceId, scope.dueEquipmentIds, undefined, 'job', deadline),
            );
          }
        } catch (error) {
          logger.error('取り込みに失敗しました', {
            sourceId: source.sourceId,
            ...errorLogFields(error),
          });
          failures.push(error);
        }
      }
      // 新しいデータが届かなくなった取り込み元を通知する（取り込みの失敗の有無にかかわらず判定する）
      await notifyStoppedSources(clock.now(), equipmentRead);
      // 握りつぶさず、すべての取り込み元の実行後に、エラーを呼び出し元（ジョブ）へ伝える。
      // 複数の取り込み元で失敗した場合は、すべてをまとめる（V-058）
      if (failures.length === 1) {
        throw failures[0];
      }
      if (failures.length > 1) {
        throw new AggregateError(
          failures,
          `${String(failures.length)}件の取り込み元で失敗しました`,
        );
      }
      return summaries;
    },

    async testEquipmentConnection(equipmentId) {
      const found = await repositories.equipment.get(toEquipmentId(equipmentId));
      if (found === undefined || found.isDeleted) {
        throw new AppError('NOT_FOUND', '設備が見つかりません。');
      }
      return runConnectionTest(() => fileSource.testEquipment(equipmentId));
    },

    async inspectFile(sourceId, equipmentId, content) {
      const source = (await ingestionSettings.listSources()).find(
        (candidate) => candidate.sourceId === sourceId,
      );
      const profile = source === undefined ? undefined : profiles.get(source.profileId);
      if (profile === undefined) {
        throw new AppError('INTERNAL_ERROR', '取り込みの設定に誤りがあります。');
      }
      const base = {
        formatLabel: profile.versionLabel,
        size: Buffer.byteLength(content, 'utf8'),
        itemCount: 0,
        warnings: [] as string[],
      };
      const unreadable = (problem: string): SourceFileInspection => ({
        ...base,
        ok: false,
        problems: [problem],
      });
      if (content.trim() === '') {
        return unreadable('ファイルが空です');
      }
      let parsed;
      try {
        parsed = profile.parse(content);
      } catch (error) {
        if (error instanceof FormatError) {
          return unreadable(
            `ファイルの形式が、取り込みの仕様（${profile.versionLabel}）と異なります`,
          );
        }
        throw error;
      }
      const observedAtMs =
        parsed.record === undefined ? Number.NaN : Date.parse(parsed.record.observedAt);
      if (Number.isNaN(observedAtMs)) {
        return unreadable('計測日時が読み取れません');
      }
      const { observations } = toObservations(
        profile,
        'inspection',
        content,
        equipmentId,
        await loadStatusCodes(),
        clock.now(),
      );
      const warnings = observations.flatMap((observation) => {
        const label = findItemDefinition(observation.itemKey)?.label ?? observation.itemKey;
        if (observation.quality === 'MISSING') {
          return [`${label}: 値がないため、取り込みでは「欠損」として扱われます`];
        }
        return isRejectedQuality(observation.quality)
          ? [
              `${label}: 値が範囲外・数値でない・未登録のコード値などのため、取り込みでは「不正」として扱われます`,
            ]
          : [];
      });
      return {
        ...base,
        ok: true,
        observedAt: new Date(observedAtMs).toISOString(),
        itemCount: observations.length,
        problems: [],
        warnings,
      };
    },
  };
}
