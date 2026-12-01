import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

export type MysteryClue = {
  id: string;
  name: string;
  description: string;
  location: string;
  tags: string[];
};

export type MysteryNpc = {
  id: string;
  name: string;
  role: string;
  location: string;
  description: string;
  disposition: string;
};

export type MysterySecret = {
  id: string;
  description: string;
  revealToPlayer: boolean;
};

export type Mystery = {
  id: string;
  title: string;
  location: string;
  status: string;
  summary: string;
  clues: MysteryClue[];
  npcs: MysteryNpc[];
  secrets: MysterySecret[];
};

export async function loadMystery(id: string): Promise<Mystery | null> {
  const file = path.join(config.dataDir, "story", "mysteries", `${id}.json`);
  try {
    const raw = await fs.readFile(file, "utf8");
    const data = JSON.parse(raw) as Mystery;
    return {
      ...data,
      clues: data.clues ?? [],
      npcs: data.npcs ?? [],
      secrets: data.secrets ?? [],
    };
  } catch {
    return null;
  }
}

export async function listMysteries(): Promise<{ id: string; title: string; status: string }[]> {
  const dir = path.join(config.dataDir, "story", "mysteries");
  try {
    const entries = await fs.readdir(dir);
    const out: { id: string; title: string; status: string }[] = [];
    for (const entry of entries) {
      if (!entry.endsWith(".json")) continue;
      const mystery = await loadMystery(entry.replace(/\.json$/, ""));
      if (mystery) out.push({ id: mystery.id, title: mystery.title, status: mystery.status });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Build the DM context for a mystery.
 * Known clues are shown to the player; unknown secrets are withheld from
 * the player but the DM still needs to know the truth.
 */
export function formatMysteryContext(
  mystery: Mystery,
  knownClueIds: string[],
): string {
  const known = mystery.clues.filter((c) => knownClueIds.includes(c.id));
  const unknown = mystery.clues.filter((c) => !knownClueIds.includes(c.id));

  const lines: string[] = [
    `Mystery: ${mystery.title}`,
    `Location: ${mystery.location}`,
    `Summary: ${mystery.summary}`,
    "",
    "Known to the player:",
  ];
  if (known.length === 0) {
    lines.push("  (no clues known yet)");
  }
  for (const c of known) {
    lines.push(`  - ${c.name}: ${c.description}`);
  }
  lines.push("", "Unknown clues (do NOT reveal these until the player discovers them):");
  for (const c of unknown) {
    lines.push(`  - ${c.name}: ${c.description}`);
  }
  lines.push("", "NPCs:");
  for (const n of mystery.npcs) {
    lines.push(`  - ${n.name} (${n.role}, ${n.location}): ${n.description} [${n.disposition}]`);
  }
  lines.push("", "Secrets the DM knows (do NOT contradict; reveal only via clue discovery):");
  for (const s of mystery.secrets) {
    lines.push(`  - ${s.description}`);
  }
  return lines.join("\n");
}

/** Player-facing summary — only what the player has discovered. */
export function formatMysteryForPlayer(
  mystery: Mystery,
  knownClueIds: string[],
): string {
  const known = mystery.clues.filter((c) => knownClueIds.includes(c.id));
  return [
    `Mystery: ${mystery.title}`,
    `Status: ${mystery.status}`,
    `Clues known: ${known.length}/${mystery.clues.length}`,
    ...known.map((c) => `  - ${c.name}`),
  ].join("\n");
}
