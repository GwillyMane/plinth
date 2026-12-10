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
  meshData?: {
    vertices: number[];
    indices: number[];
    normals?: number[];
  };
  color?: [number, number, number];
  highlighted?: boolean;
}

/** Finding severity for filtering highlights */
export type FindingSeverity = "error" | "warning" | "info";

/** Contact sheet render options */
export interface ContactSheetOptions {
  entities: RenderEntity[];
  highlightIssues?: boolean;
  issueEntityIds?: string[];
  issueSeverities?: Map<string, FindingSeverity>;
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

function generateHtml(
  entities: RenderEntity[],
  issueIds: Set<string>,
  issueSeverities: Map<string, FindingSeverity>
): string {
  const entitiesJson = JSON.stringify(entities);
  const issueIdsJson = JSON.stringify(Array.from(issueIds));
  const severitiesJson = JSON.stringify(Array.from(issueSeverities.entries()));
  
  return `
<!DOCTYPE html>
<html>
<head>
  <title>Plinth Contact Sheet</title>
  <style>
    body { margin: 0; overflow: hidden; background: #f0f0f0; }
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
    
    window.renderComplete = false;
    window.rendererInfo = '';
    
    const TILE_SIZE = 512;
    const entities = ${entitiesJson};
    const issueIds = new Set(${issueIdsJson});
    const severities = new Map(${severitiesJson});
    
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf5f5f5);
    
    // Distinct neutral color palette for entities
    const colorPalette = [
      0x7cb4c9, // soft blue
      0xc9a97c, // warm tan
      0x9cc97c, // sage green
      0xc97c9c, // dusty rose
      0xb8a0d0, // lavender
      0xd0c8a0, // cream
      0xa0c8d0, // seafoam
      0xd0a0a0, // blush
    ];
    
    // Warning/error colors
    const warningColor = 0xffa500;
    const errorColor = 0xff3333;
    
    // Hash function for stable colors
    function hashId(id) {
      let hash = 0;
      for (let i = 0; i < id.length; i++) {
        const char = id.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
      }
      return Math.abs(hash);
    }

    // Create meshes for entities
    const entityMeshes = [];
    
    entities.forEach((entity, idx) => {
      let geometry;
      let center = [0, 0, 0];
      
      // Use real mesh data if available, otherwise fall back to bounds
      if (entity.meshData && entity.meshData.vertices.length > 0) {
        // Build BufferGeometry from mesh data
        geometry = new THREE.BufferGeometry();
        const vertices = new Float32Array(entity.meshData.vertices);
        geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
        
        if (entity.meshData.indices.length > 0) {
          const indices = new Uint32Array(entity.meshData.indices);
          geometry.setIndex(new THREE.BufferAttribute(indices, 1));
        }
        
        if (entity.meshData.normals && entity.meshData.normals.length > 0) {
          const normals = new Float32Array(entity.meshData.normals);
          geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        } else {
          geometry.computeVertexNormals();
        }
        
        // Calculate center from geometry bounding box
        geometry.computeBoundingBox();
        if (geometry.boundingBox) {
          center = [
            (geometry.boundingBox.min.x + geometry.boundingBox.max.x) / 2,
            (geometry.boundingBox.min.y + geometry.boundingBox.max.y) / 2,
            (geometry.boundingBox.min.z + geometry.boundingBox.max.z) / 2,
          ];
        }
      } else if (entity.bounds) {
        // Fallback to AABB box from bounds
        const size = [
          entity.bounds.max[0] - entity.bounds.min[0],
          entity.bounds.max[1] - entity.bounds.min[1],
          entity.bounds.max[2] - entity.bounds.min[2],
        ];
        center = [
          (entity.bounds.min[0] + entity.bounds.max[0]) / 2,
          (entity.bounds.min[1] + entity.bounds.max[1]) / 2,
          (entity.bounds.min[2] + entity.bounds.max[2]) / 2,
        ];
        
        if (entity.type === 'sphere') {
          geometry = new THREE.SphereGeometry(Math.max(...size) / 2, 32, 32);
        } else if (entity.type === 'cylinder') {
          geometry = new THREE.CylinderGeometry(size[0] / 2, size[0] / 2, size[1], 32);
        } else {
          geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
        }
      } else {
        // No mesh data or bounds, skip
        return;
      }
      
      // Ensure bounding box is computed for all geometries (needed for labels)
      geometry.computeBoundingBox();
      
      const isIssue = issueIds.has(entity.id);
      const severity = severities.get(entity.id);
      
      // Only highlight warning and error, not info
      const shouldHighlight = isIssue && (severity === 'warning' || severity === 'error');
      
      let color;
      if (shouldHighlight) {
        color = severity === 'error' ? errorColor : warningColor;
      } else if (entity.color) {
        color = new THREE.Color(entity.color[0], entity.color[1], entity.color[2]);
      } else {
        // Stable color based on entity id hash
        const colorIdx = hashId(entity.id) % colorPalette.length;
        color = colorPalette[colorIdx];
      }
      
      const material = new THREE.MeshStandardMaterial({ 
        color,
        roughness: 0.7,
        metalness: 0.1,
        side: THREE.DoubleSide,
      });
      
      const mesh = new THREE.Mesh(geometry, material);
      
      // Position at mesh center only for AABB fallback (meshData already has correct positions)
      if (!entity.meshData || entity.meshData.vertices.length === 0) {
        mesh.position.set(center[0], center[1], center[2]);
      }
      
      // Label: name only (no id suffix)
      const label = entity.name || '';
      mesh.name = label;
      mesh.userData = { 
        id: entity.id, 
        name: entity.name, 
        isIssue: shouldHighlight,
        label,
        severity,
      };
      
      scene.add(mesh);
      
      // Add edge lines for readability
      const edges = new THREE.EdgesGeometry(geometry);
      const lineMaterial = new THREE.LineBasicMaterial({ 
        color: shouldHighlight ? (severity === 'error' ? 0xcc0000 : 0xcc6600) : 0x333333, 
        linewidth: 1,
      });
      const wireframe = new THREE.LineSegments(edges, lineMaterial);
      if (!entity.meshData || entity.meshData.vertices.length === 0) {
        wireframe.position.copy(mesh.position);
      }
      scene.add(wireframe);
      
      entityMeshes.push(mesh);
    });
    
    // Add lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);
    
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(10, 15, 10);
    scene.add(directionalLight);
    
    const fillLight = new THREE.DirectionalLight(0xffffff, 0.3);
    fillLight.position.set(-5, 5, -5);
    scene.add(fillLight);
    
    // Add ground plane
    const groundGeometry = new THREE.PlaneGeometry(50, 50);
    const groundMaterial = new THREE.MeshStandardMaterial({ 
      color: 0xdddddd, 
      side: THREE.DoubleSide,
    });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    scene.add(ground);
    
    // Add grid on ground
    const gridHelper = new THREE.GridHelper(50, 50, 0xbbbbbb, 0xcccccc);
    gridHelper.position.y = 0.01;
    scene.add(gridHelper);
    
    // Create renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(TILE_SIZE, TILE_SIZE);
    renderer.shadowMap.enabled = true;
    document.body.appendChild(renderer.domElement);
    
    // Get renderer info
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      window.rendererInfo = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
    }
    
    // Calculate scene bounds from entities (excluding ground)
    let sceneBounds = { 
      min: [Infinity, Infinity, Infinity], 
      max: [-Infinity, -Infinity, -Infinity] 
    };
    entities.forEach(e => {
      let eBounds = null;
      
      // Use mesh data bounds if available
      if (e.meshData && e.meshData.vertices.length > 0) {
        const verts = e.meshData.vertices;
        eBounds = {
          min: [Infinity, Infinity, Infinity],
          max: [-Infinity, -Infinity, -Infinity]
        };
        for (let i = 0; i < verts.length; i += 3) {
          eBounds.min[0] = Math.min(eBounds.min[0], verts[i]);
          eBounds.max[0] = Math.max(eBounds.max[0], verts[i]);
          eBounds.min[1] = Math.min(eBounds.min[1], verts[i + 1]);
          eBounds.max[1] = Math.max(eBounds.max[1], verts[i + 1]);
          eBounds.min[2] = Math.min(eBounds.min[2], verts[i + 2]);
          eBounds.max[2] = Math.max(eBounds.max[2], verts[i + 2]);
        }
      } else if (e.bounds) {
        eBounds = e.bounds;
      }
      
      if (!eBounds) return;
      
      for (let i = 0; i < 3; i++) {
        sceneBounds.min[i] = Math.min(sceneBounds.min[i], eBounds.min[i]);
        sceneBounds.max[i] = Math.max(sceneBounds.max[i], eBounds.max[i]);
      }
    });
    
    // Add margin (20%) to bounds
    const margin = 0.2;
    const sceneWidth = sceneBounds.max[0] - sceneBounds.min[0];
    const sceneHeight = sceneBounds.max[1] - sceneBounds.min[1];
    const sceneDepth = sceneBounds.max[2] - sceneBounds.min[2];
    
    sceneBounds.min[0] -= sceneWidth * margin;
    sceneBounds.max[0] += sceneWidth * margin;
    sceneBounds.min[1] -= sceneHeight * margin;
    sceneBounds.max[1] += sceneHeight * margin;
    sceneBounds.min[2] -= sceneDepth * margin;
    sceneBounds.max[2] += sceneDepth * margin;
    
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
    
    // Frustum size for ortho views to fit scene with margin
    const frustumSize = sceneSize * 0.55;
    const distance = sceneSize * 2;
    
    // Camera configurations
    // Front camera at negative Z, looking toward positive Z (sees front wall at z=-3 where door is)
    const cameraConfigs = [
      { type: 'ortho', pos: [sceneCenter[0], sceneCenter[1], sceneCenter[2] - distance], name: 'Front' },
      { type: 'ortho', pos: [sceneCenter[0] + distance, sceneCenter[1], sceneCenter[2]], name: 'Right' },
      { type: 'ortho', pos: [sceneCenter[0], sceneCenter[1] + distance, sceneCenter[2]], name: 'Top', up: [0, 0, -1] },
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
        if (config.up) {
          camera.up.set(...config.up);
        }
        camera.lookAt(sceneCenter[0], sceneCenter[1], sceneCenter[2]);
        return camera;
      } else {
        // Perspective: 35° FOV, 45° azimuth, 30° elevation
        // Auto-frame to fit entire scene
        const camera = new THREE.PerspectiveCamera(35, aspect, 0.1, distance * 5);
        const azimuth = 45 * Math.PI / 180;
        const elevation = 30 * Math.PI / 180;
        
        // Calculate distance to fit scene in view
        const fovRad = 35 * Math.PI / 180;
        const perspDist = (sceneSize / 2) / Math.tan(fovRad / 2) * 1.5;
        
        const x = sceneCenter[0] + perspDist * Math.cos(elevation) * Math.sin(azimuth);
        const y = sceneCenter[1] + perspDist * Math.sin(elevation);
        const z = sceneCenter[2] + perspDist * Math.cos(elevation) * Math.cos(azimuth);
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
      
      // Add view label with background
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.fillRect(col * TILE_SIZE + 5, row * TILE_SIZE + 8, 90, 24);
      ctx.fillStyle = 'white';
      ctx.font = 'bold 16px Arial';
      ctx.fillText(config.name, col * TILE_SIZE + 10, row * TILE_SIZE + 26);
      
      // Add entity labels - show more labels in perspective view
      ctx.font = 'bold 10px Arial';
      
      const tileLeft = col * TILE_SIZE;
      const tileRight = (col + 1) * TILE_SIZE;
      const tileTop = row * TILE_SIZE;
      const tileBottom = (row + 1) * TILE_SIZE;
      
      // Collect label data
      const labelData = [];
      entityMeshes.forEach(mesh => {
        const labelText = mesh.userData.label || '';
        if (!labelText) return;
        
        // Get bounding box center for label position
        const labelPos = new THREE.Vector3();
        if (mesh.geometry.boundingBox) {
          mesh.geometry.boundingBox.getCenter(labelPos);
        } else {
          labelPos.copy(mesh.position);
        }
        
        const projected = labelPos.clone().project(camera);
        const x = col * TILE_SIZE + (projected.x + 1) / 2 * TILE_SIZE;
        const y = row * TILE_SIZE + (-projected.y + 1) / 2 * TILE_SIZE;
        
        // Check if within visible frustum
        if (projected.z >= 1 || projected.z <= -1) return;
        
        // Check if within tile bounds (with margin)
        if (x < tileLeft - 50 || x > tileRight + 50) return;
        if (y < tileTop - 50 || y > tileBottom + 50) return;
        
        labelData.push({ mesh, labelText, x, y, z: projected.z });
      });
      
      // Sort by depth (furthest first so closest labels are drawn on top)
      labelData.sort((a, b) => b.z - a.z);
      
      labelData.forEach(({ mesh, labelText, x: rawX, y: rawY }) => {
        // Clamp labels to stay inside tile
        const bgWidth = Math.max(ctx.measureText(labelText).width + 6, 16);
        const x = Math.max(tileLeft + bgWidth / 2 + 5, Math.min(tileRight - bgWidth / 2 - 5, rawX));
        const y = Math.max(tileTop + 32, Math.min(tileBottom - 10, rawY));
        
        // Background for label
        ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
        ctx.fillRect(x - bgWidth / 2, y - 7, bgWidth, 14);
        
        // Label text
        ctx.fillStyle = mesh.userData.isIssue 
          ? (mesh.userData.severity === 'error' ? '#ff6666' : '#ffaa00')
          : '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(labelText, x, y + 3);
        ctx.textAlign = 'left';
      });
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
    issueSeverities = new Map(),
    outputPath,
    tileSize = 512,
  } = options;

  const issueIds = new Set(highlightIssues ? issueEntityIds : []);
  const html = generateHtml(entities, issueIds, issueSeverities);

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
