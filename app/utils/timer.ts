class Timer {
  timeInterval: number = 1000;
  startOffset: number = 0;
  callback: () => void;

  timeout: NodeJS.Timeout;
  expected: number;

  constructor(callback: () => void, timeInterval: number, startOffset:number = 0) {
    this.callback = callback;
    this.timeInterval = timeInterval;
    this.startOffset = startOffset;
  }

  start() {
    this.expected = performance.now() + this.startOffset;
    this.timeout = setTimeout(this.preTick.bind(this), this.startOffset);
  }

  preTick() {
    this.scheduleNext();
  }

  private scheduleNext() {
    // Measure after the callback so its execution time does not add drift.
    this.expected += this.timeInterval;
    this.timeout = setTimeout(this.tick.bind(this), Math.max(1, this.expected - performance.now()));
  }

  stop() {
    clearTimeout(this.timeout);
  }

  tick() {
    this.callback();
    this.scheduleNext();
  }
}

export default Timer;
