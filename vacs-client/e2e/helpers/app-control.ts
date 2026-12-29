import {type ChildProcess, spawn, spawnSync} from "child_process";
import {appendFileSync, existsSync, readdirSync, readFileSync, rmSync} from "fs";
import os from "os";
import path from "path";
import {fileURLToPath} from "url";

/**
 * App-instance lifecycle for the embedded WebDriver.
 *
 * The embedded driver serves WebDriver from inside the app process, so
 * neither the wdio session lifecycle nor @wdio/tauri-service restarts the
 * app between tests: reloadSession() alone would hand out a fresh session
 * id against the same, still-logged-in process. The suite's isolation
 * model is one fresh app process per test, so restartApps() replaces every
 * instance with a new process before re-creating the sessions.
 *
 * Ownership model: instances are always retired with SIGKILL, never
 * gracefully, so no close side effects reach the next process. The cookie
 * store is written on login, so every boot removes it first. Instances
 * spawned by this worker are killed via their child
 * handle; instances handed over by a previous worker are killed via the
 * port:pid ledger every spawn appends to; instances the service spawned at
 * run start are asked for their pid (the e2e-only app_process_id command)
 * and killed with it. afterSession deliberately leaves the last generation
 * running so the next worker's session creation finds a live server;
 * stragglers are reaped from the ledger by onPrepare/onComplete in the
 * launcher. That handover is best-effort: on Windows a worker's exit takes
 * its child processes with it, so the service respawns them before the next
 * worker starts, and beforeSession runs ensureApps() for whatever is still
 * missing. Windows therefore finds handed-over instances by their port, not
 * by the ledger.
 */

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const VACS_ROOT = path.resolve(__dirname, "..", "..", "..");
const BINARY_EXT = process.platform === "win32" ? ".exe" : "";
const APP_BINARY = path.resolve(VACS_ROOT, "target", "debug", `vacs${BINARY_EXT}`);
const PID_FILE = path.resolve(__dirname, "..", ".app-pids");
const E2E_IDENTIFIER = "app.vacs.vacs-client-e2e";

export interface AppInstance {
    name: string;
    port: number;
}

let instances: AppInstance[] = [];
const owned = new Map<string, ChildProcess>();

// The E2E bundle identifier's local data dir; both instances share it. The
// cookie store in it must never survive into a fresh instance: a leaked
// authenticated session would skip the login page and break every spec
// that starts logged out.
const APP_DATA_DIR = (() => {
    switch (process.platform) {
        case "darwin":
            return path.join(os.homedir(), "Library", "Application Support", E2E_IDENTIFIER);
        case "win32":
            return path.join(
                process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"),
                E2E_IDENTIFIER,
            );
        default:
            return path.join(
                process.env.XDG_DATA_HOME ?? path.join(os.homedir(), ".local", "share"),
                E2E_IDENTIFIER,
            );
    }
})();

export function configureInstances(list: AppInstance[]): void {
    instances = list;
}

/** Returns the embedded WebDriver port of a configured instance. */
export function instancePort(name: string): number {
    const instance = instances.find(entry => entry.name === name);
    if (instance === undefined) {
        throw new Error(`Unknown app instance ${name}`);
    }
    return instance.port;
}

/**
 * Kills WebView2 processes left behind by a retired app generation. taskkill's
 * tree walk misses orphaned subtrees, and a lingering browser process keeps
 * the shared user data folder locked, which fails the next generation's
 * webview creation with E_INVALIDARG. Matching on the user data folder in the
 * command line (it contains the E2E bundle identifier) keeps this away from
 * other applications' WebView2 processes. Only call while no owned app
 * instance is running.
 */
function killLingeringWebviews(): void {
    if (process.platform !== "win32") return;
    // Stop-Process returns before the process has released the folder, so
    // the sweep also waits until none of them is listed any more.
    const lingering =
        `Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | ` +
        `Where-Object {$_.CommandLine -like '*${E2E_IDENTIFIER}*'}`;
    spawnSync(
        "powershell",
        [
            "-NoProfile",
            "-Command",
            `${lingering} | ForEach-Object {Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue}; ` +
                `$deadline = (Get-Date).AddSeconds(10); ` +
                `while ((Get-Date) -lt $deadline -and @(${lingering}).Count -gt 0) {Start-Sleep -Milliseconds 100}`,
        ],
        {stdio: "ignore"},
    );
}

/**
 * Force-kills a process and, on Windows, its entire tree. Returns whether
 * anything was killed.
 */
function killTree(pid: number): boolean {
    if (process.platform === "win32") {
        const result = spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
            stdio: "ignore",
        });
        return result.status === 0;
    }
    try {
        process.kill(pid, "SIGKILL");
        return true;
    } catch {
        // already gone
        return false;
    }
}

/**
 * Replaces every configured app instance with a fresh process and
 * re-creates the WebDriver sessions. Call from a spec's beforeEach in
 * place of multiRemoteBrowser.reloadSession(). With `keepPersistedState`
 * the new instances boot on what the old ones left on disk, as after a
 * crash or an update restart.
 */
export async function restartApps({keepPersistedState = false} = {}): Promise<void> {
    await Promise.all(instances.map(instance => retireInstance(instance)));
    // Strictly between all retirements and any respawn, so it can never
    // catch a fresh instance's webview.
    killLingeringWebviews();
    await bootInstances(instances, keepPersistedState);
    await multiRemoteBrowser.reloadSession();
    // The embedded server accepts sessions before the webview finishes
    // navigating to the app page. An execute issued mid-navigation loses its
    // result variable and burns the full 30s script timeout, so wait for the
    // app document (element finds poll safely) before handing control back.
    await Promise.all(
        instances.map(instance =>
            multiRemoteBrowser.getInstance(instance.name).$("#root").waitForExist(),
        ),
    );
}

/**
 * Ensures every configured port has a listening app without touching ones
 * that are already up. For beforeSession in configs that do not use
 * @wdio/tauri-service (no session exists yet, so nothing can be retired).
 */
export async function ensureApps(): Promise<void> {
    const missing: AppInstance[] = [];
    for (const instance of instances) {
        const up = await webdriverReady(instance.port, 1_000).then(
            () => true,
            () => false,
        );
        if (!up) missing.push(instance);
    }
    if (missing.length === 0) return;
    // Only when no instance survived: with a live instance the sweep would
    // kill its webview processes too (they share the user data folder).
    if (missing.length === instances.length) {
        killLingeringWebviews();
    }
    for (const instance of missing) {
        spawnInstance(instance);
        await webdriverReady(instance.port, 60_000);
        if (process.platform === "win32") {
            await webviewProcessUp(15_000);
        }
    }
}

/**
 * Removes persisted app state that must not survive into a test run. The
 * cookie store would otherwise re-authenticate the first generation of app
 * instances against a still-valid server-side session. Launcher-side, from
 * onPrepare, before the service spawns anything.
 */
export function clearPersistedAppState(): void {
    // SecureCookieStore silently restores from the .bak copy whenever the
    // primary file is missing, so deleting only .cookies resurrects the old
    // authenticated store on the next boot.
    rmSync(path.join(APP_DATA_DIR, ".cookies"), {force: true});
    rmSync(path.join(APP_DATA_DIR, ".cookies.bak"), {force: true});
}

// The E2E bundle identifier's config dir, which is where the client writes
// the settings it persists (client.toml). Under the e2e feature nothing reads
// these files back, so they are only ever an assertion target.
const APP_CONFIG_DIR = (() => {
    switch (process.platform) {
        case "darwin":
            return path.join(os.homedir(), "Library", "Application Support", E2E_IDENTIFIER);
        case "win32":
            return path.join(
                process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"),
                E2E_IDENTIFIER,
            );
        default:
            return path.join(
                process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"),
                E2E_IDENTIFIER,
            );
    }
})();

/** The persisted client settings, or undefined while the file does not exist. */
export function readPersistedClientSettings(): string | undefined {
    const file = path.join(APP_CONFIG_DIR, "client.toml");
    return existsSync(file) ? readFileSync(file, "utf-8") : undefined;
}

/**
 * The plain key/value pairs of one table of the persisted client settings
 * (e.g. "client.mini_mode.position"), with values as written (strings keep
 * their quotes). Undefined while the file or the table does not exist. Only
 * understands the `[table]` and `key = value` lines the client writes.
 */
export function readPersistedClientTable(table: string): Record<string, string> | undefined {
    const settings = readPersistedClientSettings();
    if (settings === undefined) return undefined;
    let current: string | undefined;
    let entries: Record<string, string> | undefined;
    for (const raw of settings.split("\n")) {
        const line = raw.trim();
        const header = /^\[([^\]]+)\]$/.exec(line);
        if (header !== null) {
            current = header[1];
            if (current === table) entries = {};
            continue;
        }
        const pair = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
        if (pair !== null && current === table && entries !== undefined) {
            entries[pair[1]] = pair[2];
        }
    }
    return entries;
}

/** Drops the persisted client settings, so a spec starts from a known file. */
export function clearPersistedClientSettings(): void {
    rmSync(path.join(APP_CONFIG_DIR, "client.toml"), {force: true});
}

// Tauri's log dir is the data dir's `logs` everywhere except macOS.
const APP_LOG_DIR =
    process.platform === "darwin"
        ? path.join(os.homedir(), "Library", "Logs", E2E_IDENTIFIER)
        : path.join(APP_DATA_DIR, "logs");

const LOG_TIMESTAMP = /^\[(\d{4})-(\d{2})-(\d{2})\]\[(\d{2}):(\d{2}):(\d{2})\]/;

/**
 * Removes the log directory of the E2E bundle identifier. Every instance logs
 * into one file there, and e2e builds never rotate it (rotation at plugin init
 * races between instances booting in parallel), so without this it would grow
 * across runs. Launcher-side, from onPrepare, before the service spawns
 * anything.
 */
export function clearAppLogs(): void {
    rmSync(APP_LOG_DIR, {force: true, recursive: true});
}

/**
 * Returns the app log lines of every instance containing `needle` that were
 * written at or after `since`, to the second. Archives are read too, because
 * rotation can move a fresh line out of the current file mid-test.
 */
export function appLogLinesSince(since: Date, needle: string): string[] {
    if (!existsSync(APP_LOG_DIR)) return [];
    const cutoff = Math.floor(since.getTime() / 1000) * 1000;
    const matches: string[] = [];
    for (const file of readdirSync(APP_LOG_DIR)) {
        if (!file.endsWith(".log")) continue;
        let writtenAt = Number.NEGATIVE_INFINITY;
        for (const line of readFileSync(path.join(APP_LOG_DIR, file), "utf-8").split("\n")) {
            const stamp = LOG_TIMESTAMP.exec(line);
            if (stamp !== null) {
                const [, y, mo, d, h, mi, s] = stamp.map(Number);
                writtenAt = new Date(y, mo - 1, d, h, mi, s).getTime();
            }
            if (writtenAt >= cutoff && line.includes(needle)) matches.push(line);
        }
    }
    return matches;
}

/** Kills every pid recorded in the pid file. Launcher-side (onPrepare/onComplete). */
export function reapRecordedApps(): void {
    if (existsSync(PID_FILE)) {
        if (process.platform !== "win32") {
            for (const pid of recordedPids()) {
                killTree(pid);
            }
        }
        rmSync(PID_FILE, {force: true});
    }
    if (process.platform === "win32") {
        for (const instance of instances) {
            killPortOwner(instance.port);
        }
    }
    killLingeringWebviews();
}

async function retireInstance(instance: AppInstance): Promise<void> {
    const proc = owned.get(instance.name);
    // A spec that quit the app gracefully left an exited child, whose exit
    // event has already fired and would never resolve the wait below.
    if (proc !== undefined && (proc.exitCode !== null || proc.signalCode !== null)) {
        owned.delete(instance.name);
    } else if (proc !== undefined) {
        const exited = new Promise<void>(resolve => proc.once("exit", () => resolve()));
        if (proc.pid !== undefined) {
            killTree(proc.pid);
        } else {
            proc.kill("SIGKILL");
        }
        await exited;
        owned.delete(instance.name);
    } else if (process.platform !== "win32") {
        await retireAdopted(instance);
    }
    if (process.platform === "win32") killPortOwner(instance.port);
}

// Windows reuses pids quickly, so a stale ledger entry can name the running
// vacs-server or the worker itself. The port identifies the app reliably, also
// when the service respawned it with a webview too broken to report its pid.
function killPortOwner(port: number): void {
    const result = spawnSync(
        "powershell",
        [
            "-NoProfile",
            "-Command",
            `(Get-NetTCPConnection -LocalPort ${port} -State Listen ` +
                `-ErrorAction SilentlyContinue).OwningProcess`,
        ],
        {encoding: "utf-8"},
    );
    for (const pid of result.stdout?.split(/\s+/).map(Number) ?? []) {
        if (pid > 0) killTree(pid);
    }
}

/**
 * Boots instances in parallel, except on Windows: concurrent WebView2
 * environment creation against the shared user data folder fails
 * intermittently with E_INVALIDARG, so instances boot one at a time and
 * each webview must exist (its browser process is running) before the next
 * spawn. The embedded server accepts connections before the webview is
 * created, so webdriverReady alone does not order the environment
 * creations.
 */
async function bootInstances(list: AppInstance[], keepPersistedState: boolean): Promise<void> {
    if (process.platform === "win32") {
        for (const instance of list) {
            await bootInstance(instance, keepPersistedState);
            await webviewProcessUp(15_000);
        }
    } else {
        await Promise.all(list.map(instance => bootInstance(instance, keepPersistedState)));
    }
}

async function bootInstance(instance: AppInstance, keepPersistedState: boolean): Promise<void> {
    await portClosed(instance.port, 15_000);
    // A login anywhere has persisted session cookies, which must not reach a
    // test that starts logged out.
    if (!keepPersistedState) clearPersistedAppState();
    spawnInstance(instance);
    await webdriverReady(instance.port, 60_000);
}

/** Waits until at least one E2E WebView2 browser process is running. */
async function webviewProcessUp(timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const result = spawnSync(
            "powershell",
            [
                "-NoProfile",
                "-Command",
                `@(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | ` +
                    `Where-Object {$_.CommandLine -like '*${E2E_IDENTIFIER}*'}).Count`,
            ],
            {encoding: "utf-8"},
        );
        if (Number(result.stdout?.trim()) > 0) return;
        await new Promise(r => setTimeout(r, 250));
    }
    throw new Error(`No E2E WebView2 process appeared within ${timeoutMs}ms`);
}

async function retireAdopted(instance: AppInstance): Promise<void> {
    // A previous worker's instance is in the ledger and possibly
    // authenticated: SIGKILL so nothing gets persisted. Stale entries for
    // long-dead generations are killed along the way (ESRCH is ignored).
    let killedFromLedger = false;
    for (const pid of recordedPids(instance.port)) {
        killedFromLedger = killTree(pid) || killedFromLedger;
    }
    if (killedFromLedger) return;

    // Not in the ledger: spawned by the service at run start. Ask the app
    // for its pid and SIGKILL it; a graceful close would persist whatever
    // session state it happens to hold.
    try {
        const client = multiRemoteBrowser.getInstance(instance.name);
        const pid = await client.execute(() =>
            (
                window as never as {
                    __TAURI_INTERNALS__: {invoke: (cmd: string) => Promise<number>};
                }
            ).__TAURI_INTERNALS__.invoke("app_process_id"),
        );
        killTree(pid);
    } catch {
        // no live session to ask; if the port stays open, portClosed() in
        // the caller surfaces it
    }
}

function recordedPids(port?: number): number[] {
    if (!existsSync(PID_FILE)) return [];
    const pids: number[] = [];
    for (const line of readFileSync(PID_FILE, "utf-8").split("\n")) {
        const [portPart, pidPart] = line.trim().split(":");
        const pid = Number(pidPart);
        if (!Number.isInteger(pid) || pid <= 0) continue;
        if (port !== undefined && Number(portPart) !== port) continue;
        pids.push(pid);
    }
    return pids;
}

function spawnInstance(instance: AppInstance): void {
    const proc = spawn(APP_BINARY, [], {
        env: {...process.env, TAURI_WEBDRIVER_PORT: String(instance.port)},
        stdio: ["ignore", process.stdout, process.stderr],
    });
    owned.set(instance.name, proc);
    if (proc.pid !== undefined) {
        appendFileSync(PID_FILE, `${instance.port}:${proc.pid}\n`);
    }
}

async function webdriverReady(port: number, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const res = await fetch(`http://127.0.0.1:${port}/status`, {
                signal: AbortSignal.timeout(1_000),
            });
            if (res.ok) return;
        } catch {
            // not up yet
        }
        await new Promise(r => setTimeout(r, 100));
    }
    throw new Error(`Embedded webdriver on port ${port} not ready within ${timeoutMs}ms`);
}

async function portClosed(port: number, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            await fetch(`http://127.0.0.1:${port}/status`, {signal: AbortSignal.timeout(500)});
        } catch {
            return;
        }
        await new Promise(r => setTimeout(r, 100));
    }
    throw new Error(`Port ${port} still open ${timeoutMs}ms after app termination`);
}
