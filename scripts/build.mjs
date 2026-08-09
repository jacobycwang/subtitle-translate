import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = path.join(projectRoot, "dist");

function parseEnv(source) {
  return Object.fromEntries(
    source
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => {
        const separator = line.indexOf("=");
        const key = line.slice(0, separator).trim();
        let value = line.slice(separator + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }
        return [key, value];
      }),
  );
}

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
await cp(path.join(projectRoot, "src"), outputDirectory, { recursive: true });
await cp(path.join(projectRoot, "manifest.json"), path.join(outputDirectory, "manifest.json"));
await cp(path.join(projectRoot, "tokens.css"), path.join(outputDirectory, "tokens.css"));

let env = {};
try {
  env = parseEnv(await readFile(path.join(projectRoot, ".env"), "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const buildConfig = {
  geminiApiKey: env.GEMINI_API_KEY || "",
};
await writeFile(
  path.join(outputDirectory, "config.js"),
  `globalThis.BUILD_CONFIG = Object.freeze(${JSON.stringify(buildConfig)});\n`,
  { mode: 0o600 },
);

console.log(`Built unpacked extension at ${outputDirectory}`);

