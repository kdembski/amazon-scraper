import { HttpStatusError } from "@/shared/http/shared/HttpStatusError";
import type { ShopResponse } from "@/shared/http/shared/types/http.types";

const MAX_HOPS = 5;

// Target of a 3xx response; throws its status when it leaves the host, has no location or is one hop too many
export const toRedirectUrl = ({ status, headers }: Omit<ShopResponse, "body">, from: URL, hops: number) => {
  const next = headers.location ? new URL(headers.location, from) : undefined;
  if (!next || next.hostname !== from.hostname || hops >= MAX_HOPS) throw new HttpStatusError(status);

  return next;
};
