import {appLogLinesSince, restartApps} from "../helpers/app-control.ts";
import {loginAndConnect, resetMockState} from "../helpers/auth.ts";
import {
    callQueueSlot,
    click,
    clientKey,
    expectCallStaysConnected,
    getClient,
    MEDIA_WATCHDOG_WINDOW_MS,
    NO_INBOUND_MEDIA_LOG,
    showClientKey,
    startCallTo,
    waitForCallColor,
    waitForClientKeyGone,
    waitForConnectedCall,
} from "../helpers/browser.ts";

// Users without matching datafeed controllers: their sessions stay
// positionless (display name = CID) regardless of datafeed sync timing.
const CID_A = "10000004";
const CID_B = "10000005";

describe("Call Flow", () => {
    beforeEach(async () => {
        await resetMockState();
        await restartApps();

        const clientA = getClient("clientA");
        const clientB = getClient("clientB");
        await loginAndConnect(clientA, CID_A);
        await loginAndConnect(clientB, CID_B);
    });

    it("should show an outgoing call on both sides and cancel it via END", async () => {
        const clientA = getClient("clientA");
        const clientB = getClient("clientB");

        await startCallTo(clientA, CID_B);

        // Caller sees the outgoing call in the call display slot, callee sees
        // an incoming answer key.
        const outgoingSlot = callQueueSlot(clientA, CID_B);
        await outgoingSlot.waitForDisplayed();
        const answerKey = callQueueSlot(clientB, CID_A);
        await answerKey.waitForDisplayed();

        const endButton = await clientA.$("button=END");
        await click(clientA, endButton);

        await outgoingSlot.waitForDisplayed({reverse: true});
        await answerKey.waitForDisplayed({reverse: true});
    });

    it("should establish a call on accept and end it from the callee", async () => {
        const clientA = getClient("clientA");
        const clientB = getClient("clientB");

        await startCallTo(clientA, CID_B);

        const answerKey = callQueueSlot(clientB, CID_A);
        await answerKey.waitForDisplayed();
        await click(clientB, answerKey);

        // Both sides show the active call: the caller's client key for the
        // callee and the callee's call display slot turn steady green.
        await waitForCallColor(clientA, clientKey(clientA, CID_B), {active: true});
        await waitForCallColor(clientB, callQueueSlot(clientB, CID_A), {active: true});

        // Give WebRTC a moment to negotiate, then verify the media connection
        // did not fail: no disconnected indicator and the call is still active.
        await clientA.pause(1500);
        const disconnectedIconA = await clientA.$('img[alt="Disconnected"]');
        await disconnectedIconA.waitForDisplayed({reverse: true});
        const disconnectedIconB = await clientB.$('img[alt="Disconnected"]');
        await disconnectedIconB.waitForDisplayed({reverse: true});
        await waitForCallColor(clientA, clientKey(clientA, CID_B), {active: true});

        // The callee ends the call by clicking the caller's client key.
        await click(clientB, await showClientKey(clientB, CID_A));

        await callQueueSlot(clientA, CID_B).waitForDisplayed({reverse: true});
        await callQueueSlot(clientB, CID_A).waitForDisplayed({reverse: true});
        await waitForCallColor(clientA, clientKey(clientA, CID_B), {active: false});
    });

    describe("media watchdog", function () {
        this.timeout(90_000);

        it("should keep an established call connected past the first-RTP timeout", async () => {
            const clientA = getClient("clientA");
            const clientB = getClient("clientB");
            const since = new Date();

            await startCallTo(clientA, CID_B);
            const answerKey = callQueueSlot(clientB, CID_A);
            await answerKey.waitForDisplayed();
            await click(clientB, answerKey);

            await waitForConnectedCall(clientA);
            await waitForConnectedCall(clientB);

            await expectCallStaysConnected({clientA, clientB}, MEDIA_WATCHDOG_WINDOW_MS);

            await waitForCallColor(clientA, clientKey(clientA, CID_B), {active: true});
            await waitForCallColor(clientB, callQueueSlot(clientB, CID_A), {active: true});

            const warnings = appLogLinesSince(since, NO_INBOUND_MEDIA_LOG);
            if (warnings.length > 0) {
                throw new Error(`Media watchdog fired:\n${warnings.join("\n")}`);
            }
        });
    });

    it("should place a call by CID via the dial pad", async () => {
        const clientA = getClient("clientA");
        const clientB = getClient("clientB");

        // Open the telephone menu and switch to the dial pad tab.
        const telephoneButton = await clientA.$('//button[.//img[@alt="Telephone"]]');
        await click(clientA, telephoneButton);
        const dialPadTab = await clientA.$("button*=Dial");
        await dialPadTab.waitForDisplayed();
        await click(clientA, dialPadTab);

        // Dial the callee's CID digit by digit. Digit keys 2-9 also contain
        // their letter row (e.g. "2 ABC"), so match on the leading digit of
        // the dial pad buttons (class text-lg) instead of exact text.
        for (const digit of CID_B) {
            const digitButton = await clientA.$(
                `//button[contains(@class, "text-lg")][starts-with(normalize-space(.), "${digit}")]`,
            );
            await click(clientA, digitButton);
        }
        const callButton = await clientA.$("button=Call");
        await click(clientA, callButton);

        const answerKey = callQueueSlot(clientB, CID_A);
        await answerKey.waitForDisplayed();
        await click(clientB, answerKey);

        await waitForCallColor(clientB, callQueueSlot(clientB, CID_A), {active: true});

        // The caller ends the call via the global END button.
        const endButton = await clientA.$("button=END");
        await click(clientA, endButton);

        await callQueueSlot(clientA, CID_B).waitForDisplayed({reverse: true});
        await callQueueSlot(clientB, CID_A).waitForDisplayed({reverse: true});
    });

    it("should show a dismissable error state for calls to unknown targets", async () => {
        const clientA = getClient("clientA");

        // Dial a CID that is not connected.
        const telephoneButton = await clientA.$('//button[.//img[@alt="Telephone"]]');
        await click(clientA, telephoneButton);
        const dialPadTab = await clientA.$("button*=Dial");
        await dialPadTab.waitForDisplayed();
        await click(clientA, dialPadTab);
        for (const digit of "10101010") {
            const digitButton = await clientA.$(
                `//button[contains(@class, "text-lg")][starts-with(normalize-space(.), "${digit}")]`,
            );
            await click(clientA, digitButton);
        }
        const callButton = await clientA.$("button=Call");
        await click(clientA, callButton);

        // The call display shows the failed call blinking red.
        const errorSlot = callQueueSlot(clientA, "10101010");
        await errorSlot.waitForDisplayed();
        await clientA.waitUntil(
            async () => {
                const classes = (await errorSlot.getAttribute("class")) ?? "";
                return classes.includes("bg-red-500");
            },
            {interval: 150, timeoutMsg: "Call display did not blink red for the failed call"},
        );

        // Clicking the display dismisses the error.
        await click(clientA, errorSlot);
        await errorSlot.waitForDisplayed({reverse: true});
    });

    it("should suppress incoming calls from ignored clients", async () => {
        const clientA = getClient("clientA");
        const clientB = getClient("clientB");

        // B calls A once and cancels, leaving an entry in A's call list.
        await startCallTo(clientB, CID_A);
        const answerKey = callQueueSlot(clientA, CID_B);
        await answerKey.waitForDisplayed();
        const endButtonB = await clientB.$("button=END");
        await click(clientB, endButtonB);
        await answerKey.waitForDisplayed({reverse: true});

        // A ignores B via the call list.
        const telephoneButton = await clientA.$('//button[.//img[@alt="Telephone"]]');
        await click(clientA, telephoneButton);
        const callRow = await clientA.$(`div=${CID_B}`);
        await callRow.waitForDisplayed();
        await click(clientA, callRow);
        const ignoreButton = await clientA.$("button*=Ignore");
        await click(clientA, ignoreButton);

        // B's next call rings on B's side but never reaches A.
        await startCallTo(clientB, CID_A);
        await callQueueSlot(clientB, CID_A).waitForDisplayed();
        await clientA.pause(1500);
        await callQueueSlot(clientA, CID_B).waitForDisplayed({reverse: true});

        await click(clientB, await clientB.$("button=END"));
    });

    it("should clear the active call when the peer disconnects", async () => {
        const clientA = getClient("clientA");
        const clientB = getClient("clientB");

        await startCallTo(clientA, CID_B);

        const answerKey = callQueueSlot(clientB, CID_A);
        await answerKey.waitForDisplayed();
        await click(clientB, answerKey);

        await waitForCallColor(clientA, clientKey(clientA, CID_B), {active: true});

        // The callee disconnects from the signaling server entirely.
        await clientB.execute(async () => {
            await window.__TAURI_INTERNALS__.invoke("signaling_disconnect");
        });

        // The caller's call ends and the callee disappears from the client list.
        await callQueueSlot(clientA, CID_B).waitForDisplayed({reverse: true});
        await waitForClientKeyGone(clientA, CID_B);
    });
});
