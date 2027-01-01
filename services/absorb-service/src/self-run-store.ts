/**
 * File store for local HoloAbsorb graphs and embedding indexes.
 * The hosted service keeps its in-memory graph map and Postgres tables.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

export interface GraphSymbol {
  name: string;
  type: string;
  filePath: string;
}

export interface GraphRecord {
  id: string;
  path: string;
  stats: unknown;
  symbols: GraphSymbol[];
  graphJson: string;
  createdAt: string;
}

export interface EmbeddingRecord {
  graphId: string;
  provider: string;
  vectors: number;
  indexJson: string;
}

export interface GraphArtifactStore {
  putGraph(record: GraphRecord): Promise<void>;
  getGraph(id: string): Promise<GraphRecord | null>;
  listGraphs(): Promise<Array<Pick<GraphRecord, 'id' | 'path' | 'stats' | 'createdAt'>>>;
  putEmbedding(record: EmbeddingRecord): Promise<void>;
  getEmbedding(graphId: string): Promise<EmbeddingRecord | null>;
}

export class FileGraphArtifactStore implements GraphArtifactStore {
  constructor(private readonly home: string) {}

  async putGraph(record: GraphRecord): Promise<void> {
    await writeJson(this.graphFile(record.id), record);
  }

  async getGraph(id: string): Promise<GraphRecord | null> {
    return readJson<GraphRecord>(this.graphFile(id));
  }

  async listGraphs(): Promise<Array<Pick<GraphRecord, 'id' | 'path' | 'stats' | 'createdAt'>>> {
    const dir = path.join(this.home, 'graphs');
    let names: string[];
    try {
      names = await fs.readdir(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const rows: Array<Pick<GraphRecord, 'id' | 'path' | 'stats' | 'createdAt'>> = [];
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const record = await readJson<GraphRecord>(path.join(dir, name));
      if (!record) continue;
      rows.push({
        id: record.id,
        path: record.path,
        stats: record.stats,
        createdAt: record.createdAt,
      });
    }
    return rows;
  }

  async putEmbedding(record: EmbeddingRecord): Promise<void> {
    await writeJson(this.embeddingFile(record.graphId), record);
  }

  async getEmbedding(graphId: string): Promise<EmbeddingRecord | null> {
    return readJson<EmbeddingRecord>(this.embeddingFile(graphId));
  }

  private graphFile(id: string): string {
    return path.join(this.home, 'graphs', `${safeId(id)}.json`);
  }

  private embeddingFile(id: string): string {
    return path.join(this.home, 'embeddings', `${safeId(id)}.json`);
  }
}

function safeId(id: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error('Graph id is not a local file name');
  }
  return id;
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value));
  await fs.rename(tmp, file);
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}
