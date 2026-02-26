import { chromium } from '@playwright/test';
import { mkdirSync } from 'fs';

const screenshotsDir = 'C:/Users/luke6/Progetti/MQ-9B-SkyGuardian-Simulator/screenshots';
try { mkdirSync(screenshotsDir, { recursive: true }); } catch(e) {}

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function run() {
  // headless: false => browser VISIBLE to user
  const browser = await chromium.launch({
    headless: false,
    slowMo: 100,
    args: ['--start-maximized']
  });

  const context = await browser.newContext({
    viewport: { width: 1400, height: 900 }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  // ─── Step 1: Navigate ───────────────────────────────────────────────────────
  console.log('\n=== Step 1: Opening http://localhost:3000 ===');
  await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
  console.log('Title:', await page.title());
  console.log('URL  :', page.url());

  // ─── Step 2: Initial screenshot ──────────────────────────────────────────────
  console.log('\n=== Step 2: Initial screenshot ===');
  await page.screenshot({ path: `${screenshotsDir}/01-initial.png` });
  console.log('Saved: 01-initial.png');

  // Read initial state from the page
  const initialState = await page.evaluate(() => {
    return document.body.innerText.substring(0, 2000);
  });
  console.log('\nInitial page text:\n', initialState.substring(0, 800));

  // ─── Step 3: Click "Navigation" tab ─────────────────────────────────────────
  console.log('\n=== Step 3: Clicking Navigation tab ===');
  const navBtn = page.locator('button:has-text("Navigation"), [role="tab"]:has-text("Navigation"), a:has-text("Navigation")').first();
  await navBtn.waitFor({ state: 'visible' });
  await navBtn.click();
  console.log('Clicked Navigation tab');
  await sleep(2500); // wait for map to fully render

  // ─── Step 4: Screenshot of Navigation tab ────────────────────────────────────
  console.log('\n=== Step 4: Screenshot of Navigation tab ===');
  await page.screenshot({ path: `${screenshotsDir}/02-navigation-tab.png` });
  console.log('Saved: 02-navigation-tab.png');

  // Inspect what the Navigation tab shows
  const navState = await page.evaluate(() => {
    const leaflet = document.querySelector('.leaflet-container');
    const bounds  = leaflet ? leaflet.getBoundingClientRect() : null;
    const bodyText = document.body.innerText.substring(0, 3000);

    // Look for flight_state, altitude-like info in the DOM
    const allText = document.body.innerText;
    const flightStateMatch = allText.match(/flight.?state[:\s]+(\w+)/i);
    const altMatch  = allText.match(/alt(?:itude)?[:\s]+([\d.]+)/i);
    const missionMatch = allText.match(/mission[:\s]+(\w+)/i);

    return {
      hasLeaflet: !!leaflet,
      leafletBounds: bounds,
      flightState: flightStateMatch ? flightStateMatch[1] : 'not found',
      altitude: altMatch ? altMatch[1] : 'not found',
      missionState: missionMatch ? missionMatch[1] : 'not found',
      bodyText
    };
  });

  console.log('Has Leaflet map:', navState.hasLeaflet);
  console.log('Leaflet bounds :', JSON.stringify(navState.leafletBounds));
  console.log('flight_state   :', navState.flightState);
  console.log('altitude       :', navState.altitude);
  console.log('mission state  :', navState.missionState);
  console.log('\nNav tab text (first 1200 chars):');
  console.log(navState.bodyText.substring(0, 1200));

  // ─── Step 5: Click on a point on the map ────────────────────────────────────
  console.log('\n=== Step 5: Clicking a point on the map ===');
  let clickX, clickY;

  if (navState.hasLeaflet && navState.leafletBounds) {
    const b = navState.leafletBounds;
    clickX = Math.round(b.x + b.width  * 0.5);
    clickY = Math.round(b.y + b.height * 0.45);
  } else {
    // Fallback: viewport center
    const vp = page.viewportSize();
    clickX = Math.round(vp.width  / 2);
    clickY = Math.round(vp.height / 2);
  }

  console.log(`Clicking map at (${clickX}, ${clickY})`);
  await page.mouse.click(clickX, clickY);
  console.log('Map click done. Waiting 5 seconds...');
  await sleep(5000);

  // ─── Step 6: Screenshot 5s after click ──────────────────────────────────────
  console.log('\n=== Step 6: Screenshot after 5s ===');
  await page.screenshot({ path: `${screenshotsDir}/03-after-5s.png` });
  console.log('Saved: 03-after-5s.png');

  const state5s = await page.evaluate(() => {
    const allText = document.body.innerText;
    const flightStateMatch = allText.match(/flight.?state[:\s]+(\w+)/i);
    const altMatch  = allText.match(/alt(?:itude)?[:\s]+([\d.]+)/i);
    const missionMatch = allText.match(/mission[:\s]+([^\n]+)/i);
    const statusMatch  = allText.match(/status[:\s]+([^\n]+)/i);
    return {
      flightState: flightStateMatch ? flightStateMatch[1] : 'not found',
      altitude: altMatch ? altMatch[1] : 'not found',
      missionState: missionMatch ? missionMatch[1] : 'not found',
      status: statusMatch ? statusMatch[1] : 'not found',
      bodyText: allText.substring(0, 3000)
    };
  });

  console.log('\n--- State at 5s after click ---');
  console.log('flight_state :', state5s.flightState);
  console.log('altitude     :', state5s.altitude);
  console.log('mission      :', state5s.missionState);
  console.log('status       :', state5s.status);
  console.log('\nPage text:\n', state5s.bodyText.substring(0, 1500));

  // ─── Step 7 & 8: Wait another 10 seconds then final screenshot ──────────────
  console.log('\n=== Step 7-8: Waiting 10 more seconds, then final screenshot ===');
  // Take a screenshot every ~3s to capture transitions
  for (let i = 1; i <= 3; i++) {
    await sleep(3333);
    await page.screenshot({ path: `${screenshotsDir}/04-interval-${i}.png` });
    console.log(`Saved: 04-interval-${i}.png`);
  }
  await sleep(1000); // total ~11s

  // Final screenshot
  console.log('\n=== Final Screenshot ===');
  await page.screenshot({ path: `${screenshotsDir}/05-final.png` });
  console.log('Saved: 05-final.png');

  // ─── Step 9: Final state report ─────────────────────────────────────────────
  const finalState = await page.evaluate(() => {
    const allText = document.body.innerText;

    // Try multiple regex patterns for different UI formats
    const patterns = {
      flight_state: [
        /flight[_\s-]?state[:\s=]+([^\n,]+)/gi,
        /state[:\s=]+([^\n,]+)/gi,
      ],
      altitude: [
        /alt(?:itude)?[:\s=]+([\d.]+)\s*m?/gi,
        /([\d.]+)\s*m(?:eters?)?/gi,
      ],
      mission: [
        /mission[_\s-]?status[:\s=]+([^\n,]+)/gi,
        /mission[:\s=]+([^\n,]+)/gi,
      ],
    };

    const extract = (pats) => {
      for (const pat of pats) {
        const m = pat.exec(allText);
        if (m) return m[1].trim();
        pat.lastIndex = 0;
      }
      return 'not found';
    };

    return {
      flightState: extract(patterns.flight_state),
      altitude: extract(patterns.altitude),
      mission: extract(patterns.mission),
      fullText: allText
    };
  });

  console.log('\n==========================================');
  console.log('FINAL STATE REPORT');
  console.log('==========================================');
  console.log('flight_state :', finalState.flightState);
  console.log('altitude     :', finalState.altitude);
  console.log('mission      :', finalState.mission);
  console.log('\nFull page text (up to 3000 chars):');
  console.log(finalState.fullText.substring(0, 3000));
  console.log('==========================================');

  // Keep browser open for 5s so user can see it
  console.log('\nBrowser stays open for 5 more seconds...');
  await sleep(5000);

  await browser.close();
  console.log('\nAll screenshots in:', screenshotsDir);
  console.log('Test complete!');
}

run().catch(err => {
  console.error('\nTest FAILED:', err.message);
  console.error(err.stack);
  process.exit(1);
});
