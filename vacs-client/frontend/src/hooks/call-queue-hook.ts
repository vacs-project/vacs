import {canAcceptIncomingCall, useCallStore} from "../stores/call-store.ts";
import {invokeSafe, invokeStrict} from "../error.ts";
import {Call} from "../types/call.ts";
import {useProfileStationKeys} from "../stores/profile-store.ts";
import {useAuthStore} from "../stores/auth-store.ts";
import {useClientsStore} from "../stores/clients-store.ts";
import {useSettingsStore} from "../stores/settings-store.ts";
import {CallStateColors, getCallStateColors} from "../utils/call-state-colors.ts";
import {useBlinkStore} from "../stores/blink-store.ts";
import {callDisplayLabel, CallLabel, incomingCallLabel} from "../utils/call-label.ts";

/** Everything needed to render one button of the call queue, independent of its size or layout. */
export type CallQueueButton = CallStateColors & {
    label: CallLabel;
    onClick: () => Promise<void>;
};

/** The button for the current call (accepted, outgoing, rejected or errored), if there is one. */
export function useCallDisplayButton(): CallQueueButton | undefined {
    const blink = useBlinkStore(state => state.blink);
    const callDisplay = useCallStore(state => state.callDisplay);
    const {endCall, dismissRejectedCall, dismissErrorCall} = useCallStore(state => state.actions);
    const cid = useAuthStore(state => state.cid);
    const stationKeys = useProfileStationKeys();
    const clients = useClientsStore(state => state.clients);
    const enablePrio = useSettingsStore(state => state.callConfig.enablePriorityCalls);

    if (callDisplay === undefined) return undefined;

    const onClick = async () => {
        switch (callDisplay.type) {
            case "accepted":
            case "outgoing":
                try {
                    await invokeStrict("signaling_end_call", {callId: callDisplay.call.callId});
                    endCall();
                } catch {}
                break;
            case "rejected":
                dismissRejectedCall();
                break;
            case "error":
                dismissErrorCall();
                break;
        }
    };

    const colors = getCallStateColors({
        inCall: callDisplay.type === "accepted",
        isCalling: false,
        beingCalled: callDisplay.type === "outgoing",
        isRejected: callDisplay.type === "rejected",
        isError: callDisplay.type === "error",
        prio: enablePrio && callDisplay.prioTargets.length > 0,
        blink,
    });

    return {
        ...colors,
        label: callDisplayLabel(callDisplay.call, cid, stationKeys, clients),
        onClick,
    };
}

/** One answer key button per incoming call, in queue order. */
export function useAnswerKeyButtons(): CallQueueButton[] {
    const blink = useBlinkStore(state => state.blink);
    const callDisplay = useCallStore(state => state.callDisplay);
    const incomingCalls = useCallStore(state => state.incomingCalls);
    const stationKeys = useProfileStationKeys();
    const clients = useClientsStore(state => state.clients);
    const enablePrio = useSettingsStore(state => state.callConfig.enablePriorityCalls);
    const endActiveCallOnAccept = useSettingsStore(state => state.callConfig.endActiveCallOnAccept);

    const acceptCall = async (call: Call) => {
        if (!canAcceptIncomingCall(callDisplay, endActiveCallOnAccept)) return;

        await invokeSafe("signaling_accept_call", {callId: call.callId});
    };

    return incomingCalls.map(call => ({
        ...getCallStateColors({
            inCall: false,
            isCalling: true,
            beingCalled: false,
            isRejected: false,
            isError: false,
            prio: call.prio && enablePrio,
            blink,
        }),
        label: incomingCallLabel(call, stationKeys, clients),
        onClick: () => acceptCall(call),
    }));
}
