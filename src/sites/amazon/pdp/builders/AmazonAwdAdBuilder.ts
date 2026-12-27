import type { Document } from "domhandler";
import type { AmazonAdDto } from "@/sites/amazon/pdp/dtos/AmazonAdDtos";
import type { AmazonCountryDto } from "@/sites/amazon/pdp/dtos/AmazonCountryDtos";
import type { AmazonAdBuildResult } from "@/sites/amazon/pdp/types/pdp.types";
import type { AmazonAdBuilderI } from "@/sites/amazon/pdp/interfaces/AmazonAdBuilderI";
import { AmazonBuyboxParser } from "@/sites/amazon/pdp/builders/AmazonBuyboxParser";
import type { StopAt } from "@/shared/http/shared/types/http.types";
import { find } from "@/sites/shared/helpers/html";

const BUYBOX = 'id="buybox"';
const AFTER_BUYBOX = 'id="olpLinkWidget_feature_div"';
// First buy box row after the shipper (not the "-collapsed" accordion header)
const AFTER_SHIPPER = 'desktop-return-info"';

export class AmazonAwdAdBuilder implements AmazonAdBuilderI {
  stopAt: StopAt = [BUYBOX, [AFTER_SHIPPER, AFTER_BUYBOX]];
  private buyboxParser: AmazonBuyboxParser;

  constructor(buyboxParser = new AmazonBuyboxParser()) {
    this.buyboxParser = buyboxParser;
  }

  // Cuts the header and the related products that come before the buy box
  // and the middle of the buy box
  trimHtml(html: string) {
    const start = html.indexOf(BUYBOX);
    if (start === -1) return html;

    return this.buyboxParser.trim(html.slice(html.lastIndexOf("<", start)));
  }

  build(document: Document): AmazonAdBuildResult {
    return this.buyboxParser.parse(find("#buybox", document));
  }

  buildUrl(country: AmazonCountryDto, ad: AmazonAdDto) {
    return {
      url: `${country.tld}/gp/aw/d/${ad.asin}?th=1&psc=1`,
      referer: `${country.tld}/`,
    };
  }
}
