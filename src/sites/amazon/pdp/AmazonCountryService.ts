import { ApiService } from "@/shared/backend/ApiService";
import type { AmazonCountryDto } from "@/sites/amazon/pdp/dtos/AmazonCountryDtos";
import { CronJob } from "cron";

export class AmazonCountryService {
  private static instance: AmazonCountryService;
  private countries: AmazonCountryDto[] = [];
  private apiService: ApiService;

  private constructor(apiService = ApiService.getInstance()) {
    this.apiService = apiService;
  }

  public static getInstance(): AmazonCountryService {
    if (!AmazonCountryService.instance) {
      AmazonCountryService.instance = new AmazonCountryService();
    }

    return AmazonCountryService.instance;
  }

  start() {
    new CronJob("0 * * * * *", () => this.load()).start();
  }

  async get() {
    if (!this.countries.length) {
      await this.load();
    }

    return this.countries;
  }

  async load() {
    this.countries = await this.apiService.get<AmazonCountryDto[]>("amazon/countries/scraped");
  }
}
