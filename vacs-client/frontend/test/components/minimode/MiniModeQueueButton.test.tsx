import {afterEach, describe, expect, it, vi} from "vitest";

const {invoke, listen} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<() => Promise<() => void>>(() => Promise.resolve(() => {})),
}));

vi.mock("../../../src/transport", () => ({invoke, listen, isTauri: true, isRemote: () => false}));

import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/preact";
import MiniModeQueueButton from "../../../src/components/minimode/MiniModeQueueButton.tsx";
import {useCallStore} from "../../../src/stores/call-store.ts";
import {useAuthStore} from "../../../src/stores/auth-store.ts";
import {useProfileStore} from "../../../src/stores/profile-store.ts";
import {useSettingsStore} from "../../../src/stores/settings-store.ts";
import type {CallId, ClientId, ProfileId, StationId} from "../../../src/types/generic.ts";
import {makeTestCall, makeTestCallDisplay} from "../../util.ts";

const incoming = (callId: string, station: string) =>
    makeTestCall("incoming", {
        callId: callId as CallId,
        source: {clientId: `from-${callId}` as ClientId, stationId: station as StationId},
    });

const acceptedDisplay = (station: string) =>
    makeTestCallDisplay("accepted", {
        callId: "active" as CallId,
        invitedTargets: [],
        source: {clientId: "client1" as ClientId, stationId: station as StationId},
    });

function renderSlots() {
    return render(
        <>
            <MiniModeQueueButton index={0} />
            <MiniModeQueueButton index={1} />
        </>,
    );
}

const signalingCommands = () =>
    invoke.mock.calls.map(([cmd]) => cmd).filter(cmd => cmd.startsWith("signaling_"));

const buttons = () => screen.queryAllByRole("button");
const buttonTexts = () => buttons().map(b => b.textContent?.replace(/0$/, ""));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    useCallStore.getState().actions.reset();
    useProfileStore.getState().reset();
    useAuthStore.setState({cid: undefined});
    useSettingsStore.setState({
        callConfig: {...useSettingsStore.getState().callConfig, endActiveCallOnAccept: true},
    });
});

describe("MiniModeQueueButton", () => {
    it("renders two placeholders without calls", () => {
        const {container} = renderSlots();

        expect(buttons()).toHaveLength(0);
        expect(container.querySelectorAll("div.w-32")).toHaveLength(2);
    });

    it("shows the call display in slot 0 and a placeholder in slot 1", () => {
        useCallStore.setState({callDisplay: acceptedDisplay("LOWW_TWR")});

        const {container} = renderSlots();

        expect(buttonTexts()).toEqual(["LOWW TWR"]);
        expect(container.querySelectorAll("div.w-32")).toHaveLength(1);
    });

    it("shows the first incoming call in slot 1 behind the call display", () => {
        useCallStore.setState({
            callDisplay: acceptedDisplay("LOWW_TWR"),
            incomingCalls: [incoming("call1", "LOWI_APP"), incoming("call2", "LOWG_APP")],
        });

        renderSlots();

        expect(buttonTexts()).toEqual(["LOWW TWR", "LOWI APP"]);
    });

    it("shows the first two incoming calls without a call display", () => {
        useCallStore.setState({
            incomingCalls: [
                incoming("call1", "LOWI_APP"),
                incoming("call2", "LOWG_APP"),
                incoming("call3", "LOWS_APP"),
            ],
        });

        renderSlots();

        expect(buttonTexts()).toEqual(["LOWI APP", "LOWG APP"]);
    });

    it("joins a multi-line station label with a space", () => {
        useProfileStore.setState({
            profile: {
                id: "profile0" as ProfileId,
                view: "page",
                tabbed: [
                    {
                        label: ["Tab"],
                        page: {
                            rows: 1,
                            keys: [{label: ["Wien", "Tower"], stationId: "LOWW_TWR" as StationId}],
                        },
                    },
                ],
            },
        });
        useCallStore.setState({incomingCalls: [incoming("call1", "LOWW_TWR")]});

        renderSlots();

        expect(buttonTexts()).toEqual(["Wien Tower"]);
    });

    it("shows CONF for a conference invitation", () => {
        useCallStore.setState({
            incomingCalls: [
                makeTestCall("incoming", {
                    callId: "call1" as CallId,
                    invitedTargets: [{station: "LOWI_APP" as StationId}],
                }),
            ],
        });

        renderSlots();

        expect(buttonTexts()).toEqual(["CONF"]);
    });

    it("accepts the incoming call of slot 1 when clicked", async () => {
        useCallStore.setState({
            incomingCalls: [incoming("call1", "LOWI_APP"), incoming("call2", "LOWG_APP")],
        });
        renderSlots();

        fireEvent.click(buttons()[1]);

        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("signaling_accept_call", {callId: "call2"}),
        );
        expect(signalingCommands()).toEqual(["signaling_accept_call"]);
    });

    it("accepts the incoming call behind an accepted call display", async () => {
        useCallStore.setState({
            callDisplay: acceptedDisplay("LOWW_TWR"),
            incomingCalls: [incoming("call1", "LOWI_APP")],
        });
        renderSlots();

        fireEvent.click(buttons()[1]);

        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("signaling_accept_call", {callId: "call1"}),
        );
    });

    it("does not accept an incoming call while an outgoing call is displayed", () => {
        useCallStore.setState({
            callDisplay: makeTestCallDisplay("outgoing"),
            incomingCalls: [incoming("call1", "LOWI_APP")],
        });
        renderSlots();

        fireEvent.click(buttons()[1]);

        expect(signalingCommands()).toEqual([]);
    });

    it("ends the accepted call when slot 0 is clicked", async () => {
        useCallStore.setState({callDisplay: acceptedDisplay("LOWW_TWR")});
        renderSlots();

        fireEvent.click(buttons()[0]);

        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("signaling_end_call", {callId: "active"}),
        );
        await waitFor(() => expect(useCallStore.getState().callDisplay).toBeUndefined());
    });
});
