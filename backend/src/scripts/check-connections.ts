/**
 * Phase 1 sanity check: can the backend reach PostgreSQL, Redis and Elasticsearch?
 * Run with:  npm run check:connections
 */
import pg from "pg";
import { Redis } from "ioredis";
import { Client as ElasticClient } from "@elastic/elasticsearch";
import { env } from "../config/env.js";

type CheckResult = { name: string; ok: boolean; detail: string };

async function checkPostgres(): Promise<CheckResult> {
  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  try {
    await client.connect();
    const res = await client.query<{ version: string }>("SELECT version()");
    const version = res.rows[0]?.version.split(" ").slice(0, 2).join(" ") ?? "unknown";
    return { name: "PostgreSQL", ok: true, detail: version };
  } catch (err) {
    return { name: "PostgreSQL", ok: false, detail: (err as Error).message };
  } finally {
    await client.end().catch(() => {});
  }
}

async function checkRedis(): Promise<CheckResult> {
  // lazyConnect + maxRetriesPerRequest: fail quickly instead of retrying forever.
  const redis = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
  try {
    await redis.connect();
    const pong = await redis.ping();
    // CONFIG GET returns a flat array: [name, value]
    const [, aof] = (await redis.config("GET", "appendonly")) as string[];
    const [, policy] = (await redis.config("GET", "maxmemory-policy")) as string[];

    const problems: string[] = [];
    if (aof !== "yes") problems.push("appendonly should be 'yes'");
    if (policy !== "noeviction") problems.push("maxmemory-policy should be 'noeviction'");

    return {
      name: "Redis",
      ok: pong === "PONG" && problems.length === 0,
      detail: `ping=${pong}, appendonly=${aof}, maxmemory-policy=${policy}` +
        (problems.length ? ` | PROBLEMS: ${problems.join("; ")}` : ""),
    };
  } catch (err) {
    return { name: "Redis", ok: false, detail: (err as Error).message };
  } finally {
    redis.disconnect();
  }
}

async function checkElasticsearch(): Promise<CheckResult> {
  const es = new ElasticClient({ node: env.ELASTICSEARCH_URL });
  try {
    const info = await es.info();
    const health = await es.cluster.health();
    return {
      name: "Elasticsearch",
      ok: health.status !== "red",
      detail: `version=${info.version.number}, cluster status=${health.status}`,
    };
  } catch (err) {
    return { name: "Elasticsearch", ok: false, detail: (err as Error).message };
  } finally {
    await es.close();
  }
}

async function main() {
  // Run all three checks in parallel; each one catches its own errors.
  const results = await Promise.all([checkPostgres(), checkRedis(), checkElasticsearch()]);

  for (const r of results) {
    console.log(`${r.ok ? "OK  " : "FAIL"}  ${r.name.padEnd(14)} ${r.detail}`);
  }

  const allOk = results.every((r) => r.ok);
  console.log(allOk ? "\nAll services reachable." : "\nSome services failed. See above.");
  process.exit(allOk ? 0 : 1);
}

main();
