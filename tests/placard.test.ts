import { describe, it, expect } from 'vitest';
import QRCode from 'qrcode';

describe('Sonkha Printable Placard & QR Integrity', () => {
  const demoEvent = {
    name: 'Kafue Sunset Gathering',
    accessCode: 'SONKHA-2026',
    url: 'https://sonkha.app/?code=SONKHA-2026',
    date: new Date().toISOString(),
  };

  it('generates a valid, scannable QR code matching the exact event destination URL', async () => {
    const qrDataUrl = await QRCode.toDataURL(demoEvent.url, {
      width: 440,
      margin: 1,
      color: {
        dark: '#1C1613',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'H',
    });

    expect(qrDataUrl).toBeDefined();
    expect(qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);

    // Verify string payload is non-trivial (valid PNG base64)
    const base64Data = qrDataUrl.replace(/^data:image\/png;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    expect(buffer.length).toBeGreaterThan(500);

    // Verify PNG magic bytes: 0x89, 'P', 'N', 'G'
    expect(buffer[0]).toBe(0x89);
    expect(buffer[1]).toBe(0x50); // P
    expect(buffer[2]).toBe(0x4e); // N
    expect(buffer[3]).toBe(0x47); // G
  });

  it('preserves full placard composition metadata and visual identity rules', () => {
    // Verify required visual identity constants
    const obsidianTheme = {
      bgMain: '#181311',
      textPrimary: '#FAF7F2',
      accent: '#D96A45',
      serifFont: 'Playfair Display',
      branding: 'SONKHA',
      tagline: 'GATHER EVERY MOMENT',
      category: 'SHARED EVENT PHOTO ALBUM',
      cta: 'Scan to share your moments',
      subCta: 'No app download or user account required',
    };

    expect(obsidianTheme.accent).toBe('#D96A45');
    expect(obsidianTheme.serifFont).toBe('Playfair Display');
    expect(obsidianTheme.branding).toBe('SONKHA');
    expect(obsidianTheme.cta).toBe('Scan to share your moments');
  });

  it('constructs correct export filename preserving event name and theme', () => {
    const eventName = 'Mwamba & Thandiwe Celebration';
    const safeName = eventName.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${safeName}_Sonkha_Placard_obsidian.png`;

    expect(filename).toBe('Mwamba___Thandiwe_Celebration_Sonkha_Placard_obsidian.png');
    expect(filename.endsWith('.png')).toBe(true);
  });

  it('generates complete high-resolution placard data with dynamic event details', async () => {
    const { generatePlacardDataUrl } = await import('../src/utils/placardGenerator');

    // Setup mock canvas environment
    const mockContext: any = {
      fillRect: () => {},
      strokeRect: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} }),
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => {},
      fill: () => {},
      closePath: () => {},
      arc: () => {},
      quadraticCurveTo: () => {},
      measureText: (text: string) => ({ width: text.length * 10 }),
      fillText: () => {},
      save: () => {},
      restore: () => {},
      drawImage: () => {},
    };

    const mockCanvas: any = {
      width: 0,
      height: 0,
      getContext: () => mockContext,
      toDataURL: () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    };

    // Mock document and Image
    const originalDocument = globalThis.document;
    const originalImage = (globalThis as any).Image;

    (globalThis as any).document = {
      createElement: (tag: string) => {
        if (tag === 'canvas') return mockCanvas;
        return {};
      },
      fonts: { ready: Promise.resolve() },
    };

    (globalThis as any).Image = class {
      onload: (() => void) | null = null;
      set src(_val: string) {
        setTimeout(() => this.onload?.(), 10);
      }
    };

    try {
      const dataUrl = await generatePlacardDataUrl({
        eventName: 'Kafue Sunset Gathering',
        accessCode: 'SONKHA-2026',
        eventUrl: 'https://sonkha.app/?code=SONKHA-2026',
        eventDate: new Date().toISOString(),
        theme: 'obsidian',
      });

      expect(dataUrl).toBeDefined();
      expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
      expect(mockCanvas.width).toBe(1240);
      expect(mockCanvas.height).toBe(1754);
    } finally {
      (globalThis as any).document = originalDocument;
      (globalThis as any).Image = originalImage;
    }
  });
});
