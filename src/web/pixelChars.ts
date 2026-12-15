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
export function npcStyle(name: string) {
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
export const monsterStyle = (name: string) => (name.toLowerCase().includes("goblin") ? goblin : npcStyle(name));
export const walkFrame = (moving: boolean, time: number): WalkFrame =>
  moving ? (Math.floor(time / 145) % 2 ? "a" : "b") : "idle";

// Paint each layer at native resolution, then trace the combined silhouette.
// Rows are centred on the same spine, so the footwear stays anchored across hats.
export type Facing = -1 | 0 | 1;
export function characterSprite(style: CharStyle, frame: WalkFrame = "idle", active = false, flex = false, facing: Facing = 0) {
  const key = `hero|${JSON.stringify(style)}|${frame}|${active}|${flex}|${facing}`;
  const cached = cachedSprite(key);
  if (cached) return cached;
  const { race, hair, headwear, gender, tunic, trim, hairColor, hatColor } = style;
  const dwarf = race === "Dwarf",
    gob = race === "Goblin",
    orc = race === "Orc",
    mystic = race === "Mystic";
  const skin = style.skin ?? skinFor(race);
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
  // Both toes point into the step in the three-quarter view.
  for (const side of [-1, 1]) {
    const up = frame === (side < 0 ? "a" : "b") ? 2 : 0;
    const x = side < 0 ? 8 : 14;
    for (let y = 24; y < foot - up; y++) stamp(x, y, "bbbb");
    stamp(x + (!facing && side < 0 ? -1 : 0), foot - 1 - up, "bBBBb", "ooooo");
  }
  const wide = orc || dwarf || gender === "Man";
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
  // Build a right-facing pose, then mirror only the sprite for leftward travel.
  layer(
    7,
    "..ssssssss..",
    ".ssssssssss.",
    "sssssssssssS",
    "sssssssssssS",
    "sssssssssssS",
    facing ? "SSsseessseeS" : "sseesssseesS",
    facing ? "SSsseessseeS" : "sseesssseesS",
    "SsssssssssSS",
    ".SsssSSsssS.",
    "..SSSSSSSS..",
  );
  if (wide) layer(16, "SSSSSSSSSS");
  if (gender === "Woman") stamp(facing ? 14 : 12, 15, "rr");
  if (orc || gob) stamp(facing ? 10 : 8, 14, ".w......w.", ".wwSooSww.");
  if (mystic) layer(9, ".q.", "qqq", ".q.");
  if (race === "Elf" || gob || orc) {
    stamp(2, 10, "s....", "sss..", ".Ssss", "..SSs", "...g.");
    if (!facing) stamp(19, 10, "....s", "..sss", "sssS.", "sSS..", ".g...");
  }
  if (style.beard !== "None") {
    layer(14, "H........H", "Hhhh..hhhH", ".HhhHHhhH.", "..HhhhhH..", "...HHHH...");
    if (style.beard === "Braided") layer(19, "hHhH", "HhhH", ".gg.", ".hH.");
  }
  if (hair !== "Bald") {
    layer(6, "..hhhhhhhh..", ".hllhhhhhhh.", "hlhhhhhhhhhH", "hhhhhHHhhhHH", "HHH......HHH");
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
      for (const x of [6, 17]) stamp(x, 10, "lhH", "hhH", "Hhh", "lhH", "hhH", "Hhh", "lhH", "hhH", "ggg", ".H.");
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
      stamp(17, 3, "...wG", "..wGg", ".wGg.", ".Gg..", "gg...");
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
        stamp(19, y, "aD");
      }
      break;
  }
  if (mystic) {
    stamp(4, 6, "q", "qq", ".q");
    stamp(20, 6, ".q", "qq", "q");
  }
  if (facing) {
    if (hair !== "Bald") stamp(7, 10, "hhh", "hhH", "hhH", "hH");
    stamp(19, 13, "s", "S");
    stamp(15, 12, "seeS", "seeS");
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
  return bakeSprite(
    key,
    grid.slice(top, foot + 3).map((r) => (facing < 0 ? r.reverse() : r).join("")),
    {
      o: "#191421",
      "+": "#65ff83",
      e: gob ? "#edb42a" : "#241827",
      w: "#fff3d4",
      q: "#8dfbea",
      r: "#9f504c",
      s: skin,
      S: shade(skin, -0.24),
      h: hairColor,
      H: shade(hairColor, -0.37),
      l: shade(hairColor, 0.27),
      t: tunic,
      T: shade(tunic, -0.39),
      L: shade(tunic, 0.35),
      a: hatColor,
      A: shade(hatColor, 0.32),
      D: shade(hatColor, -0.37),
      g: trim,
      G: shade(trim, 0.48),
      b: "#472d2a",
      B: "#82543c",
    },
  );
}
