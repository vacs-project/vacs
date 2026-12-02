import path from "node:path";
import {fileURLToPath} from "node:url";
import {restartApps} from "../helpers/app-control.ts";
import {loginAndConnect, resetMockState} from "../helpers/auth.ts";
import {click, getClient, selectOption} from "../helpers/browser.ts";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const BROKEN_DEFAULT_OUTPUT = path.resolve(
    __dirname,
    "..",
    "fixtures",
    "mock-audio-broken-default-output.toml",
);

const CID_A = "10000004";

const FALLBACK_NOTICE = "p*=falling back to next best option";

async function dismissFallbackNotice(browser: WebdriverIO.Browser): Promise<void> {
    const fallbackNotice = await browser.$(FALLBACK_NOTICE);
    await fallbackNotice.waitForDisplayed();
    await click(browser, fallbackNotice);
    await fallbackNotice.waitForDisplayed({reverse: true});
}

async function openSettings(browser: WebdriverIO.Browser): Promise<void> {
    const settingsButton = await browser.$('//button[.//img[@alt="Settings"]]');
    await settingsButton.waitForDisplayed();
    await click(browser, settingsButton);
}

describe("Audio Device Fallback", () => {
    beforeEach(async () => {
        process.env.VACS_MOCK_AUDIO_CONFIG = BROKEN_DEFAULT_OUTPUT;
        await resetMockState();
        await restartApps();
    });

    after(async () => {
        delete process.env.VACS_MOCK_AUDIO_CONFIG;
        await restartApps();
    });

    it("should start on another device when the default output fails to start", async () => {
        const clientA = getClient("clientA");

        // Raised before the frontend loaded, so it only shows if app_frontend_ready returns it.
        await dismissFallbackNotice(clientA);

        await loginAndConnect(clientA, CID_A);
    });

    it("should keep the current output when selecting a device that fails to start", async () => {
        const clientA = getClient("clientA");
        await dismissFallbackNotice(clientA);
        await openSettings(clientA);

        const outputSelect = await clientA.$('select[name="Output"]');
        await outputSelect.waitForDisplayed();
        await outputSelect.$("option=Loading...").waitForExist({reverse: true});
        const initialDevice = await outputSelect.getValue();

        await selectOption(clientA, 'select[name="Output"]', "Broken Headset");

        const deviceError = () =>
            clientA.$("p=Audio device is not available, check if it is plugged in properly");
        await deviceError().waitForDisplayed();

        await clientA.waitUntil(async () => (await outputSelect.getValue()) === initialDevice, {
            timeoutMsg: "Failed output device switch was not rolled back",
        });
    });
});
