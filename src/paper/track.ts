// Keeps the overlay glued to the paper while the phone moves.
// At capture, strong corners are picked on the page; every video frame they are followed with
// pyramidal Lucas–Kanade optical flow, and a homography (RANSAC) maps the captured frame onto the
// current one. The result is in video pixels: captured-frame pixel -> current-frame pixel.
// If the paper is lost (left the view, fast swing), ORB features of the captured frame are matched
// against the live frame to find it again.
import jsfeat from "jsfeat";

const PROC_W = 360; // processing width; height follows the video's shape
const MAX_POINTS = 160;
const MIN_POINTS = 14; // fewer tracked points than this = no estimate this frame
const REFILL = 90; // top up the points below this
const REFILL_EVERY = 9; // ...but at most once in this many frames (a sparse page stays under REFILL for good)
const RELOC_FAST = 34; // while lost for about the first second, look for the paper every 3 frames; after that every 8
const ORB_POINTS = 300; // features kept for finding the paper again
const GRID = 8; // spread the corners over an 8x8 grid so one busy area doesn't take them all

export type H = [number, number, number, number, number, number, number, number, number];
export const IDENTITY: H = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export type TrackState = { h: H; points: number; lost: boolean };

export class PaperTracker {
  private w = 0;
  private h = 0;
  private k = 1; // video px per processing px
  private prev = new jsfeat.pyramid_t(3);
  private curr = new jsfeat.pyramid_t(3);
  private prevXY = new Float32Array(MAX_POINTS * 2);
  private currXY = new Float32Array(MAX_POINTS * 2);
  private refXY = new Float32Array(MAX_POINTS * 2);
  private status = new Uint8Array(MAX_POINTS);
  private count = 0;
  private model = new jsfeat.matrix_t(3, 3, jsfeat.F32C1_t);
  private mask = new jsfeat.matrix_t(MAX_POINTS, 1, jsfeat.U8C1_t);
  private kernel = new jsfeat.motion_model.homography2d();
  private params = new jsfeat.ransac_params_t(4, 2.5, 0.5, 0.99);
  private smooth: H = [...IDENTITY];
  private raw: H = [...IDENTITY]; // last good estimate, processing px
  private bad = 0; // frames in a row without a good estimate
  private sinceFill = 0; // frames since the points were last topped up
  private found: InstanceType<typeof jsfeat.keypoint_t>[] = [];
  private ref: Described | null = null;
  private relocParams = new jsfeat.ransac_params_t(4, 3, 0.5, 0.995);

  private canvas: HTMLCanvasElement | null = typeof document === "undefined" ? null : document.createElement("canvas");
  private get ctx() {
    return this.canvas!.getContext("2d", { willReadFrequently: true })!;
  }

  private grab(video: HTMLVideoElement): Uint8ClampedArray {
    this.ctx.drawImage(video, 0, 0, this.w, this.h);
    return this.ctx.getImageData(0, 0, this.w, this.h).data;
  }

  private load(rgba: Uint8ClampedArray, pyr: jsfeat_Pyramid) {
    jsfeat.imgproc.grayscale(rgba, this.w, this.h, pyr.data[0]);
    pyr.build(pyr.data[0], true);
  }

  /** Use the current video frame as the reference (call right when the frame is captured). */
  start(video: HTMLVideoElement): number {
    const w = PROC_W;
    const h = Math.round((video.videoHeight / video.videoWidth) * PROC_W);
    this.canvas!.width = w;
    this.canvas!.height = h;
    this.w = w;
    this.h = h;
    return this.startRGBA(this.grab(video), w, h, video.videoWidth / PROC_W);
  }

  /** Same as start(), from raw RGBA pixels already at processing size. k = video px per processing px. */
  startRGBA(rgba: Uint8ClampedArray, w: number, h: number, k = 1): number {
    this.w = w;
    this.h = h;
    this.k = k;
    for (const p of [this.prev, this.curr]) p.allocate(this.w, this.h, jsfeat.U8_t | jsfeat.C1_t);
    this.load(rgba, this.prev);

    this.count = 0;
    this.ref = this.describe(this.prev.data[0]);
    this.add(this.corners(this.prev.data[0], MAX_POINTS), IDENTITY);
    this.prevXY.set(this.refXY.subarray(0, this.count * 2));
    this.raw = [...IDENTITY];
    this.smooth = [...IDENTITY];
    this.bad = 0;
    this.sinceFill = 0;
    return this.count;
  }

  /** Strong corners, spread over a grid so one busy area doesn't take them all. Skips cells already full. */
  private corners(img: jsfeat_Matrix, want: number) {
    const blurred = new jsfeat.matrix_t(this.w, this.h, jsfeat.U8C1_t);
    jsfeat.imgproc.gaussian_blur(img, blurred, 5, 0);
    if (this.found.length < this.w * this.h) this.found = Array.from({ length: this.w * this.h }, () => new jsfeat.keypoint_t(0, 0, 0, 0));
    jsfeat.yape06.laplacian_threshold = 18;
    jsfeat.yape06.min_eigen_value_threshold = 14;
    const n = jsfeat.yape06.detect(blurred, this.found, 12);
    const perCell = Math.ceil(MAX_POINTS / (GRID * GRID)) + 1;
    const cellOf = (x: number, y: number) =>
      Math.min(GRID - 1, Math.max(0, Math.floor((y / this.h) * GRID))) * GRID + Math.min(GRID - 1, Math.max(0, Math.floor((x / this.w) * GRID)));
    const cells = new Map<number, number>();
    for (let i = 0; i < this.count; i++) {
      const c = cellOf(this.prevXY[i * 2], this.prevXY[i * 2 + 1]);
      cells.set(c, (cells.get(c) ?? 0) + 1);
    }
    const picked: { x: number; y: number }[] = [];
    for (const c of this.found.slice(0, n).sort((a, b) => b.score - a.score)) {
      const cell = cellOf(c.x, c.y);
      const used = cells.get(cell) ?? 0;
      if (used >= perCell) continue;
      cells.set(cell, used + 1);
      picked.push({ x: c.x, y: c.y });
      if (picked.length >= want) break;
    }
    return picked;
  }

  /** Adds points seen in the current frame; their reference position is found through the inverse of h. */
  private add(points: { x: number; y: number }[], h: H) {
    const inv = invert(h);
    if (!inv) return;
    for (const p of points) {
      if (this.count >= MAX_POINTS) break;
      const w = inv[6] * p.x + inv[7] * p.y + inv[8];
      const i = this.count++;
      this.refXY[i * 2] = (inv[0] * p.x + inv[1] * p.y + inv[2]) / w;
      this.refXY[i * 2 + 1] = (inv[3] * p.x + inv[4] * p.y + inv[5]) / w;
      this.prevXY[i * 2] = p.x;
      this.prevXY[i * 2 + 1] = p.y;
    }
  }

  /** Follow the points into the current frame and return the captured->current homography in video px. */
  update(video: HTMLVideoElement): TrackState {
    return this.updateRGBA(this.grab(video));
  }

  updateRGBA(rgba: Uint8ClampedArray): TrackState {
    this.load(rgba, this.curr);
    const n = this.follow();
    [this.prev, this.curr] = [this.curr, this.prev];
    const ok = n >= MIN_POINTS && this.estimate(n);
    this.bad = ok ? 0 : this.bad + 1;
    // Top up the points from the current frame while the estimate is good, so they never run out.
    this.sinceFill++;
    if (ok && this.count < REFILL && this.sinceFill >= REFILL_EVERY) {
      this.sinceFill = 0;
      this.add(this.corners(this.prev.data[0], MAX_POINTS - this.count), this.raw);
    }
    // After a few bad frames in a row, look for the paper again by matching features with the capture.
    // Matching is slow, so it backs off the longer the paper stays lost.
    const reloc = this.bad >= 4 && (this.bad < RELOC_FAST ? this.bad % 3 === 1 : (this.bad - RELOC_FAST) % 8 === 0);
    if (reloc && this.relocate()) this.bad = 0;
    return { h: this.toVideo(), points: this.count, lost: this.bad > 6 };
  }

  /** Lucas–Kanade from the previous frame; drops points that weren't found. Returns how many are left. */
  private follow() {
    if (this.count === 0) return 0;
    jsfeat.optical_flow_lk.track(this.prev, this.curr, this.prevXY, this.currXY, this.count, 21, 25, this.status, 0.01, 0.0005);
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      if (!this.status[i]) continue;
      const x = this.currXY[i * 2];
      const y = this.currXY[i * 2 + 1];
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
      this.refXY[n * 2] = this.refXY[i * 2];
      this.refXY[n * 2 + 1] = this.refXY[i * 2 + 1];
      this.prevXY[n * 2] = x;
      this.prevXY[n * 2 + 1] = y;
      n++;
    }
    this.count = n;
    return n;
  }

  /** RANSAC homography reference -> current. Keeps it only if it is a plausible view of a flat page. */
  private estimate(n: number) {
    const from = Array.from({ length: n }, (_, i) => ({ x: this.refXY[i * 2], y: this.refXY[i * 2 + 1] }));
    const to = Array.from({ length: n }, (_, i) => ({ x: this.prevXY[i * 2], y: this.prevXY[i * 2 + 1] }));
    if (!jsfeat.motion_estimator.ransac(this.params, this.kernel, from, to, n, this.model, this.mask, 500)) return false;
    let inliers = 0;
    for (let i = 0; i < n; i++) inliers += this.mask.data[i] ? 1 : 0;
    const d = this.model.data;
    if (!d[8]) return false;
    const h = Array.from({ length: 9 }, (_, i) => d[i] / d[8]) as H;
    const det = h[0] * h[4] - h[1] * h[3];
    const tilt = Math.max(Math.abs(h[6]), Math.abs(h[7])) * Math.max(this.w, this.h);
    if (inliers < Math.max(MIN_POINTS, n * 0.5) || !(det > 0.2 && det < 5) || tilt > 0.6) return false;
    // Outliers (points that slid along a line of text, or sit on the table) go, so they can't drag the page.
    let m = 0;
    for (let i = 0; i < n; i++) {
      if (!this.mask.data[i]) continue;
      this.refXY[m * 2] = this.refXY[i * 2];
      this.refXY[m * 2 + 1] = this.refXY[i * 2 + 1];
      this.prevXY[m * 2] = this.prevXY[i * 2];
      this.prevXY[m * 2 + 1] = this.prevXY[i * 2 + 1];
      m++;
    }
    this.count = m;
    this.raw = h;
    return true;
  }

  /** ORB keypoints + descriptors of an image (for finding the paper again). */
  private describe(img: jsfeat_Matrix): Described {
    const blurred = new jsfeat.matrix_t(this.w, this.h, jsfeat.U8C1_t);
    jsfeat.imgproc.gaussian_blur(img, blurred, 5, 0);
    if (this.found.length < this.w * this.h) this.found = Array.from({ length: this.w * this.h }, () => new jsfeat.keypoint_t(0, 0, 0, 0));
    jsfeat.yape06.laplacian_threshold = 18;
    jsfeat.yape06.min_eigen_value_threshold = 14;
    const n = jsfeat.yape06.detect(blurred, this.found, 17);
    const kps = this.found
      .slice(0, n)
      .sort((a, b) => b.score - a.score)
      .slice(0, ORB_POINTS)
      .map((k) => {
        const kp = new jsfeat.keypoint_t(k.x, k.y, k.score, 0);
        kp.angle = icAngle(blurred, k.x, k.y);
        return kp;
      });
    const desc = new jsfeat.matrix_t(32, Math.max(1, kps.length), jsfeat.U8C1_t);
    jsfeat.orb.describe(blurred, kps, kps.length, desc);
    return { pts: kps.map((k) => ({ x: k.x, y: k.y })), desc: new Int32Array(desc.data.buffer, 0, kps.length * 8) };
  }

  /** Match the live frame against the capture; on success, restart following from the found pose. */
  private relocate(): boolean {
    if (!this.ref || this.ref.pts.length < 20) return false;
    const cur = this.describe(this.prev.data[0]);
    const from: { x: number; y: number }[] = [];
    const to: { x: number; y: number }[] = [];
    for (let i = 0; i < cur.pts.length; i++) {
      let best = 999;
      let second = 999;
      let bi = -1;
      for (let j = 0; j < this.ref.pts.length; j++) {
        let d = 0;
        for (let k = 0; k < 8; k++) d += popcount(cur.desc[i * 8 + k] ^ this.ref.desc[j * 8 + k]);
        if (d < best) {
          second = best;
          best = d;
          bi = j;
        } else if (d < second) second = d;
      }
      if (bi >= 0 && best < 64 && best < 0.8 * second) {
        from.push(this.ref.pts[bi]);
        to.push(cur.pts[i]);
      }
    }
    if (from.length < 16) return false;
    const mask = new jsfeat.matrix_t(from.length, 1, jsfeat.U8C1_t);
    if (!jsfeat.motion_estimator.ransac(this.relocParams, this.kernel, from, to, from.length, this.model, mask, 1000)) return false;
    let inliers = 0;
    for (let i = 0; i < from.length; i++) inliers += mask.data[i] ? 1 : 0;
    const d = this.model.data;
    if (!d[8] || inliers < 14) return false;
    const h = Array.from({ length: 9 }, (_, i) => d[i] / d[8]) as H;
    const det = h[0] * h[4] - h[1] * h[3];
    const tilt = Math.max(Math.abs(h[6]), Math.abs(h[7])) * Math.max(this.w, this.h);
    if (!(det > 0.2 && det < 5) || tilt > 0.6) return false;
    this.raw = h;
    this.smooth = this.toVideoRaw(h); // jump straight there, no glide from the old place
    this.count = 0;
    this.add(this.corners(this.prev.data[0], MAX_POINTS), h);
    this.sinceFill = 0;
    return true;
  }

  private toVideoRaw(h: H): H {
    const k = this.k;
    return [h[0], h[1], h[2] * k, h[3], h[4], h[5] * k, h[6] / k, h[7] / k, 1];
  }

  /** Smoothed homography in video px: S * H * S^-1 with S = scale(k). */
  private toVideo(): H {
    const next = this.toVideoRaw(this.raw);
    this.smooth = this.smooth.map((v, i) => v + 0.75 * (next[i] - v)) as H;
    return this.smooth;
  }
}

type Described = { pts: { x: number; y: number }[]; desc: Int32Array };

function popcount(v: number) {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

// Orientation of a keypoint by intensity centroid (as in ORB), so matches survive rotation.
const U_MAX = new Int32Array([15, 15, 15, 15, 14, 14, 14, 13, 13, 12, 11, 10, 9, 8, 6, 3, 0]);
function icAngle(img: jsfeat_Matrix, px: number, py: number) {
  const src = img.data;
  const step = img.cols;
  const c = py * step + px;
  let m01 = 0;
  let m10 = 0;
  for (let u = -15; u <= 15; u++) m10 += u * src[c + u];
  for (let v = 1; v <= 15; v++) {
    let sum = 0;
    const d = U_MAX[v];
    for (let u = -d; u <= d; u++) {
      const plus = src[c + u + v * step];
      const minus = src[c + u - v * step];
      sum += plus - minus;
      m10 += u * (plus + minus);
    }
    m01 += v * sum;
  }
  return Math.atan2(m01, m10);
}

function invert(m: H): H | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det) as H;
}

type jsfeat_Pyramid = InstanceType<typeof jsfeat.pyramid_t>;
type jsfeat_Matrix = InstanceType<typeof jsfeat.matrix_t>;
