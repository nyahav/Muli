// Moves Muli to a server and looks after it from this computer. Run: npm run server
// Needs MULI_SERVER in .env.local, and usually MULI_SERVER_KEY. See infra/README.md.
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { basename } from "node:path";
import { Readable, type Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";

process.on("uncaughtException", (e) => { console.error(e.message); process.exit(1); }); // a failed step needs no stack trace
const [command = "", ...flags] = process.argv.slice(2);
const env = process.env;
const stop = (why: string): never => { console.error(why); process.exit(1); };
const target = env.MULI_SERVER ?? "";
if (!/^[\w.-]+@[\w.-]+$/.test(target)) stop("Add MULI_SERVER to .env.local, for example MULI_SERVER=ubuntu@1.2.3.4");
const host = target.split("@")[1]!;
// Without a domain: sslip.io turns the server's address into a name, which https needs.
const domain = env.MULI_DOMAIN || (/^\d+(\.\d+){3}$/.test(host) ? `${host.replaceAll(".", "-")}.sslip.io` : host);
const SSH = [...(env.MULI_SERVER_KEY ? ["-i", env.MULI_SERVER_KEY, "-o", "IdentitiesOnly=yes"] : []), ...(env.MULI_SERVER_PORT ? ["-p", env.MULI_SERVER_PORT] : []),
  "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "ServerAliveInterval=15", target];

interface Pipes { input?: Readable; output?: Writable }
/** Runs a program, optionally with data in and out. Fails when it fails. */
async function run(program: string, args: string[], { input, output }: Pipes = {}): Promise<void> {
  const child = spawn(program, args, { stdio: [input ? "pipe" : "ignore", output ? "pipe" : "inherit", "inherit"] });
  const ended = new Promise<number | null>((ok, no) => child.on("error", no).on("close", ok));
  const flow = [input && pipeline(input, child.stdin!), output && pipeline(child.stdout!, output)];
  const [code, ...pipes] = await Promise.allSettled([ended, ...flow]);
  if (code.status === "rejected") throw code.reason;
  if (code.value !== 0) throw new Error(`${program} ${args.at(-1)} failed (${code.value})`);
  for (const p of pipes) if (p.status === "rejected") throw p.reason;
}
const remote = (line: string, pipes?: Pipes) => run("ssh", [...SSH, line], pipes);
async function read(line: string): Promise<string> {
  const parts: Buffer[] = [];
  const { Writable } = await import("node:stream");
  await remote(line, { output: new Writable({ write(c, _, next) { parts.push(c); next(); } }) });
  return Buffer.concat(parts).toString().trim();
}
const healthy = (url: string) => fetch(url, { signal: AbortSignal.timeout(5_000) }).then((r) => r.ok, () => false);

async function images(): Promise<void> {
  const chip = { x86_64: "linux/amd64", aarch64: "linux/arm64" }[await read("uname -m")] ?? stop("Unknown kind of server");
  for (const [name, file] of [["muli-web", "apps/web/Dockerfile"], ["muli-prices", "services/prices/Dockerfile"]])
    await run("docker", ["buildx", "build", "--platform", chip, "--load", "-t", `${name}:latest`, "-f", file!, "."]);
  console.log("Sending the images. The first time takes a few minutes.");
  const save = spawn("docker", ["save", "muli-web:latest", "muli-prices:latest"], { stdio: ["ignore", "pipe", "inherit"] });
  const saved = new Promise<void>((ok, no) => save.on("error", no).on("close", (c) => (c ? no(new Error("docker save failed")) : ok())));
  await Promise.all([saved, remote("gunzip | sudo docker load", { input: save.stdout!.pipe(createGzip({ level: 4 })) })]);
}

/** Small files go through sudo, because /opt/muli belongs to root. */
const put = (from: string, to: string, mode = "600") =>
  remote(`sudo install -m ${mode} /dev/stdin ${to}`, { input: Readable.from([readFileSync(from, "utf8").replaceAll("\r\n", "\n")]) });

async function settings(): Promise<void> {
  const names = ["WA_ACCESS_TOKEN", "WA_PHONE_NUMBER_ID", "WA_APP_SECRET", "WA_VERIFY_TOKEN", "PHONE_HASH_KEY"];
  const lines = names.map((n) => {
    const value = env[n] || stop(`${n} is missing from .env.local`);
    if (/['\r\n]/.test(value)) stop(`${n} has a quote or a line break in it`);
    return `${n}='${value}'`;
  });
  // Over standard input, so no secret shows up in a command line or a log.
  await remote("sudo muli settings", { input: Readable.from([`MULI_DOMAIN=${domain}\n${lines.join("\n")}\n`]) });
}

switch (command) {
  case "setup":
    await remote("sudo bash -s", { input: Readable.from([readFileSync("infra/setup.sh", "utf8").replaceAll("\r\n", "\n")]) });
    console.log("\nNext: npm run server deploy");
    break;
  case "deploy": {
    await put("infra/muli.sh", "/usr/local/bin/muli", "755");
    await put("infra/compose.yml", "/opt/muli/compose.yml");
    await put("infra/Caddyfile", "/opt/muli/Caddyfile", "644");
    await settings();
    await remote("sudo muli remember");
    await images();
    await remote("sudo muli up && sudo docker image prune -f >/dev/null && sudo systemctl enable --now muli-backup.timer muli-prices.timer");
    let ok = false;
    for (let i = 0; i < 24 && !(ok = await healthy(`https://${domain}/api/health`)); i++) await new Promise((r) => setTimeout(r, 5_000));
    if (!ok) stop(`Muli runs on the server, but https://${domain} doesn't answer from here. Are ports 80 and 443 open in Oracle? See infra/README.md.`);
    console.log(`\nMuli is up at https://${domain}`);
    break;
  }
  // Copies this computer's database to the server, over whatever is there.
  case "move-data": {
    if (!flags.includes("--rehearsal") && (await healthy("http://127.0.0.1:3000/api/health")))
      stop("Muli still runs on this computer, so new messages would be left behind. Stop it first, or add --rehearsal to only try.");
    const there = Number(await read("sudo muli accounts"));
    if (there && !flags.includes("--replace")) stop(`The server already has ${there} accounts. Add --replace to overwrite them. The server keeps a backup.`);
    await run("docker", ["compose", "--env-file", ".env.local", "exec", "-T", "db", "sh", "-c", "pg_dump -U muli -Fc muli"], { output: createWriteStream("data/move.dump") });
    try {
      await remote("sudo sh -c 'umask 077; cat > /opt/muli/backups/from-home.dump'", { input: createReadStream("data/move.dump") });
    } finally { rmSync("data/move.dump", { force: true }); }
    await remote("sudo muli restore backups/from-home.dump && sudo rm /opt/muli/backups/from-home.dump");
    break;
  }
  // A backup on the same server is lost with the server, so this one comes home.
  case "backup": {
    const made = (await read("sudo muli backup")).split("\n").at(-1)!;
    const file = `data/server-backups/${basename(made)}`;
    mkdirSync("data/server-backups", { recursive: true });
    await remote(`sudo cat /opt/muli/backups/${basename(made)}`, { output: createWriteStream(`${file}.part`) });
    if (!statSync(`${file}.part`).size) stop("The backup arrived empty");
    renameSync(`${file}.part`, file);
    console.log(`Saved ${file}`);
    break;
  }
  case "status": case "logs": case "prices": case "rollback": await remote(`sudo muli ${command}`); break;
  default: console.log("npm run server setup | deploy | move-data | backup | status | logs | prices | rollback");
}
