// Cheap "is the phone holding still on something with text?" check for auto-scan.
// Each tick draws the video into a tiny grey image (64×64) and compares it with the last one.

const N = 64;

export type Look = { motion: number; detail: number; page: number };

export class SteadyMeter {
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private prev: Float32Array | null = null;

  constructor() {
    this.canvas.width = this.canvas.height = N;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
  }

  /**
   * motion: mean change per pixel since the last call (0–255). detail: mean edge strength (text scores high).
   * page: share of pixels that are as light as the paper (within 30 of the 90th-percentile brightness). A printed
   * page is mostly light paper with some ink; a desk, keyboard or foliage is not.
   */
  look(video: HTMLVideoElement): Look | null {
    if (!video.videoWidth) return null;
    // centre square of the frame, where the paper is
    const s = Math.min(video.videoWidth, video.videoHeight);
    this.ctx.drawImage(video, (video.videoWidth - s) / 2, (video.videoHeight - s) / 2, s, s, 0, 0, N, N);
    const px = this.ctx.getImageData(0, 0, N, N).data;
    const g = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    let motion = 0;
    if (this.prev) {
      for (let i = 0; i < g.length; i++) motion += Math.abs(g[i] - this.prev[i]);
      motion /= g.length;
    } else motion = 255;
    let detail = 0;
    for (let y = 0; y < N - 1; y++)
      for (let x = 0; x < N - 1; x++) {
        const i = y * N + x;
        detail += Math.abs(g[i] - g[i + 1]) + Math.abs(g[i] - g[i + N]);
      }
    detail /= (N - 1) * (N - 1);
    const hist = new Uint16Array(256);
    for (let i = 0; i < g.length; i++) hist[Math.min(255, Math.round(g[i]))]++;
    let seen = 0;
    let p90 = 255;
    for (let v = 0; v < 256; v++) {
      seen += hist[v];
      if (seen >= g.length * 0.9) {
        p90 = v;
        break;
      }
    }
    let light = 0;
    for (let v = Math.max(0, p90 - 30); v < 256; v++) light += hist[v];
    this.prev = g;
    return { motion, detail, page: light / g.length };
  }
}

/**
 * Measured on test feeds (Dec 12): a still bill motion 0 / detail 19.8; a blank wall with sensor noise
 * 0.6 / 1.2; the bill panning 7–38 / 20–27; strong synthetic jitter 3–17 / 27.
 * Motion is averaged over a few ticks (see SMOOTH) so single spikes don't reset the hold.
 * Not yet checked on a real hand-held phone: if auto-scan never fires there, raise STILL_BELOW.
 */
export const STILL_BELOW = 7;
/** Was 5, which a bare desk can pass. Photos of textured surfaces score 8–33, so detail alone is not enough: see PAGE_ABOVE. */
export const DETAIL_ABOVE = 8;
/**
 * Measured on the five sample photos: 0.48–0.66. Desk, foliage, night sky and book-cover test photos: 0.17–0.33.
 * Not yet checked on a real hand-held phone: if auto-scan never fires on a real page, lower this.
 */
export const PAGE_ABOVE = 0.4;
/** Each auto scan is a paid model call, so auto scan fires at most once in this long. */
export const AUTO_COOLDOWN_MS = 8000;
export const HOLD_MS = 1500;
/** Weight of the newest reading in the motion average. */
export const SMOOTH = 0.45;
