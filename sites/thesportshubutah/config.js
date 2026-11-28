/**
 * Site settings. Edit these, not app.js.
 *
 * SomosSports links:
 *   somosBase    The SomosSports address.
 *   orgSlug      The Sports Hub's public league page address on SomosSports
 *                (Organization → Public page in the app). Schedules load from
 *                {somosBase}/api/v1/public/orgs/{orgSlug} and link to {somosBase}/l/{orgSlug}.
 *
 * Add ?demo to the page address to preview the schedule section with sample data, or
 * ?somos=<address>&slug=<slug> to load it from another SomosSports server (staging, local).
 */
window.SITE = {
	somosBase: 'https://somossports.com',
	orgSlug: 'the-sports-hub',

	// Where each kind of button goes, relative to somosBase. {slug} = orgSlug, {code} = team code.
	links: {
		home: '/',
		register: '/signup',             // new account, then register a team from the league page
		freeagent: '/discover',          // find a team / free agents and subs
		pay: '/payments',                // team fees and deposits
		schedule: '/l/{slug}',           // public schedule, brackets and standings
		join: '/join/{code}'             // join a team with the captain's code
	},

	// Photos from the business's Google listing (Google Maps → Sports Hub → Photos).
	googlePhotos: [
		'https://lh3.googleusercontent.com/gps-cs-s/ANWiy9TQ2V7mGkQTv9fWz_aC5kU6rUibXAW9vs1RFV9mn99Xu_dE_oOVg7UoUGqLJbkKRBBkPrws5w6aIuw3Q1N3YtOvrGpRSXJj-SNhjIYC0_k2LV5qazRR886m7p1WTDi1Oi_4RWiu',
		'https://lh3.googleusercontent.com/gps-cs-s/ANWiy9SAcabpVBmsm9MCgYPG81Bi5jI45Z25gcxmiak6Snj7cmmRHGvxpIqSmIS_7N0g4o7RwXWmB1MnKeN244f6QVUlREZ24HnK6oMoEa9OED8NOjOD2lDtRWGSXh9KWCuOH8VikIOj3ZwU5PYR',
		'https://lh3.googleusercontent.com/gps-cs-s/ANWiy9SmAP9Hq08UBQS-Hn8EhaG5ek5W9St41Mg2ikZ8vhsf8zg_afSSl1E8TCDEaGR1EXnDkMST-CaSYuAR86MgJb98LUWHungLiWBk6F_GORg04ZiViaedU0IwPtDZ7EAffoCkgguWTYCvhPZO',
		'https://lh3.googleusercontent.com/gps-cs-s/ANWiy9QBaCr1lNOEI5HHbv8WH7ChgaM7vqJHjMxpSnONPmoCO6knG-mCFGSx9h9P3vLm1qtK0nSAcUP-RgG6tQzRHKK8em-vEpPYgJpRAkdjiWlNcakadirTPJqSb1kr_HC5s_ufIgWs',
		'https://lh3.googleusercontent.com/gps-cs-s/ANWiy9Q6T970Qhiuq5iBjb5p3kUrp4sw5oItkBffjy53PDXZ8CuNrt7-Ec-JUoEKimYq9vwwXhPV1dCoWrgLWmTtcxUYMbO7QeoipXfmxWnKyJZLkQgszcVKarHbU2B_GnfyDrYCW9cD',
		'https://lh3.googleusercontent.com/gps-cs-s/ANWiy9QuqsL980k7DwNBQjFibKagnoZwiIe3Hu0hQZ-2b6dnuIq7ZUEImYSKhXhNQrUFPqsve4JHwwItaMuj-wlEr7cU2Pbxda0Xsc1ivDye6u-j95leNoj9E5LuE71ySNIG5tsPnfAo',
		'https://lh3.googleusercontent.com/gps-cs-s/ANWiy9SlBsePNgUuV8auzyz7kiCmpNl3pRUGa70FPMaiH1m3swAy3aRvKp0NCWH2GjoyXKlHXRrTIRju7Kn5pKTg3RkZ2GSbmRVdGdqJgDMzrsF0LCI-RGXVQmc7wnjmKX_DYZriPVvS',
		'https://lh3.googleusercontent.com/gps-cs-s/ANWiy9QhXPu2jUZAq9uIDwuk3mcZB5X2CYNKRRkVcY_ZojC5QV7w5KkTQh7fPvn_JQwfjVrwU5Hzf30F2x5GxRdSaxa6vGoqibVURc1AMPIxAiPVrrCTVogCCNau3CEKxO3AN8nOzmPZW16J0Qg',
		'https://lh3.googleusercontent.com/gps-cs-s/ANWiy9TsCDPKpgkiXbc_ngVhqZXOyMMxVnY9WtwaB4rvawQ_-NQhnFUro29fVojOsX7X_N_GK8BMnSbNx48oa5CiZqDgAfCr9wmI9o_wR-e8KR4Usjfb8Ef-18KisT8DnFUS3Nw2msvnRA',
		'https://lh3.googleusercontent.com/gps-cs-s/ANWiy9R9WMak4-QXc95v4ng4QWQjmm8qtz6_WfNEqW6nHGcg8IXMQ0GeoqaPW8QLj_igUEJhlOhN8_JEqNAO_ixzs6NgOoZFLtpR8PiXAPQJA38lIACJkEtha811aZsNxxcwSMX32amDFg'
	],

	// Stock photos (Unsplash license).
	stock: {
		ball: 'https://images.unsplash.com/photo-1579952363873-27f3bade9f55',
		kids: 'https://images.unsplash.com/photo-1551958219-acbc608c6377',
		night: 'https://images.unsplash.com/photo-1522778119026-d647f0596c20'
	}
};
