/**
 * 通知一覧（SC-05）の通知の行の、介入記録（FR-10.2 / UC-25）。
 * - 「介入を記録」の入口（記録の権限があり、設備が 1 つに決まる通知だけ。呼び出し側が `canRecord` で決める）
 * - その通知に紐づく介入（件数と、各介入の開始日時・種別・作業内容・経過時間・作業人数）と、修正・削除の操作（記録の権限があるとき）
 * 設備が決まらない通知（取り込みの失敗・連携の期限切れなど）には、何も出さない（紐づく介入も、読み込まない）。
 * 紐づく介入は、通知ごとに、行を表示したとき、と、記録・修正・削除のあと（`version` の変更）に読み込む（約 10 秒の再取得では、読み直さない）。
 * ダイアログは、呼び出し側の画面が持つ（表の枠の中に、重ねない）。通知の状態（未読・既読）は、介入の記録・削除で変えない。
 */

import { useEffect, useState, type ReactNode } from 'react';
import { interventionElapsedMinutes } from '@smart-farm/shared/schemas/intervention';
import type { InterventionView } from '@smart-farm/shared/schemas/intervention-api';
import type { NotificationItem } from '@smart-farm/shared/schemas/notification';
import { ApiError } from '../api/client.ts';
import { listInterventions } from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS } from '../router/paths.ts';
import { Link } from '../router/router.tsx';
import { formatDateTimeJst, formatElapsed } from './format.ts';

const TEXT = MESSAGES.intervention;

export interface NotificationInterventionsProps {
  readonly item: NotificationItem;
  /** 「介入を記録」を出すか（記録の権限があり、通知の設備を選べる）。 */
  readonly canRecord: boolean;
  /** 紐づく介入の「修正」「削除」を出すか（記録の権限がある）。 */
  readonly canEdit: boolean;
  /** 通知の設備が、設備の一覧にある（ない通知は、紐づく介入を読み込まない。入口も出さない）。 */
  readonly equipmentKnown: boolean;
  /** 変わるたびに、紐づく介入を読み直す。 */
  readonly version: number;
  readonly onRecord: () => void;
  readonly onEdit: (intervention: InterventionView) => void;
  readonly onDelete: (intervention: InterventionView) => void;
}

/** 通知の行の、介入の 1 件の表示（開始日時・種別・作業内容・経過時間・作業人数）。 */
function linkedItemText(intervention: InterventionView): string {
  const minutes = interventionElapsedMinutes(intervention);
  return TEXT.linkedItem(
    formatDateTimeJst(intervention.startedAt),
    TEXT.kindLabels[intervention.kind],
    TEXT.workTypeLabels[intervention.workType],
    formatElapsed(Math.max(0, minutes) * 60),
    intervention.workerCount,
  );
}

export function NotificationInterventions(props: NotificationInterventionsProps): ReactNode {
  const { item, version } = props;
  const { api } = useAuth();
  const hasEquipment = item.equipmentId !== undefined && props.equipmentKnown;
  // 読み込みの失敗のあと、「再読み込み」で進める
  const [retry, setRetry] = useState(0);
  const [items, setItems] = useState<readonly InterventionView[] | undefined>(undefined);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!hasEquipment) {
      return undefined;
    }
    const controller = new AbortController();
    listInterventions(api, { notificationId: item.notificationId }, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) {
          setItems(result.items);
          setLoadFailed(false);
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        // 紐づく介入を、読めなかったときは、古い一覧を残さない。404 は、「なし」として扱う
        setItems(undefined);
        if (error instanceof ApiError && error.status === 404) {
          setItems([]);
          setLoadFailed(false);
        } else {
          setLoadFailed(true);
        }
      },
    );
    return () => {
      controller.abort();
    };
  }, [api, hasEquipment, item.notificationId, version, retry]);

  if (!hasEquipment) {
    return null;
  }
  const linked = items ?? [];
  return (
    <div className="notification-interventions" data-testid="notification-interventions">
      {linked.length > 0 ? (
        <div data-testid="notification-interventions-linked">
          <p className="notification-interventions-title">
            {TEXT.linkedSummary(linked.length)}{' '}
            <Link
              to={PATHS.interventionsOfNotification(item.notificationId)}
              data-testid="notification-interventions-open"
            >
              {TEXT.linkedOpen}
            </Link>
          </p>
          <ul className="notification-intervention-list">
            {linked.map((intervention) => (
              <li key={intervention.interventionId} data-testid="notification-intervention">
                <span>{linkedItemText(intervention)}</span>
                {props.canEdit ? (
                  <span className="notification-intervention-actions">
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => {
                        props.onEdit(intervention);
                      }}
                    >
                      {TEXT.edit}
                    </button>
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => {
                        props.onDelete(intervention);
                      }}
                    >
                      {TEXT.delete}
                    </button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {loadFailed ? (
        <div role="alert" className="form-error" data-testid="notification-interventions-error">
          <span>{TEXT.linkedLoadFailed}</span>{' '}
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setRetry((count) => count + 1);
            }}
          >
            {MESSAGES.common.retry}
          </button>
        </div>
      ) : null}
      {props.canRecord ? (
        <button
          type="button"
          className="button-secondary"
          data-testid="notification-intervention-record"
          onClick={props.onRecord}
        >
          {TEXT.record}
        </button>
      ) : null}
    </div>
  );
}
