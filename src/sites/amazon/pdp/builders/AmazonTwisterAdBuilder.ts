import type { Document } from "domhandler";
import type { AmazonAdDto } from "@/sites/amazon/pdp/dtos/AmazonAdDtos";
import type { AmazonCountryDto } from "@/sites/amazon/pdp/dtos/AmazonCountryDtos";
import type { AmazonAdBuildResult } from "@/sites/amazon/pdp/types/pdp.types";
import type { AmazonAdBuilderI } from "@/sites/amazon/pdp/interfaces/AmazonAdBuilderI";
import { toTwisterPath } from "@/sites/amazon/shared/helpers/to-twister-path";
import { AmazonBuyboxParser } from "@/sites/amazon/pdp/builders/AmazonBuyboxParser";
import type { StopAt } from "@/shared/http/shared/types/http.types";
import { find } from "@/sites/shared/helpers/html";

const BUYBOX_PART = '"FeatureName" : "desktop_buybox"';
const BUYBOX_VALUE = /"desktop_buybox"\s*:\s*"/;
// First buy box feature after the price and the shipper, as an escaped JSON
// attribute value (not the "-collapsed" one of the accordion header)
const AFTER_SHIPPER = 'desktop-return-info\\"';

export class AmazonTwisterAdBuilder implements AmazonAdBuilderI {
  stopAt: StopAt = [BUYBOX_PART, [AFTER_SHIPPER, "&&&"]];
  notFoundIsNoData = true;
  private buyboxParser: AmazonBuyboxParser;

  constructor(buyboxParser = new AmazonBuyboxParser()) {
    this.buyboxParser = buyboxParser;
  }

  // Takes the buy box out of the JSON parts of the response, also when the
  // download stopped inside it
  trimHtml(html: string) {
    const start = html.indexOf(BUYBOX_PART);
    if (start === -1) return html;

    const value = html.slice(start).match(BUYBOX_VALUE);
    if (!value) return html;

    const buybox = this.decode(html.slice(start + value.index! + value[0].length));

    return `<div id="desktop_buybox">${this.buyboxParser.trim(buybox)}</div>`;
  }

  build(document: Document): AmazonAdBuildResult {
    return this.buyboxParser.parse(find("#desktop_buybox", document));
  }

  buildUrl(country: AmazonCountryDto, ad: AmazonAdDto) {
    return {
      url: `${country.tld}/${toTwisterPath(ad.asin)}`,
      referer: `${country.tld}/dp/${ad.asin}`,
    };
  }

  // JSON string up to its closing quote or to the end of the text, without an
  // escape sequence cut in half
  private decode(json: string) {
    let end = 0;
    while (end < json.length && json[end] !== '"') {
      end += json[end] !== "\\" ? 1 : json[end + 1] === "u" ? 6 : 2;
    }

    return JSON.parse(`"${json.slice(0, end > json.length ? json.lastIndexOf("\\") : end)}"`);
  }
}
