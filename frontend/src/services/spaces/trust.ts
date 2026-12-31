// What this person knows about others and about their confidential spaces,
// whatever the server says today. It lies in their Vault like a password:
// sealed, and part of the list that their Vault signs.

/** Somebody's keys, as this person took them for theirs. */
export interface PersonTrust {
  kind: 'person'
  id: string
  name: string
  kem: string
  sig: string
  seen_at: string
  /** When the two compared their security number; null when they never did. */
  compared_at: string | null
}

/** How far a space had come when this person last looked. */
export interface SpaceTrust {
  kind: 'space'
  id: string
  /** The digest of the first statement: it never changes. */
  first: string
  /** The newest statement, and its digest. */
  log: number
  head: string
  /** The number of the newest state. */
  state: number
}

export type TrustEntry = PersonTrust | SpaceTrust

export const trustName = (e: Pick<TrustEntry, 'kind' | 'id'>) => `${e.kind}:${e.id}`

export interface TrustStore {
  person: (id: string) => PersonTrust | undefined
  space: (id: string) => SpaceTrust | undefined
  put: (entry: TrustEntry) => Promise<void>
}
