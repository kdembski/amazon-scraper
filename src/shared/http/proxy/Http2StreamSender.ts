import http2 from "node:http2";
import { type Readable, Transform } from "node:stream";
import { codedError, streamClosed, timedOut } from "@/shared/http/shared/helpers/abort";
import type { Fingerprint, ShopResponse, StreamWindows } from "@/shared/http/shared/types/http.types";
import { ACCEPT_ENCODING, DECODERS } from "@/shared/http/proxy/http2.constants";

type StreamRequest = {
  host: string;
  path: string;
  headers: [string, string][];
  // Sent with POST; GET without one
  body?: string;
  fingerprint: Fingerprint;
  windows?: StreamWindows;
  signal: AbortSignal;
};

export class Http2StreamSender {
  send(client: http2.ClientHttp2Session, request: StreamRequest, onClose: () => void) {
    return new Promise<ShopResponse>((resolve, reject) => {
      let stream: http2.ClientHttp2Stream;

      try {
        stream = client.request(this.buildHeaders(request), { endStream: request.body === undefined });
      } catch (error) {
        onClose();
        reject(error);
        return;
      }

      if (request.body !== undefined) stream.end(request.body);

      let body: Readable | undefined;
      let widened = false;
      const onAbort = () => {
        reject(timedOut());
        stream.close(http2.constants.NGHTTP2_CANCEL);
        body?.destroy(timedOut());
      };

      request.signal.addEventListener("abort", onAbort, { once: true });
      stream.on("error", reject);
      stream.once("response", (headers) => {
        if (request.windows && Number(headers[":status"]) < 400) {
          widened = true;
          this.setWindow(client, request.windows.body);
        }

        body = this.decode(stream, headers);
        resolve({ status: Number(headers[":status"]), headers, body });
      });
      stream.once("close", () => {
        request.signal.removeEventListener("abort", onAbort);
        if (widened) this.setWindow(client, request.windows?.status);
        reject(streamClosed(stream.rstCode));
        onClose();
      });
    });
  }

  private setWindow(client: http2.ClientHttp2Session, initialWindowSize?: number) {
    if (!initialWindowSize || client.closed || client.destroyed) return;

    try {
      client.settings({ initialWindowSize });
    } catch {}
  }

  private buildHeaders({ host, path, headers, body, fingerprint }: StreamRequest): http2.OutgoingHttpHeaders {
    const isPost = body !== undefined;

    return Object.fromEntries([
      [":method", isPost ? "POST" : "GET"],
      [":authority", host],
      [":scheme", "https"],
      [":path", path],
      ...fingerprint.headers,
      ...headers,
      ...(isPost ? [["content-length", String(Buffer.byteLength(body))]] : []),
      ["accept-encoding", ACCEPT_ENCODING],
      ["priority", isPost ? "u=1, i" : "u=0, i"],
    ]);
  }

  private guard(headers: http2.IncomingHttpHeaders) {
    const expected = Number(headers["content-length"]);
    if (!headers["content-length"] || !Number.isFinite(expected)) return undefined;

    return () => {
      let received = 0;

      return new Transform({
        transform(chunk, _encoding, callback) {
          received += chunk.length;
          callback(null, chunk);
        },
        flush(callback) {
          if (received >= expected) return callback();

          callback(codedError("Body cut off", "ECONNRESET"));
        },
      });
    };
  }

  private decode(stream: http2.ClientHttp2Stream, headers: http2.IncomingHttpHeaders) {
    const create = DECODERS[String(headers["content-encoding"])] ?? this.guard(headers);
    if (!create) return stream;

    const decoder = create();

    decoder.on("error", () => {});
    stream.on("error", (error) => decoder.destroy(error));
    decoder.on("close", () => {
      stream.close(http2.constants.NGHTTP2_CANCEL);
      stream.destroy();
    });

    return stream.pipe(decoder);
  }
}
