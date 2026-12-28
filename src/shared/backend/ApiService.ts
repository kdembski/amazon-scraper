import http from "http";
import axios, { AxiosInstance, AxiosRequestConfig } from "axios";

const SEND_TIMEOUT_MS = 30 * 1000;

export class ApiService {
  private static instance: ApiService;
  private client: AxiosInstance;

  private constructor(
    client = axios.create({
      baseURL: process.env.API_URL,
      headers: { Authorization: `Bearer ${process.env.API_TOKEN}` },
      httpAgent: new http.Agent({ keepAlive: true }),
    })
  ) {
    this.client = client;
  }

  public static getInstance(): ApiService {
    if (!ApiService.instance) {
      ApiService.instance = new ApiService();
    }

    return ApiService.instance;
  }

  async get<T>(path: string, config: AxiosRequestConfig = {}) {
    return (await this.client.get<T>(path, config)).data;
  }

  async send<T>(path: string, data?: unknown, idempotencyKey?: string) {
    const headers = idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined;
    return (await this.client.post<T>(path, data, { timeout: SEND_TIMEOUT_MS, headers })).data;
  }
}
