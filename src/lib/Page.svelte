<script lang="ts">
	let { children } = $props();
</script>

<div class="page-item">
	{@render children?.()}
</div>

<style>
	.page-item {
		width: 100%;
		flex-shrink: 0;
		padding: 0 var(--side-padding);
		box-sizing: border-box;
		scroll-snap-align: center;
		scroll-snap-stop: always;
	}
</style>
