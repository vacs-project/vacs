import {IncomingCallListEntry, useCallListStore} from "../stores/call-list-store.ts";
import {OutgoingCallEvent, useCallStore} from "../stores/call-store.ts";
import {applySessionInfo} from "../stores/session-info.ts";
import {useClientsStore} from "../stores/clients-store.ts";
import {useConnectionStore} from "../stores/connection-store.ts";
import {useErrorOverlayStore} from "../stores/error-overlay-store.ts";
import {useFilterStore} from "../stores/filter-store.ts";
import {closeMenu, goToPage} from "../stores/navigation-store.ts";
import {useProfileStore} from "../stores/profile-store.ts";
import {useSettingsStore} from "../stores/settings-store.ts";
import {useStationsStore} from "../stores/stations-store.ts";
import {listen, UnlistenFn} from "../transport";
import {Call, CallTarget, CallUpdate} from "../types/call.ts";
import {ClientInfo, ClientPageSettings, ClientSessionInfo} from "../types/client.ts";
import {CallId, ClientId, PositionId} from "../types/generic.ts";
import {Profile} from "../types/profile.ts";
import {StationChange, StationInfo} from "../types/station.ts";

export function setupSignalingListeners() {
    const {setClients, addClient, removeClient} = useClientsStore.getState();
    const {setStations, addStationChanges, reset: resetStationsStore} = useStationsStore.getState();
    const {
        addIncomingCall,
        applyOutgoingCall,
        updateCall,
        removeCall,
        rejectTargets,
        dropCoveredTarget,
        acceptIncomingCall,
        reset: resetCallStore,
    } = useCallStore.getState().actions;
    const {addIncomingCallListEntry, clearCallList} = useCallListStore.getState().actions;
    const {setConnectionState, setConnectionInfo, setPositionsToSelect} =
        useConnectionStore.getState();
    const {setProfile, reset: resetProfileStore} = useProfileStore.getState();
    const {open: openErrorOverlay, closeIfTitle: closeErrorOverlayIfTitle} =
        useErrorOverlayStore.getState();
    const {setFilter} = useFilterStore.getState();
    const {setClientPageSettings} = useSettingsStore.getState();

    const unlistenFns: Promise<UnlistenFn>[] = [];

    const init = () => {
        unlistenFns.push(
            listen<ClientSessionInfo>("signaling:connected", event => {
                setConnectionState("connected");
                applySessionInfo(event.payload);
            }),
            listen("signaling:reconnecting", () => {
                setConnectionState("connecting");
            }),
            listen("signaling:disconnected", () => {
                setConnectionState("disconnected");
                setConnectionInfo({displayName: "", positionId: undefined, frequency: ""});
                setClients([]);
                resetStationsStore();
                resetCallStore();
                clearCallList();
                goToPage("phone");
                resetProfileStore();
                setFilter("");
            }),
            listen<PositionId[]>("signaling:ambiguous-position", event => {
                setConnectionState("connecting");
                setPositionsToSelect(event.payload);
            }),
            listen<StationInfo[]>("signaling:station-list", event => {
                setStations(event.payload);
            }),
            listen<StationChange[]>("signaling:station-changes", event => {
                addStationChanges(event.payload);
            }),
            listen<ClientInfo[]>("signaling:client-list", event => {
                setClients(event.payload);
            }),
            listen<ClientInfo>("signaling:client-connected", event => {
                addClient(event.payload);
            }),
            listen<ClientId>("signaling:client-disconnected", event => {
                removeClient(event.payload);
            }),
            listen<ClientId>("signaling:client-not-found", event => {
                removeClient(event.payload);
                openErrorOverlay({
                    title: "Client not found",
                    detail: `Server cannot find a client with CID ${event.payload}`,
                    isNonCritical: false,
                    timeoutMs: 5000,
                });
            }),
            listen<Call>("signaling:call-invitation", event => {
                addIncomingCall(event.payload);
            }),
            listen<OutgoingCallEvent>("signaling:outgoing-call", event => {
                applyOutgoingCall(event.payload);
            }),
            listen<CallId>("signaling:accept-incoming-call", event => {
                acceptIncomingCall(event.payload);
            }),
            listen<{callId: CallId; target: CallTarget}>("signaling:call-target-covered", event => {
                dropCoveredTarget(event.payload.callId, event.payload.target);
            }),
            listen<CallUpdate>("signaling:call-update", event => {
                updateCall(event.payload);
            }),
            listen<CallId>("signaling:call-end", event => {
                removeCall(event.payload, true);
            }),
            listen<CallId>("signaling:force-call-end", event => {
                removeCall(event.payload);
            }),
            listen<{callId: CallId; targets: CallTarget[]}>("signaling:call-reject", event => {
                rejectTargets(event.payload.callId, event.payload.targets);
            }),
            listen<IncomingCallListEntry>("signaling:add-incoming-to-call-list", event => {
                addIncomingCallListEntry(event.payload);
            }),
            listen<Profile>("signaling:test-profile", event => {
                closeErrorOverlayIfTitle("Profile error");
                setConnectionState("test");
                resetProfileStore(false);
                setProfile(event.payload, undefined);
                closeMenu();
            }),
            listen<ClientPageSettings>("signaling:client-page-config", event => {
                setClientPageSettings(event.payload);
            }),
        );
    };

    init();

    return () => {
        unlistenFns.forEach(fn => fn.then(f => f()));
    };
}
