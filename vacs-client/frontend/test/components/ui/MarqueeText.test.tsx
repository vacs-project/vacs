import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, render} from "@testing-library/preact";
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
});
