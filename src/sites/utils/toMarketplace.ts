// Names as Ceneo and Skąpiec show them: "mediaexpert.pl", "Mediaexpert.pl", "RTV EURO AGD", "Allegro Święta"
const MARKETPLACES = {
  allegro: /^allegro\b/i,
  amazon: /^amazon\b/i,
  avans: /^avans\b/i,
  electro: /^electro\b/i,
  empik: /^empik\b/i,
  erli: /^erli\b/i,
  euro: /^(rtv euro agd|euro\.com\.pl)/i,
  kaufland: /^(www\.)?kaufland\b/i,
  komputronik: /^komputronik\b/i,
  mediaexpert: /^media ?expert\b/i,
  mediamarkt: /^media ?markt\b/i,
  morele: /^morele\b/i,
  neonet: /^neonet\b/i,
  oleole: /^oleole\b/i,
  xkom: /^x-kom\b/i,
};

export type Marketplace = keyof typeof MARKETPLACES | "other";

export const toMarketplace = (shop: string): Marketplace => {
  const names = Object.keys(MARKETPLACES) as (keyof typeof MARKETPLACES)[];
  return names.find((name) => MARKETPLACES[name].test(shop.trim())) ?? "other";
};
