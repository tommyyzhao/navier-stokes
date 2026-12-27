//! CPU setup for the three pressure levels used by solve.wgsl.
use crate::Error;

pub(crate) struct Grid {
    pub width: usize,
    pub height: usize,
    pub scale: usize,
}

impl Grid {
    pub fn new(width: u32, height: u32) -> Result<Self, Error> {
        // 'left' in middle() holds 160 vec4s. Each coarse cell must fit in
        // one 16x16 workgroup of lower(), even along a partial tile.
        let (width, height) = (width as usize, height as usize);
        if !(8..=2048).contains(&width) || !(8..=2048).contains(&height) {
            return Err(Error::Grid);
        }
        let scale = [8, 16]
            .into_iter()
            .find(|&s| width % s == 0 && height % s == 0 && width * height / (s * s) <= 640)
            .ok_or(Error::Grid)?;
        Ok(Self {
            width,
            height,
            scale,
        })
    }

    /// Openness in sixty-fourths, in the shader's left/right/top/bottom order.
    /// Count only edges shared by two fluid cells. The same rule on either
    /// side of an edge keeps the coarse pressure matrix symmetric.
    pub fn faces(&self, wet: &[u8], scale: usize) -> Vec<u32> {
        let w = self.width;
        let mut out = vec![0; w * self.height / (scale * scale)];
        for y in 0..self.height {
            for x in 0..w {
                let i = y * w + x;
                if wet[i] == 0 {
                    continue;
                }
                let j = (y / scale) * (w / scale) + x / scale;
                let weight = 64 / scale as u32;
                if x > 0 && x % scale == 0 && wet[i - 1] != 0 {
                    out[j - 1] += weight << 8;
                    out[j] += weight;
                }
                if y > 0 && y % scale == 0 && wet[i - w] != 0 {
                    out[j - w / scale] += weight << 24;
                    out[j] += weight << 16;
                }
            }
        }
        out
    }
}

/// Invert the coarsest closed-wall Laplacian. Each disconnected pool has
/// its own arbitrary pressure constant. Pin one cell per pool during the
/// factorization, then remove that constant from each pressure solution.
pub(crate) fn inverse(w: usize, h: usize, faces: &[u32]) -> (usize, Vec<f32>) {
    let n = w * h;
    let stride = n.next_multiple_of(32);
    let band = w.min(h);
    // Traverse the shorter dimension first so fill stays inside the band.
    let cell = |i: usize| if w <= h { i } else { (i % h) * w + i / h };
    let index = |row: usize, col: usize| row * (band + 1) + band + col - row;
    let mut factor = vec![0.0f64; n * (band + 1)];
    let mut pool = vec![usize::MAX; n];
    let mut sizes = vec![0; n];
    for start in 0..n {
        if pool[start] != usize::MAX {
            continue;
        }
        pool[start] = start;
        let mut stack = vec![start];
        while let Some(i) = stack.pop() {
            sizes[start] += 1;
            let neighbors = [i.wrapping_sub(1), i + 1, i.wrapping_sub(w), i + w];
            for (open, j) in faces[i].to_le_bytes().into_iter().zip(neighbors) {
                if open > 0 && pool[j] == usize::MAX {
                    pool[j] = start;
                    stack.push(j);
                }
            }
        }
    }
    for i in 0..n {
        let c = cell(i);
        let k = faces[c].to_le_bytes().map(|x| x as f64 / 64.0);
        factor[index(i, i)] = k.iter().sum::<f64>() + f64::from(pool[c] == c);
        let (back, up) = if w <= h { (k[0], k[2]) } else { (k[2], k[0]) };
        if i % band != 0 {
            factor[index(i, i - 1)] -= back;
        }
        if i >= band {
            factor[index(i, i - band)] -= up;
        }
        let first = i.saturating_sub(band);
        for j in first..=i {
            let mut a = factor[index(i, j)];
            for k in first..j {
                a -= factor[index(i, k)] * factor[index(j, k)];
            }
            factor[index(i, j)] = if i == j {
                a.sqrt()
            } else {
                a / factor[index(j, j)]
            };
        }
    }
    let mut out = vec![0.0f32; n * stride];
    let mut x = vec![0.0f64; n];
    for col in 0..n {
        let id = pool[col];
        if sizes[id] == 1 {
            continue;
        }
        let mean = 1.0 / sizes[id] as f64;
        for i in 0..n {
            let mut v = f64::from(cell(i) == col) - if pool[cell(i)] == id { mean } else { 0.0 };
            for j in i.saturating_sub(band)..i {
                v -= factor[index(i, j)] * x[j];
            }
            x[i] = v / factor[index(i, i)];
        }
        let mut sum = 0.0;
        for i in (0..n).rev() {
            x[i] /= factor[index(i, i)];
            if pool[cell(i)] == id {
                sum += x[i];
            }
            for j in i.saturating_sub(band)..i {
                x[j] -= factor[index(i, j)] * x[i];
            }
        }
        // The shader uses the negative Laplacian sign convention.
        for i in 0..n {
            if pool[cell(i)] == id {
                out[cell(i) * stride + col] = (sum * mean - x[i]) as f32;
            }
        }
    }
    (stride, out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn grid_and_tile_limits() {
        for (w, h) in [(0, 16), (15, 16), (2048, 2048), (u32::MAX, 1), (328, 160)] {
            assert!(Grid::new(w, h).is_err());
        }
        assert_eq!(Grid::new(160, 128).unwrap().scale, 8);
        assert_eq!(Grid::new(320, 160).unwrap().scale, 16);
    }

    #[test]
    fn pressure_has_zero_mean_and_recovers_the_rhs() {
        for (w, h) in [(1, 5), (5, 1), (5, 3), (3, 5)] {
            let g = Grid::new(w * 8, h * 8).unwrap();
            let mut wet = vec![255; g.width * g.height];
            for y in 0..g.height {
                if w > 1 {
                    wet[y * g.width + 8] = 0;
                }
            }
            let k = g.faces(&wet, 8);
            let (w, h) = (w as usize, h as usize);
            let (stride, matrix) = inverse(w, h, &k);
            for col in 0..w * h {
                let same = |i: usize| i.is_multiple_of(w) == col.is_multiple_of(w);
                let count = (0..w * h).filter(|&i| same(i)).count() as f32;
                let p = |i: usize| matrix[i * stride + col];
                assert!((0..w * h).map(p).sum::<f32>().abs() < 1e-5);
                for (i, edges) in k.iter().enumerate() {
                    let mut lap = 0.0;
                    for (weight, j) in edges.to_le_bytes().into_iter().zip([
                        i.wrapping_sub(1),
                        i + 1,
                        i.wrapping_sub(w),
                        i + w,
                    ]) {
                        if weight != 0 {
                            lap += f32::from(weight) / 64.0 * (p(j) - p(i));
                        }
                    }
                    let wanted = f32::from(i == col) - if same(i) { 1.0 / count } else { 0.0 };
                    assert!((lap - wanted).abs() < 1e-5);
                }
            }
        }
    }
}
