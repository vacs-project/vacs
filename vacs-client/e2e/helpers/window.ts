/**
 * Window state of an app instance as the backend sees it, read through the
 * Tauri window plugin's getters (all allowed by `core:default`). Runs in the
 * page, so it works on an app instance only, in both the tauri-service and
 * the remote config; the remote browser has no __TAURI_INTERNALS__.
 */
export type WindowState = {
    /** Inner size in logical pixels. */
    width: number;
    height: number;
    /** Outer position in physical pixels, the unit the client persists. */
    x: number;
    y: number;
    scaleFactor: number;
    alwaysOnTop: boolean;
    decorated: boolean;
    fullscreen: boolean;
    maximized: boolean;
    title: string;
    /** The viewport in CSS pixels, which shrinks with the webview zoom. */
    innerWidth: number;
    innerHeight: number;
};

export async function windowState(browser: WebdriverIO.Browser): Promise<WindowState> {
    const result = await browser.execute(async () => {
        const invoke = <T>(cmd: string) =>
            window.__TAURI_INTERNALS__.invoke<T>(`plugin:window|${cmd}`, {label: "main"});
        try {
            const [
                scaleFactor,
                size,
                position,
                alwaysOnTop,
                decorated,
                fullscreen,
                maximized,
                title,
            ] = await Promise.all([
                invoke<number>("scale_factor"),
                invoke<{width: number; height: number}>("inner_size"),
                invoke<{x: number; y: number}>("outer_position"),
                invoke<boolean>("is_always_on_top"),
                invoke<boolean>("is_decorated"),
                invoke<boolean>("is_fullscreen"),
                invoke<boolean>("is_maximized"),
                invoke<string>("title"),
            ]);
            return {
                ok: true as const,
                state: {
                    width: Math.round(size.width / scaleFactor),
                    height: Math.round(size.height / scaleFactor),
                    x: position.x,
                    y: position.y,
                    scaleFactor,
                    alwaysOnTop,
                    decorated,
                    fullscreen,
                    maximized,
                    title,
                    innerWidth: window.innerWidth,
                    innerHeight: window.innerHeight,
                },
            };
        } catch (e) {
            return {ok: false as const, error: String(e)};
        }
    });
    if (!result.ok) throw new Error(`Reading the window state failed: ${result.error}`);
    return result.state;
}

// On the macOS runner, whose screen clamps the startup window, the webview stays this much
// shorter than the window until a mini mode round trip.
const MACOS_TITLEBAR_HEIGHT = 32;

/**
 * Waits until the window's inner size is the given logical size. The viewport
 * is checked as well, which is what tells the mini mode's forced zoom 1 apart
 * from a zoomed window of the same outer size.
 */
export async function waitForWindowSize(
    browser: WebdriverIO.Browser,
    width: number,
    height: number,
    what: string,
): Promise<WindowState> {
    let last: WindowState | undefined;
    try {
        await browser.waitUntil(async () => {
            last = await windowState(browser);
            return (
                last.width === width &&
                last.height === height &&
                last.innerWidth === width &&
                (last.innerHeight === height ||
                    (process.platform === "darwin" &&
                        last.decorated &&
                        last.innerHeight === height - MACOS_TITLEBAR_HEIGHT))
            );
        });
    } catch {
        // timeoutMsg is fixed before the first poll, so it cannot name the last state read.
        throw new Error(
            `The window did not become ${width}x${height} ${what}: ${JSON.stringify(last)}`,
        );
    }
    return last!;
}

/** Invokes an app command in the page and throws with its error if it fails. */
export async function invokeCommand<T = unknown>(
    browser: WebdriverIO.Browser,
    command: string,
    args: Record<string, unknown> = {},
): Promise<T> {
    const result = await browser.execute(
        async (cmd: string, cmdArgs: Record<string, unknown>) => {
            try {
                return {
                    ok: true as const,
                    value: await window.__TAURI_INTERNALS__.invoke(cmd, cmdArgs),
                };
            } catch (e) {
                return {ok: false as const, error: String(e)};
            }
        },
        command,
        args,
    );
    if (!result.ok) throw new Error(`${command} failed: ${result.error}`);
    return result.value as T;
}
