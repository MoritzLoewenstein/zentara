import { prisma } from './db';
import type { Prisma, UserRecord } from '../../../generated/prisma/client';
import { type JsonValue } from '@prisma/client/runtime/client';

class UserRecordClass {
	async add(userId: string, recordType: string, value: Exclude<JsonValue, null>): Promise<string> {
		const row = await prisma.userRecord.create({
			select: {
				id: true
			},
			data: {
				userId,
				recordType,
				value
			}
		});
		return row.id;
	}

	async update(userId: string, id: string, value: Exclude<JsonValue, null>): Promise<void> {
		await prisma.userRecord.update({
			select: {
				id: true
			},
			data: {
				value
			},
			where: {
				userId,
				id
			}
		});
	}

	async upsertExternal(
		userId: string,
		recordType: string,
		externalId: string,
		value: Exclude<JsonValue, null>,
		client: Prisma.TransactionClient = prisma
	): Promise<void> {
		await client.userRecord.upsert({
			select: {
				id: true
			},
			create: {
				userId,
				externalId,
				recordType,
				value
			},
			update: {
				value
			},
			where: {
				userId_recordType_externalId: {
					userId,
					recordType,
					externalId
				}
			}
		});
	}

	async getSingle(userId: string, id: string): Promise<UserRecord | null> {
		const row = await prisma.userRecord.findUnique({
			where: {
				userId,
				id
			}
		});
		return row;
	}

	async getByType(userId: string, recordType: string): Promise<UserRecord[]> {
		const rows = await prisma.userRecord.findMany({
			where: {
				userId,
				recordType
			}
		});
		return rows;
	}

	async getCountsByType(userId: string): Promise<Partial<Record<string, number>>> {
		const groups = await prisma.userRecord.groupBy({
			by: ['recordType'],
			where: { userId },
			_count: { _all: true }
		});
		return Object.fromEntries(groups.map(({ recordType, _count }) => [recordType, _count._all]));
	}

	async deleteSingle(userId: string, id: string): Promise<void> {
		// deleteMany: do not error if option does not exist
		await prisma.userRecord.deleteMany({
			where: {
				userId,
				id
			}
		});
	}

	async deleteByType(
		userId: string,
		recordType: string,
		client: Prisma.TransactionClient = prisma
	): Promise<number> {
		const { count } = await client.userRecord.deleteMany({
			where: {
				userId,
				recordType
			}
		});
		return count;
	}
}

const instance = new UserRecordClass();
export default instance;
