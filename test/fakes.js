export function fakeClock() {
  let time = 0;
  let id = 0;
  const jobs = new Map();
  const add = (run, ms, every) => (jobs.set(++id, { run, at: time + ms, every }), id);
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  return {
    now: () => time,
    timers: {
      setTimeout: (run, ms) => add(run, ms),
      setInterval: (run, ms) => add(run, ms, ms),
      clearTimeout: (job) => jobs.delete(job),
      clearInterval: (job) => jobs.delete(job),
    },
    // Runs timers in order, letting promises settle between them.
    async advance(ms) {
      const end = time + ms;
      await flush();
      for (;;) {
        const due = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!due) break;
        const [key, job] = due;
        time = job.at;
        if (job.every) job.at += job.every;
        else jobs.delete(key);
        job.run();
        await flush();
      }
      time = end;
    },
    pending: () => jobs.size,
  };
}
