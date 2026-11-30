//#region src/marking.ts
/**
* Internal invariant: the first `markedUnneededCount` entries of
* `markedUnneeded` are the nodes that marking took out of `CLEAN` while they
* were unneeded, and every later entry is `undefined`. `markedUnneededCount`
* is 0 when an outermost operation returns.
*/
const markedUnneeded = [];
let markedUnneededCount = 0;
function addMarkedUnneeded(node) {
	markedUnneeded[markedUnneededCount] = node;
	markedUnneededCount += 1;
}
/**
* Sets each entry in use to `undefined` and the count to 0, so the array keeps
* its length and its capacity.
*/
function clearMarkedUnneeded() {
	for (let index = 0; index < markedUnneededCount; index += 1) markedUnneeded[index] = void 0;
	markedUnneededCount = 0;
}
function storeValue(source, value) {
	source.value = value;
	if (source.dependentsStatus === 1) return;
	source.dependentsStatus = 1;
	return source.firstDependent;
}
/**
* Marks a write's readers and every node above them. A `CLEAN` reader becomes
* `DIRTY`, and a `CLEAN` node above becomes `MAYBE_DIRTY`. A node with a callback that this
* takes out of `CLEAN` goes on the flush queue, unless marking reached it only
* beyond another node with a callback: such a node is `MAYBE_DIRTY` with
* `MARKED_BEYOND`, the change of the node with a callback below it puts it on the
* flush queue, and if that node keeps its value, a read verifies it.
*/
function markDirtyQueue(initialQueue, first) {
	let queue = initialQueue;
	let stack;
	let held;
	let beyond;
	let edge = first;
	while (edge !== void 0) {
		const node = edge.dependent;
		edge = edge.nextDependent;
		switch (node.status) {
			case 3:
				node.status = 1;
				if (node.evaluation === 1) {
					queue = queueNodeWithCallback(queue, node);
					const firstDependent = node.firstDependent;
					if (firstDependent !== void 0 && firstDependent !== node.beyondStop) (beyond ??= []).push(node);
				} else if (node.firstDependent !== void 0) {
					if (held !== void 0) (stack ??= []).push(held);
					held = node;
				} else if (node.firstRetain === void 0) addMarkedUnneeded(node);
				break;
			case 2:
				node.status = 1;
				if ((node.flags & 2) !== 0) {
					node.flags &= -3;
					if (node.evaluation === 1) queue = queueNodeWithCallback(queue, node);
					else if (node.firstDependent !== void 0) {
						if (held !== void 0) (stack ??= []).push(held);
						held = node;
					}
				}
				break;
			case 1:
			case 0: break;
		}
	}
	return held === void 0 && beyond === void 0 ? queue : markMaybeDirtyQueue(queue, held, stack, beyond);
}
/**
* Marks the `CLEAN` dependents of `held` and of each node on the stack
* `MAYBE_DIRTY`, putting each one with a callback on the flush queue, and the `CLEAN`
* dependents of each node on `beyond` `MAYBE_DIRTY` with `MARKED_BEYOND`, putting
* none on the flush queue. It continues through every node it marks. The
* walk over `beyond` visits only edges before `beyondStop` and advances
* `beyondStop` to `firstDependent`.
*/
function markMaybeDirtyQueue(initialQueue, held, initialStack, initialBeyond) {
	let queue = initialQueue;
	let stack = initialStack;
	let beyond = initialBeyond;
	let marked = held;
	while (marked !== void 0) {
		let dependentEdge = marked.firstDependent;
		while (dependentEdge !== void 0) {
			const dependent = dependentEdge.dependent;
			dependentEdge = dependentEdge.nextDependent;
			switch (dependent.status) {
				case 3:
					dependent.status = 2;
					dependent.flags &= -3;
					if (dependent.evaluation === 1) {
						queue = queueNodeWithCallback(queue, dependent);
						const firstDependent = dependent.firstDependent;
						if (firstDependent !== void 0 && firstDependent !== dependent.beyondStop) (beyond ??= []).push(dependent);
					} else if (dependent.firstDependent !== void 0) if (dependentEdge === void 0) dependentEdge = dependent.firstDependent;
					else (stack ??= []).push(dependent);
					else if (dependent.firstRetain === void 0) addMarkedUnneeded(dependent);
					break;
				case 2:
					if ((dependent.flags & 2) !== 0) {
						dependent.flags &= -3;
						if (dependent.evaluation === 1) queue = queueNodeWithCallback(queue, dependent);
						else if (dependent.firstDependent !== void 0) if (dependentEdge === void 0) dependentEdge = dependent.firstDependent;
						else (stack ??= []).push(dependent);
					}
					break;
				case 1:
				case 0: break;
			}
		}
		marked = stack === void 0 ? void 0 : stack.pop();
	}
	if (beyond === void 0) return queue;
	marked = beyond.pop();
	while (marked !== void 0) {
		let dependentEdge = marked.firstDependent;
		const stop = marked.beyondStop;
		if (dependentEdge !== stop) {
			marked.beyondStop = dependentEdge;
			while (dependentEdge !== stop) {
				const dependent = dependentEdge.dependent;
				dependentEdge = dependentEdge.nextDependent;
				if (dependent.status === 3) {
					dependent.status = 2;
					dependent.flags |= 2;
					const firstDependent = dependent.firstDependent;
					if (firstDependent !== void 0) {
						if (firstDependent !== dependent.beyondStop) beyond.push(dependent);
					} else if (dependent.firstRetain === void 0) addMarkedUnneeded(dependent);
				}
			}
		}
		marked = beyond.pop();
	}
	return queue;
}
/**
* Marks the dependents of `node`, a node with a callback whose refresh changed
* its value. A `MAYBE_DIRTY` direct dependent becomes `DIRTY`. A `MAYBE_DIRTY`
* node with `MARKED_BEYOND` loses the bit, and the walk treats it as it treats
* a node it marks. Each node with a callback that this marks goes on
* `flushQueue`, and the walk does not continue through it: its own refresh
* marks what is beyond it. A node that is `DIRTY`, or `MAYBE_DIRTY` without
* `MARKED_BEYOND`, has its dependents with callbacks on a flush queue already,
* so the walk stops at it. The walk beyond the direct dependents is the walk
* through lazy nodes of `markMaybeDirtyQueue`, with `flushQueue` as the
* queue.
*
* Internal invariant: no node this walk reaches is `CLEAN`. `node` was not
* `CLEAN` before its refresh, so by C no dependent of it was `CLEAN`, and
* during its computation only nodes below it run. The walk continues only
* through lazy nodes that are not `CLEAN`, which have no `CLEAN` dependents,
* so it reaches no `CLEAN` node and runs no beyond walk.
*/
function markFromChange(flushQueue, node) {
	node.beyondStop = void 0;
	let stack;
	let held;
	let edge = node.firstDependent;
	while (edge !== void 0) {
		const dependent = edge.dependent;
		edge = edge.nextDependent;
		switch (dependent.status) {
			case 2:
				dependent.status = 1;
				if ((dependent.flags & 2) !== 0) {
					dependent.flags &= -3;
					if (dependent.evaluation === 1) flushQueue.push(dependent);
					else if (dependent.firstDependent !== void 0) {
						if (held !== void 0) (stack ??= []).push(held);
						held = dependent;
					}
				}
				break;
			case 3:
			case 1:
			case 0: break;
		}
	}
	if (held !== void 0) markMaybeDirtyQueue(flushQueue, held, stack, void 0);
}
function queueNodeWithCallback(queue, node) {
	if (queue === void 0) return [node];
	queue.push(node);
	return queue;
}
function markMaybeDirtyDependentsDirty(first) {
	let edge = first;
	while (edge !== void 0) {
		const node = edge.dependent;
		edge = edge.nextDependent;
		switch (node.status) {
			case 2:
				node.status = 1;
				break;
			case 1:
			case 3:
			case 0: break;
		}
	}
}

//#endregion
//#region src/edges.ts
/**
* Puts `edge` at the head of its source's list of dependents, so the list
* holds the dependents from the latest link to the earliest.
*/
function linkSourceEdge(edge) {
	const dependency = edge.dependency;
	const head = dependency.firstDependent;
	edge.previousDependent = void 0;
	edge.nextDependent = head;
	if (head !== void 0) head.previousDependent = edge;
	dependency.firstDependent = edge;
}
/**
* Puts `edge` at the head of its derived dependency's list of dependents, so
* the list holds the dependents from the latest link to the earliest.
*/
function linkDerivedEdge(edge) {
	const dependency = edge.dependency;
	const head = dependency.firstDependent;
	edge.previousDependent = void 0;
	edge.nextDependent = head;
	if (head !== void 0) head.previousDependent = edge;
	dependency.firstDependent = edge;
}
/**
* Internal invariant: the edge keeps its own links, so `unlinkAllSources` can
* follow its `nextDependency` after the unlink. `linkSourceEdge` overwrites
* both `previousDependent` and `nextDependent` on reuse.
*/
function unlinkSourceEdge(edge) {
	const previous = edge.previousDependent;
	const next = edge.nextDependent;
	if (previous === void 0) edge.dependency.firstDependent = next;
	else previous.nextDependent = next;
	if (next !== void 0) next.previousDependent = previous;
}
/**
* Internal invariant: the edge keeps its own links, so callers can follow its
* `nextDependency` after the unlink. `linkDerivedEdge` overwrites both
* `previousDependent` and `nextDependent` on reuse.
*/
function unlinkDerivedEdge(edge) {
	const dependency = edge.dependency;
	const next = edge.nextDependent;
	if (dependency.beyondStop === edge) dependency.beyondStop = next;
	const previous = edge.previousDependent;
	if (previous === void 0) dependency.firstDependent = next;
	else previous.nextDependent = next;
	if (next !== void 0) next.previousDependent = previous;
}
/**
* Moves `edge` strictly before `edge.dependency.beyondStop` so `edge`'s
* dependent can become `CLEAN` while preserving the `beyondStop` invariant.
*
* Contract: `edge.dependency.beyondStop !== undefined`.
*/
function moveBeforeBeyondStop(edge) {
	const dependency = edge.dependency;
	if (edge === dependency.beyondStop) dependency.beyondStop = edge.nextDependent;
	const previous = edge.previousDependent;
	if (previous !== void 0) {
		const next = edge.nextDependent;
		previous.nextDependent = next;
		if (next !== void 0) next.previousDependent = previous;
		const head = dependency.firstDependent;
		edge.previousDependent = void 0;
		edge.nextDependent = head;
		head.previousDependent = edge;
		dependency.firstDependent = edge;
	}
}
function unlinkAllSources(first) {
	let edge = first;
	while (edge !== void 0) {
		unlinkSourceEdge(edge);
		edge = edge.nextDependency;
	}
}

//#endregion
//#region src/cleanup.ts
/**
* Internal invariant: the cleanup queue holds one entry for each release of a
* last retain, top-level read, recompute, or disposal that left a derived node
* that is not `UNCOMPUTED` unneeded, also when the node already has an entry,
* so a loop of top-level reads of a node that nothing retains adds one entry
* per read. Each entry stays until `disposeNext` or `disposeAll` pops it, also
* when its node became needed again.
*/
const cleanupQueue = [];
/**
* Whether the end of the next outermost operation calls `scheduler.schedule`
* (schedule.ts, `scheduleIfPending`).
*/
let scheduleStatus = 0;
function addToCleanupQueue(node) {
	if (cleanupQueue.length === 0) scheduleStatus = 1;
	cleanupQueue.push(node);
}
/**
* Makes the end of the next outermost operation call `scheduler.schedule`, as
* an enqueue onto an empty cleanup queue does. `disposeOlderThanUpdates` calls
* it when it leaves entries, because they can only age on a later update.
*/
function requestSchedule() {
	scheduleStatus = 1;
}
/** Clears the pending schedule call, right before `scheduleIfPending` makes it. */
function clearSchedulePending() {
	scheduleStatus = 0;
}
/**
* Pops one entry off the cleanup queue and disposes its node if the node is
* still unneeded and not `UNCOMPUTED`. Disposing a node puts each of its
* derived dependencies that becomes unneeded on the cleanup queue. Returns
* whether the cleanup queue is non-empty.
*
* Contract: called outside computations, batches, and `onChange` callbacks.
*/
function disposeNext() {
	const node = cleanupQueue.pop();
	if (node !== void 0 && node.firstRetain === void 0 && node.firstDependent === void 0 && node.status !== 0) disposeNode(node, 0, void 0);
	if (cleanupQueue.length > 0) return true;
	scheduleStatus = 0;
	return false;
}
/**
* Disposes every unneeded node on the cleanup queue, and each node that a
* disposal leaves unneeded.
*
* Guarantee: after `disposeNext` returns false, and after `disposeAll`
* returns, the cleanup queue is empty and no scheduler call is pending.
*
* Contract: as `disposeNext`.
*/
function disposeAll() {
	while (true) {
		const node = cleanupQueue.pop();
		if (node === void 0) {
			scheduleStatus = 0;
			return;
		}
		if (node.firstRetain === void 0 && node.firstDependent === void 0 && node.status !== 0) disposeNode(node, 0, void 0);
	}
}
/**
* Unlinks every edge of `node` and makes it `UNCOMPUTED`. Each derived
* dependency that this leaves unneeded goes on the cleanup queue: directly via
* `cleanupQueue.push` for `DISPOSE_FROM_CLEANUP_QUEUE` (so a drain does not
* re-arm `scheduleStatus` mid-drain), or via `addToCleanupQueue` for `CLEAN`
* dependencies and onto `stack` (created on the first push) for non-`CLEAN`
* dependencies when `kind === DISPOSE_MARKED`. Returns `stack`.
*/
function disposeNode(node, kind, initialStack) {
	let stack = initialStack;
	unlinkAllSources(node.firstSourceDependency);
	let edge = node.firstDerivedDependency;
	while (edge !== void 0) {
		unlinkDerivedEdge(edge);
		const dependency = edge.dependency;
		if (dependency.firstDependent === void 0 && dependency.firstRetain === void 0) if (kind === 1) if (dependency.status === 3) addToCleanupQueue(dependency);
		else (stack ??= []).push(dependency);
		else cleanupQueue.push(dependency);
		edge = edge.nextDependency;
	}
	node.firstSourceDependency = void 0;
	node.lastSourceDependency = void 0;
	node.firstDerivedDependency = void 0;
	node.lastDerivedDependency = void 0;
	node.beyondStop = void 0;
	node.status = 0;
	node.value = void 0;
	return stack;
}
/**
* Internal invariant: a dependency that a disposal here leaves unneeded is
* disposed too if it is not `CLEAN`, because the same write marked it. If it
* is `CLEAN`, it goes on the cleanup queue with its value.
*/
function disposeMarked() {
	let stack;
	for (let index = 0; index < markedUnneededCount; index += 1) {
		let node = markedUnneeded[index];
		while (node !== void 0) {
			if (node.firstRetain === void 0 && node.firstDependent === void 0 && node.status !== 0 && node.status !== 3) stack = disposeNode(node, 1, stack);
			node = stack?.pop();
		}
	}
	clearMarkedUnneeded();
}

//#endregion
//#region src/pull.ts
/**
* Returns the value of `source` and records it as a dependency of
* `callingNode`.
*
* Contract: called only while the computation of `callingNode` runs.
*/
function readSource(callingNode, source) {
	const mutableCallingNode = callingNode;
	const mutableSource = source;
	mutableSource.dependentsStatus = 0;
	const last = mutableCallingNode.lastSourceDependency;
	const next = last === void 0 ? mutableCallingNode.firstSourceDependency : last.nextDependency;
	if (next !== void 0) {
		if (next.dependency !== mutableSource) {
			unlinkSourceEdge(next);
			next.dependency = mutableSource;
			linkSourceEdge(next);
		}
		mutableCallingNode.lastSourceDependency = next;
	} else if (last === void 0 || last.dependency !== mutableSource) {
		const edge = {
			dependency: mutableSource,
			dependent: mutableCallingNode,
			nextDependency: void 0,
			previousDependent: void 0,
			nextDependent: void 0
		};
		linkSourceEdge(edge);
		if (last === void 0) mutableCallingNode.firstSourceDependency = edge;
		else last.nextDependency = edge;
		mutableCallingNode.lastSourceDependency = edge;
	}
	return mutableSource.value;
}
/**
* Brings `node` up to date, returns its value, and records it as a dependency
* of `callingNode`.
*
* Contract: called only while the computation of `callingNode` runs.
*/
function readDerived(callingNode, node) {
	const mutableCallingNode = callingNode;
	const mutableNode = node;
	const value = pull(mutableNode);
	const last = mutableCallingNode.lastDerivedDependency;
	const next = last === void 0 ? mutableCallingNode.firstDerivedDependency : last.nextDependency;
	if (next !== void 0) {
		if (next.dependency !== mutableNode) {
			const previousDependency = next.dependency;
			unlinkDerivedEdge(next);
			next.dependency = mutableNode;
			linkDerivedEdge(next);
			if (previousDependency.firstDependent === void 0 && previousDependency.firstRetain === void 0) addToCleanupQueue(previousDependency);
		} else if (mutableNode.beyondStop !== void 0) moveBeforeBeyondStop(next);
		mutableCallingNode.lastDerivedDependency = next;
	} else if (last === void 0 || last.dependency !== mutableNode) {
		const edge = {
			dependency: mutableNode,
			dependent: mutableCallingNode,
			nextDependency: void 0,
			previousDependent: void 0,
			nextDependent: void 0
		};
		linkDerivedEdge(edge);
		if (last === void 0) mutableCallingNode.firstDerivedDependency = edge;
		else last.nextDependency = edge;
		mutableCallingNode.lastDerivedDependency = edge;
	}
	return value;
}
/**
* Guarantee: a pull of a `DIRTY` or `MAYBE_DIRTY` node with a callback during the
* refreshes of the running flush refreshes it at once, so the reader sees its
* new value, and its `onChange` runs in the flush after every node on the
* flush queue is refreshed.
*/
function pull(node) {
	switch (node.status) {
		case 3: return node.value;
		case 1: return node.evaluation === 1 ? pullWithCallback(node) : recompute(node);
		case 2: return node.evaluation === 1 ? pullWithCallback(node) : pullMaybeDirty(node);
		case 0: return computeFirst(node);
	}
}
function pullMaybeDirty(node) {
	return verify(node) === 1 ? recompute(node) : node.value;
}
/**
* Internal invariant: no pull runs in a batch body, because a computation runs
* only in a flush or in a top-level read or retain, and neither of those runs
* in a batch body (their contracts). Outside the refreshes of a flush, a
* node with a callback that is not `CLEAN` is on no flush queue. Marking left it
* `MAYBE_DIRTY` with `MARKED_BEYOND` above a node with a callback that kept its
* value. A pull brings it up to date as a lazy node.
*/
function pullWithCallback(node) {
	const queue = refreshQueue;
	if (queue !== void 0) {
		refreshQueued(queue, node);
		return node.value;
	}
	return node.status === 1 ? recompute(node) : pullMaybeDirty(node);
}
function verify(root) {
	let verifyStack;
	let node = root;
	let edge = node.firstDerivedDependency;
	while (true) {
		if (edge !== void 0) {
			const dependency = edge.dependency;
			if (dependency.beyondStop !== void 0) moveBeforeBeyondStop(edge);
			if (dependency.status === 2 && dependency.evaluation !== 1) {
				if (edge.previousDependent !== void 0 || edge.nextDependent !== void 0) (verifyStack ??= []).push(edge);
				node = dependency;
				edge = dependency.firstDerivedDependency;
				continue;
			}
			if (dependency.status !== 3) pull(dependency);
			if (node.status !== 1) {
				edge = edge.nextDependency;
				continue;
			}
			if (node === root) return 1;
			recompute(node);
		} else node.status = 3;
		while (true) {
			if (node === root) return 3;
			edge = verifyStack !== void 0 && verifyStack.length > 0 && verifyStack[verifyStack.length - 1].dependency === node ? verifyStack.pop() : node.firstDependent;
			node = edge.dependent;
			if (node.status !== 1) break;
			if (node === root) return 1;
			recompute(node);
		}
		edge = edge.nextDependency;
	}
}
/**
* The flush queue that a pull of a node with a callback that is not `CLEAN`
* refreshes the node into: the running flush's during its refreshes.
* `undefined` otherwise.
*/
let refreshQueue;
/**
* Internal invariant: no flush runs inside another, because no `onChange`
* writes or ends a batch. One module-level array therefore serves every
* flush. The flush clears each entry of the array before it calls the
* `onChange` callbacks of the entry's node, and `changedCount` is 0 outside a
* flush. The list has no duplicates: a refresh that changes a node's value
* leaves the node `CLEAN`, every node below it is `CLEAN` by C, and no write
* runs during a flush, so no later refresh of the same flush finds the node
* out of `CLEAN`.
*/
const changedNodes = [];
let changedCount = 0;
/**
* Refreshes each node on the flush queue, and records each node whose refresh
* changed its value for its `onChange`.
*
* Internal invariant: marking puts a node on the flush queue each time it
* takes the node out of `CLEAN`, and a pull refreshes a node on the flush
* queue at once. A node is on the flush queue twice when a recompute made it
* `CLEAN` after its first entry and a later marking put it there again, and
* `refreshWithCallback` skips the later entry because the node is `CLEAN`.
*/
function refreshFlushQueue(flushQueue) {
	refreshQueue = flushQueue;
	for (let index = 0; index < flushQueue.length; index += 1) refreshQueued(flushQueue, flushQueue[index]);
	refreshQueue = void 0;
}
function refreshQueued(flushQueue, node) {
	if (refreshWithCallback(flushQueue, node) === 0) {
		changedNodes[changedCount] = node;
		changedCount += 1;
	}
}
/**
* Calls the `onChange` of each retain of each node whose refresh changed its
* value, in the order of each node's first refresh that changed it.
*/
function callOnChanges() {
	for (let index = 0; index < changedCount; index += 1) {
		const node = changedNodes[index];
		changedNodes[index] = void 0;
		const value = node.value;
		let retain = node.firstRetain;
		while (retain !== void 0) {
			if (retain.onChange !== void 0) retain.onChange(value);
			retain = retain.next;
		}
	}
	changedCount = 0;
}
/**
* Internal invariant: a node that lost its last callback
* after marking put it on the flush queue is skipped by the flush. The node
* stays `DIRTY` or `MAYBE_DIRTY`, and the drop marked its dependents, so a
* tracked read or a top-level read recomputes the node as a lazy node.
*/
function refreshWithCallback(flushQueue, node) {
	if (node.evaluation !== 1) return 1;
	switch (node.status) {
		case 1: return recomputeWithCallback(flushQueue, node);
		case 2: return verify(node) === 1 ? recomputeWithCallback(flushQueue, node) : 1;
		case 3:
		case 0: return 1;
	}
}
/**
* Internal invariant: the dependents of a node with a callback on the flush queue
* are not `CLEAN`, and marking left some of them `MAYBE_DIRTY` with
* `MARKED_BEYOND`, so a changed value marks them through `markFromChange`,
* which clears that bit on them and puts each node with a callback it marks on the
* flush queue that the flush is walking.
*/
function recomputeWithCallback(flushQueue, node) {
	const previous = node.value;
	const value = rerun(node, previous);
	if (value === previous) return 1;
	node.value = value;
	if (node.firstDependent !== void 0) markFromChange(flushQueue, node);
	return 0;
}
/**
* Internal invariant: an `UNCOMPUTED` node has empty dependency lists and both
* cursors `undefined`, and only the reads of its own computation append to its
* lists, so each cursor ends at the tail of its list and `trim` would unlink
* nothing.
*/
function computeFirst(node) {
	const value = node.computation(node, void 0);
	node.status = 3;
	node.value = value;
	return value;
}
function recompute(node) {
	const previous = node.value;
	const value = rerun(node, previous);
	if (value === previous) return previous;
	node.value = value;
	markMaybeDirtyDependentsDirty(node.firstDependent);
	return value;
}
function rerun(node, previous) {
	node.lastSourceDependency = void 0;
	node.lastDerivedDependency = void 0;
	const value = node.computation(node, previous);
	trim(node);
	node.status = 3;
	return value;
}
function trim(node) {
	const lastSource = node.lastSourceDependency;
	if (lastSource === void 0) {
		const first = node.firstSourceDependency;
		if (first !== void 0) {
			unlinkAllSources(first);
			node.firstSourceDependency = void 0;
		}
	} else if (lastSource.nextDependency !== void 0) {
		unlinkAllSources(lastSource.nextDependency);
		lastSource.nextDependency = void 0;
	}
	const lastDerived = node.lastDerivedDependency;
	if (lastDerived === void 0) {
		const first = node.firstDerivedDependency;
		if (first !== void 0) {
			unlinkDropped(first);
			node.firstDerivedDependency = void 0;
		}
	} else if (lastDerived.nextDependency !== void 0) {
		unlinkDropped(lastDerived.nextDependency);
		lastDerived.nextDependency = void 0;
	}
}
function unlinkDropped(first) {
	let edge = first;
	while (edge !== void 0) {
		unlinkDerivedEdge(edge);
		const dependency = edge.dependency;
		if (dependency.firstDependent === void 0 && dependency.firstRetain === void 0) addToCleanupQueue(dependency);
		edge = edge.nextDependency;
	}
}

//#endregion
//#region src/age-drain.ts
/**
* Whether the last `drainOlderEntries` skipped a disposal because `outOfTime`
* returned true.
*/
let cutOff = false;
/**
* The number of entries that the disposals of the last `drainOlderEntries`
* queued and it did not reach, which it moved to the front of the queue.
*/
let cascadeLeft = 0;
/**
* One drain of `disposeOlderThanUpdates` over the cleanup queue. Scans the
* whole queue from newest to oldest and keeps the newest entry of each node
* that is unneeded and not `UNCOMPUTED`, so it drops the older entries of every
* node and every entry of a needed or `UNCOMPUTED` node, the marker included.
* Disposes the kept entries below `eligibleEnd`, oldest first, and then each
* node that these disposals, or the disposals that follow from them, leave
* unneeded. Before each disposal but the first, it stops if `outOfTime` returns
* true. It then puts, in order at the front of the queue, the entries that the
* disposals queued and it did not reach (`cascadeLeft` of them), the kept
* entries below `eligibleEnd` it did not dispose, the other kept entries, and
* `marker` when at least one entry is there. Replaces each of `positions[0]` to
* `positions[count - 1]` by the number of entries before the marker that are
* below it, which is `cascadeLeft` or less for a position at or below the last
* disposed entry. Returns the number of entries before the marker.
*
* Internal invariant: no node has `SCAN_SEEN` when it starts or returns.
*/
function drainOlderEntries(eligibleEnd, positions, count, marker, outOfTime) {
	const queue = cleanupQueue;
	const length = queue.length;
	let write = length;
	let eligibleKept = 0;
	let position = count - 1;
	for (let index = length - 1; index >= 0; index -= 1) {
		while (position >= 0 && positions[position] > index) {
			positions[position] = length - write;
			position -= 1;
		}
		const node = queue[index];
		if (node.firstRetain !== void 0 || node.firstDependent !== void 0 || node.status === 0 || (node.flags & 8) !== 0) continue;
		node.flags |= 8;
		write -= 1;
		queue[write] = node;
		if (index < eligibleEnd) eligibleKept += 1;
	}
	for (let index = write; index < length; index += 1) queue[index].flags &= -9;
	const youngStart = write + eligibleKept;
	let next = write;
	let cut = false;
	for (; next < youngStart; next += 1) {
		if (next > write && outOfTime !== void 0 && outOfTime()) {
			cut = true;
			break;
		}
		disposeNode(queue[next], 0, void 0);
	}
	const disposed = next - write;
	let cascade = length;
	if (!cut) for (; cascade < queue.length; cascade += 1) {
		const node = queue[cascade];
		if (node.firstRetain === void 0 && node.firstDependent === void 0 && node.status !== 0) {
			if (outOfTime !== void 0 && outOfTime()) {
				cut = true;
				break;
			}
			disposeNode(node, 0, void 0);
		}
	}
	const left = cut ? queue.slice(cascade) : void 0;
	const front = left === void 0 ? 0 : left.length;
	const kept = length - write;
	const remaining = kept - disposed;
	queue.copyWithin(front, write + disposed, length);
	if (left !== void 0) for (let index = 0; index < front; index += 1) queue[index] = left[index];
	queue.length = front + remaining;
	for (let index = 0; index < count; index += 1) positions[index] = front + kept - positions[index] - disposed;
	if (front + remaining > 0) queue.push(marker);
	cutOff = cut;
	cascadeLeft = front;
	return front + remaining;
}

//#endregion
//#region src/nodes.ts
function createSourceNode(value) {
	return {
		value,
		firstDependent: void 0,
		dependentsStatus: 1
	};
}
/**
* Returns an `UNCOMPUTED` derived node.
*
* Contract: `computation` is synchronous. `computation` reads other nodes
* only through `readSource` and `readDerived`, called with the `callingNode`
* that `computation` receives, and does not keep that `callingNode` for use
* after it returns. `computation` does not write, start or end a batch, retain,
* release, dispose, or call `readDerivedNode`.
*/
function createDerivedNode(computation) {
	return {
		value: void 0,
		firstRetain: void 0,
		flags: 0,
		status: 0,
		evaluation: 0,
		firstSourceDependency: void 0,
		lastSourceDependency: void 0,
		firstDerivedDependency: void 0,
		lastDerivedDependency: void 0,
		firstDependent: void 0,
		beyondStop: void 0,
		computation
	};
}

//#endregion
//#region src/update-counter.ts
/**
* The number of updates so far: calls of `writeSource` and `endWriteBatch`
* that end outermost (batch.ts, `endUpdate`). `disposeOlderThanUpdates` reads
* it.
*/
let updateCount = 0;
function incrementUpdateCount() {
	updateCount += 1;
}

//#endregion
//#region src/older-than-updates.ts
const positions = [];
const updates = [];
let boundaryCount = 0;
/**
* An `UNCOMPUTED` node that a drain puts at its boundary. A disposal skips an
* `UNCOMPUTED` node, and nothing else queues this node, so it stays at its
* index until a call removes it together with every entry above it.
*/
let marker;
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
function disposeOlderThanUpdates(minAge, budget) {
	const length = cleanupQueue.length;
	const now = updateCount;
	let count = boundaryCount;
	if (count > 0 && cleanupQueue[positions[count - 1]] !== marker) count = 0;
	let eligibleEnd = minAge <= 0 ? length : 0;
	if (minAge > 0) {
		for (let index = count - 1; index >= 0; index -= 1) if (now - updates[index] >= minAge) {
			eligibleEnd = positions[index];
			break;
		}
	}
	marker ??= createDerivedNode(() => void 0);
	const queued = drainOlderEntries(eligibleEnd, positions, count, marker, budget === void 0 ? void 0 : typeof budget === "number" ? () => performance.now() >= budget : () => budget.timeRemaining() <= 0);
	const front = cascadeLeft;
	let next = 0;
	for (let index = 0; index < count; index += 1) {
		const position = positions[index];
		if (position > front) {
			positions[next] = position;
			updates[next] = updates[index];
			next += 1;
		}
	}
	if (front > 0) {
		for (let index = next; index > 0; index -= 1) {
			positions[index] = positions[index - 1];
			updates[index] = updates[index - 1];
		}
		positions[0] = front;
		updates[0] = -Infinity;
		next += 1;
	}
	if (queued === 0) {
		boundaryCount = 0;
		clearSchedulePending();
		return 0;
	}
	if (next > 0 && positions[next - 1] === queued) boundaryCount = next;
	else if (next > 0 && updates[next - 1] === now) {
		positions[next - 1] = queued;
		boundaryCount = next;
	} else {
		positions[next] = queued;
		updates[next] = now;
		boundaryCount = next + 1;
	}
	requestSchedule();
	return queued;
}

//#endregion
//#region src/schedule.ts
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
const scheduler = { schedule: defaultSchedule };
/** The age in updates at which the default scheduler disposes a node. */
const DEFAULT_MIN_AGE = 2;
/** The time budget of one `setTimeout` task of the default scheduler. */
const TIMEOUT_DISPOSAL_MS = 5;
let defaultScheduleStatus = 0;
function defaultSchedule() {
	if (defaultScheduleStatus === 1) return;
	defaultScheduleStatus = 1;
	if (typeof requestIdleCallback === "function") requestIdleCallback(drain);
	else setTimeout(drain, 0);
}
/**
* One drain with the idle period's time, or 5 ms in a `setTimeout` task,
* which passes no deadline. A drain disposes at least one old entry before it
* checks the time, so each callback that a cut-off requests makes progress. A
* drain that leaves only young entries requests nothing: the next outermost
* operation calls `schedule` again.
*/
function drain(deadline) {
	defaultScheduleStatus = 0;
	if (cleanupQueue.length === 0) return;
	disposeOlderThanUpdates(DEFAULT_MIN_AGE, deadline ?? performance.now() + TIMEOUT_DISPOSAL_MS);
	if (cutOff) {
		clearSchedulePending();
		defaultSchedule();
	}
}
/**
* Calls `scheduler.schedule` if an enqueue onto an empty cleanup queue, or a
* `disposeOlderThanUpdates` that left entries, asked for it. Called at the end
* of each outermost operation.
*/
function scheduleIfPending() {
	if (scheduleStatus === 1) {
		clearSchedulePending();
		scheduler.schedule();
	}
}

//#endregion
//#region src/batch.ts
let batchDepth = 0;
/**
* Internal invariant: the flush queue of the open batch is created on the
* first push, so a batch that adds nothing to the flush queue allocates
* nothing.
*/
let batchQueue;
let flushState = 0;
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
function startWriteBatch() {
	batchDepth += 1;
}
/**
* Closes a batch. The outermost `endWriteBatch` flushes: it refreshes the nodes on
* the flush queue, then calls the `onChange` of each retain of each node whose
* value a refresh changed.
*
* Contract: as `startWriteBatch`.
*/
function endWriteBatch() {
	batchDepth -= 1;
	if (batchDepth === 0) {
		const queue = batchQueue;
		batchQueue = void 0;
		flushOrDisposeMarked(queue);
	}
	endUpdate();
}
/**
* Stores `value` and marks the dependents of `source`. Outside a batch it
* flushes before it returns, as a batch of one write does.
*
* Contract: called outside computations and `onChange` callbacks.
*/
function writeSource(source, value) {
	const first = storeValue(source, value);
	if (first === void 0) return;
	flushOrQueue(markDirtyQueue(currentBatchQueue(), first));
	endUpdate();
}
function currentBatchQueue() {
	return batchDepth > 0 ? batchQueue : void 0;
}
function flushOrQueue(queue) {
	if (batchDepth > 0) batchQueue = queue;
	else flushOrDisposeMarked(queue);
}
function flushOrDisposeMarked(queue) {
	if (queue !== void 0) flush(queue);
	else if (markedUnneededCount > 0) disposeMarked();
}
/**
* An outermost operation is a call to `writeSource`, `endWriteBatch`,
* `retainDerivedNode`, `releaseRetain`, or `readDerivedNode` made with no
* batch open and no flush running, or the `endWriteBatch` that closes the
* outermost batch.
*
* Internal invariant: a top-level read never runs inside a computation or a
* batch body (its contract), so a top-level read inside an `onChange` is the
* only nesting of operations outside a batch, and the flush state covers it.
*/
function scheduleIfOutermost() {
	if (batchDepth === 0 && flushState === 0) scheduleIfPending();
}
/**
* `scheduleIfOutermost` for `readDerivedNode`, which runs outside batch bodies
* (its contract), so only the flush state decides whether it is outermost.
*/
function scheduleIfNotFlushing() {
	if (flushState === 0) scheduleIfPending();
}
/**
* `scheduleIfOutermost` for `writeSource` and `endWriteBatch`, which also counts
* the update when it is outermost. A `writeSource` that returns before marking,
* because its source has no dependents or no computation read it since its
* last write, is not counted, as it does not call `schedule`.
*/
function endUpdate() {
	if (batchDepth === 0 && flushState === 0) {
		incrementUpdateCount();
		scheduleIfPending();
	}
}
/**
* Guarantee: every `onChange` runs after the flush has refreshed every node
* on the flush queue, in the order of each node's first recompute that
* changed its value.
*
* Internal invariant: an `onChange` writes nothing, so it puts no node on the
* flush queue and no node on the marked-unneeded list.
*/
function flush(flushQueue) {
	flushState = 1;
	refreshFlushQueue(flushQueue);
	if (markedUnneededCount > 0) disposeMarked();
	callOnChanges();
	flushState = 0;
}

//#endregion
//#region src/retain.ts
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
function retainDerivedNode(node, onChange) {
	const mutableNode = node;
	pull(mutableNode);
	const head = mutableNode.firstRetain;
	const retain = {
		node: mutableNode,
		onChange,
		previous: void 0,
		next: head
	};
	if (head !== void 0) head.previous = retain;
	mutableNode.firstRetain = retain;
	if (onChange !== void 0) mutableNode.evaluation = 1;
	scheduleIfPending();
	return retain;
}
/**
* Releases `retain`. A release that leaves the node unneeded puts the node on
* the cleanup queue. The node keeps its value and its edges until a disposal,
* or the marking of a write, reaches it.
*
* Contract: called once per retain, outside computations and `onChange`
* callbacks.
*/
function releaseRetain(retain) {
	const mutableRetain = retain;
	const mutableNode = mutableRetain.node;
	mutableRetain.node = void 0;
	const previous = mutableRetain.previous;
	const next = mutableRetain.next;
	if (previous === void 0) mutableNode.firstRetain = next;
	else {
		previous.next = next;
		mutableRetain.previous = void 0;
	}
	if (next !== void 0) {
		next.previous = previous;
		mutableRetain.next = void 0;
	}
	if (mutableRetain.onChange !== void 0) {
		mutableRetain.onChange = void 0;
		clearCallbackIfLast(mutableNode);
	}
	if (mutableNode.firstRetain === void 0 && mutableNode.firstDependent === void 0) addToCleanupQueue(mutableNode);
	scheduleIfOutermost();
}
/**
* Top-level read of `node`: brings `node` up to date and returns its value. A
* recompute links edges as in a tracked read. A node left unneeded goes on the
* cleanup queue, so the scheduler can dispose it and each dependency that its
* disposal leaves unneeded.
*
* Contract: called outside computations and write batch bodies. Inside an
* `onChange`, it is allowed.
*/
function readDerivedNode(node) {
	const mutableNode = node;
	const value = pull(mutableNode);
	if (mutableNode.firstRetain === void 0 && mutableNode.firstDependent === void 0) addToCleanupQueue(mutableNode);
	scheduleIfNotFlushing();
	return value;
}
/**
* Internal invariant: a node that loses its last callback while `DIRTY` or
* `MAYBE_DIRTY` has no `CLEAN` dependents, and its dependents may be
* `MAYBE_DIRTY` with `MARKED_BEYOND`, waiting for its refresh to put the
* nodes with callbacks among them on the flush queue. The walk through lazy nodes
* from the node clears that bit on them, as the dependents of a lazy node that
* is `DIRTY` or `MAYBE_DIRTY` require, and puts those nodes with callbacks on the
* flush queue. A node that gets a callback was brought
* up to date first, so it is `CLEAN`.
*/
function clearCallbackIfLast(node) {
	if (hasOnChangeRetain(node)) return;
	node.evaluation = 0;
	if (node.status === 1 || node.status === 2) flushOrQueue(markMaybeDirtyQueue(currentBatchQueue(), node, void 0, void 0));
}
function hasOnChangeRetain(node) {
	let retain = node.firstRetain;
	while (retain !== void 0) {
		if (retain.onChange !== void 0) return true;
		retain = retain.next;
	}
	return false;
}

//#endregion
//#region src/take.ts
function isUnneeded(node) {
	return node.firstRetain === void 0 && node.firstDependent === void 0 && node.status !== 0;
}
/**
* Empties the cleanup queue and returns the node of each entry whose node is
* still unneeded and not `UNCOMPUTED`, oldest entry first. A node with several
* entries appears once per entry. pico-js no longer holds a taken node for
* disposal: it queues the node again only when the node becomes unneeded again
* after it is needed, or on a top-level read while it is unneeded.
*
* Contract: called outside computations, batches, and `onChange` callbacks.
*/
function takeUnneeded() {
	const taken = cleanupQueue.filter(isUnneeded);
	cleanupQueue.length = 0;
	clearSchedulePending();
	return taken;
}
/**
* Disposes `node` if it is unneeded and not `UNCOMPUTED`, and returns whether
* it did. The dependencies that the disposal leaves unneeded go on the cleanup
* queue.
*
* Contract: called outside computations, batches, and `onChange` callbacks.
*/
function disposeIfUnneeded(node) {
	const mutableNode = node;
	if (!isUnneeded(mutableNode)) return false;
	const wasEmpty = cleanupQueue.length === 0;
	disposeNode(mutableNode, 0, void 0);
	if (wasEmpty && cleanupQueue.length > 0) requestSchedule();
	return true;
}

//#endregion
export { createDerivedNode, createSourceNode, disposeAll, disposeIfUnneeded, disposeNext, disposeOlderThanUpdates, endWriteBatch, readDerived, readDerivedNode, readSource, releaseRetain, retainDerivedNode, scheduler, startWriteBatch, takeUnneeded, writeSource };
//# sourceMappingURL=index.mjs.map