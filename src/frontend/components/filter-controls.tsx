/** 一覧の絞り込み・並べ替えの入力欄（ラベルつき）と、絞り込みの枠（条件の数・クリア・折りたたみ）。条件の変更は、呼び出し側が URL のクエリに反映する。 */

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { MESSAGES } from '../i18n/messages.ts';

export interface FilterOption {
  readonly value: string;
  readonly label: string;
}

export function SelectFilter(props: {
  readonly label: string;
  readonly value: string;
  readonly options: readonly FilterOption[];
  /** 指定すると、先頭に「すべて」（値は空）の選択肢を加える。 */
  readonly withAll?: boolean;
  readonly onChange: (value: string) => void;
}): ReactNode {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <select
        id={id}
        value={props.value}
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
      >
        {props.withAll === true ? <option value="">{MESSAGES.form.all}</option> : null}
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** 文字の入力（text・search）を、条件に反映するまでの待ち時間（入力が止まってから。ミリ秒）。 */
export const INPUT_FILTER_DEBOUNCE_MS = 400;

/**
 * 入力欄つきの絞り込み項目。文字の入力（text・search）は、入力が止まってから（`INPUT_FILTER_DEBOUNCE_MS`）
 * `onChange` を呼ぶ。日本語の変換中（未確定）は呼ばず、確定したときに呼ぶ。入力欄を離れたときは、待たずに呼ぶ。
 * 日付（date）は、すぐ `onChange` を呼ぶ。外から `value` が変わったとき（条件のクリア・戻る操作）は、入力欄に反映する。
 */
export function InputFilter(props: {
  readonly label: string;
  readonly value: string;
  readonly type?: 'search' | 'text' | 'date';
  readonly onChange: (value: string) => void;
}): ReactNode {
  const id = useId();
  const type = props.type ?? 'text';
  const [draft, setDraft] = useState(props.value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  // 反映していない入力があるときだけ、その値（なければ undefined）
  const pending = useRef<string | undefined>(undefined);
  // 最後に onChange へ渡した値（その値が value として戻ってきたときは、入力の続きを巻き戻さない）
  const emitted = useRef(props.value);
  // タイマーが呼ぶ onChange は、常に、最新のもの（呼び出し側は、その時点の URL のクエリを元に更新する）
  const onChangeRef = useRef(props.onChange);
  useEffect(() => {
    onChangeRef.current = props.onChange;
  });

  const cancel = (): void => {
    if (timer.current !== undefined) {
      clearTimeout(timer.current);
      timer.current = undefined;
    }
    pending.current = undefined;
  };
  const emit = (value: string): void => {
    cancel();
    emitted.current = value;
    onChangeRef.current(value);
  };
  const schedule = (value: string): void => {
    cancel();
    pending.current = value;
    timer.current = setTimeout(() => {
      emit(value);
    }, INPUT_FILTER_DEBOUNCE_MS);
  };

  useEffect(() => {
    if (props.value !== emitted.current) {
      emitted.current = props.value;
      cancel();
      setDraft(props.value);
    }
  }, [props.value]);
  useEffect(() => cancel, []);

  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        type={type}
        value={type === 'date' ? props.value : draft}
        onChange={(event) => {
          const value = event.target.value;
          if (type === 'date') {
            props.onChange(value);
            return;
          }
          setDraft(value);
          if (!composing.current) {
            schedule(value);
          }
        }}
        onCompositionStart={() => {
          composing.current = true;
          cancel();
        }}
        onCompositionEnd={(event) => {
          composing.current = false;
          if (type !== 'date') {
            schedule(event.currentTarget.value);
          }
        }}
        onBlur={() => {
          if (pending.current !== undefined) {
            emit(pending.current);
          }
        }}
      />
    </div>
  );
}

/** チェックボックスの絞り込み（オン・オフ）。説明（hint）を、欄の下に示す。 */
export function CheckboxFilter(props: {
  readonly label: string;
  readonly checked: boolean;
  /** 欄の下の説明。 */
  readonly hint?: string;
  readonly hintTestId?: string;
  readonly onChange: (checked: boolean) => void;
}): ReactNode {
  const hintId = useId();
  return (
    <div className="field field-checkbox">
      <label>
        <input
          type="checkbox"
          checked={props.checked}
          aria-describedby={props.hint === undefined ? undefined : hintId}
          onChange={(event) => {
            props.onChange(event.target.checked);
          }}
        />
        {props.label}
      </label>
      {props.hint === undefined ? null : (
        <p id={hintId} className="field-hint" data-testid={props.hintTestId}>
          {props.hint}
        </p>
      )}
    </div>
  );
}

/** 並べ替えの向き（降順・昇順）の選択肢。 */
export const DIRECTION_OPTIONS: readonly FilterOption[] = [
  { value: 'desc', label: MESSAGES.form.directionDesc },
  { value: 'asc', label: MESSAGES.form.directionAsc },
];

/**
 * 絞り込みの枠。項目（`children`）を、絞り込みの並び（filter-bar）に置き、枠の上に、適用中の条件の数と、
 * 条件のクリア（初期値に戻す）を示す。狭い幅（900px 以下）では、項目を折りたたみ、開閉のボタンで開く
 * （折りたたんでも、条件の数とクリアは見える。広い幅では、開閉のボタンを出さず、常に開く。CSS）。
 * 条件の数・クリアの中身（どの条件が初期値でないか・何を戻すか）は、呼び出し側が決める（条件は URL のクエリに反映する）。
 */
export function FilterPanel(props: {
  /** 適用中の条件の数（初期値と違う条件）。 */
  readonly activeCount: number;
  readonly onClear: () => void;
  readonly children: ReactNode;
}): ReactNode {
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className="filter-panel" data-open={open ? 'true' : 'false'}>
      <div className="filter-panel-head">
        <button
          type="button"
          className="button-secondary filter-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => {
            setOpen((current) => !current);
          }}
        >
          {open ? MESSAGES.form.filterClose : MESSAGES.form.filterOpen}
        </button>
        {props.activeCount === 0 ? null : (
          <span className="filter-count" data-testid="filter-active-count" aria-live="polite">
            {MESSAGES.form.activeConditions(props.activeCount)}
          </span>
        )}
        <button
          type="button"
          className="button-secondary filter-clear"
          disabled={props.activeCount === 0}
          onClick={props.onClear}
        >
          {MESSAGES.form.clearConditions}
        </button>
      </div>
      <div id={bodyId} className="filter-bar filter-body">
        {props.children}
      </div>
    </div>
  );
}
