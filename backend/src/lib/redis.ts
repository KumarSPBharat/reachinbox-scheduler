import { Redis } from "ioredis";
import { env } from "../config/env.js";

/**
 * Creates a Redis connection.
 * maxRetriesPerRequest: null is REQUIRED by BullMQ: a command must wait for Redis to come back
 * instead of failing, otherwise a short Redis restart would crash workers.
 */
export function createRedisConnection(): Redis {
  return new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
}

// Shared connection for our own commands (rate-limit counters, Slack de-duplication).
export const redis = createRedisConnection();
