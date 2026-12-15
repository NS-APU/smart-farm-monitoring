/**
 * SC-11-1 取り込み状況（UC-15、UC-16。FR-1.4〜1.8）。取り込み元ごとの有効／無効の設定、即時取得（実行中は二重実行を防ぐ）、
 * 設備ごとの接続と状況の表（接続先・認証情報の状態・最後にデータが取れた日時・停止中・設備だけの接続テスト）、
 * 解釈に使っている仕様の版と状態。接続・認証情報の入力は、設備のダイアログ（SC-10）で行う。
 * 取り込みのログ（SC-11-2）・農業情報基盤連携（SC-11-3）は、別の画面（メニューの項目）。
 * 認証情報は、画面に表示しない。設定・実行の権限（ingestion:configure・ingestion:run）がなければ、参照のみ。
 * 設定の権限がある利用者は、ファイルのパスがある設備に、ブラウザから、取り込み用のファイルを置ける（「ファイルを置く」。
 * ダイアログは SourceFileDialog。置いたあとは、結果を通知し、「今すぐ取り込む」（即時取得と同じ処理）へ導く。自動では取り込まない）。
 * 取り込みの参照権限（ingestion:read）がない利用者（一般）は、この画面を使えない（取り込みのログへ移す）。
 * 分割前の URL に、取り込みのログの絞り込みの条件（equipment・result・from・to）が付いていたら、取り込みのログへ、条件ごと移す。
 */

import { useCallback, useState, type ReactNode, type SyntheticEvent } from 'react';
import { type IngestionSourceStatus } from '@smart-farm/shared/schemas/ingestion';
import {
  runIngestion,
  testEquipmentConnection,
  updateIngestionSettings,
  getIngestionSettings,
} from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import {
  EquipmentIngestionTable,
  type EquipmentTestResult,
} from '../components/equipment-ingestion-table.tsx';
import { FormError, PermissionNotice } from '../components/form-controls.tsx';
import { formatDateTimeJst } from '../components/format.ts';
import { SourceFileDialog } from '../components/source-file-dialog.tsx';
import { ErrorView, LoadingView } from '../components/state-views.tsx';
import { notifyUnreadChanged } from '../components/unread-events.ts';
import { usePermission } from '../hooks/use-permission.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS } from '../router/paths.ts';
import { ResultNotice } from '../components/result-notice.tsx';

import { Redirect } from '../router/redirect.tsx';
import { useLocation } from '../router/router.tsx';
import { sourceName } from '../lib/ingestion-source-name.ts';

const TEXT = MESSAGES.ingestion;
/** 分割前の URL に付いていた、取り込みのログの絞り込みの条件（URL のクエリ）。 */
const LOG_CONDITION_NAMES = ['equipment', 'result', 'from', 'to'];

/** 操作（保存・即時取得）の結果の表示。設定の保存で、カードが作り直されても、残す。 */
interface OperationResult {
  readonly ok: boolean;
  readonly text: string;
}

interface SourceCardProps {
  readonly source: IngestionSourceStatus;
  readonly result: OperationResult | undefined;
  readonly onResult: (result: OperationResult | undefined) => void;
  readonly canConfigure: boolean;
  readonly canRun: boolean;
  /** 設備のダイアログ（SC-10）へのリンクを出す（設備を変更する権限がある）。 */
  readonly canOpenEquipment: boolean;
  /** 設定の保存・即時取得の後に、画面の表示を更新する。 */
  readonly onChanged: () => void;
}

function SourceCard(props: SourceCardProps): ReactNode {
  const { source } = props;
  const { api } = useAuth();
  const submit = useSubmit();
  /** 実行中の操作（実行中の表示を、その操作のボタンだけに出す）。 */
  const [operation, setOperation] = useState<'run' | undefined>(undefined);
  /** 接続テストを実行している設備と、設備ごとの接続テストの結果。 */
  const [testingId, setTestingId] = useState<string | undefined>(undefined);
  const [testResults, setTestResults] = useState<
    Readonly<Record<string, EquipmentTestResult | undefined>>
  >({});
  const [isEnabled, setIsEnabled] = useState(source.isEnabled);
  /** 「ファイルを置く」のダイアログを開いている設備。 */
  const [placing, setPlacing] = useState<
    { readonly equipmentId: string; readonly name: string; readonly path: string } | undefined
  >(undefined);
  /** ファイルを置いた結果の通知（置いた設備の名前などの文。「今すぐ取り込む」で、取り込みへ導く）。 */
  const [placedMessage, setPlacedMessage] = useState<string | undefined>(undefined);
  const { result, onResult: setResult } = props;
  const locked = submit.busy || source.isRunning;

  async function handleSave(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    setResult(undefined);
    // 接続は、設備ごとに設定する（この画面では送らない。取り込み元ごとの設定は、有効／無効だけ）
    const saved = await submit.run(() =>
      updateIngestionSettings(api, { sources: [{ sourceId: source.sourceId, isEnabled }] }),
    );
    if (saved.ok) {
      setResult({ ok: true, text: TEXT.saved });
      props.onChanged();
    }
  }

  async function handleTestEquipment(equipmentId: string): Promise<void> {
    setResult(undefined);
    setTestingId(equipmentId);
    const tested = await submit.run(() => testEquipmentConnection(api, equipmentId));
    setTestingId(undefined);
    if (tested.ok) {
      setTestResults((current) => ({
        ...current,
        [equipmentId]: { ok: tested.value.ok, text: tested.value.message },
      }));
    }
  }

  function handlePlaceFile(equipmentId: string): void {
    const target = source.equipment.find((item) => item.equipmentId === equipmentId);
    if (target?.sourceFilePath === undefined) {
      return;
    }
    setResult(undefined);
    setPlacedMessage(undefined);
    setPlacing({ equipmentId, name: target.name, path: target.sourceFilePath });
  }

  async function handleRun(): Promise<void> {
    setResult(undefined);
    setPlacedMessage(undefined);
    setOperation('run');
    const ran = await submit.run(() => runIngestion(api, source.sourceId));
    setOperation(undefined);
    if (ran.ok) {
      setResult({
        ok: ran.value.result !== 'FAILURE',
        text: `${TEXT.runDone}（${TEXT.runResultLabels[ran.value.result]}）: ${TEXT.runSummary(
          ran.value.filesProcessed,
          ran.value.recordCount,
          ran.value.rejectedCount,
          ran.value.deletedEquipmentCount,
        )}`,
      });
    }
    // 取り込みの失敗・取り込み後の評価で、通知が作られることがある
    notifyUnreadChanged();
    props.onChanged();
  }

  return (
    <section
      className="panel source-card"
      aria-labelledby={`source-${source.sourceId}`}
      data-testid={`source-${source.sourceId}`}
    >
      <div className="panel-head">
        <h3 id={`source-${source.sourceId}`}>{sourceName(source.sourceId)}</h3>
        {source.isRunning ? <span className="tag tag-changed">{TEXT.isRunning}</span> : null}
        <span className="tag">
          {TEXT.profile}: {source.formatProfile.versionLabel}（
          {TEXT.profileStatus[source.formatProfile.status]}）
        </span>
      </div>
      <dl className="source-meta">
        <div>
          <dt>{TEXT.lastStarted}</dt>
          <dd data-testid={`last-started-${source.sourceId}`}>
            {source.lastStartedAt === null
              ? TEXT.neverRun
              : formatDateTimeJst(source.lastStartedAt)}
          </dd>
        </div>
      </dl>
      <EquipmentIngestionTable
        source={source}
        sourceLabel={sourceName(source.sourceId)}
        canRun={props.canRun}
        canOpenEquipment={props.canOpenEquipment}
        locked={locked}
        testingId={testingId}
        results={testResults}
        now={new Date()}
        onTest={(equipmentId) => {
          void handleTestEquipment(equipmentId);
        }}
        canPlaceFile={props.canConfigure}
        onPlaceFile={handlePlaceFile}
      />
      {placedMessage === undefined ? null : (
        <div className="source-file-placed" data-testid={`source-file-placed-${source.sourceId}`}>
          <ResultNotice message={placedMessage} testId={`source-file-result-${source.sourceId}`} />
          <p className="muted">{TEXT.sourceFile.afterPlaced}</p>
          {props.canRun ? (
            <p>
              <button
                type="button"
                className="button-secondary"
                disabled={locked}
                onClick={() => {
                  void handleRun();
                }}
              >
                {TEXT.sourceFile.runNow}
              </button>{' '}
              <span className="muted">{TEXT.sourceFile.afterPlacedRunNote}</span>
            </p>
          ) : null}
        </div>
      )}
      {placing === undefined ? null : (
        <SourceFileDialog
          equipmentId={placing.equipmentId}
          equipmentName={placing.name}
          sourceFilePath={placing.path}
          onClose={() => {
            setPlacing(undefined);
          }}
          onPlaced={(placed) => {
            setPlacedMessage(
              TEXT.sourceFile.done(
                placing.name,
                placed.observedAt === undefined ? undefined : formatDateTimeJst(placed.observedAt),
                placed.warnings.length,
              ),
            );
            setPlacing(undefined);
          }}
        />
      )}
      <form
        noValidate
        aria-label={`${sourceName(source.sourceId)}の設定`}
        onSubmit={(event) => {
          void handleSave(event);
        }}
      >
        <div className="form-grid">
          <p className="muted" data-testid={`interval-moved-${source.sourceId}`}>
            {TEXT.intervalMoved}
          </p>
          <div className="field field-checkbox">
            <label>
              <input
                type="checkbox"
                checked={isEnabled}
                disabled={!props.canConfigure}
                aria-describedby={`enabled-impact-${source.sourceId}`}
                onChange={(event) => {
                  setIsEnabled(event.target.checked);
                }}
              />
              {TEXT.enabled}
            </label>
            <p
              id={`enabled-impact-${source.sourceId}`}
              className="field-hint"
              data-testid={`enabled-impact-${source.sourceId}`}
            >
              {TEXT.enabledImpact}
            </p>
          </div>
        </div>
        <FormError message={submit.formMessage} />
        {props.canConfigure || props.canRun ? (
          <div className="form-actions">
            {props.canConfigure ? (
              <button type="submit" disabled={locked}>
                {TEXT.save}
              </button>
            ) : null}
            {props.canRun ? (
              <button
                type="button"
                disabled={locked}
                onClick={() => {
                  void handleRun();
                }}
              >
                {operation === 'run' || source.isRunning ? TEXT.running : TEXT.run}
              </button>
            ) : null}
          </div>
        ) : null}
        <ResultNotice message={result?.text} ok={result?.ok} testId={`result-${source.sourceId}`} />
      </form>
    </section>
  );
}

export function IngestionPage(): ReactNode {
  const canRead = usePermission('ingestion:read');
  const { search } = useLocation();
  const hasLogCondition = LOG_CONDITION_NAMES.some((name) => search.has(name));
  if (!canRead || hasLogCondition) {
    const query = search.size > 0 ? `?${search.toString()}` : '';
    return <Redirect to={`${PATHS.settingsIngestionLogs}${query}`} />;
  }
  return <IngestionStatusContent />;
}

function IngestionStatusContent(): ReactNode {
  const { api } = useAuth();
  const [results, setResults] = useState<Readonly<Record<string, OperationResult | undefined>>>({});
  const canConfigure = usePermission('ingestion:configure');
  const canRun = usePermission('ingestion:run');
  const canOpenEquipment = usePermission('equipment:manage');
  const fetchSettings = useCallback(() => getIngestionSettings(api), [api]);
  const settings = usePolling(fetchSettings);
  const { reload: reloadSettings } = settings;

  return (
    <div className="ingestion-page">
      <div className="page-head">
        <h1>{TEXT.statusTitle}</h1>
        <p className="page-meta">
          <button type="button" className="button-secondary" onClick={reloadSettings}>
            {TEXT.reload}
          </button>
        </p>
      </div>
      <p className="muted">{TEXT.lead}</p>
      <p className="muted" data-testid="ingestion-connection-lead">
        <strong>{TEXT.connectionHeading}</strong> {TEXT.connectionLead}
      </p>
      {canConfigure || canRun ? null : <PermissionNotice message={TEXT.readOnly} />}

      <h2>{TEXT.sources}</h2>
      {settings.error !== undefined ? (
        <ErrorView error={settings.error} onRetry={settings.reload} />
      ) : settings.data === undefined ? (
        <LoadingView />
      ) : (
        settings.data.sources.map((source) => (
          <SourceCard
            key={`${source.sourceId}|${String(source.isEnabled)}`}
            source={source}
            result={results[source.sourceId]}
            onResult={(result) => {
              setResults((current) => ({ ...current, [source.sourceId]: result }));
            }}
            canConfigure={canConfigure}
            canRun={canRun}
            canOpenEquipment={canOpenEquipment}
            onChanged={reloadSettings}
          />
        ))
      )}
    </div>
  );
}
