/**
 * Repository のポート（ADR-0001）。ドメイン・アプリケーションのコードに DB の型を出さない。
 * 実装: infrastructure/local（インメモリ＋ファイル永続化）。DynamoDB の実装は infrastructure/dynamodb
 * （物理設計は data-model.md 2章。ローカル実装と同じ契約テストを通す）。
 */

import type { Category } from '@smart-farm/shared/constants/items';
import type {
  ManualEntrySortKey,
  ObservationSortKey,
  SortDirection,
} from '@smart-farm/shared/constants/sorting';
import type {
  NotificationKind,
  ObservationSource,
  PeriodDays,
  ReadState,
  Horizon,
} from '@smart-farm/shared/constants/status';
import type { ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import type { AuditLogEntry } from '@smart-farm/shared/schemas/audit';
import type { EquipmentId, NotificationId, UserId } from '@smart-farm/shared/schemas/common';
import type { ViewpointCriteria } from '@smart-farm/shared/schemas/criteria';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type {
  Intervention,
  InterventionKind,
  InterventionWorkType,
} from '@smart-farm/shared/schemas/intervention';
import type { ManualEntry } from '@smart-farm/shared/schemas/manual-entry';
import type { EvaluationResult } from '@smart-farm/shared/schemas/evaluation';
import type { DailyHarvestRecord } from '@smart-farm/shared/schemas/harvest';
import type {
  FacilityFederationLog,
  FacilityIngestionLog,
  FederationItem,
  FederationLog,
  IngestionLog,
} from '@smart-farm/shared/schemas/ingestion';
import type { Notification, NotificationMemo } from '@smart-farm/shared/schemas/notification';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import type { StatusCodeDefinition } from '@smart-farm/shared/schemas/status-code';
import type {
  EquipmentDeletion,
  IngestedFileRecord,
  FacilityAccessRecord,
  PushSubscriptionRecord,
  StatusChangeEntry,
  UnregisteredStatusCodeRecord,
  UserRecord,
} from './records.ts';

export interface PageRequest {
  readonly limit: number;
  /** 前回の応答の nextCursor。不透明な文字列として扱う。 */
  readonly cursor?: string | undefined;
}

export interface Page<Item> {
  readonly items: Item[];
  readonly nextCursor: string | null;
}

export interface EquipmentRepository {
  list(options?: { readonly includeDeleted?: boolean }): Promise<Equipment[]>;
  get(equipmentId: EquipmentId): Promise<Equipment | undefined>;
  save(equipment: Equipment): Promise<void>;
  /** 設備の記録を、物理削除する（設備の削除ジョブの最後。D-28。ない設備でも成功する）。 */
  delete(equipmentId: EquipmentId): Promise<void>;
}

/** 設備のデータの削除（D-28）の、1 回の実行で止める条件（時間の上限など）。 */
export interface PurgeBudget {
  /** true を返したら、区切りのよいところ（読み書きの 1 回の区切り）で、中断する。 */
  readonly shouldStop: () => boolean;
}

/** 設備のデータの削除の結果。`completed: false` は、中断した（もう一度呼べば、続きから削除する）。 */
export interface PurgeResult {
  readonly deleted: number;
  readonly completed: boolean;
}

export interface StatusCodeRepository {
  list(options?: { readonly includeDeleted?: boolean }): Promise<StatusCodeDefinition[]>;
  get(code: string): Promise<StatusCodeDefinition | undefined>;
  save(definition: StatusCodeDefinition): Promise<void>;
}

/**
 * 未登録のコード値の記録（SC-12-5）。コード値ごとに 1 件（件数・最終の日時）。記録は、削除しない
 * （登録済みかどうかは、読むときに、ステータスコードの定義と照らす）。記録の上限は、呼び出し側（取り込み）が守る。
 */
export interface UnregisteredStatusCodeRepository {
  /** 記録のあるコード値のすべて（上限があるため、少量）。順序は決めない。 */
  list(): Promise<UnregisteredStatusCodeRecord[]>;
  /** コード値の件数を加え、最終の日時を `seenAt` にする（記録がなければ作る）。同時の加算でも、件数を取りこぼさない。 */
  record(code: string, count: number, seenAt: Date): Promise<void>;
}

/** 判断基準の変更後の値（既定値はコードで持つため、変更がない観点は持たない）。 */
export interface CriteriaRepository {
  get(viewpointId: ViewpointId): Promise<ViewpointCriteria | undefined>;
  /** 同じ観点は上書きする（版を確かめない）。 */
  save(criteria: ViewpointCriteria): Promise<void>;
  /**
   * 保存済みの版（`version`）が `expectedVersion` のときだけ保存する。`undefined` は「保存済みの記録がない」ことを期待する。
   * 条件に合わなければ、ConcurrencyConflictError（409）を投げる。
   */
  saveIf(criteria: ViewpointCriteria, expectedVersion: string | undefined): Promise<void>;
  delete(viewpointId: ViewpointId): Promise<void>;
  /** 保存済みの版が `expectedVersion` のときだけ削除する（`undefined` は、記録がないことを期待し、何もしない）。合わなければ ConcurrencyConflictError。 */
  deleteIf(viewpointId: ViewpointId, expectedVersion: string | undefined): Promise<void>;
}

export interface ObservationFilter {
  readonly equipmentIds?: readonly EquipmentId[];
  readonly category?: Category;
  readonly itemKey?: string;
  /** 項目の絞り込み（いずれかに一致）。itemKey と同時に指定した場合は、両方に一致するもの。 */
  readonly itemKeys?: readonly string[];
  readonly source?: ObservationSource;
  readonly from?: Date;
  readonly to?: Date;
  readonly includeDeleted?: boolean;
  /** true なら、有効でない観測値（欠損・遅延・不正。quality が VALID でない）だけ（SC-09-3）。読んだ後に絞る（読み取りは、減らない）。 */
  readonly problemOnly?: boolean;
  /**
   * アプリ側の追加の絞り込み（キーワード検索など、表示名を使う条件）。
   * DynamoDB の実装は、キーの条件で取得した結果に適用する。
   */
  readonly matches?: (observation: Observation) => boolean;
}

export interface ObservationRepository {
  /** 一意キー（設備・項目・計測日時・取得元）で、追加または上書きする。 */
  saveMany(observations: readonly Observation[]): Promise<void>;
  /** 評価の入力: 指定した設備・期間の、論理削除でない観測値。 */
  findForEvaluation(
    equipmentIds: readonly EquipmentId[],
    from: Date,
    to: Date,
  ): Promise<Observation[]>;
  /**
   * 累積の項目の基準（期間の直前の値。D-26）: 指定した設備・項目ごとに、`before` より前で、計測日時が最も新しい、論理削除でない観測値
   * （取得元は問わない）を返す。なければ含めない。評価の期間の前の値を読むために使う（件数は、設備 × 項目の数だけ）。
   */
  findLatestBefore(
    equipmentIds: readonly EquipmentId[],
    itemKeys: readonly string[],
    before: Date,
  ): Promise<Observation[]>;
  query(
    filter: ObservationFilter,
    page: PageRequest,
    sort?: { readonly key: ObservationSortKey; readonly direction: SortDirection },
  ): Promise<Page<Observation>>;
  /**
   * 設備の観測値（自動・手動。論理削除済みも）を、すべて物理削除する（設備の削除。D-28）。項目の一覧・最終の受信日時も消す。
   * 冪等で、中断しても、もう一度呼べば、続きから削除する。
   */
  deleteByEquipment(equipmentId: EquipmentId, budget?: PurgeBudget): Promise<PurgeResult>;
  /** 一意キー（設備・項目・計測日時の文字列・取得元）の観測値を、直接引く（論理削除済みも含む）。なければ undefined。 */
  findByKey(
    equipmentId: EquipmentId,
    itemKey: string,
    observedAt: string,
    source: Observation['source'],
  ): Promise<Observation | undefined>;
  /** 最終のデータ取得日時（受信日時の最大。設備を指定した場合はその設備のみ）。1件もなければ null。 */
  latestReceivedAt(
    equipmentIds?: readonly EquipmentId[],
    options?: { readonly autoImportOnly?: boolean; readonly manualOnly?: boolean },
  ): Promise<Date | null>;
  /**
   * 設備ごとの最終のデータ取得日時（設備 ID → 受信日時の最大）。データのない設備は含めない。`autoImportOnly` は、自動取り込みのみ
   * （手動入力・論理削除を除く）。設備ごとの「古い」の基準の判定に使う（ADR-0016 の D-12）。
   * `manualOnly` は、手動入力のみ（論理削除を除く。最終の手動入力の日時。手動のみの運用の表示に使う）。
   */
  receivedAtByEquipment(
    equipmentIds: readonly EquipmentId[],
    options?: { readonly autoImportOnly?: boolean; readonly manualOnly?: boolean },
  ): Promise<ReadonlyMap<EquipmentId, Date>>;
}

export interface EvaluationRepository {
  /**
   * 観点・設備・視点・期間ごとの最新の評価結果を、上書き保存する。保存済みの結果の評価の日時（`evaluatedAt`）が、これより新しいときは、
   * 保存しない（遅れて終わった古い評価が、新しい結果を上書きしないため。同じ日時は、上書きする）。
   */
  saveLatest(result: EvaluationResult): Promise<void>;
  getLatest(
    equipmentId: EquipmentId,
    viewpointId: ViewpointId,
    horizon: Horizon,
    periodDays: PeriodDays | null,
  ): Promise<EvaluationResult | undefined>;
  /** 設備の、すべての観点・視点・期間の最新の評価結果。 */
  listLatest(equipmentId: EquipmentId): Promise<EvaluationResult[]>;
  /** ステータスの変化を記録する（`entry.horizon` があれば、その評価の種類の履歴。なければ、最終ステータスの履歴）。 */
  appendStatusChange(entry: StatusChangeEntry): Promise<void>;
  /** 最後の変化。`horizon` を省略すると最終ステータス、指定するとその評価の種類（ADR-0033）。 */
  getLastStatusChange(
    equipmentId: EquipmentId,
    viewpointId: ViewpointId,
    horizon?: Horizon,
  ): Promise<StatusChangeEntry | undefined>;
  /**
   * 変化の履歴（古い順）。`horizon` を省略すると、最終ステータスの履歴（評価の推移。FR-6.10）。
   * 指定すると、その評価の種類の履歴（ADR-0033）。
   */
  listStatusChanges(
    equipmentId: EquipmentId,
    viewpointId: ViewpointId,
    horizon?: Horizon,
  ): Promise<StatusChangeEntry[]>;
  /**
   * ロボットの日ごとの収穫数（ADR-0028 の D-4）を、上書き保存する。保存済みの更新日時（`updatedAt`）が、これより新しいときは、
   * 保存しない（遅れて終わった古い評価が、新しい値を上書きしないため。同じ日時は、上書きする）。評価結果とは、別の項目。
   */
  saveDailyHarvest(record: DailyHarvestRecord): Promise<void>;
  /** ロボットの日ごとの収穫数。保存がなければ undefined（直前の保存を読むため、強い整合）。 */
  getDailyHarvest(equipmentId: EquipmentId): Promise<DailyHarvestRecord | undefined>;
  /** 指定した設備の、日ごとの収穫数（保存のある設備だけ。指定した順。画面の表示に使う読み取りで、結果整合でよい）。 */
  listDailyHarvest(equipmentIds: readonly EquipmentId[]): Promise<DailyHarvestRecord[]>;
  /** 設備の最新の評価結果と、ステータスの変化（最終・履歴）、日ごとの収穫数を、すべて削除する（設備の削除。D-28）。 */
  deleteByEquipment(equipmentId: EquipmentId): Promise<void>;
}

export interface NotificationListFilter {
  readonly kind?: NotificationKind;
  readonly readState?: ReadState;
  /** この設備の通知だけ（通知の設備が、この設備のもの。設備を持たない通知は含めない）。 */
  readonly equipmentId?: EquipmentId;
  /** この日時以前（ちょうどを含む）に作成された通知だけ。一括既読が、画面を読み込んだあとに届いた通知を、既読にしないための上限。 */
  readonly until?: Date;
  /**
   * 閲覧範囲: 指定したハウスの通知だけ（ハウスに属さない通知は、含めない）。空は、何も含めない。省略は、すべての通知（全設備を閲覧できる利用者）。
   */
  readonly facilityIds?: readonly EquipmentId[];
}

export interface NotificationWithReadState {
  readonly notification: Notification;
  readonly isRead: boolean;
}

/** 状態変化の通知の、設備・観点・作成日時（通知の経過を導出するとき、同じ設備・観点の「次の通知」を探すために使う）。 */
export interface StatusChangeNotificationTime {
  readonly equipmentId: EquipmentId;
  readonly viewpointId: ViewpointId;
  /** どちらの評価で出た通知か。以前の通知は、持たない。 */
  readonly horizon?: Horizon | undefined;
  readonly createdAt: string;
}

/** 通知のハウスの補完・ハウスごとのカウンターの再集計の結果（移行コマンド）。 */
export interface FacilityIndexRebuildResult {
  /** 確認した通知の数。 */
  readonly notifications: number;
  /** ハウス（`facilityId`）を補った通知の数。 */
  readonly assigned: number;
  /** 再集計したカウンターの数（ローカルの実装は、カウンターを持たないため 0）。 */
  readonly counters: number;
  /** ハウスの数・利用者の数（再集計の対象）。 */
  readonly facilities: number;
  readonly users: number;
}

export interface NotificationRepository {
  add(notification: Notification): Promise<void>;
  /**
   * 同じ重複抑制のキー（`dedupKey`）の最新の通知が、`suppressedSince` より新しいとき（抑制の期間内）は、追加せず false を返す。
   * そうでなければ追加して true を返す。判定と追加は、キーごとに原子的（同時に呼んでも、期間内に作られるのは 1 件だけ）。
   * 最新の通知の作成日時が `suppressedSince` と同じか古いときは、期間の外とみなす。作成日時の記録がない旧データも、期間の外とみなす。
   */
  addUnlessSuppressed(notification: Notification, suppressedSince: Date): Promise<boolean>;
  /**
   * 保守（移行コマンドだけが使う）: ハウス（`facilityId`）のない通知に、`facilityOf` で求めたハウスを補い、ハウスごとのカウンター
   * （通知の総数・`userIds` の利用者ごとの既読数）を、通知・既読の記録から再集計する（絶対値で書くため、何度実行しても同じ）。
   * `dryRun` なら、書き込まず、件数だけを返す。
   */
  rebuildFacilityIndex(options: {
    readonly facilityOf: (notification: Notification) => EquipmentId | undefined;
    readonly userIds: readonly UserId[];
    readonly dryRun: boolean;
  }): Promise<FacilityIndexRebuildResult>;
  get(notificationId: NotificationId): Promise<Notification | undefined>;
  /** 同じ重複抑制のキーの最新の通知。作成日時が同じ通知は、通知 ID が大きい方を最新とする（一覧の順序と同じ）。 */
  findLatestByDedupKey(dedupKey: string): Promise<Notification | undefined>;
  /**
   * 取り込みの失敗・停止の通知で、すでに通知した「失敗の項目」（`dedupKey` ごと。ADR-0019 の D-38）。なければ空。
   * 同じ項目が続く間は、再通知しない。回復したら、項目を消す。
   */
  getIngestionFailureKeys(dedupKey: string): Promise<readonly string[]>;
  /** 失敗の項目を置き換える（空なら、記録を削除する）。 */
  setIngestionFailureKeys(dedupKey: string, keys: readonly string[]): Promise<void>;
  /**
   * 新しい順。既読状態は利用者ごと（暫定）。
   * 同順位の順序: 作成日時が同じ通知は、通知 ID の降順（ローカル・DynamoDB とも。規則は `common/notification-rules.ts`）。
   * 作成日時（一意キー・並べ替えの日時）は、ミリ秒つき（`.mmmZ`）の UTC にそろえた形で渡す。
   */
  list(
    userId: UserId,
    filter: NotificationListFilter,
    page: PageRequest,
  ): Promise<Page<NotificationWithReadState>>;
  /**
   * 未読の件数。`facilityIds` を指定すると、そのハウスの通知だけ（ハウスごとのカウンターの合計）。省略は、すべての通知。
   */
  unreadCount(userId: UserId, facilityIds?: readonly EquipmentId[]): Promise<number>;
  /** 既読にする。通知がなければ false。 */
  markRead(notificationId: NotificationId, userId: UserId, readAt: Date): Promise<boolean>;
  /** 絞り込みの範囲（`until` 以前を含む）の未読の件数。一括既読の確認の件数で、`markAllRead` が既読にする件数と一致する。 */
  countUnread(userId: UserId, filter: NotificationListFilter): Promise<number>;
  /** 絞り込みの範囲（`until` 以前を含む）の未読を、すべて既読にする。新しく既読にした件数を返す。 */
  markAllRead(userId: UserId, filter: NotificationListFilter, readAt: Date): Promise<number>;
  update(notification: Notification): Promise<void>;
  /** メモを追記する（追記のみ。編集・削除はない。ADR-0019 の D-42）。通知の存在は、呼び出し側が確かめる。 */
  addMemo(memo: NotificationMemo): Promise<void>;
  /** 通知のメモ。入力の古い順（同じ日時は、メモの識別子の順）。なければ空。 */
  listMemos(notificationId: NotificationId): Promise<NotificationMemo[]>;
  /** 通知ごとのメモの件数（通知の識別子 → 件数）。メモがなければ 0。 */
  memoCounts(notificationIds: readonly NotificationId[]): Promise<Map<NotificationId, number>>;
  /**
   * Web Push の配信が必要な通知（まとめの状態が未完了〔PENDING〕のもの。購読ごとの状態を持たない以前の形式の失敗も、購読ごとの形式で終了させるため、含む）。
   * 再送の上限・期限は、呼び出し側（通知サービス）が、購読ごとの状態で判断する（ADR-0019 の D-38）。
   */
  listUndelivered(): Promise<Notification[]>;
  /**
   * 指定した日時より新しい（その日時ちょうどは含めない）、状態変化の通知（STATUS_CHANGE）の、設備・観点・作成日時。古い順。
   * 通知の経過・回復日時の導出（ADR-0019 の D-42）で、同じ設備・観点の次の通知を探すために使う。
   */
  listStatusChangeTimes(since: Date): Promise<StatusChangeNotificationTime[]>;
}

export interface IngestionRepository {
  /** 同じファイル（識別子とハッシュが同じ、または内容のハッシュが同じ）の取り込み済みの記録。 */
  findIngestedFile(
    sourceId: string,
    fileId: string,
    contentHash: string,
  ): Promise<IngestedFileRecord | undefined>;
  recordFile(record: IngestedFileRecord): Promise<void>;
  addLog(log: IngestionLog): Promise<void>;
  /**
   * 取り込みログを、新しい順に返す（並べ替えは、ない）。開始日時が同じログは、ログ ID の降順。日時は、ミリ秒つき（`.mmmZ`）の UTC にそろえた形で渡す。絞り込み（ADR-0016 の D-48）:
   * 取り込み元（`sourceId`）、設備（`equipment`。その設備のログと、`sourceId` を指定すれば、その取り込み元の、設備に結びつかないログ）、
   * 結果（`SUCCESS`＝成功、`FAILURE`＝失敗。一部成功〔PARTIAL。取り込めなかったものがある〕を含む）、期間（開始日時。両端を含む）。
   */
  listLogs(filter: IngestionLogFilter, page: PageRequest): Promise<Page<IngestionLog>>;
  /**
   * 指定したハウスの取り込みの記録（ログの facilities の内訳）を、新しい順に返す（一般ユーザー向け）。同じ日時は、ログ ID・ハウスの降順。
   * ハウスの内訳がないログ（接続の失敗・以前のログなど）は、含めない。ハウスの指定が空なら、空。
   */
  listFacilityLogs(
    facilityIds: readonly string[],
    page: PageRequest,
  ): Promise<Page<FacilityIngestionLog>>;
  /**
   * 取り込み元の直近の開始日時（設備が 1 つもない取り込み元の、取得間隔の判定に使う）。`recordSourceStarted` で記録した値。
   * 一度もなければ null。ログの追加では、変わらない（空振りは、ログに残さないため）。
   */
  lastStartedAt(sourceId: string): Promise<Date | null>;
  /** 取り込み元の直近の開始日時を記録する。新しい日時のときだけ、更新する（古い日時で戻さない）。 */
  recordSourceStarted(sourceId: string, at: Date): Promise<void>;
  /** 設備ごとの、取り込みの最終の実行（設備 ID → 状態。記録のない設備は含まない。取得間隔の判定・SC-11 の最終の実行）。 */
  listEquipmentRuns(): Promise<ReadonlyMap<string, EquipmentRunState>>;
  /**
   * 設備ごとの最終の実行を記録する（設備ごとに 1 件を上書き。1 回の実行につき、設備ごとに 1 回の書き込み）。新しい開始日時のときだけ
   * 更新する（古い実行で戻さない）。最後の成功・最後にデータが取れた日時は、その実行が、成功・データありのときだけ進める。空の指定は、何もしない。
   */
  recordEquipmentRuns(runs: readonly EquipmentRunRecord[]): Promise<void>;
  /**
   * 設備の削除（D-28）: 設備ごとの最終の実行と、設備のファイルの取り込み済みの記録（同じ設備 ID・同じパスで再登録したときに、
   * ファイルが取り込まれないことを防ぐ）を削除する。設備ごとの取り込みログは、残す（ログの一覧から、設備が見えなくならない）。
   */
  deleteEquipmentRecords(
    equipmentId: string,
    file?: { readonly sourceId: string; readonly fileId: string },
  ): Promise<void>;
}

/** 取り込みログの絞り込み。 */
export interface IngestionLogFilter {
  readonly sourceId?: string | undefined;
  readonly equipment?:
    { readonly equipmentId: string; readonly sourceId: string | undefined } | undefined;
  readonly result?: 'SUCCESS' | 'FAILURE' | undefined;
  readonly from?: Date | undefined;
  readonly to?: Date | undefined;
}

/** 設備ごとの、取り込みの最終の実行。 */
export interface EquipmentRunState {
  readonly startedAt: Date;
  readonly finishedAt: Date;
  readonly result: IngestionLog['result'];
  /** 最後に成功（SUCCESS）した実行の終了日時。成功がなければ null。 */
  readonly lastSucceededAt: Date | null;
  /** 最後に新しいデータ（1 件以上の記録）を取り込んだ実行の終了日時。なければ null。 */
  readonly lastDataAt: Date | null;
}

/** 設備の、取り込みの 1 回の実行の記録。 */
export interface EquipmentRunRecord {
  readonly equipmentId: string;
  readonly startedAt: Date;
  readonly finishedAt: Date;
  readonly result: IngestionLog['result'];
  /** 新しいデータ（1 件以上の記録）を取り込んだか。 */
  readonly dataIngested: boolean;
}

export interface FederationRepository {
  enqueue(item: FederationItem): Promise<void>;
  /** 送信してよい項目（待機・失敗・保留で、次の試行の日時が来ているもの）。次の試行の日時の順（同じ日時は、積んだ順）。 */
  listDue(now: Date, limit: number): Promise<FederationItem[]>;
  /** 次の試行の日時が先の、保留・失敗の項目を、次の試行の日時の順（同じ日時は、積んだ順）に返す（送信に成功した後に、すぐ送る対象。ADR-0016 の D-06）。 */
  listWaiting(now: Date, limit: number): Promise<FederationItem[]>;
  update(item: FederationItem): Promise<void>;
  addLog(entry: FederationLog): Promise<void>;
  listLogs(page: PageRequest): Promise<Page<FederationLog>>;
  /** 指定したハウスの連携の記録（ログの facilities の内訳）を、新しい順に返す（一般ユーザー向け）。 */
  listFacilityLogs(
    facilityIds: readonly string[],
    page: PageRequest,
  ): Promise<Page<FacilityFederationLog>>;
  countByStatus(): Promise<Record<FederationItem['status'], number>>;
  /**
   * 設備の、送信していない項目（待機・失敗・保留）を、破棄（削除）する（設備の削除。D-28）。送信済み・期限切れの項目は、触らない。
   * 破棄した件数を返す。
   */
  discardUnsentByEquipment(equipmentId: string): Promise<number>;
}

export interface AuditLogRepository {
  add(entry: AuditLogEntry): Promise<void>;
  /** 日時の新しい順（direction: asc で古い順）。 */
  list(
    filter: {
      readonly operation?: AuditLogEntry['operation'];
      readonly actor?: UserId;
      readonly targetType?: string;
      /** 対象の ID。索引はなく、期間内の項目を読んだ後に絞る（ADR-0007 の「変更履歴の対象の ID」）。 */
      readonly targetId?: string;
      readonly from?: Date;
      readonly to?: Date;
      readonly direction?: SortDirection;
    },
    page: PageRequest,
  ): Promise<Page<AuditLogEntry>>;
  /**
   * 対象の種類・ID の変更履歴を、削除する（設備の削除で、手動入力の個別の変更履歴を消す。D-28）。削除した件数を返す。
   * 索引はなく、全件を読んで絞る。
   */
  deleteByTargets(targetType: string, targetIds: readonly string[]): Promise<number>;
}

export interface ManualEntryFilter {
  readonly category?: Category;
  readonly equipmentId?: EquipmentId;
  readonly from?: Date;
  readonly to?: Date;
  /** アプリ側の追加の絞り込み（キーワード検索など、表示名を使う条件）。 */
  readonly matches?: (entry: ManualEntry) => boolean;
}

/**
 * 手動入力の書き込み 1 回分（保存・修正・削除）。入力・観測値・連携キューの項目を、すべて、または、何も書かない（`commitWrite`）。
 * 項目の数は、手動入力の 1 カテゴリの項目数（最大 9）で決まり、修正でも約 25 件に収まる（DynamoDB の 1 回のトランザクションは 100 件まで）。
 * 上限を超える書き込みは、分割せず（原子性が崩れるため）、拒否する。
 */
export interface ManualEntryWrite {
  readonly entry: ManualEntry;
  /** 書く観測値。修正は、修正前の観測値（論理削除）と修正後の観測値。同じ一意キーは、あとのものを残す。 */
  readonly observations: readonly Observation[];
  /** 連携キューに積む項目（積んだ時点の状態「待機」の新しい項目）。 */
  readonly federationItems: readonly FederationItem[];
}

/**
 * 手動入力の観測値の一意キー（設備・項目・計測日時・取得元「手動入力」）が、ほかの入力の、論理削除でない観測値と重なった
 * （同時の保存の競合）。何も書かれていない。
 */
export class ManualEntryKeyConflictError extends Error {
  constructor() {
    super('同じ設備・項目・計測日時の手動入力が、すでにあります。');
    this.name = 'ManualEntryKeyConflictError';
  }
}

/** 手動入力（1回の入力）。論理削除したものは、一覧に含めない。 */
export interface ManualEntryRepository {
  get(entryId: string): Promise<ManualEntry | undefined>;
  save(entry: ManualEntry): Promise<void>;
  /**
   * 入力・観測値・連携キューの項目を、1 回の不可分な操作で書く（保存・修正・削除）。DynamoDB は、途中で失敗しても、一部だけが
   * 残らない。ローカルは、確認の後の書き込みが、待ちを挟まない同期の処理で、途中で失敗する経路がない（巻き戻しは持たない）。
   * 論理削除でない観測値の一意キーが、ほかの入力のものと重なるときは、何も書かず、`ManualEntryKeyConflictError` を投げる
   * （確認と書き込みの間に、別の保存が入っても、片方だけが成功する）。
   *
   * DynamoDB の、観測値の一覧（レジストリ）・最終の受信日時の更新は、条件つき・追加のため、トランザクションの外で、先に行う。
   * 上限（100 件）の超過と、一意キーの重なり（書く前の確認）で拒否するときは、先に拒否し、更新しない。トランザクション自体の
   * 失敗（同時のトランザクションとの競合の再試行の枯渇など）の後は、更新だけが残りうる。この更新は、冪等で、単調に増えるだけで、
   * 読む側に、読めない観測値を見せない。許容する。
   * 書き込みは、SDK の自動の再試行で、応答だけが失われても、二重に書かない（書き込みごとの ClientRequestToken）。
   */
  commitWrite(write: ManualEntryWrite): Promise<void>;
  list(
    filter: ManualEntryFilter,
    page: PageRequest,
    sort?: { readonly key: ManualEntrySortKey; readonly direction: SortDirection },
  ): Promise<Page<ManualEntry>>;
  /** 設備の手動入力（論理削除済みも）を、すべて物理削除し、削除した入力の ID を返す（設備の削除。D-28）。 */
  deleteByEquipment(equipmentId: EquipmentId): Promise<string[]>;
}

/**
 * 介入記録の絞り込み。期間は、開始日時で判定する（両端を含む）。論理削除は、常に除く。
 * 設備・種別・作業内容・通知の有無・閲覧範囲は、読んだ結果に適用する（DynamoDB は、期間だけをキー条件にする）。
 */
export interface InterventionFilter {
  readonly equipmentId?: EquipmentId;
  /**
   * 閲覧範囲（閲覧できる設備の ID の集合）。指定がなければ、制限しない（管理者）。空なら、何も返さない。
   * 範囲外の設備の記録は、存在しないものとして扱う（ADR-0036 D-5）。
   */
  readonly equipmentIds?: readonly EquipmentId[];
  readonly kind?: InterventionKind;
  readonly workType?: InterventionWorkType;
  /** true なら、関連する通知のある記録だけ。false なら、通知のない記録だけ。 */
  readonly hasNotification?: boolean;
  readonly from?: Date;
  readonly to?: Date;
}

/**
 * 介入記録。論理削除したものは、一覧・集計・通知別の取得に含めない（取得 `get` は返す）。
 * 保存は、記録の位置（開始日時）・ID から引くポインタ・通知別の参照を、1 回の不可分な操作で更新する
 * （開始日時の変更・通知の付け替え・解除・論理削除でも、一覧と通知別の参照が、食い違わない）。
 * 連携キューの項目（農業情報基盤へ送る、介入記録の最新の状態。ADR-0004・ADR-0024）を渡すと、同じ不可分な操作で、キューに積む
 * （記録の保存と、連携キューへの追加は、どちらかだけが残らない）。DynamoDB の連携キューへの追加は、保存と同じトランザクション。
 */
export interface InterventionRepository {
  get(interventionId: string): Promise<Intervention | undefined>;
  save(intervention: Intervention, federationItems?: readonly FederationItem[]): Promise<void>;
  /** 一覧（AP-14）。開始日時の新しい順（同じ日時は、ID の新しい順）。ページ送り。 */
  list(filter: InterventionFilter, page: PageRequest): Promise<Page<Intervention>>;
  /**
   * 期間・設備の範囲の記録を、すべて読む（集計。AP-16）。全件の走査（Scan）は使わず、期間をキー条件にして読む。
   * 並びは、`list` と同じ。
   */
  listAll(filter: InterventionFilter): Promise<Intervention[]>;
  /** 通知ごとの、紐づく記録（AP-15。通知の一覧の表示ごと）。論理削除を除き、開始日時の新しい順。紐づきのない通知も、空の配列で含める。 */
  listByNotifications(
    notificationIds: readonly NotificationId[],
  ): Promise<Map<NotificationId, Intervention[]>>;
  /** 設備の記録（論理削除済みも）を、すべて物理削除し、削除した記録の ID を返す（設備の削除。ADR-0036 D-5）。 */
  deleteByEquipment(equipmentId: EquipmentId): Promise<string[]>;
}

export interface UserRepository {
  get(userId: UserId): Promise<UserRecord | undefined>;
  list(): Promise<UserRecord[]>;
  save(user: UserRecord): Promise<void>;
  /**
   * ログインの成功を記録する（lastLoginAt だけを更新する部分更新）。ほかの項目は変えない（同時に変更されたロールなどを
   * 古い値に戻さない）。ユーザーが存在しないときは、何も作らない（削除済みのユーザーを復活させない）。
   */
  recordLogin(userId: UserId, lastLoginAt: string): Promise<void>;
  delete(userId: UserId): Promise<void>;
  /**
   * 版つきの更新。保存済みの記録の版が `expectedVersion`（版のない記録は 0）と等しいときだけ、`user` を、版を 1 増やして保存し、
   * 保存した記録を返す。記録がない・版が違う・`witness` の記録の版が違う（または、ない）ときは、何も書かず、
   * `ConcurrencyConflictError`（CONFLICT）を投げる。`witness` は、同じ変更の中で確認する、別のユーザーの版
   * （最後の管理者の保護。残る管理者が、同時に変更されていないことを、同時に確かめる。両方の記録を 1 つの不可分な操作にする）。
   * 呼び出し側が渡した `user.version` は、読み捨てる。
   */
  update(
    user: UserRecord,
    expectedVersion: number,
    witness?: UserVersionCheck,
  ): Promise<UserRecord>;
  /**
   * 版つきの削除。`update` と同じ条件（記録の版・`witness` の版）で、ユーザーの記録を削除する。条件を満たさなければ、
   * 何も消さず、`ConcurrencyConflictError` を投げる。
   */
  remove(userId: UserId, expectedVersion: number, witness?: UserVersionCheck): Promise<void>;
}

/** 版つきの更新・削除で、同じ変更の中で確認する、別のユーザーの版（その記録が、読んだときのまま）。 */
export interface UserVersionCheck {
  readonly userId: UserId;
  /** 読んだときの版（版のない記録は 0）。 */
  readonly version: number;
}

/** 閲覧の割り当て（ハウスごと）。一覧は、ハウスの識別子の順。 */
export interface FacilityAccessRepository {
  list(): Promise<FacilityAccessRecord[]>;
  get(facilityId: EquipmentId): Promise<FacilityAccessRecord | undefined>;
  /** 同じハウスは上書きする（版を確かめない）。 */
  save(record: FacilityAccessRecord): Promise<void>;
  /**
   * 保存済みの版（ない記録は 0。記録がないときも 0）が `expectedVersion` のときだけ保存し、版を `expectedVersion + 1` にする
   * （`record.version` は無視する）。合わなければ ConcurrencyConflictError（409）を投げる。
   */
  saveIf(record: FacilityAccessRecord, expectedVersion: number): Promise<void>;
  delete(facilityId: EquipmentId): Promise<void>;
}

export interface PushSubscriptionRepository {
  /** 同じ識別子（利用者・端末ごと）は上書きする。 */
  save(subscription: PushSubscriptionRecord): Promise<void>;
  listActive(): Promise<PushSubscriptionRecord[]>;
  listByUser(userId: UserId): Promise<PushSubscriptionRecord[]>;
  delete(subscriptionId: string): Promise<void>;
  deactivate(subscriptionId: string): Promise<void>;
  deleteByUser(userId: UserId): Promise<void>;
}

/** 設備の削除の要求（D-28）。キーは、削除を指示した設備の ID。 */
export interface EquipmentDeletionRepository {
  get(equipmentId: EquipmentId): Promise<EquipmentDeletion | undefined>;
  /** 要求の一覧（設備の ID の順）。 */
  list(): Promise<EquipmentDeletion[]>;
  /** 同じ設備は上書きする。 */
  save(deletion: EquipmentDeletion): Promise<void>;
  delete(equipmentId: EquipmentId): Promise<void>;
}

/** 設定（取り込み設定など）。値は呼び出し側がスキーマで検証する。 */
export interface SettingsRepository {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

/** すべての Repository。アダプタ（ローカル・DynamoDB）ごとに1つ作る。 */
export interface Repositories {
  readonly equipment: EquipmentRepository;
  readonly statusCodes: StatusCodeRepository;
  readonly unregisteredStatusCodes: UnregisteredStatusCodeRepository;
  readonly criteria: CriteriaRepository;
  readonly observations: ObservationRepository;
  readonly evaluations: EvaluationRepository;
  readonly notifications: NotificationRepository;
  readonly ingestion: IngestionRepository;
  readonly federation: FederationRepository;
  readonly auditLogs: AuditLogRepository;
  readonly manualEntries: ManualEntryRepository;
  readonly interventions: InterventionRepository;
  readonly users: UserRepository;
  readonly facilityAccess: FacilityAccessRepository;
  readonly equipmentDeletions: EquipmentDeletionRepository;
  readonly pushSubscriptions: PushSubscriptionRepository;
  readonly settings: SettingsRepository;
}
