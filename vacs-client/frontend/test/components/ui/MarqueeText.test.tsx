import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, render} from "@testing-library/preact";
import MarqueeText from "../../../src/components/ui/MarqueeText.tsx";

// The container is as wide as five letters.
beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
    ) {
        const width = this.getAttribute("aria-hidden") === "true" ? 10 : 50;
        return {width} as DOMRect;
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    cleanup();
});

describe("MarqueeText", () => {
    it("shows the full text as a title when it doesn't fit", () => {
        const {container} = render(<MarqueeText>LOVV_CTR</MarqueeText>);

        const label = container.firstElementChild!;
        expect(label.getAttribute("title")).toBe("LOVV_CTR");
        expect(label.childNodes[0].textContent).toBe("LOVV…");
    });

    it("shows the text as a title when it fits", () => {
        const {container} = render(<MarqueeText>LOWW</MarqueeText>);

        expect(container.firstElementChild!.getAttribute("title")).toBe("LOWW");
    });

    it("keeps the full text and title when sliding is disabled", () => {
        const {container} = render(<MarqueeText enabled={false}>LOVV_CTR</MarqueeText>);

        const label = container.firstElementChild!;
        expect(label.getAttribute("title")).toBe("LOVV_CTR");
        expect(label.childNodes[0].textContent).toBe("LOVV_CTR");
    });

    describe("sliding", () => {
        const frameOf = (container: Element) =>
            container.firstElementChild!.childNodes[0].textContent;
        const advance = (ms: number) =>
            act(() => {
                vi.advanceTimersByTime(ms);
            });

        beforeEach(() => {
            vi.useFakeTimers();
        });

        it("rests on the first frame for 2000 ms before sliding", async () => {
            const {container} = render(<MarqueeText>LOVV_CTR</MarqueeText>);

            await advance(1999);
            expect(frameOf(container)).toBe("LOVV…");

            await advance(1);
            expect(frameOf(container)).toBe("…VV_…");
        });

        it("slides one letter every 690 ms", async () => {
            const {container} = render(<MarqueeText>LOVV_CTR</MarqueeText>);

            await advance(2000);
            expect(frameOf(container)).toBe("…VV_…");

            await advance(689);
            expect(frameOf(container)).toBe("…VV_…");

            await advance(1);
            expect(frameOf(container)).toBe("…V_C…");
        });

        it("rests at the end for 2000 ms and turns back", async () => {
            const {container} = render(<MarqueeText>LOVV_CTR</MarqueeText>);

            await advance(2000 + 2 * 690);
            expect(frameOf(container)).toBe("…_CTR");

            await advance(1999);
            expect(frameOf(container)).toBe("…_CTR");

            await advance(1);
            expect(frameOf(container)).toBe("…V_C…");
        });

        it("rests at the start again after turning back", async () => {
            const {container} = render(<MarqueeText>LOVV_CTR</MarqueeText>);

            await advance(2000 + 2 * 690 + 2000 + 2 * 690);
            expect(frameOf(container)).toBe("LOVV…");

            await advance(1999);
            expect(frameOf(container)).toBe("LOVV…");

            await advance(1);
            expect(frameOf(container)).toBe("…VV_…");
        });

        it("resets to the first frame when the text changes", async () => {
            const {container, rerender} = render(<MarqueeText>LOVV_CTR</MarqueeText>);
            await advance(2000 + 690);
            expect(frameOf(container)).toBe("…V_C…");

            rerender(<MarqueeText>EDMM_APP</MarqueeText>);
            await advance(0);

            expect(frameOf(container)).toBe("EDMM…");
            await advance(2000);
            expect(frameOf(container)).toBe("…MM_…");
        });

        it("leaves no pending timers after unmount", async () => {
            const {unmount} = render(<MarqueeText>LOVV_CTR</MarqueeText>);
            await advance(2000 + 690);
            expect(vi.getTimerCount()).toBe(1);

            await act(() => unmount());

            expect(vi.getTimerCount()).toBe(0);
        });

        it("does not slide text that fits", async () => {
            const {container} = render(<MarqueeText>LOWW</MarqueeText>);

            expect(vi.getTimerCount()).toBe(0);
            await advance(10000);
            expect(frameOf(container)).toBe("LOWW");
        });

        it("does not slide when disabled", async () => {
            const {container} = render(<MarqueeText enabled={false}>LOVV_CTR</MarqueeText>);

            expect(vi.getTimerCount()).toBe(0);
            await advance(10000);
            expect(frameOf(container)).toBe("LOVV_CTR");
        });
    });
});
