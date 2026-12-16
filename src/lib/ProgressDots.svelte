<span aria-hidden="true">...</span>

<style>
	span {
		display: inline-block;
	}
	@media (prefers-reduced-motion: no-preference) {
		span {
			animation: progress 1.2s steps(3, jump-none) infinite;
		}
	}
	@keyframes progress {
		from {
			clip-path: inset(0 66.667% 0 0);
		}
		to {
			clip-path: inset(0);
		}
	}
</style>
