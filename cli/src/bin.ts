#!/usr/bin/env -S npx tsx
/** kage-demo <honest|attack|attacks|status> [--network diana|local] [--yes] [--no-log] */
const cmd = process.argv[2];
const map: Record<string, string> = {
  honest: "./demo-honest.js",
  attack: "./demo-attack.js",
  attacks: "./attacks.js",
  status: "./status.js",
};
if (!cmd || !map[cmd]) {
  process.stderr.write("Usage: kage-demo <honest|attack|attacks|status> [--network diana|local] [--yes] [--no-log]\n");
  process.exit(1);
}
process.argv.splice(2, 1);
await import(map[cmd]!);
export {};
