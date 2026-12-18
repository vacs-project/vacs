import {create} from "zustand";
import {createSetter, StateSetter} from "../types/generic.ts";

type MiniModeState = {
    enabled: boolean;
    setEnabled: StateSetter<MiniModeState["enabled"]>;
};

export const useMiniModeStore = create<MiniModeState>()(set => {
    const setter = createSetter<MiniModeState>(set);
    return {
        enabled: false,
        setEnabled: setter("enabled"),
    };
});
