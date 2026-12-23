/**
 * 一覧の管理画面（編集・削除のダイアログと、結果のメッセージ）の状態。
 * 編集・削除の対象を選ぶときは、前の結果のメッセージを消す。保存が済んだら、編集を閉じて、結果のメッセージを示す。
 * 登録（adding）など、画面ごとに違うダイアログの状態は、各画面で持つ（それを開くときは、clearNotice を呼ぶ）。
 */

import { useCallback, useState } from 'react';

export interface CrudNotice<Item> {
  /** 編集中の対象（なければ undefined）。 */
  readonly editing: Item | undefined;
  /** 削除の確認中の対象（なければ undefined）。 */
  readonly deleting: Item | undefined;
  /** 結果のメッセージ（なければ undefined）。 */
  readonly notice: string | undefined;
  /** 編集を始める（結果のメッセージを消す）。 */
  readonly edit: (item: Item) => void;
  /** 削除の確認を始める（結果のメッセージを消す）。 */
  readonly remove: (item: Item) => void;
  readonly closeEditing: () => void;
  readonly closeDeleting: () => void;
  /** 保存が済んだとき: 編集を閉じて、結果のメッセージを設定する。 */
  readonly finish: (message: string) => void;
  readonly setNotice: (message: string | undefined) => void;
  readonly clearNotice: () => void;
}

export function useCrudNotice<Item>(): CrudNotice<Item> {
  const [editing, setEditing] = useState<Item | undefined>(undefined);
  const [deleting, setDeleting] = useState<Item | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);

  const clearNotice = useCallback(() => {
    setNotice(undefined);
  }, []);
  const edit = useCallback((item: Item) => {
    setNotice(undefined);
    setEditing(item);
  }, []);
  const remove = useCallback((item: Item) => {
    setNotice(undefined);
    setDeleting(item);
  }, []);
  const closeEditing = useCallback(() => {
    setEditing(undefined);
  }, []);
  const closeDeleting = useCallback(() => {
    setDeleting(undefined);
  }, []);
  const finish = useCallback((message: string) => {
    setEditing(undefined);
    setNotice(message);
  }, []);

  return {
    editing,
    deleting,
    notice,
    edit,
    remove,
    closeEditing,
    closeDeleting,
    finish,
    setNotice,
    clearNotice,
  };
}
