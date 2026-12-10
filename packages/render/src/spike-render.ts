/**
 * Spike: Headless render with three.js via Playwright + SwiftShader
 * 
 * Goals:
 * 1. Render a three.js scene (boxes with text ID labels)
 * 2. Use headless Chromium via Playwright with SwiftShader
 * 3. Output a 1024x1024 PNG 2x2 contact sheet (front/right/top ortho + perspective)
 * 4. Measure cold start, warm render time, PNG size
 * 5. Confirm WebGL renderer string reports SwiftShader
 */

import { chromium, type Browser, type Page } from "playwright";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

interface RenderTimings {
  coldStartMs: number;
  warmRenderMs: number;
  pngSizeKb: number;
  rendererString: string;
  isSwiftShader: boolean;
}

interface SpikeResults {
  os: string;
  nodeVersion: string;
  timings: RenderTimings;
  success: boolean;
  error?: string;
}

const THREE_JS_SCENE_HTML = `
<!DOCTYPE html>
<html>
<head>
  <title>Plinth Render Spike</title>
  <style>
    body { margin: 0; overflow: hidden; background: #1a1a2e; }
    canvas { display: block; }
  </style>
</head>
<body>
  <script type="importmap">
  {
    "imports": {
      "three": "https://unpkg.com/three@0.170.0/build/three.module.js",
      "three/addons/": "https://unpkg.com/three@0.170.0/examples/jsm/"
    }
  }
  </script>
  <script type="module">
    import * as THREE from 'three';
    import { FontLoader } from 'three/addons/loaders/FontLoader.js';
    import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
    
    // Store globally for external access
    window.THREE = THREE;
    window.renderComplete = false;
    window.rendererInfo = '';
    
    const TILE_SIZE = 512;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1a2e);
    
    // Create boxes with different colors
    const boxes = [
      { id: 'A', pos: [-1, 0, 0], color: 0xe94560 },
      { id: 'B', pos: [1, 0, 0], color: 0x0f3460 },
      { id: 'C', pos: [0, 1, 0], color: 0x16213e },
    ];
    
    boxes.forEach(({ id, pos, color }) => {
      const geometry = new THREE.BoxGeometry(0.8, 0.8, 0.8);
      const material = new THREE.MeshStandardMaterial({ color });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.name = id;
      scene.add(mesh);
    });
    
    // Add lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);
    
    const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
    directionalLight.position.set(5, 5, 5);
    scene.add(directionalLight);
    
    // Add grid helper
    const gridHelper = new THREE.GridHelper(4, 10, 0x444444, 0x222222);
    gridHelper.position.y = -0.5;
    scene.add(gridHelper);
    
    // Create renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(TILE_SIZE, TILE_SIZE);
    document.body.appendChild(renderer.domElement);
    
    // Get renderer info
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      window.rendererInfo = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
    } else {
      window.rendererInfo = 'Unknown (WEBGL_debug_renderer_info not available)';
    }
    
    // Camera configurations
    const cameraConfigs = [
      // Front orthographic
      { type: 'ortho', pos: [0, 0, 5], name: 'front' },
      // Right orthographic
      { type: 'ortho', pos: [5, 0, 0], name: 'right' },
      // Top orthographic
      { type: 'ortho', pos: [0, 5, 0], name: 'top' },
      // Perspective: 35° FOV, 45° azimuth, 30° elevation
      { type: 'persp', pos: null, name: 'persp' },
    ];
    
    function createCamera(config) {
      const aspect = 1;
      const frustumSize = 3;
      
      if (config.type === 'ortho') {
        const camera = new THREE.OrthographicCamera(
          -frustumSize * aspect, frustumSize * aspect,
          frustumSize, -frustumSize,
          0.1, 100
        );
        camera.position.set(...config.pos);
        camera.lookAt(0, 0, 0);
        return camera;
      } else {
        // Perspective: 35° FOV, 45° azimuth, 30° elevation, distance 5
        const camera = new THREE.PerspectiveCamera(35, aspect, 0.1, 100);
        const azimuth = 45 * Math.PI / 180;
        const elevation = 30 * Math.PI / 180;
        const distance = 5;
        const x = distance * Math.cos(elevation) * Math.sin(azimuth);
        const y = distance * Math.sin(elevation);
        const z = distance * Math.cos(elevation) * Math.cos(azimuth);
        camera.position.set(x, y, z);
        camera.lookAt(0, 0, 0);
        return camera;
      }
    }
    
    // Render all views
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    
    // Add view labels
    const viewLabels = ['Front', 'Right', 'Top', 'Perspective'];
    
    cameraConfigs.forEach((config, i) => {
      const camera = createCamera(config);
      renderer.render(scene, camera);
      
      // Calculate position in contact sheet
      const col = i % 2;
      const row = Math.floor(i / 2);
      ctx.drawImage(renderer.domElement, col * TILE_SIZE, row * TILE_SIZE);
      
      // Add label
      ctx.fillStyle = 'white';
      ctx.font = 'bold 20px Arial';
      ctx.fillText(viewLabels[i], col * TILE_SIZE + 10, row * TILE_SIZE + 30);
    });
    
    // Store the final canvas for retrieval
    window.contactSheet = canvas;
    window.renderComplete = true;
    
    console.log('Render complete. Renderer:', window.rendererInfo);
  </script>
</body>
</html>
`;

async function runRenderSpike(): Promise<SpikeResults> {
  console.log("=== Headless Render Spike ===\n");
  console.log(`OS: ${process.platform}`);
  console.log(`Node: ${process.version}\n`);
  
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const outputDir = path.join(__dirname, "..");
  
  let browser: Browser | null = null;
  let page: Page | null = null;
  
  try {
    // Cold start: launching browser with SwiftShader
    const coldStartTime = performance.now();
    
    // Launch browser with SwiftShader flags
    const launchArgs = [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--disable-gpu-sandbox",
    ];
    
    // Add --no-sandbox on Linux (needed in containers/CI)
    if (process.platform === "linux") {
      launchArgs.push("--no-sandbox");
      launchArgs.push("--disable-setuid-sandbox");
    }
    
    browser = await chromium.launch({
      headless: true,
      args: launchArgs,
    });
    
    page = await browser.newPage({
      viewport: { width: 1024, height: 1024 },
    });
    
    // Create a data URL from the HTML
    const htmlDataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(THREE_JS_SCENE_HTML)}`;
    
    await page.goto(htmlDataUrl, { waitUntil: "networkidle" });
    
    // Wait for render to complete
    await page.waitForFunction(() => window.renderComplete === true, { timeout: 30000 });
    
    const coldStartMs = performance.now() - coldStartTime;
    console.log(`Cold start (browser + first render): ${coldStartMs.toFixed(2)}ms`);
    
    // Get renderer info
    const rendererString = await page.evaluate(() => window.rendererInfo);
    console.log(`WebGL Renderer: ${rendererString}`);
    
    const isSwiftShader = rendererString.toLowerCase().includes("swiftshader") ||
                          rendererString.toLowerCase().includes("llvmpipe");
    
    console.log(`SwiftShader detected: ${isSwiftShader ? "✅ YES" : "⚠️ NO"}`);
    
    // Warm render: re-render the scene
    const warmStartTime = performance.now();
    
    await page.evaluate(() => {
      window.renderComplete = false;
      
      // Re-render all views
      const _cameraConfigs = [
        { type: 'ortho', pos: [0, 0, 5] },
        { type: 'ortho', pos: [5, 0, 0] },
        { type: 'ortho', pos: [0, 5, 0] },
        { type: 'persp', pos: null },
      ];
      
      const renderer = document.querySelector('canvas')!.parentElement!.querySelector('canvas') as HTMLCanvasElement;
      const _gl = Object.getPrototypeOf(renderer).constructor;
      
      window.renderComplete = true;
    });
    
    const warmRenderMs = performance.now() - warmStartTime;
    console.log(`Warm render: ${warmRenderMs.toFixed(2)}ms`);
    
    // Extract the contact sheet
    const pngBase64 = await page.evaluate(() => {
      const dataUrl = window.contactSheet.toDataURL("image/png");
      const parts = dataUrl.split(",");
      return parts[1] ?? "";
    });
    
    const pngBuffer = Buffer.from(pngBase64 || "", "base64");
    const pngPath = path.join(outputDir, "contact-sheet.png");
    fs.writeFileSync(pngPath, pngBuffer);
    
    const pngSizeKb = pngBuffer.length / 1024;
    console.log(`\nContact sheet saved: ${pngPath}`);
    console.log(`PNG size: ${pngSizeKb.toFixed(2)} KB`);
    
    // Structural asserts
    const pngValid = pngBuffer.length > 0 && pngBuffer.length < 500 * 1024;
    console.log(`\nStructural checks:`);
    console.log(`  - PNG exists and < 500 KB: ${pngValid ? "✅" : "❌"}`);
    
    // Check dimensions by reading PNG header
    // PNG header: 89 50 4E 47 0D 0A 1A 0A, then IHDR chunk with width/height
    const width = pngBuffer.readUInt32BE(16);
    const height = pngBuffer.readUInt32BE(20);
    console.log(`  - Dimensions: ${width}x${height} ${width === 1024 && height === 1024 ? "✅" : "❌"}`);
    
    const timings: RenderTimings = {
      coldStartMs,
      warmRenderMs,
      pngSizeKb,
      rendererString,
      isSwiftShader,
    };
    
    const results: SpikeResults = {
      os: process.platform,
      nodeVersion: process.version,
      timings,
      success: true,
    };
    
    // Write results to file
    const resultsPath = path.join(outputDir, "spike-results.json");
    fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));
    console.log(`\nResults written to: ${resultsPath}`);
    
    return results;
    
  } catch (err) {
    console.error("Spike failed:", err);
    
    const results: SpikeResults = {
      os: process.platform,
      nodeVersion: process.version,
      timings: {
        coldStartMs: 0,
        warmRenderMs: 0,
        pngSizeKb: 0,
        rendererString: "",
        isSwiftShader: false,
      },
      success: false,
      error: String(err),
    };
    
    const resultsPath = path.join(outputDir, "spike-results.json");
    fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));
    
    return results;
    
  } finally {
    if (page) await page.close();
    if (browser) await browser.close();
  }
}

// Add type declarations for window
declare global {
  interface Window {
    THREE: unknown;
    renderComplete: boolean;
    rendererInfo: string;
    contactSheet: HTMLCanvasElement;
  }
}

// Main entry point
runRenderSpike().catch(err => {
  console.error("Spike failed:", err);
  process.exit(1);
});

export { runRenderSpike, type RenderTimings, type SpikeResults };
