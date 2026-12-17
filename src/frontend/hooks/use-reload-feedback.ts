/**
 * 「最新の状況を読み込む」を押したときの、反応（読み込み中・完了の通知・失敗の通知）を扱うフック。
 * 押した時点の取得の回数（usePolling の version）を覚え、すべての取得が完了する（回数が変わる）まで、読み込み中にする。
 * 完了したら、読み込んだ時刻、または失敗を通知する。ダッシュボードの更新ボタンと同じ見え方にするため、
 * ボタンは `ReloadButton`、通知は `ResultNotice` で示す。
 */

import { useState } from 'react';
import { formatTimeSecondsJst } from '../components/format.ts';
import { MESSAGES } from '../i18n/messages.ts';

const TEXT = MESSAGES.ingestion;

/** 読み込みの対象（usePolling の戻り値のうち、必要な部分）。 */
export interface ReloadSource {
  readonly reload: () => void;
  readonly version: number;
  readonly error: Error | undefined;
  readonly refreshError: Error | undefined;
}

export interface ReloadNotice {
  readonly ok: boolean;
  readonly text: string;
}

export interface ReloadFeedback {
  readonly reloading: boolean;
  readonly notice: ReloadNotice | undefined;
  readonly onReload: () => void;
}

export function useReloadFeedback(sources: readonly ReloadSource[]): ReloadFeedback {
  /** 押したときの、各取得の回数（null: 読み込み中でない）。 */
  const [from, setFrom] = useState<readonly number[] | null>(null);
  const [notice, setNotice] = useState<ReloadNotice | undefined>(undefined);
  const finished =
    from !== null && sources.every((source, index) => source.version !== from[index]);
  const reloading = from !== null && !finished;

  // 読み込みが終わったら、その結果（時刻・失敗）を通知する（描画の中で、この画面の状態を更新する）
  if (finished) {
    setFrom(null);
    setNotice(
      sources.some((source) => source.error !== undefined || source.refreshError !== undefined)
        ? { ok: false, text: TEXT.reloadFailed }
        : { ok: true, text: TEXT.reloaded(formatTimeSecondsJst(new Date().toISOString())) },
    );
  }

  function onReload(): void {
    if (reloading) {
      return;
    }
    setNotice(undefined);
    setFrom(sources.map((source) => source.version));
    for (const source of sources) {
      source.reload();
    }
  }

  return { reloading, notice, onReload };
}
