import { fireEvent, render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CompanyMark } from "./company-mark";

it("uses initials when a verified workspace logo is absent, rejected or fails to load", () => {
  const logo = `/api/company-logo/${"a".repeat(64)}.png`;
  const view = render(
    <CompanyMark
      name="Fictional Harbour"
      logoUrl="https://example.test/logo.png"
    />,
  );
  expect(view.container.textContent).toBe("FH");
  expect(view.container.querySelector("img")).toBeNull();
  view.rerender(<CompanyMark name="Fictional Harbour" logoUrl={logo} />);
  const image = view.container.querySelector("img")!;
  expect(new URL(image.src).pathname).toBe(logo);
  expect(new URL(image.src).origin).toBe(location.origin);
  expect(view.container.textContent).toBe("");
  fireEvent.error(image);
  expect(view.container.textContent).toBe("FH");
  expect(view.container.querySelector("img")).toBeNull();
  view.rerender(
    <CompanyMark
      name="Other Fictional"
      logoUrl={`/demo/company-logos/${"b".repeat(64)}.png`}
    />,
  );
  expect(view.container.querySelector("img")).not.toBeNull();
});

it("samples visible ink only, reuses the tone and resets it for a different image", async () => {
  const sample = vi
    .fn()
    .mockReturnValueOnce({ data: [255, 255, 255, 255, 0, 0, 0, 0] })
    .mockReturnValueOnce({ data: [0, 0, 0, 255, 255, 255, 255, 0] })
    .mockReturnValueOnce({ data: [0, 0, 0, 255, 255, 255, 255, 255] });
  const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
    getImageData: sample,
  } as unknown as CanvasRenderingContext2D);
  const view = render(<CompanyMark name="Fictional" />);
  try {
    for (const [key, tone] of [
      ["c", "light"],
      ["d", "dark"],
      ["e", "opaque"],
      ["c", "light"],
    ]) {
      view.rerender(
        <CompanyMark name="Fictional" logoUrl={`/api/company-logo/${key.repeat(64)}.png`} />,
      );
      const image = view.container.querySelector("img")!;
      expect(image.dataset.logoInk).toBeUndefined();
      fireEvent.load(image);
      await waitFor(() => expect(image.dataset.logoInk).toBe(tone));
    }
    expect(sample).toHaveBeenCalledTimes(3);
    sample.mockImplementationOnce(() => {
      throw new Error("Canvas read blocked");
    });
    view.rerender(
      <CompanyMark name="Fictional" logoUrl={`/api/company-logo/${"f".repeat(64)}.png`} />,
    );
    fireEvent.load(view.container.querySelector("img")!);
    await waitFor(() => expect(sample).toHaveBeenCalledTimes(4));
    expect(view.container.querySelector("img")!.dataset.logoInk).toBeUndefined();
  } finally {
    context.mockRestore();
  }
});
