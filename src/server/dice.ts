export const DICE_TYPES = [4, 6, 8, 10, 12, 20, 100] as const;

export type DiceResult = {
  sides: number;
  numDice: number;
  rolls: number[];
  modifier: number;
  total: number;
  label: string;
  timestamp: number;
};

export function formatDiceLabel(sides: number, numDice: number): string {
  return `${numDice}d${sides}`;
}

export function rollWithLabel(
  sides: number,
  numDice = 1,
  modifier = 0,
): DiceResult {
  const rolls: number[] = [];
  for (let i = 0; i < numDice; i += 1) {
    rolls.push(1 + Math.floor(Math.random() * sides));
  }
  const total = rolls.reduce((a, b) => a + b, 0) + modifier;
  return {
    sides,
    numDice,
    rolls,
    modifier,
    total,
    label: formatDiceLabel(sides, numDice),
    timestamp: Date.now(),
  };
}

export function validateDiceType(sides: number): number {
  if (!DICE_TYPES.includes(sides as (typeof DICE_TYPES)[number])) {
    throw new Error(`Unsupported die type: d${sides}. Supported: ${DICE_TYPES.map((d) => `d${d}`).join(", ")}`);
  }
  return sides;
}
