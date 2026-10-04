/**
 * One-shot script: fetch Elementor popup ID 385 from the live site via Puppeteer,
 * save the rendered HTML fragment to tommyjoy-site/popup-385.html.
 * Usage: node fetch-popup.js
 */
import puppeteer from 'puppeteer';
import fs from 'node:fs/promises';

const base = new URL(process.env.MIRROR_URL || 'https://tommyjoy.ir/');
const outputFile = 'tommyjoy-site/popup-385.html';
const executablePath = process.env.MIRROR_CHROME || '/opt/google/chrome/chrome';

const browser = await puppeteer.launch({
  headless: true,
  executablePath,
  args: [
    '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--disable-blink-features=AutomationControlled',
    '--disable-quic', '--disable-http3', '--disable-features=UseDnsHttpsSvcb,HttpDns',
  ],
});

try {
  const tab = await browser.newPage();
  await tab.setUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
  await tab.setViewport({ width: 1440, height: 900 });

  // Navigate to homepage, click the hamburger to trigger popup load
  console.log('Loading homepage...');
  await tab.goto(base.href, { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise(r => setTimeout(r, 2000));

  // Click the hamburger icon (elementor-action popup:open link)
  const triggered = await tab.evaluate(() => {
    const link = document.querySelector('a[href*="popup%3Aopen"], a[href*="popup:open"]');
    if (link) { link.click(); return true; }
    return false;
  });
  console.log('Hamburger click triggered:', triggered);

  if (triggered) {
    // Wait for the popup to appear in the DOM
    await tab.waitForSelector('[data-elementor-id="385"]', { timeout: 15000 }).catch(() => null);
    await new Promise(r => setTimeout(r, 2000));
  }

  // Extract the popup element HTML
  const popupHtml = await tab.evaluate(() => {
    const el = document.querySelector('[data-elementor-id="385"]');
    return el ? el.outerHTML : null;
  });

  if (!popupHtml) {
    console.error('Popup element [data-elementor-id="385"] not found in DOM.');
    console.log('Trying ?p=385 direct...');
    await new Promise(r => setTimeout(r, 3000));
    await tab.goto(new URL('/?p=385', base).href, { waitUntil: 'networkidle2', timeout: 60000 });
    await new Promise(r => setTimeout(r, 2000));
    const direct = await tab.evaluate(() => {
      const el = document.querySelector('.elementor[data-elementor-id]') || document.querySelector('[data-elementor-id]');
      return el ? el.outerHTML : null;
    });
    if (!direct) { console.error('Could not fetch popup via either method.'); process.exitCode = 1; }
    else {
      await fs.writeFile(outputFile, direct);
      console.log('Saved popup HTML via direct URL to', outputFile);
    }
  } else {
    await fs.writeFile(outputFile, popupHtml);
    console.log('Saved popup HTML to', outputFile, `(${popupHtml.length} bytes)`);
  }
} finally {
  await browser.close();
}
