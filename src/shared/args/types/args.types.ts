export const SITES = ["amazon", "ceneo", "skapiec", "allegro"] as const;
export const TYPES = ["pdp", "plp", "details", "search"] as const;

export type Site = (typeof SITES)[number];
export type Type = (typeof TYPES)[number];
