export const SUPPORTED_IMAGE_MIME_TYPES = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const MAX_IMAGE_DIMENSION = 1024;
export const MAX_COMPRESSED_IMAGE_BYTES = 300 * 1024;
export const MAX_INPUT_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_IMAGE_BASE64_LENGTH = 440_000;

const DIMENSION_STEPS = [MAX_IMAGE_DIMENSION, 800, 640];
const QUALITY_STEPS = [0.8, 0.7, 0.6, 0.5];

export class ImageProcessingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ImageProcessingError';
    this.code = code;
  }
}

function inferMimeFromName(fileName = '') {
  const lower = String(fileName).toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lower.endsWith('.png')) {
    return 'image/png';
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp';
  }
  return '';
}

export function validateImageFile(file) {
  if (!file || typeof file !== 'object') {
    throw new ImageProcessingError('INVALID_IMAGE', 'Please select a valid image file.');
  }

  const mimeType = file.type || inferMimeFromName(file.name);
  if (!SUPPORTED_IMAGE_MIME_TYPES.includes(mimeType)) {
    throw new ImageProcessingError(
      'UNSUPPORTED_IMAGE_TYPE',
      'Unsupported file format. Please choose a JPEG, PNG, or WebP image.',
    );
  }

  if (typeof file.size !== 'number' || file.size <= 0) {
    throw new ImageProcessingError('INVALID_IMAGE', 'The selected image file is empty.');
  }

  if (file.size > MAX_INPUT_IMAGE_BYTES) {
    throw new ImageProcessingError(
      'IMAGE_TOO_LARGE',
      'The selected image is too large. Please choose a smaller photo.',
    );
  }

  return mimeType;
}

export function calculateScaledDimensions(width, height, maxDimension = MAX_IMAGE_DIMENSION) {
  const safeWidth = Math.max(1, Number(width) || 1);
  const safeHeight = Math.max(1, Number(height) || 1);
  const longestSide = Math.max(safeWidth, safeHeight);

  if (longestSide <= maxDimension) {
    return { width: Math.round(safeWidth), height: Math.round(safeHeight) };
  }

  const ratio = maxDimension / longestSide;
  return {
    width: Math.max(1, Math.round(safeWidth * ratio)),
    height: Math.max(1, Math.round(safeHeight * ratio)),
  };
}

export function formatFileSizeKb(bytes) {
  const safeBytes = Math.max(0, Number(bytes) || 0);
  return `${Math.max(1, Math.round(safeBytes / 1024))} KB`;
}

function loadBrowserImage(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new ImageProcessingError('INVALID_IMAGE', 'Unable to read this image file.'));
    };
    img.src = objectUrl;
  });
}

function canvasToJpegBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new ImageProcessingError('INVALID_IMAGE', 'Unable to process this image.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = dataUrl.indexOf(',');
      if (commaIndex === -1) {
        reject(new ImageProcessingError('INVALID_IMAGE', 'Failed to encode image.'));
        return;
      }
      resolve(dataUrl.slice(commaIndex + 1));
    };
    reader.onerror = () => {
      reject(new ImageProcessingError('INVALID_IMAGE', 'Failed to encode image.'));
    };
    reader.readAsDataURL(blob);
  });
}

export async function compressImageForAgent(file) {
  validateImageFile(file);

  const img = await loadBrowserImage(file);
  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new ImageProcessingError('INVALID_IMAGE', 'Browser canvas is unavailable.');
  }

  let selectedBlob = null;
  let selectedDims = { width: naturalWidth, height: naturalHeight };

  for (const maxDim of DIMENSION_STEPS) {
    const dims = calculateScaledDimensions(naturalWidth, naturalHeight, maxDim);
    canvas.width = dims.width;
    canvas.height = dims.height;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, dims.width, dims.height);
    ctx.drawImage(img, 0, 0, dims.width, dims.height);

    for (const quality of QUALITY_STEPS) {
      const blob = await canvasToJpegBlob(canvas, quality);
      selectedBlob = blob;
      selectedDims = dims;
      if (blob.size <= MAX_COMPRESSED_IMAGE_BYTES) {
        break;
      }
    }

    if (selectedBlob && selectedBlob.size <= MAX_COMPRESSED_IMAGE_BYTES) {
      break;
    }
  }

  if (!selectedBlob || selectedBlob.size > MAX_COMPRESSED_IMAGE_BYTES) {
    throw new ImageProcessingError(
      'IMAGE_TOO_LARGE',
      'Image remains above 300 KB after compression. Please choose a smaller or clearer crop photo.',
    );
  }

  const base64 = await blobToBase64(selectedBlob);
  if (!base64 || base64.length > MAX_IMAGE_BASE64_LENGTH) {
    throw new ImageProcessingError(
      'IMAGE_TOO_LARGE',
      'Compressed image exceeds the upload payload limit.',
    );
  }

  const previewUrl = URL.createObjectURL(selectedBlob);

  return {
    mimeType: 'image/jpeg',
    data: base64,
    previewUrl,
    width: selectedDims.width,
    height: selectedDims.height,
    originalSizeBytes: file.size,
    compressedSizeBytes: selectedBlob.size,
    fileName: file.name || 'crop-photo.jpg',
  };
}
