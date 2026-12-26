/** Exact step of a damped spring, stable for any `dt`. */
export function spring(x: number, v: number, omega: number, zeta: number, dt: number): [x: number, v: number] {
	const g = zeta * omega, d = omega * omega - g * g, e = Math.exp(-g * dt), B = v + g * x;
	if (d > 1e-6) { const w = Math.sqrt(d), c = Math.cos(w * dt), s = Math.sin(w * dt), y = e * (x * c + (B / w) * s); return [y, e * (B * c - x * w * s) - g * y]; }
	if (d > -1e-6) { const y = e * (x + B * dt); return [y, e * B - g * y]; }
	const w = Math.sqrt(-d), c = Math.cosh(w * dt), s = Math.sinh(w * dt), y = e * (x * c + (B / w) * s);
	return [y, e * (B * c + x * w * s) - g * y];
}
