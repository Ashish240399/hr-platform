import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { SnapshotDriver, type DatabaseSnapshot } from "./database-driver";

/**
 * Stores the database as one JSON file. Default for local development until
 * MONGODB_URI is configured. Writes go to a temp file first and are renamed
 * into place, so a crash never leaves a half-written file.
 */
export class JsonFileDriver extends SnapshotDriver {
  readonly name = "json-file";

  constructor(private readonly file: string) {
    super();
  }

  protected async read(): Promise<DatabaseSnapshot> {
    try {
      const raw = JSON.parse(await readFile(this.file, "utf8")) as Partial<DatabaseSnapshot>;
      return { collections: raw.collections ?? {}, meta: raw.meta ?? {} };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return { collections: {}, meta: {} };
      throw e;
    }
  }

  protected async write(snapshot: DatabaseSnapshot): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(snapshot));
    await rename(tmp, this.file);
  }
}
