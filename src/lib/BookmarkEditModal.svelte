<script lang="ts">
	import EditorModal from './EditorModal.svelte';
	import { dashboard_content } from './client/dashboard.svelte.js';
	import type { Bookmark } from './shared/dashboard.ts';

	const { item }: { item?: Bookmark } = $props();
	let title = $derived(item?.title ?? '');
	let link = $derived(item?.link ?? '');

	function saveBookmark(event: SubmitEvent) {
		event.preventDefault();
		dashboard_content.saveItem({ title: title.trim(), link });
	}
</script>

<EditorModal kind="bookmark" editing={!!item} onsubmit={saveBookmark}>
	<label>
		title<input type="text" bind:value={title} placeholder="r/homelab" required pattern=".*\S.*" />
	</label>
	<label>
		link<input
			type="url"
			bind:value={link}
			placeholder="https://reddit.com/r/homelab"
			required
			pattern="[Hh][Tt][Tt][Pp][Ss]?://.+"
			title="Use an HTTP or HTTPS URL"
		/>
	</label>
</EditorModal>
