import { parseDocument } from "htmlparser2";
import { findAll, text } from "@/shared/utils/html";
import type { FoundProduct } from "@/shared/on-demand/on-demand.types";

type OfferNode = {
  offerId?: unknown;
  isSponsored?: unknown;
  title?: { text?: unknown };
  mainThumbnail?: unknown;
  price?: { mainPrice?: { amount?: unknown; currency?: unknown } };
};

const BOX_SELECTOR = 'script[type="application/json"][data-serialize-box-id]';
const SIMILAR_OFFERS_BANNER = ">Znaleźliśmy podobne oferty<";
const OFFER_URL = "https://allegro.pl/oferta/";
const IMAGE_SIZE = "s360";

// Allegro embeds the listing as JSON in serialize boxes; DataDome answers with a device check
// (redirects by itself) or a slider captcha, both served from captcha-delivery.com
export class AllegroSearchParser {
  getProducts(html: string): FoundProduct[] {
    if (html.includes(SIMILAR_OFFERS_BANNER)) return [];

    const products = new Map<string, FoundProduct>();
    for (const node of this.getNodes(html)) {
      const product = this.getProduct(node);
      if (product && !products.has(product.url)) products.set(product.url, product);
    }
    return [...products.values()];
  }

  isListing(html: string) {
    return findAll(BOX_SELECTOR, parseDocument(html)).length > 0;
  }

  isCaptcha(html: string) {
    return html.includes('title="DataDome CAPTCHA"') || html.includes("'rt':'c'");
  }

  isDeviceCheck(html: string) {
    return html.includes("captcha-delivery.com") && !this.isCaptcha(html);
  }

  private getNodes(html: string) {
    const nodes: OfferNode[] = [];
    const collect = (value: unknown) => {
      if (typeof value !== "object" || value === null) return;

      nodes.push(value as OfferNode);
      Object.values(value).forEach(collect);
    };

    for (const script of findAll(BOX_SELECTOR, parseDocument(html))) {
      try {
        collect(JSON.parse(text(script) ?? ""));
      } catch {
        continue;
      }
    }
    return nodes;
  }

  // Sponsored offers are ads, often loosely matching the query; an offer listed also organically is kept
  private getProduct({ offerId, isSponsored, title, mainThumbnail, price }: OfferNode): FoundProduct | undefined {
    if (isSponsored === true) return;
    const amount = Number(price?.mainPrice?.amount);
    const name = title?.text;
    if (typeof offerId !== "string" || typeof name !== "string" || price?.mainPrice?.currency !== "PLN") return;
    if (!(amount > 0)) return;

    const url = `${OFFER_URL}${offerId}`;
    const product: FoundProduct = { name, url, offer: { price: amount, marketplace: "allegro", url } };
    if (typeof mainThumbnail === "string") product.image = mainThumbnail.replace(/\/(original|s\d+)\//, `/${IMAGE_SIZE}/`);
    return product;
  }
}
