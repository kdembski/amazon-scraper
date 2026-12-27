export interface AmazonCountryDto {
  countryId: number;
  tld: string;
  active: boolean;
  routes: AmazonCountryRoute[];
}

export interface AmazonCountryRoute {
  id: number;
  priority: number;
  proxyType: string;
  pdpSource: string;
  maxAttempts: number;
}
