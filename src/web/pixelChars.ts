import { appearance, type Appearance } from "../server/appearance";
import { bakeSprite, cachedSprite } from "./pixel";
import { getCustomSprite, getSpriteRoutes, resolveCustomSpriteCanvas } from "./spriteStore";

export type CharStyle = Appearance & { race: string; species?: string };
export type WalkFrame = "idle" | "a" | "b";
export type Facing = -1 | 0 | 1 | 2;

export const skinFor = (race: string) =>
  (
    ({
      Orc: "#84ab6b",
      Goblin: "#8eb546",
      Mystic: "#b496de",
      Elf: "#f4c8a2",
      Dwarf: "#c98761",
      Undead: "#a7c8dc",
      Beast: "#5b7970",
      Clockwork: "#e2b878",
    }) as Record<string, string>
  )[race] ?? "#e0ae84";

const make = (race: string, style: Partial<Appearance>, species?: string): CharStyle => ({
  race,
  ...(species ? { species } : {}),
  ...appearance(style),
});

export const DM_STYLE = make("Mystic", {
  headwear: "Wizard",
  beard: "Braided",
  hairColor: "#e4dff5",
  tunic: "#623d8c",
  trim: "#7be5f2",
  hatColor: "#503175",
});

export function dmStyle(): CharStyle {
  const spriteId = getSpriteRoutes().npcs["dm"];
  return spriteId ? { ...DM_STYLE, spriteId } : DM_STYLE;
}

const villagers = [
  make("Human", { hair: "Curls", tunic: "#4e78a0", skin: "#9e6248", gender: "Man" }),
  make("Elf", { hair: "Braids", hairColor: "#e6c789", tunic: "#358068", gender: "Woman" }),
  make("Dwarf", { headwear: "Feather cap", hatColor: "#9f4d40", beard: "Braided", tunic: "#8a5337" }),
  make("Orc", { hair: "Crest", tunic: "#8e4d66", hairColor: "#332438" }),
  make("Human", { headwear: "Hood", hair: "Sweep", hatColor: "#425874", tunic: "#4d617a" }),
];

const performers: Record<string, CharStyle> = {
  pippa: make("Human", { hair: "Curls", hairColor: "#eb8b47", tunic: "#bf3e55", trim: "#ffdc73", gender: "Woman" }),
  brann: villagers[2]!,
  nella: make("Elf", { hair: "Braids", hairColor: "#5c3442", tunic: "#c45276", trim: "#ffd88a", gender: "Woman" }),
  finch: make("Orc", { hair: "Crest", hairColor: "#2e2433", tunic: "#2f9488", trim: "#f2c663" }),
  lark: make("Elf", { headwear: "Feather cap", hatColor: "#365dab", hairColor: "#d9b677", tunic: "#6f42a3", trim: "#9ee8f5" }),
  miri: make("Human", { hair: "Curls", hairColor: "#784432", tunic: "#b57d47", trim: "#f5dc93", gender: "Woman" }),
  oren: make("Human", { headwear: "Feather cap", hatColor: "#8c3342", hairColor: "#3d2924", tunic: "#a13b4a", trim: "#f2c55c", gender: "Man" }),
  petal: make("Elf", { hair: "Sweep", hairColor: "#d68c7e", tunic: "#3f8c7a", trim: "#f5b08e", gender: "Woman" }),
  innkeeper: make("Dwarf", { hair: "Sweep", beard: "Short", hairColor: "#6e4736", tunic: "#7d543a", trim: "#e3b65b", gender: "Man" }),
  "dock-worker": make("Human", { hair: "Sweep", hairColor: "#4a382e", tunic: "#495d70", trim: "#bfa477", skin: "#b8825e", gender: "Man" }),
};

const masked = make("Human", { headwear: "Hood", hatColor: "#363047", tunic: "#2d273d", trim: "#8c6588" }, "rogue");
const clockwork = make("Clockwork", { hair: "Bald", tunic: "#c4453d", trim: "#f4c358" }, "clockwork");

export function npcStyle(name: string): CharStyle {
  const low = name.toLowerCase();
  const routes = getSpriteRoutes();
  const routed = routes.npcs[name] ?? routes.npcs[low];
  let base: CharStyle;
  if (low === "clockwork" || low === "copper john") base = clockwork;
  else if (low.startsWith("clan-") || low.startsWith("shadow-clan")) base = masked;
  else if (Object.hasOwn(performers, low)) base = performers[low]!;
  else {
    let n = 0;
    for (const ch of name) n = (31 * n + ch.charCodeAt(0)) >>> 0;
    base = villagers[n % villagers.length]!;
  }
  return routed ? { ...base, spriteId: routed } : base;
}

export function heroStyle(hero: { name: string; race: string; appearance?: Appearance }): CharStyle {
  const routes = getSpriteRoutes();
  if (hero.appearance) {
    const routed = hero.appearance.spriteId || routes.races[hero.race];
    return { ...hero.appearance, ...(routed ? { spriteId: routed } : {}), race: hero.race };
  }
  const base = npcStyle(hero.name);
  const routed = routes.races[hero.race];
  return make(hero.race, {
    ...base,
    skin: undefined,
    beard: hero.race === "Dwarf" ? "Braided" : "None",
    ...(routed ? { spriteId: routed } : {}),
  });
}

const goblin = make("Goblin", { hair: "Crest", hairColor: "#9c3e2b", tunic: "#7d4531", trim: "#e6903c" }, "goblin");
const dockThug = make(
  "Human",
  { hair: "Crest", hairColor: "#2d2824", tunic: "#5e5046", trim: "#c7b28a", skin: "#a87652", gender: "Man" },
  "dock-thug",
);
const brineHound = make(
  "Beast",
  { hair: "Crest", hairColor: "#323f45", tunic: "#45585e", trim: "#76dce8", skin: "#5b7970" },
  "brine-hound",
);
const cultAcolyte = make(
  "Mystic",
  { headwear: "Hood", hatColor: "#211b30", tunic: "#29223b", trim: "#7ef5e4", skin: "#9e90b8" },
  "cult-acolyte",
);
const frostRevenant = make(
  "Undead",
  { headwear: "None", hatColor: "#22344a", tunic: "#2e4663", trim: "#9ee6ff", skin: "#b8daeb" },
  "frost-revenant",
);

const MONSTERS: Record<string, CharStyle> = {
  goblin,
  "dock-thug": dockThug,
  "brine-hound": brineHound,
  "cult-acolyte": cultAcolyte,
  "frost-revenant": frostRevenant,
  clockwork,
};

export const monsterStyle = (name: string): CharStyle => {
  const key = name.toLowerCase().replace(/[^a-z-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  const baseKey = key.replace(/-\d+$/, "");
  const routes = getSpriteRoutes();
  const routed = routes.monsters[key] ?? routes.monsters[baseKey];
  const base = MONSTERS[key] ?? MONSTERS[baseKey] ?? (key.includes("goblin") ? goblin : npcStyle(name));
  return routed ? { ...base, spriteId: routed } : base;
};

export function walkFrame(moving: boolean, time: number, spriteId?: string): WalkFrame {
  if (!moving) return "idle";
  const stepMs = (spriteId ? getCustomSprite(spriteId)?.fps : undefined) ?? 95;
  const phase = Math.floor(time / stepMs) % 4;
  return phase === 0 ? "a" : phase === 2 ? "b" : "idle";
}

// --- Capcom / jRPG hue-shifted color ramps ---

function parseHex(c: string): [number, number, number] {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return [180, 140, 110];
  let h = m[1]!;
  if (h.length === 3) h = h.split("").map((ch) => ch + ch).join("");
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  return `#${toHex(ar + (br - ar) * t)}${toHex(ag + (bg - ag) * t)}${toHex(ab + (bb - ab) * t)}`;
}

/** Warm sunlit highlight toward cream-gold instead of chalky white. */
const hi = (hex: string, amt: number) => mixHex(hex, "#fff3cc", amt);
/** Cool Capcom indigo-plum shadow instead of muddy black. */
const lo = (hex: string, amt: number) => mixHex(hex, "#1a112b", amt);

// --- Sprite Grid Painter ---

type Grid = string[][];

function makePainter(W: number, H: number) {
  const grid: Grid = Array.from({ length: H }, () => Array<string>(W).fill("."));
  const cx = Math.floor(W / 2);

  const px = (x: number, y: number, c: string) => {
    if (c !== "." && y >= 0 && y < H && x >= 0 && x < W) grid[y]![x] = c;
  };
  const stamp = (x: number, y: number, ...rows: string[]) => {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const c = row[i]!;
        if (c !== ".") px(x + i, y + j, c);
      }
    });
  };
  const layer = (y: number, ...rows: string[]) => {
    rows.forEach((row, j) => stamp(cx - Math.floor(row.length / 2), y + j, row));
  };

  const trace = (ink: string) => {
    const old = grid.map((r) => r.join(""));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (grid[y]![x] !== ".") continue;
        const n = old[y - 1]?.[x];
        const s = old[y + 1]?.[x];
        const w = old[y]?.[x - 1];
        const e = old[y]?.[x + 1];
        if ((n && n !== ".") || (s && s !== ".") || (w && w !== ".") || (e && e !== ".")) {
          grid[y]![x] = ink;
        }
      }
    }
  };

  const exportRows = (maxRow: number, flipX: boolean) => {
    const top = Math.max(0, grid.findIndex((r) => r.some((c) => c !== ".")));
    const end = Math.min(H, maxRow);
    return grid.slice(top, end).map((r) => {
      const line = flipX ? [...r].reverse() : r;
      return line.join("");
    });
  };

  return { grid, cx, px, stamp, layer, trace, exportRows };
}

export function characterSprite(
  style: CharStyle,
  frame: WalkFrame = "idle",
  active = false,
  flex = false,
  facing: Facing = 0,
) {
  if (style.spriteId) {
    const custom = resolveCustomSpriteCanvas(style.spriteId, frame, active, flex, facing);
    if (custom) return custom;
  }
  const key = `jrpg3|${JSON.stringify(style)}|${frame}|${active}|${flex}|${facing}`;
  const cached = cachedSprite(key);
  if (cached) return cached;

  const { race, species, hair, headwear, gender, tunic, trim, hairColor, hatColor } = style;
  const skin = style.skin ?? skinFor(race);
  const gob = race === "Goblin";
  const orc = race === "Orc";
  const dwarf = race === "Dwarf";
  const elf = race === "Elf";
  const mystic = race === "Mystic";
  const flipX = facing < 0;
  const profile = (facing === 1 || facing === -1) && !flex;
  const back = facing === 2 && !flex;

  const trouserBase =
    species === "cult-acolyte"
      ? "#1e182e"
      : species === "frost-revenant"
        ? "#23364f"
        : mixHex(lo(tunic, 0.45), "#3b384e", 0.58);

  const eyeColor =
    gob || species === "goblin"
      ? "#e8a828"
      : orc
        ? "#c95b3b"
        : mystic || species === "cult-acolyte" || species === "frost-revenant"
          ? "#52e8ff"
          : "#2a3b6e";

  const palette: Record<string, string> = {
    o: "#161022", // deep Capcom indigo-black ink outline
    "+": "#6eff8c",
    // Skin ramp
    n: hi(skin, 0.28),
    s: skin,
    S: lo(skin, 0.24),
    u: mixHex(skin, "#cf5b5b", 0.34),
    r: mixHex(lo(skin, 0.32), "#a8444a", 0.5),
    // Hair ramp
    f: hi(hairColor, 0.38),
    h: hairColor,
    H: lo(hairColor, 0.34),
    J: lo(hairColor, 0.58),
    // Tunic / cloth ramp
    L: hi(tunic, 0.34),
    t: tunic,
    T: lo(tunic, 0.32),
    d: lo(tunic, 0.56),
    // Hat / hood / cloak ramp
    A: hi(hatColor, 0.3),
    a: hatColor,
    D: lo(hatColor, 0.36),
    K: lo(hatColor, 0.6),
    // Trousers / under-layers
    p: hi(trouserBase, 0.2),
    P: trouserBase,
    k: lo(trouserBase, 0.48),
    // Leather boots & belt
    B: "#a66c48",
    b: "#6e422c",
    z: "#382019",
    y: "#deb04e",
    // Metal / trim / gold
    G: hi(trim, 0.42),
    g: trim,
    Y: lo(trim, 0.36),
    m: "#cedbe6",
    M: "#7b8c9e",
    // Eyes & arcane
    w: "#fff6e0",
    e: eyeColor,
    E: lo(eyeColor, 0.42),
    q: "#76f2ff",
    C: "#e8ffff",
    // Clockwork visor
    v: "#111829",
    c: "#5ce6ff",
  };

  // =========================================================================
  // 1. COPPER JOHN — the ONE clockwork automaton in the cellar
  // =========================================================================
  if (race === "Clockwork" || species === "clockwork") {
    const p = makePainter(34, 42);
    const { stamp, layer, trace, exportRows } = p;
    const bounce = frame === "idle" ? 0 : 1;
    const stepA = frame === "a" ? 1 : frame === "b" ? -1 : 0;

    // Brass wind-up key behind / above dome
    if (profile) {
      if (frame === "a") stamp(8, 12, "gG", "gGG", "Ggg", "..g");
      else if (frame === "b") stamp(7, 13, ".gG.", "gGGg", "gGGg", ".g..");
      else stamp(8, 12, "gG.", "gGG", "Ggg", "..g");
    } else {
      if (frame === "a") stamp(15, 2, "gGGg", "G..G", "gGGg", ".gg.");
      else if (frame === "b") stamp(16, 2, "GG", "Gg", "GG", "gg");
      else stamp(14, 2, ".gGGg.", "G.gg.G", "gGGGGg", "..gg..");
    }

    // Rounded copper-red automaton dome head
    layer(
      6 + bounce,
      "....LLLL....",
      "..LLttttLL..",
      ".LttttttttT.",
      ".tvvvvvvvvT.",
      "tvvCcvvvCcvt",
      "tvvccvvvccvt",
      "tvvvvvvvvvvt",
      ".TttttttttT.",
      "..ddmmmmdd..",
    );
    stamp(10, 10 + bounce, "g", "G");
    stamp(23, 10 + bounce, "g", "G");

    // Torso: copper boiler chassis with brass gauge & glowing cyan core
    layer(
      15 + bounce,
      "..dddddddd..",
      ".LttttttttT.",
      "LttgGGGGgttT",
      "LttgCccCgttT",
      "LttgccccgttT",
      "LttgGGGGgttT",
      ".TttttttttT.",
      "..mmmmmmmm..",
      "..ddttttdd..",
    );

    // Articulated copper arms with brass ball-joints
    if (profile) {
      stamp(19, 17 + bounce, "LL", "tt", "mM", "tt", "gG");
      stamp(12 - stepA, 17 + bounce, "gG.", "Ltt", "mMm", "Ltt", "dTd", ".gg");
    } else {
      for (const side of [-1, 1]) {
        const ax = side < 0 ? 8 : 23;
        const off = frame === (side < 0 ? "b" : "a") ? 1 : 0;
        stamp(ax, 16 + bounce + off, "gG.", "Ltt", "mMm", "Ltt", "dTd", ".gg");
      }
    }

    // Articulated legs & brass-capped boots
    if (profile) {
      if (stepA === 0) {
        stamp(15, 24 + bounce, "ttt", "mMm", "ttt");
        stamp(14, 27 + bounce, "gGGg", "BbbB", "zzzz");
        stamp(18, 24 + bounce, "TT", "MM", "TT");
        stamp(18, 27 + bounce, "gGg", "bbb", "zzz");
      } else {
        // Clear walking stride
        stamp(15 + stepA * 2, 24 + bounce, "ttt", "mMm");
        stamp(16 + stepA * 3, 26 + bounce, "ttt");
        stamp(15 + stepA * 3, 27 + bounce, "gGGg", "BbbB", "zzzz");
        stamp(15 - stepA * 2, 24 + bounce, "TT", "MM");
        stamp(14 - stepA * 3, 26 + bounce, "TT");
        stamp(14 - stepA * 3, 27 + bounce, "gGg", "bbb", "zzz");
      }
    } else {
      for (const side of [-1, 1]) {
        const lx = side < 0 ? 12 : 19;
        const up = frame === (side < 0 ? "a" : "b") ? 1 : 0;
        stamp(lx, 24 + bounce - up, "Ltt", "mMm", "ttT");
        stamp(lx + (side < 0 ? -1 : 0), 27 + bounce - up, "gGGg", "BbbB", "zzzz");
      }
    }

    trace("o");
    if (active) trace("+");
    return bakeSprite(key, exportRows(33, flipX), palette);
  }

  // =========================================================================
  // 2. BRINE HOUND — feral quadruped sea-hound beast
  // =========================================================================
  if (race === "Beast" || species === "brine-hound") {
    const p = makePainter(38, 32);
    const { stamp, trace, exportRows } = p;
    const bob = frame === "idle" ? 0 : -1;
    const stride = frame === "a" ? 1 : frame === "b" ? -1 : 0;

    // Bristled wet sea-tail
    stamp(2, 11 + bob + (frame === "a" ? -1 : 0), "fh.", ".Hh", "..Hh", "...hT");

    // Muscular prowling body & spiky wet brine mane along spine
    stamp(
      6,
      10 + bob,
      "..h..h..h..h...",
      ".fhhfhhfhhfhh..",
      "Lttttttttttttt.",
      "ttttttttttttttT",
      "LttttttttttttTT",
      ".TTTTTTTTTTdd..",
    );
    // Glowing brine markings on flank
    stamp(11, 14 + bob, "q.", ".q", "q.");

    // Snarling wolf-hound head overlapping neck/shoulders cleanly (no seam!)
    stamp(
      17,
      5 + bob,
      "..h..h......",
      ".fh.fh......",
      ".fhhhLtt....",
      "Lfhtttttt...",
      "LLtttCqss...",
      "Lttttttsss..",
      ".TTTTTw.w...",
      "..TTTw.ww...",
      "...TTssss...",
    );

    // Four sturdy clawed legs in prowling stance
    // Far legs
    stamp(10 - stride, 16 + bob, "TT", "TT", "TT", "zz");
    stamp(19 + stride, 16 + bob, "TT", "TT", "TT", "zz");
    // Near legs (muscular haunch + paw)
    stamp(7 + stride, 15 + bob, "Ltt", "tTT", "tT.", "tT.", "mzz.");
    stamp(16 - stride, 15 + bob, "Ltt", ".tT", ".tT", ".tT", ".mzz");

    trace("o");
    if (active) trace("+");
    return bakeSprite(key, exportRows(26, flipX), palette);
  }

  // =========================================================================
  // 3. HUMANOID FANTASY CHARACTERS & FANTASY MONSTERS
  // =========================================================================
  const p = makePainter(36, 48);
  const { px, stamp, layer, trace, exportRows } = p;

  const isRevenant = species === "frost-revenant";
  const isAcolyte = species === "cult-acolyte";
  const isThug = species === "dock-thug";
  const isRogue = species === "rogue";

  // Proportions anchored from `foot` upward so every race plants cleanly on the floor
  const foot = gob ? 39 : dwarf ? 41 : elf || orc || isRevenant ? 46 : 45;
  const legH = gob ? 10 : dwarf ? 11 : elf || isRevenant ? 16 : 15;
  const torsoH = gob ? 8 : dwarf ? 9 : 10;
  const hipY = foot - legH;
  const torsoY = hipY - torsoH;
  const headY = torsoY - 10;
  const bob = frame === "idle" ? 0 : -1;

  // --- Back layer: flowing cloak / capelet / back hair ---
  if (!isRevenant && headwear !== "Hood" && headwear !== "Wizard") {
    if (hair === "Braids" && !profile) {
      layer(headY + 3, ".JhhhhhhhhJ.");
    } else if (hair === "Curls") {
      layer(headY + 2, "JhhhhhhhhhhJ", "JHHHHHHHHHHJ");
    }
  }
  if (headwear === "Hood" || isAcolyte || isRogue) {
    // Draped shoulder cloak behind arms/shoulders
    layer(torsoY, ".daaaaaaaad.", "daaaaaaaaaaad");
  }
  if (isRevenant) {
    // High flared frost-wraith collar & tattered cloak behind shoulders
    layer(torsoY - 2, "q............q", "qq..dddddd..qq", ".qLddddddddTq.", ".daaaaaaaaaad.");
  }

  // --- Legs & Boots (or hovering tattered ice-wraith cloak for Frost Revenant) ---
  if (isRevenant) {
    const sway = frame === "a" ? 1 : frame === "b" ? -1 : 0;
    layer(
      hipY - 1,
      "LttttddttttT",
      "LttdqddqdttT",
      "LttddddddttT",
      "TtttddddtttT",
      "Tttd.dd.dttT",
      "Ttd..dd..dtT",
      ".T...dd...T.",
      ".....q......",
    );
    if (sway !== 0) stamp(17 + sway, hipY + 7, "q");
  } else if (profile) {
    // Clean 3/4 side walking/standing legs — connected solidly to hips!
    const stride = frame === "a" ? 1 : frame === "b" ? -1 : 0;
    const kneeY = hipY + Math.floor(legH * 0.45);
    const bootY = foot - Math.max(5, Math.floor(legH * 0.42));

    // Far leg (back/leading)
    const farHipX = 17;
    const farFootX = stride === 0 ? 19 : 17 - stride * 4;
    for (let y = hipY; y < bootY; y++) {
      const t = (y - hipY) / Math.max(1, bootY - hipY);
      const x = Math.round(farHipX + (farFootX - farHipX) * t);
      stamp(x, y, "PPp");
    }
    if (gob) {
      stamp(farFootX, bootY, "SS", "SS", "sss");
    } else {
      stamp(farFootX, bootY, "bbb", "bzz", "bbb", "bbbB", "zzzz");
    }

    // Near leg (foreground, solid thigh -> tapered knee -> calf -> cuffed boot)
    const nearHipX = 15;
    const nearFootX = stride === 0 ? 15 : 15 + stride * 4;
    const nearSole = foot - (stride < 0 ? 1 : 0);
    for (let y = hipY; y < bootY; y++) {
      const t = (y - hipY) / Math.max(1, bootY - hipY);
      const x = Math.round(nearHipX + (nearFootX - nearHipX) * t);
      if (y < kneeY) stamp(x, y, "pPPp");
      else if (y === kneeY) stamp(x, y, "ppP");
      else stamp(x, y, "pPp");
    }
    if (gob) {
      stamp(nearFootX, bootY, "sS", "sS", "SSs", "sssS");
    } else {
      stamp(nearFootX, bootY, "BBBB", "bzzb");
      for (let y = bootY + 2; y < nearSole - 2; y++) stamp(nearFootX, y, "BbP");
      stamp(nearFootX, nearSole - 2, "BBbb", "bbzz");
    }
  } else {
    // Front-3/4 grounded heroic stance (slight outward flare at boots!)
    const kneeY = hipY + Math.floor(legH * 0.45);
    const cuffY = foot - Math.max(5, Math.floor(legH * 0.42));
    for (const side of [-1, 1]) {
      const up = frame === (side < 0 ? "a" : "b") ? 2 : 0;
      const hipX = side < 0 ? (dwarf ? 12 : 13) : dwarf ? 20 : 19;
      const legEnd = cuffY - up;
      for (let y = hipY; y < legEnd; y++) {
        // Subtle 1px outward angle from hip to ankle so legs aren't twin vertical pipes
        const flare = y >= kneeY ? (side < 0 ? -1 : 1) : 0;
        if (y < kneeY) stamp(hipX, y, "pPPp");
        else if (y === kneeY) stamp(hipX + flare + (side < 0 ? 1 : 0), y, "ppP");
        else stamp(hipX + flare + (side < 0 ? 1 : 0), y, side < 0 ? "pPp" : "pPP");
      }
      const footX = hipX + (side < 0 ? -1 : 1);
      if (gob) {
        stamp(footX, legEnd, "sS.", "sS.", "SSs", "ssSS");
      } else {
        const bx = footX + (side < 0 ? -1 : 0);
        stamp(bx, legEnd, "BBBB", "bzzb");
        for (let y = legEnd + 2; y < foot - 2 - up; y++) stamp(footX + (side < 0 ? 0 : 1), y, "BbB");
        if (side < 0) stamp(bx, foot - 2 - up, "BBbb", "bzzz");
        else stamp(footX, foot - 2 - up, "bbBB", "zzzb");
      }
    }
  }

  // --- Torso, Fantasy Tunic / Robe / Vest & Belt ---
  const tY = torsoY + bob;
  if (profile) {
    const wide = dwarf || orc || isThug;
    layer(
      tY,
      wide ? "..ggSSgg.." : "..gSSg..",
      wide ? ".LttggttT." : ".LtgGgtT.",
      wide ? "LtttddtttT" : "LttddttT",
      wide ? "LtttddtttT" : "LttddttT",
      wide ? ".LttddttT." : ".TttdtT.",
      wide ? ".kkkGGkkk." : ".kkGGkk.",
      wide ? "LtttyytttT" : "LttyyttT",
      wide ? "LttTddTttT" : "LttTdTtT",
      wide ? "Ltt....ttT" : "Ttt..ttT",
    );
    if (isAcolyte || mystic) {
      layer(tY + 7, "LttgGGgttT", "LttTqqTttT", "Ttt.qq.ttT");
    }
    // Far arm peeking ahead on the right
    const armSwing = frame === "a" ? 1 : frame === "b" ? -1 : 0;
    stamp(20 + (armSwing > 0 ? 1 : 0), tY + 2, "TT", "TT", "TT", "gg", "SS");
  } else {
    const broad = dwarf || orc || isThug || gender === "Man";
    const slim = (gender === "Woman" || elf) && !broad;

    if (isRevenant) {
      // Towering tattered ice-wraith torso with exposed frosty ribs & icy shoulders
      layer(
        tY,
        "..qqSSqq..",
        "LLttddttTT",
        "LtmmdmmmdT",
        "LttdddddTT",
        ".Tmmdmmmd.",
        ".TttdddtT.",
        "..kkqqkk..",
        "LtttddtttT",
      );
    } else if (isThug) {
      layer(
        tY,
        "..bbSSSSbb..",
        ".BttssSsttT.",
        "BtttssSStttT",
        ".BttssSSttT.",
        ".BttddddttT.",
        ".kkkkGGkkkk.",
        "BttttyyttttT",
        "BtttT..TtttT",
      );
    } else if (broad) {
      layer(
        tY,
        "..ggSSSSgg..",
        ".LttgGGgttT.",
        "LttttddttttT",
        ".LtttddtttT.",
        ".TtttddtttT.",
        ".TtttddtttT.",
        ".kkkkGGkkkk.",
        "LttttyyttttT",
        "LtttT..TtttT",
      );
      if (orc) {
        stamp(10, tY + 1, "Bbb", "bzz");
        stamp(23, tY + 1, "bbB", "zzb");
      }
    } else if (slim) {
      layer(
        tY,
        "..gSSSSg..",
        ".LtgGGgtT.",
        "LtttddtttT",
        ".LttddttT.",
        "..TttdtT..",
        ".kkkkGGkkk.",
        "LtttyyttttT",
        "LttggTggttT",
        "LttT...TttT",
      );
    } else {
      layer(
        tY,
        "..ggSSgg..",
        ".LtgGGgtT.",
        "LtttddtttT",
        ".LttddttT.",
        ".TttddttT.",
        ".kkkkGGkkk.",
        "LtttyyttttT",
        "LttTddTttT",
        "LttT..TttT",
      );
    }

    if ((gender === "Nonbinary" || isRogue) && !isRevenant && !isThug) {
      // Diagonal adventurer sash/bandolier
      stamp(13, tY + 1, "gG", ".gG", "..gG", "...gG", "....g");
    }
    if ((mystic || isAcolyte) && !isRevenant) {
      layer(tY + 8, "Lttg..gttT", "Tttq..qttT", ".Tt....tT.");
    }
    if (gob) {
      layer(tY + 6, "kkkGGkkk", "LttddTtt", "T.T..t.T");
    }
  }

  // --- Arms & Hands: sleek natural shoulder-to-hip drape (no armpit detachment!) ---
  if (profile) {
    const swing = frame === "a" ? -1 : frame === "b" ? 1 : 0;
    const ax = 14 + swing;
    const sleeve = isThug ? "ssS" : "Ltt";
    stamp(ax, tY + 1, ".Lt", "Ltt", "Ltt", sleeve, "gGg", "ssS");
  } else {
    const broadArm = dwarf || orc || isThug || gender === "Man";
    for (const side of [-1, 1]) {
      const leftSide = side < 0;
      if (flex) {
        const sx = leftSide ? (broadArm ? 10 : 11) : broadArm ? 23 : 22;
        const fx = leftSide ? 6 : 27;
        stamp(sx, tY + 1, leftSide ? ".Lt" : "tT.");
        stamp(fx, tY - 3, "ssS", "gGg", "Ltt", "Ltt", ".TT");
        continue;
      }
      const swingY = frame === (leftSide ? "b" : "a") ? 1 : 0;
      if (leftSide) {
        // Anchored to shoulder at x=12 (or x=11 for broad), hanging cleanly beside waist/hip (x=9..11)
        const ax = broadArm ? 8 : 9;
        stamp(
          ax,
          tY + 1 + swingY,
          "..Lt",
          ".Ltt",
          "Ltt.",
          isThug ? "snS." : "Ltt.",
          "gGg.",
          "ssS.",
        );
      } else {
        const ax = broadArm ? 24 : 23;
        stamp(
          ax,
          tY + 1 + swingY,
          "tT..",
          "tTT.",
          ".tTT",
          isThug ? ".sSS" : ".tTT",
          ".gGg",
          ".SsS",
        );
      }
    }
  }

  // --- Head, Face, Ears, Hair, Beard & Headwear ---
  const hY = headY + bob;

  if (back) {
    // Rear view — no face, just the back of the head/hair and a nape line.
    if (hair === "Bald" || isRevenant) {
      layer(
        hY,
        "..ssssss..",
        ".sSSSSSSs.",
        "sSSSSSSSSs",
        "sSSSSSSSSs",
        "sSSSSSSSSs",
        ".sSSSSSSs.",
        "..sSSSSs..",
        "...SSSS...",
      );
    } else {
      layer(
        hY,
        "..hhhhhhhh..",
        ".hhhhhhhhhh.",
        "hhhhhhhhhhhh",
        "fhhhhhhhhhhH",
        "fhhhHHHHhhhH",
        "hhHHHHHHHHHh",
        ".hHHhhhhHHh.",
        "..HHhhhhHH..",
        "...HHHHHH...",
      );
      if (hair === "Braids") {
        for (const bx of [11, 22]) stamp(bx, hY + 3, "fhH", "hhH", "Hhh", "fhH", "hhH", "Hhh", "gGg", ".H.");
      }
    }
    if (isAcolyte) layer(hY + 2, "KKKKKKKKKK", "KKKKKKKKKK", ".KKKKKKKK.");
    if (isRogue) layer(hY + 6, "DDDDDDDD", ".DDDDDD.");
  } else if (profile) {
    layer(
      hY,
      "..ssssss..",
      ".snssssss.",
      "snssssssss",
      "ssHsssHss.",
      "sswesswes.",
      "ssEessEess",
      "ssusSsussS",
      ".ssrrsssS.",
      "..ssSSsS..",
      "...SSSS...",
    );
    if (orc || gob) {
      stamp(20, hY + 6, "w");
      stamp(21, hY + 7, "w");
    }
    if (isRevenant) {
      layer(hY + 3, "ssKsssKss.", "ssCqssCqs.", "ssKssSKsS.", ".ssSssSS..");
    }
    if (isAcolyte) {
      layer(hY + 2, "KKKKKKKKKK", "KKqCKKKqCK", "KKKKKKKKKK");
    }
    if (isRogue) {
      layer(hY + 6, "DDDDDDDD", ".DDDDDD.", "..DDDD..");
    }
  } else {
    layer(
      hY,
      "..ssssss..",
      ".snssssss.",
      "snssssssss",
      "ssHssssHss",
      "sswesswess",
      "ssEessEesS",
      "ssusSssusS",
      ".ssurrssS.",
      "..ssSSsS..",
      "...SSSS...",
    );
    if (gender === "Woman" && !isRevenant && !isAcolyte) {
      px(14, hY + 3, "o");
      px(21, hY + 3, "o");
    }
    if (orc) {
      stamp(15, hY + 6, "w");
      stamp(15, hY + 7, "w");
      stamp(20, hY + 6, "w");
      stamp(20, hY + 7, "w");
      layer(hY + 2, "SSssssSS");
    }
    if (gob) {
      stamp(15, hY + 7, "w");
      stamp(20, hY + 7, "w");
      px(18, hY + 5, "n");
    }
    if (isRevenant) {
      layer(
        hY + 2,
        "SssSSSSssS",
        "sKKssssKKs",
        "sKCessECKs",
        "sKKssssKKs",
        ".SSsSSsSS.",
        "..SwSwSw..",
        "...SSSS...",
      );
    }
    if (isAcolyte) {
      layer(hY + 2, "KKKKKKKKKK", "KKqCKKKqCK", "KKKKEKKKKK", ".KKKKKKKK.");
    }
    if (isRogue) {
      // Half-face shadow-clan mask over nose/mouth
      layer(hY + 6, "DDDDDDDD", ".DDDDDD.", "..DDDD..");
    }
  }

  // Ears
  if (!back && !isAcolyte && !isRevenant && headwear !== "Hood") {
    if (gob) {
      if (profile) {
        stamp(8, hY + 3, "s....", "sss..", ".Ssss", "..SSs");
      } else {
        stamp(8, hY + 3, "s....", "ssss.", ".Ssss", "..SSs");
        stamp(23, hY + 3, "....s", ".ssss", "sssS.", "sSS..");
      }
    } else if (elf || orc) {
      if (profile) {
        stamp(9, hY + 3, "s...", "sss.", ".SSs");
      } else {
        stamp(10, hY + 3, "s..", "sss", ".SS");
        stamp(23, hY + 3, "..s", "sss", "SS.");
      }
    } else if (!profile) {
      px(12, hY + 4, "s");
      px(12, hY + 5, "S");
      px(23, hY + 4, "s");
      px(23, hY + 5, "S");
    }
  }

  // Beard
  if (!back && style.beard !== "None" && !isRevenant && !isAcolyte && !isRogue) {
    if (profile) {
      stamp(15, hY + 6, "Hh....", "Hhhhhh", ".HhhhH", "..HHH.");
      if (style.beard === "Braided") stamp(18, hY + 10, "hHh", "Hhh", "gGg", ".H.");
    } else {
      layer(hY + 6, "H........H", "Hhh....hhH", ".HhhHHhhH.", "..HhhhhH..", "...HHHH...");
      if (style.beard === "Braided") {
        layer(hY + 10, "hHhhHh", "HhHHhH", ".gGGg.", ".hHHh.", "..HH..");
      }
    }
  }

  // Hair — blends cleanly around temples & forehead so no style looks detached
  if (!back && hair !== "Bald" && !isAcolyte && !isRevenant) {
    if (headwear === "Hood") {
      layer(hY + 1, ".fhhffhhH.");
    } else {
      // Full sculpted crown & temples
      layer(hY - 2, "..ffffff..", ".fhhhhhhH.", "fhhhhhhhhH", "fhH....HhH");
      if (profile) {
        stamp(11, hY, "Jhh", "Jhh", "JhH", "JhH", "JHH");
      }
      if (hair === "Sweep") {
        // Diagonal anime bangs sweeping cleanly across brow + temple locks
        layer(hY, "fhhhhhhhhH", "fhffhhH..H", ".hH.....HH");
        if (!profile) {
          stamp(12, hY + 2, "fh", "hH", "H.");
          stamp(22, hY + 2, "hH", "HH", ".H");
        }
      } else if (hair === "Crest") {
        // Dynamic swept anime spikes (asymmetrical jagged crest, never a triangle cone!)
        layer(hY - 4, "..fH....", ".ffhh.f.", "ffhhhhHh", "fhhhhhhH");
        if (!profile) {
          stamp(12, hY + 2, "fh", "H.");
          stamp(22, hY + 2, "hH", ".H");
        }
      } else if (hair === "Curls") {
        // Lush bouncy curls framing both sides of the face down to the jaw
        layer(
          hY - 2,
          "..ff..hh..",
          ".ffhhffhh.",
          "fhhhhhhhhH",
          "fhhH..HhhH",
        );
        if (profile) {
          stamp(10, hY + 1, "fhh", "hhH", "fhh", "hhH", "HH.");
        } else {
          stamp(10, hY + 1, "fhh", "hhH", "fhh", "hhH", "HhH", ".HH");
          stamp(23, hY + 1, "hhH", "Hhh", "hhH", "Hhh", "HhH", "HH.");
        }
      } else if (hair === "Braids") {
        layer(hY, "fhhhfhhhhH", "hhH....Hhh");
        for (const bx of profile ? [11] : [11, 22]) {
          stamp(bx, hY + 3, "fhH", "hhH", "Hhh", "fhH", "hhH", "Hhh", "gGg", ".H.");
        }
      }
    }
  }

  // Mystic forehead gem & floating arcane wisps
  if (!back && mystic && !isAcolyte) {
    if (headwear === "None" || headwear === "Circlet") {
      px(profile ? 19 : 18, hY + 1, "C");
      px(profile ? 19 : 18, hY + 2, "q");
    }
    if (!profile) {
      stamp(7, hY + 6, "q", "C", "q");
      stamp(28, hY + 6, "q", "C", "q");
    }
  }

  // Headwear
  if (isRevenant) {
    // Swept frost-ice horns curving from the temples of the skull
    layer(hY - 3, "q........q", "Cq......qC", ".mqqmmqqm.", "..qqmmqq..");
  } else {
    switch (headwear) {
      case "Feather cap":
        layer(
          hY - 3,
          "....aaaa....",
          "..aAAaaaaa..",
          ".aAaaaaaaaD.",
          "aaaaaaaaaaDD",
          ".DDggggggDD.",
        );
        stamp(profile ? 11 : 22, hY - 6, "...w", "..wG", ".wGg", "wGg.", "gg..");
        break;
      case "Wizard":
        layer(
          hY - 9,
          "......aa...",
          ".....aAaD..",
          "....aAAaD..",
          "...aAAAaaD.",
          "..aAAAAaaD.",
          ".aAAAAaaaD.",
          ".aAAAAaaaD.",
          "gggggGGgggg",
          ".AAAAAAAAAAAA.",
          "DDDDDDDDDDDDDD",
        );
        break;
      case "Circlet":
        layer(hY + 1, "gggggGGggggg", ".....Cq.....");
        break;
      case "Hood":
        // Pointed peaked fantasy hood/cowl with draped folds (not a round helmet!)
        layer(
          hY - 5,
          ".....aa.....",
          "....aAAa....",
          "...aAAAAa...",
          "..aAaaaaaD..",
          ".aAaaaaaaaD.",
          "aaDDDDDDDDaa",
          "aDD......DDa",
        );
        for (let y = hY + 2; y < hY + 10; y++) {
          stamp(11, y, "aD");
          if (profile) stamp(12, y, "DaaD");
          else stamp(23, y, "Da");
        }
        break;
    }
  }

  trace("o");
  if (active) trace("+");
  return bakeSprite(key, exportRows(foot + 2, flipX), palette);
}
