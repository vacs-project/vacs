import {instancePort} from "./app-control.ts";

export type Target = ChainablePromiseElement | WebdriverIO.Element;

/**
 * Returns a single browser instance from the multiremote session.
 * Defaults to "clientA", which is convenient for tests that only need one client.
 * For multi-client tests, pass the instance name explicitly (e.g., "clientB").
 */
export function getClient(instanceName: string = "clientA"): WebdriverIO.Browser {
    return multiRemoteBrowser.getInstance(instanceName);
}

/**
 * Returns the browser.tauri API bound to an instance. The service's
 * direct-eval channel resolves its target port from TAURI_WEBDRIVER_PORT in
 * the worker process and has no per-instance notion in multiremote, so the
 * env var is pointed at the instance first. Do not interleave concurrent
 * tauri.* calls against different instances.
 */
export function tauriApi(instanceName: string = "clientA"): WebdriverIO.Browser["tauri"] {
    process.env.TAURI_WEBDRIVER_PORT = String(instancePort(instanceName));
    return getClient(instanceName).tauri;
}

/**
 * Installs an IPC command mock into the app's wdio mock registry, which the
 * transport consults in e2e builds. Deliberately not browser.tauri.mock:
 * the service's worker-side mock store reuses mock objects across sessions,
 * which silently breaks after restartApps() replaces the page. The registry
 * installed here dies with the page, matching the fresh-process-per-test
 * isolation model.
 */
export async function mockCommand(
    instanceName: string,
    command: string,
    behavior: {resolve?: unknown; reject?: unknown},
): Promise<void> {
    await tauriApi(instanceName).execute(
        (_tauri, cmd, spec) => {
            const w = window as Window & {
                __wdio_mocks__?: Record<string, () => Promise<unknown>>;
            };
            w.__wdio_mocks__ = w.__wdio_mocks__ ?? {};
            w.__wdio_mocks__[cmd] =
                spec.reject !== undefined
                    ? () => Promise.reject(spec.reject)
                    : () => Promise.resolve(spec.resolve);
        },
        command,
        behavior,
    );
}

/**
 * Installs the same mock as mockCommand through the session's own execute
 * rather than the service's direct eval channel. For the remote config, which
 * does not register @wdio/tauri-service and therefore has no browser.tauri on
 * its app instance.
 */
export async function mockCommandOn(
    browser: WebdriverIO.Browser,
    command: string,
    behavior: {resolve?: unknown; reject?: unknown},
): Promise<void> {
    await browser.execute(
        (cmd: string, spec: {resolve?: unknown; reject?: unknown}) => {
            const w = window as Window & {
                __wdio_mocks__?: Record<string, () => Promise<unknown>>;
            };
            w.__wdio_mocks__ = w.__wdio_mocks__ ?? {};
            w.__wdio_mocks__[cmd] =
                spec.reject !== undefined
                    ? () => Promise.reject(spec.reject)
                    : () => Promise.resolve(spec.resolve);
        },
        command,
        behavior,
    );
}

/** Removes a command mock installed by mockCommand. */
export async function unmockCommand(instanceName: string, command: string): Promise<void> {
    await tauriApi(instanceName).execute((_tauri, cmd) => {
        const w = window as Window & {
            __wdio_mocks__?: Record<string, () => Promise<unknown>>;
        };
        delete w.__wdio_mocks__?.[cmd];
    }, command);
}

/**
 * Clicks an element by executing a JS click in the browser context.
 * This is a workaround for WebKitWebDriver (Linux) not supporting native
 * WebDriver element clicks. Works consistently across all platforms.
 */
export async function click(browser: WebdriverIO.Browser, element: Target): Promise<void> {
    // Resolve the chainable first: passing an unresolved chainable into
    // execute() serializes to something without a click method.
    const el = await element;
    await browser.execute((e: HTMLElement) => e.click(), el);
}

/**
 * Clicks an element twice within one script, so both clicks run the handler
 * of the same render: what a fast double click does to a handler that is not
 * debounced, without depending on how quickly the page re-renders.
 */
export async function clickTwice(browser: WebdriverIO.Browser, element: Target): Promise<void> {
    const el = await element;
    await browser.execute((e: HTMLElement) => {
        e.click();
        e.click();
    }, el);
}

/**
 * Asserts that no full-window dialog shows up during the window. Matches the
 * error overlay along with the other dialogs sharing its dimmed backdrop
 * (connection terminated, position select), since none of them belongs in a
 * flow that went right. Sampled throughout, because an overlay with a timeout
 * can close again before the window ends.
 */
export async function expectNoModalOverlay(
    browser: WebdriverIO.Browser,
    windowMs: number,
): Promise<void> {
    const overlay = '//div[contains(@class, "z-50")][contains(@class, "bg-[rgba(0,0,0,0.5)]")]';
    const start = Date.now();
    while (Date.now() - start < windowMs) {
        if (await browser.$(overlay).isExisting()) {
            const text = await browser.$(overlay).getText();
            throw new Error(`A modal overlay appeared: ${text}`);
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
}

/**
 * Returns the client key button for the given display name (CID for clients
 * without a resolved position) on the client page. Client keys are the only
 * buttons whose name line is a `w-full truncate` paragraph carrying the full
 * display name in its title attribute.
 */
export function clientKey(
    browser: WebdriverIO.Browser,
    displayName: string,
): ChainablePromiseElement {
    return browser.$(`//button[.//p[@class="w-full truncate"][@title="${displayName}"]]`);
}

/**
 * Returns the call queue slot (call display or incoming answer key) labeled
 * with the given display name. Queue slots are h-16 sized buttons in the
 * right-hand column.
 */
export function callQueueSlot(
    browser: WebdriverIO.Browser,
    displayName: string,
): ChainablePromiseElement {
    return browser.$(`//button[contains(@class, "h-16")][.//p[@title="${displayName}"]]`);
}

/**
 * Returns the call display: the topmost call queue slot, which shows the
 * client's own current call. Matched structurally rather than by label,
 * because a conference call display is labeled "CONF" and carries no title
 * attribute for callQueueSlot to key off. The element exists exactly while
 * the client has a call display, so its absence means "no call".
 */
export function callDisplaySlot(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$(
        '//div[contains(@class, "scrollbar-none")]' +
            '/div[contains(@class, "relative")]/button[contains(@class, "h-16")]',
    );
}

/**
 * Returns the answer key of a ringing conference invitation, meaning one with
 * more than one other party. It reads "CONF" instead of naming the caller and
 * carries no title attribute for callQueueSlot to key off. Answer keys are the
 * h-16 buttons sitting directly in the call queue column; the call display,
 * which reads "CONF" for a conference as well, is wrapped in its own div.
 */
export function conferenceAnswerKey(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$(
        '//div[contains(@class, "scrollbar-none")]' +
            '/button[contains(@class, "h-16")][normalize-space()="CONF"]',
    );
}

/**
 * Returns the answer key of a ringing incoming call, whatever its label. Like
 * conferenceAnswerKey it relies on answer keys being the h-16 buttons sitting
 * directly in the call queue column, so only use it while at most one call
 * rings in.
 */
export function answerKey(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$('//div[contains(@class, "scrollbar-none")]/button[contains(@class, "h-16")]');
}

/**
 * Returns the direct access key of a tabbed profile carrying all the given
 * label lines, each a paragraph with the line in its title. Call queue slots
 * (h-16) are excluded: a call to a station shows the key's label on the call
 * display as well.
 */
export function directAccessKey(
    browser: WebdriverIO.Browser,
    ...labelLines: string[]
): ChainablePromiseElement {
    const lines = labelLines.map(line => `.//p[@title="${line}"]`).join(" and ");
    return browser.$(`//button[not(contains(@class, "h-16"))][${lines}]`);
}

/**
 * Returns the info grid cell that names the reason of a failed call or of an
 * errored target (the bottom right one, the only uppercase cell). It is empty
 * while the current call carries no error.
 */
export function callErrorCell(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$('//div[contains(@class, "info-grid-cell")][contains(@class, "uppercase")]');
}

/** Waits until the call display reads "CONF", which it does from the third party on. */
export async function waitForConferenceCallDisplay(browser: WebdriverIO.Browser): Promise<void> {
    await browser.waitUntil(
        async () =>
            (await callDisplaySlot(browser).isExisting()) &&
            (await callDisplaySlot(browser).getText()).trim() === "CONF",
        {timeoutMsg: "Call display did not read CONF"},
    );
}

/**
 * Waits until the call display is labeled with the given display name. Needed
 * where callQueueSlot is ambiguous: the same label sits on an answer key
 * while that client is still ringing in.
 */
export async function waitForCallDisplayOf(
    browser: WebdriverIO.Browser,
    displayName: string,
): Promise<void> {
    await browser.waitUntil(
        async () => callDisplaySlot(browser).$(`.//p[@title="${displayName}"]`).isExisting(),
        {timeoutMsg: `Call display did not show ${displayName}`},
    );
}

/** The call status indicator in the window's top left corner. */
export const STATUS_INDICATOR =
    '//div[contains(@title, "Click to switch to")]//div[contains(@class, "rounded-full")]';

/**
 * Waits until a call is on the call display and the call status indicator is
 * green, which is the point at which every peer of the call carries media.
 * The indicator is also green without any call, so the call display has to be
 * there first.
 */
export async function waitForConnectedCall(browser: WebdriverIO.Browser): Promise<void> {
    await callDisplaySlot(browser).waitForDisplayed({timeoutMsg: "No call on the call display"});
    const indicator = browser.$(STATUS_INDICATOR);
    await browser.waitUntil(
        async () => ((await indicator.getAttribute("class")) ?? "").includes("bg-green"),
        {timeoutMsg: "Call did not reach the connected state"},
    );
}

/** Outlasts vacs-webrtc's FIRST_RTP_TIMEOUT (15s) plus the watchdog tick and the client's reaction. */
export const MEDIA_WATCHDOG_WINDOW_MS = 20_000;

/** Carried by the media watchdog's warning and by every client reaction to it. */
export const NO_INBOUND_MEDIA_LOG = "No inbound media";

/**
 * Asserts that every given client keeps its call fully connected for the
 * whole window. Sampled throughout, because a relay reconnect can be
 * connected again by the time the window closes.
 */
export async function expectCallStaysConnected(
    clients: Record<string, WebdriverIO.Browser>,
    windowMs: number,
): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < windowMs) {
        for (const [name, browser] of Object.entries(clients)) {
            const at = `${((Date.now() - start) / 1000).toFixed(1)}s into the window`;
            if (!(await callDisplaySlot(browser).isExisting())) {
                throw new Error(`${name} lost its call display ${at}`);
            }
            const indicator = (await browser.$(STATUS_INDICATOR).getAttribute("class")) ?? "";
            if (!indicator.includes("bg-green")) {
                throw new Error(
                    `${name} left the connected state ${at} (status indicator: ${indicator})`,
                );
            }
            for (const icon of ["Disconnected", "No incoming audio"]) {
                if (await browser.$(`img[alt="${icon}"]`).isExisting()) {
                    throw new Error(`${name} shows the "${icon}" icon ${at}`);
                }
            }
        }
        await new Promise(resolve => setTimeout(resolve, 250));
    }
}

/**
 * Returns the CONF function key, which opens and closes conference modify
 * mode. Matched by its title attribute: a conference call display and a
 * conference answer key carry the same "CONF" text.
 */
export function conferenceKey(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$('//button[@title="Conference Call"]');
}

/**
 * Selects an option of a native select element by value. Uses a JS-dispatched
 * change event since WebKitWebDriver does not support native option clicks.
 */
export async function selectOption(
    browser: WebdriverIO.Browser,
    cssSelector: string,
    value: string,
): Promise<void> {
    await browser.execute(
        (sel: string, val: string) => {
            const el = document.querySelector<HTMLSelectElement>(sel);
            if (el === null) throw new Error(`Select not found: ${sel}`);
            el.value = val;
            el.dispatchEvent(new Event("change", {bubbles: true}));
        },
        cssSelector,
        value,
    );
}

/**
 * Waits until the given element's class list contains (or no longer contains)
 * the given class fragment.
 */
export async function waitForClass(
    browser: WebdriverIO.Browser,
    element: Target,
    cls: string,
    options: {present: boolean},
): Promise<void> {
    await browser.waitUntil(
        async () => {
            const classes = (await (await element).getAttribute("class")) ?? "";
            return classes.includes(cls) === options.present;
        },
        {
            timeoutMsg: `Element class list did not ${options.present ? "gain" : "lose"} "${cls}"`,
        },
    );
}

/**
 * Waits until the given element's class list contains (or no longer contains)
 * the marker for an active call (steady green key).
 */
export async function waitForCallColor(
    browser: WebdriverIO.Browser,
    element: Target,
    options: {active: boolean},
): Promise<void> {
    await browser.waitUntil(
        async () => {
            const classes = (await (await element).getAttribute("class")) ?? "";
            return classes.includes("bg-[#4b8747]") === options.active;
        },
        {
            timeoutMsg: `Element did not become ${options.active ? "active (green)" : "idle"}`,
        },
    );
}

/**
 * Waits until a key blinks green the way it does for a client ringing in (the
 * caller, or a participant already joined to the ringing call). It has to be
 * seen both green and gray, which separates it from the steady green of a
 * participant in the current call. Sampled faster than the 500ms blink so
 * the polling cannot alias with it.
 */
export async function waitForCallingKey(
    browser: WebdriverIO.Browser,
    element: Target,
): Promise<void> {
    let seenGreen = false;
    let seenGray = false;
    await browser.waitUntil(
        async () => {
            const classes = (await (await element).getAttribute("class")) ?? "";
            seenGreen ||= classes.includes("bg-[#4b8747]");
            seenGray ||= classes.includes("bg-gray-300");
            return seenGreen && seenGray;
        },
        {interval: 150, timeoutMsg: "Key did not blink green for a client ringing in"},
    );
}

/**
 * Waits until a key shows a target that is still being invited into the
 * current call: a gray key carrying the green inner highlight, steady over a
 * window longer than two blink periods. The window is what separates it from
 * a rejected target, which carries the same highlight but blinks the key.
 */
export async function waitForPendingKey(
    browser: WebdriverIO.Browser,
    element: Target,
): Promise<void> {
    await browser.waitUntil(
        async () => {
            for (let sample = 0; sample < 12; sample++) {
                const classes = (await (await element).getAttribute("class")) ?? "";
                const highlighted = await element
                    .$('./div[contains(@class, "bg-[#4b8747]")]')
                    .isExisting();
                if (!highlighted || !classes.includes("bg-gray-300")) return false;
                await browser.pause(100);
            }
            return true;
        },
        {timeoutMsg: "Key did not show a steady pending invitation"},
    );
}

/**
 * Waits until a key shows no call state at all: plain gray without an inner
 * highlight, steady over a window longer than two blink periods, so neither a
 * ringing nor a rejected or errored key can pass in its gray half.
 */
export async function waitForIdleKey(browser: WebdriverIO.Browser, element: Target): Promise<void> {
    await browser.waitUntil(
        async () => {
            for (let sample = 0; sample < 12; sample++) {
                const classes = (await (await element).getAttribute("class")) ?? "";
                const highlighted = await element.$("./div").isExisting();
                if (highlighted || !classes.includes("bg-gray-300")) return false;
                await browser.pause(100);
            }
            return true;
        },
        {timeoutMsg: "Key did not settle on the idle state"},
    );
}

/**
 * Brings the client key for the given display name into view, opening the
 * "OTHER" client group (all clients without a resolved VATSIM position) when
 * the page still shows the group keys. Safe to call repeatedly: the group key
 * is gone once the group is open, and END resets the page to the group keys.
 */
export async function showClientKey(
    browser: WebdriverIO.Browser,
    displayName: string,
): Promise<WebdriverIO.Element> {
    await browser.waitUntil(
        async () => {
            if (await clientKey(browser, displayName).isExisting()) return true;
            const group = await browser.$("button*=OTHER");
            if (await group.isDisplayed()) await click(browser, group);
            return false;
        },
        {timeoutMsg: `Client key for ${displayName} did not appear in the OTHER group`},
    );
    const key = clientKey(browser, displayName);
    await key.waitForDisplayed();
    return key;
}

/**
 * Waits until the client key for the given display name is gone. The page reuses the button of a
 * removed client for the next one in the list, so waitForDisplayed({reverse: true}) can keep
 * watching a button that now belongs to another client.
 */
export async function waitForClientKeyGone(
    browser: WebdriverIO.Browser,
    displayName: string,
): Promise<void> {
    await browser.waitUntil(async () => !(await clientKey(browser, displayName).isExisting()), {
        timeoutMsg: `The client key for ${displayName} did not go away`,
    });
}

/**
 * Starts a call to the client with the given display name by clicking its
 * client key. Only valid while the client is idle: on a client that already
 * has a call display the same click accepts, drops or ends instead.
 */
export async function startCallTo(
    browser: WebdriverIO.Browser,
    displayName: string,
): Promise<void> {
    const key = await showClientKey(browser, displayName);
    await click(browser, key);
}

/**
 * The green highlight the call display carries while the call is outgoing or
 * rejected. It is an inner div, distinct from the key's own background: an
 * accepted call turns the key itself green and has no highlight.
 */
function callDisplayHighlight(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return callDisplaySlot(browser).$('.//div[contains(@class, "bg-[#4b8747]")]');
}

/**
 * Waits until the call display shows a ringing outgoing call: a steady gray
 * key with the green inner highlight. The sampling window is what separates
 * it from the rejected and errored displays, which carry the same highlight
 * but blink their key color with a 500ms period.
 */
export async function waitForOutgoingCall(browser: WebdriverIO.Browser): Promise<void> {
    await callDisplayHighlight(browser).waitForDisplayed();
    await browser.waitUntil(
        async () => {
            // Longer than two blink periods, so no blink can hide in the gaps.
            for (let sample = 0; sample < 12; sample++) {
                const classes = (await callDisplaySlot(browser).getAttribute("class")) ?? "";
                if (classes.includes("bg-[#4b8747]") || classes.includes("bg-red-500")) {
                    return false;
                }
                await browser.pause(100);
            }
            return true;
        },
        {timeoutMsg: "Call display did not stay a steady outgoing call"},
    );
}

/**
 * Waits until the call display shows a rejected call: the key blinks green
 * while keeping the green inner highlight. Seeing the key green at all is
 * what separates it from the steady-gray outgoing display.
 */
export async function waitForRejectedCall(browser: WebdriverIO.Browser): Promise<void> {
    await callDisplayHighlight(browser).waitForDisplayed();
    await browser.waitUntil(
        async () => {
            const classes = (await callDisplaySlot(browser).getAttribute("class")) ?? "";
            return classes.includes("bg-[#4b8747]");
        },
        {interval: 150, timeoutMsg: "Call display did not blink green for the rejected call"},
    );
}

/**
 * Invites another target into the app instance's current call through the
 * same signaling command a client key invokes. Needed only where the UI
 * offers no affordance: the CONF key stays locked until a call is
 * established and its media connected, so a call whose peers never
 * negotiate (raw signaling clients) can never be grown from the UI, and a
 * fresh call cannot be given a second target at all.
 *
 * Runs the invoke in the page, so it only works on an app instance; the
 * remote browser has no __TAURI_INTERNALS__.
 */
export async function inviteTarget(
    browser: WebdriverIO.Browser,
    ownCid: string,
    targetCid: string,
): Promise<void> {
    const result = await browser.execute(
        async (own: string, target: string) => {
            try {
                await window.__TAURI_INTERNALS__.invoke("signaling_invite_to_call", {
                    source: {clientId: own},
                    targets: [{client: target}],
                    prio: false,
                });
                return {ok: true as const};
            } catch (e) {
                return {ok: false as const, error: String(e)};
            }
        },
        ownCid,
        targetCid,
    );

    if (!result.ok) {
        throw new Error(`signaling_invite_to_call failed for ${targetCid}: ${result.error}`);
    }
}

/**
 * Waits until the given key carries a call error annotation: an errored key
 * blinks red with the 500ms blink period, so this samples until it catches
 * the red half instead of reading the class list once.
 */
export async function waitForErroredKey(
    browser: WebdriverIO.Browser,
    element: Target,
): Promise<void> {
    await browser.waitUntil(
        async () => {
            const classes = (await (await element).getAttribute("class")) ?? "";
            return classes.includes("bg-red-500");
        },
        {interval: 150, timeoutMsg: "Key did not blink red for the errored target"},
    );
}

/**
 * Returns one of the page tabs a split-view profile shows in the bottom row
 * ("Phone" or "Radio"). Matched on the tab button's rounded-b-lg shape so the
 * ordinary Radio/Phone buttons, whose label is the same text, cannot match.
 */
export function pageTab(browser: WebdriverIO.Browser, label: string): ChainablePromiseElement {
    return browser.$(`//button[contains(@class, "rounded-b-lg")][.//p[@title="${label}"]]`);
}

/**
 * Returns the ordinary Radio or Phone page button of the bottom row. Its label
 * sits in a plain paragraph, which is what separates it from the page tab of a
 * split-view profile and from a direct access key carrying the same text.
 */
export function pageButton(browser: WebdriverIO.Browser, label: string): ChainablePromiseElement {
    return browser.$(`//button[./p[not(@title) and text()="${label}"]]`);
}

/** Returns the Page button a cycle-view profile shows instead of the tabs. */
export function pageCycleButton(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$('//button[contains(@class, "w-22")][./div/p[text()="Page"]]');
}

/**
 * Returns one of the Page button's R/P/M cells. The active cell is the one
 * carrying bg-gray-400.
 */
export function pageCycleCell(
    browser: WebdriverIO.Browser,
    letter: "R" | "P" | "M",
): ChainablePromiseElement {
    return pageCycleButton(browser).$(`.//p[text()="${letter}"]`);
}

/**
 * Returns the drag handle between the radio and phone panes of the mixed page.
 * Its existence is what distinguishes the mixed page from the single-page
 * radio and phone layouts. Assert on existence, never on displayedness: the
 * handle is opacity-0 until hovered, and a zero-opacity element is reported as
 * not displayed in both directions.
 */
export function splitResizeHandle(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$('//div[contains(@class, "cursor-ew-resize")]');
}

/**
 * Returns the phone pane of the mixed page: the only page container with an
 * explicit width, keyed off the minimum width that clamps the drag.
 */
export function splitPhonePane(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$('//div[contains(@class, "min-w-[calc(5.5rem+0.75rem+3px)]")]');
}

/**
 * Returns the radio pane of the mixed page: the page container right before
 * the drag handle, which takes whatever width the phone pane leaves.
 */
export function splitRadioPane(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$('//div[contains(@class, "cursor-ew-resize")]/preceding-sibling::div[1]');
}

export type OverflowEdge = "top" | "bottom" | "left" | "right";

/**
 * Returns the scroll container of the ScrollArea inside a pane: the element
 * whose scroll extents decide which overflow tabs show.
 */
export function scrollAreaIn(pane: Target): ChainablePromiseElement {
    return pane.$('.//div[contains(@class, "overflow-auto")][contains(@class, "scrollbar-none")]');
}

/** Returns the tab on one edge of the ScrollArea inside a pane. */
export function overflowTab(pane: Target, edge: OverflowEdge): ChainablePromiseElement {
    return pane.$(`.//button[@data-overflow-edge="${edge}"]`);
}

/**
 * Waits until the tab on an edge shows or hides. A hidden tab is removed from the DOM.
 * Takes a getter so the pane is queried afresh on every
 * poll.
 */
export async function waitForOverflowTab(
    browser: WebdriverIO.Browser,
    pane: () => Target,
    edge: OverflowEdge,
    shown: boolean,
    timeoutMsg: string,
): Promise<void> {
    await browser.waitUntil(async () => (await overflowTab(pane(), edge).isExisting()) === shown, {
        timeoutMsg,
    });
}

/**
 * Asserts that the tab on an edge stays in the given state for the whole
 * window. A tab starts out hidden and is only set from a measurement after
 * layout, so a single read cannot tell "fits" from "not measured yet".
 */
export async function expectOverflowTabStays(
    pane: () => Target,
    edge: OverflowEdge,
    shown: boolean,
    windowMs: number,
    what: string,
): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < windowMs) {
        if ((await overflowTab(pane(), edge).isExisting()) !== shown) {
            throw new Error(`The ${edge} tab ${shown ? "disappeared" : "appeared"} ${what}`);
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
}

/**
 * Returns the frequency objects of the radio page. Keyed off the tile's fixed
 * height, which is the one class it keeps in both the full and the split radio
 * page; its width and column template change with the layout.
 */
export function frequencyObjects(browser: WebdriverIO.Browser): ChainablePromiseArray {
    return browser.$$('//div[contains(@class, "h-[6.188rem]")]');
}

/**
 * Drags an element horizontally by dispatching pointer events on it.
 *
 * Two reasons this is not a WebDriver pointer action: the embedded driver
 * synthesizes MouseEvents, which never produce the pointerdown a pointer-event
 * handler listens for, and a synthetic pointer id has no active pointer, so
 * the dragged element's setPointerCapture would throw NotFoundError and abort
 * the handler. The capture is therefore stubbed on the element for the
 * duration of the drag; delivery does not need it, because every event is
 * dispatched on the element itself.
 *
 * `afterMove` runs between the move and the release, which is where a caller
 * waits for the app to re-render: a release handler reading state from its
 * closure would otherwise still see the pre-drag value.
 */
export async function dragHorizontally(
    browser: WebdriverIO.Browser,
    element: Target,
    deltaX: number,
    afterMove?: () => Promise<void>,
): Promise<void> {
    const el = await element;

    const target = await browser.execute(
        (node: HTMLElement, dx: number) => {
            const rect = node.getBoundingClientRect();
            const x = rect.x + rect.width / 2;
            const y = rect.y + rect.height / 2;
            const capture = node as HTMLElement & {setPointerCapture: (id: number) => void};
            capture.setPointerCapture = () => {};
            const event = (type: string, clientX: number, buttons: number) =>
                new PointerEvent(type, {
                    bubbles: true,
                    cancelable: true,
                    pointerId: 1,
                    isPrimary: true,
                    button: 0,
                    buttons,
                    clientX,
                    clientY: y,
                });
            node.dispatchEvent(event("pointerdown", x, 1));
            node.dispatchEvent(event("pointermove", x + dx, 1));
            return {x: x + dx, y};
        },
        el,
        deltaX,
    );

    if (afterMove !== undefined) await afterMove();

    await browser.execute(
        (node: HTMLElement, x: number, y: number) => {
            node.dispatchEvent(
                new PointerEvent("pointerup", {
                    bubbles: true,
                    cancelable: true,
                    pointerId: 1,
                    isPrimary: true,
                    button: 0,
                    buttons: 0,
                    clientX: x,
                    clientY: y,
                }),
            );
            delete (node as Partial<HTMLElement>).setPointerCapture;
        },
        el,
        target.x,
        target.y,
    );
}

/** Double-clicks an element, for the same reason click() dispatches in the page. */
export async function doubleClick(browser: WebdriverIO.Browser, element: Target): Promise<void> {
    const el = await element;
    await browser.execute((node: HTMLElement) => {
        node.dispatchEvent(new MouseEvent("dblclick", {bubbles: true, cancelable: true}));
    }, el);
}

/**
 * Clicks an <svg> element. HTMLElement.click() does not exist on SVGElement,
 * so click() cannot be used on the icon buttons the settings pages render
 * (the ring sound reset).
 */
export async function clickSvg(browser: WebdriverIO.Browser, element: Target): Promise<void> {
    const el = await element;
    await browser.execute((node: Element) => {
        node.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true}));
    }, el);
}

/**
 * Returns the ring sound field of the "Ring" or "Priority ring" row in
 * Settings > Call: the field is the first div following its label in the ring
 * sounds grid, and carries the file name or "Built-in chime" as its text.
 */
export function ringSoundField(
    browser: WebdriverIO.Browser,
    label: RingSoundLabel,
): ChainablePromiseElement {
    return browser.$(`${ringSoundRow(label)}/div[1]`);
}

/**
 * Returns the X that resets a ring sound to the built-in chime: the last <svg>
 * sibling of the field, after the loop toggle, so it needs local-name() to
 * match and clickSvg() to be clicked.
 */
export function ringSoundReset(
    browser: WebdriverIO.Browser,
    label: RingSoundLabel,
): ChainablePromiseElement {
    return browser.$(`${ringSoundRow(label)}/*[local-name()="svg"][last()]`);
}

/** Returns the loop toggle of a ring sound: the first <svg> sibling of the field, clicked with clickSvg(). */
export function ringSoundLoop(
    browser: WebdriverIO.Browser,
    label: RingSoundLabel,
): ChainablePromiseElement {
    return browser.$(`${ringSoundRow(label)}/*[local-name()="svg"][1]`);
}

/** Waits until the loop toggle of a ring sound shows the given state. */
export async function waitForRingSoundLoop(
    browser: WebdriverIO.Browser,
    label: RingSoundLabel,
    enabled: boolean,
): Promise<void> {
    await browser.waitUntil(
        async () =>
            ((await ringSoundLoop(browser, label).getAttribute("class")) ?? "")
                .split(/\s+/)
                .includes("stroke-blue-700") === enabled,
        {timeoutMsg: `The ${label} loop toggle did not turn ${enabled ? "on" : "off"}`},
    );
}

/** Waits until a ring sound field shows the given file name or "Built-in chime". */
export async function waitForRingSound(
    browser: WebdriverIO.Browser,
    label: RingSoundLabel,
    expected: string,
): Promise<void> {
    await browser.waitUntil(
        async () => (await ringSoundField(browser, label).getText()) === expected,
        {timeoutMsg: `The ${label} field did not show "${expected}"`},
    );
}

type RingSoundLabel = "Ring" | "Priority ring";

// While the ring sounds are still being fetched both rows render a paragraph
// instead, so this matches nothing rather than the wrong row.
const ringSoundRow = (label: RingSoundLabel) => `//p[text()="${label}"]/following-sibling::div[1]`;

/**
 * The mini mode layout: the direct child of #root carrying the window
 * background color. App renders it in place of the main layout.
 */
const MINI_MODE = '//div[@id="root"]/div[contains(@class, "bg-[#B5BBC6]")]';

export function miniMode(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$(MINI_MODE);
}

/** The connection status indicator inside the mini mode layout, which leaves the mini mode. */
export function miniModeIndicator(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$(`${MINI_MODE}/div[@title="Toggle mini mode"]`);
}

/**
 * The connection status indicator in the clock of the main layout, which
 * enters the mini mode. Scoped to the clock, whose title is the clock mode's,
 * so the mini mode's own indicator cannot match.
 */
export function mainModeIndicator(browser: WebdriverIO.Browser): ChainablePromiseElement {
    return browser.$(
        '//div[contains(@title, "Click to switch to")]//div[@title="Toggle mini mode"]',
    );
}

/**
 * The element in a mini mode call queue slot (0 or 1): a button while the slot
 * holds a call, an empty placeholder div otherwise. The slot row is the mini
 * mode's only gap-3 child; its DOM order stays slot 0, slot 1 even where the
 * IndicatorRight layout reverses it visually.
 */
export function miniModeSlot(browser: WebdriverIO.Browser, index: 0 | 1): ChainablePromiseElement {
    return browser.$(`${MINI_MODE}/div[contains(@class, "gap-3")]/*[${index + 1}]`);
}

/** All call buttons the mini mode shows. */
export function miniModeButtons(browser: WebdriverIO.Browser): ChainablePromiseArray {
    return browser.$$(`${MINI_MODE}//button`);
}

/**
 * Waits until a mini mode slot is a call button labeled with the given name.
 * Labels go through MarqueeText, which may show a scrolled excerpt but always
 * carries the full label as its span's title.
 */
export async function waitForMiniModeSlot(
    browser: WebdriverIO.Browser,
    index: 0 | 1,
    label: string,
): Promise<void> {
    await browser.waitUntil(
        async () => {
            const slot = miniModeSlot(browser, index);
            return (
                (await slot.isExisting()) &&
                (await slot.getTagName()) === "button" &&
                (await slot.$(`.//span[@title="${label}"]`).isExisting())
            );
        },
        {timeoutMsg: `Mini mode slot ${index} did not show ${label}`},
    );
}

/** Waits until a mini mode slot is the empty placeholder. */
export async function waitForEmptyMiniModeSlot(
    browser: WebdriverIO.Browser,
    index: 0 | 1,
): Promise<void> {
    await browser.waitUntil(
        async () => {
            const slot = miniModeSlot(browser, index);
            return (await slot.isExisting()) && (await slot.getTagName()) === "div";
        },
        {timeoutMsg: `Mini mode slot ${index} did not become empty`},
    );
}

/**
 * Presses and releases the primary mouse button on an element without moving.
 * The mini mode indicator acts on mouseup, after the drag hook has seen the
 * mousedown, so click(), which fires neither, cannot operate it. Both events
 * carry the same screen position, which the drag hook reads as a click.
 */
export async function pressAndRelease(
    browser: WebdriverIO.Browser,
    element: Target,
): Promise<void> {
    const el = await element;
    await browser.execute((node: HTMLElement) => {
        const rect = node.getBoundingClientRect();
        const init: MouseEventInit = {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: rect.x + rect.width / 2,
            clientY: rect.y + rect.height / 2,
            screenX: 100,
            screenY: 100,
        };
        node.dispatchEvent(new MouseEvent("mousedown", {...init, buttons: 1}));
        node.dispatchEvent(new MouseEvent("mouseup", {...init, buttons: 0}));
    }, el);
}

/**
 * Leaves the mini mode and enters it again as fast as a double click would:
 * presses and releases the mini indicator, then clicks the main layout's
 * indicator in the first animation frame it exists, all inside one script so
 * no WebDriver round trip widens the gap. Returns whether the main indicator
 * appeared within the timeout.
 */
export async function leaveAndReenterMiniMode(
    browser: WebdriverIO.Browser,
    timeoutMs: number = 5_000,
): Promise<boolean> {
    const mini = await miniModeIndicator(browser);
    return browser.execute(
        async (node: HTMLElement, mainSelector: string, timeout: number) => {
            const init: MouseEventInit = {
                bubbles: true,
                cancelable: true,
                button: 0,
                screenX: 100,
                screenY: 100,
            };
            node.dispatchEvent(new MouseEvent("mousedown", {...init, buttons: 1}));
            node.dispatchEvent(new MouseEvent("mouseup", {...init, buttons: 0}));
            const deadline = Date.now() + timeout;
            while (Date.now() < deadline) {
                const main = document.querySelector<HTMLElement>(mainSelector);
                if (main !== null) {
                    main.click();
                    return true;
                }
                await new Promise(resolve => requestAnimationFrame(resolve));
            }
            return false;
        },
        mini,
        // CSS twin of mainModeIndicator: the clock's indicator, never the mini one.
        '[title*="Click to switch to"] [title="Toggle mini mode"]',
        timeoutMs,
    );
}
