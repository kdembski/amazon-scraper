import type { Transform } from "node:stream";
import zlib from "node:zlib";

// Body decoders by content-encoding
export const DECODERS: Record<string, () => Transform> = {
  gzip: () => zlib.createGunzip(),
  deflate: () => zlib.createInflate(),
  br: () => zlib.createBrotliDecompress(),
  zstd: () => zlib.createZstdDecompress(),
};

export const ACCEPT_ENCODING = Object.keys(DECODERS).join(", ");

export const SESSION_IDLE_MS = 15 * 1000;
export const LOCAL_WINDOW_SIZE = 15663105;
