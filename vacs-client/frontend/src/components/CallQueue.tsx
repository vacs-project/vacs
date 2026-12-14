import Button from "./ui/Button.tsx";
import {canAcceptIncomingCall, someConnectionState, useCallStore} from "../stores/call-store.ts";
import {invokeSafe, invokeStrict} from "../error.ts";
import unplug from "../assets/unplug.svg";
import volumeMute from "../assets/volume-mute.svg";
import {Call, CallDisplayCall} from "../types/call.ts";
import {useProfileStationKeys} from "../stores/profile-store.ts";
import {useAuthStore} from "../stores/auth-store.ts";
import {clsx} from "clsx";
import ButtonLabel from "./ui/ButtonLabel.tsx";
import {useClientsStore} from "../stores/clients-store.ts";
import {useSettingsStore} from "../stores/settings-store.ts";
import {getCallStateColors} from "../utils/call-state-colors.ts";
import {useBlinkStore} from "../stores/blink-store.ts";
import {callDisplayLabel, incomingCallLabel} from "../utils/call-label.ts";

function CallQueue() {
    const blink = useBlinkStore(state => state.blink);
    const callDisplay = useCallStore(state => state.callDisplay);
    const incomingCalls = useCallStore(state => state.incomingCalls);
    const {endCall, dismissRejectedCall, dismissErrorCall} = useCallStore(state => state.actions);
    const stationKeys = useProfileStationKeys();
    const cid = useAuthStore(state => state.cid);
    const clients = useClientsStore(state => state.clients);
    const enablePrio = useSettingsStore(state => state.callConfig.enablePriorityCalls);
    const endActiveCallOnAccept = useSettingsStore(state => state.callConfig.endActiveCallOnAccept);

    const handleCallDisplayClick = async (call: CallDisplayCall) => {
        if (callDisplay?.type === "accepted" || callDisplay?.type === "outgoing") {
            try {
                await invokeStrict("signaling_end_call", {callId: call.callId});
                endCall();
            } catch {}
        } else if (callDisplay?.type === "rejected") {
            dismissRejectedCall();
        } else if (callDisplay?.type === "error") {
            dismissErrorCall();
        }
    };

    const handleAnswerKeyClick = async (call: Call) => {
        if (!canAcceptIncomingCall(callDisplay, endActiveCallOnAccept)) return;

        await invokeSafe("signaling_accept_call", {callId: call.callId});
    };

    const cdPrio = enablePrio && callDisplay !== undefined && callDisplay.prioTargets.length > 0;

    const {color: cdColor, highlight: cdHighlight} = getCallStateColors({
        inCall: callDisplay?.type === "accepted",
        isCalling: false,
        beingCalled: callDisplay?.type === "outgoing",
        isRejected: callDisplay?.type === "rejected",
        isError: callDisplay?.type === "error",
        prio: cdPrio,
        blink,
    });

    return (
        <div className="flex flex-col-reverse gap-2.5 pt-3 pr-px overflow-y-auto [&>button]:shrink-0 scrollbar-none">
            {/*Call Display*/}
            {callDisplay !== undefined ? (
                <div className="relative">
                    {someConnectionState(callDisplay, "disconnected") && (
                        <img
                            className="absolute top-1 left-1 h-5 w-5"
                            src={unplug}
                            alt="Disconnected"
                        />
                    )}
                    {!someConnectionState(callDisplay, "disconnected") &&
                        someConnectionState(callDisplay, "degraded") && (
                            <img
                                className="absolute top-1 left-1 h-5 w-5"
                                src={volumeMute}
                                alt="No incoming audio"
                            />
                        )}
                    <Button
                        color={cdColor}
                        highlight={cdHighlight}
                        softDisabled={true}
                        onClick={() => handleCallDisplayClick(callDisplay.call)}
                        className={clsx(
                            "h-16 text-sm [&_p]:leading-3.5",
                            cdColor === "gray" ? "p-1.5" : "p-[calc(0.375rem+1px)]",
                        )}
                    >
                        <ButtonLabel
                            label={callDisplayLabel(callDisplay.call, cid, stationKeys, clients)}
                        />
                    </Button>
                </div>
            ) : (
                <div className="w-full h-16 shrink-0 border rounded-md"></div>
            )}

            {/*Answer Keys*/}
            {incomingCalls.map((call, idx) => {
                const incomingPrio = call.prio && enablePrio;
                const {color, highlight} = getCallStateColors({
                    inCall: false,
                    isCalling: true,
                    beingCalled: false,
                    isRejected: false,
                    isError: false,
                    prio: incomingPrio,
                    blink,
                });
                return (
                    <Button
                        key={idx}
                        color={color}
                        highlight={highlight}
                        className={clsx(
                            "h-16 text-sm [&_p]:leading-3.5",
                            color === "gray" ? "p-1.5" : "p-[calc(0.375rem+1px)]",
                        )}
                        onClick={() => handleAnswerKeyClick(call)}
                    >
                        <ButtonLabel label={incomingCallLabel(call, stationKeys, clients)} />
                    </Button>
                );
            })}
            {Array.from(Array(Math.max(5 - incomingCalls.length, 0)).keys()).map(idx => (
                <div key={idx} className="w-full h-16 shrink-0 border rounded-md"></div>
            ))}
        </div>
    );
}

export default CallQueue;
