import {useRef} from "preact/hooks";
import {useMinimodeStore} from "../../stores/minimode-store";
import {isTauri} from "../../transport";
import ConnectionStatusIndicator from "../ui/ConnectionStatusIndicator";
import {invokeSafe, invokeStrict} from "../../error";
import {getCurrentWindow} from "@tauri-apps/api/window";
import Button from "../ui/Button";
import {canAcceptIncomingCall, useCallStore} from "../../stores/call-store";
import {CallDisplayCall, incomingOtherPartyCount, otherPartyCount} from "../../types/call";
import {useSettingsStore} from "../../stores/settings-store";
import {getCallStateColors} from "../../utils/call-state-colors";
import clsx from "clsx";
import {useBlinkStore} from "../../stores/blink-store";
import {CallId, ClientId} from "../../types/generic";
import {ComponentChild} from "preact";
import {useAuthStore} from "../../stores/auth-store";
import MarqueeText from "../ui/MarqueeText";

// TODO: maybe move onmouseup/down/move logic into a hook?

function MiniMode() {
    const draggingRef = useRef(false);
    const mouseDownPositionRef = useRef<[number, number] | undefined>(undefined);

    return (
        <div
            className="w-full h-full bg-[#c3c8ce] flex px-4.5 items-center justify-between gap-4"
            style={{borderRadius: "inherit"}}
            onMouseDown={e => {
                if (e.button !== 0) return;

                mouseDownPositionRef.current = [e.screenX, e.screenY];
                // The native drag started by startDragging() swallows the mouseup, so reset here.
                draggingRef.current = false;
            }}
            onMouseMove={e => {
                const downPosition = mouseDownPositionRef.current;
                if (
                    downPosition !== undefined &&
                    (e.buttons & 1) === 1 &&
                    (downPosition[0] !== e.screenX || downPosition[1] !== e.screenY) &&
                    !draggingRef.current
                ) {
                    draggingRef.current = true;
                    void getCurrentWindow().startDragging();
                }
            }}
            onMouseUp={e => {
                if (e.button !== 0) return;
                mouseDownPositionRef.current = undefined;
                draggingRef.current = false;
            }}
        >
            <ConnectionStatusIndicator
                className="scale-[160%] cursor-pointer"
                onMouseUp={async e => {
                    if (e.button != 0) return;
                    e.stopPropagation();

                    if (
                        mouseDownPositionRef.current !== undefined &&
                        (mouseDownPositionRef.current[0] !== e.screenX ||
                            mouseDownPositionRef.current[1] !== e.screenY)
                    ) {
                        return;
                    }

                    mouseDownPositionRef.current = undefined;

                    if (isTauri) {
                        await invokeSafe("app_set_mini_mode_enabled", {enabled: false});
                        document.body.style.backgroundColor = "";
                        document.getElementById("root")!.style.borderRadius = "";
                        useMinimodeStore.getState().setEnabled(enabled => !enabled);
                    }
                }}
            />
            <div className="h-full w-full flex items-center gap-3">
                <MiniModeQueueButton index={0} />
                <MiniModeQueueButton index={1} />
            </div>
        </div>
    );
}

// TODO: Refactor, so that we don't duplicate most of CallQueue.tsx logic
// TODO: Move into separate file

function MiniModeQueueButton({index}: {index: number}) {
    const blink = useBlinkStore(state => state.blink);
    const callDisplay = useCallStore(state => state.callDisplay);
    const incomingCalls = useCallStore(state => state.incomingCalls);
    const cid = useAuthStore(state => state.cid);
    const enablePrio = useSettingsStore(state => state.callConfig.enablePriorityCalls);
    const endActiveCallOnAccept = useSettingsStore(state => state.callConfig.endActiveCallOnAccept);
    const {endCall, dismissRejectedCall, dismissErrorCall} = useCallStore(state => state.actions);

    // TODO: Maybe we don't want to jump [1] to [0] if both are incoming and [1] is answered
    const call =
        index === 0
            ? (callDisplay?.call ?? incomingCalls[0])
            : incomingCalls[callDisplay !== undefined ? 0 : 1];

    const isCallDisplay = index === 0 && callDisplay !== undefined;

    if (call !== undefined) {
        if (isCallDisplay) {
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

            const cdPrio =
                enablePrio && callDisplay !== undefined && callDisplay.prioTargets.length > 0;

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
                <Button
                    color={cdColor}
                    highlight={cdHighlight}
                    softDisabled={true}
                    onClick={() => handleCallDisplayClick(callDisplay.call)}
                    className={clsx(
                        "w-32 h-9 [&_p]:leading-3.5",
                        cdColor === "gray" ? "p-1.5" : "p-[calc(0.375rem+1px)]",
                    )}
                >
                    <p className="w-full">
                        <MarqueeText>{callDisplayLabel(callDisplay.call, cid)}</MarqueeText>
                    </p>
                </Button>
            );
        } else {
            const handleAnswerKeyClick = async (callId: CallId) => {
                if (!canAcceptIncomingCall(callDisplay, endActiveCallOnAccept)) return;

                await invokeSafe("signaling_accept_call", {callId});
            };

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
                    color={color}
                    highlight={highlight}
                    className={clsx(
                        "w-32 h-9 [&_p]:leading-3.5",
                        color === "gray" ? "p-1.5" : "p-[calc(0.375rem+1px)]",
                    )}
                    onClick={() => handleAnswerKeyClick(call.callId)}
                >
                    <p className="w-full">
                        <MarqueeText>
                            {incomingOtherPartyCount(call) > 1
                                ? "CONF"
                                : (call.source.positionId ?? call.source.clientId)}
                        </MarqueeText>
                    </p>
                </Button>
            );
        }
    } else {
        return <div className="w-32 h-9 border rounded-md"></div>;
    }
}

function callDisplayLabel(call: CallDisplayCall, cid: ClientId | undefined): ComponentChild {
    return "B1";

    if (otherPartyCount(call) >= 2) {
        return "CONF";
    }

    if (call.source.clientId === cid) {
        return call.target.station ?? call.target.position ?? call.target.client;
    }

    return call.source.positionId ?? call.source.clientId;
}

export default MiniMode;
