import { setTimeout as delay } from 'node:timers/promises';

type Change = 'status' | 'activities' | 'reset' | { stravaId: string };
type Listener = (change: Change) => void;
const listeners = new Map<string, Set<Listener>>();
const initialRevision = crypto.randomUUID();
const revisions = new Map<string, string>();

// Detect imports committed between the server page read and the live subscription.
export function activityRevision(userId: string) {
	return revisions.get(userId) ?? initialRevision;
}

export function notifyActivityChange(userId: string, change: Change) {
	if (change !== 'status') revisions.set(userId, crypto.randomUUID());
	listeners.get(userId)?.forEach((notify) => notify(change));
}

export async function* activityChanges(
	userId: string,
	view: 'status' | 'activities',
	signal: AbortSignal
) {
	if (signal.aborted) return;
	const subscribers = listeners.get(userId) ?? new Set<Listener>();
	listeners.set(userId, subscribers);
	let wake = Promise.withResolvers<void>();
	let pending: Change | undefined;
	const stop = () => wake.resolve();
	const notify: Listener = (change) => {
		if (view === 'activities' && change === 'status') return;
		// One pending refresh per subscriber, even during a long history import.
		if (pending !== 'reset') pending = pending && change !== 'reset' ? 'activities' : change;
		wake.resolve();
	};
	subscribers.add(notify);
	signal.addEventListener('abort', stop, { once: true });
	try {
		// Subscribe before the initial read so a concurrent commit can't be missed.
		yield 'initial' as const;
		while (!signal.aborted) {
			await wake.promise;
			if (signal.aborted) break;
			await delay(view === 'status' ? 100 : 500);
			if (signal.aborted) break;
			const change = pending!;
			pending = undefined;
			wake = Promise.withResolvers<void>();
			yield change;
		}
	} finally {
		signal.removeEventListener('abort', stop);
		subscribers.delete(notify);
		if (!subscribers.size) listeners.delete(userId);
	}
}
