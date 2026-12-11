// Minimal types for the parts of jsfeat (MIT, https://github.com/inspirit/jsfeat) used by src/paper/track.ts.
declare module "jsfeat" {
  interface Matrix {
    cols: number;
    rows: number;
    data: { [i: number]: number; length: number; buffer: ArrayBuffer };
  }
  interface Pyramid {
    levels: number;
    data: Matrix[];
    allocate(w: number, h: number, type: number): void;
    build(input: Matrix, skipFirstLevel?: boolean): void;
  }
  interface Keypoint {
    x: number;
    y: number;
    score: number;
    angle: number;
  }
  interface Point {
    x: number;
    y: number;
  }
  const jsfeat: {
    U8_t: number;
    C1_t: number;
    F32_t: number;
    U8C1_t: number;
    F32C1_t: number;
    matrix_t: new (cols: number, rows: number, type: number) => Matrix;
    pyramid_t: new (levels: number) => Pyramid;
    keypoint_t: new (x: number, y: number, score: number, level: number) => Keypoint;
    ransac_params_t: new (size: number, thresh: number, eps: number, prob: number) => unknown;
    imgproc: {
      grayscale(src: Uint8ClampedArray, w: number, h: number, dst: Matrix): void;
      gaussian_blur(src: Matrix, dst: Matrix, kernel: number, sigma: number): void;
    };
    yape06: { laplacian_threshold: number; min_eigen_value_threshold: number; detect(src: Matrix, points: Keypoint[], border: number): number };
    orb: { describe(src: Matrix, corners: Keypoint[], count: number, descriptors: Matrix): void };
    optical_flow_lk: {
      track(
        prev: Pyramid,
        curr: Pyramid,
        prevXY: Float32Array,
        currXY: Float32Array,
        count: number,
        win: number,
        iters: number,
        status: Uint8Array,
        eps: number,
        minEigen: number,
      ): void;
    };
    motion_model: { homography2d: new () => { run(from: Point[], to: Point[], model: Matrix, count: number): number } };
    motion_estimator: {
      ransac(params: unknown, kernel: unknown, from: Point[], to: Point[], count: number, model: Matrix, mask: Matrix, iters: number): boolean;
    };
  };
  export default jsfeat;
}
