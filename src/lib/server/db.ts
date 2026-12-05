import { PrismaClient } from '../../../generated/prisma/client';
import { DATABASE_URL } from '$app/env/private';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import Database from 'better-sqlite3';

const adapter = new PrismaBetterSqlite3({ url: DATABASE_URL });

export const prisma = new PrismaClient({
	adapter
});

class Db {
	#db: InstanceType<typeof Database> | null = null;
	init() {
		this.#db = new Database(DATABASE_URL.replace('file:', ''));
		this.#db.pragma('journal_mode = WAL');
	}
	getBackup() {
		return this.#db!.serialize();
	}
}
export const db = new Db();
