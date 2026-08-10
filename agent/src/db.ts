import { randomUUID } from "node:crypto";
import { type Document, MongoClient } from "mongodb";
import type { AgentConfig } from "./config";
import type {
  AlertConfig,
  AlertType,
  MetricDb,
  MetricPayload,
  OsPayload,
  Pm2LogDoc,
  Pm2LogState,
  Pm2ProcessDoc,
} from "./types";

/** Docs stored by the agent; `_id` is the plain string serverId. */
interface ServerDoc extends Document {
  _id: string;
  token: string;
  hostname?: string;
  osInfo?: OsPayload;
  status?: string;
  lastSeenAt?: Date;
}

interface Pm2LogStoredDoc extends Document {
  _id: string;
  serverId: string;
  app: string;
  stream: string;
  ts: Date;
  message: string;
}

interface AlertStoredDoc extends Document {
  _id?: string;
  serverId: string;
  type: string;
  value: number;
  threshold: number;
  status: string;
  notified: boolean;
  createdAt: Date;
}

interface Pm2LogStateStoredDoc extends Document {
  _id: string;
  serverId: string;
  offsets: Pm2LogState;
}

export function createMongoDb(config: AgentConfig): MetricDb {
  const client = new MongoClient(config.mongodbUri);
  const database = () => client.db(config.dbName);
  const col = {
    server: () => database().collection<ServerDoc>(config.collections.server),
    alertConfig: () => database().collection(config.collections.alertConfig),
    metric: () => database().collection(config.collections.metric),
    metricRollup: () => database().collection(config.collections.metricRollup),
    alert: () =>
      database().collection<AlertStoredDoc>(config.collections.alert),
    pm2Process: () => database().collection(config.collections.pm2Process),
    pm2Log: () =>
      database().collection<Pm2LogStoredDoc>(config.collections.pm2Log),
    pm2LogState: () =>
      database().collection<Pm2LogStateStoredDoc>(
        config.collections.pm2LogState,
      ),
  };

  const DEFAULTS: AlertConfig = {
    serverId: config.serverId,
    thresholdCpu: 90,
    thresholdMem: 90,
    thresholdDisk: 90,
    enabled: true,
  };

  return {
    async connect() {
      await client.connect();
    },
    async close() {
      await client.close();
    },
    async registerServer(info: { hostname: string; osInfo: OsPayload }) {
      const res = await col.server().updateOne(
        { _id: config.serverId, token: config.token },
        {
          $set: {
            hostname: info.hostname,
            osInfo: info.osInfo,
            status: "active",
            lastSeenAt: new Date(),
          },
        },
      );
      if (res.matchedCount === 0) {
        throw new Error("server not found or token invalid");
      }
    },
    async insertMetric(doc: { ts: Date; payload: MetricPayload }) {
      await col.metric().insertOne({
        serverId: config.serverId,
        ts: doc.ts,
        payload: doc.payload,
      });
    },
    async insertRollup(doc) {
      await col.metricRollup().insertOne({
        serverId: doc.serverId,
        bucket: doc.bucket,
        startAt: doc.startAt,
        avgCpu: doc.avgCpu,
        avgMem: doc.avgMem,
        avgDisk: doc.avgDisk,
        maxCpu: doc.maxCpu,
        maxMem: doc.maxMem,
        netRx: doc.netRx,
        netTx: doc.netTx,
        payload: doc.payload,
      });
    },
    async fetchAlertConfig(): Promise<AlertConfig> {
      const found = await col
        .alertConfig()
        .findOne({ serverId: config.serverId });
      if (!found) return DEFAULTS;
      return {
        serverId: config.serverId,
        thresholdCpu:
          typeof found.thresholdCpu === "number" ? found.thresholdCpu : 90,
        thresholdMem:
          typeof found.thresholdMem === "number" ? found.thresholdMem : 90,
        thresholdDisk:
          typeof found.thresholdDisk === "number" ? found.thresholdDisk : 90,
        enabled: found.enabled !== false,
      };
    },
    async insertAlert(doc: {
      type: AlertType;
      value: number;
      threshold: number;
    }) {
      await col.alert().insertOne({
        _id: randomUUID(),
        serverId: config.serverId,
        type: doc.type,
        value: doc.value,
        threshold: doc.threshold,
        status: "triggered",
        notified: false,
        createdAt: new Date(),
      });
    },
    async resolveAlert(type: AlertType) {
      await col
        .alert()
        .updateMany(
          { serverId: config.serverId, type, status: "triggered" },
          { $set: { status: "resolved", notified: false } },
        );
    },
    async updateHeartbeat() {
      await col
        .server()
        .updateOne(
          { _id: config.serverId },
          { $set: { lastSeenAt: new Date() } },
        );
    },
    async upsertPm2Process(doc: Pm2ProcessDoc) {
      await col.pm2Process().updateOne(
        { serverId: config.serverId, app: doc.app },
        {
          $set: {
            serverId: config.serverId,
            app: doc.app,
            pmId: doc.pmId,
            pid: doc.pid,
            status: doc.status,
            restarts: doc.restarts,
            uptime: doc.uptime,
            cpu: doc.cpu,
            mem: doc.mem,
            updatedAt: new Date(),
          },
          $setOnInsert: { _id: randomUUID(), createdAt: new Date() },
        },
        { upsert: true },
      );
    },
    async removePm2Processes(activeApps: string[]) {
      await col.pm2Process().deleteMany({
        serverId: config.serverId,
        app: { $nin: activeApps },
      });
    },
    async getPm2LogState(): Promise<Pm2LogState> {
      const found = await col
        .pm2LogState()
        .findOne({ serverId: config.serverId });
      return found &&
        typeof found.offsets === "object" &&
        found.offsets !== null
        ? (found.offsets as Pm2LogState)
        : {};
    },
    async savePm2LogState(offsets: Pm2LogState) {
      await col.pm2LogState().updateOne(
        { serverId: config.serverId },
        {
          $set: { serverId: config.serverId, offsets },
          $setOnInsert: { _id: randomUUID() },
        },
        { upsert: true },
      );
    },
    async insertPm2Logs(docs: Pm2LogDoc[]) {
      if (!docs.length) return;
      await col.pm2Log().insertMany(
        docs.map((doc) => ({
          _id: randomUUID(),
          serverId: config.serverId,
          app: doc.app,
          stream: doc.stream,
          ts: doc.ts,
          message: doc.message,
        })),
      );
    },
  };
}
