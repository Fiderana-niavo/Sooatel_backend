import * as fs from "fs";
import * as path from "path";
import { IndexingResult } from "../types/chatbot.type";
import { chunkDocument } from "../utils/chunker.util";
import { storeChunks, clearChunks, initVectorTable, getChunksCount } from "./vectorStore.service";

// ─── Indexing Service ────────────────────────────────────────────────────────
// Orchestrates the full indexing pipeline:
// 1. Read document  2. Chunk  3. Embed + Store

function getDocsDir(): string {
  const localDocs = path.join(__dirname, "../docs");
  if (fs.existsSync(localDocs)) return localDocs;
  const srcDocs = path.join(process.cwd(), "src/modules/chatbot/docs");
  if (fs.existsSync(srcDocs)) return srcDocs;
  return localDocs;
}

function readDocumentContent(filePath: string): string {
  return fs.readFileSync(filePath, "utf-8");
}

function resolveDocPath(filename: string): string {
  return path.join(getDocsDir(), filename);
}

export async function indexDocument(filename: string, overwrite = true): Promise<IndexingResult> {
  await initVectorTable();

  const filePath = resolveDocPath(filename);
  const content = readDocumentContent(filePath);
  const source = filename;

  if (overwrite) {
    await clearChunks(source);
  }

  const chunks = chunkDocument(content, source);
  let indexed = 0;
  let failed = 0;

  // Process in batches of 20 to avoid rate limits
  const BATCH_SIZE = 20;
  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    try {
      const stored = await storeChunks(batch);
      indexed += stored;
    } catch (err) {
      console.error(`❌ Batch [${i}–${i + batch.length - 1}] failed:`, err);
      failed += batch.length;
    }
  }

  return { totalChunks: chunks.length, indexed, failed };
}

export async function indexAllDocuments(overwrite = true): Promise<IndexingResult> {
  await initVectorTable();

  const docsDir = getDocsDir();
  if (!fs.existsSync(docsDir)) {
    console.warn(`⚠️ Chatbot docs dir not found at ${docsDir}`);
    return { totalChunks: 0, indexed: 0, failed: 0 };
  }

  const files = fs.readdirSync(docsDir).filter((f) => f.endsWith(".md") || f.endsWith(".txt"));

  let total = 0;
  let indexed = 0;
  let failed = 0;

  for (const file of files) {
    const result = await indexDocument(file, overwrite);
    total += result.totalChunks;
    indexed += result.indexed;
    failed += result.failed;
  }

  return { totalChunks: total, indexed, failed };
}

export async function autoIndexIfEmpty(): Promise<void> {
  try {
    await initVectorTable();
    const count = await getChunksCount();
    if (count === 0) {
      console.log("ℹ️ Base vectorielle vide. Indexation automatique des connaissances...");
      const result = await indexAllDocuments(false);
      console.log(`✅ Base de connaissances indexée (${result.indexed} chunks enregistrés).`);
    }
  } catch (err) {
    console.error("⚠️ Échec de l'auto-indexation du chatbot:", err);
  }
}
