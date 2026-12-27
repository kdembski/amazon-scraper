import type { FoundProduct, ProductOffer } from "@/shared/on-demand/types/on-demand.types";

export type SearchInputDto = { query: string };

export type SearchOutputDto = { offers: SearchOffer[] };

export type SearchOffer = Omit<FoundProduct, "url"> & ProductOffer;
