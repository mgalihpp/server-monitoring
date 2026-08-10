import { randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { build } from "esbuild";
import { Client } from "ssh2";
import { prisma } from "@/lib/db";

const env = process.env as Record<string, string | undefined>;
const required = [
  "DATABASE_URL",
  "VPS_HOST",
  "VPS_PORT",
  "VPS_USERNAME",
  "VPS_PASSWORD",
  "VPS_NAME",
  "ADMIN_EMAIL",
];
for (const key of required) {
  if (!env[key]) {
    console.error(`Missing required env: ${key}`);
    process.exit(1);
  }
}

const dbName =
  new URL(env.DATABASE_URL!.replace("mongodb+srv://", "mongodb://")).pathname
    .replace(/^\//, "")
    .split("?")[0] || "monitoring";

async function ensureServer() {
  let server = await prisma.server.findFirst({
    where: { name: env.VPS_NAME! },
  });
  if (!server) {
    const admin = await prisma.user.findUnique({
      where: { email: env.ADMIN_EMAIL! },
    });
    if (!admin) {
      console.error(`No user with email ${env.ADMIN_EMAIL}. Sign up first.`);
      process.exit(1);
    }
    server = await prisma.server.create({
      data: {
        id: randomUUID(),
        name: env.VPS_NAME!,
        ipAddress: env.VPS_HOST,
        token: randomBytes(32).toString("hex"),
        userId: admin.id,
      },
    });
  }
  const alertConfig = await prisma.alertConfig.upsert({
    where: { serverId: server.id },
    update: {},
    create: { id: randomUUID(), serverId: server.id },
  });
  return { server, alertConfig };
}

async function buildBundle() {
  await build({
    entryPoints: ["agent/src/index.ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node18",
    outfile: "dist/agent.js",
    logLevel: "silent",
  });
}

const systemdUnit = (nodeBin: string) => `[Unit]
Description=VPSentinel Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=${nodeBin} /opt/vpsentinel/agent.js
WorkingDirectory=/opt/vpsentinel
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
`;

async function main() {
  const { server } = await ensureServer();
  await buildBundle();

  const config = {
    serverId: server.id,
    token: server.token,
    mongodbUri: env.DATABASE_URL,
    dbName,
    collections: {
      server: "server",
      alertConfig: "alert_config",
      metric: "metric",
      metricRollup: "metric_rollup",
      alert: "alert",
      pm2Process: "pm2_process",
      pm2Log: "pm2_log",
      pm2LogState: "pm2_log_state",
    },
    intervalMs: 15_000,
    syncIntervalMs: 300_000,
    heartbeatIntervalMs: 60_000,
    pm2ProcessIntervalMs: 30_000,
    pm2LogIntervalMs: 5_000,
    pm2MaxLinesPerPoll: 200,
    pm2Bin: "pm2",
  };
  writeFileSync("dist/agent-config.json", JSON.stringify(config, null, 2));

  const client = new Client();
  await new Promise<void>((resolve, reject) => {
    client
      .on("ready", () => resolve())
      .on("error", reject)
      .connect({
        host: env.VPS_HOST,
        port: Number(env.VPS_PORT),
        username: env.VPS_USERNAME,
        password: env.VPS_PASSWORD,
      });
  });

  const exec = (command: string): Promise<string> =>
    new Promise((resolve, reject) => {
      client.exec(command, (err, stream) => {
        if (err) return reject(err);
        let out = "";
        stream.on("close", (code: number) => {
          if (code === 0) resolve(out);
          else reject(new Error(`exit ${code}: ${out}`));
        });
        stream.on("data", (d: Buffer) => {
          out += d.toString();
        });
      });
    });

  console.log("Connected. Ensuring node + directories...");
  await exec("mkdir -p /opt/vpsentinel");
  try {
    await exec("command -v node");
  } catch {
    console.log("Node not found, installing via nodesource...");
    await exec(
      "curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs",
    );
  }
  const nodeBin = (await exec("which node")).trim();
  try {
    await exec("command -v pm2");
  } catch {
    console.warn(
      "Warning: pm2 was not found; PM2 monitoring will be unavailable.",
    );
  }

  console.log("Uploading bundle + config...");
  await new Promise<void>((resolve, reject) => {
    client.sftp((err, sftp) => {
      if (err) return reject(err);
      sftp.fastPut("dist/agent.js", "/opt/vpsentinel/agent.js", (putErr) => {
        if (putErr) return reject(putErr);
        sftp.fastPut(
          "dist/agent-config.json",
          "/opt/vpsentinel/config.json",
          (cfgErr) => {
            if (cfgErr) return reject(cfgErr);
            sftp.chmod("/opt/vpsentinel/config.json", 0o600, (chmodErr) => {
              if (chmodErr) return reject(chmodErr);
              resolve();
            });
          },
        );
      });
    });
  });

  console.log("Writing systemd unit + starting service...");
  writeFileSync("dist/vpsentinel-agent.service", systemdUnit(nodeBin));
  await new Promise<void>((resolve, reject) => {
    client.sftp((err, sftp) => {
      if (err) return reject(err);
      sftp.fastPut(
        "dist/vpsentinel-agent.service",
        "/etc/systemd/system/vpsentinel-agent.service",
        (unitErr) => {
          if (unitErr) return reject(unitErr);
          resolve();
        },
      );
    });
  });
  await exec("systemctl daemon-reload");
  await exec(
    "systemctl enable vpsentinel-agent && systemctl restart vpsentinel-agent",
  );
  const status = await exec("systemctl is-active vpsentinel-agent");
  console.log(`Service status: ${status}`);

  client.end();
  console.log(`Deployed. Server id: ${server.id}`);
}

main().catch((err) => {
  console.error("Deploy failed:", err);
  process.exit(1);
});
