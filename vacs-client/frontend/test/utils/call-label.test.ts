import {describe, expect, it} from "vitest";
import {callDisplayLabel, callLabel, incomingCallLabel} from "../../src/utils/call-label.ts";
import type {ClientId, PositionId, StationId} from "../../src/types/generic.ts";
import type {DirectAccessKey} from "../../src/types/profile.ts";
import type {ClientInfo} from "../../src/types/client.ts";
import {makeTestCall, makeTestCallDisplay} from "../util.ts";

const SELF = "client0" as ClientId;
const PEER = "client1" as ClientId;

const station = (id: string) => id as StationId;
const position = (id: string) => id as PositionId;

const clients: ClientInfo[] = [
    {id: PEER, positionId: undefined, displayName: "LOWW_APP", frequency: "134.675"},
];

const keys: DirectAccessKey[] = [{label: ["Wien", "Tower"], stationId: station("LOWW_TWR")}];

describe("callLabel", () => {
    it("uses the label lines of the station key", () => {
        expect(callLabel(station("LOWW_TWR"), undefined, undefined, keys, clients)).toEqual({
            kind: "station",
            lines: ["Wien", "Tower"],
        });
    });

    it("splits a station without a key into callsign and facility", () => {
        expect(callLabel(station("LOWI_APP"), undefined, undefined, keys, clients)).toEqual({
            kind: "callsign",
            lines: ["LOWI", "APP"],
            callsign: "LOWI_APP",
        });
    });

    it("keeps a single line for a station without a facility suffix", () => {
        expect(callLabel(station("LOWW"), undefined, undefined, [], clients)).toEqual({
            kind: "callsign",
            lines: ["LOWW"],
            callsign: "LOWW",
        });
    });

    it("joins the leading parts of a multi-part callsign into the first line", () => {
        expect(callLabel(station("EDGG_N-APP"), undefined, undefined, [], clients)).toEqual({
            kind: "callsign",
            lines: ["EDGG N", "APP"],
            callsign: "EDGG_N-APP",
        });
    });

    it("prefers the station over the position and client", () => {
        expect(callLabel(station("LOWI_APP"), position("LOVV_CTR"), PEER, [], clients)).toEqual({
            kind: "callsign",
            lines: ["LOWI", "APP"],
            callsign: "LOWI_APP",
        });
    });

    it("falls back to the position without a station", () => {
        expect(callLabel(undefined, position("LOVV_CTR"), PEER, keys, clients)).toEqual({
            kind: "callsign",
            lines: ["LOVV", "CTR"],
            callsign: "LOVV_CTR",
        });
    });

    it("falls back to the display name of the client without station and position", () => {
        expect(callLabel(undefined, undefined, PEER, keys, clients)).toEqual({
            kind: "callsign",
            lines: ["LOWW", "APP"],
            callsign: "LOWW_APP",
        });
    });

    it("falls back to the client id for an unknown client", () => {
        expect(callLabel(undefined, undefined, "client9" as ClientId, keys, clients)).toEqual({
            kind: "callsign",
            lines: ["client9"],
            callsign: "client9",
        });
    });

    it("falls back to an empty label without any identity", () => {
        expect(callLabel(undefined, undefined, undefined, keys, clients)).toEqual({
            kind: "callsign",
            lines: [""],
            callsign: "",
        });
    });
});

describe("callDisplayLabel", () => {
    const oneToOne = (overrides = {}) =>
        makeTestCallDisplay("accepted", {invitedTargets: [], ...overrides}).call;

    it("labels the target when we are the source", () => {
        const call = oneToOne({
            source: {clientId: SELF, stationId: station("LOWW_TWR")},
            target: {station: station("LOWI_APP")},
        });

        expect(callDisplayLabel(call, SELF, [], clients)).toEqual({
            kind: "callsign",
            lines: ["LOWI", "APP"],
            callsign: "LOWI_APP",
        });
    });

    it("labels the source when we are not the source", () => {
        const call = oneToOne({
            source: {clientId: PEER, stationId: station("LOWW_TWR")},
            target: {station: station("LOWI_APP")},
        });

        expect(callDisplayLabel(call, SELF, [], clients)).toEqual({
            kind: "callsign",
            lines: ["LOWW", "TWR"],
            callsign: "LOWW_TWR",
        });
    });

    it("labels the source when our client id is unknown", () => {
        const call = oneToOne({source: {clientId: PEER, stationId: station("LOWW_TWR")}});

        expect(callDisplayLabel(call, undefined, keys, clients)).toEqual({
            kind: "station",
            lines: ["Wien", "Tower"],
        });
    });

    it("is a conference with two other parties", () => {
        const call = oneToOne({invitedTargets: [{station: station("LOWI_APP")}]});

        expect(callDisplayLabel(call, SELF, keys, clients)).toEqual({
            kind: "conference",
            lines: ["CONF"],
        });
    });

    it("is not a conference with one other party", () => {
        expect(callDisplayLabel(oneToOne(), SELF, keys, clients).kind).not.toBe("conference");
    });

    it("is a conference with two invited targets", () => {
        const call = makeTestCallDisplay("outgoing", {
            invitedTargets: [{station: station("LOWI_APP")}, {station: station("LOWG_APP")}],
        }).call;

        expect(callDisplayLabel(call, SELF, keys, clients).kind).toBe("conference");
    });
});

describe("incomingCallLabel", () => {
    it("labels a lone ringing caller", () => {
        const call = makeTestCall("incoming", {
            source: {clientId: PEER, stationId: station("LOWW_TWR")},
        });

        expect(incomingCallLabel(call, keys, clients)).toEqual({
            kind: "station",
            lines: ["Wien", "Tower"],
        });
    });

    it("is a conference when another party was invited besides the caller", () => {
        const call = makeTestCall("incoming", {
            invitedTargets: [{station: station("LOWI_APP")}],
        });

        expect(incomingCallLabel(call, keys, clients)).toEqual({
            kind: "conference",
            lines: ["CONF"],
        });
    });

    it("is a conference when a participant besides the caller already joined", () => {
        const call = makeTestCall("incoming", {
            joinedParticipants: {["client8" as ClientId]: {station: station("LOWI_APP")}},
        });

        expect(incomingCallLabel(call, keys, clients).kind).toBe("conference");
    });

    it("is not a conference when only the caller has joined", () => {
        const call = makeTestCall("incoming", {
            source: {clientId: PEER, stationId: station("LOWW_TWR")},
            joinedParticipants: {[PEER]: {station: station("LOWW_TWR")}},
        });

        expect(incomingCallLabel(call, keys, clients).kind).toBe("station");
    });
});
