import { describe, expect, it, vi } from "vitest";
import { ProxySession } from "@/shared/on-demand/ProxySession";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { Fingerprint } from "@/shared/http/http.types";

type Reply = { status?: number; body?: string; headers?: [string, string][] };
type Call = { url: string; method: string; headers: Record<string, string>; body?: string };

const setup = (...replies: (Reply | Error)[]) => {
  const calls: Call[] = [];
  const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({
      url,
      method: init.method ?? "GET",
      headers: init.headers as Record<string, string>,
      body: init.body as string | undefined,
    });
    const reply = replies.shift() ?? {};
    if (reply instanceof Error) throw reply;
    return new Response(reply.body ?? "", { status: reply.status ?? 200, headers: reply.headers });
  });
  const metrics = { increment: vi.fn() };
  const session = new ProxySession(
    "http://u:p@1.1.1.1:80",
    { headers: [["user-agent", "UA"]] } as Fingerprint,
    fetchFn as unknown as typeof fetch,
    metrics as unknown as MetricsService
  );
  return { session, calls, metrics };
};

const url = "https://www.amazon.pl/dp/X";

describe("ProxySession", () => {
  it("returns the status and html", async () => {
    const { session } = setup({ body: "<html>ok</html>" });

    expect(await session.get(url)).toEqual({ status: 200, html: "<html>ok</html>" });
  });

  it("sends the fingerprint headers, Polish language and the referer", async () => {
    const { session, calls } = setup({});

    await session.get(url, { referer: "https://www.amazon.pl/" });

    expect(calls[0].headers).toMatchObject({
      "user-agent": "UA",
      "accept-language": "pl-PL,pl;q=0.9",
      referer: "https://www.amazon.pl/",
    });
  });

  it("sends back the cookies set earlier on the same host", async () => {
    const { session, calls } = setup(
      { headers: [["set-cookie", "a=1; Path=/"], ["set-cookie", "b=x=y; HttpOnly"]] },
      {}
    );

    await session.get(url);
    await session.get(url);

    expect(calls[0].headers.cookie).toBeUndefined();
    expect(calls[1].headers.cookie).toBe("a=1; b=x=y");
  });

  it("keeps cookies per host", async () => {
    const { session, calls } = setup({ headers: [["set-cookie", "a=1"]] }, {});

    await session.get(url);
    await session.get("https://www.ceneo.pl/");

    expect(calls[1].headers.cookie).toBeUndefined();
  });

  it("follows a same-host redirect, keeping cookies from the 302", async () => {
    const { session, calls } = setup(
      { status: 302, headers: [["location", "/slug/dp/X"], ["set-cookie", "s=2"]] },
      { body: "<html>ok</html>" }
    );

    expect(await session.get(url)).toEqual({ status: 200, html: "<html>ok</html>" });
    expect(calls[1].url).toBe("https://www.amazon.pl/slug/dp/X");
    expect(calls[1].headers.cookie).toBe("s=2");
  });

  it("stops after 5 redirect hops", async () => {
    const redirect = { status: 302, headers: [["location", "/again"]] as [string, string][] };
    const { session, calls } = setup(...Array(7).fill(redirect));

    await expect(session.get(url)).rejects.toMatchObject({ status: 302 });
    expect(calls).toHaveLength(6);
  });

  it("does not follow a redirect to another host", async () => {
    const { session } = setup({ status: 301, headers: [["location", "https://other.pl/"]] });

    await expect(session.get(url)).rejects.toMatchObject({ status: 301 });
  });

  it("returns a 404 page without throwing", async () => {
    const { session } = setup({ status: 404, body: "gone" });

    expect(await session.get(url)).toEqual({ status: 404, html: "gone" });
  });

  it("posts a urlencoded form with the given headers", async () => {
    const { session, calls } = setup({});

    await session.post("https://www.ceneo.pl/Generate/F", { Hash: "h", __RequestVerificationToken: "t" }, { Origin: "https://www.ceneo.pl" });

    expect(calls[0]).toMatchObject({
      method: "POST",
      body: "Hash=h&__RequestVerificationToken=t",
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
        Origin: "https://www.ceneo.pl",
        "user-agent": "UA",
      },
    });
  });

  it("counts requests by outcome and their time", async () => {
    const { session, metrics } = setup({}, { status: 503 });

    await session.get(url);
    await session.get(url);

    expect(metrics.increment).toHaveBeenCalledWith("requests", { outcome: "ok" });
    expect(metrics.increment).toHaveBeenCalledWith("requests", { outcome: "http_503" });
    expect(metrics.increment).toHaveBeenCalledWith("request_ms", {}, expect.any(Number));
  });

  it("throws a timeout with code ETIMEDOUT", async () => {
    const { session, metrics } = setup(new DOMException("timed out", "TimeoutError"));

    await expect(session.get(url)).rejects.toMatchObject({ code: "ETIMEDOUT" });
    expect(metrics.increment).toHaveBeenCalledWith("requests", { outcome: "timeout" });
  });

  it("rethrows a network error", async () => {
    const { session, metrics } = setup(new TypeError("fetch failed"));

    await expect(session.get(url)).rejects.toThrow("fetch failed");
    expect(metrics.increment).toHaveBeenCalledWith("requests", { outcome: "network" });
  });
});
