const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn, spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const runtime = path.join(__dirname, ".runtime");
const pidFile = path.join(runtime, "server.pid");
const logFile = path.join(runtime, "server.log");
const marker = "--sand-managed-server";
const scriptPath = path.resolve(__filename);
process.chdir(root);

function ownerStatus(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return "invalid";
  const command = `try { $p = Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}' -ErrorAction Stop; if ($p) { if ($p.CommandLine) { $p.CommandLine } else { 'SAND_UNREADABLE' } } } catch { exit 1 }`;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { encoding: "utf8", windowsHide: true });
  if (result.error || result.status !== 0) return "unknown";
  const processCommand = result.stdout.trim().toLowerCase();
  if (!processCommand) return "absent";
  if (processCommand === "sand_unreadable") return "unknown";
  return processCommand.includes(scriptPath.toLowerCase()) && processCommand.includes(marker) ? "owned" : "other";
}

function tracked() {
  try { return Number(fs.readFileSync(pidFile, "utf8").trim()); } catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

function portAvailable() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen({ port: 3000, host: "::", exclusive: true }, () => server.close(() => resolve(true)));
  });
}

function prepareDatabase() {
  // Inherited environment variables otherwise override the project's .env.local.
  const inheritedDatabaseUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  require("@next/env").loadEnvConfig(root, true);
  if (!process.env.DATABASE_URL && inheritedDatabaseUrl) process.env.DATABASE_URL = inheritedDatabaseUrl;
  let database;
  try { database = new URL(process.env.DATABASE_URL); } catch { throw new Error("Set a valid DATABASE_URL in .env.local or .env."); }
  if (["localhost", "127.0.0.1"].includes(database.hostname) && database.port === "5435" && database.pathname === "/link_platform_sand") {
    const inspect = spawnSync("docker", ["inspect", "--format", "{{.State.Running}}", "sand-link-postgres"], { encoding: "utf8", windowsHide: true });
    if (inspect.error || inspect.status !== 0) throw new Error("The local sand-link-postgres container is unavailable. Start Docker Desktop and check the container.");
    if (inspect.stdout.trim() !== "true") {
      const start = spawnSync("docker", ["start", "sand-link-postgres"], { encoding: "utf8", windowsHide: true });
      if (start.error || start.status !== 0) throw new Error("Could not start the local SAND PostgreSQL container.");
      console.log("Started the local SAND database container.");
    }
  }
}

async function start() {
  if (!fs.existsSync(path.join(root, "node_modules", "next", "dist", "bin", "next"))) throw new Error("Dependencies are missing. Run npm install first.");
  fs.mkdirSync(runtime, { recursive: true });
  const previous = tracked();
  if (previous !== null) {
    const status = ownerStatus(previous);
    if (status === "owned") { console.log("The SAND-managed server is already running."); return; }
    if (status === "unknown" || status === "invalid") throw new Error("Cannot verify the saved process ID. No process was changed.");
    fs.unlinkSync(pidFile);
  }
  if (!(await portAvailable())) throw new Error("Port 3000 is already in use. Stop the application using it before starting SAND.");
  prepareDatabase();
  let lock;
  try { lock = fs.openSync(pidFile, "wx"); } catch (error) { if (error.code === "EEXIST") throw new Error("Another SAND start is in progress. Try again shortly."); throw error; }
  let child;
  try {
    const log = fs.openSync(logFile, "a");
    try { child = spawn(process.execPath, [scriptPath, "serve", marker], { cwd: root, detached: true, windowsHide: true, stdio: ["ignore", log, log], env: process.env }); } finally { fs.closeSync(log); }
    if (!child.pid) throw new Error("Could not launch the SAND server process.");
    fs.writeFileSync(lock, String(child.pid));
    child.unref();
  } catch (error) { fs.closeSync(lock); fs.unlinkSync(pidFile); throw error; }
  fs.closeSync(lock);
  for (let attempt = 0; attempt < 40; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      const response = await fetch("http://127.0.0.1:3000/login", { signal: AbortSignal.timeout(1500) });
      if (response.ok) { console.log("SAND is running at http://localhost:3000."); return; }
    } catch { /* Wait for the development server to start. */ }
    if (ownerStatus(child.pid) === "absent") break;
  }
  throw new Error(`Server did not become ready. Check ${logFile}. If it is still starting, run stop.bat before retrying.`);
}

function stop() {
  const pid = tracked();
  if (pid === null) { console.log("No SAND-managed server was found. Other processes were left running."); return; }
  const status = ownerStatus(pid);
  if (status === "absent" || status === "other") { fs.unlinkSync(pidFile); console.log("The saved SAND server is no longer running. No other process was stopped."); return; }
  if (status !== "owned") throw new Error("Cannot verify the saved process ID. No process was stopped.");
  const result = spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { encoding: "utf8", windowsHide: true });
  if (result.error || result.status !== 0) throw new Error("Windows could not stop the SAND server process tree.");
  fs.unlinkSync(pidFile);
  console.log("Stopped the SAND-managed development server. The database container remains running.");
}

if (process.platform !== "win32") { console.error("These scripts are intended for Windows."); process.exitCode = 1; }
else if (process.argv[2] === "serve" && process.argv[3] === marker) {
  const child = spawn(process.execPath, [path.join(root, "node_modules", "next", "dist", "bin", "next"), "dev", "-p", "3000"], { cwd: root, stdio: "inherit", env: process.env, windowsHide: true });
  child.on("error", (error) => { console.error(error.message); process.exitCode = 1; });
  child.on("exit", (code) => { process.exitCode = code ?? 1; });
} else if (process.argv[2] === "start") start().catch((error) => { console.error(error.message); process.exitCode = 1; });
else if (process.argv[2] === "stop") { try { stop(); } catch (error) { console.error(error.message); process.exitCode = 1; } }
else { console.error("Usage: start.bat or stop.bat"); process.exitCode = 1; }
