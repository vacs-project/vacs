import {Call, CallDisplayCall, incomingOtherPartyCount, otherPartyCount} from "../types/call.ts";
import {ClientId, PositionId, StationId} from "../types/generic.ts";
import {DirectAccessKey} from "../types/profile.ts";
import {ClientInfo, splitDisplayName} from "../types/client.ts";

// Each returned element is meant to be displayed on its own line.

export function callDisplayLabel(
    call: CallDisplayCall,
    cid: ClientId | undefined,
    stationKeys: DirectAccessKey[],
    clients: ClientInfo[],
): string[] {
    if (otherPartyCount(call) >= 2) {
        return ["CONF"];
    }

    if (call.source.clientId === cid) {
        return callLabel(
            call.target.station,
            call.target.position,
            call.target.client,
            stationKeys,
            clients,
        );
    }

    return callLabel(
        call.source.stationId,
        call.source.positionId,
        call.source.clientId,
        stationKeys,
        clients,
    );
}

export function incomingCallLabel(
    call: Call,
    stationKeys: DirectAccessKey[],
    clients: ClientInfo[],
): string[] {
    if (incomingOtherPartyCount(call) > 1) {
        return ["CONF"];
    }

    return callLabel(
        call.source.stationId,
        call.source.positionId,
        call.source.clientId,
        stationKeys,
        clients,
    );
}

export function callLabel(
    stationId: StationId | undefined,
    positionId: PositionId | undefined,
    clientId: ClientId | undefined,
    stationKeys: DirectAccessKey[],
    clients: ClientInfo[],
): string[] {
    if (stationId !== undefined) {
        const station = stationKeys.find(key => key.stationId === stationId);
        if (station !== undefined) {
            return station.label;
        }
        return callsignLabel(stationId);
    } else if (positionId !== undefined) {
        return callsignLabel(positionId);
    }
    return callsignLabel(
        clientId !== undefined
            ? (clients.find(client => client.id === clientId)?.displayName ?? clientId)
            : "",
    );
}

function callsignLabel(name: string): string[] {
    const [stationName, stationType] = splitDisplayName(name);
    return stationType !== "" ? [stationName, stationType] : [stationName];
}
