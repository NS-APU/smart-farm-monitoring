/**
 * シミュレーション（`pnpm simulate`）の、介入記録の API への記録の単体テスト: 環境変数の組み合わせ・試し実行・401 の扱い・
 * トークンを出力しないこと・API の呼び出しの内容。時計・待つ・ファイル・通信は、差し替える（実際には、通信しない）。
 */

import { describe, expect, it } from 'vitest';
import { ConfigError } from '../../../../src/backend/runtime/config.ts';
import {
  DEFAULT_SIMULATION_ROBOTS,
  DEFAULT_SIMULATION_SENSORS,
  parseSimulateArgs,
  runSimulateCli,
  type SimulateCliDeps,
} from '../../../../src/backend/runtime/simulate-cli.ts';

const FILE_URL = 'http://127.0.0.1:8791/';
const API_URL = 'http://127.0.0.1:8792/';
const TOKEN = 'dummy-token';
const API_ENV = { SIM_API_URL: API_URL, SIM_API_TOKEN: TOKEN };
const BASE = ['--url', FILE_URL, '--state-file', 'state.json', '--target', 'development'];
/** 倍速 1440・60 秒ごと = 1 回で一日。0 時と 24 時の 2 回で、一日分のすべての定義の終了の時刻が来る。 */
const ONE_DAY = ['--speed', '1440', '--tick', '60'];

const parse = (args: string[], env: Record<string, string> = {}) => parseSimulateArgs(args, env);

describe('介入記録の API の指定（環境変数）', () => {
  it('どちらも指定がなければ、介入記録の記録先はない（ファイルを置くだけ）', () => {
    expect(parse(BASE).intervention).toBeUndefined();
    expect(parse(BASE, { SIM_API_URL: '', SIM_API_TOKEN: ' ' }).intervention).toBeUndefined();
  });

  it('両方を、--target development とともに指定すると、記録先になる（URL は、正規化する）', () => {
    expect(parse(BASE, API_ENV).intervention).toEqual({ apiUrl: API_URL, apiToken: TOKEN });
  });

  it('片方だけの指定は、設定エラー。メッセージに、足りない項目の名前だけを示し、URL・トークンの値は含めない', () => {
    const onlyUrl = () => parse(BASE, { SIM_API_URL: API_URL });
    const onlyToken = () => parse(BASE, { SIM_API_TOKEN: TOKEN });

    expect(onlyUrl).toThrow(ConfigError);
    expect(onlyUrl).toThrow(/SIM_API_TOKEN/);
    expect(onlyToken).toThrow(/SIM_API_URL/);
    for (const call of [onlyUrl, onlyToken]) {
      try {
        call();
      } catch (error) {
        const message = (error as Error).message;
        expect(message).not.toContain(TOKEN);
        expect(message).not.toContain('127.0.0.1');
      }
    }
  });

  it('--target development がなければ、設定エラー（本番へは、記録できない）。値は、含めない', () => {
    const args = ['--url', FILE_URL];

    expect(() => parse(args, API_ENV)).toThrow(/--target development/);
    expect(() => parse([...args, '--target', 'production'], API_ENV)).toThrow(ConfigError);
    try {
      parse(args, API_ENV);
    } catch (error) {
      expect((error as Error).message).not.toContain(TOKEN);
    }
  });

  it('URL は、http・https のスキーム・ホスト（・ポート）だけ。パス・認証情報・クエリ・別のスキームは、設定エラー（値は、含めない）', () => {
    for (const bad of [
      'http://127.0.0.1:8792/api',
      'http://user:pw@127.0.0.1:8792/',
      'http://127.0.0.1:8792/?a=1',
      'ftp://127.0.0.1/',
      'not a url',
    ]) {
      let message = '';
      try {
        parse(BASE, { SIM_API_URL: bad, SIM_API_TOKEN: TOKEN });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('SIM_API_URL');
      expect(message).not.toContain(bad);
      expect(message).not.toContain(TOKEN);
    }
  });
});

interface Call {
  readonly method: string;
  readonly path: string;
  readonly authorization: string | null;
  readonly body: string;
}

/** 仮想の環境: ファイルサーバーへの PUT は成功。API は、設備・通知・記録の作成に、決めた応答を返す。 */
function environment(options: { apiStatus?: (path: string, method: string) => number } = {}) {
  let ms = new Date('2026-11-25T01:00:00.000Z').getTime();
  const info: string[] = [];
  const errors: string[] = [];
  const puts: string[] = [];
  const api: Call[] = [];
  const equipment = [
    ...DEFAULT_SIMULATION_ROBOTS.map((path, index) => ({
      equipmentId: `ROBOT-SIM-${String(index + 1)}`,
      equipmentType: 'ROBOT',
      name: 'シミュレーション',
      facilityId: 'HOUSE-SIM',
      sourceFilePath: path,
      isDeleted: false,
      createdAt: '2026-10-01T00:00:00.000Z',
    })),
    ...DEFAULT_SIMULATION_SENSORS.map((path) => ({
      equipmentId: 'SENSOR-SIM-1',
      equipmentType: 'SENSOR',
      name: 'シミュレーション',
      facilityId: 'HOUSE-SIM',
      sourceFilePath: path,
      isDeleted: false,
      createdAt: '2026-10-01T00:00:00.000Z',
    })),
  ];
  const deps: SimulateCliDeps = {
    output: { info: (message) => info.push(message), error: (message) => errors.push(message) },
    now: () => new Date(ms),
    sleep: (duration) => {
      ms += duration;
      return Promise.resolve();
    },
    shouldStop: () => false,
    readFile: () => Promise.resolve(undefined),
    writeFile: () => Promise.resolve(),
    fetch: (input, init) => {
      const url = new URL(input);
      if (url.port === '8791') {
        puts.push(url.pathname);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      const method = init?.method ?? 'GET';
      const headers = new Headers(init?.headers);
      api.push({
        method,
        path: `${url.pathname}${url.search}`,
        authorization: headers.get('authorization'),
        body: typeof init?.body === 'string' ? init.body : '',
      });
      const status = options.apiStatus?.(url.pathname, method) ?? (method === 'POST' ? 201 : 200);
      if (status !== 200 && status !== 201) {
        return Promise.resolve(new Response('{}', { status }));
      }
      if (url.pathname.endsWith('/equipment')) {
        return Promise.resolve(
          Response.json({ facilities: [{ facility: facility(), children: equipment }] }),
        );
      }
      if (url.pathname.endsWith('/notifications')) {
        return Promise.resolve(
          Response.json({
            items: [
              {
                notificationId: 'n-robot-1',
                kind: 'STATUS_CHANGE',
                equipmentId: 'ROBOT-SIM-1',
                createdAt: '2026-11-25T00:00:00.000Z',
              },
              {
                notificationId: 'n-sensor-1',
                kind: 'STATUS_CHANGE',
                equipmentId: 'SENSOR-SIM-1',
                createdAt: '2026-11-25T00:00:00.000Z',
              },
            ],
            nextCursor: null,
            asOf: '2026-11-25T01:00:00.000Z',
          }),
        );
      }
      return Promise.resolve(Response.json({}, { status: 201 }));
    },
  };
  return { deps, info, errors, puts, api };
}

function facility() {
  return {
    equipmentId: 'HOUSE-SIM',
    equipmentType: 'FACILITY',
    name: 'シミュレーション',
    isDeleted: false,
    createdAt: '2026-10-01T00:00:00.000Z',
  };
}

describe('介入記録の API への記録（runSimulateCli）', () => {
  it('指定があれば、定義の数だけ POST /api/v1/interventions を呼ぶ。ID トークンを Bearer で付け、本文は、介入記録の入力（通知つきは通知に紐づく）', async () => {
    const { deps, api, info } = environment();

    const code = await runSimulateCli([...BASE, ...ONE_DAY], API_ENV, deps);

    expect(code).toBe(0);
    const posts = api.filter((call) => call.method === 'POST');
    expect(posts).toHaveLength(10);
    expect(posts.every((call) => call.path === '/api/v1/interventions')).toBe(true);
    expect(api.every((call) => call.authorization === `Bearer ${TOKEN}`)).toBe(true);
    const bodies = posts.map((call) => JSON.parse(call.body) as Record<string, unknown>);
    expect(bodies.filter((body) => body.notificationId !== undefined)).toHaveLength(2);
    expect(bodies.find((body) => body.notificationId === 'n-robot-1')).toMatchObject({
      equipmentId: 'ROBOT-SIM-1',
      kind: 'UNPLANNED',
      workType: 'FAILURE_RECOVERY',
      workerCount: 2,
      waitMinutes: 5,
    });
    expect(bodies.some((body) => !('waitMinutes' in body))).toBe(true);
    expect(info.join('\n')).toContain('介入記録: 記録 10 件、失敗 0 件');
  });

  it('指定がなければ、API を呼ばず、ファイルを置くだけ（記録しない旨を案内する）', async () => {
    const { deps, api, puts, info } = environment();

    const code = await runSimulateCli([...BASE, ...ONE_DAY], {}, deps);

    expect(code).toBe(0);
    expect(api).toHaveLength(0);
    expect(puts.length).toBeGreaterThan(0);
    expect(info.join('\n')).toContain('介入記録は、記録しません');
  });

  it('--dry-run は、API を呼ばない（記録する予定の件数だけ示す）', async () => {
    const { deps, api, puts, info } = environment();

    const code = await runSimulateCli([...BASE, ...ONE_DAY, '--dry-run'], API_ENV, deps);

    expect(code).toBe(0);
    expect(api).toHaveLength(0);
    expect(puts).toHaveLength(0);
    expect(info.join('\n')).toContain('記録する予定: 10 件');
  });

  it('401 は、記録の失敗として数え、シミュレーションは止めない。最後に、失敗の件数と、トークンの期限切れかもしれない旨を示す（トークンは出さない）', async () => {
    const { deps, info, errors, api } = environment({
      apiStatus: (_path, method) => (method === 'POST' ? 401 : 200),
    });

    const code = await runSimulateCli([...BASE, ...ONE_DAY], API_ENV, deps);

    expect(code).toBe(0);
    expect(info.join('\n')).toContain('失敗 10 件');
    expect(info.join('\n')).toContain('完了');
    expect(errors.join('\n')).toContain('期限切れ');
    expect(api.filter((call) => call.method === 'POST')).toHaveLength(10);
    const everything = [...info, ...errors].join('\n');
    expect(everything).not.toContain(TOKEN);
    expect(everything).not.toContain('127.0.0.1');
  });

  it('通知の取得に失敗（401 以外）しても、紐づけずに記録する。その件数を報告する', async () => {
    const { deps, info } = environment({
      apiStatus: (path) => (path.endsWith('/notifications') ? 500 : 200),
    });

    await runSimulateCli([...BASE, ...ONE_DAY], API_ENV, deps);

    const text = info.join('\n');
    expect(text).toContain('記録 10 件、失敗 0 件');
    expect(text).toContain('通知に紐づけられなかった記録 2 件');
  });

  it('設備が登録されていない（ファイルパスが合わない）ときは、記録できず、失敗として数える（値は、出さない）', async () => {
    const { deps, info, api } = environment();

    await runSimulateCli(
      [
        ...BASE,
        ...ONE_DAY,
        '--robot',
        '/robot/sim-other-1/latest.json',
        '--sensor',
        '/environment-sensor/sim-other-2/latest.json',
      ],
      API_ENV,
      deps,
    );

    expect(api.filter((call) => call.method === 'POST')).toHaveLength(0);
    expect(info.join('\n')).toContain('記録 0 件、失敗 10 件');
  });
});
