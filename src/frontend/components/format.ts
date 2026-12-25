/** 表示用の整形。API は UTC（ISO 8601）で扱い、画面は日本時間（Asia/Tokyo）で表示する。 */

import {
  JST_OFFSET_MINUTES,
  MINUTES_PER_HOUR,
  MS_PER_MINUTE,
  TIME_ZONE_JST,
} from '@smart-farm/shared/time';
import { MESSAGES } from '../i18n/messages.ts';

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

const DATE_TIME_MINUTES_OPTIONS: Intl.DateTimeFormatOptions = {
  timeZone: TIME_ZONE_JST,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
};

const DATE_TIME_FORMAT = new Intl.DateTimeFormat('ja-JP', {
  ...DATE_TIME_MINUTES_OPTIONS,
  second: '2-digit',
});

const DATE_TIME_MINUTES_FORMAT = new Intl.DateTimeFormat('ja-JP', DATE_TIME_MINUTES_OPTIONS);

function formatWith(format: Intl.DateTimeFormat, iso: string | null | undefined): string {
  if (iso === null || iso === undefined) {
    return MESSAGES.common.missingValue;
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? MESSAGES.common.missingValue : format.format(date);
}

/** 日時を「2026/10/09 12:34:56」の形式（日本時間）にする。欠損は「—」。 */
export function formatDateTimeJst(iso: string | null | undefined): string {
  return formatWith(DATE_TIME_FORMAT, iso);
}

/** 日時の、日本時間の時刻を「12:34」の形式にする。欠損・解釈できない日時は「—」。 */
export function formatTimeJst(iso: string | null | undefined): string {
  const parts = iso === null || iso === undefined ? undefined : jstParts(iso);
  return parts === undefined ? MESSAGES.common.missingValue : parts.time;
}

/** 日時の、日本時間の時刻を「12:34:56」の形式（秒まで）にする。欠損・解釈できない日時は「—」。 */
export function formatTimeSecondsJst(iso: string | null | undefined): string {
  return formatDateTimeJst(iso).split(' ')[1] ?? MESSAGES.common.missingValue;
}

/** 日時を「2026/10/09 12:34」の形式（日本時間。秒は省く）にする。欠損は「—」。ダッシュボードの、判定の対象期間に使う。 */
export function formatDateTimeMinutesJst(iso: string | null | undefined): string {
  return formatWith(DATE_TIME_MINUTES_FORMAT, iso);
}

/** 日本時間の、日付（月・日）と時刻（時・分）の部分。 */
function jstParts(iso: string): { date: string; time: string } | undefined {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    return undefined;
  }
  const shifted = new Date(ms + JST_OFFSET_MINUTES * MS_PER_MINUTE);
  const two = (value: number): string => String(value).padStart(2, '0');
  return {
    date: `${two(shifted.getUTCMonth() + 1)}/${two(shifted.getUTCDate())}`,
    time: `${two(shifted.getUTCHours())}:${two(shifted.getUTCMinutes())}`,
  };
}

/**
 * 日時を、基準の日時（通知の日時など）と同じ日（日本時間）なら「11:20」、違う日なら「10/10 02:20」にする（経過の表示用）。
 * 解釈できない日時は「—」。
 */
export function formatShortDateTimeJst(iso: string, baseIso: string): string {
  const target = jstParts(iso);
  if (target === undefined) {
    return MESSAGES.common.missingValue;
  }
  return target.date === jstParts(baseIso)?.date ? target.time : `${target.date} ${target.time}`;
}

/** 経過時間（秒）を「1 分未満」「20 分」「1 時間 30 分」「1 日 1 時間」にする（0 の単位は省く）。 */
export function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  if (minutes < 1) {
    return MESSAGES.common.elapsedUnderMinute;
  }
  const days = Math.floor(minutes / MINUTES_PER_DAY);
  const hours = Math.floor((minutes % MINUTES_PER_DAY) / MINUTES_PER_HOUR);
  const rest = minutes % MINUTES_PER_HOUR;
  if (days > 0) {
    return hours > 0
      ? MESSAGES.common.elapsedDaysHours(days, hours)
      : MESSAGES.common.elapsedDays(days);
  }
  if (hours > 0) {
    return rest > 0
      ? MESSAGES.common.elapsedHoursMinutes(hours, rest)
      : MESSAGES.common.elapsedHours(hours);
  }
  return MESSAGES.common.elapsedMinutes(rest);
}

const BYTES_PER_KIB = 1024;

/** ファイルの大きさ（バイト）を、「70 バイト」「1.5 KiB」「1.0 MiB」にする（1024 単位。KiB・MiB は小数 1 桁）。 */
export function formatFileSize(bytes: number): string {
  if (bytes < BYTES_PER_KIB) {
    return MESSAGES.common.fileSizeBytes(bytes);
  }
  if (bytes < BYTES_PER_KIB * BYTES_PER_KIB) {
    return `${(bytes / BYTES_PER_KIB).toFixed(1)} KiB`;
  }
  return `${(bytes / (BYTES_PER_KIB * BYTES_PER_KIB)).toFixed(1)} MiB`;
}

const COUNT_FORMAT = new Intl.NumberFormat('ja-JP');

/** 個数を、3 桁区切りにする（収穫量。4,320）。 */
export function formatCount(value: number): string {
  return COUNT_FORMAT.format(value);
}

const DATE_KEY_PATTERN = /^\d{4}-(\d{2})-(\d{2})$/;

/** 暦日（YYYY-MM-DD）を、「12/9」の形（月・日。0 を埋めない）にする。解釈できない値は「—」。 */
export function formatMonthDay(dateKey: string): string {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  return match === null
    ? MESSAGES.common.missingValue
    : `${String(Number(match[1]))}/${String(Number(match[2]))}`;
}
