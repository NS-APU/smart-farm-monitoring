/**
 * FileSourcePort の契約テスト（ファイルサーバーのアダプタ（HTTP）に適用する。V-128）。
 * アダプタごとに、ファイルの用意・停止の再現を行う `ContractSubject` を渡す。
 * 契約: 一覧は更新日時の古い順（同時刻は名前の順）／ファイルの内容は UTF-8 のテキスト／大きさ（バイト）を返す／
 * 取得サイズの上限（アダプタの構築時の設定）を超える内容は TOO_LARGE／存在しないファイル・不正な識別子・停止中は FileSourceUnavailableError。接続テストは、設備ごと（`testEquipment`。ADR-0026）。
 * 応答しない接続先への呼び出し（接続テスト・一覧・読み取り）は、中止の信号（`signal`）で中止でき、OperationTimeoutError で失敗する
 * （進行中の通信は破棄され、接続が残らない）。すでに中止された信号では、接続先に要求しない。
 * アダプタによって、ファイルの識別子の形が違う（HTTP はファイルパス）ため、`fileIdOf` で、名前から識別子を求める。
 * まだ決まっていない契約（取り込み元の場所がない場合の一覧・接続の暗号化と認証・タイムアウト）は、Q-002 の確定後に追加する。
 */

import { describe, expect, it, vi } from 'vitest';
import {
  FileSourceFailure,
  FileSourceUnavailableError,
  type FileSourcePort,
} from '../../src/backend/application/ports/file-source-port.ts';
import { OperationTimeoutError } from '../../src/backend/application/with-timeout.ts';

export interface ContractSubject {
  readonly source: FileSourcePort;
  /** 取り込み元にファイルを用意する。modifiedAt は、更新日時。 */
  readonly putFile: (sourceId: string, name: string, content: string, modifiedAt: Date) => void;
  /** 接続できない状態にする。 */
  readonly setDown: () => void;
  /** 名前から、一覧に出るファイルの識別子を求める。省略は、名前そのもの。 */
  readonly fileIdOf?: (name: string) => string;
  /** 接続先が、要求を受けても応答しない状態にする。 */
  readonly setHang: () => void;
  /** 接続先との間に、開いたままの接続の数。 */
  readonly openConnections: () => number;
  /** 接続先が、これまでに受けた要求の数。 */
  readonly requestCount: () => number;
  /** 名前のファイルを持つ設備の ID（設備ごとの接続テストの対象）。 */
  readonly equipmentIdOf: (name: string) => string;
  /** アダプタに設定した、取得サイズの上限（バイト）。超える内容は、TOO_LARGE で失敗する。 */
  readonly maxFileBytes: number;
}

/** `fileIdOf` を省略したときの既定（名前そのものが識別子）。 */
const nameAsFileId = (name: string): string => name;

export function describeFileSourceContract(name: string, create: () => ContractSubject): void {
  describe(`FileSourcePort の契約（${name}）`, () => {
    const OLD = new Date('2026-10-09T01:00:00Z');
    const NEW = new Date('2026-10-09T02:00:00Z');

    it('一覧は、更新日時の古い順に、識別子・名前・更新日時・大きさ（バイト）を返す。同じ更新日時は名前の順', async () => {
      const { source, putFile, fileIdOf = nameAsFileId } = create();
      putFile('robot', 'new.json', '{"n":1}', NEW);
      putFile('robot', 'b.json', '{}', OLD);
      putFile('robot', 'a.json', '{}', OLD);

      const files = await source.listFiles('robot');

      expect(files.map((file) => file.fileId)).toEqual(
        ['a.json', 'b.json', 'new.json'].map((name) => fileIdOf(name)),
      );
      expect(files[2]).toMatchObject({ name: 'new.json', sizeBytes: 7 });
      expect(files[2]?.modifiedAt.getTime()).toBe(NEW.getTime());
    });

    it('ファイルの内容を、UTF-8 のテキストとして返す（日本語を含む）', async () => {
      const { source, putFile, fileIdOf = nameAsFileId } = create();
      putFile('robot', 'jp.json', '{"名前":"収穫ロボット"}', OLD);

      expect(await source.readFile('robot', fileIdOf('jp.json'))).toBe('{"名前":"収穫ロボット"}');
    });

    it('存在しないファイル・取り込み元の外へ出る識別子は、FileSourceUnavailableError で失敗する', async () => {
      const { source, putFile, fileIdOf = nameAsFileId } = create();
      putFile('robot', 'a.json', '{}', OLD);

      await expect(source.readFile('robot', fileIdOf('none.json'))).rejects.toBeInstanceOf(
        FileSourceUnavailableError,
      );
      await expect(source.readFile('robot', '../a.json')).rejects.toBeInstanceOf(
        FileSourceUnavailableError,
      );
      await expect(source.listFiles('../robot')).rejects.toBeInstanceOf(FileSourceUnavailableError);
    });

    it('停止中は、接続テスト・一覧・読み取りのすべてが、FileSourceUnavailableError で失敗する', async () => {
      const { source, putFile, setDown, fileIdOf = nameAsFileId, equipmentIdOf } = create();
      putFile('robot', 'a.json', '{}', OLD);

      setDown();

      await expect(source.testEquipment(equipmentIdOf('a.json'))).rejects.toBeInstanceOf(
        FileSourceUnavailableError,
      );
      await expect(source.listFiles('robot')).rejects.toBeInstanceOf(FileSourceUnavailableError);
      await expect(source.readFile('robot', fileIdOf('a.json'))).rejects.toBeInstanceOf(
        FileSourceUnavailableError,
      );
    });

    it('設備に接続とファイルがある場合、設備の接続テストは成功する', async () => {
      const { source, putFile, equipmentIdOf } = create();
      putFile('robot', 'a.json', '{}', OLD);

      await expect(source.testEquipment(equipmentIdOf('a.json'))).resolves.toBeUndefined();
    });

    describe('取得サイズの上限', () => {
      it('上限を超える内容は、一覧にはその大きさで出て、読み取りは、FileSourceFailure（TOO_LARGE）で失敗する', async () => {
        const { source, putFile, fileIdOf = nameAsFileId, maxFileBytes } = create();
        putFile('robot', 'big.json', 'a'.repeat(maxFileBytes + 1), OLD);

        const files = await source.listFiles('robot');

        expect(files.map((file) => file.sizeBytes)).toEqual([maxFileBytes + 1]);
        const failure = await source
          .readFile('robot', fileIdOf('big.json'))
          .catch((e: unknown) => e);
        expect(failure).toBeInstanceOf(FileSourceFailure);
        expect(failure).toMatchObject({ reason: 'TOO_LARGE' });
      });

      it('ちょうど上限の内容は、読み取れる', async () => {
        const { source, putFile, fileIdOf = nameAsFileId, maxFileBytes } = create();
        const content = 'a'.repeat(maxFileBytes);
        putFile('robot', 'limit.json', content, OLD);

        expect(await source.readFile('robot', fileIdOf('limit.json'))).toBe(content);
      });
    });

    describe('中止の信号', () => {
      const calls: readonly [
        string,
        (subject: ContractSubject, signal: AbortSignal) => Promise<unknown>,
      ][] = [
        [
          '接続テスト',
          ({ source, equipmentIdOf }, signal) =>
            source.testEquipment(equipmentIdOf('a.json'), { signal }),
        ],
        ['一覧', ({ source }, signal) => source.listFiles('robot', { signal })],
        [
          '読み取り',
          ({ source, fileIdOf = nameAsFileId }, signal) =>
            source.readFile('robot', fileIdOf('a.json'), { signal }),
        ],
      ];

      it.each(calls)(
        '応答しない接続先への%sは、中止の信号で中止でき、OperationTimeoutError で失敗する（接続が残らない）',
        async (_name, call) => {
          const subject = create();
          subject.putFile('robot', 'a.json', '{}', OLD);
          subject.setHang();
          const controller = new AbortController();
          setTimeout(() => {
            controller.abort();
          }, 100);

          await expect(call(subject, controller.signal)).rejects.toBeInstanceOf(
            OperationTimeoutError,
          );

          await vi.waitFor(() => {
            expect(subject.openConnections()).toBe(0);
          });
        },
      );

      it.each(calls)(
        'すでに中止された信号では、%sは、接続先に要求せず、OperationTimeoutError で失敗する',
        async (_name, call) => {
          const subject = create();
          subject.putFile('robot', 'a.json', '{}', OLD);
          const before = subject.requestCount();

          await expect(call(subject, AbortSignal.abort())).rejects.toBeInstanceOf(
            OperationTimeoutError,
          );

          expect(subject.requestCount()).toBe(before);
        },
      );
    });
  });
}
