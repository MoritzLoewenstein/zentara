import type { InputJsonValue, JsonValue } from '@prisma/client/runtime/client';
import type { Prisma } from '../../../generated/prisma/client';
import { prisma } from './db';

const RETRY_MS = [60_000, 900_000, 3_600_000, 86_400_000];

type Handlers = Record<string, (payload: JsonValue, jobId: string) => Promise<void>>;

class Queue {
	#started = false;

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

	start(handlers: Handlers): void {
		if (this.#started) return;
		this.#started = true;

		const tick = async () => {
			let ran = false;
			try {
				ran = await this.#runNext(handlers);
			} catch (error) {
				console.error('queue: worker error', error);
			} finally {
				setTimeout(tick, ran ? 0 : 1_000).unref();
			}
		};
		void tick();
	}

	async #runNext(handlers: Handlers): Promise<boolean> {
		const job = await prisma.queueJob.findFirst({
			where: { availableAt: { lte: new Date() } },
			orderBy: [{ availableAt: 'asc' }, { id: 'asc' }]
		});
		if (!job) return false;

		const where = { id: job.id };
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
				return true;
			}
		}
		await prisma.queueJob.deleteMany({ where });
		return true;
	}
}

export default new Queue();
