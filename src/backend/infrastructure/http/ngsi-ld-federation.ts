/**
 * 農業情報基盤への連携のアダプタ（FederationPort。NGSI-LD の upsert。ADR-0024）。
 * 連携キューの項目を、NGSI-LD のエンティティに変換し（domain/ngsi-ld-mapping.ts）、
 * `POST {接続先}/entityOperations/upsert?options=update` で送る（送った属性だけを更新し、ほかの属性を消さない）。
 * 介入記録（HumanIntervention）だけは、`options=replace`（エンティティ全体の置き換え。待ち時間を「不明」に戻したとき、古い値を残さない）。
 * 型の違うエンティティは、方式ごとに、別の要求にする。基盤が `replace` を受け付けるかは、実基盤で未確認（ADR-0024 7 章）。
 * 認証は、設けない（ADR-0024）。接続先・テナント・context の URL は、設定（federation-connection-store.ts）から読む。
 *
 * 結果の対応:
 * - 2xx（207 は、本文のエラーが空のとき） → 成功
 * - 207 で、本文の errors（entityId）から、失敗した項目を特定できる → その項目だけを失敗（failedItems）にし、ほかは成功
 *   （特定できない・送っていない識別子のときは、要求の全体を失敗にする）
 * - 要求を分けて送る場合、途中の要求の全体が失敗したら、送信済みの要求の項目は成功のままにし、残りの項目だけを失敗（保留）にする
 * - 接続できない・時間切れ・証明書・暗号化（TLS）の失敗（運用で直る一時的な状態）・408・429・5xx → FederationUnavailableError（保留。あとで再試行する）
 * - 連携先が未設定・無効 → FederationUnavailableError（積んだ項目は、期限の判定のため、保留として扱う）
 * - そのほかの状態コード・207 の特定できないエラー・内部のアドレス・大きすぎる応答 → FederationRejectedError（失敗）
 * 失敗のメッセージに、接続先・応答の本文・データを含めない。
 */

import {
  fragmentsOfItem,
  requestsOf,
  upsertModeOf,
  type EquipmentTypeLookup,
  type NgsiLdEntity,
  type NgsiLdFragment,
  type UpsertMode,
} from '../../domain/ngsi-ld-mapping.ts';
import {
  FederationRejectedError,
  FederationUnavailableError,
  type FederationConnection,
  type FederationItemFailure,
  type FederationPort,
} from '../../application/ports/federation-port.ts';
import type { EquipmentRepository } from '../../application/ports/repositories.ts';
import { abortedError, OperationTimeoutError } from '../../application/with-timeout.ts';
import { NgsiLdTransportError, type NgsiLdTransport } from './ngsi-ld-http-transport.ts';

/** 1 回の要求に含めるエンティティの上限。 */
export const MAX_ENTITIES_PER_REQUEST = 100;

export interface NgsiLdFederationDeps {
  /** 連携に使う接続（接続先が未設定のときは、undefined）。 */
  readonly connection: () => Promise<FederationConnection | undefined>;
  readonly transport: NgsiLdTransport;
  /** 設備の種別を引く（refDevice・refEquipment のため）。 */
  readonly equipment: Pick<EquipmentRepository, 'list'>;
  readonly timeoutMs?: number;
}

const NOT_CONFIGURED_MESSAGE = '農業情報基盤への連携が設定されていません';
const UNAVAILABLE_MESSAGE = '農業情報基盤が利用できません';

function rejected(status?: number): FederationRejectedError {
  return new FederationRejectedError(
    status === undefined
      ? '農業情報基盤がデータを受け付けませんでした'
      : `農業情報基盤がデータを受け付けませんでした（HTTP ${String(status)}）`,
  );
}

/** 失敗した識別子を、取り出せない（errors の形式が違う）ことを示す。 */
const UNIDENTIFIED = 'UNIDENTIFIED';

interface RequestFailure {
  readonly error: FederationRejectedError | FederationUnavailableError;
  /** 一部のエンティティだけが失敗したとき、その項目の ID（要求の全体の失敗では、なし）。 */
  readonly itemIds?: Set<string>;
}

/**
 * 207（一部の失敗を含みうる）の本文から、失敗したエンティティの識別子（BatchOperationResult の errors の entityId）を取り出す。
 * エラーがなければ空。エラーがあるのに識別子を取り出せないときは UNIDENTIFIED。読めない本文は、エラーとみなさない（2xx のため）。
 */
function failedEntityIdsOf(body: string): string[] | typeof UNIDENTIFIED {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== 'object' || parsed === null || !('errors' in parsed)) {
      return [];
    }
    if (!Array.isArray(parsed.errors) || parsed.errors.length === 0) {
      return [];
    }
    const ids: string[] = [];
    for (const error of parsed.errors as unknown[]) {
      const entityId =
        typeof error === 'object' && error !== null && 'entityId' in error
          ? error.entityId
          : undefined;
      if (typeof entityId !== 'string' || entityId === '') {
        return UNIDENTIFIED;
      }
      ids.push(entityId);
    }
    return ids;
  } catch {
    return [];
  }
}

/** 連携の Link ヘッダー（context）。 */
function linkHeaderOf(contextUrl: string): string {
  return `<${contextUrl}>; rel="http://www.w3.org/ns/json-ld#context"; type="application/ld+json"`;
}

export interface NgsiLdProbeResult {
  readonly ok: boolean;
  /** 利用者に示す文言（接続先・応答の本文を含めない）。 */
  readonly message: string;
}

/**
 * 接続の確認（SC-11）: テナント・context つきで、読み取りだけ（`GET /entities?type=Greenhouse&limit=1`）を送る。書き込みはしない。
 * 結果は、成功か、理由だけ（状態コード・固定の文言）。接続先・応答の本文は、含めない。
 */
export async function probeNgsiLd(
  connection: FederationConnection,
  transport: NgsiLdTransport,
  timeoutMs?: number,
): Promise<NgsiLdProbeResult> {
  const { endpoint } = connection;
  try {
    const response = await transport({
      protocol: endpoint.protocol,
      host: endpoint.host,
      ...(endpoint.port === undefined ? {} : { port: endpoint.port }),
      method: 'GET',
      path: `${endpoint.basePath}/entities?type=Greenhouse&limit=1`,
      headers: { 'NGSILD-Tenant': connection.tenant, Link: linkHeaderOf(connection.contextUrl) },
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    });
    return response.status >= 200 && response.status < 300
      ? { ok: true, message: '農業情報基盤に接続できました（読み取りだけを確認しました）。' }
      : {
          ok: false,
          message: `農業情報基盤は応答しましたが、確認の要求が成功しませんでした（HTTP ${String(response.status)}）。`,
        };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof NgsiLdTransportError
          ? error.message
          : '農業情報基盤に接続できませんでした',
    };
  }
}

export function createNgsiLdFederation(deps: NgsiLdFederationDeps): FederationPort {
  const { connection: readConnection, transport, equipment, timeoutMs } = deps;

  async function equipmentTypeLookup(): Promise<EquipmentTypeLookup> {
    const types = new Map(
      (await equipment.list({ includeDeleted: true })).map((item) => [
        item.equipmentId as string,
        item.equipmentType,
      ]),
    );
    return (equipmentId) => types.get(equipmentId);
  }

  return {
    async send(items, sendOptions) {
      const signal = sendOptions?.signal;
      const connection = await readConnection();
      if (connection?.enabled !== true) {
        throw new FederationUnavailableError(NOT_CONFIGURED_MESSAGE);
      }
      const typeOf = await equipmentTypeLookup();
      // エンティティ（同じ参照）から、積んだ項目を引けるようにする（失敗した項目を、項目ごとに決めるため）
      const itemIdOfEntity = new Map<NgsiLdEntity, string>();
      const fragments: NgsiLdFragment[] = [];
      for (const item of items) {
        for (const fragment of fragmentsOfItem(item, typeOf)) {
          itemIdOfEntity.set(fragment.entity, item.federationItemId);
          fragments.push(fragment);
        }
      }
      // 方式（update・replace）ごとに、要求を分ける（方式は、エンティティの型で決まる。同じ方式の中の分け方は、従来どおり）
      const requests: { readonly mode: UpsertMode; readonly entities: NgsiLdEntity[] }[] = (
        ['update', 'replace'] as const
      ).flatMap((mode) =>
        requestsOf(
          fragments.filter((fragment) => upsertModeOf(fragment.entity) === mode),
          MAX_ENTITIES_PER_REQUEST,
        ).map((entities) => ({ mode, entities })),
      );
      const { endpoint } = connection;
      const headers = {
        'Content-Type': 'application/json',
        'NGSILD-Tenant': connection.tenant,
        Link: linkHeaderOf(connection.contextUrl),
      };

      /** 1 回の要求を送る。成功なら undefined。一部のエンティティだけが失敗したときは、その項目の ID も返す。 */
      async function sendRequest(
        entities: readonly NgsiLdEntity[],
        mode: UpsertMode,
      ): Promise<RequestFailure | undefined> {
        let response;
        try {
          response = await transport({
            protocol: endpoint.protocol,
            host: endpoint.host,
            ...(endpoint.port === undefined ? {} : { port: endpoint.port }),
            path: `${endpoint.basePath}/entityOperations/upsert?options=${mode}`,
            headers,
            body: JSON.stringify(entities),
            ...(timeoutMs === undefined ? {} : { timeoutMs }),
            signal,
          });
        } catch (error) {
          // 中止（時間切れ）は、そのまま伝える（要求の結果として扱わない）
          if (error instanceof OperationTimeoutError) {
            throw error;
          }
          if (
            error instanceof NgsiLdTransportError &&
            (error.reason === 'UNREACHABLE' ||
              error.reason === 'TIMEOUT' ||
              error.reason === 'TLS' ||
              error.reason === 'CERTIFICATE')
          ) {
            return { error: new FederationUnavailableError(error.message) };
          }
          return {
            error: new FederationRejectedError(
              error instanceof NgsiLdTransportError
                ? error.message
                : '農業情報基盤への送信に失敗しました',
            ),
          };
        }
        const { status } = response;
        if (status === 408 || status === 429 || status >= 500) {
          return { error: new FederationUnavailableError(UNAVAILABLE_MESSAGE) };
        }
        if (status < 200 || status >= 300) {
          return { error: rejected(status) };
        }
        if (status !== 207) {
          return undefined;
        }
        const failedIds = failedEntityIdsOf(response.body);
        if (failedIds.length === 0) {
          return undefined;
        }
        // 失敗した識別子が、送ったものと対応しない（取り出せない・形式が違う）ときは、安全側で、要求の全体を失敗にする
        const requestedIds = new Set(entities.map((entity) => entity.id));
        if (failedIds === UNIDENTIFIED || !failedIds.every((id) => requestedIds.has(id))) {
          return { error: rejected(status) };
        }
        const itemIds = new Set<string>();
        for (const entity of entities) {
          const itemId = itemIdOfEntity.get(entity);
          if (failedIds.includes(entity.id) && itemId !== undefined) {
            itemIds.add(itemId);
          }
        }
        return { error: rejected(status), itemIds };
      }

      const failedItems = new Map<string, FederationItemFailure>();
      for (const [index, { mode, entities }] of requests.entries()) {
        // 中止されたら、残りの要求を送らない
        if (signal?.aborted === true) {
          throw abortedError('農業情報基盤への送信');
        }
        const failure = await sendRequest(entities, mode);
        if (failure === undefined) {
          continue;
        }
        if (failure.itemIds !== undefined) {
          for (const itemId of failure.itemIds) {
            failedItems.set(itemId, { outcome: 'FAILED', message: failure.error.message });
          }
          continue;
        }
        // 要求の全体が失敗した。最初の要求なら、バッチ全体の失敗（例外）にする。
        // 途中なら、送信済みの要求の項目は、送信済みのままにし、残りの項目だけを、失敗（利用できないときは保留）にする
        if (index === 0) {
          throw failure.error;
        }
        const outcome = failure.error instanceof FederationUnavailableError ? 'HELD' : 'FAILED';
        for (const rest of requests.slice(index)) {
          for (const entity of rest.entities) {
            const itemId = itemIdOfEntity.get(entity);
            if (itemId !== undefined && !failedItems.has(itemId)) {
              failedItems.set(itemId, { outcome, message: failure.error.message });
            }
          }
        }
        break;
      }
      return { failedItems };
    },
  };
}
