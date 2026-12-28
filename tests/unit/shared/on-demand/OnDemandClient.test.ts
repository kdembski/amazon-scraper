import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { Http2Endpoint } from "@/shared/http/proxy/Http2Endpoint";
import type { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import { timedOut } from "@/shared/http/shared/helpers/abort";

type Reply = { status?: number; body?: string; headers?: [string, string][] };
type Call = { url: string; headers: Record<string, string>; body?: string };

const toHeaders = (pairs: [string, string][] = []) => {
  const headers: Record<string, string | string[]> = {};
  for (const [name, value] of pairs) {
    headers[name] = name === "set-cookie" ? [...((headers[name] as string[]) ?? []), value] : value;
  }
  return headers;
};

const setup = (...replies: (Reply | Error)[]) => setupWith(undefined, ...replies);

const setupWith = (signal: AbortSignal | undefined, ...replies: (Reply | Error)[]) => {
  const calls: Call[] = [];
  const request = vi.fn(async (host: string, path: string, headers: [string, string][], _signal: AbortSignal, body?: string) => {
    calls.push({ url: `https://${host}${path}`, headers: Object.fromEntries(headers), body });
    const reply = replies.shift() ?? {};
    if (reply instanceof Error) throw reply;
    return { status: reply.status ?? 200, headers: toHeaders(reply.headers), body: Readable.from([reply.body ?? ""]) };
  });
  const metrics = { increment: vi.fn() };
  const client = new OnDemandClient(
    "http://u:p@1.1.1.1:80",
    signal,
    { request } as unknown as Http2Endpoint,
    metrics as unknown as MetricsService
  );
  return { client, calls, metrics, request };
};

const url = "https://www.amazon.pl/dp/X";

describe("OnDemandClient", () => {
  it("returns the status and html", async () => {
    const { client } = setup({ body: "<html>ok</html>" });

    expect(await client.get(url)).toEqual({ status: 200, html: "<html>ok</html>" });
  });

  it("sends Polish language and the referer, without a body", async () => {
    const { client, calls } = setup({});

    await client.get(url, { referer: "https://www.amazon.pl/" });

    expect(calls[0].body).toBeUndefined();
    expect(calls[0].headers).toEqual({
      "accept-language": "pl-PL,pl;q=0.9",
      referer: "https://www.amazon.pl/",
    });
  });

  it("sends back the cookies set earlier on the same host", async () => {
    const { client, calls } = setup(
      { headers: [["set-cookie", "a=1; Path=/"], ["set-cookie", "b=x=y; HttpOnly"]] },
      {}
    );

    await client.get(url);
    await client.get(url);

    expect(calls[0].headers.cookie).toBeUndefined();
    expect(calls[1].headers.cookie).toBe("a=1; b=x=y");
  });

  it("keeps cookies per host", async () => {
    const { client, calls } = setup({ headers: [["set-cookie", "a=1"]] }, {});

    await client.get(url);
    await client.get("https://www.ceneo.pl/");

    expect(calls[1].headers.cookie).toBeUndefined();
  });

  it("follows a same-host redirect, keeping cookies from the 302", async () => {
    const { client, calls } = setup(
      { status: 302, headers: [["location", "/slug/dp/X"], ["set-cookie", "s=2"]] },
      { body: "<html>ok</html>" }
    );

    expect(await client.get(url)).toEqual({ status: 200, html: "<html>ok</html>" });
    expect(calls[1].url).toBe("https://www.amazon.pl/slug/dp/X");
    expect(calls[1].headers.cookie).toBe("s=2");
  });

  it("stops after 5 redirect hops", async () => {
    const redirect = { status: 302, headers: [["location", "/again"]] as [string, string][] };
    const { client, calls } = setup(...Array(7).fill(redirect));

    await expect(client.get(url)).rejects.toMatchObject({ status: 302 });
    expect(calls).toHaveLength(6);
  });

  it("does not follow a redirect to another host", async () => {
    const { client } = setup({ status: 301, headers: [["location", "https://other.pl/"]] });

    await expect(client.get(url)).rejects.toMatchObject({ status: 301 });
  });

  it("returns a 404 page without throwing", async () => {
    const { client } = setup({ status: 404, body: "gone" });

    expect(await client.get(url)).toEqual({ status: 404, html: "gone" });
  });

  it("posts a urlencoded form with the given headers", async () => {
    const { client, calls } = setup({});

    await client.post("https://www.ceneo.pl/Generate/F", { Hash: "h", __RequestVerificationToken: "t" }, { Origin: "https://www.ceneo.pl" });

    expect(calls[0]).toMatchObject({
      body: "Hash=h&__RequestVerificationToken=t",
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
        Origin: "https://www.ceneo.pl",
      },
    });
  });

  it("counts requests by outcome and their time", async () => {
    const { client, metrics } = setup({}, { status: 503 });

    await client.get(url);
    await client.get(url);

    expect(metrics.increment).toHaveBeenCalledWith("requests", { outcome: "ok" });
    expect(metrics.increment).toHaveBeenCalledWith("requests", { outcome: "http_503" });
    expect(metrics.increment).toHaveBeenCalledWith("request_ms", {}, expect.any(Number));
  });

  it("throws a timeout with code ETIMEDOUT", async () => {
    const { client, metrics } = setup(timedOut());

    await expect(client.get(url)).rejects.toMatchObject({ code: "ETIMEDOUT" });
    expect(metrics.increment).toHaveBeenCalledWith("requests", { outcome: "timeout" });
  });

  it("rethrows a network error", async () => {
    const { client, metrics } = setup(new TypeError("socket hang up"));

    await expect(client.get(url)).rejects.toThrow("socket hang up");
    expect(metrics.increment).toHaveBeenCalledWith("requests", { outcome: "network" });
  });

  it.each([
    ["the client's signal", AbortSignal.abort(), undefined],
    ["the page's signal", undefined, AbortSignal.abort()],
  ])("sends no request once %s aborted", async (_name, own, signal) => {
    const { client, calls, metrics } = setupWith(own);

    await expect(client.get(url, { signal })).rejects.toMatchObject({ code: "ETIMEDOUT" });

    expect(calls).toHaveLength(0);
    expect(metrics.increment).not.toHaveBeenCalled();
  });

  it("aborts a running request with the client's signal", async () => {
    const aborter = new AbortController();
    const { client, request } = setupWith(aborter.signal);

    await client.get(url);
    const signal = request.mock.calls[0][3];
    expect(signal.aborted).toBe(false);
    aborter.abort();

    expect(signal.aborted).toBe(true);
  });

  it("sends each page fetch and post through the request queue", async () => {
    const request = vi.fn(async () => ({ status: 200, headers: {}, body: Readable.from(["ok"]) }));
    const queue = { request: vi.fn() };
    const client = new OnDemandClient(
      undefined,
      undefined,
      { request } as unknown as Http2Endpoint,
      { increment: vi.fn() } as unknown as MetricsService,
      queue as unknown as TokenBucketQueue
    );

    const page = client.get(url);
    const posted = client.post(url, {}, {});
    expect(queue.request).toHaveBeenCalledTimes(2);
    expect(request).not.toHaveBeenCalled();

    await queue.request.mock.calls[0][0]();
    await queue.request.mock.calls[1][0]();
    expect(await page).toEqual({ status: 200, html: "ok" });
    expect(await posted).toEqual({ status: 200, html: "ok" });
    expect(request).toHaveBeenCalledTimes(2);
  });
});
