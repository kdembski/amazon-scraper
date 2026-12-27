import { describe, expect, it } from "vitest";
import { pickOffer } from "@/sites/shared/helpers/pick-offer";

const offer = (marketplace: string, price: number) => ({ marketplace, price, url: `/${marketplace}/${price}` });

describe("pickOffer", () => {
  it("picks the cheapest Allegro offer over cheaper other shops", () => {
    const offers = [offer("empik", 5), offer("allegro", 20), offer("allegro", 10), offer("amazon", 1)];

    expect(pickOffer(offers)).toEqual(offer("allegro", 10));
  });

  it("picks the cheapest other shop without Allegro, never Amazon", () => {
    expect(pickOffer([offer("empik", 30), offer("other", 20), offer("amazon", 1)])).toEqual(offer("other", 20));
  });

  it("picks nothing when only Amazon sells the product", () => {
    expect(pickOffer([offer("amazon", 1)])).toBeUndefined();
  });
});
