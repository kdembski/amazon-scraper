import { rm } from "node:fs/promises";
import type { BrowserContext, Page } from "playwright-core";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import { timedOut } from "@/shared/http/shared/helpers/abort";
import { sleep } from "@/shared/common/helpers/sleep";
import { Shutdown } from "@/shared/common/utils/Shutdown";
import { AllegroSearchParser } from "@/sites/allegro/AllegroSearchParser";

type LaunchOptions = {
  os: "linux";
  headless: "virtual";
  geoip: true;
  locale: string;
  persistent_context: true;
  user_data_dir: string;
  config: Record<string, string>;
};
type Launch = (options: LaunchOptions) => Promise<BrowserContext>;

const DEVICE_CHECK_MS = 15_000;
const HOME_URL = "https://allegro.pl/";
const PAGE_TIMEOUT_MS = 30_000;

// camoucat is an optional dependency, present only in the browser image, whose build installs the browser it pins
const launchCamoucat: Launch = async (options) => (await import("camoucat")).Camoucat(options);

// One long-lived Camoufox profile in one tab, pages read one at a time. DataDome passes this browser only with the
// User-Agent of the current Firefox release; a slider captcha means the profile is burnt, a fresh one passes.
export class AllegroBrowser {
  private static instance: AllegroBrowser;
  private context?: Promise<BrowserContext>;
  private last: Promise<unknown> = Promise.resolve();
  private launch: Launch;
  private parser: AllegroSearchParser;
  private removeProfile: (dir: string) => Promise<void>;
  private env: Record<string, string | undefined>;
  private wait: typeof sleep;

  constructor(
    launch: Launch = launchCamoucat,
    parser = new AllegroSearchParser(),
    removeProfile = (dir: string) => rm(dir, { recursive: true, force: true }),
    env: Record<string, string | undefined> = process.env,
    wait = sleep,
    shutdown = Shutdown.getInstance()
  ) {
    this.launch = launch;
    this.parser = parser;
    this.removeProfile = removeProfile;
    this.env = env;
    this.wait = wait;
    shutdown.add(() => this.waitForClose());
  }

  public static getInstance(): AllegroBrowser {
    if (!AllegroBrowser.instance) {
      AllegroBrowser.instance = new AllegroBrowser();
    }

    return AllegroBrowser.instance;
  }

  // Skips the page when the signal aborted while it waited for its turn
  getPage(url: string, signal?: AbortSignal): Promise<string> {
    const run = this.last.then(() => {
      if (signal?.aborted) throw timedOut();

      return this.read(url);
    });
    this.last = run.catch(() => undefined);
    return run;
  }

  async reset() {
    await this.close();
    await this.removeProfile(this.getProfileDir());
  }

  // Playwright closes the browser on SIGTERM itself, a second close would kill it before it saves the profile
  private async waitForClose() {
    const context = await this.context;
    if (context) await new Promise((resolve) => context.once("close", resolve));
  }

  private async close() {
    const context = this.context;
    this.context = undefined;
    await context?.then((value) => value.close()).catch(() => undefined);
  }

  private async read(url: string) {
    try {
      const fresh = !this.context;
      const page = await this.getContextPage();
      if (fresh) await this.open(page, HOME_URL);

      return await this.open(page, url);
    } catch (e) {
      // A crashed or hung tab keeps the context open, so only a relaunch recovers it
      if (!(e instanceof OnDemandError)) await this.close();
      throw e;
    }
  }

  private async getContextPage(): Promise<Page> {
    this.context ??= this.start();
    const context = await this.context;

    return context.pages()[0] ?? (await context.newPage());
  }

  private start() {
    const started = this.launch(this.getOptions()).then((context) => {
      context.on("close", () => {
        if (this.context === started) this.context = undefined;
      });
      return context;
    });
    started.catch(() => {
      if (this.context === started) this.context = undefined;
    });

    return started;
  }

  private async open(page: Page, url: string) {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS, referer: HOME_URL });

    let html = await page.content();
    let waited = 0;
    for (; this.parser.isDeviceCheck(html) && waited < DEVICE_CHECK_MS; waited += 1000) {
      await this.wait(1000);
      // content() throws while the device check redirects
      html = await page.content().catch(() => html);
    }
    if (waited && !this.parser.isDeviceCheck(html)) {
      await page.waitForLoadState("domcontentloaded");
      html = await page.content();
    }

    if (this.parser.isCaptcha(html)) {
      await this.reset();
      throw new OnDemandError("captcha");
    }
    if (this.parser.isDeviceCheck(html)) throw new OnDemandError("blocked");

    return html;
  }

  private getOptions(): LaunchOptions {
    const version = this.env.ALLEGRO_FIREFOX_VERSION ?? "162.0";
    const userAgent = `Mozilla/5.0 (X11; Linux x86_64; rv:${version}) Gecko/20100101 Firefox/${version}`;
    return {
      os: "linux",
      headless: "virtual",
      geoip: true,
      locale: "pl-PL",
      persistent_context: true,
      user_data_dir: this.getProfileDir(),
      config: {
        "navigator.userAgent": userAgent,
        "headers.User-Agent": userAgent,
        "headers.Accept-Language": "pl,en-US;q=0.9,en;q=0.8",
      },
    };
  }

  // A subdirectory, because the profile volume's mount point itself cannot be removed
  private getProfileDir() {
    return `${this.env.ALLEGRO_PROFILE_DIR ?? "/data/allegro-profile"}/profile`;
  }
}
