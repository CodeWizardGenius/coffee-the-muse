// Ana logodan (assets/brand/logo.*) bütün logo ve ikonları üretir: npm run update-logo
// --build: uygulama derlenirken çalışır; ana logo ya da betik son üretimden beri değişmediyse hiçbir şey yapmaz.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BRAND = join(ROOT, "assets/brand"), SCRIPT = join(ROOT, "scripts/render-logo.py"), MARK = join(BRAND, "son-uretim.txt");

const inputs = [...readdirSync(BRAND).filter((f) => /^(logo(-mark)?\.(svg|png|webp|jpe?g)|paylasim-zemini\.jpg)$/i.test(f)).sort().map((f) => join(BRAND, f)), SCRIPT];
const hash = createHash("sha256");
// Git satır sonlarını değiştirebilir: metin dosyalarında \r sayılmaz
for (const f of inputs) hash.update(/\.(py|svg)$/i.test(f) ? readFileSync(f, "utf8").replace(/\r/g, "") : readFileSync(f));
const now = hash.digest("hex");
if (process.argv.includes("--build") && existsSync(MARK) && readFileSync(MARK, "utf8").trim() === now) process.exit(0);

const env = { ...process.env, PYTHONIOENCODING: "utf8" };
const ready = ([cmd, ...args]) => spawnSync(cmd, [...args, "-c", "import PIL"], { env }).status === 0;
const python = [["python"], ["py", "-3"], ["python3"]].find(ready);
if (!python) {
  console.error("HATA: Logo üretimi için Python ve Pillow gerekir. python.org'dan Python'u kurun, sonra: python -m pip install Pillow");
  process.exit(1);
}
const { status } = spawnSync(python[0], [...python.slice(1), SCRIPT], { cwd: ROOT, env, stdio: "inherit" });
if (status !== 0) process.exit(status ?? 1);
writeFileSync(MARK, `${now}\n`);
