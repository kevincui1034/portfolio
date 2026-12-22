// The film's cameras, as camera.json describes them, and where they put a point of the house on the picture.
// Blender conventions: a camera looks down its local -Z with +Y up, lens in mm, sensor fitted to one side of the
// picture, and shift measured in fractions of that fitted side.
import fs from 'node:fs';
import path from 'node:path';

/** The film folder (plan/, look/, web/), which lives outside this repository. */
export function filmDir() {
  const dir = process.env.FILM_DIR;
  if (!dir) {
    console.error('Set FILM_DIR to the film folder, the one with plan/camera.json in it.');
    process.exit(1);
  }
  return dir;
}

export function readFilm(dir = filmDir()) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, 'plan', f), 'utf8'));
  return { plan: read('plan.json'), camera: read('camera.json') };
}

/** A camera from one frame of camera.json, ready to project. `size` is the picture in pixels. */
export function lens(cam, size) {
  const [w, x, y, z] = cam.rotation_quaternion;
  // Columns of the rotation matrix: the camera's right, up and back axes in world space.
  const right = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
  const up = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
  const back = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
  const [W, H] = size;
  const fitted = cam.sensor_fit === 'VERTICAL' ? H : W;
  const k = (cam.lens * fitted) / cam.sensor;     // focal length in pixels
  const [sx, sy] = cam.shift;
  return {
    at: cam.location,
    /** World point to [u, v] in 0..1 of the picture (v down), and its depth in front of the camera. */
    project(p) {
      const d = [p[0] - cam.location[0], p[1] - cam.location[1], p[2] - cam.location[2]];
      const dot = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
      const depth = -dot(back);
      const px = W / 2 + (k * dot(right)) / depth - sx * fitted;
      const py = H / 2 - ((k * dot(up)) / depth - sy * fitted);
      return { u: px / W, v: py / H, depth };
    },
    /** The ray through [u, v]: its direction in world space. */
    ray(u, v) {
      const x = (u * W - W / 2 + sx * fitted) / k, y = (H / 2 - v * H + sy * fitted) / k;
      return [0, 1, 2].map((i) => right[i] * x + up[i] * y - back[i]);
    },
  };
}
