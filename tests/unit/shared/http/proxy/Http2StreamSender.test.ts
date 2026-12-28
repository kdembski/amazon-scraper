import { randomBytes } from "node:crypto";
import { once } from "node:events";
import http2 from "node:http2";
import zlib from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Fingerprint } from "@/shared/http/shared/types/http.types";
import { Http2StreamSender } from "@/shared/http/proxy/Http2StreamSender";
import {
  type H2Handler,
  readBody,
  respond,
  startH2Server,
} from "@@tests/support/h2Server";

const host = "www.amazon.de";

const fingerprint: Fingerprint = {
  chromeVersion: 140,
  headers: [["user-agent", "chrome"]],
  tls: { ciphers: "", sigalgs: "", ecdhCurve: "" },
  settings: {},
};

describe("Http2StreamSender", () => {
  let closers: (() => unknown)[] = [];

  afterEach(async () => {
    for (const close of closers) await close();
    closers = [];
  });

  const open = async (handler: H2Handler) => {
    const server = await startH2Server(handler);
    closers.push(server.close);
    const socket = await server.connect(host);
    const client = http2.connect(`https://${host}`, { createConnection: () => socket });
    closers.unshift(() => client.destroy());
    return client;
  };

  const send = (
    client: http2.ClientHttp2Session,
    onClose = vi.fn(),
    signal = new AbortController().signal
  ) =>
    new Http2StreamSender().send(
      client,
      { host, path: "/dp/1", headers: [["referer", "https://r/"]], fingerprint, signal },
      onClose
    );

  it("sends the headers in order and returns the status", async () => {
    let raw: string[] = [];
    const client = await open((stream, _headers, rawHeaders) => {
      raw = rawHeaders;
      stream.respond({ ":status": 404 });
      stream.end();
    });

    const response = await send(client);

    expect(response.status).toBe(404);
    expect(raw).toEqual([
      ":method", "GET",
      ":authority", host,
      ":scheme", "https",
      ":path", "/dp/1",
      "user-agent", "chrome",
      "referer", "https://r/",
      "accept-encoding", "gzip, deflate, br, zstd",
      "priority", "u=0, i",
    ]);
  });

  it("sends a body as a POST with its length", async () => {
    let raw: string[] = [];
    const client = await open(async (stream, _headers, rawHeaders) => {
      raw = rawHeaders;
      respond(stream, await readBody(stream));
    });

    const response = await new Http2StreamSender().send(
      client,
      { host, path: "/f", headers: [["user-agent", "own"]], body: "a=ż", fingerprint, signal: new AbortController().signal },
      vi.fn()
    );

    expect(await readBody(response.body)).toBe("a=ż");
    expect(raw).toEqual([
      ":method", "POST",
      ":authority", host,
      ":scheme", "https",
      ":path", "/f",
      "user-agent", "own",
      "content-length", "4",
      "accept-encoding", "gzip, deflate, br, zstd",
      "priority", "u=1, i",
    ]);
  });

  it.each([
    ["deflate", zlib.deflateSync],
    ["zstd", zlib.zstdCompressSync],
  ])("decompresses %s", async (encoding, compress) => {
    const client = await open((stream) => {
      stream.respond({ ":status": 200, "content-encoding": encoding });
      stream.end(compress(Buffer.from("plain")));
    });

    expect(await readBody((await send(client)).body)).toBe("plain");
  });

  it("resolves a raw body that matches its content-length", async () => {
    const client = await open((stream) => {
      stream.respond({ ":status": 200, "content-length": "5" });
      stream.end("plain");
    });

    expect(await readBody((await send(client)).body)).toBe("plain");
  });

  it("rejects a raw body cut short of its content-length", async () => {
    const client = await open((stream) => {
      stream.respond({ ":status": 200, "content-length": "1000" });
      stream.write(Buffer.alloc(500));
      setTimeout(() => stream.session!.destroy(), 20);
    });

    const response = await send(client);

    await expect(readBody(response.body)).rejects.toMatchObject({ code: "ECONNRESET" });
  });

  it("calls onClose once when the stream ends", async () => {
    const client = await open((stream) => respond(stream));
    const onClose = vi.fn();

    await readBody((await send(client, onClose)).body);

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("cancels the stream on abort and rejects with ETIMEDOUT", async () => {
    let rstCode: number | undefined;
    const client = await open((stream) => stream.on("close", () => (rstCode = stream.rstCode)));
    const controller = new AbortController();
    const onClose = vi.fn();

    const result = send(client, onClose, controller.signal);
    setTimeout(() => controller.abort(), 20);

    await expect(result).rejects.toMatchObject({ code: "ETIMEDOUT" });
    await vi.waitFor(() => expect(rstCode).toBe(http2.constants.NGHTTP2_CANCEL));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("cancels the stream when a decoded body is destroyed", async () => {
    let rstCode: number | undefined;
    const client = await open((stream) => {
      stream.on("close", () => (rstCode = stream.rstCode));
      stream.respond({ ":status": 200, "content-encoding": "gzip" });
      stream.write(zlib.gzipSync(Buffer.alloc(1024)).subarray(0, 20));
    });

    const response = await send(client);
    response.body.destroy();

    await vi.waitFor(() => expect(rstCode).toBe(http2.constants.NGHTTP2_CANCEL));
  });

  it("closes the stream when a decoded body is destroyed after the whole response arrived", async () => {
    const client = await open((stream) => {
      stream.respond({ ":status": 200, "content-encoding": "gzip" });
      stream.end(zlib.gzipSync(randomBytes(1_000_000).toString("base64")));
    });
    client.settings({ initialWindowSize: 6291456 });
    client.setLocalWindowSize(15663105);
    const onClose = vi.fn();

    const response = await send(client, onClose);
    await new Promise((resolve) => setTimeout(resolve, 100));
    response.body.once("data", () => response.body.destroy());

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("rejects reading a corrupt gzip body and cancels the stream", async () => {
    let rstCode: number | undefined;
    const client = await open((stream) => {
      stream.on("close", () => (rstCode = stream.rstCode));
      stream.respond({ ":status": 200, "content-encoding": "gzip" });
      stream.write(Buffer.from("definitely not gzip"));
    });

    const response = await send(client);

    await expect(readBody(response.body)).rejects.toThrow();
    await vi.waitFor(() => expect(rstCode).toBe(http2.constants.NGHTTP2_CANCEL));
  });

  it("survives an abort after the response when a gzip body is never read", async () => {
    const client = await open((stream) => {
      stream.respond({ ":status": 200, "content-encoding": "gzip" });
      stream.write(zlib.gzipSync(Buffer.alloc(1024)).subarray(0, 20));
    });
    const controller = new AbortController();
    const onClose = vi.fn();

    await send(client, onClose, controller.signal);
    controller.abort();

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  it.each([
    [200, [16384, 64]],
    [503, []],
  ])("with a status window, widens the stream window on %i until the stream closes", async (status, expected) => {
    const windows: number[] = [];
    const client = await open((stream) => {
      stream.session!.on("remoteSettings", (settings) => windows.push(settings.initialWindowSize!));
      stream.respond({ ":status": status });
      stream.end("x".repeat(3000));
    });
    client.settings({ initialWindowSize: 64 });
    const onClose = vi.fn();

    const response = await new Http2StreamSender().send(
      client,
      {
        host,
        path: "/",
        headers: [],
        fingerprint: { ...fingerprint, settings: { initialWindowSize: 6291456 } },
        windows: { status: 64, body: 16384 },
        signal: new AbortController().signal,
      },
      onClose
    );
    if (status < 400) expect(await readBody(response.body)).toHaveLength(3000);
    if (status >= 400) response.body.destroy();
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(windows).toEqual(expected);
  });

  it("calls onClose and rejects when the session is closed", async () => {
    const client = await open((stream) => respond(stream));
    client.close();
    await once(client, "close");
    const onClose = vi.fn();

    await expect(send(client, onClose)).rejects.toThrow();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
