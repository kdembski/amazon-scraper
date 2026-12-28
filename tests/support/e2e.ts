import { ChildProcess, execFileSync, spawn } from "child_process";
import { fileURLToPath } from "url";
import { FakeAmazon } from "@@tests/support/fake/amazon";
import { FakeBackend } from "@@tests/support/fake/backend";

// node runs dist/index.js, docker runs the production image
export const runtime = process.env.E2E_RUNTIME === "docker" ? "docker" : "node";
export const image = "amazon-scraper:e2e";

const entry = fileURLToPath(new URL("../../dist/index.js", import.meta.url));
let containers = 0;

type Container = { image: string; dockerArgs?: string[] };

export type Process = Awaited<ReturnType<typeof spawnScraper>>;

// Runs the built scraper as its own process against the fakes, configured
// only through env, flags and the backend config like in docker-compose; a given
// container is used in any runtime
export async function spawnScraper(
  args: string[],
  configure: (fakes: { backend: FakeBackend; amazon: FakeAmazon }) => void,
  container: Container | undefined = runtime === "docker" ? { image } : undefined
) {
  const host = container ? "host.docker.internal" : "127.0.0.1";
  const backend = await new FakeBackend(host).start();
  const amazon = await new FakeAmazon(host).start();
  backend
    .on("GET", "proxies", amazon.proxyLine)
    .on("GET", "scrapers/e2e/config", { concurrency: 10, rps: 0, batchSize: 10 });
  configure({ backend, amazon });

  const env = {
    API_URL: backend.url,
    PROXY_LIST_URL: `${backend.url}/proxies`,
    NO_DIRECT: "1",
    NAME: "e2e",
  };

  const { child, cleanup, terminate } = container ? runContainer(args, env, container) : runNode(args, env);

  let output = "";
  child.stdout!.on("data", (data) => (output += data));
  child.stderr!.on("data", (data) => (output += data));

  const stop = async () => {
    if (child.exitCode === null) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      cleanup();
      await exited;
    }
    await Promise.all([backend.stop(), amazon.stop()]);
  };

  return {
    backend,
    amazon,
    child,
    stop,
    // SIGTERM, as docker stop sends it
    terminate,
    // stdout and stderr so far, for failure messages
    output: () => output,
  };
}

function runNode(args: string[], env: Record<string, string>) {
  const child: ChildProcess = spawn(process.execPath, [entry, ...args], {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });

  return { child, cleanup: () => child.kill(), terminate: () => child.kill("SIGTERM") };
}

function runContainer(
  args: string[],
  env: Record<string, string>,
  { image, dockerArgs = [] }: Container
) {
  const name = `amazon-scraper-e2e-${process.pid}-${containers++}`;
  const envArgs = Object.entries(env).flatMap(([key, value]) => [
    "-e",
    `${key}=${value}`,
  ]);

  const child: ChildProcess = spawn(
    "docker",
    [
      "run",
      "--rm",
      "--name",
      name,
      // Same as extra_hosts in docker-compose.yml
      "--add-host",
      "host.docker.internal:host-gateway",
      ...dockerArgs,
      ...envArgs,
      image,
      ...args,
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  const cleanup = () => {
    execFileSync("docker", ["rm", "-f", name], { stdio: "ignore" });
  };
  const terminate = () => {
    execFileSync("docker", ["kill", "--signal", "SIGTERM", name], { stdio: "ignore" });
  };
  return { child, cleanup, terminate };
}
