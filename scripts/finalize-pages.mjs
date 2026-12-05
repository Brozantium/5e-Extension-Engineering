import { readFile, writeFile } from "node:fs/promises";

const repository = process.env.GITHUB_REPOSITORY;
if (!repository) {
  console.log("GITHUB_REPOSITORY is not set; keeping local manifest paths.");
  process.exit(0);
}

const [owner, repo] = repository.split("/");
if (!owner || !repo) throw new Error(`Invalid GITHUB_REPOSITORY value: ${repository}`);

const base = `https://${owner}.github.io/${repo}/`;
const manifestPath = new URL("../dist/manifest.json", import.meta.url);
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
manifest.action = {
  ...manifest.action,
  icon: new URL("icon.svg", base).toString(),
  popover: base,
};
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
console.log(`Finalized Owlbear manifest for ${base}`);
