import { redis } from "../lib/redis.js";

/**
 * HOURLY RATE LIMIT PER SENDER (safe across many workers / machines)
 * -------------------------------------------------------------------
 * Time is split into clock-hour "windows": window number = floor(epochMs / 1 hour).
 * Each (sender, window) pair has a counter in Redis:  rl:<senderId>:<window>
 *
 * Think of each hour as having `limit` tickets. A job asks for a ticket:
 *   - If the current hour still has tickets -> take one and send now.
 *   - If not -> take a ticket in the FIRST future hour that still has tickets,
 *     and sleep (BullMQ delayed job) until that ticket's time.
 *
 * The whole "look at counter, maybe increment" step runs as ONE Lua script inside Redis.
 * Redis runs scripts one at a time, so two workers can never grab the same last ticket.
 * Nothing is kept in process memory, so restarts and multiple workers are safe.
 */
export const HOUR_MS = 60 * 60 * 1000;

const RESERVE_SCRIPT = `
local prefix = ARGV[1]
local limit = tonumber(ARGV[2])
local window = tonumber(ARGV[3])
local lastWindow = window + tonumber(ARGV[4])
while window <= lastWindow do
  local key = prefix .. window
  local used = tonumber(redis.call('GET', key) or '0')
  if used < limit then
    local ticket = redis.call('INCR', key)
    -- keep the counter until one hour after its window ends, then Redis deletes it
    redis.call('EXPIREAT', key, (window + 2) * 3600)
    return {window, ticket}
  end
  window = window + 1
end
return {-1, 0}
`;

const MAX_LOOKAHEAD_WINDOWS = 24 * 30; // search up to 30 days ahead

export function currentWindow(now = Date.now()): number {
  return Math.floor(now / HOUR_MS);
}

export interface Reservation {
  /** Hour window the ticket belongs to (-1 if nothing free in the next 30 days). */
  window: number;
  /** 1-based ticket number inside that window. */
  ticket: number;
  /** When the job should run: now (current window) or a spread-out time in a future window. */
  runAt: number;
}

export async function reserveHourlySlot(
  senderId: string,
  limit: number,
  now = Date.now(),
): Promise<Reservation> {
  const startWindow = currentWindow(now);
  const [window, ticket] = (await redis.eval(
    RESERVE_SCRIPT,
    0,
    `rl:${senderId}:`,
    String(limit),
    String(startWindow),
    String(MAX_LOOKAHEAD_WINDOWS),
  )) as [number, number];

  if (window === -1) return { window, ticket, runAt: now + HOUR_MS };
  if (window === startWindow) return { window, ticket, runAt: now };

  // Future window: spread tickets evenly across that hour, in ticket order.
  // Ticket 1 runs at the start of the hour, ticket 2 a little later, ... => original order is kept
  // and we avoid 1000 jobs waking up at exactly the same millisecond.
  const spacing = Math.floor(HOUR_MS / limit);
  return { window, ticket, runAt: window * HOUR_MS + (ticket - 1) * spacing };
}

/** How many emails a sender has used in the current hour (for display / debugging). */
export async function getHourlyUsage(senderId: string, now = Date.now()): Promise<number> {
  const value = await redis.get(`rl:${senderId}:${currentWindow(now)}`);
  return Number(value ?? 0);
}
