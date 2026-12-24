/**
 * シミュレーション（`pnpm simulate`）の、介入記録の記録先（バックエンドの API）。ログイン済みの利用者の ID トークン（環境変数 `SIM_API_TOKEN`）で、
 * `POST /interventions`（既存の API）を呼ぶ。設備は、設備の一覧（`GET /equipment`）のファイルパス（`--robot`・`--sensor` と同じ）で探し、
 * 通知は、通知の一覧（`GET /notifications`）から、その設備の最新の状態変化の通知を使う。
 * 記録の組み立て・検証・結果の数え方は、サービス経由の記録と同じ（`createRecorder`）。
 * **トークン・URL は、メッセージ・例外・出力に含めない**（失敗の理由は、HTTP のステータスか、エラーの種類だけ）。
 */

import { API_BASE_PATH } from '@smart-farm/shared/schemas/api';
import { EquipmentIdSchema, NotificationIdSchema } from '@smart-farm/shared/schemas/common';
import { EquipmentTreeResponseSchema } from '@smart-farm/shared/schemas/equipment';
import { z } from 'zod';
import {
  createRecorder,
  type InterventionRecordOutcome,
  type NotificationCandidate,
} from '../application/simulation/intervention-plan.ts';
import type { InterventionDefinition } from '../application/simulation/scenario.ts';

const API_TIMEOUT_MS = 10_000;
const NOTIFICATION_PAGE_SIZE = 100;

/** 401（トークンが無効・期限切れの可能性）。 */
class ApiAuthError extends Error {
  constructor() {
    super('HTTP 401');
    this.name = 'ApiAuthError';
  }
}

class ApiStatusError extends Error {
  constructor(status: number) {
    super(`HTTP ${String(status)}`);
    this.name = `ApiStatusError${String(status)}`;
  }
}

const NotificationsSchema = z.object({
  items: z.array(
    z.object({
      notificationId: NotificationIdSchema,
      kind: z.string(),
      equipmentId: EquipmentIdSchema.optional(),
      createdAt: z.string(),
    }),
  ),
});

export interface ApiInterventionRecorderOptions {
  /** API の基点（スキーム・ホスト（・ポート）だけ。出力しない）。 */
  readonly baseUrl: string;
  /** ID トークン（出力しない）。 */
  readonly token: string;
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** `--robot`・`--sensor` のパス（順番が、設備の番号）。 */
  readonly robots: readonly string[];
  readonly sensors: readonly string[];
}

export interface ApiInterventionRecorder {
  readonly record: (
    definition: InterventionDefinition,
    wall: Date,
  ) => Promise<InterventionRecordOutcome>;
  /** 401 で記録できなかった回数。 */
  readonly authFailures: () => number;
  /** 通知への紐づけを求めたが、紐づけられなかった記録の数。 */
  readonly unlinked: () => number;
}

export function createApiInterventionRecorder(
  options: ApiInterventionRecorderOptions,
): ApiInterventionRecorder {
  let authFailures = 0;
  let unlinked = 0;
  let equipmentByPath: Map<string, z.infer<typeof EquipmentIdSchema>> | undefined;

  async function call(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await options.fetch(new URL(`${API_BASE_PATH}${path}`, options.baseUrl).href, {
      ...init,
      headers: {
        Authorization: `Bearer ${options.token}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (response.status === 401) {
      throw new ApiAuthError();
    }
    if (!response.ok) {
      throw new ApiStatusError(response.status);
    }
    return response.json();
  }

  async function loadEquipment(): Promise<Map<string, z.infer<typeof EquipmentIdSchema>>> {
    const tree = EquipmentTreeResponseSchema.parse(await call('/equipment'));
    const map = new Map<string, z.infer<typeof EquipmentIdSchema>>();
    for (const { children } of tree.facilities) {
      for (const item of children) {
        if (item.sourceFilePath !== undefined) {
          map.set(item.sourceFilePath, item.equipmentId);
        }
      }
    }
    return map;
  }

  const recorder = createRecorder({
    equipmentIdOf: async (kind, index) => {
      // 取れなかったときは、次の記録で、もう一度取る（401 などは、記録の失敗として数える）
      try {
        equipmentByPath ??= await loadEquipment();
      } catch (error) {
        if (error instanceof ApiAuthError) {
          authFailures += 1;
        }
        return undefined;
      }
      const path = (kind === 'robot' ? options.robots : options.sensors)[index - 1];
      return path === undefined ? undefined : equipmentByPath.get(path);
    },
    findNotification: async (equipmentId): Promise<NotificationCandidate | undefined> => {
      // 通知が取れなければ、紐づけずに記録する（401 だけは、数える）
      try {
        const body = NotificationsSchema.parse(
          await call(`/notifications?limit=${String(NOTIFICATION_PAGE_SIZE)}&kind=STATUS_CHANGE`),
        );
        const found = body.items.find((item) => item.equipmentId === equipmentId);
        return found === undefined
          ? undefined
          : { notificationId: found.notificationId, createdAt: found.createdAt };
      } catch (error) {
        if (error instanceof ApiAuthError) {
          authFailures += 1;
        }
        return undefined;
      }
    },
    create: async (input) => {
      try {
        await call('/interventions', { method: 'POST', body: JSON.stringify(input) });
      } catch (error) {
        if (error instanceof ApiAuthError) {
          authFailures += 1;
        }
        throw error;
      }
    },
  });

  return {
    record: async (definition, wall) => {
      const outcome = await recorder(definition, wall);
      if (outcome.recorded && definition.notification && !outcome.linked) {
        unlinked += 1;
      }
      return outcome;
    },
    authFailures: () => authFailures,
    unlinked: () => unlinked,
  };
}
