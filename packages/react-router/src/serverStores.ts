import {
  createNonReactiveMutableStore,
  createNonReactiveReadonlyStore,
} from '@tanstack/router-core'
import type { GetStoreConfig } from '@tanstack/router-core'

export function createServerStores(): ReturnType<GetStoreConfig> {
  return {
    createMutableStore: createNonReactiveMutableStore,
    createReadonlyStore: createNonReactiveReadonlyStore,
    batch: (fn) => fn(),
  }
}
