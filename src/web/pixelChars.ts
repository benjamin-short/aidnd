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
export function npcStyle(name: string) {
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
const dockThug = make("Human", { hair: "Crest", hairColor: "#2e2a26", tunic: "#5a5148", trim: "#b8b0a0", skin: "#a97a54", gender: "Man" });
const brineHound = make("Orc", { hair: "Crest", hairColor: "#3a3f45", tunic: "#3f4a52", trim: "#7fd4e0", skin: "#6f8f6a" });
const cultAcolyte = make("Mystic", { headwear: "Hood", hatColor: "#1e1a2a", tunic: "#241f33", trim: "#8dfbea" });
const frostRevenant = make("Mystic", { headwear: "Hood", hatColor: "#223043", tunic: "#2b3a52", trim: "#a8e4ff", skin: "#bcd8e8" });
const clockwork = make("Clockwork", { hair: "Bald", tunic: "#b64444", trim: "#ffcf6a" });
const MONSTERS: Record<string, CharStyle> = {
  goblin, "dock-thug": dockThug, "brine-hound": brineHound,
  "cult-acolyte": cultAcolyte, "frost-revenant": frostRevenant, clockwork,
};
export const monsterStyle = (name: string) => {
  const key = name.toLowerCase().replace(/[^a-z-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  if (MONSTERS[key]) return MONSTERS[key]!;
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
  const key = `hero|${JSON.stringify(style)}|${frame}|${active}|${flex}|${facing}`;
  const cached = cachedSprite(key);
  if (cached) return cached;
  const { race, hair, headwear, gender, tunic, trim, hairColor, hatColor } = style;
  const dwarf = race === "Dwarf",
    gob = race === "Goblin",
    orc = race === "Orc",
    mystic = race === "Mystic";
  const skin = style.skin ?? skinFor(race);
  if (race === "Clockwork") {
    // Copper John — the one robot, kept in the cellar.
    const W = 32, H = 44;
    const g = Array.from({ length: H }, () => Array<string>(W).fill("."));
    const st = (x: number, y: number, ...rows: string[]) =>
      rows.forEach((row, j) => [...row].forEach((c, i) => {
        if (c !== "." && y + j >= 0 && y + j < H && x + i >= 0 && x + i < W) g[y + j]![x + i] = c;
      }));
    const ly = (y: number, ...rows: string[]) =>
      rows.forEach((row, i) => st(Math.floor(W / 2) - Math.floor(row.length / 2), y + i, row));
    st(facing < 0 ? 18 : 12, 1, "..gG", ".gGg", "gGg.", "Gg..", "g...");
    ly(3, "....aaaa....", "..aAAaaAAa..", ".aAAaaaaAAa.", "aaaaaaaaaaaa", "aAAaaaaaaAAa");
    ly(7, "avvvvvvvvvva", "avvccvvccvva", "avvvvvvvvvva");
    ly(10, "aaaassssaaaa", ".aaasssaaa.", "..aammmma..");
    st(5, 12, "aaaa", "aAAaa", "aAAaa", ".aaa");
    st(23, 12, "aaaa", "aaAAa", "aaAAa", "aaa.");
    ly(12, "..dddddddddddd..", ".dAAAAAAAAAAAAd.", "dAAaaaaaaaaaaAAAd");
    ly(15, "dAAaaccGCCcccAAAd", "dAAacGGcccGGcAAAd", "dAAacGGccGGcccAAAd", "dAAaaccGCCcccAAAd");
    ly(19, ".dAAaccccccccAAAd.", ".dAAaaaaaaaaAAAd.", "..dddddddddddd..");
    ly(22, ".mmmmmmmmmmmmmm.", "..mggGGGGGGggm..");
    ly(24, "..dAAAAAAAAAAd..", ".dAAaaaaaaaaAAd.", "..ddddddddddd..");
    for (const side of [-1, 1]) {
      const ax = side < 0 ? 7 : 22;
      st(ax, 18, "ddd", "aAAa", "aAAa", "ddd", "mmm", "aaa");
      st(ax, 24, "AAA", "aAAa", "ddd");
    }
    for (const lx of [10, 18]) {
      st(lx, 27, "aaaa", "aAAa", "aAAa", "dddd");
      st(lx, 31, "dddd", "aAAa", "aAAa", "aAAa", "dddd");
      st(lx - 1, 36, "BBBBBB", "bbBBBb", "dddddd");
      st(lx - 1, 39, "MMMMMM");
    }
    const top = g.findIndex((r) => r.some((c) => c !== "."));
    const rows = g.slice(top, 42).map((r) => (facing < 0 ? r.reverse() : r).join(""));
    return bakeSprite(key, rows, {
      o: "#17131c", "+": "#65ff83",
      a: shade(tunic, -0.12), A: shade(tunic, 0.32), d: shade(tunic, -0.42), D: shade(tunic, -0.6),
      g: trim, G: shade(trim, 0.45), y: "#e8c050",
      c: "#6fe6ff", C: "#fff3d4", v: "#101a2c",
      s: skin, S: shade(skin, -0.24),
      m: "#b9c9d6", M: "#c8d6e2", B: shade(tunic, 0.12), b: "#2a2f3c",
    });
  }
  const grid = Array.from({ length: 36 }, () => Array<string>(26).fill("."));
  const stamp = (x: number, y: number, ...rows: string[]) =>
    rows.forEach((row, j) =>
      [...row].forEach((c, i) => {
        if (c !== ".") grid[y + j]![x + i] = c;
      }),
    );
  const layer = (y: number, ...rows: string[]) =>
    rows.forEach((row, i) => stamp(13 - Math.floor(row.length / 2), y + i, row));
  const foot = dwarf || gob ? 29 : race === "Elf" ? 33 : 32;
  const wide = orc || dwarf || gender === "Man";
  // Three-quarter pose: a narrower far eye and a turned shoulder.
  const profile = facing !== 0 && !flex;
  if (profile) {
    const swing = frame === "a" ? 1 : frame === "b" ? -1 : 0;
    // Far limbs sit behind the tunic, the near arm swings against the near leg.
    for (const side of [-1, 1]) {
      const stride = side * swing;
      const hip = side === 1 ? 10 : 13;
      const toe = swing ? 11 + stride * 3 : hip;
      const sole = foot - (stride < 0 ? 1 : 0);
      for (let y = 25; y < sole; y++) {
        const x = Math.round(hip + ((toe - hip) * (y - 25)) / (sole - 25));
        stamp(x, y, "bbbb");
      }
      stamp(toe, sole - 1, "bbBBBb", "oooooo");
    }
    stamp(16, 18, "TTT", "TTTT", "TTTT", "TTTT", ".SSS", ".SSS");
    layer(
      17,
      ".gggggggg.",
      "Tggggggggg",
      "TttttttttT",
      "TttttttttT",
      "TttttttttT",
      "TttttttttT",
      "Tbbbbbbggb",
      "TttttttttT",
      "TTTTTTTTTT",
    );
    if (wide) stamp(7, 18, "TT", "TT", "TT", "TT", "TT", "bb", "TT", "TT");
    if (gender === "Woman") layer(25, "TtttttttttT", "TgggggggggT");
    if (gender === "Nonbinary") stamp(13, 19, "...g", "..g", ".g", "g");
    for (let i = 0; i < 7; i++)
      stamp(8 - Math.round(swing * i * 0.5), 18 + i, [".tt.", "TttT", "TttT", "TttT", ".TT.", ".ss.", ".SS."][i]!);
    stamp(
      7,
      7,
      "..ssssssss..",
      ".ssssssssss.",
      "Ssssssssssss",
      "Ssssssssssss",
      "Ssssssssssss",
      "Ssssseessses",
      "SsssseesssesS",
      ".Sssssssssss",
      "..Ssssssssss",
      "...SSSSSSSSS",
    );
    if (gender === "Woman") stamp(15, 15, "rr");
    if (orc || gob) stamp(12, 14, "w.....w", "wwSooSw");
    if (style.beard !== "None") {
      stamp(12, 14, "Hh.....", "Hhhhhhh", ".HhhhhhH", "..HhhhH", "...HHH");
      if (style.beard === "Braided") stamp(15, 19, "hHh", "Hhh", "ggg", ".H");
    }
  } else {
    for (const side of [-1, 1]) {
      const up = frame === (side < 0 ? "a" : "b") ? 2 : 0;
      const x = side < 0 ? 8 : 14;
      for (let y = 24; y < foot - up; y++) stamp(x, y, "bbbb");
      stamp(x + (side < 0 ? -1 : 0), foot - 1 - up, "bBBBb", "ooooo");
    }
    layer(
      17,
      "..TTTTTTTT..",
      ".TttttttttT.",
      "TttttttttttT",
      "TtttttttttTT",
      "TtttttttttTT",
      ".TtttttttTT.",
      ".TtttttttTT.",
      ".TbbbggbbbT.",
      ".TtttTTttTT.",
      ".TTTTTTTTTT.",
    );
    if (gender === "Woman") layer(24, "..TttbbttT..", ".TtLtbbttTT.", "TggggbbggggT");
    if (gender === "Nonbinary") layer(19, ".....ggT..", "....ggT...", "...ggT....", "..ggT.....");
    for (const side of [-1, 1]) {
      const x = side < 0 ? (wide ? 4 : 5) : wide ? 18 : 17;
      if (flex) {
        stamp(x, 17, ".LL.", "LttT", "TttT");
        stamp(side < 0 ? 2 : 21, 12, ".sS", "ssS", ".gb", ".tt", ".tT", ".tT", ".tt", ".TT");
        continue;
      }
      stamp(x, 18 + (frame === (side < 0 ? "b" : "a") ? 1 : 0), ".LL.", "tttT", "tttT", "TttT", ".TT.", ".ss.", ".SS.");
    }
    layer(17, "gggggggggg", ".gggggggg.", "....gg....");
    layer(
      7,
      "..ssssssss..",
      ".ssssssssss.",
      "sssssssssssS",
      "sssssssssssS",
      "sssssssssssS",
      "sseesssseesS",
      "sseesssseesS",
      "SsssssssssSS",
      ".SsssSSsssS.",
      "..SSSSSSSS..",
    );
    if (wide) layer(16, "SSSSSSSSSS");
    if (gender === "Woman") stamp(12, 15, "rr");
    if (orc || gob) stamp(8, 14, ".w......w.", ".wwSooSww.");
    if (mystic) layer(9, ".q.", "qqq", ".q.");
    if (race === "Elf" || gob || orc) {
      stamp(2, 10, "s....", "sss..", ".Ssss", "..SSs", "...g.");
      stamp(19, 10, "....s", "..sss", "sssS.", "sSS..", ".g...");
    }
    if (style.beard !== "None") {
      layer(14, "H........H", "Hhhh..hhhH", ".HhhHHhhH.", "..HhhhhH..", "...HHHH...");
      if (style.beard === "Braided") layer(19, "hHhH", "HhhH", ".gg.", ".hH.");
    }
  }
  if (hair !== "Bald") {
    layer(6, "..hhhhhhhh..", ".hllhhhhhhh.", "hlhhhhhhhhhH", "hhhhhHHhhhHH", "HHH......HHH");
    if (profile) stamp(7, 9, "hhhhhh", "hhhhH", "hhhH", "hhhH", "hhH", "hhH");
    if (hair === "Sweep") layer(9, "hhhhhhHHhhHH", "HhhhHH....HH", "HhH.......HH", "HH.........H");
    if (hair === "Crest") layer(3, "..lHH.", ".llhhH", "lhhhhH", ".hhhhh", ".HhhhH", "..HHH.");
    if (hair === "Curls")
      layer(
        5,
        "...ll..hh..hh...",
        ".llhhlhhhhhhhhH.",
        "lhhhhhHhhHhhhhhH",
        ".hHhHhhhhhhHHhhH",
        "hhHhhHHhhHHhhhH.",
        ".HHHH......HHHH.",
        ".hH..........hH.",
      );
    if (hair === "Braids")
      for (const x of profile ? [6] : [6, 17])
        stamp(x, 10, "lhH", "hhH", "Hhh", "lhH", "hhH", "Hhh", "lhH", "hhH", "ggg", ".H.");
  }
  switch (headwear) {
    case "Feather cap":
      layer(
        5,
        "....aaaaaa....",
        "..aAAaaaaaaa..",
        ".aAaaaaaaaaaa.",
        "aaaaaaaaaaaaaD",
        "DDggggggggggDD",
        ".DDDDDDDDDDDD.",
      );
      stamp(profile ? 5 : 17, 3, "...wG", "..wGg", ".wGg.", ".Gg..", "gg...");
      break;
    case "Wizard":
      layer(
        2,
        "......aaaa",
        ".....aAaaD",
        "....aAaD..",
        "...aAaaaD.",
        "..aAaaaaaD",
        ".aAaaaaaaD",
        "aAaaaaaaaD",
        "gggggGGggggg",
        ".AAAAAAAAAAAAAAAA.",
        "DDDDDDDDDDDDDDDDDD",
      );
      break;
    case "Circlet":
      layer(9, "gggggGGggggg", ".....qq.....");
      break;
    case "Hood":
      layer(
        4,
        ".....aaaaaa.....",
        "...aAAaaaaaaa...",
        "..aAaaaaaaaaaD..",
        ".aAaaaaaaaaaaaD.",
        ".aaaaDDDDDDaaaD.",
        "aaaDD......DDaaD",
      );
      for (let y = 10; y < 18; y++) {
        stamp(5, y, "aD");
        if (profile) stamp(6, y, "DaaaD");
        else stamp(19, y, "aD");
      }
      break;
  }
  if (mystic) {
    stamp(4, 6, "q", "qq", ".q");
    stamp(20, 6, ".q", "qq", "q");
  }
  if (profile) {
    if (race === "Elf" || gob || orc) stamp(5, 10, "s......", "sss....", ".Ssssss", "..SSssS", "....Sg.");
    else if (headwear !== "Hood") stamp(9, 12, "ssS", "sSS");
    if (mystic) stamp(17, 10, "q");
    if (headwear === "Feather cap") stamp(18, 9, "DDDD");
  }
  // Fine detail on the original silhouette: brows, eye glints, nose, mouth,
  // hair strands, collar, buttons, cuffs, belt buckle and boot laces.
  if (!flex) {
    stamp(9, 11, "HH", "HH");
    stamp(15, 11, "HH", "HH");
    stamp(9, 12, "w", "w");
    stamp(15, 12, "w", "w");
    stamp(13, 14, "S");
    stamp(11, 15, "rrrr");
    stamp(10, 14, "nn");
    stamp(9, 6, "ff", "f");
    stamp(16, 7, "ff", "f");
    stamp(8, 8, "f");
    stamp(11, 17, "GGGG", "cccc");
    stamp(10, 19, "d", "d", "d");
    stamp(16, 19, "d", "d", "d");
    stamp(13, 20, "y", "y", "y");
    stamp(12, 23, "yy", "yy", "cc");
    stamp(5, 22, "cc", "BB");
    stamp(17, 22, "cc", "BB");
    stamp(9, 24, "kkkkkkkk", "yyyyyyyy");
    stamp(8, foot - 3, "ww", "ww");
    stamp(14, foot - 3, "ww", "ww");
    stamp(7, foot - 1, "BBBBBB");
    stamp(13, foot - 1, "BBBBBB");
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
  // Proportion pass: the original head spans rows 6-16 (~11 rows) of a 36-row
  // sprite — a third of its height. ZX characters have a ~1/5 head and long
  // legs, so compress the head rows and stretch the leg rows. Every original
  // row is preserved verbatim; only which output row it lands on changes.
  const remap = (y: number) => {
    if (y <= 5) return y;
    if (y <= 14) return 6 + Math.round(((y - 6) / 9) * 10); // head 10 rows -> 9
    if (y <= 25) return 17 + (y - 15);                      // torso unchanged
    return 27 + Math.round(((y - 26) / 13) * 6);            // legs 6 rows -> 13
  };
  const tall: string[] = [];
  for (let y = 0; y < 39; y++) {
    const src = Math.min(foot + 2, remap(y));
    const row = [...grid[src]!];
    tall.push((facing < 0 ? row.reverse() : row).join(""));
  }
  return bakeSprite(
    key,
    tall,
    {
      o: "#191421",
      "+": "#65ff83",
      f: shade(hairColor, 0.3),
      n: shade(skin, 0.16),
      c: shade(tunic, 0.2),
      d: shade(tunic, -0.5),
      y: "#e8c050",
      k: "#2a2018",
      e: gob ? "#edb42a" : "#241827",
      w: "#fff3d4",
      q: "#8dfbea",
      r: "#9f504c",
      s: skin,
      S: shade(skin, -0.24),
      h: hairColor,
      H: shade(hairColor, -0.37),
      l: hairColor,
      t: tunic,
      T: shade(tunic, -0.39),
      L: tunic,
      a: hatColor,
      A: hatColor,
      D: shade(hatColor, -0.37),
      g: trim,
      G: shade(trim, 0.48),
      b: "#472d2a",
      B: "#82543c",
    },
  );
}
