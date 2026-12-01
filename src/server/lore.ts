import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

const LORE_SUBDIRS = ["rules", "story", "lore"] as const;

export type LoreChunk = {
  source: string;
  text: string;
};

async function listTextFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith(".") || entry.name === ".gitkeep") continue;
    if (entry.isDirectory()) {
      out.push(...(await listTextFiles(full)));
    } else if (/\.(md|txt|markdown)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/** Load all lore files once (simple; no vector DB yet). */
export async function loadAllLore(): Promise<LoreChunk[]> {
  const chunks: LoreChunk[] = [];
  for (const sub of LORE_SUBDIRS) {
    const dir = path.join(config.dataDir, sub);
    const files = await listTextFiles(dir);
    for (const file of files) {
      const text = await fs.readFile(file, "utf8");
      const trimmed = text.trim();
      if (!trimmed) continue;
      chunks.push({
        source: path.relative(config.dataDir, file),
        text: trimmed,
      });
    }
  }
  return chunks;
}

function scoreChunk(query: string, text: string): number {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);
  if (words.length === 0) return 0;
  const hay = text.toLowerCase();
  let score = 0;
  for (const w of words) {
    if (hay.includes(w)) score += 1;
  }
  return score;
}

/** Keyword retrieval stand-in for FAISS until embeddings are added back. */
export async function retrieveLore(
  query: string,
  topK = 3,
): Promise<LoreChunk[]> {
  const all = await loadAllLore();
  if (all.length === 0) return [];

  return all
    .map((c) => ({ c, score: scoreChunk(query, c.text) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((x) => x.c);
}

export function formatLoreContext(chunks: LoreChunk[]): string {
  if (chunks.length === 0) return "";
  return chunks
    .map((c) => `[${c.source}]\n${c.text}`)
    .join("\n\n---\n\n");
}
