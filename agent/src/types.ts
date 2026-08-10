export type Bucket = "1m" | "5m";

export interface CpuPayload {
  /** 0-100 current load */
  usage: number;
  /** load average [1, 5, 15] */
  load: number[];
  /** cpu temperature in °C, null if unavailable */
  temp: number | null;
  /** per-core load percentages */
  perCore: number[];
}

export interface MemoryPayload {
  /** bytes */
  total: number;
  /** bytes */
  used: number;
  usedPercent: number;
  /** total swap bytes */
  swap: number;
  swapUsedPercent: number;
}

export interface DiskPayload {
  fs: string;
  mount: string;
  size: number;
  used: number;
  usePercent: number;
}

export interface NetworkPayload {
  rxBytesPerSec: number;
  txBytesPerSec: number;
  connections: { tcp: number; udp: number };
}

export interface ProcessPayload {
  pid: number;
  name: string;
  cpu: number;
  mem: number;
}

export interface OsPayload {
  hostname: string;
  distro: string;
  release: string;
  arch: string;
  kernel: string;
}

export interface MetricPayload {
  cpu: CpuPayload;
  memory: MemoryPayload;
  disk: DiskPayload[];
  network: NetworkPayload;
  processes: ProcessPayload[];
  uptime: number;
  os: OsPayload;
}

export type AlertType = "cpu" | "memory" | "disk";

export interface AlertConfig {
  serverId: string;
  thresholdCpu: number;
  thresholdMem: number;
  thresholdDisk: number;
  enabled: boolean;
}

export interface RollupDoc {
  serverId: string;
  bucket: Bucket;
  startAt: Date;
  avgCpu: number;
  avgMem: number;
  avgDisk: number;
  maxCpu: number;
  maxMem: number;
  netRx: number;
  netTx: number;
  payload: MetricPayload;
}

export interface Pm2ProcessDoc {
  app: string;
  pmId: number;
  pid: number | null;
  status: string;
  restarts: number;
  uptime: number | null;
  cpu: number | null;
  mem: number | null;
}

export type Pm2LogStream = "out" | "err";

export interface Pm2LogDoc {
  app: string;
  stream: Pm2LogStream;
  ts: Date;
  message: string;
}

export interface Pm2LogOffset {
  ino: number;
  offset: number;
}

export type Pm2LogState = Record<string, Pm2LogOffset>;

/** DB abstraction so rollup/alerts are unit-testable with an in-memory fake. */
export interface MetricDb {
  connect(): Promise<void>;
  close(): Promise<void>;
  registerServer(info: { hostname: string; osInfo: OsPayload }): Promise<void>;
  insertMetric(doc: { ts: Date; payload: MetricPayload }): Promise<void>;
  insertRollup(doc: RollupDoc): Promise<void>;
  fetchAlertConfig(): Promise<AlertConfig>;
  insertAlert(doc: {
    type: AlertType;
    value: number;
    threshold: number;
  }): Promise<void>;
  resolveAlert(type: AlertType): Promise<void>;
  updateHeartbeat(): Promise<void>;
  upsertPm2Process(doc: Pm2ProcessDoc): Promise<void>;
  removePm2Processes(activeApps: string[]): Promise<void>;
  getPm2LogState(): Promise<Pm2LogState>;
  savePm2LogState(offsets: Pm2LogState): Promise<void>;
  insertPm2Logs(docs: Pm2LogDoc[]): Promise<void>;
}
