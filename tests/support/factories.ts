import { AmazonCountryPrice } from "@/sites/amazon/pdp/AmazonCountryPrice";
import type { AmazonAdDto } from "@/sites/amazon/pdp/dtos/AmazonAdDtos";
import type { AmazonCountryDto, AmazonCountryRoute } from "@/sites/amazon/pdp/dtos/AmazonCountryDtos";

export const buildRoute = (overrides: Partial<AmazonCountryRoute> = {}): AmazonCountryRoute => ({
  id: 1,
  priority: 0,
  proxyType: "datacenter",
  pdpSource: "aod",
  maxAttempts: 6,
  ...overrides,
});

// Route fields build the single route (id = countryId) unless routes are given
type CountryOverrides = Partial<AmazonCountryDto> & Partial<Omit<AmazonCountryRoute, "id">>;

export const buildAmazonCountry = (overrides: CountryOverrides = {}): AmazonCountryDto => {
  const { countryId = 1, tld = "de", active = true, routes, ...route } = overrides;
  return { countryId, tld, active, routes: routes ?? [buildRoute({ id: countryId, ...route })] };
};

export const buildAd = (overrides: Partial<AmazonAdDto> = {}): AmazonAdDto => ({
  id: 1,
  asin: "B0TESTASIN",
  ...overrides,
});

export const buildPrice = ({ country = buildAmazonCountry(), ...overrides }: Partial<AmazonCountryPrice> = {}) =>
  Object.assign(new AmazonCountryPrice(country), overrides);
