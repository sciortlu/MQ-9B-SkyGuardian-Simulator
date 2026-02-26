import { chromium } from '@playwright/test';
import { mkdirSync } from 'fs';

const screenshotsDir = 'C:/Users/luke6/Progetti/MQ-9B-SkyGuardian-Simulator/screenshots';
try { mkdirSync(screenshotsDir, { recursive: true }); } catch(e) {}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1400, height: 900 });
  page.setDefaultTimeout(15000);

  // Step 1: Open the app
  console.log('Step 1: Opening http://localhost:3000...');
  await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
  console.log('Page title:', await page.title());
  console.log('Page URL:', page.url());

  // Step 2: Screenshot of initial page
  console.log('\nStep 2: Taking initial screenshot...');
  await page.screenshot({ path: `${screenshotsDir}/01-initial.png`, fullPage: true });
  console.log('Screenshot saved: 01-initial.png');

  // Step 3: Click on "Navigation" tab
  console.log('\nStep 3: Clicking the Navigation tab...');
  const navBtn = page.locator('button:has-text("Navigation")').first();
  await navBtn.waitFor({ state: 'visible' });
  await navBtn.click();
  console.log('Clicked Navigation tab!');
  await page.waitForTimeout(2000); // wait for map to load

  // Step 4: Screenshot of Navigation tab
  console.log('\nStep 4: Taking screenshot of Navigation tab with map...');
  await page.screenshot({ path: `${screenshotsDir}/02-navigation-tab.png`, fullPage: true });
  console.log('Screenshot saved: 02-navigation-tab.png');

  // Inspect the page after clicking Navigation
  const mapInfo = await page.evaluate(() => {
    const leaflet = document.querySelector('.leaflet-container');
    const canvases = document.querySelectorAll('canvas');
    const svgs = document.querySelectorAll('svg');
    const droneMarker = document.querySelector('.leaflet-marker-icon, .drone-marker');
    const allClassNames = Array.from(document.querySelectorAll('[class]'))
      .map(el => (typeof el.className === 'string' ? el.className : ''))
      .filter(c => c && (c.toLowerCase().includes('map') || c.toLowerCase().includes('leaf') || c.toLowerCase().includes('drone') || c.toLowerCase().includes('marker')))
      .slice(0, 30);
    return {
      hasLeaflet: !!leaflet,
      leafletBounds: leaflet ? leaflet.getBoundingClientRect() : null,
      canvasCount: canvases.length,
      svgCount: svgs.length,
      hasDroneMarker: !!droneMarker,
      droneMarkerClass: droneMarker ? droneMarker.className : null,
      relevantClasses: allClassNames,
      bodyText: document.body.innerText.substring(0, 1000)
    };
  });
  console.log('\nMap info after clicking Navigation:');
  console.log('  Has Leaflet map:', mapInfo.hasLeaflet);
  console.log('  Leaflet bounds:', JSON.stringify(mapInfo.leafletBounds));
  console.log('  Canvas count:', mapInfo.canvasCount);
  console.log('  SVG count:', mapInfo.svgCount);
  console.log('  Has drone marker:', mapInfo.hasDroneMarker);
  console.log('  Drone marker class:', mapInfo.droneMarkerClass);
  console.log('  Relevant classes:', mapInfo.relevantClasses);

  // Step 5: Click on the map (Mediterranean area)
  console.log('\nStep 5: Clicking on the map (Mediterranean area)...');
  let clickDone = false;

  if (mapInfo.hasLeaflet && mapInfo.leafletBounds) {
    const b = mapInfo.leafletBounds;
    // Click roughly in the center of the map
    const clickX = b.x + b.width * 0.5;
    const clickY = b.y + b.height * 0.4;
    console.log(`  Clicking Leaflet map at (${clickX.toFixed(0)}, ${clickY.toFixed(0)})`);
    await page.mouse.click(clickX, clickY);
    clickDone = true;
  } else {
    // Try canvas or generic center
    const mapEl = await page.$('.leaflet-container, canvas, #map, [class*="map"]');
    if (mapEl) {
      const box = await mapEl.boundingBox();
      if (box) {
        const clickX = box.x + box.width / 2;
        const clickY = box.y + box.height / 2;
        console.log(`  Clicking map element at (${clickX.toFixed(0)}, ${clickY.toFixed(0)})`);
        await page.mouse.click(clickX, clickY);
        clickDone = true;
      }
    }
  }

  if (!clickDone) {
    const vp = page.viewportSize();
    console.log('  No map found, clicking viewport center');
    await page.mouse.click(vp.width / 2, vp.height / 2);
  }

  await page.waitForTimeout(2000);

  // Step 6: Screenshot after click
  console.log('\nStep 6: Taking screenshot after map click...');
  await page.screenshot({ path: `${screenshotsDir}/03-after-click.png`, fullPage: true });
  console.log('Screenshot saved: 03-after-click.png');

  // Check for popups, modals, or new state
  const afterClick = await page.evaluate(() => {
    const dialogs = document.querySelectorAll('[role="dialog"], .modal, .popup, .alert, .notification');
    const markers = document.querySelectorAll('.leaflet-marker-icon');
    const targetEls = document.querySelectorAll('[class*="target"], [class*="waypoint"], [class*="mission"]');
    return {
      dialogCount: dialogs.length,
      markerCount: markers.length,
      targetElementCount: targetEls.length,
      targetClasses: Array.from(targetEls).map(el => (typeof el.className === 'string' ? el.className : '')).slice(0, 10),
      bodyText: document.body.innerText.substring(0, 2000)
    };
  });
  console.log('\nAfter click state:');
  console.log('  Dialog/popups:', afterClick.dialogCount);
  console.log('  Leaflet markers:', afterClick.markerCount);
  console.log('  Target/waypoint elements:', afterClick.targetElementCount);
  console.log('  Target classes:', afterClick.targetClasses);
  console.log('\nPage text (first 1000 chars):');
  console.log(afterClick.bodyText.substring(0, 1000));

  // Get full HTML structure for debugging
  const structure = await page.evaluate(() => {
    const getTree = (el, depth = 0) => {
      if (depth > 5) return '';
      if (!el.tagName) return '';
      const tag = el.tagName.toLowerCase();
      const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
      const id = el.id ? `#${el.id}` : '';
      let out = `${'  '.repeat(depth)}${tag}${id}${cls}\n`;
      for (const child of el.children) {
        out += getTree(child, depth + 1);
      }
      return out;
    };
    return getTree(document.body).substring(0, 8000);
  });
  console.log('\nDOM Tree:');
  console.log(structure);

  await browser.close();
  console.log('\nAll screenshots saved to:', screenshotsDir);
  console.log('Test completed successfully!');
}

run().catch(err => {
  console.error('Test failed:', err.message);
  process.exit(1);
});
