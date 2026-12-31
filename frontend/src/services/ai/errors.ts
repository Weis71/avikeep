// services/ai/errors.ts — kept apart from workspace.ts and files.ts so the tool
// logic can be loaded (and tested) without the connection to the server.

export type WorkspaceErrorCode = 'locked' | 'not_found' | 'conflict' | 'collaborative' | 'failed'

/** Something that was refused or could not be done. The message is written for the model. */
export class WorkspaceError extends Error {
  constructor(readonly code: WorkspaceErrorCode, message: string) {
    super(message)
    this.name = 'WorkspaceError'
  }
}
