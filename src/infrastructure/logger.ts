import pino, { type Logger } from "pino";

export type AppLogger = Logger;

export function createLogger(level: string = "info"): AppLogger {
  return pino({
    level,
    base: { service: "notification-preferences" },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}
