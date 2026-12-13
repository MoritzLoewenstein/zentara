<script lang="ts">
	let { at }: { at: Date } = $props();
	const formatter = new Intl.RelativeTimeFormat('en');
	let minutes = $state(0);

	$effect(() => {
		const deadline = at.getTime();
		let timer: ReturnType<typeof setTimeout>;
		function update() {
			const remaining = deadline - Date.now();
			minutes = Math.ceil(remaining / 60_000);
			if (remaining > 0) timer = setTimeout(update, remaining % 60_000 || 60_000);
		}
		update();
		return () => clearTimeout(timer);
	});
</script>

<time datetime={at.toISOString()}>
	{minutes > 0 ? formatter.format(minutes, 'minute') : 'due now'}
</time>
