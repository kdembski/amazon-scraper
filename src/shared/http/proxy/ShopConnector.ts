import http from "node:http";
import net from "node:net";
import tls from "node:tls";
import { codedError, raceAbort, timedOut } from "@/shared/http/shared/helpers/abort";
import type { Fingerprint, OnConnect, Route } from "@/shared/http/shared/types/http.types";

const CONNECT_ABORTED = "Connect aborted";

type Destroyable = { destroy(): unknown };
// Registers what a connect opened, to destroy it when the connect fails
type Track = (item: Destroyable) => void;

export class ShopConnector {
  private onConnect: OnConnect;
  private port: number;

  constructor(onConnect: OnConnect, port = 443) {
    this.onConnect = onConnect;
    this.port = port;
  }

  async connect(
    host: string,
    route: Route,
    fingerprint: Fingerprint,
    signal: AbortSignal,
    proxyUrl?: string
  ): Promise<tls.TLSSocket> {
    if (signal.aborted) throw timedOut(CONNECT_ABORTED);

    const opened: Destroyable[] = [];
    const track: Track = (item) => opened.unshift(item);
    const destroyAll = () => opened.forEach((item) => item.destroy());

    const establish = async () => {
      const raw = await (proxyUrl ? this.openProxy(host, proxyUrl, track) : this.openDirect(host, route, track));
      if (signal.aborted) throw timedOut(CONNECT_ABORTED);

      this.onConnect(raw, host, route);
      return this.secure(raw, host, fingerprint, track);
    };

    try {
      return await raceAbort(establish(), signal, CONNECT_ABORTED, destroyAll);
    } catch (error) {
      destroyAll();
      throw error;
    }
  }

  private async secure(raw: net.Socket, host: string, fingerprint: Fingerprint, track: Track) {
    const secure = tls.connect({
      socket: raw,
      servername: host,
      rejectUnauthorized: false,
      ALPNProtocols: ["h2"],
      ...fingerprint.tls,
    });
    track(secure);

    await new Promise<void>((resolve, reject) => {
      secure.once("secureConnect", resolve);
      secure.on("error", reject);
    });
    if (secure.alpnProtocol === "h2") return secure;

    throw codedError(`ALPN ${secure.alpnProtocol}`, "ERR_ALPN");
  }

  private openDirect(host: string, route: Route, track: Track) {
    return new Promise<net.Socket>((resolve, reject) => {
      const socket = net.connect({
        host,
        port: this.port,
        family: route === "direct6" ? 6 : 4,
      });
      track(socket);
      socket.once("connect", () => resolve(socket));
      socket.on("error", reject);
    });
  }

  private openProxy(host: string, proxyUrl: string, track: Track) {
    const url = new URL(proxyUrl);
    const credentials = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
    const headers = url.username
      ? {
          "Proxy-Authorization": `Basic ${Buffer.from(credentials).toString("base64")}`,
        }
      : {};

    return new Promise<net.Socket>((resolve, reject) => {
      const request = http.request({
        host: url.hostname,
        port: url.port,
        method: "CONNECT",
        path: `${host}:${this.port}`,
        headers,
      });
      track(request);
      request.once("connect", (response, socket) => {
        track(socket);
        socket.on("error", reject);
        if (response.statusCode === 200) return resolve(socket);

        socket.destroy();
        reject(
          codedError(`Proxy ${response.statusCode}`, `ERR_PROXY_${response.statusCode}`)
        );
      });
      request.on("error", reject);
      request.end();
    });
  }
}
