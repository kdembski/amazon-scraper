import { text } from "node:stream/consumers";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { ACCEPT_ENCODING, DECODERS } from "@/shared/http/proxy/http2.constants";

describe("http2.constants", () => {
  it.each([
    ["gzip", zlib.gzipSync],
    ["deflate", zlib.deflateSync],
    ["br", zlib.brotliCompressSync],
    ["zstd", zlib.zstdCompressSync],
  ])("decodes %s", async (encoding, compress) => {
    const decoder = DECODERS[encoding]();
    decoder.end(compress(Buffer.from("page")));

    expect(await text(decoder)).toBe("page");
  });

  it("accepts the encodings it decodes, in Chrome's order", () => {
    expect(ACCEPT_ENCODING).toBe("gzip, deflate, br, zstd");
  });
});
