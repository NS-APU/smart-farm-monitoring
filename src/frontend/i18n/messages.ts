/**
 * 画面の文言（日本語）。コードに直書きせず、ここにまとめる（coding-standards.md「フロントエンド」）。
 * ステータス・観点・項目の名称は、共通コード（src/shared）の定義を使う。
 */

import { EVALUATION_INTERVAL_MINUTES } from '@smart-farm/shared/constants/evaluation-schedule';
import { MANAGEMENT_MESSAGES } from './management-messages.ts';

export const MESSAGES = {
  ...MANAGEMENT_MESSAGES,
  appName: 'Greenhouse Monitor',
  /** 狭い幅（モバイル）のヘッダーの題名。 */
  appShortName: 'GM',
  common: {
    loading: '読み込み中…',
    stepUpSuffix: 'を刻みずつ増やす',
    stepDownSuffix: 'を刻みずつ減らす',
    retry: '再読み込み',
    notImplemented: 'この画面は、次の手順で実装します。',
    networkError: 'サーバーに接続できませんでした。通信の状態を確認してください。',
    timeoutError:
      'サーバーからの応答が時間内に届きませんでした。通信の状態を確認して、しばらくしてからやり直してください。',
    unexpectedError: 'エラーが発生しました。しばらくしてからやり直してください。',
    missingValue: '—',
    staleData:
      '最新の情報を取得できませんでした。表示は、前回取得した内容です（再接続を試みています）。',
    newNotifications: (count: number) => `新しい通知が${String(count)}件あります。`,
    renderFailed: '画面を表示できませんでした。ダッシュボードへ戻って、やり直してください。',
    updated: '新しい版に更新されました。画面を再読み込みしてください。',
    backToDashboard: 'ダッシュボードへ戻る',
    /** 経過時間の表示（format.ts の formatElapsed）。 */
    elapsedUnderMinute: '1 分未満',
    elapsedDaysHours: (days: number, hours: number) => `${String(days)} 日 ${String(hours)} 時間`,
    elapsedDays: (days: number) => `${String(days)} 日`,
    elapsedHoursMinutes: (hours: number, minutes: number) =>
      `${String(hours)} 時間 ${String(minutes)} 分`,
    elapsedHours: (hours: number) => `${String(hours)} 時間`,
    elapsedMinutes: (minutes: number) => `${String(minutes)} 分`,
    /** ファイルの大きさ（1024 バイト未満）の表示（format.ts の formatFileSize）。 */
    fileSizeBytes: (bytes: number) => `${String(bytes)} バイト`,
  },
  login: {
    title: 'ログイン',
    userId: 'ユーザーID',
    password: 'パスワード',
    submit: 'ログイン',
    submitting: 'ログイン中…',
    failed: 'ユーザーIDまたはパスワードが正しくありません。',
    // システムの目的を 1 行で（goals.md「システムの目的」の表現に合わせる）。SC-01-5
    purpose: 'ロボットとハウスの状態をデータで見える化し、早めの対応を支えるシステムです。',
    // セッションが切れて、ログイン画面へ戻されたときの理由。SC-01-1
    sessionExpired: 'セッションの有効期限が切れました。もう一度ログインしてください。',
    // 忘れたときは、管理者が再設定する（ADR-0020）。連絡先の具体的な名前・メールアドレス・電話番号は、書かない。SC-01-2
    forgotPassword: 'パスワードを忘れたときは、管理者に連絡してください。',
  },
  passwordInput: {
    // 名前に「パスワード」を含めない（欄のラベルでの検索が、欄とボタンの 2 件にならないように）。状態は aria-pressed で伝える
    toggle: '入力した文字を表示',
    capsLockOn: 'Caps Lock がオンです。大文字で入力されます。',
  },
  changePassword: {
    title: 'パスワードの変更',
    lead: '現在のパスワードを入力して、新しいパスワードを決めます。変更すると、ほかの端末のログインは、解除されます。',
    forcedNotice:
      '管理者が決めたパスワードは、一時のものです。新しいパスワードを決めてください。変更するまで、ほかの操作はできません。',
    current: '現在のパスワード',
    next: '新しいパスワード',
    confirm: '新しいパスワード（確認）',
    policyHint: '8文字以上で、英大文字・英小文字・数字を含めてください。',
    submit: 'パスワードを変更する',
    submitting: '変更中…',
    currentRequired: '現在のパスワードを入力してください。',
    newRequired: '新しいパスワードを入力してください。',
    confirmMismatch: '新しいパスワード（確認）が一致しません。',
    sameAsCurrent: '新しいパスワードは、現在のパスワードと違うものにしてください。',
    link: 'パスワードの変更',
    changed: 'パスワードを変更しました。',
    changedFor: (userName: string) =>
      `${userName}のパスワードを変更しました。決めたパスワードは一時のもので、次のログインで、本人が決め直します。`,
    target: '対象のユーザー',
    adminLead:
      '新しいパスワードを決めます。決めたパスワードは、一時のものです。対象のユーザーは、次のログインで、自分で決め直します。ログイン中の端末は、ログインが解除されます。',
  },
  profile: {
    title: 'ユーザー名の変更',
    lead: 'ログインしているご自身のユーザー名を変えます。ユーザーID・ロールは、変えられません。パスワードは、「パスワードの変更」から変えます。',
    userId: 'ユーザーID',
    userName: 'ユーザー名',
    submit: 'ユーザー名を変更する',
    submitting: '変更中…',
    nameRequired: 'ユーザー名を入力してください。',
    nameTooLong: 'ユーザー名は200文字以内で入力してください。',
    saved: 'ユーザー名を変更しました。',
    link: 'ユーザー名の変更',
  },
  layout: {
    skipToContent: '本文へ移動',
    menu: 'メニュー',
    /** ヘッダーの ☰（サイドメニューの開閉。状態は、aria-expanded で示す）。 */
    toggleMenu: 'メニューの開閉',
    closeMenu: 'メニューを閉じる',
    collapseSidebar: 'サイドバーを閉じる',
    equipment: '対象の設備',
    unreadNotifications: '未読の通知',
    unreadUnknown: '取得できません',
    unreadCount: (count: number) => `${String(count)}件`,
    unreadUnknownBadge: '—',
    lastReceived: '最終のデータ取得',
    notReceived: '未取得',
    /** 手動のみの運用（自動取り込みが有効でない）のヘッダー。最終の手動入力の日時。 */
    lastManualInput: '最終の手動入力',
    noManualInput: 'まだありません',
    stale: '古い',
    user: 'ログイン中のユーザー',
    /** ユーザーメニュー（ポップアップ）の名前。 */
    userMenu: 'ユーザー',
    logout: 'ログアウト',
  },
  /** ヘッダーのテーマのメニュー。 */
  theme: {
    label: 'テーマ',
    system: 'システム',
    systemDefault: 'システム（既定）',
    light: 'ライト',
    dark: 'ダーク',
  },
  /** ユーザーメニューの「ライセンス」（ダイアログ）。 */
  licenses: {
    link: 'ライセンス',
    title: 'ライセンス',
    intro:
      'このシステムでは、次のオープンソースソフトウェアを使っています。それぞれのライセンスの本文（著作権表示を含む）は、項目を開くと表示します。',
    listLabel: 'オープンソースソフトウェア',
    loading: '読み込んでいます…',
    loadFailed:
      'ライセンスの情報を読み込めませんでした。画面を再読み込みして、もう一度お試しください。',
  },
  nav: {
    dashboard: 'ダッシュボード',
    dataEntry: 'データ入力',
    entryList: '入力済みデータ一覧',
    history: '変更履歴',
    observations: '計測データ',
    interventions: '人の介入',
    settings: '設定',
    equipment: 'ハウス・設備',
    ingestionStatus: '取り込み状況',
    ingestionLogs: '取り込みのログ',
    federation: '農業情報基盤連携',
    users: 'ユーザー',
    pushSettings: '通知の設定',
  },
  dashboard: {
    title: 'ダッシュボード',
    // 区画の見出しは、見分けがつく名前にする: 「現在」（重点 2 観点のカード）／「期間の評価」（先頭に状態ごとの内訳、続いて 10 観点のカード）
    /** 「現在」セクションの見出しの帯（重点 2 観点の大きなカード）。 */
    currentTitle: '現在',
    /** 「期間の評価」セクションの見出しの帯。判定の対象期間を、見出しに示す（カードごとには示さない）。 */
    periodTitle: '期間の評価',
    /** 見出しの対象期間。期間を選んでいないときは、既定の期間（全観点で同じ）。選んだときは、選んだ期間。 */
    periodTitleWithPeriod: (periodLabel: string) => `期間の評価（${periodLabel}）`,
    /** 「現在」の評価がまだない重点観点のカードの 1 行。 */
    currentNotEvaluated: 'まだ評価されていません。',
    /** 区画の評価の時刻。 */
    cardEvaluatedAt: '評価',
    /** 「期間の評価」の先頭の、状態ごとの観点の数の内訳（ドーナツ＋表。見える見出しはない）。表の名前（読み上げ用。見えない）。総数を含める。 */
    breakdownCaption: (total: number) => `状態ごとの観点の数（全 ${total} 観点）`,
    breakdownColumnStatus: '状態',
    breakdownColumnCount: '件数',
    breakdownColumnShare: '割合',
    /** 状態の意味の列（STATUS_MEANINGS。「状態の見かた」の代わり）。 */
    breakdownColumnMeaning: '意味',
    /** ドーナツの中央の、総数の下の小さな単位。 */
    breakdownCenterUnit: '観点',
    /** 吹き出し・読み上げの、該当する観点がないとき。 */
    breakdownNone: '該当なし',
    breakdownShare: (percent: number) => `${percent}%`,
    /** 行の説明（読み上げ用。見えない）。該当する観点の名前を並べる。 */
    breakdownDescription: (names: readonly string[]) => `該当する観点: ${names.join('、')}`,
    /** ダッシュボードの対象（ハウス単位）の欄の名前（ラベル・読み上げ名）。ヘッダーの「対象の設備」から移した。簡略に「対象」。 */
    targetFacility: '対象',
    /** ダッシュボードの期間の欄の名前（視点〔短期・長期〕は、ない）。 */
    periodShort: '期間',
    refresh: '更新',
    refreshing: '更新中…',
    horizon: '視点',
    horizonShort: '短期',
    horizonLong: '長期',
    period: '期間',
    periodDays: { 1: '直近 24 時間', 7: '直近7日', 30: '直近30日', 60: '直近60日', 90: '直近90日' },
    /**
     * 見出しの帯の名前（見出し行に、最終のデータ取得・最終の評価〔囲み〕と、警告のバッジを示す。開くと、データの状態の通知〔コールアウト〕と、更新の仕組みの説明を示す。
     * 既定は、警告がなければ閉、あれば開）。
     */
    dataInfo: 'データの情報',
    /** 見出し行の警告バッジ（アイコン＋短い文言。警告ごと。情報の通知〔手動のみの運用・未取得〕には付けない）。 */
    dataStaleBadge: '古いデータあり',
    evaluationStaleBadge: '評価が更新されていない',
    /** 「推奨アクション」の帯（ADR-0028 の D-2）。全観点のうち、異常・注意のものだけを、項目として示す。 */
    actionsTitle: '推奨アクション',
    /** 項目が示す評価のラベル（文字で示す。「現在」は短期の評価、「期間の評価」は長期の評価）。 */
    actionScope: { current: '現在', period: '期間の評価' },
    /** 古いデータで判定した「現在」に付ける、丸いタグ（カード・推奨アクションの項目・観点の詳細の「現在」の見出し）。 */
    staleDataTag: '古いデータ',
    /** 項目の「対象: 設備名」（悪い設備。設備が複数のときだけ）。 */
    actionTarget: (equipmentName: string) => `対象: ${equipmentName}`,
    /** 0 件のときの 1 行。 */
    actionsEmpty: '対応が必要な観点はありません。',
    /** 0 件で、判定できていない観点があるとき、同じ行に示す文（観点名は、「・」でつなぐ）。 */
    actionsEmptyWithUnknown: (names: readonly string[]) =>
      `対応が必要な観点はありません（判定できていない観点: ${names.join('・')}）。`,
    /** 「収穫の情報」の帯（ADR-0028 の D-3）。タイルは、本日・今月の収穫量（単位は、収穫数の項目の定義の単位）。 */
    harvestInfo: '収穫の情報',
    harvestToday: '本日の収穫量',
    harvestMonth: '今月の収穫量',
    /** 本日の記録がないとき（値は「—」。0 では代用しない）の小さな注記。 */
    harvestTodayEmpty: '本日の記録がありません。',
    /** ミニ棒グラフ。題名は見える。読み上げ用の表の名前にもなる。 */
    harvestChartRecentTitle: '直近 7 日の日ごとの収穫数',
    harvestChartMonthTitle: '今月の日ごとの収穫数',
    harvestChartToday: '今日',
    harvestChartDate: '日付',
    harvestChartCount: '収穫数',
    harvestChartMissing: '記録なし',
    harvestChartManual: '（手動入力）',
    harvestForecastLabel: '今月の見込み',
    harvestForecastBasis: '（直近 7 日の日平均が続いた場合）',
    harvestForecastUnavailable: '（データが足りないため）',
    /** 注記（タイルの下に、該当するものだけを 1 か所にまとめる）。日付は「12/9」の形で、「・」でつなぐ。 */
    harvestNoteManualMonth: (dates: readonly string[]) =>
      `※ 手動入力の値を含む（${dates.join('・')} の ${String(dates.length)} 日分）`,
    harvestNoteManualToday: '※ 本日は、手動入力の値',
    harvestNoteStale: (robotCount: number, unavailableCount: number) =>
      `※ ${String(robotCount)} 台中 ${String(unavailableCount)} 台のデータが古いため、少ない可能性があります。`,
    lastReceivedAt: '最終のデータ取得',
    freshnessStale: 'データが古くなっています。取り込みの状況を確認してください。',
    freshnessManual:
      '自動取り込みが有効でないため、手動入力のデータで評価しています。「古い」「未取得」の警告は、出しません。',
    /** 古い設備の名前（先頭の 3 つ。残りは「ほか N 件」）。全件は、開くと示す一覧（staleEquipmentList）に出す（ADR-0016 の D-12）。 */
    staleEquipment: (names: readonly string[], rest: number) =>
      `古い設備: ${names.map((name) => `「${name}」`).join('')}${rest > 0 ? `ほか ${String(rest)} 件` : ''}`,
    staleEquipmentList: (count: number) => `古い設備の一覧（${String(count)} 件）`,
    staleEquipmentName: '設備名',
    staleEquipmentLastReceived: '最終の受信日時',
    staleEquipmentThreshold: '基準（分）',
    staleEquipmentMinutes: (minutes: number) => `${String(minutes)} 分`,
    /** 評価が更新されていない警告（SC-02-6）。評価のジョブが止まると、古い状態が、現在のものに見えるため。 */
    evaluationStale: (evaluatedAt: string) =>
      `評価が更新されていません（最終の評価: ${evaluatedAt}）。評価の処理が止まっている可能性があり、表示のステータスは、現在の状態と違うことがあります。`,
    /** 「データの情報」の帯の、「最終の評価」の説明（ADR-0014。手動入力の保存後の反映の遅れを含む）。 */
    evaluatedAtHintName: '最終の評価',
    evaluatedAtHint: (staleMinutes: number) =>
      `ステータスは、${String(EVALUATION_INTERVAL_MINUTES)} 分ごとの定期の評価で更新されます。手動入力を保存しても、ステータスへの反映に、最大 ${String(EVALUATION_INTERVAL_MINUTES)} 分かかることがあります。${String(staleMinutes)} 分以上更新されないときは、警告を出します。`,
    /** 「データの情報」の帯の、「最終のデータ取得」の説明（SC-11-9。ADR-0016 の D-11・D-12）。 */
    lastReceivedHintName: '最終のデータ取得',
    lastReceivedHint: (refreshSeconds: number) =>
      `画面は、${String(refreshSeconds)} 秒ごとに更新されますが、新しいデータが増えるのは、設備ごとの取得間隔ごとです（取得間隔は、設備ごとの「接続設定」で設定します）。設備の「接続設定」の「自動取り込みを有効にする」を外すと、手動のみの運用になり、「データが古い」の警告は出なくなります。`,
    lastManualInputHintName: '最終の手動入力',
    lastManualInputHint:
      '自動取り込みが有効でない（手動のみの運用の）ときは、最終のデータ取得の代わりに、最後に手動入力した日時を示します。「データが古い」の警告は出ません。自動取り込みは、設備ごとの「接続設定」の「自動取り込みを有効にする」で、有効にできます。',
    freshnessNone:
      'データがまだ取り込まれていません。データ入力または取り込み設定を確認してください。',
    noEquipment: '設備が登録されていません。設備を登録してください。',
    noViewableFacility: '閲覧できるハウスが割り当てられていません。管理者に連絡してください。',
    evaluatedPeriod: '判定の対象期間',
    customCriteria: 'カスタムの判断基準',
    notEvaluated: '評価がまだ行われていません。',
    evaluatedAt: '最終の評価',
    goDataEntry: 'データ入力へ',
    goIngestion: '取り込みへ',
  },
  /** ヘルプヒント（「?」）と、折りたたみ式の凡例。 */
  help: {
    /** ヘルプヒントのボタンの名前（読み上げ）。対象の名前を含める。 */
    hintLabel: (name: string) => `${name}の説明`,
    example: '例',
    qualityLegendTitle: 'データの状態の見かた',
    usedInEvaluation: '評価に使います',
    notUsedInEvaluation: '評価に使いません',
    qualityLegendNote: '評価に使える値が足りないときは、観点の状態が「不明」になります。',
  },
  viewpoint: {
    breadcrumb: 'パンくず',
    backToDashboard: 'ダッシュボード',
    /** ダッシュボードから開く、観点の詳細の右からのドロワー。 */
    drawer: {
      label: (viewpointName: string) => `${viewpointName}の詳細`,
      close: '観点の詳細を閉じる',
      openAsPage: 'ページで開く',
      /** 観点どうしの移動（ダッシュボードの観点の並びで、前後へ。SC-03-6）。 */
      navLabel: '観点の移動',
      previous: '前の観点',
      next: '次の観点',
    },
    /** 異常・注意の観点から、データ入力（UC-06）へ移るリンク（SC-02-10）。 */
    equipment: '対象の設備',
    diagnosis: '診断結果',
    diagnosticMessage: '診断メッセージ',
    recommendedAction: '推奨アクション',
    /** 診断結果の 2 つの欄（FR-5.6）。 */
    currentTitle: '現在',
    /** 「現在」の見出しに添える、観点ごとの基準（ADR-0028 の D-1）。収穫速度・環境適応性は最新の値（記録の時刻つき）。 */
    currentTitleWithBasis: (basis: string) => `現在 ─ ${basis}`,
    currentBasisLatest: (recordedTime: string | null) =>
      recordedTime === null ? '最新の値' : `最新の値（${recordedTime} の記録）`,
    /** 古いデータで判定した「現在」の値の注記（古さの上限を超えた値も、本日の記録なら、使って判定する。設備の今の状態と違う可能性を伝える）。 */
    currentStaleValueNote: (recordedTime: string) =>
      `この値は ${recordedTime} の記録です（古いデータのため、設備の今の状態と違う可能性があります）。`,
    /** 収穫速度の「現在」の欄だけに添える注記（累積値であること）。 */
    currentCumulativeNote: '最新の累積値です。',
    periodTitle: '期間の評価',
    notEvaluated: 'この観点は、まだ評価されていません。データの取り込み・入力後に表示されます。',
    notApplicable: 'ハウスまたは対象の設備を選び直してください。',
    /**
     * 評価しない設備を選んでいるときの案内。観点の名称が分かるときは、名称を添える。
     * evaluatedBy: その観点を評価する設備の種類の表示名（ハウスを除く。ロボット・センサー）。空なら、ハウスだけで評価する。
     */
    notApplicableEvaluatedBy: (
      viewpointName: string | undefined,
      evaluatedBy: readonly string[],
      selectedTypeLabel: string,
    ) => {
      const subject = `この観点${viewpointName === undefined ? '' : `（${viewpointName}）`}`;
      const where =
        evaluatedBy.length === 0
          ? 'ハウスの評価です'
          : `${[...evaluatedBy, 'ハウス'].join('と')}で評価します`;
      return `${subject}は、${where}（${selectedTypeLabel}では評価しません）`;
    },
    /** 設備の種類の短い表示名（案内の文中用）。 */
    equipmentTypeShort: { FACILITY: 'ハウス', ROBOT: 'ロボット', SENSOR: 'センサー' },
    showFacility: (facilityName: string) => `ハウス「${facilityName}」を表示`,
    basis: '根拠の指標',
    metric: '指標',
    value: '値',
    judgement: '判定',
    primaryMark: '主要',
    statusRow: 'ステータス（名称）',
    noJudgement: '判定なし',
    criteria: '判断基準',
    criteriaIndicator: '指標',
    criteriaLabel: '条件名',
    criteriaChanged: '変更済み',
    criteriaDefault: '既定値',
    criteriaStatusNote:
      '「現在」の評価では、ステータスコードのカテゴリ（正常・注意・異常）でも判定します（「期間の評価」では使いません）。設定は、メニューの「ステータスコード」で行います。',
    editCriteria: '判断基準を編集',
    statusCodeSettings: 'ステータスコード',
    trend: '推移',
    trendPeriod: '推移の期間',
    trendAverage: '期間の値',
    trendNoData: 'この期間のデータがありません。',
    /** 折れ線グラフの、読み上げの名前。 */
    lineChartLabel: (title: string, bucketCount: number) =>
      `${title}の推移（${String(bucketCount)}区間にデータあり）`,
    /** 判断基準の帯の、読み上げの名前。 */
    zoneBarLabel: (title: string, summary: string) => `${title}の判断基準（${summary}）`,
    chartReadoutHint: '点を選ぶと、日時・値・状態を表示します（キーボードは、矢印キー）。',
    chartReadoutTime: '日時',
    chartReadoutValue: '値',
    chartReadoutStatus: '状態',
    chartPointLabel: (time: string, value: string) => `${time}: ${value}`,
    trendHourly: '1時間ごと',
    trendDaily: '日ごと',
    chartLegend: '背景の色は、判断基準の区分（正常・注意・異常）を示します。',
    /** 推移のグラフの背景の帯の説明（ADR-0017 D-24）。 */
    chartBandNote: '背景の帯は、現在の基準です（過去の評価は、当時の基準のままです）。',
    /** ハウスで、配下の設備が複数のときの、設備ごとの線の説明（ハウスの評価の結果と同じ規則）。 */
    chartEquipmentNote:
      'ハウスは、配下の設備ごとの線を示します。太い線は、ハウスの結果と同じ規則で選んだ、最悪の設備の値です（区間ごとに、判定後のステータスが最も悪い設備。「不明」は除き、同じ悪さは登録順で先頭）。期間の値も、最悪の設備の値です。',
    chartEquipmentLegend: '線の凡例',
    chartEquipmentWorstLine: '最悪の設備（太い実線）',
    chartEquipmentWorst: '最悪',
    chartEquipmentNoValue: '—',
    /** 評価の推移の説明（ADR-0017 D-25。名前の変更は、ADR-0032 の見直しの記録）。 */
    statusHistoryNote:
      '観点の評価（最終ステータス）が、いつ、どう変わったかの履歴です。連携と同じ履歴で、期間を変えても同じです。',
    /** 「現在」の評価を持つ観点（収穫速度・環境適応性）の、最終ステータスと通知の説明（ADR-0032・ADR-0033）。 */
    statusHistoryNoteCurrent:
      'この観点は、「現在」と「期間の評価」のうち、悪い方の履歴です。通知は、「現在」と「期間の評価」のそれぞれで判定するため、この履歴と時刻が違うことがあります。',
    statusHistory: '評価の推移',
    statusHistoryGroupLabel: (count: number) => `評価の推移（${String(count)} 区間）`,
    /** 評価の推移の区間のボタンの名前（読み上げ用）。 */
    statusSegmentLabel: (from: string, to: string, status: string) =>
      `${from} から ${to}: ${status}`,
    /** 最後の区間の終わり。 */
    statusHistoryNow: '現在',
    statusHistoryReadoutHint:
      '帯の区間を選ぶと、期間・ステータスを表示します（キーボードは、矢印キー）。',
    statusHistoryReadoutPeriod: '期間',
    statusHistoryReadoutStatus: 'ステータス',
    statusHistoryPrevious: '前の区間',
    statusHistoryNext: '次の区間',
    statusHistoryLegend: '評価の推移の凡例',
    statusHistoryNone: 'この期間に記録されたステータスの変化はありません。',
    previousPage: '前へ',
    nextPage: '次へ',
    observedAt: '計測日時',
    item: '項目',
    source: '取得元',
    quality: '状態',
    toObservations: '計測データ一覧へ',
  },
  satisfaction: {
    title: '満足度',
    overall: '総合満足度',
    overallNote: '満足度以外の9観点の平均（小数第1位）',
    radar: '観点別の満足度（レーダーチャート）',
    radarLabel: (enteredCount: number) =>
      `観点別の満足度（レーダーチャート）（${String(enteredCount)}観点が入力済み）`,
    scale: '1〜5スター',
    /** レーダーチャートの背景の説明。 */
    radarBandNote:
      '背景は、総合満足度の判断基準（正常・注意・異常の範囲）です。範囲の名称と条件は、真上の軸の脇に示します（現在の基準。変更は、判断基準の編集から）。',
    missingTitle: '未入力の観点があります',
    missingLead:
      '評価は「不明」です。新しい入力は、9観点すべてが必須です。以前の、一部の観点だけの入力が残っている（期間内の最新の入力に、値のない観点がある）ため、以前の入力を修正して、または新しく、9観点すべてを入力してください。',
    noInputTitle: '期間内に、満足度の入力がありません',
    noInputLead:
      '評価は「不明」です。満足度は、入力者ごとの、期間内の最新の入力で評価します。月に 1 回を目安に、9観点すべてを入力してください。入力が遅れると、前回の入力が期間から外れて「不明」になります（期間を長くすると、前回の入力が含まれることがあります）。',
    notEntered: '未入力',
    scores: '観点ごとの満足度',
    goDataEntry: 'データ入力へ',
  },
  placeholder: {
    screen: '画面',
  },
  notFound: {
    title: 'ページが見つかりません',
    hint: 'URL が違っているか、ページが移動した可能性があります。',
    back: 'ダッシュボードへ戻る',
  },
} as const;
