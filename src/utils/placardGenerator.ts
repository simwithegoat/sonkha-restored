import QRCode from 'qrcode';

export interface PlacardOptions {
  eventName: string;
  accessCode: string;
  eventUrl: string;
  eventDate?: string;
  eventDescription?: string;
  theme?: 'obsidian' | 'cream';
}

/**
 * Text wrapper utility for Canvas 2D
 */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number {
  const words = text.split(/\s+/);
  let line = '';
  let currentY = y;

  for (let n = 0; n < words.length; n++) {
    const testLine = line + (line ? ' ' : '') + words[n];
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && n > 0) {
      ctx.fillText(line, x, currentY);
      line = words[n];
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

/**
 * Draws rounded rectangle with fallback
 */
function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Draws the Sonkha camera logo symbol
 */
function drawSonkhaLogo(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  boxSize: number,
  accentColor: string
) {
  // Background rounded square
  ctx.save();
  ctx.fillStyle = accentColor;
  drawRoundedRect(ctx, centerX - boxSize / 2, centerY - boxSize / 2, boxSize, boxSize, boxSize * 0.28);
  ctx.fill();

  // White camera icon paths inside
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = boxSize * 0.08;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const iconW = boxSize * 0.52;
  const iconH = boxSize * 0.42;
  const iconX = centerX - iconW / 2;
  const iconY = centerY - iconH / 2 + boxSize * 0.03;

  // Camera body
  ctx.strokeRect(iconX, iconY, iconW, iconH);

  // Lens circle
  ctx.beginPath();
  ctx.arc(centerX, iconY + iconH * 0.5, iconW * 0.22, 0, Math.PI * 2);
  ctx.stroke();

  // Top bump / flash
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(iconX + iconW * 0.75, iconY - boxSize * 0.04, boxSize * 0.035, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Generates a high-resolution print-ready Sonkha event placard as a PNG Data URL
 * Standard A4 Aspect Ratio (1240 x 1754 px)
 */
export async function generatePlacardDataUrl(options: PlacardOptions): Promise<string> {
  // Ensure custom web fonts (Playfair Display & Plus Jakarta Sans) are resolved
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Font fallback
    }
  }

  const width = 1240;
  const height = 1754;

  const isObsidian = options.theme !== 'cream';

  // Palette definition
  const bgMain = isObsidian ? '#181311' : '#FAF7F2';
  const textPrimary = isObsidian ? '#FAF7F2' : '#221C19';
  const textMuted = isObsidian ? '#C8BFB5' : '#70675F';
  const textSubtle = isObsidian ? '#8E8278' : '#9E948A';
  const accent = '#D96A45';
  const borderPrimary = isObsidian ? 'rgba(217, 106, 69, 0.45)' : 'rgba(217, 106, 69, 0.55)';
  const borderSecondary = isObsidian ? 'rgba(232, 226, 216, 0.12)' : 'rgba(74, 66, 60, 0.12)';
  const qrCardBg = '#FFFFFF';

  // Create canvas
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not get 2D canvas context');

  // 1. Base Background
  ctx.fillStyle = bgMain;
  ctx.fillRect(0, 0, width, height);

  // Subtle radial glow for obsidian theme
  if (isObsidian) {
    const radial = ctx.createRadialGradient(width / 2, height * 0.4, 50, width / 2, height * 0.45, width * 0.7);
    radial.addColorStop(0, '#241B17');
    radial.addColorStop(1, '#15100E');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, width, height);
  }

  // 2. Decorative Double Outer Borders
  ctx.strokeStyle = borderPrimary;
  ctx.lineWidth = 3;
  ctx.strokeRect(48, 48, width - 96, height - 96);

  ctx.strokeStyle = borderSecondary;
  ctx.lineWidth = 1;
  ctx.strokeRect(62, 62, width - 124, height - 124);

  // Corner Accent Brackets
  const cornerSize = 24;
  ctx.fillStyle = accent;
  // Top-left
  ctx.fillRect(44, 44, cornerSize, 4);
  ctx.fillRect(44, 44, 4, cornerSize);
  // Top-right
  ctx.fillRect(width - 44 - cornerSize, 44, cornerSize, 4);
  ctx.fillRect(width - 48, 44, 4, cornerSize);
  // Bottom-left
  ctx.fillRect(44, height - 48, cornerSize, 4);
  ctx.fillRect(44, height - 44 - cornerSize, 4, cornerSize);
  // Bottom-right
  ctx.fillRect(width - 44 - cornerSize, height - 48, cornerSize, 4);
  ctx.fillRect(width - 48, height - 44 - cornerSize, 4, cornerSize);

  // 3. Brand Header
  drawSonkhaLogo(ctx, width / 2, 130, 68, accent);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // "SONKHA" wordmark
  ctx.font = 'bold 36px "Playfair Display", Georgia, serif';
  ctx.fillStyle = textPrimary;
  ctx.fillText('SONKHA', width / 2, 205);

  // "GATHER EVERY MOMENT"
  ctx.font = '600 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText('GATHER EVERY MOMENT', width / 2, 235);

  // Delicate divider
  ctx.strokeStyle = borderSecondary;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 140, 268);
  ctx.lineTo(width / 2 + 140, 268);
  ctx.stroke();

  // Diamond center accent
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(width / 2, 264);
  ctx.lineTo(width / 2 + 4, 268);
  ctx.lineTo(width / 2, 272);
  ctx.lineTo(width / 2 - 4, 268);
  ctx.closePath();
  ctx.fill();

  // 4. Category Tag
  ctx.font = '700 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText('SHARED EVENT PHOTO ALBUM', width / 2, 310);

  // 5. Dynamic Event Title (Playfair Display)
  ctx.font = 'bold 54px "Playfair Display", Georgia, serif';
  ctx.fillStyle = textPrimary;
  const eventY = 360;
  const nextY = wrapText(ctx, options.eventName, width / 2, eventY, width - 240, 66);

  // 6. Welcoming Invitation Text
  ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = textMuted;
  const inviteY = nextY + 12;
  wrapText(
    ctx,
    'Capture and share your perspective from today’s celebration. Every candid table laugh, toast, and dance floor memory belongs in our shared album.',
    width / 2,
    inviteY,
    width - 320,
    30
  );

  // 7. QR Code White Container Card
  const cardW = 540;
  const cardH = 550;
  const cardX = (width - cardW) / 2;
  const cardY = 560;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = qrCardBg;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fill();
  ctx.restore();

  // Subtle card border
  ctx.strokeStyle = '#E8E2D8';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.stroke();

  // Generate crisp QR code
  const qrData = await QRCode.toDataURL(options.eventUrl, {
    width: 440,
    margin: 1,
    color: {
      dark: '#1C1613',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'H',
  });

  // Load and draw QR code image onto canvas
  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const qrSize = 440;
      const qrX = cardX + (cardW - qrSize) / 2;
      const qrY = cardY + 28;
      ctx.drawImage(img, qrX, qrY, qrSize, qrSize);
      resolve();
    };
    img.onerror = reject;
    img.src = qrData;
  });

  // Under QR Card caption
  ctx.font = 'bold 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText('POINT CAMERA TO OPEN ALBUM', width / 2, cardY + 505);

  // 8. Call to Action Headline
  ctx.font = 'bold 30px "Playfair Display", Georgia, serif';
  ctx.fillStyle = textPrimary;
  ctx.fillText('Scan to share your moments', width / 2, 1165);

  ctx.font = '500 17px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = textMuted;
  ctx.fillText('No app download or user account required', width / 2, 1205);

  // 9. Fallback Manual Join Code Box
  const codeBoxW = 680;
  const codeBoxH = 150;
  const codeBoxX = (width - codeBoxW) / 2;
  const codeBoxY = 1255;

  ctx.fillStyle = isObsidian ? 'rgba(36, 27, 23, 0.75)' : '#F5EFE6';
  drawRoundedRect(ctx, codeBoxX, codeBoxY, codeBoxW, codeBoxH, 20);
  ctx.fill();

  ctx.strokeStyle = isObsidian ? 'rgba(217, 106, 69, 0.3)' : 'rgba(217, 106, 69, 0.4)';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, codeBoxX, codeBoxY, codeBoxW, codeBoxH, 20);
  ctx.stroke();

  ctx.font = '500 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = textMuted;
  ctx.fillText('Prefer to enter with a PIN? Visit sonkha.app and enter:', width / 2, codeBoxY + 45);

  ctx.font = 'bold 38px "Plus Jakarta Sans", monospace';
  ctx.fillStyle = accent;
  ctx.fillText(options.accessCode, width / 2, codeBoxY + 98);

  // 10. Optional Event Date / Location Info
  if (options.eventDate) {
    try {
      const parsedDate = new Date(options.eventDate);
      if (!isNaN(parsedDate.getTime())) {
        const formatted = parsedDate.toLocaleDateString(undefined, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
        ctx.font = '500 15px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillStyle = textSubtle;
        ctx.fillText(formatted, width / 2, 1450);
      }
    } catch {
      // Ignored
    }
  }

  // 11. Footer
  ctx.font = '500 14px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = textSubtle;
  ctx.fillText('Sonkha • Effortless Event Photo Sharing • www.sonkha.app', width / 2, 1640);

  return canvas.toDataURL('image/png');
}
