import _ from "lodash";
import type { FoundProduct, ProductParameter } from "@/shared/on-demand/types/on-demand.types";

type RawDetails = {
  additionalImages?: string[];
  average?: number;
  count?: number;
  recentlyBought?: number;
  offerCount?: number;
  parameters?: ProductParameter[];
};

const toPositive = (value?: number) => (value && value > 0 ? value : undefined);
const toFilled = <T>(items?: T[]) => (items?.length ? items : undefined);

// Optional product fields without the missing, zero and empty ones; a rating needs its average and count
export const toProductDetails = (raw: RawDetails): Partial<FoundProduct> => {
  const average = toPositive(raw.average);
  const count = toPositive(raw.count);

  return _.omitBy(
    {
      additionalImages: toFilled(raw.additionalImages),
      rating: average && count ? { average, count } : undefined,
      recentlyBought: toPositive(raw.recentlyBought),
      offerCount: toPositive(raw.offerCount),
      parameters: toFilled(raw.parameters),
    },
    _.isUndefined
  );
};
