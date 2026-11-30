import { expect, test, vi } from 'vitest'
import {
  createMemoryHistory,
  createPicoRouter,
  createRootRoute,
  createRouter,
} from '../src'

test.each([
  { engine: 'TanStack Store', makeRouter: createRouter },
  { engine: 'Pico', makeRouter: createPicoRouter },
])(
  'preserves React store reads and subscriptions through nested batches ($engine)',
  ({ makeRouter }) => {
    const router = makeRouter({
      history: createMemoryHistory(),
      routeTree: createRootRoute(),
    })
    const { status, location, __store } = router.stores
    const states: Array<string> = []
    const seen = vi.fn()
    const outer = status.subscribe({
      next(value) {
        states.push(value)
        location.set({ ...location.get(), hash: 'listener' })
      },
    })
    const hash = location.subscribe(seen)
    router.batch(() => {
      status.set('pending')
      expect(__store.get().status).toBe('pending')
      router.batch(() => {
        location.set({ ...location.get(), hash: 'nested' })
      })
      expect(seen).not.toHaveBeenCalled()
      expect(states).toEqual([])
    })
    expect(states).toEqual(['pending'])
    expect(seen.mock.calls.at(-1)?.[0].hash).toBe('listener')
    outer.unsubscribe()
    outer.unsubscribe()
    hash.unsubscribe()
    status.set('idle')
    expect(states).toEqual(['pending'])
    expect(router.state.status).toBe('idle')
    expect(router.state).toBe(router.state)
  },
)
