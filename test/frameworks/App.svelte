<script lang="ts">
	import { fluid } from '../../src/index.ts';
	let { state: s }: { state: { shown: boolean; fade: number } } = $props();
</script>

{#if s.shown}<canvas {@attach fluid({ fade: s.fade, splats: [{ at: [0.5, 0.5], dye: 'white', radius: 0.2 }] })}></canvas>{/if}
