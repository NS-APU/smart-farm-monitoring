/**
 * API のパスの組み立て（パスの中の値は、すべて encodeURIComponent で符号化する。付け忘れを防ぐため、
 * 値を含むパスは、ここで組み立てる）。固定のパスは、各呼び出しに直接書く。
 */

const segment = encodeURIComponent;

export const API_PATHS = {
  viewpoint: (viewpointId: string) => `/viewpoints/${segment(viewpointId)}`,
  viewpointSeries: (viewpointId: string) => `/viewpoints/${segment(viewpointId)}/series`,
  viewpointCriteria: (viewpointId: string) => `/viewpoints/${segment(viewpointId)}/criteria`,
  viewpointCriteriaPreview: (viewpointId: string) =>
    `/viewpoints/${segment(viewpointId)}/criteria/preview`,
  viewpointCriteriaReset: (viewpointId: string) =>
    `/viewpoints/${segment(viewpointId)}/criteria/reset`,
  notificationRead: (notificationId: string) => `/notifications/${segment(notificationId)}/read`,
  notificationMemos: (notificationId: string) => `/notifications/${segment(notificationId)}/memos`,
  manualEntry: (entryId: string) => `/manual-entries/${segment(entryId)}`,
  intervention: (interventionId: string) => `/interventions/${segment(interventionId)}`,
  equipment: (equipmentId: string) => `/equipment/${segment(equipmentId)}`,
  statusCode: (code: string) => `/status-codes/${segment(code)}`,
  facilityAccess: (facilityId: string) => `/facility-access/${segment(facilityId)}`,
  user: (userId: string) => `/users/${segment(userId)}`,
  ingestionRun: (sourceId: string) => `/ingestion/${segment(sourceId)}/run`,
  /** 設備ごとの接続（ADR-0026）。 */
  ingestionEquipmentConnection: (equipmentId: string) =>
    `/ingestion/equipment/${segment(equipmentId)}/connection`,
  /** 設備ごとの取り込みの設定（ファイルパス・取得間隔・自動取り込み。ADR-0031）。 */
  ingestionEquipmentSettings: (equipmentId: string) =>
    `/ingestion/equipment/${segment(equipmentId)}/settings`,
  ingestionEquipmentCredentials: (equipmentId: string) =>
    `/ingestion/equipment/${segment(equipmentId)}/credentials`,
  ingestionEquipmentTest: (equipmentId: string) =>
    `/ingestion/equipment/${segment(equipmentId)}/test`,
  /** 取り込み用のファイルを置く（ADR-0027）。検査だけ（保存しない）と、置く。 */
  ingestionSourceFileCheck: (equipmentId: string) =>
    `/ingestion/equipment/${segment(equipmentId)}/source-file/check`,
  ingestionSourceFile: (equipmentId: string) =>
    `/ingestion/equipment/${segment(equipmentId)}/source-file`,
} as const;
