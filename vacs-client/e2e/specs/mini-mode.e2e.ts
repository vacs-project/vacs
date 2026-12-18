import {
    clearPersistedClientSettings,
    instancePort,
    readPersistedClientTable,
    restartApps,
} from "../helpers/app-control.ts";
import {
    authenticate,
    loginAndConnect,
    loginAndConnectAs,
    resetMockState,
    seedController,
} from "../helpers/auth.ts";
import {
    click,
    getClient,
    leaveAndReenterMiniMode,
    mainModeIndicator,
    miniMode,
    miniModeButtons,
    miniModeIndicator,
    miniModeSlot,
    pressAndRelease,
    selectOption,
    tauriApi,
    waitForCallColor,
    waitForEmptyMiniModeSlot,
    waitForMiniModeSlot,
} from "../helpers/browser.ts";
import {type ServerMessage, SignalingTestClient} from "../helpers/signaling-client.ts";
import {
    invokeCommand,
    waitForWindowSize,
    windowState,
    type WindowState,
} from "../helpers/window.ts";

const APP_CID = "10000004";
// Positionless raw clients, so every call label is the caller's CID.
const CALLER_CID = "10000005";
const SECOND_CALLER_CID = "10000006";
// Has a datafeed controller, which the position select test turns ambiguous.
const POSITIONED_CID = "10000001";
const POSITION = "LOVV_E_CTR";

type Layout = "IndicatorLeft" | "IndicatorRight" | "IndicatorOnly";
const LAYOUT_SIZE: Record<Layout, [number, number]> = {
    IndicatorLeft: [328, 48],
    IndicatorRight: [328, 48],
    IndicatorOnly: [48, 48],
};

// Logical, near the origin: bare Xvfb has no window manager to keep a window
// on screen, and the client refuses positions off every monitor.
const MINI_POSITION = {x: 40, y: 32};

// GTK reports always-on-top only once the window manager confirmed it, and
// the Linux runs (Xvfb, CI) have no window manager.
const ALWAYS_ON_TOP_OBSERVABLE = process.platform !== "linux";

const SETTINGS_BUTTON = '//button[.//img[@alt="Settings"]]';
const LAYOUT_SELECT = 'select[name="mini-mode-layout"]';

async function enterMiniMode(app: WebdriverIO.Browser, layout: Layout = "IndicatorLeft") {
    await click(app, mainModeIndicator(app));
    await miniMode(app).waitForDisplayed({timeoutMsg: "The mini mode layout did not show"});
    // The window is resized last, so every other window change is done by now.
    return waitForWindowSize(app, ...LAYOUT_SIZE[layout], "on entering the mini mode");
}

async function leaveMiniMode(app: WebdriverIO.Browser): Promise<void> {
    await pressAndRelease(app, miniModeIndicator(app));
    // The layout only goes once the backend has restored the window.
    await miniMode(app).waitForExist({
        reverse: true,
        timeoutMsg: "The mini mode layout did not go away",
    });
    await mainModeIndicator(app).waitForDisplayed({timeoutMsg: "The main layout did not return"});
}

async function setLayout(app: WebdriverIO.Browser, layout: Layout): Promise<void> {
    await click(app, app.$(SETTINGS_BUTTON));
    const advanced = app.$('//button[./p[text()="Advanced"]]');
    await advanced.waitForDisplayed();
    await click(app, advanced);
    await app.$(LAYOUT_SELECT).waitForDisplayed();
    await selectOption(app, LAYOUT_SELECT, layout);
    // The select changes before the backend stored anything, so ask the backend.
    await app.waitUntil(
        async () =>
            (await invokeCommand<{layout: Layout}>(app, "app_get_mini_mode_config")).layout ===
            layout,
        {timeoutMsg: `The backend did not store the ${layout} layout`},
    );
    await click(app, app.$(SETTINGS_BUTTON));
    await app.$('//p[text()="Settings"]').waitForDisplayed({reverse: true});
}

/** Waits until a persisted table has the given entries and returns all of them. */
async function waitForPersisted(
    app: WebdriverIO.Browser,
    table: string,
    expected: Record<string, string | number>,
): Promise<Record<string, string>> {
    let entries: Record<string, string> | undefined;
    const matches = () =>
        entries !== undefined &&
        Object.entries(expected).every(([key, value]) => entries![key] === String(value));
    try {
        await app.waitUntil(async () => {
            entries = readPersistedClientTable(table);
            return matches();
        });
    } catch {
        // timeoutMsg is fixed before the first poll, so it cannot name the last value read.
        throw new Error(
            `client.toml [${table}] did not become ${JSON.stringify(expected)}: ${JSON.stringify(entries)}`,
        );
    }
    return entries!;
}

/** The content size the client persists for a window, in physical pixels. */
function physicalSize(state: WindowState): {width: number; height: number} {
    return {
        width: Math.round(state.width * state.scaleFactor),
        height: Math.round(state.height * state.scaleFactor),
    };
}

// The macOS runner's screen is shorter than the default window, so macOS clamps
// any resize while the startup window keeps an inner size its webview lacks.
async function fitWindowToScreen(app: WebdriverIO.Browser): Promise<void> {
    if (process.platform !== "darwin") return;
    await app.execute(() =>
        window.__TAURI_INTERNALS__.invoke("plugin:window|set_size", {
            label: "main",
            value: {Logical: {width: 1000, height: 600}},
        }),
    );
    await waitForWindowSize(app, 1000, 600, "after fitting it to the screen");
}

async function moveWindow(app: WebdriverIO.Browser, x: number, y: number): Promise<void> {
    const rect = await app.getWindowRect();
    await app.setWindowRect(x, y, rect.width, rect.height);
    await app.waitUntil(
        async () => {
            const moved = await app.getWindowRect();
            return moved.x === x && moved.y === y;
        },
        {timeoutMsg: `The window did not move to ${x},${y}`},
    );
}

// The backend emits this event when the bound key is pressed; the harness
// cannot press a global key, so it emits the event itself.
async function pressToggleKey(times = 1): Promise<void> {
    await tauriApi("clientA").execute(async (_tauri, times: number) => {
        const emit = window.__TAURI__?.event?.emit;
        if (emit === undefined) {
            throw new Error("Global Tauri event API unavailable");
        }
        for (let i = 0; i < times; i++) {
            await emit("app:toggle-mini-mode", null);
        }
    }, times);
}

async function settle(): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, 1000));
}

const joinedByApp = (callId: string) => (msg: ServerMessage) =>
    msg.type === "callUpdate" &&
    msg.callId === callId &&
    msg.joinedParticipants?.[APP_CID] !== undefined;

const endedOrCancelled = (callId: string) => (msg: ServerMessage) =>
    (msg.type === "callEnd" || msg.type === "callCancelled") && msg.callId === callId;

describe("Mini mode", function () {
    // Several window round trips plus the app boot; set on the suite, since a
    // per-test timeout is ignored.
    this.timeout(120_000);

    let peers: SignalingTestClient[] = [];

    beforeEach(async () => {
        await resetMockState();
        await restartApps();
        // After the restart, so no dying instance of the previous generation
        // can write its settings back into the file the assertions read.
        clearPersistedClientSettings();
        await fitWindowToScreen(getClient("clientA"));

        await loginAndConnect(getClient("clientA"), APP_CID);
    });

    afterEach(() => {
        for (const peer of peers) {
            peer.disconnect();
        }
        peers = [];
    });

    async function connectPeers(...cids: string[]): Promise<SignalingTestClient[]> {
        const connected = await Promise.all(cids.map(cid => SignalingTestClient.connect(cid)));
        peers.push(...connected);
        return connected;
    }

    it("should shrink into an undecorated on-top mini window and restore the window on leaving", async () => {
        const app = getClient("clientA");
        const clockMode = await invokeCommand<string>(app, "app_get_clock_mode");
        const before = await windowState(app);

        const mini = await enterMiniMode(app);
        let state: WindowState | undefined;
        try {
            await app.waitUntil(async () => {
                state = await windowState(app);
                return (
                    state.title === "vacs - mini mode" &&
                    (state.alwaysOnTop || !ALWAYS_ON_TOP_OBSERVABLE) &&
                    !state.decorated
                );
            });
        } catch {
            throw new Error(
                `The mini window is not titled, on top and undecorated: ${JSON.stringify(state)}`,
            );
        }
        if (await mainModeIndicator(app).isExisting()) {
            throw new Error("The main layout is still rendered in mini mode");
        }
        if (mini.x !== before.x || mini.y !== before.y) {
            throw new Error(
                `Without a remembered position the mini window moved: ${JSON.stringify(mini)}`,
            );
        }

        await leaveMiniMode(app);
        await waitForWindowSize(app, before.width, before.height, "on leaving the mini mode");
        const after = await windowState(app);
        for (const key of ["x", "y", "alwaysOnTop", "decorated", "title", "fullscreen"] as const) {
            if (after[key] !== before[key]) {
                throw new Error(
                    `Leaving did not restore ${key}: ${JSON.stringify(before[key])} became ${JSON.stringify(after[key])}`,
                );
            }
        }

        // The indicator sits inside the clock, whose own click cycles the clock mode.
        const clockModeAfter = await invokeCommand<string>(app, "app_get_clock_mode");
        if (clockModeAfter !== clockMode) {
            throw new Error(`Entering the mini mode changed the clock mode to ${clockModeAfter}`);
        }
    });

    it("should keep always on top and the plain title across settings and mini mode", async () => {
        const app = getClient("clientA");
        const alwaysOnTopButton = () => app.$('//button[.//p[contains(., "Always")]]');
        const isBlue = async () =>
            /blue/.test((await alwaysOnTopButton().getAttribute("class")) ?? "");

        await click(app, app.$(SETTINGS_BUTTON));
        await alwaysOnTopButton().waitForDisplayed();
        await click(app, alwaysOnTopButton());
        await app.waitUntil(isBlue, {timeoutMsg: "Always on Top did not turn on"});
        await click(app, app.$(SETTINGS_BUTTON));
        await app.$('//p[text()="Settings"]').waitForDisplayed({reverse: true});

        await click(app, app.$(SETTINGS_BUTTON));
        await alwaysOnTopButton().waitForDisplayed();
        await app.waitUntil(isBlue, {timeoutMsg: "Reopened settings show Always on Top off"});
        await click(app, app.$(SETTINGS_BUTTON));
        await app.$('//p[text()="Settings"]').waitForDisplayed({reverse: true});

        const before = await windowState(app);
        if (before.title !== "vacs" || (ALWAYS_ON_TOP_OBSERVABLE && !before.alwaysOnTop)) {
            throw new Error(`Always on Top did not apply: ${JSON.stringify(before)}`);
        }

        await enterMiniMode(app);
        await leaveMiniMode(app);
        await waitForWindowSize(app, before.width, before.height, "on leaving the mini mode");
        const after = await windowState(app);
        if (after.title !== "vacs" || (ALWAYS_ON_TOP_OBSERVABLE && !after.alwaysOnTop)) {
            throw new Error(`Leaving mini mode lost Always on Top: ${JSON.stringify(after)}`);
        }
    });

    it("should switch to and from mini mode on the toggle keybind event", async () => {
        const app = getClient("clientA");
        const before = await windowState(app);

        await pressToggleKey();
        await miniMode(app).waitForDisplayed({
            timeoutMsg: "The toggle key did not enter mini mode",
        });
        await waitForWindowSize(app, ...LAYOUT_SIZE.IndicatorLeft, "on entering with the key");

        await pressToggleKey();
        await miniMode(app).waitForExist({
            reverse: true,
            timeoutMsg: "The toggle key did not leave mini mode",
        });
        await mainModeIndicator(app).waitForDisplayed({
            timeoutMsg: "The main layout did not return",
        });
        await waitForWindowSize(app, before.width, before.height, "on leaving with the key");
    });

    it("should end in the main window when the toggle key is pressed twice in quick succession", async () => {
        const app = getClient("clientA");
        const before = await windowState(app);

        await pressToggleKey(2);
        await settle();

        if (await miniMode(app).isExisting()) {
            throw new Error("The mini mode layout is rendered after two toggles");
        }
        await waitForWindowSize(app, before.width, before.height, "after two quick toggles");
    });

    it("should accept an incoming call from the mini window and end it there", async () => {
        const app = getClient("clientA");
        const [caller] = await connectPeers(CALLER_CID);
        await enterMiniMode(app);
        await waitForEmptyMiniModeSlot(app, 0);

        const callId = caller.invite(APP_CID);
        await waitForMiniModeSlot(app, 0, CALLER_CID);
        await waitForEmptyMiniModeSlot(app, 1);

        // Raw clients never answer the SDP, so the app drops an accepted call
        // at its 15s establishment timeout; everything below fits inside that.
        await click(app, miniModeSlot(app, 0));
        await caller.waitForMessage(joinedByApp(callId));
        await waitForCallColor(app, miniModeSlot(app, 0), {active: true});

        await click(app, miniModeSlot(app, 0));
        await caller.waitForMessage(msg => msg.type === "callEnd" && msg.callId === callId);
        await waitForEmptyMiniModeSlot(app, 0);
        await miniMode(app).waitForDisplayed({timeoutMsg: "Ending the call left the mini mode"});
    });

    it("should swap the active call for the queued one from the second mini slot", async () => {
        const app = getClient("clientA");
        const settings = await invokeCommand<{endActiveCallOnAccept: boolean}>(
            app,
            "app_get_call_config",
        );
        if (!settings.endActiveCallOnAccept) {
            throw new Error("End active call on accept is off by default");
        }
        const [caller, secondCaller] = await connectPeers(CALLER_CID, SECOND_CALLER_CID);
        await enterMiniMode(app);

        const callId = caller.invite(APP_CID);
        await waitForMiniModeSlot(app, 0, CALLER_CID);
        await click(app, miniModeSlot(app, 0));
        await caller.waitForMessage(joinedByApp(callId));
        await waitForCallColor(app, miniModeSlot(app, 0), {active: true});

        const secondCallId = secondCaller.invite(APP_CID);
        await waitForMiniModeSlot(app, 1, SECOND_CALLER_CID);
        await waitForMiniModeSlot(app, 0, CALLER_CID);

        await click(app, miniModeSlot(app, 1));
        await caller.waitForMessage(endedOrCancelled(callId));
        await secondCaller.waitForMessage(joinedByApp(secondCallId));
        await waitForMiniModeSlot(app, 0, SECOND_CALLER_CID);
        await waitForCallColor(app, miniModeSlot(app, 0), {active: true});
        await waitForEmptyMiniModeSlot(app, 1);
    });

    it("should size the mini window and arrange it after the configured layout", async () => {
        const app = getClient("clientA");

        await setLayout(app, "IndicatorOnly");
        await waitForPersisted(app, "client.mini_mode", {layout: '"IndicatorOnly"'});
        await enterMiniMode(app, "IndicatorOnly");
        if (
            (await miniModeButtons(app).length) !== 0 ||
            (await miniModeSlot(app, 0).isExisting())
        ) {
            throw new Error("The IndicatorOnly layout shows call queue slots");
        }
        await leaveMiniMode(app);

        await setLayout(app, "IndicatorRight");
        await waitForPersisted(app, "client.mini_mode", {layout: '"IndicatorRight"'});
        await enterMiniMode(app, "IndicatorRight");
        // flex-row-reverse leaves the DOM order alone, so compare where they render.
        const indicator = await miniModeIndicator(app).getLocation();
        const firstSlot = await miniModeSlot(app, 0).getLocation();
        if (indicator.x <= firstSlot.x) {
            throw new Error(
                `The indicator is not right of the slots: indicator at ${indicator.x}, slot 0 at ${firstSlot.x}`,
            );
        }
    });

    it("should remember the mini window position across leaving, a settings change and re-entering", async () => {
        const app = getClient("clientA");
        const before = await windowState(app);

        await enterMiniMode(app);
        await moveWindow(app, MINI_POSITION.x, MINI_POSITION.y);
        const scale = (await windowState(app)).scaleFactor;
        const physical = {
            x: Math.round(MINI_POSITION.x * scale),
            y: Math.round(MINI_POSITION.y * scale),
        };

        await leaveMiniMode(app);
        await waitForPersisted(app, "client.mini_mode.position", physical);
        const restored = await windowState(app);
        if (restored.x !== before.x || restored.y !== before.y) {
            throw new Error(
                `The main window did not return to ${before.x},${before.y}: ${restored.x},${restored.y}`,
            );
        }

        // The frontend does not know the mini position, so a settings write must keep it.
        await setLayout(app, "IndicatorRight");
        await waitForPersisted(app, "client.mini_mode", {layout: '"IndicatorRight"'});
        await waitForPersisted(app, "client.mini_mode.position", physical);

        await enterMiniMode(app, "IndicatorRight");
        const rect = await app.getWindowRect();
        if (rect.x !== MINI_POSITION.x || rect.y !== MINI_POSITION.y) {
            throw new Error(
                `The mini window did not return to ${MINI_POSITION.x},${MINI_POSITION.y}: ${rect.x},${rect.y}`,
            );
        }
    });

    it("should persist the main window size on entering and restore the zoom on leaving", async () => {
        const app = getClient("clientA");
        const unzoomed = await windowState(app);

        await invokeCommand(app, "app_change_zoom_level", {change: "increase"});
        await app.waitUntil(async () => (await windowState(app)).innerWidth < unzoomed.innerWidth, {
            timeoutMsg: "The zoom step did not shrink the viewport",
        });
        const zoomed = await windowState(app);

        // waitForWindowSize checks the viewport too, so this asserts zoom 1.
        await enterMiniMode(app);
        await waitForPersisted(app, "client.size", physicalSize(zoomed));

        await leaveMiniMode(app);
        await app.waitUntil(async () => (await windowState(app)).innerWidth === zoomed.innerWidth, {
            timeoutMsg: "Leaving the mini mode did not restore the zoomed viewport",
        });
        await waitForPersisted(app, "client.size", physicalSize(zoomed));
    });

    it("should come back as the main window after a reload in mini mode", async () => {
        const app = getClient("clientA");
        const before = await windowState(app);

        await enterMiniMode(app);
        await waitForPersisted(app, "client.size", physicalSize(before));
        await moveWindow(app, MINI_POSITION.x, MINI_POSITION.y);
        const scale = (await windowState(app)).scaleFactor;

        await app.refresh();
        // The driver's refresh returns before the page navigates, and a script
        // run mid-navigation loses its result; element finds poll safely. The
        // old document had no main layout.
        await mainModeIndicator(app).waitForDisplayed({
            timeoutMsg: "The main layout did not show after the reload",
        });
        await waitForWindowSize(app, before.width, before.height, "after the reload");
        const after = await windowState(app);
        if (
            !after.decorated ||
            after.title !== "vacs" ||
            (ALWAYS_ON_TOP_OBSERVABLE && after.alwaysOnTop) ||
            after.x !== before.x ||
            after.y !== before.y
        ) {
            throw new Error(`The reload did not restore the main window: ${JSON.stringify(after)}`);
        }
        if (await miniMode(app).isExisting()) {
            throw new Error("The mini mode layout is still rendered after the reload");
        }
        await waitForPersisted(app, "client.size", physicalSize(before));
        await waitForPersisted(app, "client.mini_mode.position", {
            x: Math.round(MINI_POSITION.x * scale),
            y: Math.round(MINI_POSITION.y * scale),
        });

        await enterMiniMode(app);
        const rect = await app.getWindowRect();
        if (rect.x !== MINI_POSITION.x || rect.y !== MINI_POSITION.y) {
            throw new Error(`Re-entering did not open at the mini position: ${rect.x},${rect.y}`);
        }
    });

    it("should ignore a request to enter mini mode while already in it", async () => {
        const app = getClient("clientA");
        const before = await windowState(app);
        const scale = before.scaleFactor;
        const savedSize = physicalSize(before);
        const savedPosition = {
            x: Math.round(MINI_POSITION.x * scale),
            y: Math.round(MINI_POSITION.y * scale),
        };

        await enterMiniMode(app);
        await moveWindow(app, MINI_POSITION.x, MINI_POSITION.y);
        await leaveMiniMode(app);
        // GTK applies the restored size after the command returned; entering
        // before that saves the mini size as the main size (see the race test).
        await waitForWindowSize(app, before.width, before.height, "on leaving the mini mode");
        await waitForPersisted(app, "client.mini_mode.position", savedPosition);
        await enterMiniMode(app);

        // Awaited: the command persists before it returns, so a write it should
        // not have made is in the file by now.
        await invokeCommand(app, "app_set_mini_mode_enabled", {enabled: true});
        await waitForPersisted(app, "client.size", savedSize);
        await waitForPersisted(app, "client.mini_mode.position", savedPosition);
        const mini = await windowState(app);
        if (mini.width !== 328 || mini.height !== 48 || mini.decorated) {
            throw new Error(
                `The repeated request changed the mini window: ${JSON.stringify(mini)}`,
            );
        }

        await leaveMiniMode(app);
        await waitForWindowSize(app, before.width, before.height, "on leaving the mini mode");
    });

    it("should keep the main size when mini mode is re-entered right after leaving", async () => {
        const app = getClient("clientA");
        const rect = await app.getWindowRect();
        await app.setWindowRect(rect.x, rect.y, 900, 560);
        await app.waitUntil(async () => (await windowState(app)).innerWidth !== 1000, {
            timeoutMsg: "The window did not take the new main size",
        });
        const main = await windowState(app);

        await enterMiniMode(app);
        for (let cycle = 0; cycle < 10; cycle++) {
            if (!(await leaveAndReenterMiniMode(app))) {
                throw new Error(`Cycle ${cycle}: the main layout did not return`);
            }
            await miniMode(app).waitForDisplayed({
                timeoutMsg: `Cycle ${cycle}: the mini mode did not come back`,
            });
            await waitForWindowSize(app, 328, 48, `on re-entering in cycle ${cycle}`);
        }

        await leaveMiniMode(app);
        await waitForWindowSize(app, main.width, main.height, "after the last leave");
        await waitForPersisted(app, "client.size", physicalSize(main));
    });

    it("should leave maximized for the mini window and return to it", async function () {
        const app = getClient("clientA");
        const windowed = await windowState(app);
        // Saves the windowed size, so a maximized size written later shows.
        await enterMiniMode(app);
        await leaveMiniMode(app);
        await waitForWindowSize(app, windowed.width, windowed.height, "on leaving the mini mode");
        const persisted = await waitForPersisted(app, "client.size", physicalSize(windowed));

        let maximized: WindowState | undefined;
        try {
            await app.maximizeWindow();
            await app.waitUntil(
                async () => {
                    maximized = await windowState(app);
                    return maximized.maximized && maximized.width > windowed.width;
                },
                {timeout: 5_000},
            );
        } catch {
            // Bare Xvfb has no window manager to honor the maximize request.
            console.warn(
                `Skipping: the window did not maximize here (${JSON.stringify(maximized)})`,
            );
            this.skip();
        }

        await enterMiniMode(app);
        if ((await windowState(app)).maximized) {
            throw new Error("The mini window is still maximized");
        }
        await waitForPersisted(app, "client.size", persisted);

        await leaveMiniMode(app);
        await app.waitUntil(
            async () => {
                const state = await windowState(app);
                return state.maximized && state.width === maximized!.width;
            },
            {timeoutMsg: "Leaving the mini mode did not return to maximized"},
        );
        await waitForPersisted(app, "client.size", persisted);
    });

    it("should leave fullscreen for the mini window and return to it", async function () {
        const app = getClient("clientA");
        const windowed = await windowState(app);

        await invokeCommand(app, "app_set_fullscreen", {fullscreen: true});
        let fullscreen: WindowState | undefined;
        try {
            await app.waitUntil(
                async () => {
                    fullscreen = await windowState(app);
                    return fullscreen.fullscreen && fullscreen.width > windowed.width;
                },
                {timeout: 5_000},
            );
        } catch {
            // Bare Xvfb has no window manager to honor the fullscreen request,
            // so the window never changes and there is nothing to assert.
            console.warn(
                `Skipping: the window did not go fullscreen here (${JSON.stringify(fullscreen)})`,
            );
            this.skip();
        }
        // macOS reports fullscreen while still animating into it, and defers leaving until done.
        if (process.platform === "darwin") {
            await new Promise(resolve => setTimeout(resolve, 3000));
        }
        const persisted = await waitForPersisted(app, "client.size", physicalSize(windowed));

        await enterMiniMode(app);
        if ((await windowState(app)).fullscreen) {
            throw new Error("The mini window is still fullscreen");
        }
        await waitForPersisted(app, "client.size", persisted);

        await leaveMiniMode(app);
        await app.waitUntil(
            async () => {
                const state = await windowState(app);
                return state.fullscreen && state.width === fullscreen!.width;
            },
            {timeoutMsg: "Leaving the mini mode did not return to fullscreen"},
        );
        await waitForPersisted(app, "client.size", persisted);
    });

    it("should persist the mini position and keep the main size when quitting in mini mode", async () => {
        const app = getClient("clientA");
        const before = await windowState(app);

        await enterMiniMode(app);
        await waitForPersisted(app, "client.size", physicalSize(before));
        await moveWindow(app, MINI_POSITION.x, MINI_POSITION.y);
        const scale = (await windowState(app)).scaleFactor;
        if (readPersistedClientTable("client.mini_mode.position") !== undefined) {
            throw new Error("Entering the mini mode already wrote a mini position");
        }

        // Deferred, so the script returns before the window and its driver go.
        await app.execute(() => {
            setTimeout(
                () =>
                    void window.__TAURI_INTERNALS__.invoke("plugin:window|close", {
                        label: "main",
                    }),
                100,
            );
        });
        const port = instancePort("clientA");
        await app.waitUntil(
            async () => {
                try {
                    await fetch(`http://127.0.0.1:${port}/status`, {
                        signal: AbortSignal.timeout(500),
                    });
                    return false;
                } catch {
                    return true;
                }
            },
            {timeout: 15_000, timeoutMsg: "The app did not quit on closing its window"},
        );

        const size = readPersistedClientTable("client.size");
        const position = readPersistedClientTable("client.mini_mode.position");
        // wdio ends the session against every instance after the last test.
        await restartApps();

        const expected = physicalSize(before);
        if (size?.width !== String(expected.width) || size?.height !== String(expected.height)) {
            throw new Error(
                `Quitting in mini mode persisted size ${JSON.stringify(size)}, expected ${JSON.stringify(expected)}`,
            );
        }
        const physical = {
            x: String(Math.round(MINI_POSITION.x * scale)),
            y: String(Math.round(MINI_POSITION.y * scale)),
        };
        if (position?.x !== physical.x || position?.y !== physical.y) {
            throw new Error(
                `Quitting in mini mode persisted mini position ${JSON.stringify(position)}, expected ${JSON.stringify(physical)}`,
            );
        }
    });
});

describe("Mini mode overlays", function () {
    this.timeout(120_000);

    beforeEach(async () => {
        await resetMockState();
        await restartApps();
        clearPersistedClientSettings();
        await fitWindowToScreen(getClient("clientA"));
    });

    it("should leave mini mode for the error overlay when another client takes over the session", async () => {
        const app = getClient("clientA");
        const other = getClient("clientB");
        await loginAndConnect(app, APP_CID);
        const before = await windowState(app);
        await enterMiniMode(app);

        // The second instance logs in with the same CID and terminates the
        // first, which disconnects it with an error that opens the overlay.
        await authenticate(other, APP_CID);
        await click(other, other.$("button=Connect"));
        await other.$("p=Already connected").waitForDisplayed();
        await click(other, other.$("button=Yes"));

        await app
            .$("p*=terminated by another client")
            .waitForDisplayed({timeoutMsg: "The error overlay did not show"});
        await waitForWindowSize(app, before.width, before.height, "for the error overlay");
        if (await miniMode(app).isExisting()) {
            throw new Error("The mini mode layout is still rendered under the error overlay");
        }
    });

    it("should stay the main window when the toggle key is pressed under the error overlay", async () => {
        const app = getClient("clientA");
        const other = getClient("clientB");
        await loginAndConnect(app, APP_CID);
        const before = await windowState(app);

        await authenticate(other, APP_CID);
        await click(other, other.$("button=Connect"));
        await other.$("p=Already connected").waitForDisplayed();
        await click(other, other.$("button=Yes"));
        await app
            .$("p*=terminated by another client")
            .waitForDisplayed({timeoutMsg: "The error overlay did not show"});

        await pressToggleKey();
        await settle();

        if (await miniMode(app).isExisting()) {
            throw new Error("The toggle key entered mini mode under the error overlay");
        }
        await waitForWindowSize(app, before.width, before.height, "under the error overlay");
    });

    it("should leave mini mode for the position select when the position becomes ambiguous", async () => {
        const app = getClient("clientA");
        await loginAndConnectAs(app, POSITIONED_CID, POSITION);
        const before = await windowState(app);
        await enterMiniMode(app);

        // The new callsign and frequency match LOWI_E_APP and LOWI_S_APP, so the
        // server disconnects the client with both as candidates.
        await seedController({
            cid: Number(POSITIONED_CID),
            name: `Mock Controller ${POSITIONED_CID}`,
            callsign: "LOWI_APP",
            frequency: "119.275",
            facility: 5,
            rating: 0,
            server: "MOCK",
            visual_range: 50,
            text_atis: [],
            last_updated: "1970-01-01T00:00:00.000000Z",
            logon_time: "1970-01-01T00:00:00.000000Z",
        });

        await app
            .$("p=Ambiguous position")
            .waitForDisplayed({timeoutMsg: "The position select did not show"});
        await waitForWindowSize(app, before.width, before.height, "for the position select");
        if (await miniMode(app).isExisting()) {
            throw new Error("The mini mode layout is still rendered under the position select");
        }
    });
});
