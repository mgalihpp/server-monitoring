import { execFile as nodeExecFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";
import type {
  MetricDb,
  Pm2LogDoc,
  Pm2LogState,
  Pm2LogStream,
  Pm2ProcessDoc,
} from "./types";

const execFile = promisify(nodeExecFile);

interface Pm2App {
  name?: unknown;
  pm_id?: unknown;
  pid?: unknown;
  pm2_env?: Record<string, unknown>;
  monit?: Record<string, unknown>;
}

interface AppPaths {
  app: string;
  outPath: string;
  errPath: string;
}

interface CollectorOptions {
  serverId: string;
  db: MetricDb;
  processIntervalMs: number;
  logIntervalMs: number;
  maxLinesPerPoll: number;
  pm2Bin: string;
  execFile?: (file: string, args: string[]) => Promise<{ stdout: string }>;
}

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const nullableNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

export function parsePm2List(raw: string): {
  process: Pm2ProcessDoc;
  paths: AppPaths;
}[] {
  const apps = JSON.parse(raw) as unknown;
  if (!Array.isArray(apps))
    throw new Error("pm2 jlist did not return an array");

  return apps.map((value) => {
    const app = (value ?? {}) as Pm2App;
    const env = app.pm2_env ?? {};
    const monit = app.monit ?? {};
    const name = typeof app.name === "string" ? app.name : "unknown";
    const process: Pm2ProcessDoc = {
      app: name,
      pmId: numberOr(app.pm_id, -1),
      pid: nullableNumber(app.pid),
      status: typeof env.status === "string" ? env.status : "unknown",
      restarts: numberOr(env.restart_time, 0),
      uptime: nullableNumber(env.pm_uptime),
      cpu: nullableNumber(monit.cpu),
      mem: nullableNumber(monit.memory),
    };
    return {
      process,
      paths: {
        app: name,
        outPath:
          typeof env.pm_out_log_path === "string" ? env.pm_out_log_path : "",
        errPath:
          typeof env.pm_err_log_path === "string" ? env.pm_err_log_path : "",
      },
    };
  });
}

function readStream(path: string, offset: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const stream = createReadStream(path, { start: offset });
    stream.on("data", (chunk: Buffer | string) =>
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)),
    );
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });
}

function lineKey(app: string, stream: Pm2LogStream) {
  return `${app}:${stream}`;
}

export function createPm2Collector(options: CollectorOptions) {
  const runExec =
    options.execFile ?? (async (file, args) => execFile(file, args));
  const paths = new Map<string, AppPaths>();
  const partials = new Map<string, string>();
  let offsets: Pm2LogState | null = null;
  let processTimer: ReturnType<typeof setInterval> | undefined;
  let logTimer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  let processFailed = false;
  let logFailed = false;

  const report = (kind: "process" | "log", error: unknown) => {
    const failed = kind === "process" ? processFailed : logFailed;
    if (!failed) console.error(`[pm2] ${kind} poll failed:`, error);
    if (kind === "process") processFailed = true;
    else logFailed = true;
  };

  const recover = (kind: "process" | "log") => {
    if (kind === "process" ? processFailed : logFailed) {
      console.log(`[pm2] ${kind} poll recovered`);
    }
    if (kind === "process") processFailed = false;
    else logFailed = false;
  };

  const pollProcesses = async () => {
    try {
      const result = await runExec(options.pm2Bin, ["jlist"]);
      const parsed = parsePm2List(result.stdout);
      const activeApps: string[] = [];
      paths.clear();
      for (const item of parsed) {
        activeApps.push(item.process.app);
        await options.db.upsertPm2Process(item.process);
        if (item.paths.outPath || item.paths.errPath)
          paths.set(item.process.app, item.paths);
      }
      await options.db.removePm2Processes(activeApps);
      recover("process");
    } catch (error) {
      paths.clear();
      report("process", error);
    }
  };

  const pollFile = async (
    app: string,
    stream: Pm2LogStream,
    path: string,
    state: Pm2LogState,
  ) => {
    const key = lineKey(app, stream);
    try {
      const info = await stat(path);
      const previous = state[key];
      const reset =
        !previous || previous.ino !== info.ino || previous.offset > info.size;
      const offset = reset ? 0 : previous.offset;
      if (reset) partials.delete(key);

      const data = await readStream(path, offset);
      if (!data.length) {
        state[key] = { ino: info.ino, offset };
        return;
      }
      const decoded = data.toString("utf8");
      const previousPartial = partials.get(key);
      const content =
        previousPartial && decoded.startsWith(previousPartial)
          ? decoded
          : `${previousPartial ?? ""}${decoded}`;
      const lines = content.split("\n");
      const complete = lines.slice(0, -1);
      const trailing = lines.at(-1) ?? "";
      const selected = complete.slice(0, options.maxLinesPerPoll);
      const bytesConsumed = Buffer.byteLength(
        selected.map((line) => `${line}\n`).join(""),
        "utf8",
      );
      if (selected.length) {
        const now = Date.now();
        const docs: Pm2LogDoc[] = selected.map((message, index) => ({
          app,
          stream,
          ts: new Date(now + index),
          message: message.endsWith("\r") ? message.slice(0, -1) : message,
        }));
        await options.db.insertPm2Logs(docs);
        state[key] = { ino: info.ino, offset: offset + bytesConsumed };
      } else {
        state[key] = { ino: info.ino, offset };
      }
      if (selected.length < complete.length) {
        partials.delete(key);
      } else if (trailing) {
        partials.set(key, trailing);
      } else {
        partials.delete(key);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        delete state[key];
        partials.delete(key);
        return;
      }
      throw error;
    }
  };

  const pollLogs = async () => {
    try {
      offsets ??= await options.db.getPm2LogState();
      for (const item of paths.values()) {
        if (item.outPath)
          await pollFile(item.app, "out", item.outPath, offsets);
        if (item.errPath)
          await pollFile(item.app, "err", item.errPath, offsets);
        await options.db.savePm2LogState(offsets);
      }
      if (!paths.size) await options.db.savePm2LogState(offsets);
      recover("log");
    } catch (error) {
      report("log", error);
    }
  };

  return {
    start() {
      stopped = false;
      void pollProcesses();
      void pollLogs();
      processTimer = setInterval(() => {
        if (!stopped) void pollProcesses();
      }, options.processIntervalMs);
      logTimer = setInterval(() => {
        if (!stopped) void pollLogs();
      }, options.logIntervalMs);
    },
    stop() {
      stopped = true;
      if (processTimer) clearInterval(processTimer);
      if (logTimer) clearInterval(logTimer);
    },
    pollProcesses,
    pollLogs,
  };
}
