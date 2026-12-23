/**
 * 連携先の設定のダイアログ（SC-11 の「農業情報基盤への連携」から開く。UC-15。ADR-0024）。
 * 項目は、1 行に 1 項目で縦に並べる。接続先の URL は、設定済みなら入力欄に表示する（伏字にしない）。変更して保存すると、上書きする。変更しなければ、送らない（保存済みの接続先を保つ）。空にして保存しても、保存済みの接続先を保つ。
 * テナント名・コンテキストのURL・有効／無効を設定する。保存に成功したら、ダイアログを閉じる（結果は、呼び出し側のページに示す）。接続の確認は、読み取りだけを行い、成功か、理由だけを示す。
 */

import { useCallback, useEffect, useState, type ReactNode, type SyntheticEvent } from 'react';
import type { ZodType } from 'zod';
import {
  FederationContextUrlSchema,
  FederationEndpointInputSchema,
  FederationTenantSchema,
  type FederationSettingsResponse,
} from '@smart-farm/shared/schemas/federation-connection';
import {
  getFederationSettings,
  testFederation,
  updateFederationSettings,
} from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { usePermission } from '../hooks/use-permission.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { Field, FormError } from './form-controls.tsx';
import { formatDateTimeJst } from './format.ts';
import { Modal } from './modal.tsx';
import { ErrorView, LoadingView } from './state-views.tsx';
import { ResultNotice } from './result-notice.tsx';

const TEXT = MESSAGES.ingestion.federationSettings;
/** 設定の読み直しの間隔（ミリ秒）。設定は、まれにしか変わらないため、画面の更新（約 10 秒）より、長くする。 */
const SETTINGS_REFRESH_MS = 60_000;

export interface OperationResult {
  readonly ok: boolean;
  readonly text: string;
}

/** 検証の最初のメッセージ（正しければ undefined）。 */
function issueOf(schema: ZodType, value: unknown): string | undefined {
  const result = schema.safeParse(value);
  return result.success ? undefined : result.error.issues[0]?.message;
}

/** サーバーの設定の内容を表す文字列（入力欄の初期値になる項目）。同じなら、設定は変わっていない。 */
function settingsToken(data: FederationSettingsResponse): string {
  return `${data.endpoint.url ?? ''}|${data.settings.tenant}|${data.settings.contextUrl}|${String(data.settings.enabled)}`;
}

function SettingsForm(props: {
  /** 入力欄の初期値にした設定（フォームを作った時点のもの）。 */
  readonly data: FederationSettingsResponse;
  /** 読み直した最新の設定。`data` と違い、入力が初期値のままなら、自動で入れ替える。 */
  readonly latest: FederationSettingsResponse;
  /** 最新の設定を、入力欄に読み込む（入力中の内容は破棄する）。 */
  readonly onLoadLatest: () => void;
  /** 保存に成功したとき（ダイアログを閉じて、結果をページに示す）。 */
  readonly onSaved: (result: OperationResult) => void;
  /** 保存の後に、設定を読み直す。 */
  readonly reload: () => void;
}): ReactNode {
  const { data } = props;
  const { api } = useAuth();
  const canConfigure = usePermission('ingestion:configure');
  const canRun = usePermission('ingestion:run');
  const submit = useSubmit();
  const [tenant, setTenant] = useState(data.settings.tenant);
  const [contextUrl, setContextUrl] = useState(data.settings.contextUrl);
  const [enabled, setEnabled] = useState(data.settings.enabled);
  const [endpoint, setEndpoint] = useState(data.endpoint.url ?? '');
  const edited =
    endpoint !== (data.endpoint.url ?? '') ||
    tenant !== data.settings.tenant ||
    contextUrl !== data.settings.contextUrl ||
    enabled !== data.settings.enabled;
  const serverChanged = settingsToken(props.latest) !== settingsToken(data);
  const { onLoadLatest } = props;
  useEffect(() => {
    // 編集していなければ、入力を失わないので、通知なしで最新の設定に合わせる
    if (serverChanged && !edited) {
      onLoadLatest();
    }
  }, [serverChanged, edited, onLoadLatest]);
  const [clientErrors, setClientErrors] = useState<Readonly<Record<string, string>>>({});
  const [tested, setTested] = useState<OperationResult | undefined>(undefined);
  const errors = {
    ...clientErrors,
    ...Object.fromEntries(
      Object.entries(submit.fieldErrors).map(([name, message]) => [
        name.replace(/^settings\./, ''),
        message,
      ]),
    ),
  };

  async function handleSave(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    const trimmedEndpoint = endpoint.trim();
    const found: Record<string, string> = {};
    const endpointIssue =
      trimmedEndpoint === '' ? undefined : issueOf(FederationEndpointInputSchema, trimmedEndpoint);
    if (endpointIssue !== undefined) {
      found.endpoint = endpointIssue;
    }
    const tenantIssue = issueOf(FederationTenantSchema, tenant);
    if (tenantIssue !== undefined) {
      found.tenant = tenantIssue;
    }
    const contextIssue = issueOf(FederationContextUrlSchema, contextUrl);
    if (contextIssue !== undefined) {
      found.contextUrl = contextIssue;
    }
    setClientErrors(found);
    if (Object.keys(found).length > 0) {
      return;
    }
    const result = await submit.run(() =>
      updateFederationSettings(api, {
        settings: { tenant, contextUrl: contextUrl.trim(), enabled },
        // 変えていない接続先は、送らない（変更履歴に、更新として残さない）
        ...(trimmedEndpoint === '' || trimmedEndpoint === (data.endpoint.url ?? '')
          ? {}
          : { endpoint: trimmedEndpoint }),
      }),
    );
    if (result.ok) {
      props.reload();
      props.onSaved({ ok: true, text: TEXT.saved });
    }
  }

  async function handleTest(): Promise<void> {
    setTested(undefined);
    const result = await submit.run(() => testFederation(api));
    if (result.ok) {
      setTested({ ok: result.value.ok, text: result.value.message });
    }
  }

  const status = data.endpoint.configured
    ? data.endpoint.updatedAt === undefined
      ? TEXT.endpointConfigured
      : TEXT.endpointUpdatedAt(formatDateTimeJst(data.endpoint.updatedAt))
    : TEXT.endpointNotConfigured;

  return (
    <form
      noValidate
      aria-label={TEXT.heading}
      onSubmit={(event) => {
        void handleSave(event);
      }}
    >
      {data.mode === 'mock' ? (
        <p className="muted" data-testid="federation-mock-note">
          {TEXT.mockNote}
        </p>
      ) : null}
      {serverChanged && edited ? (
        <div role="status" className="state-view" data-testid="federation-settings-stale">
          <p>{TEXT.stale}</p>
          <button type="button" className="button-secondary" onClick={onLoadLatest}>
            {TEXT.loadLatest}
          </button>
        </div>
      ) : null}
      <p data-testid="federation-endpoint-status">
        {TEXT.endpointStatus}: {status}
      </p>
      <div className="form-stack">
        <Field
          label={TEXT.endpoint}
          name="endpoint"
          error={errors.endpoint}
          hint={TEXT.endpointHint}
        >
          {(control) => (
            <input
              {...control}
              value={endpoint}
              readOnly={!canConfigure}
              autoComplete="off"
              inputMode="url"
              onChange={(event) => {
                setEndpoint(event.target.value);
              }}
            />
          )}
        </Field>
        <Field label={TEXT.tenant} name="tenant" error={errors.tenant} hint={TEXT.tenantHint}>
          {(control) => (
            <input
              {...control}
              value={tenant}
              readOnly={!canConfigure}
              autoComplete="off"
              onChange={(event) => {
                setTenant(event.target.value);
              }}
            />
          )}
        </Field>
        <Field
          label={TEXT.contextUrl}
          name="contextUrl"
          error={errors.contextUrl}
          hint={TEXT.contextUrlHint}
        >
          {(control) => (
            <input
              {...control}
              value={contextUrl}
              readOnly={!canConfigure}
              autoComplete="off"
              onChange={(event) => {
                setContextUrl(event.target.value);
              }}
            />
          )}
        </Field>
        <div className="field field-checkbox" data-field="enabled">
          <label>
            <input
              type="checkbox"
              checked={enabled}
              disabled={!canConfigure}
              onChange={(event) => {
                setEnabled(event.target.checked);
              }}
            />
            {TEXT.enabled}
          </label>
          <p className="field-hint">{TEXT.enabledHint}</p>
          {errors.enabled === undefined ? null : <p className="field-error">{errors.enabled}</p>}
        </div>
      </div>
      <FormError message={submit.formMessage} />
      {canConfigure || canRun ? (
        <div className="form-actions">
          {canConfigure ? (
            <button type="submit" disabled={submit.busy}>
              {submit.busy ? TEXT.saving : TEXT.save}
            </button>
          ) : null}
          {canRun ? (
            <button
              type="button"
              className="button-secondary"
              disabled={submit.busy}
              onClick={() => {
                void handleTest();
              }}
            >
              {submit.busy ? TEXT.testing : TEXT.test}
            </button>
          ) : null}
        </div>
      ) : null}
      <ResultNotice message={tested?.text} ok={tested?.ok} testId="federation-test-result" />
    </form>
  );
}

/** 連携先の設定のダイアログ。 */
export function FederationSettingsDialog(props: {
  readonly onClose: () => void;
  /** 保存に成功したとき（呼び出し側が、ダイアログを閉じて、結果を示す）。 */
  readonly onSaved: (result: OperationResult) => void;
}): ReactNode {
  const { api } = useAuth();
  const fetchSettings = useCallback(() => getFederationSettings(api), [api]);
  const settings = usePolling(fetchSettings, { intervalMs: SETTINGS_REFRESH_MS });
  // フォームに入力欄の初期値として渡している設定と、作り直しの回数（入力を消すのは、利用者が選んだときだけ）
  const [applied, setApplied] = useState<{
    readonly data: FederationSettingsResponse;
    readonly generation: number;
  }>();
  const latest = settings.data;
  const loadLatest = useCallback(() => {
    if (latest !== undefined) {
      setApplied((current) => ({ data: latest, generation: (current?.generation ?? 0) + 1 }));
    }
  }, [latest]);
  if (applied === undefined && latest !== undefined) {
    // 最初に読み込んだ設定を、入力欄の初期値にする（以降の読み直しでは、入れ替えない）
    setApplied({ data: latest, generation: 0 });
  }
  const shown = applied?.data;
  return (
    <Modal title={TEXT.heading} testId="federation-settings" onClose={props.onClose}>
      <p className="muted">{TEXT.lead}</p>
      {settings.error !== undefined ? (
        <ErrorView error={settings.error} onRetry={settings.reload} />
      ) : shown === undefined || latest === undefined ? (
        <LoadingView />
      ) : (
        // サーバーの設定が変わっても、編集中の入力は消さない（作り直すのは、編集していないときと、利用者が選んだときだけ）
        <SettingsForm
          key={applied?.generation ?? 0}
          data={shown}
          latest={latest}
          onLoadLatest={loadLatest}
          onSaved={props.onSaved}
          reload={settings.reload}
        />
      )}
    </Modal>
  );
}
