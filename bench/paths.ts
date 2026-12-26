/** A stroke to paint, and a picture to show. */
export const path = (i: number): [number, number] => [0.5 + 0.38 * Math.sin(i * 0.031), 0.5 + 0.36 * Math.sin(i * 0.047 + 1)];
let url: Promise<string> | undefined;
export const picture = () => (url ??= (async () => {
	const c = new OffscreenCanvas(1600, 1000), g = c.getContext('2d')!, sky = g.createLinearGradient(0, 0, 1600, 1000);
	['#f6d365', '#fda085', '#6a82fb', '#1b2a49'].forEach((x, i) => sky.addColorStop(i / 3, x));
	g.fillStyle = sky; g.fillRect(0, 0, 1600, 1000);
	g.strokeStyle = '#fff8'; g.lineWidth = 2;
	for (let i = 0; i <= 32; i++) { g.beginPath(); g.moveTo(i * 50, 0); g.lineTo(i * 50, 1000); g.moveTo(0, i * 50); g.lineTo(1600, i * 50); g.stroke(); }
	g.fillStyle = '#fff'; g.font = 'bold 260px Georgia'; g.textAlign = 'center'; g.fillText('Navier', 800, 590);
	return URL.createObjectURL(await c.convertToBlob());
})());
