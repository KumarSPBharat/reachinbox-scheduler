/**
 * Writes a CSV of fake leads for load testing:  npm run leads:generate -- 1000
 * Output: ../samples/leads-<N>.csv  (upload it in the Compose screen)
 */
import { mkdirSync, writeFileSync } from "node:fs";

const count = Number(process.argv[2] ?? 1000);
const rows = ["name,email"];
for (let i = 1; i <= count; i++) rows.push(`Lead ${i},lead${i}@example.com`);
mkdirSync("../samples", { recursive: true });
const file = `../samples/leads-${count}.csv`;
writeFileSync(file, rows.join("\n") + "\n");
console.log(`Wrote ${count} leads to ${file}`);
