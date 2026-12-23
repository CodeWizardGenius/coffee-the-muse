// release/ içindeki derlemeyi GitHub Releases'e yükler; kurulu uygulamalar buradan güncellenir. Kullanım: npm run release
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const { version, build } = JSON.parse(readFileSync("package.json", "utf8"));
const { owner, repo } = build.publish[0];
const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8" }).trim();
const stop = (text) => { console.error(text); process.exit(1); };

const exe = `release/muse-admin-setup-${version}.exe`;
const files = [exe, `${exe}.blockmap`, "release/latest.yml"];
for (const f of files) if (!existsSync(f)) stop(`${f} yok. Önce: npm run dist`);
if (!readFileSync("release/latest.yml", "utf8").startsWith(`version: ${version}\n`)) stop("latest.yml başka bir sürüme ait. Önce: npm run dist");

// Etiket, derlenen kodu göstersin
if (run("git", ["status", "--porcelain", "--", "."])) stop("admin klasöründe commit edilmemiş değişiklik var.");
const commit = run("git", ["rev-parse", "HEAD"]);
if (!run("git", ["branch", "-r", "--contains", commit])) stop("Son commit GitHub'a gönderilmemiş. Önce: git push");

console.log(run("gh", ["release", "create", `v${version}`, ...files, "--repo", `${owner}/${repo}`, "--target", commit,
  "--title", `The Muse Yönetim ${version}`, "--notes", `The Muse Yönetim masaüstü uygulaması ${version}`, "--latest"]));
