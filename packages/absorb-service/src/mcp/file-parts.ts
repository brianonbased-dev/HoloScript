import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface FileIdentity {
  sha256: string;
  bytes: number;
  mtimeMs: number;
}

export function fsyncDirectoryBestEffort(directory: string): void {
  let descriptor: number | undefined;
  try {
    descriptor = fs.openSync(directory, 'r');
    fs.fsyncSync(descriptor);
  } catch {
    // Windows may reject directory handles. File fsync + atomic rename still
    // preserves process-crash safety; POSIX gets the stronger power-loss fence.
  } finally {
    if (descriptor !== undefined) {
      try {
        fs.closeSync(descriptor);
      } catch {
        // Best-effort durability fence only.
      }
    }
  }
}

/** Node refuses to read, write or hash more than 2 GiB in one call. */
const FILE_PART_BYTES = 64 * 1024 * 1024;

/** The file in parts. Each part is only valid until the next one is asked for. */
export function* readFileParts(filePath: string, partBytes = FILE_PART_BYTES): Generator<Buffer> {
  const fd = fs.openSync(filePath, 'r');
  try {
    const part = Buffer.allocUnsafeSlow(Math.min(partBytes, fs.fstatSync(fd).size || 1));
    for (let read; (read = fs.readSync(fd, part, 0, part.length, null)) > 0;) {
      yield part.subarray(0, read);
    }
  } finally {
    fs.closeSync(fd);
  }
}

/** Write a file of any size, piece by piece, and return the digest of what was written. */
export function atomicWritePartsSync(targetPath: string, parts: Iterable<Buffer>): FileIdentity {
  const directory = path.dirname(targetPath);
  fs.mkdirSync(directory, { recursive: true });
  const tempPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const hash = createHash('sha256');
  let bytes = 0;
  let fd: number | undefined;
  try {
    fd = fs.openSync(tempPath, 'wx');
    for (const part of parts) {
      for (let start = 0; start < part.length; start += FILE_PART_BYTES) {
        const piece = part.subarray(start, start + FILE_PART_BYTES);
        fs.writeFileSync(fd, piece);
        hash.update(piece);
        bytes += piece.length;
      }
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tempPath, targetPath);
    fsyncDirectoryBestEffort(directory);
  } catch (err) {
    if (fd !== undefined) fs.closeSync(fd);
    fs.rmSync(tempPath, { force: true });
    throw err;
  }
  return { sha256: hash.digest('hex'), bytes, mtimeMs: fs.statSync(targetPath).mtimeMs };
}
