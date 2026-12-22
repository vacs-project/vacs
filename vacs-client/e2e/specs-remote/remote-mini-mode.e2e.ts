import {restartApps} from "../helpers/app-control.ts";
import {loginAndConnect, resetMockState} from "../helpers/auth.ts";
import {
    click,
    getClient,
    mainModeIndicator,
    miniMode,
    miniModeButtons,
    selectOption,
    STATUS_INDICATOR,
} from "../helpers/browser.ts";
import {closeRemoteBrowser, openRemoteBrowser, setRemoteEnabled} from "../helpers/remote.ts";
import {invokeCommand, waitForWindowSize} from "../helpers/window.ts";

const APP_CID = "10000004";

const SETTINGS_BUTTON = '//button[.//img[@alt="Settings"]]';
const LAYOUT_SELECT = 'select[name="mini-mode-layout"]';

async function openAdvancedSettings(browser: WebdriverIO.Browser): Promise<void> {
    await click(browser, browser.$(SETTINGS_BUTTON));
    const advanced = browser.$('//button[./p[text()="Advanced"]]');
    await advanced.waitForDisplayed();
    await click(browser, advanced);
    await browser.$(LAYOUT_SELECT).waitForDisplayed();
}

async function closeSettings(browser: WebdriverIO.Browser): Promise<void> {
    await click(browser, browser.$(SETTINGS_BUTTON));
    await browser.$('//p[text()="Settings"]').waitForDisplayed({reverse: true});
}

async function waitForBackendLayout(app: WebdriverIO.Browser, layout: string): Promise<void> {
    await app.waitUntil(
        async () =>
            (await invokeCommand<{layout: string}>(app, "app_get_mini_mode_config")).layout ===
            layout,
        {timeoutMsg: `The backend did not store the ${layout} layout`},
    );
}

describe("Remote mini mode", function () {
    this.timeout(120_000);

    beforeEach(async () => {
        // A page left on the remote frontend would hydrate into the next app.
        await closeRemoteBrowser();
        await resetMockState();
        await restartApps();

        const clientA = getClient("clientA");
        await loginAndConnect(clientA, APP_CID);
        await setRemoteEnabled(clientA, true);
    });

    afterEach(async () => {
        await closeRemoteBrowser();
    });

    it("should resize the desktop mini window when a remote browser changes the layout", async () => {
        const clientA = getClient("clientA");

        await openAdvancedSettings(clientA);
        await selectOption(clientA, LAYOUT_SELECT, "IndicatorRight");
        await waitForBackendLayout(clientA, "IndicatorRight");
        await closeSettings(clientA);

        await click(clientA, mainModeIndicator(clientA));
        await miniMode(clientA).waitForDisplayed({
            timeoutMsg: "The desktop did not enter mini mode",
        });
        await waitForWindowSize(clientA, 328, 48, "on entering the mini mode");

        const remoteBrowser = await openRemoteBrowser();
        await remoteBrowser.$(STATUS_INDICATOR).waitForExist();
        if (await remoteBrowser.$('//div[@title="Toggle mini mode"]').isExisting()) {
            throw new Error('The remote indicator offers "Toggle mini mode"');
        }

        await openAdvancedSettings(remoteBrowser);
        await remoteBrowser.waitUntil(
            async () => (await remoteBrowser.$(LAYOUT_SELECT).getValue()) === "IndicatorRight",
            {timeoutMsg: "The remote layout select does not show the desktop's layout"},
        );

        await selectOption(remoteBrowser, LAYOUT_SELECT, "IndicatorOnly");
        await waitForWindowSize(clientA, 48, 48, "after the remote picked IndicatorOnly");
        await clientA.waitUntil(async () => (await miniModeButtons(clientA).length) === 0, {
            timeoutMsg: "The desktop mini mode still shows call queue slots for IndicatorOnly",
        });

        // The remote page drops a change made while its previous save is still in flight.
        await remoteBrowser.waitUntil(
            async () => {
                await selectOption(remoteBrowser, LAYOUT_SELECT, "IndicatorLeft");
                const config = await invokeCommand<{layout: string}>(
                    clientA,
                    "app_get_mini_mode_config",
                );
                return config.layout === "IndicatorLeft";
            },
            {timeoutMsg: "The desktop did not store the IndicatorLeft layout picked remotely"},
        );
        await waitForWindowSize(clientA, 328, 48, "after the remote picked IndicatorLeft");
    });
});
