import http2 from "node:http2";
import { pipeline, type Readable } from "node:stream";
import type tls from "node:tls";
import zlib from "node:zlib";
import { codedError, raceAbort, timedOut } from "@/shared/http/abort";
import type { Fingerprint, ShopResponse } from "@/shared/http/http.types";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { ShopConnector } from "@/shared/http/proxy/ShopConnector";

type EndpointRequest = {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
};

const decoders: Record<string, () => NodeJS.ReadWriteStream> = {
  gzip: () => zlib.createGunzip(),
  deflate: () => zlib.createInflate(),
  br: () => zlib.createBrotliDecompress(),
  zstd: () => zlib.createZstdDecompress(),
};

const IDLE_MS = 15 * 1000;
const LOCAL_WINDOW_SIZE = 15663105;

// HTTP/2 sessions through one proxy (or direct over IPv4) with one fingerprint, one per host
export class OnDemandHttp2Endpoint {
  private sessions = new Map<string, Promise<http2.ClientHttp2Session>>();

  constructor(
    private proxyUrl: string | undefined,
    private fingerprint: Fingerprint,
    private connector = new ShopConnector((socket, host, route) =>
      ProxyService.getInstance().track(socket, host, route)
    )
  ) {}

  async request(host: string, path: string, request: EndpointRequest): Promise<ShopResponse> {
    const { method, headers, body, signal } = request;
    const client = await raceAbort(this.getSession(host, signal), signal);

    const stream = client.request(
      {
        ":method": method,
        ":authority": host,
        ":scheme": "https",
        ":path": path,
        ...headers,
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

    const responseHeaders = await new Promise<http2.IncomingHttpHeaders>((resolve, reject) => {
      stream.once("response", resolve);
      stream.once("error", reject);
      stream.once("close", () => {
        reject(codedError(`Stream closed with code ${stream.rstCode}`, "ERR_HTTP2_STREAM_CLOSED"));
      });
    });

    return {
      status: Number(responseHeaders[":status"]),
      headers: responseHeaders,
      body: this.decode(stream, responseHeaders),
    };
  }

  private getSession(host: string, signal: AbortSignal) {
    const existing = this.sessions.get(host);
    if (existing) return existing;

    const session = this.connector
      .connect(host, this.proxyUrl ? "proxy" : "direct4", this.fingerprint, signal, this.proxyUrl)
      .then((socket) => this.open(host, socket));
    session.catch(() => this.sessions.delete(host));
    this.sessions.set(host, session);

    return session;
  }

  private open(host: string, socket: tls.TLSSocket) {
    const client = http2.connect(`https://${host}`, {
      createConnection: () => socket,
      settings: this.fingerprint.settings,
    });
    const forget = () => this.sessions.delete(host);

    client.once("connect", () => client.setLocalWindowSize(LOCAL_WINDOW_SIZE));
    client.on("error", forget);
    client.on("goaway", forget);
    client.on("close", forget);
    client.setTimeout(IDLE_MS, () => client.close());

    return client;
  }

  private decode(stream: http2.ClientHttp2Stream, headers: http2.IncomingHttpHeaders): Readable {
    const create = decoders[String(headers["content-encoding"])];
    if (!create) return stream;

    return pipeline(stream, create(), () => {}) as unknown as Readable;
  }
}
