import { parseDocument } from "htmlparser2";
import _ from "lodash";
import { getJsonNodes } from "@/sites/shared/helpers/get-json-nodes";
import { find } from "@/sites/shared/helpers/html";
import type { FoundProduct } from "@/shared/on-demand/types/on-demand.types";
import { toProductDetails } from "@/sites/shared/helpers/to-product-details";

type OfferNode = {
  offerId?: unknown;
  isSponsored?: unknown;
  title?: { text?: unknown };
  mainThumbnail?: unknown;
  price?: { mainPrice?: { amount?: unknown; currency?: unknown } };
  photos?: { medium?: unknown }[];
  productReview?: { rating?: { average?: unknown; count?: unknown } };
  productPopularity?: { label?: unknown };
  productOffersCount?: unknown;
  parameters?: { name?: unknown; values?: unknown }[];
};

const BOX_SELECTOR = 'script[type="application/json"][data-serialize-box-id]';
const OFFER_URL = "https://allegro.pl/oferta/";
const IMAGE_SIZE = "s360";
const ADDITIONAL_IMAGES = 2;

// Allegro embeds the listing as JSON in serialize boxes; DataDome answers with a device check
// (redirects by itself) or a slider captcha, both served from captcha-delivery.com
export class AllegroSearchParser {
  getProducts(html: string): FoundProduct[] {
    const products = new Map<string, FoundProduct>();
    for (const node of getJsonNodes<OfferNode>(html, BOX_SELECTOR)) {
      const product = this.getProduct(node);
      if (product && !products.has(product.url)) products.set(product.url, product);
    }
    return [...products.values()];
  }

  isListing(html: string) {
    return !!find(BOX_SELECTOR, parseDocument(html));
  }

  isCaptcha(html: string) {
    return html.includes('title="DataDome CAPTCHA"') || html.includes("'rt':'c'");
  }

  isDeviceCheck(html: string) {
    return html.includes("captcha-delivery.com") && !this.isCaptcha(html);
  }

  // Sponsored offers are ads, often loosely matching the query; an offer listed also organically is kept
  private getProduct(node: OfferNode): FoundProduct | undefined {
    const { offerId, isSponsored, title, mainThumbnail, price } = node;
    if (isSponsored === true) return;
    const amount = Number(price?.mainPrice?.amount);
    const name = title?.text;
    if (typeof offerId !== "string" || typeof name !== "string" || price?.mainPrice?.currency !== "PLN") return;
    if (!(amount > 0)) return;

    const url = `${OFFER_URL}${offerId}`;
    const product: FoundProduct = { name, url, offer: { price: amount, marketplace: "allegro", url } };
    if (typeof mainThumbnail === "string") product.image = this.resize(mainThumbnail);

    return { ...product, ...this.getDetails(node) };
  }

  // photos[0] is the main thumbnail
  private getDetails({ photos, productReview, productPopularity, productOffersCount, parameters }: OfferNode) {
    const additionalImages = (photos ?? [])
      .slice(1, 1 + ADDITIONAL_IMAGES)
      .flatMap(({ medium }) => (typeof medium === "string" ? this.resize(medium) : []));
    const count = productReview?.rating?.count;
    const params = (parameters ?? []).flatMap(({ name, values }) =>
      typeof name === "string" && Array.isArray(values) ? { name, values: values.filter(_.isString) } : []
    );

    return toProductDetails({
      additionalImages,
      average: Number(productReview?.rating?.average),
      count: typeof count === "number" ? count : undefined,
      recentlyBought: Number(/^\d+/.exec(String(productPopularity?.label))?.[0]),
      offerCount: typeof productOffersCount === "number" ? productOffersCount : undefined,
      parameters: params,
    });
  }

  private resize(image: string) {
    return image.replace(/\/(original|s\d+)\//, `/${IMAGE_SIZE}/`);
  }
}
