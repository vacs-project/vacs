import {TargetedMouseEvent} from "preact";
import {allConnectionStates, useCallStore} from "../../stores/call-store.ts";
import {useConnectionStore} from "../../stores/connection-store.ts";
import {isTauri} from "../../transport";
import StatusIndicator, {Status} from "./StatusIndicator.tsx";

type ConnectionStatusIndicatorProps = {
    className?: string;
    onClick?: (e: TargetedMouseEvent<HTMLDivElement>) => void;
    onMouseUp?: (e: TargetedMouseEvent<HTMLDivElement>) => void;
};

function ConnectionStatusIndicator(props: ConnectionStatusIndicatorProps) {
    const connected = useConnectionStore(state => state.connectionState === "connected");
    const allConnected = useCallStore(state => allConnectionStates(state.callDisplay, "connected"));

    const status = ((): Status => {
        if (connected) {
            return allConnected ? "green" : "yellow";
        }

        return "gray";
    })();

    return (
        <StatusIndicator
            title={isTauri ? "Toggle mini mode" : undefined}
            status={status}
            className={props.className}
            onClick={props.onClick}
            onMouseUp={props.onMouseUp}
        />
    );
}

export default ConnectionStatusIndicator;
