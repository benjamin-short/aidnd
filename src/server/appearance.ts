// Shared by the character creator, save loader and sprite compositor.
export const looks = {
  gender: ["Nonbinary", "Woman", "Man"],
  hair: ["Sweep", "Braids", "Curls", "Crest", "Bald"],
  headwear: ["None", "Feather cap", "Wizard", "Circlet", "Hood"],
  beard: ["None", "Short", "Braided"],
} as const;

export const dyes = {
  tunic: "#338b92",
  trim: "#efb953",
  hairColor: "#713f30",
  hatColor: "#604687",
};
export type Appearance = { [K in keyof typeof looks]: (typeof looks)[K][number] } & typeof dyes & {
  skin?: string;
  spriteId?: string;
};

export function appearance(input: Partial<Appearance> = {}): Appearance {
  const pick = <K extends keyof typeof looks>(key: K) =>
    looks[key].find((value) => value === input[key]) ?? looks[key][0];
  const color = (value?: string) => (typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value) ? value : undefined);
  const spriteId =
    typeof input.spriteId === "string" && /^[a-z0-9-]+$/i.test(input.spriteId.trim())
      ? input.spriteId.trim().toLowerCase()
      : undefined;
  return {
    gender: pick("gender"),
    hair: pick("hair"),
    headwear: pick("headwear"),
    beard: pick("beard"),
    tunic: color(input.tunic) ?? dyes.tunic,
    trim: color(input.trim) ?? dyes.trim,
    hairColor: color(input.hairColor) ?? dyes.hairColor,
    hatColor: color(input.hatColor) ?? dyes.hatColor,
    skin: color(input.skin),
    ...(spriteId ? { spriteId } : {}),
  } as Appearance;
}
