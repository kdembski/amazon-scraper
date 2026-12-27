import type { Document } from "domhandler";
import type { StopAt } from "@/shared/http/shared/types/http.types";
import type { AmazonAdDto } from "@/sites/amazon/pdp/dtos/AmazonAdDtos";
import type { AmazonCountryDto } from "@/sites/amazon/pdp/dtos/AmazonCountryDtos";
import type { AmazonAdBuildResult } from "@/sites/amazon/pdp/types/pdp.types";

export interface AmazonAdBuilderI {
  // Markers that must arrive in this order; the response is not needed past the last one
  stopAt?: StopAt;
  // A 404 means only that this source has no data, not that the product is gone
  notFoundIsNoData?: boolean;
  trimHtml(html: string): string;
  build(document: Document): AmazonAdBuildResult;
  buildUrl(country: AmazonCountryDto, ad: AmazonAdDto): { url: string; referer: string };
}
