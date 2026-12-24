/**
 * Node サーバーでの実行（ローカル開発・E2E・負荷テスト）。
 * 本番は、同じ Hono アプリを Lambda のハンドラとして使う（lambda.ts）。
 */

import { serve } from '@hono/node-server';
import { MS_PER_SECOND } from '@smart-farm/shared/time';
import type { AddressInfo } from 'node:net';
import { createApp } from '../presentation/create-app.ts';
import type { AppConfig } from './config.ts';
import { createContainer, type Container, type ContainerOverrides } from './container.ts';

export interface RunningServer {
  readonly port: number;
  readonly container: Container;
  /** サーバーを止め、未保存のデータを書き出す。 */
  close(): Promise<void>;
}

/** 停止のとき、進行中のジョブの完了を待つ上限（ミリ秒）。超えたら、待たずに停止する（ジョブは、プロセスの終了で打ち切られる）。 */
export const SCHEDULER_DRAIN_TIMEOUT_MS = 5000;
/** `server.close()` の完了を待つ上限（ミリ秒）。超えたら、停止の失敗として扱う。 */
export const SERVER_CLOSE_TIMEOUT_MS = 10_000;

export async function startNodeServer(
  config: AppConfig,
  overrides: ContainerOverrides = {},
): Promise<RunningServer> {
  const container = createContainer(config, overrides);
  await container.initialize();
  const app = createApp(container);

  const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host });
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  if (config.schedulerEnabled) {
    container.scheduler.start(config.schedulerTickSeconds * MS_PER_SECOND);
  }
  // listening の後の TCP サーバーのアドレスは、AddressInfo（string・null は、UNIX ソケット・未待受のとき）
  const address = server.address() as AddressInfo;
  container.logger.info('サーバーを起動しました', {
    host: config.host,
    port: address.port,
    mode: config.mode,
  });

  return {
    port: address.port,
    container,
    close: async () => {
      // 新しい周期を止めてから、進行中のジョブを上限つきで待ち、そのあとにデータを書き出す
      container.scheduler.stop();
      const idle = await container.scheduler.whenIdle(SCHEDULER_DRAIN_TIMEOUT_MS);
      if (!idle) {
        container.logger.warn('進行中のジョブの完了を待たずに、停止します', {
          timeoutMs: SCHEDULER_DRAIN_TIMEOUT_MS,
        });
      }
      container.close();
      await closeServer(server);
    },
  };
}

/** HTTP サーバーを止める。待機中の接続（keep-alive）を閉じ、上限の時間内に終わらなければ失敗させる。 */
export function closeServer(
  server: Pick<ReturnType<typeof serve>, 'close'> & { closeAllConnections?: () => void },
  timeoutMs: number = SERVER_CLOSE_TIMEOUT_MS,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('サーバーの停止が、時間内に終わりませんでした'));
    }, timeoutMs);
    timer.unref();
    server.close((error) => {
      clearTimeout(timer);
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    });
    server.closeAllConnections?.();
  });
}
