/**
 * Image processing utilities for Sonkha photo uploads
 * Optimizes photos selected from user devices for fast upload and display
 */

export interface OptimizedImageResult {
  dataUrl: string;
  width: number;
  height: number;
  byteSize: number;
  fileName: string;
  originalSize: number;
}

/**
 * Optimizes an image file for web upload and storage
 * Scales down large device photos to max 1600px edge with JPEG compression
 */
export async function optimizeImageFile(
  file: File,
  maxDimension = 1600,
  quality = 0.86
): Promise<OptimizedImageResult> {
  return new Promise((resolve, reject) => {
    // If not an image, fail gracefully
    if (!file.type.startsWith('image/')) {
      return reject(new Error('Selected file is not an image'));
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const src = reader.result as string;
      const img = new Image();

      img.onerror = () => reject(new Error('Failed to load image for processing'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Calculate aspect-ratio preserving dimensions
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return reject(new Error('Could not create canvas context'));
        }

        // Fill background with white to handle transparent PNGs converting to JPEG cleanly
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);

        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        // Estimate byte size from dataUrl
        const byteSize = Math.round(dataUrl.length * 0.75);

        resolve({
          dataUrl,
          width,
          height,
          byteSize,
          fileName: file.name,
          originalSize: file.size,
        });
      };

      img.src = src;
    };

    reader.readAsDataURL(file);
  });
}
