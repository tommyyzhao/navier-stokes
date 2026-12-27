import type { Shape } from './shape.ts';

export type Vec2 = readonly [x: number, y: number];
/** Any CSS colour, or sRGB numbers that may exceed 1 for HDR glow. */
export type Dye = string | readonly [r: number, g: number, b: number];
export type Edge = 'left' | 'right' | 'top' | 'bottom';

/** One push of dye and motion. Positions 0..1 from the top-left, velocity in canvas heights per second. */
export interface Splat {
	at: Vec2;
	/** Start of the stroke; a point when omitted. */
	from?: Vec2;
	velocity?: Vec2;
	dye?: Dye;
	/** Gaussian radius as a fraction of sqrt(width * height). */
	radius?: number;
	/** Temperature, with the `heat` option. */
	heat?: number;
}

/** A splat that keeps flowing. */
export interface Source extends Omit<Splat, 'dye'> {
	/** One dye, or several to blend through, `period` seconds each. */
	dye?: Dye | readonly Dye[];
	period?: number;
	/** How fast the fluid there takes on the source's values, per second. */
	rate?: number;
	/** Seconds between surges of velocity. Steady when omitted. */
	pulse?: number;
	/** Strongest in the middle of the stroke, zero at its ends, like flow out of a pipe. */
	parabolic?: boolean;
}

/** Splats that appear by themselves. Whatever is left out is random. With `from` and `at`, each lands somewhere on that line. */
export interface Bursts extends Partial<Omit<Splat, 'dye'>> {
	/** Seconds between bursts. */
	every: number;
	/** Splats per burst. */
	count?: number;
	/** Evenly spaced jets around `at` (default centre). Radius in canvas heights,
	 * tangential speed in heights/s, positive clockwise. Replaces `from` and `velocity`. */
	orbit?: { r: number; speed: number };
	/** Colours to pick from. */
	dyes?: readonly Dye[];
}

export type Background = string | null | ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas | HTMLElement;

/** A cover that dye wipes away to show what is beneath: the `background`, or with `background: null` the page itself. */
export interface Veil {
	cover: string | Exclude<Background, null>;
	/** Colour of the outer rim of an opening, and of the inner one. */
	fringe?: string;
	accent?: string;
	/** Dye at which the cover starts to open and is gone. A white stroke leaves 1 for every 1/60 s spent on a spot. Default: [0, 4.6]. */
	range?: Vec2;
}

/** Dye clings to a shape, such as a word, while it fades everywhere else. */
export interface Stick {
	shape: Shape | readonly Shape[];
	/** Share of the fading it is spared there, 0..1. */
	hold?: number;
	/** How much more dye a stroke leaves there, as a multiple. */
	soak?: number;
}

export interface PointerOptions {
	/** React to any movement, or only while pressed. */
	on?: 'move' | 'drag';
	/** Ignore strokes over these elements, for instance controls over a backdrop. */
	exclude?: string;
	/** Force while not pressed, when that should only stir, more gently, and paint nothing. */
	hover?: number;
	/** One colour, several to cycle through, or null to stir without painting. Default: a slow, soft rainbow. */
	dye?: Dye | readonly Dye[] | null;
	radius?: number;
	/** 1 = the fluid follows at pointer speed. */
	force?: number;
	/** Temperature of the stroke, with the `heat` option. */
	heat?: number;
}

export interface FluidGlass {
	/** Width of the rounded bevel, in short sides of the canvas. Default 0.09, maximum 0.25. */
	thickness?: number;
	/** Scattering radius in short sides. Default 0.02, maximum 0.1. Zero keeps the dye clear. */
	frost?: number;
	/** How strongly the edge bends the fluid, 0..1. Default 0.6. */
	refraction?: number;
	/** Strength of the two reflected lights, 0..1. Default 0.55. */
	reflectivity?: number;
}

export interface FluidOptions {
	/** Unsigned 32-bit seed. reset() rewinds bursts and pointer colours. Repeat with the same GPU, size, inputs and steps. */
	seed?: number;
	/** Simulation cells along the short side. */
	resolution?: number;
	/** Dye texels along the short side. Never exceeds the canvas. Default: 1024, or 256 with `warp`, whose pull is smooth. */
	detail?: number;

	/** Keeps small eddies alive (vorticity confinement). 0 is calm, 5 lively, above 12 it never settles. */
	swirl?: number;
	/** How fast motion dies, per second. */
	drag?: number;
	/** Kinematic viscosity in heights²/s. Smoke is about 0.0001, honey 0.01. */
	viscosity?: number;
	/** 0 = soft dye, 1 = crisp filaments. */
	sharpness?: number;
	/** Free-stream velocity. Enters through the open edges it blows in from. */
	wind?: Vec2;
	/** Endless gentle currents, heights/s². Good for backgrounds nobody is touching. */
	drift?: number;
	/** Random gusts: strength in heights/s², eddy size in heights, seconds between changes. */
	turbulence?: { strength: number; size?: number; period?: number } | null;
	/** Hot fluid rises: lift in heights/s² per unit of `heat`, and how fast it cools, per second. */
	heat?: {
		lift: number;
		cooling?: number;
		/** Glowing dye, like salts in a flame. Heat 1 is fully excited, 0 is cold. Off with palette, ink, veil and warp. */
		emission?: boolean;
	} | null;
	/** Constant acceleration, heights/s². */
	force?: Vec2;
	/** How fast dye disappears, per second. */
	fade?: number;
	/** A different `fade` at the start, easing into the normal one: a bright opening that settles. */
	opening?: { fade: number; seconds: number } | null;

	/** Where fluid may be. Default: the whole canvas. `'text'` is the element's own text, `'box'` its rounded box. */
	shape?: Shape | readonly Shape[];
	/** Solid bodies in the flow. Elements of the page work too: `{ type: 'element', element: '.card' }`. */
	obstacles?: Shape | readonly Shape[];
	obstacleColor?: string;
	/** Edges fluid can cross. */
	open?: boolean | readonly Edge[];
	/** Dye absorbed near an edge: band width as a fraction of the canvas, share kept per 1/60 s. */
	drain?: Partial<Record<Edge, { width: number; keep: number }>>;

	/** Marbling that covers everything, below the dye. Stirring folds it but never mixes its colours. */
	fill?: {
		colors: readonly Dye[];
		/** Size of the folds in heights. */
		scale?: number;
		/** Initial motion, heights/s. */
		stir?: number;
		/** How fast it finds its way back when left alone, per second. Default 0.12. */
		heal?: number;
		/** Seconds to develop from the background colour as the opening exposure falls exponentially. */
		develop?: number;
	} | null;
	/** Painted once at the start. A canvas that gets no dye from anywhere and no background opens with a few colours of its own. */
	splats?: readonly Splat[];
	sources?: readonly Source[];
	bursts?: Bursts | null;
	/** Sparks carried along by the flow. `size` in heights, `life` in seconds. */
	particles?: { count?: number; size?: number; life?: number; dye?: Dye } | null;

	pointer?: 'move' | 'drag' | false | PointerOptions;
	/** Stop the clock. `step()` still works. */
	paused?: boolean;
	/** Upper bound on canvas pixels per CSS pixel. Defaults to the display density. */
	maxDpr?: number;

	/**
	 * What lies under the dye: a CSS colour, null for a transparent canvas, a loaded picture, or an element inside
	 * the canvas to draw live HTML (where the browser supports HTML-in-canvas).
	 */
	background?: Background;
	/** Hides the background until dye wipes it away: a colour, a picture, or either with coloured rims. The dye itself is not drawn. */
	veil?: Veil['cover'] | Veil | null;
	/** Strokes pull a picture or HTML background along like a reflection in water, and it eases back with `fade`. 0.1 is gentle. The dye itself is not drawn. */
	warp?: number;
	/**
	 * The flow itself carries a picture or HTML background along, eddies and all, and it finds its way back this fast, per second:
	 * 0.3 takes its time, 3 is quick. Unlike with `warp`, dye can be painted on top.
	 */
	carry?: number;
	/** Where dye clings. */
	stick?: Stick | null;
	/** Colours by the dye's brightness, its `heat` or the flow's speed instead of by the dye's own colour. Up to 8, lowest first. */
	palette?: { by: 'dye' | 'heat' | 'speed'; colors: readonly Dye[]; range?: Vec2 } | null;
	/** Dye absorbs light like ink on paper, so yellow over blue is green. Meant for light backgrounds. */
	ink?: boolean;
	/** 0..1 for simple edge refraction, or a frosted casing with independent optics. The object defaults to the element’s box. */
	glass?: number | FluidGlass;
	/** How strongly dye bends a picture or HTML background, like thick glass. */
	refraction?: number;
	/** Shading from dye thickness, 0..1. */
	light?: number;
	/** Glossy highlights on thick dye. Off with `heat`, `ink` and `veil`, like `light`. */
	specular?: number;
	/** Glow of dye brighter than `threshold`, blended in over `knee` around it. */
	bloom?: { strength: number; threshold?: number; knee?: number } | null;
	/** Rays of light from the middle, through the gaps in the dye. */
	rays?: number;
	/** How colours brighter than white are brought back: cut off, softly, or like film. */
	tone?: 'none' | 'neutral' | 'agx';
}

/** @internal Options as the simulation sees them. */
export interface Resolved extends FluidOptions { moving?: boolean; embedded?: boolean }

export const DEFAULTS = {
	resolution: 128, detail: 1024, swirl: 5, drag: 0.2, viscosity: 0, drift: 0, refraction: 1, sharpness: 0, force: [0, 0] as Vec2, wind: [0, 0] as Vec2, fade: 1,
	background: '#000' as Background, light: 0.3, specular: 0, rays: 0, tone: 'none' as const
};

export const isDye = (d: Dye | readonly Dye[] | null | undefined): d is Dye | null | undefined => !Array.isArray(d) || typeof d[0] === 'number';

/** Fully saturated colour at hue 0..1; paler as ink, because a few saturated inks on top of each other are black. */
export function wheel(h: number, ink = false, strength = 0.9): Dye {
	const [r, g, b] = [0, 4, 2].map((n) => (ink ? 0.4 : 0) + (ink ? 0.55 : strength) * Math.min(1, Math.max(0, Math.abs(((h * 6 + n) % 6) - 3) - 1)));
	return [r, g, b];
}
