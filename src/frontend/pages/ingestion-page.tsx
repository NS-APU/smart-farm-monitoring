/**
 * SC-11-1 取り込み状況（UC-15、UC-16。FR-1.4〜1.8）。取り込み元（ロボット・環境センサー）をタブで切り替える（選んだタブは、
 * URL のクエリ `source` に保つ。既定はロボット）。タブごとに、設備ごとの状況の表（自動取り込み・最終の実行・最後にデータが取れた日時・
 * 停止中）と、即時取得（設備の行は、その設備だけ。「すべての設備を即時取得」は、取り込み元全体。実行中は二重実行を防ぐ）。
 * 「最新の状況を読み込む」は、読み込み中の表示と、読み込んだ時刻（失敗したときはエラー）を通知する。
 * 接続・認証情報の入力と接続テストは、設備のダイアログ（SC-10）で行う。
 * 取り込みのログ（SC-11-2）・農業情報基盤連携（SC-11-3）は、別の画面（メニューの項目）。
 * 認証情報は、画面に表示しない。設定・実行の権限（ingestion:configure・ingestion:run）がなければ、参照のみ。
 * 設定の権限がある利用者は、ファイルのパスがある設備に、ブラウザから、取り込み用のファイルを置ける（「ファイルを置く」。
 * ダイアログは SourceFileDialog。置いたあとは、結果を通知し、「今すぐ取り込む」（即時取得と同じ処理）へ導く。自動では取り込まない）。
 * 取り込みの参照権限（ingestion:read）がない利用者（一般）は、この画面を使えない（取り込みのログへ移す）。
 * 分割前の URL に、取り込みのログの絞り込みの条件（equipment・result・from・to）が付いていたら、取り込みのログへ、条件ごと移す。
 */

import { useCallback, useState, type ReactNode } from 'react';
import { type IngestionSourceStatus } from '@smart-farm/shared/schemas/ingestion';
import { runIngestion, getIngestionSettings } from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { EquipmentIngestionTable } from '../components/equipment-ingestion-table.tsx';
import { FormError, PermissionNotice } from '../components/form-controls.tsx';
import { formatDateTimeJst, formatTimeSecondsJst } from '../components/format.ts';
import { Icon } from '../components/icon.tsx';
import { SourceFileDialog } from '../components/source-file-dialog.tsx';
import { ErrorView, LoadingView } from '../components/state-views.tsx';
import { Tabs } from '../components/tabs.tsx';
import { notifyUnreadChanged } from '../components/unread-events.ts';
import { usePermission } from '../hooks/use-permission.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS } from '../router/paths.ts';
import { ResultNotice } from '../components/result-notice.tsx';

import { Redirect } from '../router/redirect.tsx';
import { navigate, useLocation } from '../router/router.tsx';
import { sourceName } from '../lib/ingestion-source-name.ts';

const TEXT = MESSAGES.ingestion;
/** 分割前の URL に付いていた、取り込みのログの絞り込みの条件（URL のクエリ）。 */
const LOG_CONDITION_NAMES = ['equipment', 'result', 'from', 'to'];

/** 取り込み元の既定（タブの選択が URL にないとき）。 */
const DEFAULT_SOURCE_ID = 'robot';
/** 取り込み元のタブを保つ URL のクエリ。 */
const SOURCE_QUERY = 'source';

/** 操作（即時取得）の結果の表示。設定の保存で、カードが作り直されても、残す。 */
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
  /** 即時取得の後に、画面の表示を更新する。 */
  readonly onChanged: () => void;
}

function SourceCard(props: SourceCardProps): ReactNode {
  const { source } = props;
  const { api } = useAuth();
  const submit = useSubmit();
  /** 実行中の即時取得（'all': 取り込み元全体。設備の ID: その設備だけ。実行中の表示を、その操作のボタンだけに出す）。 */
  const [operation, setOperation] = useState<string | undefined>(undefined);
  /** 「ファイルを置く」のダイアログを開いている設備。 */
  const [placing, setPlacing] = useState<
    { readonly equipmentId: string; readonly name: string; readonly path: string } | undefined
  >(undefined);
  /** ファイルを置いた結果の通知（置いた設備の名前などの文。「今すぐ取り込む」で、取り込みへ導く）。 */
  const [placedMessage, setPlacedMessage] = useState<string | undefined>(undefined);
  const { result, onResult: setResult } = props;
  const locked = submit.busy || source.isRunning;

  function handlePlaceFile(equipmentId: string): void {
    const target = source.equipment.find((item) => item.equipmentId === equipmentId);
    if (target?.sourceFilePath === undefined) {
      return;
    }
    setResult(undefined);
    setPlacedMessage(undefined);
    setPlacing({ equipmentId, name: target.name, path: target.sourceFilePath });
  }

  /** 即時取得。設備を指定すると、その設備だけ。指定しなければ、取り込み元全体。 */
  async function handleRun(equipmentId?: string): Promise<void> {
    const target =
      equipmentId === undefined
        ? undefined
        : source.equipment.find((item) => item.equipmentId === equipmentId);
    setResult(undefined);
    setPlacedMessage(undefined);
    setOperation(equipmentId ?? 'all');
    const ran = await submit.run(() => runIngestion(api, source.sourceId, equipmentId));
    setOperation(undefined);
    if (ran.ok) {
      setResult({
        ok: ran.value.result !== 'FAILURE',
        text: `${target === undefined ? TEXT.runDone : TEXT.runEquipmentDone(target.name)}（${TEXT.runResultLabels[ran.value.result]}）: ${TEXT.runSummary(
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
      </div>
      <EquipmentIngestionTable
        source={source}
        sourceLabel={sourceName(source.sourceId)}
        canRun={props.canRun}
        locked={locked}
        runningId={operation === undefined || operation === 'all' ? undefined : operation}
        now={new Date()}
        onRun={(equipmentId) => {
          void handleRun(equipmentId);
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
      <div aria-label={`${sourceName(source.sourceId)}の操作`} role="group">
        <p className="muted" data-testid={`interval-moved-${source.sourceId}`}>
          {TEXT.intervalMoved}
        </p>
        <FormError message={submit.formMessage} />
        {props.canRun ? (
          <div className="form-actions">
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                void handleRun();
              }}
            >
              {operation === 'all' || source.isRunning ? TEXT.running : TEXT.runAll}
            </button>
          </div>
        ) : null}
        <ResultNotice message={result?.text} ok={result?.ok} testId={`result-${source.sourceId}`} />
      </div>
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
  const { pathname, search } = useLocation();
  const [results, setResults] = useState<Readonly<Record<string, OperationResult | undefined>>>({});
  const canConfigure = usePermission('ingestion:configure');
  const canRun = usePermission('ingestion:run');
  // 取得した時刻も持つ（「最新の状況を読み込みました」の時刻）
  const fetchSettings = useCallback(async () => {
    const loaded = await getIngestionSettings(api);
    return { ...loaded, loadedAt: new Date().toISOString() };
  }, [api]);
  const settings = usePolling(fetchSettings);
  const { reload: reloadSettings, version, data, error, refreshError } = settings;
  /** 「最新の状況を読み込む」を押したときの、取得の回数（これが変わったら、読み込みが終わった）。 */
  const [reloadFrom, setReloadFrom] = useState<number | null>(null);
  const reloading = reloadFrom !== null && reloadFrom === version;
  const [reloadNotice, setReloadNotice] = useState<OperationResult | undefined>(undefined);

  // 読み込みが終わったら、その結果（時刻・失敗）を通知する（描画の中で、この画面の状態を更新する）
  if (reloadFrom !== null && reloadFrom !== version) {
    setReloadFrom(null);
    setReloadNotice(
      error !== undefined || refreshError !== undefined || data === undefined
        ? { ok: false, text: TEXT.reloadFailed }
        : { ok: true, text: TEXT.reloaded(formatTimeSecondsJst(data.loadedAt)) },
    );
  }

  function handleReload(): void {
    if (reloading) {
      return;
    }
    setReloadNotice(undefined);
    setReloadFrom(version);
    reloadSettings();
  }

  const sources = data?.sources ?? [];
  const requested = search.get(SOURCE_QUERY);
  const selected =
    sources.find((source) => source.sourceId === requested) ??
    sources.find((source) => source.sourceId === DEFAULT_SOURCE_ID) ??
    sources[0];

  function handleSelectSource(sourceId: string): void {
    const next = new URLSearchParams(search);
    next.set(SOURCE_QUERY, sourceId);
    navigate(`${pathname}?${next.toString()}`, { replace: true });
  }

  return (
    <div className="ingestion-page">
      <div className="page-head">
        <h1>{TEXT.statusTitle}</h1>
        <p className="page-meta">
          <button
            type="button"
            className="refresh-button"
            aria-disabled={reloading}
            aria-busy={reloading}
            data-testid="ingestion-reload"
            onClick={handleReload}
          >
            <Icon name="refresh" size={16} />
            {reloading ? TEXT.reloading : TEXT.reload}
          </button>
        </p>
      </div>
      <ResultNotice
        message={reloadNotice?.text}
        ok={reloadNotice?.ok}
        testId="ingestion-reload-result"
      />
      <p className="muted">{TEXT.lead}</p>
      <p className="muted" data-testid="ingestion-connection-lead">
        <strong>{TEXT.connectionHeading}</strong> {TEXT.connectionLead}
      </p>
      {canConfigure || canRun ? null : <PermissionNotice message={TEXT.readOnly} />}

      <h2>{TEXT.sources}</h2>
      {error !== undefined ? (
        <ErrorView error={error} onRetry={reloadSettings} />
      ) : selected === undefined ? (
        <LoadingView />
      ) : (
        <Tabs
          tabs={sources.map((source) => ({
            id: source.sourceId,
            label: sourceName(source.sourceId),
          }))}
          selectedId={selected.sourceId}
          onSelect={handleSelectSource}
          label={TEXT.sourceTabs}
          idPrefix="source"
        >
          <SourceCard
            key={selected.sourceId}
            source={selected}
            result={results[selected.sourceId]}
            onResult={(result) => {
              setResults((current) => ({ ...current, [selected.sourceId]: result }));
            }}
            canConfigure={canConfigure}
            canRun={canRun}
            onChanged={reloadSettings}
          />
        </Tabs>
      )}
    </div>
  );
}
