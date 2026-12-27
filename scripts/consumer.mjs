// Copied into a clean installation and executed by Node and TypeScript.
import { fluid, canDrawHtml } from 'navier-stokes';
import { glass } from 'navier-stokes/glass';
import { ink } from 'navier-stokes/ink';
import { jelly } from 'navier-stokes/jelly';
import { metaball } from 'navier-stokes/metaball';
import { water } from 'navier-stokes/water';
import { obsidian, flame, teslaValve } from 'navier-stokes/presets';

if (canDrawHtml() || !obsidian.glass || !flame || !teslaValve) throw Error('Unexpected presets or server feature detection');
const shell = fluid({ ...obsidian, maxDpr: 1.5 });
shell.set({ glass: { frost: 0.035, refraction: 0.6 } });
const sheet = ink({ wash: false });
sheet.reset();
const effects = [shell, sheet, metaball({ look: 'mercury' }), water({ hover: 'svg' }), glass(), jelly()];
for (const effect of effects) {
	if (typeof effect !== 'function' || typeof effect.set !== 'function') throw Error('Expected a callable attachment');
	effect(null);
}
