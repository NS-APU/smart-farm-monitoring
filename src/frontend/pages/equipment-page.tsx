/**
 * SC-10 設備管理（UC-12。FR-2）。ハウス → ロボット／環境センサーの階層の表示と、登録・変更・削除（論理削除。確認を求める）。
 * 設備IDは一意（重複はエラー）。ロボット・センサーは、ハウスに属する。変更は、取り込み・評価・表示に反映される。
 * 設備を変更する権限（equipment:manage）がなければ、参照のみ。
 * ハウスの行には、ユーザーを管理する権限（user:manage）があれば、閲覧できる一般ユーザーを示し、割り当てる操作を出す（
 * ハウス側から、一般ユーザーを個別に割り当てる。管理者は、すべてのハウスを閲覧できる）。
 * ロボット・環境センサーの行には、「接続設定」のダイアログを開く操作を持つ（取り込みの参照権限 ingestion:read がある利用者だけ。
 * ファイルパス・取得間隔・自動取り込み・設備ごとの接続。ADR-0026・ADR-0031）。登録・修正のダイアログには、持たない。
 */

import { useCallback, useState, type ReactNode } from 'react';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import {
  deleteEquipment,
  getEquipmentDeletions,
  getFacilityAccess,
} from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useAppState } from '../components/app-state.tsx';
import { ConnectionSettingsDialog } from '../components/connection-settings-dialog.tsx';
import { ConfirmDialog, FormError, PermissionNotice } from '../components/form-controls.tsx';
import { EmptyState, ErrorView, LoadingView } from '../components/state-views.tsx';
import { usePermission } from '../hooks/use-permission.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { useQueryParams } from '../hooks/use-query-params.ts';
import { useCrudNotice } from '../hooks/use-crud-notice.ts';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { withEvaluationNote } from '../lib/evaluation-note.ts';
import { PATHS } from '../router/paths.ts';
import { Link } from '../router/router.tsx';
import { Icon } from '../components/icon.tsx';
import { Modal } from '../components/modal.tsx';
import { FacilityAccessPanel } from './facility-access-panel.tsx';
import { ResultNotice } from '../components/result-notice.tsx';
import { ChildForm } from './equipment/child-form.tsx';
import { EditForm } from './equipment/edit-form.tsx';
import { EquipmentDeletions } from './equipment/equipment-deletions.tsx';
import { EquipmentTable } from './equipment/equipment-table.tsx';
import { FacilityForm } from './equipment/facility-form.tsx';
import type { NextStep } from './equipment/types.ts';

const TEXT = MESSAGES.equipment;
/** 削除中の設備の表示を、読み直す間隔（ミリ秒）。削除は、ジョブが 1 分ごとに進める（D-28）。 */
const DELETIONS_REFRESH_MS = 30_000;

export function EquipmentPage(): ReactNode {
  const { api } = useAuth();
  const { equipmentTree, equipmentList, equipmentError, reloadEquipment } = useAppState();
  const canManage = usePermission('equipment:manage');
  // 閲覧の割り当て（ハウスごと）は、ユーザーを管理する権限がある利用者だけ（API も、その権限を要求する）
  const canAssign = usePermission('user:manage');
  const fetchAccess = useCallback(
    async () => (canAssign ? await getFacilityAccess(api) : undefined),
    [api, canAssign],
  );
  const access = usePolling(fetchAccess);
  // 削除中の設備（設備を削除すると、設備はすぐ一覧から外れ、データは、ジョブが削除する。D-28）
  const fetchDeletions = useCallback(
    async () => (canManage ? await getEquipmentDeletions(api) : undefined),
    [api, canManage],
  );
  const deletions = usePolling(fetchDeletions, DELETIONS_REFRESH_MS);
  const { reload: reloadDeletions } = deletions;
  const submit = useSubmit();
  const query = useQueryParams();
  const [assigning, setAssigning] = useState<Equipment | undefined>(undefined);
  const crud = useCrudNotice<Equipment>();
  const { deleting, notice } = crud;
  const [connectingChosen, setConnectingChosen] = useState<Equipment | undefined>(undefined);
  // 登録のダイアログ（ハウス／ロボット・環境センサー）
  const [adding, setAdding] = useState<'facility' | 'child' | undefined>(undefined);
  const [nextStep, setNextStep] = useState<NextStep | undefined>(undefined);
  const editParam = query.get('edit');
  const editing =
    crud.editing ??
    (canManage && editParam !== ''
      ? equipmentList.find((item) => item.equipmentId === editParam)
      : undefined);
  // 「接続設定」のダイアログは、取り込みの参照権限がある利用者だけ（設備ごとの接続は、取り込みの設定）。
  // 取り込み状況の画面から開くリンク（?connect=設備ID）でも開く
  const canReadIngestion = usePermission('ingestion:read');
  const connectParam = query.get('connect');
  const connecting = canReadIngestion
    ? (connectingChosen ??
      (connectParam !== ''
        ? equipmentList.find(
            (item) => item.equipmentId === connectParam && item.equipmentType !== 'FACILITY',
          )
        : undefined))
    : undefined;

  const facilities = equipmentTree?.facilities.map((entry) => entry.facility) ?? [];

  /** ハウスの配下の設備の名称（削除の確認で、影響の範囲を示す。V-200）。 */
  function childNamesOf(facility: Equipment): string[] {
    return (
      equipmentTree?.facilities
        .find((entry) => entry.facility.equipmentId === facility.equipmentId)
        ?.children.map((child) => child.name) ?? []
    );
  }

  async function confirmDelete(target: Equipment): Promise<void> {
    const result = await submit.run(() => deleteEquipment(api, target.equipmentId));
    crud.closeDeleting();
    if (result.ok) {
      crud.setNotice(withEvaluationNote(TEXT.deleted, result.value.evaluation));
      reloadEquipment();
      reloadDeletions();
    }
  }

  function closeEditing(): void {
    crud.closeEditing();
    if (editParam !== '') {
      query.set({ edit: undefined });
    }
  }

  function closeConnecting(): void {
    setConnectingChosen(undefined);
    if (connectParam !== '') {
      query.set({ connect: undefined });
    }
  }

  function done(message: string, next?: NextStep): void {
    closeEditing();
    closeConnecting();
    setAdding(undefined);
    crud.setNotice(message);
    setNextStep(next);
  }

  let body: ReactNode;
  if (equipmentError !== undefined) {
    body = <ErrorView error={equipmentError} onRetry={reloadEquipment} />;
  } else if (equipmentTree === undefined) {
    body = <LoadingView />;
  } else if (equipmentTree.facilities.length === 0) {
    body = (
      <EmptyState testId="equipment-empty">
        <p>{TEXT.empty}</p>
      </EmptyState>
    );
  } else {
    body = (
      <EquipmentTable
        items={equipmentList}
        canManage={canManage}
        canAssign={canAssign}
        canReadIngestion={canReadIngestion}
        onEdit={(equipment) => {
          setNextStep(undefined);
          crud.edit(equipment);
        }}
        onConnect={(equipment) => {
          crud.clearNotice();
          setNextStep(undefined);
          setConnectingChosen(equipment);
        }}
        onAssign={(equipment) => {
          crud.clearNotice();
          setAssigning(equipment);
        }}
        onDelete={crud.remove}
      />
    );
  }

  return (
    <div className="equipment-page">
      <div className="page-head">
        <h1>{TEXT.title}</h1>
      </div>
      <p className="muted">{TEXT.lead}</p>
      {canManage ? null : <PermissionNotice message={TEXT.readOnly} />}
      <ResultNotice message={notice} testId="equipment-notice" />
      {nextStep === 'registerChild' && canManage ? (
        <div className="notice notice-info" data-testid="equipment-next-step">
          <Icon name="info" size={18} />
          <p>{TEXT.nextAfterFacility}</p>
          <button
            type="button"
            data-testid="equipment-next-register-child"
            onClick={() => {
              crud.clearNotice();
              setNextStep(undefined);
              setAdding('child');
            }}
          >
            {TEXT.nextRegisterChild}
          </button>
        </div>
      ) : null}
      {nextStep === 'dataEntry' ? (
        <div className="notice notice-info" data-testid="equipment-next-step">
          <Icon name="info" size={18} />
          <p>{TEXT.nextAfterChild}</p>
          <Link to={PATHS.dataEntry} data-testid="equipment-next-data-entry">
            {TEXT.nextGoDataEntry}
          </Link>
        </div>
      ) : null}
      <FormError message={submit.formMessage} />
      <EquipmentDeletions data={deletions.data} />
      <section className="panel" aria-label={TEXT.title}>
        {canManage ? (
          <div className="table-toolbar">
            <button
              type="button"
              onClick={() => {
                crud.clearNotice();
                setNextStep(undefined);
                setAdding('facility');
              }}
            >
              {TEXT.openAddFacility}
            </button>
            <button
              type="button"
              onClick={() => {
                crud.clearNotice();
                setNextStep(undefined);
                setAdding('child');
              }}
            >
              {TEXT.openAddChild}
            </button>
          </div>
        ) : null}
        {body}
      </section>
      {canAssign && assigning !== undefined && access.data !== undefined ? (
        <Modal
          title={TEXT.facilityAccess.panelTitle}
          size="wide"
          testId="facility-access-dialog"
          onClose={() => {
            setAssigning(undefined);
          }}
        >
          <FacilityAccessPanel
            key={assigning.equipmentId}
            facility={assigning}
            entry={access.data.facilities.find((item) => item.facilityId === assigning.equipmentId)}
            users={access.data.users}
            onSaved={(message) => {
              setAssigning(undefined);
              crud.setNotice(message);
              access.reload();
            }}
            onCancel={() => {
              setAssigning(undefined);
            }}
          />
        </Modal>
      ) : null}
      {canManage && editing !== undefined ? (
        <Modal
          title={TEXT.dialogTitles.edit[editing.equipmentType]}
          testId="equipment-edit-dialog"
          onClose={closeEditing}
        >
          <EditForm
            key={editing.equipmentId}
            equipment={editing}
            facilities={facilities}
            onDone={done}
            onCancel={closeEditing}
          />
        </Modal>
      ) : null}
      {connecting === undefined ? null : (
        <Modal
          title={TEXT.connectionDialog.title}
          testId="connection-settings-dialog"
          onClose={closeConnecting}
        >
          <ConnectionSettingsDialog
            key={connecting.equipmentId}
            equipment={connecting}
            onDone={done}
            onCancel={closeConnecting}
          />
        </Modal>
      )}
      {canManage && adding !== undefined ? (
        <Modal
          title={adding === 'facility' ? TEXT.dialogTitles.addFacility : TEXT.dialogTitles.addChild}
          testId="equipment-add-dialog"
          onClose={() => {
            setAdding(undefined);
          }}
        >
          {adding === 'facility' ? (
            <FacilityForm
              onDone={done}
              onCancel={() => {
                setAdding(undefined);
              }}
            />
          ) : (
            <ChildForm
              facilities={facilities}
              onDone={done}
              onCancel={() => {
                setAdding(undefined);
              }}
            />
          )}
        </Modal>
      ) : null}
      {deleting === undefined ? null : (
        <ConfirmDialog
          title={TEXT.dialogTitles.delete[deleting.equipmentType]}
          question={TEXT.deleteQuestion[deleting.equipmentType]}
          message={
            deleting.equipmentType === 'FACILITY' ? TEXT.deleteFacilityMessage : TEXT.deleteMessage
          }
          details={[{ label: TEXT.name, value: deleting.name }]}
          notes={
            deleting.equipmentType === 'FACILITY'
              ? [TEXT.deleteTargetsNote(childNamesOf(deleting)), ...TEXT.deleteNotes]
              : TEXT.deleteNotes
          }
          typedConfirmation={{
            label: TEXT.deleteTyped[deleting.equipmentType],
            expected: deleting.name,
          }}
          confirmLabel={MESSAGES.form.delete}
          busy={submit.busy}
          onConfirm={() => {
            void confirmDelete(deleting);
          }}
          onCancel={() => {
            crud.closeDeleting();
          }}
        />
      )}
    </div>
  );
}
