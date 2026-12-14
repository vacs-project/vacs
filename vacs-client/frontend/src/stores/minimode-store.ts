import {create} from "zustand";
import {createSetter, StateSetter} from "../types/generic";

type MinimodeState = {
    enabled: boolean;
    setEnabled: StateSetter<MinimodeState["enabled"]>;
};

export const useMinimodeStore = create<MinimodeState>()(set => {
    const setter = createSetter<MinimodeState>(set);
    return {
        enabled: false,
        setEnabled: setter("enabled"),
    };
});
