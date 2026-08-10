export type AlertStatus = "triggered" | "resolved";
export type AlertKind = "cpu" | "memory" | "disk" | "offline" | "online";

export interface AlertRow {
  id: string;
  serverId: string;
  type: AlertKind;
  status: AlertStatus;
  value: number;
  threshold: number;
  notified: boolean;
}

export interface ServerRow {
  id: string;
  name: string;
  status: string;
  lastSeenAt: Date | null;
}

export interface InsertAlertDoc {
  id: string;
  serverId: string;
  type: AlertKind;
  status: AlertStatus;
  value: number;
  threshold: number;
  notified: boolean;
}

export type SendMessage = (text: string) => Promise<boolean>;
