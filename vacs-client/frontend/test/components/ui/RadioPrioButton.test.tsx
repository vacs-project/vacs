import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/preact";

const {invoke, listen} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<() => Promise<() => void>>(() => Promise.resolve(() => {})),
}));

vi.mock("../../../src/transport", () => ({invoke, listen, isTauri: true, isRemote: () => false}));

import {ButtonColors} from "../../../src/components/ui/Button.tsx";
import RadioPrioButton from "../../../src/components/ui/RadioPrioButton.tsx";
import {useCallStore} from "../../../src/stores/call-store.ts";
import {useRadioStore} from "../../../src/stores/radio-store.ts";
import {makeTestCallDisplay} from "../../util.ts";

const getButton = () => screen.getByRole("button", {name: "RADIOPRIO"});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    useCallStore.getState().actions.reset();
    useRadioStore.setState({prio: false, implicitPrio: false});
});

describe("RadioPrioButton", () => {
    it("keeps showing an active prio after being mounted again", () => {
        useCallStore.setState({callDisplay: makeTestCallDisplay("accepted")});
        useRadioStore.setState({prio: true});

        const {unmount} = render(<RadioPrioButton />);
        expect(getButton()).toHaveClasses(ButtonColors.blue);
        unmount();

        render(<RadioPrioButton />);
        expect(getButton()).toHaveClasses(ButtonColors.blue);
    });

    it("shows an implicit prio", () => {
        useCallStore.setState({callDisplay: makeTestCallDisplay("accepted")});
        useRadioStore.setState({implicitPrio: true});

        render(<RadioPrioButton />);

        expect(getButton()).toHaveClasses(ButtonColors.blue);
    });

    it("toggles prio on click during an accepted call", () => {
        useCallStore.setState({callDisplay: makeTestCallDisplay("accepted")});
        render(<RadioPrioButton />);

        fireEvent.click(getButton());

        expect(invoke).toHaveBeenCalledWith("audio_set_radio_prio", {prio: true});
        expect(useRadioStore.getState().prio).toBe(true);
    });

    it("clears prio once there is no accepted call", () => {
        useRadioStore.setState({prio: true});

        render(<RadioPrioButton />);

        expect(useRadioStore.getState().prio).toBe(false);
        expect(getButton()).toHaveClasses(ButtonColors.cyan);
    });
});
