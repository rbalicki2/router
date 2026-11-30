import { batch, createAtom } from '@tanstack/react-store'
import { isServer } from '@tanstack/router-core/isServer'
import { createServerStores } from './serverStores'
import type { Readable } from '@tanstack/react-store'
import type { GetStoreConfig } from '@tanstack/router-core'

declare module '@tanstack/router-core' {
  export interface RouterReadableStore<TValue> extends Readable<TValue> {}
}
export const getStoreFactory: GetStoreConfig = (opts) => {
  if (isServer ?? opts.isServer) {
    return createServerStores()
  }
  return {
    createMutableStore: createAtom,
    createReadonlyStore: createAtom,
    batch: batch,
  }
}
