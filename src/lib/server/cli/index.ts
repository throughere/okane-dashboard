import bundle from "../../../../.cli/okane.mjs?raw";
import skill from "./skill.md?raw";
import { zip } from "./zip.ts";

const PLACEHOLDER = "__OKANE_SITE__";

export const cliScript = (site: string) => bundle.replaceAll(PLACEHOLDER, site);

export const skillText = (site: string) => skill.replaceAll("{{SITE}}", site);

export const skillZip = (site: string) =>
  zip([
    { name: "okane/SKILL.md", data: skillText(site) },
    { name: "okane/scripts/okane.mjs", data: cliScript(site), mode: 0o755 },
  ]);
