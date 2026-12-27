import http2 from "node:http2";
import zlib from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Fingerprint } from "@/shared/http/shared/types/http.types";
import { OnDemandHttp2Endpoint } from "@/shared/on-demand/OnDemandHttp2Endpoint";
import type { ShopConnector } from "@/shared/http/proxy/ShopConnector";
import { type H2Handler, readBody, respond, startH2Server } from "@@tests/support/h2Server";

const host = "www.amazon.de";
const proxyUrl = "http://u:p@1.1.1.1:8080";

const fingerprint: Fingerprint = {
  chromeVersion: 140,
  headers: [],
  tls: { ciphers: "", sigalgs: "", ecdhCurve: "" },
  settings: {},
};

describe("OnDemandHttp2Endpoint", () => {
  let closers: (() => unknown)[] = [];

  afterEach(async () => {
    for (const close of closers) await close();
    closers = [];
  });

  const open = async (handler: H2Handler, url?: string) => {
    const server = await startH2Server(handler);
    closers.push(server.close);
    const connect = vi.fn(server.connect);
    const connector = { connect } as unknown as ShopConnector;

    return { connect, endpoint: new OnDemandHttp2Endpoint(url, fingerprint, connector) };
  };

  const get = (endpoint: OnDemandHttp2Endpoint, signal = new AbortController().signal) =>
    endpoint.request(host, "/dp/1", { method: "GET", headers: { referer: "https://r/" }, signal });

  it("sends a GET with the headers in order", async () => {
    let raw: string[] = [];
    const { endpoint } = await open((stream, _headers, rawHeaders) => {
      raw = rawHeaders;
      respond(stream);
    });

    const response = await get(endpoint);

    expect(response.status).toBe(200);
    expect(await readBody(response.body)).toBe("ok");
    expect(raw).toEqual([
      ":method", "GET",
      ":authority", host,
      ":scheme", "https",
      ":path", "/dp/1",
      "referer", "https://r/",
      "accept-encoding", "gzip, deflate, br, zstd",
      "priority", "u=0, i",
    ]);
  });

  it("sends a POST body with its length", async () => {
    let received: http2.IncomingHttpHeaders = {};
    const { endpoint } = await open(async (stream, headers) => {
      received = headers;
      respond(stream, await readBody(stream));
    });

    const signal = new AbortController().signal;
    const response = await endpoint.request(host, "/f", { method: "POST", headers: {}, body: "a=ż", signal });

    expect(await readBody(response.body)).toBe("a=ż");
    expect(received).toMatchObject({ ":method": "POST", "content-length": "4", priority: "u=1, i" });
  });

  it("decodes a compressed body", async () => {
    const { endpoint } = await open((stream) => {
      stream.respond({ ":status": 200, "content-encoding": "br" });
      stream.end(zlib.brotliCompressSync("page"));
    });

    expect(await readBody((await get(endpoint)).body)).toBe("page");
  });

  it.each([
    ["the proxy", proxyUrl, "proxy"],
    ["direct IPv4", undefined, "direct4"],
  ])("keeps one session per host over %s", async (_name, url, route) => {
    const { endpoint, connect } = await open((stream) => respond(stream), url);

    await readBody((await get(endpoint)).body);
    await readBody((await get(endpoint)).body);

    expect(connect).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledWith(host, route, fingerprint, expect.any(AbortSignal), url);
  });

  it("connects again after a failed connect", async () => {
    const { endpoint, connect } = await open((stream) => respond(stream));
    connect.mockRejectedValueOnce(new Error("down"));

    await expect(get(endpoint)).rejects.toThrow("down");

    expect((await get(endpoint)).status).toBe(200);
  });

  it("rejects with ETIMEDOUT when aborted before the response", async () => {
    const controller = new AbortController();
    const { endpoint } = await open(() => controller.abort());

    await expect(get(endpoint, controller.signal)).rejects.toMatchObject({ code: "ETIMEDOUT" });
  });

  it("rejects when the stream closes without a response", async () => {
    const { endpoint } = await open((stream) => stream.close(http2.constants.NGHTTP2_CANCEL));

    await expect(get(endpoint)).rejects.toMatchObject({ code: "ERR_HTTP2_STREAM_CLOSED" });
  });
});
