import { useSyncExternalStore } from 'react'
import { importStore, type ImportState } from '../services/import/store'

/** The import under way. It changes many times a second while files are sent. */
export const useImportState = (): ImportState => useSyncExternalStore(importStore.subscribe, importStore.getState)
