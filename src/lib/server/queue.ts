import type { InputJsonValue, JsonValue } from '@prisma/client/runtime/client';
import type { Prisma, QueueJob } from '../../../generated/prisma/client';
import { prisma } from './db';

const RETRY_MS = [60_000, 900_000, 3_600_000, 86_400_000];

type Handlers = Record<string, (payload: JsonValue, jobId: string) => Promise<void>>;
export type OnFinished = (
	tx: Prisma.TransactionClient,
	job: QueueJob,
	outcome: 'success' | 'failed'
) => Promise<void>;

class Queue {
	#started = false;
	#running: { id: string; progress?: { current: number; total: number } } | null = null;

	running(id: string) {
		return this.#running?.id === id ? this.#running : null;
	}

	/** A key coalesces pending/running jobs of the same type. attemptsMax includes the first try. */
	async add(
		type: string,
		payload: InputJsonValue,
		{ key, attemptsMax }: { key?: string; attemptsMax?: number } = {}
	): Promise<void> {
		if (
			attemptsMax !== undefined &&
			(!Number.isInteger(attemptsMax) || attemptsMax < 1 || attemptsMax > 2_147_483_647)
		) {
			throw new RangeError('attemptsMax must be a positive 32-bit integer');
		}
		const data = { type, payload, key, attemptsMax, availableAt: new Date() };
		if (key === undefined) {
			await prisma.queueJob.create({ data });
		} else {
			await prisma.queueJob.upsert({
				where: { type_key: { type, key } },
				create: data,
				update: { type }
			});
		}
	}

	async cancel(type: string, key: string, client: Prisma.TransactionClient): Promise<void> {
		await client.queueJob.deleteMany({ where: { type, key } });
	}

	start(handlers: Handlers, onFinished: OnFinished, onChange?: (job: QueueJob) => void): void {
		if (this.#started) return;
		this.#started = true;

		const tick = async () => {
			let ran = false;
			try {
				ran = await this.#runNext(handlers, onFinished, onChange);
			} catch (error) {
				console.error('queue: worker error', error);
			} finally {
				this.#running = null;
				setTimeout(tick, ran ? 0 : 1_000).unref();
			}
		};
		void tick();
	}

	async #runNext(
		handlers: Handlers,
		onFinished: OnFinished,
		onChange?: (job: QueueJob) => void
	): Promise<boolean> {
		const job = await prisma.queueJob.findFirst({
			where: { availableAt: { lte: new Date() } },
			orderBy: [{ availableAt: 'asc' }, { id: 'asc' }]
		});
		if (!job) return false;

		this.#running = { id: job.id };
		onChange?.(job);
		const where = { id: job.id };
		let outcome: 'success' | 'failed' = 'success';
		try {
			if (!Object.hasOwn(handlers, job.type)) throw new Error(`Unknown job type: ${job.type}`);
			await handlers[job.type](job.payload, job.id);
		} catch (error) {
			const attempt = job.attempts + 1;
			console.error(`queue: ${job.type} attempt ${attempt} failed`, error);
			if (attempt < job.attemptsMax) {
				const delay = RETRY_MS[Math.min(job.attempts, RETRY_MS.length - 1)];
				await prisma.queueJob.updateMany({
					where,
					data: {
						attempts: attempt,
						availableAt: new Date(Date.now() + delay)
					}
				});
				onChange?.(job);
				return true;
			}
			outcome = 'failed';
		}
		// Commit the outcome with job removal. Cancellation may have won while the handler ran.
		await prisma.$transaction(async (tx) => {
			const { count } = await tx.queueJob.deleteMany({ where });
			if (count) await onFinished(tx, job, outcome);
		});
		onChange?.(job);
		return true;
	}
}

export default new Queue();
