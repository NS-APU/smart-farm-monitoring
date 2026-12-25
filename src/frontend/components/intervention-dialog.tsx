/**
 * 「介入を記録」のダイアログ（SC-17。FR-10.1、10.2 / UC-25）と、介入記録の削除の確認。
 * 通知一覧（SC-05）の通知の行から、設備と関連する通知を選んだ状態で開く（通知を選んだ場合、設備は通知の設備に固定する）。
 * 通知なしでも記録できる（設備を選ぶ）。修正も、同じ入力で行う（関連する通知は、同じ設備の通知への付け替え・解除ができる）。
 * 入力は、API と同じ共通の検証（shared）で、保存の前に確認し、誤りは項目ごとに示す（API が正）。
 * 開始日時は、空欄にして、必ず入力させる（既定値を入れない）。終了日時の初期値は「いま」。
 */

import { useEffect, useId, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { findViewpointMeta } from '@smart-farm/shared/constants/viewpoints';
import { INTERVENTION_KINDS } from '@smart-farm/shared/schemas/intervention';
import type { InterventionView } from '@smart-farm/shared/schemas/intervention-api';
import type { NotificationItem } from '@smart-farm/shared/schemas/notification';
import { ApiError } from '../api/client.ts';
import {
  createIntervention,
  deleteIntervention,
  listNotifications,
  updateIntervention,
} from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useFormErrors } from '../hooks/use-form-errors.ts';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { useAppState } from './app-state.tsx';
import { equipmentOptionLabel } from './equipment-options.ts';
import { ConfirmDialog, Field, FormError } from './form-controls.tsx';
import { formatDateTimeJst, formatElapsed } from './format.ts';
import { HelpHint } from './help-hint.tsx';
import { Icon } from './icon.tsx';
import {
  asKind,
  buildInterventionInput,
  elapsedMinutesOf,
  workTypesOfKind,
} from './intervention-form-model.ts';
import { isoToJstDateTimeInput } from './jst.ts';
import { Modal } from './modal.tsx';

const TEXT = MESSAGES.intervention;

/** 付け替えの選択肢として読み込む、同じ設備の通知の件数（新しい順の 1 ページ分）。 */
const NOTIFICATION_OPTIONS_LIMIT = 50;

/** 付け替えの選択肢の表示（日時・種別・観点）。 */
function notificationOptionLabel(item: NotificationItem): string {
  const viewpoint =
    item.viewpointId === undefined
      ? undefined
      : (findViewpointMeta(item.viewpointId)?.name ?? item.viewpointId);
  return TEXT.notificationOption(
    formatDateTimeJst(item.createdAt),
    MESSAGES.notifications.kindLabels[item.kind],
    viewpoint,
  );
}

/** 同じ設備の通知（付け替えの選択肢）の読み込みの結果。どの設備の分かを持つ（設備を選び直したら、読み直す）。 */
interface NotificationOptions {
  readonly equipmentId: string;
  readonly items: readonly NotificationItem[];
  readonly failed: boolean;
  /** 続きがある（読み込んだ 1 ページ分より、通知が多い）。 */
  readonly hasMore: boolean;
}

/** 通知から開くときの、通知の情報。設備は、この通知の設備に固定する。 */
export interface InterventionNotificationContext {
  readonly notificationId: string;
  readonly equipmentId: string;
  /** 通知を示す短い文（メッセージ）。 */
  readonly label: string;
}

export interface InterventionFormProps {
  /** 修正する記録。なければ、新規の記録。 */
  readonly intervention?: InterventionView | undefined;
  /** 通知から開くとき（新規）、または、修正する記録に紐づく通知の情報。 */
  readonly notification?: InterventionNotificationContext | undefined;
  /** 通知なしで開くときの、設備の初期値（一覧にある設備のときだけ）。 */
  readonly initialEquipmentId?: string | undefined;
  readonly onSaved: (saved: InterventionView, mode: 'created' | 'updated') => void;
  readonly onCancel: () => void;
}

/** 日時（UTC）の入力欄の値（日本時間。分まで）。 */
function nowInput(): string {
  return isoToJstDateTimeInput(new Date().toISOString());
}

export function InterventionForm(props: InterventionFormProps): ReactNode {
  const { intervention, notification, initialEquipmentId } = props;
  const { api } = useAuth();
  const { equipmentList, equipmentNames } = useAppState();
  const submit = useSubmit();
  const periodHintId = useId();
  const notificationErrorId = useId();
  const startedAtErrorId = useId();
  const endedAtErrorId = useId();
  const { errors, clientErrors, setClientErrors } = useFormErrors(submit);

  // 紐づける通知（修正で「紐づけなし」を選ぶと、なし）。修正で、通知の情報が渡されないときは、記録が持つ通知の ID
  const originalNotificationId = notification?.notificationId ?? intervention?.notificationId;
  const [notificationChoice, setNotificationChoice] = useState(originalNotificationId ?? '');
  const linkedId = notificationChoice === '' ? undefined : notificationChoice;
  // 修正では、通知を付け替え・解除・（通知なしの記録は）あとから紐づけられる（新規の記録は、通知を固定する）
  const canRelink = intervention !== undefined;
  const originalEquipmentId = notification?.equipmentId ?? intervention?.equipmentId;
  const [equipmentChoice, setEquipmentChoice] = useState(
    intervention?.equipmentId ??
      notification?.equipmentId ??
      (equipmentList.some((item) => item.equipmentId === initialEquipmentId)
        ? initialEquipmentId
        : undefined) ??
      '',
  );
  // 付け替えで選んだ通知の設備（選択した時点の選択肢から求める）
  const [relinkedEquipmentId, setRelinkedEquipmentId] = useState<string | undefined>(undefined);
  const fixedEquipmentId =
    linkedId === undefined
      ? undefined
      : linkedId === originalNotificationId
        ? originalEquipmentId
        : relinkedEquipmentId;
  const equipmentId = fixedEquipmentId ?? equipmentChoice;
  const [loadedOptions, setLoadedOptions] = useState<NotificationOptions | undefined>(undefined);
  // 付け替えの選択肢は、設備が決まっていれば読み込む（設備を選び直したら、読み直す）
  const optionsEquipmentId = canRelink ? equipmentId : '';
  const options = loadedOptions?.equipmentId === optionsEquipmentId ? loadedOptions : undefined;

  useEffect(() => {
    if (optionsEquipmentId === '') {
      return undefined;
    }
    const controller = new AbortController();
    listNotifications(
      api,
      { equipmentId: optionsEquipmentId, limit: NOTIFICATION_OPTIONS_LIMIT },
      controller.signal,
    ).then(
      (result) => {
        if (!controller.signal.aborted) {
          setLoadedOptions({
            equipmentId: optionsEquipmentId,
            items: result.items,
            failed: false,
            hasMore: result.nextCursor !== null,
          });
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setLoadedOptions({
            equipmentId: optionsEquipmentId,
            items: [],
            failed: true,
            hasMore: false,
          });
        }
      },
    );
    return () => {
      controller.abort();
    };
  }, [api, optionsEquipmentId]);
  // 開始は空欄（必ず入力させる）。終了の初期値は、いま
  const [startedAt, setStartedAt] = useState(
    intervention === undefined ? '' : isoToJstDateTimeInput(intervention.startedAt),
  );
  const [endedAt, setEndedAt] = useState(() =>
    intervention === undefined ? nowInput() : isoToJstDateTimeInput(intervention.endedAt),
  );
  const [kind, setKind] = useState<string>(intervention?.kind ?? '');
  const [workType, setWorkType] = useState<string>(intervention?.workType ?? '');
  const [workerCount, setWorkerCount] = useState(String(intervention?.workerCount ?? 1));
  const [waitMinutes, setWaitMinutes] = useState(
    intervention?.waitMinutes === undefined ? '' : String(intervention.waitMinutes),
  );
  const [note, setNote] = useState(intervention?.note ?? '');

  const formRef = useRef<HTMLFormElement>(null);
  // 検証に失敗するたびに増やし、最初のエラーの項目へフォーカスを移す
  const [focusRequest, setFocusRequest] = useState(0);
  useEffect(() => {
    if (focusRequest > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [focusRequest]);

  const workTypes = workTypesOfKind(kind);
  const elapsedMinutes = elapsedMinutesOf(startedAt, endedAt);

  async function handleSubmit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    const result = buildInterventionInput(
      {
        equipmentId,
        startedAt,
        endedAt,
        kind,
        workType,
        workerCount,
        waitMinutes,
        note,
        notificationId: linkedId,
      },
      new Date(),
    );
    if (result.input === undefined) {
      setClientErrors(result.errors);
      setFocusRequest((count) => count + 1);
      return;
    }
    setClientErrors({});
    // 日時を変えていないときは、元の値のまま送る（入力欄は分までで、秒以下が切り捨てられるため）
    const input = {
      ...result.input,
      ...(intervention !== undefined && startedAt === isoToJstDateTimeInput(intervention.startedAt)
        ? { startedAt: intervention.startedAt }
        : {}),
      ...(intervention !== undefined && endedAt === isoToJstDateTimeInput(intervention.endedAt)
        ? { endedAt: intervention.endedAt }
        : {}),
    };
    const saved = await submit.run(() =>
      intervention === undefined
        ? createIntervention(api, input)
        : updateIntervention(api, intervention.interventionId, input),
    );
    if (saved.ok) {
      props.onSaved(saved.value, intervention === undefined ? 'created' : 'updated');
    }
  }

  const clientErrorCount = Object.keys(clientErrors).length;
  return (
    <form
      ref={formRef}
      className="entry-form intervention-form"
      noValidate
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <p className="muted">{TEXT.lead}</p>
      <p className="notice notice-info" data-testid="intervention-double-count-notice">
        {TEXT.doubleCountNotice}
      </p>

      {canRelink ? (
        <div data-testid="intervention-notification">
          <Field
            label={TEXT.notification}
            name="notificationId"
            error={errors.notificationId}
            hint={[
              linkedId === undefined ? TEXT.unlinkedHint : TEXT.notificationRelinkHint,
              // 設備が未選択のときは、読み込まない（読み込み中と区別する）
              optionsEquipmentId === ''
                ? TEXT.notificationNeedsEquipment
                : options === undefined
                  ? TEXT.notificationLoading
                  : undefined,
              options?.hasMore === true
                ? TEXT.notificationLimitNote(NOTIFICATION_OPTIONS_LIMIT)
                : undefined,
            ]
              .filter((text) => text !== undefined)
              .join(' ')}
          >
            {(control) => (
              <select
                {...control}
                aria-describedby={
                  [
                    control['aria-describedby'],
                    options?.failed === true ? notificationErrorId : undefined,
                  ]
                    .filter((id) => id !== undefined)
                    .join(' ') || undefined
                }
                value={notificationChoice}
                onChange={(event) => {
                  const next = event.target.value;
                  setNotificationChoice(next);
                  setRelinkedEquipmentId(
                    options?.items.find((item) => item.notificationId === next)?.equipmentId,
                  );
                }}
              >
                <option value="">{TEXT.notificationNone}</option>
                {/* 現在の通知が、選択肢にないとき（古い・読み込みの失敗）も、選び続けられるようにする */}
                {originalNotificationId !== undefined &&
                originalEquipmentId === equipmentId &&
                options?.items.some((item) => item.notificationId === originalNotificationId) !==
                  true ? (
                  <option value={originalNotificationId}>
                    {notification?.label ?? originalNotificationId}
                  </option>
                ) : null}
                {(options?.items ?? []).map((item) => (
                  <option key={item.notificationId} value={item.notificationId}>
                    {notificationOptionLabel(item)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {options?.failed === true ? (
            <p
              id={notificationErrorId}
              role="alert"
              className="field-error"
              data-testid="intervention-notification-error"
            >
              <Icon name="status-error" size={14} />
              {TEXT.notificationLoadFailed}
            </p>
          ) : null}
        </div>
      ) : originalNotificationId === undefined ? null : (
        <div className="field" data-testid="intervention-notification">
          <span className="field-static-label">{TEXT.notification}</span>
          <p className="intervention-notification-label">
            {notification?.label ?? originalNotificationId}
          </p>
          <p className="field-hint">{TEXT.notificationHint}</p>
        </div>
      )}

      {fixedEquipmentId === undefined ? (
        <Field
          label={TEXT.equipment}
          name="equipmentId"
          error={errors.equipmentId}
          help={{ help: TEXT.equipmentHelp }}
          required
        >
          {(control) => (
            <select
              {...control}
              value={equipmentChoice}
              onChange={(event) => {
                setEquipmentChoice(event.target.value);
              }}
            >
              <option value="">{TEXT.selectPlaceholder}</option>
              {/* 記録の設備が、設備の一覧にないとき（削除・閲覧範囲外）は、設備の ID を選択肢に足す（空欄に見えないように） */}
              {equipmentChoice !== '' &&
              !equipmentList.some((item) => item.equipmentId === equipmentChoice) ? (
                <option value={equipmentChoice}>{equipmentChoice}</option>
              ) : null}
              {equipmentList.map((item) => (
                <option key={item.equipmentId} value={item.equipmentId}>
                  {equipmentOptionLabel(item)}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : (
        <div className="field" data-field="equipmentId" data-testid="intervention-equipment">
          <span className="field-static-label">{TEXT.equipment}</span>
          <p className="intervention-equipment-fixed">
            {equipmentNames.get(fixedEquipmentId) ?? fixedEquipmentId}
          </p>
          {errors.equipmentId === undefined ? (
            <p className="field-hint">{TEXT.equipmentFixedHint}</p>
          ) : (
            <p className="field-error">
              <Icon name="status-error" size={14} />
              {errors.equipmentId}
            </p>
          )}
        </div>
      )}
      <fieldset
        className="field intervention-period"
        data-field="period"
        aria-describedby={periodHintId}
      >
        <legend className="field-label-row">
          <span className="field-group-label">
            {TEXT.period}
            <span className="required-mark" aria-hidden="true">
              {' '}
              *
            </span>
          </span>
          <HelpHint name={TEXT.period} help={TEXT.periodHelp} />
        </legend>
        <div className="intervention-period-row">
          <div
            className={`intervention-period-cell${errors.startedAt === undefined ? '' : ' field-invalid'}`}
            data-field="startedAt"
          >
            <input
              type="datetime-local"
              aria-label={TEXT.startedAt}
              aria-required="true"
              aria-invalid={errors.startedAt !== undefined}
              aria-describedby={errors.startedAt === undefined ? undefined : startedAtErrorId}
              value={startedAt}
              onChange={(event) => {
                setStartedAt(event.target.value);
              }}
            />
            {errors.startedAt === undefined ? null : (
              <p id={startedAtErrorId} className="field-error">
                <Icon name="status-error" size={14} />
                {errors.startedAt}
              </p>
            )}
          </div>
          <span className="intervention-period-separator" aria-hidden="true">
            〜
          </span>
          <div
            className={`intervention-period-cell${errors.endedAt === undefined ? '' : ' field-invalid'}`}
            data-field="endedAt"
          >
            <input
              type="datetime-local"
              aria-label={TEXT.endedAt}
              aria-required="true"
              aria-invalid={errors.endedAt !== undefined}
              aria-describedby={errors.endedAt === undefined ? undefined : endedAtErrorId}
              value={endedAt}
              onChange={(event) => {
                setEndedAt(event.target.value);
              }}
            />
            {errors.endedAt === undefined ? null : (
              <p id={endedAtErrorId} className="field-error">
                <Icon name="status-error" size={14} />
                {errors.endedAt}
              </p>
            )}
          </div>
        </div>
        <p className="field-hint" id={periodHintId} aria-live="polite">
          {elapsedMinutes === undefined
            ? TEXT.elapsedUnknown
            : `${TEXT.elapsed}: ${formatElapsed(elapsedMinutes * 60)}`}
        </p>
      </fieldset>
      <Field
        label={TEXT.kind}
        name="kind"
        error={errors.kind}
        help={{ help: TEXT.kindHelp }}
        required
      >
        {(control) => (
          <select
            {...control}
            value={kind}
            onChange={(event) => {
              const next = event.target.value;
              setKind(next);
              // 作業内容は、種別に合うものだけ。合わなくなったら、空にする
              if (!workTypesOfKind(next).some((value) => value === workType)) {
                setWorkType('');
              }
            }}
          >
            <option value="">{TEXT.selectPlaceholder}</option>
            {INTERVENTION_KINDS.map((value) => (
              <option key={value} value={value}>
                {TEXT.kindLabels[value]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label={TEXT.workType}
        name="workType"
        error={errors.workType}
        hint={asKind(kind) === undefined ? TEXT.workTypeHint : undefined}
        required
      >
        {(control) => (
          <select
            {...control}
            value={workType}
            disabled={asKind(kind) === undefined}
            onChange={(event) => {
              setWorkType(event.target.value);
            }}
          >
            <option value="">{TEXT.selectPlaceholder}</option>
            {workTypes.map((value) => (
              <option key={value} value={value}>
                {TEXT.workTypeLabels[value]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label={TEXT.workerCount}
        name="workerCount"
        error={errors.workerCount}
        help={{ help: TEXT.workerCountHelp }}
        required
      >
        {(control) => (
          <input
            {...control}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={workerCount}
            onChange={(event) => {
              setWorkerCount(event.target.value);
            }}
          />
        )}
      </Field>
      <Field
        label={TEXT.waitMinutes}
        name="waitMinutes"
        error={errors.waitMinutes}
        hint={TEXT.waitMinutesHint}
        help={{ help: TEXT.waitMinutesHelp }}
      >
        {(control) => (
          <input
            {...control}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={waitMinutes}
            onChange={(event) => {
              setWaitMinutes(event.target.value);
            }}
          />
        )}
      </Field>

      <Field label={TEXT.note} name="note" error={errors.note} help={{ help: TEXT.noteHelp }}>
        {(control) => (
          <textarea
            {...control}
            rows={3}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        )}
      </Field>

      <FormError
        message={
          clientErrorCount > 0 ? MESSAGES.form.errorSummary(clientErrorCount) : submit.formMessage
        }
      />
      <div className="form-actions">
        <button type="submit" disabled={submit.busy}>
          {submit.busy
            ? MESSAGES.form.saving
            : intervention === undefined
              ? TEXT.save
              : TEXT.saveEdit}
        </button>
        <button type="button" className="button-secondary" onClick={props.onCancel}>
          {MESSAGES.form.cancel}
        </button>
      </div>
    </form>
  );
}

export interface InterventionDialogProps extends Omit<InterventionFormProps, 'onCancel'> {
  readonly onClose: () => void;
}

/** 記録・修正のダイアログ（Modal の中に、フォーム）。 */
export function InterventionDialog(props: InterventionDialogProps): ReactNode {
  const { onClose, ...formProps } = props;
  return (
    <Modal
      title={props.intervention === undefined ? TEXT.recordTitle : TEXT.editTitle}
      testId="intervention-dialog"
      onClose={onClose}
    >
      <InterventionForm {...formProps} onCancel={onClose} />
    </Modal>
  );
}

/** 介入記録の削除の確認（対象の設備・開始日時・種別・作業内容を示す）。確認すると、削除して、結果を呼び出し元へ返す（失敗は、呼び出し元の画面に示す）。 */
export function InterventionDeleteDialog(props: {
  readonly intervention: InterventionView;
  readonly onDeleted: (deleted: InterventionView) => void;
  /** 削除に失敗した（利用者向けのメッセージ）。 */
  readonly onFailed: (message: string, status: number | undefined) => void;
  readonly onCancel: () => void;
}): ReactNode {
  const { intervention } = props;
  const { api } = useAuth();
  const { equipmentNames } = useAppState();
  const [busy, setBusy] = useState(false);
  // 再描画を待たずに、二重の実行（続けて押す）を防ぐため、ref でも持つ
  const runningRef = useRef(false);

  async function confirm(): Promise<void> {
    if (runningRef.current) {
      return;
    }
    runningRef.current = true;
    setBusy(true);
    try {
      props.onDeleted(await deleteIntervention(api, intervention.interventionId));
    } catch (caught) {
      props.onFailed(
        caught instanceof ApiError ? caught.message : MESSAGES.common.unexpectedError,
        caught instanceof ApiError ? caught.status : undefined,
      );
    } finally {
      runningRef.current = false;
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      title={TEXT.deleteTitle}
      message={TEXT.deleteMessage}
      details={[
        {
          label: TEXT.equipment,
          value: equipmentNames.get(intervention.equipmentId) ?? intervention.equipmentId,
        },
        { label: TEXT.deleteStartedAt, value: formatDateTimeJst(intervention.startedAt) },
        { label: TEXT.kind, value: TEXT.kindLabels[intervention.kind] },
        { label: TEXT.workType, value: TEXT.workTypeLabels[intervention.workType] },
      ]}
      confirmLabel={MESSAGES.form.delete}
      busy={busy}
      onConfirm={() => {
        void confirm();
      }}
      onCancel={props.onCancel}
    />
  );
}
