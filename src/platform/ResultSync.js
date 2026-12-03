// Saving is independent of the result screen and scene lifetime. Successful
// operations are retained so a manual retry only repeats failed operations.
export class ResultSync {
  constructor(tasks, onStatus = () => {}, timeoutMs = 8000) {
    this.tasks = tasks;
    this.onStatus = onStatus;
    this.timeoutMs = timeoutMs;
    this.done = new Set();
    this.pending = null;
  }
  start() {
    if (this.pending) return this.pending;
    this.onStatus('saving');
    this.pending = Promise.all(Object.entries(this.tasks).map(async ([key, task]) => {
      if (this.done.has(key)) return;
      let timer;
      try {
        const value = await Promise.race([
          Promise.resolve().then(task),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), this.timeoutMs); }),
        ]);
        if (value === false || value === null || value?.success === false) throw new Error('not saved');
        this.done.add(key);
      } catch { /* expose retry without blocking replay */ }
      finally { clearTimeout(timer); }
    })).then(() => {
      this.pending = null;
      const complete = this.done.size === Object.keys(this.tasks).length;
      this.onStatus(complete ? 'saved' : 'retry');
      return complete;
    });
    return this.pending;
  }
}
