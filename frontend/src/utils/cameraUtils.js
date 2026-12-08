export function stopMediaStream(stream) {
  if (!stream || typeof stream.getTracks !== 'function') {
    return;
  }
  const tracks = stream.getTracks();
  for (const track of tracks) {
    try {
      track?.stop?.();
    } catch {
      // Ignore track cleanup failures
    }
  }
}

export function classifyCameraError(error) {
  const name = String(error?.name || '');
  const message = String(error?.message || '').toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    message.includes('permission') ||
    message.includes('denied')
  ) {
    return 'CAMERA_PERMISSION_DENIED';
  }

  return 'CAMERA_UNAVAILABLE';
}

export async function requestRearCameraStream(
  mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : null,
) {
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
    const err = new Error('Camera API is not available in this browser.');
    err.code = 'CAMERA_UNAVAILABLE';
    throw err;
  }

  try {
    return await mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
      },
      audio: false,
    });
  } catch (error) {
    const err = new Error(error?.message || 'Unable to access device camera.');
    err.code = classifyCameraError(error);
    err.originalName = error?.name;
    throw err;
  }
}

export function captureVideoFrameAsFile(
  videoElement,
  {
    fileName = 'crop-camera-capture.jpg',
    quality = 0.92,
    doc = typeof document !== 'undefined' ? document : null,
    FileCtor = typeof File === 'function' ? File : null,
  } = {},
) {
  if (!videoElement || !doc) {
    return Promise.reject(new Error('Camera video frame is not ready for capture.'));
  }

  const width = Number(videoElement.videoWidth) || 0;
  const height = Number(videoElement.videoHeight) || 0;
  if (width <= 0 || height <= 0) {
    return Promise.reject(new Error('Camera preview dimensions are not ready yet.'));
  }

  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Promise.reject(new Error('Browser canvas is unavailable.'));
  }

  ctx.drawImage(videoElement, 0, 0, width, height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to capture photo from camera feed.'));
          return;
        }
        if (FileCtor) {
          resolve(new FileCtor([blob], fileName, { type: 'image/jpeg' }));
          return;
        }
        resolve(Object.assign(blob, { name: fileName }));
      },
      'image/jpeg',
      quality,
    );
  });
}
