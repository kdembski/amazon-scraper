import { describe, expect, it, vi } from "vitest";
import { Shutdown } from "@/shared/common/utils/Shutdown";
import { AllegroBrowser } from "@/sites/allegro/AllegroBrowser";

const LISTING = `<script type="application/json" data-serialize-box-id="x">{}</script>`;
const DEVICE_CHECK = `<script>var dd={'rt':'i','host':'geo.captcha-delivery.com'}</script>`;
const SLIDER = `<iframe src="https://geo.captcha-delivery.com/captcha/" title="DataDome CAPTCHA"></iframe>`;

const fakeContext = (contents: string[]) => {
  const listeners: Record<string, () => void> = {};
  const page = {
    goto: vi.fn(async () => null),
    content: vi.fn(async () => contents.shift() ?? LISTING),
    waitForLoadState: vi.fn(async () => undefined),
  };
  const context = {
    pages: () => [page],
    newPage: vi.fn(async () => page),
    on: vi.fn((event: string, listener: () => void) => (listeners[event] = listener)),
    once: vi.fn((event: string, listener: () => void) => (listeners[event] = listener)),
    close: vi.fn(async () => undefined),
  };
  return { page, context, emit: (event: string) => listeners[event]?.() };
};

const setup = (contents: string[] = [], env: Record<string, string> = {}) => {
  const fake = fakeContext(contents);
  const launch = vi.fn(async () => fake.context);
  const removeProfile = vi.fn(async () => undefined);
  const wait = vi.fn(async () => undefined);
  const shutdown = new Shutdown();
  const browser = new AllegroBrowser(launch as never, undefined, removeProfile, env, wait, shutdown);
  return { ...fake, shutdown, launch, removeProfile, wait, browser };
};

const urls = (page: { goto: ReturnType<typeof vi.fn> }) => page.goto.mock.calls.map(([url]) => url);

describe("AllegroBrowser", () => {
  it("warms up on the home page before the first url", async () => {
    const { page, browser } = setup();

    await browser.getPage("https://allegro.pl/listing?string=a");
    await browser.getPage("https://allegro.pl/listing?string=b");

    expect(urls(page)).toEqual([
      "https://allegro.pl/",
      "https://allegro.pl/listing?string=a",
      "https://allegro.pl/listing?string=b",
    ]);
    expect(page.goto).toHaveBeenLastCalledWith("https://allegro.pl/listing?string=b", {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
      referer: "https://allegro.pl/",
    });
  });

  it("waits for the device check to redirect", async () => {
    const { browser, wait } = setup([LISTING, DEVICE_CHECK, DEVICE_CHECK, "<p>loading</p>", "<p>ok</p>" + LISTING]);

    expect(await browser.getPage("https://allegro.pl/listing?string=a")).toBe("<p>ok</p>" + LISTING);
    expect(wait).toHaveBeenCalledTimes(2);
  });

  it("reads the page only after the redirect from the device check has loaded", async () => {
    const { browser, page } = setup([LISTING, DEVICE_CHECK]);
    page.content
      .mockResolvedValueOnce(LISTING)
      .mockResolvedValueOnce(DEVICE_CHECK)
      .mockRejectedValueOnce(new Error("Unable to retrieve content because the page is navigating"))
      .mockResolvedValueOnce("<p>half</p>")
      .mockResolvedValueOnce(LISTING);
    page.waitForLoadState.mockImplementation(async () => {
      page.content.mockReset().mockResolvedValue(LISTING);
    });

    await expect(browser.getPage("https://allegro.pl/listing?string=a")).resolves.toBe(LISTING);
    expect(page.waitForLoadState).toHaveBeenCalledWith("domcontentloaded");
  });

  it("throws blocked when the device check never redirects", async () => {
    const { browser, removeProfile, wait } = setup([LISTING, ...Array(20).fill(DEVICE_CHECK)]);

    await expect(browser.getPage("https://allegro.pl/listing?string=a")).rejects.toMatchObject({ code: "blocked" });
    expect(wait).toHaveBeenCalledTimes(15);
    expect(removeProfile).not.toHaveBeenCalled();
  });

  it("resets the profile on a slider captcha", async () => {
    const { browser, context, launch, removeProfile } = setup([LISTING, SLIDER]);

    await expect(browser.getPage("https://allegro.pl/listing?string=a")).rejects.toMatchObject({ code: "captcha" });
    expect(context.close).toHaveBeenCalled();
    expect(removeProfile).toHaveBeenCalledWith("/data/allegro-profile/profile");

    await browser.getPage("https://allegro.pl/listing?string=b");
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it("relaunches after the context closed", async () => {
    const { browser, emit, launch, page } = setup();

    await browser.getPage("https://allegro.pl/listing?string=a");
    emit("close");
    await browser.getPage("https://allegro.pl/listing?string=b");

    expect(launch).toHaveBeenCalledTimes(2);
    expect(urls(page).filter((url) => url === "https://allegro.pl/")).toHaveLength(2);
  });

  it("launches again after a failed launch", async () => {
    const { browser, launch, context } = setup();
    launch.mockRejectedValueOnce(new Error("Xvfb failed"));

    await expect(browser.getPage("https://allegro.pl/listing?string=a")).rejects.toThrow("Xvfb failed");
    launch.mockResolvedValueOnce(context);
    await expect(browser.getPage("https://allegro.pl/listing?string=a")).resolves.toBe(LISTING);
  });

  it("runs one page at a time", async () => {
    const { browser, page } = setup();
    let release!: () => void;
    page.goto.mockImplementationOnce(async () => null).mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve(null))));

    const first = browser.getPage("https://allegro.pl/listing?string=a");
    const second = browser.getPage("https://allegro.pl/listing?string=b");
    await vi.waitFor(() => expect(page.goto).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(urls(page)).not.toContain("https://allegro.pl/listing?string=b");
    release();
    await Promise.all([first, second]);
    expect(urls(page).at(-1)).toBe("https://allegro.pl/listing?string=b");
  });

  it("skips a page whose signal aborted while it waited, keeping the browser open", async () => {
    const { browser, context, page } = setup();
    const aborter = new AbortController();

    const first = browser.getPage("https://allegro.pl/listing?string=a");
    const second = browser.getPage("https://allegro.pl/listing?string=b", aborter.signal);
    aborter.abort();

    await expect(second).rejects.toMatchObject({ code: "ETIMEDOUT" });
    await first;
    expect(urls(page)).not.toContain("https://allegro.pl/listing?string=b");
    expect(context.close).not.toHaveBeenCalled();
  });

  it("holds the shutdown until the browser has closed, without closing it itself", async () => {
    const { browser, context, emit, shutdown } = setup();
    const done = vi.fn();
    await browser.getPage("https://allegro.pl/listing?string=a");

    const run = shutdown.run().then(done);
    await vi.waitFor(() => expect(context.once).toHaveBeenCalled());
    expect(done).not.toHaveBeenCalled();
    emit("close");
    await run;

    expect(context.close).not.toHaveBeenCalled();
  });

  it("closes the browser after a failed page and launches it again with the same profile", async () => {
    const { browser, page, context, launch, removeProfile } = setup();
    page.goto.mockImplementationOnce(async () => null).mockRejectedValueOnce(new Error("timeout"));

    await expect(browser.getPage("https://allegro.pl/listing?string=a")).rejects.toThrow("timeout");
    expect(context.close).toHaveBeenCalled();
    expect(removeProfile).not.toHaveBeenCalled();

    await expect(browser.getPage("https://allegro.pl/listing?string=b")).resolves.toBe(LISTING);
    expect(launch).toHaveBeenCalledTimes(2);
    expect(urls(page).at(-2)).toBe("https://allegro.pl/");
  });

  it("launches with the proven configuration", async () => {
    const { browser, launch } = setup();

    await browser.getPage("https://allegro.pl/listing?string=a");

    const ua = "Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0";
    expect(launch).toHaveBeenCalledWith({
      os: "linux",
      headless: "virtual",
      geoip: true,
      locale: "pl-PL",
      persistent_context: true,
      user_data_dir: "/data/allegro-profile/profile",
      config: {
        "navigator.userAgent": ua,
        "headers.User-Agent": ua,
        "headers.Accept-Language": "pl,en-US;q=0.9,en;q=0.8",
      },
    });
  });

  it("takes the version and profile from the environment", async () => {
    const { browser, launch, removeProfile } = setup([LISTING, SLIDER], {
      ALLEGRO_FIREFOX_VERSION: "163.0",
      ALLEGRO_PROFILE_DIR: "/tmp/p",
    });

    await expect(browser.getPage("https://allegro.pl/listing?string=a")).rejects.toMatchObject({ code: "captcha" });

    expect(launch).toHaveBeenCalledWith(
      expect.objectContaining({
        user_data_dir: "/tmp/p/profile",
        config: expect.objectContaining({ "headers.User-Agent": expect.stringContaining("rv:163.0) Gecko/20100101 Firefox/163.0") }),
      })
    );
    expect(removeProfile).toHaveBeenCalledWith("/tmp/p/profile");
  });
});
