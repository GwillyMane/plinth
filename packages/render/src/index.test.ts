import { describe, it, expect } from "vitest";
import { createPerspectiveView, standardViews } from "./index.js";

describe("@plinth/render", () => {
  it("has standard orthographic views", () => {
    expect(standardViews.front.type).toBe("orthographic");
    expect(standardViews.right.position[0]).toBe(10);
    expect(standardViews.top.position[1]).toBe(10);
  });

  it("creates perspective view from azimuth/elevation", () => {
    const view = createPerspectiveView(45, 30, 10);
    
    expect(view.type).toBe("perspective");
    expect(view.fov).toBe(35);
    expect(view.position).toHaveLength(3);
    expect(view.lookAt).toEqual([0, 0, 0]);
  });

  it("calculates correct position for 0° azimuth, 0° elevation", () => {
    const view = createPerspectiveView(0, 0, 10);
    
    // At 0° azimuth and 0° elevation, camera should be on +Z axis
    expect(view.position[0]).toBeCloseTo(0, 5);
    expect(view.position[1]).toBeCloseTo(0, 5);
    expect(view.position[2]).toBeCloseTo(10, 5);
  });
});
