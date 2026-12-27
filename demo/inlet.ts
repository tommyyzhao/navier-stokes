import { channel, height, width } from './channel.ts';

// Keep the detailed poster visible under a much coarser live flow until the
// opening effects are ready. No GPU synchronisation or readback.
export function traceInlet(valve: HTMLElement, path: string) {
	const calm = matchMedia('(prefers-reduced-motion: reduce)');
	if (!navigator.gpu || calm.matches) return () => {};
	const stop = new AbortController(), on = { signal: stop.signal, passive: true };
	let layer: HTMLCanvasElement | undefined, frame = 0, last = 0, visible = true;
	let flow: ReturnType<typeof channel> | undefined;
	let draw: (now: number) => void, show: () => void;
	function start() {
		if (layer || stop.signal.aborted || !visible || document.hidden) return;
		layer = document.createElement('canvas');
		layer.width = 1220; layer.height = 257;
		layer.className = 'traces';
		layer.setAttribute('aria-hidden', 'true');
		const c = layer.getContext('2d');
		const field = document.createElement('canvas');
		field.width = width; field.height = height;
		const brush = field.getContext('2d');
		if (!c || !brush) return;
		const shape = new Path2D(path);
		const fluid = flow = channel();
		const ink = brush.createImageData(width, height);
		valve.parentElement!.append(layer);
		c.clip(shape, 'evenodd');
		c.setTransform(1220 / width, 0, 0, 257 / height, 0, 0);
		c.lineCap = 'round';
		const streaks = Array.from({ length: 420 }, (_, i) => ({ x: i * 113 % width, y: i * 149 % height, ttl: i % 36 }));
		show = () => {
			fluid.paint(ink.data);
			brush.putImageData(ink, 0, 0);
			c.clearRect(0, 0, width, height);
			c.drawImage(field, 0, 0);
			c.lineWidth = .23; c.strokeStyle = '#e3faff73'; c.stroke();
		};
		draw = (now) => {
			frame = requestAnimationFrame(draw);
			if (now - last < 15) return;
			const dt = last ? Math.min(1 / 30, (now - last) / 1000) : 1 / 60;
			last = now;
			fluid.step(dt);
			c.beginPath();
			for (const p of streaks) {
				if (p.ttl-- <= 0 || p.x < 0 || p.x >= width || p.y < 0 || p.y >= height) {
					p.x = (p.x + 201) % width; p.y = (p.y + 47) % height; p.ttl = 35;
				}
				const u = fluid.u(p.x, p.y), v = fluid.v(p.x, p.y);
				if (u * u + v * v < 6) continue;
				// A fixed exposure keeps the streaks visible even at 120Hz.
				c.moveTo(p.x - u / 40, p.y - v / 40);
				c.lineTo(p.x, p.y);
				p.x += dt * u; p.y += dt * v;
			}
			show();
		};
		draw(performance.now());
	}
	function update() {
		if (!visible || document.hidden) { cancelAnimationFrame(frame); frame = last = 0; }
		else if (flow && !frame) draw(performance.now());
		else if (!layer) start();
	}
	const sight = new IntersectionObserver((entries) => {
		const entry = entries[entries.length - 1];
		if (visible !== entry.isIntersecting) { visible = entry.isIntersecting; update(); }
	});
	sight.observe(valve);
	document.addEventListener('visibilitychange', update, on);
	let previous: PointerEvent | undefined;
	function stir(e: PointerEvent) {
		start();
		if (!flow || !visible || document.hidden) return;
		const sx = width / valve.clientWidth, sy = height / valve.clientHeight;
		// Touch movementX/Y may both be zero during a drag.
		const from = previous?.pointerId === e.pointerId && e.type === 'pointermove' ? previous : e;
		const dx = (e.clientX - from.clientX) * sx, dy = (e.clientY - from.clientY) * sy;
		previous = e;
		const speed = 60 / Math.max(1, Math.hypot(dx, dy));
		flow.stir(e.offsetX * sx, e.offsetY * sy, speed * dx, speed * dy, e.buttons ? 1 : .45);
		if (e.type === 'pointerdown') show();
	}
	// A warm visit skips the allocation. A touch never waits for the timer.
	const timer = navigator.vendor.startsWith('Apple') ? undefined : window.setTimeout(start, 240);
	if (!timer) start();
	valve.addEventListener('pointerdown', stir, on);
	valve.addEventListener('pointermove', stir, on);
	valve.addEventListener('pointerleave', () => { previous = undefined; }, on);
	function finish() {
		stop.abort(); clearTimeout(timer); cancelAnimationFrame(frame);
		sight.disconnect(); layer?.remove();
	}
	calm.addEventListener('change', finish, on);
	return finish;
}
