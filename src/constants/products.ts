export const PRODUCT_CATEGORIES = [
  "vegetables",
  "fruits",
  "grains",
  "pulses",
  "oilseeds",
  "spices",
  "dairy",
  "fish",
  "meat",
  "other",
] as const;

export type TProductCategory =
  (typeof PRODUCT_CATEGORIES)[number];

export const PRODUCT_UNITS = [
  "kg",
  "piece",
  "dozen",
  "liter",
  "ton",
  "bundle",
] as const;

export type TProductUnit = (typeof PRODUCT_UNITS)[number];
