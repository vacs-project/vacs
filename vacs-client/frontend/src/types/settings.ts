export type CallConfig = {
    highlightIncomingCallTarget: boolean;
    enablePriorityCalls: boolean;
    enableCallStartSound: boolean;
    enableCallEndSound: boolean;
    enableParticipantJoinedSound: boolean;
    enableParticipantLeftSound: boolean;
    useDefaultCallSources: boolean;
    forceRelay: boolean;
    endActiveCallOnAccept: boolean;
};

export type RemoteConfig = {
    enabled: boolean;
    listenAddr: string;
    // Not exposed in the UI, but required by the backend's RemoteConfig schema;
    // it must round-trip through remote_get_config -> remote_set_config intact.
    serveFrontend: boolean;
};

export type RemoteStatus = {
    listening: boolean;
    connectedClients: number;
};

export type ClockMode = "Realtime" | "Relaxed" | "Day";

export const ALL_CPL_MODES = ["Original", "Fast"] as const;
export type CplMode = (typeof ALL_CPL_MODES)[number];

export function isCplMode(value: string): value is CplMode {
    return ALL_CPL_MODES.includes(value as CplMode);
}

export const ALL_MINI_MODE_LAYOUTS = ["IndicatorLeft", "IndicatorRight", "IndicatorOnly"] as const;
export type MiniModeLayout = (typeof ALL_MINI_MODE_LAYOUTS)[number];

export function isMiniModeLayout(value: string): value is MiniModeLayout {
    return ALL_MINI_MODE_LAYOUTS.includes(value as MiniModeLayout);
}

export type MiniModeConfig = {
    layout: MiniModeLayout;
    marqueeEnabled: boolean;
};
