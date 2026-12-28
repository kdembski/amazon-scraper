type Task = () => unknown;

// What has to finish before the process exits on SIGTERM
export class Shutdown {
  private static instance: Shutdown;
  isStarted = false;
  private tasks: Task[] = [];

  public static getInstance(): Shutdown {
    if (!Shutdown.instance) {
      Shutdown.instance = new Shutdown();
    }

    return Shutdown.instance;
  }

  add(task: Task) {
    this.tasks.push(task);
  }

  async run() {
    this.isStarted = true;
    await Promise.allSettled(this.tasks.map(async (task) => task()));
  }
}
