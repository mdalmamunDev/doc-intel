import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { v4 as uuid } from "uuid";
import { config } from "../config";
import { sanitizeFilename } from "../utils/fileguard";

export interface StoredFile {
  storagePath: string; // relative path used as the DB-persisted identifier
  checksum: string; // sha256 of the file bytes
}

export interface StorageDriver {
  save(buffer: Buffer, originalFilename: string): Promise<StoredFile>;
  read(storagePath: string): Promise<Buffer>;
  delete(storagePath: string): Promise<void>;
  absolutePath(storagePath: string): string;
}

/**
 * Stores files under <STORAGE_LOCAL_PATH>/<uuid>/<sanitized-original-name>.
 * The UUID prefix guarantees no collisions and keeps the original filename
 * for human readability without trusting it for path construction.
 */
class LocalStorageDriver implements StorageDriver {
  constructor(private readonly root: string) {}

  private async ensureRoot() {
    await fs.mkdir(this.root, { recursive: true });
  }

  absolutePath(storagePath: string): string {
    return path.join(this.root, storagePath);
  }

  async save(buffer: Buffer, originalFilename: string): Promise<StoredFile> {
    await this.ensureRoot();
    const checksum = createHash("sha256").update(buffer).digest("hex");
    const dir = uuid();
    const safeName = sanitizeFilename(originalFilename);
    const relativePath = path.join(dir, safeName);
    const fullDir = path.join(this.root, dir);
    await fs.mkdir(fullDir, { recursive: true });
    await fs.writeFile(path.join(fullDir, safeName), buffer, { mode: 0o600 });
    return { storagePath: relativePath, checksum };
  }

  async read(storagePath: string): Promise<Buffer> {
    return fs.readFile(this.absolutePath(storagePath));
  }

  async delete(storagePath: string): Promise<void> {
    await fs.rm(path.dirname(this.absolutePath(storagePath)), { recursive: true, force: true });
  }
}

function buildDriver(): StorageDriver {
  if (config.STORAGE_DRIVER === "local") {
    return new LocalStorageDriver(path.resolve(config.STORAGE_LOCAL_PATH));
  }
  throw new Error(
    `Storage driver "${config.STORAGE_DRIVER}" is not implemented. Implement StorageDriver ` +
      "and wire it up here (e.g. an S3Driver backed by @aws-sdk/client-s3) — see ARCHITECTURE.md.",
  );
}

export const storage: StorageDriver = buildDriver();
