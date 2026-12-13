export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { getServerEnv } = await import("./lib/config/env");
  getServerEnv();

  // `register` also runs in the build workers, where nothing should sweep offers.
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return;
  }

  const { startBackgroundMatching } = await import("./server/delivery/matching-background");
  startBackgroundMatching();
}
