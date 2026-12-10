/**
 * Contact Sheet Renderer
 * 
 * Renders a 2x2 contact sheet with front, right, top ortho and perspective views.
 * Uses Playwright + SwiftShader for headless rendering.
 */

import { chromium, type Browser, type Page } from "playwright";
import * as fs from "node:fs";
import * as path from "node:path";

/** Entity data for rendering */
export interface RenderEntity {
  id: string;
  name?: string;
  type: "box" | "sphere" | "cylinder" | "group";
  bounds?: {
    min: [number, number, number];
    max: [number, number, number];
  };
  color?: [number, number, number];
  highlighted?: boolean;
}

/** Contact sheet render options */
export interface ContactSheetOptions {
  entities: RenderEntity[];
  highlightIssues?: boolean;
  issueEntityIds?: string[];
  outputPath?: string;
  tileSize?: number;
}

/** Contact sheet render result */
export interface ContactSheetResult {
  base64Png: string;
  filePath: string;
  sizeKb: number;
  width: number;
  height: number;
}

function generateHtml(entities: RenderEntity[], issueIds: Set<string>): string {
  const entitiesJson = JSON.stringify(entities);
  const issueIdsJson = JSON.stringify(Array.from(issueIds));
  
  return `
<!DOCTYPE html>
<html>
<head>
  <title>Plinth Contact Sheet</title>
  <style>
    body { margin: 0; overflow: hidden; background: #1a1a2e; }
    canvas { display: block; }
    #labels { position: absolute; top: 0; left: 0; pointer-events: none; }
  </style>
</head>
<body>
  <canvas id="labels"></canvas>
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
    
    window.renderComplete = false;
    window.rendererInfo = '';
    
    const TILE_SIZE = 512;
    const entities = ${entitiesJson};
    const issueIds = new Set(${issueIdsJson});
    
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1a2e);
    
    // Color palette
    const normalColor = 0x4a90d9;
    const highlightColor = 0xff4444;
    
    // Create meshes for entities
    const entityMeshes = [];
    entities.forEach((entity, idx) => {
      if (!entity.bounds) return;
      
      const size = [
        entity.bounds.max[0] - entity.bounds.min[0],
        entity.bounds.max[1] - entity.bounds.min[1],
        entity.bounds.max[2] - entity.bounds.min[2],
      ];
      const center = [
        (entity.bounds.min[0] + entity.bounds.max[0]) / 2,
        (entity.bounds.min[1] + entity.bounds.max[1]) / 2,
        (entity.bounds.min[2] + entity.bounds.max[2]) / 2,
      ];
      
      let geometry;
      if (entity.type === 'sphere') {
        geometry = new THREE.SphereGeometry(Math.max(...size) / 2, 32, 32);
      } else if (entity.type === 'cylinder') {
        geometry = new THREE.CylinderGeometry(size[0] / 2, size[0] / 2, size[1], 32);
      } else {
        geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
      }
      
      const isIssue = issueIds.has(entity.id);
      const color = isIssue ? highlightColor : (entity.color ? 
        new THREE.Color(entity.color[0], entity.color[1], entity.color[2]) : 
        new THREE.Color(normalColor));
      
      const material = new THREE.MeshStandardMaterial({ 
        color,
        transparent: isIssue,
        opacity: isIssue ? 0.8 : 1.0,
      });
      
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(center[0], center[1], center[2]);
      mesh.name = entity.name || entity.id;
      mesh.userData = { id: entity.id, name: entity.name, isIssue };
      scene.add(mesh);
      entityMeshes.push(mesh);
    });
    
    // Add lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);
    
    const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
    directionalLight.position.set(5, 5, 5);
    scene.add(directionalLight);
    
    // Add grid helper
    const gridHelper = new THREE.GridHelper(20, 20, 0x444444, 0x222222);
    gridHelper.position.y = 0;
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
    }
    
    // Calculate scene bounds
    let sceneBounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    entities.forEach(e => {
      if (!e.bounds) return;
      for (let i = 0; i < 3; i++) {
        sceneBounds.min[i] = Math.min(sceneBounds.min[i], e.bounds.min[i]);
        sceneBounds.max[i] = Math.max(sceneBounds.max[i], e.bounds.max[i]);
      }
    });
    
    const sceneCenter = [
      (sceneBounds.min[0] + sceneBounds.max[0]) / 2,
      (sceneBounds.min[1] + sceneBounds.max[1]) / 2,
      (sceneBounds.min[2] + sceneBounds.max[2]) / 2,
    ];
    const sceneSize = Math.max(
      sceneBounds.max[0] - sceneBounds.min[0],
      sceneBounds.max[1] - sceneBounds.min[1],
      sceneBounds.max[2] - sceneBounds.min[2]
    );
    const frustumSize = sceneSize * 0.6;
    const distance = sceneSize * 1.5;
    
    // Camera configurations
    const cameraConfigs = [
      { type: 'ortho', pos: [sceneCenter[0], sceneCenter[1], sceneCenter[2] + distance], name: 'Front' },
      { type: 'ortho', pos: [sceneCenter[0] + distance, sceneCenter[1], sceneCenter[2]], name: 'Right' },
      { type: 'ortho', pos: [sceneCenter[0], sceneCenter[1] + distance, sceneCenter[2]], name: 'Top' },
      { type: 'persp', pos: null, name: 'Perspective' },
    ];
    
    function createCamera(config) {
      const aspect = 1;
      
      if (config.type === 'ortho') {
        const camera = new THREE.OrthographicCamera(
          -frustumSize * aspect, frustumSize * aspect,
          frustumSize, -frustumSize,
          0.1, distance * 3
        );
        camera.position.set(...config.pos);
        camera.lookAt(sceneCenter[0], sceneCenter[1], sceneCenter[2]);
        return camera;
      } else {
        // Perspective: 35° FOV, 45° azimuth, 30° elevation
        const camera = new THREE.PerspectiveCamera(35, aspect, 0.1, distance * 3);
        const azimuth = 45 * Math.PI / 180;
        const elevation = 30 * Math.PI / 180;
        const x = sceneCenter[0] + distance * Math.cos(elevation) * Math.sin(azimuth);
        const y = sceneCenter[1] + distance * Math.sin(elevation);
        const z = sceneCenter[2] + distance * Math.cos(elevation) * Math.cos(azimuth);
        camera.position.set(x, y, z);
        camera.lookAt(sceneCenter[0], sceneCenter[1], sceneCenter[2]);
        return camera;
      }
    }
    
    // Render all views
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    
    cameraConfigs.forEach((config, i) => {
      const camera = createCamera(config);
      renderer.render(scene, camera);
      
      const col = i % 2;
      const row = Math.floor(i / 2);
      ctx.drawImage(renderer.domElement, col * TILE_SIZE, row * TILE_SIZE);
      
      // Add view label
      ctx.fillStyle = 'white';
      ctx.font = 'bold 20px Arial';
      ctx.fillText(config.name, col * TILE_SIZE + 10, row * TILE_SIZE + 30);
      
      // Add entity labels for perspective view
      if (config.type === 'persp') {
        ctx.font = '12px Arial';
        entityMeshes.forEach(mesh => {
          const pos = mesh.position.clone().project(camera);
          const x = col * TILE_SIZE + (pos.x + 1) / 2 * TILE_SIZE;
          const y = row * TILE_SIZE + (-pos.y + 1) / 2 * TILE_SIZE;
          
          if (pos.z < 1) {
            ctx.fillStyle = mesh.userData.isIssue ? '#ff4444' : '#ffffff';
            const label = mesh.userData.name || mesh.userData.id.slice(0, 8);
            ctx.fillText(label, x + 5, y);
          }
        });
      }
    });
    
    window.contactSheet = canvas;
    window.renderComplete = true;
  </script>
</body>
</html>
`;
}

export async function renderContactSheet(options: ContactSheetOptions): Promise<ContactSheetResult> {
  const {
    entities,
    highlightIssues = false,
    issueEntityIds = [],
    outputPath,
    tileSize = 512,
  } = options;

  const issueIds = new Set(highlightIssues ? issueEntityIds : []);
  const html = generateHtml(entities, issueIds);

  let browser: Browser | null = null;
  let page: Page | null = null;

  try {
    const launchArgs = [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--disable-gpu-sandbox",
    ];
    
    if (process.platform === "linux") {
      launchArgs.push("--no-sandbox", "--disable-setuid-sandbox");
    }

    browser = await chromium.launch({
      headless: true,
      args: launchArgs,
    });

    page = await browser.newPage({
      viewport: { width: 1024, height: 1024 },
    });

    const htmlDataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    await page.goto(htmlDataUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(() => window.renderComplete === true, { timeout: 30000 });

    const pngBase64 = await page.evaluate(() => {
      const dataUrl = window.contactSheet.toDataURL("image/png");
      return dataUrl.split(",")[1] ?? "";
    });

    const pngBuffer = Buffer.from(pngBase64, "base64");
    const finalPath = outputPath || path.join(process.cwd(), "contact-sheet.png");
    
    fs.mkdirSync(path.dirname(finalPath), { recursive: true });
    fs.writeFileSync(finalPath, pngBuffer);

    const width = pngBuffer.readUInt32BE(16);
    const height = pngBuffer.readUInt32BE(20);

    return {
      base64Png: pngBase64,
      filePath: finalPath,
      sizeKb: pngBuffer.length / 1024,
      width,
      height,
    };
  } finally {
    if (page) await page.close();
    if (browser) await browser.close();
  }
}

declare global {
  interface Window {
    renderComplete: boolean;
    rendererInfo: string;
    contactSheet: HTMLCanvasElement;
  }
}
