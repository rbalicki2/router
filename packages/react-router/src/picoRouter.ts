import { RouterCore, functionalUpdate } from '@tanstack/router-core'
import { isServer } from '@tanstack/router-core/isServer'
import {
  createDerivedNode,
  createSourceNode,
  endWriteBatch,
  readDerived,
  readDerivedNode,
  readSource,
  releaseRetain,
  retainDerivedNode,
  startWriteBatch,
  writeSource,
} from './vendor/pico-js/dist/index.mjs'
import { createServerStores } from './serverStores'
import type {
  CallingNode,
  DerivedNode,
  Retain,
} from './vendor/pico-js/dist/index.mjs'
import type { Observer, Readable } from '@tanstack/react-store'
import type { CreateRouterFn, GetStoreConfig } from '@tanstack/router-core'

/** Creates a React Router whose client stores use Pico. */
export const createPicoRouter: CreateRouterFn = (options) =>
  new RouterCore(options, getPicoStores)

const getPicoStores: GetStoreConfig = (opts) => {
  if (isServer ?? opts.isServer) {
    return createServerStores()
  }
  return createPicoClientStores()
}

function createPicoClientStores(): ReturnType<GetStoreConfig> {
  let caller: CallingNode | undefined
  let batchDepth = 0
  const writes = new Set<() => void>()
  const pending = new Set<() => void>()
  let publishing = false

  // Router events can read the new state midway through a Router batch.
  // Open Pico's write-only batches only while publishing pending sources.
  function commitWrites() {
    if (!writes.size) {
      return
    }
    startWriteBatch()
    try {
      for (const write of writes) {
        write()
      }
    } finally {
      writes.clear()
      endWriteBatch()
    }
  }

  // Pico callbacks can read a snapshot. React listeners can also navigate,
  // subscribe or unmount, so deliver them after the Pico update returns.
  function flush() {
    if (batchDepth) {
      return
    }
    commitWrites()
    if (publishing || !pending.size) {
      return
    }
    publishing = true
    try {
      for (const publish of pending) {
        pending.delete(publish)
        publish()
      }
    } finally {
      publishing = false
    }
  }

  function createSubscription<T>(
    node: () => DerivedNode<T>,
    get: () => T,
  ): Readable<T>['subscribe'] {
    const listeners = new Set<(snapshot: T) => void>()
    let retain: Retain<T> | undefined
    let version = 0
    const publish = () => {
      for (const listener of Array.from(listeners)) {
        if (listeners.has(listener)) {
          listener(get())
        }
      }
    }
    return (observer: Observer<T> | ((value: T) => void)) => {
      commitWrites()
      let seen = version
      const listen = (value: T) => {
        if (seen !== version) {
          seen = version
          if (typeof observer === 'function') {
            observer(value)
          } else {
            observer.next?.(value)
          }
        }
      }
      listeners.add(listen)
      if (!retain) {
        retain = retainDerivedNode(node(), () => {
          version++
          pending.add(publish)
        })
      }
      return {
        unsubscribe() {
          if (listeners.delete(listen) && !listeners.size && retain) {
            pending.delete(publish)
            releaseRetain(retain)
            retain = undefined
          }
        },
      }
    }
  }

  return {
    batch(fn) {
      batchDepth++
      try {
        fn()
      } finally {
        batchDepth--
        flush()
      }
    },
    createMutableStore<T>(initial: T) {
      let current = initial
      const source = createSourceNode(initial)
      const get = () => (caller ? readSource(caller, source) : current)
      const write = () => writeSource(source, current)
      return {
        get,
        set(valueOrUpdater: T | ((previous: T) => T)) {
          const value = functionalUpdate(valueOrUpdater, current)
          if (!Object.is(value, current)) {
            current = value
            if (batchDepth) {
              writes.add(write)
            } else {
              write()
              flush()
            }
          }
        },
        subscribe: createSubscription(
          () => createDerivedNode((ctx) => readSource(ctx, source)),
          get,
        ),
      }
    },
    createReadonlyStore<T>(read: () => T) {
      const node = createDerivedNode<T>((ctx) => {
        const previous = caller
        caller = ctx
        try {
          return read()
        } finally {
          caller = previous
        }
      })
      // useSyncExternalStore requires snapshot identity between writes, even
      // after the last listener unsubscribes. Router owns these two snapshots.
      retainDerivedNode(node)
      const get = () => {
        if (caller) {
          return readDerived(caller, node)
        }
        commitWrites()
        return readDerivedNode(node)
      }
      return { get, subscribe: createSubscription(() => node, get) }
    },
  }
}
