import http from "node:http";
import https from "node:https";
import type net from "node:net";
import { pipeline, Readable } from "node:stream";
import tls from "node:tls";
import zlib from "node:zlib";
import { codedError } from "@/shared/http/abort";

const decoders: Record<string, () => NodeJS.ReadWriteStream> = {
  gzip: () => zlib.createGunzip(),
  deflate: () => zlib.createInflate(),
  br: () => zlib.createBrotliDecompress(),
};

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

// fetch over a new CONNECT tunnel per request; HTTP/1.1, the connection closes after the response
export const proxyFetch = (proxyUrl: string): typeof fetch => {
  const proxy = new URL(proxyUrl);

  return (async (url: string, init: RequestInit = {}) => {
    const signal = init.signal ?? undefined;
    try {
      return await send(proxy, new URL(url), init, signal);
    } catch (e) {
      throw signal?.aborted ? signal.reason : e;
    }
  }) as unknown as typeof fetch;
};

const send = async (proxy: URL, url: URL, init: RequestInit, signal?: AbortSignal) => {
  const socket = await tunnel(proxy, url.hostname, signal);
  const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
    const request = https.request(
      {
        host: url.hostname,
        defaultPort: 443,
        path: url.pathname + url.search,
        method: init.method ?? "GET",
        headers: {
          "accept-encoding": Object.keys(decoders).join(", "),
          ...(init.headers as Record<string, string>),
        },
        signal,
        createConnection: () =>
          tls.connect({ socket, servername: url.hostname, rejectUnauthorized: false }),
      },
      resolve
    );
    request.on("error", (e) => {
      socket.destroy();
      reject(e);
    });
    request.end(init.body as string | undefined);
  });

  const headers = new Headers();
  for (let i = 0; i < response.rawHeaders.length; i += 2) {
    headers.append(response.rawHeaders[i], response.rawHeaders[i + 1]);
  }
  const status = response.statusCode!;
  const decoder = decoders[response.headers["content-encoding"] ?? ""];
  const body = decoder ? pipeline(response, decoder(), () => {}) : response;

  return new Response(
    NULL_BODY_STATUSES.has(status) ? null : (Readable.toWeb(body as Readable) as ReadableStream),
    { status, headers }
  );
};

const tunnel = (proxy: URL, host: string, signal?: AbortSignal) => {
  const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
  const headers = proxy.username
    ? { "proxy-authorization": `Basic ${Buffer.from(credentials).toString("base64")}` }
    : {};

  return new Promise<net.Socket>((resolve, reject) => {
    const request = http.request({
      host: proxy.hostname,
      port: proxy.port,
      method: "CONNECT",
      path: `${host}:443`,
      headers,
      signal,
    });
    request.once("connect", (response, socket) => {
      if (response.statusCode === 200) return resolve(socket);

      socket.destroy();
      reject(codedError(`Proxy ${response.statusCode}`, `ERR_PROXY_${response.statusCode}`));
    });
    request.on("error", reject);
    request.end();
  });
};
