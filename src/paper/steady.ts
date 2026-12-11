// Cheap "is the phone holding still on something with text?" check for auto-scan.
// Each tick draws the video into a tiny grey image (64×64) and compares it with the last one.

const N = 64;

export type Look = { motion: number; detail: number };

export class SteadyMeter {
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private prev: Float32Array | null = null;

  constructor() {
    this.canvas.width = this.canvas.height = N;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
  }

  /** motion: mean change per pixel since the last call (0–255). detail: mean edge strength (text scores high). */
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
    this.prev = g;
    return { motion, detail };
  }
}

/**
 * Measured on test feeds (Dec 12): a still bill motion 0 / detail 19.8; a blank wall with sensor noise
 * 0.6 / 1.2; the bill panning 7–38 / 20–27; strong synthetic jitter 3–17 / 27.
 * Motion is averaged over a few ticks (see SMOOTH) so single spikes don't reset the hold.
 * Not yet checked on a real hand-held phone: if auto-scan never fires there, raise STILL_BELOW.
 */
export const STILL_BELOW = 7;
export const DETAIL_ABOVE = 5;
export const HOLD_MS = 1500;
/** Weight of the newest reading in the motion average. */
export const SMOOTH = 0.45;
