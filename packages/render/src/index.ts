/**
 * @plinth/render - Three.js rendering for Plinth
 * 
 * Note: This package uses DOM APIs (three.js) so is not fully browser-worker compatible
 * but can run in browser main thread or via Playwright headless.
 */

/** Camera view configuration */
export interface CameraView {
  type: "orthographic" | "perspective";
  position: [number, number, number];
  lookAt: [number, number, number];
  fov?: number; // for perspective
  zoom?: number; // for orthographic
}

/** Standard orthographic views */
export const standardViews = {
  front: { type: "orthographic", position: [0, 0, 10], lookAt: [0, 0, 0] },
  right: { type: "orthographic", position: [10, 0, 0], lookAt: [0, 0, 0] },
  top: { type: "orthographic", position: [0, 10, 0], lookAt: [0, 0, 0] },
} as const;

/** Create perspective view at given azimuth and elevation */
export function createPerspectiveView(
  azimuthDeg: number,
  elevationDeg: number,
  distance: number = 10
): CameraView {
  const azimuth = (azimuthDeg * Math.PI) / 180;
  const elevation = (elevationDeg * Math.PI) / 180;
  
  const x = distance * Math.cos(elevation) * Math.sin(azimuth);
  const y = distance * Math.sin(elevation);
  const z = distance * Math.cos(elevation) * Math.cos(azimuth);
  
  return {
    type: "perspective",
    position: [x, y, z],
    lookAt: [0, 0, 0],
    fov: 35,
  };
}

/** Render output configuration */
export interface RenderConfig {
  width: number;
  height: number;
  antialias?: boolean;
}

export { 
  renderContactSheet, 
  type RenderEntity, 
  type ContactSheetOptions, 
  type ContactSheetResult,
  type FindingSeverity,
} from "./contact-sheet.js";
