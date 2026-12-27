import _ from "lodash";
import type { ProductOffer } from "@/shared/on-demand/types/on-demand.types";

// The cheapest Allegro offer, else the cheapest of the other shops; never Amazon
export const pickOffer = (offers: ProductOffer[]) =>
  _.minBy(offers.filter(({ marketplace }) => marketplace === "allegro"), "price") ??
  _.minBy(offers.filter(({ marketplace }) => marketplace !== "amazon"), "price");
