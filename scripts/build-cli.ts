const out = await Bun.build({
  entrypoints: ["scripts/okane.ts"],
  target: "node",
  format: "esm",
  banner: "#!/usr/bin/env node",
  define: {
    "process.env.OKANE_CLI_NAME": JSON.stringify("node okane.mjs"),
    "process.env.OKANE_CLI_SITE": JSON.stringify("__OKANE_SITE__"),
  },
});
if (!out.success) {
  for (const log of out.logs) console.error(log);
  process.exit(1);
}
await Bun.write(".cli/okane.mjs", await out.outputs[0].text());
