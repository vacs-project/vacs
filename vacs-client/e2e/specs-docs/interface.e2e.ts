import path from "node:path";
import {fileURLToPath} from "node:url";
import {PNG} from "pngjs";
import type {ChainablePromiseElement} from "webdriverio";
import {clearPersistedClientSettings, restartApps} from "../helpers/app-control.ts";
import {authenticate, loginAndConnectAs, resetMockState} from "../helpers/auth.ts";
import {
    click,
    frequencyObjects,
    getClient,
    mainModeIndicator,
    miniMode,
    miniModeIndicator,
    miniModeSlot,
    mockCommand,
    pageCycleButton,
    pageCycleCell,
    pageTab,
    splitResizeHandle,
    waitForCallColor,
    waitForMiniModeSlot,
    waitForOutgoingCall,
} from "../helpers/browser.ts";
import {annotate, ANNOTATION_COLORS, clearAnnotations} from "../helpers/annotate.ts";
import {
    acceptIncoming,
    activeCallId,
    applyFixtures,
    applyTrackAudioMocks,
    captureLit,
    capturePhase,
    CID_A,
    CID_B,
    CID_C,
    CID_D,
    CID_PROFILE,
    CLOCK_CELL,
    closeRawClients,
    connectRaw,
    connectWithTestProfile,
    DESKTOP_CAPABILITIES,
    emitEvent,
    infoCell,
    KEY_E1,
    KEY_N1,
    KEY_PRA_LW,
    KEY_WITHOUT_STATION,
    loadTestProfile,
    MISSION_BUTTON,
    NEXT_VERSION,
    POSITION_A,
    radioStation,
    refetchCapabilities,
    refetchSettings,
    setupTabbed,
    stationKey,
    STATUS_INDICATOR,
    TABBED_POSITION,
    tabButton,
    VERSION,
    waitForConnectedCall,
} from "../helpers/docs.ts";
import {
    captureElement,
    captureFrame,
    captureRect,
    captureWindow,
    viewportRect,
    writeImage,
} from "../helpers/screenshot.ts";
import {invokeCommand, waitForWindowSize} from "../helpers/window.ts";
import type {Target} from "../helpers/browser.ts";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

const SPLIT_PROFILE = path.resolve(__dirname, "..", "fixtures", "profile-docs-split.json");
const CYCLE_PROFILE = path.resolve(__dirname, "..", "fixtures", "profile-cycle.json");
const SIX_TABS_PROFILE = path.resolve(__dirname, "..", "fixtures", "profile-docs-six-tabs.json");
const OVERFLOW_PROFILE = path.resolve(__dirname, "..", "fixtures", "profile-overflow.json");
const MIXED_COLUMNS_PROFILE = path.resolve(
    __dirname,
    "..",
    "fixtures",
    "profile-mixed-view-columns.json",
);

const UPDATE_CELL = infoCell(`UPDATE AVAILABLE (v${NEXT_VERSION})`);
/** The grid of direct access keys of the selected tab. */
const DIRECT_ACCESS_GRID = '(//div[contains(@class, "grid-flow-col")])[1]';
/** The row of tab buttons in the bottom right. */
const TAB_ROW = `${tabButton("EC")}/../..`;
/** The button cycling through tab sets when a profile has more than four tabs. */
const TAB_SET_BUTTON = '//button[.//img[@alt="<->"]]';

/** Fails when a session update replaced the loaded profile or header before the capture. */
async function assertStillShown(
    browser: WebdriverIO.Browser,
    profileElement: ChainablePromiseElement,
) {
    for (const element of [profileElement, browser.$(infoCell(POSITION_A))]) {
        if (!(await element.isDisplayed())) {
            throw new Error(`${String(element.selector)} was gone after the capture`);
        }
    }
}

/** The strip of the window below the header, which the connect page image shows. */
async function belowHeader(browser: WebdriverIO.Browser) {
    const viewport = await viewportRect(browser);
    const top = await browser.execute(
        (selector: string) =>
            (
                document.evaluate(
                    selector,
                    document,
                    null,
                    XPathResult.FIRST_ORDERED_NODE_TYPE,
                    null,
                ).singleNodeValue as Element
            ).getBoundingClientRect().bottom,
        CLOCK_CELL,
    );
    return {...viewport, y: top, height: viewport.height - top};
}

type MiniModeLayout = "IndicatorLeft" | "IndicatorRight" | "IndicatorOnly";

const MINI_MODE_SIZE: Record<MiniModeLayout, [number, number]> = {
    IndicatorLeft: [328, 48],
    IndicatorRight: [328, 48],
    IndicatorOnly: [48, 48],
};

/** The station of the tabbed position, which the waiting call in the mini window targets. */
const TABBED_STATION = "LOWW_APP";

/** Puts clientA in a call with ACC E1 on the tabbed position, optionally with ACC N1 waiting. */
async function setupMiniModeCalls(options: {waiting: boolean}): Promise<void> {
    const clientA = getClient("clientA");
    await setupTabbed();
    await click(clientA, clientA.$(KEY_E1));
    await acceptIncoming(getClient("clientB"));
    await waitForCallColor(clientA, clientA.$(KEY_E1), {active: true});
    await waitForConnectedCall(clientA);
    if (!options.waiting) return;

    // One client places one call at a time, so the waiting call needs its own.
    const north = await connectRaw(CID_PROFILE, "LOVV_N_CTR");
    north.inviteTarget(
        {station: TABBED_STATION},
        {source: {positionId: "LOVV_N_CTR", stationId: "LOVV_N1"}},
    );
}

/** Sets the mini mode layout and enters the mini mode through the status indicator. */
async function enterMiniMode(layout: MiniModeLayout): Promise<void> {
    const clientA = getClient("clientA");
    const config = await invokeCommand<{layout: MiniModeLayout; marqueeEnabled: boolean}>(
        clientA,
        "app_get_mini_mode_config",
    );
    await invokeCommand(clientA, "app_set_mini_mode_config", {miniModeConfig: {...config, layout}});
    await refetchSettings("clientA");
    // Linux keeps the mini window's corners square, so capture it as Windows.
    await mockCommand("clientA", "app_platform_capabilities", {
        resolve: {...DESKTOP_CAPABILITIES, platform: "Windows"},
    });
    await refetchCapabilities("clientA");

    await click(clientA, mainModeIndicator(clientA));
    await miniMode(clientA).waitForDisplayed({timeoutMsg: "The mini mode layout did not show"});
    await waitForWindowSize(clientA, ...MINI_MODE_SIZE[layout], `in the ${layout} mini window`);
    // The settings refetch races the click, so wait for the layout to follow it.
    await clientA.waitUntil(
        async () => {
            const slot = miniModeSlot(clientA, 0);
            if (layout === "IndicatorOnly") return !(await slot.isExisting());
            if (!(await slot.isExisting())) return false;
            const indicatorX = (await miniModeIndicator(clientA).getLocation()).x;
            const slotX = (await slot.getLocation()).x;
            return layout === "IndicatorLeft" ? indicatorX < slotX : indicatorX > slotX;
        },
        {timeoutMsg: `The mini window did not take the ${layout} layout`},
    );
    await clientA.waitUntil(
        async () =>
            clientA.execute(() => {
                const root = document.getElementById("root");
                return !!root && getComputedStyle(root).borderTopLeftRadius !== "0px";
            }),
        {timeoutMsg: "The mini window did not round its corners"},
    );
}

/** Whether a mini mode slot shows the green half of its blink. */
function miniModeSlotLit(browser: WebdriverIO.Browser, index: 0 | 1): () => Promise<boolean> {
    return async () =>
        ((await miniModeSlot(browser, index).getAttribute("class")) ?? "").includes("bg-[#4b8747]");
}

/** White space around the annotated mini window: room for the badges above, a border elsewhere. */
const MINI_MODE_MARGIN = {top: 32, side: 12};
const MINI_MODE_CANVAS = "vacs-docs-mini-mode-canvas";

/**
 * Writes a mini window capture with numbered callouts above the given elements. The mini window
 * has no room around its contents for the badges, so the capture is laid onto a blank page in
 * clientC and annotated there.
 */
async function writeAnnotatedMiniWindow(
    png: PNG,
    callouts: {element: Target; badge: number}[],
    name: string,
): Promise<void> {
    const clientA = getClient("clientA");
    const clientC = getClient("clientC");
    const rects = await Promise.all(
        callouts.map(async ({element}) =>
            clientA.execute(
                (el: HTMLElement) => {
                    const r = el.getBoundingClientRect();
                    return {x: r.x, y: r.y, width: r.width, height: r.height};
                },
                await element,
            ),
        ),
    );
    const scale = png.width / (await clientA.execute(() => window.innerWidth));
    const width = png.width / scale;
    const height = png.height / scale;

    await clientC.execute(
        async (
            id: string,
            source: string,
            size: {width: number; height: number},
            margin: {top: number; side: number},
            marks: {x: number; y: number; width: number; height: number}[],
        ) => {
            const place = (el: HTMLElement, rect: typeof size & {x: number; y: number}) =>
                Object.assign(el.style, {
                    position: "absolute",
                    left: `${margin.side + rect.x}px`,
                    top: `${margin.top + rect.y}px`,
                    width: `${rect.width}px`,
                    height: `${rect.height}px`,
                });
            const canvas = document.createElement("div");
            canvas.id = id;
            Object.assign(canvas.style, {
                position: "fixed",
                inset: "0",
                background: "#ffffff",
                zIndex: "2147483646",
            });
            const image = document.createElement("img");
            image.src = source;
            place(image, {x: 0, y: 0, ...size});
            canvas.append(image);
            marks.forEach((rect, i) => {
                const mark = document.createElement("div");
                mark.id = `${id}-${i}`;
                place(mark, rect);
                canvas.append(mark);
            });
            document.body.append(canvas);
            await image.decode();
        },
        MINI_MODE_CANVAS,
        `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`,
        {width, height},
        MINI_MODE_MARGIN,
        rects,
    );

    await annotate(
        clientC,
        callouts.map(({badge}, i) => ({
            target: `#${MINI_MODE_CANVAS}-${i}`,
            badge,
            place: "above",
        })),
    );
    await captureRect(clientC, name, {
        x: 0,
        y: 0,
        width: width + 2 * MINI_MODE_MARGIN.side,
        height: height + MINI_MODE_MARGIN.top + MINI_MODE_MARGIN.side,
    });
    await clearAnnotations(clientC);
    await clientC.execute((id: string) => document.getElementById(id)?.remove(), MINI_MODE_CANVAS);
}

/** The bottom `height` CSS pixels of the window. */
async function bottomStrip(browser: WebdriverIO.Browser, height: number) {
    const viewport = await viewportRect(browser);
    return {...viewport, y: viewport.height - height, height};
}

describe("Documentation screenshots: interface", function () {
    this.timeout(120_000);

    beforeEach(async () => {
        await resetMockState();
        await restartApps();
    });

    afterEach(() => closeRawClients());

    it("captures the login page", async () => {
        const clientA = getClient("clientA");
        await clientA.$("button=Login via VATSIM").waitForDisplayed();
        await applyFixtures(clientA, "clientA");

        await captureWindow(clientA, "using-vacs/login.png");
    });

    it("captures the connect page and the update notification", async () => {
        const clientA = getClient("clientA");
        await authenticate(clientA, CID_A);
        await clientA.$("button=Connect").waitForDisplayed();
        await applyFixtures(clientA, "clientA");

        await captureRect(clientA, "using-vacs/connect.png", await belowHeader(clientA));

        await applyFixtures(clientA, "clientA", {newVersion: NEXT_VERSION});
        await clientA.$(UPDATE_CELL).waitForDisplayed();
        await annotate(clientA, [{target: UPDATE_CELL}]);
        await captureWindow(clientA, "getting-started/update_available.png");
        await captureRect(clientA, "using-vacs/update_not.png", {
            ...(await viewportRect(clientA)),
            height: 288,
        });
        await clearAnnotations(clientA);
    });

    it("captures the mission page", async () => {
        const clientA = getClient("clientA");
        await authenticate(clientA, CID_A);
        await clientA.$("button=Connect").waitForDisplayed();
        await applyFixtures(clientA, "clientA");

        await click(clientA, clientA.$(MISSION_BUTTON));
        const mission = clientA.$('//p[text()="Mission"]');
        await mission.waitForDisplayed();
        await captureWindow(clientA, "using-vacs/mission.png");

        // Loaded through the backend command with a path, since the button
        // opens a native file dialog. The button is pressed anyway, with the
        // dialog mocked, so the page also holds the path its reload and unload
        // buttons need.
        await loadTestProfile(clientA, SIX_TABS_PROFILE);
        await mockCommand("clientA", "app_load_test_profile", {resolve: SIX_TABS_PROFILE});
        // Loading a profile leaves the mission page for the profile's phone page.
        await clientA.waitUntil(
            async () => {
                if (await clientA.$('//p[text()="Mission"]').isDisplayed()) return true;
                await click(clientA, clientA.$(MISSION_BUTTON));
                return false;
            },
            {timeoutMsg: "The mission page did not reopen"},
        );
        await click(clientA, clientA.$('//button[.//p[text()="Load test profile"]]'));
        await clientA.$('//*[text()="Unavailable while using a profile"]').waitForDisplayed();
        const reload = clientA.$('//button[.//img[@alt="Reload"]]');
        await clientA.waitUntil(async () => await reload.isEnabled(), {
            timeoutMsg: "The test profile buttons did not unlock",
        });
        await captureWindow(clientA, "using-vacs/mission_test_profile.png");
    });

    it("captures the top status bar", async () => {
        const clientA = getClient("clientA");
        await setupTabbed({neighbor: "silent"});
        await applyFixtures(clientA, "clientA", {newVersion: NEXT_VERSION});

        // A call that went unanswered, for the error reason in the header.
        await click(clientA, clientA.$(KEY_N1));
        await waitForOutgoingCall(clientA);
        const callId = await activeCallId("clientA");
        if (callId === null) throw new Error("No outgoing call to time out");
        await emitEvent("clientA", "webrtc:call-error", {
            callId,
            origin: {type: "targets", value: [{station: "LOVV_N1"}]},
            reason: "Remote Target did not answer",
        });
        const errorCell = infoCell("Remote Target did not answer");
        await clientA.$(errorCell).waitForDisplayed();

        // The cells span the header's width, so the callouts anchor on their
        // text instead: badges beside the cell would sit in the next cell.
        const cells = {
            cid: infoCell(CID_A),
            position: infoCell(TABBED_POSITION),
            version: infoCell(`Version: v${VERSION}`),
            update: UPDATE_CELL,
            error: errorCell,
        };
        await clientA.execute((selectors: Record<string, string>) => {
            for (const [name, selector] of Object.entries(selectors)) {
                const cell = document.evaluate(
                    selector,
                    document,
                    null,
                    XPathResult.FIRST_ORDERED_NODE_TYPE,
                    null,
                ).singleNodeValue as Element;
                const span = document.createElement("span");
                span.dataset.docsCallout = name;
                span.append(...Array.from(cell.childNodes));
                cell.append(span);
            }
        }, cells);
        const text = (name: string) => `//span[@data-docs-callout="${name}"]`;

        // In the order the page lists the bar's contents.
        await annotate(clientA, [
            {target: `${CLOCK_CELL}/div[1]/p`, badge: 1, place: "right", box: false},
            {target: text("cid"), badge: 2, place: "left", box: false},
            {target: text("position"), badge: 3, place: "left", box: false},
            {target: text("version"), badge: 4, place: "left", box: false},
            {target: text("update"), badge: 5, place: "left", box: false},
            {target: STATUS_INDICATOR, badge: 6, place: "below", box: false},
            {target: text("error"), badge: 7, place: "left", box: false},
        ]);
        await captureLit(clientA, "interface/topbar.png", {
            rect: {...(await viewportRect(clientA)), height: 280},
        });
        await clearAnnotations(clientA);
    });

    it("captures the direct access page", async () => {
        const clientA = getClient("clientA");
        await setupTabbed();

        // Numbered as in the overview page's list of key states; the two
        // unnumbered boxes mark the page and one key, the terms it defines.
        await annotate(clientA, [
            {target: DIRECT_ACCESS_GRID, color: ANNOTATION_COLORS.blue},
            {
                target: stationKey(["APP", "VP-EC", "129050"]),
                color: ANNOTATION_COLORS.violet,
            },
            {target: KEY_WITHOUT_STATION, badge: 1},
            {target: KEY_E1, badge: 2},
            {target: KEY_PRA_LW, badge: 3},
            {target: stationKey(["APP", "VM-EC", "125175"]), badge: 4},
        ]);
        await captureWindow(clientA, "interface/directaccesspage.png");
        await clearAnnotations(clientA);
    });

    it("captures the tabbed layout overview and its tabs", async () => {
        const clientA = getClient("clientA");
        await setupTabbed();

        await annotate(clientA, [
            {target: KEY_E1, badge: 1, place: "top-right"},
            {target: DIRECT_ACCESS_GRID, badge: 2, place: "top-left"},
            {target: TAB_ROW, badge: 3, place: "top-left"},
        ]);
        await captureWindow(clientA, "interface/tabbed_annot.png");
        await clearAnnotations(clientA);

        await annotate(clientA, [{target: TAB_ROW}]);
        await captureRect(clientA, "interface/tabs.png", await bottomStrip(clientA, 444));
        await clearAnnotations(clientA);
    });

    it("captures the bottom control bar", async () => {
        const clientA = getClient("clientA");
        await loginAndConnectAs(clientA, CID_A, POSITION_A);
        await applyFixtures(clientA, "clientA");

        await captureRect(clientA, "interface/bottom.png", await bottomStrip(clientA, 133));
    });

    it("captures the tab set selector of a profile with six tabs", async () => {
        const clientA = getClient("clientA");
        // Online neighbors, so the keys above the tab row look like they do
        // on a staffed position.
        await connectRaw(CID_B, POSITION_A);
        await connectRaw(CID_C, "LOWW_D_APP");
        await connectRaw(CID_D, "LOWW_I_APP");
        await connectWithTestProfile(clientA, "clientA", SIX_TABS_PROFILE);

        const selector = clientA.$(TAB_SET_BUTTON);
        await selector.waitForDisplayed();
        await clientA.$(KEY_E1).waitForDisplayed();
        await annotate(clientA, [{target: TAB_SET_BUTTON}]);
        await captureRect(clientA, "interface/dasel.png", await bottomStrip(clientA, 442));
        await assertStillShown(clientA, selector);
        await clearAnnotations(clientA);

        await click(clientA, selector);
        await clientA.$(tabButton("DA 5")).waitForDisplayed();
        await captureRect(clientA, "interface/da56.png", await bottomStrip(clientA, 384));
        await assertStillShown(clientA, clientA.$(tabButton("DA 5")));
    });

    it("captures the mixed page of a split view profile", async () => {
        const clientA = getClient("clientA");
        await connectWithTestProfile(clientA, "clientA", SPLIT_PROFILE, () =>
            applyTrackAudioMocks("clientA", "VoiceConnected", [
                radioStation("LOVV_CTR", 134_350_000, {rx: true, tx: true}),
                radioStation("LOWW_APP", 134_675_000, {rx: true}),
                radioStation("LOWW_TWR", 119_400_000),
            ]),
        );

        await pageTab(clientA, "Radio").waitForDisplayed();
        await splitResizeHandle(clientA).waitForExist();
        await clientA.waitUntil(
            async () => (await frequencyObjects(clientA).getElements()).length === 3,
            {timeoutMsg: "The radio pane did not show the three mocked stations"},
        );

        // The handle is opacity-0 until hovered, and the driver cannot hover:
        // it synthesizes events rather than moving a pointer.
        const handle = await splitResizeHandle(clientA);
        await clientA.execute((el: HTMLElement) => {
            el.style.opacity = "0.3";
        }, handle);
        await captureWindow(clientA, "interface/split_view_mixed.png");
        await assertStillShown(clientA, pageTab(clientA, "Radio"));
    });

    it("captures the Page button of a cycle view profile", async () => {
        const clientA = getClient("clientA");
        await connectWithTestProfile(clientA, "clientA", CYCLE_PROFILE, () =>
            applyTrackAudioMocks("clientA", "Disconnected"),
        );

        const cycleButton = pageCycleButton(clientA);
        await cycleButton.waitForDisplayed();
        await clientA.waitUntil(
            async () =>
                ((await pageCycleCell(clientA, "M").getAttribute("class")) ?? "").includes(
                    "bg-gray-400",
                ),
            {timeoutMsg: "The Page button did not highlight the mixed page"},
        );

        await captureElement(clientA, cycleButton, "interface/page_cycle_button.png", {padding: 8});
        await assertStillShown(clientA, cycleButton);
    });

    it("captures the cues for hidden content in the mixed view", async () => {
        const clientA = getClient("clientA");
        await connectWithTestProfile(clientA, "clientA", OVERFLOW_PROFILE, () =>
            applyTrackAudioMocks(
                "clientA",
                "VoiceConnected",
                Array.from({length: 24}, (_, i) =>
                    radioStation(`LOVV_S${i + 1}`, 134_000_000 + i * 25_000, {rx: i % 3 === 0}),
                ),
            ),
        );

        await clientA.$(tabButton("WIDE")).waitForDisplayed();
        await pageTab(clientA, "Radio").waitForDisplayed();
        await splitResizeHandle(clientA).waitForExist();
        await clientA.waitUntil(
            async () => (await frequencyObjects(clientA).getElements()).length === 24,
            {timeoutMsg: "The radio pane did not show the 24 mocked stations"},
        );

        await captureWindow(clientA, "interface/hidden_content.png");
        await assertStillShown(clientA, clientA.$(tabButton("WIDE")));
    });

    it("captures the mixed view of a profile that sets its key columns", async () => {
        const clientA = getClient("clientA");
        await connectWithTestProfile(clientA, "clientA", MIXED_COLUMNS_PROFILE, () =>
            applyTrackAudioMocks("clientA", "VoiceConnected", [
                radioStation("LOVV_CTR", 134_350_000, {rx: true, tx: true}),
                radioStation("LOWW_APP", 134_675_000, {rx: true}),
                radioStation("LOWW_TWR", 119_400_000),
            ]),
        );

        await pageTab(clientA, "Radio").waitForDisplayed();
        await splitResizeHandle(clientA).waitForExist();
        await click(clientA, clientA.$(tabButton("5")));
        await clientA.waitUntil(
            async () => (await frequencyObjects(clientA).getElements()).length === 3,
            {timeoutMsg: "The radio pane did not show the three mocked stations"},
        );

        await captureWindow(clientA, "interface/split_view_columns.png");
        await assertStillShown(clientA, clientA.$(tabButton("5")));
    });

    describe("mini mode", () => {
        // The layout and window state the cases leave in client.toml would
        // otherwise reach the next spec's settings images. Restarted first,
        // so no instance writes the file again after it is gone.
        after(async () => {
            await restartApps();
            clearPersistedClientSettings();
        });

        it("captures the mini window with a call and a waiting call", async () => {
            const clientA = getClient("clientA");
            await setupMiniModeCalls({waiting: true});
            await enterMiniMode("IndicatorLeft");
            await waitForMiniModeSlot(clientA, 1, "ACC N1 EC");

            const png = await capturePhase(clientA, miniModeSlotLit(clientA, 1), true);
            // What's New shows the window without callouts, since it does not explain them.
            writeImage(png, "interface/mini_mode_plain.png");

            // Numbered as in the overview page's list of the mini window's parts.
            await writeAnnotatedMiniWindow(
                png,
                [
                    {element: miniModeIndicator(clientA), badge: 1},
                    {element: miniModeSlot(clientA, 0), badge: 2},
                    {element: miniModeSlot(clientA, 1), badge: 3},
                ],
                "interface/mini_mode.png",
            );
        });

        it("captures the mini window with the indicator on the right", async () => {
            const clientA = getClient("clientA");
            await setupMiniModeCalls({waiting: true});
            await enterMiniMode("IndicatorRight");
            await waitForMiniModeSlot(clientA, 1, "ACC N1 EC");

            const png = await capturePhase(clientA, miniModeSlotLit(clientA, 1), true);
            writeImage(png, "interface/mini_mode_indicator_right.png");
        });

        it("captures the mini window with only the indicator", async () => {
            const clientA = getClient("clientA");
            await setupMiniModeCalls({waiting: false});
            await enterMiniMode("IndicatorOnly");

            writeImage(await captureFrame(clientA), "interface/mini_mode_indicator_only.png");
        });
    });
});
