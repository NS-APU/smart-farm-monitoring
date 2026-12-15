/**
 * 設備ごとの「接続設定」（ロボット・環境センサー。ADR-0031）。ダイアログの中身。
 * ファイルパス・取得間隔・自動取り込みの有効／無効・接続（プロトコル・ホスト名・ポート・認証方式）・認証情報を、入力欄を縦に並べて設定する。
 * 取り込みの設定（ファイルパス・取得間隔・自動取り込み）と接続は、設備の名称・ハウスとは別に保存する（取り込みの設定 → 接続の順）。
 * 認証情報は、保存済みの接続の認証方式で、「保存」とは別に登録する（書き込み専用）ため、設備の保存を待たない。
 * 設定を変更する権限（ingestion:configure）がなければ、参照のみ。
 */

import { useCallback, useState, type ReactNode, type SyntheticEvent } from 'react';
import { EQUIPMENT_INTERVAL_MINUTES_OPTIONS } from '@smart-farm/shared/constants/status';
import {
  EquipmentIngestionSettingsUpdateSchema,
  type Equipment,
} from '@smart-farm/shared/schemas/equipment';
import {
  getIngestionSettings,
  updateEquipmentIngestionSettings,
} from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { usePermission } from '../hooks/use-permission.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { withEvaluationNote } from '../lib/evaluation-note.ts';
import { useAppState } from './app-state.tsx';
import { copyCandidatesOf, findEquipmentStatus } from './equipment-connection.ts';
import { EquipmentConnectionSection } from './equipment-connection-section.tsx';
import { Field, FormError, PermissionNotice } from './form-controls.tsx';
import { HelpHint } from './help-hint.tsx';
import {
  NO_CONNECTION_STATE,
  serverStateOf,
  useEquipmentConnection,
} from './use-equipment-connection.ts';
import { fieldErrorsOfZod } from './zod-errors.ts';

const TEXT = MESSAGES.equipment;
const DIALOG_TEXT = TEXT.connectionDialog;
/** 取り込み（設備ごとの接続）を読み直す間隔。ダイアログを開いている間だけ読む。 */
const INGESTION_REFRESH_MS = 60_000;

export interface ConnectionSettingsDialogProps {
  /** 対象の設備（ロボット・環境センサー）。 */
  readonly equipment: Equipment;
  /** 保存したあとに呼ぶ（メッセージを添える）。 */
  readonly onDone: (message: string) => void;
  readonly onCancel: () => void;
}

export function ConnectionSettingsDialog(props: ConnectionSettingsDialogProps): ReactNode {
  const { equipment } = props;
  const { api } = useAuth();
  const { reloadEquipment } = useAppState();
  const canConfigure = usePermission('ingestion:configure');
  const canRun = usePermission('ingestion:run');
  const submit = useSubmit();
  const fetchIngestion = useCallback(() => getIngestionSettings(api), [api]);
  const ingestion = usePolling(fetchIngestion, INGESTION_REFRESH_MS);
  const [sourceFilePath, setSourceFilePath] = useState(equipment.sourceFilePath ?? '');
  const [interval, setInterval] = useState(
    equipment.intervalMinutes === undefined ? '' : String(equipment.intervalMinutes),
  );
  const [autoIngestEnabled, setAutoIngestEnabled] = useState(equipment.autoIngestEnabled !== false);
  const [clientErrors, setClientErrors] = useState<Readonly<Record<string, string>>>({});
  const [partialMessage, setPartialMessage] = useState<string | undefined>(undefined);
  const errors = { ...clientErrors, ...submit.fieldErrors };
  const equipmentType = equipment.equipmentType === 'SENSOR' ? 'SENSOR' : 'ROBOT';

  // 保存済みの接続は、取り込み（設備ごとの接続を含む）の、その設備の状況から始める（読み込めるまで待つ）
  const sources = ingestion.data?.sources;
  const initial =
    sources === undefined
      ? undefined
      : (() => {
          const status = findEquipmentStatus(sources, equipment.equipmentId);
          return status === undefined ? NO_CONNECTION_STATE : serverStateOf(status);
        })();
  const controller = useEquipmentConnection(initial, ingestion.reload);
  const copyCandidates =
    sources === undefined ? [] : copyCandidatesOf(sources, equipmentType, equipment.equipmentId);

  async function handleSubmit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    setPartialMessage(undefined);
    const parsed = EquipmentIngestionSettingsUpdateSchema.safeParse({
      ...(sourceFilePath.trim() === '' ? {} : { sourceFilePath: sourceFilePath.trim() }),
      ...(interval === '' ? {} : { intervalMinutes: Number(interval) }),
      autoIngestEnabled,
    });
    // 取り込みの設定と接続の入力を、両方検証して、項目ごとにエラーを示す
    const prepared = controller.prepare();
    if (!parsed.success) {
      setClientErrors(fieldErrorsOfZod(parsed.error));
      return;
    }
    if (!prepared.ok) {
      setClientErrors({});
      return;
    }
    setClientErrors({});
    const result = await submit.run(() =>
      updateEquipmentIngestionSettings(api, equipment.equipmentId, parsed.data),
    );
    if (!result.ok) {
      return;
    }
    reloadEquipment();
    if (prepared.connection !== undefined) {
      const saved = await controller.commit(equipment.equipmentId, prepared.connection);
      if (!saved) {
        setPartialMessage(DIALOG_TEXT.connectionFailed);
        return;
      }
    }
    props.onDone(withEvaluationNote(DIALOG_TEXT.saved, result.value.evaluation));
  }

  const busy = submit.busy || controller.busy;
  const readOnly = !canConfigure;
  const leadingFields = (
    <>
      <Field
        label={TEXT.sourceFilePath}
        name="sourceFilePath"
        error={errors.sourceFilePath}
        help={{ help: TEXT.sourceFilePathHint }}
      >
        {(control) => (
          <input
            {...control}
            value={sourceFilePath}
            readOnly={readOnly}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setSourceFilePath(event.target.value);
            }}
          />
        )}
      </Field>
      <p className="field-note muted" data-testid="equipment-file-path-guide">
        {TEXT.sourceFilePathGuide}
      </p>
      <Field
        label={TEXT.interval}
        name="intervalMinutes"
        error={errors.intervalMinutes}
        help={{ help: TEXT.intervalHint }}
      >
        {(control) => (
          <select
            {...control}
            value={interval}
            disabled={readOnly}
            onChange={(event) => {
              setInterval(event.target.value);
            }}
          >
            <option value="">{TEXT.intervalDefaultOption}</option>
            {EQUIPMENT_INTERVAL_MINUTES_OPTIONS.map((minutes) => (
              <option key={minutes} value={String(minutes)}>
                {TEXT.intervalOption(minutes)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="field field-checkbox" data-field="autoIngestEnabled">
        <div className="field-label-row">
          <label>
            <input
              type="checkbox"
              checked={autoIngestEnabled}
              disabled={readOnly}
              data-testid="connection-auto-ingest"
              onChange={(event) => {
                setAutoIngestEnabled(event.target.checked);
              }}
            />
            {DIALOG_TEXT.autoIngest}
          </label>
          <HelpHint name={DIALOG_TEXT.autoIngest} help={DIALOG_TEXT.autoIngestHelp} />
        </div>
      </div>
    </>
  );

  return (
    <form
      className="inline-form"
      noValidate
      aria-label={DIALOG_TEXT.openLabel(equipment.name)}
      data-testid="connection-settings"
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <p data-testid="connection-settings-target">
        {DIALOG_TEXT.target}: {TEXT.typeLabels[equipment.equipmentType]}・{equipment.name}（
        {equipment.equipmentId}）
      </p>
      {canConfigure ? null : <PermissionNotice message={TEXT.connection.readOnly} />}
      <EquipmentConnectionSection
        controller={controller}
        equipmentId={equipment.equipmentId}
        canConfigure={canConfigure}
        canRun={canRun}
        loadFailed={ingestion.error !== undefined}
        copyCandidates={copyCandidates}
        leadingFields={leadingFields}
      />
      {partialMessage === undefined ? null : (
        <p role="status" className="form-error" data-testid="equipment-partial">
          {partialMessage}
        </p>
      )}
      <FormError message={submit.formMessage} />
      <div className="form-actions">
        {canConfigure ? (
          <button type="submit" disabled={busy || !controller.ready}>
            {busy ? MESSAGES.form.saving : DIALOG_TEXT.save}
          </button>
        ) : null}
        <button type="button" className="button-secondary" onClick={props.onCancel}>
          {canConfigure ? MESSAGES.form.cancel : MESSAGES.form.close}
        </button>
      </div>
    </form>
  );
}
