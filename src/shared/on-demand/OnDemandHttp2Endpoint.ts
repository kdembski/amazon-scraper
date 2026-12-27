import http2 from "node:http2";
import { pipeline, type Readable } from "node:stream";
import type tls from "node:tls";
import { raceAbort, streamClosed, timedOut } from "@/shared/http/shared/helpers/abort";
import type { Fingerprint, ShopResponse } from "@/shared/http/shared/types/http.types";
import { ACCEPT_ENCODING, DECODERS, LOCAL_WINDOW_SIZE, SESSION_IDLE_MS } from "@/shared/http/proxy/http2.constants";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { ShopConnector } from "@/shared/http/proxy/ShopConnector";

type EndpointRequest = {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
};

// HTTP/2 sessions through one proxy (or direct over IPv4) with one fingerprint, one per host
export class OnDemandHttp2Endpoint {
  private sessions = new Map<string, Promise<http2.ClientHttp2Session>>();
  private proxyUrl: string | undefined;
  private fingerprint: Fingerprint;
  private connector: ShopConnector;

  constructor(
    proxyUrl: string | undefined,
    fingerprint: Fingerprint,
    connector = new ShopConnector((socket, host, route) =>
      ProxyService.getInstance().track(socket, host, route)
    )
  ) {
    this.proxyUrl = proxyUrl;
    this.fingerprint = fingerprint;
    this.connector = connector;
  }

  async request(host: string, path: string, request: EndpointRequest): Promise<ShopResponse> {
    const { body, signal } = request;
    const client = await raceAbort(this.getSession(host, signal), signal);

    const stream = client.request(this.buildHeaders(host, path, request), { endStream: !body });
    if (body) stream.end(body);

    const onAbort = () => stream.destroy(timedOut());
    signal.addEventListener("abort", onAbort, { once: true });
    stream.once("close", () => signal.removeEventListener("abort", onAbort));

    const headers = await this.waitForHeaders(stream);
    return { status: Number(headers[":status"]), headers, body: this.decode(stream, headers) };
  }

  private buildHeaders(host: string, path: string, { method, headers, body }: EndpointRequest) {
    return {
      ":method": method,
      ":authority": host,
      ":scheme": "https",
      ":path": path,
      ...headers,
      ...(body ? { "content-length": String(Buffer.byteLength(body)) } : {}),
      "accept-encoding": ACCEPT_ENCODING,
      priority: method === "GET" ? "u=0, i" : "u=1, i",
    };
  }

  private waitForHeaders(stream: http2.ClientHttp2Stream) {
    return new Promise<http2.IncomingHttpHeaders>((resolve, reject) => {
      stream.once("response", resolve);
      stream.once("error", reject);
      stream.once("close", () => reject(streamClosed(stream.rstCode)));
    });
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
    client.setTimeout(SESSION_IDLE_MS, () => client.close());

    return client;
  }

  private decode(stream: http2.ClientHttp2Stream, headers: http2.IncomingHttpHeaders): Readable {
    const create = DECODERS[String(headers["content-encoding"])];
    if (!create) return stream;

    return pipeline(stream, create(), () => {}) as unknown as Readable;
  }
}
