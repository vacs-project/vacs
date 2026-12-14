import {Call, CallDisplayCall, incomingOtherPartyCount, otherPartyCount} from "../types/call.ts";
import {ClientId, PositionId, StationId} from "../types/generic.ts";
import {DirectAccessKey} from "../types/profile.ts";
import {ClientInfo, splitDisplayName} from "../types/client.ts";

/**
 * What a call queue button shows for a call. Each element of `lines` is meant to be displayed on
 * its own line. A `callsign` label was split from the full `callsign`.
 */
export type CallLabel =
    | {kind: "conference"; lines: string[]}
    | {kind: "station"; lines: string[]}
    | {kind: "callsign"; lines: string[]; callsign: string};

const CONFERENCE_LABEL: CallLabel = {kind: "conference", lines: ["CONF"]};

/** The label of the current call, naming the other party, or the conference. */
export function callDisplayLabel(
    call: CallDisplayCall,
    cid: ClientId | undefined,
    stationKeys: DirectAccessKey[],
    clients: ClientInfo[],
): CallLabel {
    if (otherPartyCount(call) >= 2) {
        return CONFERENCE_LABEL;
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

/** The label of an incoming call, naming the caller, or the conference it invites to. */
export function incomingCallLabel(
    call: Call,
    stationKeys: DirectAccessKey[],
    clients: ClientInfo[],
): CallLabel {
    if (incomingOtherPartyCount(call) > 1) {
        return CONFERENCE_LABEL;
    }

    return callLabel(
        call.source.stationId,
        call.source.positionId,
        call.source.clientId,
        stationKeys,
        clients,
    );
}

/**
 * The label of a single party: the label of its station key if the profile has one, otherwise the
 * station, position, display name or client id, split into callsign and facility type.
 */
export function callLabel(
    stationId: StationId | undefined,
    positionId: PositionId | undefined,
    clientId: ClientId | undefined,
    stationKeys: DirectAccessKey[],
    clients: ClientInfo[],
): CallLabel {
    if (stationId !== undefined) {
        const station = stationKeys.find(key => key.stationId === stationId);
        if (station !== undefined) {
            return {kind: "station", lines: station.label};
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

function callsignLabel(name: string): CallLabel {
    const [stationName, stationType] = splitDisplayName(name);
    return {
        kind: "callsign",
        lines: stationType !== "" ? [stationName, stationType] : [stationName],
        callsign: name,
    };
}
