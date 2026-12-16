/*
 * 農業情報基盤（Orion-LD）に、QuantumLeap への購読を作る。`pnpm federation:subscriptions` から使う（ADR-0024。手順は docs/40_operations/federation-platform-setup.md）。
 * 実行は、基盤の管理者（ユーザー）。基盤は認証がないため、既定は確認だけ（`GET /subscriptions/` のみ）。`--apply` を付けたときだけ、作る。
 *
 * 環境変数（`.env` からも読む）:
 *   FEDERATION_ENDPOINT      基盤の NGSI-LD の URL（必須。例: https://<ホスト>/api/orion/ngsi-ld/v1）
 *   QUANTUMLEAP_NOTIFY_URI   Orion-LD から届く、QuantumLeap の通知先 `uri` の全体（必須。例: http://<内部ホスト>:8668/v2/notify）
 *   FEDERATION_TENANT        テナント名（既定 smart_farm_monitoring）。NGSILD-Tenant と fiware-service に、同じ値を使う
 *   FEDERATION_CONTEXT_URL   context の URL（既定は、本システムの既定）
 * 接続先・通知先の値は、表示しない。終了コードは、すべての購読がそろった（または、確認だけで、作る予定を示した）ときに 0。
 */

import {
  SUBSCRIPTION_ENTITY_TYPES,
  buildSubscriptionBody,
  isSubscriptionActive,
  parseArgs,
  parseSettings,
  planSubscriptions,
  type SubscriptionSettings,
} from './federation-subscriptions-lib.ts';

const TIMEOUT_MS = 15_000;

class RequestFailed extends Error {}

/** 基盤へ要求を送る。失敗の文言は、固定の文言と状態コードだけ（接続先を含めない）。 */
async function request(
  baseUrl: string,
  method: 'GET' | 'POST',
  headers: Readonly<Record<string, string>>,
  body?: unknown,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/subscriptions/`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new RequestFailed(
      '農業情報基盤に接続できませんでした（起動・接続先・ネットワークを確認してください）',
    );
  }
  if (!response.ok) {
    throw new RequestFailed(
      `農業情報基盤の応答が成功ではありませんでした（${method} /subscriptions/ → HTTP ${String(response.status)}）`,
    );
  }
  const text = await response.text();
  return text === '' ? undefined : (JSON.parse(text) as unknown);
}

function listSubscriptions(baseUrl: string, settings: SubscriptionSettings): Promise<unknown> {
  return request(baseUrl, 'GET', {
    Accept: 'application/ld+json',
    'NGSILD-Tenant': settings.tenant,
    Link: `<${settings.contextUrl}>; rel="http://www.w3.org/ns/json-ld#context"; type="application/ld+json"`,
  });
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));
  const { settings, baseUrl } = parseSettings(process.env);
  const out = (text: string): void => {
    process.stdout.write(`${text}\n`);
  };

  out(`テナント: ${settings.tenant}（通知先・接続先は、表示しません）`);
  const plans = planSubscriptions(await listSubscriptions(baseUrl, settings), settings);
  let failed = false;
  for (const plan of plans) {
    if (plan.action === 'exists') {
      out(`${plan.type}: 既にあります（作りません）`);
    } else if (plan.action === 'conflict') {
      failed = true;
      out(
        `${plan.type}: 同じ型の購読がありますが、内容が違います（違う項目: ${plan.differences.join('・')}）。変更しません。基盤の管理者が確認してください`,
      );
    } else {
      out(`${plan.type}: ${options.apply ? '作ります' : '作る予定です（--apply で作成）'}`);
    }
  }
  if (!options.apply) {
    return failed ? 1 : 0;
  }

  const toCreate = plans.filter((plan) => plan.action === 'create');
  for (const plan of toCreate) {
    await request(
      baseUrl,
      'POST',
      { 'Content-Type': 'application/ld+json', 'NGSILD-Tenant': settings.tenant },
      buildSubscriptionBody(plan.type, settings),
    );
    out(`${plan.type}: 作成しました`);
  }
  if (toCreate.length > 0) {
    // 作成後に、active を確認する
    const after = await listSubscriptions(baseUrl, settings);
    for (const type of SUBSCRIPTION_ENTITY_TYPES) {
      if (!isSubscriptionActive(after, type, settings)) {
        failed = true;
        out(`${type}: active を確認できませんでした（状態を、基盤で確認してください）`);
      }
    }
  }
  return failed ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  process.stderr.write(
    `${error instanceof Error && !(error instanceof SyntaxError) ? error.message : '購読の確認・作成に失敗しました'}\n`,
  );
  process.exitCode = 1;
}
