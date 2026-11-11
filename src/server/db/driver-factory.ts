import path from "node:path";
import type { DatabaseDriver } from "./database-driver";
import { JsonFileDriver } from "./json-file-driver";
import { MemoryDriver } from "./memory-driver";
import { MongoDriver } from "./mongo-driver";

/**
 * Picks the storage backend from the environment:
 *   MONGODB_URI set           → MongoDB (MONGODB_DB optional, defaults to the db in the URI)
 *   DATABASE_DRIVER=memory    → in-memory
 *   otherwise                 → JSON file at DATA_FILE (default .data/peoplix-db.json)
 */
export class DatabaseDriverFactory {
  static fromEnv(env: NodeJS.ProcessEnv = process.env): DatabaseDriver {
    if (env.MONGODB_URI) return new MongoDriver(env.MONGODB_URI, env.MONGODB_DB || undefined);
    if (env.DATABASE_DRIVER === "memory") return new MemoryDriver();
    return new JsonFileDriver(env.DATA_FILE ?? path.join(process.cwd(), ".data", "peoplix-db.json"));
  }
}
