// Turn any photo or video frame into the exact pixels both the model and the screen use.
//
// Every frame is drawn into a 1000×1000 square (the photo centred, grey bars around it).
// Models disagree on box units: Gemini answers on a 0–1000 scale, Kimi in pixels of the image.
// On a 1000×1000 image those are the same numbers, so any model's boxes land in the right place.

/** Where the photo sits inside the frame, in the frame's 0–1000 units. */
export type Rect = { x: number; y: number; w: number; h: number };

export type Frame = {
  /** JPEG data URL of the frame (1000×1000 square, or the bare photo for old saved papers). */
  url: string;
  /** The photo's area inside the frame. {0,0,1000,1000} means the frame is the photo itself. */
  rect: Rect;
  /** Width / height of the frame image in pixels: 1 for padded squares. */
  aspect: number;
};

export const FULL: Rect = { x: 0, y: 0, w: 1000, h: 1000 };
const SIZE = 1000;

/** Draw a camera frame, bitmap or image into the padded square. */
export function toFrame(source: CanvasImageSource, width: number, height: number): Frame {
  const scale = SIZE / Math.max(width, height);
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const x = Math.round((SIZE - w) / 2);
  const y = Math.round((SIZE - h) / 2);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(source, x, y, w, h);
  return { url: canvas.toDataURL("image/jpeg", 0.88), rect: { x, y, w, h }, aspect: 1 };
}

/** A file or blob (gallery pick, sample). Bakes EXIF rotation into the pixels first. */
export async function frameFromBlob(blob: Blob): Promise<Frame> {
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
  try {
    return toFrame(bmp, bmp.width, bmp.height);
  } finally {
    bmp.close();
  }
}

export async function frameFromUrl(src: string): Promise<Frame> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`Could not load ${src}`);
  return frameFromBlob(await res.blob());
}

/** The current picture of a playing <video>. */
export function frameFromVideo(video: HTMLVideoElement): Frame {
  return toFrame(video, video.videoWidth, video.videoHeight);
}

/** A bare photo used as-is (no padding), for saved results whose boxes are relative to the photo. */
export function plainFrame(src: string): Promise<Frame> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ url: src, rect: FULL, aspect: img.naturalWidth / img.naturalHeight });
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });
}
