//#region src/nodes.d.ts
declare const sourceBrand: unique symbol;
declare const derivedBrand: unique symbol;
declare const retainBrand: unique symbol;
declare const callingNodeBrand: unique symbol;
/**
 * The node whose computation is running. A computation receives it and passes
 * it to `readSource` and `readDerived`. It has no runtime value of its own:
 * the engine passes the derived node being computed.
 */
type CallingNode = {
  readonly [callingNodeBrand]: true;
};
/**
 * Internal invariant: `dependentsStatus` is `DEPENDENTS_KNOWN_TO_BE_ALL_DIRTY`
 * from the source's creation or from a write until the next `readSource`.
 * A node leaves `DIRTY` only by a recompute, and a node joins the source's list
 * of dependents only through `readSource`.
 */
type SourceNode<in out TValue> = {
  readonly [sourceBrand]: (value: TValue) => TValue;
};
/**
 * Internal invariants of a derived node whose computation is not running:
 * - `UNCOMPUTED`: `value` is `undefined`, both dependency lists are empty, and
 *   the node has no dependents.
 * - `DIRTY`: `value` is the value of the last recompute, and no dependent is
 *   `CLEAN`. A lazy node has `MAYBE_DIRTY` or `DIRTY` dependents. A node
 *   with a callback is on the flush queue of the open batch or of the running flush.
 *   Only inside `markDirtyQueue`, or inside `markMaybeDirtyQueue` for a
 *   release, can a node with a callback that the marking has just put on the flush
 *   queue have `CLEAN` dependents, until the marking's walk that sets
 *   `MARKED_BEYOND` runs.
 * - `MAYBE_DIRTY`: as `DIRTY`. A node with a callback that marking reached only
 *   beyond another node with a callback is also on no flush queue: the change of the
 *   node below it puts it there, and if that node keeps its value, the node's
 *   value is current and a read verifies it.
 * - `CLEAN`: `value` is up to date, and every derived dependency is `CLEAN`.
 *
 * In every status, each edge in the node's dependency lists is in its
 * dependency's list of dependents. A node that is not `UNCOMPUTED` and is
 * unneeded is on the cleanup queue, or on the marked-unneeded list of the
 * running write, except a node that `readDerived` has brought up to date but
 * has not yet linked to the calling node by an edge.
 */
type DerivedNode<TValue> = {
  readonly [derivedBrand]: TValue;
};
type Retain<TValue> = {
  readonly [retainBrand]: TValue;
};
declare function createSourceNode<TValue>(value: TValue): SourceNode<TValue>;
/**
 * Returns an `UNCOMPUTED` derived node.
 *
 * Contract: `computation` is synchronous. `computation` reads other nodes
 * only through `readSource` and `readDerived`, called with the `callingNode`
 * that `computation` receives, and does not keep that `callingNode` for use
 * after it returns. `computation` does not write, start or end a batch, retain,
 * release, dispose, or call `readDerivedNode`.
 */
declare function createDerivedNode<TValue>(computation: (callingNode: CallingNode, previous: TValue | undefined) => TValue): DerivedNode<TValue>;
//#endregion
//#region src/batch.d.ts
/**
 * Opens a batch. Each write until the matching `endWriteBatch` marks at once, and
 * the flush of the outermost batch refreshes the nodes with callbacks. A
 * nested batch joins the open batch.
 *
 * Contract: each `startWriteBatch` is matched by one `endWriteBatch`, called outside
 * computations and `onChange` callbacks. Between them, the caller writes,
 * releases, and opens nested batches, and does not call `readDerivedNode` or
 * `retainDerivedNode`.
 */
declare function startWriteBatch(): void;
/**
 * Closes a batch. The outermost `endWriteBatch` flushes: it refreshes the nodes on
 * the flush queue, then calls the `onChange` of each retain of each node whose
 * value a refresh changed.
 *
 * Contract: as `startWriteBatch`.
 */
declare function endWriteBatch(): void;
/**
 * Stores `value` and marks the dependents of `source`. Outside a batch it
 * flushes before it returns, as a batch of one write does.
 *
 * Contract: called outside computations and `onChange` callbacks.
 */
declare function writeSource<TValue>(source: SourceNode<TValue>, value: TValue): void;
//#endregion
//#region src/cleanup.d.ts
/**
 * Pops one entry off the cleanup queue and disposes its node if the node is
 * still unneeded and not `UNCOMPUTED`. Disposing a node puts each of its
 * derived dependencies that becomes unneeded on the cleanup queue. Returns
 * whether the cleanup queue is non-empty.
 *
 * Contract: called outside computations, batches, and `onChange` callbacks.
 */
declare function disposeNext(): boolean;
/**
 * Disposes every unneeded node on the cleanup queue, and each node that a
 * disposal leaves unneeded.
 *
 * Guarantee: after `disposeNext` returns false, and after `disposeAll`
 * returns, the cleanup queue is empty and no scheduler call is pending.
 *
 * Contract: as `disposeNext`.
 */
declare function disposeAll(): void;
//#endregion
//#region src/schedule.d.ts
/**
 * `scheduler.schedule` is called with no arguments at the end of an outermost
 * operation after the cleanup queue went from empty to non-empty, or after a
 * `disposeOlderThanUpdates` that left entries. A `writeSource` to a source that
 * has no dependents, or that no computation read since the source was created
 * or last written, returns before that call. `schedule` may call `disposeAll`
 * synchronously. The default calls `disposeOlderThanUpdates(2)` once per call
 * of `schedule`, with the time of a `requestIdleCallback` callback where that
 * exists and of a 5 ms `setTimeout` task elsewhere, and requests another
 * callback or task only when that drain ran out of time before an old entry.
 * Assigning `scheduler.schedule` replaces the default.
 *
 * Contract: after a call, the scheduler calls `disposeNext` until it returns
 * false, calls `disposeAll`, or calls `disposeOlderThanUpdates` once.
 */
declare const scheduler: {
  schedule: () => void;
};
//#endregion
//#region src/older-than-updates.d.ts
/**
 * Disposes each node whose newest cleanup queue entry is at least `minAge`
 * updates old and that is still unneeded, where an update is a `writeSource`
 * or an `endWriteBatch` that ends outermost. Drains in between do not age an
 * entry. An entry's age counts from the first call of `disposeOlderThanUpdates`
 * after it was queued, so it can be short by the number of updates between its
 * enqueue and that call, and the entry is never freed early. Drops the older
 * entries of every node, and every entry of a node that is needed or
 * `UNCOMPUTED`. Keeps the newer entries, in their order, at the front of the
 * queue. The nodes that its disposals leave unneeded, and the nodes that
 * disposing those leaves unneeded in turn, it disposes in the same call: the
 * age rule applies to the entries that releases, unlinks, and top-level reads
 * queue, not to those that its own disposals queue. Returns the number of
 * entries still queued. When
 * that is not 0, pico-js calls `scheduler.schedule` again at the end of the
 * next outermost operation, so a scheduler that drains once per call never
 * runs while the app is idle.
 *
 * With `budget`, an `IdleDeadline` or a `performance.now()` timestamp, it
 * stops disposing when the budget runs out, but not before its first
 * disposal, and keeps the rest queued: the old entries with their ages, and
 * the entries that its disposals queued with cascade status, so the next
 * drain disposes them whatever `minAge` is. The scan of the whole queue that
 * precedes the disposals is not budgeted.
 *
 * Detects a `disposeNext`, `disposeAll`, or `takeUnneeded` since the last drain
 * that removed the entry at the last boundary, and then treats every entry as
 * queued at the current update count.
 *
 * Contract: `minAge` is an integer. Called outside computations, batches, and
 * `onChange` callbacks.
 */
declare function disposeOlderThanUpdates<TDeadline extends {
  timeRemaining(): number;
}>(minAge: number, budget?: TDeadline | number): number;
//#endregion
//#region src/pull.d.ts
/**
 * Returns the value of `source` and records it as a dependency of
 * `callingNode`.
 *
 * Contract: called only while the computation of `callingNode` runs.
 */
declare function readSource<TValue>(callingNode: CallingNode, source: SourceNode<TValue>): TValue;
/**
 * Brings `node` up to date, returns its value, and records it as a dependency
 * of `callingNode`.
 *
 * Contract: called only while the computation of `callingNode` runs.
 */
declare function readDerived<TValue>(callingNode: CallingNode, node: DerivedNode<TValue>): TValue;
//#endregion
//#region src/retain.d.ts
/**
 * Brings `node` up to date, adds a retain to the head of its retain list, and
 * returns the retain. A retained node keeps its value and its edges to its
 * dependencies until its last retain is released. A retain with an
 * `onChange` gives the node a callback.
 *
 * Guarantee: the flush calls `onChange` with the node's value once for each
 * update or outermost batch that changed the node's value, after the flush has
 * refreshed every node on the flush queue. The first recompute of a node does
 * not call `onChange`.
 *
 * Contract: called outside computations, `onChange` callbacks, and write
 * batch bodies, because retaining computes the node. `onChange` does not
 * write, start or end a batch, retain, release, or dispose. It may call
 * `readDerivedNode`.
 */
declare function retainDerivedNode<TValue>(node: DerivedNode<TValue>, onChange?: (value: TValue) => void): Retain<TValue>;
/**
 * Releases `retain`. A release that leaves the node unneeded puts the node on
 * the cleanup queue. The node keeps its value and its edges until a disposal,
 * or the marking of a write, reaches it.
 *
 * Contract: called once per retain, outside computations and `onChange`
 * callbacks.
 */
declare function releaseRetain<TValue>(retain: Retain<TValue>): void;
/**
 * Top-level read of `node`: brings `node` up to date and returns its value. A
 * recompute links edges as in a tracked read. A node left unneeded goes on the
 * cleanup queue, so the scheduler can dispose it and each dependency that its
 * disposal leaves unneeded.
 *
 * Contract: called outside computations and write batch bodies. Inside an
 * `onChange`, it is allowed.
 */
declare function readDerivedNode<TValue>(node: DerivedNode<TValue>): TValue;
//#endregion
//#region src/take.d.ts
/**
 * Empties the cleanup queue and returns the node of each entry whose node is
 * still unneeded and not `UNCOMPUTED`, oldest entry first. A node with several
 * entries appears once per entry. pico-js no longer holds a taken node for
 * disposal: it queues the node again only when the node becomes unneeded again
 * after it is needed, or on a top-level read while it is unneeded.
 *
 * Contract: called outside computations, batches, and `onChange` callbacks.
 */
declare function takeUnneeded(): ReadonlyArray<DerivedNode<unknown>>;
/**
 * Disposes `node` if it is unneeded and not `UNCOMPUTED`, and returns whether
 * it did. The dependencies that the disposal leaves unneeded go on the cleanup
 * queue.
 *
 * Contract: called outside computations, batches, and `onChange` callbacks.
 */
declare function disposeIfUnneeded(node: DerivedNode<unknown>): boolean;
//#endregion
export { type CallingNode, type DerivedNode, type Retain, type SourceNode, createDerivedNode, createSourceNode, disposeAll, disposeIfUnneeded, disposeNext, disposeOlderThanUpdates, endWriteBatch, readDerived, readDerivedNode, readSource, releaseRetain, retainDerivedNode, scheduler, startWriteBatch, takeUnneeded, writeSource };
//# sourceMappingURL=index.d.mts.map