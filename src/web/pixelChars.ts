import { appearance, type Appearance } from "../server/appearance";
import { bakeSprite, cachedSprite, shade } from "./pixel";

export type CharStyle = Appearance & { race: string };
export type WalkFrame = "idle" | "a" | "b";
export const skinFor = (race: string) =>
  (
    ({ Orc: "#89ae73", Goblin: "#92b644", Mystic: "#af8ddc", Elf: "#f4c69d", Dwarf: "#c28059" }) as Record<
      string,
      string
    >
  )[race] ?? "#deaa80";
const make = (race: string, style: Partial<Appearance>): CharStyle => ({ race, ...appearance(style) });
export const DM_STYLE = make("Mystic", {
  headwear: "Wizard",
  beard: "Braided",
  hairColor: "#dfdcf2",
  tunic: "#674088",
  trim: "#88e1ee",
});
const villagers = [
  make("Human", { hair: "Curls", tunic: "#5d84a8", skin: "#995d46", gender: "Man" }),
  make("Elf", { hair: "Braids", hairColor: "#e6c789", tunic: "#367e65", gender: "Woman" }),
  make("Dwarf", { headwear: "Feather cap", hatColor: "#9f5042", beard: "Braided", tunic: "#885437" }),
  make("Orc", { hair: "Crest", tunic: "#925169", hairColor: "#332537" }),
  make("Human", { headwear: "Hood", hair: "Sweep", hatColor: "#425670", tunic: "#506075" }),
];
const performers: Record<string, CharStyle> = {
  pippa: make("Human", { hair: "Curls", hairColor: "#ed934e", tunic: "#bd4055", trim: "#ffde79" }),
  brann: villagers[2]!,
  nella: make("Elf", { hair: "Braids", tunic: "#c85677", gender: "Woman" }),
  finch: make("Orc", { hair: "Crest", tunic: "#31998b" }),
  lark: make("Elf", { headwear: "Feather cap", hatColor: "#3862af", tunic: "#7443a5" }),
};
const masked = make("Human", { headwear: "Hood", hatColor: "#3a344b", tunic: "#302a40", trim: "#886582" });
const clockwork = make("Clockwork", { hair: "Bald", tunic: "#b64444", trim: "#ffcf6a" });
export function npcStyle(name: string) {
  if (name === "clockwork") return clockwork;
  if (name.startsWith("clan-")) return masked;
  if (Object.hasOwn(performers, name)) return performers[name]!;
  let n = 0;
  for (const ch of name) n = (31 * n + ch.charCodeAt(0)) >>> 0;
  return villagers[n % villagers.length]!;
}
export function heroStyle(hero: { name: string; race: string; appearance?: Appearance }): CharStyle {
  if (hero.appearance) return { ...hero.appearance, race: hero.race };
  const base = npcStyle(hero.name);
  return make(hero.race, { ...base, skin: undefined, beard: hero.race === "Dwarf" ? "Braided" : "None" });
}
const goblin = make("Goblin", { hair: "Crest", hairColor: "#99412d", tunic: "#814633", trim: "#e18b39" });
// Distinct silhouettes/palettes for the monsters added to encounters — otherwise
// every new monster inherited a random villager look.
const dockThug = make("Human", { hair: "Crest", hairColor: "#2e2a26", tunic: "#5a5148", trim: "#b8b0a0", skin: "#a97a54", gender: "Man" });
const brineHound = make("Orc", { hair: "Crest", hairColor: "#3a3f45", tunic: "#3f4a52", trim: "#7fd4e0", skin: "#6f8f6a" });
const cultAcolyte = make("Mystic", { headwear: "Hood", hatColor: "#1e1a2a", tunic: "#241f33", trim: "#8dfbea" });
const frostRevenant = make("Mystic", { headwear: "Hood", hatColor: "#223043", tunic: "#2b3a52", trim: "#a8e4ff", skin: "#bcd8e8" });
const MONSTERS: Record<string, CharStyle> = {
  goblin,
  "dock-thug": dockThug,
  "brine-hound": brineHound,
  "cult-acolyte": cultAcolyte,
  "frost-revenant": frostRevenant,
};
export const monsterStyle = (name: string) => {
  const key = name.toLowerCase().replace(/[^a-z-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  if (MONSTERS[key]) return MONSTERS[key]!;
  // Numbered goblins ("Goblin 2") lose their suffix before the lookup.
  const base = key.replace(/-\d+$/, "");
  return MONSTERS[base] ?? (key.includes("goblin") ? goblin : npcStyle(name));
};
export function walkFrame(moving: boolean, time: number): WalkFrame {
  if (!moving) return "idle";
  const phase = Math.floor(time / 85) % 4;
  return phase === 0 ? "a" : phase === 2 ? "b" : "idle";
}

// Paint each layer at native resolution, then trace the combined silhouette.
// Rows are centred on the same spine, so the footwear stays anchored across hats.
export type Facing = -1 | 0 | 1;
export function characterSprite(
  style: CharStyle,
  frame: WalkFrame = "idle",
  active = false,
  flex = false,
  facing: Facing = 0,
) {
  const key = `zx4|${JSON.stringify(style)}|${frame}|${active}|${flex}|${facing}`;
  const cached = cachedSprite(key);
  if (cached) return cached;
  const { race, hair, headwear, gender, tunic, trim, hairColor } = style;
  const gob = race === "Goblin", orc = race === "Orc", mystic = race === "Mystic";
  const robot = race === "Clockwork";
  const skin = style.skin ?? skinFor(race);
  // ZX-like proportions: small head, long legs, readable silhouette at 2 art px.
  const W = 32, H = 48;
  const grid = Array.from({ length: H }, () => Array<string>(W).fill("."));
  const stamp = (x: number, y: number, ...rows: string[]) =>
    rows.forEach((row, j) =>
      [...row].forEach((c, i) => {
        if (c !== "." && y + j >= 0 && y + j < H && x + i >= 0 && x + i < W) grid[y + j]![x + i] = c;
      }),
    );
  const layer = (y: number, ...rows: string[]) =>
    rows.forEach((row, i) => stamp(Math.floor(W / 2) - Math.floor(row.length / 2), y + i, row));
  const facingLeft = facing < 0;
  // Palette keys only — never raw colors in the grid.
  //  a/A/d = armor, g/G = trim, c/C = glow, v = visor, s/S/n = skin,
  //  h/H/f = hair, t/T/L = cloth, b/B = boot, m = metal, o = outline.

  if (robot) {
    // --- the one clockwork oddity kept in the cellar -----------------------
    stamp(facingLeft ? 18 : 12, 1, "..gG", ".gGg", "gGg.", "Gg..", "g...");
    layer(3, "....aaaa....", "..aAAaaAAa..", ".aAAaaaaAAa.", "aaaaaaaaaaaa", "aAAaaaaaaAAa");
    layer(7, "avvvvvvvvvva", "avvccvvccvva", "avvvvvvvvvva");
    layer(10, "aaaassssaaaa", ".aaasssaaa.", "..aammmma..");
    stamp(5, 12, "aaaa", "aAAaa", "aAAaa", ".aaa");
    stamp(23, 12, "aaaa", "aaAAa", "aaAAa", "aaa.");
    layer(12, "..dddddddddddd..", ".dAAAAAAAAAAAAd.", "dAAaaaaaaaaaaAAAd");
    layer(15, "dAAaaccGCCcccAAAd", "dAAacGGcccGGcAAAd", "dAAacGGccGGcccAAAd", "dAAaaccGCCcccAAAd");
    layer(19, ".dAAaccccccccAAAd.", ".dAAaaaaaaaaAAAd.", "..dddddddddddd..");
    layer(22, ".mmmmmmmmmmmmmm.", "..mggGGGGGGggm..");
    layer(24, "..dAAAAAAAAAAd..", ".dAAaaaaaaaaAAd.", "..ddddddddddd..");
    for (const side of [-1, 1]) {
      const ax = side < 0 ? 7 : 22;
      stamp(ax, 18, "ddd", "aAAa", "aAAa", "ddd", "mmm", "aaa");
      stamp(ax, 24, "AAA", "aAAa", "ddd");
    }
    for (const lx of [10, 18]) {
      stamp(lx, 27, "aaaa", "aAAa", "aAAa", "dddd");
      stamp(lx, 31, "dddd", "aAAa", "aAAa", "aAAa", "dddd");
      stamp(lx - 1, 36, "BBBBBB", "bbBBBb", "dddddd");
      stamp(lx - 1, 39, "MMMMMM");
    }
  } else {
    // --- fantasy villager / hero ------------------------------------------
    // Long hair / hood backing, behind the face
    if (hair === "Braids" || headwear === "Hood") {
      stamp(9, 4, "hhh", "hhh", "HHH", "HHH", "hhh", "HHH", "hhh");
      stamp(20, 4, "hhh", "hhh", "HHH", "HHH", "hhh", "HHH", "hhh");
    }
    // Face — compact, with brows, eye glints, nose and mouth
    layer(3,
      "..ssssssss..",
      ".ssssssssss.",
      "ssssssssssss",
      "sseesssseesS",
      "ssssssssssss",
      "sssrrrrssss",
      ".ssssssssss.",
      "..SSSSSSSS..",
    );
    stamp(11, 5, "HH", "H");
    stamp(18, 5, "HH", "H");
    stamp(12, 6, "w", "w");
    stamp(18, 6, "w", "w");
    stamp(15, 7, "n");
    stamp(13, 8, "S");
    if (facing !== 0) stamp(19, 6, "ssS", "sSS"); // far eye smaller in 3/4
    // Ears for the pointy-eared races
    if (race === "Elf" || gob || orc) {
      stamp(8, 5, "s..", "ss.", ".ss");
      stamp(21, 5, "..s", ".ss", "ss.");
    }
    // Hair styles
    if (hair !== "Bald") {
      if (hair === "Curls")
        layer(1, "..hhhhhhhh..", ".hffhhhffff.", "hffhhhhhfhhH", "hhhhhhhhhhhH", ".HHHHHHHHHH.");
      else if (hair === "Braids")
        layer(1, "..hhhhhhhh..", ".hffhhhffff.", "hhhhhhhhhhhH", ".HHHHHHHHHH.");
      else if (hair === "Crest")
        layer(1, ".....hh.....", "...hffhh....", "..hhhhhhh...", ".hhhhhhhhh..", "HHHHHHHHHHH.");
      else if (hair === "Sweep")
        layer(1, "..hhhhhhhh..", ".hhfffffff..", "hhffffffhhH.", "hhhhhhhhhhhH", ".HHHHHHHHHH.");
      else
        layer(1, "..hhhhhhhh..", ".hffhhhhhhh.", "hhhffffhhhH.", "hhhhhhhhhhhH", ".HHHHHHHHHH.");
    }
    if (orc || gob) stamp(11, 3, "ffff", "ff");
    // Headwear
    if (headwear === "Feather cap") {
      layer(1, "...aaaaaa...", "..aAAaaaaaa.", ".aAAaaaaaaaa", "aaaaaaaaaaaa", ".DDggggggDD.");
      stamp(facingLeft ? 8 : 21, 0, "wG", "Gg", "g.");
    } else if (headwear === "Wizard") {
      layer(0, "......aa....", ".....aAaD...", "....aAAaD...", "...aAAAaD...", "..aAAAAaD...", ".aAAAAAaD...", "aAAAAAAaD...", "gggggGGggggg");
    } else if (headwear === "Hood") {
      layer(1, "...aaaaaa...", "..aAAaaaaaaa", ".aAAAAAAAAAa", ".aaaDDDDaaaD", "aaaDD..DDaaD");
      stamp(9, 5, "aD", "aD", "aD", "aD");
      stamp(21, 5, "Da", "Da", "Da", "Da");
    } else if (headwear === "Circlet") {
      layer(2, "gggggGGggggg", ".....cc.....");
    }
    if (mystic) layer(2, "...c..c...", "....cc....", "....cc....");
    // Beard
    if (style.beard !== "None") {
      layer(9, "H........H", "Hhhh..hhhH", ".HhhhhhhH.", "..HhhhhH..", "...HHHH...");
    }
    // Torso: tunic with shoulder mantle, collar, seams, buttons, belt
    stamp(6, 12, "ttt", "tLLt", "tLLt", "ttt");
    stamp(23, 12, "ttt", "tLLt", "tLLt", "ttt");
    layer(11,
      ".tttttttttt.",
      "tttLLLLLLttt",
      "tttttttttttt",
      "ttggggggggtt",
      "tttttttttttt",
      "tttmmmtttttt",
      "tttmmmtttttt",
      "tttttttttttt",
      "ttggggggggtt",
    );
    if (gender === "Woman") layer(22, "..TttbbttT..", ".TtLtbbttTT.", "TggggbbggggT");
    // Arms with rolled sleeves and cuffs
    for (const side of [-1, 1]) {
      const ax = side < 0 ? 7 : 22;
      const off = frame === (side < 0 ? "b" : "a") ? 1 : 0;
      stamp(ax, 16 + off, "TTT", "tLLt", "tLLt", "TTT", "ggg", "sss");
      stamp(ax, 22 + off, "LLL", "tLLt", "TTT");
      stamp(ax, 26 + off, "sss");
    }
    if (flex) {
      stamp(4, 15, "ttt", "tLLt", "TTT");
      stamp(25, 15, "ttt", "tLLt", "TTT");
    }
    // Skirt / tunic hem
    layer(23, "tttttttttttt", "tTTttttttTTt", "tTTttttttTTt", ".tttttttttt.");
    // Belt + buckle
    layer(21, "mmmmmmmmmmmm", ".ggGGGGGGgg.", "..mGGyyGGm..");
    // Legs: trousers, knee bands, boots with laces
    for (const lx of [10, 18]) {
      stamp(lx, 27, "tttt", "tLLt", "tLLt", "tttt");
      stamp(lx, 31, "TTTT", "tLLt", "tLLt", "TTTT");
      stamp(lx - 1, 36, "BBBBBB", "bbBBBb", "dddddd");
      stamp(lx - 1, 39, "MMMMMM");
      stamp(lx, 35, "ww", "ww");
    }
  }

  const trace = (ink: string) => {
    const old = grid.map((r) => r.join(""));
    grid.forEach((r, y) =>
      r.forEach((c, x) => {
        if (
          c === "." &&
          [old[y - 1]?.[x], old[y + 1]?.[x], old[y]?.[x - 1], old[y]?.[x + 1]].some((v) => v && v !== ".")
        )
          r[x] = ink;
      }),
    );
  };
  trace("o");
  if (active) trace("+");
  const top = grid.findIndex((r) => r.some((c) => c !== "."));
  const rows = grid.slice(top, 42).map((r) => (facingLeft ? r.reverse() : r).join(""));
  const glow = gob || orc ? "#ffb347" : "#6fe6ff";
  return bakeSprite(key, rows, {
    o: "#17131c", "+": "#65ff83",
    a: shade(tunic, -0.12), A: shade(tunic, 0.32), d: shade(tunic, -0.42), D: shade(tunic, -0.6),
    g: trim, G: shade(trim, 0.45), y: "#e8c050",
    c: glow, C: "#fff3d4", v: "#101a2c",
    s: skin, S: shade(skin, -0.24), n: shade(skin, 0.18),
    h: hairColor, H: shade(hairColor, -0.37), f: shade(hairColor, 0.3),
    t: tunic, T: shade(tunic, -0.39), L: shade(tunic, 0.22),
    b: "#2a2f3c", B: shade(tunic, 0.12),
    m: "#b9c9d6", M: "#c8d6e2",
    w: "#fff3d4", r: "#9f504c",
  });
}
