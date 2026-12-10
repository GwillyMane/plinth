import { describe, it, expect } from "vitest";
import { chromium } from "playwright";

describe("headless render spike", () => {
  it("can launch headless chromium with SwiftShader", async () => {
    const launchArgs = [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", 
      "--disable-gpu-sandbox",
    ];
    
    if (process.platform === "linux") {
      launchArgs.push("--no-sandbox");
      launchArgs.push("--disable-setuid-sandbox");
    }
    
    const browser = await chromium.launch({
      headless: true,
      args: launchArgs,
    });
    
    const page = await browser.newPage();
    
    // Simple WebGL test
    await page.setContent(`
      <canvas id="c" width="100" height="100"></canvas>
      <script>
        const canvas = document.getElementById('c');
        const gl = canvas.getContext('webgl');
        window.webglSupported = !!gl;
        if (gl) {
          const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
          window.renderer = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : 'unknown';
        }
      </script>
    `);
    
    const webglSupported = await page.evaluate(() => window.webglSupported);
    expect(webglSupported).toBe(true);
    
    const renderer = await page.evaluate(() => window.renderer);
    console.log("WebGL renderer:", renderer);
    
    await page.close();
    await browser.close();
  }, 30000);
});

declare global {
  interface Window {
    webglSupported: boolean;
    renderer: string;
  }
}
