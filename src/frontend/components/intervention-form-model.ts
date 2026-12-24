/**
 * 介入記録のフォーム（SC-17）の、入力の検証と変換（副作用なし）。
 * 入力欄の文字（日本時間の日時・数値の文字）を、API の本文（`InterventionInput`）にする。
 * 検証は、API と同じ共通の検証（`InterventionInputSchema`・`validateIntervention`）で行う（API が正。画面は即時のフィードバック）。
 */

import {
  INTERVENTION_WORK_TYPES_BY_KIND,
  InterventionInputSchema,
  interventionElapsedMinutes,
  validateIntervention,
  type InterventionInput,
  type InterventionKind,
  type InterventionWorkType,
} from '@smart-farm/shared/schemas/intervention';
import { MESSAGES } from '../i18n/messages.ts';
import { jstDateTimeToIso } from './jst.ts';
import { textToNumber } from './number-stepper.tsx';
import { fieldErrorsOfZod } from './zod-errors.ts';

const TEXT = MESSAGES.intervention;

/** フォームの入力欄の値（文字のまま）。 */
export interface InterventionFormValues {
  readonly equipmentId: string;
  /** 日本時間の日時の入力（`2026-10-09T12:34`）。空欄は未入力。 */
  readonly startedAt: string;
  readonly endedAt: string;
  readonly kind: string;
  readonly workType: string;
  readonly workerCount: string;
  /** 空欄は「不明」（0 とは区別する）。 */
  readonly waitMinutes: string;
  readonly note: string;
  /** 紐づける通知（なければ、通知なしの記録）。 */
  readonly notificationId: string | undefined;
}

export interface InterventionFormResult {
  /** 項目ごとのエラー（項目名 → メッセージ）。誤りがなければ、空。 */
  readonly errors: Readonly<Record<string, string>>;
  /** 誤りがないときだけ、API に送る本文。 */
  readonly input: InterventionInput | undefined;
}

/** 種別の値か（選択欄の値を、型として扱う）。 */
export function asKind(value: string): InterventionKind | undefined {
  return value === 'UNPLANNED' || value === 'PLANNED' ? value : undefined;
}

/** 種別に合う作業内容（選択欄の選択肢の並び。種別が未選択なら空）。 */
export function workTypesOfKind(kind: string): readonly InterventionWorkType[] {
  const found = asKind(kind);
  return found === undefined ? [] : INTERVENTION_WORK_TYPES_BY_KIND[found];
}

/** 経過時間（分）。開始・終了の日時が読めない・終了が開始より後でないときは undefined（入力欄の近くの表示用）。 */
export function elapsedMinutesOf(startedAt: string, endedAt: string): number | undefined {
  const started = jstDateTimeToIso(startedAt);
  const ended = jstDateTimeToIso(endedAt);
  if (started === null || ended === null) {
    return undefined;
  }
  const minutes = interventionElapsedMinutes({ startedAt: started, endedAt: ended });
  return minutes > 0 ? minutes : undefined;
}

/** 必須の欄の未入力と、日時・待ち時間の形式のエラー（共通の検証の前に、画面で見つけられるもの）。 */
function requiredErrors(values: InterventionFormValues): Record<string, string> {
  const errors: Record<string, string> = {};
  if (values.equipmentId === '') {
    errors.equipmentId = TEXT.required.equipmentId;
  }
  if (values.startedAt === '') {
    errors.startedAt = TEXT.required.startedAt;
  } else if (jstDateTimeToIso(values.startedAt) === null) {
    errors.startedAt = TEXT.invalidDateTime;
  }
  if (values.endedAt === '') {
    errors.endedAt = TEXT.required.endedAt;
  } else if (jstDateTimeToIso(values.endedAt) === null) {
    errors.endedAt = TEXT.invalidDateTime;
  }
  if (values.kind === '') {
    errors.kind = TEXT.required.kind;
  }
  if (values.workType === '') {
    errors.workType = TEXT.required.workType;
  }
  if (values.workerCount.trim() === '') {
    errors.workerCount = TEXT.required.workerCount;
  }
  if (values.waitMinutes.trim() !== '' && Number.isNaN(textToNumber(values.waitMinutes))) {
    errors.waitMinutes = TEXT.invalidWaitMinutes;
  }
  return errors;
}

/**
 * 項目の型・範囲の誤りがあっても、ほかの項目の組み合わせの誤り（日時の前後・未来の日時・作業内容と種別・待ち時間と経過時間）を、
 * 同時に示す（直しては、また別の誤りが出る、という繰り返しを避ける）。誤りのある作業人数・待ち時間・メモ・通知は、検証から外す。
 * 設備・日時・種別・作業内容に誤りがあるときは、組み合わせを検証できないため、何も返さない。
 */
function crossFieldErrors(
  candidate: Record<string, unknown>,
  schemaErrors: Readonly<Record<string, string>>,
  now: Date,
): Record<string, string> {
  const droppable = new Set(['waitMinutes', 'note', 'notificationId']);
  const failing = Object.keys(schemaErrors);
  if (failing.some((name) => name !== 'workerCount' && !droppable.has(name))) {
    return {};
  }
  const lenient = Object.fromEntries(
    Object.entries(candidate)
      .filter(([name]) => !(droppable.has(name) && failing.includes(name)))
      .map(([name, value]) => [name, name === 'workerCount' && failing.includes(name) ? 1 : value]),
  );
  const parsed = InterventionInputSchema.safeParse(lenient);
  if (!parsed.success) {
    return {};
  }
  const errors: Record<string, string> = {};
  for (const { name, message } of validateIntervention(parsed.data, now)) {
    errors[name] ??= message;
  }
  return errors;
}

/**
 * 入力欄の値を検証して、API の本文にする。
 * 空欄の待ち時間・メモは、本文に含めない（待ち時間の未入力は「不明」で、0 とは区別する）。
 * `now`: 未来の日時の検証に使う現在の日時。
 */
export function buildInterventionInput(
  values: InterventionFormValues,
  now: Date,
): InterventionFormResult {
  const missing = requiredErrors(values);
  if (Object.keys(missing).length > 0) {
    return { errors: missing, input: undefined };
  }
  const waitText = values.waitMinutes.trim();
  const candidate = {
    equipmentId: values.equipmentId,
    startedAt: jstDateTimeToIso(values.startedAt),
    endedAt: jstDateTimeToIso(values.endedAt),
    kind: values.kind,
    workType: values.workType,
    workerCount: textToNumber(values.workerCount),
    ...(waitText === '' ? {} : { waitMinutes: textToNumber(waitText) }),
    ...(values.notificationId === undefined ? {} : { notificationId: values.notificationId }),
    ...(values.note.trim() === '' ? {} : { note: values.note }),
  };
  const parsed = InterventionInputSchema.safeParse(candidate);
  if (!parsed.success) {
    const schemaErrors = fieldErrorsOfZod(parsed.error);
    return {
      errors: { ...crossFieldErrors(candidate, schemaErrors, now), ...schemaErrors },
      input: undefined,
    };
  }
  const found = validateIntervention(parsed.data, now);
  if (found.length > 0) {
    const errors: Record<string, string> = {};
    for (const { name, message } of found) {
      errors[name] ??= message;
    }
    return { errors, input: undefined };
  }
  return { errors: {}, input: parsed.data };
}
