import { ScraperNameResolver } from "@/shared/args/ScraperNameResolver";
import { ApiService } from "@/shared/backend/ApiService";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { ProcessMetrics } from "@/shared/metrics-reporter/ProcessMetrics";
import { CronJob } from "cron";
import { randomUUID } from "crypto";

type UnsentReport = { key: string; body: unknown };

export class MetricsReporter {
  private static instance: MetricsReporter;
  private site = "";
  private type = "";
  private periodStart = new Date();
  private unsent?: UnsentReport;
  private apiService: ApiService;
  private metricsService: MetricsService;
  private proxyService: ProxyService;
  private now: () => Date;
  private processMetrics: ProcessMetrics;
  private nameResolver: ScraperNameResolver;

  private constructor(
    apiService = ApiService.getInstance(),
    metricsService = MetricsService.getInstance(),
    proxyService = ProxyService.getInstance(),
    now = () => new Date(),
    processMetrics = new ProcessMetrics(),
    nameResolver = ScraperNameResolver.getInstance()
  ) {
    this.apiService = apiService;
    this.metricsService = metricsService;
    this.proxyService = proxyService;
    this.now = now;
    this.processMetrics = processMetrics;
    this.nameResolver = nameResolver;
  }

  public static getInstance(): MetricsReporter {
    if (!MetricsReporter.instance) {
      MetricsReporter.instance = new MetricsReporter();
    }

    return MetricsReporter.instance;
  }

  start(site: string, type: string) {
    this.site = site;
    this.type = type;
    this.periodStart = this.now();
    this.processMetrics.start(this.periodStart);
    new CronJob("0 * * * * *", () => this.send()).start();
  }

  // A report that failed goes out again unchanged with its key, before any newer one;
  // a 4xx drops it
  async send() {
    if (this.unsent && !(await this.post(this.unsent))) return;

    const sentAt = this.now();
    this.proxyService.collectTraffic().forEach(({ labels, bytesIn, bytesOut }) => {
      if (bytesIn > 0) this.metricsService.increment("bytes_in", labels, bytesIn);
      if (bytesOut > 0) this.metricsService.increment("bytes_out", labels, bytesOut);
    });

    const counters = this.metricsService.drain();
    if (counters.length === 0) return;

    const processRows = await this.processMetrics.collect(sentAt);

    this.unsent = {
      key: randomUUID(),
      body: {
        site: this.site,
        type: this.type,
        periodStart: this.periodStart.toISOString(),
        metrics: [...counters, ...processRows, ...this.metricsService.readGauges()],
      },
    };
    this.periodStart = sentAt;
    await this.post(this.unsent);
  }

  private async post(report: UnsentReport) {
    try {
      const name = await this.nameResolver.get();
      await this.apiService.send(`scrapers/${name}/metrics`, report.body, report.key);
      this.unsent = undefined;
      return true;
    } catch (e: any) {
      const status = e?.response?.status;
      console.error("metrics: report failed", status ?? e?.message);
      if (!status || status >= 500) return false;

      this.unsent = undefined;
      return true;
    }
  }
}
