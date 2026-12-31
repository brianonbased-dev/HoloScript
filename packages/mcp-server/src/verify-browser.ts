import { browserTools } from './browser/browser-tools.js';
import { browserPool } from './browser/BrowserPool.js';
import path from 'path';
import fs from 'fs';

async function run() {
  console.log('--- Verifying Browser Tools ---');

  // Ensure examples exist
  const examplePath = path.resolve('examples/hello-world.holo');
  if (!fs.existsSync(examplePath)) {
    console.error('Example file not found:', examplePath);
    process.exit(1);
  }

  // 1. Launch
  console.log('1. Launching browser...');
  const launchResult = await browserTools.browser_launch.handler({
    holoscriptFile: examplePath,
    headless: true, // Keep it headless for CI/test environment unless debugging
    width: 1280,
    height: 720,
  });

  if (!launchResult.success) {
    console.error('Launch failed raw:', launchResult.message);
    process.exit(1);
  }

  const sessionId = launchResult.sessionId;
  console.log('Launch successful. Session:', sessionId);

  // 2. Execute
  console.log('2. Executing script...');
  // Wait a bit for scene to load
  await new Promise((resolve) => setTimeout(resolve, 3000));

  const execResult = await browserTools.browser_execute.handler({
    sessionId,
    script: 'JSON.stringify({ title: document.title, url: window.location.href })',
    captureConsole: true,
  });

  console.log('Execute result:', execResult);

  if (!execResult.success) {
    console.error('Execution failed or returned empty');
  }

  // 3. Screenshot
  console.log('3. Taking screenshot...');
  const screenPath = path.resolve('test-screenshot.png');
  const screenResult = await browserTools.browser_screenshot.handler({
    sessionId,
    outputPath: screenPath,
    type: 'png',
    quality: 100,
    fullPage: false,
  });

  console.log('Screenshot saved to:', screenResult.outputPath);

  if (fs.existsSync(screenPath)) {
    console.log('Screenshot file verified.');
    // Clean up screenshot
    fs.unlinkSync(screenPath);
  } else {
    console.error('Screenshot file missing!');
  }

  // Cleanup
  console.log('Cleaning up session...');
  await browserPool.destroySession(sessionId);
  console.log('Done.');
  process.exit(0);
}

run().catch((err) => {
  console.error('Unhandled error:', err);
  process.exit(1);
});
