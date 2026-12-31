// Folder backups. Every field and every pack is sealed in the browser
// (services/backup/crypto.ts); this only moves ciphertext.
import type { BackupPackWire, BackupPlanWire, BackupSnapshotWire } from '../services/backup/types'
import { api } from './http'

const plan = (id: string) => `/backups/plans/${id}`

export const backupApi = {
  listPlans: () => api.get<{ plans: BackupPlanWire[]; stored_bytes: number }>('/backups/plans'),
  createPlan: (body: { id: string; key_enc: string; config_enc: string; lock_days: number }) =>
    api.post<{ plan: BackupPlanWire }>('/backups/plans', body),
  updatePlan: (id: string, body: { config_enc?: string; revision?: number; state_enc?: string; lock_days?: number }) =>
    api.patch<{ revision: number }>(plan(id), body),
  deletePlan: (id: string) => api.delete<{ freed_bytes: number }>(plan(id)),
  listPacks: (id: string) => api.get<{ packs: BackupPackWire[] }>(`${plan(id)}/packs`),
  // A Blob, so that exactly these bytes are sent: an array may be a part of a
  // larger buffer.
  putPack: (id: string, pack: string, kind: 'data' | 'manifest', bytes: Uint8Array, signal?: AbortSignal) =>
    api.put<{ pack: BackupPackWire; existing: boolean }>(`${plan(id)}/packs/${pack}`, new Blob([bytes as BlobPart]), {
      params: { kind }, headers: { 'Content-Type': 'application/octet-stream' }, signal,
    }),
  getPack: async (id: string, pack: string, signal?: AbortSignal): Promise<Uint8Array> => {
    const res = await api.get<ArrayBuffer>(`${plan(id)}/packs/${pack}`, { responseType: 'arraybuffer', signal })
    return new Uint8Array(res.data)
  },
  discardPacks: (id: string, ids: string[]) => api.post<{ discarded: number; freed_bytes: number }>(`${plan(id)}/packs/discard`, { ids }),
  listSnapshots: (id: string) => api.get<{ snapshots: BackupSnapshotWire[] }>(`${plan(id)}/snapshots`),
  commitSnapshot: (id: string, body: { id: string; manifest_pack_id: string; pack_ids: string[]; summary_enc: string }) =>
    api.post<{ snapshot: BackupSnapshotWire }>(`${plan(id)}/snapshots`, body),
  updateSnapshot: (id: string, snapshot: string, body: { pinned?: boolean; lock_days?: number }) =>
    api.patch<{ snapshot: BackupSnapshotWire }>(`${plan(id)}/snapshots/${snapshot}`, body),
  deleteSnapshots: (id: string, ids: string[]) =>
    api.post<{ deleted: string[]; locked: { id: string; locked_until: string }[]; freed_bytes: number }>(`${plan(id)}/snapshots/delete`, { ids }),
}
