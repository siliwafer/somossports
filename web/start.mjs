// Starts the built app. Chat photos and documents need bigger request bodies than
// SvelteKit's 512 KB default, so raise it unless the environment already sets one.
process.env.BODY_SIZE_LIMIT ??= '24M';
const entry = './build/index.js';
await import(entry);
