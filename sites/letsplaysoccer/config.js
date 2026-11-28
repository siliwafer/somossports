/**
 * Site settings. Edit these, not app.js.
 *
 * Schedules and standings come from data/*.json, pulled from letsplaysoccer.com by
 * sites/_scrape/letsplaysoccer.py. Once a facility runs its leagues on SomosSports, its
 * public page can be read live instead from {somosBase}/api/v1/public/orgs/{slug}.
 */
window.SITE = {
	somosBase: 'https://somossports.com',

	// Where each kind of button goes, relative to somosBase. {code} = team code.
	links: {
		home: '/',
		register: '/signup',            // new account, then register a team
		freeagent: '/discover',         // find a team as an individual player
		pay: '/payments',               // team fees
		join: '/join/{code}'            // join a team with the captain's code
	},

	// Stock photos (Unsplash license).
	stock: {
		ball: 'https://images.unsplash.com/photo-1579952363873-27f3bade9f55',
		youth: 'https://images.unsplash.com/photo-1551958219-acbc608c6377',
		lights: 'https://images.unsplash.com/photo-1522778119026-d647f0596c20'
	}
};
