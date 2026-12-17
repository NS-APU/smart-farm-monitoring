/**
 * SC-11 取り込みの、取り込み元ごとの「設備ごとの状況」の表（ADR-0026）。設備名・自動取り込み・最終の実行（結果）・
 * 最後にデータが取れた日時・停止中・操作（即時取得・ファイルを置く・接続設定）。
 * 停止中は、ダッシュボードの「データが古い」と同じ基準（取得間隔 × 倍数、最低 3 分。ADR-0016 の D-12）で判定する。
 * 接続・認証情報の入力と接続テストは、設備のダイアログ（SC-10）で行う（この表には、入力欄を持たない）。
 * 取り込みの実行の権限がある利用者には、設備の行に「即時取得」（その設備だけを取り込む）を出す。ファイルのパスがない設備は、押せない。
 * 取り込みの設定の権限がある利用者には、ファイルのパスがある設備の行に、「ファイルを置く」を出す（ダイアログは、呼び出し側が開く）。
 * PC 画面では、データ行を枠の中でスクロールし、ヘッダー行は固定する（ListTableFrame）。
 */

import type { ReactNode } from 'react';
import type { IngestionSourceStatus } from '@smart-farm/shared/schemas/ingestion';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS } from '../router/paths.ts';
import { Link } from '../router/router.tsx';
import { judgeStopped } from './equipment-connection.ts';
import { formatDateTimeJst } from './format.ts';
import { ListTableFrame } from './sortable-header.tsx';

const TEXT = MESSAGES.ingestion;

export interface EquipmentIngestionTableProps {
  readonly source: IngestionSourceStatus;
  /** 即時取得ができる（取り込みの実行の権限がある）。 */
  readonly canRun: boolean;
  /** 操作を受け付けない（実行中）。 */
  readonly locked: boolean;
  /** 即時取得を実行している設備（その行のボタンに「取得中」を示す）。 */
  readonly runningId: string | undefined;
  readonly onRun: (equipmentId: string) => void;
  /** 「ファイルを置く」を出す（取り込みの設定の権限がある）。ファイルのパスがある設備の行にだけ出す。 */
  readonly canPlaceFile: boolean;
  readonly onPlaceFile: (equipmentId: string) => void;
  /** 判定の基準の時刻。 */
  readonly now: Date;
  readonly sourceLabel: string;
}

export function EquipmentIngestionTable(props: EquipmentIngestionTableProps): ReactNode {
  const { source } = props;
  if (source.equipment.length === 0) {
    return (
      <p className="muted" data-testid={`equipment-empty-${source.sourceId}`}>
        {TEXT.equipmentEmpty}
      </p>
    );
  }
  return (
    <ListTableFrame testId={`equipment-table-${source.sourceId}`}>
      <table
        className="data-table card-table equipment-runs"
        aria-label={`${props.sourceLabel}の${TEXT.equipmentRuns}`}
      >
        <thead>
          <tr>
            <th scope="col">{TEXT.logEquipment}</th>
            <th scope="col">{TEXT.equipmentAutoIngest}</th>
            <th scope="col">{TEXT.equipmentLastRun}</th>
            <th scope="col">{TEXT.equipmentRunData}</th>
            <th scope="col">{TEXT.equipmentActions}</th>
          </tr>
        </thead>
        <tbody>
          {source.equipment.map((item) => {
            const stopped = judgeStopped({
              isEnabled: item.autoIngestEnabled,
              sourceFilePath: item.sourceFilePath,
              staleThresholdMinutes: item.staleThresholdMinutes,
              lastDataAt: item.lastDataAt,
              now: props.now,
            });
            return (
              <tr key={item.equipmentId} data-testid={`equipment-run-${item.equipmentId}`}>
                <td data-label={TEXT.logEquipment}>{item.name}</td>
                <td data-label={TEXT.equipmentAutoIngest}>
                  <span data-testid={`equipment-auto-${item.equipmentId}`}>
                    {
                      TEXT.equipmentAutoIngestLabels[
                        item.autoIngestEnabled ? 'enabled' : 'disabled'
                      ]
                    }
                  </span>
                </td>
                <td data-label={TEXT.equipmentLastRun}>
                  <div className="cell-stack">
                    <span>
                      {item.lastStartedAt === null
                        ? TEXT.neverRun
                        : formatDateTimeJst(item.lastStartedAt)}
                    </span>
                    {item.lastResult === null ? null : (
                      <span
                        className={`log-result log-result-${item.lastResult.toLowerCase()}`}
                        data-testid={`equipment-result-${item.equipmentId}`}
                      >
                        {TEXT.runResultLabels[item.lastResult]}
                      </span>
                    )}
                  </div>
                </td>
                <td data-label={TEXT.equipmentRunData}>
                  <div className="cell-stack">
                    <span data-testid={`equipment-data-${item.equipmentId}`}>
                      {item.lastDataAt === null
                        ? MESSAGES.common.missingValue
                        : formatDateTimeJst(item.lastDataAt)}
                    </span>
                    {stopped.stopped && stopped.thresholdMinutes !== undefined ? (
                      <span
                        className="log-result log-result-failure"
                        title={TEXT.equipmentStoppedTitle(stopped.thresholdMinutes)}
                        data-testid={`equipment-stopped-${item.equipmentId}`}
                      >
                        {TEXT.equipmentStopped}
                      </span>
                    ) : null}
                  </div>
                </td>
                <td data-label={TEXT.equipmentActions}>
                  <div className="row-actions">
                    {props.canRun ? (
                      <button
                        type="button"
                        className="button-secondary"
                        aria-label={TEXT.runLabel(item.name)}
                        data-testid={`equipment-run-button-${item.equipmentId}`}
                        aria-busy={props.runningId === item.equipmentId}
                        disabled={props.locked || item.sourceFilePath === undefined}
                        {...(item.sourceFilePath === undefined ? { title: TEXT.runNoPath } : {})}
                        onClick={() => {
                          props.onRun(item.equipmentId);
                        }}
                      >
                        {props.runningId === item.equipmentId ? TEXT.running : TEXT.run}
                      </button>
                    ) : null}
                    {props.canRun && item.sourceFilePath === undefined ? (
                      <span className="muted" data-testid={`equipment-nopath-${item.equipmentId}`}>
                        {TEXT.runNoPathShort}
                      </span>
                    ) : null}
                    {props.canPlaceFile && item.sourceFilePath !== undefined ? (
                      <button
                        type="button"
                        className="button-secondary"
                        aria-label={TEXT.sourceFile.buttonLabel(item.name)}
                        data-testid={`equipment-place-${item.equipmentId}`}
                        disabled={props.locked}
                        onClick={() => {
                          props.onPlaceFile(item.equipmentId);
                        }}
                      >
                        {TEXT.sourceFile.button}
                      </button>
                    ) : null}
                    <Link
                      to={`${PATHS.settingsEquipment}?connect=${encodeURIComponent(item.equipmentId)}`}
                      aria-label={TEXT.equipmentConfigureLabel(item.name)}
                      data-testid={`equipment-configure-${item.equipmentId}`}
                    >
                      {TEXT.equipmentConfigure}
                    </Link>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ListTableFrame>
  );
}
