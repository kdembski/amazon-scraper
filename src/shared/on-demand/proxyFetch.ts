import http2 from "node:http2";
import { pipeline, Readable } from "node:stream";
import zlib from "node:zlib";
import { codedError, raceAbort, timedOut } from "@/shared/http/abort";
import type { Fingerprint } from "@/shared/http/http.types";
import { ShopConnector } from "@/shared/http/proxy/ShopConnector";

const decoders: Record<string, () => NodeJS.ReadWriteStream> = {
  gzip: () => zlib.createGunzip(),
  deflate: () => zlib.createInflate(),
  br: () => zlib.createBrotliDecompress(),
  zstd: () => zlib.createZstdDecompress(),
};

const NULL_BODY_STATUSES = new Set([204, 205, 304]);
const IDLE_MS = 15 * 1000;
// Chrome's connection window, as in Http2Endpoint
const LOCAL_WINDOW_SIZE = 15663105;

// fetch over HTTP/2 through one proxy, with the fingerprint's TLS and settings; one session per host
export const proxyFetch = (
  proxyUrl: string,
  fingerprint: Fingerprint,
  connector = new ShopConnector(() => {})
): typeof fetch => {
  const sessions = new Map<string, Promise<http2.ClientHttp2Session>>();

  const getSession = (host: string, signal: AbortSignal) => {
    const existing = sessions.get(host);
    if (existing) return existing;

    const session = connector.connect(host, "proxy", fingerprint, signal, proxyUrl).then((socket) => {
      const client = http2.connect(`https://${host}`, {
        createConnection: () => socket,
        settings: fingerprint.settings,
      });
      const forget = () => sessions.delete(host);
      client.once("connect", () => client.setLocalWindowSize(LOCAL_WINDOW_SIZE));
      client.on("error", forget);
      client.on("goaway", forget);
      client.on("close", forget);
      client.setTimeout(IDLE_MS, () => client.close());
      return client;
    });
    session.catch(() => sessions.delete(host));
    sessions.set(host, session);
    return session;
  };

  return (async (url: string, init: RequestInit) => {
    const target = new URL(url);
    const signal = init.signal!;
    const client = await raceAbort(getSession(target.hostname, signal), signal);
    const method = init.method ?? "GET";
    const body = init.body as string | undefined;

    const stream = client.request(
      {
        ":method": method,
        ":authority": target.hostname,
        ":scheme": "https",
        ":path": target.pathname + target.search,
        ...(init.headers as Record<string, string>),
        ...(body ? { "content-length": String(Buffer.byteLength(body)) } : {}),
        "accept-encoding": Object.keys(decoders).join(", "),
        priority: method === "GET" ? "u=0, i" : "u=1, i",
      },
      { endStream: !body }
    );
    if (body) stream.end(body);

    const onAbort = () => stream.destroy(timedOut());
    signal.addEventListener("abort", onAbort, { once: true });
    stream.once("close", () => signal.removeEventListener("abort", onAbort));

    const headers = await new Promise<http2.IncomingHttpHeaders>((resolve, reject) => {
      stream.once("response", resolve);
      stream.once("error", reject);
      stream.once("close", () => {
        reject(codedError(`Stream closed with code ${stream.rstCode}`, "ERR_HTTP2_STREAM_CLOSED"));
      });
    });

    const responseHeaders = new Headers();
    for (const [name, value] of Object.entries(headers)) {
      if (name.startsWith(":") || value === undefined) continue;
      [value].flat().forEach((item) => responseHeaders.append(name, String(item)));
    }
    const status = Number(headers[":status"]);
    const decoder = decoders[String(headers["content-encoding"])];
    const content = decoder ? pipeline(stream, decoder(), () => {}) : stream;

    return new Response(
      NULL_BODY_STATUSES.has(status) ? null : (Readable.toWeb(content as Readable) as ReadableStream),
      { status, headers: responseHeaders }
    );
  }) as unknown as typeof fetch;
};
