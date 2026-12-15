import { fetch as undiciFetch, ProxyAgent } from "undici";

export const proxyFetch = (proxyUrl: string): typeof fetch => {
  const dispatcher = new ProxyAgent({ uri: proxyUrl, requestTls: { rejectUnauthorized: false } });

  return ((url: string, init: RequestInit) =>
    undiciFetch(url, { ...init, dispatcher } as Parameters<typeof undiciFetch>[1])) as unknown as typeof fetch;
};
