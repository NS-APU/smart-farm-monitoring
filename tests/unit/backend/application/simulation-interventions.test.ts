/**
 * シミュレーションの介入記録の単体テスト。記録する時刻が来た定義の求め方（dueInterventions）・定義から入力への変換（buildInterventionInput）・
 * 記録（createInterventionRecorder）・実行（runSimulation）での記録を確かめる。合成データだけ。
 */

import { describe, expect, it } from 'vitest';
import { NotificationIdSchema, toEquipmentId, toUserId } from '@smart-farm/shared/schemas/common';
import {
  validateIntervention,
  type InterventionInput,
} from '@smart-farm/shared/schemas/intervention';
import {
  buildInterventionInput,
  createInterventionRecorder,
  dueInterventions,
} from '../../../../src/backend/application/simulation/intervention-plan.ts';
import {
  minutesOf,
  parseScenario,
  type InterventionDefinition,
} from '../../../../src/backend/application/simulation/scenario.ts';
import {
  runSimulation,
  type SimulationDeps,
} from '../../../../src/backend/application/simulation/simulator.ts';
import { STANDARD_DAY_SCENARIO } from '../../../../src/backend/application/simulation/standard-day.ts';

const SCENARIO = parseScenario(STANDARD_DAY_SCENARIO);
const ROBOT = toEquipmentId('ROBOT-SIM-1');
const SENSOR = toEquipmentId('SENSOR-SIM-1');
const NOW = new Date('2026-11-25T03:00:00.000Z');
const MINUTE_MS = 60_000;

function definitionOf(overrides: Partial<InterventionDefinition> = {}): InterventionDefinition {
  return {
    equipment: { kind: 'robot', index: 1 },
    from: '13:05',
    to: '13:30',
    kind: 'UNPLANNED',
    workType: 'FAILURE_RECOVERY',
    workerCount: 2,
    waitMinutes: 5,
    notification: true,
    ...overrides,
  };
}

describe('記録する時刻が来た定義（dueInterventions）', () => {
  it('終了の時刻（to）が、前の回（含まない）から今の回（含む）の間にある定義だけを返す', () => {
    const due = dueInterventions(SCENARIO, minutesOf('13:20'), minutesOf('13:30'));

    expect(due.map((item) => item.definition.to)).toEqual(['13:30']);
    expect(dueInterventions(SCENARIO, minutesOf('13:30'), minutesOf('13:40'))).toEqual([]);
  });

  it('最初の回（前の回と同じ時刻）や、時刻が戻るときは、何も返さない。介入記録のないシナリオも、何も返さない', () => {
    expect(dueInterventions(SCENARIO, minutesOf('13:30'), minutesOf('13:30'))).toEqual([]);
    expect(dueInterventions(SCENARIO, minutesOf('14:00'), minutesOf('13:00'))).toEqual([]);
    const none = parseScenario({ ...STANDARD_DAY_SCENARIO, interventions: [] });
    expect(dueInterventions(none, 0, 1440)).toEqual([]);
  });

  it('一日を通すと、すべての定義が 1 回ずつ。二日を通すと、2 回ずつ（日ごと）', () => {
    const count = SCENARIO.interventions?.length ?? 0;

    expect(dueInterventions(SCENARIO, 0, 1440)).toHaveLength(count);
    const twoDays = dueInterventions(SCENARIO, 0, 2880);
    expect(twoDays).toHaveLength(count * 2);
    expect(new Set(twoDays.map((item) => item.day))).toEqual(new Set([0, 1]));
  });

  it('回を分けて進めても、同じ定義を 2 回返さない（再開しても、二重に記録しない）', () => {
    const first = dueInterventions(SCENARIO, 0, minutesOf('13:30'));
    const second = dueInterventions(SCENARIO, minutesOf('13:30'), 1440);

    expect(first.length + second.length).toBe(SCENARIO.interventions?.length);
  });
});

describe('定義から介入記録の入力への変換（buildInterventionInput）', () => {
  it('終了は記録した時刻・開始は、作業の長さ（to − from）だけ前。種別・作業内容・人数・待ち時間は、定義のとおり', () => {
    const input = buildInterventionInput(definitionOf({ notification: false }), ROBOT, NOW);

    expect(input).toEqual({
      equipmentId: ROBOT,
      startedAt: new Date(NOW.getTime() - 25 * MINUTE_MS).toISOString(),
      endedAt: NOW.toISOString(),
      kind: 'UNPLANNED',
      workType: 'FAILURE_RECOVERY',
      workerCount: 2,
      waitMinutes: 5,
    });
  });

  it('待ち時間が不明（省略）の定義は、待ち時間を入力に含めない（0 とは区別する）', () => {
    const withoutWait = Object.fromEntries(
      Object.entries(definitionOf()).filter(([key]) => key !== 'waitMinutes'),
    ) as unknown as InterventionDefinition;
    const unknown = buildInterventionInput(withoutWait, ROBOT, NOW);
    const zero = buildInterventionInput(definitionOf({ waitMinutes: 0 }), ROBOT, NOW);

    expect('waitMinutes' in unknown).toBe(false);
    expect(zero.waitMinutes).toBe(0);
  });

  it('通知つきの定義は、通知があれば紐づける。通知の作成が開始より後なら、開始を通知の作成に合わせる（検知から着手までが、負にならない）', () => {
    const createdAt = new Date(NOW.getTime() - 10 * MINUTE_MS).toISOString();
    const input = buildInterventionInput(definitionOf(), ROBOT, NOW, {
      notificationId: NotificationIdSchema.parse('n-1'),
      createdAt,
    });

    expect(input.notificationId).toBe('n-1');
    expect(input.startedAt).toBe(createdAt);
  });

  it('通知がない・通知なしの定義・通知の作成が終了以降のときは、紐づけない。待ち時間は、経過時間を超えない', () => {
    const candidate = {
      notificationId: NotificationIdSchema.parse('n-1'),
      createdAt: NOW.toISOString(),
    };

    expect(buildInterventionInput(definitionOf(), ROBOT, NOW).notificationId).toBeUndefined();
    expect(
      buildInterventionInput(definitionOf({ notification: false }), ROBOT, NOW, candidate)
        .notificationId,
    ).toBeUndefined();
    expect(
      buildInterventionInput(definitionOf(), ROBOT, NOW, candidate).notificationId,
    ).toBeUndefined();

    const createdAt = new Date(NOW.getTime() - 2 * MINUTE_MS).toISOString();
    const clamped = buildInterventionInput(definitionOf(), ROBOT, NOW, {
      notificationId: NotificationIdSchema.parse('n-1'),
      createdAt,
    });
    expect(clamped.waitMinutes).toBe(2);
  });

  it('標準シナリオのすべての定義が、介入記録の検証（validateIntervention）を通る（通知つきも、なしも）', () => {
    const candidate = {
      notificationId: NotificationIdSchema.parse('n-1'),
      createdAt: new Date(NOW.getTime() - 7 * MINUTE_MS).toISOString(),
    };
    for (const definition of SCENARIO.interventions ?? []) {
      for (const notification of [undefined, candidate]) {
        const input = buildInterventionInput(definition, ROBOT, NOW, notification);

        expect(validateIntervention(input, NOW)).toEqual([]);
      }
    }
  });
});

describe('記録（createInterventionRecorder）', () => {
  function recorderFixture(options: { notification?: boolean; failure?: boolean } = {}) {
    const created: InterventionInput[] = [];
    const record = createInterventionRecorder({
      interventions: {
        create: (input) => {
          if (options.failure === true) {
            return Promise.reject(new Error('dummy failure'));
          }
          created.push(input);
          return Promise.resolve({} as never);
        },
      },
      actor: toUserId('sim-user'),
      equipmentIdOf: (kind, index) =>
        index === 1 ? (kind === 'robot' ? ROBOT : SENSOR) : undefined,
      findNotification: () =>
        Promise.resolve(
          options.notification === true
            ? {
                notificationId: NotificationIdSchema.parse('n-1'),
                createdAt: new Date(NOW.getTime() - 20 * MINUTE_MS).toISOString(),
              }
            : undefined,
        ),
    });
    return { created, record };
  }

  it('通知つきの定義は、その設備の通知に紐づけて、サービスで記録する', async () => {
    const { created, record } = recorderFixture({ notification: true });

    const outcome = await record(definitionOf(), NOW);

    expect(outcome).toEqual({ recorded: true, linked: true });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ equipmentId: ROBOT, notificationId: 'n-1' });
  });

  it('通知がなければ、紐づけずに記録する。環境センサーの定義は、センサーの設備に記録する', async () => {
    const { created, record } = recorderFixture();

    const outcome = await record(
      definitionOf({ equipment: { kind: 'sensor', index: 1 }, workType: 'ADJUSTMENT' }),
      NOW,
    );

    expect(outcome).toEqual({ recorded: true, linked: false });
    expect(created[0]).toMatchObject({ equipmentId: SENSOR });
    expect(created[0]?.notificationId).toBeUndefined();
  });

  it('設備が登録されていない・サービスが失敗したときは、例外を投げず、記録しなかった結果を返す（理由に値を含めない）', async () => {
    const missing = await recorderFixture().record(
      definitionOf({ equipment: { kind: 'robot', index: 9 } }),
      NOW,
    );
    const failed = await recorderFixture({ failure: true }).record(definitionOf(), NOW);

    expect(missing).toMatchObject({ recorded: false, linked: false });
    expect(failed).toEqual({ recorded: false, linked: false, reason: '記録に失敗した（Error）' });
  });
});

describe('実行での記録（runSimulation の recordIntervention）', () => {
  function run(recordIntervention?: SimulationDeps['recordIntervention']) {
    let ms = NOW.getTime();
    return runSimulation(
      {
        scenario: SCENARIO,
        equipment: [{ kind: 'robot', path: '/robot/sim-robot-1/latest.json', index: 1 }],
        speed: 60,
        tickSeconds: 10,
        startMinute: 0,
        endMinute: 1440,
      },
      {
        now: () => new Date(ms),
        sleep: (duration) => {
          ms += duration;
          return Promise.resolve();
        },
        put: () => Promise.resolve({ ok: true }),
        ...(recordIntervention === undefined ? {} : { recordIntervention }),
      },
    );
  }

  it('一日を通すと、定義の数だけ、終了の時刻が来た回で記録する。記録した時刻（実際の時計）は、時間順に進む', async () => {
    const walls: number[] = [];

    const result = await run((_definition, wall) => {
      walls.push(wall.getTime());
      return Promise.resolve({ recorded: true, linked: false });
    });

    expect(result).toMatchObject({
      endedBy: 'completed',
      interventionsRecorded: SCENARIO.interventions?.length,
      interventionFailures: 0,
    });
    expect(walls).toEqual([...walls].sort((left, right) => left - right));
  });

  it('記録に失敗した定義は、失敗として数えて、続ける。記録先がなければ、記録しない（0 件）', async () => {
    const failed = await run(() =>
      Promise.resolve({ recorded: false, linked: false, reason: 'dummy' }),
    );
    const none = await run();

    expect(failed).toMatchObject({
      endedBy: 'completed',
      interventionsRecorded: 0,
      interventionFailures: SCENARIO.interventions?.length,
    });
    expect(none).toMatchObject({ interventionsRecorded: 0, interventionFailures: 0 });
  });
});
