const fs = require('fs');

async function main() {
  const jsonRes = await fetch('http://localhost:9222/json');
  const targets = await jsonRes.json();
  const pageTarget = targets.find(t => t.type === 'page');
  if (!pageTarget) {
    console.error('No page target found');
    process.exit(1);
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);

  let idCounter = 1;
  const pending = new Map();

  function sendCommand(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = idCounter++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) reject(data.error);
      else resolve(data.result);
    }
  };

  await new Promise(r => ws.onopen = r);

  // Evaluate script to inspect elements
  const evalResult = await sendCommand('Runtime.evaluate', {
    expression: `(() => {
      const elements = Array.from(document.querySelectorAll('*'));
      const report = [];
      const darkElements = [];

      for (const el of elements) {
        const cs = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const bg = cs.backgroundColor;
        const bgImg = cs.backgroundImage;

        // Check if element is dark (rgb/rgba where r, g, b are all < 100 and opacity > 0.5)
        const rgbMatch = bg.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d\\.]+))?\\)/);
        let isDark = false;
        if (rgbMatch) {
          const [_, r, g, b, a] = rgbMatch;
          const alpha = a !== undefined ? parseFloat(a) : 1;
          if (alpha > 0.3 && parseInt(r) < 80 && parseInt(g) < 80 && parseInt(b) < 80) {
            isDark = true;
          }
        }

        if (rect.width > 200 && rect.height > 100) {
          report.push({
            tag: el.tagName,
            id: el.id,
            className: el.className,
            bg,
            bgImg: bgImg !== 'none' ? bgImg : undefined,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            top: Math.round(rect.top),
            left: Math.round(rect.left),
            isDark,
          });
        }

        if (isDark) {
          darkElements.push({
            tag: el.tagName,
            id: el.id,
            className: el.className,
            text: el.innerText ? el.innerText.substring(0, 40) : '',
            bg,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          });
        }
      }

      return {
        url: window.location.href,
        htmlBg: window.getComputedStyle(document.documentElement).backgroundColor,
        bodyBg: window.getComputedStyle(document.body).backgroundColor,
        rootBg: document.getElementById('root') ? window.getComputedStyle(document.getElementById('root')).backgroundColor : null,
        largeContainers: report,
        darkElements: darkElements,
      };
    })()`,
    returnByValue: true
  });

  console.log('DOM Inspection Result:');
  console.log(JSON.stringify(evalResult.result.value, null, 2));

  // Take screenshot via CDP
  const screenshotRes = await sendCommand('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('/app/applet/diagnostic_screenshot.png', Buffer.from(screenshotRes.data, 'base64'));
  console.log('Captured screenshot to /app/applet/diagnostic_screenshot.png');

  ws.close();
  process.exit(0);
}

main().catch(console.error);
