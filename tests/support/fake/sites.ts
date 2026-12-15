import http from "http";
import https from "https";
import { AddressInfo, Socket } from "net";
import { generate } from "selfsigned";

export type SiteRequest = {
  host: string;
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
};

export type SiteReply = string | { status?: number; body?: string; headers?: Record<string, string> };

type Responder = (request: SiteRequest) => SiteReply;

const HOSTS = /^www\.(ceneo\.pl|skapiec\.pl|amazon\.[a-z.]+):443$/;

// An HTTP proxy that accepts CONNECT to the on-demand sites, but instead of
// tunneling terminates TLS itself (HTTP/1.1) and answers from the responder
export class FakeSites {
  readonly user = "user";
  readonly password = "secret";
  requests: SiteRequest[] = [];
  private responder: Responder = () => ({ status: 404 });
  private proxy = http.createServer((_req, res) => res.writeHead(405).end());
  private site!: https.Server;
  private sockets = new Set<Socket>();
  private port = 0;

  async start() {
    const pems = await generate([{ name: "commonName", value: "www.ceneo.pl" }], { keySize: 2048 });
    this.site = https.createServer({ key: pems.private, cert: pems.cert }, (req, res) => this.handle(req, res));
    this.proxy.on("connect", (req, socket, head) => this.tunnel(req, socket as Socket, head));

    await new Promise<void>((resolve) => this.proxy.listen(0, "127.0.0.1", resolve));
    this.port = (this.proxy.address() as AddressInfo).port;
    return this;
  }

  async stop() {
    this.sockets.forEach((socket) => socket.destroy());
    this.proxy.closeAllConnections();
    await new Promise((resolve) => this.proxy.close(resolve));
    this.site.close();
  }

  get proxyLine() {
    return `127.0.0.1:${this.port}:${this.user}:${this.password}`;
  }

  respond(responder: Responder) {
    this.responder = responder;
  }

  private tunnel(req: http.IncomingMessage, socket: Socket, head: Buffer) {
    this.sockets.add(socket);
    socket.on("close", () => this.sockets.delete(socket));
    socket.on("error", () => {});

    const credentials = Buffer.from(
      (req.headers["proxy-authorization"] ?? "").replace(/^Basic /, ""),
      "base64"
    ).toString();
    if (credentials !== `${this.user}:${this.password}` || !HOSTS.test(req.url ?? "")) {
      socket.end("HTTP/1.1 407 Proxy Authentication Required\r\n\r\n");
      return;
    }

    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head.length) socket.unshift(head);
    this.site.emit("connection", socket);
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);

    const request: SiteRequest = {
      host: req.headers.host ?? "",
      method: req.method ?? "GET",
      url: req.url ?? "",
      headers: req.headers,
      body: Buffer.concat(chunks).toString(),
    };
    this.requests.push(request);

    let reply = this.responder(request);
    if (typeof reply === "string") reply = { body: reply };
    const { status = 200, body = "", headers } = reply;
    res.writeHead(status, { "Content-Type": "text/html", ...headers }).end(body);
  }
}
